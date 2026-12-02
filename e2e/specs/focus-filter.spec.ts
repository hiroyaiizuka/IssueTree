import fs from "node:fs"
import path from "node:path"
import type { Page, TestInfo } from "@playwright/test"
import { expect, test } from "../fixtures"
import { openNote, snapshotNotes } from "../obsidian/notes"
import { activeFile, crumbs, offered, openTree, panel, runCommand } from "../obsidian/panel"

// The star (focus: true) and the "starred only" / "under this branch only" filters (LEV-440), on
// e2e/fixtures/vault/週末の勉強会/:
// 1 枝A 集める (order 10) > 1.1 問い - いつ出すか (10), 1.2 問い - 誰に届けるか (20)
// 2 枝B 続ける (order 20) > 2.1 問い - 2回目に来るか > 2.1.1 問い - 声をかけるか; 2.2 問い - 10回目に来るか (names in natural order)
// 3 資料 メモ (no order)
test.use({ language: "ja" })

const TREE = "週末の勉強会"
const ROOT = `${TREE}/${TREE}.md`
const note = (name: string) => `${TREE}/${name}.md`
const read = (vaultDir: string, name: string) => fs.readFileSync(path.join(vaultDir, note(name)), "utf8")
const selectedRow = (page: Page) => panel(page).locator(".issue-tree-selected .issue-tree-name")
const row = (page: Page, name: string) =>
  panel(page).locator(".issue-tree-branch-self").filter({ has: page.locator(".issue-tree-name", { hasText: new RegExp(`^${name}$`) }) })
const filterButton = (page: Page, filter: "focused" | "subtree" | "all") => panel(page).locator(`[data-filter="${filter}"]`)
const count = (page: Page) => panel(page).locator(".issue-tree-focused-count")
const message = (page: Page) => panel(page).locator(".issue-tree-message")

interface Row {
  depth: number
  name: string
  number: string
  star: boolean
  dimmed: boolean
}

/** The rows the panel draws, top to bottom. */
function rows(page: Page): Promise<Row[]> {
  return panel(page).evaluate((root) =>
    Array.from(root.querySelectorAll<HTMLElement>(".issue-tree-branch-self")).map((self) => {
      let depth = 0
      for (let el = self.parentElement; el && el !== root; el = el.parentElement) {
        if (el.classList.contains("tree-item-children")) depth += 1
      }
      return {
        depth,
        name: self.querySelector(".issue-tree-name")?.textContent ?? "",
        number: self.querySelector(".issue-tree-number")?.textContent ?? "",
        star: self.querySelector(".issue-tree-focus")?.textContent === "★",
        dimmed: self.classList.contains("issue-tree-dimmed"),
      }
    }),
  )
}

const r = (depth: number, number: string, name: string, extra: Partial<Row> = {}): Row => ({ depth, name, number, star: false, dimmed: false, ...extra })

const WHOLE = [
  r(0, "1", "枝A 集める"),
  r(1, "1.1", "問い - いつ出すか"),
  r(1, "1.2", "問い - 誰に届けるか"),
  r(0, "2", "枝B 続ける"),
  r(1, "2.1", "問い - 2回目に来るか"),
  r(2, "2.1.1", "問い - 声をかけるか"),
  r(1, "2.2", "問い - 10回目に来るか"),
  r(0, "3", "資料 メモ"),
]
const starred = (rows: Row[], names: string[]) => rows.map((row) => (names.includes(row.name) ? { ...row, star: true } : row))

async function setKeys(page: Page, notePath: string, keys: Record<string, unknown>, remove: string[] = []): Promise<void> {
  await page.evaluate(async ([p, k, rm]) => {
    const file = window.app.vault.getFileByPath(p)
    if (!file) throw new Error(`no file at ${p}`)
    await window.app.fileManager.processFrontMatter(file, (frontmatter) => {
      Object.assign(frontmatter, k)
      for (const key of rm) delete frontmatter[key]
    })
  }, [notePath, keys, remove] as const)
}

async function star(page: Page, vaultDir: string, ...names: string[]): Promise<void> {
  for (const name of names) {
    await setKeys(page, note(name), { focus: true })
    await expect.poll(() => read(vaultDir, name)).toContain("focus: true")
  }
}

