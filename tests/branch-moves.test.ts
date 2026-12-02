import { describe, expect, it } from 'vitest';
import { type MoveKind, planDrop, planMove } from '../src/core/branch-moves';
import { buildForest, type TreeNote } from '../src/core/parent-links';

const root = (path: string): TreeNote => ({ path, root: true, order: null, parent: { kind: 'none' } });
const branch = (path: string, parentPath: string, order: number | null = null): TreeNote => ({
	path,
	root: false,
	order,
	parent: { kind: 'link', link: parentPath.replace(/\.md$/, ''), resolvedPath: parentPath, ambiguous: false },
});

// 根
// ├ A (10)      ├ a1 (10)  └ a2 (20)
// ├ B (20)      ├ b1       └ b2 └ b2x (30)
// └ C
const forest = buildForest([
	root('根.md'),
	branch('A.md', '根.md', 10),
	branch('a1.md', 'A.md', 10),
	branch('a2.md', 'A.md', 20),
	branch('B.md', '根.md', 20),
	branch('b1.md', 'B.md'),
	branch('b2.md', 'B.md'),
	branch('b2x.md', 'b2.md', 30),
	branch('C.md', '根.md'),
	branch('迷子.md', 'どこにも無い.md'),
	branch('迷子の子.md', '迷子.md', 10),
	branch('迷子の弟.md', '迷子.md', 20),
]);

describe('planMove', () => {
	it('moves a branch one up among its siblings by writing only its order', () => {
		expect(planMove(forest, 'B.md', 'up')).toEqual({
			moved: 'B.md',
			renumbered: false,
			writes: [{ path: 'B.md', from: { parentPath: '根.md', order: 20 }, place: { parentPath: '根.md', order: 0 }, writesParent: false }],
		});
		expect(planMove(forest, 'a1.md', 'down')).toEqual({
			moved: 'a1.md',
			renumbered: false,
			writes: [{ path: 'a1.md', from: { parentPath: 'A.md', order: 10 }, place: { parentPath: 'A.md', order: 30 }, writesParent: false }],
		});
	});

	it('renumbers the siblings when the branch lands next to one without order', () => {
		expect(planMove(forest, 'A.md', 'down')).toEqual({
			moved: 'A.md',
			renumbered: true,
			writes: [
				{ path: 'A.md', from: { parentPath: '根.md', order: 10 }, place: { parentPath: '根.md', order: 20 }, writesParent: false },
				{ path: 'B.md', from: { parentPath: '根.md', order: 20 }, place: { parentPath: '根.md', order: 10 }, writesParent: false },
				{ path: 'C.md', from: { parentPath: '根.md', order: null }, place: { parentPath: '根.md', order: 30 }, writesParent: false },
			],
		});
	});

	it('writes nothing for the first branch moving up, the last moving down, the root, or a branch off the tree', () => {
		expect(planMove(forest, 'A.md', 'up')).toBeNull();
		expect(planMove(forest, 'C.md', 'down')).toBeNull();
		expect(planMove(forest, 'a2.md', 'down')).toBeNull();
		for (const kind of ['up', 'down', 'indent', 'outdent'] as const) {
			expect(planMove(forest, '根.md', kind)).toBeNull();
			expect(planMove(forest, '迷子の弟.md', kind)).toBeNull();
			expect(planMove(forest, 'ない.md', kind)).toBeNull();
		}
	});

	it('indents a branch to the end of the children of the sibling above it', () => {
		expect(planMove(forest, 'B.md', 'indent')).toEqual({
			moved: 'B.md',
			renumbered: false,
			writes: [{ path: 'B.md', from: { parentPath: '根.md', order: 20 }, place: { parentPath: 'A.md', order: 30 }, writesParent: true }],
		});
		// b1 と b2 は order を持たないので、order を書かない（消す）。
		expect(planMove(forest, 'C.md', 'indent')).toEqual({
			moved: 'C.md',
			renumbered: false,
			writes: [{ path: 'C.md', from: { parentPath: '根.md', order: null }, place: { parentPath: 'B.md', order: null }, writesParent: true }],
		});
	});

	it('does not indent the first sibling', () => {
		expect(planMove(forest, 'A.md', 'indent')).toBeNull();
		expect(planMove(forest, 'b1.md', 'indent')).toBeNull();
	});

	it('outdents a branch to right after its parent', () => {
		expect(planMove(forest, 'a1.md', 'outdent')).toEqual({
			moved: 'a1.md',
			renumbered: false,
			writes: [{ path: 'a1.md', from: { parentPath: 'A.md', order: 10 }, place: { parentPath: '根.md', order: 15 }, writesParent: true }],
		});
	});

	it('writes the parent of an outdented branch even when renumbering keeps its order', () => {
		expect(planMove(forest, 'b2x.md', 'outdent')).toEqual({
			moved: 'b2x.md',
			renumbered: true,
			writes: [
				{ path: 'b2x.md', from: { parentPath: 'b2.md', order: 30 }, place: { parentPath: 'B.md', order: 30 }, writesParent: true },
				{ path: 'b1.md', from: { parentPath: 'B.md', order: null }, place: { parentPath: 'B.md', order: 10 }, writesParent: false },
				{ path: 'b2.md', from: { parentPath: 'B.md', order: null }, place: { parentPath: 'B.md', order: 20 }, writesParent: false },
			],
		});
	});

	it('does not outdent a branch right under the root', () => {
		expect(planMove(forest, 'A.md', 'outdent')).toBeNull();
		expect(planMove(forest, 'C.md', 'outdent')).toBeNull();
	});
});

