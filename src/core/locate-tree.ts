import { type IssueTree, type IssueTreeNode, trailTo } from './issue-tree';
import { type IndexReading, parentFolder } from './longform-index';

/** 開いているノート。issueTreeNote は frontmatter が `type: issue-tree` の Markdown ノートか。 */
export interface OpenNote {
	path: string;
	issueTreeNote: boolean;
}

/**
 * パネルに出すもの。木を出すときは、根から開いているノートの枝までの道（trail）も持つ。
 * 索引そのものや木に載っていないノートでは trail は空。
 */
export type TreeLocation
	= | { kind: 'tree'; tree: IssueTree; trail: IssueTreeNode[]; inTree: boolean }
		| { kind: 'single-note' }
		| { kind: 'no-tree' }
		| { kind: 'no-file' };

/**
 * 開いているノートが属する木を選ぶ。
 * 1. 索引そのもの、または木の枝として載っているノート → その木。
 * 2. 1 枚のノートのプロジェクトの索引 → 木として扱わない。
 * 3. 木の枝のフォルダにある `type: issue-tree` のノートで、木に載っていない → その木（強調なし）。
 * 複数の木が当てはまるときは、索引のパスの順で最初のもの。
 */
export function locateTree(readings: IndexReading[], note: OpenNote | null): TreeLocation {
	if (!note) return { kind: 'no-file' };
	const sorted = byIndexPath(readings);
	const trees = sorted.flatMap((reading) => (reading.kind === 'tree' ? [reading.tree] : []));

	for (const tree of trees) {
		if (tree.indexPath === note.path) return { kind: 'tree', tree, trail: [], inTree: true };
		const trail = trailTo(tree.roots, note.path);
		if (trail) return { kind: 'tree', tree, trail, inTree: true };
	}

	if (sorted.some((reading) => reading.kind === 'single-note' && reading.indexPath === note.path)) {
		return { kind: 'single-note' };
	}

	if (note.issueTreeNote) {
		const folder = parentFolder(note.path);
		const neighbour = trees.find((tree) => tree.branchFolder === folder);
		if (neighbour) return { kind: 'tree', tree: neighbour, trail: [], inTree: false };
	}

	return { kind: 'no-tree' };
}

/**
 * そのパスのノートを枝として載せている木。索引のパスの順で最初のもの。
 * locateTree と違い、ある木の索引そのものでも、別の木の枝なら見つける。
 */
export function locateBranch(readings: IndexReading[], path: string): IssueTree | null {
	for (const reading of byIndexPath(readings)) {
		if (reading.kind === 'tree' && trailTo(reading.tree.roots, path)) return reading.tree;
	}
	return null;
}

/** 複数の木が当てはまるときに索引のパスの順で最初のものを選ぶための並び。 */
function byIndexPath(readings: IndexReading[]): IndexReading[] {
	return [...readings].sort((a, b) => indexPathOf(a).localeCompare(indexPathOf(b)));
}

function indexPathOf(reading: IndexReading): string {
	return reading.kind === 'tree' ? reading.tree.indexPath : reading.indexPath;
}
