import { describe, expect, it } from 'vitest';
import type { IssueTree, IssueTreeNode } from '../src/core/issue-tree';
import { visibleRows } from '../src/core/outline';
import { branchNumbers, countFocused, filterTree, keepFocused, NO_FILTER, subtreeOf } from '../src/core/tree-filter';

const node = (path: string, children: IssueTreeNode[] = []): IssueTreeNode => ({ name: path, path, children });

// 根
// ├ A ├ a1 └ a1x
// │   └ a2
// ├ B └ b1
// └ C
const tree: IssueTree = {
	title: '根',
	rootPath: '根',
	roots: [
		node('A', [node('a1', [node('a1x')]), node('a2')]),
		node('B', [node('b1')]),
		node('C'),
	],
};
const starred = (...paths: string[]) => (path: string) => paths.includes(path);
/** 残した枝の形（パスと子）。 */
const shape = (nodes: readonly IssueTreeNode[]): unknown[] => nodes.map((n) => (n.children.length > 0 ? [n.path, shape(n.children)] : n.path));

describe('keepFocused', () => {
	it('keeps a starred branch with its ancestors, dims the ancestors, and leaves out what is under the star', () => {
		const kept = keepFocused(tree.roots, starred('a1x', 'B'));
		expect(shape(kept.nodes)).toEqual([['A', [['a1', ['a1x']]]], 'B']);
		expect(kept.dimmed.sort()).toEqual(['A', 'a1']);
	});

	it('keeps a star right under the root on its own', () => {
		const kept = keepFocused(tree.roots, starred('C'));
		expect(shape(kept.nodes)).toEqual(['C']);
		expect(kept.dimmed).toEqual([]);
	});

	it('keeps a star below another star, and the branch between them is dimmed', () => {
		const kept = keepFocused(tree.roots, starred('A', 'a1x'));
		expect(shape(kept.nodes)).toEqual([['A', [['a1', ['a1x']]]]]);
		expect(kept.dimmed).toEqual(['a1']);
	});

	it('keeps nothing when no branch is starred', () => {
		expect(keepFocused(tree.roots, starred())).toEqual({ nodes: [], dimmed: [] });
	});

	it('does not change the tree it filters', () => {
		keepFocused(tree.roots, starred('a1x'));
		expect(visibleRows(tree.roots, new Set())).toEqual(['A', 'a1', 'a1x', 'a2', 'B', 'b1', 'C']);
	});
});

describe('subtreeOf', () => {
	it('gives the way down from the root and the children of the branch', () => {
		const below = subtreeOf(tree.roots, 'a1');
		expect(below?.trail.map((n) => n.path)).toEqual(['A', 'a1']);
		expect(shape(below?.nodes ?? [])).toEqual(['a1x']);
		expect(subtreeOf(tree.roots, 'C')?.nodes).toEqual([]);
	});

	it('gives null for a branch that is not in the tree (an orphan, a loop, another tree)', () => {
		expect(subtreeOf(tree.roots, '迷子')).toBeNull();
	});
});

describe('filterTree', () => {
	it('shows the whole tree without a filter', () => {
		expect(filterTree(tree, NO_FILTER, starred('A'))).toEqual({ nodes: tree.roots, rootPath: '根', trail: [], dimmed: [] });
	});

	it('shows only what is under the branch, with that branch as the root', () => {
		const view = filterTree(tree, { focusedOnly: false, subtreeRoot: 'A' }, starred());
		expect(shape(view.nodes)).toEqual([['a1', ['a1x']], 'a2']);
		expect(view.rootPath).toBe('A');
		expect(view.trail.map((n) => n.path)).toEqual(['A']);
	});

	it('stacks the two: stars and their ancestors under the branch only', () => {
		const view = filterTree(tree, { focusedOnly: true, subtreeRoot: 'A' }, starred('a1x', 'B'));
		expect(shape(view.nodes)).toEqual([['a1', ['a1x']]]);
		expect(view.dimmed).toEqual(['a1']);
		expect(view.rootPath).toBe('A');
	});

	it('does not count the star of the branch the view is rooted at', () => {
		const view = filterTree(tree, { focusedOnly: true, subtreeRoot: 'B' }, starred('B'));
		expect(view.nodes).toEqual([]);
		expect(countFocused(subtreeOf(tree.roots, 'B')?.nodes ?? [], starred('B'))).toBe(0);
	});

	it('shows the whole tree when the branch is the root or is not in this tree', () => {
		for (const subtreeRoot of ['根', '迷子', '別の木の枝']) {
			const view = filterTree(tree, { focusedOnly: false, subtreeRoot }, starred());
			expect(view).toEqual({ nodes: tree.roots, rootPath: '根', trail: [], dimmed: [] });
		}
	});
});

describe('countFocused', () => {
	it('counts every starred branch at any depth', () => {
		expect(countFocused(tree.roots, starred('A', 'a1x', 'C', '迷子'))).toBe(3);
		expect(countFocused(tree.roots, starred())).toBe(0);
	});
});

describe('branchNumbers', () => {
	it('numbers the branches as in the whole tree', () => {
		expect(Object.fromEntries(branchNumbers(tree.roots))).toEqual({
			A: '1', a1: '1.1', a1x: '1.1.1', a2: '1.2', B: '2', b1: '2.1', C: '3',
		});
	});
});