/** Opens the note, then brings the panel to the front so that its keys work, with that branch chosen. */
async function chooseInPanel(page: Page, name: string): Promise<void> {
  await openNote(page, note(name))
  await openTree(page)
  await expect(selectedRow(page)).toHaveText(name)
}

/** The frontmatter with focus: true added as its last key. */
const withFocus = (content: string) => content.replace(/\n---\n/, "\nfocus: true\n---\n")

/** Waits long enough for a stray write to land, then checks that no note but the named ones was written (mtime and content). */
async function expectOthersUntouched(page: Page, vaultDir: string, before: ReturnType<typeof snapshotNotes>, written: string[]): Promise<void> {
  await page.waitForTimeout(1_500)
  const after = snapshotNotes(vaultDir)
  expect(Object.keys(after).sort()).toEqual(Object.keys(before).sort())
  const writtenFiles = written.map((name) => path.join(TREE, `${name}.md`))
  for (const [file, state] of Object.entries(after)) {
    if (!writtenFiles.includes(file)) expect(state, `${file} is untouched`).toEqual(before[file])
  }
}

/** Closes the notices, which sit over the top of the right sidebar where the filter buttons are. */
async function dismissNotices(page: Page): Promise<void> {
  for (const notice of await page.locator(".notice").all()) await notice.click().catch(() => undefined)
  await expect(page.locator(".notice")).toHaveCount(0)
}

test("the toggle-focus command writes focus: true as the last key and removes the key again, leaving everything else", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  // A branch with hypothesis keys and a body, so that the keys around focus and their order can be compared.
  await setKeys(page, note("問い - 誰に届けるか"), { hypothesis: "前回の参加者に届ける", kill_if: "返事が 3 件に届かない", check_by: "2026-12-20", verdict: "testing" })
  await expect.poll(() => read(vaultDir, "問い - 誰に届けるか")).toContain("verdict: testing")
  const original = read(vaultDir, "問い - 誰に届けるか")
  expect(original).toContain("updated: 2026-11-21")
  const before = snapshotNotes(vaultDir)

  await openNote(page, note("問い - 誰に届けるか"))
  await runCommand(page, "toggle-focus")
  await expect.poll(() => read(vaultDir, "問い - 誰に届けるか")).toBe(withFocus(original))
  await expectOthersUntouched(page, vaultDir, before, ["問い - 誰に届けるか"])

  // The second time removes the key: no focus: false is left behind.
  await runCommand(page, "toggle-focus")
  await expect.poll(() => read(vaultDir, "問い - 誰に届けるか")).toBe(original)
  expect(read(vaultDir, "問い - 誰に届けるか")).not.toContain("focus")
  await expectOthersUntouched(page, vaultDir, before, ["問い - 誰に届けるか"])

  // A string "true" is not a star: the command makes it the boolean.
  await setKeys(page, note("問い - 誰に届けるか"), { focus: "true" })
  await expect.poll(() => read(vaultDir, "問い - 誰に届けるか")).toContain('focus: "true"')
  await runCommand(page, "toggle-focus")
  await expect.poll(() => read(vaultDir, "問い - 誰に届けるか")).toBe(withFocus(original))
})

test("the root, a branch without a parent and a note outside the tree get no star to toggle", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  const before = snapshotNotes(vaultDir)
  await openNote(page, note("枝A 集める"))
  await expect.poll(() => offered(page, "toggle-focus")).toBe(true)
  for (const notePath of [ROOT, note("迷子 親なし"), note("迷子 輪1"), "Welcome.md"]) {
    await openNote(page, notePath)
    expect(await offered(page, "toggle-focus"), notePath).toBe(false)
  }

  await openNote(page, ROOT)
  await openTree(page)
  await expect(panel(page).locator(".issue-tree-focus-toggle")).toHaveCount(WHOLE.length)
  await expect(panel(page).locator(".issue-tree-breadcrumb .issue-tree-focus-toggle")).toHaveCount(0)
  // A branch without a parent is not in the tree: its row shows no star to press.
  await openNote(page, note("迷子 親なし"))
  await expect(panel(page).locator(".issue-tree-orphan")).toBeVisible()
  await expect(panel(page).locator(".issue-tree-focus-toggle")).toHaveCount(0)
  // Space with nothing to star writes nothing.
  await openTree(page)
  await page.keyboard.press("Space")
  await expectOthersUntouched(page, vaultDir, before, [])
})

