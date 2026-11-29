import { expect, type Page } from "@playwright/test"
import { PLUGIN_ID } from "./paths"

export const panel = (page: Page) => page.locator(".issue-tree-view")

/** Whether the command palette would offer the plugin command for the open note. */
export function offered(page: Page, command: string): Promise<boolean> {
  return page.evaluate(
    (id) => window.app.commands.findCommand(id)?.checkCallback?.(true) === true,
    `${PLUGIN_ID}:${command}`,
  )
}

/** Runs a plugin command once the palette would offer it (right after launch the metadata cache may lag). */
export async function runCommand(page: Page, command: string): Promise<void> {
  await expect.poll(() => offered(page, command)).toBe(true)
  await page.evaluate((id) => window.app.commands.executeCommandById(id), `${PLUGIN_ID}:${command}`)
}

export async function openTree(page: Page): Promise<void> {
  await page.evaluate((id) => window.app.commands.executeCommandById(`${id}:open-tree`), PLUGIN_ID)
  await expect(panel(page)).toBeVisible()
}

/** The branches in the panel, as [depth, name]. */
export function branches(page: Page): Promise<[number, string][]> {
  return panel(page).evaluate((root) =>
    Array.from(root.querySelectorAll<HTMLElement>(".issue-tree-branch-self")).map((self) => {
      let depth = 0
      for (let el = self.parentElement; el && el !== root; el = el.parentElement) {
        if (el.classList.contains("tree-item-children")) depth += 1
      }
      return [depth, self.querySelector(".issue-tree-name")?.textContent ?? ""] as [number, string]
    }),
  )
}

export const crumbs = (page: Page) => panel(page).locator(".issue-tree-crumb").allTextContents()

export const activeBranch = (page: Page) =>
  panel(page).locator(".issue-tree-branch-self.is-active .issue-tree-name").allTextContents()

export const activeFile = (page: Page) =>
  page.evaluate(() => window.app.workspace.getActiveFile()?.path ?? null)
