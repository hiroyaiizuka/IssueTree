import fs from "node:fs"
import path from "node:path"
import type { Page } from "@playwright/test"
import { expect, test } from "../fixtures"
import { openNote, snapshotNotes } from "../obsidian/notes"
import { branches, crumbs, offered, openTree, runCommand } from "../obsidian/panel"

// e2e/fixtures/vault/読書会の集客/: a Longform index whose notes have no parent yet.
const TREE = "読書会の集客"
const INDEX = `${TREE}/Index.md`
const ROOT = `${TREE}/${TREE}.md`
const COMMAND = "import-longform-tree"
const IMPORTED_TREE: [number, string][] = [
  [0, "木の全体"],
  [0, "枝0 何を回すか"],
  [1, "詰まりの場所"],
  [1, "告知の実務タスク"],
  [0, "枝1 改善のループ"],
  [1, "問い - 始まるか"],
  [1, "問い - 数字は届くか"],
  [1, "施策の表の子"],
  [0, "資料1 調査レポート"],
]

const modal = (page: Page) => page.locator(".modal.issue-tree-import")
const button = (page: Page, text: string) => modal(page).getByRole("button", { name: text, exact: true })
const read = (vaultDir: string, note: string) => fs.readFileSync(path.join(vaultDir, note), "utf8")
const exists = (vaultDir: string, note: string) => fs.existsSync(path.join(vaultDir, note))
const today = () => new Date().toLocaleDateString("sv-SE")

/** A note's text with keys appended to the end of its frontmatter, as processFrontMatter adds new keys. */
function withKeys(text: string, keys: string): string {
  const end = text.indexOf("\n---\n", 4) + 1
  return `${text.slice(0, end)}${keys}${text.slice(end)}`
}

async function importTree(page: Page): Promise<void> {
  await expect(button(page, "Import")).toBeEnabled()
  await button(page, "Import").click()
  await expect(modal(page).locator(".issue-tree-import-finished")).toBeVisible()
}

test("the preview lists what would change, and closing it writes nothing", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  const before = snapshotNotes(vaultDir)

  await openNote(page, INDEX)
  await runCommand(page, COMMAND)
  await expect(modal(page)).toBeVisible()
  await expect(modal(page).locator("input[type=text]")).toHaveValue(TREE)
  await expect(modal(page).locator(".issue-tree-import-root")).toContainText(ROOT)
  const writes = modal(page).locator(".issue-tree-import-writes li")
  await expect(writes).toHaveCount(9)
  await expect(writes.filter({ hasText: "詰まりの場所" })).toContainText('parent: "[[枝0 何を回すか]]"、order: 10')
  await expect(writes.filter({ hasText: "資料1 調査レポート" })).toContainText("order: 40、type: issue-tree")
  await expect(writes.filter({ hasText: "施策の表の子" })).toContainText('parent: "[[枝1 改善のループ]]"、order: 30')
  await expect(writes.filter({ hasText: "施策の表の子" })).toContainText("施策の表")
  const skipped = modal(page).locator(".issue-tree-import-skipped li")
  await expect(skipped).toHaveText([
    /^施策の表：its type is "table"/,
    /^無いノート：listed in scenes, but there is no such note/,
    /^詰まりの場所：listed again in scenes/,
  ])

  await button(page, "Close").click()
  await expect(modal(page)).toHaveCount(0)
  // The command is offered on a note listed in scenes, too, and closing that preview writes nothing either.
  await openNote(page, `${TREE}/問い - 始まるか.md`)
  await runCommand(page, COMMAND)
  await expect(modal(page)).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(modal(page)).toHaveCount(0)
  await page.waitForTimeout(1_000)

  expect(snapshotNotes(vaultDir)).toEqual(before)
})

