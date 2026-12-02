import { describe, expect, it } from 'vitest';
import { applyFocus, type FocusRecord, focusReversal, isFocusedValue, toggledFocus } from '../src/core/focus';
import { MoveHistory, type PanelRecord, recordSubject } from '../src/core/move-history';

describe('toggledFocus', () => {
	it('removes the key from a starred branch and writes true otherwise', () => {
		expect(toggledFocus(true)).toBeUndefined();
		expect(toggledFocus(undefined)).toBe(true);
		expect(toggledFocus(false)).toBe(true);
		expect(toggledFocus('true')).toBe(true);
		expect(toggledFocus(null)).toBe(true);
	});

	it('reads only the boolean true as a star', () => {
		expect([true, 'true', 1, false, undefined, null].map(isFocusedValue)).toEqual([true, false, false, false, false, false]);
	});
});

describe('applyFocus', () => {
	it('adds focus at the end and removes it, leaving the other keys and their order', () => {
		const frontmatter: Record<string, unknown> = { type: 'issue-tree', updated: '2026-11-21', parent: '[[A]]', order: 10 };
		applyFocus(frontmatter, true);
		expect(Object.entries(frontmatter)).toEqual([['type', 'issue-tree'], ['updated', '2026-11-21'], ['parent', '[[A]]'], ['order', 10], ['focus', true]]);
		applyFocus(frontmatter, undefined);
		expect(Object.entries(frontmatter)).toEqual([['type', 'issue-tree'], ['updated', '2026-11-21'], ['parent', '[[A]]'], ['order', 10]]);
		expect('focus' in frontmatter).toBe(false);
	});
});

describe('focusReversal', () => {
	const record: FocusRecord = { kind: 'focus', path: 'A.md', before: 'true', after: true };

	it('writes the value before on undo and the value after on redo, each expecting the other', () => {
		expect(focusReversal(record, 'undo')).toEqual({ expected: true, write: 'true' });
		expect(focusReversal(record, 'redo')).toEqual({ expected: 'true', write: true });
	});

	it('shares the history with moves, undoing the latest first', () => {
		const history = new MoveHistory<PanelRecord>();
		history.push({ kind: 'move', moved: 'B.md', changes: [] });
		history.push(record);
		expect(history.nextUndo()).toBe(record);
		expect(recordSubject(record)).toBe('A.md');
		history.undid(record);
		const move = history.nextUndo();
		expect(move && recordSubject(move)).toBe('B.md');
	});
});
