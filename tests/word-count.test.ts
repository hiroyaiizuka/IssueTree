import { describe, expect, it } from 'vitest';
import { countWords } from '../src/core/word-count';

describe('countWords', () => {
	it('counts words separated by any whitespace', () => {
		expect(countWords('  one two\nthree\tfour ')).toBe(4);
	});

	it('returns 0 for an empty selection', () => {
		expect(countWords('   ')).toBe(0);
	});
});
