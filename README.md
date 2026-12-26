<p align="center">
  <img src="media/banner.png" alt="Parallax Markdown: Rich Markdown, right in the VS Code editor" width="800">
</p>

Parallax Markdown shows Markdown richly **in the editor itself**. No preview, no second pane. Your
characters stay where they are and as large as they are; the design is drawn around them.

[日本語の説明はこちら](README.ja.md)

![Editing a cell of a table that is displayed with aligned columns](media/demo.gif)

## Highlights

- **Tables look like tables**, even if the source is not formatted. Columns line up, long cells
  wrap within their column, and the file is never changed. Also with Japanese and other
  full-width text.
- **Headings** have a background and a border in a color for each level, which you can change.
- **Code blocks** sit on a panel, **quotes and callouts** have a colored bar, and emphasis, highlights,
  links, lists, check boxes, footnotes, rules and front matter each have a look of their own.
- **Badges** make the words you choose stand out, everywhere in the text.
- **Nothing is hidden and the font size never changes.** `#`, `**` and the like are just a little paler.
  Only tables put their syntax away, and show it at the cursor.

The same file without and with the extension:

![The same file as plain source and as displayed by the extension](media/before-after.png)

## Editing

It is the regular editor, so key bindings, multiple cursors, search and extensions such as Vim keep
working. Tables consist of the real text as well: click a cell and type, or move through its lines
with the arrow keys or `gj` and `gk`.

- <kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+click a check box to tick it, or a link to follow it.
- **Parallax: Toggle Rich Display** switches everything off and on again.
- **Parallax: Toggle Task** ticks the check boxes on the selected lines.

## Headings

Choose a color for each level. It is used for the border and, much paler, for the background:

```json
"parallax.headings.colors": {
  "h1": "blue",
  "h2": "#0ea5e9",
  "h6": "none"
}
```

`parallax.headings.backgrounds` and `parallax.headings.textColors` set the background and the text
separately if you prefer.

## Badges

Run **Parallax: Show Word as Badge…**, with or without a word selected, and pick a color. Or edit the
settings directly:

```json
"parallax.badges.words": {
  "TODO": "orange",
  "DONE": "green",
  "Important": "#e5484d"
},
"parallax.badges.patterns": {
  "#\\d+": "gray"
},
"parallax.badges.style": "soft"
```

Colors, here and for headings: `red` `orange` `yellow` `green` `teal` `blue` `purple` `pink` `gray`, or a
value such as `#ff8800`. Styles: `soft`, `solid`, `outline`. Code and URLs are left alone.

## Settings

| Setting | Default | |
|---|---|---|
| `parallax.enabled` | `true` | Rich display on or off |
| `parallax.languages` | Markdown and prompt files | Languages to display richly |
| `parallax.headings.colors` | a color per level | Border and background of headings, `h1` to `h6`; `none` for a plain heading |
| `parallax.headings.backgrounds` | | Backgrounds that differ from that color |
| `parallax.headings.textColors` | | Text colors that differ from the theme |
| `parallax.badges.words` | | Words to show as badges, with their colors |
| `parallax.badges.patterns` | | The same for regular expressions |
| `parallax.badges.style` | `soft` | `soft`, `solid` or `outline` |
| `parallax.badges.caseSensitive` | `true` | Whether `todo` is different from `TODO` |
| `parallax.render.*` | `true` | Switches for `headings`, `tables`, `codeBlocks`, `emphasis`, `links`, `lists`, `quotes`, `horizontalRules` and `frontMatter` |
| `parallax.tables.maxWidth` | `0` | Maximum width of tables in characters, 0 for the width of the editor |

## Good to know

VS Code has no interface for changing the layout of the editor, which sets a few limits:

- Use a monospace font. Columns cannot line up in a proportional one.
- Table rows are broken into lines by means of invisible inlay hints. The extension therefore turns on
  `editor.inlayHints.enabled` for Markdown. If you turn it off for Markdown yourself, tables with
  long cells are shown as source.
- It also turns off `editor.smoothScrolling` for Markdown, because it finds out the width of the
  editor by scrolling back and forth, which must not be visible.
- Hidden syntax in tables, such as a long URL, still takes up space when the editor breaks lines. The row
  can then have a blank line at the bottom. So can rows with several long cells.
- The cell with the cursor is displayed where its text really is, which can be a line further down.
- After making the editor narrower, it can remain scrollable to the side until its size changes again.
- Tables adapt to the width of the editor. If it changes while you are typing in the chat or a commit
  message, they follow as soon as you return to the editor.
- Diff editors show the source.

## License

[MIT](LICENSE). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for the parts by others.
