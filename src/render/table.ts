import type { SyntaxNode } from '@lezer/common';
import type { BadgeMatch } from '../markdown/badges';
import { IMAGE_ICON, InlineMarks, LINE_BREAK, type Span } from '../markdown/inline';
import type { MarkdownDocument } from '../markdown/parser';
import { type Filler, fillersFor, firstPlace, TOLERANCE, visibleStartOf } from '../text/filler';
import { add, cells as toCells, Expr, glyphKind, glyphLen, graphemes, type Len, len, measure, needsBox, ZERO } from '../text/metrics';
import { indentOf } from '../text/wrapping';
import { badgesIn, collectInline, displayedLength, paintBadge, paintBoxes, paintHiding, paintInline } from './inlinePaint';
import type { Canvas } from './paint';
import {
  type Align,
  arrangeRow,
  CELL_OVERHEAD,
  type CellLine,
  CellText,
  chooseWidths,
  type Grid,
  gridFor,
  type Part,
  type Unit,
  type VisualLine,
} from './tableLayout';
import { HEADER_BACKGROUND, ICON_EM, LINE, PILL_PAD } from './theme';

interface Cell extends Span {
  /** Everything between the pipes, including blanks. */
  readonly outer: Span;
}

interface Row extends Span {
  readonly line: number;
  /** Start of the line, which may be before that of the row. */
  readonly start: number;
  readonly cells: readonly Cell[];
  readonly pipes: readonly number[];
}

export interface Table {
  readonly header: Row;
  readonly delimiter: Row;
  readonly body: readonly Row[];
  readonly aligns: readonly Align[];
}

export function readTable(node: SyntaxNode, doc: MarkdownDocument): Table | undefined {
  let header: Row | undefined;
  let delimiter: Row | undefined;
  const body: Row[] = [];
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.name === 'TableHeader') {
      header = readRow(child, doc, pipesOf(child));
    } else if (child.name === 'TableDelimiter') {
      const { from } = child;
      delimiter = readRow(
        child,
        doc,
        [...doc.slice(child).matchAll(/\|/g)].map((m) => from + m.index),
      );
    } else if (child.name === 'TableRow') {
      body.push(readRow(child, doc, pipesOf(child)));
    }
  }
  if (!header || !delimiter) {
    return undefined;
  }
  const aligns = delimiter.cells.map((cell): Align => {
    const spec = doc.slice(cell);
    return spec.endsWith(':') ? (spec.startsWith(':') ? 'center' : 'right') : 'left';
  });
  return { header, delimiter, body, aligns };
}

function pipesOf(node: SyntaxNode): number[] {
  return node
    .getChildren('TableDelimiter')
    .filter((d) => d.to - d.from === 1)
    .map((d) => d.from);
}

