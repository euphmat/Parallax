import type { SyntaxNode } from '@lezer/common';
import { IMAGE_ICON, InlineMarks, type Span, Style } from '../markdown/inline';
import type { MarkdownDocument } from '../markdown/parser';
import { add, cells as toCells, css, Expr, glyphKind, glyphLen, graphemes, type Len, len, measure, needsBox } from '../text/metrics';
import { type Glyph, lengthOf, type Run } from '../text/fitting';
import { ANCHOR, spacerFor } from '../text/spacer';
import { wrapOffsets } from '../text/wrapping';
import { badgesIn, collectInline, displayedLength, paintBadge, paintBoxes, paintInline } from './inlinePaint';
import type { BadgeShape, Canvas } from './paint';
import { badgeBackground, badgeForeground } from './styles';
import { type Align, CELL_OVERHEAD, layoutTable, type PlacedLine, type TableLayout } from './tableLayout';
import { ACCENT, BACKGROUND, CODE_BACKGROUND, HEADER_BACKGROUND, LINE, MARK_BACKGROUND, MUTED, PILL_PAD } from './theme';

/** Appearance of a piece of cell text. */
interface CellStyle {
  readonly flags: Style;
  readonly badge?: string;
}

interface Cell extends Span {
  /** Everything between the pipes, including blanks. */
  readonly outer: Span;
}

interface Row extends Span {
  readonly line: number;
  /** Length of the whole line. */
  readonly length: number;
  readonly cells: readonly Cell[];
  readonly pipes: readonly number[];
}

export interface Table {
  readonly header: Row;
  readonly body: readonly Row[];
  readonly delimiter: { readonly line: number } & Span;
  readonly aligns: readonly Align[];
}

const DIM: CellStyle = { flags: Style.Dim };

/** Height of lines with a pipe in relation to others, as set in `package.json`. */
const ROW_SCALE = 1.25;

/** Position of a row that is shown as source and therefore not as wide as the table. */
const FULL_WIDTH = 'position:absolute;box-sizing:border-box;left:0;width:100vw;';

/** Extra height given to the backdrop of a row in case the editor uses more lines than expected. */
const SPARE_LINES = 2;

export function readTable(node: SyntaxNode, doc: MarkdownDocument): Table | undefined {
  let header: Row | undefined;
  let delimiter: Span | undefined;
  const body: Row[] = [];
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.name === 'TableHeader') {
      header = readRow(child, doc);
    } else if (child.name === 'TableDelimiter') {
      delimiter = { from: child.from, to: child.to };
    } else if (child.name === 'TableRow') {
      body.push(readRow(child, doc));
    }
  }
  if (!header || !delimiter) {
    return undefined;
  }
  const aligns = doc
    .slice(delimiter)
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell): Align => {
      const spec = cell.trim();
      return spec.endsWith(':') ? (spec.startsWith(':') ? 'center' : 'right') : 'left';
    });
  return { header, body, delimiter: { ...delimiter, line: doc.lineAt(delimiter.from) }, aligns };
}

function readRow(node: SyntaxNode, doc: MarkdownDocument): Row {
  const line = doc.lineAt(node.from);
  const to = doc.lineEnd(line);
  const pipes = node
    .getChildren('TableDelimiter')
    .filter((d) => d.to - d.from === 1)
    .map((d) => d.from);
  const cells: Cell[] = [];
  const push = (from: number, end: number) => {
    const text = doc.text.slice(from, end);
    const lead = text.length - text.trimStart().length;
    const content = text.trim().length;
    cells.push(
      content === 0
        ? { outer: { from, to: end }, from: Math.min(from + 1, end), to: Math.min(from + 1, end) }
        : { outer: { from, to: end }, from: from + lead, to: from + lead + content },
    );
  };
  let start = node.from;
  pipes.forEach((pipe, i) => {
    if (i > 0 || doc.text.slice(node.from, pipe).trim().length > 0) {
      push(start, pipe);
    }
    start = pipe + 1;
  });
  if (pipes.length === 0 || doc.text.slice(start, to).trim().length > 0) {
    push(start, to);
  }
  return { line, length: to - doc.lineStart(line), from: node.from, to, cells, pipes };
}

