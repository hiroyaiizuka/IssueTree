import { describe, expect, it } from 'vitest';
import { readHitKeys } from '../src/core/hit-keys';
import { MoveHistory } from '../src/core/move-history';
import { applyHitWrite, applyKeys, canStartTesting, canWriteHypothesis, type HitRecord } from '../src/core/start-testing';

const TODAY = '2026-12-02';
const keysOf = (frontmatter: Record<string, unknown>) => readHitKeys({ type: 'issue-tree', ...frontmatter }, TODAY);

describe('canStartTesting and canWriteHypothesis', () => {
	const cases: [string, Record<string, unknown>, boolean, boolean][] = [
		['open by default', { hypothesis: 'A' }, true, false],
		['open', { hypothesis: 'A', verdict: 'open' }, true, false],
		['hit', { hypothesis: 'A', verdict: 'hit' }, true, false],
		['miss', { hypothesis: 'A', verdict: 'miss' }, true, false],
		['testing', { hypothesis: 'A', verdict: 'testing' }, false, false],
		['dropped', { hypothesis: 'A', verdict: 'dropped' }, false, false],
		['an unreadable verdict', { hypothesis: 'A', verdict: 'Open' }, false, false],
		['no hypothesis', {}, false, true],
		['a blank hypothesis on a miss', { hypothesis: '  ', verdict: 'miss' }, false, true],
		['no hypothesis while testing', { verdict: 'testing' }, false, false],
		['no hypothesis and dropped', { verdict: 'dropped' }, false, false],
		['the root', { root: true, hypothesis: 'A' }, false, false],
		// Not a string: the panel shows no hypothesis, but the value is the user's, so it is not offered for overwriting.
		['a list as the hypothesis', { hypothesis: ['A', 'B'] }, false, false],
		['a number as the hypothesis', { hypothesis: 42, verdict: 'miss' }, false, false],
	];
	it.each(cases)('%s', (_name, frontmatter, start, write) => {
		expect(canStartTesting(keysOf(frontmatter))).toBe(start);
		expect(canWriteHypothesis({ type: 'issue-tree', ...frontmatter }, TODAY)).toBe(write);
	});
});

describe('applyHitWrite', () => {
	it('from open: writes verdict: testing at the end and updated in place, and adds no line', () => {
		const frontmatter: Record<string, unknown> = { type: 'issue-tree', status: 'draft', updated: '2026-11-21', parent: '[[A]]', hypothesis: 'H', focus: true };
		const result = applyHitWrite(frontmatter, { startTesting: true }, TODAY);
		expect(result).toEqual({
			changes: [{ key: 'verdict', before: undefined, after: 'testing' }, { key: 'updated', before: '2026-11-21', after: TODAY }],
			logLine: null,
		});
		expect(Object.entries(frontmatter)).toEqual([
			['type', 'issue-tree'], ['status', 'draft'], ['updated', TODAY], ['parent', '[[A]]'], ['hypothesis', 'H'], ['focus', true], ['verdict', 'testing'],
		]);
	});

	it('from miss or hit: changes verdict in place and returns the 確かめ直し line with the first line of the hypothesis', () => {
		for (const verdict of ['miss', 'hit']) {
			const frontmatter: Record<string, unknown> = { type: 'issue-tree', verdict, hypothesis: '火曜の朝に出す\n2 行目', updated: '2026-11-21' };
			expect(applyHitWrite(frontmatter, { startTesting: true }, TODAY)?.logLine).toBe(`- ${TODAY} 確かめ直し：火曜の朝に出す（本人）`);
			expect(Object.keys(frontmatter)).toEqual(['type', 'verdict', 'hypothesis', 'updated']);
			expect(frontmatter.verdict).toBe('testing');
		}
	});

	it('adds updated when the note has none', () => {
		const frontmatter: Record<string, unknown> = { type: 'issue-tree', hypothesis: 'H' };
		applyHitWrite(frontmatter, { startTesting: true }, TODAY);
		expect(frontmatter).toEqual({ type: 'issue-tree', hypothesis: 'H', verdict: 'testing', updated: TODAY });
	});

	it('writes the hypothesis on an empty branch, with or without starting to test it', () => {
		const started: Record<string, unknown> = { type: 'issue-tree', verdict: 'miss', updated: '2026-11-21' };
		expect(applyHitWrite(started, { hypothesis: '新しい当たり', startTesting: true }, TODAY)?.logLine).toBe(`- ${TODAY} 確かめ直し：新しい当たり（本人）`);
		expect(started).toEqual({ type: 'issue-tree', verdict: 'testing', updated: TODAY, hypothesis: '新しい当たり' });

		const only: Record<string, unknown> = { type: 'issue-tree', updated: '2026-11-21' };
		expect(applyHitWrite(only, { hypothesis: '新しい当たり', startTesting: false }, TODAY)?.logLine).toBeNull();
		expect(only).toEqual({ type: 'issue-tree', updated: TODAY, hypothesis: '新しい当たり' });
	});

	it('writes nothing when the branch is not as it was when asked', () => {
		const cases: [Record<string, unknown>, Parameters<typeof applyHitWrite>[1]][] = [
			[{ type: 'issue-tree', verdict: 'testing', hypothesis: 'H' }, { startTesting: true }],
			[{ type: 'issue-tree', verdict: 'dropped', hypothesis: 'H' }, { startTesting: true }],
			[{ type: 'issue-tree', verdict: 'Miss', hypothesis: 'H' }, { startTesting: true }],
			[{ type: 'issue-tree' }, { startTesting: true }],
			[{ type: 'issue-tree', root: true, hypothesis: 'H' }, { startTesting: true }],
			// Someone wrote a hypothesis in the properties while the modal was open: do not overwrite it.
			[{ type: 'issue-tree', hypothesis: 'H' }, { hypothesis: 'new', startTesting: true }],
			[{ type: 'issue-tree', hypothesis: ['A', 'B'] }, { hypothesis: 'new', startTesting: false }],
		];
		for (const [frontmatter, write] of cases) {
			const before = structuredClone(frontmatter);
			expect(applyHitWrite(frontmatter, write, TODAY)).toBeNull();
			expect(frontmatter).toEqual(before);
		}
	});
});

describe('applyKeys', () => {
	it('writes back the values before, removing the keys that were not there', () => {
		const frontmatter: Record<string, unknown> = { type: 'issue-tree', updated: '2026-11-21', verdict: 'miss', hypothesis: 'H' };
		const result = applyHitWrite(frontmatter, { startTesting: true }, TODAY);
		applyKeys(frontmatter, result?.changes ?? [], 'before');
		expect(Object.entries(frontmatter)).toEqual([['type', 'issue-tree'], ['updated', '2026-11-21'], ['verdict', 'miss'], ['hypothesis', 'H']]);

		const added: Record<string, unknown> = { type: 'issue-tree' };
		const written = applyHitWrite(added, { hypothesis: 'H', startTesting: true }, TODAY);
		applyKeys(added, written?.changes ?? [], 'before');
		expect(added).toEqual({ type: 'issue-tree' });
	});
});

describe('MoveHistory with hit records', () => {
	it('keeps the record handed back on redo', () => {
		const history = new MoveHistory();
		const record: HitRecord = { kind: 'hit', path: 'A.md', changes: [], appended: { heading: '答え合わせ', line: '- x', suffix: '\n## 答え合わせ\n- x\n' } };
		history.push(record);
		history.undid(record);
		const redone: HitRecord = { ...record, appended: { heading: '答え合わせ', line: '- x', suffix: null } };
		history.redid(record, redone);
		expect(history.nextUndo()).toBe(redone);
	});
});
