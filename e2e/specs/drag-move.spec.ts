import fs from "node:fs"
import path from "node:path"
import type { Page, TestInfo } from "@playwright/test"
import { expect, test } from "../fixtures"
import { openNote, snapshotNotes } from "../obsidian/notes"
import { branches, openTree, panel } from "../obsidian/panel"

// e2e/fixtures/vault/週末の勉強会/:
// 枝A 集める (order 10) > 問い - いつ出すか (10), 問い - 誰に届けるか (20)
// 枝B 続ける (order 20) > 問い - 2回目に来るか > 問い - 声をかけるか; 問い - 10回目に来るか (no order)
// 資料 メモ (no order)
const TREE = "週末の勉強会"
const ROOT = `${TREE}/${TREE}.md`
const note = (name: string) => `${TREE}/${name}.md`
const read = (vaultDir: string, name: string) => fs.readFileSync(path.join(vaultDir, note(name)), "utf8")
const selectedRow = (page: Page) => panel(page).locator(".issue-tree-selected .issue-tree-name")
const line = (page: Page) => panel(page).locator(".issue-tree-drop-line")
const box = (page: Page) => panel(page).locator(".issue-tree-drop-into")
/** One step sideways: a level in the panel is 17px wide, and the drag rounds the offset to whole levels. */
const STEP = 20

const exactly = (name: string) => new RegExp("^" + name.replace(/[.*+?^$()|[\]{}\\]/g, "\\$&") + "$")
const rowSelf = (page: Page, name: string) =>
  panel(page).locator(".issue-tree-branch-self").filter({ has: page.locator(".issue-tree-name", { hasText: exactly(name) }) })

interface Grab {
  page: Page
  x: number
  y: number
}

/** Presses the mouse on the grip at the left of the row. */
async function grab(page: Page, name: string): Promise<Grab> {
  const self = rowSelf(page, name)
  await self.hover()
  const grip = await self.locator(".issue-tree-grip").boundingBox()
  if (!grip) throw new Error(`no grip on ${name}`)
  const at = { page, x: grip.x + grip.width / 2, y: grip.y + grip.height / 2 }
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  return at
}

/** Moves the held pointer over the row, at that fraction of its height, shifted sideways by dx from where it was grabbed. */
async function hover(from: Grab, name: string, fraction: number, dx = 0): Promise<void> {
  const row = await rowSelf(from.page, name).boundingBox()
  if (!row) throw new Error(`no row ${name}`)
  await from.page.mouse.move(from.x + dx, row.y + row.height * fraction, { steps: 8 })
}

/** Drags the row by its grip and drops it there. */
async function drag(page: Page, name: string, over: string, fraction: number, dx = 0): Promise<void> {
  const from = await grab(page, name)
  await hover(from, over, fraction, dx)
  await page.mouse.up()
}

async function createNote(page: Page, name: string, content: string): Promise<void> {
  await page.evaluate(async ([p, c]) => {
    await window.app.vault.create(p, c)
  }, [note(name), content] as const)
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

async function showTree(page: Page): Promise<void> {
  await openNote(page, ROOT)
  await openTree(page)
  await expect.poll(() => branches(page)).toContainEqual([0, "資料 メモ"])
}

test("dropping on the lower or upper third of a row puts the branch after or before it, writing only its order, with a line shown first", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  await showTree(page)
  const before = snapshotNotes(vaultDir)
  const original = read(vaultDir, "問い - いつ出すか")

  const from = await grab(page, "問い - いつ出すか")
  await hover(from, "問い - 誰に届けるか", 0.85)
  await expect(line(page)).toBeVisible()
  await expect(line(page)).toHaveAttribute("data-depth", "1")
  await expect(box(page)).toBeHidden()
  await expect(panel(page).locator(".issue-tree-drag-source .issue-tree-name").first()).toHaveText("問い - いつ出すか")
  await page.mouse.up()

  await expect.poll(() => read(vaultDir, "問い - いつ出すか")).toBe(original.replace("order: 10", "order: 30"))
  await expect.poll(async () => (await branches(page)).slice(0, 3)).toEqual([
    [0, "枝A 集める"],
    [1, "問い - 誰に届けるか"],
    [1, "問い - いつ出すか"],
  ])
  await expect(selectedRow(page)).toHaveText("問い - いつ出すか")
  await expect(line(page)).toHaveCount(0)
  await expectOnlyWritten(page, vaultDir, before, ["問い - いつ出すか"])

  // Back above it: halfway before the first sibling is its order minus 10, which is where it started.
  await drag(page, "問い - いつ出すか", "問い - 誰に届けるか", 0.15)
  await expect.poll(() => read(vaultDir, "問い - いつ出すか")).toBe(original)
  await expect.poll(async () => (await branches(page)).slice(0, 3)).toEqual([
    [0, "枝A 集める"],
    [1, "問い - いつ出すか"],
    [1, "問い - 誰に届けるか"],
  ])
})

