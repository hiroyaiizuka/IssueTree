import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { expect, test } from "../fixtures"

// An E2E Obsidian that ran with the real HOME recreated the owner's
// ~/.obsidian-cli.sock and removed it on exit, cutting the owner's Obsidian
// off from its CLI. Look from inside Obsidian, not at what the runner passed.
test("runs Obsidian with a home of its own, away from the owner's", async ({ obsidian }) => {
  const seen = await obsidian.page.evaluate(() => {
    const nodeOs = window.require("os") as { homedir(): string }
    const nodeProcess = window.require("process") as { env: Record<string, string | undefined> }
    return {
      homedir: nodeOs.homedir(),
      xdgConfigHome: nodeProcess.env.XDG_CONFIG_HOME ?? "",
      xdgDataHome: nodeProcess.env.XDG_DATA_HOME ?? "",
      xdgCacheHome: nodeProcess.env.XDG_CACHE_HOME ?? "",
    }
  })

  const real = (p: string) => fs.realpathSync(p)
  expect(real(seen.homedir)).toBe(real(obsidian.home))
  expect(real(seen.homedir)).not.toBe(real(os.homedir()))
  for (const dir of [seen.xdgConfigHome, seen.xdgDataHome, seen.xdgCacheHome]) {
    expect(path.relative(obsidian.home, dir).startsWith(".."), dir).toBe(false)
  }

  // The real socket, if the runner has one, predates this Obsidian: it was not
  // recreated. community-plugins.json is written just before Obsidian starts
  // and never touched again, so its mtime marks the launch.
  const launchedAt = fs.statSync(path.join(obsidian.vaultDir, ".obsidian", "community-plugins.json")).mtimeMs
  const realSocket = path.join(os.homedir(), ".obsidian-cli.sock")
  if (fs.existsSync(realSocket)) {
    expect(fs.lstatSync(realSocket).mtimeMs).toBeLessThan(launchedAt)
  }
  test.info().annotations.push({
    type: "cli socket in the test home",
    description: String(fs.existsSync(path.join(obsidian.home, ".obsidian-cli.sock"))),
  })
})
