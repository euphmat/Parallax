import * as vscode from 'vscode';
import { type EditorSettings, readEditorSettings, readSettings, SECTION, type Settings } from './config';
import { DocumentStore } from './documents';
import { CHECK_INTERVAL, type ColumnMemory, DecorationTypes, EditorView } from './editorView';
import { LineFillers } from './fillers';
import { addBadge } from './features/badgeCommand';
import { LinkProvider } from './features/links';
import { TOGGLE_TASK, toggleTask } from './features/tasks';
import { groupWidths } from './layout';

const DEFAULT_COLUMNS = 72;
/** Measuring closes the hover, so it has to wait after the mouse came to rest on something. */
const HOVER_PAUSE = 10_000;

export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(new Controller(context));
}

class Controller implements vscode.Disposable {
  private readonly documents = new DocumentStore();
  private readonly types = new DecorationTypes();
  private readonly views = new Map<vscode.TextEditor, EditorView>();
  private readonly fillers = new LineFillers(() => this.flush());
  /** The editor of a document that was active last. */
  private readonly leaders = new Map<vscode.TextDocument, vscode.TextEditor>();
  private readonly editorSettings = new Map<string, EditorSettings>();
  private readonly pending = new Set<vscode.TextEditor>();
  private readonly subscriptions: vscode.Disposable[] = [];
  private readonly memory: ColumnMemory;
  private readonly checks: NodeJS.Timeout;
  private lastHover = 0;
  private timer: NodeJS.Timeout | undefined;
  private settings: Settings = readSettings();
  private providers: vscode.Disposable | undefined;

