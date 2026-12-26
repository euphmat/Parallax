import { BadgeMatcher, type BadgeRules } from '../src/markdown/badges';
import { MarkdownDocument } from '../src/markdown/parser';
import type { Features, Paint, RenderInput } from '../src/render/paint';
import { render, type Rendering } from '../src/render/render';
import { LayoutCache } from '../src/render/table';
import type { FontMetrics } from '../src/text/metrics';
import type { WrapOptions } from '../src/text/wrapping';

/** A font in which full-width characters are exactly two cells wide, which makes sums easy. */
export const METRICS: FontMetrics = { ratio: 0.5, twoCells: false, letterSpacing: 0 };

export const WRAP: WrapOptions = { metrics: METRICS, tabSize: 4, wrappingIndent: 'same' };

export const ALL: Features = {
  headings: true,
  tables: true,
  codeBlocks: true,
  emphasis: true,
  links: true,
  lists: true,
  quotes: true,
  rules: true,
  frontMatter: true,
};

export function badges(rules: Partial<BadgeRules> = {}): BadgeMatcher {
  return new BadgeMatcher({ words: {}, patterns: {}, caseSensitive: true, ...rules });
}

/** Renders a text in which `¦` marks the cursor. */
export function renderText(source: string, options: Partial<RenderInput> = {}): Rendering & { doc: MarkdownDocument } {
  const cursor = source.indexOf('¦');
  const doc = MarkdownDocument.parse(source.replace('¦', ''));
  const input: RenderInput = {
    doc,
    firstLine: 0,
    lastLine: doc.lineCount - 1,
    selections: cursor === -1 ? [] : [{ from: cursor, to: cursor }],
    features: ALL,
    revealLine: false,
    badges: badges(),
    badgeShape: 'soft',
    columns: 80,
    maxTableWidth: 0,
    wrap: WRAP,
    spacers: undefined,
    thinDelimiter: true,
    ...options,
  };
  return { ...render(input, new LayoutCache()), doc };
}

/** The source text covered by decorations of a type. A trailing `*` matches any argument. */
export function covered({ paints, doc }: Rendering & { doc: MarkdownDocument }, type: string): string[] {
  const matches = (p: Paint) => (type.endsWith('*') ? p.type.startsWith(type.slice(0, -1)) : p.type === type);
  return paints
    .filter((p) => matches(p) && p.to > p.from)
    .sort((a, b) => a.from - b.from)
    .map((p) => doc.text.slice(p.from, p.to));
}

/** The text drawn on top of the editor, in reading order of the source. */
export function drawn({ paints }: Rendering, type: string): string[] {
  return paints.filter((p) => p.type === type).flatMap((p) => [p.before?.text, p.after?.text].filter((t): t is string => !!t));
}
