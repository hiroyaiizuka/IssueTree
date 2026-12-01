import type { App } from 'obsidian';
import { appendOrder, type ChildPlace, childOrders, numericOrder } from './core/child-order';
import type { ParentLinkForest } from './core/parent-links';
import type { NoteIndex } from './core/vault-links';
import { readParentLink, vaultNoteIndex } from './tree-location';

/**
 * このセッションで IssueTree が書いた子の居場所（作った子・付けた親と `order`）。metadata cache は書いた後に遅れて変わるので、
 * 末尾の `order` を決めるときは cache より優先する（docs/architecture.md の「書き戻しの約束」）。
 * cache がそのノートについて書く前と違う値を見せたら、追いついた（か、その後に誰かが書いた）ので忘れる。
 */
export class RecentChildWrites {
	private readonly writes = new Map<string, { place: ChildPlace; before: string }>();

	/** 書く直前に呼び、書く前の cache の居場所を受け取る。書いた後に record に渡す。 */
	cachedPlace(app: App, path: string): string {
		return cachedPlace(app, path, vaultNoteIndex(app));
	}

	record(path: string, place: ChildPlace, before: string): void {
		this.writes.set(path, { place, before });
	}

	/** parentPath の子の末尾に入れる `order`（null なら書かない）。except は動かすノート自身。 */
	appendOrder(app: App, forest: ParentLinkForest, parentPath: string, except: string | null): number | null {
		this.forgetSettled(app);
		const recent = new Map([...this.writes].map(([path, { place }]) => [path, place]));
		return appendOrder(childOrders(parentPath, forest.children(parentPath), recent, except));
	}

	/**
	 * metadata cache の changed で呼ぶ。cache がそのノートについて書く前と違う値を見せたら忘れる
	 * （appendOrder のときだけ見ると、その間に書く前の値へ戻されたときに古い値が残る）。
	 */
	settle(app: App, path: string): void {
		const write = this.writes.get(path);
		if (write && cachedPlace(app, path, vaultNoteIndex(app)) !== write.before) this.writes.delete(path);
	}

	private forgetSettled(app: App): void {
		if (this.writes.size === 0) return;
		const index = vaultNoteIndex(app);
		for (const [path, { before }] of this.writes) {
			// 消された・改名されたノートは、もう兄弟ではない。
			if (!app.vault.getFileByPath(path) || cachedPlace(app, path, index) !== before) this.writes.delete(path);
		}
	}
}

/** cache が見せている、そのノートの解いた親と `order`。ノートが無いか、cache がまだ読んでいなければ 'absent'。 */
function cachedPlace(app: App, path: string, index: NoteIndex): string {
	const file = app.vault.getFileByPath(path);
	const cache = file && app.metadataCache.getFileCache(file);
	if (!file || !cache?.frontmatter) return 'absent';
	const parent = readParentLink(app, file, cache, index);
	return JSON.stringify([parent.kind === 'link' ? parent.resolvedPath : null, numericOrder(cache.frontmatter.order)]);
}
