import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { expect, test } from "../fixtures"
import { isInside, samePath } from "../obsidian/launch-spec"

// An E2E Obsidian that ran with the real HOME recreated the owner's
// ~/.obsidian-cli.sock and removed it on exit, cutting the owner's Obsidian
// off from its CLI. Look from inside Obsidian, not at what the runner passed.
test("runs Obsidian with a home of its own, away from the owner's", async ({ obsidian }) => {
  const seen = await obsidian.page.evaluate(() => {
    const nodeOs = window.require("os") as { homedir(): string }
    const nodeProcess = window.require("process") as { env: Record<string, string | undefined> }
    return {
      homedir: nodeOs.homedir(),
      xdg: ["XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_STATE_HOME", "XDG_CACHE_HOME"].map(
        (key) => [key, nodeProcess.env[key] ?? ""] as const,
      ),
    }
  })

  expect(samePath(seen.homedir, obsidian.home), seen.homedir).toBe(true)
  expect(samePath(seen.homedir, os.homedir()), seen.homedir).toBe(false)
  for (const [key, dir] of seen.xdg) {
    expect(isInside(dir, obsidian.home), `${key}=${dir}`).toBe(true)
  }

  // The runner's real socket, if it has one, is neither recreated by this
  // Obsidian nor removed when it closes.
  const realSocket = path.join(os.homedir(), ".obsidian-cli.sock")
  const hadRealSocket = fs.existsSync(realSocket)
  if (hadRealSocket) {
    expect(fs.lstatSync(realSocket).mtimeMs).toBeLessThan(obsidian.launchedAt)
  }
  test.info().annotations.push({
    type: "cli socket in the test home",
    description: String(fs.existsSync(path.join(obsidian.home, ".obsidian-cli.sock"))),
  })
  await obsidian.close()
  expect(fs.existsSync(realSocket)).toBe(hadRealSocket)
})
