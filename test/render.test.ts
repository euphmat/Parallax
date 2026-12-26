import { describe, expect, it } from 'vitest';
import { styleOf } from '../src/render/styles';
import { ANCHOR } from '../src/text/spacer';
import { ALL, badges, covered, drawn, METRICS, renderText, WRAP } from './helpers';

describe('inline syntax', () => {
  it('hides marks and styles what is between them', () => {
    const result = renderText('a **b** _c_ ~~d~~ ==e== `f`');
    expect(covered(result, 'hide')).toEqual(['**', '**', '_', '_', '~~', '~~', '==', '==']);
    expect(covered(result, 'bold')).toEqual(['**b**']);
    expect(covered(result, 'italic')).toEqual(['_c_']);
    expect(covered(result, 'strike')).toEqual(['~~d~~']);
    expect(covered(result, 'mark')).toEqual(['==e==']);
    expect(covered(result, 'code')).toEqual(['f']);
  });

  it('shows the marks of the element with the cursor, and only those', () => {
    expect(covered(renderText('a **b¦** _c_'), 'hide')).toEqual(['_', '_']);
    expect(covered(renderText('a **b¦** _c_', { revealLine: true }), 'hide')).toEqual([]);
  });

  it('reduces links to their text', () => {
    const result = renderText('[text](https://example.com) [[page|title]]');
    expect(covered(result, 'link')).toEqual(['text', 'title']);
    expect(covered(result, 'hide').join('')).toContain('https://example.com');
  });

  it('does not take text in brackets for a link', () => {
    expect(covered(renderText('[WIP] text'), 'link')).toEqual([]);
    expect(covered(renderText('[WIP] text\n\n[wip]: https://example.com'), 'link')).toEqual(['WIP']);
  });

  it('leaves the kinds alone that are switched off', () => {
    const result = renderText('**b** [t](u)', { features: { ...ALL, emphasis: false } });
    expect(covered(result, 'bold')).toEqual([]);
    expect(covered(result, 'link')).toEqual(['t']);
  });
});

describe('blocks', () => {
  it('enlarges headings', () => {
    const result = renderText('# One\n\nTwo\n---');
    expect(covered(result, 'heading:1.6')).toEqual(['# One']);
    expect(covered(result, 'heading:1.4')).toEqual(['Two']);
    expect(covered(result, 'hide')).toEqual(['# ', '---']);
  });

  it('keeps long headings within the window', () => {
    expect(covered(renderText(`# ${'あ'.repeat(18)}`, { columns: 40 }), 'heading:1.6')).toEqual([]);
    expect(covered(renderText(`# ${'あ'.repeat(18)}`, { columns: 80 }), 'heading:1.6')).toHaveLength(1);
  });

  it('puts code on a panel and names the language', () => {
    const result = renderText('```ts title="x"\nconst a = 1;\n\n```');
    expect(result.paints.filter((p) => p.type.startsWith('code')).map((p) => p.type)).toEqual([
      'codeTop',
      'codeMiddle',
      'codeMiddle',
      'codeBottom',
    ]);
    expect(drawn(result, 'overlay')).toEqual(['ts']);
    expect(covered(result, 'hide')).toEqual(['```ts title="x"', '```']);
  });

  it('shows the fences while editing the code', () => {
    const result = renderText('```ts\ncon¦st\n```');
    expect(covered(result, 'hide')).toEqual([]);
    expect(covered(result, 'syntax')).toEqual(['```', '```']);
  });

  it('draws check boxes and bullets', () => {
    const result = renderText('- a\n  - b\n- [x] c\n- [ ] d');
    expect(drawn(result, 'overlay')).toEqual(['•', '◦', '\ueab2', ' ']);
    expect(covered(result, 'done')).toEqual(['c']);
  });

  it('gives callouts a title', () => {
    const result = renderText('> [!WARNING]\n> text');
    expect(drawn(result, 'overlay')).toContain('Warning');
    expect(covered(result, 'quote:*')).toEqual(['> [!WARNING]', '> text']);
  });

  it('draws horizontal rules', () => {
    expect(covered(renderText('a\n\n***\n'), 'hide')).toEqual(['***']);
    expect(covered(renderText('a\n\n*¦**\n'), 'hide')).toEqual([]);
  });
});

describe('badges', () => {
  const words = badges({ words: { TODO: 'red' } });

  it('appear in text, headings and lists', () => {
    const result = renderText('TODO\n\n# TODO\n\n- TODO **TODO**', { badges: words });
    expect(covered(result, 'badge:*')).toEqual(['TODO', 'TODO', 'TODO', 'TODO']);
  });

  it('do not appear in code and URLs', () => {
    const result = renderText('`TODO` [a](TODO) https://example.com/TODO\n\n```\nTODO\n```', { badges: words });
    expect(covered(result, 'badge:*')).toEqual([]);
  });

  it('appear in tables', () => {
    const { paints } = renderText('|a|\n|-|\n|x TODO|\n', { badges: words });
    const cell = paints.filter((p) => p.type === 'tableText' && p.before?.text === 'TODO');
    expect(cell).toHaveLength(1);
    expect(cell[0].before?.css).toContain('color-mix');
  });
});

