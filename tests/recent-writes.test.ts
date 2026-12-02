import { describe, expect, it } from 'vitest';
import { cachedPlaceKey, isSettled, NOT_READ, SETTLE_AFTER, recordWrite } from '../src/core/recent-writes';

const at = (order: number | null) => ({ parentPath: 'A.md', order });
const key = (order: number | null) => cachedPlaceKey('A.md', order);
const SOON = 1_000;

describe('recent writes', () => {
	it('is kept while the cache still shows the place before the write, and forgotten once it shows the written place', () => {
		const write = recordWrite(undefined, at(25), [key(10)], 0);
		expect(isSettled(write, key(10), false, SOON)).toBe(false);
		expect(isSettled(write, key(25), false, SOON)).toBe(true);
	});

	it('is kept while the cache shows no frontmatter, as right after a write or for a note just created', () => {
		expect(isSettled(recordWrite(undefined, at(25), [key(10)], 0), NOT_READ, true, SOON)).toBe(false);
		expect(isSettled(recordWrite(undefined, at(10), [NOT_READ], 0), NOT_READ, false, SOON)).toBe(false);
		expect(isSettled(recordWrite(undefined, at(10), [NOT_READ], 0), key(10), false, SOON)).toBe(true);
	});

	it('trusts the cache once the write is old enough, as when the user deletes the frontmatter or puts the old value back', () => {
		const write = recordWrite(undefined, at(25), [key(10)], 0);
		expect(isSettled(write, NOT_READ, true, SETTLE_AFTER)).toBe(false);
		expect(isSettled(write, NOT_READ, false, SETTLE_AFTER + 1)).toBe(true);
		expect(isSettled(write, key(10), false, SETTLE_AFTER)).toBe(false);
		expect(isSettled(write, key(10), false, SETTLE_AFTER + 1)).toBe(true);
	});

	it('is forgotten when the cache shows a place nobody wrote in this session', () => {
		const write = recordWrite(undefined, at(25), [key(10)], 0);
		expect(isSettled(write, key(99), false, SOON)).toBe(true);
		expect(isSettled(write, cachedPlaceKey('B.md', 25), false, SOON)).toBe(true);
		expect(isSettled(write, cachedPlaceKey(null, null), false, SOON)).toBe(true);
	});

	it('keeps every place written in a row as stale, so a late cache does not drop the newest one', () => {
		const first = recordWrite(undefined, at(25), [key(10)], 0);
		const second = recordWrite(first, at(35), [NOT_READ], 0);
		expect(isSettled(second, key(10), true, SOON)).toBe(false);
		expect(isSettled(second, NOT_READ, true, SOON)).toBe(false);
		expect(isSettled(second, key(25), true, SOON)).toBe(false);
		expect(isSettled(second, key(35), true, SOON)).toBe(true);
	});

	it('keeps the place before the write as stale even when the earlier write was already forgotten', () => {
		// 1 回目（10 → 25）は cache が 25 を見せて忘れた。2 回目（25 → 35）を書く直前の cache は読み直し中だった。
		const second = recordWrite(undefined, at(35), [NOT_READ, key(25)], 0);
		expect(isSettled(second, key(25), true, SOON)).toBe(false);
		expect(isSettled(second, key(35), true, SOON)).toBe(true);
	});

	it('waits for the change event when the note went back to a place written before', () => {
		const away = recordWrite(undefined, at(15), [key(30)], 0);
		const back = recordWrite(away, at(30), [key(30)], 0);
		expect(isSettled(back, key(30), false, SOON)).toBe(false);
		expect(isSettled(back, key(15), false, SOON)).toBe(false);
		expect(isSettled(back, key(30), true, SOON)).toBe(true);
		// changed が来なくても、しばらく経てば cache は追いついている。
		expect(isSettled(back, key(30), false, SETTLE_AFTER + 1)).toBe(true);
	});
});
