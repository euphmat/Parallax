import * as vscode from 'vscode';
import type { DocumentStore } from '../documents';
import { linkTarget } from '../markdown/inline';
import { headingLine } from '../markdown/headings';
import { MarkdownDocument } from '../markdown/parser';
import { TOGGLE_TASK } from './tasks';

/** A link whose destination is only looked up when it is followed. */
class LazyLink extends vscode.DocumentLink {
  constructor(
    range: vscode.Range,
    /** The file, or the name of a page as in a wiki link. */
    readonly file: vscode.Uri | string,
    readonly heading: string,
  ) {
    super(range);
  }
}

/**
 * The built-in Markdown support puts links on the URL, which is hidden here. This adds links to
 * the visible text and makes check boxes clickable.
 */
export class LinkProvider implements vscode.DocumentLinkProvider {
  constructor(private readonly documents: DocumentStore) {}

  provideDocumentLinks(document: vscode.TextDocument): vscode.DocumentLink[] {
    const doc = this.documents.get(document);
    const links: vscode.DocumentLink[] = [];
    const rangeOf = (from: number, to: number) =>
      new vscode.Range(positionAt(doc, from), positionAt(doc, to));
    doc.tree.iterate({
      enter(node) {
        if (node.name === 'Link' || node.name === 'Image') {
          const target = linkTarget(node, doc);
          const [open, close] = node.node.getChildren('LinkMark');
          if (target !== undefined && open && close && close.from > open.to) {
            const link = linkTo(rangeOf(open.to, close.from), document, target);
            if (link) {
              link.tooltip = target;
              links.push(link);
            }
          }
        } else if (node.name === 'WikiLink') {
          const target = node.node.getChild('WikiLinkTarget');
          if (target) {
            const [page, heading = ''] = doc.slice(target).split('#', 2);
            links.push(new LazyLink(rangeOf(node.from + 2, node.to - 2), page.trim() || document.uri, heading));
          }
        } else if (node.name === 'TaskMarker') {
          const line = doc.lineAt(node.from);
          const args = encodeURIComponent(JSON.stringify([line]));
          const mark = node.node.parent?.parent?.getChild('ListMark');
          const link = new vscode.DocumentLink(
            rangeOf(mark?.from ?? node.from, node.to),
            vscode.Uri.parse(`command:${TOGGLE_TASK}?${args}`),
          );
          link.tooltip = vscode.l10n.t('Toggle task');
          links.push(link);
        }
      },
    });
    return links;
  }

  async resolveDocumentLink(link: vscode.DocumentLink): Promise<vscode.DocumentLink> {
    if (link instanceof LazyLink) {
      const file = typeof link.file === 'string' ? await findPage(link.file) : link.file;
      link.target = file && link.heading ? await atHeading(file, link.heading) : file;
    }
    return link;
  }
}

async function findPage(page: string): Promise<vscode.Uri | undefined> {
  const name = page.replace(/[[\]{}*?\\]/g, '?');
  const pattern = /\.\w+$/.test(name) ? `**/${name}` : `**/${name}.{md,markdown}`;
  const [file] = await vscode.workspace.findFiles(pattern, '**/node_modules/**', 1);
  return file;
}

/** Adds the line of a heading, which is the only kind of position the editor understands. */
async function atHeading(file: vscode.Uri, heading: string): Promise<vscode.Uri> {
  try {
    const document = await vscode.workspace.openTextDocument(file);
    const line = headingLine(MarkdownDocument.parse(document.getText()), heading);
    return line === undefined ? file : file.with({ fragment: `L${line + 1}` });
  } catch {
    // Not a text file, or it does not exist. Opening it tells the user.
    return file;
  }
}

function positionAt(doc: MarkdownDocument, offset: number): vscode.Position {
  const line = doc.lineAt(offset);
  return new vscode.Position(line, offset - doc.lineStart(line));
}

function linkTo(range: vscode.Range, document: vscode.TextDocument, target: string): vscode.DocumentLink | undefined {
  if (/^[a-z][a-z0-9+.-]+:/i.test(target)) {
    return /^(https?|mailto|file):/i.test(target) ? new vscode.DocumentLink(range, vscode.Uri.parse(target)) : undefined;
  }
  const [path, heading] = splitFragment(target);
  if (!path) {
    return new LazyLink(range, document.uri, heading);
  }
  if (path.startsWith('/')) {
    const folder = vscode.workspace.getWorkspaceFolder(document.uri);
    return folder && new LazyLink(range, vscode.Uri.joinPath(folder.uri, path), heading);
  }
  return document.isUntitled ? undefined : new LazyLink(range, vscode.Uri.joinPath(document.uri, '..', path), heading);
}

function splitFragment(target: string): [string, string] {
  const [path, fragment = ''] = target.split('#', 2);
  try {
    return [decodeURIComponent(path), decodeURIComponent(fragment)];
  } catch {
    return [path, fragment];
  }
}
