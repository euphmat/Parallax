<p align="center">
  <img src="media/banner.png" alt="Parallax Markdown" width="800">
</p>

Parallax Markdown は、**エディタの画面そのもの**で Markdown をリッチに表示する VS Code 拡張機能です。
プレビューも別ペインも使いません。普段は仕上がった見た目で読み、カーソルを置いたところだけ元の記法に戻ります。

[English](README.md)

![同じファイルの、拡張機能なし（上）とあり（下）の表示](media/before-after.ja.png)

## 特長

- **整形していない表も、表に見えます。** 列がそろい、長いセルは列の中で折り返します。ファイルの中身は変更しません。
  日本語などの全角文字が混ざっていてもずれません。
- **コードブロック**は、言語名つきのパネルで表示します。
- **見出し・太字・ハイライト・リンク・箇条書き・チェックボックス・引用・コールアウト・脚注・水平線・フロントマター**は、
  記号を隠して表示します。
- **バッジ**で、指定した単語を本文のどこにあっても目立たせます。

## 編集

中身は通常のエディタなので、キー操作、マルチカーソル、検索、Vim などの拡張機能がそのまま使えます。
カーソルを合わせると、その部分の記法が表示されます。表はセルをクリックしてそのまま入力でき、編集中も行の位置は動きません。

![表のセルを編集している様子](media/demo.gif)

- チェックボックスは <kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+クリックで切り替え、リンクは同じ操作で開きます。
- コマンド **Parallax: リッチ表示の切り替え**（英語表示では Toggle Rich Display）で、すべての表示をオン・オフできます。
- コマンド **Parallax: タスクの完了を切り替え**（Toggle Task）で、選択した行のチェックボックスを切り替えます。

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

色は `red` `orange` `yellow` `green` `teal` `blue` `purple` `pink` `gray` か、`#ff8800` のような値で指定します。
見た目は `soft`（淡い背景）、`solid`（塗りつぶし）、`outline`（枠線）の3種類です。コードと URL の中は対象外です。

## 設定

| 設定 | 初期値 | 説明 |
|---|---|---|
| `parallax.enabled` | `true` | リッチ表示のオン・オフ |
| `parallax.reveal` | `element` | カーソル位置で元の記法に戻す範囲。`element`（要素だけ）か `line`（行全体） |
| `parallax.languages` | Markdown とプロンプトファイル | 対象の言語 |
| `parallax.badges.words` | | バッジ表示する単語と色 |
| `parallax.badges.patterns` | | バッジ表示する正規表現と色 |
| `parallax.badges.style` | `soft` | `soft`、`solid`、`outline` |
| `parallax.badges.caseSensitive` | `true` | 大文字と小文字を区別するか |
| `parallax.render.*` | `true` | `headings` `tables` `codeBlocks` `emphasis` `links` `lists` `quotes` `horizontalRules` `frontMatter` を個別にオン・オフ |
| `parallax.tables.maxWidth` | `0` | 表の最大幅（文字数）。0 はエディタの幅 |

## 知っておいてほしいこと

VS Code にはエディタの組版を変える仕組みがないため、次の制限があります。

- 隠した記号も、行の折り返しでは文字数に数えられます。長い URL を含む段落は、見た目より早く折り返すことがあります。
- 等幅フォントを使ってください。プロポーショナルフォントでは列がそろいません。
- 表の行の高さは、インレイヒントを使って広げています。`editor.inlayHints.enabled` が `off` か `offUnlessPressed` のときは、
  長いセルの末尾が `…` になります（カーソルを置くと全文が見えます）。
- 設定の `editor.tokenColorCustomizations` に自分の `textMateRules` があると、この拡張機能が持つ見出しと表の行の高さが使われません。
  表示はできますが、行間が詰まります。
- エディタの幅を狭めた直後は、次に大きさが変わるまで横スクロールできる状態が残ることがあります。
- 表の幅はエディタの幅に合わせて変わります。チャットやコミットメッセージの入力中に幅が変わったときは、エディタに戻った時点で追従します。
- 差分画面では元のテキストを表示します。

## ライセンス

[MIT](LICENSE)。ほかの作者による部分は [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) を参照してください。
