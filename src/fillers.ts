import * as vscode from 'vscode';
import type { FixedLines } from './render/paint';
import type { Filler } from './text/filler';

/** Time the editor may take to apply hints once it has them. */
const SETTLING_TIME = 250;

/** Time the editor needs to deal with an answer before it can be told that there is a new one. */
const REPEAT_DELAY = 5;
const REPEAT_LIMIT = 300;

const NONE: readonly Filler[] = [];

interface Entry {
  columns: number;
  fillers: Map<number, readonly Filler[]>;
  /** What the editor has been given for each line that it asked for, and when. */
  delivered: Map<number, { readonly fillers: readonly Filler[]; readonly since: number }>;
  /** The end of the last change to the document since then. */
  edited: vscode.Position | undefined;
}

/** Whether nothing had to be changed, or only lines that had no fillers before. */
export type Change = 'none' | 'added' | 'replaced';

/**
 * Adds invisible text to lines, so that the editor breaks them where the display needs it.
 *
 * Extensions have no say in how lines are wrapped. But inlay hints count as text when the editor
 * wraps lines. Hints belong to a document: if it is open several times, one of the editors decides.
 */
export class LineFillers implements vscode.InlayHintsProvider, vscode.Disposable {
  private readonly documents = new Map<string, Entry>();
  private readonly changeEmitter = new vscode.EventEmitter<void>();
  readonly onDidChangeInlayHints = this.changeEmitter.event;
  private readonly deliverEmitter = new vscode.EventEmitter<vscode.TextDocument>();
  /** Fires right after the editor has been given what it asked for. */
  readonly onDidDeliver = this.deliverEmitter.event;
  private isDelivering = false;
  private deliverTimer: NodeJS.Timeout | undefined;
  private repeatTimer: NodeJS.Timeout | undefined;

  /** `flush` is called to bring everything up to date before it is handed out. */
  constructor(private readonly flush: () => void) {}

  /** What has been set for a document. */
  get(document: vscode.TextDocument): FixedLines | undefined {
    return this.documents.get(document.uri.toString());
  }

  /** Replaces what has been set for a range of lines. */
  set(
    document: vscode.TextDocument,
    first: number,
    last: number,
    columns: number,
    fillers: ReadonlyMap<number, readonly Filler[]>,
  ): Change {
    const key = document.uri.toString();
    const entry = this.documents.get(key) ?? {
      columns,
      fillers: new Map(),
      delivered: new Map(),
      edited: undefined,
    };
    this.documents.set(key, entry);
    let change = 'none' as Change;
    for (let line = first; line <= last; line++) {
      const previous = entry.fillers.get(line);
      const next = fillers.get(line);
      if (keyOf(previous) === keyOf(next)) {
        continue;
      }
      change = previous || change === 'replaced' ? 'replaced' : 'added';
      if (next) {
        entry.fillers.set(line, next);
      } else {
        entry.fillers.delete(line);
      }
    }
    entry.columns = columns;
    if (change !== 'none' && !this.isDelivering) {
      this.changeEmitter.fire();
    }
    return change;
  }

  /** The text the editor has added to a line, or `undefined` if that is not certain at the moment. */
  inUse(document: vscode.TextDocument, line: number): readonly Filler[] | undefined {
    const entry = this.documents.get(document.uri.toString());
    const wanted = entry?.fillers.get(line) ?? NONE;
    const delivered = entry?.delivered.get(line);
    if (!delivered) {
      return wanted.length === 0 ? wanted : undefined;
    }
    return keyOf(delivered.fillers) === keyOf(wanted) && Date.now() - delivered.since >= SETTLING_TIME ? wanted : undefined;
  }

