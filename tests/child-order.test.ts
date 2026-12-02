import { describe, expect, it } from 'vitest';
import { appendOrder, insertOrder, numericOrder, type Sibling } from '../src/core/child-order';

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

describe('insertOrder', () => {
	const at = (...orders: (number | null)[]): Sibling[] => orders.map((order, i) => ({ path: `n${i}`, order }));

	it('writes only the moved note, halfway between the siblings before and after it', () => {
		expect(insertOrder(at(10, 30, 20), 1)).toEqual([{ path: 'n1', order: 15 }]);
		expect(insertOrder(at(10, 99, 11), 1)).toEqual([{ path: 'n1', order: 10.5 }]);
		expect(insertOrder(at(-20, 0, -10), 1)).toEqual([{ path: 'n1', order: -15 }]);
	});

	it('puts the moved note 10 after the last sibling, or 10 before the first', () => {
		expect(insertOrder(at(10, 20, 5), 2)).toEqual([{ path: 'n2', order: 30 }]);
		expect(insertOrder(at(40, 10, 20), 0)).toEqual([{ path: 'n0', order: 0 }]);
		expect(insertOrder(at(40, 2.5), 0)).toEqual([{ path: 'n0', order: -7.5 }]);
	});

	it('writes 10 for a note without siblings', () => {
		expect(insertOrder(at(null), 0)).toEqual([{ path: 'n0', order: 10 }]);
	});

	it('renumbers the siblings 10, 20, 30 … when a neighbour has no order, writing only the notes whose order changes', () => {
		expect(insertOrder(at(10, 20, null, null), 1)).toEqual([
			{ path: 'n2', order: 30 },
			{ path: 'n3', order: 40 },
		]);
		expect(insertOrder(at(null, null, null), 0)).toEqual([
			{ path: 'n0', order: 10 },
			{ path: 'n1', order: 20 },
			{ path: 'n2', order: 30 },
		]);
		expect(insertOrder(at(10, null, 5), 2)).toEqual([
			{ path: 'n1', order: 20 },
			{ path: 'n2', order: 30 },
		]);
	});

	it('renumbers when the neighbours share an order', () => {
		expect(insertOrder(at(10, 99, 10, 20), 1)).toEqual([
			{ path: 'n1', order: 20 },
			{ path: 'n2', order: 30 },
			{ path: 'n3', order: 40 },
		]);
	});

	it('renumbers when the halfway value needs more than 6 decimals', () => {
		expect(insertOrder(at(1, 7, 1.000001), 1)).toEqual([
			{ path: 'n0', order: 10 },
			{ path: 'n1', order: 20 },
			{ path: 'n2', order: 30 },
		]);
		expect(insertOrder(at(1, 7, 1.00001), 1)).toEqual([{ path: 'n1', order: 1.000005 }]);
		// 浮動小数点の真ん中は 10.149999999999999 だが、6 桁に丸めた 10.15 が間に収まる。
		expect(insertOrder(at(10.1, 7, 10.2), 1)).toEqual([{ path: 'n1', order: 10.15 }]);
	});

	it('keeps the order apart after many moves into the same gap', () => {
		let low = 10;
		const high = 20;
		for (let i = 0; i < 40; i++) {
			const [write, ...rest] = insertOrder([{ path: 'a', order: low }, { path: 'm', order: null }, { path: 'b', order: high }], 1);
			if (rest.length > 0) {
				expect(write?.order).toBe(10);
				return;
			}
			expect(write?.order).toBeGreaterThan(low);
			expect(write?.order).toBeLessThan(high);
			low = write?.order ?? high;
		}
		throw new Error('never renumbered');
	});
});
