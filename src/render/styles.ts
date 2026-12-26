import type { DecorationRenderOptions } from 'vscode';
import { EMOJI_EM, LOOSE_EM } from '../text/metrics';
import {
  ACCENT,
  BACKGROUND,
  BLOCK_BACKGROUND,
  CODE_BACKGROUND,
  FOREGROUND,
  LINE,
  MARK_BACKGROUND,
  MUTED,
  PILL_PAD,
  tint,
} from './theme';
import type { BadgeShape } from './paint';

/**
 * Style sheet of the extension. Decorations only expose a handful of CSS properties, but
 * `text-decoration` is passed through verbatim and can carry any others.
 */
export type StyleOptions = Pick<
  DecorationRenderOptions,
  | 'backgroundColor'
  | 'borderColor'
  | 'borderRadius'
  | 'borderStyle'
  | 'borderWidth'
  | 'fontStyle'
  | 'fontWeight'
  | 'isWholeLine'
  | 'letterSpacing'
  | 'textDecoration'
>;

/**
 * Setting `letterSpacing` makes the editor measure the line instead of assuming one cell per
 * character. It is needed for everything that changes the width of text.
 */
function inline(css: string, letterSpacing?: string): StyleOptions {
  return { textDecoration: `none; ${css}`, ...(letterSpacing && { letterSpacing }) };
}

/** Only for the side effect described above. */
const MEASURED = 'normal';


function line(radius: string, background = BLOCK_BACKGROUND): StyleOptions {
  return { isWholeLine: true, backgroundColor: background, borderRadius: radius };
}

export function badgeBackground(color: string, shape: BadgeShape): string {
  return shape === 'solid' ? color : shape === 'soft' ? tint(color, 22) : 'none';
}

export function badgeForeground(color: string, shape: BadgeShape): string {
  return shape === 'solid' ? '#fff' : readable(color);
}

function badgeCss(color: string, shape: BadgeShape, edges = ''): string {
  const outline = shape === 'outline' ? `box-shadow:inset 0 1px ${color},inset 0 -1px ${color}${edges};` : '';
  return `background:${badgeBackground(color, shape)};color:${badgeForeground(color, shape)};${outline}`;
}

/** Pulls a color towards the text color so that it stays legible on light and dark themes. */
export function readable(color: string): string {
  return `color-mix(in srgb, ${color} 72%, ${FOREGROUND})`;
}

/** The rounded ends of a badge in running text. */
export function badgeCap(color: string, shape: BadgeShape, side: 'left' | 'right'): string {
  const radius = side === 'left' ? '4px 0 0 4px' : '0 4px 4px 0';
  const edge = `,inset ${side === 'left' ? '' : '-'}1px 0 ${color}`;
  return `padding-left:${PILL_PAD}em;border-radius:${radius};${badgeCss(color, shape, edge)}`;
}

const box = (em: number) =>
  inline(`display:inline-block;width:${em}em;text-align:center;white-space:pre;line-height:1;`, MEASURED);

const FIXED = {
  // Not `display:none`: the editor could not tell where the text is, and ignored clicks next to it.
  hide: inline('font-size:0 !important;', '0px'),
  // Carriers of pseudo elements. They are kept apart so that only what changes is sent anew.
  overlay: {},
  indent: {},
  tableBackdrop: {},
  tableText: {},
  tablePad: {},
  bold: { fontWeight: 'bold' },
  italic: { fontStyle: 'italic' },
  strike: { textDecoration: 'line-through' },
  code: inline(`background:${CODE_BACKGROUND};`),
  codeStart: inline(
    `background:${CODE_BACKGROUND};border-radius:4px 0 0 4px;color:transparent;`,
    `calc(${PILL_PAD}em - 1ch)`,
  ),
  codeEnd: inline(
    `background:${CODE_BACKGROUND};border-radius:0 4px 4px 0;color:transparent;`,
    `calc(${PILL_PAD}em - 1ch)`,
  ),
  mark: inline(`background:${MARK_BACKGROUND};border-radius:2px;`),
  link: inline(`color:${ACCENT};text-decoration:underline ${tint(ACCENT, 45)};text-underline-offset:.2em;`),
  image: inline(`color:${ACCENT};`),
  footnote: inline(`color:${ACCENT};font-size:.78em;position:relative;top:-.3em;`, MEASURED),
  dim: inline(`color:${MUTED};opacity:.75;`),
  syntax: inline(`color:${MUTED};opacity:.6;`),
  done: inline(`color:${MUTED};text-decoration:line-through;opacity:.8;`),
  listNumber: inline(`color:${ACCENT};`),
  looseBox: box(LOOSE_EM),
  emojiBox: box(EMOJI_EM),
  /** Undoes the reduced size of the `|---|` line while it is being edited. */
  delimiter: inline(`font-size:var(--editor-font-size, inherit);color:${MUTED};background:${BACKGROUND};`, MEASURED),
  pipe: inline(`color:${LINE};`),
  /** For the text that makes lines higher, which is an inlay hint. */
  spacer: inline('background:none !important;color:transparent !important;'),
  spacerLine: { ...inline('background:none !important;'), isWholeLine: true },
  codeOnly: line('6px'),
  codeTop: line('6px 6px 0 0'),
  codeMiddle: line('0'),
  codeBottom: line('0 0 6px 6px'),
} satisfies Record<string, StyleOptions>;

const PARAMETRIC = {
  heading: (scale: string) => inline(`font-size:${scale}em;`, MEASURED),
  quote: (color: string) => ({
    isWholeLine: true,
    backgroundColor: tint(color, 7),
    borderColor: color,
    borderStyle: 'solid',
    borderWidth: '0 0 0 3px',
  }),
  badge: (argument: string) => {
    const [shape, color] = splitOnce(argument);
    return inline(`${badgeCss(color, shape as BadgeShape)}font-weight:600;`, MEASURED);
  },
  /** An invisible glyph of a given width. */
  spread: (spacing: string) => inline('opacity:0;', `calc(${spacing})`),
  tint: (color: string) => inline(`color:${color};`),
} satisfies Record<string, (argument: string) => StyleOptions>;

/** Name of a style, with an argument for some, such as `bold` or `heading:1.6`. */
export type StyleKey = keyof typeof FIXED | `${keyof typeof PARAMETRIC}:${string}`;

export function styleOf(key: StyleKey): StyleOptions {
  if (Object.hasOwn(FIXED, key)) {
    return FIXED[key as keyof typeof FIXED];
  }
  const [name, argument] = splitOnce(key);
  return PARAMETRIC[name as keyof typeof PARAMETRIC](argument);
}

function splitOnce(text: string): [string, string] {
  const index = text.indexOf(':');
  return index === -1 ? [text, ''] : [text.slice(0, index), text.slice(index + 1)];
}
