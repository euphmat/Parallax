import type { Span } from '../markdown/inline';
import { canStartAfter, canStartAt, firstRoom, nextRoom, startsWell } from '../text/filler';
import { add, cells as toCells, Expr, type FontMetrics, glyphKind, type Len, len, ZERO } from '../text/metrics';
import { type WrapOptions, wrapWidth } from '../text/wrapping';

export type Align = 'left' | 'center' | 'right';

/** Space taken by the pipe and one blank on either side of the content. */
export const CELL_OVERHEAD = 3;

/** A glyph of a cell, together with the hidden syntax that has to stay with it. */
export interface Unit extends Span {
  readonly text: string;
  /** Width on the screen. */
  readonly len: Len;
  /** Whether it belongs together with the unit before it. */
  readonly glued?: boolean;
  /** Whether a `<br>` follows. */
  readonly endsLine?: boolean;
}

/** One line of the text of a cell. */
export interface CellLine extends Span {
  /** End of the text, without the blank at which the line has been broken. */
  readonly visibleTo: number;
  readonly len: Len;
}

/** Includes some that the editor does not like at the start of a line, see `headFor`. */
const NO_LINE_START = new Set('/|&;、。，．・：；？！゛゜ヽヾゝゞ々ー）］｝」』】〉》〕…‥ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ%,.!?:)]}’”');
const NO_LINE_END = new Set('（［｛「『【〈《〔([{‘“');

