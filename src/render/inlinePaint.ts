import { IMAGE_ICON, InlineMarks, type Span, Style, visitInline } from '../markdown/inline';
import type { NodeRef } from '../markdown/parser';
import type { BadgeMatch } from '../markdown/badges';
import { add, glyphKind, glyphLen, graphemes, len, needsBox, type Len } from '../text/metrics';
import type { Canvas } from './paint';
import { badgeCap, type StyleKey } from './styles';
import { PILL_PAD } from './theme';

const STYLE_TYPES: readonly (readonly [Style, StyleKey])[] = [
  [Style.Bold, 'bold'],
  [Style.Italic, 'italic'],
  [Style.Strike, 'strike'],
  [Style.Code, 'code'],
  [Style.Mark, 'mark'],
  [Style.Link, 'link'],
  [Style.Image, 'image'],
  [Style.Footnote, 'footnote'],
  [Style.Dim, 'dim'],
];

/** The icon font of the editor and the space it takes up. */
export const ICON_EM = 1.35;
export const ICON_CSS = `font-family:codicon;font-weight:normal;font-style:normal;display:inline-block;width:${ICON_EM}em;height:1em;line-height:1;vertical-align:-.15em;text-align:left;text-decoration:none;`;

const LINKS = new Set(['Link', 'Image', 'Autolink', 'URL', 'WikiLink', 'FootnoteReference']);

/** Records how to display a node, unless the settings ask for that kind of syntax to be left alone. */
export function collectInline(canvas: Canvas, node: NodeRef, marks: InlineMarks, rendered = false): boolean {
  const { links, emphasis } = canvas.input.features;
  if (LINKS.has(node.name) ? links : emphasis) {
    return visitInline(node, canvas.doc, marks, rendered);
  }
  const ignored = new InlineMarks();
  const descend = visitInline(node, canvas.doc, ignored, rendered);
  marks.opaque.push(...ignored.opaque);
  return descend;
}

/** Decorates source text in place. */
export function paintInline(canvas: Canvas, marks: InlineMarks) {
  for (const { from, to, style } of marks.styles) {
    for (const [flag, type] of STYLE_TYPES) {
      if (style & flag) {
        canvas.add(type, from, to);
      }
    }
  }
  for (const { from, to, owner, pad } of marks.hidden) {
    if (!canvas.isRevealed(owner)) {
      canvas.add(pad === 'start' ? 'codeStart' : pad === 'end' ? 'codeEnd' : 'hide', from, to);
    }
  }
  for (const { at, text, owner } of marks.substitutes) {
    if (canvas.isRevealed(owner) || !text.startsWith(IMAGE_ICON)) {
      continue;
    }
    canvas.before('overlay', at, { text: IMAGE_ICON, css: `${ICON_CSS}color:var(--vscode-textLink-foreground);` });
    if (text.length > 1) {
      canvas.after('overlay', at, { text: text.slice(1), css: 'color:var(--vscode-textLink-foreground);' });
    }
  }
}

/** Finds the badges in a stretch of source, leaving out code, URLs and hidden syntax. */
export function badgesIn(canvas: Canvas, from: number, to: number, marks: InlineMarks): BadgeMatch[] {
  if (canvas.input.badges.isEmpty) {
    return [];
  }
  const overlaps = (span: Span, badge: BadgeMatch) => span.from < badge.to && span.to > badge.from;
  return canvas.input.badges
    .find(canvas.doc.text.slice(from, to), from)
    .filter((b) => !marks.opaque.some((s) => overlaps(s, b)) && !marks.hidden.some((s) => overlaps(s, b)));
}

export function paintBadge(canvas: Canvas, badge: BadgeMatch) {
  const shape = canvas.input.badgeShape;
  canvas.add(`badge:${shape}:${badge.color}`, badge.from, badge.to);
  // Pseudo elements in the same place come in the order "before", "after". Using them the other
  // way round here keeps the ends of the badge next to it when a table cell is padded as well.
  canvas.after('overlay', badge.from, { css: badgeCap(badge.color, shape, 'left') });
  canvas.before('overlay', badge.to, { css: badgeCap(badge.color, shape, 'right') });
}

/** Length of source text as `paintInline` displays it. */
export function displayedLength(
  canvas: Canvas,
  from: number,
  to: number,
  marks: InlineMarks,
  badges: readonly BadgeMatch[],
): Len {
  const { text } = canvas.doc;
  const pad = len(0, PILL_PAD);
  let total = len(0);
  let at = from;
  const hidden = marks.hidden
    .filter((h) => h.from >= from && h.to <= to && !canvas.isRevealed(h.owner))
    .sort((a, b) => a.from - b.from);
  const addText = (end: number) => {
    for (const g of graphemes(text.slice(at, end))) {
      total = add(total, glyphLen(glyphKind(g), canvas.metrics));
    }
  };
  for (const h of hidden) {
    if (h.from < at) {
      continue;
    }
    addText(h.from);
    at = h.to;
    if (h.pad) {
      total = add(total, pad);
    }
  }
  addText(to);
  for (const b of badges) {
    if (b.from >= from && b.to <= to) {
      total = add(total, pad, pad);
    }
  }
  for (const s of marks.substitutes) {
    if (s.at >= from && s.at < to && s.text.startsWith(IMAGE_ICON) && !canvas.isRevealed(s.owner)) {
      total = add(total, len(0, ICON_EM));
      for (const g of graphemes(s.text.slice(1))) {
        total = add(total, glyphLen(glyphKind(g), canvas.metrics));
      }
    }
  }
  return total;
}

/** Gives glyphs of unknown width a box of known width. */
export function paintBoxes(canvas: Canvas, from: number, to: number) {
  let at = from;
  for (const g of graphemes(canvas.doc.text.slice(from, to))) {
    const kind = glyphKind(g);
    if (needsBox(kind)) {
      canvas.add(kind === 'emoji' ? 'emojiBox' : 'looseBox', at, at + g.length);
    }
    at += g.length;
  }
}
