import fs from "node:fs"
import path from "node:path"
import { expect, test } from "../fixtures"
import { openNote, snapshotNotes } from "../obsidian/notes"
import { activeBranch, activeFile, branches, crumbs, openTree, panel } from "../obsidian/panel"

// e2e/fixtures/vault/週末の勉強会/: a parent-link tree, as [depth, name].
const TREE = "週末の勉強会"
const ROOT = `${TREE}/${TREE}.md`
const FIXTURE_TREE: [number, string][] = [
  [0, "枝A 集める"],
  [1, "問い - いつ出すか"],
  [1, "問い - 誰に届けるか"],
  [0, "枝B 続ける"],
  [1, "問い - 2回目に来るか"],
  [2, "問い - 声をかけるか"],
  [1, "問い - 10回目に来るか"],
  [0, "資料 メモ"],
]

const read = (vaultDir: string, note: string) => fs.readFileSync(path.join(vaultDir, note), "utf8")
const orphanBox = (page: Parameters<typeof panel>[0]) => panel(page).locator(".issue-tree-orphan")

test("open-tree nests the branches by parent and orders siblings by order, then by name", async ({ obsidian }) => {
  const { page } = obsidian
  await openNote(page, ROOT)
  await openTree(page)

  await expect.poll(() => branches(page)).toEqual(FIXTURE_TREE)
  // The panel lives in the sidebar, not in place of the note.
  expect(await activeFile(page)).toBe(ROOT)
  await expect.poll(() => crumbs(page)).toEqual([TREE])
  await expect.poll(() => activeBranch(page)).toEqual([])
})

test("opening a branch note highlights it and shows the trail from the root", async ({ obsidian }) => {
  const { page } = obsidian
  await openNote(page, ROOT)
  await openTree(page)

  await openNote(page, `${TREE}/問い - 声をかけるか.md`)
  await expect.poll(() => activeBranch(page)).toEqual(["問い - 声をかけるか"])
  await expect.poll(() => crumbs(page)).toEqual([TREE, "枝B 続ける", "問い - 2回目に来るか", "問い - 声をかけるか"])
})

test("clicking a branch or a crumb opens its note", async ({ obsidian }) => {
  const { page } = obsidian
  await openNote(page, ROOT)
  await openTree(page)

  await panel(page).locator(".issue-tree-branch-self", { hasText: "問い - 誰に届けるか" }).click()
  await expect.poll(() => activeFile(page)).toBe(`${TREE}/問い - 誰に届けるか.md`)
  await expect.poll(() => crumbs(page)).toEqual([TREE, "枝A 集める", "問い - 誰に届けるか"])

  await panel(page).locator(".issue-tree-crumb", { hasText: TREE }).click()
  await expect.poll(() => activeFile(page)).toBe(ROOT)
})

test("an outside change to parent or order updates the open panel", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  await openNote(page, ROOT)
  await openTree(page)
  await expect.poll(() => branches(page)).toEqual(FIXTURE_TREE)

  const memo = path.join(vaultDir, TREE, "資料 メモ.md")
  fs.writeFileSync(memo, read(vaultDir, `${TREE}/資料 メモ.md`).replace('parent: "[[週末の勉強会]]"\n', 'parent: "[[週末の勉強会]]"\norder: 5\n'))
  const tenth = path.join(vaultDir, TREE, "問い - 10回目に来るか.md")
  fs.writeFileSync(tenth, read(vaultDir, `${TREE}/問い - 10回目に来るか.md`).replace("[[枝B 続ける]]", "[[枝A 集める]]"))
  fs.writeFileSync(
    path.join(vaultDir, TREE, "問い - 誰が来るか.md"),
    // A link to a heading still points at the note.
    '---\ntype: issue-tree\nparent: "[[枝A 集める#前提]]"\norder: 15\n---\n',
  )

  await expect
    .poll(() => branches(page))
    .toEqual([
      [0, "資料 メモ"],
      [0, "枝A 集める"],
      [1, "問い - いつ出すか"],
      [1, "問い - 誰が来るか"],
      [1, "問い - 誰に届けるか"],
      [1, "問い - 10回目に来るか"],
      [0, "枝B 続ける"],
      [1, "問い - 2回目に来るか"],
      [2, "問い - 声をかけるか"],
    ])
  // Still the same panel: it was not closed and reopened.
  expect(await page.evaluate(() => window.app.workspace.getLeavesOfType("issue-tree-view").length)).toBe(1)
})

test("renaming a branch in Obsidian rewrites its children's parent and keeps the tree", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  expect(await page.evaluate(() => window.app.vault.getConfig("alwaysUpdateLinks"))).toBe(true)
  await openNote(page, ROOT)
  await openTree(page)
  await expect.poll(() => branches(page)).toEqual(FIXTURE_TREE)

  await page.evaluate(async (tree) => {
    const file = window.app.vault.getFileByPath(`${tree}/枝A 集める.md`)
    if (!file) throw new Error("no branch to rename")
    await window.app.fileManager.renameFile(file, `${tree}/枝A 人を集める.md`)
  }, TREE)

  for (const child of ["問い - いつ出すか", "問い - 誰に届けるか"]) {
    await expect
      .poll(() => read(vaultDir, `${TREE}/${child}.md`), { message: `${child} points at the new name` })
      .toContain('parent: "[[枝A 人を集める]]"\n')
  }
  await expect
    .poll(() => branches(page))
    .toEqual(FIXTURE_TREE.map(([depth, name]) => [depth, name === "枝A 集める" ? "枝A 人を集める" : name]))
})

