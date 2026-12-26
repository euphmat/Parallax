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

export type BadgeShape = 'soft' | 'solid' | 'outline';

export interface RenderInput {
  readonly doc: MarkdownDocument;
  /** Lines to draw, inclusive. */
  readonly firstLine: number;
  readonly lastLine: number;
  /** Selections as offsets; empty while the editor is not the active one. */
  readonly selections: readonly Span[];
  readonly features: Features;
  /** Show the source of a whole line instead of only the element under the cursor. */
  readonly revealLine: boolean;
  readonly badges: BadgeMatcher;
  readonly badgeShape: BadgeShape;
  /** Width of the text area in half-width cells. `Infinity` when lines do not wrap. */
  readonly columns: number;
  /** Upper limit for the width of tables, or 0 for the full width. */
  readonly maxTableWidth: number;
  readonly wrap: WrapOptions;
  /**
   * Blanks that make lines higher, see `spacerFor`. Either those already there, or `undefined` if
   * the ones asked for in `Canvas.spacers` will be put in place.
   */
  readonly spacers: ReadonlyMap<number, string> | undefined;
  /** Whether the `|---|` line is only a fraction of a line high, see `package.json`. */
  readonly thinDelimiter: boolean;
}

/** Collects decorations and answers questions about the cursor. */
export class Canvas {
  readonly paints: Paint[] = [];
  /** Blanks to put at the end of lines. */
  readonly spacers = new Map<number, string>();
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

  before(type: StyleKey, at: number, pseudo: Pseudo) {
    this.paints.push({ type, from: at, to: at, before: pseudo });
  }

  after(type: StyleKey, at: number, pseudo: Pseudo) {
    this.paints.push({ type, from: at, to: at, after: pseudo });
  }

  isLineActive(line: number): boolean {
    return this.touches(this.doc.lineStart(line), this.doc.lineEnd(line));
  }

  areLinesActive(first: number, last: number): boolean {
    return this.touches(this.doc.lineStart(first), this.doc.lineEnd(last));
  }

  touches(from: number, to: number): boolean {
    return this.input.selections.some((s) => s.from <= to && s.to >= from);
  }

  /** Whether to show the source of an inline element. */
  isRevealed(owner: Span): boolean {
    return this.input.revealLine
      ? this.areLinesActive(this.doc.lineAt(owner.from), this.doc.lineAt(owner.to))
      : this.touches(owner.from, owner.to);
  }
}
