import type { MarkdownDocument, NodeRef } from './parser';

export const enum Style {
  None = 0,
  Bold = 1 << 0,
  Italic = 1 << 1,
  Strike = 1 << 2,
  Code = 1 << 3,
  Link = 1 << 4,
  Mark = 1 << 5,
  Dim = 1 << 6,
  Footnote = 1 << 7,
  Image = 1 << 8,
}

export interface Span {
  readonly from: number;
  readonly to: number;
}

export interface StyledSpan extends Span {
  readonly style: Style;
}

/** Syntax that disappears unless the cursor touches the element it belongs to. */
export interface HiddenSpan extends Span {
  readonly owner: Span;
  /** Backticks turn into the padding of the code pill instead of vanishing. */
  readonly pad?: 'start' | 'end';
}

/** Text shown in place of the source, e.g. an icon in front of an image. */
export interface Substitute {
  readonly at: number;
  readonly text: string;
  readonly style: Style;
  readonly owner: Span;
}

/** What to do with the inline syntax of some part of the document. */
export class InlineMarks {
  readonly styles: StyledSpan[] = [];
  readonly hidden: HiddenSpan[] = [];
  readonly substitutes: Substitute[] = [];
  /** Regions in which words must not become badges. */
  readonly opaque: Span[] = [];
}

const ENTITIES: Record<string, string> = {
  '&nbsp;': '\u00a0',
  '&lt;': '<',
  '&gt;': '>',
  '&amp;': '&',
  '&quot;': '"',
  '&#124;': '|',
  '&vert;': '|',
};

const SIMPLE: Record<string, Style> = {
  StrongEmphasis: Style.Bold,
  Emphasis: Style.Italic,
  Strikethrough: Style.Strike,
  Highlight: Style.Mark,
};

const MARKS = new Set(['EmphasisMark', 'StrikethroughMark', 'HighlightMark']);

export const LINE_BREAK = '\n';

/**
 * Records how to display one inline node. Returns whether its children are of interest.
 * `rendered` is set for table cells, which are drawn from scratch and can substitute freely.
 */
export function visitInline(node: NodeRef, doc: MarkdownDocument, marks: InlineMarks, rendered = false): boolean {
  const { name, from, to } = node;
  const simple = SIMPLE[name];
  if (simple !== undefined) {
    marks.styles.push({ from, to, style: simple });
    return true;
  }
  if (MARKS.has(name)) {
    const parent = node.node.parent;
    marks.hidden.push({ from, to, owner: parent ? { from: parent.from, to: parent.to } : { from, to } });
    return false;
  }
  switch (name) {
    case 'InlineCode': {
      const first = node.node.firstChild;
      const last = node.node.lastChild;
      marks.opaque.push({ from, to });
      if (first && last && last.from > first.to) {
        const owner = { from, to };
        marks.styles.push({ from: first.to, to: last.from, style: Style.Code });
        hideFence(marks, first, owner, 'start');
        hideFence(marks, last, owner, 'end');
      }
      return false;
    }
    case 'Link':
      return visitLink(node, doc, marks);
    case 'Image':
      visitImage(node, doc, marks);
      return false;
    case 'Autolink':
      marks.styles.push({ from: from + 1, to: to - 1, style: Style.Link });
      marks.hidden.push({ from, to: from + 1, owner: { from, to } }, { from: to - 1, to, owner: { from, to } });
      marks.opaque.push({ from, to });
      return false;
    case 'URL':
      marks.opaque.push({ from, to });
      if (rendered) {
        marks.styles.push({ from, to, style: Style.Link });
      }
      return false;
    case 'WikiLink': {
      const owner = { from, to };
      const target = node.node.getChild('WikiLinkTarget');
      const separators = node.node.getChildren('WikiLinkMark');
      const textFrom = separators.length === 3 ? separators[1].to : (target?.from ?? from + 2);
      marks.hidden.push({ from, to: textFrom, owner }, { from: to - 2, to, owner });
      marks.styles.push({ from: textFrom, to: to - 2, style: Style.Link });
      return false;
    }
    case 'FootnoteReference': {
      const owner = { from, to };
      marks.styles.push({ from: from + 2, to: to - 1, style: Style.Footnote });
      marks.hidden.push({ from, to: from + 2, owner }, { from: to - 1, to, owner });
      marks.opaque.push(owner);
      return false;
    }
    case 'Escape':
      marks.hidden.push({ from, to: from + 1, owner: { from, to } });
      return false;
    case 'Entity': {
      const text = ENTITIES[doc.slice(node)];
      if (rendered && text) {
        marks.hidden.push({ from, to, owner: { from, to } });
        marks.substitutes.push({ at: from, text, style: Style.None, owner: { from, to } });
      }
      return false;
    }
    case 'HTMLTag':
      marks.opaque.push({ from, to });
      if (rendered) {
        marks.hidden.push({ from, to, owner: { from, to } });
        if (/^<br\s*\/?>$/i.test(doc.slice(node))) {
          marks.substitutes.push({ at: from, text: LINE_BREAK, style: Style.None, owner: { from, to } });
        }
      } else {
        marks.styles.push({ from, to, style: Style.Dim });
      }
      return false;
    case 'Comment':
      marks.opaque.push({ from, to });
      if (rendered) {
        marks.hidden.push({ from, to, owner: { from, to } });
      }
      return false;
    default:
      return true;
  }
}

