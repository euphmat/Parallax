/** Colors and measurements shared by everything that is drawn. All of them follow the theme. */
export const FOREGROUND = 'var(--vscode-editor-foreground)';
export const BACKGROUND = 'var(--vscode-editor-background)';
export const MUTED = 'var(--vscode-descriptionForeground)';
export const ACCENT = 'var(--vscode-textLink-foreground)';

export function tint(color: string, percent: number): string {
  return `color-mix(in srgb, ${color} ${percent}%, transparent)`;
}

export const LINE = tint(FOREGROUND, 22);
export const CODE_BACKGROUND = tint(FOREGROUND, 10);
export const BLOCK_BACKGROUND = tint(FOREGROUND, 6);
export const HEADER_BACKGROUND = tint(FOREGROUND, 9);
export const MARK_BACKGROUND = tint('#ffd033', 42);

/** Horizontal padding of code pills and badges, in em. */
export const PILL_PAD = 0.35;

/** The space taken by an icon of the editor's icon font. */
export const ICON_EM = 1.35;

export interface Callout {
  readonly icon: string;
  readonly color: string;
}

const NOTE: Callout = { icon: '\uea74', color: '#3b82f6' };
const TIP: Callout = { icon: '\uea61', color: '#30a46c' };
const IMPORTANT: Callout = { icon: '\uea6b', color: '#8e4ec6' };
const WARNING: Callout = { icon: '\uea6c', color: '#e2a336' };
const DANGER: Callout = { icon: '\uea87', color: '#e5484d' };
const QUESTION: Callout = { icon: '\ueb32', color: '#e2a336' };
const MUTE: Callout = { icon: '\ueb33', color: '#8b8d98' };

const CALLOUTS: Record<string, Callout> = {
  note: NOTE,
  info: NOTE,
  todo: { icon: '\ueab3', color: '#3b82f6' },
  abstract: { icon: '\ueb17', color: '#12a594' },
  summary: { icon: '\ueb17', color: '#12a594' },
  tldr: { icon: '\ueb17', color: '#12a594' },
  tip: TIP,
  hint: TIP,
  success: { icon: '\ueab2', color: '#30a46c' },
  check: { icon: '\ueab2', color: '#30a46c' },
  done: { icon: '\ueab2', color: '#30a46c' },
  important: IMPORTANT,
  question: QUESTION,
  help: QUESTION,
  faq: QUESTION,
  warning: WARNING,
  caution: DANGER,
  attention: WARNING,
  failure: DANGER,
  fail: DANGER,
  missing: DANGER,
  danger: { icon: '\uea86', color: '#e5484d' },
  error: DANGER,
  bug: { icon: '\ueaaf', color: '#e5484d' },
  example: { icon: '\ueb17', color: '#8e4ec6' },
  quote: MUTE,
  cite: MUTE,
};

export function calloutOf(type: string): Callout {
  const key = type.toLowerCase();
  return Object.hasOwn(CALLOUTS, key) ? CALLOUTS[key] : NOTE;
}
