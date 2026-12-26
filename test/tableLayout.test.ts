import { describe, expect, it } from 'vitest';
import { arrangeRow, CellText, chooseWidths, gridFor, type Unit } from '../src/render/tableLayout';
import { glyphKind, glyphLen, graphemes } from '../src/text/metrics';
import { METRICS, WRAP } from './helpers';

/** `\n` stands for `<br>`. */
function cell(text: string, from = 0): CellText {
  const units: Unit[] = [];
  let at = from;
  for (const glyph of graphemes(text)) {
    if (glyph === '\n') {
      units.push({ ...(units.pop() as Unit), endsLine: true });
    } else {
      units.push({ from: at, to: at + glyph.length, text: glyph, len: glyphLen(glyphKind(glyph), METRICS) });
      at += glyph.length;
    }
  }
  return new CellText(units, METRICS);
}

const broken = (text: string, width: number) => {
  const source = text.replaceAll('\n', '');
  return cell(text)
    .lines(width)
    .map((line) => source.slice(line.from, line.visibleTo));
};

describe('breaking the text of a cell', () => {
  it('breaks at blanks and drops them', () => {
    expect(broken('one two three', 8)).toEqual(['one two', 'three']);
  });

  it('follows the Japanese rules for line starts and ends', () => {
    expect(broken('あいう、えお', 6)).toEqual(['あい', 'う、え', 'お']);
    expect(broken('あい「うえ」', 6)).toEqual(['あい', '「う', 'え」']);
  });

  it('breaks where the source says so', () => {
    expect(broken('a\nb', 8)).toEqual(['a', 'b']);
    expect(cell('a\nbcd').natural).toBe(3);
  });

  it('breaks words only if there is no other way, and then at separators', () => {
    expect(broken('ab cdefgh', 6)).toEqual(['ab', 'cdefgh']);
    expect(broken('abcdefgh', 5)).toEqual(['abcde', 'fgh']);
    expect(broken('src/abcdefg', 8)).toEqual(['src/', 'abcdefg']);
  });

  it('never loses anything', () => {
    const text = '複数あるときは `/` で区切る。5件を超える場合は「他 n 件」と省略する。See https://example.com/a?b=c for more.';
    for (let width = 1; width < 80; width++) {
      const lines = cell(text).lines(width);
      expect(lines.map((l) => text.slice(l.from, l.to)).join('')).toBe(text);
    }
  });
});

describe('widths of columns', () => {
  const widths = (rows: string[][], available: number) =>
    chooseWidths(rows.map((row) => row.map((text) => cell(text))), rows[0].length, available);

  it('are those of the content if there is enough space', () => {
    expect(widths([['aaaa', 'bbbbbbbbbb'], ['aaaaaa', 'bbb']], 40)).toEqual([6, 10]);
  });

  it('never exceed the available space', () => {
    const [a, b, c] = widths([['aaaa', '言葉'.repeat(25), '言葉'.repeat(12)]], 60) as number[];
    expect(a + b + c).toBeLessThanOrEqual(60);
  });

  it('do not break short values as long as there is prose that can be broken', () => {
    const [a, , c] = widths([['Department[]', '言葉'.repeat(50), '要確認']], 50) as number[];
    expect([a, c]).toEqual([12, 6]);
  });

  it('stay as they are as long as that costs no more than one line', () => {
    const texts = (length: number) => [[cell('言葉'.repeat(8)), cell('言'.repeat(length))]];
    const before = chooseWidths(texts(20), 2, 40) as number[];
    expect(chooseWidths(texts(21), 2, 40, before)).toEqual(before);
    expect(chooseWidths(texts(90), 2, 40, [30, 10])).not.toEqual([30, 10]);
    expect(chooseWidths(texts(21), 2, 30, before)).not.toEqual(before);
  });

  it('are not known if there is no space at all', () => {
    expect(widths([['aaaaaaa', 'bbbbbbbb', 'ccccccc']], 10)).toBeUndefined();
  });

  it('line up cells of different length', () => {
    const { widths: actual, edges } = gridFor([['項目', '型'], ['name', 'string']].map((row) => row.map((t) => cell(t).lines(99))), 2);
    expect(actual.map((w) => w.cells(METRICS))).toEqual([4, 6]);
    expect(edges.map((e) => e.cells(METRICS))).toEqual([0, 7, 16]);
  });
});

describe('distributing a row over lines', () => {
  const arrange = (texts: string[], width: number, columns: number) => {
    const text = `|${texts.join('|')}|`;
    let at = 1;
    const cells = texts.map((t) => {
      const from = at;
      at += t.length + 1;
      return { outer: { from, to: from + t.length }, from, to: from + t.length };
    });
    const lines = cells.map(({ from }, i) => cell(texts[i], from).lines(width));
    return arrangeRow({ start: 0, from: 0, to: text.length, cells }, lines, text, columns, WRAP).map((line) =>
      text.slice(line.from, line.to),
    );
  };

  it('leaves it in one piece if it fits', () => {
    expect(arrange(['a', 'b'], 10, 40)).toEqual(['|a|b|']);
  });

  it('gives each line of a cell a line of its own', () => {
    expect(arrange(['a', 'one two three', 'c'], 5, 40)).toEqual(['|a|one ', 'two ', 'three|c|']);
  });

  it('needs additional lines if the source is too long for the editor', () => {
    const lines = arrange(['a'.repeat(20), 'b'.repeat(20), 'c'.repeat(8)], 20, 40);
    expect(lines).toEqual([`|${'a'.repeat(20)}|`, `${'b'.repeat(20)}|${'c'.repeat(8)}|`]);
  });
});
