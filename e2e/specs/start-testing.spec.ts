import fs from "node:fs"
import path from "node:path"
import type { Locator, Page, TestInfo } from "@playwright/test"
import { expect, test } from "../fixtures"
import { openNote, snapshotNotes } from "../obsidian/notes"
import { offered, openTree, panel, runCommand } from "../obsidian/panel"

// "Start testing this hypothesis" (start-testing) and "Write a hypothesis…" (LEV-441), on
// e2e/fixtures/vault/週末の勉強会/. The fixture notes carry no hypothesis keys; each test adds them with processFrontMatter.
test.use({ language: "ja" })

const TREE = "週末の勉強会"
const ROOT = `${TREE}/${TREE}.md`
const note = (name: string) => `${TREE}/${name}.md`
const read = (vaultDir: string, name: string) => fs.readFileSync(path.join(vaultDir, note(name)), "utf8")
const TODAY = new Date().toLocaleDateString("sv-SE")
const START = "この当たりを確かめ始める"
const WRITE = "当たりを書く…"

const row = (page: Page, name: string) =>
  panel(page).locator(".issue-tree-branch-self").filter({ has: page.locator(".issue-tree-name", { hasText: new RegExp(`^${name}$`) }) })
const badge = (page: Page, name: string) => row(page, name).locator(".issue-tree-verdict")
const selectedRow = (page: Page) => panel(page).locator(".issue-tree-selected .issue-tree-name")
const menuItem = (page: Page, title: string): Locator =>
  page.locator(".menu .menu-item").filter({ has: page.locator(".menu-item-title", { hasText: new RegExp(`^${title}$`) }) })
const modal = (page: Page) => page.locator(".issue-tree-write-hypothesis-modal")

async function setKeys(page: Page, notePath: string, keys: Record<string, unknown>): Promise<void> {
  await page.evaluate(async ([p, k]) => {
    const file = window.app.vault.getFileByPath(p)
    if (!file) throw new Error(`no file at ${p}`)
    await window.app.fileManager.processFrontMatter(file, (frontmatter) => {
      Object.assign(frontmatter, k)
    })
  }, [notePath, keys] as const)
}

/** Replaces the whole note through the vault, as an editor would. */
async function writeNote(page: Page, vaultDir: string, name: string, content: string): Promise<void> {
  await page.evaluate(async ([p, c]) => {
    const file = window.app.vault.getFileByPath(p)
    if (!file) throw new Error(`no file at ${p}`)
    await window.app.vault.modify(file, c)
  }, [note(name), content] as const)
  await expect.poll(() => read(vaultDir, name)).toBe(content)
}

/** Adds the keys and waits until the metadata cache has them (the command and the panel read the cache). */
async function prepare(page: Page, vaultDir: string, name: string, keys: Record<string, unknown>): Promise<string> {
  await setKeys(page, note(name), keys)
  await expect.poll(() => page.evaluate(([p, k]) => {
    const file = window.app.vault.getFileByPath(p)
    const frontmatter = (file && window.app.metadataCache.getFileCache(file)?.frontmatter) ?? {}
    return Object.entries(k).every(([key, value]) => frontmatter[key] === value)
  }, [note(name), keys] as const)).toBe(true)
  return read(vaultDir, name)
}

/** The note after start-testing: updated is today, and verdict is testing (added as the last key when it was not there). */
function started(original: string, added: Record<string, string> = { verdict: "testing" }): string {
  const withUpdated = original.replace("updated: 2026-11-21", `updated: ${TODAY}`)
  const changed = withUpdated.replace(/^verdict: .*$/m, "verdict: testing")
  const extra = Object.entries(added).filter(([key]) => !new RegExp(`^${key}: `, "m").test(original)).map(([key, value]) => `${key}: ${value}\n`).join("")
  return changed.replace(/\n---\n/, `\n${extra}---\n`)
}

