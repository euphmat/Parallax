import { describe, expect, it } from 'vitest';
import { styleOf } from '../src/render/styles';
import { TOLERANCE, visualStarts } from '../src/text/filler';
import { ALL, badges, covered, HEADINGS, METRICS, renderText, WRAP } from './helpers';

const SAMPLE = [
  '---\ntitle: x\n---\n',
  '# One **b**\n\nTwo\n---\n\n###### Six ######\n',
  'a **b** _c_ ~~d~~ ==e== `f` ``g`` [text](https://example.com) ![alt](x.png) ![](y.png) [[page|title]] <https://a.b> [^1] \\* &lt; <br> <!-- c -->\n',
  '- a\n  - b\n- [x] c\n- [ ] d\n\n1. e\n',
  '> [!WARNING]\n> text\n>> nested\n',
  '```ts title="x"\nconst a = 1;\n```\n\n    indented\n\n***\n',
].join('\n');

describe('text outside of tables', () => {
  const { paints } = renderText(SAMPLE, { badges: badges({ words: { text: 'red' } }) });

  it('is never hidden', () => {
    expect(paints.length).toBeGreaterThan(50);
    for (const { type } of paints) {
      expect(JSON.stringify(styleOf(type))).not.toMatch(/font-size|opacity:0;|color:transparent|display:none/);
    }
  });

  it('keeps its size', () => {
    for (const { type, before, after } of paints) {
      expect(`${JSON.stringify(styleOf(type))}${before?.css}${after?.css}`).not.toMatch(/font-size|font:|zoom|scale/);
    }
  });

  it('does not react to the cursor', () => {
    const at = SAMPLE.indexOf('**b**') + 1;
    expect(renderText(`${SAMPLE.slice(0, at)}¦${SAMPLE.slice(at)}`).paints).toEqual(renderText(SAMPLE).paints);
  });
});

