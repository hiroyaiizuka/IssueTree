import fs from "node:fs"
import path from "node:path"
import type { Page } from "@playwright/test"
import { expect, test } from "../fixtures"
import { openNote, snapshotNotes } from "../obsidian/notes"
import { branches, openTree, panel } from "../obsidian/panel"
import { PLUGIN_ID } from "../obsidian/paths"

// e2e/fixtures/vault/週末の勉強会/:
// 枝A 集める (order 10) > 問い - いつ出すか (10), 問い - 誰に届けるか (20)
// 枝B 続ける (order 20) > 問い - 2回目に来るか > 問い - 声をかけるか; 問い - 10回目に来るか (no order)
// 資料 メモ (no order)
const TREE = "週末の勉強会"
const ROOT = `${TREE}/${TREE}.md`
const note = (name: string) => `${TREE}/${name}.md`
const read = (vaultDir: string, name: string) => fs.readFileSync(path.join(vaultDir, note(name)), "utf8")
const selectedRow = (page: Page) => panel(page).locator(".issue-tree-selected .issue-tree-name")

/** Opens the note, then brings the panel to the front so that its keys work, with that branch chosen. */
async function chooseInPanel(page: Page, name: string): Promise<void> {
  await openNote(page, note(name))
  await openTree(page)
  await expect(selectedRow(page)).toHaveText(name)
}

/** The rows the panel shows, as [depth, name]: branches inside a collapsed branch are left out. */
function visibleBranches(page: Page): Promise<[number, string][]> {
  return panel(page).evaluate((root) =>
    Array.from(root.querySelectorAll<HTMLElement>(".issue-tree-branch-self"))
      .filter((self) => self.offsetParent !== null)
      .map((self) => {
        let depth = 0
        for (let el = self.parentElement; el && el !== root; el = el.parentElement) {
          if (el.classList.contains("tree-item-children")) depth += 1
        }
        return [depth, self.querySelector(".issue-tree-name")?.textContent ?? ""] as [number, string]
      }),
  )
}

async function createNote(page: Page, name: string, content: string): Promise<void> {
  await page.evaluate(async ([p, c]) => {
    await window.app.vault.create(p, c)
  }, [note(name), content] as const)
}

/** A plain branch note under parent, as the fixture writes them. */
function branchNote(parent: string, order: number): string {
  return `---\ntype: issue-tree\nstatus: draft\ncanonical: false\nnormative: false\nupdated: 2026-11-21\nparent: "[[${parent}]]"\norder: ${order}\n---\n\n## 結論\n\n- （まだ無い）\n`
}

/** Waits long enough for a stray write to land, then checks that only the named notes changed. */
async function expectOnlyWritten(page: Page, vaultDir: string, before: ReturnType<typeof snapshotNotes>, written: string[]): Promise<void> {
  await page.waitForTimeout(1_500)
  const after = snapshotNotes(vaultDir)
  expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort())
  const writtenFiles = written.map((name) => path.join(TREE, `${name}.md`))
  for (const [file, state] of Object.entries(after)) {
    if (writtenFiles.includes(file)) expect(state.content, `${file} is written`).not.toBe(before[file]?.content)
    else expect(state, `${file} is untouched`).toEqual(before[file])
  }
}

test("Alt+Down writes only the moved branch's order, halfway between its new neighbours, and keeps it chosen", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  await createNote(page, "問い - どこで出すか", branchNote("枝A 集める", 30))
  await openNote(page, ROOT)
  await openTree(page)
  await expect.poll(() => branches(page)).toContainEqual([1, "問い - どこで出すか"])
  const before = snapshotNotes(vaultDir)
  const original = read(vaultDir, "問い - いつ出すか")

  await chooseInPanel(page, "問い - いつ出すか")
  await page.keyboard.press("Alt+ArrowDown")

  await expect.poll(() => read(vaultDir, "問い - いつ出すか")).toBe(original.replace("order: 10", "order: 25"))
  await expect.poll(async () => (await branches(page)).slice(0, 4)).toEqual([
    [0, "枝A 集める"],
    [1, "問い - 誰に届けるか"],
    [1, "問い - いつ出すか"],
    [1, "問い - どこで出すか"],
  ])
  await expect(selectedRow(page)).toHaveText("問い - いつ出すか")
  await expectOnlyWritten(page, vaultDir, before, ["問い - いつ出すか"])
})

