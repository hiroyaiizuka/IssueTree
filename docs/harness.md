# ハーネスと検証手順

## テストの層

| 層 | コマンド | どこで回るか | 何を見るか |
| --- | --- | --- | --- |
| 整形 | （自動） | Claude の編集後フック、pre-commit | `eslint --fix`（`@stylistic` の整形ルール） |
| lint | `npm run lint` | pre-commit（ステージ分）、CI | Obsidian 推奨ルール＋整形 |
| 型 | `npm run typecheck` | CI | `src/` と `e2e/` |
| 単体 | `npm test` | CI | vitest。`obsidian` は `tests/obsidian-stub.ts` に差し替え |
| 審査の再現 | `npm run review:obsidian` | CI、リリース前 | Obsidian の自動審査（manifest・LICENSE・依存・CSS） |
| 実機 E2E | `npm run test:e2e` | CI（e2e ジョブ）、クラウドのセッション | 本物の Obsidian 1.13.7 で起動・コマンド・木のビュー |

`npm run check` は上から「審査の再現」までを順に回す。

## 実機 E2E

手順は `.claude/skills/obsidian-e2e-tester/SKILL.md`。Linux x64 だけで動く（Mac では CI かクラウドで回す）。

### E2E ケース一覧

| spec | 確かめること |
| --- | --- |
| `smoke.spec.ts` | 読み込まれる・コマンドが登録される |
| `tree-view.spec.ts` | 受入条件「木のビュー」（今の仮置きの実装の分。親リンクへの差し替えで `docs/requirements.md` の 4.1 に合わせて書き直す）の 5 項目（並び・強調とパンくず・クリックで開く・外からの変更に追いつく・読むだけ）と、`format: single` や木の外のノートを木として出さないこと、木のフォルダにあって木に入っていないノートで木を強調なしで出すこと。フィクスチャは `e2e/fixtures/vault/読書会の集客/` |
| `hand-branch.spec.ts` | 受入条件「この枝を AI に渡す（A）」（#6 までの形。返す形を提案ノートに変える課題で `docs/requirements.md` の 4.6 に合わせて書き直す）：2 段目の枝で束の全文がクリップボードに入る（全体像の番号と「← いまここ」・祖先・兄弟・本文・返す形の置き場）、根の直下の枝でも入る、索引と木の外のノートではコマンドが出ない、打ってもノートの更新時刻と中身が変わらない。クリップボードは Electron の `clipboard` で読む |

## 手で試すとき

1. `test-vault/` を Obsidian で開く（git 管理外。本番の Vault は使わない）。
2. `.env` に `OBSIDIAN_PLUGIN_DIR=<test-vault>/.obsidian/plugins/<plugin-id>` を書く。
3. `npm run dev` を回したまま編集する。保存のたびに 3 ファイルがそこへ書き出される。

## リリース手順

1. `npm version patch`（`manifest.json` と `versions.json` も上がる）。`docs/product-plan.md` のマイルストーンで次の版が minor なら `npm version minor`。最初のリリース（`0.1.0`）だけは打たずに、今の版のまま 2 へ進む。
2. main に入ったら、`manifest.json` の version と同じタグ（`v` なし）を push する。
3. `.github/workflows/release.yml` が `npm run check` を通してから、attestation 付きで GitHub Release を作る。
4. 初回だけ、コミュニティプラグインへの提出は本人が行う。

Obsidian の審査は、ここで再現できない部分（マルウェアと依存の走査）もある。手元で通っても審査に通るとは限らないが、手元で落ちるものは必ず落ちる。