interface CachedLayout {
  readonly layout: TableLayout<CellStyle>;
  /** Height of each row in units of the height of its first line. */
  readonly heights: readonly number[];
  /** The same without anything added to the source. */
  readonly sourceHeights: readonly number[];
  readonly spacers: readonly string[];
}

/** Layouts by table source. Moving the cursor must not lay out every table again. */
export class LayoutCache {
  private entries = new Map<string, CachedLayout>();

  get(key: string, create: () => CachedLayout): CachedLayout {
    const cached = this.entries.get(key) ?? create();
    this.entries.delete(key);
    this.entries.set(key, cached);
    if (this.entries.size > 64) {
      this.entries.delete(this.entries.keys().next().value as string);
    }
    return cached;
  }

  clear() {
    this.entries.clear();
  }
}

export function paintTable(canvas: Canvas, node: SyntaxNode, cache: LayoutCache) {
  const { doc } = canvas;
  const table = readTable(node, doc);
  if (!table) {
    return;
  }
  const rows = [table.header, ...table.body];
  const prefix = measure(doc.text.slice(doc.lineStart(table.header.line), table.header.from), canvas.metrics);
  const prefixCells = toCells(prefix, canvas.metrics);
  const columnCount = table.header.cells.length;

  const { columns, maxTableWidth, wrap } = canvas.input;
  const growable = canvas.input.spacers === undefined && Number.isFinite(columns);
  const sources = rows.map((row) => doc.lineText(row.line) + (canvas.input.spacers?.get(row.line) ?? ''));
  const width = maxTableWidth > 0 ? Math.min(columns, maxTableWidth) : columns;
  const key = `${growable}|${columns}|${prefixCells}|${sources.join('\n')}`;
  const { layout, heights, sourceHeights, spacers } = cache.get(key, () => {
    const breaks = sources.map((text) => wrapOffsets(text, columns, wrap));
    const layout = layoutTable(
      rows.map((row, r) => ({ cells: row.cells.map((cell) => cellRuns(canvas, cell, r === 0)), height: breaks[r].length + 1 })),
      { metrics: canvas.metrics, available: width - prefixCells, columnCount, growable, ellipsisStyle: DIM },
    );
    const spacers = sources.map((text, r) =>
      layout.heights[r] > breaks[r].length + 1
        ? spacerFor(text, layout.heights[r], columns, wrap, rows[r].line + 1 < doc.lineCount ? ANCHOR : '')
        : '',
    );
    const heightOf = (row: Row, offsets: readonly number[]) => {
      const tall = canvas.input.thinDelimiter ? tallLines(row, offsets) : offsets.length + 1;
      return tall + (offsets.length + 1 - tall) / ROW_SCALE;
    };
    const sourceHeights = rows.map((row, r) => heightOf(row, breaks[r]));
    const heights = rows.map((row, r) =>
      spacers[r] ? heightOf(row, wrapOffsets(sources[r] + spacers[r], columns, wrap)) : sourceHeights[r],
    );
    return { layout, heights, sourceHeights, spacers };
  });

  // Nothing below the end of the document could jump, so while editing there the row stays low.
  const last = rows.length - 1;
  const isLow = rows[last].line + 1 >= doc.lineCount && canvas.isLineActive(rows[last].line);
  const drawn = isLow ? [...heights.slice(0, last), sourceHeights[last]] : heights;
  const painter = new TablePainter(canvas, table, layout, drawn, prefix);
  rows.forEach((row, r) => {
    if (row.line >= canvas.input.firstLine && row.line <= canvas.input.lastLine) {
      if (spacers[r] && !(isLow && r === last)) {
        canvas.spacers.set(row.line, spacers[r]);
      }
      painter.paintRow(row, r, canvas.spacers.has(row.line) || !!canvas.input.spacers?.has(row.line));
    }
  });
  painter.paintDelimiter();
  painter.paintEnd(rows[rows.length - 1].line);
}

