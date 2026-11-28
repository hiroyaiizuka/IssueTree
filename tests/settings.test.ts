import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/settings';

describe('DEFAULT_SETTINGS', () => {
	it('has a value for every setting', () => {
		expect(DEFAULT_SETTINGS).toEqual({ greeting: 'Hello' });
	});
});
