import type { MarkdownDocument } from './parser';

/** The line of the heading that a link such as `#some-heading` or `#Some heading` leads to. */
export function headingLine(doc: MarkdownDocument, fragment: string): number | undefined {
  const wanted = slug(fragment);
  const seen = new Map<string, number>();
  let result: number | undefined;
  doc.tree.iterate({
    enter(node) {
      if (result === undefined && /Heading\d$/.test(node.name)) {
        const line = doc.lineAt(node.from);
        const name = slug(doc.lineText(line));
        const count = seen.get(name) ?? 0;
        seen.set(name, count + 1);
        if (wanted === (count === 0 ? name : `${name}-${count}`)) {
          result = line;
        }
      }
      return node.name === 'Document';
    },
  });
  return result;
}

/** GitHub's rule for heading anchors. */
function slug(heading: string): string {
  return heading
    .replace(/^\s*#+\s*|\s*#*\s*$/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '')
    .replace(/ /g, '-');
}
