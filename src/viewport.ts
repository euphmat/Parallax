import type { MarkdownDocument } from './markdown/parser';
import { type Filler, visualStarts } from './text/filler';
import type { WrapOptions } from './text/wrapping';

interface Position {
  readonly line: number;
  readonly character: number;
}

export interface VisibleRange {
  readonly start: Position;
  readonly end: Position;
}

/**
 * Something known about how the editor wraps a line: there is a line break at `offset`. If `after`
 * is given, it is the next one after that offset, and `offset` is `undefined` if there is none.
 */
export interface WrapObservation {
  readonly text: string;
  /** What is shown as part of the line in addition. */
  readonly fillers?: readonly Filler[];
  readonly offset: number | undefined;
  readonly after?: number;
}

const MIN_COLUMNS = 16;
const MAX_COLUMNS = 400;
const MEMORY = 96;
const CERTAIN = 8;
/** How much less an observation counts than one from the batch after it. */
const DECAY = 0.7;

interface Evidence {
  /** Indexed by number of columns: whether the observation is compatible with it. */
  readonly agrees: readonly boolean[];
  weight: number;
}

/**
 * Works out how many cells fit into a line of the editor.
 *
 * There is no API for the width of an editor. But the visible range starts and ends at visual
 * lines, so whenever a wrapped line is cut by the edge of the window it gives away one of its
 * line breaks. Repeating the wrapping computation for every width shows which ones agree.
 */
export class ColumnEstimator {
  private evidence: Evidence[] = [];
  private current: number;
  /** How many widths would explain what has been observed. */
  private candidates = MAX_COLUMNS;

  constructor(initial: number) {
    this.current = Math.min(MAX_COLUMNS, Math.max(MIN_COLUMNS, Math.round(initial)));
  }

  get columns(): number {
    return this.current;
  }

  /** Whether the evidence leaves little doubt about the width. */
  get isCertain(): boolean {
    return this.candidates <= CERTAIN;
  }

  /** Sets the width from what is known about another editor. */
  assume(columns: number) {
    this.evidence = [];
    this.candidates = MAX_COLUMNS;
    this.current = Math.min(MAX_COLUMNS, Math.max(MIN_COLUMNS, Math.round(columns)));
  }

  /** Whether the observations could have been made at about the current width. */
  accepts(observations: readonly WrapObservation[], options: WrapOptions): boolean {
    return observations.every((o) => {
      const agrees = compatibleColumns(o, options);
      return agrees[this.current] || agrees[this.current - 1] || agrees[this.current + 1];
    });
  }

  /** Refines the result. */
  add(observations: readonly WrapObservation[], options: WrapOptions) {
    if (observations.length === 0) {
      return;
    }
    for (const e of this.evidence) {
      e.weight *= DECAY;
    }
    for (const observation of observations) {
      this.evidence.push({ agrees: compatibleColumns(observation, options), weight: 1 });
    }
    this.evidence = this.evidence.slice(-MEMORY);
    this.current = this.bestMatch();
  }

  /** Starts over because the width has changed. */
  replace(observations: readonly WrapObservation[], options: WrapOptions) {
    if (observations.length > 0) {
      this.evidence = [];
      this.add(observations, options);
    }
  }

  /** The middle of the best range of widths, preferring the one closest to the last result. */
  private bestMatch(): number {
    const score = (columns: number) => this.evidence.reduce((sum, e) => sum + (e.agrees[columns] ? e.weight : 0), 0);
    let bestScore = 0;
    let best: [number, number] | undefined;
    const distance = ([from, to]: [number, number]) => Math.max(from - this.current, this.current - to, 0);
    for (let from = MIN_COLUMNS; from <= MAX_COLUMNS; ) {
      const value = score(from);
      let to = from;
      while (to < MAX_COLUMNS && Math.abs(score(to + 1) - value) < 1e-9) {
        to++;
      }
      const range: [number, number] = [from, to];
      if (value > bestScore + 1e-9 || (best && Math.abs(value - bestScore) < 1e-9 && distance(range) < distance(best))) {
        bestScore = value;
        best = range;
      }
      from = to + 1;
    }
    if (!best) {
      this.candidates = MAX_COLUMNS;
      return this.current;
    }
    const [from, to] = best;
    this.candidates = to - from + 1;
    // Tables are laid out so that they tolerate small differences, and what they look like in turn
    // allows for more than one width. Without a reason to move, stay, or it would never come to rest.
    const isSettled = this.current > from && this.current < to;
    // An open end says nothing about the size, so stay where the range begins.
    return isSettled ? this.current : to === MAX_COLUMNS ? Math.max(from, this.current) : Math.ceil((from + to) / 2);
  }
}

function compatibleColumns({ text, fillers = [], offset, after }: WrapObservation, options: WrapOptions): boolean[] {
  return startsByColumns(text, fillers, options).map((offsets) => {
    if (after === undefined) {
      return offset !== undefined && offsets.includes(offset);
    }
    const index = after === 0 ? 0 : offsets.indexOf(after) + 1;
    return (after === 0 || index > 0) && offsets[index] === offset;
  });
}

const startsCache = new Map<string, number[][]>();

/** The line breaks for every number of columns. The same few lines are looked at again and again. */
function startsByColumns(text: string, fillers: readonly Filler[], options: WrapOptions): number[][] {
  const key = JSON.stringify([text, fillers, options]);
  let result = startsCache.get(key);
  if (!result) {
    result = [];
    for (let columns = MIN_COLUMNS; columns <= MAX_COLUMNS; columns++) {
      result[columns] = visualStarts(text, fillers, columns, options);
    }
    if (startsCache.size >= 48) {
      startsCache.delete(startsCache.keys().next().value as string);
    }
    startsCache.set(key, result);
  }
  return result;
}

/** Tells what is shown in addition to the text of a line, or `undefined` if that is not known. */
export type FillersOf = (line: number) => readonly Filler[] | undefined;

/** Line breaks that are visible in a range on its own. */
export function observationsFrom(doc: MarkdownDocument, range: VisibleRange, fillersOf: FillersOf): WrapObservation[] {
  const result: WrapObservation[] = [];
  for (const { line, character } of [range.start, range.end]) {
    if (line < doc.lineCount) {
      const text = doc.lineText(line);
      const fillers = fillersOf(line);
      if (fillers && character > 0 && character < text.length) {
        result.push({ text, fillers, offset: character });
      }
    }
  }
  return result;
}

/**
 * What can be told from scrolling down by a single visual line. The top of the window moves from
 * one line break to the next.
 */
export function observationsFromStep(
  doc: MarkdownDocument,
  before: VisibleRange,
  after: VisibleRange,
  fillersOf: FillersOf,
): WrapObservation[] {
  const { line, character } = before.start;
  const result = observationsFrom(doc, after, fillersOf);
  const fillers = fillersOf(line);
  if (line >= doc.lineCount || !fillers) {
    return result;
  }
  const text = doc.lineText(line);
  if (after.start.line === line && after.start.character > character && after.start.character < text.length) {
    result.push({ text, fillers, after: character, offset: after.start.character });
  } else if (after.start.line === line + 1 && after.start.character === 0 && text.length > MIN_COLUMNS / 2) {
    result.push({ text, fillers, after: character, offset: undefined });
  }
  return result;
}
