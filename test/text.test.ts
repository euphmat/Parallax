import { describe, expect, it } from 'vitest';
import { breakLines, clampLines, toGlyphs, type Glyph } from '../src/text/fitting';
import { cells, css, Expr, glyphKind, graphemes, guessRatio, len, measure } from '../src/text/metrics';
import { ANCHOR, spacerFor } from '../src/text/spacer';
import { wrapOffsets } from '../src/text/wrapping';
import { METRICS, WRAP } from './helpers';

const lines = (text: string, columns: number) => {
  const offsets = [0, ...wrapOffsets(text, columns, WRAP), text.length];
  return offsets.slice(1).map((to, i) => text.slice(offsets[i], to));
};

describe('measuring', () => {
  it('keeps half-width and full-width characters apart', () => {
    expect(measure('abc', METRICS)).toEqual(len(3, 0, 3));
    expect(measure('表a', METRICS)).toEqual(len(1, 1, 2));
    expect(cells(measure('表a', METRICS), METRICS)).toBe(3);
  });

  it('counts two cells for full-width characters if the editor does', () => {
    expect(measure('表', { ...METRICS, twoCells: true })).toEqual(len(2));
  });

  it('classifies characters', () => {
    expect(['a', 'é', 'я', '表', 'Ａ', 'ｱ', '→', '①', '✅', '👨‍👩‍👧', '\u200b'].map(glyphKind)).toEqual([
      'half', 'half', 'half', 'full', 'full', 'halfKana', 'loose', 'loose', 'emoji', 'emoji', 'zero',
    ]);
  });

  it('does not take combined characters apart', () => {
    expect(graphemes('a👨‍👩‍👧b')).toEqual(['a', '👨‍👩‍👧', 'b']);
    expect(graphemes('か\u3099')).toHaveLength(1);
  });

  it('writes lengths as CSS', () => {
    expect(css(len(2, -0.5), METRICS)).toBe('2ch - 0.5em');
    expect(css(len(0), METRICS)).toBe('0px');
    expect(css(len(2, 0, 2), { ...METRICS, letterSpacing: 0.5 })).toBe('2ch + 1px');
  });

  it('leaves the choice of the longest text to the browser only where it depends on the font', () => {
    expect(Expr.max([len(3), len(5)]).css(METRICS)).toBe('5ch');
    expect(Expr.max([len(5), len(1, 2)]).plus(len(1)).css(METRICS)).toBe('max(5ch, 1ch + 2em) + 1ch');
    expect(Expr.max([len(5), len(1, 2.5)]).cells(METRICS)).toBe(6);
  });

  it('knows the proportions of common fonts', () => {
    expect(guessRatio("'HackGen Console NF', monospace")).toBe(0.5);
    expect(guessRatio('Something Else')).toBe(0.6);
  });
});

describe('wrapping like the editor', () => {
  it('breaks at blanks', () => {
    expect(lines('aaaa bbbb cccc', 10)).toEqual(['aaaa bbbb ', 'cccc']);
  });

  it('breaks between ideographs but not in front of punctuation', () => {
    expect(lines('一二三四五。六', 10)).toEqual(['一二三四', '五。六']);
  });

  it('breaks words that are too long', () => {
    expect(lines('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij']);
  });

  it('takes the indentation of further lines into account', () => {
    expect(lines('  aaaa bbbb cccc', 8)).toEqual(['  aaaa ', 'bbbb ', 'cccc']);
  });

  it('does not break without wrapping', () => {
    expect(wrapOffsets('aaaa bbbb', Infinity, WRAP)).toEqual([]);
  });
});

describe('blanks that make a line higher', () => {
  const text = '|名前|`string`|';
  const height = (added: string, columns: number) => wrapOffsets(text + added, columns, WRAP).length + 1;

  it.each([2, 3, 5])('give a height of %i lines', (wanted) => {
    const spacer = spacerFor(text, wanted, 40, WRAP);
    expect(spacer.startsWith(ANCHOR)).toBe(true);
    // Also if the width of the editor is not known exactly.
    expect([38, 40, 42].map((columns) => height(spacer, columns))).toEqual([wanted, wanted, wanted]);
  });

  it('are not needed if the line is high enough', () => {
    expect(spacerFor(text, 1, 40, WRAP)).toBe('');
    expect(spacerFor(text, 3, Infinity, WRAP)).toBe('');
  });
});

describe('breaking the text of a cell', () => {
  const broken = (text: string, width: number, pad?: number) => {
    const result = breakLines(toGlyphs([{ text, style: 0, pad }], METRICS), width, METRICS);
    return result.map(textOf);
  };
  const textOf = (line: readonly Glyph<number>[]) => line.map((g) => g.text).join('');

  it('breaks at blanks and drops them', () => {
    expect(broken('one two three', 8)).toEqual(['one two', 'three']);
  });

  it('follows the Japanese rules for line starts and ends', () => {
    expect(broken('あいう、えお', 6)).toEqual(['あい', 'う、え', 'お']);
    expect(broken('あい「うえ」', 6)).toEqual(['あい', '「う', 'え」']);
  });

  it('breaks where the source says so', () => {
    expect(broken('a\nb', 8)).toEqual(['a', 'b']);
  });

  it('marks the cut when there are too many lines', () => {
    const all = breakLines(toGlyphs([{ text: 'あいうえおかきく', style: 0 }], METRICS), 6, METRICS);
    const { lines: kept, clipped } = clampLines(all, 2, 6, METRICS, 1);
    expect(clipped).toBe(true);
    expect(kept.map(textOf)).toEqual(['あいう', 'えお…']);
  });
});
