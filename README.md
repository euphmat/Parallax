<p align="center">
  <img src="media/banner.png" alt="Parallax Markdown: Rich Markdown, right in the VS Code editor" width="800">
</p>

Parallax Markdown shows Markdown richly **in the editor itself**. No preview, no second pane: you
read the finished text, and the source comes back wherever you put the cursor.

[日本語の説明はこちら](README.ja.md)

![Editing a cell of a table that is displayed with aligned columns](media/demo.gif)

## Highlights

- **Tables look like tables**, even if the source is not formatted. Columns line up, long cells
  wrap within their column, and the file is never changed. Also with Japanese and other
  full-width text.
- **Code blocks** sit on a panel with the name of the language.
- **Headings, emphasis, highlights, links, lists, check boxes, quotes, callouts, footnotes,
  rules and front matter** are displayed without their syntax.
- **Badges** make the words you choose stand out, everywhere in the text.

The file above without and with the extension:

![The same file as plain source and as displayed by the extension](media/before-after.png)

## Editing

It is the regular editor, so key bindings, multiple cursors, search and extensions such as Vim keep
working. Move the cursor to something to see its source. In a table you can click a cell and type;
the row stays in place while you do.

- <kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+click a check box to tick it, or a link to follow it.
- **Parallax: Toggle Rich Display** switches everything off and on again.
- **Parallax: Toggle Task** ticks the check boxes on the selected lines.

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

Colors: `red` `orange` `yellow` `green` `teal` `blue` `purple` `pink` `gray`, or a value such as
`#ff8800`. Styles: `soft`, `solid`, `outline`. Code and URLs are left alone.

## Settings

| Setting | Default | |
|---|---|---|
| `parallax.enabled` | `true` | Rich display on or off |
| `parallax.reveal` | `element` | Show the source of the `element` at the cursor, or of the whole `line` |
| `parallax.languages` | Markdown and prompt files | Languages to display richly |
| `parallax.badges.words` | | Words to show as badges, with their colors |
| `parallax.badges.patterns` | | The same for regular expressions |
| `parallax.badges.style` | `soft` | `soft`, `solid` or `outline` |
| `parallax.badges.caseSensitive` | `true` | Whether `todo` is different from `TODO` |
| `parallax.render.*` | `true` | Switches for `headings`, `tables`, `codeBlocks`, `emphasis`, `links`, `lists`, `quotes`, `horizontalRules` and `frontMatter` |
| `parallax.tables.maxWidth` | `0` | Maximum width of tables in characters, 0 for the width of the editor |

## Good to know

VS Code has no interface for changing the layout of the editor, which sets a few limits:

- Hidden syntax still counts when the editor wraps lines. A paragraph with a long URL can
  therefore break earlier than it seems necessary.
- Use a monospace font. Columns cannot line up in a proportional one.
- Table rows grow by means of inlay hints. If `editor.inlayHints.enabled` is `off` or
  `offUnlessPressed`, long cells end in `…` until you put the cursor there.
- If your settings contain `editor.tokenColorCustomizations` with `textMateRules`, they replace the
  line heights for headings and tables that the extension comes with. Everything still works, only
  more tightly spaced.
- After making the editor narrower, it can remain scrollable to the side until its size changes again.
- Tables adapt to the width of the editor. If it changes while you are typing in the chat or a commit
  message, they follow as soon as you return to the editor.
- Diff editors show the source.

## License

[MIT](LICENSE). See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for the parts by others.
