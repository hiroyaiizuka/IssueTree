# IssueTree

Grow an issue tree of questions as Markdown notes, keep the whole tree in view, and hand any branch to an AI for deeper research.

問いを木（イシューツリー）で持ち、枝を 1 本ずつ Markdown ノートとして育てるためのプラグインです。枝が増えて長くなっても木の全体と今いる枝が見え、枝を AI に渡して深掘りした結果を子の枝として足していけます。

> 開発中（0.1.0 の前）です。入っているのは木のビューだけです。

## 使い方

- 木は [Longform](https://github.com/kevboh/longform) の索引のノート（frontmatter に `longform.format: scenes` を持つノート。例：`Index.md`）の `scenes` から読みます。
- コマンド「木を開く」（Open tree）で、今開いているノートが属する木をサイドパネルに出します。今の枝が強調され、パネルの上に根からその枝までの道が出ます。枝をクリックするとそのノートが開きます。
- 木のビューはファイルを書き換えません。索引が外から変わると、パネルもそれに合わせて変わります。

## 開発

```sh
npm install
npm run dev        # 監視ビルド（.env の OBSIDIAN_PLUGIN_DIR があればそこへ書き出す）
npm run check      # lint → typecheck → 単体テスト → build → Obsidian 審査の再現
npm run test:e2e   # 実機 E2E（Linux x64。画面が無いときは xvfb-run -a を付ける）
```

開発の約束と手順は `AGENTS.md` と `docs/` にあります。

## ライセンス

MIT
