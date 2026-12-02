import { describe, expect, it } from 'vitest';
import { dropAt, rowZone } from '../src/core/drop-target';
import { outlineRows } from '../src/core/outline';
import type { IssueTreeNode } from '../src/core/issue-tree';

const node = (path: string, children: IssueTreeNode[] = []): IssueTreeNode => ({ name: path, path, children });

// 根
// ├ A ├ a1
// │   └ a2 └ a2x
// ├ B
// └ C ├ c1
const nodes = [node('A', [node('a1'), node('a2', [node('a2x')])]), node('B'), node('C', [node('c1')])];
const rows = outlineRows(nodes, new Set(), '根');
const drop = (moved: string, over: string, zone: 'before' | 'into' | 'after', depth: number) => dropAt(rows, '根', moved, { over, zone, depth });

describe('outlineRows', () => {
	it('lists the visible rows with their depth and parent, skipping the children of collapsed branches', () => {
		expect(outlineRows(nodes, new Set(['A', 'B']), '根')).toEqual([
			{ path: 'A', depth: 0, parentPath: '根', folded: true },
			{ path: 'B', depth: 0, parentPath: '根', folded: false },
			{ path: 'C', depth: 0, parentPath: '根', folded: false },
			{ path: 'c1', depth: 1, parentPath: 'C', folded: false },
		]);
	});
});

describe('rowZone', () => {
	it('splits a row in thirds: before, into, after', () => {
		expect([0, 0.3, 0.34, 0.5, 0.66, 0.7, 1].map(rowZone)).toEqual(['before', 'before', 'into', 'into', 'into', 'after', 'after']);
	});
});

describe('dropAt', () => {
	it('boxes the row for a drop into it', () => {
		expect(drop('B', 'a1', 'into', 0)).toEqual({ spot: { kind: 'into', path: 'a1' }, target: { kind: 'into', parentPath: 'a1' } });
	});

	it('draws the line above or below the row, at the depth the pointer asks for within what the neighbours allow', () => {
		expect(drop('B', 'a1', 'before', 0)).toEqual({
			spot: { kind: 'line', below: 'A', depth: 1 },
			target: { kind: 'between', parentPath: 'A', after: null },
		});
		expect(drop('B', 'a1', 'after', 1)).toEqual({
			spot: { kind: 'line', below: 'a1', depth: 1 },
			target: { kind: 'between', parentPath: 'A', after: 'a1' },
		});
		expect(drop('B', 'A', 'before', 0)).toEqual({
			spot: { kind: 'line', below: null, depth: 0 },
			target: { kind: 'between', parentPath: '根', after: null },
		});
	});

	it('below a row without visible children, one step right puts the branch at the end of its children (as Tab)', () => {
		expect(drop('B', 'a1', 'after', 2)).toEqual({
			spot: { kind: 'line', below: 'a1', depth: 2 },
			target: { kind: 'into', parentPath: 'a1' },
		});
	});

	it('below the last row of a subtree, steps left make the branch the next sibling of an ancestor (as Shift+Tab)', () => {
		expect(drop('B', 'a2x', 'after', 0)).toEqual({
			spot: { kind: 'line', below: 'a2x', depth: 0 },
			target: { kind: 'between', parentPath: '根', after: 'A' },
		});
		expect(drop('B', 'a2x', 'after', 1)).toEqual({
			spot: { kind: 'line', below: 'a2x', depth: 1 },
			target: { kind: 'between', parentPath: 'A', after: 'a2' },
		});
		// 右へずらしすぎても、前の行の段 ＋ 1 まで。
		expect(drop('B', 'a2x', 'after', 5)?.spot).toEqual({ kind: 'line', below: 'a2x', depth: 3 });
	});

	it('over its own row, the line stays where the branch is and steps sideways change only its depth', () => {
		expect(drop('B', 'B', 'into', 0)).toEqual({
			spot: { kind: 'line', below: 'a2x', depth: 0 },
			target: { kind: 'between', parentPath: '根', after: 'A' },
		});
		expect(drop('B', 'B', 'after', 1)).toEqual({
			spot: { kind: 'line', below: 'a2x', depth: 1 },
			target: { kind: 'between', parentPath: 'A', after: 'a2' },
		});
		// 最後の子は、左へずらすと段を上げる。
		expect(drop('c1', 'c1', 'into', 0)).toEqual({
			spot: { kind: 'line', below: 'C', depth: 0 },
			target: { kind: 'between', parentPath: '根', after: 'C' },
		});
	});

	it('skips the rows of the dragged subtree and gives nothing over its descendants', () => {
		expect(drop('A', 'a2x', 'after', 0)).toBeNull();
		expect(drop('A', 'a1', 'into', 0)).toBeNull();
		expect(drop('A', 'B', 'before', 1)).toEqual({
			spot: { kind: 'line', below: null, depth: 0 },
			target: { kind: 'between', parentPath: '根', after: null },
		});
	});

	it('below an expanded row the line is forced to its first child', () => {
		expect(drop('B', 'C', 'after', 0)).toEqual({
			spot: { kind: 'line', below: 'C', depth: 1 },
			target: { kind: 'between', parentPath: 'C', after: null },
		});
	});

	it('below a collapsed row, one step right boxes the row, as the branch goes after its hidden children', () => {
		const folded = outlineRows(nodes, new Set(['C']), '根');
		expect(dropAt(folded, '根', 'B', { over: 'C', zone: 'after', depth: 1 })).toEqual({
			spot: { kind: 'into', path: 'C' },
			target: { kind: 'into', parentPath: 'C' },
		});
	});

	it('gives nothing for a row that is not shown', () => {
		expect(drop('B', 'ない', 'after', 0)).toBeNull();
		expect(drop('ない', 'A', 'after', 0)).toBeNull();
	});
});
