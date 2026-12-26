/**
 * Text measurement without access to the DOM.
 *
 * An extension cannot measure glyphs, but in a monospace editor every glyph is either exactly
 * one half-width cell (`1ch`) or, when it comes from a CJK fallback font, exactly one em square
 * (`1em`). Keeping the two units apart lets the browser do the final arithmetic, so columns line
 * up to the pixel for any font, size and zoom level.
 */
export interface Len {
  /** Half-width cells. */
  readonly ch: number;
  /** Em squares. */
  readonly em: number;
  /** Number of glyphs, needed only for `editor.letterSpacing`. */
  readonly n: number;
}

export interface FontMetrics {
  /** Estimated width of a half-width cell in em. Only used to compare lengths, never to draw. */
  readonly ratio: number;
  /** `editor.fullwidthCharacterWidth: twoCells` forces full-width glyphs into two cells. */
  readonly twoCells: boolean;
  /** `editor.letterSpacing` in px. */
  readonly letterSpacing: number;
}

export const DEFAULT_METRICS: FontMetrics = { ratio: 0.6, twoCells: false, letterSpacing: 0 };

export const ZERO: Len = { ch: 0, em: 0, n: 0 };

/** Widths reserved for glyphs whose font, and therefore advance, cannot be known up front. */
export const LOOSE_EM = 1;
export const EMOJI_EM = 1.4;

export function len(ch: number, em = 0, n = 0): Len {
  return { ch, em, n };
}

export function add(...lens: readonly Len[]): Len {
  let ch = 0;
  let em = 0;
  let n = 0;
  for (const l of lens) {
    ch += l.ch;
    em += l.em;
    n += l.n;
  }
  return { ch, em, n };
}

export function sub(a: Len, b: Len): Len {
  return { ch: a.ch - b.ch, em: a.em - b.em, n: a.n - b.n };
}

/** Approximate length in half-width cells, for comparisons and layout decisions. */
export function cells(l: Len, m: FontMetrics): number {
  return l.ch + l.em / m.ratio;
}

function num(value: number): string {
  return String(Math.round(value * 1000) / 1000);
}

/** The terms of a CSS `calc()` expression for a length. */
export function css(l: Len, m: FontMetrics): string {
  const terms: string[] = [];
  const push = (value: number, unit: string) => {
    if (Math.abs(value) < 0.0005) {
      return;
    }
    const sign = value < 0 ? '-' : '+';
    terms.push(terms.length === 0 ? `${num(value)}${unit}` : `${sign} ${num(Math.abs(value))}${unit}`);
  };
  push(l.ch, 'ch');
  push(l.em, 'em');
  push(l.n * m.letterSpacing, 'px');
  return terms.length > 0 ? terms.join(' ') : '0px';
}

/** Same definition as VS Code, so that wrapping estimates agree with the editor. */
export function isFullWidth(code: number): boolean {
  return (
    (code >= 0x2e80 && code <= 0xd7af) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xff01 && code <= 0xff5e) ||
    (code >= 0xffe0 && code <= 0xffe6)
  );
}

export type GlyphKind = 'half' | 'full' | 'halfKana' | 'loose' | 'emoji' | 'zero';

const EMOJI = /^(?:\p{Emoji_Presentation}|\p{Extended_Pictographic}\uFE0F|[\u{1F1E6}-\u{1F1FF}])/u;
const ZERO_WIDTH = /^[\p{Mn}\p{Me}\u200B-\u200D\u2060\uFE00-\uFE0F]+$/u;

export function glyphKind(grapheme: string): GlyphKind {
  const code = grapheme.codePointAt(0) ?? 0;
  if (code < 0x0300 && grapheme.length === 1) {
    return 'half';
  }
  if (ZERO_WIDTH.test(grapheme)) {
    return 'zero';
  }
  if (EMOJI.test(grapheme)) {
    return 'emoji';
  }
  if (isFullWidth(code) || code >= 0x20000) {
    return 'full';
  }
  if (code >= 0xff61 && code <= 0xff9f) {
    return 'halfKana';
  }
  // Greek, Cyrillic and friends ship with practically every coding font. Everything from general
  // punctuation upwards (arrows, circled digits, geometric shapes, ...) may or may not.
  return code < 0x2000 ? 'half' : 'loose';
}

export function glyphLen(kind: GlyphKind, m: FontMetrics): Len {
  switch (kind) {
    case 'half':
      return { ch: 1, em: 0, n: 1 };
    case 'full':
      return m.twoCells ? { ch: 2, em: 0, n: 0 } : { ch: 0, em: 1, n: 1 };
    case 'halfKana':
      return { ch: 0, em: 0.5, n: 1 };
    case 'loose':
      return { ch: 0, em: LOOSE_EM, n: 0 };
    case 'emoji':
      return { ch: 0, em: EMOJI_EM, n: 0 };
    case 'zero':
      return ZERO;
  }
}

/** Glyphs that need a box of fixed width to stay on the grid. */
export function needsBox(kind: GlyphKind): boolean {
  return kind === 'loose' || kind === 'emoji';
}

const COMPLEX = /[\u0300-\u036f\u0483-\u1fff\u200b-\u200f\u20d0-\u20ff\u3099\u309a\ufe00-\ufe0f\ud83c-\ud83e]/;
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export function graphemes(text: string): string[] {
  if (!COMPLEX.test(text)) {
    return Array.from(text);
  }
  const result: string[] = [];
  for (const { segment } of segmenter.segment(text)) {
    result.push(segment);
  }
  return result;
}

