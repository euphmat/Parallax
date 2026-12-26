<p align="center">
  <img src="media/banner.png" alt="Parallax Markdown" width="800">
</p>

Parallax Markdown は、**エディタの画面そのもの**で Markdown をリッチに表示する VS Code 拡張機能です。
プレビューも別ペインも使いません。文字の位置や大きさはそのままに、背景や罫線で見やすくします。

[English](README.md)

![同じファイルの、拡張機能なし（上）とあり（下）の表示](media/before-after.ja.png)

## 特長

- **整形していない表も、表に見えます。** 列がそろい、長いセルは列の中で折り返します。ファイルの中身は変更しません。
  日本語などの全角文字が混ざっていてもずれません。
- **見出し**は、階層ごとに色の違う背景とボーダーで表します。色は変更できます。
- **コードブロック**はパネルの上に、**引用とコールアウト**は色つきの線とともに表示します。太字・ハイライト・リンク・箇条書き・
  チェックボックス・脚注・水平線・フロントマターも、それぞれ見分けやすくします。
- **バッジ**で、指定した単語を本文のどこにあっても目立たせます。
- **記号は隠さず、フォントサイズも変えません。** `#` や `**` は少し薄く表示するだけです。
  表だけは記号を隠して表示し、カーソルを置いたところで元の記法に戻ります。

## 編集

中身は通常のエディタなので、キー操作、マルチカーソル、検索、Vim などの拡張機能がそのまま使えます。
表も本物の文字を並べたものです。セルをクリックしてそのまま入力でき、折り返した行の間も矢印キーや `gj`・`gk` で移動できます。

![表のセルを編集している様子](media/demo.gif)

- チェックボックスは <kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+クリックで切り替え、リンクは同じ操作で開きます。
- コマンド **Parallax: リッチ表示の切り替え**（英語表示では Toggle Rich Display）で、すべての表示をオン・オフできます。
- コマンド **Parallax: タスクの完了を切り替え**（Toggle Task）で、選択した行のチェックボックスを切り替えます。

## 見出し

階層ごとに色を選べます。指定した色がボーダーになり、それを薄くした色が背景になります。

```json
"parallax.headings.colors": {
  "h1": "blue",
  "h2": "#0ea5e9",
  "h6": "none"
}
```

背景だけ、文字だけを別の色にしたいときは、`parallax.headings.backgrounds` と `parallax.headings.textColors` で指定します。

## バッジ

コマンド **Parallax: 単語をバッジ表示…**（Show Word as Badge…）を実行して、単語と色を選びます。設定に直接書くこともできます。

```json
"parallax.badges.words": {
  "TODO": "orange",
  "完了": "green",
  "要確認": "#e5484d"
},
"parallax.badges.patterns": {
  "#\\d+": "gray"
},
"parallax.badges.style": "soft"
```

色は（見出しも同じく）`red` `orange` `yellow` `green` `teal` `blue` `purple` `pink` `gray` か、`#ff8800` のような値で指定します。
見た目は `soft`（淡い背景）、`solid`（塗りつぶし）、`outline`（枠線）の3種類です。コードと URL の中は対象外です。

## 設定

| 設定 | 初期値 | 説明 |
|---|---|---|
| `parallax.enabled` | `true` | リッチ表示のオン・オフ |
| `parallax.languages` | Markdown とプロンプトファイル | 対象の言語 |
| `parallax.headings.colors` | 階層ごとの色 | 見出し（`h1`〜`h6`）のボーダーと背景の色。`none` で装飾なし |
| `parallax.headings.backgrounds` | | 見出しの背景を別の色にするとき |
| `parallax.headings.textColors` | | 見出しの文字をテーマと別の色にするとき |
| `parallax.badges.words` | | バッジ表示する単語と色 |
| `parallax.badges.patterns` | | バッジ表示する正規表現と色 |
| `parallax.badges.style` | `soft` | `soft`、`solid`、`outline` |
| `parallax.badges.caseSensitive` | `true` | 大文字と小文字を区別するか |
| `parallax.render.*` | `true` | `headings` `tables` `codeBlocks` `emphasis` `links` `lists` `quotes` `horizontalRules` `frontMatter` を個別にオン・オフ |
| `parallax.tables.maxWidth` | `0` | 表の最大幅（文字数）。0 はエディタの幅 |

## 知っておいてほしいこと

VS Code にはエディタの組版を変える仕組みがないため、次の制限があります。

- 等幅フォントを使ってください。プロポーショナルフォントでは列がそろいません。
- 表の行は、見えないインレイヒントを使って折り返しています。そのため、Markdown に限って `editor.inlayHints.enabled` をオンにします。
  Markdown 向けの設定で自分でオフにすると、長いセルのある表は元のテキストのまま表示します。
- エディタの幅を調べるために、目に見えない一瞬だけスクロールします。それが見えてしまわないように、Markdown に限って
  `editor.smoothScrolling` をオフにします。
- 表の中で隠した記号（長い URL など）も、行の折り返しでは文字数に数えられます。そのため、行の下に空きができることがあります。
  長いセルが1行に2つ以上あるときも同じです。
- カーソルのあるセルは、文字が実際にある行に表示します。ほかのセルより下の行から始まることがあります。
- エディタの幅を狭めた直後は、次に大きさが変わるまで横スクロールできる状態が残ることがあります。
- 表の幅はエディタの幅に合わせて変わります。チャットやコミットメッセージの入力中に幅が変わったときは、エディタに戻った時点で追従します。
- 差分画面では元のテキストを表示します。

## ライセンス

[MIT](LICENSE)。ほかの作者による部分は [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) を参照してください。