/**
 * How many of the visual lines of a row have the height set for tables in `package.json`: those
 * with a pipe in them. A table without pipes at the start of its lines is not recognized as such.
 */
function tallLines(row: Row, breaks: readonly number[]): number {
  if (row.pipes[0] !== row.from) {
    return breaks.length + 1;
  }
  const start = row.to - row.length;
  return [0, ...breaks].filter((from, i) => row.pipes.some((p) => p - start >= from && p - start < (breaks[i] ?? Infinity))).length;
}

class TablePainter {
  private readonly tableWidth: Expr;
  /** The `|---|` line belongs to the header visually; this centers the text in both, in lines. */
  private readonly headerShift: number;
  private readonly lastLineOfDocument: boolean;

  constructor(
    private readonly canvas: Canvas,
    private readonly table: Table,
    private readonly layout: TableLayout<CellStyle>,
    private readonly heights: readonly number[],
    private readonly prefix: Len,
  ) {
    this.headerShift = canvas.input.thinDelimiter ? 0.17 : 0.5;
    this.tableWidth = layout.edges[layout.edges.length - 1];
    const lastRow = table.body.length > 0 ? table.body[table.body.length - 1].line : table.delimiter.line;
    this.lastLineOfDocument = lastRow + 1 >= canvas.doc.lineCount;
  }

  paintRow(row: Row, index: number, spaced: boolean) {
    const { canvas } = this;
    const lines = this.layout.heights[index];
    if (!canvas.isLineActive(row.line)) {
      if (spaced) {
        this.hideSpacer(row);
      }
      this.paintBackdrop(row, index, true);
      this.paintRendered(row, index, this.heights[index] / lines);
      return;
    }
    for (const pipe of row.pipes) {
      canvas.add('pipe', pipe, pipe + 1);
    }
    if (spaced && this.hideSpacer(row)) {
      const last = row.to - 1;
      const color = row.pipes.includes(last) ? `color:${LINE};` : '';
      canvas.before('overlay', last, { text: canvas.doc.text.slice(last, row.to), css: `position:absolute;${color}` });
    }
    const aligned = lines === 1 && this.paintAligned(row);
    this.paintBackdrop(row, index, aligned);
  }

  /**
   * Makes what has been added to a line invisible. A decoration only covers it together with the
   * characters before and after it. Returns whether the last character of the line is affected.
   */
  private hideSpacer(row: Row): boolean {
    if (this.rowEnd(row) > row.to) {
      this.canvas.add('spacer', row.to - 1, this.rowEnd(row));
      return true;
    }
    this.canvas.addLine('spacerLine', row.line);
    return false;
  }

  /**
   * The box behind a row. It is a bit taller than the row and stacked below the next one, so
   * the row looks right even if the editor wraps the source differently than computed.
   */
  private paintBackdrop(row: Row, index: number, aligned: boolean) {
    const isHeader = index === 0;
    const { heights } = this;
    // Nothing covers the spare lines below the end of the document.
    const below = this.lastLineOfDocument ? heights.slice(index + 1).reduce((a, b) => a + b, 0) : SPARE_LINES;
    const exact = below === 0;
    const layers: string[] = [];
    if (aligned) {
      for (const edge of this.layout.edges.slice(1, -1)) {
        layers.push(`linear-gradient(${LINE},${LINE}) calc(${this.css(edge)} - 1px) 0/1px 100% no-repeat`);
      }
    }
    if (isHeader) {
      layers.push(`linear-gradient(${HEADER_BACKGROUND},${HEADER_BACKGROUND})`);
    }
    const background = `background:${[...layers, BACKGROUND].join(',')};`;
    this.canvas.before('tableBackdrop', this.lineStart(row), {
      css:
        `${aligned ? this.frame() : FULL_WIDTH}top:0;height:${round(heights[index] + Math.min(below, SPARE_LINES))}lh;z-index:${zIndex(index)};${background}` +
        `border:solid ${LINE};border-width:1px ${aligned ? 1 : 0}px ${exact ? 1 : 0}px;${isHeader ? 'border-radius:5px 5px 0 0;' : ''}`,
    });
  }

