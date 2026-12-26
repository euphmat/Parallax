import type { SyntaxNode } from '@lezer/common';
import { InlineMarks, type Span } from '../markdown/inline';
import type { NodeRef } from '../markdown/parser';
import { cells } from '../text/metrics';
import { badgesIn, collectInline, displayedLength, ICON_CSS, paintBadge, paintInline } from './inlinePaint';
import { Canvas, type Paint, type RenderInput } from './paint';
import { type LayoutCache, paintTable, readTable } from './table';
import { ACCENT, calloutOf, HEADING_SCALES, LINE, MUTED, tint } from './theme';

export interface Rendering {
  readonly paints: readonly Paint[];
  /** Blanks to be put at the end of lines, by line. */
  readonly spacers: ReadonlyMap<number, string>;
}

/** Computes the decorations for a range of lines. Free of any editor API. */
export function render(input: RenderInput, cache: LayoutCache): Rendering {
  return new Renderer(input, cache).run();
}

const CONTAINERS = new Set(['Document', 'Blockquote', 'BulletList', 'OrderedList', 'ListItem']);

/** What remains while the display is switched off: undoing the static font size of `|---|` lines. */
export function renderPlain(input: RenderInput): Rendering {
  const canvas = new Canvas(input);
  const { doc } = canvas;
  doc.tree.iterate({
    from: doc.lineStart(input.firstLine),
    to: doc.lineEnd(input.lastLine),
    enter(node) {
      if (node.name === 'Table') {
        const table = readTable(node.node, doc);
        if (table) {
          canvas.add('delimiter', table.delimiter.from, doc.lineEnd(table.delimiter.line));
        }
        return false;
      }
      return CONTAINERS.has(node.name);
    },
  });
  return canvas;
}

const HEADING = /^(ATX|Setext)Heading(\d)$/;