test("importing adds only parent, order and a missing type, creates the root last, and leaves Index.md alone", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  const before = snapshotNotes(vaultDir)

  await openNote(page, `${TREE}/木の全体.md`)
  await runCommand(page, COMMAND)
  await importTree(page)
  await expect(modal(page)).toContainText("9 branches have no hypothesis yet")
  await button(page, "Close").click()

  const expected: Record<string, string> = {
    "木の全体": 'parent: "[[読書会の集客]]"\norder: 10\n',
    "枝0 何を回すか": 'parent: "[[読書会の集客]]"\norder: 20\n',
    "詰まりの場所": 'parent: "[[枝0 何を回すか]]"\norder: 10\n',
    "告知の実務タスク": 'parent: "[[枝0 何を回すか]]"\norder: 20\n',
    "枝1 改善のループ": 'parent: "[[読書会の集客]]"\norder: 30\n',
    "問い - 始まるか": 'parent: "[[枝1 改善のループ]]"\norder: 10\n',
    "問い - 数字は届くか": 'parent: "[[枝1 改善のループ]]"\norder: 20\n',
    "施策の表の子": 'parent: "[[枝1 改善のループ]]"\norder: 30\n',
    "資料1 調査レポート": 'parent: "[[読書会の集客]]"\norder: 40\ntype: issue-tree\n',
  }
  for (const [name, keys] of Object.entries(expected)) {
    const note = `${TREE}/${name}.md`
    await expect.poll(() => read(vaultDir, note), { message: note }).toBe(withKeys(before[path.join(TREE, `${name}.md`)]!.content, keys))
  }
  for (const untouched of [INDEX, `${TREE}/施策の表.md`, `${TREE}/メモ 下書き.md`]) {
    const after = fs.statSync(path.join(vaultDir, untouched))
    expect(read(vaultDir, untouched), untouched).toBe(before[path.join(...untouched.split("/"))]!.content)
    expect(after.mtimeMs, untouched).toBe(before[path.join(...untouched.split("/"))]!.mtimeMs)
  }
  expect(read(vaultDir, ROOT)).toBe(
    `---\ntype: issue-tree\nroot: true\nstatus: draft\ncanonical: false\nnormative: false\nupdated: ${today()}\n---\n`,
  )

  await openTree(page)
  await openNote(page, `${TREE}/問い - 数字は届くか.md`)
  await expect.poll(() => branches(page)).toEqual(IMPORTED_TREE)
  await expect.poll(() => crumbs(page)).toEqual([TREE, "枝1 改善のループ", "問い - 数字は届くか"])
})

test("running it again writes nothing and keeps a single root", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  await openNote(page, INDEX)
  await runCommand(page, COMMAND)
  await importTree(page)
  await button(page, "Close").click()
  await expect.poll(() => exists(vaultDir, ROOT)).toBe(true)

  // Let the metadata cache read what the import wrote.
  await expect.poll(() => page.evaluate((root) => {
    const file = window.app.vault.getFileByPath(root)
    return file ? window.app.metadataCache.getFileCache(file)?.frontmatter?.root ?? null : null
  }, ROOT)).toBe(true)
  const before = snapshotNotes(vaultDir)
  await runCommand(page, COMMAND)
  await expect(modal(page).locator(".issue-tree-import-done")).toHaveText("Already imported. Nothing to write.")
  await expect(button(page, "Import")).toHaveCount(0)
  await button(page, "Close").click()
  await page.waitForTimeout(1_000)
  expect(snapshotNotes(vaultDir)).toEqual(before)
  expect(fs.readdirSync(path.join(vaultDir, TREE)).filter((name) => name.startsWith(TREE))).toEqual([`${TREE}.md`])
})

