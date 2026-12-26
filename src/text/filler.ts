import { glyphKind, graphemes, needsBox } from './metrics';
import { editorBreaksBetween, indentOf, wrapOffsets, type WrapOptions, wrapWidth } from './wrapping';

/**
 * Text added to a line of the editor that is not part of the document. It is shown by means of
 * an inlay hint, made invisible, and moved out of the way. All that remains is its effect on
 * where the editor breaks the line.
 */
export interface Filler {
  /** Offset within the line. */
  readonly at: number;
  readonly text: string;
}

/** How much the width of the editor may differ from what it is believed to be, in columns. */
export const TOLERANCE = 2;

/** The least amount of filler that pushes the end of the previous visual line over the edge. */
const PUSH = 2 * TOLERANCE + 1;

/**
 * Where there is enough filler, visual lines have some room left for text that is being typed, and
 * the amount only changes in steps. The editor then keeps breaking lines in the same places until
 * there is new filler, and does not need it for every character.
 */
const RESERVE = 4;
const STEP = 8;

/** Lines cannot be broken in front of this character, nor between several of it. */
const DOT = '.';

/** Lines can be broken in front of this character, whatever comes before, but not behind it. */
const OPENER = '(';

/** How much text the first visual line can take when the ones after it start at chosen places. */
export function firstRoom(columns: number): number {
  return columns - TOLERANCE;
}

/** The same for the other visual lines, which need space for some filler. */
export function nextRoom(text: string, columns: number, options: WrapOptions): number {
  return columns - indentOf(text, columns, options) - TOLERANCE - PUSH - 1;
}

/**
 * Makes the editor start a new visual line at each of the given offsets, and nowhere else.
 *
 * Filler goes to the start of each visual line, in such an amount that the filler of the next one
 * does not fit anymore. The editor then breaks the line at the last opportunity, which is right
 * in front of that filler. Putting it at the end of a line instead would be simpler, but the
 * cursor belongs in front of a hint, so it would appear on the wrong line.
 */
export function fillersFor(text: string, starts: readonly number[], columns: number, options: WrapOptions): Filler[] {
  if (starts.length === 0) {
    return [];
  }
  const indent = indentOf(text, columns, options);
  const result: Filler[] = [];
  /** Room that may be left on a visual line because the next one starts with more filler than necessary. */
  let spare = 0;
  for (let i = starts.length; i >= 0; i--) {
    const start = i === 0 ? 0 : starts[i - 1];
    const at = i === 0 ? firstPlace(text) : start;
    const room = Math.floor(columns - TOLERANCE - (i === 0 ? 0 : indent) - wrapWidth(text.slice(start, starts[i]), options));
    let width: number;
    if (i === starts.length) {
      width = Math.min(room, PUSH + RESERVE + STEP - 1);
    } else {
      const reserve = Math.min(spare, RESERVE);
      const step = Math.min(spare - reserve, STEP - 1) + 1;
      width = room - reserve;
      width -= ((width % step) + step) % step;
    }
    width = Math.max(width, i === 0 ? 0 : PUSH);
    spare = width - PUSH;
    const head = headFor(text, at, i > 0);
    const dots = Math.ceil(width - wrapWidth(head, options));
    if (dots > 0) {
      result.unshift({ at, text: head + DOT.repeat(dots) });
    }
  }
  return result;
}

/**
 * Where the filler of the first visual line goes: behind the first character, since the start of
 * the line and the blanks there determine how far the editor indents the other visual lines.
 */
export function firstPlace(text: string): number {
  const first = Math.max(0, text.search(/[^ \t]/));
  return first + (graphemes(text.slice(first, first + 20))[0]?.length ?? 0);
}

/** The part of a filler that takes up space on the screen. */
export function visibleStartOf({ text }: Filler): string {
  return text.slice(0, text.indexOf(DOT));
}

/**
 * The start of a filler. With the cursor in this place, a block cursor shows the first character
 * of the filler instead of the one from the document, so if possible it is the same.
 */
function headFor(text: string, at: number, breaks: boolean): string {
  const [glyph = ''] = graphemes(text.slice(at, at + 8));
  const head = /^\s$/.test(glyph) ? '\u00a0' : glyph;
  const isPlain = head.length === 1 && glyphKind(head) !== 'zero' && !needsBox(glyphKind(head));
  if (!breaks) {
    return isPlain ? head : '\u00a0';
  }
  return isPlain && editorBreaksBetween(text.slice(0, at), head) ? head : OPENER;
}

/** Whether a visual line can start behind some text. */
export function canStartAfter(text: string): boolean {
  return text.length === 0 || editorBreaksBetween(text, OPENER);
}

/** Whether a visual line can start at an offset. */
export function canStartAt(text: string, at: number): boolean {
  return canStartAfter(text.slice(0, at)) && !/^[\udc00-\udfff\p{M}\u200d\ufe0f]/u.test(text.slice(at, at + 1));
}

/** Whether the cursor looks right on a visual line that starts at an offset. */
export function startsWell(text: string, at: number): boolean {
  return headFor(text, at, true) !== OPENER;
}

/** Offsets in the document at which the editor starts visual lines, given what has been added to a line. */
export function visualStarts(text: string, fillers: readonly Filler[], columns: number, options: WrapOptions): number[] {
  if (fillers.length === 0) {
    return wrapOffsets(text, columns, options);
  }
  let combined = '';
  let last = 0;
  for (const { at, text: added } of fillers) {
    combined += text.slice(last, at) + added;
    last = at;
  }
  combined += text.slice(last);
  return wrapOffsets(combined, columns, options).map((offset) => {
    let added = 0;
    for (const filler of fillers) {
      if (filler.at + added >= offset) {
        break;
      }
      if (offset <= filler.at + added + filler.text.length) {
        return filler.at;
      }
      added += filler.text.length;
    }
    return offset - added;
  });
}
