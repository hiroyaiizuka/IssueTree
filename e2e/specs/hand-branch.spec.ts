import fs from "node:fs"
import path from "node:path"
import type { Page } from "@playwright/test"
import { expect, test } from "../fixtures"
import { PLUGIN_ID } from "../obsidian/paths"

const TREE = "読書会の集客"
const COMMAND = `${PLUGIN_ID}:hand-branch-to-ai`
const SENTINEL = "clipboard before the command"

async function openNote(page: Page, notePath: string): Promise<void> {
  await page.evaluate(async (p) => {
    const file = window.app.vault.getFileByPath(p)
    if (!file) throw new Error(`no file at ${p}`)
    await window.app.workspace.getLeaf(false).openFile(file)
  }, notePath)
  await expect.poll(() => page.evaluate(() => window.app.workspace.getActiveFile()?.path)).toBe(notePath)
}

// Electron's clipboard module reads the system clipboard without needing focus or a permission prompt.
function electronClipboard(page: Page, write?: string): Promise<string> {
  return page.evaluate((text) => {
    const { clipboard } = window.require("electron") as {
      clipboard: { readText(): string; writeText(text: string): void }
    }
    if (text !== undefined) clipboard.writeText(text)
    return clipboard.readText()
  }, write)
}

/** Whether the command palette would offer the command for the open note. */
function offered(page: Page): Promise<boolean> {
  return page.evaluate((id) => window.app.commands.findCommand(id)?.checkCallback?.(true) === true, COMMAND)
}

// Right after launch the metadata cache may not have read the index yet, so wait for the command to be offered.
async function runCommand(page: Page): Promise<void> {
  await expect.poll(() => offered(page)).toBe(true)
  await page.bringToFront()
  await page.evaluate((id) => window.app.commands.executeCommandById(id), COMMAND)
}

function snapshotNotes(vaultDir: string): Record<string, { mtimeMs: number; content: string }> {
  const result: Record<string, { mtimeMs: number; content: string }> = {}
  for (const entry of fs.readdirSync(vaultDir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".md")) continue
    const full = path.join(entry.parentPath, entry.name)
    result[path.relative(vaultDir, full)] = {
      mtimeMs: fs.statSync(full).mtimeMs,
      content: fs.readFileSync(full, "utf8"),
    }
  }
  return result
}

const RETURN_SHAPE = `## 返す形

- **置き場**：Vault の \`読書会の集客/\`。新しい子ノートをここに 1 枚書く。
- **索引（\`読書会の集客/Index.md\`）には触らない。ノートだけを書く。** 木への追加は IssueTree が行う。既にあるノートも書き換えない。
- **ファイル名**：\`問い - 〈問いの短い名前〉.md\`。〈問いの短い名前〉は次の規則で作る。
  - OS がファイル名に使えない文字（\`/ \\ : * ? " < > |\`）と、Obsidian のリンクを壊す文字（\`# ^ [ ]\`）は半角の空白に置き換える。
  - Unicode の NFC にそろえる。
  - 長すぎるときはコードポイントで 80 文字に切る。切った後に、前後の空白と、先頭と末尾の \`.\` を落とす。残りが空なら \`問い\` とする。
  - 同じ名前のノートが既にあるとき、または木の全体像に同じ名前があるとき（大文字と小文字だけが違う名前や、NFC と NFD だけが違う名前も同じとみなす）は、上書きせず、名前の末尾に \` 2\`（それもあれば \` 3\` …）を付ける。
- **frontmatter**（この 5 つのキーだけ。キーを増やさない。\`updated\` は書いた日の日付）：

  \`\`\`yaml
  ---
  type: issue-tree
  status: draft
  canonical: false
  normative: false
  updated: YYYY-MM-DD
  ---
  \`\`\`

- **本文**：\`## 結論\`（日時と誰が決めたかを添える）と \`## 次にやること\`（チェックボックス）の見出しを持つ。調べた中身はその間や下に書いてよい。
`

