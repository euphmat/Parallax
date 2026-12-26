import type { SyntaxNode } from '@lezer/common';
import { InlineMarks, type Span } from '../markdown/inline';
import type { NodeRef } from '../markdown/parser';
import type { Filler } from '../text/filler';
import { wrapOffsets } from '../text/wrapping';
import { badgesIn, collectInline, ICON_CSS, paintBadge, paintInline } from './inlinePaint';
import { Canvas, type Paint, type RenderInput } from './paint';
import { type LayoutCache, paintTable } from './table';
import { calloutOf, LINE, MUTED, tint } from './theme';

export interface Rendering {
  readonly paints: readonly Paint[];
  /** What to add to lines so that the editor breaks them in the right places, by line. */
  readonly fillers: ReadonlyMap<number, readonly Filler[]>;
  /** Whether the result depends on the width of the editor. */
  readonly hasTables: boolean;
}

export const NOTHING: Rendering = { paints: [], fillers: new Map(), hasTables: false };

/**
 * Computes the decorations for a range of lines. Free of any editor API.
 *
 * Two rules apply to everything but tables: the text keeps its size, and no character of it is
 * hidden. All there is to work with are colors, backgrounds and lines.
 */
export function render(input: RenderInput, cache: LayoutCache): Rendering {
  return new Renderer(input, cache).run();
}

const HEADING = /^(ATX|Setext)Heading(\d)$/;

/** The bar and the background of headings by level: width in px, share of the color, and line below in px. */
const HEADING_SHAPES = [
  { bar: 6, tint: 24, rule: 2 },
  { bar: 5, tint: 17, rule: 1 },
  { bar: 4, tint: 13, rule: 0 },
  { bar: 3, tint: 9, rule: 0 },
  { bar: 3, tint: 5, rule: 0 },
  { bar: 2, tint: 0, rule: 0 },
] as const;

class Renderer {
  private readonly canvas: Canvas;
  private readonly marks = new InlineMarks();
  /** Lines whose text is not prose, or that take care of their own badges. */
  private readonly skipBadges = new Set<number>();

  constructor(
    private readonly input: RenderInput,
    private readonly cache: LayoutCache,
  ) {
    this.canvas = new Canvas(input);
  }

  run(): Rendering {
    const { canvas, input, marks } = this;
    const { doc } = canvas;
    const from = doc.lineStart(input.firstLine);
    const to = doc.lineEnd(input.lastLine);
    this.frontMatter();
    doc.tree.iterate({ from, to, enter: (node) => this.enter(node) });
    paintInline(canvas, marks);
    this.badges();
    return canvas;
  }

  private enter(node: NodeRef): boolean {
    const { features } = this.input;
    const heading = HEADING.exec(node.name);
    if (heading) {
      if (features.headings) {
        this.heading(node, Number(heading[2]));
      }
      return true;
    }
    switch (node.name) {
      case 'HeaderMark':
        return false;
      case 'FencedCode':
        this.skipLines(node);
        if (features.codeBlocks) {
          this.fencedCode(node.node);
        }
        return false;
      case 'CodeBlock':
        this.skipLines(node);
        if (features.codeBlocks) {
          this.box(this.lineOf(node.from), this.lineOf(node.to));
        }
        return false;
      case 'Table':
        this.table(node.node);
        return false;
      case 'Blockquote':
        if (features.quotes && node.node.parent?.name !== 'Blockquote') {
          this.quote(node.node);
        }
        return true;
      case 'QuoteMark':
        if (features.quotes) {
          this.canvas.add('syntax', node.from, node.to);
        }
        return false;
      case 'ListMark':
        if (features.lists) {
          this.listMark(node.node);
        }
        return false;
      case 'HorizontalRule':
        if (features.rules) {
          this.rule(node);
        }
        return false;
      case 'HTMLBlock':
      case 'CommentBlock':
      case 'ProcessingInstructionBlock':
      case 'LinkReference':
        this.skipLines(node);
        return false;
      default:
        return collectInline(this.canvas, node, this.marks);
    }
  }

  // Headings

  private heading(node: NodeRef, level: number) {
    const { canvas, input } = this;
    const { doc } = canvas;
    const first = this.lineOf(node.from);
    const last = this.lineOf(node.to);
    node.node.getChildren('HeaderMark').forEach((m) => canvas.add('syntax', m.from, m.to));
    // Not all themes do this, and those that do leave out headings underlined with `===`.
    canvas.add('bold', node.from, node.to);
    const { accent, background, text } = input.headings[level - 1];
    if (text) {
      canvas.add(`tint:${text}`, node.from, node.to);
    }
    const shape = HEADING_SHAPES[level - 1];
    const fill = background ?? (accent && shape.tint > 0 ? tint(accent, shape.tint) : undefined);
    const bar = accent ? `border-left:${shape.bar}px solid ${accent};` : '';
    const style = `${fill ? `background:${fill};` : ''}${bar}`;
    if (!style) {
      return;
    }
    // The line below would appear below every visual line of a heading that is wrapped.
    const isWrapped = wrapOffsets(doc.lineText(last), input.columns - 2, input.wrap).length > 0;
    const rule = accent && shape.rule > 0 && !isWrapped ? `border-bottom:${shape.rule}px solid ${tint(accent, 70)};` : '';
    for (let line = Math.max(first, input.firstLine); line <= Math.min(last, input.lastLine); line++) {
      canvas.addLine(`heading:${style}${line === last ? rule : ''}`, line);
      canvas.indent(line);
    }
  }

