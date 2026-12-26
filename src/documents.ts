import type * as vscode from 'vscode';
import { MarkdownDocument } from './markdown/parser';

/** Parsed documents, updated incrementally while they are being edited. */
export class DocumentStore {
  private readonly documents = new Map<string, { version: number; parsed: MarkdownDocument }>();

  get(document: vscode.TextDocument): MarkdownDocument {
    const key = document.uri.toString();
    const entry = this.documents.get(key);
    if (entry && entry.version === document.version) {
      return entry.parsed;
    }
    const parsed = MarkdownDocument.parse(document.getText());
    this.documents.set(key, { version: document.version, parsed });
    return parsed;
  }

  change(event: vscode.TextDocumentChangeEvent) {
    const { document, contentChanges } = event;
    const key = document.uri.toString();
    const entry = this.documents.get(key);
    if (!entry || contentChanges.length === 0) {
      return;
    }
    const parsed = entry.parsed.update(
      document.getText(),
      contentChanges.map(({ range, text }) => ({
        startLine: range.start.line,
        startCharacter: range.start.character,
        endLine: range.end.line,
        endCharacter: range.end.character,
        text,
      })),
    );
    this.documents.set(key, { version: document.version, parsed });
  }

  close(document: vscode.TextDocument) {
    this.documents.delete(document.uri.toString());
  }
}
