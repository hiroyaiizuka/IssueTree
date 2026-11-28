import { expect, test } from "../fixtures"
import { PLUGIN_ID } from "../obsidian/paths"

// The command IDs the plugin registers. Once released they are stable API:
// add to this list, never rename. Keep it in sync with src/.
const COMMAND_IDS = ["greet", "count-selected-words"].map(
  (id) => `${PLUGIN_ID}:${id}`,
)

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

test("opens its settings tab", async ({ obsidian }) => {
  const { page } = obsidian
  await page.evaluate((id) => {
    window.app.setting.open()
    window.app.setting.openTabById(id)
  }, PLUGIN_ID)

  // Obsidian 1.13 opens settings in a popout window, so read the tab through
  // the settings object rather than the main window's DOM.
  await expect
    .poll(() =>
      page.evaluate(() => {
        const tab = window.app.setting.activeTab
        return {
          id: tab?.id,
          attached: tab?.containerEl.isConnected ?? false,
          rendersSettings: (tab?.containerEl.querySelectorAll(".setting-item").length ?? 0) > 0,
        }
      }),
    )
    .toEqual({ id: PLUGIN_ID, attached: true, rendersSettings: true })
  await page.evaluate(() => window.app.setting.close())
})