describe('planDrop', () => {
	it('puts a branch between two siblings of another parent, writing its parent and the order halfway', () => {
		expect(planDrop(forest, 'B.md', { kind: 'between', parentPath: 'A.md', after: 'a1.md' })).toEqual({
			moved: 'B.md',
			renumbered: false,
			writes: [{ path: 'B.md', from: { parentPath: '根.md', order: 20 }, place: { parentPath: 'A.md', order: 15 }, writesParent: true }],
		});
		expect(planDrop(forest, 'a2.md', { kind: 'between', parentPath: 'A.md', after: null })).toEqual({
			moved: 'a2.md',
			renumbered: false,
			writes: [{ path: 'a2.md', from: { parentPath: 'A.md', order: 20 }, place: { parentPath: 'A.md', order: 0 }, writesParent: false }],
		});
	});

	it('puts a branch at the end of the children of the branch it is dropped into, by the append rule', () => {
		expect(planDrop(forest, 'C.md', { kind: 'into', parentPath: 'A.md' })).toEqual({
			moved: 'C.md',
			renumbered: false,
			writes: [{ path: 'C.md', from: { parentPath: '根.md', order: null }, place: { parentPath: 'A.md', order: 30 }, writesParent: true }],
		});
		// b1 と b2 は order を持たないので、order を書かない（消す）。
		expect(planDrop(forest, 'a1.md', { kind: 'into', parentPath: 'B.md' })).toEqual({
			moved: 'a1.md',
			renumbered: false,
			writes: [{ path: 'a1.md', from: { parentPath: 'A.md', order: 10 }, place: { parentPath: 'B.md', order: null }, writesParent: true }],
		});
	});

	it('moves a branch dropped into its own parent to the end of its siblings, or writes nothing if it is already there', () => {
		expect(planDrop(forest, 'a1.md', { kind: 'into', parentPath: 'A.md' })).toEqual({
			moved: 'a1.md',
			renumbered: false,
			writes: [{ path: 'a1.md', from: { parentPath: 'A.md', order: 10 }, place: { parentPath: 'A.md', order: 30 }, writesParent: false }],
		});
		expect(planDrop(forest, 'a2.md', { kind: 'into', parentPath: 'A.md' })).toBeNull();
	});

	it('writes nothing for a drop into the branch itself or its descendants, which would make a loop', () => {
		expect(planDrop(forest, 'B.md', { kind: 'into', parentPath: 'B.md' })).toBeNull();
		expect(planDrop(forest, 'B.md', { kind: 'into', parentPath: 'b2x.md' })).toBeNull();
		expect(planDrop(forest, 'B.md', { kind: 'between', parentPath: 'b2.md', after: 'b2x.md' })).toBeNull();
	});

	it('writes nothing for a drop where the branch already is, the root, a branch off the tree, or a sibling that is not there', () => {
		expect(planDrop(forest, 'B.md', { kind: 'between', parentPath: '根.md', after: 'A.md' })).toBeNull();
		expect(planDrop(forest, 'A.md', { kind: 'between', parentPath: '根.md', after: null })).toBeNull();
		expect(planDrop(forest, '根.md', { kind: 'into', parentPath: 'A.md' })).toBeNull();
		expect(planDrop(forest, '迷子の弟.md', { kind: 'into', parentPath: 'A.md' })).toBeNull();
		expect(planDrop(forest, 'A.md', { kind: 'into', parentPath: '迷子.md' })).toBeNull();
		expect(planDrop(forest, 'C.md', { kind: 'between', parentPath: 'A.md', after: 'b1.md' })).toBeNull();
	});

	it('renumbers the siblings when the drop lands next to one without order', () => {
		expect(planDrop(forest, 'a1.md', { kind: 'between', parentPath: 'B.md', after: 'b1.md' })).toEqual({
			moved: 'a1.md',
			renumbered: true,
			writes: [
				{ path: 'a1.md', from: { parentPath: 'A.md', order: 10 }, place: { parentPath: 'B.md', order: 20 }, writesParent: true },
				{ path: 'b1.md', from: { parentPath: 'B.md', order: null }, place: { parentPath: 'B.md', order: 10 }, writesParent: false },
				{ path: 'b2.md', from: { parentPath: 'B.md', order: null }, place: { parentPath: 'B.md', order: 30 }, writesParent: false },
			],
		});
	});

	it('gives the same plan as the keyboard for the same place', () => {
		const same: [string, MoveKind, Parameters<typeof planDrop>[2]][] = [
			['B.md', 'up', { kind: 'between', parentPath: '根.md', after: null }],
			['a1.md', 'down', { kind: 'between', parentPath: 'A.md', after: 'a2.md' }],
			['B.md', 'indent', { kind: 'into', parentPath: 'A.md' }],
			['b2x.md', 'outdent', { kind: 'between', parentPath: 'B.md', after: 'b2.md' }],
		];
		for (const [path, kind, target] of same) expect(planDrop(forest, path, target)).toEqual(planMove(forest, path, kind));
	});
});