  /** Moves everything along with the text, which is what the editor does with the hints it has. */
  edit({ document, contentChanges }: vscode.TextDocumentChangeEvent) {
    const entry = this.documents.get(document.uri.toString());
    if (!entry) {
      return;
    }
    for (const { range, text } of [...contentChanges].sort((a, b) => b.range.start.compareTo(a.range.start))) {
      const { start, end } = range;
      const added = text.split('\n').length - 1;
      const delta = added - (end.line - start.line);
      const isInLine = added === 0 && delta === 0;
      const move = <T>(lines: Map<number, T>, inLine: (value: T) => T | undefined): Map<number, T> => {
        const moved = new Map<number, T>();
        for (const [line, value] of lines) {
          if (line < start.line) {
            moved.set(line, value);
          } else if (line > end.line) {
            moved.set(line + delta, value);
          } else {
            const kept = isInLine ? inLine(value) : undefined;
            if (kept) {
              moved.set(line, kept);
            }
          }
        }
        return moved;
      };
      const shift = text.length - (end.character - start.character);
      const moveInLine = (fillers: readonly Filler[]) =>
        fillers.map((f) => (f.at >= end.character && f.at > start.character ? { ...f, at: f.at + shift } : f));
      entry.fillers = move(entry.fillers, moveInLine);
      entry.delivered = move(entry.delivered, ({ fillers }) => ({ fillers: moveInLine(fillers), since: Date.now() }));
      entry.edited = new vscode.Position(
        start.line + added,
        added === 0 ? start.character + text.length : text.length - text.lastIndexOf('\n') - 1,
      );
    }
  }

  forget(document: vscode.TextDocument) {
    this.documents.delete(document.uri.toString());
  }

  provideInlayHints(document: vscode.TextDocument, range: vscode.Range): vscode.InlayHint[] {
    this.isDelivering = true;
    this.flush();
    this.isDelivering = false;
    clearTimeout(this.repeatTimer);
    const entry = this.documents.get(document.uri.toString());
    if (!entry) {
      return [];
    }
    const isPostponed = this.mustPostpone(entry);
    entry.edited = undefined;
    const hints: vscode.InlayHint[] = [];
    for (let line = range.start.line; line <= Math.min(range.end.line, document.lineCount - 1); line++) {
      const delivered = entry.delivered.get(line);
      const fillers = (isPostponed ? delivered?.fillers : entry.fillers.get(line)) ?? NONE;
      if (!delivered || keyOf(delivered.fillers) !== keyOf(fillers)) {
        entry.delivered.set(line, { fillers, since: Date.now() });
      }
      for (const { at, text } of fillers) {
        hints.push(new vscode.InlayHint(new vscode.Position(line, at), text));
      }
    }
    if (isPostponed) {
      this.repeat(REPEAT_DELAY);
    } else {
      this.deliverTimer = setTimeout(() => this.deliverEmitter.fire(document), 0);
    }
    return hints;
  }

  /**
   * The first time after a change, the editor keeps the lengths of the hints in front of the
   * cursor, whatever it is told, by cutting them off or adding blanks. If they are not supposed to
   * stay the same, everything has to wait for the second time.
   */
  private mustPostpone({ edited, delivered, fillers }: Entry): boolean {
    if (!edited) {
      return false;
    }
    const lengths = (list: readonly Filler[] = NONE) =>
      list.filter((f) => f.at <= edited.character).map((f) => f.text.length).join();
    const current = delivered.get(edited.line)?.fillers;
    return current !== undefined && lengths(current) !== lengths(fillers.get(edited.line));
  }

  /** Makes the editor ask again. It may miss that while it is still busy with the last answer. */
  private repeat(delay: number) {
    this.repeatTimer = setTimeout(() => {
      this.changeEmitter.fire();
      if (delay < REPEAT_LIMIT) {
        this.repeat(delay * 4);
      }
    }, delay);
  }

  dispose() {
    clearTimeout(this.deliverTimer);
    clearTimeout(this.repeatTimer);
    this.changeEmitter.dispose();
    this.deliverEmitter.dispose();
  }
}

function keyOf(fillers: readonly Filler[] = NONE): string {
  return fillers.map(({ at, text }) => `${at}:${text}`).join('|');
}
