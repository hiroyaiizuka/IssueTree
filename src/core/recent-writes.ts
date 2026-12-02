import type { ChildPlace } from './child-order';

// このセッションで書いたばかりの居場所を、いつまで metadata cache より優先するか（docs/architecture.md の「書き戻しの約束」）。
// cache が見せる居場所は cachedPlaceKey の文字列で比べる。

/** cache がそのノートをまだ読んでいない（作ったばかり・書いた直後に読み直している）。 */
export const NOT_READ = 'not-read';

/** cache の居場所の鍵。parentPath は解いた親（親が無い・解けなければ null）。 */
export function cachedPlaceKey(parentPath: string | null, order: number | null): string {
	return JSON.stringify([parentPath, order]);
}

export interface RecentWrite {
	place: ChildPlace;
	/** cache がまだ見せうる古い居場所（書く前と、途中で書いた値）。 */
	stale: ReadonlySet<string>;
	/** 前に書いた居場所へ戻した（A→B→A）。cache が同じ値を見せても、B を読む前かもしれない。 */
	returned: boolean;
}

/** 書いた居場所を覚える。previous は同じノートに前に書いて、まだ忘れていないもの。before は書く直前の cache の居場所。 */
export function recordWrite(previous: RecentWrite | undefined, place: ChildPlace, before: string): RecentWrite {
	const stale = new Set(previous ? [...previous.stale, placeKeyOf(previous.place)] : [before]);
	const returned = stale.delete(placeKeyOf(place));
	return { place, stale, returned };
}

/**
 * もう覚えておかなくてよいか：cache が書いた居場所に追いついたか、古い居場所のどれでもない値を見せた（ほかの誰かが書いた）。
 * cache がまだ読んでいない間は待つ。onChanged はそのノートの metadata cache の changed で見たとき（A→B→A のときはそれまで待つ）。
 */
export function isSettled(write: RecentWrite, cached: string, onChanged: boolean): boolean {
	if (cached === NOT_READ) return false;
	if (cached === placeKeyOf(write.place)) return onChanged || !write.returned;
	return !write.stale.has(cached);
}

function placeKeyOf(place: ChildPlace): string {
	return cachedPlaceKey(place.parentPath, place.order);
}
