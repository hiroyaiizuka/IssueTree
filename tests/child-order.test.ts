import { describe, expect, it } from 'vitest';
import { appendOrder, type ChildPlace, childOrders, numericOrder } from '../src/core/child-order';

describe('appendOrder', () => {
	it('is 10 when there are no siblings yet', () => {
		expect(appendOrder([])).toBe(10);
	});

	it('is the largest order plus 10 when every sibling has a numeric order', () => {
		expect(appendOrder([10, 30, 20])).toBe(40);
		expect(appendOrder([2.5])).toBe(12.5);
		expect(appendOrder([-30, -20])).toBe(-10);
	});

	it('is null (write no order) when any sibling has no numeric order', () => {
		expect(appendOrder([10, null, 20])).toBeNull();
		expect(appendOrder([null])).toBeNull();
	});
});

describe('numericOrder', () => {
	it('reads only a finite number, as a sibling without order otherwise', () => {
		expect(numericOrder(20)).toBe(20);
		expect(numericOrder(-2.5)).toBe(-2.5);
		expect(numericOrder('20')).toBeNull();
		expect(numericOrder(Number.NaN)).toBeNull();
		expect(numericOrder(Number.POSITIVE_INFINITY)).toBeNull();
		expect(numericOrder(undefined)).toBeNull();
	});
});

describe('childOrders', () => {
	const cached = [
		{ path: 't/枝A.md', order: 10 },
		{ path: 't/枝B.md', order: 20 },
	];
	const none = new Map<string, ChildPlace>();

	it('reads the cached children when nothing was written in this session', () => {
		expect(childOrders('t/根.md', cached, none, null)).toEqual([10, 20]);
	});

	it('counts children written in this session that the cache has not caught up with', () => {
		const recent = new Map<string, ChildPlace>([
			['t/問い - 1.md', { parentPath: 't/根.md', order: 30 }],
			['t/問い - 2.md', { parentPath: 't/根.md', order: 40 }],
			['t/よそ.md', { parentPath: 't/枝A.md', order: 10 }],
		]);
		expect(childOrders('t/根.md', cached, recent, null)).toEqual([10, 20, 30, 40]);
		expect(appendOrder(childOrders('t/根.md', cached, recent, null))).toBe(50);
	});

	it('prefers the written place over the cached one for the same note', () => {
		const moved = new Map<string, ChildPlace>([['t/枝B.md', { parentPath: 't/枝A.md', order: 10 }]]);
		expect(childOrders('t/根.md', cached, moved, null)).toEqual([10]);
		const reordered = new Map<string, ChildPlace>([['t/枝B.md', { parentPath: 't/根.md', order: null }]]);
		expect(childOrders('t/根.md', cached, reordered, null)).toEqual([10, null]);
	});

	it('does not count the note being moved as its own sibling', () => {
		expect(childOrders('t/根.md', cached, none, 't/枝B.md')).toEqual([10]);
		const recent = new Map<string, ChildPlace>([['t/枝B.md', { parentPath: 't/根.md', order: 20 }]]);
		expect(childOrders('t/根.md', cached, recent, 't/枝B.md')).toEqual([10]);
	});
});
