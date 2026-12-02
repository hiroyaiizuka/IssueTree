import { describe, expect, it } from 'vitest';
import type { IssueTreeNode } from '../src/core/issue-tree';
import { buildForest, canAttachParent, type ParentLink, parentChoices, type TreeNote } from '../src/core/parent-links';

const root = (path: string): TreeNote => ({ path, root: true, order: null, parent: { kind: 'none' } });

/** parentPath に解ける `[[名前]]` を持つ枝。 */
const branch = (path: string, parentPath: string, order: number | null = null, ambiguous = false): TreeNote => ({
	path,
	root: false,
	order,
	parent: { kind: 'link', link: parentPath.replace(/^.*\//, '').replace(/\.md$/, ''), resolvedPath: parentPath, ambiguous },
});

const withParent = (path: string, parent: ParentLink): TreeNote => ({ path, root: false, order: null, parent });

// 名前と子だけを見る形に縮める。
function shape(nodes: IssueTreeNode[]): unknown[] {
	return nodes.map((node) => (node.children.length === 0 ? node.name : { [node.name]: shape(node.children) }));
}

describe('buildForest', () => {
	const notes = [
		root('t/読書会.md'),
		branch('t/枝1 改善.md', 't/読書会.md', 20),
		branch('t/枝0 何を回す.md', 't/読書会.md', 10),
		branch('t/資料.md', 't/読書会.md'),
		branch('t/問い - 数字.md', 't/枝1 改善.md', 20),
		branch('t/問い - 始まる.md', 't/枝1 改善.md', 10),
		branch('t/詰まり.md', 't/枝0 何を回す.md'),
	];

	it('nests the branches by parent and orders siblings by order', () => {
		const [tree] = buildForest(notes).trees;
		expect(tree?.title).toBe('読書会');
		expect(tree?.rootPath).toBe('t/読書会.md');
		expect(shape(tree?.roots ?? [])).toEqual([
			{ '枝0 何を回す': ['詰まり'] },
			{ '枝1 改善': ['問い - 始まる', '問い - 数字'] },
			'資料',
		]);
	});

	it('puts siblings without order after those with it, in natural name order', () => {
		const forest = buildForest([
			root('r.md'),
			branch('問い 10回目.md', 'r.md'),
			branch('問い 2回目.md', 'r.md'),
			branch('b.md', 'r.md', 5),
			branch('a.md', 'r.md', 5),
			branch('z.md', 'r.md', 1.5),
		]);
		expect(shape(forest.trees[0]?.roots ?? [])).toEqual(['z', 'a', 'b', '問い 2回目', '問い 10回目']);
	});

	it('places a branch in its tree with the trail from the root, and the root itself', () => {
		const forest = buildForest(notes);
		const place = forest.place('t/問い - 数字.md');
		expect(place?.kind).toBe('branch');
		if (place?.kind !== 'branch') return;
		expect(place.tree.title).toBe('読書会');
		expect(place.trail.map((node) => node.name)).toEqual(['枝1 改善', '問い - 数字']);
		expect(forest.place('t/読書会.md')?.kind).toBe('root');
		expect(forest.place('Welcome.md')).toBeNull();
	});

	it('shows only the tree of the open note when the vault has two roots', () => {
		const forest = buildForest([...notes, root('u/別の木.md'), branch('u/別の枝.md', 'u/別の木.md')]);
		expect(forest.trees.map((tree) => tree.title)).toEqual(['読書会', '別の木']);
		const place = forest.place('u/別の枝.md');
		expect(place?.kind === 'branch' && place.tree.title).toBe('別の木');
		expect(place?.kind === 'branch' && shape(place.tree.roots)).toEqual(['別の枝']);
	});

	it('reads a note with both root and parent as a root', () => {
		const forest = buildForest([{ ...branch('r.md', 'x.md'), root: true }, branch('x.md', 'r.md')]);
		expect(forest.place('r.md')?.kind).toBe('root');
		expect(shape(forest.trees[0]?.roots ?? [])).toEqual(['x']);
	});

	it('marks a branch whose parent is ambiguous, keeping it where Obsidian resolved it', () => {
		const forest = buildForest([root('r.md'), branch('a.md', 'r.md'), branch('child.md', 'a.md', null, true)]);
		expect(forest.trees[0]?.roots[0]?.children[0]).toEqual({ name: 'child', path: 'child.md', children: [], ambiguousParent: true });
		expect(forest.trees[0]?.roots[0]?.ambiguousParent).toBeUndefined();
	});

	describe('branches without a parent', () => {
		const orphanOf = (extra: TreeNote[], path: string) => {
			const place = buildForest([root('r.md'), ...extra]).place(path);
			if (place?.kind !== 'orphan') throw new Error(`${path} is ${place?.kind ?? 'not a tree note'}`);
			return place;
		};

		it('says so for a note without parent, keeping its children under it', () => {
			const place = orphanOf([withParent('a.md', { kind: 'none' }), branch('b.md', 'a.md')], 'a.md');
			expect(place.reason).toEqual({ kind: 'no-parent' });
			expect(shape([place.node])).toEqual([{ a: ['b'] }]);
		});

		it('says so for a parent that is not a link', () => {
			expect(orphanOf([withParent('a.md', { kind: 'not-a-link' })], 'a.md').reason).toEqual({ kind: 'not-a-link' });
		});

		it('names the link that does not resolve, as after the parent note is deleted', () => {
			const place = orphanOf([
				withParent('a.md', { kind: 'link', link: '消した枝', resolvedPath: null, ambiguous: false }),
				branch('b.md', 'a.md'),
			], 'a.md');
			expect(place.reason).toEqual({ kind: 'unresolved', link: '消した枝' });
			expect(shape([place.node])).toEqual([{ a: ['b'] }]);
		});

		it('names the note when the parent resolves to a note that is not an issue tree note', () => {
			const place = orphanOf([withParent('a.md', { kind: 'link', link: 'メモ', resolvedPath: 'notes/メモ.md', ambiguous: false })], 'a.md');
			expect(place.reason).toEqual({ kind: 'not-issue-tree', link: 'メモ', name: 'メモ' });
		});

		it('names the ancestor for a note below a branch without a parent', () => {
			const place = orphanOf([withParent('a.md', { kind: 'none' }), branch('b.md', 'a.md'), branch('c.md', 'b.md')], 'c.md');
			expect(place.reason).toEqual({ kind: 'orphan-ancestor', ancestor: 'a' });
		});

		it('stops on a loop and shows every note in it, and below it, as without a parent', () => {
			const loop = [branch('a.md', 'b.md'), branch('b.md', 'a.md'), branch('c.md', 'a.md')];
			const forest = buildForest([root('r.md'), ...loop]);
			expect(forest.trees[0]?.roots).toEqual([]);
			for (const path of ['a.md', 'b.md', 'c.md']) {
				expect(forest.place(path)).toMatchObject({ kind: 'orphan', reason: { kind: 'cycle' } });
			}
			const place = forest.place('a.md');
			// b の子の a は 2 回目なので、そこで止まる。
			expect(place?.kind === 'orphan' && shape([place.node])).toEqual([{ a: ['b', 'c'] }]);
		});

		it('stops on a note that is its own parent', () => {
			expect(orphanOf([branch('a.md', 'a.md')], 'a.md').reason).toEqual({ kind: 'cycle' });
		});
	});
});

describe('ParentLinkForest.children', () => {
	const forest = buildForest([
		root('t/根.md'),
		branch('t/枝B.md', 't/根.md', 20),
		branch('t/枝A.md', 't/根.md', 10),
		branch('t/資料.md', 't/根.md'),
	]);

	it('lists the notes under a parent in sibling order, with their order', () => {
		expect(forest.children('t/根.md').map((child) => [child.path, child.order])).toEqual([
			['t/枝A.md', 10],
			['t/枝B.md', 20],
			['t/資料.md', null],
		]);
	});

	it('is empty for a note without children and for an unknown path', () => {
		expect(forest.children('t/枝A.md')).toEqual([]);
		expect(forest.children('無い.md')).toEqual([]);
	});
});

describe('parentChoices', () => {
	const forest = buildForest([
		root('t/根.md'),
		branch('t/枝A.md', 't/根.md', 10),
		branch('t/問い - 1.md', 't/枝A.md', 10),
		branch('t/問い - 2.md', 't/問い - 1.md'),
		branch('t/枝B.md', 't/根.md', 20),
		root('u/別の根.md'),
		withParent('t/迷子.md', { kind: 'none' }),
	]);
	const trails = (self: string) => parentChoices(forest.trees, self).map((choice) => choice.trail.join(' › '));

	it('offers every root and branch on a tree, in tree order, with the trail from the root', () => {
		expect(trails('t/迷子.md')).toEqual([
			'根',
			'根 › 枝A',
			'根 › 枝A › 問い - 1',
			'根 › 枝A › 問い - 1 › 問い - 2',
			'根 › 枝B',
			'別の根',
		]);
		expect(parentChoices(forest.trees, 't/迷子.md')[2]?.path).toBe('t/問い - 1.md');
	});

	it('leaves out the note itself and its descendants', () => {
		expect(trails('t/問い - 1.md')).toEqual(['根', '根 › 枝A', '根 › 枝B', '別の根']);
		expect(trails('t/枝A.md')).toEqual(['根', '根 › 枝B', '別の根']);
	});
});

describe('canAttachParent', () => {
	const forest = buildForest([
		root('t/根.md'),
		branch('t/枝A.md', 't/根.md', 10),
		branch('t/あいまい.md', 't/枝A.md', null, true),
		withParent('t/迷子.md', { kind: 'none' }),
		branch('t/迷子の子.md', 't/迷子.md'),
		branch('t/取り違え.md', 't/迷子.md', null, true),
		withParent('t/解けない.md', { kind: 'link', link: '無い', resolvedPath: null, ambiguous: false }),
	]);
	const can = (path: string) => canAttachParent(forest.place(path));

	it('offers it on a branch whose own parent is the problem', () => {
		expect(can('t/迷子.md')).toBe(true);
		expect(can('t/解けない.md')).toBe(true);
	});

	it('offers it on a branch on a tree whose parent is ambiguous', () => {
		expect(can('t/あいまい.md')).toBe(true);
	});

	it('leaves out a note whose own parent is fine and only an ancestor has none', () => {
		expect(can('t/迷子の子.md')).toBe(false);
	});

	it('offers it when the note has an ambiguous parent under a missing ancestor, since the link may have gone to the wrong note', () => {
		expect(can('t/取り違え.md')).toBe(true);
	});

	it('leaves out roots, branches with a clear parent, and notes outside every tree', () => {
		expect(can('t/根.md')).toBe(false);
		expect(can('t/枝A.md')).toBe(false);
		expect(can('無い.md')).toBe(false);
	});
});
