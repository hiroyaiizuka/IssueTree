import { describe, expect, it } from 'vitest';
import { cachedPlaceKey, isSettled, NOT_READ, recordWrite, SETTLE_AFTER } from '../src/core/recent-writes';

const at = (order: number | null) => ({ parentPath: 'A.md', order });
const key = (order: number | null) => cachedPlaceKey('A.md', order);
const SOON = 1_000;

describe('recent writes', () => {
	it('is kept while the cache shows the place before the write, no frontmatter, or the written place', () => {
		const write = recordWrite(undefined, at(25), [key(10)], 0);
		expect(isSettled(write, key(10), SOON)).toBe(false);
		expect(isSettled(write, NOT_READ, SOON)).toBe(false);
		expect(isSettled(write, key(25), SOON)).toBe(false);
	});

	it('keeps protecting the newest place when the cache re-shows an older one after showing the newest', () => {
		// Alt+↓ 3 回（10 → 25 → 35 → 50）。cache は 50 を見せた後に、遅れて 35 や 25 を見せることがある。
		let write = recordWrite(undefined, at(25), [key(10)], 0);
		write = recordWrite(write, at(35), [NOT_READ], 10);
		write = recordWrite(write, at(50), [key(25)], 20);
		for (const shown of [key(50), key(35), key(25), key(10), NOT_READ]) expect(isSettled(write, shown, SOON)).toBe(false);
	});

	it('keeps the file place before the write as stale when the cache was re-reading right before it', () => {
		const write = recordWrite(undefined, at(35), [NOT_READ, key(25)], 0);
		expect(isSettled(write, key(25), SOON)).toBe(false);
		expect(isSettled(write, key(10), SOON)).toBe(true);
	});

	it('is forgotten when the cache shows a place nobody wrote in this session', () => {
		const write = recordWrite(undefined, at(25), [key(10)], 0);
		expect(isSettled(write, key(99), SOON)).toBe(true);
		expect(isSettled(write, cachedPlaceKey('B.md', 25), SOON)).toBe(true);
		expect(isSettled(write, cachedPlaceKey(null, null), SOON)).toBe(true);
	});

	it('trusts the cache once the last write is old enough, as when the user deletes the frontmatter or puts the old value back', () => {
		const write = recordWrite(undefined, at(25), [key(10)], 0);
		expect(isSettled(write, NOT_READ, SETTLE_AFTER)).toBe(false);
		expect(isSettled(write, key(10), SETTLE_AFTER)).toBe(false);
		expect(isSettled(write, NOT_READ, SETTLE_AFTER + 1)).toBe(true);
		expect(isSettled(write, key(10), SETTLE_AFTER + 1)).toBe(true);
		// 書き足すと、その時刻から数え直す。
		const again = recordWrite(write, at(35), [key(25)], SETTLE_AFTER);
		expect(isSettled(again, key(10), SETTLE_AFTER + 1)).toBe(false);
	});
});
