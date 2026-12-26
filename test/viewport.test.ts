import { describe, expect, it } from 'vitest';
import { groupWidths } from '../src/layout';
import { MarkdownDocument } from '../src/markdown/parser';
import { ColumnEstimator, observationsFrom, observationsFromStep, type WrapObservation } from '../src/viewport';
import { wrapOffsets } from '../src/text/wrapping';
import { type Filler, fillersFor, visualStarts } from '../src/text/filler';
import { WRAP } from './helpers';

const TEXT =
  'The quick brown fox jumps over the lazy dog, 日本語の長い文章も混ぜておくと、折り返しの位置がいろいろになる。 And then some more words follow until the line is long enough.';

/** Every line break an editor of the given width would show, as pairs. */
const seenAt = (columns: number): WrapObservation[] => {
  const offsets = wrapOffsets(TEXT, columns, WRAP);
  return [...offsets, undefined].map((offset, i) => ({ text: TEXT, after: i === 0 ? 0 : offsets[i - 1], offset }));
};

describe('estimating the width of the editor', () => {
  it.each([30, 47, 63, 90, 120])('finds a width of %i that wraps the same way', (columns) => {
    const estimator = new ColumnEstimator(80);
    estimator.add(seenAt(columns), WRAP);
    expect(wrapOffsets(TEXT, estimator.columns, WRAP)).toEqual(wrapOffsets(TEXT, columns, WRAP));
  });

  it('notices that the width has changed', () => {
    const estimator = new ColumnEstimator(80);
    estimator.add(seenAt(90), WRAP);
    expect(estimator.accepts(seenAt(90), WRAP)).toBe(true);
    expect(estimator.accepts(seenAt(40), WRAP)).toBe(false);
    estimator.replace(seenAt(40), WRAP);
    expect(estimator.accepts(seenAt(40), WRAP)).toBe(true);
  });

  it('stays where it is without evidence', () => {
    const estimator = new ColumnEstimator(80);
    estimator.add([], WRAP);
    estimator.replace([], WRAP);
    expect(estimator.columns).toBe(80);
  });
});

describe('observations', () => {
  const doc = MarkdownDocument.parse(`${TEXT}\nshort\n${TEXT}`);
  const range = (line: number, character: number, endLine: number, endCharacter: number) => ({
    start: { line, character },
    end: { line: endLine, character: endCharacter },
  });

  it('come from lines cut by the edge of the window', () => {
    expect(observationsFrom(doc, range(0, 20, 2, 40), () => []).map((o) => o.offset)).toEqual([20, 40]);
    expect(observationsFrom(doc, range(0, 0, 1, 5), () => [])).toEqual([]);
  });

  it('come from scrolling by one line', () => {
    const step = (to: [number, number], fillers: readonly Filler[] | undefined = []) =>
      observationsFromStep(doc, range(0, 20, 1, 5), range(...to, 1, 5), () => fillers).filter((o) => o.after !== undefined);
    expect(step([0, 40])).toEqual([{ text: TEXT, fillers: [], after: 20, offset: 40 }]);
    expect(step([1, 0])).toEqual([{ text: TEXT, fillers: [], after: 20, offset: undefined }]);
  });

  it('are not made as long as it is unknown what has been added to a line', () => {
    const unknown = () => undefined;
    expect(observationsFrom(doc, range(0, 20, 2, 40), unknown)).toEqual([]);
    expect(observationsFromStep(doc, range(0, 20, 1, 5), range(0, 40, 1, 5), unknown)).toEqual([]);
  });

  it('of the rows of a table show that the editor has become wider or narrower', () => {
    const text = `|a|${'言葉'.repeat(30)}|`;
    const fillers = fillersFor(text, [22, 42], 60, WRAP);
    const seen = (columns: number): WrapObservation[] => {
      const offsets = visualStarts(text, fillers, columns, WRAP);
      return [...offsets, undefined].map((offset, i) => ({ text, fillers, after: i === 0 ? 0 : offsets[i - 1], offset }));
    };
    const estimator = new ColumnEstimator(60);
    estimator.add(seen(60), WRAP);
    expect(estimator.columns).toBe(60);
    for (const columns of [30, 40, 50, 70, 80, 120]) {
      expect(estimator.accepts(seen(columns), WRAP), String(columns)).toBe(false);
    }
  });
});

describe('widths of editor groups', () => {
  it('are known for groups next to each other', () => {
    expect(groupWidths({ orientation: 0, groups: [{ size: 300 }, { size: 500 }] })).toEqual([300, 500]);
  });

  it('are known for groups within groups', () => {
    const layout = { orientation: 0, groups: [{ size: 300 }, { size: 500, groups: [{ size: 200 }, { size: 400 }] }] };
    expect(groupWidths(layout)).toEqual([300, 500, 500]);
  });

  it('are unknown for a single group and for rows', () => {
    expect(groupWidths({ orientation: 0, groups: [{ size: 700 }] })).toEqual([undefined]);
    expect(groupWidths({ orientation: 1, groups: [{ size: 300 }, { size: 300 }] })).toEqual([undefined, undefined]);
  });
});
