import type { DecorationRenderOptions } from 'vscode';
import { EMOJI_EM, LOOSE_EM } from '../text/metrics';
import {
  ACCENT,
  BLOCK_BACKGROUND,
  CODE_BACKGROUND,
  FOREGROUND,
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
const MEASURED = 'inherit';

/** The color is the only property of these that is passed through as it is. */
function wholeLine(css: string): StyleOptions {
  return { isWholeLine: true, backgroundColor: `transparent;box-sizing:border-box;${css}` };
}

function line(radius: string, background = BLOCK_BACKGROUND): StyleOptions {
  return { isWholeLine: true, backgroundColor: background, borderRadius: radius };
}

function badgeBackground(color: string, shape: BadgeShape): string {
  return shape === 'solid' ? color : shape === 'soft' ? tint(color, 22) : 'none';
}

function badgeForeground(color: string, shape: BadgeShape): string {
  return shape === 'solid' ? '#fff' : readable(color);
}

/** Pulls a color towards the text color so that it stays legible on light and dark themes. */
function readable(color: string): string {
  return `color-mix(in srgb, ${color} 72%, ${FOREGROUND})`;
}

const SIDES = {
  left: { radius: '4px 0 0 4px', padding: `0 0 0 ${PILL_PAD}em`, edges: ['1px 0'] },
  middle: { radius: '0', padding: '0', edges: [] },
  right: { radius: '0 4px 4px 0', padding: `0 ${PILL_PAD}em 0 0`, edges: ['-1px 0'] },
  only: { radius: '4px', padding: `0 ${PILL_PAD}em`, edges: ['1px 0', '-1px 0'] },
};

function badge(side: keyof typeof SIDES, shape: BadgeShape, color: string): StyleOptions {
  const { radius, padding, edges } = SIDES[side];
  const outline = ['0 1px', '0 -1px', ...edges].map((edge) => `inset ${edge} ${color}`).join(',');
  return inline(
    `background:${badgeBackground(color, shape)};color:${badgeForeground(color, shape)};font-weight:600;` +
      `border-radius:${radius};padding:${padding};${shape === 'outline' ? `box-shadow:${outline};` : ''}`,
    MEASURED,
  );
}

const box = (em: number) =>
  inline(`display:inline-block;width:${em}em;text-align:center;white-space:pre;line-height:1;`, MEASURED);

const beside = (display: string, width: string) =>
  inline(
    `display:${display} !important;width:${width} !important;margin:0 !important;` +
      'overflow:visible !important;vertical-align:baseline !important;',
  );

const FIXED = {
  // Only for tables. Not `display:none`: the editor could not tell where the text is, and ignored clicks next to it.
  hide: inline('font-size:0 !important;', '0px'),
  // Carriers of pseudo elements. They are kept apart so that only what changes is sent anew.
  overlay: {},
  indent: {},
  tableBox: {},
  tablePad: {},
  bold: { fontWeight: 'bold' },
  italic: { fontStyle: 'italic' },
  strike: { textDecoration: 'line-through' },
  code: inline(`background:${CODE_BACKGROUND};`),
  codeStart: inline(`background:${CODE_BACKGROUND};border-radius:4px 0 0 4px;`),
  codeEnd: inline(`background:${CODE_BACKGROUND};border-radius:0 4px 4px 0;`),
  /** Backticks that have been turned into the ends of the background, in tables. */
  codePadStart: inline(
    `background:${CODE_BACKGROUND};border-radius:4px 0 0 4px;color:transparent;`,
    `calc(${PILL_PAD}em - 1ch)`,
  ),
  codePadEnd: inline(
    `background:${CODE_BACKGROUND};border-radius:0 4px 4px 0;color:transparent;`,
    `calc(${PILL_PAD}em - 1ch)`,
  ),
  mark: inline(`background:${MARK_BACKGROUND};border-radius:2px;`),
  link: inline(`color:${ACCENT};text-decoration:underline ${tint(ACCENT, 45)};text-underline-offset:.2em;`),
  accent: inline(`color:${ACCENT};`),
  dim: inline(`color:${MUTED};opacity:.75;`),
  syntax: inline(`color:${MUTED};opacity:.75;`),
  done: inline(`color:${MUTED};text-decoration:line-through;opacity:.8;`),
  marker: { ...inline(`color:${ACCENT};`), fontWeight: 'bold' },
  taskOpen: inline(`color:${MUTED};background:${tint(FOREGROUND, 13)};`),
  taskDone: inline(`color:${ACCENT};background:${tint(ACCENT, 20)};font-weight:bold;`),
  looseBox: box(LOOSE_EM),
  emojiBox: box(EMOJI_EM),
  /** Takes up space but cannot be seen, except below a block cursor. */
  ghost: inline('color:transparent !important;'),
  pipe: inline(`color:${tint(FOREGROUND, 45)};`),
  /** For the characters on both sides of a filler, see `filler`. They may be in a box of their own. */
  besideFiller: beside('inline', 'auto'),
  looseBesideFiller: beside('inline-block', `${LOOSE_EM}em`),
  emojiBesideFiller: beside('inline-block', `${EMOJI_EM}em`),
  codeOnly: line('6px'),
  codeTop: line('6px 6px 0 0'),
  codeMiddle: line('0'),
  codeBottom: line('0 0 6px 6px'),
} satisfies Record<string, StyleOptions>;

const PARAMETRIC = {
  /** Whole lines with a background and lines that are described by a piece of CSS. */
  backdrop: (css: string) => wholeLine(css),
  heading: (css: string) => wholeLine(css),
  quote: (color: string) => wholeLine(`background:${tint(color, 7)};box-shadow:inset 2px 0 ${color};`),
  badge: (argument: string) => {
    const [side, rest] = splitOnce(argument);
    const [shape, color] = splitOnce(rest);
    return badge(side as keyof typeof SIDES, shape as BadgeShape, color);
  },
  /** Draws text some lines higher up. */
  raise: (lines: string) => inline(`position:relative;top:-${lines}lh;`),
  /**
   * Makes the inlay hint in the middle of the range invisible and takes back the space it needs,
   * of which there is only as much as given: the editor may shorten hints or make them longer for
   * a moment while somebody is typing. The arguments are the margin on the left and the width. The
   * colors are redefined rather than overridden, so that the characters of the document in the
   * range keep theirs.
   */
  filler: (argument: string) => {
    const [margin, width] = splitOnce(argument, '|');
    return inline(
      `display:inline-block;overflow:hidden;vertical-align:top;width:${width};margin:0 calc(-1 * ${width}) 0 ${margin};` +
        '--vscode-editorInlayHint-foreground:transparent;--vscode-editorInlayHint-background:transparent;',
      MEASURED,
    );
  },
  tint: (color: string) => inline(`color:${color};`),
} satisfies Record<string, (argument: string) => StyleOptions>;

/** Name of a style, with an argument for some, such as `bold` or `raise:2`. */
export type StyleKey = keyof typeof FIXED | `${keyof typeof PARAMETRIC}:${string}`;

export function styleOf(key: StyleKey): StyleOptions {
  if (Object.hasOwn(FIXED, key)) {
    return FIXED[key as keyof typeof FIXED];
  }
  const [name, argument] = splitOnce(key);
  return PARAMETRIC[name as keyof typeof PARAMETRIC](argument);
}

function splitOnce(text: string, separator = ':'): [string, string] {
  const index = text.indexOf(separator);
  return index === -1 ? [text, ''] : [text.slice(0, index), text.slice(index + 1)];
}