test("an import that stopped half way finishes from where it stopped, with one root", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  // As if the first run wrote two notes and then stopped before the root.
  for (const [name, keys] of [["木の全体", 'parent: "[[読書会の集客]]"\norder: 10\n'], ["枝0 何を回すか", 'parent: "[[読書会の集客]]"\norder: 20\n']]) {
    const file = path.join(vaultDir, TREE, `${name}.md`)
    fs.writeFileSync(file, withKeys(fs.readFileSync(file, "utf8"), keys!))
  }
  const halfWay = snapshotNotes(vaultDir)

  await openNote(page, `${TREE}/告知の実務タスク.md`)
  await expect.poll(() => page.evaluate(() => {
    const file = window.app.vault.getFileByPath("読書会の集客/木の全体.md")
    return file ? window.app.metadataCache.getFileCache(file)?.frontmatter?.parent ?? null : null
  })).toBe("[[読書会の集客]]")
  await runCommand(page, COMMAND)
  await expect(modal(page)).toContainText(`Continuing an earlier import (root note "${TREE}")`)
  await expect(modal(page).locator(".issue-tree-import-writes li")).toHaveCount(7)
  await expect(modal(page).locator(".issue-tree-import-imported")).toContainText("2 notes")
  await expect(button(page, "Import as a new tree")).toBeVisible()
  await importTree(page)
  await button(page, "Close").click()

  expect(read(vaultDir, `${TREE}/木の全体.md`)).toBe(halfWay[path.join(TREE, "木の全体.md")]!.content)
  expect(fs.readdirSync(path.join(vaultDir, TREE)).filter((name) => name.startsWith(TREE))).toEqual([`${TREE}.md`])
  await openTree(page)
  await expect.poll(() => branches(page)).toEqual(IMPORTED_TREE)
})

test("a note it cannot read is left as it is and reported, and the rest is imported", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  const broken = path.join(vaultDir, TREE, "資料1 調査レポート.md")
  fs.writeFileSync(broken, "---\nstatus: [draft\nupdated: 2026-11-21\n---\n\n本文\n")
  const before = fs.readFileSync(broken, "utf8")

  await openNote(page, INDEX)
  await runCommand(page, COMMAND)
  await importTree(page)
  await expect(modal(page)).toContainText("8 branches have no hypothesis yet")
  await expect(modal(page).locator(".issue-tree-import-problem")).toContainText("資料1 調査レポート")
  await button(page, "Close").click()

  expect(fs.readFileSync(broken, "utf8")).toBe(before)
  expect(exists(vaultDir, ROOT)).toBe(true)
})

test("a note with the title's name elsewhere gets \" 2\" in the field, and a taken name cannot be imported", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  await page.evaluate(async (tree) => {
    await window.app.vault.createFolder("アーカイブ")
    await window.app.vault.create(`アーカイブ/${tree}.md`, "An old note with the same name.\n")
  }, TREE)
  const before = snapshotNotes(vaultDir)

  await openNote(page, INDEX)
  await runCommand(page, COMMAND)
  const field = modal(page).locator("input[type=text]")
  await expect(field).toHaveValue(`${TREE} 2`)
  await expect(button(page, "Import")).toBeEnabled()

  await field.fill("welcome")
  await expect(modal(page).locator(".issue-tree-import-problem")).toContainText('A note named "welcome" already exists')
  await expect(button(page, "Import")).toBeDisabled()
  await button(page, "Import").click({ force: true })
  await page.waitForTimeout(1_000)
  expect(snapshotNotes(vaultDir)).toEqual(before)

  await field.fill("読書会の木")
  await expect(button(page, "Import")).toBeEnabled()
  await expect(modal(page).locator(".issue-tree-import-writes li").first()).toContainText('parent: "[[読書会の木]]"')
})

test("the command is offered only on a scenes index and the notes it lists", async ({ obsidian }) => {
  const { page } = obsidian
  await openNote(page, `${TREE}/詰まりの場所.md`)
  await expect.poll(() => offered(page, COMMAND)).toBe(true)
  for (const note of ["Welcome.md", "原稿/Index.md", `${TREE}/メモ 下書き.md`, "週末の勉強会/枝A 集める.md"]) {
    await openNote(page, note)
    expect(await offered(page, COMMAND), note).toBe(false)
  }
})
