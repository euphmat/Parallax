import { cells, glyphKind, glyphLen, graphemes, type FontMetrics, type Len } from './metrics';

/** A piece of cell text with a uniform style. */
export interface Run<S> {
  readonly text: string;
  readonly style: S;
  /** Glued runs (badges, code) keep their padding with their first and last glyph. */
  readonly pad?: number;
}

export interface Glyph<S> {
  readonly text: string;
  readonly len: Len;
  readonly run: Run<S>;
  readonly first: boolean;
  readonly last: boolean;
}

const NO_LINE_START = new Set('、。，．・：；？！゛゜ヽヾゝゞ々ー）］｝」』】〉》〕…‥ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ%,.!?:;)]}’”');
const NO_LINE_END = new Set('（［｛「『【〈《〔([{‘“');

export function toGlyphs<S>(runs: readonly Run<S>[], m: FontMetrics): Glyph<S>[] {
  const result: Glyph<S>[] = [];
  for (const run of runs) {
    const parts = graphemes(run.text.replace(/\t/g, ' '));
    const pad = run.pad ?? 0;
    parts.forEach((text, i) => {
      const l = glyphLen(glyphKind(text), m);
      const first = i === 0;
      const last = i === parts.length - 1;
      const extra = (first ? pad : 0) + (last ? pad : 0);
      result.push({ text, run, first, last, len: extra > 0 ? { ...l, em: l.em + extra } : l });
    });
  }
  return result;
}

export function lengthOf<S>(glyphs: readonly Glyph<S>[]): Len {
  let ch = 0;
  let em = 0;
  let n = 0;
  for (const g of glyphs) {
    ch += g.len.ch;
    em += g.len.em;
    n += g.len.n;
  }
  return { ch, em, n };
}

function isIdeographic(text: string): boolean {
  return glyphKind(text) === 'full' && !NO_LINE_START.has(text) && !NO_LINE_END.has(text);
}

/** Breaks a cell into lines no wider than `width` half-width cells. `\n` forces a break. */
export function breakLines<S>(glyphs: readonly Glyph<S>[], width: number, m: FontMetrics): Glyph<S>[][] {
  const lines: Glyph<S>[][] = [];
  let line: Glyph<S>[] = [];
  let used = 0;
  let breakAt = -1;

  const flush = (at: number) => {
    lines.push(trimEnd(line.slice(0, at)));
    line = line.slice(at);
    while (line.length > 0 && line[0].text === ' ') {
      line.shift();
    }
    used = cells(lengthOf(line), m);
    breakAt = -1;
    for (let i = 1; i < line.length; i++) {
      if (allowsBreak(line[i - 1], line[i])) {
        breakAt = i;
      }
    }
  };

  for (const g of glyphs) {
    if (g.text === '\n') {
      lines.push(trimEnd(line));
      line = [];
      used = 0;
      breakAt = -1;
      continue;
    }
    if (line.length > 0 && allowsBreak(line[line.length - 1], g)) {
      breakAt = line.length;
    }
    const w = cells(g.len, m);
    if (line.length > 0 && g.text !== ' ' && used + w > width + 0.01) {
      flush(breakAt > 0 ? breakAt : line.length);
    }
    line.push(g);
    used += w;
  }
  lines.push(trimEnd(line));
  return lines;
}

function allowsBreak<S>(a: Glyph<S>, b: Glyph<S>): boolean {
  if (b.text === ' ' || NO_LINE_START.has(b.text) || NO_LINE_END.has(a.text)) {
    return false;
  }
  return (
    a.text === ' ' ||
    isIdeographic(a.text) ||
    isIdeographic(b.text) ||
    (NO_LINE_START.has(a.text) && glyphKind(a.text) === 'full')
  );
}

function trimEnd<S>(line: Glyph<S>[]): Glyph<S>[] {
  let end = line.length;
  while (end > 0 && line[end - 1].text === ' ') {
    end--;
  }
  return line.slice(0, end);
}

/** Keeps the first `max` lines and marks the cut with an ellipsis. */
export function clampLines<S>(
  lines: Glyph<S>[][],
  max: number,
  width: number,
  m: FontMetrics,
  ellipsisStyle: S,
): { lines: Glyph<S>[][]; clipped: boolean } {
  if (lines.length <= max) {
    return { lines, clipped: false };
  }
  const kept = lines.slice(0, max);
  const run: Run<S> = { text: '…', style: ellipsisStyle };
  const [ellipsis] = toGlyphs([run], m);
  const last = [...kept[max - 1]];
  while (last.length > 0 && cells(lengthOf(last), m) + cells(ellipsis.len, m) > width) {
    last.pop();
  }
  kept[max - 1] = [...trimEnd(last), ellipsis];
  return { lines: kept, clipped: true };
}
