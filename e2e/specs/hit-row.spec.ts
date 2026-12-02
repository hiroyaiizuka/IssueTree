import fs from "node:fs"
import path from "node:path"
import type { Page, TestInfo } from "@playwright/test"
import { expect, test } from "../fixtures"
import { openNote, snapshotNotes } from "../obsidian/notes"
import { activeFile, branches, openTree, panel, runCommand } from "../obsidian/panel"

// The hypothesis keys on each branch row (LEV-437), read from e2e/fixtures/vault/週末の勉強会/ after
// processFrontMatter adds them. The fixture notes themselves carry no hypothesis keys.
test.use({ language: "ja" })

const TREE = "週末の勉強会"
const ROOT = `${TREE}/${TREE}.md`
const note = (name: string) => `${TREE}/${name}.md`
const day = (offset: number) => {
  const date = new Date()
  date.setDate(date.getDate() + offset)
  return date.toLocaleDateString("sv-SE")
}
const LONG = "告知を 2 週間前に出し、SNS と口コミの両方で届けると、定員の 8 割まで申し込みが集まる"

const KEYS: Record<string, Record<string, unknown>> = {
  [ROOT]: { hypothesis: "根の当たりは読まない", verdict: "testing", focus: true, check_by: day(-1) },
  [note("枝A 集める")]: { hypothesis: LONG, kill_if: "申し込みが 3 人に届かない", verdict: "testing", focus: true, check_by: day(-1) },
  [note("問い - いつ出すか")]: { hypothesis: "火曜の朝に出す", verdict: "hit", focus: "true", check_by: day(-1) },
  [note("問い - 誰に届けるか")]: { hypothesis: "前回の参加者に届ける\n2 行目は出さない", verdict: "miss" },
  [note("枝B 続ける")]: { hypothesis: "毎月同じ曜日に開く", verdict: "dropped" },
  [note("問い - 声をかけるか")]: { hypothesis: "終わりに次回の日程を伝える", verdict: "Open" },
  [note("問い - 10回目に来るか")]: { hypothesis: "常連が友人を連れてくる", check_by: "2026-13-45" },
  [note("資料 メモ")]: { hypothesis: "資料を先に配る", check_by: day(0) },
}

interface Row {
  focus: boolean
  verdict: string | null
  badge: string
  hypothesis: string
  noHypothesis: boolean
  due: boolean
  checkByUnreadable: boolean
}

const row = (overrides: Partial<Row>): Row => ({
  focus: false,
  verdict: "open",
  badge: "未着手",
  hypothesis: "当たりがまだ無い",
  noHypothesis: true,
  due: false,
  checkByUnreadable: false,
  ...overrides,
})
const hit = (hypothesis: string, overrides: Partial<Row> = {}) => row({ hypothesis, noHypothesis: false, ...overrides })

const EXPECTED: Record<string, Row> = {
  "枝A 集める": hit(LONG, { focus: true, verdict: "testing", badge: "検証中", due: true }),
  "問い - いつ出すか": hit("火曜の朝に出す", { verdict: "hit", badge: "当たり" }),
  "問い - 誰に届けるか": hit("前回の参加者に届ける", { verdict: "miss", badge: "外れ" }),
  "枝B 続ける": hit("毎月同じ曜日に開く", { verdict: "dropped", badge: "閉じた" }),
  "問い - 2回目に来るか": row({}),
  "問い - 声をかけるか": hit("終わりに次回の日程を伝える", { verdict: "unreadable", badge: "状態が読めない" }),
  "問い - 10回目に来るか": hit("常連が友人を連れてくる", { checkByUnreadable: true }),
  "資料 メモ": hit("資料を先に配る", { due: true }),
}

/** Each branch row in the panel by name, as the owner sees its hypothesis part. */
function rows(page: Page): Promise<Record<string, Row>> {
  return panel(page).evaluate((root) => {
    const result: Record<string, Row> = {}
    for (const self of Array.from(root.querySelectorAll<HTMLElement>(".issue-tree-branch-self"))) {
      const badge = self.querySelector<HTMLElement>(".issue-tree-verdict")
      const hypothesis = self.querySelector<HTMLElement>(".issue-tree-hypothesis")
      result[self.querySelector(".issue-tree-name")?.textContent ?? ""] = {
        focus: self.querySelector(".issue-tree-focus")?.textContent === "★",
        verdict: badge?.dataset.verdict ?? null,
        badge: badge?.textContent ?? "",
        hypothesis: hypothesis?.textContent ?? "",
        noHypothesis: hypothesis?.classList.contains("is-empty") ?? false,
        due: self.querySelector(".issue-tree-due")?.textContent === "判定日が来た",
        checkByUnreadable: self.querySelector(".issue-tree-check-by-unreadable")?.textContent === "判定日が読めない",
      }
    }
    return result
  })
}

