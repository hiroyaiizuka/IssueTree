import type { App, TFile } from 'obsidian';
import { isIssueTreeNote } from './core/issue-tree';
import type { IssueTree } from './core/issue-tree';
import { locateBranch, locateTree, type TreeLocation } from './core/locate-tree';
import { hasIndexFrontmatter, type IndexReading, readLongformIndex } from './core/longform-index';

/** 索引のノートのパス。イベントのたびに全ノートを読まないために持ち回る。 */
export function findIndexPaths(app: App): Set<string> {
	return new Set(
		app.vault.getMarkdownFiles()
			.filter((file) => hasIndexFrontmatter(app.metadataCache.getFileCache(file)?.frontmatter))
			.map((file) => file.path),
	);
}

function readIndexes(app: App, indexPaths: Iterable<string>): IndexReading[] {
	return [...indexPaths].flatMap((path): IndexReading[] => {
		const index = app.vault.getFileByPath(path);
		const reading = index && readLongformIndex(path, app.metadataCache.getFileCache(index)?.frontmatter);
		return reading ? [reading] : [];
	});
}

/** そのノートを枝として載せている木。索引そのものや木の外のノートでは null。 */
export function treeListingBranch(app: App, file: TFile): IssueTree | null {
	return locateBranch(readIndexes(app, findIndexPaths(app)), file.path);
}

/** 開いているノートが属する木を、metadata cache から読んで探す。読むだけで、ファイルは書き換えない。 */
export function locateOpenNote(app: App, file: TFile | null, indexPaths: Iterable<string>): TreeLocation {
	const readings = readIndexes(app, indexPaths);
	const note = file && {
		path: file.path,
		issueTreeNote: file.extension === 'md' && isIssueTreeNote(app.metadataCache.getFileCache(file)?.frontmatter),
	};
	return locateTree(readings, note);
}
