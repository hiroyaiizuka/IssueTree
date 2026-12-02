# IssueTree 開発ハーネス

<!-- 新しいプラグインを作ったら、題名と「このプラグインで絶対に守ること」を書き換える。ほかは共通。 -->

AGENTS.md は地図。詳しい手順は docs/ に、過去の経緯は開発メモリに置き、ここは 100 行以内に保つ。

## 正本の置き場

- 何を作るか・受入条件：`docs/requirements.md`（地図は `docs/product-plan.md`、決めた経緯は `docs/decisions/`）
- 設計判断：`docs/architecture.md`
- 検証の手順と E2E ケース：`docs/harness.md`
- チケットと PR の進め方：`docs/linear-workflow.md`
- README は利用者向けだけにする。

## 進め方

- 英語で考え、日本語で報告する。分からないことは聞く。選択肢には⭐（1〜5）と理由を付ける。
- 入口は pstack の `/pstack:poteto-mode`。作業に合う playbook を選ばせる。
- 実装の前に受入条件を確かめる。直すときは再現ケースを先に作る。
- 足したテストは、修正を戻すと落ちることを確かめる。戻しても通るテストは回帰テストではない。
- 対症療法で出荷しない。回避策を入れるなら、成り立つ前提と崩れる条件を PR 本文に書く。
- 1 チケット＝1 ブランチ（worktree）＝1 エージェント。1 セッションで複数のチケットを渡り歩かない。
- 本人の判断が要るときは、問い・選択肢・推奨と理由を PR 本文の「本人の判断（未決）」節に書き、推奨で進める。後から直せないもの（保存形式・設定キー・plugin ID・コマンド ID）は実装せずに止めて聞く。

## 完了の条件（全部通るまで完了と言わない）

1. `npm run check`（lint → typecheck → 単体テスト → build → `review:obsidian`）。lint の無効化や広い抑制で逃げない。
2. 実機 E2E：`obsidian-e2e-tester` スキル（`npm run test:e2e`）。Mac では動かないので、クラウドのセッションか CI の結果で確かめる。モックの成功を実機の成功と呼ばない。
3. PR を作る前に `/code-review high origin/main...HEAD`。範囲を省いた素の `/code-review` は打たない（push 済みのブランチでは対象が空のまま 0 件で通る）。指摘は同じブランチで直し、直したら 1 からやり直す。
4. PR 本文は `visual-pr` スキルで書く。

## コードの約束

- `src/main.ts` は登録とライフサイクルだけ。機能は `src/` の下のモジュールに分ける。Obsidian に依存しない処理は `src/core/` に置く。
- runtime はブラウザ互換。Node/Electron を使うなら `isDesktopOnly` を決めて manifest に書く。
- 片付けは `this.register*` に任せ、再読み込みでリスナーやタイマーを漏らさない。
- 設定は宣言型（`getSettingDefinitions()`、Obsidian 1.13 以降）で書く。
- ネットワーク通信・クラウド依存・Vault の外への書き込みは、利用者に見える理由と明示の opt-in があるときだけ。
- 依存を足す前に、必要性とバンドルの増え方を PR に書く。足したら `npm run review:obsidian` で審査に引っかからないか見る。
- 整形は eslint（`@stylistic`）が持つ。編集のたびに Claude のフックが、コミットのたびに pre-commit が `eslint --fix` をかける。

## 触らないもの

- `manifest.json` の `id`、リリース済みのコマンド ID、保存形式は変えない。
- 本番の Vault（会社の Vault を含む）をテストに使わない。手で試すのは `test-vault/`（git 管理外）だけ。
- `main.js`、`node_modules/`、`e2e-results/`、`artifacts/`、`memory/` をコミットしない。
- タグ打ち・リリース・main への直接 push は本人の指示があるときだけ。

## 開発メモリ