/** Opens the note, then brings the panel to the front so that its keys work, with that branch chosen. */
async function chooseInPanel(page: Page, name: string): Promise<void> {
  await openNote(page, note(name))
  await openTree(page)
  await expect(selectedRow(page)).toHaveText(name)
}

async function rightClick(page: Page, name: string): Promise<void> {
  await page.keyboard.press("Escape")
  await row(page, name).click({ button: "right" })
  await expect(page.locator(".menu")).toBeVisible()
}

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

const notice = (page: Page, text: string) => page.locator(".notice", { hasText: text }).first()

const HYPOTHESIS = "前回の参加者に届ける"
const KEYS = { hypothesis: HYPOTHESIS, kill_if: "返事が 3 件に届かない", check_by: "2026-12-20", focus: true }
const LOG = `- ${TODAY} 確かめ直し：${HYPOTHESIS}（本人）`
const BODY = "\n## 結論\n\n- （まだ無い）\n\n## 答え合わせ\n\n- 2026-11-30 外れ：前の当たり（本人）登録が増えていない\n\n## 次にやること\n\n- [ ] 問い - 誰に届けるか を調べる\n"

test("from open, the command writes verdict: testing and today's updated, and leaves the other keys, their order and the body", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  const original = await prepare(page, vaultDir, "問い - 誰に届けるか", KEYS)
  expect(original).not.toContain("verdict")
  const before = snapshotNotes(vaultDir)

  await openNote(page, note("問い - 誰に届けるか"))
  await runCommand(page, "start-testing")
  // status, canonical, normative, focus, check_by and kill_if keep their values and places; the body gets no line from open.
  await expect.poll(() => read(vaultDir, "問い - 誰に届けるか")).toBe(started(original))
  await expectOthersUntouched(page, vaultDir, before, ["問い - 誰に届けるか"])
  // A testing branch is not offered the command again.
  await expect.poll(() => offered(page, "start-testing")).toBe(false)

  await openTree(page)
  await expect(badge(page, "問い - 誰に届けるか")).toHaveText("検証中")
  await page.keyboard.press("ControlOrMeta+z")
  await expect.poll(() => read(vaultDir, "問い - 誰に届けるか")).toBe(original)
  await expect(notice(page, "「問い - 誰に届けるか」の当たりと状態の書き込みを取り消しました。")).toBeVisible()
  await expect(badge(page, "問い - 誰に届けるか")).toHaveText("未着手")
  await page.keyboard.press("ControlOrMeta+Shift+z")
  await expect.poll(() => read(vaultDir, "問い - 誰に届けるか")).toBe(started(original))
  await expect(badge(page, "問い - 誰に届けるか")).toHaveText("検証中")
})

test("from miss, the right-click item adds a 確かめ直し line at the end of ## 答え合わせ, and undo takes it away", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  await prepare(page, vaultDir, "問い - 誰に届けるか", { ...KEYS, verdict: "miss" })
  const head = read(vaultDir, "問い - 誰に届けるか").split("\n---\n")[0]
  const original = `${head}\n---\n${BODY}`
  await writeNote(page, vaultDir, "問い - 誰に届けるか", original)
  const before = snapshotNotes(vaultDir)

  await openNote(page, ROOT)
  await openTree(page)
  await rightClick(page, "問い - 誰に届けるか")
  await expect(menuItem(page, WRITE)).toHaveCount(0)
  await menuItem(page, START).click()
  const expected = started(original).replace("登録が増えていない\n", `登録が増えていない\n${LOG}\n`)
  await expect.poll(() => read(vaultDir, "問い - 誰に届けるか")).toBe(expected)
  await expect(badge(page, "問い - 誰に届けるか")).toHaveText("検証中")
  await expectOthersUntouched(page, vaultDir, before, ["問い - 誰に届けるか"])

  await openTree(page)
  await page.keyboard.press("ControlOrMeta+z")
  await expect.poll(() => read(vaultDir, "問い - 誰に届けるか")).toBe(original)
  await expect(badge(page, "問い - 誰に届けるか")).toHaveText("外れ")
  await page.keyboard.press("ControlOrMeta+Shift+z")
  await expect.poll(() => read(vaultDir, "問い - 誰に届けるか")).toBe(expected)
  await page.keyboard.press("ControlOrMeta+z")
  await expect.poll(() => read(vaultDir, "問い - 誰に届けるか")).toBe(original)
})

