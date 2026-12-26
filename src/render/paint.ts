import type { Filler } from '../text/filler';
import type { FontMetrics } from '../text/metrics';
import type { WrapOptions } from '../text/wrapping';
import type { MarkdownDocument } from '../markdown/parser';
import type { BadgeMatcher } from '../markdown/badges';
import type { Span } from '../markdown/inline';
import type { StyleKey } from './styles';

/** A pseudo element in front of or behind a range. `text` never contains line breaks. */
export interface Pseudo {
  readonly text?: string;
  readonly css: string;
}

/** One decoration. `type` selects a style from `styles.ts`; pseudo elements are free-form. */
export interface Paint {
  readonly type: StyleKey;
  readonly from: number;
  readonly to: number;
  readonly before?: Pseudo;
  readonly after?: Pseudo;
}

export interface Features {
  readonly headings: boolean;
  readonly tables: boolean;
  readonly codeBlocks: boolean;
  readonly emphasis: boolean;
  readonly links: boolean;
  readonly lists: boolean;
  readonly quotes: boolean;
  readonly rules: boolean;
  readonly frontMatter: boolean;
}

export interface HeadingColors {
  /** Color of the bar, and of the background unless there is another one. */
  readonly accent: string | undefined;
  readonly background: string | undefined;
  /** Color of the text if it is not up to the theme. */
  readonly text: string | undefined;
}

export type BadgeShape = 'soft' | 'solid' | 'outline';

export interface RenderInput {
  readonly doc: MarkdownDocument;
  /** Lines to draw, inclusive. */
  readonly firstLine: number;
  readonly lastLine: number;
  /** Selections as offsets; empty while the editor is not the active one. */
  readonly selections: readonly Span[];
  readonly features: Features;
  /** Colors by level, starting with the first. */
  readonly headings: readonly HeadingColors[];
  readonly badges: BadgeMatcher;
  readonly badgeShape: BadgeShape;
  /** Width of the text area in half-width cells. `Infinity` when lines do not wrap. */
  readonly columns: number;
  /** Upper limit for the width of tables, or 0 for the full width. */
  readonly maxTableWidth: number;
  readonly wrap: WrapOptions;
  /** Whether there is a way to break lines where it suits the tables. */
  readonly canFill: boolean;
  /** What is already in place because of another editor with the same document, which decides. */
  readonly fixed?: FixedLines;
}

/** The width of an editor and what has been added to the lines of the document to suit it. */
export interface FixedLines {
  readonly columns: number;
  readonly fillers: ReadonlyMap<number, readonly Filler[]>;
}

/** Collects decorations and answers questions about the cursor. */
export class Canvas {
  readonly paints: Paint[] = [];
  /** What to add to lines so that the editor breaks them where it should. */
  readonly fillers = new Map<number, readonly Filler[]>();
  /** Lines that start with a little space, one cell wide. */
  readonly indented = new Set<number>();
  /** Whether the width of the editor matters. */
  hasTables = false;
  readonly doc: MarkdownDocument;
  readonly metrics: FontMetrics;

  constructor(readonly input: RenderInput) {
    this.doc = input.doc;
    this.metrics = input.wrap.metrics;
  }

  add(type: StyleKey, from: number, to: number) {
    if (to > from) {
      this.paints.push({ type, from, to });
    }
  }

  /** Decorates whole lines, including empty ones. */
  addLine(type: StyleKey, line: number) {
    this.paints.push({ type, from: this.doc.lineStart(line), to: this.doc.lineEnd(line) });
  }

  /** Leaves a little room between the edge of a background and the text. */
  indent(line: number) {
    this.indented.add(line);
    this.before('indent', this.doc.lineStart(line), { css: 'display:inline-block;width:1ch;' });
  }

  before(type: StyleKey, at: number, pseudo: Pseudo) {
    this.paints.push({ type, from: at, to: at, before: pseudo });
  }

  after(type: StyleKey, at: number, pseudo: Pseudo) {
    this.paints.push({ type, from: at, to: at, after: pseudo });
  }

  isLineActive(line: number): boolean {
    return this.touches(this.doc.lineStart(line), this.doc.lineEnd(line));
  }

  touches(from: number, to: number): boolean {
    return this.input.selections.some((s) => s.from <= to && s.to >= from);
  }

  /** Whether to show the syntax of an element in a table. */
  isRevealed(owner: Span): boolean {
    return this.touches(owner.from, owner.to);
  }
}
