import * as vscode from 'vscode';

/**
 * Makes table rows higher than their source.
 *
 * Extensions cannot change the height of a line. But inlay hints count as text when the editor
 * wraps lines, so a hint made of blanks at the end of a line adds as many visual lines as needed.
 * Hints belong to a document: if it is open several times, one of the editors decides.
 */
export class Spacers implements vscode.InlayHintsProvider, vscode.Disposable {
  private readonly documents = new Map<string, Map<number, string>>();
  private readonly emitter = new vscode.EventEmitter<void>();
  readonly onDidChangeInlayHints = this.emitter.event;

  /** `flush` is called to bring the blanks up to date before they are handed out. */
  constructor(private readonly flush: () => void) {}

  get(document: vscode.TextDocument): ReadonlyMap<number, string> {
    return this.documents.get(document.uri.toString()) ?? new Map();
  }

  /** Replaces the blanks in a range of lines. Returns whether anything changed. */
  set(document: vscode.TextDocument, first: number, last: number, spacers: ReadonlyMap<number, string>): boolean {
    const key = document.uri.toString();
    const current = this.documents.get(key) ?? new Map<number, string>();
    let changed = false;
    for (let line = first; line <= last; line++) {
      const next = spacers.get(line);
      if (current.get(line) === next) {
        continue;
      }
      changed = true;
      if (next) {
        current.set(line, next);
      } else {
        current.delete(line);
      }
    }
    this.documents.set(key, current);
    if (changed) {
      this.emitter.fire();
    }
    return changed;
  }

  /** To be called when the lines of a document have changed; the editor asks for new hints by itself. */
  forget(document: vscode.TextDocument) {
    this.documents.delete(document.uri.toString());
  }

  provideInlayHints(document: vscode.TextDocument, range: vscode.Range): vscode.InlayHint[] {
    this.flush();
    const hints: vscode.InlayHint[] = [];
    for (const [line, text] of this.get(document)) {
      if (line >= range.start.line && line <= range.end.line && line < document.lineCount) {
        hints.push(new vscode.InlayHint(document.lineAt(line).range.end, text));
      }
    }
    return hints;
  }

  dispose() {
    this.emitter.dispose();
  }
}