test("dropping on the middle of a row boxes it and puts the branch at the end of its children", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  await showTree(page)
  const before = snapshotNotes(vaultDir)
  const memo = read(vaultDir, "資料 メモ")

  const from = await grab(page, "資料 メモ")
  await hover(from, "枝A 集める", 0.5)
  await expect(box(page)).toBeVisible()
  await expect(line(page)).toBeHidden()
  await page.mouse.up()

  await expect.poll(() => read(vaultDir, "資料 メモ")).toBe(memo.replace('parent: "[[週末の勉強会]]"\n', 'parent: "[[枝A 集める]]"\norder: 30\n'))
  await expect.poll(async () => (await branches(page)).slice(0, 4)).toEqual([
    [0, "枝A 集める"],
    [1, "問い - いつ出すか"],
    [1, "問い - 誰に届けるか"],
    [1, "資料 メモ"],
  ])
  await expectOnlyWritten(page, vaultDir, before, ["資料 メモ"])
})

test("dragging sideways on its own row indents the branch under the row above, or outdents it to after its ancestor", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  await showTree(page)
  const before = snapshotNotes(vaultDir)
  const original = read(vaultDir, "問い - 誰に届けるか")

  // One step right: the end of the children of the row above (as Tab).
  const from = await grab(page, "問い - 誰に届けるか")
  await hover(from, "問い - 誰に届けるか", 0.5, STEP)
  await expect(line(page)).toHaveAttribute("data-depth", "2")
  await page.mouse.up()
  await expect.poll(() => read(vaultDir, "問い - 誰に届けるか")).toBe(original.replace('parent: "[[枝A 集める]]"\norder: 20', 'parent: "[[問い - いつ出すか]]"\norder: 10'))
  await expect.poll(() => branches(page)).toContainEqual([2, "問い - 誰に届けるか"])

  // One step left: back to after its old parent, which is the order it had.
  await drag(page, "問い - 誰に届けるか", "問い - 誰に届けるか", 0.5, -STEP)
  await expect.poll(() => read(vaultDir, "問い - 誰に届けるか")).toBe(original)
  await expect.poll(() => branches(page)).toContainEqual([1, "問い - 誰に届けるか"])

  // One more step left: the next sibling of 枝A (as Shift+Tab).
  await drag(page, "問い - 誰に届けるか", "問い - 誰に届けるか", 0.5, -STEP)
  await expect.poll(() => read(vaultDir, "問い - 誰に届けるか")).toBe(original.replace('parent: "[[枝A 集める]]"\norder: 20', `parent: "[[${TREE}]]"\norder: 15`))
  await expect.poll(async () => (await branches(page)).slice(0, 4)).toEqual([
    [0, "枝A 集める"],
    [1, "問い - いつ出すか"],
    [0, "問い - 誰に届けるか"],
    [0, "枝B 続ける"],
  ])
  await expectOnlyWritten(page, vaultDir, before, ["問い - 誰に届けるか"])
})

