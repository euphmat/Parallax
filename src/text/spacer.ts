import { wrapOffsets, type WrapOptions } from './wrapping';

const BLANK = '\u00a0';

/**
 * Lines may not be broken in front of this character, but behind it. It keeps the end of the text,
 * and with it the cursor, on the line where it belongs. It has to be made invisible.
 */
export const ANCHOR = '.';

/**
 * Text that makes the editor use `height` visual lines for a line when put at its end.
 *
 * Of all the numbers of blanks that do, it takes the middle one, so that the result is still right
 * if the width of the editor differs a little from `columns`.
 */
export function spacerFor(text: string, height: number, columns: number, options: WrapOptions, anchor = ANCHOR): string {
  const heightWith = (added: string) => wrapOffsets(text + added, columns, options).length + 1;
  if (!Number.isFinite(columns) || heightWith('') >= height) {
    return '';
  }
  /** The least number of blanks for a height. */
  const least = (wanted: number): number => {
    let low = 0;
    let high = Math.ceil(wanted * columns);
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (heightWith(anchor + BLANK.repeat(middle)) >= wanted) {
        high = middle;
      } else {
        low = middle;
      }
    }
    return high;
  };
  return anchor + BLANK.repeat((least(height) + least(height + 1)) >> 1);
}
