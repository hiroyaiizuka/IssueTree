import type { ChildPlace } from './child-order';

// このセッションで書いたばかりの居場所を、いつまで metadata cache より優先するか（docs/architecture.md の「書き戻しの約束」）。
// cache が見せる居場所は cachedPlaceKey の文字列で比べる。

/**
 * cache がそのノートの frontmatter を見せていない。作ったばかりのノートと、書いた直後に読み直している間（実機では、
 * 書いている途中の空のファイルを読んだらしい frontmatter の無い値と changed も一瞬来る）。
 */
export const NOT_READ = 'not-read';

/**
 * 書いてからこれだけ経ったら、cache が何を見せていても cache を信じる（ミリ秒）。cache の遅れは実機ではずっと短く、
 * この後も覚えていると、利用者が frontmatter を消した・前の値に戻したのを隠してしまう。
 */
export const SETTLE_AFTER = 5_000;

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
	/** 覚えた時刻（ミリ秒）。 */
	at: number;
}

/**
 * 書いた居場所を覚える。previous は同じノートに前に書いて、まだ忘れていないもの。before は cache がまだ見せうる古い居場所
 * （書く直前の cache と、書く前のファイルの居場所。前の記録を忘れた後でも、cache は前に書いた値をもう一度見せることがある）。
 */
export function recordWrite(previous: RecentWrite | undefined, place: ChildPlace, before: readonly string[], now: number): RecentWrite {
	const stale = new Set([...previous?.stale ?? [], ...previous ? [placeKeyOf(previous.place)] : [], ...before]);
	const returned = stale.delete(placeKeyOf(place));
	return { place, stale, returned, at: now };
}

/**
 * もう覚えておかなくてよいか：cache が書いた居場所に追いついたか、古い居場所のどれでもない値を見せた（ほかの誰かが書いた）か、
 * 書いてから SETTLE_AFTER が経った。cache が frontmatter を見せていない間は待つ。onChanged はそのノートの
 * metadata cache の changed で見たとき（A→B→A のときはそれまで待つ）。
 */
export function isSettled(write: RecentWrite, cached: string, onChanged: boolean, now: number): boolean {
	if (now - write.at > SETTLE_AFTER) return true;
	if (cached === NOT_READ) return false;
	if (cached === placeKeyOf(write.place)) return onChanged || !write.returned;
	return !write.stale.has(cached);
}

function placeKeyOf(place: ChildPlace): string {
	return cachedPlaceKey(place.parentPath, place.order);
}
