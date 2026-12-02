import { describe, expect, it } from 'vitest';
import { applyPlacementKeys, MoveHistory, type MoveRecord, placementKeys, reversals, samePlacementKeys } from '../src/core/move-history';

const record = (moved: string): MoveRecord => ({
	kind: 'move',
	moved,
	changes: [{
		path: moved,
		before: { keys: { parent: '[[A]]', order: 10 }, place: { parentPath: 'A.md', order: 10 } },
		after: { keys: { parent: '[[B]]', order: undefined }, place: { parentPath: 'B.md', order: null } },
	}],
});

describe('MoveHistory', () => {
	it('undoes the latest move first and redoes what was undone', () => {
		const history = new MoveHistory<MoveRecord>();
		const first = record('1.md');
		const second = record('2.md');
		history.push(first);
		history.push(second);
		expect(history.nextUndo()).toBe(second);
		history.undid(second);
		expect(history.nextUndo()).toBe(first);
		expect(history.nextRedo()).toBe(second);
		history.redid(second);
		expect(history.nextUndo()).toBe(second);
		expect(history.nextRedo()).toBeNull();
	});

	it('forgets what was undone once a new move is made', () => {
		const history = new MoveHistory<MoveRecord>();
		history.push(record('1.md'));
		history.undid(record('other.md'));
		expect(history.nextRedo()).toBeNull();
		const undone = history.nextUndo()!;
		history.undid(undone);
		history.push(record('2.md'));
		expect(history.nextRedo()).toBeNull();
	});

	it('keeps at most the latest 20 moves', () => {
		const history = new MoveHistory<MoveRecord>();
		for (let i = 0; i < 25; i++) history.push(record(`${i}.md`));
		const undone: string[] = [];
		for (let next = history.nextUndo(); next; next = history.nextUndo()) {
			undone.push(next.moved);
			history.undid(next);
		}
		expect(undone).toHaveLength(20);
		expect(undone[0]).toBe('24.md');
		expect(undone[19]).toBe('5.md');
	});

	it('drops every move on clear', () => {
		const history = new MoveHistory<MoveRecord>();
		history.push(record('1.md'));
		history.push(record('2.md'));
		history.undid(history.nextUndo()!);
		history.clear();
		expect(history.nextUndo()).toBeNull();
		expect(history.nextRedo()).toBeNull();
	});
});

describe('reversals', () => {
	it('writes the state before the move back when the note still holds what was written', () => {
		expect(reversals(record('x.md'), 'undo')).toEqual([{
			path: 'x.md',
			expected: { parent: '[[B]]', order: undefined },
			from: { parentPath: 'B.md', order: null },
			write: { keys: { parent: '[[A]]', order: 10 }, place: { parentPath: 'A.md', order: 10 } },
		}]);
		expect(reversals(record('x.md'), 'redo')).toEqual([{
			path: 'x.md',
			expected: { parent: '[[A]]', order: 10 },
			from: { parentPath: 'A.md', order: 10 },
			write: { keys: { parent: '[[B]]', order: undefined }, place: { parentPath: 'B.md', order: null } },
		}]);
	});
});

describe('placement keys', () => {
	it('reads, compares and writes only parent and order, deleting a key that was absent', () => {
		const frontmatter: Record<string, unknown> = { type: 'issue-tree', parent: '[[B]]', status: 'draft', order: 20 };
		expect(placementKeys(frontmatter)).toEqual({ parent: '[[B]]', order: 20 });
		expect(samePlacementKeys(placementKeys(frontmatter), { parent: '[[B]]', order: 20 })).toBe(true);
		expect(samePlacementKeys(placementKeys(frontmatter), { parent: '[[B]]', order: 25 })).toBe(false);
		expect(samePlacementKeys(placementKeys(frontmatter), { parent: '[[B]]', order: undefined })).toBe(false);
		expect(samePlacementKeys({ parent: ['[[B]]'], order: undefined }, { parent: ['[[B]]'], order: undefined })).toBe(true);

		applyPlacementKeys(frontmatter, { parent: '[[A]]', order: undefined });
		expect(frontmatter).toEqual({ type: 'issue-tree', parent: '[[A]]', status: 'draft' });
		expect(Object.keys(frontmatter)).toEqual(['type', 'parent', 'status']);
	});
});
