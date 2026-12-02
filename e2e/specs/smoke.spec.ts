import { expect, test } from "../fixtures"
import { PLUGIN_ID } from "../obsidian/paths"

// The command IDs the plugin registers. Once released they are stable API:
// add to this list, never rename. Keep it in sync with src/.
const COMMAND_IDS = [
  "open-tree",
  "hand-branch-to-ai",
  "import-longform-tree",
  "add-child-question",
  "attach-parent",
  "move-branch-up",
  "move-branch-down",
  "indent-branch",
  "outdent-branch",
  "toggle-focus",
  "start-testing",
].map((id) => `${PLUGIN_ID}:${id}`)

test("loads the plugin outside restricted mode", async ({ obsidian }) => {
  const state = await obsidian.page.evaluate((id) => ({
    communityPluginsEnabled: window.app.plugins.isEnabled(),
    loaded: id in window.app.plugins.plugins,
  }), PLUGIN_ID)

  expect(state).toEqual({ communityPluginsEnabled: true, loaded: true })
  // The "Do you trust the author of this vault?" prompt must not be up.
  await expect(obsidian.page.locator(".modal-container")).toHaveCount(0)
})

test("registers its commands", async ({ obsidian }) => {
  const registered = await obsidian.page.evaluate(
    (prefix) => Object.keys(window.app.commands.commands).filter((id) => id.startsWith(prefix)),
    `${PLUGIN_ID}:`,
  )

  expect(registered.sort()).toEqual([...COMMAND_IDS].sort())
})
