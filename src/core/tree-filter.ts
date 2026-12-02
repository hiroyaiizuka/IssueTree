import { type IssueTree, type IssueTreeNode, trailTo } from './issue-tree';

// パネルの絞り込み（docs/requirements.md の 4.3「選ぶ」）。ビューの状態で、ファイルに書かない。
// 出す枝を決めるだけで、木そのもの（parent・order）は変えない。

export interface TreeFilter {
	/** 「選んだ枝だけ」：★の枝とその祖先だけを残す。★の枝の子孫は、★でなければ出さない。 */
	focusedOnly: boolean;
	/** 「この枝の下だけ」の根。その枝を根のように見て、子孫だけを出す。null（か木の根）なら木の全体。 */
	subtreeRoot: string | null;
}

export const NO_FILTER: TreeFilter = { focusedOnly: false, subtreeRoot: null };

export interface FilteredTree {
	/** 出す枝（木の根か、部分木の根の直下）。 */
	nodes: IssueTreeNode[];
	/** 出す枝の根：部分木の根のパスか、木の根のパス。 */
	rootPath: string;
	/** 木の根の直下から部分木の根までの道（部分木でなければ空）。パンくずに使う。 */
	trail: IssueTreeNode[];
	/** ★でなく、★の枝の祖先として残した枝（薄く出す）。「選んだ枝だけ」でなければ空。 */
	dimmed: string[];
}

/** その枝の下だけ：根からその枝までの道と、その枝の子。木に無い枝（親の無い枝・輪・別の木）は null。 */
export function subtreeOf(nodes: readonly IssueTreeNode[], path: string): { trail: IssueTreeNode[]; nodes: IssueTreeNode[] } | null {
	const trail = trailTo([...nodes], path);
	const node = trail?.[trail.length - 1];
	return trail && node ? { trail, nodes: node.children } : null;
}

/**
 * 選んだ枝だけ：★の枝と、★の枝を子孫に持つ枝（祖先）だけを残す。★の枝の子孫は、★の枝か★の枝の祖先のときだけ残る。
 * dimmed は残した枝のうち★でないもの（祖先として残した枝）。
 */
export function keepFocused(
	nodes: readonly IssueTreeNode[],
	isFocused: (path: string) => boolean,
): { nodes: IssueTreeNode[]; dimmed: string[] } {
	const dimmed: string[] = [];
	const prune = (level: readonly IssueTreeNode[]): IssueTreeNode[] => level.flatMap((node) => {
		const children = prune(node.children);
		const focused = isFocused(node.path);
		if (!focused && children.length === 0) return [];
		if (!focused) dimmed.push(node.path);
		return [{ ...node, children }];
	});
	return { nodes: prune(nodes), dimmed };
}

/**
 * 絞り込んで出す枝。「この枝の下だけ」を先に、「選んだ枝だけ」をその中で重ねる。部分木の根が木に無いときは、木の全体を出す
 * （その枝は別の木にあるか、消えた）。部分木の根は行に出ず、★でも数えない（木の根と同じ）。
 */
export function filterTree(tree: IssueTree, filter: TreeFilter, isFocused: (path: string) => boolean): FilteredTree {
	const subtree = filter.subtreeRoot === null || filter.subtreeRoot === tree.rootPath ? null : subtreeOf(tree.roots, filter.subtreeRoot);
	const base: FilteredTree = subtree
		? { nodes: subtree.nodes, rootPath: filter.subtreeRoot ?? tree.rootPath, trail: subtree.trail, dimmed: [] }
		: { nodes: tree.roots, rootPath: tree.rootPath, trail: [], dimmed: [] };
	if (!filter.focusedOnly) return base;
	return { ...base, ...keepFocused(base.nodes, isFocused) };
}

/** 出す範囲（nodes とその子孫）の★の枝の数。 */
export function countFocused(nodes: readonly IssueTreeNode[], isFocused: (path: string) => boolean): number {
	return nodes.reduce((count, node) => count + (isFocused(node.path) ? 1 : 0) + countFocused(node.children, isFocused), 0);
}

/** nodes とその子孫のパス（上から順）。 */
export function pathsIn(nodes: readonly IssueTreeNode[]): string[] {
	return nodes.flatMap((node) => [node.path, ...pathsIn(node.children)]);
}

/** 木の全体で振った枝の番号（`1`・`1.2` …）。絞り込んでも、木の全体の番号のまま出す。 */
export function branchNumbers(nodes: readonly IssueTreeNode[], prefix = '', numbers = new Map<string, string>()): Map<string, string> {
	nodes.forEach((node, i) => {
		const number = `${prefix}${i + 1}`;
		numbers.set(node.path, number);
		branchNumbers(node.children, `${number}.`, numbers);
	});
	return numbers;
}
