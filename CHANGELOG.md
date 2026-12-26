# Changelog

## 0.2.0

- The font size is the same everywhere, including headings
- Headings have a background and a border instead, with a color per level: `parallax.headings.colors`,
  `parallax.headings.backgrounds` and `parallax.headings.textColors`
- Syntax such as `#` and `**` is no longer hidden, except in tables. The setting `parallax.reveal` is gone
- Tables have been rebuilt from the real text of the document. The cursor can move through every line of a
  cell, also with the Vim extension, and is always displayed next to the right character
- Text in tables no longer jumps while typing, and columns stay where they are
- Tables follow when the editor becomes wider, even if there is nothing but tables on the screen

## 0.1.0

First release.

- Tables with aligned columns, whatever the source looks like
- Code blocks, headings, emphasis, links, lists, check boxes, quotes, callouts, footnotes, rules and front matter
- Badges for words and regular expressions of your choice
