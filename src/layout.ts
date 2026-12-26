/** Result of the command `vscode.getEditorLayout`. */
export interface EditorLayout {
  /** 0: the groups are next to each other, 1: on top of each other */
  readonly orientation?: number;
  readonly groups: readonly EditorGroup[];
}

interface EditorGroup {
  /** Width or height, depending on the direction, or undefined. */
  readonly size?: number;
  readonly groups?: readonly EditorGroup[];
}

/** Width of each editor group in pixels, by view column. The direction alternates with every level. */
export function groupWidths(layout: EditorLayout): (number | undefined)[] {
  const result: (number | undefined)[] = [];
  const visit = (groups: readonly EditorGroup[], horizontal: boolean, width: number | undefined) => {
    for (const { size, groups: children } of groups) {
      const own = horizontal ? size : width;
      if (children && children.length > 0) {
        visit(children, !horizontal, own);
      } else {
        result.push(own);
      }
    }
  };
  // A single group reports its height.
  visit(layout.groups, layout.orientation !== 1 && layout.groups.length > 1, undefined);
  return result;
}
