import { describe, expect, it } from 'vitest';
import { allocateColumns, layoutTable } from '../src/render/tableLayout';
import { METRICS } from './helpers';

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

function layout(rows: string[][], available: number, growable = true) {
  const result = layoutTable(
    rows.map((cells) => ({ height: 1, cells: cells.map((text) => [{ text, style: 0 }]) })),
    { metrics: METRICS, available, columnCount: rows[0].length, growable, ellipsisStyle: 0 },
  );
  return {
    ...result,
    widths: result.widths.map((w) => w.cells(METRICS)),
    text: result.rows.map((row) => row.map((lines) => lines.map((l) => l.glyphs.map((g) => g.text).join('')))),
  };
}

describe('widths of columns', () => {
  it('are those of the content if there is enough space', () => {
    expect(allocateColumns([[4, 10], [6, 3]], [1, 1], 40, 2)).toEqual([6, 10]);
  });

  it('never exceed the available space', () => {
    expect(sum(allocateColumns([[4, 100, 50]], [1], 60, 3))).toBeLessThanOrEqual(60);
  });

  it('keep short values in one line', () => {
    expect(allocateColumns([[4, 200, 9]], [1], 60, 3)).toEqual([4, 47, 9]);
  });
});

describe('layout of a table', () => {
  it('lines up cells of different length', () => {
    const { widths, edges } = layout([['項目', '型'], ['name', 'string']], 80);
    expect(widths).toEqual([4, 6]);
    expect(edges.map((e) => e.cells(METRICS))).toEqual([0, 7, 16]);
  });

  it('makes rows higher when the text does not fit', () => {
    const { heights, text } = layout([['a', 'b'], ['x', 'one two three four five six seven']], 24);
    expect(heights).toEqual([1, 3]);
    expect(text[1][1].join(' ')).toBe('one two three four five six seven');
  });

  it('cuts text off when rows cannot grow', () => {
    const { heights, text } = layout([['a', 'b'], ['x', 'one two three four five six seven']], 24, false);
    expect(heights).toEqual([1, 1]);
    expect(text[1][1]).toHaveLength(1);
    expect(text[1][1][0]).toMatch(/^one two .*…$/);
  });

  it('handles rows with too few or too many cells', () => {
    const { text } = layout([['a', 'b'], ['x'], ['x', 'y', 'z']], 40);
    expect(text).toEqual([[['a'], ['b']], [['x'], ['']], [['x'], ['y']]]);
  });
});
