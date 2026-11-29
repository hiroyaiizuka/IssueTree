import os from "node:os"
import path from "node:path"

/**
 * The command line and environment the suite starts Obsidian with, kept free
 * of side effects so tests/e2e-launch-spec.test.ts can pin them down.
 *
 * Why this is strict: an E2E Obsidian that ran with the real HOME recreated
 * the owner's ~/.obsidian-cli.sock on every start and took it away on exit,
 * so the owner's running Obsidian stopped answering its CLI (2026-11-28/29).
 * Every test Obsidian therefore gets a home of its own, and on a machine with
 * the owner's screen (macOS, Windows) the suite does not start at all unless
 * asked to.
 */

export const ALLOW_LOCAL_DISPLAY_ENV = "PLUGIN_E2E_ALLOW_LOCAL_DISPLAY"

export interface LaunchSpecInput {
  /** The test's own home folder. Required: there is no "use the real HOME". */
  home: string | undefined
  port: number
  ldLibraryPath: string
  baseEnv: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  /** The real home folder, for refusing it. */
  realHome?: string
}

export interface LaunchSpec {
  args: string[]
  env: NodeJS.ProcessEnv
  /** Obsidian's config dir (obsidian.json, localStorage), inside `home`. */
  userDataDir: string
}

/**
 * Throws on macOS and Windows unless PLUGIN_E2E_ALLOW_LOCAL_DISPLAY=1: there
 * the test window lands on the owner's screen. Linux (CI under xvfb, cloud
 * sessions) is where the suite runs.
 */
export function assertMayOpenWindows(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): void {
  if (platform === "linux" || env[ALLOW_LOCAL_DISPLAY_ENV] === "1") return
  throw new Error(
    `Refusing to start Obsidian for E2E on ${platform}: it would pop up on the owner's screen ` +
      "and reach the owner's Obsidian CLI. Push the branch and read the CI e2e job instead. " +
      `Set ${ALLOW_LOCAL_DISPLAY_ENV}=1 only if it must run here; a home of its own is still enforced.`,
  )
}

export function buildLaunchSpec(input: LaunchSpecInput): LaunchSpec {
  const platform = input.platform ?? process.platform
  assertMayOpenWindows(platform, input.baseEnv)

  const realHome = path.resolve(input.realHome ?? os.homedir())
  if (!input.home) {
    throw new Error("Refusing to start Obsidian with the real HOME: pass a home folder of its own.")
  }
  const home = path.resolve(input.home)
  if (home === realHome) {
    throw new Error(`Refusing to start Obsidian with the real HOME (${home}).`)
  }

  const userDataDir = path.join(home, ".config", "obsidian")
  return {
    args: [
      "--no-sandbox",
      // macOS: keep Chromium away from the login keychain and its prompt.
      "--use-mock-keychain",
      `--user-data-dir=${userDataDir}`,
      `--remote-debugging-port=${input.port}`,
    ],
    env: {
      ...input.baseEnv,
      LD_LIBRARY_PATH: input.ldLibraryPath,
      // Everything that can locate a per-user file (the CLI socket, caches,
      // settings) points inside the test's home.
      HOME: home,
      USERPROFILE: home,
      XDG_CONFIG_HOME: path.join(home, ".config"),
      XDG_DATA_HOME: path.join(home, ".local", "share"),
      XDG_CACHE_HOME: path.join(home, ".cache"),
      APPDATA: path.join(home, "AppData", "Roaming"),
      LOCALAPPDATA: path.join(home, "AppData", "Local"),
    },
    userDataDir,
  }
}