  private frame(): string {
    const left = this.css(Expr.of(this.prefix).plus(len(0.5)));
    return `position:absolute;box-sizing:border-box;left:calc(${left});width:calc(${this.css(this.tableWidth)} + 1px);`;
  }

  /** Draws the cells from scratch and hides the source. `pitch` is the distance between lines of text. */
  private paintRendered(row: Row, index: number, pitch: number) {
    const { canvas, layout } = this;
    const start = this.lineStart(row);
    layout.rows[index].forEach((lines, c) => {
      lines.forEach((line, l) => {
        const top = round(l * pitch - (1 - pitch) / 2 + (index === 0 ? this.headerShift : 0));
        for (const piece of pieces(line, canvas.input.badgeShape)) {
          const left = `left:calc(${this.css(this.contentLeft(c, line.length).plus(piece.offset))});`;
          if (piece.pill) {
            canvas.before('tableText', start, {
              css:
                `position:absolute;top:calc(${round(top + 0.5)}lh - ${PILL_HEIGHT / 2}em);height:${PILL_HEIGHT}em;${left}` +
                `width:calc(${this.css(piece.width)});z-index:${zIndex(index) + 1};${piece.pill}`,
            });
          }
          canvas.before('tableText', start, {
            text: piece.text,
            css: `position:absolute;top:${top}lh;${left}z-index:${zIndex(index) + 2};white-space:pre;${piece.css}`,
          });
        }
      });
    });

    // The first glyph of every cell stays in place, invisible and as wide as its column. This gives
    // the line its width and makes clicks land in the right cell.
    let at = row.from;
    layout.widths.forEach((width, c) => {
      const cell = row.cells[c];
      if (!cell || cell.outer.to <= cell.outer.from) {
        return;
      }
      const [glyph] = graphemes(canvas.doc.text.slice(cell.outer.from, cell.outer.to));
      const advance = width.plus(len(CELL_OVERHEAD)).minus(glyphLen(glyphKind(glyph), canvas.metrics));
      canvas.add('hide', at, cell.outer.from);
      at = cell.outer.from + glyph.length;
      canvas.add(`spread:${this.css(advance)}`, cell.outer.from, at);
    });
    canvas.add('hide', at, this.rowEnd(row));
  }

  /**
   * Keeps the source editable but pads it so that it lines up with the rows around it. Returns
   * false if some cell is too long for its column, which moves everything behind it.
   */
  private paintAligned(row: Row): boolean {
    const { canvas, layout } = this;
    const leadingPipe = row.pipes[0] === row.from;
    let aligned = true;
    row.cells.forEach((cell, c) => {
      if (c >= layout.widths.length) {
        return;
      }
      const marks = new InlineMarks();
      canvas.doc.tree.iterate({ from: cell.from, to: cell.to, enter: (n) => collectInline(canvas, n, marks) });
      paintInline(canvas, marks);
      const badges = badgesIn(canvas, cell.from, cell.to, marks);
      badges.forEach((b) => paintBadge(canvas, b));
      paintBoxes(canvas, cell.from, cell.to);

      const width = layout.widths[c];
      const content = displayedLength(canvas, cell.from, cell.to, marks, badges);
      const lead = cell.from - cell.outer.from + (c === 0 && !leadingPipe ? -1 : 0);
      const trail = cell.outer.to - cell.to;
      const wanted = this.alignOffset(c, content).plus(len(1));
      const before = `max(0px, ${this.css(wanted.minus(len(lead)))})`;
      const rest = this.css(width.plus(len(2 - lead - trail)).minus(content));
      canvas.before('tablePad', cell.from, { css: `display:inline-block;width:${before};` });
      canvas.after('tablePad', cell.to, { css: `display:inline-block;width:calc(${rest} - ${before});` });
      if (toCells(content, canvas.metrics) + lead + trail > width.cells(canvas.metrics) + 2.5) {
        aligned = false;
      }
    });
    return aligned;
  }