  constructor(context: vscode.ExtensionContext) {
    const { workspaceState } = context;
    const measured = new Set<number>();
    this.memory = {
      get: (column) => workspaceState.get(`columns.${column}`) ?? workspaceState.get('columns') ?? DEFAULT_COLUMNS,
      set: (column, columns) => {
        measured.add(column);
        if (workspaceState.get(`columns.${column}`) !== columns) {
          void workspaceState.update(`columns.${column}`, columns);
          void workspaceState.update('columns', columns);
        }
      },
      isMeasured: (column) => measured.has(column),
    };

    const { window, workspace, commands } = vscode;
    this.subscriptions.push(
      window.onDidChangeVisibleTextEditors(() => this.syncEditors()),
      window.onDidChangeActiveTextEditor(() => this.syncEditors()),
      window.tabGroups.onDidChangeTabs(() => this.syncEditors()),
      window.onDidChangeTextEditorSelection((e) => {
        this.update(e.textEditor);
        // Without a kind, it is only a consequence of an edit, possibly made by someone else.
        if (e.kind !== undefined) {
          this.views.get(e.textEditor)?.noticeInput();
        }
        this.check();
      }),
      window.onDidChangeTextEditorVisibleRanges(({ textEditor, visibleRanges }) => {
        this.observe(textEditor, visibleRanges);
        this.update(textEditor);
      }),
      window.onDidChangeTextEditorOptions((e) => {
        this.editorSettings.clear();
        this.update(e.textEditor);
      }),
      workspace.onDidChangeTextDocument((e) => {
        if (this.isSupported(e.document)) {
          this.documents.change(e);
          if (e.contentChanges.length > 0) {
            this.fillers.edit(e);
          }
          this.updateAll((editor) => editor.document === e.document);
        }
      }),
      this.fillers.onDidDeliver((document) => {
        for (const [editor, view] of this.views) {
          if (editor.document === document) {
            view.release();
          }
        }
      }),
      workspace.onDidOpenTextDocument(() => this.syncEditors()),
      workspace.onDidCloseTextDocument((d) => {
        this.documents.close(d);
        this.fillers.forget(d);
        this.leaders.delete(d);
      }),
      workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration(SECTION)) {
          this.applySettings();
        }
        if (e.affectsConfiguration('editor')) {
          this.editorSettings.clear();
          this.updateAll();
        }
      }),
      commands.registerCommand('parallax.toggle', () =>
        workspace
          .getConfiguration(SECTION)
          .update('enabled', !this.settings.enabled, vscode.ConfigurationTarget.Global),
      ),
      commands.registerCommand('parallax.addBadge', addBadge),
      commands.registerCommand(TOGGLE_TASK, toggleTask),
    );
    this.publishLanguages();
    this.registerProviders();
    this.syncEditors();
    this.checks = setInterval(() => {
      if (Date.now() - this.lastHover > HOVER_PAUSE) {
        this.check();
      }
    }, CHECK_INTERVAL);
  }

  dispose() {
    clearInterval(this.checks);
    clearTimeout(this.timer);
    this.providers?.dispose();
    this.fillers.dispose();
    for (const view of this.views.values()) {
      view.dispose();
    }
    this.types.dispose();
    for (const subscription of this.subscriptions) {
      subscription.dispose();
    }
  }

  private isSupported(document: vscode.TextDocument): boolean {
    return this.settings.languages.includes(document.languageId);
  }

  private publishLanguages() {
    void vscode.commands.executeCommand('setContext', 'parallax.languages', this.settings.languages);
  }

  private applySettings() {
    this.settings = readSettings();
    this.publishLanguages();
    const { invalidPatterns } = this.settings.badges;
    if (invalidPatterns.length > 0) {
      void vscode.window.showWarningMessage(
        vscode.l10n.t('Parallax: not a valid regular expression: {0}', invalidPatterns.join(', ')),
      );
    }
    for (const view of this.views.values()) {
      view.invalidate();
    }
    this.registerProviders();
    this.syncEditors();
  }

  private registerProviders() {
    this.providers?.dispose();
    const { enabled, features } = this.settings;
    const selector = this.settings.languages.map((language) => ({ language }));
    const providers: vscode.Disposable[] = [
      vscode.languages.registerHoverProvider(selector, {
        provideHover: () => {
          this.lastHover = Date.now();
          return undefined;
        },
      }),
    ];
    if (enabled && features.links) {
      providers.push(vscode.languages.registerDocumentLinkProvider(selector, new LinkProvider(this.documents)));
    }
    if (enabled && features.tables) {
      providers.push(vscode.languages.registerInlayHintsProvider(selector, this.fillers));
    }
    this.providers = vscode.Disposable.from(...providers);
  }

  /** Creates and drops views as editors come and go. */
  private syncEditors() {
    const visible = new Set(
      vscode.window.visibleTextEditors.filter((e) => e.viewColumn !== undefined && this.isSupported(e.document)),
    );
    for (const [editor, view] of this.views) {
      if (!visible.has(editor)) {
        view.dispose();
        this.views.delete(editor);
      }
    }
    const { activeTextEditor } = vscode.window;
    if (activeTextEditor && visible.has(activeTextEditor)) {
      this.leaders.set(activeTextEditor.document, activeTextEditor);
    }
    for (const editor of visible) {
      if (!this.views.has(editor)) {
        const view = new EditorView(
          editor,
          this.types,
          this.memory,
          this.fillers,
          () => this.update(editor),
          () => void this.shareWidth(editor, view),
        );
        this.views.set(editor, view);
        this.observe(editor, editor.visibleRanges);
      }
    }
    this.updateAll();
  }

  private updateAll(filter: (editor: vscode.TextEditor) => boolean = () => true) {
    for (const editor of this.views.keys()) {
      if (filter(editor)) {
        this.update(editor);
      }
    }
  }

  private observe(editor: vscode.TextEditor, ranges: readonly vscode.Range[]) {
    this.views.get(editor)?.observe(this.documents.get(editor.document), ranges, this.settingsOf(editor));
  }

  private check() {
    const { state, activeTextEditor: editor } = vscode.window;
    const view = editor && this.views.get(editor);
    if (view && state.focused && this.settings.enabled) {
      view.check(this.documents.get(editor.document), this.settingsOf(editor));
    }
  }

  /**
   * Only the active editor can be measured. The width of the others follows from it, as long as
   * they are next to each other.
   */
  private async shareWidth(editor: vscode.TextEditor, view: EditorView) {
    if (this.views.size < 2) {
      return;
    }
    const widths = groupWidths(await vscode.commands.executeCommand('vscode.getEditorLayout'));
    const width = widths[(editor.viewColumn ?? 0) - 1];
    if (width === undefined) {
      return;
    }
    for (const [other, otherView] of this.views) {
      const otherWidth = widths[(other.viewColumn ?? 0) - 1];
      if (other !== editor && otherWidth !== undefined) {
        otherView.assumeWidth(view.width + (otherWidth - width) / this.settingsOf(editor).cellWidth);
      }
    }
  }

  /** Typing fires several events at once; they are answered with a single update. */
  private update(editor: vscode.TextEditor) {
    if (!this.views.has(editor)) {
      return;
    }
    this.pending.add(editor);
    this.timer ??= setTimeout(() => this.flush(), 0);
  }

  private flush() {
    clearTimeout(this.timer);
    this.timer = undefined;
    const editors = new Set(this.pending);
    this.pending.clear();
    for (const editor of editors) {
      const { document } = editor;
      const leads = this.leaderOf(document) === editor;
      const changed = this.views
        .get(editor)
        ?.update(this.documents.get(document), this.settings, this.settingsOf(editor), isInDiff(editor), leads);
      if (changed) {
        this.updateAll((other) => other !== editor && other.document === document);
      }
    }
  }

  /** The editor that gets to decide where the rows of tables are broken. */
  private leaderOf(document: vscode.TextDocument): vscode.TextEditor | undefined {
    const leader = this.leaders.get(document);
    return leader && this.views.has(leader) ? leader : [...this.views.keys()].find((e) => e.document === document);
  }

  private settingsOf(editor: vscode.TextEditor): EditorSettings {
    const tabSize = typeof editor.options.tabSize === 'number' ? editor.options.tabSize : 4;
    const key = `${tabSize}|${editor.document.uri.toString()}`;
    let settings = this.editorSettings.get(key);
    if (!settings) {
      settings = readEditorSettings(editor.document, tabSize);
      this.editorSettings.set(key, settings);
    }
    return settings;
  }
}

/** Comparisons show the source as it is. */
function isInDiff(editor: vscode.TextEditor): boolean {
  const uri = editor.document.uri.toString();
  return vscode.window.tabGroups.all.some((group) => {
    const input = group.activeTab?.input;
    return (
      group.viewColumn === editor.viewColumn &&
      input instanceof vscode.TabInputTextDiff &&
      (input.original.toString() === uri || input.modified.toString() === uri)
    );
  });
}
