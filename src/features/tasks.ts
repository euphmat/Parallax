import * as vscode from 'vscode';

export const TOGGLE_TASK = 'parallax.toggleTask';

const TASK = /^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\])/;
const ITEM = /^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+)(?!\[[ xX]\])/;

/** Ticks or clears check boxes, either on a given line or on all selected ones. */
export async function toggleTask(line?: unknown) {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    return;
  }
  const lines = new Set<number>();
  if (typeof line === 'number') {
    lines.add(line);
  } else {
    for (const { start, end } of editor.selections) {
      for (let l = start.line; l <= end.line; l++) {
        lines.add(l);
      }
    }
  }
  await editor.edit((edit) => {
    for (const l of lines) {
      if (l >= editor.document.lineCount) {
        continue;
      }
      const { text } = editor.document.lineAt(l);
      const task = TASK.exec(text);
      if (task) {
        const at = task[1].length;
        edit.replace(new vscode.Range(l, at, l, at + 1), task[2] === ' ' ? 'x' : ' ');
      } else if (typeof line !== 'number') {
        const item = ITEM.exec(text);
        if (item) {
          edit.insert(new vscode.Position(l, item[1].length), '[ ] ');
        }
      }
    }
  });
}
