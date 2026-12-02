import fs from "node:fs"
import path from "node:path"
import type { Page } from "@playwright/test"
import { expect, test } from "../fixtures"
import { openNote, snapshotNotes } from "../obsidian/notes"
import { activeFile, branches, offered, openTree, panel, runCommand } from "../obsidian/panel"

// e2e/fixtures/vault/週末の勉強会/: 枝A 集める has two children with order 10 and 20, 枝B 続ける has two without order,
// and the root has 枝A (10), 枝B (20) and 資料 メモ (no order).
const TREE = "週末の勉強会"
const ROOT = `${TREE}/${TREE}.md`
const BRANCH_A = `${TREE}/枝A 集める.md`
const COMMAND = "add-child-question"

const modal = (page: Page) => page.locator(".modal.issue-tree-add-child-modal")
const input = (page: Page) => modal(page).locator("input.issue-tree-add-child-input")
const read = (vaultDir: string, note: string) => fs.readFileSync(path.join(vaultDir, note), "utf8")
const exists = (vaultDir: string, note: string) => fs.existsSync(path.join(vaultDir, note))
const today = () => new Date().toLocaleDateString("sv-SE")

/** Runs the command on the open note, types the question and presses Enter. */
async function addQuestion(page: Page, question: string): Promise<void> {
  await runCommand(page, COMMAND)
  await expect(modal(page)).toBeVisible()
  await input(page).fill(question)
  await input(page).press("Enter")
  await expect(modal(page)).toHaveCount(0)
}

/** The whole text of a new child note, as the requirements spell it out. question: the full text kept when the name cut it. */
function childNote(parent: string, order: number | null, question: string | null = null): string {
  return [
    "---",
    "type: issue-tree",
    "status: draft",
    "canonical: false",
    "normative: false",
    `updated: ${today()}`,
    `parent: "${parent}"`,
    ...(order === null ? [] : [`order: ${order}`]),
    "---",
    "",
    ...(question === null ? [] : [question, ""]),
    "## 根拠",
    "",
    "## 答え合わせ",
    "",
    "## 次にやること",
    "",
  ].join("\n")
}

function frontmatterOf(page: Page, note: string): Promise<Record<string, unknown> | null> {
  return page.evaluate((p) => {
    const file = window.app.vault.getFileByPath(p)
    return (file && window.app.metadataCache.getFileCache(file)?.frontmatter) ?? null
  }, note)
}

test("adding a question under a branch creates one note beside it, with the agreed keys, and changes no other note", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  const before = snapshotNotes(vaultDir)
  const note = `${TREE}/問い - どこで告知するか.md`

  await openNote(page, BRANCH_A)
  await addQuestion(page, "どこで告知するか")

  await expect.poll(() => exists(vaultDir, note)).toBe(true)
  expect(read(vaultDir, note)).toBe(childNote("[[枝A 集める]]", 30))
  await expect.poll(() => frontmatterOf(page, note)).toEqual({
    type: "issue-tree",
    status: "draft",
    canonical: false,
    normative: false,
    updated: today(),
    parent: "[[枝A 集める]]",
    order: 30,
  })
  await expect(page.locator(".notice", { hasText: 'Added "問い - どこで告知するか".' })).toBeVisible()
  // The command keeps the parent open.
  expect(await activeFile(page)).toBe(BRANCH_A)

  await openTree(page)
  await expect.poll(() => branches(page)).toEqual([
    [0, "枝A 集める"],
    [1, "問い - いつ出すか"],
    [1, "問い - 誰に届けるか"],
    [1, "問い - どこで告知するか"],
    [0, "枝B 続ける"],
    [1, "問い - 2回目に来るか"],
    [2, "問い - 声をかけるか"],
    [1, "問い - 10回目に来るか"],
    [0, "資料 メモ"],
  ])

  // Give a late write, if anything scheduled one, time to land.
  await page.waitForTimeout(1_500)
  const after = snapshotNotes(vaultDir)
  delete after[path.join(TREE, "問い - どこで告知するか.md")]
  expect(after).toEqual(before)
})

