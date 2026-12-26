import * as vscode from 'vscode';
import type { EditorSettings, Settings } from './config';
import type { MarkdownDocument } from './markdown/parser';
import type { Paint, Pseudo, RenderInput } from './render/paint';
import { render, renderPlain } from './render/render';
import { type StyleKey, styleOf } from './render/styles';
import { LayoutCache } from './render/table';
import type { Spacers } from './spacers';
import { wrapOffsets } from './text/wrapping';
import { ColumnEstimator, observationsFrom, observationsFromStep, type WrapObservation } from './viewport';

/** Lines drawn beyond the visible ones at least, so that scrolling does not reveal bare source. */
const MARGIN = 80;

/** Creates decoration types on demand and shares them between all editors. */
export class DecorationTypes implements vscode.Disposable {
  private readonly types = new Map<StyleKey, { type: vscode.TextEditorDecorationType; users: Set<EditorView> }>();

  acquire(key: StyleKey, user: EditorView): vscode.TextEditorDecorationType {
    let entry = this.types.get(key);
    if (!entry) {
      const type = vscode.window.createTextEditorDecorationType({
        ...styleOf(key),
        rangeBehavior: vscode.DecorationRangeBehavior.ClosedClosed,
      });
      entry = { type, users: new Set() };
      this.types.set(key, entry);
    }
    entry.users.add(user);
    return entry.type;
  }

  /** Removes the decorations of an editor. Styles with a parameter are dropped with their last user. */
  release(key: StyleKey, user: EditorView) {
    const entry = this.types.get(key);
    if (!entry?.users.delete(user)) {
      return;
    }
    if (entry.users.size === 0 && key.includes(':')) {
      entry.type.dispose();
      this.types.delete(key);
    } else {
      user.editor.setDecorations(entry.type, []);
    }
  }

  dispose() {
    for (const { type } of this.types.values()) {
      type.dispose();
    }
    this.types.clear();
  }
}

/** Remembers how wide editors were, as a starting point for the next one. */
export interface ColumnMemory {
  get(viewColumn: number): number;
  set(viewColumn: number, columns: number): void;
  /** Whether the width of an editor in this column has been determined since startup. */
  isMeasured(viewColumn: number): boolean;
}

/** The most lines to scroll back and forth when looking for a wrapped line. */
const PROBE_LIMIT = 40;
const PROBE_DELAY = 80;
/** For how long after an action of the user the editor is assumed to have the focus. */
const FOCUS_TIME = 300;
/** Time between measurements that are made without any sign of a change. */
export const CHECK_INTERVAL = 1500;

/** Keeps the decorations of one editor up to date. */
export class EditorView {
  private readonly cache = new LayoutCache();
  private readonly estimator: ColumnEstimator;
  private applied = new Map<StyleKey, string>();
  private cacheKey = '';
  private lastRange: vscode.Range | undefined;
  private lastVersion = -1;
  private lastMeasured = 0;
  private lastInput = 0;
  /** Whether the focus has turned out to be elsewhere since then. */
  private unfocused = false;
  private probeTimer: NodeJS.Timeout | undefined;
  /** What has been observed so far while scrolling back and forth to measure the width. */
  private probe: { moved: boolean; readonly observations: WrapObservation[] } | undefined;
  private disposed = false;

  constructor(
    readonly editor: vscode.TextEditor,
    private readonly types: DecorationTypes,
    private readonly memory: ColumnMemory,
    private readonly spacers: Spacers,
    private readonly requestUpdate: () => void,
    private readonly onDidMeasure: () => void,
  ) {
    this.estimator = new ColumnEstimator(memory.get(editor.viewColumn ?? 0));
  }

  /**
   * Draws the document. Only one of its editors, the leader, gets to decide on the height of rows.
   * Returns whether it did.
   */
  update(doc: MarkdownDocument, settings: Settings, editorSettings: EditorSettings, plain: boolean, leads: boolean): boolean {
    const { editor } = this;
    const { visibleRanges } = editor;
    if (visibleRanges.length === 0) {
      return false;
    }
    const columns = this.columns(editorSettings);
    const top = visibleRanges[0].start.line;
    const bottom = visibleRanges[visibleRanges.length - 1].end.line;
    const margin = Math.max(MARGIN, bottom - top + 10);
    const firstLine = Math.max(0, top - margin);
    const lastLine = Math.min(doc.lineCount - 1, bottom + margin);
    const input: RenderInput = {
      doc,
      firstLine,
      lastLine,
      selections:
        vscode.window.activeTextEditor === editor
          ? editor.selections.map((s) => ({
              from: doc.offsetAt(s.start.line, s.start.character),
              to: doc.offsetAt(s.end.line, s.end.character),
            }))
          : [],
      features: settings.features,
      revealLine: settings.revealLine,
      badges: settings.badges,
      badgeShape: settings.badgeShape,
      columns,
      maxTableWidth: settings.maxTableWidth,
      wrap: editorSettings.wrap,
      thinDelimiter: editorSettings.thinDelimiter,
      spacers: leads && editorSettings.inlayHints ? undefined : this.spacers.get(editor.document),
    };
    const cacheKey = JSON.stringify([editorSettings.wrap, settings.maxTableWidth]);
    if (cacheKey !== this.cacheKey) {
      this.cacheKey = cacheKey;
      this.cache.clear();
    }
    const { paints, spacers } = plain || !settings.enabled ? renderPlain(input) : render(input, this.cache);
    this.apply(doc, paints);
    return leads && this.spacers.set(editor.document, firstLine, lastLine, spacers);
  }

