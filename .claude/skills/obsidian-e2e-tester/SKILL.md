---
name: obsidian-e2e-tester
description: Run the plugin inside a real Obsidian desktop app and check it end to end with `npm run test:e2e`. Use after any change to the plugin, before reporting the work as done, and when asked to verify behaviour "on device" or "in Obsidian".
---

# Obsidian E2E tester

`npm run test:e2e` builds the plugin, starts a real Obsidian desktop app on a
throwaway vault with the build installed, and drives it with Playwright. The
suite lives in `e2e/`. It was carried over from TaskChute for Obsidian.

## When

- After any change to the plugin, once `npm run check` passes.
  **PASS means every test in `npm run test:e2e` passed.**
- When a change touches something jsdom cannot show: plugin load, command
  registration, view layout, settings, locale.

## Run

```bash
npm run test:e2e                                  # build + whole suite
xvfb-run -a npm run test:e2e                      # on a box with no display (cloud sessions, CI)
PLUGIN_E2E_SKIP_BUILD=1 npm run test:e2e          # reuse the current main.js
npx playwright test -c e2e -g "settings"          # one test by name
```

Report the pass/fail counts from the `list` reporter output. Never report PASS
for a run that failed or was skipped; say which tests failed and why.

## Requirements

- **Linux x64 only.** That covers Claude Code cloud sessions, GitHub Actions
  (the `e2e` job in `.github/workflows/check.yml`) and WSL2. On a Mac, push the
  branch and read the CI result, or run it in a cloud session. Never report a
  Mac-only manual check as an E2E PASS.
- **Never on the owner's Mac or Windows machine.** The suite refuses to start
  there (the window would land on the owner's screen and reach the owner's
  Obsidian CLI). `PLUGIN_E2E_ALLOW_LOCAL_DISPLAY=1` lifts that only when asked
  to. Every test Obsidian runs with a home and user-data-dir of its own, with
  no switch to turn that off (`e2e/obsidian/launch-spec.ts`).
- **A display.** Desktop sessions and WSLg have one; elsewhere wrap the command
  in `xvfb-run -a`.
- **No sudo needed.** The first run downloads the pinned Obsidian AppImage
  (~140 MB) from GitHub and any missing Electron libraries via
  `apt-get download` into `~/.cache/obsidian-plugin-e2e/`
  (override with `PLUGIN_E2E_CACHE`). Later runs reuse the cache.

## When a test fails

- Artifacts land in `e2e-results/` (gitignored):
  - `e2e-results/output/<test>/` – screenshot, console log, and
    `error-context.md`. `run/vault` in the same folder is the vault the test
    used, including everything the plugin wrote.
  - `e2e-results/report/` – HTML report (`npx playwright show-report e2e-results/report`).
- Every test also fails if Obsidian logged a console error or an uncaught
  exception while it ran. The console attachment shows which.
- Obsidian 1.13 opens **settings in a popout window**; query settings through
  `window.app.setting`, not the main window's DOM.

## Writing tests

- Import `test` / `expect` from `e2e/fixtures.ts`. The `obsidian` fixture
  gives `{ page, vaultDir, errors, consoleLines }` for a fresh Obsidian.
- Pick the UI language with `test.use({ language: "ja" })` (default `en`).
- Drive the plugin with locators and
  `window.app.commands.executeCommandById("<plugin-id>:<command>")`; check state
  in the DOM or in files under `vaultDir`. `PLUGIN_ID` comes from
  `e2e/obsidian/paths.ts`, which reads `manifest.json`.
- Keep `COMMAND_IDS` in `e2e/specs/smoke.spec.ts` in step with `src/`. A
  released command ID is stable API: add, never rename.
- Internal `window.app` members the tests use are typed in
  `e2e/obsidian/globals.d.ts`; extend it when you need more.
- Put files the plugin should find at start-up in `e2e/fixtures/vault/`.

## How it works (for maintenance)

- `e2e/obsidian/install.ts` downloads and extracts the pinned AppImage.
  `OBSIDIAN_VERSION` in `e2e/obsidian/paths.ts` is the pin; only tags that ship
  an AppImage qualify (v1.13.8 is Android-only).
- `e2e/obsidian/launch.ts` spawns Obsidian with `--user-data-dir` and
  `--remote-debugging-port`, then attaches with `chromium.connectOverCDP`.
  Playwright's `_electron.launch()` does not work: Obsidian's Electron disables
  Node's `--inspect`.
- The vault is trusted and the language set through localStorage
  (`enable-plugin-<vaultId>`, `language`) followed by a window reload.
- Obsidian runs in its own process group and the whole group is killed after
  each test, and the launcher checks that the window it attached to has the
  test's vault open.
