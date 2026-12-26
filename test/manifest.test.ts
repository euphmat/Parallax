import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '..');
const json = (path: string) => JSON.parse(readFileSync(join(root, path), 'utf8'));
const sources = readdirSync(join(root, 'src'), { recursive: true, encoding: 'utf8' })
  .filter((f) => f.endsWith('.ts'))
  .map((f) => readFileSync(join(root, 'src', f), 'utf8'))
  .join('\n');

describe('translations', () => {
  it('cover everything in the manifest', () => {
    const used = [...readFileSync(join(root, 'package.json'), 'utf8').matchAll(/"%([\w.]+)%"/g)].map((m) => m[1]);
    const unique = [...new Set(used)].sort();
    expect(Object.keys(json('package.nls.json')).sort()).toEqual(unique);
    expect(Object.keys(json('package.nls.ja.json')).sort()).toEqual(unique);
  });

  it('cover all messages', () => {
    const used = [...sources.matchAll(/l10n\.t\(\s*'((?:[^'\\]|\\.)*)'/g)].map((m) => m[1].replace(/\\'/g, "'"));
    expect(Object.keys(json('l10n/bundle.l10n.ja.json')).sort()).toEqual([...new Set(used)].sort());
  });
});

describe('manifest', () => {
  it('declares every setting that is read', () => {
    const sections: { properties: Record<string, unknown> }[] = json('package.json').contributes.configuration;
    const declared = sections.flatMap((s) => Object.keys(s.properties)).map((key) => key.replace(/^parallax\.(render\.)?/, ''));
    expect(declared.filter((key) => !sources.includes(`'${key}'`))).toEqual([]);
  });
});
