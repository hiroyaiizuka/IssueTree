import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { assertMayOpenWindows, buildLaunchSpec, isInside } from './launch-spec';

const home = path.join(os.tmpdir(), 'issue-tree-e2e-home');

function spec(overrides: Partial<Parameters<typeof buildLaunchSpec>[0]> = {}) {
  return buildLaunchSpec({
    home,
    port: 9333,
    ldLibraryPath: '',
    baseEnv: { PATH: '/usr/bin', HOME: os.homedir() },
    platform: 'linux',
    ...overrides,
  });
}

// The E2E Obsidian once ran with the real HOME and broke the owner's
// Obsidian CLI socket (~/.obsidian-cli.sock). These pin the launch to a home
// of its own.
describe('buildLaunchSpec', () => {
  it('runs Obsidian with the test home, never the real one', () => {
    const { env } = spec();
    expect(env.HOME).toBe(home);
    expect(env.HOME).not.toBe(os.homedir());
    expect(env.USERPROFILE).toBe(home);
  });

  it('points every per-user directory inside the test home', () => {
    const { env } = spec({
      baseEnv: {
        XDG_CONFIG_HOME: path.join(os.homedir(), '.config'),
        XDG_DATA_HOME: path.join(os.homedir(), '.local', 'share'),
        XDG_STATE_HOME: path.join(os.homedir(), '.local', 'state'),
        XDG_CACHE_HOME: path.join(os.homedir(), '.cache'),
        APPDATA: path.join(os.homedir(), 'AppData', 'Roaming'),
        LOCALAPPDATA: path.join(os.homedir(), 'AppData', 'Local'),
      },
    });
    for (const key of ['XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME', 'XDG_CACHE_HOME', 'APPDATA', 'LOCALAPPDATA']) {
      expect(isInside(env[key] ?? '', home), key).toBe(true);
    }
  });

  it('drops what leads back to the owner\'s session (keyring over D-Bus, Claude config)', () => {
    const { args, env } = spec({
      baseEnv: {
        DBUS_SESSION_BUS_ADDRESS: 'unix:path=/run/user/1000/bus',
        CLAUDE_CONFIG_DIR: path.join(os.homedir(), '.claude'),
        PATH: '/usr/bin',
      },
    });
    expect(env.DBUS_SESSION_BUS_ADDRESS).toBe(`unix:path=${path.join(home, 'no-session-bus')}`);
    expect(env.CLAUDE_CONFIG_DIR).toBeUndefined();
    expect(env.PATH).toBe('/usr/bin');
    expect(args).toContain('--password-store=basic');
  });

  it('keeps the user data dir inside the test home', () => {
    const { args, userDataDir } = spec();
    expect(isInside(userDataDir, home)).toBe(true);
    expect(args).toContain(`--user-data-dir=${userDataDir}`);
  });

  it('passes the mock keychain and the debugging port', () => {
    const { args } = spec();
    expect(args).toContain('--use-mock-keychain');
    expect(args).toContain('--remote-debugging-port=9333');
  });

  it('refuses to start without a home of its own', () => {
    expect(() => spec({ home: undefined })).toThrow(/real HOME/);
    expect(() => spec({ home: '' })).toThrow(/real HOME/);
    expect(() => spec({ home: os.homedir() })).toThrow(/real HOME/);
    expect(() => spec({ home: '/fake/home', realHomes: ['/fake/home/'] })).toThrow(/real HOME/);
    // APFS and NTFS ignore case.
    const allowed = { PLUGIN_E2E_ALLOW_LOCAL_DISPLAY: '1' };
    expect(() => spec({ platform: 'darwin', baseEnv: allowed, home: '/Users/Owner', realHomes: ['/users/owner'] })).toThrow(/real HOME/);
  });
});

describe('assertMayOpenWindows', () => {
  it('lets the suite run on Linux (CI under xvfb, cloud sessions)', () => {
    expect(() => assertMayOpenWindows('linux', {})).not.toThrow();
  });

  it('refuses macOS and Windows, where the window lands on the owner\'s screen', () => {
    expect(() => assertMayOpenWindows('darwin', {})).toThrow(/owner's screen/);
    expect(() => assertMayOpenWindows('win32', {})).toThrow(/CI e2e job/);
    expect(() => spec({ platform: 'darwin', baseEnv: {} })).toThrow(/owner's screen/);
  });

  it('runs locally only when explicitly allowed, and still demands its own home', () => {
    const allowed = { PLUGIN_E2E_ALLOW_LOCAL_DISPLAY: '1' };
    expect(() => assertMayOpenWindows('darwin', allowed)).not.toThrow();
    expect(() => assertMayOpenWindows('darwin', { PLUGIN_E2E_ALLOW_LOCAL_DISPLAY: 'true' })).toThrow();
    expect(spec({ platform: 'darwin', baseEnv: allowed }).env.HOME).toBe(home);
    expect(() => spec({ platform: 'darwin', baseEnv: allowed, home: undefined })).toThrow(/real HOME/);
  });
});