test("moving the first sibling up, indenting it, outdenting a branch right under the root, or any move with the root open writes nothing", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  const before = snapshotNotes(vaultDir)

  await chooseInPanel(page, "枝A 集める")
  for (const key of ["Alt+ArrowUp", "Tab", "Shift+Tab"]) await page.keyboard.press(key)
  await chooseInPanel(page, "問い - いつ出すか")
  for (const key of ["Alt+ArrowUp", "Tab"]) await page.keyboard.press(key)
  await chooseInPanel(page, "資料 メモ")
  await page.keyboard.press("Alt+ArrowDown")

  // The root is not a row: with the root note open no branch is chosen, so nothing moves.
  await openNote(page, ROOT)
  await openTree(page)
  await expect(selectedRow(page)).toHaveCount(0)
  for (const key of ["Alt+ArrowUp", "Alt+ArrowDown", "Tab", "Shift+Tab"]) await page.keyboard.press(key)

  await expectOnlyWritten(page, vaultDir, before, [])
  await expect.poll(() => branches(page)).toEqual([
    [0, "枝A 集める"],
    [1, "問い - いつ出すか"],
    [1, "問い - 誰に届けるか"],
    [0, "枝B 続ける"],
    [1, "問い - 2回目に来るか"],
    [2, "問い - 声をかけるか"],
    [1, "問い - 10回目に来るか"],
    [0, "資料 メモ"],
  ])
})

test("next to a sibling without order, the siblings are renumbered 10, 20, 30 after saying how many notes are written", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  const before = snapshotNotes(vaultDir)
  const originals = Object.fromEntries(["枝A 集める", "枝B 続ける", "資料 メモ"].map((name) => [name, read(vaultDir, name)]))

  await chooseInPanel(page, "枝A 集める")
  await page.keyboard.press("Alt+ArrowDown")

  await expect(page.locator(".notice", { hasText: `Writing order to 3 notes under "${TREE}", renumbered 10, 20, 30` })).toBeVisible()
  await expect.poll(() => read(vaultDir, "枝A 集める")).toBe(originals["枝A 集める"]?.replace("order: 10", "order: 20"))
  await expect.poll(() => read(vaultDir, "枝B 続ける")).toBe(originals["枝B 続ける"]?.replace("order: 20", "order: 10"))
  await expect.poll(() => read(vaultDir, "資料 メモ")).toBe(originals["資料 メモ"]?.replace('parent: "[[週末の勉強会]]"\n', 'parent: "[[週末の勉強会]]"\norder: 30\n'))
  await expect.poll(async () => (await branches(page)).filter(([depth]) => depth === 0)).toEqual([
    [0, "枝B 続ける"],
    [0, "枝A 集める"],
    [0, "資料 メモ"],
  ])
  await expect(selectedRow(page)).toHaveText("枝A 集める")
  await expectOnlyWritten(page, vaultDir, before, ["枝A 集める", "枝B 続ける", "資料 メモ"])
})

test("Tab puts the branch at the end of the children of the sibling above, and its descendants move without being written", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  const before = snapshotNotes(vaultDir)
  const memo = read(vaultDir, "資料 メモ")
  const branchB = read(vaultDir, "枝B 続ける")

  // 枝B's children have no order, so 資料 メモ gets none and sits among them by name.
  await chooseInPanel(page, "資料 メモ")
  await page.keyboard.press("Tab")
  await expect.poll(() => read(vaultDir, "資料 メモ")).toBe(memo.replace('parent: "[[週末の勉強会]]"', 'parent: "[[枝B 続ける]]"'))
  await expect(selectedRow(page)).toHaveText("資料 メモ")

  // 枝A's children all have order, so 枝B goes last with the largest plus 10, its whole subtree with it.
  await chooseInPanel(page, "枝B 続ける")
  await page.keyboard.press("Tab")
  await expect.poll(() => read(vaultDir, "枝B 続ける")).toBe(branchB.replace('parent: "[[週末の勉強会]]"\norder: 20', 'parent: "[[枝A 集める]]"\norder: 30'))
  await expect.poll(async () => (await branches(page)).slice(0, 4)).toEqual([
    [0, "枝A 集める"],
    [1, "問い - いつ出すか"],
    [1, "問い - 誰に届けるか"],
    [1, "枝B 続ける"],
  ])
  // Under 枝B the children without order sit by name.
  const below = (await branches(page)).slice(4)
  expect(below).toHaveLength(4)
  for (const row of [[2, "問い - 2回目に来るか"], [3, "問い - 声をかけるか"], [2, "問い - 10回目に来るか"], [2, "資料 メモ"]]) {
    expect(below).toContainEqual(row)
  }
  await expect(selectedRow(page)).toHaveText("枝B 続ける")
  await expectOnlyWritten(page, vaultDir, before, ["資料 メモ", "枝B 続ける"])
})

