import { describe, expect, it } from 'vitest';
import { locateBranch, locateTree } from '../src/core/locate-tree';
import { type IndexReading, readLongformIndex } from '../src/core/longform-index';

function reading(indexPath: string, longform: Record<string, unknown>): IndexReading {
	const result = readLongformIndex(indexPath, { longform });
	if (!result) throw new Error('not an index');
	return result;
}

const readings = [
	reading('b/Index.md', { format: 'scenes', title: 'B', scenes: ['shared', 'b1'] }),
	reading('a/Index.md', { format: 'scenes', title: 'A', scenes: ['a1', ['a2']] }),
	reading('Root.md', { format: 'scenes', title: 'Root', scenes: ['r1'] }),
	reading('draft/Index.md', { format: 'single', title: 'Draft' }),
];

const at = (path: string, issueTreeNote = true) => locateTree(readings, { path, issueTreeNote });
const summary = (path: string, issueTreeNote = true) => {
	const location = at(path, issueTreeNote);
	return location.kind === 'tree'
		? { tree: location.tree.title, trail: location.trail.map((node) => node.name), inTree: location.inTree }
		: location.kind;
};

describe('locateTree', () => {
	it('shows nothing when no note is open', () => {
		expect(locateTree(readings, null)).toEqual({ kind: 'no-file' });
	});

	it('finds the tree that lists the note, with the trail from the root', () => {
		expect(summary('a/a2.md')).toEqual({ tree: 'A', trail: ['a1', 'a2'], inTree: true });
	});

	it('shows the tree without a trail for the index itself', () => {
		expect(summary('b/Index.md')).toEqual({ tree: 'B', trail: [], inTree: true });
	});

	it('does not show a single-note project as a tree', () => {
		expect(summary('draft/Index.md')).toBe('single-note');
	});

	it('shows the tree for an issue-tree note in its folder that the tree does not list', () => {
		expect(summary('a/unlisted.md')).toEqual({ tree: 'A', trail: [], inTree: false });
	});

	it('ignores other notes in the folder, so a root-level index does not claim every root note', () => {
		expect(summary('a/unlisted.md', false)).toBe('no-tree');
		expect(summary('Welcome.md', false)).toBe('no-tree');
		expect(summary('r1.md', false)).toEqual({ tree: 'Root', trail: ['r1'], inTree: true });
	});

	it('picks the first index by path when two trees could own the note', () => {
		const twice = [
			reading('shared/Z.md', { format: 'scenes', title: 'Z', scenes: ['n'] }),
			reading('shared/Y.md', { format: 'scenes', title: 'Y', scenes: ['n'] }),
		];
		const location = locateTree(twice, { path: 'shared/n.md', issueTreeNote: true });
		expect(location.kind === 'tree' && location.tree.title).toBe('Y');
	});
});

describe('locateBranch', () => {
	const nested = [
		reading('Index.md', { format: 'scenes', title: 'Outer', scenes: ['原稿/Index'] }),
		reading('原稿/Index.md', { format: 'scenes', title: 'Inner', scenes: ['n'] }),
	];

	it('finds the tree that lists an index as a branch, whichever index sorts first', () => {
		expect(locateBranch(nested, '原稿/Index.md')?.title).toBe('Outer');
		expect(locateBranch([...nested].reverse(), '原稿/Index.md')?.title).toBe('Outer');
	});

	it('finds nothing for an index no tree lists, or a note outside every tree', () => {
		expect(locateBranch(nested, 'Index.md')).toBeNull();
		expect(locateBranch(readings, 'a/unlisted.md')).toBeNull();
		expect(locateBranch(readings, 'a/a2.md')?.title).toBe('A');
	});
});