test("adding twice in a row puts each new question at the end without repeating an order", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  await openNote(page, BRANCH_A)
  await addQuestion(page, "どこで告知するか")
  await addQuestion(page, "いくらにするか")

  await expect.poll(() => exists(vaultDir, `${TREE}/問い - いくらにするか.md`)).toBe(true)
  expect(read(vaultDir, `${TREE}/問い - どこで告知するか.md`)).toBe(childNote("[[枝A 集める]]", 30))
  expect(read(vaultDir, `${TREE}/問い - いくらにするか.md`)).toBe(childNote("[[枝A 集める]]", 40))

  await openTree(page)
  await expect.poll(async () => (await branches(page)).slice(0, 5)).toEqual([
    [0, "枝A 集める"],
    [1, "問い - いつ出すか"],
    [1, "問い - 誰に届けるか"],
    [1, "問い - どこで告知するか"],
    [1, "問い - いくらにするか"],
  ])
})

test("order is 10 for a first child and left out when a sibling has no order, and the root takes children too", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian

  await openNote(page, `${TREE}/問い - 声をかけるか.md`)
  await addQuestion(page, "誰が声をかけるか")
  await expect.poll(() => exists(vaultDir, `${TREE}/問い - 誰が声をかけるか.md`)).toBe(true)
  expect(read(vaultDir, `${TREE}/問い - 誰が声をかけるか.md`)).toBe(childNote("[[問い - 声をかけるか]]", 10))

  await openNote(page, `${TREE}/枝B 続ける.md`)
  await addQuestion(page, "何が続くか")
  await expect.poll(() => exists(vaultDir, `${TREE}/問い - 何が続くか.md`)).toBe(true)
  expect(read(vaultDir, `${TREE}/問い - 何が続くか.md`)).toBe(childNote("[[枝B 続ける]]", null))

  await openNote(page, ROOT)
  await addQuestion(page, "何のために集まるか")
  await expect.poll(() => exists(vaultDir, `${TREE}/問い - 何のために集まるか.md`)).toBe(true)
  expect(read(vaultDir, `${TREE}/問い - 何のために集まるか.md`)).toBe(childNote(`[[${TREE}]]`, null))

  await openTree(page)
  await expect.poll(() => branches(page)).toContainEqual([0, "問い - 何のために集まるか"])
  await expect.poll(() => branches(page)).toContainEqual([1, "問い - 何が続くか"])
  await expect.poll(() => branches(page)).toContainEqual([3, "問い - 誰が声をかけるか"])
})

test("the command is offered on a root and on branches in a tree, and not on other notes", async ({ obsidian }) => {
  const { page } = obsidian
  for (const note of [ROOT, BRANCH_A, `${TREE}/問い - 声をかけるか.md`, "別の木/別の木.md", "別の木/別の枝.md"]) {
    await openNote(page, note)
    await expect.poll(() => offered(page, COMMAND), { message: `offered on ${note}` }).toBe(true)
  }
  for (const note of ["Welcome.md", `${TREE}/迷子 親なし.md`, `${TREE}/迷子 輪1.md`, "読書会の集客/詰まりの場所.md", "読書会の集客/Index.md"]) {
    await openNote(page, note)
    // Wait for the cache, so a false is not just a note that has not been read yet.
    await expect.poll(() => page.evaluate((p) => {
      const file = window.app.vault.getFileByPath(p)
      return file !== null && window.app.metadataCache.getFileCache(file) !== null
    }, note)).toBe(true)
    expect(await offered(page, COMMAND), `not offered on ${note}`).toBe(false)
  }
})

