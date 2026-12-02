// IssueTree 自身の木。保存形式（親リンク）を知らない。組むのは parent-links.ts。
export interface IssueTreeNode {
	name: string;
	/** Vault の中のノートのパス。 */
	path: string;
	children: IssueTreeNode[];
	/** `parent` のリンクが Vault の 2 枚以上のノートに当たりうる（親があいまい）。 */
	ambiguousParent?: boolean;
}

export interface IssueTree {
	title: string;
	/** 根のノートのパス。 */
	rootPath: string;
	/** 根のノートの子。根のノートそのものは rootPath で持つ。 */
	roots: IssueTreeNode[];
}

/** 枝のノート（frontmatter が `type: issue-tree`）か。 */
export function isIssueTreeNote(frontmatter: unknown): boolean {
	return typeof frontmatter === 'object' && frontmatter !== null
		&& (frontmatter as Record<string, unknown>).type === 'issue-tree';
}

/** 根でない木のノート。IssueTree が `parent`・`order` を書き換えてよいのはこれだけ。 */
export function isBranchNote(frontmatter: unknown): boolean {
	return isIssueTreeNote(frontmatter) && (frontmatter as Record<string, unknown>).root !== true;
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
