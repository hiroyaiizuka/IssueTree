import fs from "node:fs"
import path from "node:path"
import type { Page } from "@playwright/test"
import { expect, test } from "../fixtures"
import { PLUGIN_ID } from "../obsidian/paths"

// The tree in e2e/fixtures/vault/読書会の集客/Index.md, as [depth, name].
const TREE = "読書会の集客"
const FIXTURE_TREE: [number, string][] = [
  [0, "木の全体"],
  [0, "枝0 何を回すか"],
  [1, "詰まりの場所"],
  [1, "告知の実務タスク"],
  [0, "枝1 改善のループ"],
  [1, "問い - 始まるか"],
  [1, "問い - 数字は届くか"],
  [0, "資料1 調査レポート"],
]

const panel = (page: Page) => page.locator(".issue-tree-view")

async function openNote(page: Page, notePath: string): Promise<void> {
  await page.evaluate(async (p) => {
    const file = window.app.vault.getFileByPath(p)
    if (!file) throw new Error(`no file at ${p}`)
    await window.app.workspace.getLeaf(false).openFile(file)
  }, notePath)
}

async function openTree(page: Page): Promise<void> {
  await page.evaluate((id) => window.app.commands.executeCommandById(`${id}:open-tree`), PLUGIN_ID)
  await expect(panel(page)).toBeVisible()
}

function branches(page: Page): Promise<[number, string][]> {
  return panel(page).evaluate((root) =>
    Array.from(root.querySelectorAll<HTMLElement>(".issue-tree-branch-self")).map((self) => {
      let depth = 0
      for (let el = self.parentElement; el && el !== root; el = el.parentElement) {
        if (el.classList.contains("tree-item-children")) depth += 1
      }
      return [depth, self.querySelector(".issue-tree-name")?.textContent ?? ""] as [number, string]
    }),
  )
}

const crumbs = (page: Page) => panel(page).locator(".issue-tree-crumb").allTextContents()
const activeBranch = (page: Page) =>
  panel(page).locator(".issue-tree-branch-self.is-active .issue-tree-name").allTextContents()
const activeFile = (page: Page) => page.evaluate(() => window.app.workspace.getActiveFile()?.path ?? null)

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

test("open-tree shows the scenes in the same order and nesting", async ({ obsidian }) => {
  const { page } = obsidian
  await openNote(page, `${TREE}/木の全体.md`)
  await openTree(page)

  await expect.poll(() => branches(page)).toEqual(FIXTURE_TREE)
  // The panel lives in the sidebar, not in place of the note.
  expect(await activeFile(page)).toBe(`${TREE}/木の全体.md`)
})

test("opening a branch note highlights it and shows the trail from the root", async ({ obsidian }) => {
  const { page } = obsidian
  await openNote(page, `${TREE}/木の全体.md`)
  await openTree(page)

  await openNote(page, `${TREE}/詰まりの場所.md`)
  await expect.poll(() => activeBranch(page)).toEqual(["詰まりの場所"])
  await expect.poll(() => crumbs(page)).toEqual([TREE, "枝0 何を回すか", "詰まりの場所"])

  await openNote(page, `${TREE}/Index.md`)
  await expect.poll(() => crumbs(page)).toEqual([TREE])
  await expect.poll(() => activeBranch(page)).toEqual([])
})

test("clicking a branch opens its note", async ({ obsidian }) => {
  const { page } = obsidian
  await openNote(page, `${TREE}/木の全体.md`)
  await openTree(page)

  await panel(page).locator(".issue-tree-branch-self", { hasText: "問い - 数字は届くか" }).click()
  await expect.poll(() => activeFile(page)).toBe(`${TREE}/問い - 数字は届くか.md`)
  await expect.poll(() => activeBranch(page)).toEqual(["問い - 数字は届くか"])
  await expect.poll(() => crumbs(page)).toEqual([TREE, "枝1 改善のループ", "問い - 数字は届くか"])

  await panel(page).locator(".issue-tree-crumb", { hasText: "枝1 改善のループ" }).click()
  await expect.poll(() => activeFile(page)).toBe(`${TREE}/枝1 改善のループ.md`)
})