test("over its own descendants, the root or above it, or where it already is, nothing is marked and nothing is written", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  await showTree(page)
  const before = snapshotNotes(vaultDir)

  // Into its own descendants (a loop).
  let from = await grab(page, "枝B 続ける")
  for (const [name, fraction] of [["問い - 声をかけるか", 0.5], ["問い - 2回目に来るか", 0.85], ["問い - 10回目に来るか", 0.15]] as const) {
    await hover(from, name, fraction)
    await expect(line(page)).toBeHidden()
    await expect(box(page)).toBeHidden()
    await expect(page.locator("body")).toHaveClass(/issue-tree-no-drop/)
  }
  await page.mouse.up()

  // On the root (the breadcrumb) and above it (the panel's header, outside the panel).
  from = await grab(page, "枝B 続ける")
  const crumb = await panel(page).locator(".issue-tree-crumb").first().boundingBox()
  if (!crumb) throw new Error("no root crumb")
  await page.mouse.move(crumb.x + crumb.width / 2, crumb.y + crumb.height / 2, { steps: 8 })
  await expect(line(page)).toBeHidden()
  await expect(box(page)).toBeHidden()
  await page.mouse.up()
  from = await grab(page, "枝B 続ける")
  const view = await panel(page).boundingBox()
  if (!view) throw new Error("no panel")
  await page.mouse.move(from.x, view.y - 12, { steps: 8 })
  await expect(line(page)).toBeHidden()
  await expect(box(page)).toBeHidden()
  await page.mouse.up()

  // Where it already is.
  await drag(page, "問い - いつ出すか", "問い - いつ出すか", 0.85)
  await drag(page, "問い - いつ出すか", "枝A 集める", 0.85)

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

test("Esc during a drag, or letting go outside the panel, writes nothing", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  await showTree(page)
  const before = snapshotNotes(vaultDir)

  let from = await grab(page, "問い - いつ出すか")
  await hover(from, "問い - 誰に届けるか", 0.85)
  await expect(line(page)).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(line(page)).toHaveCount(0)
  await expect(page.locator(".issue-tree-drag-ghost")).toHaveCount(0)
  await page.mouse.up()

  from = await grab(page, "問い - いつ出すか")
  await hover(from, "問い - 誰に届けるか", 0.85)
  await expect(line(page)).toBeVisible()
  // Over the note open in the main area.
  const editor = await page.locator(".workspace-split.mod-root .view-content").first().boundingBox()
  if (!editor) throw new Error("no editor")
  await page.mouse.move(editor.x + editor.width / 2, editor.y + editor.height / 2, { steps: 8 })
  await expect(line(page)).toBeHidden()
  await page.mouse.up()

  await expectOnlyWritten(page, vaultDir, before, [])
  await expect.poll(async () => (await branches(page)).slice(0, 3)).toEqual([
    [0, "枝A 集める"],
    [1, "問い - いつ出すか"],
    [1, "問い - 誰に届けるか"],
  ])
})

test("when the browser takes the pointer capture away mid-drag, the drag ends and letting go writes nothing", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  await showTree(page)
  const before = snapshotNotes(vaultDir)

  await page.evaluate(() => {
    window.addEventListener("pointerdown", (e) => ((window as unknown as { pressed: number }).pressed = e.pointerId), { capture: true, once: true })
  })
  const from = await grab(page, "問い - いつ出すか")
  await hover(from, "問い - 誰に届けるか", 0.85)
  await expect(line(page)).toBeVisible()
  await page.evaluate(() => {
    const grip = document.querySelector<HTMLElement>(".issue-tree-drag-source .issue-tree-grip")
    const id = (window as unknown as { pressed: number }).pressed
    if (!grip?.hasPointerCapture(id)) throw new Error("the grip does not hold the pointer")
    grip.releasePointerCapture(id)
  })
  // The browser tells the page at the next pointer event.
  await hover(from, "問い - 誰に届けるか", 0.9)
  await expect(line(page)).toHaveCount(0)
  await expect(page.locator("body")).not.toHaveClass(/issue-tree-dragging/)
  await page.mouse.up()
  await expectOnlyWritten(page, vaultDir, before, [])
  // Letting go after the drag ended does not open the row under the pointer either.
  await expect.poll(() => page.evaluate(() => window.app.workspace.getActiveFile()?.path)).toBe(ROOT)
})

