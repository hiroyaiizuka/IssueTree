import type { DropTarget } from './branch-moves';
import type { IssueTreeNode } from './issue-tree';

// ドラッグで落とす先を、ポインタの乗っている行・行の中の高さ・横のずれから決める（docs/requirements.md の 4.1「ドラッグで動かす」）。
// DOM を知らない。行の並びと段（depth）だけで決め、印（線か囲み）と DropTarget を返す。

/** パネルに見えている枝の行（上から順）。depth は根の直下が 0。 */
export interface OutlineRow {
	path: string;
	depth: number;
	parentPath: string;
}

/** 行の中のどこに乗っているか：上 1/3 は前、真ん中 1/3 はその枝の子、下 1/3 は後。 */
export type RowZone = 'before' | 'into' | 'after';

/** 印。into はその行の囲み、line は below の行の下（null なら先頭の行の上）に depth の段で引く線。 */
export type DropSpot
	= | { kind: 'into'; path: string }
		| { kind: 'line'; below: string | null; depth: number };

export interface DropPoint {
	/** ポインタが乗っている行。 */
	over: string;
	zone: RowZone;
	/** 横の位置から求めた段（つかんだ枝の段 ＋ 横にずらした段の数）。線の段は、前後の行で許す範囲に収める。 */
	depth: number;
}

/** 折りたたみを踏まえて、パネルに見えている行。 */
export function outlineRows(nodes: readonly IssueTreeNode[], collapsed: ReadonlySet<string>, rootPath: string): OutlineRow[] {
	const rows: OutlineRow[] = [];
	const visit = (level: readonly IssueTreeNode[], depth: number, parentPath: string) => {
		for (const node of level) {
			rows.push({ path: node.path, depth, parentPath });
			if (!collapsed.has(node.path)) visit(node.children, depth + 1, node.path);
		}
	};
	visit(nodes, 0, rootPath);
	return rows;
}

/** 行の中の高さ（0 が上端、1 が下端）から、乗っている所。 */
export function rowZone(fraction: number): RowZone {
	if (fraction < 1 / 3) return 'before';
	if (fraction > 2 / 3) return 'after';
	return 'into';
}

/**
 * moved の枝を point に落とすときの印と落とす先。自分の子孫の上では null。自分の行の上では、今の位置の線（横のずれで段だけ変える）。
 * 線は前の行と次の行の間に引き、段は「次の行の段」から「前の行の段 ＋ 1」の間に収める。前の行の段 ＋ 1 で、前の行に見えている子が
 * 無ければ、前の行の子の末尾（Tab と同じ）。落とせるか（輪にならないか・位置が変わるか）は planDrop が決める。
 */
export function dropAt(
	rows: readonly OutlineRow[],
	rootPath: string,
	moved: string,
	point: DropPoint,
): { spot: DropSpot; target: DropTarget } | null {
	const start = rows.findIndex((row) => row.path === moved);
	const over = rows.findIndex((row) => row.path === point.over);
	if (start === -1 || over === -1) return null;
	const end = subtreeEnd(rows, start);
	if (over > start && over < end) return null;
	// つかんだ枝と子孫を抜いた行の間に落とす。
	const outer = [...rows.slice(0, start), ...rows.slice(end)];
	let above: number;
	if (over === start) {
		above = start - 1;
	} else {
		const at = outer.findIndex((row) => row.path === point.over);
		if (point.zone === 'into') return { spot: { kind: 'into', path: point.over }, target: { kind: 'into', parentPath: point.over } };
		above = point.zone === 'before' ? at - 1 : at;
	}
	const prev = outer[above];
	const next = outer[above + 1];
	const depth = Math.max(next?.depth ?? 0, Math.min(prev ? prev.depth + 1 : 0, point.depth));
	const spot: DropSpot = { kind: 'line', below: prev?.path ?? null, depth };
	if (!prev) return { spot, target: { kind: 'between', parentPath: rootPath, after: null } };
	if (depth === prev.depth + 1) {
		// 前の行の子が見えていれば（次の行がその子）その先頭、見えていなければ（子が無いか折りたたんである）子の末尾。
		const target: DropTarget = next?.depth === depth
			? { kind: 'between', parentPath: prev.path, after: null }
			: { kind: 'into', parentPath: prev.path };
		return { spot, target };
	}
	// 前の行か、その祖先のうち depth の段の行の次の兄弟になる。
	let i = above;
	while (i > 0 && (outer[i]?.depth ?? 0) > depth) i--;
	const sibling = outer[i] ?? prev;
	return { spot, target: { kind: 'between', parentPath: sibling.parentPath, after: sibling.path } };
}

/** rows[start] の子孫の行が終わる次の位置。 */
function subtreeEnd(rows: readonly OutlineRow[], start: number): number {
	const depth = rows[start]?.depth ?? 0;
	let end = start + 1;
	while (end < rows.length && (rows[end]?.depth ?? 0) > depth) end++;
	return end;
}
