import fs from "node:fs"
import path from "node:path"
import type { Page } from "@playwright/test"
import { expect, test } from "../fixtures"
import { openNote, snapshotNotes } from "../obsidian/notes"
import { activeBranch, branches, offered, openTree, panel, runCommand } from "../obsidian/panel"

// e2e/fixtures/vault/週末の勉強会/: 迷子 親なし has no parent, 迷子 輪1 and 迷子 輪2 point at each other.
const TREE = "週末の勉強会"
const ROOT = `${TREE}/${TREE}.md`
const COMMAND = "attach-parent"

const modal = (page: Page) => page.locator(".issue-tree-attach")
const suggestions = (page: Page) => modal(page).locator(".suggestion-item")
const selected = (page: Page) => modal(page).locator(".suggestion-item.is-selected")
const read = (vaultDir: string, note: string) => fs.readFileSync(path.join(vaultDir, note), "utf8")

/** A note's text with keys appended to the end of its frontmatter, as processFrontMatter adds new keys. */
function withKeys(text: string, keys: string): string {
  const end = text.indexOf("\n---\n", 4) + 1
  return `${text.slice(0, end)}${keys}${text.slice(end)}`
}

async function isCached(page: Page, note: string): Promise<boolean> {
  return page.evaluate((p) => {
    const file = window.app.vault.getFileByPath(p)
    return file !== null && window.app.metadataCache.getFileCache(file) !== null
  }, note)
}

test("attaching a parent to a note without one writes only parent and order, and the note joins that branch", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  const note = `${TREE}/迷子 親なし.md`
  const before = snapshotNotes(vaultDir)

  await openNote(page, note)
  await runCommand(page, COMMAND)
  await expect(modal(page)).toBeVisible()
  await modal(page).locator(".prompt-input").fill("誰に届けるか")
  await expect(selected(page)).toContainText(`${TREE} › 枝A 集める › 問い - 誰に届けるか`)
  // The path tells apart notes that share a name.
  await expect(selected(page).locator(".issue-tree-attach-path")).toHaveText(`${TREE}/問い - 誰に届けるか.md`)
  await page.keyboard.press("Enter")
  await expect(modal(page)).toHaveCount(0)

  const original = before[path.join(TREE, "迷子 親なし.md")]?.content ?? ""
  await expect.poll(() => read(vaultDir, note)).toBe(withKeys(original, 'parent: "[[問い - 誰に届けるか]]"\norder: 10\n'))
  await expect(page.locator(".notice", { hasText: '"迷子 親なし" is now a child of "問い - 誰に届けるか".' })).toBeVisible()

  await openTree(page)
  await expect.poll(() => branches(page)).toEqual([
    [0, "枝A 集める"],
    [1, "問い - いつ出すか"],
    [1, "問い - 誰に届けるか"],
    [2, "迷子 親なし"],
    [0, "枝B 続ける"],
    [1, "問い - 2回目に来るか"],
    [2, "問い - 声をかけるか"],
    [1, "問い - 10回目に来るか"],
    [0, "資料 メモ"],
  ])
  await expect.poll(() => activeBranch(page)).toEqual(["迷子 親なし"])

  await page.waitForTimeout(1_500)
  const after = snapshotNotes(vaultDir)
  for (const [file, { content }] of Object.entries(after)) {
    if (file !== path.join(TREE, "迷子 親なし.md")) expect(content, `${file} is unchanged`).toBe(before[file]?.content)
  }
  expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort())
})

test("an ambiguous parent opens with the current parent chosen, offers neither the note nor its descendants, and is rewritten with a path", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  const note = `${TREE}/問い - 2回目に来るか.md`
  const original = read(vaultDir, note)
  await page.evaluate(async () => {
    await window.app.vault.createFolder("別フォルダ")
    await window.app.vault.create("別フォルダ/枝B 続ける.md", "A plain note that happens to share the name.\n")
  })

  await openNote(page, ROOT)
  await openTree(page)
  const marked = panel(page).locator(".issue-tree-branch-self:has(.issue-tree-ambiguous) .issue-tree-name")
  await expect.poll(() => marked.allTextContents()).toEqual(["問い - 2回目に来るか", "問い - 10回目に来るか"])

  await openNote(page, note)
  await runCommand(page, COMMAND)
  await expect(modal(page)).toBeVisible()
  await expect(selected(page)).toContainText(`${TREE} › 枝B 続ける`)
  await expect(selected(page).locator(".issue-tree-attach-current")).toHaveText("current parent")
  const offeredTexts = await suggestions(page).allTextContents()
  expect(offeredTexts.length).toBeGreaterThan(3)
  for (const text of offeredTexts) {
    expect(text).not.toContain("問い - 2回目に来るか")
    expect(text).not.toContain("問い - 声をかけるか")
  }
  await page.keyboard.press("Enter")
  await expect(modal(page)).toHaveCount(0)

  // 問い - 10回目に来るか has no order, so none is written.
  await expect.poll(() => read(vaultDir, note)).toBe(original.replace('parent: "[[枝B 続ける]]"', `parent: "[[${TREE}/枝B 続ける]]"`))
  await openNote(page, ROOT)
  await expect.poll(() => marked.allTextContents()).toEqual(["問い - 10回目に来るか"])
  await expect.poll(() => branches(page)).toContainEqual([1, "問い - 2回目に来るか"])
  await expect.poll(() => branches(page)).toContainEqual([2, "問い - 声をかけるか"])
})

