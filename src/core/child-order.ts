// 兄弟の順番の「末尾に入れる」「間に入れる」規則（docs/architecture.md の「兄弟の順番」）。

/** 子のノートの居場所：解いた親のパスと、`order`（数でなければ null）。 */
export interface ChildPlace {
	parentPath: string;
	order: number | null;
}

/** 兄弟の 1 枚：パスと `order`（数でなければ null）。 */
export interface Sibling {
	path: string;
	order: number | null;
}

/** 1 枚のノートに書く `order`。 */
export interface OrderWrite {
	path: string;
	order: number;
}

/** 振り直しの間隔（10、20、30 …）と、末尾・先頭に足す幅。 */
const STEP = 10;

/** 真ん中の値に許す小数の桁数。超えたら振り直す。 */
const MAX_DECIMALS = 6;

/** frontmatter の `order` の値。数（有限）でなければ「`order` を持たない」と数える。 */
export function numericOrder(value: unknown): number | null {
	return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * 兄弟の `order` から、末尾に入れる子の `order` を決める。兄弟が無ければ 10、みな数なら最大＋10、
 * 数でない（無い）兄弟が 1 つでもあれば null（書かない）。
 */
export function appendOrder(siblings: readonly (number | null)[]): number | null {
	if (siblings.length === 0) return STEP;
	let max = -Infinity;
	for (const order of siblings) {
		if (order === null) return null;
		max = Math.max(max, order);
	}
	return max + STEP;
}

/**
 * 間に入れる規則。placed は動かした後の兄弟の並び（動かす枝を index に置いたもの。ほかは今の `order` のまま）。
 * 返すのは書く `order`：ふつうは動かした 1 枚だけ（前後の真ん中、末尾なら前＋10、先頭なら次−10）。
 * 前後の兄弟が `order` を持たない・真ん中が取れない（同じ値・小数が 6 桁を超える）ときは、
 * 兄弟を 10、20、30 … と振り直し、値の変わるノートをみな返す。
 */
export function insertOrder(placed: readonly Sibling[], index: number): OrderWrite[] {
	const moved = placed[index];
	if (!moved) return [];
	const order = betweenOrder(placed[index - 1], placed[index + 1]);
	if (order !== null) return [{ path: moved.path, order }];
	return placed.flatMap((sibling, i) => {
		const renumbered = (i + 1) * STEP;
		return sibling.order === renumbered ? [] : [{ path: sibling.path, order: renumbered }];
	});
}

/** 前と次の兄弟の間に入る `order`。取れなければ null（振り直す）。 */
function betweenOrder(before: Sibling | undefined, after: Sibling | undefined): number | null {
	if (before && before.order === null) return null;
	if (after && after.order === null) return null;
	const low = before?.order ?? null;
	const high = after?.order ?? null;
	let order = STEP;
	if (low !== null && high !== null) order = (low + high) / 2;
	else if (low !== null) order = low + STEP;
	else if (high !== null) order = high - STEP;
	if (low !== null && !(order > low)) return null;
	if (high !== null && !(order < high)) return null;
	return hasAtMostDecimals(order, MAX_DECIMALS) ? order : null;
}

function hasAtMostDecimals(value: number, digits: number): boolean {
	return Number.isFinite(value) && Number(value.toFixed(digits)) === value;
}