export function measure(text: string, m: FontMetrics): Len {
  let ch = 0;
  let em = 0;
  let n = 0;
  for (const g of graphemes(text)) {
    const l = glyphLen(glyphKind(g), m);
    ch += l.ch;
    em += l.em;
    n += l.n;
  }
  return { ch, em, n };
}

/**
 * The longest of several lengths. Which one wins depends on the real font, so every candidate
 * that could win is kept and the decision is left to CSS `max()`.
 */
export function frontier(lens: readonly Len[]): Len[] {
  const result: Len[] = [];
  const sorted = [...lens].sort((a, b) => b.ch - a.ch || b.em - a.em);
  let bestEm = -Infinity;
  for (const l of sorted) {
    if (l.em > bestEm) {
      result.push(l);
      bestEm = l.em;
    }
  }
  return result.length > 0 ? result : [ZERO];
}

type Group = readonly Len[];

/** A sum of plain lengths and `max()` groups, written out as a CSS expression. */
export class Expr {
  static readonly zero = new Expr(ZERO, [], []);

  private constructor(
    private readonly base: Len,
    private readonly added: readonly Group[],
    private readonly subtracted: readonly Group[],
  ) {}

  static of(l: Len): Expr {
    return new Expr(l, [], []);
  }

  static max(lens: readonly Len[]): Expr {
    const candidates = frontier(lens);
    return candidates.length === 1 ? Expr.of(candidates[0]) : new Expr(ZERO, [candidates], []);
  }

  plus(other: Expr | Len): Expr {
    return other instanceof Expr
      ? Expr.reduced(add(this.base, other.base), [...this.added, ...other.added], [...this.subtracted, ...other.subtracted])
      : new Expr(add(this.base, other), this.added, this.subtracted);
  }

  minus(other: Expr | Len): Expr {
    return other instanceof Expr
      ? Expr.reduced(sub(this.base, other.base), [...this.added, ...other.subtracted], [...this.subtracted, ...other.added])
      : new Expr(sub(this.base, other), this.added, this.subtracted);
  }

  /** Drops groups that cancel each other out, as when comparing two positions in the same table. */
  private static reduced(base: Len, added: readonly Group[], subtracted: readonly Group[]): Expr {
    const rest = [...subtracted];
    const kept = added.filter((group) => {
      const index = rest.indexOf(group);
      if (index !== -1) {
        rest.splice(index, 1);
      }
      return index === -1;
    });
    return new Expr(base, kept, rest);
  }

  half(): Expr {
    const halve = (l: Len): Len => ({ ch: l.ch / 2, em: l.em / 2, n: l.n / 2 });
    const halveAll = (groups: readonly Group[]) => groups.map((g) => g.map(halve));
    return new Expr(halve(this.base), halveAll(this.added), halveAll(this.subtracted));
  }

  css(m: FontMetrics): string {
    const max = (g: Group) => `max(${g.map((l) => css(l, m)).join(', ')})`;
    const base = css(this.base, m);
    const terms = [...this.added.map(max), ...(base === '0px' && this.added.length > 0 ? [] : [base])];
    return [terms.join(' + '), ...this.subtracted.map(max)].join(' - ');
  }

  cells(m: FontMetrics): number {
    const total = (groups: readonly Group[]) => groups.reduce((sum, g) => sum + Math.max(...g.map((l) => cells(l, m))), 0);
    return cells(this.base, m) + total(this.added) - total(this.subtracted);
  }
}

/** Advance of a half-width cell in em for common coding fonts. */
const FONT_RATIOS: Record<string, number> = {
  menlo: 0.602,
  monaco: 0.6,
  'sf mono': 0.618,
  'dejavu sans mono': 0.602,
  'droid sans mono': 0.6,
  hack: 0.602,
  consolas: 0.55,
  inconsolata: 0.5,
  'cascadia code': 0.586,
  'cascadia mono': 0.586,
  iosevka: 0.5,
  'ubuntu mono': 0.5,
  'ms gothic': 0.5,
  'bizud gothic': 0.5,
  'biz udgothic': 0.5,
  'osaka-mono': 0.5,
  'noto sans mono cjk jp': 0.5,
  'source han mono': 0.5,
  'source han code jp': 0.667,
  ricty: 0.5,
  'ricty diminished': 0.5,
  myrica: 0.5,
  cica: 0.5,
  hackgen: 0.5,
  'hackgen console': 0.5,
  'hackgen console nf': 0.5,
  'hackgen35 console': 0.6,
  hackgen35: 0.6,
  'udev gothic': 0.5,
  'udev gothic nf': 0.5,
  'udev gothic 35': 0.6,
  plemoljp: 0.5,
  'plemoljp console': 0.5,
  'plemoljp console nf': 0.5,
  plemoljp35: 0.6,
  'firge console': 0.5,
  firge: 0.5,
  'moralerspace neon': 0.5,
  'moralerspace argon': 0.5,
  'sarasa mono j': 0.5,
  'sarasa term j': 0.5,
};

export function guessRatio(fontFamily: string): number {
  for (const family of fontFamily.split(',')) {
    const name = family.trim().replace(/^['"]|['"]$/g, '').toLowerCase();
    if (name in FONT_RATIOS) {
      return FONT_RATIOS[name];
    }
  }
  return DEFAULT_METRICS.ratio;
}
