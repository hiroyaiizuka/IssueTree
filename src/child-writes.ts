import type { App } from 'obsidian';
import { appendOrder, type ChildPlace, numericOrder } from './core/child-order';
import { cachedPlaceKey, isSettled, NOT_READ, recordWrite, type RecentWrite } from './core/recent-writes';
import type { ParentLinkForest } from './core/parent-links';
import type { NoteIndex } from './core/vault-links';
import { readForest, readParentLink, vaultNoteIndex } from './tree-location';

/**
 * このセッションで IssueTree が書いた子の居場所（作った子・付けた親・動かした `parent` と `order`）。metadata cache は
 * 書いた後に遅れて変わるので、木を組むときは cache より優先する（docs/architecture.md の「書き戻しの約束」）。
 * 続けて書いても重ならないよう、cache がまだ見せうる古い居場所（書く前と、途中で書いた値）を覚えておき、
 * cache が最後に書いた居場所に追いついたか、そのどれでもない値を見せた（ほかの誰かが書いた）ら忘れる。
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
		this.writes.set(path, recordWrite(previous, place, before));
		return () => {
			if (previous) this.writes.set(path, previous);
			else this.writes.delete(path);
		};
	}

	debug(app: App): string {
		return JSON.stringify([...this.writes].map(([p, w]) => [p, w.place, [...w.stale], w.returned, cachedPlace(app, p, vaultNoteIndex(app))]));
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

	/**
	 * metadata cache の changed で呼ぶ（木を組むときだけ見ると、その間に cache が追いついてから
	 * 書く前の値へ戻されたときに、古い値が残る）。
	 */
	settle(app: App, path: string): void {
		const write = this.writes.get(path);
		if (write && isSettled(write, cachedPlace(app, path, vaultNoteIndex(app)), true)) this.writes.delete(path);
	}

	private forgetSettled(app: App): void {
		if (this.writes.size === 0) return;
		const index = vaultNoteIndex(app);
		for (const [path, write] of this.writes) {
			// 消された・改名されたノートは、もう兄弟ではない。
			if (!app.vault.getFileByPath(path) || isSettled(write, cachedPlace(app, path, index), false)) this.writes.delete(path);
		}
	}
}

/** cache が見せている、そのノートの解いた親と `order`。ノートが無ければ空、cache がまだ読んでいなければ NOT_READ。 */
function cachedPlace(app: App, path: string, index: NoteIndex): string {
	const file = app.vault.getFileByPath(path);
	if (!file) return cachedPlaceKey(null, null);
	// getFileCache は、書いた後に読み直すまで null を返す。frontmatter を消したノートは、読み直した後に親も order も持たない。
	const cache = app.metadataCache.getFileCache(file);
	if (!cache) return NOT_READ;
	const parent = readParentLink(app, file, cache, index);
	return cachedPlaceKey(parent.kind === 'link' ? parent.resolvedPath : null, numericOrder(cache.frontmatter?.order));
}