test("from hit, T in the panel adds ## 答え合わせ with the line at the end of a body that has no such heading", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  const original = await prepare(page, vaultDir, "問い - いつ出すか", { hypothesis: "火曜の朝に出す", verdict: "hit" })
  expect(original).not.toContain("答え合わせ")

  await chooseInPanel(page, "問い - いつ出すか")
  await page.keyboard.press("t")
  const expected = `${started(original)}\n## 答え合わせ\n- ${TODAY} 確かめ直し：火曜の朝に出す（本人）\n`
  await expect.poll(() => read(vaultDir, "問い - いつ出すか")).toBe(expected)
  await expect(badge(page, "問い - いつ出すか")).toHaveText("検証中")
  // T again on a testing branch does nothing.
  await page.keyboard.press("t")
  await page.waitForTimeout(1_000)
  expect(read(vaultDir, "問い - いつ出すか")).toBe(expected)

  await page.keyboard.press("ControlOrMeta+z")
  await expect.poll(() => read(vaultDir, "問い - いつ出すか")).toBe(original)
})

test("no command, no right-click item and no T for an empty hypothesis, testing, dropped, an unreadable state, the root and notes outside the tree", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  await prepare(page, vaultDir, "枝A 集める", { hypothesis: "告知を早めに出す", verdict: "testing" })
  await prepare(page, vaultDir, "枝B 続ける", { hypothesis: "毎月同じ曜日に開く", verdict: "dropped" })
  await prepare(page, vaultDir, "問い - 声をかけるか", { hypothesis: "終わりに次回を伝える", verdict: "Open" })
  await prepare(page, vaultDir, "迷子 親なし", { hypothesis: "親の無い枝の当たり" })
  await setKeys(page, ROOT, { hypothesis: "根の当たりは読まない" })
  await prepare(page, vaultDir, "資料 メモ", { hypothesis: "資料を先に配る" })
  const before = snapshotNotes(vaultDir)

  await openNote(page, note("資料 メモ"))
  await expect.poll(() => offered(page, "start-testing")).toBe(true)
  const none = ["枝A 集める", "枝B 続ける", "問い - 声をかけるか", "問い - 2回目に来るか", "迷子 親なし"]
  for (const notePath of [...none.map(note), ROOT, "Welcome.md"]) {
    await openNote(page, notePath)
    expect(await offered(page, "start-testing"), notePath).toBe(false)
  }

  await openNote(page, ROOT)
  await openTree(page)
  for (const name of ["枝A 集める", "枝B 続ける", "問い - 声をかけるか"]) {
    await rightClick(page, name)
    await expect(menuItem(page, START), name).toHaveCount(0)
    await expect(menuItem(page, WRITE), name).toHaveCount(0)
  }
  // An empty hypothesis gets "write a hypothesis…" in place of the command.
  await rightClick(page, "問い - 2回目に来るか")
  await expect(menuItem(page, START)).toHaveCount(0)
  await expect(menuItem(page, WRITE)).toHaveCount(1)
  await page.keyboard.press("Escape")

  for (const name of ["枝A 集める", "枝B 続ける", "問い - 声をかけるか"]) {
    await chooseInPanel(page, name)
    await page.keyboard.press("t")
  }
  // The panel of a branch without a parent has no menu and no T.
  await openNote(page, note("迷子 親なし"))
  await expect(panel(page).locator(".issue-tree-orphan")).toBeVisible()
  await row(page, "迷子 親なし").click({ button: "right" })
  await expect(page.locator(".menu")).toHaveCount(0)
  await openTree(page)
  await page.keyboard.press("t")
  await expect(modal(page)).toHaveCount(0)
  await expectOthersUntouched(page, vaultDir, before, [])
})

