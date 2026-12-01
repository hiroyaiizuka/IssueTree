// 兄弟の順番の「末尾に入れる」規則（docs/architecture.md の「兄弟の順番」）。

/** 子のノートの居場所：解いた親のパスと、`order`（数でなければ null）。 */
export interface ChildPlace {
	parentPath: string;
	order: number | null;
}

/** frontmatter の `order` の値。数（有限）でなければ「`order` を持たない」と数える。 */
export function numericOrder(value: unknown): number | null {
	return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * 兄弟の `order` から、末尾に入れる子の `order` を決める。兄弟が無ければ 10、みな数なら最大＋10、
 * 数でない（無い）兄弟が 1 つでもあれば null（書かない）。
 */
export function appendOrder(siblings: readonly (number | null)[]): number | null {
	if (siblings.length === 0) return 10;
	let max = -Infinity;
	for (const order of siblings) {
		if (order === null) return null;
		max = Math.max(max, order);
	}
	return max + 10;
}

/**
 * parentPath の子の `order`。cache から読んだ子に、このセッションで書いたばかりの居場所（recent。子のパス → 居場所）を
 * 重ねる（cache は書いた後に遅れて変わるので、書いた値を優先する）。except は動かすノート自身で、兄弟に数えない。
 */
export function childOrders(
	parentPath: string,
	cached: readonly { path: string; order: number | null }[],
	recent: ReadonlyMap<string, ChildPlace>,
	except: string | null,
): (number | null)[] {
	const orders = cached
		.filter((child) => child.path !== except && !recent.has(child.path))
		.map((child) => child.order);
	for (const [path, place] of recent) {
		if (path !== except && place.parentPath === parentPath) orders.push(place.order);
	}
	return orders;
}
