import { describe, expect, it } from 'vitest';
import { resolveColor } from '../src/markdown/badges';
import { headingLine } from '../src/markdown/headings';
import { MarkdownDocument } from '../src/markdown/parser';
import { badges } from './helpers';

const names = (doc: MarkdownDocument) => {
  const result: string[] = [];
  doc.tree.iterate({ enter: (n) => void result.push(`${n.name}:${n.from}-${n.to}`) });
  return result;
};

describe('parser', () => {
  const nodes = (text: string) => names(MarkdownDocument.parse(text)).map((n) => n.split(':')[0]);

  it('knows highlights, wiki links and footnotes', () => {
    expect(nodes('==mark== [[page|title]] note[^1]')).toEqual(
      expect.arrayContaining(['Highlight', 'WikiLink', 'WikiLinkTarget', 'FootnoteReference']),
    );
  });

  it('does not take comparisons for highlights', () => {
    expect(nodes('if a == b and c == d')).not.toContain('Highlight');
    expect(nodes('a === b === c')).not.toContain('Highlight');
  });

  it('leaves out front matter', () => {
    const doc = MarkdownDocument.parse('---\ntitle: x\n---\n# A\n');
    expect(doc.text.slice(doc.frontMatterEnd)).toBe('# A\n');
    expect(names(doc)).toContain('ATXHeading1:17-20');
    expect(MarkdownDocument.parse('---\n\ntext\n\n---\n').frontMatterEnd).toBe(0);
  });

  it('treats all kinds of line breaks alike', () => {
    const doc = MarkdownDocument.parse('a\r\nb\rc');
    expect([0, 1, 2].map((l) => doc.lineText(l))).toEqual(['a', 'b', 'c']);
    expect(doc.offsetAt(1, 1)).toBe(3);
    expect(doc.lineAt(3)).toBe(1);
  });

  it('gives the same result for an edit as for the whole text', () => {
    const source = '# 見出し\n\n|a|b|\n|-|-|\n|1|2|\n\n- [ ] task\n\n```js\ncode\n```\n\nend **bold**\n';
    let random = 7;
    const next = (n: number) => (random = (random * 1103515245 + 12345) % 2147483648) % n;
    const pieces = ['x', '\n', '|', '```\n', '**', '# ', '', '- ', '\r\n', '---\n'];
    let doc = MarkdownDocument.parse(source);
    for (let i = 0; i < 200; i++) {
      const from = next(doc.text.length + 1);
      const to = Math.min(doc.text.length, from + next(6));
      const text = pieces[next(pieces.length)];
      const position = (offset: number) => {
        const line = doc.lineAt(offset);
        return [line, offset - doc.lineStart(line)];
      };
      const [startLine, startCharacter] = position(from);
      const [endLine, endCharacter] = position(to);
      const result = doc.text.slice(0, from) + text + doc.text.slice(to);
      doc = doc.update(result, [{ startLine, startCharacter, endLine, endCharacter, text }]);
      const fresh = MarkdownDocument.parse(result);
      expect(doc.text).toBe(fresh.text);
      expect(names(doc)).toEqual(names(fresh));
    }
  });
});

describe('links to headings', () => {
  const doc = MarkdownDocument.parse('# One\n\n## 2. `Two`, 二\n\n## Same\n\n## Same ##\n\n```\n# Code\n```');

  it.each([
    ['one', 0],
    ['2-two-二', 2],
    ['2. `Two`, 二', 2],
    ['same', 4],
    ['same-1', 6],
    ['code', undefined],
  ])('find %s', (fragment, line) => expect(headingLine(doc, fragment)).toBe(line));
});

describe('badges', () => {
  const find = (text: string, rules: Parameters<typeof badges>[0]) =>
    badges(rules).find(text).map((b) => text.slice(b.from, b.to));

  it('match whole words only', () => {
    expect(find('TODO TODOS my_TODO (TODO)', { words: { TODO: 'red' } })).toEqual(['TODO', 'TODO']);
  });

  it('match Japanese words anywhere', () => {
    expect(find('これは要確認です', { words: { 要確認: 'red' } })).toEqual(['要確認']);
  });

  it('prefer the longer word', () => {
    expect(find('要確認済み', { words: { 要確認: 'red', 要確認済み: 'green' } })).toEqual(['要確認済み']);
  });

  it('take special characters literally', () => {
    expect(find('C++ [WIP] a-b', { words: { 'C++': 'red', '[WIP]': 'blue', 'a-b': 'green' } })).toEqual(['C++', '[WIP]', 'a-b']);
  });

  it('respect the setting for upper and lower case', () => {
    expect(find('todo Todo', { words: { TODO: 'red' } })).toEqual([]);
    expect(find('todo Todo', { words: { TODO: 'red' }, caseSensitive: false })).toEqual(['todo', 'Todo']);
  });

  it('support patterns and report broken ones', () => {
    const matcher = badges({ patterns: { '#\\d+': 'blue', '(': 'red', '': 'red' } });
    expect(matcher.find('see #12').map((b) => b.from)).toEqual([4]);
    expect(matcher.invalidPatterns).toEqual(['(']);
  });

  it('survive patterns that match nothing', () => {
    expect(find('abc', { patterns: { 'x*': 'red' } })).toEqual([]);
  });

  it('can be switched off with the color "none"', () => {
    expect(badges({ words: { TODO: 'none' } }).isEmpty).toBe(true);
  });

  it('only let colors through to the style sheet', () => {
    expect(resolveColor('#F80')).toBe('#f80');
    expect(resolveColor('tomato')).toBe('tomato');
    expect(resolveColor('red;} body{display:none')).toBe(resolveColor('blue'));
    expect(resolveColor('url(https://example.com)')).toBe(resolveColor('blue'));
  });
});
