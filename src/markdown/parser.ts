import { type SyntaxNodeRef, type Tree, TreeFragment, type ChangedRange } from '@lezer/common';
import { parser as commonmark, GFM, type MarkdownConfig, type DelimiterType } from '@lezer/markdown';

const Highlight: DelimiterType = { resolve: 'Highlight', mark: 'HighlightMark' };

/** Syntax beyond GFM that is common in notes: `==mark==`, `[[wiki links]]` and `[^footnotes]`. */
const Extras: MarkdownConfig = {
  defineNodes: ['Highlight', 'HighlightMark', 'WikiLink', 'WikiLinkMark', 'WikiLinkTarget', 'FootnoteReference'],
  parseInline: [
    {
      name: 'Highlight',
      parse(cx, next, pos) {
        if (next !== 61 /* = */ || cx.char(pos + 1) !== 61 || cx.char(pos + 2) === 61 || cx.char(pos - 1) === 61) {
          return -1;
        }
        const before = cx.slice(pos - 1, pos);
        const after = cx.slice(pos + 2, pos + 3);
        return cx.addDelimiter(Highlight, pos, pos + 2, !/^\s?$/.test(after), !/^\s?$/.test(before));
      },
      after: 'Emphasis',
    },
    {
      name: 'WikiLink',
      parse(cx, next, pos) {
        if (next !== 91 /* [ */ || cx.char(pos + 1) !== 91) {
          return -1;
        }
        const match = /^\[\[([^\[\]|\n]+)(?:(\\?\|)([^\[\]\n]+))?\]\]/.exec(cx.slice(pos, cx.end));
        if (!match) {
          return -1;
        }
        const end = pos + match[0].length;
        const children = [cx.elt('WikiLinkMark', pos, pos + 2)];
        const target = pos + 2 + match[1].length;
        children.push(cx.elt('WikiLinkTarget', pos + 2, target));
        if (match[2]) {
          children.push(cx.elt('WikiLinkMark', target, target + match[2].length));
        }
        children.push(cx.elt('WikiLinkMark', end - 2, end));
        return cx.addElement(cx.elt('WikiLink', pos, end, children));
      },
      before: 'Link',
    },
    {
      name: 'FootnoteReference',
      parse(cx, next, pos) {
        if (next !== 91 || cx.char(pos + 1) !== 94 /* ^ */) {
          return -1;
        }
        const match = /^\[\^[^\s\[\]]+\]/.exec(cx.slice(pos, cx.end));
        return match ? cx.addElement(cx.elt('FootnoteReference', pos, pos + match[0].length)) : -1;
      },
      before: 'Link',
    },
  ],
};

const parser = commonmark.configure([GFM, Extras]);

export interface TextChange {
  readonly startLine: number;
  readonly startCharacter: number;
  readonly endLine: number;
  readonly endCharacter: number;
  readonly text: string;
}

/** A parsed snapshot of a document. Offsets refer to `text`, which always uses `\n`. */
export class MarkdownDocument {
  private constructor(
    readonly text: string,
    readonly tree: Tree,
    /** Offset just past the YAML front matter, or 0. */
    readonly frontMatterEnd: number,
    private readonly fragments: readonly TreeFragment[],
    private readonly lineStarts: readonly number[],
  ) {}

  private definitions: Set<string> | undefined;

  static parse(text: string): MarkdownDocument {
    return MarkdownDocument.create(normalize(text), []);
  }

  /** Reparses after an edit, reusing whatever the edit did not touch. */
  update(text: string, changes: readonly TextChange[]): MarkdownDocument {
    const next = normalize(text);
    if (changes.length !== 1) {
      return MarkdownDocument.create(next, []);
    }
    const [change] = changes;
    const fromA = this.offsetAt(change.startLine, change.startCharacter);
    const toA = this.offsetAt(change.endLine, change.endCharacter);
    const inserted = normalize(change.text).length;
    if (this.text.length - (toA - fromA) + inserted !== next.length) {
      return MarkdownDocument.create(next, []);
    }
    const range: ChangedRange = { fromA, toA, fromB: fromA, toB: fromA + inserted };
    if (fromA < this.frontMatterEnd || frontMatterLength(next) !== this.frontMatterEnd) {
      return MarkdownDocument.create(next, []);
    }
    return MarkdownDocument.create(next, TreeFragment.applyChanges(this.fragments, [range]));
  }

  private static create(text: string, reusable: readonly TreeFragment[]): MarkdownDocument {
    const start = frontMatterLength(text);
    // Blank out the front matter instead of cutting it off, so that offsets stay the same.
    const body = start > 0 ? text.slice(0, start).replace(/[^\n]/g, ' ') + text.slice(start) : text;
    const tree = parser.parse(body, reusable);
    const lineStarts = [0];
    for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) {
      lineStarts.push(i + 1);
    }
    return new MarkdownDocument(text, tree, start, TreeFragment.addTree(tree), lineStarts);
  }

  get lineCount(): number {
    return this.lineStarts.length;
  }

  lineAt(offset: number): number {
    let low = 0;
    let high = this.lineStarts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (this.lineStarts[mid] <= offset) {
        low = mid;
      } else {
        high = mid - 1;
      }
    }
    return low;
  }

  lineStart(line: number): number {
    return this.lineStarts[Math.max(0, Math.min(line, this.lineStarts.length - 1))];
  }

  lineEnd(line: number): number {
    return line + 1 < this.lineStarts.length ? this.lineStarts[line + 1] - 1 : this.text.length;
  }

  lineText(line: number): string {
    return this.text.slice(this.lineStart(line), this.lineEnd(line));
  }

  offsetAt(line: number, character: number): number {
    if (line >= this.lineStarts.length) {
      return this.text.length;
    }
    return Math.min(this.lineStarts[line] + character, this.lineEnd(line));
  }

  /** Whether `[label]: target` exists. The parser accepts `[any text]` as a link otherwise. */
  isDefined(label: string): boolean {
    if (!this.definitions) {
      this.definitions = new Set();
      for (const match of this.text.matchAll(/^ {0,3}\[([^\[\]\n]+)\]:/gm)) {
        this.definitions.add(normalizeLabel(match[1]));
      }
    }
    return this.definitions.has(normalizeLabel(label));
  }

  definition(label: string): string | undefined {
    const wanted = normalizeLabel(label);
    for (const match of this.text.matchAll(/^ {0,3}\[([^\[\]\n]+)\]:[ \t]*(?:<([^>\n]*)>|(\S+))/gm)) {
      if (normalizeLabel(match[1]) === wanted) {
        return match[2] ?? match[3];
      }
    }
    return undefined;
  }

  slice(node: { from: number; to: number }): string {
    return this.text.slice(node.from, node.to);
  }
}

export type NodeRef = SyntaxNodeRef;

function normalizeLabel(label: string): string {
  return label.trim().replace(/\s+/g, ' ').toLowerCase();
}

function normalize(text: string): string {
  return text.includes('\r') ? text.replace(/\r\n?/g, '\n') : text;
}

const FRONT_MATTER = /^---[ \t]*\n(?:[^\n]*\n)*?(?:---|\.\.\.)[ \t]*(?:\n|$)/;

function frontMatterLength(text: string): number {
  if (!text.startsWith('---')) {
    return 0;
  }
  const match = FRONT_MATTER.exec(text);
  // `---` followed by prose is a thematic break, not metadata.
  return match && (/^[\w"'-][^\n]*:/m.test(match[0]) || /^---[ \t]*\n(?:---|\.\.\.)/.test(match[0])) ? match[0].length : 0;
}