test("an outside change to Index.md updates the open panel", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  await openNote(page, `${TREE}/木の全体.md`)
  await openTree(page)
  await expect.poll(() => branches(page)).toEqual(FIXTURE_TREE)

  const indexPath = path.join(vaultDir, TREE, "Index.md")
  fs.writeFileSync(path.join(vaultDir, TREE, "問い - 誰が来るか.md"), "---\ntype: issue-tree\n---\n")
  const before = fs.readFileSync(indexPath, "utf8")
  const after = before
    .replace("    - 木の全体\n", "")
    .replace("    - 資料1 調査レポート\n", "    - 資料1 調査レポート\n    - 木の全体\n")
    .replace("      - 問い - 数字は届くか\n", "      - 問い - 数字は届くか\n      - 問い - 誰が来るか\n")
  expect(after).not.toBe(before)
  fs.writeFileSync(indexPath, after)

  await expect
    .poll(() => branches(page))
    .toEqual([
      [0, "枝0 何を回すか"],
      [1, "詰まりの場所"],
      [1, "告知の実務タスク"],
      [0, "枝1 改善のループ"],
      [1, "問い - 始まるか"],
      [1, "問い - 数字は届くか"],
      [1, "問い - 誰が来るか"],
      [0, "資料1 調査レポート"],
      [0, "木の全体"],
    ])
  // Still the same panel: it was not closed and reopened.
  expect(await page.evaluate(() => window.app.workspace.getLeavesOfType("issue-tree-view").length)).toBe(1)
})

test("viewing the tree does not rewrite Index.md or any branch note", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  const before = snapshotNotes(vaultDir)
  expect(Object.keys(before)).toContain(path.join(TREE, "Index.md"))

  await openNote(page, `${TREE}/木の全体.md`)
  await openTree(page)
  await panel(page).locator(".issue-tree-branch-self", { hasText: "詰まりの場所" }).click()
  await expect.poll(() => activeFile(page)).toBe(`${TREE}/詰まりの場所.md`)
  await panel(page).locator(".issue-tree-crumb", { hasText: TREE }).click()
  await expect.poll(() => activeFile(page)).toBe(`${TREE}/Index.md`)
  await openNote(page, `${TREE}/問い - 始まるか.md`)
  await expect.poll(() => activeBranch(page)).toEqual(["問い - 始まるか"])
  // Give a debounced write, if anything scheduled one, time to land.
  await page.waitForTimeout(2_500)

  expect(snapshotNotes(vaultDir)).toEqual(before)
})

test("a single-note project and a note outside any tree are not shown as trees", async ({ obsidian }) => {
  const { page } = obsidian
  await openNote(page, "原稿/Index.md")
  await openTree(page)
  await expect(panel(page).locator(".issue-tree-message")).toContainText("format: single")
  await expect(panel(page).locator(".issue-tree-branch-self")).toHaveCount(0)

  await openNote(page, "Welcome.md")
  await expect(panel(page).locator(".issue-tree-message")).toContainText("format: scenes")
  await expect(panel(page).locator(".issue-tree-branch-self")).toHaveCount(0)
})

test("an issue-tree note in the tree's folder but not in scenes shows the tree without a highlight", async ({ obsidian }) => {
  const { page } = obsidian
  await openNote(page, `${TREE}/メモ 下書き.md`)
  await openTree(page)

  await expect.poll(() => branches(page)).toEqual(FIXTURE_TREE)
  await expect.poll(() => activeBranch(page)).toEqual([])
  await expect.poll(() => crumbs(page)).toEqual([TREE])
  await expect(panel(page).locator(".issue-tree-message")).toContainText("not in the tree")
})