test("Shift+Tab makes the branch the next sibling of its parent", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  const before = snapshotNotes(vaultDir)
  const original = read(vaultDir, "問い - いつ出すか")

  await chooseInPanel(page, "問い - いつ出すか")
  await page.keyboard.press("Shift+Tab")

  await expect.poll(() => read(vaultDir, "問い - いつ出すか")).toBe(original.replace('parent: "[[枝A 集める]]"\norder: 10', `parent: "[[${TREE}]]"\norder: 15`))
  await expect.poll(() => branches(page)).toEqual([
    [0, "枝A 集める"],
    [1, "問い - 誰に届けるか"],
    [0, "問い - いつ出すか"],
    [0, "枝B 続ける"],
    [1, "問い - 2回目に来るか"],
    [2, "問い - 声をかけるか"],
    [1, "問い - 10回目に来るか"],
    [0, "資料 メモ"],
  ])
  await expect(selectedRow(page)).toHaveText("問い - いつ出すか")
  await expectOnlyWritten(page, vaultDir, before, ["問い - いつ出すか"])
})

// The cache lags behind the writes by a timing that differs from run to run, so this runs a few times.
for (const round of [1, 2, 3]) {
  test(`pressing Alt+Down three times in a row never gives two siblings the same order (round ${round})`, async ({ obsidian }) => {
    const { page, vaultDir } = obsidian
    await createNote(page, "問い - 何を話すか", branchNote("枝A 集める", 30))
    await createNote(page, "問い - どこでやるか", branchNote("枝A 集める", 40))
    await openNote(page, ROOT)
    await openTree(page)
    await expect.poll(() => branches(page)).toContainEqual([1, "問い - どこでやるか"])
    const before = snapshotNotes(vaultDir)
    const original = read(vaultDir, "問い - いつ出すか")

    await chooseInPanel(page, "問い - いつ出すか")
    // Without waiting between presses: each move must see the order the one before it wrote.
    await page.keyboard.press("Alt+ArrowDown")
    await page.keyboard.press("Alt+ArrowDown")
    await page.keyboard.press("Alt+ArrowDown")

    await expect.poll(() => read(vaultDir, "問い - いつ出すか")).toBe(original.replace("order: 10", "order: 50"))
    await expect.poll(async () => (await branches(page)).slice(0, 5)).toEqual([
      [0, "枝A 集める"],
      [1, "問い - 誰に届けるか"],
      [1, "問い - 何を話すか"],
      [1, "問い - どこでやるか"],
      [1, "問い - いつ出すか"],
    ])
    await expectOnlyWritten(page, vaultDir, before, ["問い - いつ出すか"])
  })
}

test("every move and undo keeps the other keys, their order and the body; undo and redo walk the moves back and forth", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  const name = "問い - 前日に送るか"
  const original = [
    "---",
    "type: issue-tree",
    "status: draft",
    "canonical: false",
    "normative: false",
    "updated: 2026-11-21",
    'parent: "[[枝A 集める]]"',
    "order: 30",
    "hypothesis: 前日に案内を送ると、2 回目も来る",
    "kill_if: 案内を 3 回送っても来る人が増えない",
    "check_by: 2026-12-20",
    "verdict: testing",
    "focus: true",
    "---",
    "",
    "## 根拠",
    "",
    "- 前回は前日に送った回だけ増えた",
    "",
  ].join("\n")
  await createNote(page, name, original)
  await openNote(page, ROOT)
  await openTree(page)
  await expect.poll(() => branches(page)).toContainEqual([1, name])
  const before = snapshotNotes(vaultDir)

  const placed = (parent: string, order: number) => original.replace('parent: "[[枝A 集める]]"\norder: 30', `parent: "[[${parent}]]"\norder: ${order}`)
  const moved = placed("枝A 集める", 15)
  const indented = placed("問い - いつ出すか", 10)
  const outdented = placed("枝A 集める", 15)

  await chooseInPanel(page, name)
  await page.keyboard.press("Alt+ArrowUp")
  await expect.poll(() => read(vaultDir, name)).toBe(moved)
  await page.keyboard.press("Tab")
  await expect.poll(() => read(vaultDir, name)).toBe(indented)
  await expect.poll(() => branches(page)).toContainEqual([2, name])
  await page.keyboard.press("Shift+Tab")
  await expect.poll(() => read(vaultDir, name)).toBe(outdented)
  await expect.poll(() => branches(page)).toContainEqual([1, name])

  await page.keyboard.press("ControlOrMeta+z")
  await expect.poll(() => read(vaultDir, name)).toBe(indented)
  await expect(page.locator(".notice", { hasText: `Undid the move of "${name}".` }).first()).toBeVisible()
  await page.keyboard.press("ControlOrMeta+z")
  await expect.poll(() => read(vaultDir, name)).toBe(moved)
  await page.keyboard.press("ControlOrMeta+z")
  await expect.poll(() => read(vaultDir, name)).toBe(original)
  await expect(selectedRow(page)).toHaveText(name)
  await expect.poll(async () => (await branches(page)).slice(0, 4)).toEqual([
    [0, "枝A 集める"],
    [1, "問い - いつ出すか"],
    [1, "問い - 誰に届けるか"],
    [1, name],
  ])

  await page.keyboard.press("ControlOrMeta+Shift+z")
  await expect.poll(() => read(vaultDir, name)).toBe(moved)
  await expect(page.locator(".notice", { hasText: `Redid the move of "${name}".` }).first()).toBeVisible()
  await expectOnlyWritten(page, vaultDir, before, [name])
})

