# obsidian-plugin-harness

Obsidian プラグインの型リポジトリ。公式の [obsidian-sample-plugin](https://github.com/obsidianmd/obsidian-sample-plugin) に、Mappy と TaskChute for Obsidian の開発で育てた AI 開発ハーネスを足したもの。

## 入っているもの

| 何 | どこ | 元 |
| --- | --- | --- |
| 地図（約束・完了の条件） | `AGENTS.md`、`CLAUDE.md`（`@AGENTS.md` の 1 行） | Mappy・TaskChute |
| 正本の文書 | `docs/`（要件・設計・検証・チケット） | Mappy |
| 実機 E2E（本物の Obsidian を Playwright で動かす） | `e2e/`、`.claude/skills/obsidian-e2e-tester/` | TaskChute |
| Obsidian の自動審査の再現 | `scripts/obsidian-review*.mjs`、`eslint.review*.mjs` | TaskChute |
| 開発メモリ（Basic Memory） | `.claude/skills/memory-manager/` | Mappy |
| PR 本文を図つきで | `.claude/skills/visual-pr/`（show-me を含む） | Mappy（元は humanlayer/skills, MIT） |
| pstack（Claude Code 版） | `.claude/settings.json` | [michael-denyer/pstack-claude](https://github.com/michael-denyer/pstack-claude)（MIT） |
| 編集のたびに整形 | `.claude/settings.json` の PostToolUse フック → `.claude/hooks/format.sh` | 新規 |
| コミットのたびに整形と lint | `.githooks/pre-commit` → `scripts/precommit.mjs` | 新規（TaskChute・Mappy の pre-commit から） |
| CI | `.github/workflows/check.yml`（check と実機 E2E） | Mappy・TaskChute |
| リリース | `.github/workflows/release.yml`（タグ → 審査ゲート → attestation → Release） | Mappy |

## 新しいプラグインを始める

```sh
gh repo create hiroyaiizuka/<plugin-id> --template hiroyaiizuka/obsidian-plugin-harness --private --clone
cd <plugin-id>
npm install
npm run hooks:install
npm run init:plugin -- <plugin-id> "<Plugin Name>" "<一文の説明>"
npm run check
```

そのあと：

- [ ] `AGENTS.md` の「このプラグインで絶対に守ること」と `docs/product-plan.md` を埋める
- [ ] `e2e/specs/smoke.spec.ts` の `COMMAND_IDS` を自分のコマンドに合わせる
- [ ] Claude Code（ターミナル）で `/install-github-app`
- [ ] Linear の Settings → Integrations → GitHub にこのリポジトリを足す
- [ ] 開発メモリを作る（`.claude/skills/memory-manager/SKILL.md` の「最初の 1 回」）
- [ ] Claude Code で `/plugin` を開き、pstack が入ったか確かめる。入っていなければ `/plugin marketplace add michael-denyer/pstack-claude` → `/plugin install pstack@pstack-claude`

## コマンド

```sh
npm run dev           # 監視ビルド（.env の OBSIDIAN_PLUGIN_DIR があればそこへ書き出す）
npm run check         # lint → typecheck → 単体テスト → build → 審査の再現
npm run test:e2e      # 実機 E2E（Linux x64。画面が無いときは xvfb-run -a を付ける）
npm run format        # 全体を eslint --fix
```

## ライセンス

MIT。`.claude/skills/visual-pr/` は humanlayer/skills（MIT）を元にしている（`.claude/skills/visual-pr/LICENSE`）。