- セッション開始時に `bm tool read-note corrections/lessons --project issue-tree-memory` を読む（ファイルは開きに行かない。`memory/` は git 管理外で worktree には無い）。
- 終わったら `memory-manager` スキルで残す。ミスはその場で `corrections/inbox` に足す。

## このプラグインで絶対に守ること

- 核は「当たりを回すアウトライナー」（本人決定 2026-11-29）。枝ごとに当たりを置き、確かめ、答え合わせして直す、を回し続けるための機能を先に作る。木を作るだけで終わる機能を、回す仕組みより先に足さない。
- オーナーの Vault のステータス契約のキー（`status`・`canonical`・`normative`・`type`・`owner`・`visibility`・`effective_from`・`last_reviewed`・`next_review`・`approved_by`・`tags`）を IssueTree の意味で使わない。`type` だけは、IssueTree の印として `issue-tree`・`issue-tree-proposal` の値を読む（ほかの値のノートは読まない）。既にあるノートでは、どの契約のキーも書き換えない。例外の推奨（新しく作るノートの `type` と契約の既定値、取り込みで `type` の無いノートに足す `type: issue-tree`）は本人の確認待ち（`docs/requirements.md` の未確認 20・25・33）で、決まるまで書く実装を main に入れない。枝の状態のキーは推奨 `verdict`（本人の確認待ち。`docs/architecture.md` の「当たりのキー」）。
- AI に既にあるノートを書かせない。AI は新しいノートを書くだけで、木と枝の中身に入れるのは、人が確かめて採用したときだけ。AI の出す物の形（推奨は提案ノート。`docs/architecture.md` の「提案ノート」）は本人の確認待ち（`docs/requirements.md` の未確認 25）。

- Markdown ノートが唯一の正本（本人決定）。木の構造も Markdown の中に持ち、独自の DB や隠しファイルに正本を置かない。
- Longform 互換は持たない（本人決定）。木の持ち方は `docs/architecture.md` の「木の持ち方」が正本（親リンク方式。キーは `parent`・`order`・`root`。2026-11-28 の本人決定、開発マスター経由）。本人の確認待ちのキー（`focus`・当たりのキー・提案ノートの形・新しいノートに書く契約の既定値）は、決まるまで読む・書く実装を main に入れない。
- 利用者の既存のノートを壊さない。書き戻しの約束（触るキーだけを変え、知らないキーと順序と本文を残す）は `docs/architecture.md` が正本。Longform の索引（`Index.md`）には、取り込みのときも書かない。
- 閲覧・表示だけの操作で、ファイルを書き換えない。
- 枝ノートの frontmatter のキー・設定キー・コマンド ID を勝手に増やさない。増やすときは `docs/requirements.md` で決め、本人に確かめてから。
- ネットワーク通信・API キー・費用：MVP はプラグイン自身は通信せず、API キーも持たない。手元の `claude` を起動する機能は、起動のたびに何を渡しどこに書くかを見せて押してもらう（明示の opt-in）。B の `claude` には Web の読み取り（WebSearch・WebFetch）を許す（本人決定 2026-11-28。Vault の中身が外に出うる危険は本人が受け入れた）。許すのは読み取りだけで、`mcp__*`・`Bash` は禁じる。LLM の API を直接呼ぶ機能は、設定で opt-in、鍵は設定に置きログやノートに書かない、費用の目安を見せる。細かい仕様は `docs/architecture.md` の「Claude Code に頼む（B）の仕様」。
- `isDesktopOnly` は `false`。Node を使う機能（`child_process` など）は `Platform.isDesktopApp` の分岐の中だけで登録し、`require` もその中で呼ぶ。モバイルでは隠す。
- オーナーの Obsidian（CLI のソケット `~/.obsidian-cli.sock`・画面・Vault・設定）に触れない。手元で実機を起動するのは専用 HOME と専用 user-data-dir だけで、既定では手元で起動せず CI で確かめる（`e2e/obsidian/launch-plan.ts` が拒否する）。