test("undo stops without writing when the moved note was changed from outside after the move", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  const original = read(vaultDir, "問い - いつ出すか")

  await chooseInPanel(page, "問い - いつ出すか")
  await page.keyboard.press("Alt+ArrowDown")
  await expect.poll(() => read(vaultDir, "問い - いつ出すか")).toBe(original.replace("order: 10", "order: 30"))

  await page.evaluate(async (p) => {
    const file = window.app.vault.getFileByPath(p)
    if (!file) throw new Error(`no file at ${p}`)
    await window.app.fileManager.processFrontMatter(file, (frontmatter) => {
      frontmatter.order = 99
    })
  }, note("問い - いつ出すか"))
  const changed = original.replace("order: 10", "order: 99")
  await expect.poll(() => read(vaultDir, "問い - いつ出すか")).toBe(changed)
  const before = snapshotNotes(vaultDir)

  await openTree(page)
  await page.keyboard.press("ControlOrMeta+z")
  await expect(page.locator(".notice", { hasText: '"問い - いつ出すか" changed after the move, so nothing was written.' })).toBeVisible()
  await expectOnlyWritten(page, vaultDir, before, [])
  // The remembered moves are gone, so a second undo has nothing to do.
  await page.keyboard.press("ControlOrMeta+z")
  await expect(page.locator(".notice", { hasText: "No move in the tree to undo." })).toBeVisible()
  expect(read(vaultDir, "問い - いつ出すか")).toBe(changed)
})

test("an outside change back to the old order right after a move shows in the panel once the remembered write expires", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  const original = read(vaultDir, "問い - いつ出すか")

  await chooseInPanel(page, "問い - いつ出すか")
  await page.keyboard.press("Alt+ArrowDown")
  await expect.poll(() => read(vaultDir, "問い - いつ出すか")).toBe(original.replace("order: 10", "order: 30"))
  await expect.poll(async () => (await branches(page)).slice(1, 3)).toEqual([[1, "問い - 誰に届けるか"], [1, "問い - いつ出すか"]])

  // Put the old value back from outside at once: the panel may hold the value it wrote for a few seconds, but not longer.
  await page.evaluate(async (p) => {
    const file = window.app.vault.getFileByPath(p)
    if (!file) throw new Error(`no file at ${p}`)
    await window.app.fileManager.processFrontMatter(file, (frontmatter) => {
      frontmatter.order = 10
    })
  }, note("問い - いつ出すか"))
  await expect.poll(async () => (await branches(page)).slice(1, 3), { timeout: 15_000 }).toEqual([[1, "問い - いつ出すか"], [1, "問い - 誰に届けるか"]])
  expect(read(vaultDir, "問い - いつ出すか")).toBe(original)
})