  paintDelimiter() {
    const { canvas, table } = this;
    const { line, from } = table.delimiter;
    if (line < canvas.input.firstLine || line > canvas.input.lastLine) {
      return;
    }
    const to = canvas.doc.lineEnd(line);
    canvas.add(canvas.isLineActive(line) ? 'delimiter' : 'hide', from, to);
  }

  /** Closes the table and covers whatever the last row draws beyond its end. */
  paintEnd(lastLine: number) {
    const { canvas } = this;
    const next = Math.max(lastLine, this.table.delimiter.line) + 1;
    if (next >= canvas.doc.lineCount || next > canvas.input.lastLine || next < canvas.input.firstLine) {
      return;
    }
    let height = 1;
    const { doc } = canvas;
    while (height <= SPARE_LINES && (next + height >= doc.lineCount || !/^[ \t>]*\|/.test(doc.lineText(next + height)))) {
      height++;
    }
    canvas.before('tableBackdrop', canvas.doc.lineStart(next), {
      css: `${this.frame()}top:0;height:${height}lh;z-index:-1;background:${BACKGROUND};border-top:1px solid ${LINE};`,
    });
  }

  /** Offset of the content of a cell from the left edge of the editor. */
  private contentLeft(column: number, content: Len): Expr {
    return Expr.of(this.prefix)
      .plus(this.layout.edges[column])
      .plus(len(2))
      .plus(this.alignOffset(column, content));
  }

  private alignOffset(column: number, content: Len): Expr {
    const align = this.table.aligns[column] ?? 'left';
    if (align === 'left') {
      return Expr.zero;
    }
    const free = this.layout.widths[column].minus(content);
    return align === 'right' ? free : free.half();
  }

  /** Where the next line starts, which includes the blanks added to make the row higher. */
  private rowEnd(row: Row): number {
    const { doc } = this.canvas;
    return row.line + 1 < doc.lineCount ? doc.lineStart(row.line + 1) : row.to;
  }

  private lineStart(row: Row): number {
    return this.canvas.doc.lineStart(row.line);
  }

  private css(value: Expr | Len): string {
    return value instanceof Expr ? value.css(this.canvas.metrics) : css(value, this.canvas.metrics);
  }
}

/**
 * Tables are stacked below the text of the editor, and thereby below the selection as well.
 * Later rows cover earlier ones.
 */