function hideFence(marks: InlineMarks, fence: Span, owner: Span, pad: 'start' | 'end') {
  const { from, to } = fence;
  if (pad === 'start') {
    if (to - from > 1) {
      marks.hidden.push({ from, to: to - 1, owner });
    }
    marks.hidden.push({ from: to - 1, to, owner, pad });
  } else {
    marks.hidden.push({ from, to: from + 1, owner, pad });
    if (to - from > 1) {
      marks.hidden.push({ from: from + 1, to, owner });
    }
  }
}

function visitLink(node: NodeRef, doc: MarkdownDocument, marks: InlineMarks): boolean {
  const { from, to } = node;
  const [open, close] = node.node.getChildren('LinkMark');
  if (!open || !close || close.from <= open.to) {
    return true;
  }
  if (!linkTarget(node, doc)) {
    // `[text]` without a matching definition is plain text.
    return true;
  }
  const owner = { from, to };
  marks.hidden.push({ from, to: open.to, owner }, { from: close.from, to, owner });
  marks.styles.push({ from: open.to, to: close.from, style: Style.Link });
  marks.opaque.push({ from: close.from, to });
  return true;
}

/** The destination of a `Link` or `Image` node, or undefined if it is not actually a link. */
export function linkTarget(node: NodeRef, doc: MarkdownDocument): string | undefined {
  const url = node.node.getChild('URL');
  if (url) {
    return doc.slice(url).replace(/^<|>$/g, '');
  }
  const marks = node.node.getChildren('LinkMark');
  if (marks.length < 2) {
    return undefined;
  }
  const label = node.node.getChild('LinkLabel');
  const explicit = label ? doc.slice(label).slice(1, -1).trim() : '';
  return doc.definition(explicit || doc.text.slice(marks[0].to, marks[1].from));
}

function visitImage(node: NodeRef, doc: MarkdownDocument, marks: InlineMarks) {
  const { from, to } = node;
  const owner = { from, to };
  const target = linkTarget(node, doc);
  const [open, close] = node.node.getChildren('LinkMark');
  marks.opaque.push(owner);
  if (!target || !open || !close) {
    return;
  }
  if (close.from > open.to) {
    marks.hidden.push({ from, to: open.to, owner }, { from: close.from, to, owner });
    marks.styles.push({ from: open.to, to: close.from, style: Style.Image });
    marks.substitutes.push({ at: from, text: IMAGE_ICON, style: Style.Image, owner });
  } else {
    marks.hidden.push({ from, to, owner });
    marks.substitutes.push({ at: from, text: `${IMAGE_ICON}${fileName(target)}`, style: Style.Image, owner });
  }
}

/** Placeholder that the painters draw with the icon font. */
export const IMAGE_ICON = '\ueaea';

function fileName(target: string): string {
  const path = target.replace(/[?#].*$/, '');
  try {
    return decodeURIComponent(path.slice(path.lastIndexOf('/') + 1)) || target;
  } catch {
    return target;
  }
}