test("collapsing hides the children, arrow keys skip them, opening a note inside expands it, and no note is written", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  const before = snapshotNotes(vaultDir)
  await openNote(page, ROOT)
  await openTree(page)

  const toggle = (name: string) => panel(page).locator(".issue-tree-branch-self", { hasText: name }).first().locator(".issue-tree-collapse")
  await toggle("枝B 続ける").click()
  await expect.poll(() => visibleBranches(page)).toEqual([
    [0, "枝A 集める"],
    [1, "問い - いつ出すか"],
    [1, "問い - 誰に届けるか"],
    [0, "枝B 続ける"],
    [0, "資料 メモ"],
  ])
  // Branches without children have no triangle to press.
  await expect(panel(page).locator(".issue-tree-collapse[data-collapse]")).toHaveCount(3)

  // With the root open nothing is chosen: Down starts at the top, and Down skips the collapsed children.
  for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowDown")
  await expect(selectedRow(page)).toHaveText("枝B 続ける")
  await page.keyboard.press("ArrowDown")
  await expect(selectedRow(page)).toHaveText("資料 メモ")
  await page.keyboard.press("ArrowUp")
  await page.keyboard.press("ArrowRight")
  await expect.poll(() => visibleBranches(page)).toContainEqual([1, "問い - 2回目に来るか"])
  await page.keyboard.press("ArrowDown")
  await expect(selectedRow(page)).toHaveText("問い - 2回目に来るか")
  // Left collapses the chosen branch; Left on a branch without children does nothing.
  await page.keyboard.press("ArrowLeft")
  await expect.poll(() => visibleBranches(page)).not.toContainEqual([2, "問い - 声をかけるか"])
  await page.keyboard.press("ArrowUp")
  await page.keyboard.press("ArrowLeft")
  await expect.poll(() => visibleBranches(page)).toEqual([
    [0, "枝A 集める"],
    [1, "問い - いつ出すか"],
    [1, "問い - 誰に届けるか"],
    [0, "枝B 続ける"],
    [0, "資料 メモ"],
  ])

  // Collapsing belongs to the view: it is kept in the view state that Obsidian saves in the workspace.
  const viewState = () => page.evaluate((type) => {
    const [leaf] = window.app.workspace.getLeavesOfType(type) as { getViewState(): { state?: { collapsed?: string[] } } }[]
    return leaf?.getViewState().state?.collapsed?.slice().sort() ?? null
  }, "issue-tree-view")
  await expect.poll(viewState).toEqual([note("問い - 2回目に来るか"), note("枝B 続ける")])
  const workspaceFile = path.join(vaultDir, ".obsidian", "workspace.json")
  await expect.poll(() => fs.existsSync(workspaceFile) && fs.readFileSync(workspaceFile, "utf8").includes(`"collapsed": [`)).toBe(true)

  // Enter opens the chosen note.
  await page.keyboard.press("ArrowDown")
  await expect(selectedRow(page)).toHaveText("資料 メモ")
  await page.keyboard.press("Enter")
  await expect.poll(() => page.evaluate(() => window.app.workspace.getActiveFile()?.path)).toBe(note("資料 メモ"))

  // Opening a note inside the collapsed branches expands its ancestors and chooses it.
  await openNote(page, note("問い - 声をかけるか"))
  await expect.poll(() => visibleBranches(page)).toContainEqual([2, "問い - 声をかけるか"])
  await expect(selectedRow(page)).toHaveText("問い - 声をかけるか")
  await expect.poll(viewState).toEqual([])

  // A view restored from saved state comes back collapsed (as after restarting Obsidian).
  await page.evaluate(async ([type, collapsed]) => {
    const [leaf] = window.app.workspace.getLeavesOfType(type) as { setViewState(state: unknown): Promise<void> }[]
    await leaf?.setViewState({ type, state: { collapsed: [collapsed] } })
  }, ["issue-tree-view", note("枝A 集める")] as const)
  await expect.poll(() => visibleBranches(page)).not.toContainEqual([1, "問い - いつ出すか"])

  await expectOnlyWritten(page, vaultDir, before, [])
})

test("the move commands are offered only where the open note can move, and move it", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  const offered = (command: string) => page.evaluate(
    (id) => window.app.commands.findCommand(id)?.checkCallback?.(true) === true,
    `${PLUGIN_ID}:${command}`,
  )
  await openNote(page, note("枝A 集める"))
  await expect.poll(() => offered("move-branch-down")).toBe(true)
  expect(await offered("move-branch-up")).toBe(false)
  expect(await offered("indent-branch")).toBe(false)
  expect(await offered("outdent-branch")).toBe(false)
  await openNote(page, ROOT)
  for (const command of ["move-branch-up", "move-branch-down", "indent-branch", "outdent-branch"]) {
    expect(await offered(command), `${command} on the root`).toBe(false)
  }

  const original = read(vaultDir, "問い - 誰に届けるか")
  await openNote(page, note("問い - 誰に届けるか"))
  await expect.poll(() => offered("outdent-branch")).toBe(true)
  await page.evaluate((id) => window.app.commands.executeCommandById(id), `${PLUGIN_ID}:outdent-branch`)
  await expect.poll(() => read(vaultDir, "問い - 誰に届けるか")).toBe(original.replace('parent: "[[枝A 集める]]"\norder: 20', `parent: "[[${TREE}]]"\norder: 15`))
})
