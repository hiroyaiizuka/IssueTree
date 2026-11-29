import type { App, CachedMetadata, TFile } from 'obsidian';
import { type IssueTree, isIssueTreeNote } from './core/issue-tree';
import { type LongformIndex, readLongformIndex, scenePath } from './core/longform-index';
import { buildForest, type ParentLink, type ParentLinkForest, type TreeNote } from './core/parent-links';
import { indexNotes, isAmbiguousLink, type NoteIndex } from './core/vault-links';

// metadata cache から親リンクの木を組む薄い層。読むだけで、ファイルは書き換えない。

export function vaultNoteIndex(app: App): NoteIndex {
	return indexNotes(app.vault.getMarkdownFiles().map((file) => file.path));
}

/** `parent` の読み。リンクの文字列は metadata cache が frontmatter から拾ったものを、Obsidian と同じく解く。 */
export function readParentLink(app: App, file: TFile, cache: CachedMetadata | null, vault: NoteIndex): ParentLink {
	const frontmatter = cache?.frontmatter;
	if (!frontmatter || !('parent' in frontmatter)) return { kind: 'none' };
	// ただの文字列や配列は frontmatterLinks に key: 'parent' で出ない。
	const link = cache.frontmatterLinks?.find((ref) => ref.key === 'parent')?.link;
	if (link === undefined) return { kind: 'not-a-link' };
	return {
		kind: 'link',
		link,
		resolvedPath: app.metadataCache.getFirstLinkpathDest(link, file.path)?.path ?? null,
		ambiguous: isAmbiguousLink(link, file.path, vault),
	};
}

/** Vault の `type: issue-tree` のノートから組んだ木。 */
export function readForest(app: App): ParentLinkForest {
	const vault = vaultNoteIndex(app);
	const notes = app.vault.getMarkdownFiles().flatMap((file): TreeNote[] => {
		const cache = app.metadataCache.getFileCache(file);
		const frontmatter = cache?.frontmatter;
		if (!isIssueTreeNote(frontmatter)) return [];
		const order: unknown = frontmatter?.order;
		return [{
			path: file.path,
			root: frontmatter?.root === true,
			order: typeof order === 'number' && Number.isFinite(order) ? order : null,
			parent: readParentLink(app, file, cache, vault),
		}];
	});
	return buildForest(notes);
}

/** そのノートを枝として持つ木。根や木の外のノートでは null。 */
export function treeListingBranch(app: App, file: TFile): IssueTree | null {
	const place = readForest(app).place(file.path);
	return place?.kind === 'branch' ? place.tree : null;
}

/** Vault の Longform の索引（`format: scenes`）。索引のパスの順。 */
export function readLongformIndexes(app: App): LongformIndex[] {
	return app.vault.getMarkdownFiles()
		.flatMap((file) => {
			const index = readLongformIndex(file.path, app.metadataCache.getFileCache(file)?.frontmatter);
			return index ? [index] : [];
		})
		.sort((a, b) => a.indexPath.localeCompare(b.indexPath));
}

/** 開いているノートが索引そのものならその索引、どれかの索引の scenes に載っていれば最初の索引。 */
export function longformIndexFor(indexes: readonly LongformIndex[], path: string): LongformIndex | null {
	return indexes.find((index) => index.indexPath === path)
		?? indexes.find((index) => index.scenes.some((scene) => scenePath(index, scene.title) === path))
		?? null;
}
