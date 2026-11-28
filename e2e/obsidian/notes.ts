import fs from "node:fs"
import path from "node:path"
import { expect, type Page } from "@playwright/test"

/** Opens a note in the main area and waits until Obsidian reports it as the active file. */
export async function openNote(page: Page, notePath: string): Promise<void> {
  await page.evaluate(async (p) => {
    const file = window.app.vault.getFileByPath(p)
    if (!file) throw new Error(`no file at ${p}`)
    await window.app.workspace.getLeaf(false).openFile(file)
  }, notePath)
  await expect.poll(() => page.evaluate(() => window.app.workspace.getActiveFile()?.path)).toBe(notePath)
}

/** Every .md file in the vault with its mtime and content, to prove a step wrote nothing. */
export function snapshotNotes(vaultDir: string): Record<string, { mtimeMs: number; content: string }> {
  const result: Record<string, { mtimeMs: number; content: string }> = {}
  for (const entry of fs.readdirSync(vaultDir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".md")) continue
    const full = path.join(entry.parentPath, entry.name)
    result[path.relative(vaultDir, full)] = {
      mtimeMs: fs.statSync(full).mtimeMs,
      content: fs.readFileSync(full, "utf8"),
    }
  }
  return result
}
