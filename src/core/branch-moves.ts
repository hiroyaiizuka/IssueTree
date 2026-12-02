import { appendOrder, type ChildPlace, insertOrder, type Sibling } from './child-order';
import { type ParentLinkForest, parentChoices } from './parent-links';

// キーボードで枝を動かす規則（docs/requirements.md の 4.1「キーボードで動かす」）。
// どこへ動かし、どのノートに何を書くかを決めるだけで、書くのは呼び出し側。

/** Alt+↑・Alt+↓・Tab・Shift+Tab。 */
export type MoveKind = 'up' | 'down' | 'indent' | 'outdent';

/** 1 枚のノートに書くこと。place は書いた後の居場所（order が null なら `order` を消す）。 */
export interface PlacementWrite {
	path: string;
	place: ChildPlace;
	/** `parent` も書き換える（動かした枝を Tab・Shift+Tab で別の親に入れるときだけ）。 */
	writesParent: boolean;
}

export interface MovePlan {
	moved: string;
	/** 動かした枝が先頭。振り直すときは兄弟が続く。 */
	writes: PlacementWrite[];
	/** 動かした枝のほかに、兄弟の `order` も書く（書く前に枚数を出す）。 */
	renumbered: boolean;
}

/**
 * path の枝を kind のとおり動かすときに書くこと。動かせない（根・木の外・先頭で Alt+↑・末尾で Alt+↓・
 * 先頭の兄弟で Tab・根の直下で Shift+Tab）ときは null（何も書かない）。子孫は親を指すだけなので書かない。
 */
export function planMove(forest: ParentLinkForest, path: string, kind: MoveKind): MovePlan | null {
	const place = forest.place(path);
	if (place?.kind !== 'branch') return null;
	const { trail, tree } = place;
	const parentPath = trail[trail.length - 2]?.path ?? tree.rootPath;
	const siblings = siblingsOf(forest, parentPath);
	const index = siblings.findIndex((sibling) => sibling.path === path);
	const self = siblings[index];
	if (!self) return null;

	switch (kind) {
		case 'up':
		case 'down': {
			const to = kind === 'up' ? index - 1 : index + 1;
			if (to < 0 || to >= siblings.length) return null;
			const placed = siblings.filter((sibling) => sibling.path !== path);
			placed.splice(to, 0, self);
			return between(placed, to, path, parentPath, false);
		}
		case 'indent': {
			const target = siblings[index - 1];
			// 1 つ上の兄弟は自分の子孫になりえないが、輪を作らないよう「親を付ける」と同じ選べる親で確かめる。
			if (!target || !parentChoices(forest.trees, path).some((choice) => choice.path === target.path)) return null;
			const order = appendOrder(siblingsOf(forest, target.path).map((child) => child.order));
			return { moved: path, renumbered: false, writes: [{ path, place: { parentPath: target.path, order }, writesParent: true }] };
		}
		case 'outdent': {
			if (trail.length < 2) return null;
			const grandparentPath = trail[trail.length - 3]?.path ?? tree.rootPath;
			const placed = siblingsOf(forest, grandparentPath);
			const to = placed.findIndex((sibling) => sibling.path === parentPath) + 1;
			if (to === 0) return null;
			placed.splice(to, 0, self);
			return between(placed, to, path, grandparentPath, true);
		}
	}
}

/** 間に入れる規則で書くこと。動かした枝を先頭に置く。 */
function between(placed: Sibling[], index: number, moved: string, parentPath: string, writesParent: boolean): MovePlan {
	const orders = insertOrder(placed, index);
	const own = orders.find((write) => write.path === moved);
	const others = orders.filter((write) => write.path !== moved);
	const writes: PlacementWrite[] = others.map((write) => ({ path: write.path, place: { parentPath, order: write.order }, writesParent: false }));
	// 振り直しで自分の `order` がたまたま変わらなくても、別の親に入れるなら `parent` は書く。
	if (own || writesParent) {
		const order = own ? own.order : placed[index]?.order ?? null;
		writes.unshift({ path: moved, place: { parentPath, order }, writesParent });
	}
	return { moved, writes, renumbered: others.length > 0 };
}

function siblingsOf(forest: ParentLinkForest, parentPath: string): Sibling[] {
	return forest.children(parentPath).map(({ path, order }) => ({ path, order }));
}