test("clicking the faint star on a row stars the branch and clicking the star removes it, without opening the note", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  const original = read(vaultDir, "資料 メモ")
  await openNote(page, ROOT)
  await openTree(page)
  const toggle = row(page, "資料 メモ").locator(".issue-tree-focus-toggle")
  await expect(toggle).toHaveText("☆")
  await expect(toggle).toHaveAttribute("aria-pressed", "false")
  await expect(count(page)).toHaveText("★ 0")

  await toggle.click()
  await expect.poll(() => read(vaultDir, "資料 メモ")).toBe(withFocus(original))
  await expect(toggle).toHaveText("★")
  await expect(toggle).toHaveAttribute("aria-pressed", "true")
  await expect(count(page)).toHaveText("★ 1")
  expect(await activeFile(page)).toBe(ROOT)

  await toggle.click()
  await expect.poll(() => read(vaultDir, "資料 メモ")).toBe(original)
  await expect(toggle).toHaveText("☆")
  await expect(count(page)).toHaveText("★ 0")
  expect(await activeFile(page)).toBe(ROOT)
})

test("Space stars the chosen branch, and undo and redo in the panel take the star back and put it again", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  const original = read(vaultDir, "資料 メモ")
  const before = snapshotNotes(vaultDir)
  await chooseInPanel(page, "資料 メモ")

  await page.keyboard.press("Space")
  await expect.poll(() => read(vaultDir, "資料 メモ")).toBe(withFocus(original))
  await expect.poll(async () => (await rows(page)).find((row) => row.name === "資料 メモ")?.star).toBe(true)

  await page.keyboard.press("ControlOrMeta+z")
  await expect.poll(() => read(vaultDir, "資料 メモ")).toBe(original)
  await expect(page.locator(".notice", { hasText: "「資料 メモ」の★の付け外しを取り消しました。" }).first()).toBeVisible()
  await page.keyboard.press("ControlOrMeta+Shift+z")
  await expect.poll(() => read(vaultDir, "資料 メモ")).toBe(withFocus(original))
  await expect(page.locator(".notice", { hasText: "「資料 メモ」の★の付け外しをやり直しました。" }).first()).toBeVisible()
  await page.keyboard.press("Space")
  await expect.poll(() => read(vaultDir, "資料 メモ")).toBe(original)
  await expectOthersUntouched(page, vaultDir, before, ["資料 メモ"])

  // Undo stops without writing when the star was changed from outside after it was set.
  await page.keyboard.press("Space")
  await expect.poll(() => read(vaultDir, "資料 メモ")).toBe(withFocus(original))
  await setKeys(page, note("資料 メモ"), {}, ["focus"])
  await expect.poll(() => read(vaultDir, "資料 メモ")).toBe(original)
  const changed = snapshotNotes(vaultDir)
  await openTree(page)
  await page.keyboard.press("ControlOrMeta+z")
  await expect(page.locator(".notice", { hasText: "「資料 メモ」の★が付け外しの後に書き換わったので、何も書きませんでした。" })).toBeVisible()
  await expectOthersUntouched(page, vaultDir, changed, [])
})

