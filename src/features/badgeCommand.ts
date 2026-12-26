import * as vscode from 'vscode';
import { SECTION } from '../config';
import { NAMED_COLORS } from '../markdown/badges';

/** Lets the user pick a color for a word and stores it in the settings. */
export async function addBadge() {
  const editor = vscode.window.activeTextEditor;
  const selected = editor?.document.getText(editor.selection).trim() ?? '';
  const word =
    selected && !selected.includes('\n')
      ? selected
      : (
          await vscode.window.showInputBox({
            title: vscode.l10n.t('Show a word as a badge'),
            prompt: vscode.l10n.t('Word to highlight'),
            placeHolder: 'TODO',
          })
        )?.trim();
  if (!word) {
    return;
  }

  const config = vscode.workspace.getConfiguration(SECTION);
  const words = { ...config.inspect<Record<string, string>>('badges.words')?.globalValue };
  const custom = vscode.l10n.t('Custom color…');
  const remove = vscode.l10n.t('Remove this badge');
  const items: vscode.QuickPickItem[] = Object.entries(NAMED_COLORS)
    .filter(([name]) => name !== 'grey')
    .map(([name, color]) => ({ label: name, iconPath: swatch(color), description: words[word] === name ? '✓' : undefined }));
  items.push({ label: '', kind: vscode.QuickPickItemKind.Separator }, { label: custom });
  if (word in words) {
    items.push({ label: remove });
  }
  const picked = await vscode.window.showQuickPick(items, { title: vscode.l10n.t('Badge color for "{0}"', word) });
  if (!picked) {
    return;
  }

  if (picked.label === remove) {
    delete words[word];
  } else if (picked.label === custom) {
    const color = await vscode.window.showInputBox({
      title: vscode.l10n.t('Badge color for "{0}"', word),
      placeHolder: '#ff8800',
      validateInput: (value) =>
        /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(value.trim()) ? undefined : vscode.l10n.t('Enter a color such as #ff8800'),
    });
    if (!color) {
      return;
    }
    words[word] = color.trim();
  } else {
    words[word] = picked.label;
  }
  await config.update('badges.words', words, vscode.ConfigurationTarget.Global);
}

function swatch(color: string): vscode.Uri {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><rect x="1" y="4" width="14" height="8" rx="3" fill="${color}"/></svg>`;
  return vscode.Uri.parse(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`);
}
