import { type App, type CachedMetadata, getFrontMatterInfo, getLinkpath, parseYaml, type TFile } from 'obsidian';
import { type ChildPlace, numericOrder } from './core/child-order';
import { type IssueTree, isIssueTreeNote } from './core/issue-tree';
import { isRecord, type LongformIndex, readLongformIndex, scenePath } from './core/longform-index';
import { buildForest, type NotePlace, type ParentLink, type ParentLinkForest, type TreeNote } from './core/parent-links';
import { indexNotes, isAmbiguousLink, type NoteIndex, noteName } from './core/vault-links';

// metadata cache から親リンクの木を組む薄い層。読むだけで、ファイルは書き換えない。

export function vaultNoteIndex(app: App): NoteIndex {
	return indexNotes(app.vault.getMarkdownFiles().map((file) => file.path));
}

/** `parent` の読み。リンクの文字列は metadata cache が frontmatter から拾ったものを、Obsidian と同じく解く。 */
export function readParentLink(app: App, file: TFile, cache: CachedMetadata | null, vault: NoteIndex): ParentLink {
	const frontmatter = cache?.frontmatter;
	// テンプレートに残った空の `parent:` は、無いのと同じ。
	if (!frontmatter || frontmatter.parent === undefined || frontmatter.parent === null || frontmatter.parent === '') return { kind: 'none' };
	// ただの文字列や配列は frontmatterLinks に key: 'parent' で出ない。見出し（#…）はリンク先に含めない。
	const ref = cache.frontmatterLinks?.find((candidate) => candidate.key === 'parent');
	if (ref === undefined) return { kind: 'not-a-link' };
	const link = getLinkpath(ref.link);
	return {
		kind: 'link',
		link,
		resolvedPath: app.metadataCache.getFirstLinkpathDest(link, file.path)?.path ?? null,
		ambiguous: isAmbiguousLink(link, file.path, vault),
	};
}

/**
 * 木の形とパネルに効く frontmatter の値（type・root・order・parent・longform）。どれも持たないノートは null。
 * 同じなら木を組み直さなくてよい（本文を打つたびに組み直さないため）。
 */
export function treeSignature(cache: CachedMetadata | null): string | null {
	const frontmatter = cache?.frontmatter;
	if (!frontmatter || (!isIssueTreeNote(frontmatter) && !('longform' in frontmatter))) return null;
	const { type, root, order, parent, longform } = frontmatter as Record<string, unknown>;
	return JSON.stringify([type, root, order, parent, longform]);
}

/**
 * Vault の `type: issue-tree` のノートから組んだ木と、組んだときのノートごとの treeSignature。
 * recent（パス → このセッションで書いたばかりの居場所）があれば、cache より優先する（cache がまだ読んでいない作ったばかりのノートも入れる）。
 */
export function readForest(
	app: App,
	recent: ReadonlyMap<string, ChildPlace> = new Map(),
	vault: NoteIndex = vaultNoteIndex(app),
): { forest: ParentLinkForest; signatures: Map<string, string> } {
	const signatures = new Map<string, string>();
	const notes = app.vault.getMarkdownFiles().flatMap((file): TreeNote[] => {
		const cache = app.metadataCache.getFileCache(file);
		const signature = treeSignature(cache);
		if (signature !== null) signatures.set(file.path, signature);
		const frontmatter = cache?.frontmatter;
		const written = recent.get(file.path);
		// cache が frontmatter を見せていない（作ったばかり・書いた直後）ノートも入れる。読み直して木のノートでなくなったものは入れない。
		if (written && (!frontmatter || isIssueTreeNote(frontmatter))) {
			const parent = readParentLink(app, file, cache, vault);
			return [{
				path: file.path,
				root: false,
				order: written.order,
				// 親を変えずに order だけ書いたノートは、今のリンク（あいまいかどうか）をそのまま使う。書いたリンクは一意に解ける。
				parent: parent.kind === 'link' && parent.resolvedPath === written.parentPath
					? parent
					: { kind: 'link', link: noteName(written.parentPath), resolvedPath: written.parentPath, ambiguous: false },
			}];
		}
		if (!isIssueTreeNote(frontmatter)) return [];
		return [{
			path: file.path,
			root: frontmatter?.root === true,
			order: numericOrder(frontmatter?.order),
			parent: readParentLink(app, file, cache, vault),
		}];
	});
	return { forest: buildForest(notes), signatures };
}

/** ファイルの中身から読んだ frontmatter。cache は書いた後に遅れるので、書く直前の確かめに使う。読めなければ null。 */
export async function readDiskFrontmatter(app: App, file: TFile): Promise<Record<string, unknown> | null> {
	try {
		const frontmatter: unknown = parseYaml(getFrontMatterInfo(await app.vault.read(file)).frontmatter);
		return isRecord(frontmatter) ? frontmatter : null;
	} catch {
		return null;
	}
}

/** そのノートの木の中での居場所。`type: issue-tree` でないノートでは null。 */
export function notePlace(app: App, file: TFile): NotePlace | null {
	// コマンドの一覧を開くたびに呼ばれるので、木のノートでなければ Vault 全体を読まない。
	if (!isIssueTreeNote(app.metadataCache.getFileCache(file)?.frontmatter)) return null;
	return readForest(app).forest.place(file.path);
}

/** そのノートを枝として持つ木。根や木の外のノートでは null。 */
export function treeListingBranch(app: App, file: TFile): IssueTree | null {
	const place = notePlace(app, file);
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
