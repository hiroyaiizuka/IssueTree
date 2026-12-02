import { test } from "../fixtures"
import { openNote } from "../obsidian/notes"
import { openTree } from "../obsidian/panel"

test("diagnose rapid presses", async ({ obsidian }) => {
  const { page } = obsidian
  await page.evaluate(async () => {
    for (const [n, o] of [["問い - 何を話すか", 30], ["問い - どこでやるか", 40]] as const) {
      await window.app.vault.create(`週末の勉強会/${n}.md`, `---\ntype: issue-tree\nparent: "[[枝A 集める]]"\norder: ${o}\n---\n`)
    }
  })
  await openNote(page, "週末の勉強会/問い - いつ出すか.md")
  await openTree(page)
  await page.waitForTimeout(500)
  for (let i = 0; i < 3; i++) await page.keyboard.press("Alt+ArrowDown")
  await page.waitForTimeout(1500)
  for (const line of obsidian.consoleLines.filter((l) => l.includes("ITDIAG"))) console.log(line)
})
