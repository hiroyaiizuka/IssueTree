import { describe, expect, it } from 'vitest';
import { cachedPlaceKey, isSettled, NOT_READ, recordWrite } from '../src/core/recent-writes';

const at = (order: number | null) => ({ parentPath: 'A.md', order });
const key = (order: number | null) => cachedPlaceKey('A.md', order);

describe('recent writes', () => {
	it('is kept while the cache still shows the place before the write, and forgotten once it shows the written place', () => {
		const write = recordWrite(undefined, at(25), key(10));
		expect(isSettled(write, key(10), false)).toBe(false);
		expect(isSettled(write, key(25), false)).toBe(true);
	});

	it('is kept while the cache has not read the note again, as right after a write or for a note just created', () => {
		expect(isSettled(recordWrite(undefined, at(25), key(10)), NOT_READ, true)).toBe(false);
		expect(isSettled(recordWrite(undefined, at(10), NOT_READ), NOT_READ, false)).toBe(false);
		expect(isSettled(recordWrite(undefined, at(10), NOT_READ), key(10), false)).toBe(true);
	});

	it('is forgotten when the cache shows a place nobody wrote in this session', () => {
		const write = recordWrite(undefined, at(25), key(10));
		expect(isSettled(write, key(99), false)).toBe(true);
		expect(isSettled(write, cachedPlaceKey('B.md', 25), false)).toBe(true);
		// frontmatter を消したノートは、cache が読み直した後は親も order も持たない。
		expect(isSettled(write, cachedPlaceKey(null, null), false)).toBe(true);
	});

	it('keeps every place written in a row as stale, so a late cache does not drop the newest one', () => {
		const first = recordWrite(undefined, at(25), key(10));
		const second = recordWrite(first, at(35), key(10));
		expect(isSettled(second, key(10), false)).toBe(false);
		expect(isSettled(second, key(25), false)).toBe(false);
		expect(isSettled(second, key(35), false)).toBe(true);
	});

	it('waits for the change event when the note went back to a place written before', () => {
		const away = recordWrite(undefined, at(15), key(30));
		const back = recordWrite(away, at(30), key(30));
		expect(isSettled(back, key(30), false)).toBe(false);
		expect(isSettled(back, key(15), false)).toBe(false);
		expect(isSettled(back, key(30), true)).toBe(true);
	});
});
