import path from "node:path"
import type { Page } from "@playwright/test"
import { expect, test } from "../fixtures"
import { openNote, snapshotNotes } from "../obsidian/notes"
import { PLUGIN_ID } from "../obsidian/paths"

const TREE = "週末の勉強会"
const COMMAND = `${PLUGIN_ID}:hand-branch-to-ai`
const SENTINEL = "clipboard before the command"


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

// Right after launch the metadata cache may not have read the notes yet, so wait for the command to be offered.
async function runCommand(page: Page): Promise<void> {
  await expect.poll(() => offered(page)).toBe(true)
  await page.bringToFront()
  await page.evaluate((id) => window.app.commands.executeCommandById(id), COMMAND)
}


const RETURN_SHAPE = `## 返す形

- **置き場**：Vault の \`週末の勉強会/\`。新しい子ノートをここに 1 枚書く。
- **ノートだけを書く。** 木への追加は IssueTree が行う。既にあるノートは書き換えない。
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
  await openNote(page, `${TREE}/問い - 誰に届けるか.md`)
  await electronClipboard(page, SENTINEL)

  await runCommand(page)

  await expect.poll(() => electronClipboard(page)).not.toBe(SENTINEL)
  expect(await electronClipboard(page)).toBe(`# 深掘りの依頼：問い - 誰に届けるか

## 木の全体像

- 1 枝A 集める
  - 1.1 問い - いつ出すか
  - 1.2 問い - 誰に届けるか ← いまここ
- 2 枝B 続ける
  - 2.1 問い - 2回目に来るか
    - 2.1.1 問い - 声をかけるか
  - 2.2 問い - 10回目に来るか
- 3 資料 メモ

## この枝までの問い

1. 枝A 集める
2. 問い - 誰に届けるか

## 兄弟の枝

- 問い - いつ出すか

## この枝のノート

## 結論

- （まだ無い）

## 次にやること

- [ ] 問い - 誰に届けるか を調べる

${RETURN_SHAPE}`)
  await expect(page.locator(".notice", { hasText: "問い - 誰に届けるか" })).toBeVisible()
})

test("a branch at the root of the tree is handed over too", async ({ obsidian }) => {
  const { page } = obsidian
  await openNote(page, `${TREE}/枝B 続ける.md`)
  await electronClipboard(page, SENTINEL)

  await runCommand(page)

  await expect.poll(() => electronClipboard(page)).not.toBe(SENTINEL)
  const bundle = await electronClipboard(page)
  expect(bundle).toContain("# 深掘りの依頼：枝B 続ける\n")
  expect(bundle).toContain("- 2 枝B 続ける ← いまここ\n  - 2.1 問い - 2回目に来るか\n")
  expect(bundle).toContain("## この枝までの問い\n\n1. 枝B 続ける\n\n")
  expect(bundle).toContain("## 兄弟の枝\n\n- 枝A 集める\n- 資料 メモ\n\n")
  expect(bundle).toContain("- [ ] 枝B 続ける を調べる\n")
  expect(bundle.endsWith(RETURN_SHAPE)).toBe(true)
})

test("text typed but not yet saved goes into the bundle, even with the tree panel focused", async ({ obsidian }) => {
  const { page } = obsidian
  await page.evaluate((id) => window.app.commands.executeCommandById(`${id}:open-tree`), PLUGIN_ID)
  await expect(page.locator(".issue-tree-view")).toBeVisible()
  await openNote(page, `${TREE}/問い - いつ出すか.md`)
  await expect.poll(() => offered(page)).toBe(true)
  await electronClipboard(page, SENTINEL)

  // One synchronous step, so Obsidian's autosave cannot write the line to disk first.
  await page.evaluate((id) => {
    const workspace = window.app.workspace as unknown as {
      activeEditor: { editor: { getValue(): string; setValue(text: string): void } } | null
      activeLeaf: { view: { getViewType(): string } } | null
      getLeavesOfType(type: string): unknown[]
      setActiveLeaf(leaf: unknown, options: { focus: boolean }): void
    }
    const editor = workspace.activeEditor?.editor
    if (!editor) throw new Error("no editor for the open note")
    editor.setValue(`${editor.getValue().trimEnd()}\n- 打ったばかりで、まだ保存していない行\n`)
    workspace.setActiveLeaf(workspace.getLeavesOfType("issue-tree-view")[0], { focus: true })
    if (workspace.activeLeaf?.view.getViewType() !== "issue-tree-view") throw new Error("the tree panel is not focused")
    window.app.commands.executeCommandById(id)
  }, COMMAND)

  await expect.poll(() => electronClipboard(page)).not.toBe(SENTINEL)
  expect(await electronClipboard(page)).toContain(
    "- [ ] 問い - いつ出すか を調べる\n- 打ったばかりで、まだ保存していない行\n\n## 返す形",
  )
})

test("the command is not offered on the root or on notes outside the tree", async ({ obsidian }) => {
  const { page } = obsidian
  // Once a branch is offered, the metadata cache has read the tree.
  await openNote(page, `${TREE}/資料 メモ.md`)
  await expect.poll(() => offered(page)).toBe(true)
  await electronClipboard(page, SENTINEL)

  for (const note of [`${TREE}/${TREE}.md`, `${TREE}/迷子 親なし.md`, "読書会の集客/詰まりの場所.md", "読書会の集客/Index.md", "Welcome.md"]) {
    await openNote(page, note)
    expect(await offered(page), note).toBe(false)
    await page.evaluate((id) => window.app.commands.executeCommandById(id), COMMAND)
  }
  expect(await electronClipboard(page)).toBe(SENTINEL)
})

test("handing a branch over does not rewrite any note", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  const before = snapshotNotes(vaultDir)
  expect(Object.keys(before)).toContain(path.join(TREE, `${TREE}.md`))

  for (const note of [`${TREE}/問い - 声をかけるか.md`, `${TREE}/資料 メモ.md`]) {
    await openNote(page, note)
    await electronClipboard(page, SENTINEL)
    await runCommand(page)
    await expect.poll(() => electronClipboard(page)).not.toBe(SENTINEL)
  }
  // Give a debounced write, if anything scheduled one, time to land.
  await page.waitForTimeout(2_500)

  expect(snapshotNotes(vaultDir)).toEqual(before)
})
