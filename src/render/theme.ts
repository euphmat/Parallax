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

export const HEADING_SCALES = [1.6, 1.4, 1.25, 1.15, 1.05, 1] as const;

export interface Callout {
  readonly label: string;
  readonly icon: string;
  readonly color: string;
}

const NOTE: Omit<Callout, 'label'> = { icon: '\uea74', color: '#3b82f6' };
const TIP: Omit<Callout, 'label'> = { icon: '\uea61', color: '#30a46c' };
const IMPORTANT: Omit<Callout, 'label'> = { icon: '\uea6b', color: '#8e4ec6' };
const WARNING: Omit<Callout, 'label'> = { icon: '\uea6c', color: '#e2a336' };
const DANGER: Omit<Callout, 'label'> = { icon: '\uea87', color: '#e5484d' };
const QUESTION: Omit<Callout, 'label'> = { icon: '\ueb32', color: '#e2a336' };
const MUTE: Omit<Callout, 'label'> = { icon: '\ueb33', color: '#8b8d98' };

const CALLOUTS: Record<string, Omit<Callout, 'label'>> = {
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
  const base = Object.hasOwn(CALLOUTS, key) ? CALLOUTS[key] : NOTE;
  return { ...base, label: key.charAt(0).toUpperCase() + key.slice(1) };
}