test("undo stops without writing when the line or the state changed after starting to test", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  await prepare(page, vaultDir, "問い - 誰に届けるか", { ...KEYS, verdict: "miss" })
  const head = read(vaultDir, "問い - 誰に届けるか").split("\n---\n")[0]
  await writeNote(page, vaultDir, "問い - 誰に届けるか", `${head}\n---\n${BODY}`)

  await chooseInPanel(page, "問い - 誰に届けるか")
  await page.keyboard.press("t")
  await expect.poll(() => read(vaultDir, "問い - 誰に届けるか")).toContain(LOG)
  // A line written after ours: ours is no longer at the end of the section.
  const edited = read(vaultDir, "問い - 誰に届けるか").replace(`${LOG}\n`, `${LOG}\n- 後から足した行\n`)
  await writeNote(page, vaultDir, "問い - 誰に届けるか", edited)
  const changed = snapshotNotes(vaultDir)
  await openTree(page)
  await page.keyboard.press("ControlOrMeta+z")
  await expect(notice(page, "「問い - 誰に届けるか」の当たり・状態・足した行が書き込みの後に変わったので、何も書きませんでした。")).toBeVisible()
  await expectOthersUntouched(page, vaultDir, changed, [])

  // The state changed in the properties after starting.
  await prepare(page, vaultDir, "問い - いつ出すか", { hypothesis: "火曜の朝に出す" })
  await chooseInPanel(page, "問い - いつ出すか")
  await page.keyboard.press("t")
  await expect(badge(page, "問い - いつ出すか")).toHaveText("検証中")
  await prepare(page, vaultDir, "問い - いつ出すか", { verdict: "hit" })
  const changedAgain = snapshotNotes(vaultDir)
  await openTree(page)
  await page.keyboard.press("ControlOrMeta+z")
  await expect(notice(page, "「問い - いつ出すか」の当たり・状態・足した行が書き込みの後に変わったので、何も書きませんでした。")).toBeVisible()
  await expectOthersUntouched(page, vaultDir, changedAgain, [])
})

test("write a hypothesis…: writes hypothesis and, when asked, starts testing in the same write; Esc writes nothing", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  const open = read(vaultDir, "問い - 2回目に来るか")
  const miss = await prepare(page, vaultDir, "問い - 10回目に来るか", { verdict: "miss" })
  const only = read(vaultDir, "資料 メモ")
  const before = snapshotNotes(vaultDir)
  await openNote(page, ROOT)
  await openTree(page)

  await rightClick(page, "問い - 2回目に来るか")
  await menuItem(page, WRITE).click()
  await expect(modal(page)).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(modal(page)).toHaveCount(0)
  await expectOthersUntouched(page, vaultDir, before, [])

  // From open: hypothesis and verdict are added, and the body gets no line.
  await rightClick(page, "問い - 2回目に来るか")
  await menuItem(page, WRITE).click()
  await modal(page).locator("input").fill("常連が次回も来る")
  await modal(page).getByRole("button", { name: "書いて確かめ始める", exact: true }).click()
  await expect.poll(() => read(vaultDir, "問い - 2回目に来るか")).toBe(started(open, { hypothesis: "常連が次回も来る", verdict: "testing" }))
  await expect(badge(page, "問い - 2回目に来るか")).toHaveText("検証中")
  await expect(row(page, "問い - 2回目に来るか").locator(".issue-tree-hypothesis")).toHaveText("常連が次回も来る")

  // From miss with T and Enter: the 確かめ直し line carries the new hypothesis.
  await chooseInPanel(page, "問い - 10回目に来るか")
  await page.keyboard.press("t")
  await expect(modal(page)).toBeVisible()
  await modal(page).locator("input").fill("友人を連れてくる")
  await page.keyboard.press("Enter")
  await expect.poll(() => read(vaultDir, "問い - 10回目に来るか"))
    .toBe(`${started(miss, { hypothesis: "友人を連れてくる" })}\n## 答え合わせ\n- ${TODAY} 確かめ直し：友人を連れてくる（本人）\n`)

  // Write only: the state stays open.
  await openTree(page)
  await rightClick(page, "資料 メモ")
  await menuItem(page, WRITE).click()
  await modal(page).locator("input").fill("資料を先に配る")
  await modal(page).getByRole("button", { name: "書くだけ", exact: true }).click()
  await expect.poll(() => read(vaultDir, "資料 メモ"))
    .toBe(only.replace("updated: 2026-11-21", `updated: ${TODAY}`).replace(/\n---\n/, "\nhypothesis: 資料を先に配る\n---\n"))
  await expect(badge(page, "資料 メモ")).toHaveText("未着手")
  await expectOthersUntouched(page, vaultDir, before, ["問い - 2回目に来るか", "問い - 10回目に来るか", "資料 メモ"])

  // Undo takes back the last write, the hypothesis with it.
  await openTree(page)
  await page.keyboard.press("ControlOrMeta+z")
  await expect.poll(() => read(vaultDir, "資料 メモ")).toBe(only)
})

