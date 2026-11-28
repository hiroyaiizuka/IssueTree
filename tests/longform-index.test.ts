import { describe, expect, it } from 'vitest';
import { type IssueTreeNode, trailTo } from '../src/core/issue-tree';
import { arraysToIndentedScenes, readLongformIndex, updateIndexPaths } from '../src/core/longform-index';

// 名前と子だけを見る形に縮める。
function shape(nodes: IssueTreeNode[]): unknown[] {
	return nodes.map((node) => (node.children.length === 0 ? node.name : { [node.name]: shape(node.children) }));
}

describe('arraysToIndentedScenes', () => {
	it('reads the nested example from Longform docs/MULTIPLE_SCENE_PROJECTS.md', () => {
		expect(arraysToIndentedScenes(['first scene', ['second scene', 'third scene'], 'fourth'])).toEqual([
			{ title: 'first scene', indent: 0 },
			{ title: 'second scene', indent: 1 },
			{ title: 'third scene', indent: 1 },
			{ title: 'fourth', indent: 0 },
		]);
	});

	it('reads the arbitrarily nested example from the same doc', () => {
		const scenes = [[['first scene'], 'second scene'], 'third scene', [[[[[['fourth']]]]]]];
		expect(arraysToIndentedScenes(scenes)).toEqual([
			{ title: 'first scene', indent: 2 },
			{ title: 'second scene', indent: 1 },
			{ title: 'third scene', indent: 0 },
			{ title: 'fourth', indent: 6 },
		]);
	});

	it('leaves the input array as it was', () => {
		const scenes = ['a', ['b']];
		arraysToIndentedScenes(scenes);
		expect(scenes).toEqual(['a', ['b']]);
	});
});

describe('readLongformIndex', () => {
	const ownerShape = {
		longform: {
			format: 'scenes',
			title: '読書会の集客',
			workflow: 'Default Workflow',
			sceneFolder: '/',
			scenes: [
				'木の全体',
				'枝0 何を回すか',
				['詰まりの場所', '告知の実務タスク'],
				'枝1 改善のループ',
				['問い - 始まるか', '問い - 数字は届くか'],
				'資料1 調査レポート',
			],
			ignoredFiles: [],
		},
	};

	it('builds the tree in the same order and nesting as scenes', () => {
		const reading = readLongformIndex('読書会/Index.md', ownerShape);
		expect(reading?.kind).toBe('tree');
		if (reading?.kind !== 'tree') return;
		expect(reading.tree.title).toBe('読書会の集客');
		expect(reading.tree.branchFolder).toBe('読書会');
		expect(shape(reading.tree.roots)).toEqual([
			'木の全体',
			{ '枝0 何を回すか': ['詰まりの場所', '告知の実務タスク'] },
			{ '枝1 改善のループ': ['問い - 始まるか', '問い - 数字は届くか'] },
			'資料1 調査レポート',
		]);
		expect(reading.tree.roots[1]?.children[0]?.path).toBe('読書会/詰まりの場所.md');
	});

	it('gives each scene the parent before it with a smaller indent, even when indents skip', () => {
		const reading = readLongformIndex('Index.md', {
			longform: { format: 'scenes', scenes: [[['first scene'], 'second scene'], 'third scene', [[[[[['fourth']]]]]]] },
		});
		if (reading?.kind !== 'tree') throw new Error('expected a tree');
		expect(shape(reading.tree.roots)).toEqual(['first scene', 'second scene', { 'third scene': ['fourth'] }]);
	});

	it('keeps an existing parent when a deeper scene follows a shallower one', () => {
		const reading = readLongformIndex('Index.md', {
			longform: { format: 'scenes', scenes: ['a', [['deep'], 'child'], 'b'] },
		});
		if (reading?.kind !== 'tree') throw new Error('expected a tree');
		expect(shape(reading.tree.roots)).toEqual([{ a: ['deep', 'child'] }, 'b']);
	});

	it('resolves notes under sceneFolder relative to the index folder', () => {
		const at = (indexPath: string, sceneFolder: string | undefined) => {
			const reading = readLongformIndex(indexPath, { longform: { format: 'scenes', sceneFolder, scenes: ['x'] } });
			return reading?.kind === 'tree' ? reading.tree.roots[0]?.path : undefined;
		};
		expect(at('Index.md', '/')).toBe('x.md');
		expect(at('Index.md', undefined)).toBe('x.md');
		expect(at('p/Index.md', 'scenes')).toBe('p/scenes/x.md');
		expect(at('p/Index.md', '/scenes/')).toBe('p/scenes/x.md');
		// Obsidian の normalizePath と同じく '.' は畳まない（Longform もそのパスで探す）。
		expect(at('p/Index.md', './')).toBe('p/./x.md');
	});

	it('falls back to the index name when there is no title', () => {
		const reading = readLongformIndex('p/My Index.md', { longform: { format: 'scenes', scenes: [] } });
		expect(reading?.kind === 'tree' && reading.tree.title).toBe('My Index');
	});

	it('does not treat a single-note project as a tree', () => {
		expect(readLongformIndex('Draft.md', { longform: { format: 'single', title: 'x' } })).toEqual({
			kind: 'single-note',
			indexPath: 'Draft.md',
		});
	});

	it('returns null for notes without longform or with an unknown format', () => {
		expect(readLongformIndex('a.md', undefined)).toBeNull();
		expect(readLongformIndex('a.md', { type: 'issue-tree' })).toBeNull();
		expect(readLongformIndex('a.md', { longform: { format: 'other' } })).toBeNull();
		expect(readLongformIndex('a.md', { longform: 'scenes' })).toBeNull();
	});
});

describe('trailTo', () => {
	const reading = readLongformIndex('Index.md', {
		longform: { format: 'scenes', scenes: ['a', ['b', ['c']], 'c'] },
	});
	if (reading?.kind !== 'tree') throw new Error('expected a tree');
	const { tree } = reading;

	it('returns the branches from the root down to the note', () => {
		expect(trailTo(tree.roots, 'b.md')?.map((node) => node.name)).toEqual(['a', 'b']);
	});

	it('uses the first match in scene order when a name appears twice', () => {
		expect(trailTo(tree.roots, 'c.md')?.map((node) => node.name)).toEqual(['a', 'b', 'c']);
	});

	it('returns null for a note outside the tree', () => {
		expect(trailTo(tree.roots, 'z.md')).toBeNull();
	});
});

describe('updateIndexPaths', () => {
	it('adds a note that gains longform, drops one that loses it, and reports both', () => {
		const paths = new Set(['old/Index.md']);
		expect(updateIndexPaths(paths, 'new/Index.md', { longform: { format: 'scenes' } })).toBe(true);
		expect(updateIndexPaths(paths, 'old/Index.md', { type: 'issue-tree' })).toBe(true);
		expect([...paths]).toEqual(['new/Index.md']);
	});

	it('reports false for a note that was never an index', () => {
		const paths = new Set<string>();
		expect(updateIndexPaths(paths, 'a.md', { type: 'issue-tree' })).toBe(false);
		expect(updateIndexPaths(paths, 'b.md', undefined)).toBe(false);
		expect(paths.size).toBe(0);
	});
});
