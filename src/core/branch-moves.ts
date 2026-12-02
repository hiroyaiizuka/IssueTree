import { appendOrder, type ChildPlace, insertOrder, type Sibling } from './child-order';
import type { ParentLinkForest } from './parent-links';

// キーボードで枝を動かす規則（docs/requirements.md の 4.1「キーボードで動かす」）。
// どこへ動かし、どのノートに何を書くかを決めるだけで、書くのは呼び出し側。

/** Alt+↑・Alt+↓・Tab・Shift+Tab。 */
export type MoveKind = 'up' | 'down' | 'indent' | 'outdent';

/** 1 枚のノートに書くこと。from は書く前の居場所、place は書いた後の居場所（order が null なら `order` を消す）。 */
export interface PlacementWrite {
	path: string;
	from: ChildPlace;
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
	const siblings: Sibling[] = [...forest.children(parentPath)];
	const index = siblings.findIndex((sibling) => sibling.path === path);
	const self = siblings[index];
	if (!self) return null;
	const from = { parentPath, order: self.order };

	switch (kind) {
		case 'up':
		case 'down': {
			const to = kind === 'up' ? index - 1 : index + 1;
			if (to < 0 || to >= siblings.length) return null;
			const placed = siblings.filter((sibling) => sibling.path !== path);
			placed.splice(to, 0, self);
			return between(placed, to, from, parentPath, false);
		}
		case 'indent': {
			const target = siblings[index - 1];
			// 1 つ上の兄弟は自分の子孫になりえないが、輪を作らないよう、相手の根までの道に自分がいないことを確かめる。
			if (!target || isWithin(forest, target.path, path)) return null;
			const order = appendOrder(forest.children(target.path).map((child) => child.order));
			return { moved: path, renumbered: false, writes: [{ path, from, place: { parentPath: target.path, order }, writesParent: true }] };
		}
		case 'outdent': {
			if (trail.length < 2) return null;
			const grandparentPath = trail[trail.length - 3]?.path ?? tree.rootPath;
			const placed: Sibling[] = [...forest.children(grandparentPath)];
			const to = placed.findIndex((sibling) => sibling.path === parentPath) + 1;
			if (to === 0) return null;
			placed.splice(to, 0, self);
			return between(placed, to, from, grandparentPath, true);
		}
	}
}

/** path が ancestor 自身か、その子孫か。 */
function isWithin(forest: ParentLinkForest, path: string, ancestor: string): boolean {
	const place = forest.place(path);
	return path === ancestor || (place?.kind === 'branch' && place.trail.some((node) => node.path === ancestor));
}

/** 間に入れる規則で書くこと。placed[index] が動かす枝で、from はその書く前の居場所。動かした枝を先頭に置く。 */
function between(placed: Sibling[], index: number, from: ChildPlace, parentPath: string, writesParent: boolean): MovePlan {
	const moved = placed[index]?.path ?? '';
	const current = new Map(placed.map((sibling) => [sibling.path, sibling.order]));
	const orders = insertOrder(placed, index);
	const own = orders.find((write) => write.path === moved);
	const writes: PlacementWrite[] = orders
		.filter((write) => write.path !== moved)
		.map((write) => ({
			path: write.path,
			from: { parentPath, order: current.get(write.path) ?? null },
			place: { parentPath, order: write.order },
			writesParent: false,
		}));
	const renumbered = writes.length > 0;
	// 振り直しで自分の `order` がたまたま変わらなくても、別の親に入れるなら `parent` は書く。
	if (own || writesParent) writes.unshift({ path: moved, from, place: { parentPath, order: own ? own.order : from.order }, writesParent });
	return { moved, writes, renumbered };
}
