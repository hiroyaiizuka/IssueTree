# 設計

## 層

```text
src/
├─ main.ts              登録とライフサイクルだけ（ビューとコマンド open-tree・hand-branch-to-ai）
├─ tree-view.ts         木のサイドパネル（ItemView）。IssueTree の木の型だけを見る
├─ hand-branch.ts       枝のノートを読んで束を作り、クリップボードに入れる（A）。読むだけ
├─ tree-location.ts     索引のノートの一覧を持ち、metadata cache から読んで木を探す（読むだけ）
├─ strings.ts           画面の文言（英語と日本語）
└─ core/                Obsidian に依存しない処理（単体テストの主な対象）
   ├─ issue-tree.ts     IssueTree 自身の木の型（IssueTreeNode・IssueTree）と、根からの道（trailTo）
   ├─ handoff-bundle.ts 枝を AI に渡す束の Markdown（buildHandoffBundle）。A と B で共用
   ├─ locate-tree.ts    開いているノートが属する木を選ぶ（locateTree）
   └─ longform-index.ts Longform の索引の frontmatter → IssueTree の木（readLongformIndex）
```

設定は今は持たない（設定タブも無い）。要る機能が出たら、`docs/product-plan.md` で決めてから足す。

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

### 木のビューは Longform 互換を仮置きで読む（2026-11-28。オーナー確認中で、本人決定ではない）

- **やったこと**：木のビュー（`open-tree`）は、Longform の `Index.md` の `longform.scenes` を木として読む。上の「木の保存形式」の推奨（案 A）を仮に置いて実装した。オーナーの確認はまだ取れていない（`docs/product-plan.md` の未確認 1）。
- **閉じ方**：Longform を知っているのは `src/core/longform-index.ts` の `readLongformIndex`（frontmatter → `IssueTree`）だけ。ビュー（`tree-view.ts`）は `IssueTree`・`IssueTreeNode`（名前・パス・子）だけを受け取り、`longform` も `scenes` も知らない。答えが「独自の形」なら、`readLongformIndex` を同じ戻り値の関数に差し替え、`tree-location.ts` の呼び出しを付け替えればよい。
- **意味**：`scenes` の入れ子 → 段つきの列は Longform の `arraysToIndentedScenes` と同じ。段つきの列 → 木は「前にあって段が小さい最後の要素」を親とする（段が飛ぶ形も受け付ける）。枝のパスは Longform と同じく `<索引のフォルダ>/<sceneFolder>/<名前>.md`。
- **木の見つけ方**（未確認 11 の推奨「今開いているノートの木を出す」）：Vault の Markdown ノートの frontmatter から索引を集め、(1) 開いているノートが索引そのもの、または枝として載っている木、(2) `format: single` の索引なら「木として扱わない」と出す、(3) 載っていないが枝のフォルダにある `type: issue-tree` のノートなら、その木を強調なしで出す（ほかのノートは「木に入っていない」とする。Vault の根に索引があっても、根のノートがみな木に見えないように）、の順に決める。複数の木が当てはまるときは索引のパスの順で最初のもの。
- **読むだけ**：ビューはファイルを書かない。索引のノート（frontmatter に `longform:` を持つノート）の一覧を持ち、metadata cache の `changed` が索引のノートに来たときと、開いているノートの frontmatter が変わったとき、Vault の `create`・`rename`・`delete` のときに読み直す。全ノートを読み直すのは、パネルを開いたときと、フォルダごとの改名・削除のときだけ。中身が同じなら描き直さない。
- **崩れる条件**：オーナーの答えが案 A 以外のとき（上のとおり差し替える）。索引のノートがとても多く、ノートを切り替えるたびに全部の索引を読むのが重くなったとき（そのときは読んだ木を持ち回る）。

### 渡す束は A と B で 1 つの純粋な関数から作る（2026-11-28。product-plan の「渡す束の形」に従う）

- **置き場**：束は `src/core/handoff-bundle.ts` の `buildHandoffBundle({ tree, branchPath, noteBody, destination })` だけが作る。`tree` は `IssueTree`、`branchPath` は枝のノートのパス、`noteBody` は frontmatter を除いた本文、`destination` は AI が新しいノートを書くフォルダ（`folder`。Vault の根は `''`）と触らせない索引のパス（`indexPath`）。枝が木に載っていなければ `null` を返す。木の型だけを見て、`longform` や `scenes` は見ない。置き場と索引は木の持ち方で変わりうるので、関数の中では決めず、木の持ち方を知る呼び出し側（今は `src/hand-branch.ts` が `IssueTree.branchFolder`・`indexPath` から）が渡す。束の文面も「置き場」「索引」の語だけを使い、保存形式に固有の語を出さない。
- **A と B の共用**：A（`hand-branch-to-ai`）は `src/hand-branch.ts` の `readHandoffBundle(app, file, tree)` で本文を読み（開いている編集画面があればその中身を使い、保存の前に打った分も入れる。frontmatter は Obsidian の `getFrontMatterInfo` で除く）、束をクリップボードに入れる。コマンドを出すかは `src/tree-location.ts` の `treeListingBranch(app, file)` で決める。開いているノートを枝として載せている木があるときだけ出す（`src/core/locate-tree.ts` の `locateBranch`。ある木の索引が別の木の枝でもあるときは、枝として載せている木を選ぶ）。B（`claude -p` の起動）も同じ `readHandoffBundle` で束を作り、標準入力に渡す。B 用に「返す形」を変えたくなったら、引数を足して `buildHandoffBundle` の中で分ける（別の関数を作らない）。
- **意味**：全体像の番号は木のビューと同じ付け方（木の深さで `1`、`2.1` …。`scenes` の段が飛んでいても木の深さで数える）。「← いまここ」と兄弟は、同じ名前の枝が 2 つあれば木の並び順で最初の方を指す（`trailTo` と同じ）。置き場は `IssueTree.branchFolder`（Vault の根なら `/`）、索引の場所は `IssueTree.indexPath` で埋める。「返す形」は AI に索引を触らせず、ノートだけを書かせる。
- **崩れる条件**：本文に `## 返す形` のような同じ見出しがあると、AI が束の区切りを取り違えうる（今は本文をそのまま入れる。product-plan の形のまま）。困ったら本文を区切りで囲む形を product-plan で決める。