  // Code

  private fencedCode(node: SyntaxNode) {
    const { canvas } = this;
    this.box(this.lineOf(node.from), this.lineOf(node.to));
    node.getChildren('CodeMark').forEach((f) => canvas.add('syntax', f.from, f.to));
    const info = node.getChild('CodeInfo');
    if (info) {
      canvas.add('accent', info.from, info.to);
    }
  }

  /** A panel behind whole lines. */
  private box(first: number, last: number) {
    const { canvas, input } = this;
    for (let line = Math.max(first, input.firstLine); line <= Math.min(last, input.lastLine); line++) {
      const type = first === last ? 'codeOnly' : line === first ? 'codeTop' : line === last ? 'codeBottom' : 'codeMiddle';
      canvas.addLine(type, line);
      canvas.indent(line);
    }
  }

  private frontMatter() {
    const { canvas, input } = this;
    const { doc } = canvas;
    if (doc.frontMatterEnd === 0 || !input.features.frontMatter) {
      return;
    }
    const last = this.lineOf(doc.frontMatterEnd - 1);
    this.box(0, last);
    canvas.add('syntax', 0, doc.lineEnd(0));
    canvas.add('syntax', doc.lineStart(last), doc.lineEnd(last));
  }

  // Tables

  private table(node: SyntaxNode) {
    this.skipLines(node);
    const { canvas, input } = this;
    if (input.features.tables) {
      paintTable(canvas, node, this.cache);
    }
    if (input.features.quotes) {
      node.getChildren('QuoteMark').forEach((mark) => canvas.add('syntax', mark.from, mark.to));
    }
  }

  // Quotes and callouts

  private quote(node: SyntaxNode) {
    const { canvas, input } = this;
    const { doc } = canvas;
    const first = this.lineOf(node.from);
    const last = this.lineOf(node.to);
    const title = /^([ \t]*(?:>[ \t]*)+)\[!([\w-]+)\]/.exec(doc.lineText(first));
    const callout = title ? calloutOf(title[2]) : undefined;
    for (let line = Math.max(first, input.firstLine); line <= Math.min(last, input.lastLine); line++) {
      canvas.addLine(`quote:${callout?.color ?? MUTED}`, line);
      canvas.indent(line);
    }
    if (title && callout) {
      const from = doc.lineStart(first) + title[1].length;
      canvas.add(`tint:${callout.color}`, from, doc.lineEnd(first));
      canvas.add('bold', from, doc.lineEnd(first));
      canvas.before('overlay', from, { text: callout.icon, css: `${ICON_CSS}color:${callout.color};` });
    }
  }

  // Lists

  private listMark(mark: SyntaxNode) {
    const { canvas } = this;
    const { doc } = canvas;
    canvas.add('marker', mark.from, mark.to);
    const task = mark.parent?.getChild('Task');
    const marker = task?.getChild('TaskMarker');
    if (!task || !marker) {
      return;
    }
    const isDone = /x/i.test(doc.slice(marker));
    canvas.add(isDone ? 'taskDone' : 'taskOpen', marker.from, marker.to);
    if (isDone) {
      const text = doc.text.slice(marker.to, task.to);
      canvas.add('done', marker.to + (text.length - text.trimStart().length), task.to);
    }
  }

  // Rules

  private rule({ from, to }: Span) {
    const { canvas } = this;
    canvas.add('syntax', from, to);
    canvas.after('overlay', to, {
      css: `position:absolute;margin-left:1ch;top:calc(.5lh - 1px);width:100vw;height:0;border-top:2px solid ${LINE};`,
    });
  }

  // Badges

  private badges() {
    const { canvas, input, marks } = this;
    if (input.badges.isEmpty) {
      return;
    }
    for (let line = input.firstLine; line <= input.lastLine; line++) {
      if (!this.skipBadges.has(line)) {
        const found = badgesIn(canvas, canvas.doc.lineStart(line), canvas.doc.lineEnd(line), marks);
        found.forEach((b) => paintBadge(canvas, b));
      }
    }
  }

  private skipLines(span: Span) {
    for (let line = this.lineOf(span.from); line <= this.lineOf(span.to); line++) {
      this.skipBadges.add(line);
    }
  }

  private lineOf(offset: number): number {
    return this.canvas.doc.lineAt(offset);
  }
}
