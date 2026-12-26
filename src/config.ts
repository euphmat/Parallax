import * as vscode from 'vscode';
import { BadgeMatcher, resolveColor } from './markdown/badges';
import type { BadgeShape, Features, HeadingColors } from './render/paint';
import { type FontMetrics, guessRatio } from './text/metrics';
import type { WrapOptions, WrappingIndent } from './text/wrapping';

export const SECTION = 'parallax';

/** Settings of the extension, read once and replaced as a whole when something changes. */
export interface Settings {
  readonly enabled: boolean;
  readonly languages: readonly string[];
  readonly features: Features;
  readonly headings: readonly HeadingColors[];
  readonly badges: BadgeMatcher;
  readonly badgeShape: BadgeShape;
  /** Upper limit for the width of tables, or 0. */
  readonly maxTableWidth: number;
}

export function readSettings(): Settings {
  const config = vscode.workspace.getConfiguration(SECTION);
  const feature = (name: string) => config.get<boolean>(`render.${name}`, true);
  return {
    enabled: config.get('enabled', true),
    languages: config.get<string[]>('languages', ['markdown']),
    features: {
      headings: feature('headings'),
      tables: feature('tables'),
      codeBlocks: feature('codeBlocks'),
      emphasis: feature('emphasis'),
      links: feature('links'),
      lists: feature('lists'),
      quotes: feature('quotes'),
      rules: feature('horizontalRules'),
      frontMatter: feature('frontMatter'),
    },
    headings: headingColors(
      strings(config.get('headings.colors')),
      strings(config.get('headings.backgrounds')),
      strings(config.get('headings.textColors')),
    ),
    badges: new BadgeMatcher({
      words: strings(config.get('badges.words')),
      patterns: strings(config.get('badges.patterns')),
      caseSensitive: config.get('badges.caseSensitive', true),
    }),
    badgeShape: config.get<BadgeShape>('badges.style', 'soft'),
    maxTableWidth: Math.max(0, config.get('tables.maxWidth', 0)),
  };
}

function headingColors(
  colors: Record<string, string>,
  backgrounds: Record<string, string>,
  textColors: Record<string, string>,
): HeadingColors[] {
  const read = (value: string | undefined) => (value?.trim() ? resolveColor(value) : undefined);
  return ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map((level) => ({
    accent: read(colors[level]),
    background: backgrounds[level]?.trim() === 'none' ? 'transparent' : read(backgrounds[level]),
    text: read(textColors[level]),
  }));
}

function strings(value: unknown): Record<string, string> {
  const result: Record<string, string> = {};
  if (value && typeof value === 'object') {
    for (const [key, entry] of Object.entries(value)) {
      if (typeof entry === 'string') {
        result[key] = entry;
      }
    }
  }
  return result;
}

/** The editor settings that influence where text ends up. */
export interface EditorSettings {
  readonly wrap: WrapOptions;
  readonly wordWrap: 'off' | 'on' | 'wordWrapColumn' | 'bounded';
  readonly wordWrapColumn: number;
  /** Width of a cell in pixels. */
  readonly cellWidth: number;
  /** Whether inlay hints are shown in full, which it takes to break the rows of tables. */
  readonly inlayHints: boolean;
  readonly smoothScrolling: boolean;
  readonly scrollBeyondLastLine: boolean;
}

export function readEditorSettings(document: vscode.TextDocument, tabSize: number): EditorSettings {
  const config = vscode.workspace.getConfiguration('editor', document);
  const metrics: FontMetrics = {
    ratio: guessRatio(config.get('fontFamily', '')),
    twoCells: config.get('fullwidthCharacterWidth') === 'twoCells',
    letterSpacing: config.get('letterSpacing', 0),
  };
  return {
    wrap: { metrics, tabSize, wrappingIndent: config.get<WrappingIndent>('wrappingIndent', 'same') },
    wordWrap: config.get<EditorSettings['wordWrap']>('wordWrap', 'off'),
    wordWrapColumn: config.get('wordWrapColumn', 80),
    cellWidth: config.get('fontSize', 14) * metrics.ratio + metrics.letterSpacing,
    inlayHints:
      config.get('inlayHints.maximumLength') === 0 &&
      ['on', 'onUnlessPressed'].includes(config.get('inlayHints.enabled', 'on')),
    smoothScrolling: config.get('smoothScrolling', false),
    scrollBeyondLastLine: config.get('scrollBeyondLastLine', true),
  };
}
