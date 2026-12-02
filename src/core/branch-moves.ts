import { appendOrder, type ChildPlace, insertOrder, type Sibling } from './child-order';
import type { ParentLinkForest } from './parent-links';

// キーボードとドラッグで枝を動かす規則（docs/requirements.md の 4.1「キーボードで動かす」「ドラッグで動かす」）。
// どちらも落とす先（DropTarget）を決めて planDrop に渡すので、同じ位置へ動かせば同じことを書く。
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
 * 落とす先。into はその枝の子の末尾（Tab と同じ「末尾に入れる」規則）、between は parentPath の子の after の次
 * （after が null なら先頭。Alt+↑↓・Shift+Tab と同じ「間に入れる」規則）。after は動かす枝を除いた兄弟から選ぶ。
 */
export type DropTarget
	= | { kind: 'into'; parentPath: string }
		| { kind: 'between'; parentPath: string; after: string | null };

/**
 * 絞り込んだパネルで動かすときの範囲。visible は見えている枝で、兄弟はこれだけを数える（隠れた兄弟は飛び越える。
 * 書く `order` は木の全体の兄弟で決める）。rootPath は出している枝の根（「この枝の下だけ」の根か木の根）で、そこから外へは出さない。
 */
export interface MoveScope {
	rootPath: string;
	visible: ReadonlySet<string>;
}

/**
 * path の枝を kind のとおり動かすときに書くこと。動かせない（根・木の外・先頭で Alt+↑・末尾で Alt+↓・
 * 先頭の兄弟で Tab・根の直下で Shift+Tab）ときは null（何も書かない）。子孫は親を指すだけなので書かない。
 * scope があれば、先頭・末尾・上の兄弟は見えている兄弟で決め、scope の根の直下では Shift+Tab しない。
 */
export function planMove(forest: ParentLinkForest, path: string, kind: MoveKind, scope?: MoveScope): MovePlan | null {
	const place = forest.place(path);
	if (place?.kind !== 'branch') return null;
	const { trail, tree } = place;
	const parentPath = trail[trail.length - 2]?.path ?? tree.rootPath;
	const siblings = forest.children(parentPath).map((sibling) => sibling.path);
	const shown = scope ? visibleSiblings(siblings, path, scope) : siblings;
	const index = shown.indexOf(path);
	if (index === -1) return null;

	switch (kind) {
		case 'up': {
			const above = shown[index - 1];
			if (above === undefined) return null;
			// 上の兄弟のすぐ前（木の全体の兄弟で、その前の兄弟の次）に入る。
			return planDrop(forest, path, { kind: 'between', parentPath, after: siblings[siblings.indexOf(above) - 1] ?? null });
		}
		case 'down': {
			const next = shown[index + 1];
			return next === undefined ? null : planDrop(forest, path, { kind: 'between', parentPath, after: next });
		}
		case 'indent': {
			const above = shown[index - 1];
			return above === undefined ? null : planDrop(forest, path, { kind: 'into', parentPath: above });
		}
		case 'outdent': {
			if (trail.length < 2 || parentPath === scope?.rootPath) return null;
			const grandparentPath = trail[trail.length - 3]?.path ?? tree.rootPath;
			return planDrop(forest, path, { kind: 'between', parentPath: grandparentPath, after: parentPath });
		}
	}
}

/**
 * path の枝を target に落とすときに書くこと。落とせない（根・木の外・別の木・自分か自分の子孫の中・after が兄弟に無い）
 * ときと、今と同じ位置のときは null（何も書かない）。今の親に into で落とすと、兄弟の末尾へ「間に入れる」規則で動かす。
 * scope があれば、見えている兄弟の中で今と同じ位置（すぐ前の見えている兄弟の後・見えている兄弟の末尾）も null にする
 * （隠れた兄弟をまたいで `order` だけ書き換えると、パネルでは何も動かないのにノートが書き換わる）。
 */
export function planDrop(forest: ParentLinkForest, path: string, target: DropTarget, scope?: MoveScope): MovePlan | null {
	const place = forest.place(path);
	if (place?.kind !== 'branch') return null;
	const { trail, tree } = place;
	const parentPath = trail[trail.length - 2]?.path ?? tree.rootPath;
	const siblings: Sibling[] = [...forest.children(parentPath)];
	const index = siblings.findIndex((sibling) => sibling.path === path);
	const self = siblings[index];
	if (!self) return null;
	// 輪を作らない：新しい親が自分か自分の子孫なら落とさない。
	if (!inTree(forest, target.parentPath, tree.rootPath) || isWithin(forest, target.parentPath, path)) return null;
	const from = { parentPath, order: self.order };
	const others = forest.children(target.parentPath).filter((sibling) => sibling.path !== path);
	const moves = target.parentPath !== parentPath;
	if (scope && !moves) {
		const shown = visibleSiblings(siblings.map((sibling) => sibling.path), path, scope);
		const at = shown.indexOf(path);
		const unchanged = target.kind === 'into' ? at === shown.length - 1 : target.after === (shown[at - 1] ?? null);
		if (unchanged) return null;
	}

	if (target.kind === 'into' && moves) {
		const order = appendOrder(others.map((child) => child.order));
		return { moved: path, renumbered: false, writes: [{ path, from, place: { parentPath: target.parentPath, order }, writesParent: true }] };
	}
	let to = others.length;
	if (target.kind === 'between') {
		to = target.after === null ? 0 : others.findIndex((sibling) => sibling.path === target.after) + 1;
		if (to === 0 && target.after !== null) return null;
	}
	if (!moves && to === index) return null;
	const placed: Sibling[] = [...others];
	placed.splice(to, 0, self);
	return between(placed, to, from, target.parentPath, moves);
}

/** 絞り込んだパネルで見えている兄弟（動かす枝そのものは、いつも数える）。 */
function visibleSiblings(siblings: readonly string[], path: string, scope: MoveScope): string[] {
	return siblings.filter((sibling) => sibling === path || scope.visible.has(sibling));
}

/** path が rootPath の木の根か枝か。 */
function inTree(forest: ParentLinkForest, path: string, rootPath: string): boolean {
	const place = forest.place(path);
	if (place?.kind === 'root') return place.tree.rootPath === rootPath;
	return place?.kind === 'branch' && place.tree.rootPath === rootPath;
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
