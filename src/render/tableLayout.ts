import { cells as toCells, Expr, type FontMetrics, type Len, len } from '../text/metrics';
import { breakLines, clampLines, type Glyph, lengthOf, type Run, toGlyphs } from '../text/fitting';

export type Align = 'left' | 'center' | 'right';

/** Space taken by the pipe and one blank on either side of the content. */
export const CELL_OVERHEAD = 3;

export interface TableRowInput<S> {
  readonly cells: readonly (readonly Run<S>[])[];
  /** Height of the row in the editor, in lines. */
  readonly height: number;
}

export interface PlacedLine<S> {
  readonly glyphs: readonly Glyph<S>[];
  readonly length: Len;
}

export interface TableLayout<S> {
  /** Lines needed for each row; never less than the editor uses for the source. */
  readonly heights: readonly number[];
  /** Content width of each column. */
  readonly widths: readonly Expr[];
  /** Left edge of each column, followed by the right edge of the table. */
  readonly edges: readonly Expr[];
  /** rows → columns → lines */
  readonly rows: readonly (readonly (readonly PlacedLine<S>[])[])[];
}

export interface LayoutOptions<S> {
  readonly metrics: FontMetrics;
  /** Cells available for the whole table. */
  readonly available: number;
  readonly columnCount: number;
  /** Whether rows can be made higher than they are. */
  readonly growable: boolean;
  readonly ellipsisStyle: S;
}

/**
 * Sizes the columns so that the table fits, then breaks the text of each cell.
 *
 * Rows have a height to begin with: however many lines the editor needs for the source. Columns
 * are sized to make the best use of it. Where that is not enough, rows grow if they can;
 * otherwise text is cut off with an ellipsis.
 */
export function layoutTable<S>(rows: readonly TableRowInput<S>[], options: LayoutOptions<S>): TableLayout<S> {
  const { metrics, columnCount } = options;
  const glyphs = rows.map((row) =>
    Array.from({ length: columnCount }, (_, c) => {
      const cell = toGlyphs(row.cells[c] ?? [], metrics);
      return options.growable ? cell : fitBreaks(cell, row.height, metrics, options);
    }),
  );
  const natural = glyphs.map((row) => row.map((cell) => naturalWidth(cell, metrics)));
  const available = options.available - columnCount * CELL_OVERHEAD - 1;
  const targets = allocateColumns(
    natural,
    rows.map((r) => r.height),
    available,
    columnCount,
  );

  const broken = glyphs.map((row) => row.map((cell, c) => breakLines(cell, targets[c], metrics)));
  const heights = rows.map(({ height }, r) =>
    options.growable ? Math.max(height, ...broken[r].map((lines) => lines.length)) : height,
  );
  const placed = broken.map((row, r) =>
    row.map((lines, c) => {
      const { lines: fitted } = clampLines(lines, heights[r], targets[c], metrics, options.ellipsisStyle);
      return fitted.map((line) => ({ glyphs: line, length: lengthOf(line) }));
    }),
  );

  const widths = targets.map((_, c) => {
    const lengths = placed.flatMap((row) => row[c].map((line) => line.length));
    return Expr.max([len(1), ...lengths]);
  });
  const edges = [Expr.zero];
  for (const width of widths) {
    edges.push(edges[edges.length - 1].plus(width).plus(len(CELL_OVERHEAD)));
  }
  return { heights, widths, edges, rows: placed };
}

/** `<br>` needs a line per break. When the row is too low for that, the parts are run together. */
function fitBreaks<S>(cell: Glyph<S>[], height: number, m: FontMetrics, options: LayoutOptions<S>): Glyph<S>[] {
  const breaks = cell.reduce((count, g) => count + (g.text === '\n' ? 1 : 0), 0);
  if (breaks < height) {
    return cell;
  }
  const separator = toGlyphs([{ text: ' ↵ ', style: options.ellipsisStyle }], m);
  return cell.flatMap((g) => (g.text === '\n' ? separator : [g]));
}

function naturalWidth<S>(cell: readonly Glyph<S>[], m: FontMetrics): number {
  let widest = 0;
  let line: Glyph<S>[] = [];
  for (const g of cell) {
    if (g.text === '\n') {
      widest = Math.max(widest, toCells(lengthOf(line), m));
      line = [];
    } else {
      line.push(g);
    }
  }
  return Math.max(widest, toCells(lengthOf(line), m));
}

/** No column gets narrower than this as long as its content is wider. */
const MIN_COLUMN = 6;

/**
 * Distributes `available` cells over the columns.
 *
 * Columns that ask for no more than their fair share get what they want, so that short values
 * are never broken. The others share the rest and grow one cell at a time, always where it helps
 * most: first where text would otherwise be cut off, then where it saves lines.
 */
export function allocateColumns(
  natural: readonly (readonly number[])[],
  heights: readonly number[],
  available: number,
  columnCount: number,
): number[] {
  const wanted = Array.from({ length: columnCount }, (_, c) =>
    Math.max(1, ...natural.map((row) => Math.ceil(row[c] - 0.01))),
  );
  if (wanted.reduce((a, b) => a + b, 0) <= available) {
    return wanted;
  }
  const widths = wanted.map((w) => Math.min(w, MIN_COLUMN));
  let left = Math.floor(available);
  let open = columnCount;
  const byWidth = wanted.map((_, c) => c).sort((a, b) => wanted[a] - wanted[b]);
  for (const c of byWidth) {
    if (wanted[c] <= left / open) {
      widths[c] = wanted[c];
      left -= wanted[c];
      open--;
    }
  }
  left = Math.floor(available - widths.reduce((a, b) => a + b, 0));

  const gain = (c: number): number => {
    const x = widths[c];
    if (x >= wanted[c]) {
      return 0;
    }
    let total = 0;
    for (let r = 0; r < natural.length; r++) {
      const w = natural[r][c];
      if (w <= x) {
        continue;
      }
      // Line breaks rarely fall exactly on the edge, so every extra line wastes a little.
      const needed = w + (heights[r] - 1) * 1.5;
      if (needed > x * heights[r]) {
        total += 1000 * heights[r];
      }
      total += 1;
    }
    return total;
  };

  const gains = widths.map((_, c) => gain(c));
  while (left > 0) {
    let best = -1;
    for (let c = 0; c < columnCount; c++) {
      if (gains[c] > 0 && (best === -1 || gains[c] > gains[best] || (gains[c] === gains[best] && widths[c] < widths[best]))) {
        best = c;
      }
    }
    if (best === -1) {
      break;
    }
    widths[best]++;
    left--;
    gains[best] = gain(best);
  }
  return widths;
}
