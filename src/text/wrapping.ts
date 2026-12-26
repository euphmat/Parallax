import { isFullWidth, type FontMetrics } from './metrics';

/**
 * A port of the line breaking used by the editor (`monospaceLineBreaksComputer.ts` in VS Code,
 * MIT License, Copyright (c) Microsoft Corporation). Extensions are not told where lines wrap,
 * so the only way to know how many rows a line takes up is to repeat the computation.
 */
const enum CharClass {
  None,
  BreakBefore,
  BreakAfter,
  Ideographic,
}

const BREAK_AFTER =
  ' \t})]?|/&.,;¢°′″‰℃、。｡､￠，．：；？！％・･ゝゞヽヾーァィゥェォッャュョヮヵヶぁぃぅぇぉっゃゅょゎゕゖㇰㇱㇲㇳㇴㇵㇶㇷㇸㇹㇺㇻㇼㇽㇾㇿ々〻ｧｨｩｪｫｬｭｮｯｰ”〉》」』】〕）］｝｣';
const BREAK_BEFORE = '([{‘“〈《「『【〔（［｛｢£¥＄￡￥+＋';

const CLASSES = new Map<number, CharClass>();
for (const c of BREAK_BEFORE) {
  CLASSES.set(c.charCodeAt(0), CharClass.BreakBefore);
}
for (const c of BREAK_AFTER) {
  CLASSES.set(c.charCodeAt(0), CharClass.BreakAfter);
}

function classOf(code: number): CharClass {
  if ((code >= 0x3040 && code <= 0x30ff) || (code >= 0x3400 && code <= 0x4dbf) || (code >= 0x4e00 && code <= 0x9fff)) {
    return CharClass.Ideographic;
  }
  return CLASSES.get(code) ?? CharClass.None;
}

function canBreak(prevClass: CharClass, code: number, cls: CharClass): boolean {
  return (
    code !== 32 &&
    ((prevClass === CharClass.BreakAfter && cls !== CharClass.BreakAfter) ||
      (prevClass !== CharClass.BreakBefore && cls === CharClass.BreakBefore) ||
      (prevClass === CharClass.Ideographic && cls !== CharClass.BreakAfter) ||
      (cls === CharClass.Ideographic && prevClass !== CharClass.BreakBefore))
  );
}

/** Whether the editor may start a new visual line between two characters. */
export function editorBreaksBetween(before: string, after: string): boolean {
  const code = after.charCodeAt(0);
  return canBreak(classOf(before.charCodeAt(before.length - 1)), code, classOf(code));
}

export type WrappingIndent = 'none' | 'same' | 'indent' | 'deepIndent';

export interface WrapOptions {
  readonly metrics: FontMetrics;
  readonly tabSize: number;
  readonly wrappingIndent: WrappingIndent;
}

function fullWidthOf({ metrics }: WrapOptions): number {
  return metrics.twoCells ? 2 : 1 / metrics.ratio;
}

/** The width of a character as the editor assumes it for wrapping. */
function widthFunction(options: WrapOptions): (code: number, column: number) => number {
  const { tabSize } = options;
  const fullWidth = fullWidthOf(options);
  return (code, column) => {
    if (code === 9) {
      return tabSize - (column % tabSize);
    }
    return isFullWidth(code) || code < 32 ? fullWidth : 1;
  };
}

/** The columns a piece of text takes up as far as wrapping is concerned. */
export function wrapWidth(text: string, options: WrapOptions): number {
  const widthOf = widthFunction(options);
  let column = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    // Both halves of a surrogate pair count.
    column += isHighSurrogate(code) ? 1 : widthOf(code, column);
  }
  return column;
}

/** Offsets at which the editor starts a new visual line when wrapping at `columns`. */
export function wrapOffsets(text: string, columns: number, options: WrapOptions): number[] {
  const length = text.length;
  if (!Number.isFinite(columns) || length <= 1) {
    return [];
  }
  const widthOf = widthFunction(options);
  const continuation = columns - indentOf(text, columns, options);

  const offsets: number[] = [];
  let i = 1;
  let prevCode = text.charCodeAt(0);
  let column = widthOf(prevCode, 0);
  if (isHighSurrogate(prevCode)) {
    column += 1;
    prevCode = text.charCodeAt(1);
    i = 2;
  }
  let prevClass = classOf(prevCode);
  let breakOffset = 0;
  let breakColumn = 0;
  let limit = columns;

  for (; i < length; i++) {
    const start = i;
    let code = text.charCodeAt(i);
    let cls: CharClass;
    let width: number;
    if (isHighSurrogate(code)) {
      i++;
      code = text.charCodeAt(i);
      cls = CharClass.None;
      width = 2;
    } else {
      cls = classOf(code);
      width = widthOf(code, column);
    }
    if (canBreak(prevClass, code, cls)) {
      breakOffset = start;
      breakColumn = column;
    }
    column += width;
    if (column > limit + 1e-6) {
      if (breakOffset === 0 || column - breakColumn > continuation) {
        breakOffset = start;
        breakColumn = column - width;
      }
      offsets.push(breakOffset);
      limit = breakColumn + continuation;
      breakOffset = 0;
    }
    prevClass = cls;
  }
  return offsets;
}

/** How far the editor indents all visual lines of a line but the first. */
export function indentOf(text: string, columns: number, options: WrapOptions): number {
  if (options.wrappingIndent === 'none') {
    return 0;
  }
  const { tabSize } = options;
  const first = text.search(/[^ \t]/);
  if (first === -1) {
    return 0;
  }
  let indent = 0;
  for (let i = 0; i < first; i++) {
    indent += text.charCodeAt(i) === 9 ? tabSize - (indent % tabSize) : 1;
  }
  const extra = options.wrappingIndent === 'deepIndent' ? 2 : options.wrappingIndent === 'indent' ? 1 : 0;
  for (let i = 0; i < extra; i++) {
    indent += tabSize - (indent % tabSize);
  }
  return indent + fullWidthOf(options) > columns ? 0 : indent;
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}