function zIndex(row: number): number {
  return -100000 + row * 3;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** Splits a cell into runs with a style and applies the badges. */
function cellRuns(canvas: Canvas, cell: Cell, header: boolean): Run<CellStyle>[] {
  const { doc } = canvas;
  const { from, to } = cell;
  if (to <= from) {
    return [];
  }
  const marks = new InlineMarks();
  doc.tree.iterate({ from, to, enter: (n) => collectInline(canvas, n, marks, true) });
  const size = to - from;
  const flags = new Array<number>(size).fill(header ? Style.Bold : Style.None);
  const hidden = new Array<boolean>(size).fill(false);
  const badge = new Array<number>(size).fill(-1);
  const each = (span: Span, apply: (i: number) => void) => {
    for (let i = Math.max(span.from, from); i < Math.min(span.to, to); i++) {
      apply(i - from);
    }
  };
  for (const s of marks.styles) {
    each(s, (i) => (flags[i] |= s.style));
  }
  for (const h of marks.hidden) {
    each(h, (i) => (hidden[i] = true));
  }
  const badges = badgesIn(canvas, from, to, marks);
  badges.forEach((b, k) => each(b, (i) => (badge[i] = k)));

  const runs: Run<CellStyle>[] = [];
  let current: { text: string; flags: number; badge: number } | undefined;
  const flush = () => {
    if (current && current.text.length > 0) {
      const pill = current.badge >= 0 || (current.flags & Style.Code) !== 0;
      runs.push({
        text: current.text,
        style: { flags: current.flags, badge: current.badge >= 0 ? badges[current.badge].color : undefined },
        pad: pill ? PILL_PAD : undefined,
      });
    }
    current = undefined;
  };
  for (let i = 0; i < size; i++) {
    const substitute = marks.substitutes.find((s) => s.at === from + i);
    if (substitute) {
      flush();
      runs.push({ text: substitute.text, style: { flags: substitute.style } });
    }
    if (hidden[i]) {
      continue;
    }
    if (!current || current.flags !== flags[i] || current.badge !== badge[i]) {
      flush();
      current = { text: '', flags: flags[i], badge: badge[i] };
    }
    current.text += doc.text[from + i];
  }
  flush();
  return runs;
}

interface Piece {
  readonly text: string;
  readonly offset: Len;
  readonly width: Len;
  readonly css: string;
  /** Style of the colored shape behind the text, if any. */
  readonly pill?: string;
}

/** Height of code pills and badges in em. */
const PILL_HEIGHT = 1.25;

/** Groups the glyphs of a line into as few pseudo elements as possible. */
function* pieces(line: PlacedLine<CellStyle>, shape: BadgeShape): Generator<Piece> {
  const { glyphs } = line;
  const boxed = (g: Glyph<CellStyle>) => needsBox(glyphKind(g.text));
  let offset = len(0);
  let start = 0;
  while (start < glyphs.length) {
    const first = glyphs[start];
    const { run } = first;
    let end = start + 1;
    while (!boxed(first) && end < glyphs.length && glyphs[end].run === run && !boxed(glyphs[end])) {
      end++;
    }
    const group = glyphs.slice(start, end);
    const last = group[group.length - 1];
    const width = lengthOf(group);
    let style = textCss(run.style, shape);
    if (boxed(first)) {
      style += `width:calc(${width.em}em);text-align:center;`;
    } else if (run.pad && first.first) {
      style += `padding-left:${run.pad}em;`;
    }
    if (first.text === IMAGE_ICON) {
      style += 'font-family:codicon;';
    }
    const pill = pillOf(run.style, shape);
    yield {
      text: group.map((g) => g.text).join(''),
      offset,
      width,
      css: style,
      pill: pill && `${pill}border-radius:${corners(first.first, last.last)};`,
    };
    offset = add(offset, width);
    start = end;
  }
}

function corners(left: boolean, right: boolean): string {
  const [l, r] = [left ? '4px' : '0', right ? '4px' : '0'];
  return `${l} ${r} ${r} ${l}`;
}

function pillOf({ flags, badge }: CellStyle, shape: BadgeShape): string | undefined {
  if (badge) {
    return shape === 'outline' ? `box-shadow:inset 0 0 0 1px ${badge};` : `background:${badgeBackground(badge, shape)};`;
  }
  if (flags & Style.Code) {
    return `background:${CODE_BACKGROUND};`;
  }
  return flags & Style.Mark ? `background:${MARK_BACKGROUND};` : undefined;
}

function textCss({ flags, badge }: CellStyle, shape: BadgeShape): string {
  const lines: string[] = [];
  let result = '';
  if (flags & Style.Bold) {
    result += 'font-weight:bold;';
  }
  if (flags & Style.Italic) {
    result += 'font-style:italic;';
  }
  if (flags & Style.Strike) {
    lines.push('line-through');
  }
  if (flags & (Style.Link | Style.Image | Style.Footnote)) {
    result += `color:${ACCENT};`;
  }
  if (flags & Style.Link) {
    lines.push('underline');
  }
  if (flags & Style.Dim) {
    result += `color:${MUTED};`;
  }
  if (badge) {
    result += `font-weight:600;color:${badgeForeground(badge, shape)};`;
  }
  if (lines.length > 0) {
    result += `text-decoration:${lines.join(' ')};`;
  }
  return result;
}
