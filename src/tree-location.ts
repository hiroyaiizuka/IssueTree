import type { App, TFile } from 'obsidian';
import { type IssueTree, type IssueTreeNode, trailTo } from './core/issue-tree';
import { type IndexReading, parentFolder, readLongformIndex } from './core/longform-index';

/**
 * パネルに出すもの。木を出すときは、根から開いているノートの枝までの道（trail）も持つ。
 * 索引そのものや木に載っていないノートでは trail は空。
 */
export type TreeLocation
	= | { kind: 'tree'; tree: IssueTree; trail: IssueTreeNode[]; inTree: boolean }
		| { kind: 'single-note' }
		| { kind: 'no-tree' }
		| { kind: 'no-file' };

/** frontmatter に `longform:` を持つノートのパス。イベントのたびに全ノートを読まないために持ち回る。 */
export function findIndexPaths(app: App): Set<string> {
	return new Set(
		app.vault.getMarkdownFiles()
			.filter((file) => hasIndexFrontmatter(app.metadataCache.getFileCache(file)?.frontmatter))
			.map((file) => file.path),
	);
}

export function hasIndexFrontmatter(frontmatter: unknown): boolean {
	return typeof frontmatter === 'object' && frontmatter !== null && 'longform' in frontmatter;
}

/**
 * 開いているノートが属する木を探す。読むだけで、ファイルは書き換えない。
 * 1. 索引そのもの、または木の枝として載っているノート → その木。
 * 2. 1 枚のノートのプロジェクトの索引 → 木として扱わない。
 * 3. 木の枝のフォルダにあるが木に載っていない Markdown ノート → その木（強調なし）。
 * 複数の木が当てはまるときは、索引のパスの順で最初のもの。
 */
export function locateTree(app: App, file: TFile | null, indexPaths: Iterable<string>): TreeLocation {
	if (!file) return { kind: 'no-file' };
	const readings = readIndexes(app, indexPaths);
	const trees = readings.flatMap((reading) => (reading.kind === 'tree' ? [reading.tree] : []));

	for (const tree of trees) {
		if (tree.indexPath === file.path) return { kind: 'tree', tree, trail: [], inTree: true };
		const trail = trailTo(tree.roots, file.path);
		if (trail) return { kind: 'tree', tree, trail, inTree: true };
	}

	if (readings.some((reading) => reading.kind === 'single-note' && reading.indexPath === file.path)) {
		return { kind: 'single-note' };
	}

	if (file.extension === 'md') {
		const folder = parentFolder(file.path);
		const neighbour = trees.find((tree) => tree.branchFolder === folder);
		if (neighbour) return { kind: 'tree', tree: neighbour, trail: [], inTree: false };
	}

	return { kind: 'no-tree' };
}

function readIndexes(app: App, indexPaths: Iterable<string>): IndexReading[] {
	return [...indexPaths]
		.sort((a, b) => a.localeCompare(b))
		.flatMap((path) => {
			const file = app.vault.getFileByPath(path);
			const reading = file && readLongformIndex(path, app.metadataCache.getFileCache(file)?.frontmatter);
			return reading ? [reading] : [];
		});
}
