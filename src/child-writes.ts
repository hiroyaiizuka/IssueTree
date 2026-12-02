import type { App } from 'obsidian';
import { appendOrder, type ChildPlace, numericOrder } from './core/child-order';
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

	record(path: string, place: ChildPlace, before: string): void {
		const previous = this.writes.get(path);
		const stale = previous ? new Set([...previous.stale, placeKey(previous.place)]) : new Set([before]);
		// 前に書いた居場所へ戻したとき（A→B→A）は、cache がまだ A を見せていても B を読む前かもしれない。
		const returned = stale.delete(placeKey(place));
		this.writes.set(path, { place, stale, returned });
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

/** cache がそのノートを見せていない（まだ作っていない・読み直している）。 */
const ABSENT = 'absent';

interface RecentWrite {
	place: ChildPlace;
	/** cache がまだ見せうる古い居場所（書く前と、途中で書いた値）。 */
	stale: Set<string>;
	/** 前に書いた居場所へ戻した。cache が同じ値を見せても、changed が来るまでは追いついたと見なさない。 */
	returned: boolean;
}

/** cache が書いた居場所に追いついたか、ほかの誰かが別の値を書いた。onChanged はそのノートの changed で呼んだとき。 */
function isSettled(write: RecentWrite, cached: string, onChanged: boolean): boolean {
	// 書いた直後は、cache がそのノートを読み直している間だけ空になる（実機で確かめた）。追いついたとも、ほかの誰かが書いたとも見なさない。
	// ノートが消されたときは forgetSettled がファイルの有無で忘れる。
	if (cached === ABSENT) return false;
	if (cached === placeKey(write.place)) return onChanged || !write.returned;
	return !write.stale.has(cached);
}

function placeKey(place: ChildPlace): string {
	return JSON.stringify([place.parentPath, place.order]);
}

/** cache が見せている、そのノートの解いた親と `order`。ノートが無いか、cache がまだ読んでいなければ 'absent'。 */
function cachedPlace(app: App, path: string, index: NoteIndex): string {
	const file = app.vault.getFileByPath(path);
	const cache = file && app.metadataCache.getFileCache(file);
	if (!file || !cache?.frontmatter) return ABSENT;
	const parent = readParentLink(app, file, cache, index);
	return JSON.stringify([parent.kind === 'link' ? parent.resolvedPath : null, numericOrder(cache.frontmatter.order)]);
}