  /** To be called when the badges change, since they are part of the table layout. */
  invalidate() {
    this.cache.clear();
  }

  private clear() {
    for (const key of this.applied.keys()) {
      this.types.release(key, this);
    }
    this.applied.clear();
  }

  private columns({ wordWrap, wordWrapColumn }: EditorSettings): number {
    switch (wordWrap) {
      case 'off':
        return Infinity;
      case 'wordWrapColumn':
        return wordWrapColumn;
      case 'bounded':
        return Math.min(this.estimator.columns, wordWrapColumn);
      case 'on':
        return this.estimator.columns;
    }
  }

  /** Learns the width of the editor from the lines that are cut off by its edges. */
  observe(doc: MarkdownDocument, ranges: readonly vscode.Range[], settings: EditorSettings) {
    const range = ranges[0];
    const { document } = this.editor;
    if (!range || !isFlexible(settings) || doc.lineCount !== document.lineCount) {
      return;
    }
    const { lastRange, lastVersion } = this;
    this.lastRange = range;
    this.lastVersion = document.version;
    if (this.probe && lastRange) {
      const spacers = this.spacers.get(document);
      this.probe.moved ||= !range.isEqual(lastRange);
      this.probe.observations.push(...observationsFromStep(doc, lastRange, range, (line) => spacers.has(line)));
      return;
    }
    const observations = ranges.flatMap((r) => observationsFrom(doc, r));
    const plausible = this.estimator.accepts(observations, settings.wrap);
    if (plausible && observations.length > 0) {
      this.estimator.add(observations, settings.wrap);
      this.remember();
    }
    // Scrolling cannot be told from a change of the size of the editor.
    const isEdit = lastRange !== undefined && lastVersion !== document.version;
    if (!plausible || !isEdit || !this.memory.isMeasured(this.viewColumn)) {
      this.scheduleMeasuring(doc, settings, observations);
    }
  }

  /** To be called when the user does something in the editor. */
  noticeInput() {
    this.lastInput = Date.now();
    this.unfocused = false;
  }

  /**
   * To be called regularly. Nothing tells if the size of the editor changes while the same lines
   * stay visible, as in a short document.
   */
  check(doc: MarkdownDocument, settings: EditorSettings) {
    const isDue = Date.now() - this.lastMeasured >= CHECK_INTERVAL;
    if (isDue && isFlexible(settings) && doc.lineCount === this.editor.document.lineCount) {
      void this.measure(doc, settings, []);
    }
  }

  /** Whether all of the document is visible. */
  private isComplete(doc: MarkdownDocument): boolean {
    const range = this.editor.visibleRanges[0];
    return range?.start.line === 0 && range.start.character === 0 && range.end.line >= doc.lineCount - 1;
  }

  private scheduleMeasuring(doc: MarkdownDocument, settings: EditorSettings, known: readonly WrapObservation[]) {
    clearTimeout(this.probeTimer);
    this.probeTimer = setTimeout(() => void this.measure(doc, settings, known), PROBE_DELAY);
  }

  /**
   * Scrolls a few lines down and back again, in order to have wrapped lines cut off by the edge of
   * the window.
   */
  private async measure(doc: MarkdownDocument, settings: EditorSettings, known: readonly WrapObservation[]) {
    const { editor, estimator } = this;
    const { version } = editor.document;
    const start = editor.visibleRanges[0]?.start;
    if (this.disposed || this.probe || !start || vscode.window.activeTextEditor !== editor) {
      return;
    }
    this.lastMeasured = Date.now();
    let observations = known;
    const isComplete = this.isComplete(doc);
    const steps =
      settings.smoothScrolling || !settings.scrollBeyondLastLine ? 0 : this.probeSteps(doc, settings, start.line, isComplete);
    const canScroll = steps > 0 && (await this.hasFocus(start)) && version === editor.document.version;
    if (canScroll) {
      ({ observations } = await this.scroll([...Array<number>(steps).fill(1), isComplete ? -1000 : -steps]));
    }
    if (observations.length === 0 || this.disposed) {
      return;
    }
    const { columns } = estimator;
    if (estimator.accepts(observations, settings.wrap)) {
      estimator.add(observations, settings.wrap);
    } else {
      estimator.replace(observations, settings.wrap);
    }
    this.remember();
    if (estimator.columns !== columns) {
      this.requestUpdate();
      if (canScroll) {
        // A click on a table that was still too wide may have moved the text sideways.
        void vscode.commands.executeCommand('editorScroll', { to: 'left', by: 'column', value: 1000, revealCursor: false });
      }
    }
    this.onDidMeasure();
  }

