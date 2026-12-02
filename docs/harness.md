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

### オーナーの Obsidian に触れない

- **専用 HOME は常に使う。切る選択肢は無い。** fixture の `home` はテストごとの `testInfo.outputPath("home")`。`e2e/obsidian/launch-plan.ts` の `planLaunch` が `HOME`・`USERPROFILE`・`XDG_CONFIG_HOME`・`XDG_DATA_HOME`・`XDG_STATE_HOME`・`XDG_CACHE_HOME`・`APPDATA`・`LOCALAPPDATA` をその下に向け、`--user-data-dir` も `<home>/.config/obsidian` にする。`home` が無い・本物の HOME と同じ（realpath と大文字小文字を見る）なら起動を拒否する。
- 鍵束と資格情報にも触れない：`--use-mock-keychain`（macOS）と `--password-store=basic`（Linux）を渡す。`DBUS_SESSION_BUS_ADDRESS` は専用 HOME の下の無いソケットに向ける（消すだけだと `$XDG_RUNTIME_DIR/bus` に落ちる）。`SSH_AUTH_SOCK`・`GNOME_KEYRING_CONTROL`・`CLAUDE_CONFIG_DIR`・`ANTHROPIC_API_KEY`・`CLAUDE_CODE_OAUTH_TOKEN`・`HOMEDRIVE`・`HOMEPATH` は引き継がない。`ELECTRON_RUN_AS_NODE` も引き継がない（Orca や VS Code など Electron 製アプリから起動すると受け継がれ、Obsidian が Node として動いて起動しない）。本物の HOME の判定は `$HOME` と passwd の両方と比べる。`XDG_RUNTIME_DIR` と `TMPDIR` は画面のソケットや OS の一時置き場なのでそのまま。
- **手元の Mac／Windows では既定で起動しない。** テストの窓がオーナーの画面に出て、Obsidian CLI にも届くため。`global-setup` と `planLaunch` が拒否する。push して CI の `e2e` ジョブで確かめる。`PLUGIN_E2E_ALLOW_LOCAL_DISPLAY=1` はこの関所だけを外す（専用 HOME は必須のまま）。今のスイートは Linux x64 の AppImage しか起動できないので、Mac で外しても先には進まない。手元の Obsidian を起動する道を足すときも、この関所を通す。
- 固定しているテスト：`tests/launch-plan.test.ts`（引数と環境変数）と `e2e/specs/isolation.spec.ts`（Obsidian の中から `os.homedir()` を見る）。
- 読むだけの本物の HOME：`linkUserFonts`（Linux のユーザーフォントを専用 HOME へ symlink する。本物の HOME には書かない）、`locate.ts`（`~/Applications` の Obsidian を探す）。テストを回す側（Obsidian ではない）が書くのは `~/.cache/obsidian-plugin-e2e`（Linux だけ。AppImage とライブラリの置き場。`PLUGIN_E2E_CACHE` で変えられる）。

事故の記録（2026-11-28／29）：E2E の Obsidian が本物の HOME で起動し、起動のたびに `~/.obsidian-cli.sock` を作り直し、終わると消していた。オーナーの Obsidian はソケットを起動時にしか作らないため、Evergreens の見回り（Obsidian CLI を使う bot）が「Unable to connect to main process」で 2 回止まった（11/28 に 86 回、11/29 に 64 回、別の Obsidian が起動していた）。もとは型（obsidian-plugin-harness）の `isolatedHome` が既定 `false` だったこと。

### 窓を画面に出さない手の候補（未採用・未確認）

- Linux のコンテナ（Docker と `xvfb-run`）で手元から回す。Apple Silicon では x64 のエミュレーションになり遅い。動くかは未確認。
- 起動前に user-data-dir の `obsidian.json` に画面外の窓の位置を書く。Electron の `--window-position` は Obsidian の BrowserWindow に効かない見込み。手元で試せないので未確認。

### E2E ケース一覧

| spec | 確かめること |
| --- | --- |
| `smoke.spec.ts` | 読み込まれる・コマンドが登録される |
| `isolation.spec.ts` | Obsidian の中から見た `os.homedir()` と XDG の置き場が専用 HOME で、本物の HOME ではない。本物の `~/.obsidian-cli.sock` があっても作り直されていない |
| `tree-view.spec.ts` | 受入条件「木のビュー」（今の仮置きの実装の分。この受入条件は差し替えまで `git show 88529a9:docs/product-plan.md` の「受入条件」の「木のビュー」が正本。親リンクへの差し替えで `docs/requirements.md` の 4.1 に合わせて書き直す）の 5 項目（並び・強調とパンくず・クリックで開く・外からの変更に追いつく・読むだけ）と、`format: single` や木の外のノートを木として出さないこと、木のフォルダにあって木に入っていないノートで木を強調なしで出すこと。フィクスチャは `e2e/fixtures/vault/読書会の集客/` |
| `hand-branch.spec.ts` | 受入条件「この枝を AI に渡す（A）」（今の形。この受入条件は書き直しまで `git show 88529a9:docs/product-plan.md` の「この枝を AI に渡す（A）」が正本。返す形を提案ノートに変える課題で `docs/requirements.md` の 4.6 に合わせて書き直す）：2 段目の枝で束の全文がクリップボードに入る（全体像の番号と「← いまここ」・祖先・兄弟・本文・返す形の置き場）、根の直下の枝でも入る、索引と木の外のノートではコマンドが出ない、打ってもノートの更新時刻と中身が変わらない。クリップボードは Electron の `clipboard` で読む |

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