test("starred only keeps the starred branches with their ancestors dimmed, leaves out what is under a star, and keeps the tree's numbers", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  await star(page, vaultDir, "枝A 集める", "問い - 声をかけるか")
  await openNote(page, ROOT)
  await openTree(page)
  await expect.poll(() => rows(page)).toEqual(starred(WHOLE, ["枝A 集める", "問い - 声をかけるか"]))
  await expect(count(page)).toHaveText("★ 2")
  const before = snapshotNotes(vaultDir)

  await filterButton(page, "focused").click()
  await expect(filterButton(page, "focused")).toHaveAttribute("aria-pressed", "true")
  await expect(filterButton(page, "focused")).toHaveText("選んだ枝だけ")
  await expect.poll(() => rows(page)).toEqual([
    r(0, "1", "枝A 集める", { star: true }),
    r(0, "2", "枝B 続ける", { dimmed: true }),
    r(1, "2.1", "問い - 2回目に来るか", { dimmed: true }),
    r(2, "2.1.1", "問い - 声をかけるか", { star: true }),
  ])
  // The ancestors are drawn fainter than the starred branches.
  const opacity = (name: string) => row(page, name).locator(".issue-tree-body").evaluate((el) => Number(getComputedStyle(el).opacity))
  expect(await opacity("枝B 続ける")).toBeLessThan(await opacity("問い - 声をかけるか"))
  await expect(count(page)).toHaveText("★ 2")

  // Switching the filters back and forth writes no note.
  await filterButton(page, "focused").click()
  await expect.poll(() => rows(page)).toEqual(starred(WHOLE, ["枝A 集める", "問い - 声をかけるか"]))
  await filterButton(page, "focused").click()
  await filterButton(page, "all").click()
  await expect(filterButton(page, "all")).toHaveCount(0)
  await expect.poll(() => rows(page)).toHaveLength(WHOLE.length)
  await expectOthersUntouched(page, vaultDir, before, [])

  // With no star left, starred only says how to choose one.
  await filterButton(page, "focused").click()
  for (const name of ["枝A 集める", "問い - 声をかけるか"]) await setKeys(page, note(name), {}, ["focus"])
  await expect.poll(() => rows(page)).toEqual([])
  await expect(message(page)).toHaveText("★の枝がありません。行の☆を押すと選べます。")
  await expect(count(page)).toHaveText("★ 0")
})

test("the filter buttons follow a click even when the filtered rows are the same as the whole tree", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  // The other tree has one branch; with it starred, starred only draws the same row as the whole tree.
  await setKeys(page, "別の木/別の枝.md", { focus: true })
  await expect.poll(() => fs.readFileSync(path.join(vaultDir, "別の木/別の枝.md"), "utf8")).toContain("focus: true")
  await openNote(page, "別の木/別の木.md")
  await openTree(page)
  await expect.poll(async () => (await rows(page)).map((row) => row.name)).toEqual(["別の枝"])

  await filterButton(page, "focused").click()
  await expect(filterButton(page, "focused")).toHaveAttribute("aria-pressed", "true")
  await expect(filterButton(page, "all")).toHaveCount(1)
  await filterButton(page, "all").click()
  await expect(filterButton(page, "focused")).toHaveAttribute("aria-pressed", "false")
  await expect(filterButton(page, "all")).toHaveCount(0)
})

test("a star changed from outside redraws only that row, and starred only follows it without reopening the panel", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  await openNote(page, ROOT)
  await openTree(page)
  await expect.poll(() => rows(page)).toEqual(WHOLE)
  await row(page, "問い - いつ出すか").locator(".issue-tree-head").evaluate((el) => {
    el.dataset.probe = "kept"
  })

  await star(page, vaultDir, "枝B 続ける")
  await expect.poll(() => rows(page)).toEqual(starred(WHOLE, ["枝B 続ける"]))
  await expect(panel(page).locator("[data-probe=kept]")).toHaveCount(1)
  await expect(count(page)).toHaveText("★ 1")

  await filterButton(page, "focused").click()
  await expect.poll(() => rows(page)).toEqual([r(0, "2", "枝B 続ける", { star: true })])
  await star(page, vaultDir, "問い - いつ出すか")
  await expect.poll(() => rows(page)).toEqual([
    r(0, "1", "枝A 集める", { dimmed: true }),
    r(1, "1.1", "問い - いつ出すか", { star: true }),
    r(0, "2", "枝B 続ける", { star: true }),
  ])
  await setKeys(page, note("枝B 続ける"), { focus: false })
  await expect.poll(() => rows(page)).toEqual([
    r(0, "1", "枝A 集める", { dimmed: true }),
    r(1, "1.1", "問い - いつ出すか", { star: true }),
  ])
  await expect(count(page)).toHaveText("★ 1")
  expect(await page.evaluate(() => window.app.workspace.getLeavesOfType("issue-tree-view").length)).toBe(1)
})