function readRow(node: SyntaxNode, doc: MarkdownDocument, pipes: readonly number[]): Row {
  const line = doc.lineAt(node.from);
  const to = doc.lineEnd(line);
  const cells: Cell[] = [];
  const push = (from: number, end: number) => {
    const text = doc.text.slice(from, end);
    const lead = text.length - text.trimStart().length;
    const content = text.trim().length;
    const start = content === 0 ? end : from + lead;
    cells.push({ outer: { from, to: end }, from: start, to: start + content });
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
  return { line, start: doc.lineStart(line), from: node.from, to, cells, pipes };
}

/** How a row is distributed over the lines of the editor. */
interface RowLayout {
  /** By column, relative to the start of the row. */
  readonly lines: readonly (readonly CellLine[])[];
  readonly visual: readonly VisualLine[];
  readonly fillers: readonly Filler[];
}

interface Layout {
  readonly grid: Grid;
  /** Widths of the columns as they were chosen, in cells. */
  readonly widths: readonly number[];
  /** The header, the delimiter and the body. */
  readonly rows: readonly RowLayout[];
}

/** Layouts by table source. Moving the cursor must not lay out every table again. */
export class LayoutCache {
  private entries = new Map<string, Layout | undefined>();
  /** Most recent widths of the columns by what tables have in common before and after a change. */
  private widths = new Map<string, readonly number[]>();

  get(key: string, group: string, create: (previous?: readonly number[]) => Layout | undefined): Layout | undefined {
    const cached = this.entries.has(key) ? this.entries.get(key) : create(this.widths.get(group));
    if (cached) {
      this.widths.set(group, cached.widths);
    }
    this.entries.delete(key);
    this.entries.set(key, cached);
    if (this.widths.size > 256) {
      this.widths.delete(this.widths.keys().next().value as string);
    }
    if (this.entries.size > 64) {
      this.entries.delete(this.entries.keys().next().value as string);
    }
    return cached;
  }

  clear() {
    this.entries.clear();
    this.widths.clear();
  }
}

/**
 * Displays a table by moving its source into place.
 *
 * What can be seen is the text of the document itself, so the cursor, selections and search
 * results are where they belong. Syntax is hidden, blanks are made as wide as needed, and rows
 * with a lot of text are broken into lines at the right places by means of fillers.
 */
export function paintTable(canvas: Canvas, node: SyntaxNode, cache: LayoutCache) {
  const { doc, input } = canvas;
  const table = readTable(node, doc);
  if (!table) {
    return;
  }
  const rows = [table.header, table.delimiter, ...table.body];
  canvas.hasTables = true;
  const { fixed } = input;
  const columns = fixed && Math.abs(fixed.columns - input.columns) <= TOLERANCE ? fixed.columns : input.columns;
  const key = `${columns}|${canvas.indented.has(table.header.line)}|${rows.map((row) => doc.lineText(row.line)).join('\n')}`;
  const group = `${columns}|${doc.lineText(table.header.line)}`;
  const layout = cache.get(key, group, (previous) => layOut(canvas, table, rows, columns, previous));
  const isBroken = layout?.rows.some((row) => row.visual.length > 1) ?? true;
  const fits =
    layout &&
    (fixed
      ? layout.rows.every((row, r) => isSame(row.fillers, fixed.fillers.get(rows[r].line)))
      : input.canFill || !isBroken);
  if (!layout || !fits) {
    paintSource(canvas, rows);
    return;
  }
  const painter = new TablePainter(canvas, table, layout.grid, columns);
  rows.forEach((row, r) => {
    if (row.line >= input.firstLine && row.line <= input.lastLine) {
      if (layout.rows[r].fillers.length > 0) {
        canvas.fillers.set(row.line, layout.rows[r].fillers);
      }
      painter.paintRow(row, layout.rows[r], r);
    }
  });
  painter.paintEnd(rows[rows.length - 1], layout.rows[rows.length - 1].visual.length);
}

function isSame(a: readonly Filler[], b: readonly Filler[] = []): boolean {
  return a.length === b.length && a.every((filler, i) => filler.at === b[i].at && filler.text === b[i].text);
}

/** What remains if a table cannot be displayed as such. */
function paintSource(canvas: Canvas, rows: readonly Row[]) {
  for (const row of rows) {
    row.pipes.forEach((pipe) => canvas.add('pipe', pipe, pipe + 1));
  }
  canvas.add('syntax', rows[1].from, rows[1].to);
  const marks = new InlineMarks();
  const [from, to] = [rows[0].from, rows[rows.length - 1].to];
  canvas.doc.tree.iterate({ from, to, enter: (n) => collectInline(canvas, n, marks) });
  paintInline(canvas, marks);
  badgesIn(canvas, from, to, marks).forEach((b) => paintBadge(canvas, b));
}

function layOut(canvas: Canvas, table: Table, rows: readonly Row[], columns: number, previous?: readonly number[]): Layout | undefined {
  const { doc, metrics, input } = canvas;
  const columnCount = table.header.cells.length;
  const isDelimiter = (row: Row) => row === table.delimiter;
  const texts = rows.map((row) =>
    isDelimiter(row) ? [] : row.cells.slice(0, columnCount).map((cell) => new CellText(readCell(canvas, cell).units, metrics)),
  );
  const prefix = toCells(originOf(table, canvas), metrics);
  const limit = input.maxTableWidth > 0 ? Math.min(columns, input.maxTableWidth) : columns;
  const available = Number.isFinite(columns) ? limit - TOLERANCE - prefix - columnCount * CELL_OVERHEAD - 1 : Infinity;
  const widths = chooseWidths(texts, columnCount, available, previous);
  if (!widths) {
    return undefined;
  }
  const lines = texts.map((row) => row.map((cell, c) => cell.lines(widths[c])));
  const grid = gridFor(lines, columnCount);
  lines[1] = table.delimiter.cells
    .slice(0, columnCount)
    .map((cell, c) => delimiterLine(cell, Math.floor(grid.widths[c].cells(metrics) + 0.01)));
  return {
    grid,
    widths,
    rows: rows.map((row, r) => {
      const text = doc.lineText(row.line);
      const visual = arrangeRow(row, lines[r], text, columns, input.wrap, isDelimiter(row));
      const starts = visual.slice(1).map((line) => line.from - row.start);
      const relative = (span: Span) => ({ from: span.from - row.start, to: span.to - row.start });
      return {
        lines: lines[r].map((cell) => cell.map((l) => ({ ...l, ...relative(l), visibleTo: l.visibleTo - row.start }))),
        visual: visual.map((v) => ({ ...relative(v), parts: v.parts.map((p) => ({ ...p, ...relative(p) })) })),
        fillers: fillersFor(text, starts, columns, input.wrap),
      };
    }),
  };
}

/** Only as many dashes are displayed as fit into the column. */
function delimiterLine(cell: Cell, width: number): CellLine[] {
  const visibleTo = Math.min(cell.to, cell.from + Math.max(1, width));
  return [{ from: cell.from, to: cell.to, visibleTo, len: len(visibleTo - cell.from, 0, visibleTo - cell.from) }];
}

/** The space in front of the table, such as the mark of a quote. */
function originOf({ header }: Table, { doc, metrics, indented }: Canvas): Len {
  const lead = indented.has(header.line) ? 1 : 0;
  return add(len(lead), measure(doc.text.slice(header.start, header.from), metrics));
}

interface CellContent {
  readonly units: readonly Unit[];
  readonly marks: InlineMarks;
  readonly badges: readonly BadgeMatch[];
}

/** Takes the text of a cell apart. */
function readCell(canvas: Canvas, { from, to }: Span): CellContent {
  const { doc, metrics } = canvas;
  const marks = new InlineMarks();
  if (to <= from) {
    return { units: [], marks, badges: [] };
  }
  doc.tree.iterate({ from, to, enter: (n) => collectInline(canvas, n, marks, true) });
  const badges = badgesIn(canvas, from, to, marks);

  const units: Unit[] = [];
  let start = from;
  /** Width of the hidden syntax that belongs to the next unit. */
  let pending = ZERO;
  const push = (end: number, text: string, length: Len, glued = false) => {
    units.push({ from: start, to: end, text, len: add(pending, length), glued });
    start = end;
    pending = ZERO;
  };
  const extend = (end: number, length: Len, endsLine = false) => {
    const last = units.pop() as Unit;
    units.push({ ...last, to: end, len: add(last.len, length), endsLine: last.endsLine || endsLine });
    start = end;
  };
  const addText = (at: number, end: number) => {
    let position = at;
    for (const glyph of graphemes(doc.text.slice(at, end))) {
      const next = position + glyph.length;
      const inBadge = badges.find((b) => b.from <= position && b.to >= next);
      const pads = inBadge ? Number(inBadge.from === position) + Number(inBadge.to === next) : 0;
      const length = add(glyphLen(glyphKind(glyph), metrics), len(0, pads * PILL_PAD));
      push(next, glyph, length, inBadge !== undefined && inBadge.from !== position);
      position = next;
    }
  };
  let at = from;
  for (const hidden of [...marks.hidden].sort((a, b) => a.from - b.from)) {
    if (hidden.from < at) {
      continue;
    }
    addText(at, hidden.from);
    at = hidden.to;
    const pad = len(0, hidden.pad ? PILL_PAD : 0);
    const substitute = marks.substitutes.find((s) => s.at === hidden.from)?.text;
    const isOpening = hidden.from === hidden.owner.from && hidden.to < hidden.owner.to;
    if (substitute === LINE_BREAK) {
      if (units.length === 0) {
        push(at, '', ZERO);
      }
      extend(at, ZERO, true);
    } else if (substitute && substitute !== IMAGE_ICON) {
      push(at, substitute, substituteLength(canvas, substitute));
    } else if (isOpening || units.length === 0) {
      pending = add(pending, pad, len(0, substitute ? ICON_EM : 0));
    } else {
      extend(at, pad);
    }
  }
  addText(at, to);
  if (start < to) {
    if (units.length > 0) {
      extend(to, pending);
    } else {
      push(to, '', ZERO);
    }
  }
  return { units, marks, badges };
}

function substituteLength(canvas: Canvas, text: string): Len {
  const hasIcon = text.startsWith(IMAGE_ICON);
  return add(len(0, hasIcon ? ICON_EM : 0), measure(hasIcon ? text.slice(1) : text, canvas.metrics));
}

/** A cell while its row is being painted. */
interface OpenCell {
  readonly cell: Cell;
  readonly content: CellContent;
  readonly lines: readonly CellLine[];
  /** Whether the cursor is in it. */
  readonly isActive: boolean;
}

class TablePainter {
  /** Position of the first pipe. */
  private readonly origin: Len;
  private readonly tableWidth: Expr;

  constructor(
    private readonly canvas: Canvas,
    private readonly table: Table,
    private readonly grid: Grid,
    private readonly columns: number,
  ) {
    this.origin = originOf(table, canvas);
    this.tableWidth = grid.edges[grid.edges.length - 1];
  }

  paintRow(row: Row, layout: RowLayout, index: number) {
    const { canvas, table } = this;
    const firstPaint = canvas.paints.length;
    const isHeader = row === table.header;
    const isDelimiter = row === table.delimiter;
    this.paintBackground(row, index);

    const cells = layout.lines.map((lines, c): OpenCell => {
      const cell = row.cells[c];
      const isActive = canvas.touches(cell.outer.from, cell.outer.to);
      const content = isDelimiter ? EMPTY : readCell(canvas, cell);
      paintHiding(canvas, content.marks);
      content.badges.forEach((b) => paintBadge(canvas, b));
      paintBoxes(canvas, cell.from, cell.to);
      if (isHeader) {
        canvas.add('bold', cell.from, cell.to);
      }
      return { cell, content, lines: lines.map((l) => shift(l, row.start)), isActive };
    });
    if (isDelimiter) {
      const isActive = canvas.isLineActive(row.line);
      canvas.add(isActive ? 'syntax' : 'ghost', row.from, row.to);
    }
    row.pipes.forEach((pipe) => canvas.add('ghost', pipe, pipe + 1));

    // Syntax that appears at the cursor can make a line too long for its column. What follows
    // then has to make way, so nothing may be drawn on another line than its own.
    const isLoose = cells.some(
      ({ cell, content, isActive }, c) =>
        isActive &&
        cells[c].lines.some((line) => {
          const width = displayedLength(canvas, line.from, line.visibleTo, content.marks, content.badges);
          return cell.to > cell.from && toCells(width, canvas.metrics) > this.grid.widths[c].cells(canvas.metrics) + 1.01;
        }),
    );
    const indent = Number.isFinite(this.columns) ? indentOf(canvas.doc.lineText(row.line), this.columns, canvas.input.wrap) : 0;
    layout.visual.forEach((visual, v) => {
      this.paintLine(row, cells, shift(visual, row.start), visual.parts.map((p) => shift(p, row.start)), v, layout, indent, isLoose);
    });
    for (const { at } of layout.fillers) {
      this.keepOff(row.start + at, firstPaint);
    }
  }

  /** Splits decorations that extend across a filler, which would otherwise become part of them. */
  private keepOff(at: number, firstPaint: number) {
    const { paints } = this.canvas;
    for (let i = paints.length - 1; i >= firstPaint; i--) {
      const paint = paints[i];
      if (paint.from < at && paint.to > at && !/^(?:filler|backdrop):/.test(paint.type)) {
        paints.splice(i, 1, { ...paint, to: at }, { ...paint, from: at });
      }
    }
  }

  private paintLine(
    row: Row,
    cells: readonly OpenCell[],
    { from }: Span,
    parts: readonly Part[],
    v: number,
    layout: RowLayout,
    indent: number,
    isLoose: boolean,
  ) {
    const { canvas, grid } = this;
    const { metrics } = canvas;
    const origin = Expr.of(this.origin);
    const place = v === 0 ? firstPlace(canvas.doc.lineText(row.line)) : from - row.start;
    const filler = layout.fillers.find((f) => f.at === place);
    /** Position on the screen so far. */
    let x = Expr.of(v > 0 ? len(indent, 0, indent) : canvas.indented.has(row.line) ? len(1) : ZERO);
    /** Space in front of the filler on the first line. */
    let first = '0px';
    /** Moves on to a position by means of space in front of the text at an offset. */
    const moveTo = (target: Expr, at: number, behindText = false) => {
      const distance = target.minus(x);
      if (at === from && v > 0) {
        const limit = isLoose ? `${Math.max(0, Math.floor(this.columns - indent - this.lengthOf(cells, parts) - 1))}ch` : '';
        const margin = `calc(${distance.css(metrics)})`;
        this.paintFiller(filler, row, limit ? `min(${margin}, ${limit})` : margin);
      } else if (v === 0 && filler && at === row.start + filler.at) {
        // Next to a filler there is no place for a pseudo element.
        first = `max(0px, ${distance.css(metrics)})`;
      } else if (distance.cells(metrics) > 0.01) {
        const pad = { css: `display:inline-block;width:max(0px, ${distance.css(metrics)});` };
        // In the same place, "before" comes before "after".
        if (behindText) {
          canvas.after('tablePad', at, pad);
        } else {
          canvas.before('tablePad', at, pad);
        }
      } else {
        return;
      }
      x = target;
    };
    for (const part of parts) {
      const open = cells[part.column];
      if (!open) {
        canvas.add('dim', part.from, part.to);
        continue;
      }
      const { cell, content, lines, isActive } = open;
      const line = lines[part.line];
      const column = part.column;
      const edge = origin.plus(grid.edges[column]);
      const end = origin.plus(grid.edges[column + 1]);
      const left = line ? edge.plus(len(2)).plus(this.alignOffset(column, line.len)) : edge.plus(len(2));
      if (!isActive && !isLoose && v > part.line) {
        canvas.add(`raise:${v - part.line}`, part.from, part.to);
      }

      let at = part.from;
      if (at < cell.outer.from) {
        // The first cell, with whatever is in front of it.
        x = x.plus(measure(canvas.doc.text.slice(at, cell.outer.from), metrics));
        at = cell.outer.from;
      }
      if (at < cell.from && at >= cell.outer.from && cell.to > cell.from) {
        const blanks = Math.min(cell.from, part.to) - at;
        if (at === from && v > 0) {
          moveTo(edge.plus(len(1)), at);
        }
        const room = Math.max(0, Math.floor(left.minus(x).cells(metrics) + 0.01));
        const shown = Math.min(blanks, room);
        canvas.add('hide', at + shown, at + blanks);
        x = x.plus(len(shown, 0, shown));
        at += blanks;
      }
      if (at < cell.to && line && at < part.to) {
        const start = Math.max(at, line.from);
        // The rest of a line continues where the first part ends, unless that is one line higher up.
        const isBelow = v > part.line && (isActive || isLoose);
        moveTo(isBelow ? left : left.plus(this.displayed(content, line.from, start)), start);
        const visibleTo = Math.min(part.to, Math.max(start, line.visibleTo));
        x = x.plus(this.displayed(content, start, visibleTo));
        at = Math.min(part.to, line.to);
        // The blank at the end of a line, or the dashes for which there is no space.
        if (isActive && content !== EMPTY) {
          x = x.plus(this.displayed(content, visibleTo, at));
        } else {
          canvas.add('hide', visibleTo, at);
        }
      }
      if (part.to > cell.to) {
        const blanksTo = Math.min(part.to, cell.outer.to);
        const blanks = Math.max(0, blanksTo - at);
        if (at === from && v > 0) {
          moveTo(left, at);
        }
        const room = Math.max(0, Math.floor(end.minus(x).cells(metrics) + 0.01));
        const shown = Math.min(blanks, room);
        canvas.add('hide', at + shown, at + blanks);
        x = x.plus(len(shown, 0, shown));
        if (part.to > cell.outer.to) {
          moveTo(end, cell.outer.to, true);
          x = x.plus(len(1, 0, 1));
        }
      }
    }
    if (v === 0) {
      this.paintFiller(filler, row, first);
    }
  }

  /** Length of source text as displayed at the moment. */
  private displayed({ marks, badges }: CellContent, from: number, to: number): Len {
    return displayedLength(this.canvas, from, to, marks, badges);
  }

  private lengthOf(cells: readonly OpenCell[], parts: readonly Part[]): number {
    const { metrics } = this.canvas;
    return parts.reduce((sum, part) => {
      const open = cells[part.column];
      return open ? sum + Math.max(this.gridWidth(part, open), toCells(this.displayed(open.content, part.from, part.to), metrics)) : sum;
    }, 0);
  }

  /** The least space a part takes up. */
  private gridWidth(part: Part, { cell }: OpenCell): number {
    return part.to > cell.to ? this.grid.widths[part.column].cells(this.canvas.metrics) + CELL_OVERHEAD - 1 : 0;
  }

  /**
   * Hides a filler and moves what follows it. Styles only apply to a hint together with the
   * characters next to it, for which the effect has to be undone.
   */
  private paintFiller(filler: Filler | undefined, row: Row, margin: string) {
    if (!filler) {
      return;
    }
    const { canvas } = this;
    const { metrics } = canvas;
    const at = row.start + filler.at;
    const text = canvas.doc.text;
    const width = `calc(${Expr.of(measure(visibleStartOf(filler), metrics)).css(metrics)})`;
    const before = graphemes(text.slice(Math.max(row.start, at - 20), at)).at(-1) ?? '';
    const [after = ''] = graphemes(text.slice(at, Math.min(row.to, at + 20)));
    canvas.add(`filler:${margin}|${width}`, at - before.length, at + after.length);
    for (const [glyph, from] of [[before, at - before.length], [after, at]] as const) {
      const kind = glyphKind(glyph);
      const style = !needsBox(kind) ? 'besideFiller' : kind === 'emoji' ? 'emojiBesideFiller' : 'looseBesideFiller';
      canvas.add(style, from, from + glyph.length);
    }
  }

  private alignOffset(column: number, content: Len): Expr {
    const align = this.table.aligns[column] ?? 'left';
    if (align === 'left') {
      return Expr.zero;
    }
    const free = this.grid.widths[column].minus(content);
    return align === 'right' ? free : free.half();
  }

  /** The lines around the cells. */
  private paintBackground(row: Row, index: number) {
    const { canvas, table, grid } = this;
    const left = Expr.of(this.origin).plus(len(0.5));
    const css = (e: Expr) => e.css(canvas.metrics);
    const layers = grid.edges.map(
      (edge) => `linear-gradient(${LINE},${LINE}) calc(${css(left.plus(edge))}) 0/1px 100% no-repeat`,
    );
    if (row === table.header) {
      layers.push(
        `linear-gradient(${HEADER_BACKGROUND},${HEADER_BACKGROUND}) calc(${css(left)}) 0/calc(${css(this.tableWidth)}) 100% no-repeat`,
      );
    }
    canvas.addLine(`backdrop:background:${layers.join(',')};width:calc(${css(left.plus(this.tableWidth))} + 1px) !important;`, row.line);
    if (row === table.delimiter) {
      // The line is in the middle, which leaves some room above and below it.
      this.paintBox(row.start, `height:.5lh;background:${HEADER_BACKGROUND};border-bottom:1px solid ${LINE};`);
    } else if (index !== 2) {
      this.paintBox(row.start, `border-top:1px solid ${LINE};`);
    }
  }

  private paintBox(at: number, style: string) {
    const { metrics } = this.canvas;
    const left = Expr.of(this.origin).plus(len(0.5)).css(metrics);
    this.canvas.before('tableBox', at, {
      css: `position:absolute;box-sizing:border-box;top:0;left:calc(${left});width:calc(${this.tableWidth.css(metrics)} + 1px);${style}`,
    });
  }

  /** Closes the table at the bottom. */
  paintEnd(last: Row, height: number) {
    const { canvas } = this;
    const { doc, input } = canvas;
    const next = last.line + 1;
    if (next < doc.lineCount) {
      if (next >= input.firstLine && next <= input.lastLine) {
        this.paintBox(doc.lineStart(next), `border-top:1px solid ${LINE};`);
      }
    } else if (last.line <= input.lastLine) {
      this.paintBox(last.start, `height:${height}lh;border-bottom:1px solid ${LINE};`);
    }
  }
}

const EMPTY: CellContent = { units: [], marks: new InlineMarks(), badges: [] };

function shift<T extends Span>(span: T, offset: number): T {
  const moved = { ...span, from: span.from + offset, to: span.to + offset };
  return 'visibleTo' in span ? { ...moved, visibleTo: (span.visibleTo as number) + offset } : moved;
}