describe('planMove in a filtered panel', () => {
	const kinds: MoveKind[] = ['up', 'down', 'indent', 'outdent'];
	const all = new Set(['A.md', 'a1.md', 'a2.md', 'B.md', 'b1.md', 'b2.md', 'b2x.md', 'C.md']);
	// 「選んだ枝だけ」で B が隠れている（A と C は見えている）。
	const hidingB = { rootPath: '根.md', visible: new Set(['A.md', 'a1.md', 'C.md']) };

	it('moves the same as without a filter when every branch is visible', () => {
		for (const path of all) {
			for (const kind of kinds) expect(planMove(forest, path, kind, { rootPath: '根.md', visible: all })).toEqual(planMove(forest, path, kind));
		}
	});

	it('jumps over a hidden sibling, with the order set among all the siblings', () => {
		expect(planMove(forest, 'A.md', 'down', hidingB)).toEqual(planDrop(forest, 'A.md', { kind: 'between', parentPath: '根.md', after: 'C.md' }));
		expect(planMove(forest, 'A.md', 'down', hidingB)?.writes.map((write) => [write.path, write.place.order])).toEqual([
			['A.md', 30], ['B.md', 10], ['C.md', 20],
		]);
		expect(planMove(forest, 'C.md', 'up', hidingB)).toEqual(planDrop(forest, 'C.md', { kind: 'between', parentPath: '根.md', after: null }));
		expect(planMove(forest, 'C.md', 'indent', hidingB)).toEqual(planDrop(forest, 'C.md', { kind: 'into', parentPath: 'A.md' }));
	});

	it('stops at the first and the last visible sibling', () => {
		expect(planMove(forest, 'A.md', 'up', hidingB)).toBeNull();
		expect(planMove(forest, 'A.md', 'indent', hidingB)).toBeNull();
		expect(planMove(forest, 'C.md', 'down', hidingB)).toBeNull();
	});

	it('does not outdent out of the branch the panel is rooted at', () => {
		const underB = { rootPath: 'B.md', visible: new Set(['b1.md', 'b2.md', 'b2x.md']) };
		expect(planMove(forest, 'b2.md', 'outdent', underB)).toBeNull();
		expect(planMove(forest, 'b2x.md', 'outdent', underB)).toEqual(planMove(forest, 'b2x.md', 'outdent'));
	});
});

describe('planDrop in a filtered panel', () => {
	const hidingB = { rootPath: '根.md', visible: new Set(['A.md', 'C.md']) };

	it('writes nothing for a drop where the branch already is among the visible siblings', () => {
		// C は見えている A のすぐ後ろにいる（間の B は隠れている）。
		expect(planDrop(forest, 'C.md', { kind: 'between', parentPath: '根.md', after: 'A.md' }, hidingB)).toBeNull();
		expect(planDrop(forest, 'C.md', { kind: 'into', parentPath: '根.md' }, hidingB)).toBeNull();
		expect(planDrop(forest, 'C.md', { kind: 'between', parentPath: '根.md', after: 'A.md' })).not.toBeNull();
	});

	it('still moves a branch to another visible place', () => {
		expect(planDrop(forest, 'C.md', { kind: 'between', parentPath: '根.md', after: null }, hidingB))
			.toEqual(planDrop(forest, 'C.md', { kind: 'between', parentPath: '根.md', after: null }));
		expect(planDrop(forest, 'A.md', { kind: 'into', parentPath: '根.md' }, hidingB)).toEqual(planDrop(forest, 'A.md', { kind: 'into', parentPath: '根.md' }));
	});
});