describe('tables', () => {
  const TABLE = '|項目|型|説明|\n|---|---|--:|\n|名前|`string`|姓と**名**|\n|x|y|z|\n\nend';

  it('draw the cells instead of the source', () => {
    const result = renderText(TABLE);
    expect(drawn(result, 'tableText')).toEqual(['項目', '型', '説明', '名前', 'string', '姓と', '名', 'x', 'y', 'z']);
    // All of the source is either hidden or takes up space invisibly, except for one line break.
    const invisible = [...covered(result, 'hide'), ...covered(result, 'spread:*')].join('').length;
    expect(invisible).toBe(TABLE.length - '\nend'.length - 1);
  });

  it('line up the columns however the source is written', () => {
    const left = (text: string) =>
      renderText(text).paints.find((p) => p.before?.text === 'B')?.before?.css.match(/left:([^;]*);/)?.[1];
    expect(left('|a|b|\n|-|-|\n|long|B|\n')).toBe(left('| a    | b |\n| ---- | - |\n| long |     B   |\n'));
  });

  it('keep the row with the cursor editable', () => {
    const result = renderText(TABLE.replace('|x|y', '|x¦|y'));
    expect(drawn(result, 'tableText')).not.toContain('x');
    expect(covered(result, 'pipe')).toHaveLength(4);
    expect(result.paints.filter((p) => p.type === 'tablePad')).toHaveLength(6);
  });

  it('make room for text that needs several lines', () => {
    const long = '長い説明の文章がここに入る。'.repeat(4);
    const { spacers, doc } = renderText(`|a|b|\n|-|-|\n|x|${long}|\n\nend`, { columns: 60 });
    expect([...spacers.keys()]).toEqual([2]);
    expect(spacers.get(2)?.startsWith(ANCHOR)).toBe(true);
    expect(doc.lineCount).toBe(5);
  });

  it('cut text off if there is no way to make room', () => {
    const long = '長い説明の文章がここに入る。'.repeat(4);
    const result = renderText(`|a|b|\n|-|-|\n|x|${long}|\n\nend`, { columns: 60, spacers: new Map() });
    expect(result.spacers.size).toBe(0);
    expect(drawn(result, 'tableText').at(-1)).toMatch(/…$/);
  });

  it('are left alone when switched off', () => {
    const result = renderText(TABLE, { features: { ...ALL, tables: false } });
    expect(drawn(result, 'tableText')).toEqual([]);
    expect(covered(result, 'delimiter')).toEqual(['|---|---|--:|']);
  });

  it.each([
    ['without outer pipes', 'a|b\n-|-\n1|2\n\n'],
    ['with missing cells', '|a|b|\n|-|-|\n|1|\n||\n\n'],
    ['with additional cells', '|a|\n|-|\n|1|2|3|\n\n'],
    ['with escaped pipes', '|a|b|\n|-|-|\n|1\\|2|3|\n\n'],
    ['in a quote', '> |a|b|\n> |-|-|\n> |1|2|\n\n'],
    ['in a list', '- x\n\n  |a|b|\n  |-|-|\n  |1|2|\n\n'],
    ['at the end of the document', '|a|b|\n|-|-|\n|1|2|'],
    ['without rows', '|a|b|\n|-|-|'],
  ])('work %s', (_, text) => {
    for (let at = 0; at <= text.length; at++) {
      const { paints, doc } = renderText(`${text.slice(0, at)}¦${text.slice(at)}`);
      for (const { from, to } of paints) {
        expect(from).toBeGreaterThanOrEqual(0);
        expect(to).toBeLessThanOrEqual(doc.text.length);
      }
    }
    expect(drawn(renderText(text), 'tableText')).toContain('a');
  });

  it('are not laid out again for every movement of the cursor', () => {
    // Otherwise this takes several seconds.
    const rows = Array.from({ length: 400 }, (_, i) => `|${i}|${'言葉'.repeat(i % 30)}|text ${i}|`).join('\n');
    const start = performance.now();
    renderText(`|a|b|c|\n|-|-|-|\n${rows}\n`, { columns: 70 });
    expect(performance.now() - start).toBeLessThan(2000);
  });
});

describe('style sheet', () => {
  it('has no way out for text from the document', () => {
    const { paints } = renderText('|a|\n|-|\n|"};x{|\n\n```"};x{\ncode\n```');
    for (const { type, before, after } of paints) {
      expect(`${JSON.stringify(styleOf(type))}${before?.css}${after?.css}`).not.toContain('};x{');
    }
  });

  it('defines all styles', () => {
    expect(styleOf('heading:1.6').textDecoration).toContain('font-size:1.6em');
    expect(styleOf('badge:solid:#ff0000').textDecoration).toContain('background:#ff0000');
    expect(WRAP.metrics).toBe(METRICS);
  });
});