class Renderer {
  private readonly canvas: Canvas;
  private readonly marks = new InlineMarks();
  /** Lines whose text is not prose, or that take care of their own badges. */
  private readonly skipBadges = new Set<number>();
  private readonly headings: { from: number; to: number; level: number }[] = [];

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
    this.scaleHeadings();
    return canvas;
  }

  private enter(node: NodeRef): boolean {
    const { features } = this.input;
    const heading = HEADING.exec(node.name);
    if (heading) {
      if (features.headings) {
        this.heading(node, heading[1] === 'ATX', Number(heading[2]));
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
          this.quoteMark(node.node);
        }
        return false;
      case 'ListMark':
        if (features.lists) {
          this.listMark(node.node);
        }
        return false;
      case 'HorizontalRule':
        if (features.rules) {
          this.rule(node, ACCENT);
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

  private heading(node: NodeRef, atx: boolean, level: number) {
    const { canvas } = this;
    const { doc } = canvas;
    const first = this.lineOf(node.from);
    const last = this.lineOf(node.to);
    const marks = node.node.getChildren('HeaderMark');
    const active = canvas.areLinesActive(first, last);
    this.headings.push({ from: node.from, to: atx ? node.to : doc.lineEnd(Math.max(first, last - 1)), level });
    if (!atx) {
      // Themes only color the line below the text of these.
      canvas.add('bold', node.from, doc.lineEnd(Math.max(first, last - 1)));
      const underline = marks[marks.length - 1];
      if (underline && !active) {
        this.rule(underline, MUTED);
      }
      return;
    }
    if (active) {
      marks.forEach((m) => canvas.add('syntax', m.from, m.to));
      return;
    }
    marks.forEach((mark, i) => {
      if (i === 0) {
        const rest = doc.text.slice(mark.to, node.to);
        canvas.add('hide', mark.from, mark.to + (rest.length - rest.trimStart().length));
      } else {
        const text = doc.text.slice(marks[0].to, mark.from);
        canvas.add('hide', mark.from - (text.length - text.trimEnd().length), mark.to);
      }
    });
  }

  /**
   * Enlarges headings, but never so much that they run out of the window: the editor wraps lines
   * as if they were set in the regular size.
   */
  private scaleHeadings() {
    const { canvas, input } = this;
    for (const { from, to, level } of this.headings) {
      const wanted: number = HEADING_SCALES[level - 1];
      let scale = wanted;
      if (Number.isFinite(input.columns) && wanted > 1) {
        const width = Math.max(1, cells(displayedLength(canvas, from, to, this.marks, []), canvas.metrics));
        const room = Math.floor(((input.columns - 1) / width) * 20) / 20;
        scale = Math.max(1, Math.min(wanted, room));
      }
      if (scale !== 1) {
        canvas.add(`heading:${scale}`, from, to);
      }
    }
  }

  // Code

  private fencedCode(node: SyntaxNode) {
    const { canvas } = this;
    const { doc } = canvas;
    const first = this.lineOf(node.from);
    const last = this.lineOf(node.to);
    this.box(first, last);
    const fences = node.getChildren('CodeMark');
    const info = node.getChild('CodeInfo');
    if (canvas.areLinesActive(first, last)) {
      fences.forEach((f) => canvas.add('syntax', f.from, f.to));
      return;
    }
    canvas.add('hide', node.from, doc.lineEnd(first));
    const language = info ? (/^[^\s{,:]+/.exec(doc.slice(info))?.[0] ?? '') : '';
    this.caption(node.from, language);
    const closing = fences[1];
    if (closing) {
      canvas.add('hide', closing.from, closing.to);
    }
  }

  private caption(at: number, text: string) {
    if (text) {
      this.canvas.after('overlay', at, { text, css: `color:${MUTED};font-size:.85em;letter-spacing:.02em;` });
    }
  }

  /** A panel behind whole lines, with a little room to the left of the text. */
  private box(first: number, last: number) {
    const { canvas, input } = this;
    for (let line = Math.max(first, input.firstLine); line <= Math.min(last, input.lastLine); line++) {
      const type = first === last ? 'codeOnly' : line === first ? 'codeTop' : line === last ? 'codeBottom' : 'codeMiddle';
      canvas.addLine(type, line);
      canvas.before('indent', canvas.doc.lineStart(line), { css: 'display:inline-block;width:1ch;' });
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
    if (canvas.areLinesActive(0, last)) {
      return;
    }
    canvas.add('hide', 0, doc.lineEnd(0));
    canvas.add('hide', doc.lineStart(last), doc.lineEnd(last));
    this.caption(0, 'properties');
  }

  // Tables

  private table(node: SyntaxNode) {
    this.skipLines(node);
    const { canvas, input } = this;
    if (input.features.tables) {
      paintTable(canvas, node, this.cache);
    } else {
      const { paints } = renderPlain({ ...input, firstLine: this.lineOf(node.from), lastLine: this.lineOf(node.to) });
      canvas.paints.push(...paints);
    }
    if (input.features.quotes) {
      node.getChildren('QuoteMark').forEach((mark) => this.quoteMark(mark));
    }
  }

  // Quotes and callouts

  private quote(node: SyntaxNode) {
    const { canvas, input } = this;
    const { doc } = canvas;
    const first = this.lineOf(node.from);
    const last = this.lineOf(node.to);
    const title = /^([ \t]*(?:>[ \t]*)+)(\[!([\w-]+)\][+-]?[ \t]*)([^\n]*)/.exec(doc.lineText(first));
    const callout = title ? calloutOf(title[3]) : undefined;
    const type = `quote:${callout?.color ?? LINE}` as const;
    for (let line = Math.max(first, input.firstLine); line <= Math.min(last, input.lastLine); line++) {
      canvas.addLine(type, line);
    }
    if (!title || !callout) {
      return;
    }
    const from = doc.lineStart(first) + title[1].length;
    canvas.add(`tint:${callout.color}`, from, doc.lineEnd(first));
    canvas.add('bold', from, doc.lineEnd(first));
    if (canvas.isLineActive(first)) {
      return;
    }
    canvas.add('hide', from, from + title[2].length);
    canvas.before('overlay', from, { text: callout.icon, css: `${ICON_CSS}color:${callout.color};` });
    if (title[4].trim().length === 0) {
      canvas.after('overlay', from, { text: callout.label, css: `color:${callout.color};font-weight:bold;` });
    }
  }

  private quoteMark(mark: SyntaxNode) {
    const { canvas } = this;
    const line = this.lineOf(mark.from);
    if (canvas.isLineActive(line)) {
      canvas.add('syntax', mark.from, mark.to);
      return;
    }
    canvas.add('hide', mark.from, mark.to);
    const before = canvas.doc.text.slice(canvas.doc.lineStart(line), mark.from);
    const nested = before.includes('>');
    canvas.before('overlay', mark.from, {
      css: `display:inline-block;width:1ch;height:1lh;vertical-align:top;${nested ? `border-left:3px solid ${LINE};box-sizing:border-box;` : ''}`,
    });
  }

  // Lists

  private listMark(mark: SyntaxNode) {
    const { canvas } = this;
    const item = mark.parent;
    const task = item?.getChild('Task');
    const marker = task?.getChild('TaskMarker');
    if (task && marker) {
      this.task(mark, marker, task);
      return;
    }
    if (item?.parent?.name === 'OrderedList') {
      canvas.add('listNumber', mark.from, mark.to);
      return;
    }
    if (canvas.isRevealed(mark)) {
      return;
    }
    let depth = -1;
    for (let n: SyntaxNode | null = item; n; n = n.parent) {
      if (n.name === 'BulletList') {
        depth++;
      }
    }
    canvas.add('hide', mark.from, mark.to);
    canvas.before('overlay', mark.from, {
      text: BULLETS[Math.max(0, depth) % BULLETS.length],
      css: `display:inline-block;width:1ch;text-align:center;color:${ACCENT};`,
    });
  }

  private task(mark: SyntaxNode, marker: SyntaxNode, task: SyntaxNode) {
    const { canvas } = this;
    const { doc } = canvas;
    const done = /x/i.test(doc.slice(marker));
    if (done) {
      const text = doc.text.slice(marker.to, task.to);
      canvas.add('done', marker.to + (text.length - text.trimStart().length), task.to);
    }
    if (canvas.isRevealed({ from: mark.from, to: marker.to })) {
      return;
    }
    canvas.add('hide', mark.from, marker.to);
    const color = done ? ACCENT : tint(MUTED, 80);
    canvas.before('overlay', mark.from, {
      text: done ? '\ueab2' : ' ',
      css:
        `display:inline-block;box-sizing:border-box;width:1.15em;height:1.15em;line-height:calc(1.15em - 2px);vertical-align:middle;position:relative;top:-.08em;` +
        `font-family:codicon;font-size:.95em;text-align:center;border-radius:3px;border:1px solid ${color};` +
        (done ? `background:${ACCENT};color:var(--vscode-editor-background);` : ''),
    });
  }

  // Rules

  private rule(span: Span, color: string) {
    const { canvas } = this;
    const line = this.lineOf(span.from);
    if (canvas.isLineActive(line)) {
      return;
    }
    canvas.add('hide', span.from, span.to);
    canvas.before('overlay', span.from, {
      css: `position:absolute;left:0;top:calc(.5lh - 1px);width:100vw;height:0;border-top:2px solid ${tint(color, 45)};`,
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

const BULLETS = ['•', '◦', '▪'];
