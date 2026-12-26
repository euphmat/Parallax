import type { BadgeMatch } from '../markdown/badges';
import { IMAGE_ICON, InlineMarks, LINE_BREAK, type Span, Style, visitInline } from '../markdown/inline';
import type { NodeRef } from '../markdown/parser';
import { add, glyphKind, glyphLen, graphemes, len, type Len, measure, needsBox, ZERO } from '../text/metrics';
import type { Canvas } from './paint';
import type { StyleKey } from './styles';
import { ACCENT, ICON_EM, PILL_PAD } from './theme';

const STYLE_TYPES: readonly (readonly [Style, StyleKey])[] = [
  [Style.Bold, 'bold'],
  [Style.Italic, 'italic'],
  [Style.Strike, 'strike'],
  [Style.Code, 'code'],
  [Style.Mark, 'mark'],
  [Style.Link, 'link'],
  [Style.Image, 'accent'],
  [Style.Footnote, 'accent'],
  [Style.Dim, 'dim'],
];

/** For the icon font of the editor. */
export const ICON_CSS = `font-family:codicon;font-weight:normal;font-style:normal;display:inline-block;width:${ICON_EM}em;height:1em;line-height:1;vertical-align:-.15em;text-align:left;text-decoration:none;`;

const LINKS = new Set(['Link', 'Image', 'Autolink', 'URL', 'WikiLink', 'FootnoteReference']);

/** Records how to display a node, unless the settings ask for that kind of syntax to be left alone. */
export function collectInline(canvas: Canvas, node: NodeRef, marks: InlineMarks, inTable = false): boolean {
  const { links, emphasis } = canvas.input.features;
  if (LINKS.has(node.name) ? links : emphasis) {
    return visitInline(node, canvas.doc, marks, inTable);
  }
  const ignored = new InlineMarks();
  const descend = visitInline(node, canvas.doc, ignored, inTable);
  marks.opaque.push(...ignored.opaque);
  return descend;
}

function paintStyles(canvas: Canvas, marks: InlineMarks) {
  for (const { from, to, style } of marks.styles) {
    for (const [flag, type] of STYLE_TYPES) {
      if (style & flag) {
        canvas.add(type, from, to);
      }
    }
  }
}

/** Decorates text. The characters of the syntax stay visible but step back. */
export function paintInline(canvas: Canvas, marks: InlineMarks) {
  paintStyles(canvas, marks);
  for (const { from, to, pad } of marks.hidden) {
    canvas.add('syntax', from, to);
    if (pad) {
      canvas.add(pad === 'start' ? 'codeStart' : 'codeEnd', from, to);
    }
  }
}

/** Decorates the text of a table cell, without the syntax except where the cursor is. */
export function paintHiding(canvas: Canvas, marks: InlineMarks) {
  paintStyles(canvas, marks);
  for (const { from, to, owner, pad } of marks.hidden) {
    if (canvas.isRevealed(owner)) {
      canvas.add('syntax', from, to);
    } else {
      canvas.add(pad === 'start' ? 'codePadStart' : pad === 'end' ? 'codePadEnd' : 'hide', from, to);
    }
  }
  for (const { at, text, owner } of marks.substitutes) {
    if (canvas.isRevealed(owner)) {
      continue;
    }
    // Behind the hidden characters, because pseudo elements next to them would be hidden as well.
    const place = marks.hidden.find((h) => h.from === at)?.to ?? at;
    if (text.startsWith(IMAGE_ICON)) {
      canvas.before('overlay', place, { text: IMAGE_ICON, css: `${ICON_CSS}color:${ACCENT};` });
      if (text.length > 1) {
        canvas.after('overlay', place, { text: text.slice(1), css: `color:${ACCENT};` });
      }
    } else if (text !== LINE_BREAK) {
      canvas.before('overlay', place, { text, css: '' });
    }
  }
}

/** Finds the badges in a stretch of source, leaving out code, URLs and syntax. */
export function badgesIn(canvas: Canvas, from: number, to: number, marks: InlineMarks): BadgeMatch[] {
  if (canvas.input.badges.isEmpty) {
    return [];
  }
  const overlaps = (span: Span, badge: BadgeMatch) => span.from < badge.to && span.to > badge.from;
  return canvas.input.badges
    .find(canvas.doc.text.slice(from, to), from)
    .filter((b) => !marks.opaque.some((s) => overlaps(s, b)) && !marks.hidden.some((s) => overlaps(s, b)));
}

/** The ends have styles of their own because of the round corners and the space next to the text. */
export function paintBadge(canvas: Canvas, { from, to, color }: BadgeMatch) {
  const shape = canvas.input.badgeShape;
  const glyphs = graphemes(canvas.doc.text.slice(from, to));
  if (glyphs.length === 1) {
    canvas.add(`badge:only:${shape}:${color}`, from, to);
    return;
  }
  const left = from + glyphs[0].length;
  const right = to - glyphs[glyphs.length - 1].length;
  canvas.add(`badge:left:${shape}:${color}`, from, left);
  canvas.add(`badge:middle:${shape}:${color}`, left, right);
  canvas.add(`badge:right:${shape}:${color}`, right, to);
}

/** Length of some text of a table cell as it is displayed. */
export function displayedLength(
  canvas: Canvas,
  from: number,
  to: number,
  marks: InlineMarks,
  badges: readonly BadgeMatch[],
): Len {
  if (to <= from) {
    return ZERO;
  }
  const { doc, metrics } = canvas;
  let total = ZERO;
  let at = from;
  const addText = (end: number) => {
    for (const g of graphemes(doc.text.slice(at, end))) {
      total = add(total, glyphLen(glyphKind(g), metrics));
    }
  };
  const hidden = marks.hidden
    .filter((h) => h.from < to && h.to > from && !canvas.isRevealed(h.owner))
    .sort((a, b) => a.from - b.from);
  for (const h of hidden) {
    if (h.from > at) {
      addText(h.from);
    }
    at = Math.max(at, Math.min(h.to, to));
    if (h.pad && h.from >= from) {
      total = add(total, len(0, PILL_PAD));
    }
  }
  addText(to);
  const starts = (offset: number) => offset >= from && offset < to;
  for (const b of badges) {
    const pads = Number(starts(b.from)) + Number(starts(b.to - 1));
    total = add(total, len(0, pads * PILL_PAD));
  }
  for (const { at: offset, text, owner } of marks.substitutes) {
    if (starts(offset) && !canvas.isRevealed(owner)) {
      const hasIcon = text.startsWith(IMAGE_ICON);
      const rest = hasIcon ? text.slice(1) : text.replace(LINE_BREAK, '');
      total = add(total, len(0, hasIcon ? ICON_EM : 0), measure(rest, metrics));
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
