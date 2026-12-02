import type { Page } from "@playwright/test"
import { test } from "../fixtures"
import { openNote } from "../obsidian/notes"
import { openTree } from "../obsidian/panel"

const TREE = "週末の勉強会"
const note = (name: string) => `${TREE}/${name}.md`

function where(page: Page): Promise<string> {
  return page.evaluate(() => {
    const ws = window.app.workspace as unknown as { activeLeaf?: { view: { getViewType(): string } } }
    const el = document.activeElement
    const desc = el ? `${el.tagName}.${String(el.className).slice(0, 60)}` : "none"
    const order = window.app.metadataCache.getFileCache(window.app.vault.getFileByPath("週末の勉強会/問い - いつ出すか.md")!)?.frontmatter?.order
    return `leaf=${ws.activeLeaf?.view.getViewType()} focus=${desc} cacheOrder=${String(order)}`
  })
}

for (const open of [true, false]) {
  test(`diagnose rapid presses (note open in editor: ${open})`, async ({ obsidian }) => {
    const { page } = obsidian
    await page.evaluate(async () => {
      for (const [n, o] of [["問い - 何を話すか", 30], ["問い - どこでやるか", 40]] as const) {
        await window.app.vault.create(`週末の勉強会/${n}.md`, `---\ntype: issue-tree\nparent: "[[枝A 集める]]"\norder: ${o}\n---\n`)
      }
    })
    await openNote(page, open ? note("問い - いつ出すか") : `${TREE}/${TREE}.md`)
    await openTree(page)
    if (!open) await page.locator(".issue-tree-branch-self", { hasText: "問い - いつ出すか" }).locator(".issue-tree-number").click()
    await openTree(page)
    await page.waitForTimeout(500)
    console.log(`[diag ${open}] start`, await where(page))
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press("Alt+ArrowDown")
      console.log(`[diag ${open}] after press ${i + 1}`, await where(page))
    }
    for (let i = 0; i < 4; i++) {
      await page.waitForTimeout(250)
      console.log(`[diag ${open}] later ${i}`, await where(page))
    }
    console.log(`[diag ${open}] console`, obsidian.consoleLines.filter((l) => !l.includes("[vite]")).slice(-15).join(" | "))
  })
}
