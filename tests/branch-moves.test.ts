import { describe, expect, it } from 'vitest';
import { planMove } from '../src/core/branch-moves';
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
