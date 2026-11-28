import type { App, TFile } from 'obsidian';
import { isIssueTreeNote } from './core/issue-tree';
import { locateTree, type TreeLocation } from './core/locate-tree';
import { hasIndexFrontmatter, type IndexReading, readLongformIndex } from './core/longform-index';

/** 索引のノートのパス。イベントのたびに全ノートを読まないために持ち回る。 */
export function findIndexPaths(app: App): Set<string> {
	return new Set(
		app.vault.getMarkdownFiles()
			.filter((file) => hasIndexFrontmatter(app.metadataCache.getFileCache(file)?.frontmatter))
			.map((file) => file.path),
	);
}

/** ノートの frontmatter が変わったときに一覧を直す。索引だった、または索引になったなら true。 */
export function updateIndexPaths(indexPaths: Set<string>, path: string, frontmatter: unknown): boolean {
	const wasIndex = indexPaths.has(path);
	const isIndex = hasIndexFrontmatter(frontmatter);
	if (isIndex) indexPaths.add(path);
	else indexPaths.delete(path);
	return wasIndex || isIndex;
}

/** 開いているノートが属する木を、metadata cache から読んで探す。読むだけで、ファイルは書き換えない。 */
export function locateOpenNote(app: App, file: TFile | null, indexPaths: Iterable<string>): TreeLocation {
	const readings = [...indexPaths].flatMap((path): IndexReading[] => {
		const index = app.vault.getFileByPath(path);
		const reading = index && readLongformIndex(path, app.metadataCache.getFileCache(index)?.frontmatter);
		return reading ? [reading] : [];
	});
	const note = file && {
		path: file.path,
		issueTreeNote: file.extension === 'md' && isIssueTreeNote(app.metadataCache.getFileCache(file)?.frontmatter),
	};
	return locateTree(readings, note);
}