test("a second-level branch puts the whole bundle on the clipboard", async ({ obsidian }) => {
  const { page } = obsidian
  await openNote(page, `${TREE}/問い - 数字は届くか.md`)
  await electronClipboard(page, SENTINEL)

  await runCommand(page)

  await expect.poll(() => electronClipboard(page)).not.toBe(SENTINEL)
  expect(await electronClipboard(page)).toBe(`# 深掘りの依頼：問い - 数字は届くか

## 木の全体像

- 1 木の全体
- 2 枝0 何を回すか
  - 2.1 詰まりの場所
  - 2.2 告知の実務タスク
- 3 枝1 改善のループ
  - 3.1 問い - 始まるか
  - 3.2 問い - 数字は届くか ← いまここ
- 4 資料1 調査レポート

## この枝までの問い

1. 枝1 改善のループ
2. 問い - 数字は届くか

## 兄弟の枝

- 問い - 始まるか

## この枝のノート

## 結論

- （まだ無い）

## 次にやること

- [ ] 問い - 数字は届くか を調べる

${RETURN_SHAPE}`)
  await expect(page.locator(".notice", { hasText: "問い - 数字は届くか" })).toBeVisible()
})

test("a branch at the root of the tree is handed over too", async ({ obsidian }) => {
  const { page } = obsidian
  await openNote(page, `${TREE}/枝0 何を回すか.md`)
  await electronClipboard(page, SENTINEL)

  await runCommand(page)

  await expect.poll(() => electronClipboard(page)).not.toBe(SENTINEL)
  const bundle = await electronClipboard(page)
  expect(bundle).toContain("# 深掘りの依頼：枝0 何を回すか\n")
  expect(bundle).toContain("- 2 枝0 何を回すか ← いまここ\n  - 2.1 詰まりの場所\n")
  expect(bundle).toContain("## この枝までの問い\n\n1. 枝0 何を回すか\n\n")
  expect(bundle).toContain("## 兄弟の枝\n\n- 木の全体\n- 枝1 改善のループ\n- 資料1 調査レポート\n\n")
  expect(bundle).toContain("- [ ] 枝0 何を回すか を調べる\n")
  expect(bundle.endsWith(RETURN_SHAPE)).toBe(true)
})

test("text typed into the open note before it is saved goes into the bundle", async ({ obsidian }) => {
  const { page } = obsidian
  await openNote(page, `${TREE}/告知の実務タスク.md`)
  await electronClipboard(page, SENTINEL)

  await expect.poll(() => offered(page)).toBe(true)
  await page.evaluate((id) => {
    const editor = (window.app.workspace as unknown as {
      activeEditor: { editor: { getValue(): string; setValue(text: string): void } } | null
    }).activeEditor?.editor
    if (!editor) throw new Error("no editor for the open note")
    editor.setValue(`${editor.getValue()}\n- 打ったばかりで、まだ保存していない行\n`)
    window.app.commands.executeCommandById(id)
  }, COMMAND)

  await expect.poll(() => electronClipboard(page)).not.toBe(SENTINEL)
  expect(await electronClipboard(page)).toContain(
    "- [ ] 告知の実務タスク を調べる\n- 打ったばかりで、まだ保存していない行\n\n## 返す形",
  )
})

test("the command is not offered on the index or on notes outside the tree", async ({ obsidian }) => {
  const { page } = obsidian
  // Once a branch is offered, the metadata cache has read the index.
  await openNote(page, `${TREE}/詰まりの場所.md`)
  await expect.poll(() => offered(page)).toBe(true)
  await electronClipboard(page, SENTINEL)

  for (const note of [`${TREE}/Index.md`, `${TREE}/メモ 下書き.md`, "Welcome.md", "原稿/Index.md"]) {
    await openNote(page, note)
    expect(await offered(page), note).toBe(false)
    await page.evaluate((id) => window.app.commands.executeCommandById(id), COMMAND)
  }
  expect(await electronClipboard(page)).toBe(SENTINEL)
})

test("handing a branch over does not rewrite any note", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  const before = snapshotNotes(vaultDir)
  expect(Object.keys(before)).toContain(path.join(TREE, "Index.md"))

  for (const note of [`${TREE}/詰まりの場所.md`, `${TREE}/資料1 調査レポート.md`]) {
    await openNote(page, note)
    await electronClipboard(page, SENTINEL)
    await runCommand(page)
    await expect.poll(() => electronClipboard(page)).not.toBe(SENTINEL)
  }
  // Give a debounced write, if anything scheduled one, time to land.
  await page.waitForTimeout(2_500)

  expect(snapshotNotes(vaultDir)).toEqual(before)
})
