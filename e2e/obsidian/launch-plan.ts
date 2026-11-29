import fs from "node:fs"
import os from "node:os"
import path from "node:path"

/**
 * The command line and environment the suite starts Obsidian with, kept free
 * of side effects so tests/launch-plan.test.ts can pin them down.
 *
 * Why this is strict: an E2E Obsidian that ran with the real HOME recreated
 * the owner's ~/.obsidian-cli.sock on every start and took it away on exit,
 * so the owner's running Obsidian stopped answering its CLI (2026-11-28/29).
 * Every test Obsidian therefore gets a home of its own, and on a machine with
 * the owner's screen (macOS, Windows) the suite does not start at all unless
 * asked to.
 */

export const ALLOW_LOCAL_DISPLAY_ENV = "PLUGIN_E2E_ALLOW_LOCAL_DISPLAY"

/**
 * Inherited variables that would lead the test Obsidian, or a CLI it spawns,
 * back to the owner's session or credentials: the keyring, the ssh agent,
 * Claude Code's config and keys, and Windows' other spelling of the home.
 * ELECTRON_RUN_AS_NODE goes too: a runner started from an Electron app (Orca,
 * VS Code) inherits it, and it would start Obsidian as plain Node.
 */
const DROPPED_ENV = [
  "GNOME_KEYRING_CONTROL",
  "SSH_AUTH_SOCK",
  "CLAUDE_CONFIG_DIR",
  "ANTHROPIC_API_KEY",
  "CLAUDE_CODE_OAUTH_TOKEN",
  "HOMEDRIVE",
  "HOMEPATH",
  "ELECTRON_RUN_AS_NODE",
]

export interface LaunchInput {
  /** The test's own home folder. Required: there is no "use the real HOME". */
  home: string
  port: number
  ldLibraryPath: string
  baseEnv: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  /** The real home folders ($HOME and the passwd entry), for refusing them. */
  realHomes?: string[]
}

export interface LaunchPlan {
  args: string[]
  env: NodeJS.ProcessEnv
  /** Obsidian's config dir (obsidian.json, localStorage), inside `home`. */
  userDataDir: string
}

// macOS reports /private/tmp for /tmp, and Windows paths differ in case.
export function samePath(left: string, right: string, platform: NodeJS.Platform = process.platform): boolean {
  const real = (p: string) => {
    try {
      return fs.realpathSync(p)
    } catch {
      return path.resolve(p)
    }
  }
  const [a, b] = [real(left), real(right)]
  return platform === "win32" || platform === "darwin" ? a.toLowerCase() === b.toLowerCase() : a === b
}

/** True when `child` is strictly below `parent`. */
export function isInside(child: string, parent: string): boolean {
  const relative = path.relative(parent, child)
  return relative !== "" && relative !== ".." && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative)
}

/**
 * Throws on macOS and Windows unless PLUGIN_E2E_ALLOW_LOCAL_DISPLAY=1: there
 * the test window lands on the owner's screen. Linux (CI under xvfb, cloud
 * sessions) is where the suite runs.
 */
export function assertLocalRunAllowed(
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

export function planLaunch(input: LaunchInput): LaunchPlan {
  const platform = input.platform ?? process.platform
  assertLocalRunAllowed(platform, input.baseEnv)

  if (!input.home) {
    throw new Error("Refusing to start Obsidian with the real HOME: pass a home folder of its own.")
  }
  const home = path.resolve(input.home)
  const realHomes = input.realHomes ?? [os.homedir(), os.userInfo().homedir]
  if (realHomes.some((realHome) => samePath(home, realHome, platform))) {
    throw new Error(`Refusing to start Obsidian with the real HOME (${home}).`)
  }

  const env: NodeJS.ProcessEnv = {
    ...input.baseEnv,
    LD_LIBRARY_PATH: input.ldLibraryPath,
    // Everything that locates a per-user file (the CLI socket, caches,
    // settings) points inside the test's home. XDG_RUNTIME_DIR is left alone:
    // it holds the display's sockets.
    HOME: home,
    USERPROFILE: home,
    XDG_CONFIG_HOME: path.join(home, ".config"),
    XDG_DATA_HOME: path.join(home, ".local", "share"),
    XDG_STATE_HOME: path.join(home, ".local", "state"),
    XDG_CACHE_HOME: path.join(home, ".cache"),
    APPDATA: path.join(home, "AppData", "Roaming"),
    LOCALAPPDATA: path.join(home, "AppData", "Local"),
  }
  for (const key of DROPPED_ENV) delete env[key]
  // Unset, D-Bus falls back to $XDG_RUNTIME_DIR/bus, the owner's session bus
  // and keyring. Point it at a socket that does not exist instead.
  env.DBUS_SESSION_BUS_ADDRESS = `unix:path=${path.join(home, "no-session-bus")}`

  const userDataDir = path.join(home, ".config", "obsidian")
  return {
    args: [
      "--no-sandbox",
      // Keep Chromium out of the owner's keyring: the login keychain on
      // macOS, GNOME Keyring / KWallet on Linux.
      "--use-mock-keychain",
      "--password-store=basic",
      `--user-data-dir=${userDataDir}`,
      `--remote-debugging-port=${input.port}`,
    ],
    env,
    userDataDir,
  }
}
