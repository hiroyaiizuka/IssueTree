// IssueTree 自身の木。保存形式（今は Longform の Index.md）を知らない。
export interface IssueTreeNode {
	name: string;
	/** Vault の中のノートのパス。ノートが無いこともある。 */
	path: string;
	children: IssueTreeNode[];
}

export interface IssueTree {
	title: string;
	/** 木の索引のノートのパス。 */
	indexPath: string;
	/** 枝のノートが置かれるフォルダ（Vault の根は ''）。 */
	branchFolder: string;
	roots: IssueTreeNode[];
}

/**
 * 根からそのパスの枝までの道。木の並び順で最初に見つかった枝を使う。
 * 見つからなければ null。
 */
export function trailTo(roots: IssueTreeNode[], path: string): IssueTreeNode[] | null {
	for (const node of roots) {
		if (node.path === path) return [node];
		const below = trailTo(node.children, path);
		if (below) return [node, ...below];
	}
	return null;
}

export function containsPath(tree: IssueTree, path: string): boolean {
	return trailTo(tree.roots, path) !== null;
}