test("a name already used anywhere in the vault gets a number and a notice, and unsafe or long questions are cut down", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  // 読書会の集客/問い - 始まるか.md is in another folder: names are kept unique across the whole vault.
  expect(exists(vaultDir, "読書会の集客/問い - 始まるか.md")).toBe(true)

  await openNote(page, BRANCH_A)
  await addQuestion(page, "始まるか")
  await expect.poll(() => exists(vaultDir, `${TREE}/問い - 始まるか 2.md`)).toBe(true)
  expect(exists(vaultDir, `${TREE}/問い - 始まるか.md`)).toBe(false)
  await expect(page.locator(".notice", { hasText: 'so the new note is "問い - 始まるか 2"' })).toBeVisible()
  expect(read(vaultDir, `${TREE}/問い - 始まるか 2.md`)).toBe(childNote("[[枝A 集める]]", 30))

  await addQuestion(page, 'a/b:c*d?"e<f>g|h#i^j[k]l\\m?')
  // Neighbouring replacements (?" here) leave one space, and the name was not cut, so nothing is added to the body.
  await expect.poll(() => exists(vaultDir, `${TREE}/問い - a b c d e f g h i j k l m.md`)).toBe(true)
  expect(read(vaultDir, `${TREE}/問い - a b c d e f g h i j k l m.md`)).toBe(childNote("[[枝A 集める]]", 40))

  await addQuestion(page, "あ".repeat(100))
  await expect.poll(() => exists(vaultDir, `${TREE}/問い - ${"あ".repeat(80)}.md`)).toBe(true)
  // The name keeps 80 characters; the whole question goes right after the frontmatter.
  expect(read(vaultDir, `${TREE}/問い - ${"あ".repeat(80)}.md`)).toBe(childNote("[[枝A 集める]]", 50, "あ".repeat(100)))
})

test("when another note shares the parent's name, the new note's parent carries its path", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  await page.evaluate(async () => {
    await window.app.vault.createFolder("別フォルダ")
    await window.app.vault.create("別フォルダ/枝A 集める.md", "A plain note that happens to share the name.\n")
  })

  await openNote(page, BRANCH_A)
  await addQuestion(page, "どこで告知するか")
  await expect.poll(() => exists(vaultDir, `${TREE}/問い - どこで告知するか.md`)).toBe(true)
  expect(read(vaultDir, `${TREE}/問い - どこで告知するか.md`)).toBe(childNote(`[[${TREE}/枝A 集める]]`, 30))

  await openTree(page)
  await expect.poll(() => branches(page)).toContainEqual([1, "問い - どこで告知するか"])
  const unmarked = panel(page).locator(".issue-tree-branch-self", { hasText: "問い - どこで告知するか" }).locator(".issue-tree-ambiguous")
  await expect(unmarked).toHaveCount(0)
})

test("the + on a branch in the panel adds under that branch, without opening it", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  await openNote(page, ROOT)
  await openTree(page)

  const row = panel(page).locator(".issue-tree-branch-self", { hasText: "枝B 続ける" }).first()
  await row.hover()
  await row.locator(".issue-tree-add-child").click()
  await expect(modal(page)).toContainText('same folder as "枝B 続ける"')
  expect(await activeFile(page)).toBe(ROOT)

  await input(page).fill("何が続くか")
  await expect(modal(page).locator(".issue-tree-add-child-preview")).toHaveText(`Creates ${TREE}/問い - 何が続くか.md`)
  await modal(page).getByRole("button", { name: "Add", exact: true }).click()
  await expect.poll(() => exists(vaultDir, `${TREE}/問い - 何が続くか.md`)).toBe(true)
  expect(read(vaultDir, `${TREE}/問い - 何が続くか.md`)).toBe(childNote("[[枝B 続ける]]", null))
  expect(await activeFile(page)).toBe(ROOT)
})

test("the + at the end of the trail adds right under the root", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  await openNote(page, `${TREE}/問い - 声をかけるか.md`)
  await openTree(page)

  await panel(page).locator(".issue-tree-breadcrumb .issue-tree-add-child").click()
  await expect(modal(page)).toContainText(`same folder as "${TREE}"`)
  await input(page).fill("何のために集まるか")
  await input(page).press("Enter")
  await expect.poll(() => exists(vaultDir, `${TREE}/問い - 何のために集まるか.md`)).toBe(true)
  expect(read(vaultDir, `${TREE}/問い - 何のために集まるか.md`)).toBe(childNote(`[[${TREE}]]`, null))
  await openNote(page, ROOT)
  await expect.poll(() => branches(page)).toContainEqual([0, "問い - 何のために集まるか"])
})