/** Where to break a word that is too long, if at all possible. */
const SEPARATOR = /^[/\\_.,:;=&?#-]$/;

function isBlank(unit: Unit): boolean {
  return /^[ \t]$/.test(unit.text);
}

function isIdeographic(text: string): boolean {
  return glyphKind(text) === 'full' && !NO_LINE_START.has(text) && !NO_LINE_END.has(text);
}

function allowsBreak(a: Unit, b: Unit): boolean {
  if (b.glued || isBlank(b) || !canStartAfter(a.text) || NO_LINE_START.has(b.text) || NO_LINE_END.has(a.text)) {
    return false;
  }
  return (
    isBlank(a) ||
    isIdeographic(a.text) ||
    isIdeographic(b.text) ||
    (NO_LINE_START.has(a.text) && glyphKind(a.text) === 'full')
  );
}

/** A cell prepared for being broken at many different widths. */
export class CellText {
  private readonly widths: readonly number[];
  private readonly breaks: readonly boolean[];
  /** Width without any line breaks except those in the source. */
  readonly natural: number;

  constructor(
    readonly units: readonly Unit[],
    metrics: FontMetrics,
  ) {
    this.widths = units.map((u) => toCells(u.len, metrics));
    this.breaks = units.map((u, i) => i > 0 && allowsBreak(units[i - 1], u));
    let widest = 0;
    let width = 0;
    let trailing = 0;
    units.forEach((u, i) => {
      width += this.widths[i];
      trailing = isBlank(u) ? trailing + this.widths[i] : 0;
      if (u.endsLine || i === units.length - 1) {
        widest = Math.max(widest, width - trailing);
        width = 0;
      }
    });
    this.natural = widest;
  }

  /** The indices at which lines start when none may be wider than `width`, and how many words that breaks. */
  breakAt(width: number): { readonly starts: readonly number[]; readonly brokenWords: number } {
    const { units, widths, breaks } = this;
    const starts = [0];
    let brokenWords = 0;
    let start = 0;
    let used = 0;
    let opportunity = -1;
    let separator = -1;
    const startLine = (at: number) => {
      starts.push(at);
      start = at;
      opportunity = -1;
      separator = -1;
    };
    for (let i = 0; i < units.length; i++) {
      if (i > start) {
        if (units[i - 1].endsLine) {
          startLine(i);
          used = 0;
        } else if (breaks[i]) {
          opportunity = i;
        } else if (SEPARATOR.test(units[i - 1].text)) {
          separator = i;
        }
      }
      if (i > start && !isBlank(units[i]) && used + widths[i] > width + 0.01) {
        const isWord = opportunity === -1;
        brokenWords += isWord ? 1 : 0;
        let at = isWord ? (separator === -1 ? i : separator) : opportunity;
        while (at > start + 1 && !canStartAfter(units[at - 1].text)) {
          at--;
        }
        startLine(at);
        used = 0;
        for (let k = start; k < i; k++) {
          used += widths[k];
          if (k > start && breaks[k]) {
            opportunity = k;
          }
        }
        if (i > start && breaks[i]) {
          opportunity = i;
        }
      }
      used += widths[i];
    }
    return { starts, brokenWords };
  }

  lines(width: number): CellLine[] {
    const { units } = this;
    if (units.length === 0) {
      return [];
    }
    const { starts } = this.breakAt(width);
    return starts.map((start, i) => {
      const line = units.slice(start, starts[i + 1]);
      let end = line.length;
      while (end > 0 && isBlank(line[end - 1])) {
        end--;
      }
      return {
        from: line[0].from,
        to: line[line.length - 1].to,
        visibleTo: end > 0 ? line[end - 1].to : line[0].from,
        len: line.slice(0, end).reduce((sum, u) => add(sum, u.len), ZERO),
      };
    });
  }
}

/** Below this width per column, the source is easier to read than the table. */
const MIN_AVERAGE = 4;
/** How many additional lines a broken word is worth. */
const BROKEN_WORD = 6;
/** Up to this width a cell counts as a single word, even if its characters could be separated. */
const SHORT = 8;
/** How many additional lines it is worth to leave the columns where they are. */
const KEEP = 1;
/** More rows than that do not change the outcome. */
const MAX_ROWS = 300;

/**
 * Sizes the columns, in cells, so that the table is no wider than `available`. Returns `undefined`
 * if there is no sensible way to do so.
 *
 * Every line that a cell needs beyond the first makes its row higher by one line, so the widths
 * that need the fewest of them in total are the best. The `previous` ones are kept as long as they
 * are almost as good, so that columns do not move back and forth while somebody is typing.
 */
export function chooseWidths(
  rows: readonly (readonly CellText[])[],
  columnCount: number,
  available: number,
  previous?: readonly number[],
): number[] | undefined {
  const columns = Array.from({ length: columnCount }, (_, c) => rows.map((row) => row[c]).filter((cell) => cell !== undefined));
  const natural = columns.map((cells) => Math.max(1, ...cells.map((cell) => cell.natural)));
  if (natural.reduce((a, b) => a + b, 0) <= available + 0.01) {
    return natural;
  }
  const total = Math.floor(available);
  if (total < columnCount * MIN_AVERAGE) {
    return undefined;
  }
  const step = Math.ceil(rows.length / MAX_ROWS);
  /** By column and width. */
  const costs = columns.map((cells, c) => {
    const widest = Math.min(Math.ceil(natural[c]), total);
    const sample = cells.filter((cell, i) => i % step === 0 && cell.units.length > 0);
    const result = [Infinity];
    for (let width = 1; width <= widest; width++) {
      result.push(
        sample.reduce((sum, cell) => {
          if (cell.natural <= width) {
            return sum;
          }
          const { starts, brokenWords } = cell.breakAt(width);
          const broken = brokenWords > 0 || cell.natural > SHORT ? brokenWords : 1;
          return sum + starts.length - 1 + broken * BROKEN_WORD;
        }, 0),
      );
    }
    return result;
  });

  // The least cost for the columns so far, by the width of all of them together.
  let best: number[] = Array<number>(total + 1).fill(0);
  const choices = costs.map((cost) => {
    const next = Array<number>(total + 1).fill(Infinity);
    const choice = Array<number>(total + 1).fill(0);
    for (let sum = 1; sum <= total; sum++) {
      for (let width = 1; width < cost.length && width <= sum; width++) {
        const value = best[sum - width] + cost[width];
        if (value < next[sum] - 1e-9) {
          next[sum] = value;
          choice[sum] = width;
        }
      }
    }
    best = next;
    return choice;
  });
  if (previous?.length === columnCount) {
    const kept = previous.map((width, c) => Math.min(Math.floor(width), costs[c].length - 1));
    const cost = kept.reduce((sum, width, c) => sum + costs[c][width], 0);
    if (kept.reduce((a, b) => a + b, 0) <= total && cost <= best[total] + KEEP + 1e-9) {
      return kept;
    }
  }
  const widths: number[] = [];
  let sum = best.findIndex((value) => value <= best[total] + 1e-9);
  for (let c = columnCount - 1; c >= 0; c--) {
    const width = choices[c][sum];
    widths[c] = width;
    sum -= width;
  }
  return widths;
}

/** Positions of the columns, measured from the first pipe. */
export interface Grid {
  /** Width of the content of each column. */
  readonly widths: readonly Expr[];
  /** Position of the pipe in front of each column, and of the last one. */
  readonly edges: readonly Expr[];
}

export function gridFor(rows: readonly (readonly (readonly CellLine[])[])[], columnCount: number): Grid {
  const widths = Array.from({ length: columnCount }, (_, c) =>
    Expr.max([len(1), ...rows.flatMap((row) => (row[c] ?? []).map((line) => line.len))]),
  );
  const edges = [Expr.zero];
  for (const width of widths) {
    edges.push(edges[edges.length - 1].plus(width).plus(len(CELL_OVERHEAD)));
  }
  return { widths, edges };
}

/** A stretch of a row that is displayed in one go. */
export interface Part extends Span {
  /** The column, or -1 for whatever follows the last one. */
  readonly column: number;
  /** The line within the cell. */
  readonly line: number;
}

/** What the editor shows as one line. */
export interface VisualLine extends Span {
  readonly parts: readonly Part[];
}

interface Segment extends Part {
  /** End of the text that can be seen. */
  readonly visibleTo: number;
}

export interface RowSource extends Span {
  /** Start of the line in the document. */
  readonly start: number;
  readonly cells: readonly { readonly outer: Span; readonly from: number; readonly to: number }[];
}

/**
 * Distributes a row over visual lines.
 *
 * Text cannot be moved to another visual line than the one it is on, at least not while the cursor
 * is in it. So a cell with several lines has each of them on a visual line of its own, one after
 * the other. The next cell starts next to the last of them. With `anywhere`, as few lines as
 * possible are used instead.
 */
export function arrangeRow(
  row: RowSource,
  lines: readonly (readonly CellLine[])[],
  text: string,
  columns: number,
  wrap: WrapOptions,
  anywhere = false,
): VisualLine[] {
  const source = (from: number, to: number) => text.slice(from - row.start, to - row.start);
  const width = (from: number, to: number) => (Number.isFinite(columns) ? wrapWidth(source(from, to), wrap) : 0);
  const following = nextRoom(text, columns, wrap);
  const result: VisualLine[] = [];
  let parts: Part[] = [];
  let from = row.start;
  let used = 0;
  let room = firstRoom(columns);
  /** Whether a new visual line has begun since the last visible text. */
  let isFresh = true;
  const startLine = (at: number) => {
    result.push({ from, to: at, parts });
    parts = [];
    from = at;
    used = 0;
    room = following;
  };
  for (const segment of segmentsOf(row, lines)) {
    const { column, line } = segment;
    if ((line > 0 && !isFresh) || (used > 0 && !anywhere && used + width(segment.from, segment.visibleTo) > room)) {
      startLine(segment.from);
    }
    let at = segment.from;
    while (used + width(at, segment.to) > room) {
      if (used > 0 && used + width(at, at + 1) > room) {
        startLine(at);
        continue;
      }
      const split = splitPoint(text, at - row.start, segment.to - row.start, room - used, wrap) + row.start;
      parts.push({ column, line, from: at, to: split });
      startLine(split);
      at = split;
    }
    if (segment.to > at) {
      parts.push({ column, line, from: at, to: segment.to });
      used += width(at, segment.to);
    }
    isFresh = at > segment.from && at >= segment.visibleTo;
  }
  result.push({ from, to: row.to, parts });
  return result;
}

function segmentsOf(row: RowSource, lines: readonly (readonly CellLine[])[]): Segment[] {
  const result: Segment[] = [];
  let at = row.start;
  lines.forEach((cellLines, column) => {
    const cell = row.cells[column];
    if (!cell) {
      return;
    }
    const end = Math.min(cell.outer.to + 1, row.to);
    if (cellLines.length === 0) {
      result.push({ column, line: 0, from: at, to: end, visibleTo: cell.outer.from });
    }
    cellLines.forEach((line, i) => {
      const from = i === 0 ? at : line.from;
      const to = i === cellLines.length - 1 ? end : line.to;
      result.push({ column, line: i, from, to, visibleTo: line.visibleTo });
    });
    at = end;
  });
  if (at < row.to) {
    result.push({ column: -1, line: 0, from: at, to: row.to, visibleTo: row.to });
  }
  return result;
}

/** The last place at which text can be broken so that what comes before it takes up no more than `room`. */
function splitPoint(text: string, from: number, to: number, room: number, wrap: WrapOptions): number {
  let used = 0;
  let possible = from + 1;
  let good = -1;
  for (let i = from; i < to; i++) {
    if (i > from && canStartAt(text, i)) {
      possible = i;
      if (startsWell(text, i)) {
        good = i;
      }
    }
    used += wrapWidth(text[i], wrap);
    if (used > room) {
      break;
    }
  }
  // Nothing is gained from a good place if it makes for much shorter lines.
  return good > from && good - from >= (possible - from) / 2 ? good : possible;
}
