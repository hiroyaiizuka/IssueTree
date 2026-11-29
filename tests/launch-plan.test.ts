import { afterEach, describe, expect, it, vi } from 'vitest';
import { assertLocalRunAllowed, planLaunch, isInside } from '../e2e/obsidian/launch-plan';

const REAL_HOME = '/home/owner';
const home = '/tmp/issue-tree-e2e-home';

function plan(overrides: Partial<Parameters<typeof planLaunch>[0]> = {}) {
	return planLaunch({
		home,
		port: 9333,
		ldLibraryPath: '',
		baseEnv: { PATH: '/usr/bin', HOME: REAL_HOME },
		realHomes: [REAL_HOME],
		platform: 'linux',
		...overrides,
	});
}

// The E2E Obsidian once ran with the real HOME and broke the owner's
// Obsidian CLI socket (~/.obsidian-cli.sock). These pin the launch to a home
// of its own.
describe('planLaunch', () => {
	it('runs Obsidian with the test home, never the real one', () => {
		const { env } = plan();
		expect(env.HOME).toBe(home);
		expect(env.HOME).not.toBe(REAL_HOME);
		expect(env.USERPROFILE).toBe(home);
	});

	it('points every per-user directory inside the test home', () => {
		const { env } = plan({
			baseEnv: {
				XDG_CONFIG_HOME: `${REAL_HOME}/.config`,
				XDG_DATA_HOME: `${REAL_HOME}/.local/share`,
				XDG_STATE_HOME: `${REAL_HOME}/.local/state`,
				XDG_CACHE_HOME: `${REAL_HOME}/.cache`,
				APPDATA: `${REAL_HOME}/AppData/Roaming`,
				LOCALAPPDATA: `${REAL_HOME}/AppData/Local`,
			},
		});
		for (const key of ['XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME', 'XDG_CACHE_HOME', 'APPDATA', 'LOCALAPPDATA']) {
			expect(isInside(env[key] ?? '', home), key).toBe(true);
		}
	});

	it('drops what leads back to the owner\'s session (keyring over D-Bus, Claude config)', () => {
		const { args, env } = plan({
			baseEnv: {
				DBUS_SESSION_BUS_ADDRESS: 'unix:path=/run/user/1000/bus',
				CLAUDE_CONFIG_DIR: `${REAL_HOME}/.claude`,
				PATH: '/usr/bin',
			},
		});
		expect(env.DBUS_SESSION_BUS_ADDRESS).toBe(`unix:path=${home}/no-session-bus`);
		expect(env.CLAUDE_CONFIG_DIR).toBeUndefined();
		expect(env.PATH).toBe('/usr/bin');
		expect(args).toContain('--password-store=basic');
	});

	// Started from an Electron app (Orca, VS Code), the runner inherits
	// ELECTRON_RUN_AS_NODE=1, which would make Obsidian start as plain Node.
	it('does not pass ELECTRON_RUN_AS_NODE on to Obsidian', () => {
		const { env } = plan({ baseEnv: { PATH: '/usr/bin', ELECTRON_RUN_AS_NODE: '1' } });
		expect(env).not.toHaveProperty('ELECTRON_RUN_AS_NODE');
	});

	it('keeps the user data dir inside the test home', () => {
		const { args, userDataDir } = plan();
		expect(isInside(userDataDir, home)).toBe(true);
		expect(args).toContain(`--user-data-dir=${userDataDir}`);
	});

	it('passes the mock keychain and the debugging port', () => {
		const { args } = plan();
		expect(args).toContain('--use-mock-keychain');
		expect(args).toContain('--remote-debugging-port=9333');
	});

	it('refuses to start without a home of its own', () => {
		expect(() => plan({ home: undefined })).toThrow(/real HOME/);
		expect(() => plan({ home: '' })).toThrow(/real HOME/);
		expect(() => plan({ home: REAL_HOME })).toThrow(/real HOME/);
		expect(() => plan({ home: '/fake/home', realHomes: ['/fake/home/'] })).toThrow(/real HOME/);
		// APFS and NTFS ignore case.
		const allowed = { PLUGIN_E2E_ALLOW_LOCAL_DISPLAY: '1' };
		expect(() => plan({ platform: 'darwin', baseEnv: allowed, home: '/Users/Owner', realHomes: ['/users/owner'] })).toThrow(/real HOME/);
	});

	afterEach(() => {
		vi.unstubAllEnvs();
	});

	// launchObsidian passes no realHomes, so the default is what guards the owner.
	it('refuses the real home of this machine by default', () => {
		// On POSIX, os.homedir() reads $HOME.
		vi.stubEnv('HOME', '/stubbed/owner');
		expect(() => plan({ home: '/stubbed/owner', realHomes: undefined })).toThrow(/real HOME/);
	});
});

describe('assertLocalRunAllowed', () => {
	it('lets the suite run on Linux (CI under xvfb, cloud sessions)', () => {
		expect(() => assertLocalRunAllowed('linux', {})).not.toThrow();
	});

	it('refuses macOS and Windows, where the window lands on the owner\'s screen', () => {
		expect(() => assertLocalRunAllowed('darwin', {})).toThrow(/owner's screen/);
		expect(() => assertLocalRunAllowed('win32', {})).toThrow(/CI e2e job/);
		expect(() => plan({ platform: 'darwin', baseEnv: {} })).toThrow(/owner's screen/);
	});

	it('runs locally only when explicitly allowed, and still demands its own home', () => {
		const allowed = { PLUGIN_E2E_ALLOW_LOCAL_DISPLAY: '1' };
		expect(() => assertLocalRunAllowed('darwin', allowed)).not.toThrow();
		expect(() => assertLocalRunAllowed('darwin', { PLUGIN_E2E_ALLOW_LOCAL_DISPLAY: 'true' })).toThrow();
		expect(plan({ platform: 'darwin', baseEnv: allowed }).env.HOME).toBe(home);
		expect(() => plan({ platform: 'darwin', baseEnv: allowed, home: undefined })).toThrow(/real HOME/);
	});
});