test("folding a branch or moving one with the keys during a drag ends the drag, and letting go writes nothing", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  // 枝B 続ける is chosen in the panel, with the panel in front so that its keys work.
  await openNote(page, note("枝B 続ける"))
  await openTree(page)
  await expect(selectedRow(page)).toHaveText("枝B 続ける")
  const before = snapshotNotes(vaultDir)

  for (const key of ["ArrowLeft", "Alt+ArrowUp"]) {
    const from = await grab(page, "資料 メモ")
    await hover(from, "問い - 誰に届けるか", 0.85)
    await expect(line(page)).toBeVisible()
    const row = await rowSelf(page, "問い - 誰に届けるか").boundingBox()
    if (!row) throw new Error("no row 問い - 誰に届けるか")
    await page.keyboard.press(key)
    await expect(line(page), key + " ends the drag").toHaveCount(0)
    // The rows may be drawn again by the key, so move by where the row was.
    await page.mouse.move(from.x, row.y + row.height * 0.9, { steps: 4 })
    await page.mouse.up()
    if (key === "ArrowLeft") {
      await expect.poll(() => visibleBranches(page)).not.toContainEqual([1, "問い - 2回目に来るか"])
      await page.keyboard.press("ArrowRight")
    }
  }
  // Only the key's own move is written: 枝B goes above 枝A, and 資料 メモ stays where it was.
  await expectOnlyWritten(page, vaultDir, before, ["枝B 続ける"])
  await expect.poll(async () => (await branches(page)).filter(([depth]) => depth === 0)).toEqual([
    [0, "枝B 続ける"],
    [0, "枝A 集める"],
    [0, "資料 メモ"],
  ])
})

test("a drag and the keys write the same, and undo takes the drag back", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  const rich = "問い - 前日に送るか"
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
  await createNote(page, rich, original)
  await showTree(page)
  await expect.poll(() => branches(page)).toContainEqual([1, rich])
  const before = snapshotNotes(vaultDir)
  const branchB = read(vaultDir, "枝B 続ける")
  const asked = read(vaultDir, "問い - 誰に届けるか")

  /** Drags, keeps what was written, undoes it, then presses the key from the same start and compares. */
  const sameAsKey = async (name: string, start: string, dragged: () => Promise<void>, key: string) => {
    await dragged()
    await expect.poll(() => read(vaultDir, name)).not.toBe(start)
    const byDrag = read(vaultDir, name)
    await page.keyboard.press("ControlOrMeta+z")
    await expect.poll(() => read(vaultDir, name)).toBe(start)
    await openNote(page, note(name))
    await openTree(page)
    await expect(selectedRow(page)).toHaveText(name)
    await page.keyboard.press(key)
    await expect.poll(() => read(vaultDir, name)).toBe(byDrag)
    return byDrag
  }

  // Between two siblings (Alt+Up): every other key, their order and the body stay.
  const raised = await sameAsKey(rich, original, () => drag(page, rich, "問い - 誰に届けるか", 0.15), "Alt+ArrowUp")
  expect(raised).toBe(original.replace("order: 30", "order: 15"))
  // Sideways out of 枝A for its last child (Shift+Tab).
  expect((await branches(page)).slice(0, 4)).toEqual([[0, "枝A 集める"], [1, "問い - いつ出すか"], [1, rich], [1, "問い - 誰に届けるか"]])
  const outdented = await sameAsKey(
    "問い - 誰に届けるか",
    asked,
    () => drag(page, "問い - 誰に届けるか", "問い - 誰に届けるか", 0.5, -STEP),
    "Shift+Tab",
  )
  expect(outdented).toBe(asked.replace('parent: "[[枝A 集める]]"\norder: 20', `parent: "[[${TREE}]]"\norder: 15`))
  // Into the row above, which is now 問い - 誰に届けるか (Tab).
  expect((await branches(page)).filter(([depth]) => depth === 0).map(([, name]) => name).slice(1, 3)).toEqual(["問い - 誰に届けるか", "枝B 続ける"])
  const indented = await sameAsKey("枝B 続ける", branchB, () => drag(page, "枝B 続ける", "問い - 誰に届けるか", 0.5), "Tab")
  expect(indented).toBe(branchB.replace('parent: "[[週末の勉強会]]"\norder: 20', 'parent: "[[問い - 誰に届けるか]]"\norder: 10'))
  await expectOnlyWritten(page, vaultDir, before, [rich, "枝B 続ける", "問い - 誰に届けるか"])
})

