import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RecentChildWrites } from '../src/child-writes';
import { SETTLE_AFTER } from '../src/core/recent-writes';

const place = (order: number) => ({ parentPath: 'A.md', order });

describe('RecentChildWrites', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		// RecentChildWrites は Obsidian と同じく window のタイマーを使う。テストでは偽のタイマーを持つ global をそのまま渡す。
		vi.stubGlobal('window', { setTimeout, clearTimeout });
	});
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllGlobals();
	});

	it('tells the panel to rebuild when a write is forgotten after SETTLE_AFTER', () => {
		const writes = new RecentChildWrites();
		const rebuild = vi.fn();
		writes.onExpire(rebuild);
		writes.record('x.md', place(25), ['before']);
		vi.advanceTimersByTime(SETTLE_AFTER);
		expect(rebuild).not.toHaveBeenCalled();
		vi.advanceTimersByTime(2);
		expect(rebuild).toHaveBeenCalledTimes(1);
	});

	it('restarts the wait on each write to the same note', () => {
		const writes = new RecentChildWrites();
		const rebuild = vi.fn();
		writes.onExpire(rebuild);
		writes.record('x.md', place(25), ['before']);
		vi.advanceTimersByTime(SETTLE_AFTER - 1);
		writes.record('x.md', place(35), ['before']);
		vi.advanceTimersByTime(SETTLE_AFTER - 1);
		expect(rebuild).not.toHaveBeenCalled();
		vi.advanceTimersByTime(3);
		expect(rebuild).toHaveBeenCalledTimes(1);
	});

	it('undoing a first write that could not be written forgets it at once and tells the panel', () => {
		const writes = new RecentChildWrites();
		const rebuild = vi.fn();
		writes.onExpire(rebuild);
		const undo = writes.record('x.md', place(25), ['before']);
		undo();
		expect(rebuild).toHaveBeenCalledTimes(1);
		vi.advanceTimersByTime(SETTLE_AFTER * 2);
		expect(rebuild).toHaveBeenCalledTimes(1);
	});

	it('undoing an older write leaves a newer write to the same note alone', () => {
		const writes = new RecentChildWrites();
		const rebuild = vi.fn();
		writes.onExpire(rebuild);
		const undoFirst = writes.record('x.md', place(25), ['before']);
		writes.record('x.md', place(35), ['before']);
		undoFirst();
		expect(rebuild).not.toHaveBeenCalled();
		vi.advanceTimersByTime(SETTLE_AFTER + 2);
		expect(rebuild).toHaveBeenCalledTimes(1);
	});

	it('re-arms the wait when an undo puts the earlier write back', () => {
		const writes = new RecentChildWrites();
		const rebuild = vi.fn();
		writes.onExpire(rebuild);
		writes.record('x.md', place(25), ['before']);
		vi.advanceTimersByTime(1_000);
		const undoSecond = writes.record('x.md', place(35), ['before']);
		undoSecond();
		vi.advanceTimersByTime(SETTLE_AFTER - 1_000 + 2);
		expect(rebuild).toHaveBeenCalledTimes(1);
	});
});
