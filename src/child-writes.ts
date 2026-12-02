import type { App } from 'obsidian';
import { appendOrder, type ChildPlace, numericOrder } from './core/child-order';
import { cachedPlaceKey, isSettled, NOT_READ, recordWrite, type RecentWrite } from './core/recent-writes';
import type { ParentLinkForest } from './core/parent-links';
import type { NoteIndex } from './core/vault-links';
import { readForest, readParentLink, vaultNoteIndex } from './tree-location';

/**
 * このセッションで IssueTree が書いた子の居場所（作った子・付けた親・動かした `parent` と `order`）。metadata cache は
 * 書いた後に遅れて、前後して変わるので、木を組むときは cache より優先する（docs/architecture.md の「書き戻しの約束」）。
 * いつ忘れるかは src/core/recent-writes.ts の isSettled（知らない値を見せたか、最後に書いてから 5 秒経ったら忘れる）。
 */
export class RecentChildWrites {
	private readonly writes = new Map<string, RecentWrite>();

	/** 書く直前に呼び、書く前の cache の居場所を受け取る。書いた後に record に渡す。 */
	cachedPlace(app: App, path: string, index: NoteIndex = vaultNoteIndex(app)): string {
		return cachedPlace(app, path, index);
	}

	/** 返す関数は、書けなかったときに覚える前へ戻す。 */
	record(path: string, place: ChildPlace, before: string): () => void {
		const previous = this.writes.get(path);
		this.writes.set(path, recordWrite(previous, place, before, Date.now()));
		return () => {
			if (previous) this.writes.set(path, previous);
			else this.writes.delete(path);
		};
	}

	/** Vault の木に、このセッションで書いたばかりの居場所を重ねたもの。 */
	readForest(app: App): ReturnType<typeof readForest> {
		this.forgetSettled(app);
		return readForest(app, new Map([...this.writes].map(([path, { place }]) => [path, place])));
	}

	/** parentPath の子の末尾に入れる `order`（null なら書かない）。forest は readForest で組んだもの。except は動かすノート自身。 */
	appendOrder(forest: ParentLinkForest, parentPath: string, except: string | null): number | null {
		return appendOrder(forest.children(parentPath).filter((child) => child.path !== except).map((child) => child.order));
	}

	/** metadata cache の changed で呼ぶ（外から書き換わったら、次に木を組むのを待たずに忘れる）。 */
	settle(app: App, path: string): void {
		const write = this.writes.get(path);
		if (write && isSettled(write, cachedPlace(app, path, vaultNoteIndex(app)), Date.now())) this.writes.delete(path);
	}

	private forgetSettled(app: App): void {
		if (this.writes.size === 0) return;
		const index = vaultNoteIndex(app);
		for (const [path, write] of this.writes) {
			// 消された・改名されたノートは、もう兄弟ではない。
			if (!app.vault.getFileByPath(path) || isSettled(write, cachedPlace(app, path, index), Date.now())) this.writes.delete(path);
		}
	}
}

/** cache が見せている、そのノートの解いた親と `order`。ノートが無ければ空、frontmatter を見せていなければ NOT_READ。 */
function cachedPlace(app: App, path: string, index: NoteIndex): string {
	const file = app.vault.getFileByPath(path);
	if (!file) return cachedPlaceKey(null, null);
	const cache = app.metadataCache.getFileCache(file);
	if (!cache?.frontmatter) return NOT_READ;
	const parent = readParentLink(app, file, cache, index);
	return cachedPlaceKey(parent.kind === 'link' ? parent.resolvedPath : null, numericOrder(cache.frontmatter.order));
}
