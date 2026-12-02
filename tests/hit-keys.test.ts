import { describe, expect, it, vi } from 'vitest';
import { readHitKeys } from '../src/core/hit-keys';

const TODAY = '2026-12-02';
const read = (frontmatter: Record<string, unknown>) => readHitKeys(frontmatter, TODAY);

describe('readHitKeys', () => {
	it('reads a branch with every key set', () => {
		expect(read({
			type: 'issue-tree',
			hypothesis: '告知を 2 週間前に出すと集まる',
			kill_if: '申し込みが 3 人に届かない',
			check_by: '2026-12-01',
			verdict: 'testing',
			focus: true,
		})).toEqual({
			hypothesis: '告知を 2 週間前に出すと集まる',
			killIf: '申し込みが 3 人に届かない',
			checkBy: { kind: 'date', date: '2026-12-01' },
			verdict: 'testing',
			focus: true,
			due: true,
		});
	});

	it('reads a branch without any of the keys as open, with no hypothesis, no check date and no star', () => {
		const empty = { hypothesis: null, killIf: null, checkBy: { kind: 'none' }, verdict: 'open', focus: false, due: false };
		expect(read({ type: 'issue-tree', parent: '[[根]]' })).toEqual(empty);
		expect(readHitKeys(undefined, TODAY)).toEqual(empty);
		// Obsidian のプロパティの画面で値を消すと、キーは null で残る。
		expect(read({ hypothesis: null, kill_if: null, check_by: null, verdict: null, focus: null })).toEqual(empty);
	});

	it('treats a hypothesis or kill_if of only whitespace as empty', () => {
		const keys = read({ hypothesis: '   ', kill_if: '\n\t \n' });
		expect([keys?.hypothesis, keys?.killIf]).toEqual([null, null]);
	});

	it('shows only the first non-blank line of a hypothesis or kill_if with line breaks, trimmed', () => {
		const keys = read({ hypothesis: '  1 行目の当たり  \n2 行目は出さない\n', kill_if: '\n\n  捨てる条件\r\n続き' });
		expect([keys?.hypothesis, keys?.killIf]).toEqual(['1 行目の当たり', '捨てる条件']);
	});

	it('treats a hypothesis that is not text (a list, a number) as empty', () => {
		expect(read({ hypothesis: ['a', 'b'] })?.hypothesis).toBeNull();
		expect(read({ hypothesis: 42 })?.hypothesis).toBeNull();
	});

	it('reads each of the five verdicts, and is case sensitive', () => {
		for (const verdict of ['open', 'testing', 'hit', 'miss', 'dropped']) {
			expect(read({ verdict })?.verdict).toBe(verdict);
		}
		for (const verdict of ['Open', 'TESTING', 'done', ' hit', true, 1]) {
			expect(read({ verdict })?.verdict, String(verdict)).toBeNull();
		}
	});

	it('reads check_by written as YYYY-MM-DD, and marks any other value as unreadable', () => {
		expect(read({ check_by: '2026-11-30' })?.checkBy).toEqual({ kind: 'date', date: '2026-11-30' });
		expect(read({ check_by: '2028-02-29' })?.checkBy).toEqual({ kind: 'date', date: '2028-02-29' });
		expect(read({ check_by: '0099-01-01' })?.checkBy).toEqual({ kind: 'date', date: '0099-01-01' });
		for (const checkBy of ['2026-13-45', '2026-02-30', '2027-02-29', '2026/11/30', '2026-11-30T10:00', '26-11-30', '2026-1-3', 20261130, true]) {
			expect(read({ check_by: checkBy })?.checkBy, String(checkBy)).toEqual({ kind: 'unreadable' });
		}
	});

	it('reads check_by as a YAML date by its written year, month and day, whatever the time zone', () => {
		// UTC より西の時間帯では、UTC の 0 時が前の日になる。
		vi.stubEnv('TZ', 'America/Los_Angeles');
		try {
			// js-yaml が `check_by: 2026-11-30` から作る値（UTC の 0 時）。
			expect(read({ check_by: new Date(Date.UTC(2026, 10, 30)) })?.checkBy).toEqual({ kind: 'date', date: '2026-11-30' });
			expect(read({ check_by: new Date(Number.NaN) })?.checkBy).toEqual({ kind: 'unreadable' });
			// js-yaml が `check_by: 2026-12-02T01:00:00+09:00` から作る値。時刻つきは文字列と同じく読めない。
			expect(read({ check_by: new Date('2026-12-02T01:00:00+09:00') })?.checkBy).toEqual({ kind: 'unreadable' });
			// 4 桁に収まらない年（`+010000-01-01`）を日付にすると、文字列の比べで今日より前になってしまう。
			expect(read({ hypothesis: 'h', check_by: new Date(Date.UTC(10000, 0, 1)) })).toMatchObject({ checkBy: { kind: 'unreadable' }, due: false });
		} finally {
			vi.unstubAllEnvs();
		}
	});

	it('shows the star only for focus: true as a boolean', () => {
		expect(read({ focus: true })?.focus).toBe(true);
		for (const focus of ['true', 'yes', 1, false]) {
			expect(read({ focus })?.focus, String(focus)).toBe(false);
		}
	});

	it('is due from the check date itself, only for a branch with a hypothesis that is open or testing', () => {
		const due = (keys: Record<string, unknown>) => read({ hypothesis: '当たり', ...keys })?.due;
		expect(due({ check_by: '2026-12-01' })).toBe(true);
		expect(due({ check_by: TODAY, verdict: 'testing' })).toBe(true);
		expect(due({ check_by: '2026-12-03' })).toBe(false);
		expect(due({})).toBe(false);
		expect(due({ check_by: '2026-13-45' })).toBe(false);
		for (const verdict of ['hit', 'miss', 'dropped', 'Open']) {
			expect(due({ check_by: '2026-12-01', verdict }), verdict).toBe(false);
		}
		expect(read({ check_by: '2026-12-01' })?.due).toBe(false);
		expect(read({ hypothesis: '  ', check_by: '2026-12-01' })?.due).toBe(false);
	});

	it('does not read the keys on a root note', () => {
		expect(read({ type: 'issue-tree', root: true, hypothesis: '根の当たり', verdict: 'testing', focus: true })).toBeNull();
		expect(read({ root: 'true', hypothesis: '根でない' })?.hypothesis).toBe('根でない');
	});

	it('does not read the status contract keys', () => {
		const keys = read({ status: 'approved', canonical: true, normative: true, hypothesis: 'h' });
		expect(keys).toEqual({ hypothesis: 'h', killIf: null, checkBy: { kind: 'none' }, verdict: 'open', focus: false, due: false });
	});
});