test("holding a drag over a collapsed branch opens it, and an outside change to the tree ends the drag without writing", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  await showTree(page)
  const before = snapshotNotes(vaultDir)

  await panel(page).locator(".issue-tree-branch-self", { hasText: "枝B 続ける" }).first().locator(".issue-tree-collapse").click()
  await expect.poll(() => visibleBranches(page)).not.toContainEqual([1, "問い - 2回目に来るか"])
  const from = await grab(page, "資料 メモ")
  await hover(from, "枝B 続ける", 0.5)
  await expect(box(page)).toBeVisible()
  await expect.poll(() => visibleBranches(page), { timeout: 3_000 }).toContainEqual([1, "問い - 2回目に来るか"])

  // The tree changes under the drag: it stops, and letting go writes nothing.
  await hover(from, "問い - 2回目に来るか", 0.85)
  await expect(line(page)).toBeVisible()
  const changed = "問い - 10回目に来るか"
  await page.evaluate(async (p) => {
    const file = window.app.vault.getFileByPath(p)
    if (!file) throw new Error(`no file at ${p}`)
    await window.app.fileManager.processFrontMatter(file, (frontmatter) => {
      frontmatter.parent = "[[枝A 集める]]"
    })
  }, note(changed))
  await expect.poll(() => branches(page)).toContainEqual([1, changed])
  await expect(line(page)).toHaveCount(0)
  await expect(page.locator("body")).not.toHaveClass(/issue-tree-dragging/)
  await page.mouse.up()
  await expectOnlyWritten(page, vaultDir, before, [changed])
})

test("holding a drag near the bottom of the panel scrolls it", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  for (let i = 1; i <= 30; i++) {
    await createNote(page, `問い - 足した ${i}`, `---\ntype: issue-tree\nparent: "[[${TREE}]]"\norder: ${100 + i}\n---\n`)
  }
  await showTree(page)
  await expect.poll(() => branches(page)).toContainEqual([0, "問い - 足した 30"])
  await expect.poll(() => panel(page).evaluate((root) => root.scrollHeight > root.clientHeight)).toBe(true)
  const before = snapshotNotes(vaultDir)
  const scrollTop = () => panel(page).evaluate((root) => root.scrollTop)
  expect(await scrollTop()).toBe(0)

  const from = await grab(page, "枝A 集める")
  const view = await panel(page).boundingBox()
  if (!view) throw new Error("no panel")
  // Beside the panel (over the note), at the same height, the panel does not scroll.
  await page.mouse.move(view.x - 120, view.y + view.height - 6, { steps: 8 })
  await page.waitForTimeout(500)
  expect(await scrollTop()).toBe(0)
  await page.mouse.move(from.x, view.y + view.height - 6, { steps: 8 })
  await expect.poll(scrollTop).toBeGreaterThan(100)

  // Scrolled by the wheel with the pointer held still, the mark follows the row now under the pointer.
  const pointer = { x: from.x, y: view.y + view.height / 2 }
  await page.mouse.move(pointer.x, pointer.y, { steps: 8 })
  // The row under the pointer is the one at the pointer's height (deeper rows start right of the grip).
  const markOnRowUnderPointer = () => page.evaluate(([, y]) => {
    const row = Array.from(document.querySelectorAll<HTMLElement>(".issue-tree-view .issue-tree-branch-self"))
      .filter((self) => self.offsetParent !== null)
      .map((self) => self.getBoundingClientRect())
      .find((rect) => rect.top <= y && y < rect.bottom)
    const shown = Array.from(document.querySelectorAll<HTMLElement>(".issue-tree-drop-line, .issue-tree-drop-into")).find((el) => el.offsetParent !== null)
    const mark = shown?.getBoundingClientRect()
    if (!row || !mark || !shown) return false
    if (shown.classList.contains("issue-tree-drop-into")) return Math.abs(mark.top - row.top) < 4
    const middle = mark.top + mark.height / 2
    return Math.abs(middle - row.top) < 4 || Math.abs(middle - row.bottom) < 4
  }, [pointer.x, pointer.y] as const)
  await expect.poll(markOnRowUnderPointer).toBe(true)
  const beforeWheel = await scrollTop()
  await page.mouse.wheel(0, -160)
  await expect.poll(scrollTop).toBeLessThan(beforeWheel - 100)
  await expect.poll(markOnRowUnderPointer).toBe(true)
  await page.keyboard.press("Escape")
  await page.mouse.up()
  await expectOnlyWritten(page, vaultDir, before, [])
})