describe('inline syntax', () => {
  it('steps back behind what it applies to', () => {
    const result = renderText('a **b** _c_ ~~d~~ ==e== `f`');
    expect(covered(result, 'syntax')).toEqual(['**', '**', '_', '_', '~~', '~~', '==', '==', '`', '`']);
    expect(covered(result, 'bold')).toEqual(['**b**']);
    expect(covered(result, 'italic')).toEqual(['_c_']);
    expect(covered(result, 'strike')).toEqual(['~~d~~']);
    expect(covered(result, 'mark')).toEqual(['==e==']);
    expect(covered(result, 'code')).toEqual(['f']);
  });

  it('is told from the text of links', () => {
    const result = renderText('[text](https://example.com) [[page|title]]');
    expect(covered(result, 'link')).toEqual(['text', 'title']);
    expect(covered(result, 'syntax')).toEqual(['[', '](https://example.com)', '[[page|', ']]']);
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

describe('headings', () => {
  const backgrounds = (text: string, options = {}) =>
    renderText(text, options)
      .paints.filter((p) => p.type.startsWith('heading:'))
      .map((p) => p.type);

  it('have a background and a bar', () => {
    const [one, two, underline, six] = backgrounds('# One\n\nTwo\n---\n\n###### Six');
    expect(one).toMatch(/background:color-mix.*#0000ff 24%.*border-left:6px solid #0000ff;border-bottom:2px/);
    expect(two).not.toContain('border-bottom');
    expect(underline).toContain('border-bottom:1px');
    expect(six).toBe('heading:border-left:2px solid #0000ff;');
  });

  it('take on the colors from the settings', () => {
    const headings = HEADINGS.map(() => ({ accent: '#ff0000', background: '#00ff00', text: '#123456' }));
    const [one] = backgrounds('# One', { headings });
    expect(one).toContain('background:#00ff00;border-left:6px solid #ff0000;');
    expect(covered(renderText('# One', { headings }), 'tint:#123456')).toEqual(['# One']);
  });

  it('can do without', () => {
    const none = { accent: undefined, background: undefined, text: undefined };
    expect(backgrounds('# One', { headings: HEADINGS.map(() => none) })).toEqual([]);
  });

  it('have no line in the middle when they are wrapped', () => {
    expect(backgrounds(`# ${'長い見出し'.repeat(10)}`, { columns: 40 })[0]).not.toContain('border-bottom');
  });
});

describe('blocks', () => {
  it('put code on a panel and point out the language', () => {
    const result = renderText('```ts title="x"\nconst a = 1;\n\n```');
    expect(result.paints.filter((p) => /^code[A-Z]/.test(p.type)).map((p) => p.type)).toEqual([
      'codeTop',
      'codeMiddle',
      'codeMiddle',
      'codeBottom',
    ]);
    expect(covered(result, 'syntax')).toEqual(['```', '```']);
    expect(covered(result, 'accent')).toEqual(['ts title="x"']);
  });

  it('highlight check boxes', () => {
    const result = renderText('- a\n- [x] c\n- [ ] d');
    expect(covered(result, 'marker')).toEqual(['-', '-', '-']);
    expect(covered(result, 'taskDone')).toEqual(['[x]']);
    expect(covered(result, 'taskOpen')).toEqual(['[ ]']);
    expect(covered(result, 'done')).toEqual(['c']);
  });

  it('give callouts a color', () => {
    const result = renderText('> [!WARNING] title\n> text');
    expect(covered(result, 'quote:*')).toEqual(['> [!WARNING] title', '> text']);
    expect(covered(result, 'tint:*')).toEqual(['[!WARNING] title']);
  });

  it('extend horizontal rules', () => {
    const { paints } = renderText('a\n\n***\n');
    expect(paints.find((p) => p.after)?.after?.css).toContain('border-top');
  });
});

describe('badges', () => {
  const words = badges({ words: { TODO: 'red' } });

  it('appear in text, headings and lists', () => {
    const result = renderText('TODO\n\n# TODO\n\n- TODO **TODO**', { badges: words });
    expect(covered(result, 'badge:*').join('')).toBe('TODO'.repeat(4));
  });

  it('do not appear in code and URLs', () => {
    const result = renderText('`TODO` [a](TODO) https://example.com/TODO\n\n```\nTODO\n```', { badges: words });
    expect(covered(result, 'badge:*')).toEqual([]);
  });

  it('appear in tables', () => {
    const result = renderText('|a|\n|-|\n|x TODO|\n', { badges: words });
    expect(covered(result, 'badge:*').join('')).toBe('TODO');
  });

  it('have round corners at both ends', () => {
    const { paints } = renderText('TODO', { badges: words });
    expect(paints.map((p) => p.type.split(':')[1])).toEqual(['left', 'middle', 'right']);
    const short = badges({ words: { 済: 'green' } });
    expect(renderText('済', { badges: short }).paints.map((p) => p.type.split(':')[1])).toEqual(['only']);
  });
});

describe('tables', () => {
  const TABLE = '|項目|型|説明|\n|---|---|--:|\n|名前|`string`|姓と**名**|\n|x|y|z|\n\nend';
  const LONG = '長い説明の文章がここに入る。**太字**も[リンク](https://example.com/some/path/to/a/page#with-a-section)もある。';
  const wide = `|a|b|c|\n|-|-|:-:|\n|x|${LONG}|TODO|\n|${'言葉'.repeat(12)}|y|z|\n\nend`;

  it('show the text itself, without the syntax', () => {
    const result = renderText(TABLE);
    expect(covered(result, 'hide')).toEqual(['**', '**']);
    expect(covered(result, 'ghost').join('')).toContain('|---|---|--:|');
    expect(result.fillers.size).toBe(0);
  });

  it('show syntax next to the cursor', () => {
    expect(covered(renderText(TABLE.replace('**名**', '**名¦**')), 'hide')).toEqual([]);
    expect(covered(renderText(TABLE.replace('|名前', '|名¦前')), 'hide')).toEqual(['**', '**']);
  });

  it('look the same however the source is written', () => {
    const backdrop = (text: string) => renderText(text).paints.find((p) => p.type.startsWith('backdrop:'))?.type;
    expect(backdrop('|a|b|\n|-|-|\n|long|B|\n')).toBe(backdrop('| a    | b |\n| ---- | - |\n| long |     B   |\n'));
  });

  it('do not depend on the cursor for where lines are broken', () => {
    const { fillers } = renderText(wide, { columns: 50 });
    expect([...fillers.keys()]).toEqual([2, 3]);
    for (let at = 0; at <= wide.length; at += 7) {
      expect(renderText(`${wide.slice(0, at)}¦${wide.slice(at)}`, { columns: 50 }).fillers).toEqual(fillers);
    }
  });

  it.each([38, 45, 50, 64, 80, 120])('are broken as planned by an editor of about %i columns', (columns) => {
    const { fillers, doc } = renderText(wide, { columns });
    for (let line = 0; line < 4; line++) {
      const text = doc.lineText(line);
      const added = fillers.get(line) ?? [];
      const planned = added.filter((f) => f.at !== 1).map((f) => f.at);
      for (let actual = columns - TOLERANCE; actual <= columns + TOLERANCE; actual++) {
        expect(visualStarts(text, added, actual, WRAP), `line ${line}, ${actual} columns`).toEqual(planned);
      }
    }
  });

  it('have every visual line start with a character of the document', () => {
    const { fillers, doc } = renderText(wide, { columns: 50 });
    const starts = (fillers.get(2) ?? []).map((f) => f.at);
    expect(starts.length).toBeGreaterThan(3);
    expect(new Set(starts).size).toBe(starts.length);
    expect(Math.max(...starts)).toBeLessThan(doc.lineText(2).length);
  });

  it('move cells up to the first line of their row, except for the one with the cursor', () => {
    const raised = (text: string) => covered(renderText(text, { columns: 50 }), 'raise:*').join('');
    expect(raised(wide)).toContain('TODO');
    expect(raised(wide.replace('TODO', 'TO¦DO'))).not.toContain('TODO');
    expect(raised(wide.replace('|x|', '|x¦|'))).toContain('TODO');
  });

  it('keep decorations away from fillers', () => {
    const { paints, fillers, doc } = renderText(wide, { columns: 50 });
    for (const [line, added] of fillers) {
      for (const { at } of added) {
        const offset = doc.lineStart(line) + at;
        const across = paints.filter((p) => p.from < offset && p.to > offset).map((p) => p.type.split(':')[0]);
        expect([...new Set(across)].sort()).toEqual(['backdrop', 'filler']);
      }
    }
  });

  it('are shown as source if there is no way to break their lines', () => {
    const result = renderText(wide, { columns: 50, canFill: false });
    expect(result.fillers.size).toBe(0);
    expect(covered(result, 'hide')).toEqual([]);
    expect(covered(result, 'pipe')).toHaveLength(16);
    expect(covered(renderText(TABLE, { canFill: false }), 'pipe')).toEqual([]);
  });

  it('follow the editor that decides', () => {
    const { fillers } = renderText(wide, { columns: 50 });
    const same = renderText(wide, { columns: 51, fixed: { columns: 50, fillers } });
    expect(same.fillers).toEqual(fillers);
    const other = renderText(wide, { columns: 90, fixed: { columns: 50, fillers } });
    expect(covered(other, 'pipe')).toHaveLength(16);
  });

  it('are left alone when switched off', () => {
    expect(renderText(TABLE, { features: { ...ALL, tables: false } }).paints).toEqual([]);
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
    ['with images, entities and line breaks', '|a|b|\n|-|-|\n|![](x.png) &lt;|![i](y.png)<br>c|\n\n'],
    ['with text that is too long', `|a|b|\n|-|-|\n|${'言葉'.repeat(30)}|[x](https://example.com/${'path/'.repeat(30)})|\n\n`],
  ])('work %s', (_, text) => {
    for (let at = 0; at <= text.length; at++) {
      const { paints, doc } = renderText(`${text.slice(0, at)}¦${text.slice(at)}`);
      for (const { from, to } of paints) {
        expect(from).toBeGreaterThanOrEqual(0);
        expect(to).toBeLessThanOrEqual(doc.text.length);
      }
    }
    expect(renderText(text).paints.some((p) => p.type.startsWith('backdrop:'))).toBe(true);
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
    expect(styleOf('raise:2').textDecoration).toContain('top:-2lh');
    expect(styleOf('badge:left:solid:#ff0000').textDecoration).toContain('background:#ff0000');
    expect(WRAP.metrics).toBe(METRICS);
  });
});