test("under this branch only shows the branch's descendants, the breadcrumb leads back up, and it stacks with starred only", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  await star(page, vaultDir, "枝A 集める", "問い - 声をかけるか")
  const before = snapshotNotes(vaultDir)
  await chooseInPanel(page, "枝B 続ける")

  await filterButton(page, "subtree").click()
  await expect(filterButton(page, "subtree")).toHaveAttribute("aria-pressed", "true")
  await expect.poll(() => rows(page)).toEqual([
    r(0, "2.1", "問い - 2回目に来るか"),
    r(1, "2.1.1", "問い - 声をかけるか", { star: true }),
    r(0, "2.2", "問い - 10回目に来るか"),
  ])
  await expect.poll(() => crumbs(page)).toEqual([TREE, "枝B 続ける"])
  await expect(count(page)).toHaveText("★ 1")

  // Right-click a row to go one level further down; the breadcrumb's ancestor takes it back up.
  await row(page, "問い - 2回目に来るか").click({ button: "right" })
  await page.locator(".menu .menu-item", { hasText: "この枝の下だけを出す" }).click()
  await expect.poll(() => rows(page)).toEqual([r(0, "2.1.1", "問い - 声をかけるか", { star: true })])
  await expect.poll(() => crumbs(page)).toEqual([TREE, "枝B 続ける", "問い - 2回目に来るか"])
  await panel(page).locator(".issue-tree-crumb", { hasText: "枝B 続ける" }).click()
  await expect.poll(() => crumbs(page)).toEqual([TREE, "枝B 続ける"])
  await expect.poll(() => rows(page)).toHaveLength(3)

  // Stacked: the starred branches under 枝B only.
  await filterButton(page, "focused").click()
  await expect.poll(() => rows(page)).toEqual([
    r(0, "2.1", "問い - 2回目に来るか", { dimmed: true }),
    r(1, "2.1.1", "問い - 声をかけるか", { star: true }),
  ])
  await filterButton(page, "subtree").click()
  await expect.poll(() => rows(page)).toEqual([
    r(0, "1", "枝A 集める", { star: true }),
    r(0, "2", "枝B 続ける", { dimmed: true }),
    r(1, "2.1", "問い - 2回目に来るか", { dimmed: true }),
    r(2, "2.1.1", "問い - 声をかけるか", { star: true }),
  ])

  // The root in the breadcrumb goes back to the whole tree; 全部 clears both.
  await row(page, "問い - 2回目に来るか").click({ button: "right" })
  await page.locator(".menu .menu-item", { hasText: "この枝の下だけを出す" }).click()
  await expect.poll(() => crumbs(page)).toEqual([TREE, "枝B 続ける", "問い - 2回目に来るか"])
  await panel(page).locator(".issue-tree-crumb", { hasText: TREE }).click()
  await expect.poll(() => crumbs(page)).toEqual([TREE, "枝B 続ける"])
  await filterButton(page, "all").click()
  await expect.poll(() => rows(page)).toEqual(starred(WHOLE, ["枝A 集める", "問い - 声をかけるか"]))
  await expectOthersUntouched(page, vaultDir, before, [])
})

test("Alt+Down in starred only jumps over a hidden sibling, with order right across the whole tree", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  await star(page, vaultDir, "枝A 集める", "資料 メモ")
  const before = snapshotNotes(vaultDir)
  await chooseInPanel(page, "枝A 集める")
  await filterButton(page, "focused").click()
  await expect.poll(() => rows(page)).toEqual([r(0, "1", "枝A 集める", { star: true }), r(0, "3", "資料 メモ", { star: true })])
  await expect(selectedRow(page)).toHaveText("枝A 集める")

  // 枝B (order 20) is hidden between them; 資料 メモ has no order, so the siblings are renumbered 10, 20, 30.
  await page.keyboard.press("Alt+ArrowDown")
  await expect.poll(() => read(vaultDir, "枝A 集める")).toContain("order: 30")
  await expect.poll(() => read(vaultDir, "枝B 続ける")).toContain("order: 10")
  await expect.poll(() => read(vaultDir, "資料 メモ")).toContain("order: 20")
  await expect.poll(() => rows(page)).toEqual([r(0, "2", "資料 メモ", { star: true }), r(0, "3", "枝A 集める", { star: true })])
  await expect(selectedRow(page)).toHaveText("枝A 集める")
  await expectOthersUntouched(page, vaultDir, before, ["枝A 集める", "枝B 続ける", "資料 メモ"])

  await dismissNotices(page)
  await filterButton(page, "focused").click()
  await expect.poll(async () => (await rows(page)).filter((row) => row.depth === 0).map((row) => row.name)).toEqual(["枝B 続ける", "資料 メモ", "枝A 集める"])
})