  /**
   * Whether the editor is the one that scrolls. Commands go to whatever has the focus, and the
   * inputs for chats and commit messages are editors as well. There is no way to ask, so this moves
   * by two lines, enough to get past a large heading, and looks if anything happened. As long as the
   * focus is elsewhere, this is not repeated, to leave the text over there in peace.
   */
  private async hasFocus(start: vscode.Position): Promise<boolean> {
    if (this.unfocused || Date.now() - this.lastInput < FOCUS_TIME) {
      return !this.unfocused;
    }
    const isAtTop = start.line === 0 && start.character === 0;
    const { moved } = await this.scroll(isAtTop ? [2, -2] : [-2, 2]);
    this.unfocused = !moved;
    return moved;
  }

  /**
   * Scrolls by several numbers of lines one after the other. This happens in one go, so the editor
   * does not get to paint in between. If the numbers add up to zero, it ends in exactly the same place.
   */
  private async scroll(distances: readonly number[]) {
    const probe = { moved: false, observations: [] };
    this.probe = probe;
    this.lastRange = this.editor.visibleRanges[0];
    try {
      await vscode.commands.executeCommand('runCommands', {
        commands: distances.map((distance) => ({
          command: 'editorScroll',
          args: { to: distance < 0 ? 'up' : 'down', by: 'wrappedLine', value: Math.abs(distance), revealCursor: false },
        })),
      });
    } finally {
      this.probe = undefined;
    }
    return probe;
  }

  /** How far to scroll to get past the next long lines, or 0 if there are none nearby. */
  private probeSteps(doc: MarkdownDocument, { wrap }: EditorSettings, first: number, isComplete: boolean): number {
    const spacers = this.spacers.get(this.editor.document);
    // Running into the end of the document is only an option if the way back leads to its start.
    const limit = isComplete ? PROBE_LIMIT : Math.min(PROBE_LIMIT, Math.floor((doc.lineCount - first) * 0.8) - 1);
    let steps = 0;
    let found = 0;
    for (let line = first; line < doc.lineCount && steps < limit && found < 2; line++) {
      const text = doc.lineText(line);
      steps += wrapOffsets(text + (spacers.get(line) ?? ''), this.estimator.columns, wrap).length + 1;
      if (text.length > this.estimator.columns / 2) {
        found++;
      }
    }
    return found === 0 ? 0 : Math.min(limit, steps + 2);
  }

  /** Width of the editor in cells, if it depends on the size of the window. */
  get width(): number {
    return this.estimator.columns;
  }

  /** Takes over a width that has been derived from that of another editor. */
  assumeWidth(columns: number) {
    if (Math.abs(columns - this.estimator.columns) >= 1.5) {
      this.estimator.assume(columns);
      this.requestUpdate();
    }
  }

  private remember() {
    this.memory.set(this.viewColumn, this.estimator.columns);
  }

  private get viewColumn(): number {
    return this.editor.viewColumn ?? 0;
  }

  dispose() {
    this.disposed = true;
    clearTimeout(this.probeTimer);
    this.clear();
  }

  /** Sends only the kinds of decorations that changed. */
  private apply(doc: MarkdownDocument, paints: readonly Paint[]) {
    const groups = new Map<StyleKey, Paint[]>();
    for (const paint of paints) {
      const group = groups.get(paint.type);
      if (group) {
        group.push(paint);
      } else {
        groups.set(paint.type, [paint]);
      }
    }
    const next = new Map<StyleKey, string>();
    for (const [type, group] of groups) {
      const signature = group.map(signatureOf).join('\n');
      next.set(type, signature);
      if (this.applied.get(type) !== signature) {
        this.editor.setDecorations(
          this.types.acquire(type, this),
          group.map((paint) => toDecoration(doc, paint)),
        );
      }
    }
    for (const type of this.applied.keys()) {
      if (!next.has(type)) {
        this.types.release(type, this);
      }
    }
    this.applied = next;
  }
}

/** Whether the width depends on the size of the window. */
function isFlexible({ wordWrap }: EditorSettings): boolean {
  return wordWrap === 'on' || wordWrap === 'bounded';
}

function signatureOf({ from, to, before, after }: Paint): string {
  return `${from},${to}|${before?.text ?? ''}|${before?.css ?? ''}|${after?.text ?? ''}|${after?.css ?? ''}`;
}

function toDecoration(doc: MarkdownDocument, paint: Paint): vscode.DecorationOptions {
  const position = (offset: number) => {
    const line = doc.lineAt(offset);
    return new vscode.Position(line, offset - doc.lineStart(line));
  };
  const range = new vscode.Range(position(paint.from), position(paint.to));
  if (!paint.before && !paint.after) {
    return { range };
  }
  return {
    range,
    renderOptions: {
      ...(paint.before && { before: attachment(paint.before) }),
      ...(paint.after && { after: attachment(paint.after) }),
    },
  };
}

function attachment({ text, css }: Pseudo): vscode.ThemableDecorationAttachmentRenderOptions {
  return { contentText: text ?? '', textDecoration: `none; ${css}` };
}