test("deleting a branch drops its descendants, and opening its child shows a branch without a parent", async ({ obsidian }) => {
  const { page } = obsidian
  await openNote(page, ROOT)
  await openTree(page)
  await expect.poll(() => branches(page)).toEqual(FIXTURE_TREE)

  await page.evaluate(async (tree) => {
    const file = window.app.vault.getFileByPath(`${tree}/枝B 続ける.md`)
    if (!file) throw new Error("no branch to delete")
    await window.app.vault.delete(file)
  }, TREE)
  await expect.poll(() => branches(page)).toEqual([
    [0, "枝A 集める"],
    [1, "問い - いつ出すか"],
    [1, "問い - 誰に届けるか"],
    [0, "資料 メモ"],
  ])

  await openNote(page, `${TREE}/問い - 2回目に来るか.md`)
  await expect(orphanBox(page)).toContainText("Branch without a parent")
  await expect(orphanBox(page)).toContainText("[[枝B 続ける]]")
  await expect.poll(() => branches(page)).toEqual([[0, "問い - 2回目に来るか"], [1, "問い - 声をかけるか"]])
  await expect.poll(() => activeBranch(page)).toEqual(["問い - 2回目に来るか"])
})

test("a note without parent and a loop of parents show as branches without a parent, without hanging", async ({ obsidian }) => {
  const { page } = obsidian
  await openNote(page, `${TREE}/迷子 親なし.md`)
  await openTree(page)
  await expect(orphanBox(page)).toContainText("This note has no parent.")
  await expect.poll(() => branches(page)).toEqual([[0, "迷子 親なし"]])

  await openNote(page, `${TREE}/迷子 輪1.md`)
  await expect(orphanBox(page)).toContainText("Its parents go round in a loop.")
  await expect.poll(() => branches(page)).toEqual([[0, "迷子 輪1"], [1, "迷子 輪2"]])

  await openNote(page, ROOT)
  await expect.poll(() => branches(page)).toEqual(FIXTURE_TREE)
})

test("a second note with the parent's name marks the children as having an ambiguous parent", async ({ obsidian }) => {
  const { page } = obsidian
  await openNote(page, ROOT)
  await openTree(page)
  await expect(panel(page).locator(".issue-tree-ambiguous")).toHaveCount(0)

  await page.evaluate(async () => {
    await window.app.vault.createFolder("別フォルダ")
    await window.app.vault.create("別フォルダ/枝A 集める.md", "A plain note that happens to share the name.\n")
  })

  const marked = panel(page).locator(".issue-tree-branch-self:has(.issue-tree-ambiguous) .issue-tree-name")
  await expect.poll(() => marked.allTextContents()).toEqual(["問い - いつ出すか", "問い - 誰に届けるか"])
  // Obsidian still resolves [[枝A 集める]] to the note in the child's own folder, so the tree keeps its shape.
  await expect.poll(() => branches(page)).toEqual(FIXTURE_TREE)
  expect(await page.evaluate(() =>
    window.app.metadataCache.getFirstLinkpathDest("枝A 集める", "週末の勉強会/問い - いつ出すか.md")?.path,
  )).toBe(`${TREE}/枝A 集める.md`)
})

test("with two roots in the vault, the panel shows only the open note's tree", async ({ obsidian }) => {
  const { page } = obsidian
  await openNote(page, "別の木/別の枝.md")
  await openTree(page)
  await expect.poll(() => branches(page)).toEqual([[0, "別の枝"]])
  await expect.poll(() => crumbs(page)).toEqual(["別の木", "別の枝"])

  await openNote(page, `${TREE}/資料 メモ.md`)
  await expect.poll(() => branches(page)).toEqual(FIXTURE_TREE)
})

test("a note outside every tree says so, and a Longform scene suggests importing", async ({ obsidian }) => {
  const { page } = obsidian
  await openNote(page, "Welcome.md")
  await openTree(page)
  await expect(panel(page).locator(".issue-tree-message")).toContainText("root: true")
  await expect(panel(page).locator(".issue-tree-branch-self")).toHaveCount(0)

  await openNote(page, "読書会の集客/詰まりの場所.md")
  await expect(orphanBox(page)).toContainText("Branch without a parent")
  await expect(orphanBox(page).locator(".issue-tree-import-button")).toHaveText("Import Longform tree")
  await openNote(page, "読書会の集客/Index.md")
  await expect(panel(page).locator(".issue-tree-message")).toContainText("root: true")
  await expect(orphanBox(page).locator(".issue-tree-import-button")).toHaveText("Import Longform tree")
  await orphanBox(page).locator(".issue-tree-import-button").click()
  await expect(page.locator(".modal.issue-tree-import")).toBeVisible()
})

test("viewing the tree does not rewrite any note", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  const before = snapshotNotes(vaultDir)
  expect(Object.keys(before)).toContain(path.join(TREE, `${TREE}.md`))

  await openNote(page, ROOT)
  await openTree(page)
  await panel(page).locator(".issue-tree-branch-self", { hasText: "問い - 声をかけるか" }).click()
  await expect.poll(() => activeFile(page)).toBe(`${TREE}/問い - 声をかけるか.md`)
  await panel(page).locator(".issue-tree-crumb", { hasText: TREE }).click()
  await expect.poll(() => activeFile(page)).toBe(ROOT)
  for (const note of [`${TREE}/迷子 輪1.md`, "別の木/別の枝.md", "読書会の集客/木の全体.md", "Welcome.md"]) {
    await openNote(page, note)
  }
  // Give a debounced write, if anything scheduled one, time to land.
  await page.waitForTimeout(2_500)

  expect(snapshotNotes(vaultDir)).toEqual(before)
})
