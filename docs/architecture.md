# 設計

## 層

```text
src/
├─ main.ts        登録とライフサイクルだけ
├─ settings.ts    設定（宣言型）
└─ core/          Obsidian に依存しない処理（単体テストの主な対象）
```

## 設計判断の記録

<!-- 日付・決めたこと・理由・崩れる条件。本人の決定は「（YYYY-MM-DD の本人決定）」と書く。推奨のままのものは「推奨（未決）」と書き、本人が決めたら直す。 -->

### Markdown ノートを正本にする（2026-11-28 の本人決定）

- **決めたこと**：枝も木の構造も Markdown ノートに持つ。独自の DB や隠しファイルに正本を置かない。
- **経緯**：開発マスター経由で、オーナーが「Markdown ノートを正本にする」と答えた。

### 木の保存形式：Longform 互換（2026-11-28 の推奨。オーナーの判断待ちで、決まるまで書き込む実装を main に入れない）

- **推奨（未決）**：木の正本は Longform の `Index.md` の `longform.scenes`（入れ子のリスト）。枝は `sceneFolder`（索引のノートのフォルダからの相対パス。オーナーの木では同じフォルダ）にある Markdown ノートで、frontmatter はオーナーが今使っている 5 つのキー（`type`・`status`・`canonical`・`normative`・`updated`）のまま。IssueTree 専用のキーは足さない。
- **置き場**：`scenes` の入れ子の配列 ⇄ 段つきの列（`{ title, indent }`）の変換、木の組み立て、`scenes` への枝の差し込み（段が飛ぶ形でも既にある要素の親を変えない。親は「前にある、段がより小さい最後の要素」）は、`src/core/` の純粋な関数に閉じる。Obsidian の API（`processFrontMatter`・ファイルの監視）を触るのは `src/` の薄い層だけ。
- **書き戻しの約束**：書く直前に読み直し、`scenes` だけを差し替える。`longform:` のほかのキーと frontmatter のほかのキーは、値も順序も変えない（YAML のコメントや引用符の形は `processFrontMatter` が書き直すことがある。Longform も同じ関数で書くので、今より崩れることはない）。ノートを先に作ってから `scenes` に足す。索引に書くのは IssueTree だけで、AI にはノートだけを書かせる。`longform:` の中に IssueTree のキーを置かない（Longform が書き戻すと消える）。
- **索引の見つけ方**：ファイル名ではなく、frontmatter に `longform.format: scenes` を持つノートを索引とする。
- **理由**：オーナーの今の木がそのまま動き、Longform と同じノートを両方で開ける。新しい保存形式を決めずに済む。
- **崩れる条件**：Longform が `scenes` の形や `longform:` の書き方を変えたとき。Longform を使わない利用者が主になり、Index を持ちたくないとき（その場合は `docs/product-plan.md` の案 B を見直す）。
- 調べた事実と根拠は `docs/product-plan.md` の「Longform の調査」。
