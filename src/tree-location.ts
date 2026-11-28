import type { App, TFile } from 'obsidian';
import { containsPath, type IssueTree } from './core/issue-tree';
import { type IndexReading, parentFolder, readLongformIndex } from './core/longform-index';

/** パネルに出すもの。ノートが木の中にあるときだけ木を持つ。 */
export type TreeLocation
	= | { kind: 'tree'; tree: IssueTree; activePath: string; inTree: boolean }
		| { kind: 'single-note' }
		| { kind: 'no-tree' }
		| { kind: 'no-file' };

/**
 * 開いているノートが属する木を探す。読むだけで、ファイルは書き換えない。
 * 1. 索引そのもの、または木の枝として載っているノート → その木。
 * 2. 1 枚のノートのプロジェクトの索引 → 木として扱わない。
 * 3. 木の枝のフォルダにあるが木に載っていないノート → その木（強調なし）。
 * 複数の木が当てはまるときは、索引のパスの順で最初のもの。
 */
export function locateTree(app: App, file: TFile | null): TreeLocation {
	if (!file) return { kind: 'no-file' };
	const readings = readIndexes(app);
	const trees = readings.flatMap((reading) => (reading.kind === 'tree' ? [reading.tree] : []));

	const owner = trees.find((tree) => tree.indexPath === file.path || containsPath(tree, file.path));
	if (owner) return { kind: 'tree', tree: owner, activePath: file.path, inTree: true };

	if (readings.some((reading) => reading.kind === 'single-note' && reading.indexPath === file.path)) {
		return { kind: 'single-note' };
	}

	const folder = parentFolder(file.path);
	const neighbour = trees.find((tree) => tree.branchFolder === folder);
	if (neighbour) return { kind: 'tree', tree: neighbour, activePath: file.path, inTree: false };

	return { kind: 'no-tree' };
}

function readIndexes(app: App): IndexReading[] {
	return app.vault
		.getMarkdownFiles()
		.flatMap((file) => {
			const reading = readLongformIndex(file.path, app.metadataCache.getFileCache(file)?.frontmatter);
			return reading ? [reading] : [];
		})
		.sort((a, b) => indexPathOf(a).localeCompare(indexPathOf(b)));
}

function indexPathOf(reading: IndexReading): string {
	return reading.kind === 'tree' ? reading.tree.indexPath : reading.indexPath;
}
