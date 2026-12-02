import type { ChildPlace } from './child-order';

// このセッションで書いたばかりの居場所を、いつまで metadata cache より優先するか（docs/architecture.md の「書き戻しの約束」）。
// cache が見せる居場所は cachedPlaceKey の文字列で比べる。
//
// 実機の metadata cache は、書いた後しばらく、書く前の値・途中で書いた値・frontmatter の無い値（書いている途中の
// 空のファイルを読んだらしい）を、書いた値と前後して見せる。なので cache が書いた値を一度見せても忘れず、
// SETTLE_AFTER の間はこのセッションが知っている値をみな「まだ追いついていない」と見なす。

/** cache がそのノートの frontmatter を見せていない（作ったばかり・書いた直後に読み直している）。 */
export const NOT_READ = 'not-read';

/**
 * 最後に書いてからこれだけ経ったら、cache が何を見せていても cache を信じる（ミリ秒）。cache の遅れは実機ではずっと短く、
 * この後も覚えていると、利用者が frontmatter を消した・前の値に戻したのを隠してしまう。
 */
export const SETTLE_AFTER = 5_000;

/** cache の居場所の鍵。parentPath は解いた親（親が無い・解けなければ null）。 */
export function cachedPlaceKey(parentPath: string | null, order: number | null): string {
	return JSON.stringify([parentPath, order]);
}

export interface RecentWrite {
	place: ChildPlace;
	/** このセッションが知っている、cache がまだ見せうる値（書く前と、途中で書いた値）。 */
	stale: ReadonlySet<string>;
	/** 最後に書いた時刻（ミリ秒）。 */
	at: number;
}

/**
 * 書いた居場所を覚える。previous は同じノートに前に書いて、まだ忘れていないもの。before は cache がまだ見せうる書く前の
 * 居場所（書く直前の cache と、分かれば書く前のファイルの居場所。書く直前の cache が読み直し中なら、後で書く前の値を見せる）。
 */
export function recordWrite(previous: RecentWrite | undefined, place: ChildPlace, before: readonly string[], now: number): RecentWrite {
	const stale = new Set(previous ? [...previous.stale, placeKeyOf(previous.place)] : []);
	for (const key of before) stale.add(key);
	return { place, stale, at: now };
}

/** もう覚えておかなくてよいか：cache がこのセッションの知らない値を見せた（ほかの誰かが書いた）か、最後に書いてから SETTLE_AFTER が経った。 */
export function isSettled(write: RecentWrite, cached: string, now: number): boolean {
	if (now - write.at > SETTLE_AFTER) return true;
	return cached !== NOT_READ && cached !== placeKeyOf(write.place) && !write.stale.has(cached);
}

function placeKeyOf(place: ChildPlace): string {
	return cachedPlaceKey(place.parentPath, place.order);
}
