# IssueTree

Build issue trees from your notes to break a problem into questions and answers.

> この説明は仮置きです。IssueTree が何をするかは未確認で、決まったら書き換えます。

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