test("with starred only on, starting to test a starred branch keeps the rows and changes only its badge", async ({ obsidian }) => {
  const { page, vaultDir } = obsidian
  await prepare(page, vaultDir, "問い - 声をかけるか", { hypothesis: "終わりに次回を伝える", focus: true })
  await chooseInPanel(page, "問い - 声をかけるか")
  await panel(page).locator('[data-filter="focused"]').click()
  const names = () => panel(page).locator(".issue-tree-branch-self .issue-tree-name").allTextContents()
  await expect.poll(names).toEqual(["枝B 続ける", "問い - 2回目に来るか", "問い - 声をかけるか"])
  await openTree(page)
  await expect(selectedRow(page)).toHaveText("問い - 声をかけるか")
  await page.keyboard.press("t")
  await expect(badge(page, "問い - 声をかけるか")).toHaveText("検証中")
  await expect.poll(names).toEqual(["枝B 続ける", "問い - 2回目に来るか", "問い - 声をかけるか"])
  await expect(selectedRow(page)).toHaveText("問い - 声をかけるか")
})

async function screenshot(page: Page, testInfo: TestInfo, name: string, theme: "light" | "dark", target: Locator): Promise<void> {
  await page.evaluate((dark) => {
    document.body.classList.toggle("theme-dark", dark)
    document.body.classList.toggle("theme-light", !dark)
  }, theme === "dark")
  const body = await target.screenshot()
  fs.writeFileSync(testInfo.outputPath(`panel-${name}-${theme}.png`), body)
  await testInfo.attach(`panel-${name}-${theme}`, { body, contentType: "image/png" })
}

test("screenshots of the right-click menu and of the write-a-hypothesis modal, in the light and the dark theme", async ({ obsidian }, testInfo) => {
  const { page, vaultDir } = obsidian
  await prepare(page, vaultDir, "問い - いつ出すか", { hypothesis: "火曜の朝に出す", verdict: "miss" })
  await openNote(page, ROOT)
  await openTree(page)
  await page.evaluate(() => {
    const split = document.querySelector<HTMLElement>(".workspace-split.mod-right-split")
    if (split) split.style.width = "420px"
  })

  for (const theme of ["light", "dark"] as const) {
    await rightClick(page, "問い - いつ出すか")
    await screenshot(page, testInfo, "start-testing-menu", theme, page.locator(".menu"))
    await page.keyboard.press("Escape")
  }
  await rightClick(page, "問い - 2回目に来るか")
  await menuItem(page, WRITE).click()
  await modal(page).locator("input").fill("常連が次回も来る")
  for (const theme of ["light", "dark"] as const) await screenshot(page, testInfo, "write-hypothesis", theme, modal(page))
})