test("choosing the current parent again only adds the path to the link, and the note keeps its place", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  const note = `${TREE}/問い - いつ出すか.md`
  const original = read(vaultDir, note)
  await page.evaluate(async () => {
    await window.app.vault.createFolder("別フォルダ")
    await window.app.vault.create("別フォルダ/枝A 集める.md", "A plain note that happens to share the name.\n")
  })

  await openNote(page, note)
  await runCommand(page, COMMAND)
  await expect(selected(page)).toContainText(`${TREE} › 枝A 集める`)
  await page.keyboard.press("Enter")

  // order: 10 stays: putting it at the end would have written 30.
  await expect.poll(() => read(vaultDir, note)).toBe(original.replace('parent: "[[枝A 集める]]"', `parent: "[[${TREE}/枝A 集める]]"`))
  await openTree(page)
  await expect.poll(async () => (await branches(page)).slice(0, 3)).toEqual([
    [0, "枝A 集める"],
    [1, "問い - いつ出すか"],
    [1, "問い - 誰に届けるか"],
  ])
})

test("the command is offered only on branches without a parent or with an ambiguous parent", async ({ obsidian }) => {
  const { page } = obsidian
  for (const note of [`${TREE}/迷子 親なし.md`, `${TREE}/迷子 輪1.md`, "読書会の集客/詰まりの場所.md"]) {
    await openNote(page, note)
    await expect.poll(() => offered(page, COMMAND), { message: `offered on ${note}` }).toBe(true)
  }
  // A note whose own parent is fine but whose ancestor has none: the ancestor is the one to fix.
  const child = `${TREE}/迷子 の子.md`
  await page.evaluate(async (p) => {
    await window.app.vault.create(p, '---\ntype: issue-tree\nparent: "[[迷子 親なし]]"\n---\n')
  }, child)
  for (const note of [ROOT, `${TREE}/問い - いつ出すか.md`, `${TREE}/問い - 声をかけるか.md`, "別の木/別の枝.md", "Welcome.md", child]) {
    await openNote(page, note)
    await expect.poll(() => isCached(page, note)).toBe(true)
    expect(await offered(page, COMMAND), `not offered on ${note}`).toBe(false)
  }
  await openTree(page)
  await expect(panel(page).locator(".issue-tree-orphan")).toContainText("迷子 親なし")
  await expect(panel(page).locator(".issue-tree-attach-button")).toHaveCount(0)
})

test("the panel's box for a branch without a parent opens the same picker, and closing it writes nothing", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  const before = snapshotNotes(vaultDir)
  await openNote(page, `${TREE}/迷子 輪1.md`)
  await openTree(page)

  await panel(page).locator(".issue-tree-orphan .issue-tree-attach-button").click()
  await expect(modal(page)).toBeVisible()
  // Only notes on a tree: the loop the note sits in is not offered.
  for (const text of await suggestions(page).allTextContents()) expect(text).not.toContain("迷子")
  await page.keyboard.press("Escape")
  await expect(modal(page)).toHaveCount(0)

  await page.waitForTimeout(1_000)
  expect(snapshotNotes(vaultDir)).toEqual(before)
})

test("clicking the ambiguous-parent mark in the panel opens the picker on the current parent", async ({ obsidian }) => {
  const { page } = obsidian
  await page.evaluate(async () => {
    await window.app.vault.createFolder("別フォルダ")
    await window.app.vault.create("別フォルダ/枝B 続ける.md", "A plain note that happens to share the name.\n")
  })
  await openNote(page, ROOT)
  await openTree(page)

  const row = panel(page).locator(".issue-tree-branch-self", { hasText: "問い - 2回目に来るか" })
  await row.locator(".issue-tree-ambiguous").click()
  await expect(modal(page)).toBeVisible()
  await expect(modal(page).locator(".prompt-input")).toHaveAttribute("placeholder", /"問い - 2回目に来るか"/)
  await expect(selected(page)).toContainText(`${TREE} › 枝B 続ける`)
  await expect(selected(page).locator(".issue-tree-attach-current")).toHaveText("current parent")
  await page.keyboard.press("Escape")
})