test.describe("screenshots", () => {
  test.use({ language: "ja" })

  async function screenshot(page: Page, testInfo: TestInfo, name: string, theme: "light" | "dark"): Promise<void> {
    await page.evaluate((dark) => {
      document.body.classList.toggle("theme-dark", dark)
      document.body.classList.toggle("theme-light", !dark)
    }, theme === "dark")
    const clip = await panel(page).evaluate((root) => {
      const bounds = root.getBoundingClientRect()
      const bottom = root.querySelector(".issue-tree-branches")?.getBoundingClientRect().bottom ?? bounds.bottom
      return { x: bounds.x, y: bounds.y, width: bounds.width, height: Math.min(bounds.height, bottom - bounds.y + 16) }
    })
    // A clipped screenshot makes Chromium drop the pointer capture and report the button as released, which ends the drag.
    // So take the whole window and cut the panel out of it in the page.
    const whole = await page.screenshot()
    const cut = await page.evaluate(async ([data, rect]) => {
      const image = new Image()
      image.src = `data:image/png;base64,${data}`
      await image.decode()
      const scale = window.devicePixelRatio
      const canvas = document.createElement("canvas")
      canvas.width = Math.round(rect.width * scale)
      canvas.height = Math.round(rect.height * scale)
      canvas.getContext("2d")?.drawImage(image, rect.x * scale, rect.y * scale, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height)
      return canvas.toDataURL("image/png").split(",")[1] ?? ""
    }, [whole.toString("base64"), clip] as const)
    const body = Buffer.from(cut, "base64")
    fs.writeFileSync(testInfo.outputPath(`panel-drag-${name}-${theme}.png`), body)
    await testInfo.attach(`panel-drag-${name}-${theme}`, { body, contentType: "image/png" })
  }

  test("the line and the box while dragging, in the light and the dark theme", async ({ obsidian }, testInfo) => {
    const { page, vaultDir } = obsidian
    await showTree(page)
    await page.evaluate(() => {
      const split = document.querySelector<HTMLElement>(".workspace-split.mod-right-split")
      if (split) split.style.width = "420px"
    })
    const before = snapshotNotes(vaultDir)

    const from = await grab(page, "問い - いつ出すか")
    await hover(from, "問い - 誰に届けるか", 0.85)
    await expect(line(page)).toBeVisible()
    await screenshot(page, testInfo, "between", "light")
    await screenshot(page, testInfo, "between", "dark")
    await hover(from, "枝B 続ける", 0.5)
    await expect(box(page)).toBeVisible()
    await screenshot(page, testInfo, "into", "light")
    await screenshot(page, testInfo, "into", "dark")
    await page.keyboard.press("Escape")
    await page.mouse.up()
    await expectOnlyWritten(page, vaultDir, before, [])
  })
})
