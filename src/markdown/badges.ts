import type { Span } from './inline';

export interface BadgeMatch extends Span {
  readonly color: string;
}

export interface BadgeRules {
  /** Plain words and the color of each. */
  readonly words: Readonly<Record<string, string>>;
  /** Regular expressions and the color of each. */
  readonly patterns: Readonly<Record<string, string>>;
  readonly caseSensitive: boolean;
}

export const NAMED_COLORS: Readonly<Record<string, string>> = {
  red: '#e5484d',
  orange: '#f76b15',
  yellow: '#e2a336',
  green: '#30a46c',
  teal: '#12a594',
  blue: '#3b82f6',
  purple: '#8e4ec6',
  pink: '#d6409f',
  gray: '#8b8d98',
  grey: '#8b8d98',
};

export const DEFAULT_COLOR = 'blue';

/**
 * Turns a configured color into something safe to put in a style sheet. Settings can come from
 * a workspace the user did not write, so anything that is not plainly a color is dropped.
 */
export function resolveColor(color: string): string | undefined {
  const value = color.trim().toLowerCase();
  if (value === 'none') {
    return undefined;
  }
  if (Object.hasOwn(NAMED_COLORS, value)) {
    return NAMED_COLORS[value];
  }
  if (/^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(value) || /^[a-z]{3,24}$/.test(value)) {
    return value;
  }
  return NAMED_COLORS[DEFAULT_COLOR];
}

/** Finds the configured words. */
export class BadgeMatcher {
  private readonly words: RegExp | undefined;
  private readonly wordColors = new Map<string, string>();
  private readonly patterns: { regex: RegExp; color: string }[] = [];
  readonly invalidPatterns: string[] = [];

  constructor(private readonly rules: BadgeRules) {
    const alternatives: string[] = [];
    const words = Object.keys(rules.words)
      .filter((w) => w.trim().length > 0)
      .sort((a, b) => b.length - a.length);
    for (const word of words) {
      const color = resolveColor(rules.words[word]);
      if (color) {
        this.wordColors.set(this.key(word), color);
        alternatives.push(wordPattern(word.trim()));
      }
    }
    if (alternatives.length > 0) {
      this.words = new RegExp(alternatives.join('|'), rules.caseSensitive ? 'gu' : 'giu');
    }
    for (const [source, name] of Object.entries(rules.patterns)) {
      const color = resolveColor(name);
      if (!color || !source) {
        continue;
      }
      try {
        this.patterns.push({ regex: new RegExp(source, rules.caseSensitive ? 'gu' : 'giu'), color });
      } catch {
        this.invalidPatterns.push(source);
      }
    }
  }

  get isEmpty(): boolean {
    return !this.words && this.patterns.length === 0;
  }

  /** Matches in reading order, without overlaps. Words win over patterns. */
  find(text: string, offset = 0): BadgeMatch[] {
    const result: BadgeMatch[] = [];
    const insert = (index: number, match: string, color: string) => {
      const from = offset + index;
      const to = from + match.length;
      if (match.trim().length > 0 && !result.some((r) => r.from < to && r.to > from)) {
        result.push({ from, to, color });
      }
    };
    if (this.words) {
      for (const match of text.matchAll(this.words)) {
        insert(match.index, match[0], this.wordColors.get(this.key(match[0])) ?? NAMED_COLORS[DEFAULT_COLOR]);
      }
    }
    for (const { regex, color } of this.patterns) {
      for (const match of text.matchAll(regex)) {
        insert(match.index, match[0], color);
      }
    }
    return result.sort((a, b) => a.from - b.from);
  }

  private key(word: string): string {
    const trimmed = word.trim();
    return this.rules.caseSensitive ? trimmed : trimmed.toLowerCase();
  }
}

/** `TODO` must not match inside `TODOS`, but Japanese has no word boundaries to look for. */
function wordPattern(word: string): string {
  const escaped = word.replace(/[.*+?^${}()|[\]\\/-]/g, (c) => (c === '-' ? '\\x2d' : `\\${c}`));
  const before = /^[A-Za-z0-9_]/.test(word) ? '(?<![A-Za-z0-9_])' : '';
  const after = /[A-Za-z0-9_]$/.test(word) ? '(?![A-Za-z0-9_])' : '';
  return `${before}${escaped}${after}`;
}