async function setKeys(page: Page, notePath: string, keys: Record<string, unknown>, remove: string[] = []): Promise<void> {
  await page.evaluate(async ([p, k, r]) => {
    const file = window.app.vault.getFileByPath(p)
    if (!file) throw new Error(`no file at ${p}`)
    await window.app.fileManager.processFrontMatter(file, (frontmatter) => {
      Object.assign(frontmatter, k)
      for (const key of r) delete frontmatter[key]
    })
  }, [notePath, keys, remove] as const)
}

async function setAllKeys(page: Page): Promise<void> {
  for (const [notePath, keys] of Object.entries(KEYS)) await setKeys(page, notePath, keys)
}

/** Whether anything in the panel is wider than the panel (a row that would scroll sideways). */
const overflows = (page: Page) => panel(page).evaluate((root) => root.scrollWidth > root.clientWidth)

const setSidebarWidth = (page: Page, width: number) =>
  page.evaluate((w) => {
    const split = document.querySelector<HTMLElement>(".workspace-split.mod-right-split")
    if (!split) throw new Error("no right sidebar")
    split.style.width = `${w}px`
  }, width)

async function screenshot(page: Page, testInfo: TestInfo, theme: "light" | "dark"): Promise<void> {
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
  fs.writeFileSync(testInfo.outputPath(`panel-${theme}.png`), body)
  await testInfo.attach(`panel-${theme}`, { body, contentType: "image/png" })
}

test("each branch row shows the star, the state badge, the hypothesis's first line and the check-date marks", async ({ obsidian }) => {
  const { page } = obsidian
  await openNote(page, ROOT)
  await openTree(page)
  await setAllKeys(page)

  await expect.poll(() => rows(page)).toEqual(EXPECTED)
  // The root's own hypothesis keys are not read, and the breadcrumb carries no marks.
  const crumbs = panel(page).locator(".issue-tree-breadcrumb")
  await expect(crumbs.locator(".issue-tree-verdict, .issue-tree-focus, .issue-tree-hypothesis, .issue-tree-due")).toHaveCount(0)
  expect(Object.keys(await rows(page))).not.toContain(TREE)
  // The first line also stays on the row as its tooltip, for when the row cuts it.
  await expect(panel(page).locator(".issue-tree-hypothesis", { hasText: "前回の参加者に届ける" })).toHaveAttribute("title", "前回の参加者に届ける")
})

test("a long hypothesis stays on one line and a narrow panel does not scroll sideways", async ({ obsidian }) => {
  const { page } = obsidian
  await openNote(page, ROOT)
  await openTree(page)
  await setAllKeys(page)
  await expect.poll(() => rows(page)).toEqual(EXPECTED)

  // A name without break points (Latin letters only) has to wrap, too.
  const longName = "Hypothesis_conversion_rate_landing_page_v2_test"
  await page.evaluate(async ([tree, name]) => {
    await window.app.vault.create(`${tree}/${name}.md`, `---\ntype: issue-tree\nparent: "[[${tree}]]"\n---\n`)
  }, [TREE, longName] as const)
  await expect.poll(async () => (await branches(page)).map(([, name]) => name)).toContain(longName)

  await setSidebarWidth(page, 240)
  const long = panel(page).locator(".issue-tree-hypothesis", { hasText: LONG })
  await expect.poll(() => long.evaluate((el) => el.scrollWidth > el.clientWidth), { message: "the long hypothesis is cut" }).toBe(true)
  const lineHeight = await panel(page).locator(".issue-tree-hypothesis", { hasText: "資料を先に配る" }).evaluate((el) => el.getBoundingClientRect().height)
  expect(await long.evaluate((el) => el.getBoundingClientRect().height)).toBe(lineHeight)
  expect(await overflows(page)).toBe(false)
  // The long name wraps inside the panel instead of running past its right edge (or being clipped there).
  const nameRight = await panel(page).locator(".issue-tree-name", { hasText: longName }).evaluate((el) => {
    const panelRight = el.closest(".issue-tree-view")?.getBoundingClientRect().right ?? 0
    return Math.ceil(el.getBoundingClientRect().right) <= Math.ceil(panelRight)
  })
  expect(nameRight).toBe(true)
})

