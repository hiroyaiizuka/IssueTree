import { type IssueTreeNode, trailTo } from './issue-tree';

// パネルの行の並びと折りたたみ。折りたたみはビューの状態で、ファイルに書かない。

/** パネルに見えている枝の行（上から順）。depth は根の直下が 0。 */
export interface OutlineRow {
	path: string;
	depth: number;
	parentPath: string;
	/** 子があって折りたたんである（子が見えていない）。 */
	folded: boolean;
}

/** 折りたたみを踏まえて、パネルに見えている行。折りたたんだ枝の子孫は飛ばす。 */
export function outlineRows(nodes: readonly IssueTreeNode[], collapsed: ReadonlySet<string>, rootPath: string): OutlineRow[] {
	const rows: OutlineRow[] = [];
	const visit = (level: readonly IssueTreeNode[], depth: number, parentPath: string) => {
		for (const node of level) {
			const folded = node.children.length > 0 && collapsed.has(node.path);
			rows.push({ path: node.path, depth, parentPath, folded });
			if (!folded) visit(node.children, depth + 1, node.path);
		}
	};
	visit(nodes, 0, rootPath);
	return rows;
}

/** 折りたたみを踏まえて、パネルに見えている枝のパス（上から順）。 */
export function visibleRows(nodes: readonly IssueTreeNode[], collapsed: ReadonlySet<string>): string[] {
	return outlineRows(nodes, collapsed, '').map((row) => row.path);
}

/** ↑↓・Home・End で選ぶ次の行。選んでいる行が見えていなければ、↓ は先頭、↑ は末尾から始める。 */
export function nextRow(rows: readonly string[], current: string | null, step: 'up' | 'down' | 'first' | 'last'): string | null {
	if (rows.length === 0) return null;
	const first = rows[0] ?? null;
	const last = rows[rows.length - 1] ?? null;
	if (step === 'first') return first;
	if (step === 'last') return last;
	const index = current === null ? -1 : rows.indexOf(current);
	if (index === -1) return step === 'down' ? first : last;
	return rows[Math.max(0, Math.min(rows.length - 1, index + (step === 'down' ? 1 : -1)))] ?? null;
}

/** その枝を見せるために広げる祖先のパス（上から順）。木に無ければ空。 */
export function ancestorsOf(nodes: IssueTreeNode[], path: string): string[] {
	return (trailTo(nodes, path) ?? []).slice(0, -1).map((node) => node.path);
}
