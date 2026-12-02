import { describe, expect, it } from 'vitest';
import type { IssueTreeNode } from '../src/core/issue-tree';
import { ancestorsOf, nextRow, visibleRows } from '../src/core/outline';

const node = (path: string, children: IssueTreeNode[] = []): IssueTreeNode => ({ name: path, path, children });
const nodes = [
	node('A', [node('a1', [node('a1x')]), node('a2')]),
	node('B'),
];

describe('visibleRows', () => {
	it('lists every branch top to bottom when nothing is collapsed', () => {
		expect(visibleRows(nodes, new Set())).toEqual(['A', 'a1', 'a1x', 'a2', 'B']);
	});

	it('skips the descendants of a collapsed branch, but keeps the branch itself', () => {
		expect(visibleRows(nodes, new Set(['a1']))).toEqual(['A', 'a1', 'a2', 'B']);
		expect(visibleRows(nodes, new Set(['A', 'a1']))).toEqual(['A', 'B']);
		expect(visibleRows(nodes, new Set(['B', 'gone']))).toEqual(['A', 'a1', 'a1x', 'a2', 'B']);
	});
});

describe('nextRow', () => {
	const rows = ['A', 'a1', 'a2', 'B'];

	it('moves one row and stops at the ends', () => {
		expect(nextRow(rows, 'a1', 'down')).toBe('a2');
		expect(nextRow(rows, 'a1', 'up')).toBe('A');
		expect(nextRow(rows, 'A', 'up')).toBe('A');
		expect(nextRow(rows, 'B', 'down')).toBe('B');
	});

	it('jumps to the first or last row', () => {
		expect(nextRow(rows, 'a1', 'first')).toBe('A');
		expect(nextRow(rows, 'a1', 'last')).toBe('B');
	});

	it('starts from the top going down and from the bottom going up when no shown row is chosen', () => {
		expect(nextRow(rows, null, 'down')).toBe('A');
		expect(nextRow(rows, 'a1x', 'up')).toBe('B');
		expect(nextRow([], null, 'down')).toBeNull();
	});
});

describe('ancestorsOf', () => {
	it('lists the branches to expand so that a branch shows', () => {
		expect(ancestorsOf(nodes, 'a1x')).toEqual(['A', 'a1']);
		expect(ancestorsOf(nodes, 'B')).toEqual([]);
		expect(ancestorsOf(nodes, 'gone')).toEqual([]);
	});
});