test("changing the keys from outside redraws only that row, without reopening the panel", async ({ obsidian }) => {
  const { page } = obsidian
  await openNote(page, ROOT)
  await openTree(page)
  await setAllKeys(page)
  await expect.poll(() => rows(page)).toEqual(EXPECTED)
  // A mark on a row that does not change: it survives only if that row is not drawn again.
  await panel(page).locator(".issue-tree-branch-self", { hasText: "問い - いつ出すか" }).locator(".issue-tree-head").evaluate((el) => {
    el.dataset.probe = "kept"
  })

  await setKeys(page, note("問い - 2回目に来るか"), { hypothesis: "一度来た人に手紙を出す", verdict: "testing" })
  await setKeys(page, note("資料 メモ"), { check_by: day(1) })
  await setKeys(page, note("枝A 集める"), {}, ["focus"])

  await expect.poll(() => rows(page)).toEqual({
    ...EXPECTED,
    "枝A 集める": { ...EXPECTED["枝A 集める"], focus: false },
    "問い - 2回目に来るか": hit("一度来た人に手紙を出す", { verdict: "testing", badge: "検証中" }),
    "資料 メモ": hit("資料を先に配る"),
  })
  await expect(panel(page).locator("[data-probe=kept]")).toHaveCount(1)
  expect(await page.evaluate(() => window.app.workspace.getLeavesOfType("issue-tree-view").length)).toBe(1)
})

test("viewing a tree with hypothesis keys does not rewrite any note", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  await openNote(page, ROOT)
  await setAllKeys(page)
  const before = snapshotNotes(vaultDir)
  expect(before[path.join(TREE, "問い - 声をかけるか.md")]?.content).toContain("verdict: Open\n")

  await openTree(page)
  await expect.poll(() => rows(page)).toEqual(EXPECTED)
  await panel(page).locator(".issue-tree-branch-self", { hasText: "問い - 声をかけるか" }).click()
  await expect.poll(() => activeFile(page)).toBe(note("問い - 声をかけるか"))
  for (const notePath of [note("問い - 10回目に来るか"), note("枝A 集める"), "別の木/別の枝.md", ROOT]) {
    await openNote(page, notePath)
  }
  await expect.poll(() => rows(page)).toEqual(EXPECTED)
  // Give a debounced write, if anything scheduled one, time to land.
  await page.waitForTimeout(2_500)

  expect(snapshotNotes(vaultDir)).toEqual(before)
})

test("a tree right after the Longform import shows every branch as open with no hypothesis yet, and viewing it writes nothing", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  const imported = "読書会の集客"
  await openNote(page, `${imported}/Index.md`)
  await runCommand(page, "import-longform-tree")
  const modal = page.locator(".modal.issue-tree-import")
  await modal.getByRole("button", { name: "取り込む", exact: true }).click()
  await expect(modal.locator(".issue-tree-import-finished")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(modal).toHaveCount(0)
  const before = snapshotNotes(vaultDir)

  await openNote(page, `${imported}/${imported}.md`)
  await openTree(page)
  await expect.poll(async () => (await branches(page)).length).toBe(9)
  const shown = await rows(page)
  expect(Object.values(shown)).toEqual(Array.from({ length: 9 }, () => row({})))
  expect(await overflows(page)).toBe(false)
  await openNote(page, `${imported}/問い - 数字は届くか.md`)
  await expect.poll(() => panel(page).locator(".issue-tree-branch-self.is-active .issue-tree-name").textContent()).toBe("問い - 数字は届くか")
  await page.waitForTimeout(2_500)

  expect(snapshotNotes(vaultDir)).toEqual(before)
})

test("screenshots of the panel in the light and the dark theme", async ({ obsidian }, testInfo) => {
  const { page } = obsidian
  await openNote(page, ROOT)
  await openTree(page)
  await setAllKeys(page)
  await openNote(page, note("枝A 集める"))
  await expect.poll(() => rows(page)).toEqual(EXPECTED)
  await setSidebarWidth(page, 420)
  await expect.poll(() => overflows(page)).toBe(false)

  await screenshot(page, testInfo, "light")
  await screenshot(page, testInfo, "dark")
})
