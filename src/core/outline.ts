import { type IssueTreeNode, trailTo } from './issue-tree';

// パネルの行の並びと折りたたみ。折りたたみはビューの状態で、ファイルに書かない。

/** 折りたたみを踏まえて、パネルに見えている枝のパス（上から順）。折りたたんだ枝の子孫は飛ばす。 */
export function visibleRows(nodes: readonly IssueTreeNode[], collapsed: ReadonlySet<string>): string[] {
	const rows: string[] = [];
	const visit = (level: readonly IssueTreeNode[]) => {
		for (const node of level) {
			rows.push(node.path);
			if (!collapsed.has(node.path)) visit(node.children);
		}
	};
	visit(nodes);
	return rows;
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