test("the filters are kept in the view state and come back when the view is restored", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  await star(page, vaultDir, "問い - 声をかけるか")
  await chooseInPanel(page, "枝B 続ける")
  await filterButton(page, "subtree").click()
  await filterButton(page, "focused").click()
  const filtered = [r(0, "2.1", "問い - 2回目に来るか", { dimmed: true }), r(1, "2.1.1", "問い - 声をかけるか", { star: true })]
  await expect.poll(() => rows(page)).toEqual(filtered)

  const viewState = () => page.evaluate((type) => {
    const [leaf] = window.app.workspace.getLeavesOfType(type) as { getViewState(): { state?: Record<string, unknown> } }[]
    const state = leaf?.getViewState().state ?? {}
    return { showFocusedOnly: state.showFocusedOnly, subtreeRoot: state.subtreeRoot }
  }, "issue-tree-view")
  await expect.poll(viewState).toEqual({ showFocusedOnly: true, subtreeRoot: note("枝B 続ける") })
  const workspaceFile = path.join(vaultDir, ".obsidian", "workspace.json")
  await expect.poll(() => fs.existsSync(workspaceFile) && fs.readFileSync(workspaceFile, "utf8").includes('"showFocusedOnly": true')).toBe(true)

  await filterButton(page, "all").click()
  await expect.poll(() => rows(page)).toHaveLength(WHOLE.length)
  await page.evaluate(async ([type, subtreeRoot]) => {
    const [leaf] = window.app.workspace.getLeavesOfType(type) as { setViewState(state: unknown): Promise<void> }[]
    await leaf?.setViewState({ type, state: { showFocusedOnly: true, subtreeRoot } })
  }, ["issue-tree-view", note("枝B 続ける")] as const)
  await expect.poll(() => rows(page)).toEqual(filtered)
  await expect(filterButton(page, "focused")).toHaveAttribute("aria-pressed", "true")
  await expect(filterButton(page, "subtree")).toHaveAttribute("aria-pressed", "true")
})

async function screenshot(page: Page, testInfo: TestInfo, name: string, theme: "light" | "dark"): Promise<void> {
  await page.evaluate((dark) => {
    document.body.classList.toggle("theme-dark", dark)
    document.body.classList.toggle("theme-light", !dark)
  }, theme === "dark")
  // From the top of the panel to the last row, without the empty sidebar and the status bar below it.
  const clip = await panel(page).evaluate((root) => {
    const box = root.getBoundingClientRect()
    const bottom = root.querySelector(".issue-tree-branches")?.getBoundingClientRect().bottom ?? box.bottom
    return { x: box.x, y: box.y, width: box.width, height: Math.min(box.height, bottom - box.y + 16) }
  })
  const body = await page.screenshot({ clip })
  fs.writeFileSync(testInfo.outputPath(`panel-${name}-${theme}.png`), body)
  await testInfo.attach(`panel-${name}-${theme}`, { body, contentType: "image/png" })
}

test("screenshots of the whole tree and of starred only, in the light and the dark theme", async ({ obsidian }, testInfo) => {
  const { page, vaultDir } = obsidian
  await setKeys(page, note("枝A 集める"), { hypothesis: "告知を 2 週間前に出すと、定員の 8 割まで集まる", verdict: "testing", focus: true })
  await setKeys(page, note("問い - 声をかけるか"), { hypothesis: "終わりに次回の日程を伝える", focus: true })
  await setKeys(page, note("問い - いつ出すか"), { hypothesis: "火曜の朝に出す", verdict: "hit" })
  await expect.poll(() => read(vaultDir, "問い - 声をかけるか")).toContain("focus: true")
  await openNote(page, note("問い - 声をかけるか"))
  await openTree(page)
  await page.evaluate(() => {
    const split = document.querySelector<HTMLElement>(".workspace-split.mod-right-split")
    if (split) split.style.width = "420px"
  })
  await expect.poll(() => rows(page)).toEqual(starred(WHOLE, ["枝A 集める", "問い - 声をかけるか"]))

  await screenshot(page, testInfo, "focus-all", "light")
  await screenshot(page, testInfo, "focus-all", "dark")
  await filterButton(page, "focused").click()
  await expect.poll(() => rows(page)).toHaveLength(4)
  await screenshot(page, testInfo, "focused-only", "light")
  await screenshot(page, testInfo, "focused-only", "dark")
})
