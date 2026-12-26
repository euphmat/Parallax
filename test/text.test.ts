import { describe, expect, it } from 'vitest';
import { fillersFor, TOLERANCE, visualStarts } from '../src/text/filler';
import { cells, css, Expr, glyphKind, graphemes, guessRatio, len, measure } from '../src/text/metrics';
import { wrapOffsets, wrapWidth } from '../src/text/wrapping';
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

  it('compares positions that share a column of unknown width', () => {
    const column = Expr.max([len(5), len(1, 2)]);
    expect(column.plus(len(4)).minus(column.plus(len(1))).css(METRICS)).toBe('3ch');
    expect(column.minus(len(1)).css(METRICS)).toBe('max(5ch, 1ch + 2em) + -1ch');
    expect(Expr.of(len(9)).minus(column).css(METRICS)).toBe('9ch - max(5ch, 1ch + 2em)');
    expect(Expr.of(len(9)).minus(column).cells(METRICS)).toBe(4);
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

describe('fillers', () => {
  const text = '|名前|`string`|姓と名を半角スペースでつなげて表示する|some words, too|';
  const columns = 40;

  it.each([
    ['between ideographs', [19, 27]],
    ['between words', [19, 32, 45]],
    ['in the middle of a word', [10, 25, 41]],
    ['behind a pipe', [13, 26, 36]],
    ['in front of a pipe', [12, 25, 35]],
  ])('break a line %s', (_, starts) => {
    const fillers = fillersFor(text, starts, columns, WRAP);
    for (let actual = columns - TOLERANCE; actual <= columns + TOLERANCE; actual++) {
      expect(visualStarts(text, fillers, actual, WRAP), `${actual} columns`).toEqual(starts);
    }
  });

  it('start with the character that follows, for the sake of block cursors', () => {
    const [first, second] = fillersFor(text, [19], columns, WRAP);
    expect([first.at, first.text[0]]).toEqual([1, '名']);
    expect([second.at, second.text[0]]).toEqual([19, text[19]]);
  });

  it('leave room for a few characters where lines are short', () => {
    const starts = [13, 22, 30];
    const fillers = fillersFor(text, starts, 60, WRAP);
    for (const at of [5, 16, 25]) {
      const typed = `${text.slice(0, at)}文字${text.slice(at)}`;
      const move = (offset: number) => (offset >= at ? offset + 2 : offset);
      const moved = fillers.map((f) => ({ ...f, at: move(f.at) }));
      expect(visualStarts(typed, moved, 60, WRAP), `typed at ${at}`).toEqual(starts.map(move));
    }
  });

  it('are not needed if the line is not to be broken', () => {
    expect(fillersFor(text, [], columns, WRAP)).toEqual([]);
  });

  it('take the indentation of further lines into account', () => {
    const indented = `    ${text}`;
    const fillers = fillersFor(indented, [23, 34], columns, WRAP);
    expect(visualStarts(indented, fillers, columns, WRAP)).toEqual([23, 34]);
    // The editor sees them as well when it determines the indentation.
    expect(fillers[0].at).toBe(5);
  });

  it('are measured like the editor does', () => {
    expect(wrapWidth('a表→', WRAP)).toBe(4);
    expect(wrapWidth('✅', WRAP)).toBe(1);
    expect(wrapWidth('😀', WRAP)).toBe(2);
  });
});
