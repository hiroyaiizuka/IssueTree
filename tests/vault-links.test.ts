import { describe, expect, it } from 'vitest';
import { indexNotes, isAmbiguousLink, linkTargets, shortestLink } from '../src/core/vault-links';

const vault = indexNotes([
	'木/枝A.md',
	'木/問い - 誰に.md',
	'別/枝A.md',
	'枝B.md',
	'木/sub/枝B.md',
	'Café.md',
]);

describe('linkTargets', () => {
	it('matches the link as the end of a path, ignoring case and NFC/NFD', () => {
		expect(linkTargets('枝A', '木/問い - 誰に.md', vault).sort()).toEqual(['別/枝A.md', '木/枝A.md']);
		expect(linkTargets('木/枝A', 'x.md', vault)).toEqual(['木/枝A.md']);
		expect(linkTargets('CAFÉ', 'x.md', vault)).toEqual(['Café.md']);
	});

	it('also counts a same-named note beside the linking note when the link is a root path', () => {
		expect(linkTargets('枝B', '木/sub/x.md', vault).sort()).toEqual(['木/sub/枝B.md', '枝B.md']);
		expect(isAmbiguousLink('枝B', '木/sub/x.md', vault)).toBe(true);
	});

	it('takes the note whose full path equals the link, as Obsidian does', () => {
		expect(linkTargets('枝B', 'x.md', vault)).toEqual(['枝B.md']);
		expect(linkTargets('木/sub/枝B.md', 'x.md', vault)).toEqual(['木/sub/枝B.md']);
	});

	it('reads ./ and ../ from the folder of the note that holds the link', () => {
		expect(linkTargets('../別/枝A', '木/問い - 誰に.md', vault)).toEqual(['別/枝A.md']);
		expect(linkTargets('./sub/枝B', '木/問い - 誰に.md', vault)).toEqual(['木/sub/枝B.md']);
	});

	it('finds nothing for a name no note has', () => {
		expect(linkTargets('無い', 'x.md', vault)).toEqual([]);
	});
});

describe('isAmbiguousLink', () => {
	it('is true only when two or more notes can be meant', () => {
		expect(isAmbiguousLink('枝A', '木/問い - 誰に.md', vault)).toBe(true);
		expect(isAmbiguousLink('木/枝A', '木/問い - 誰に.md', vault)).toBe(false);
		expect(isAmbiguousLink('枝B', 'x.md', vault)).toBe(false);
		expect(isAmbiguousLink('問い - 誰に', 'x.md', vault)).toBe(false);
	});
});

describe('shortestLink', () => {
	it('writes the bare name when it is unique, and adds folders until it is', () => {
		expect(shortestLink('木/問い - 誰に.md', 'x.md', vault)).toBe('[[問い - 誰に]]');
		expect(shortestLink('木/枝A.md', 'x.md', vault)).toBe('[[木/枝A]]');
		expect(shortestLink('木/sub/枝B.md', 'x.md', vault)).toBe('[[sub/枝B]]');
		expect(shortestLink('枝B.md', 'x.md', vault)).toBe('[[枝B]]');
	});

	it('counts a path read from the folder of the note holding the link as a second target', () => {
		const nested = indexNotes(['b/Y.md', 'a/b/Y.md', 'a/X.md']);
		expect(linkTargets('b/Y', 'a/X.md', nested).sort()).toEqual(['a/b/Y.md', 'b/Y.md']);
		expect(isAmbiguousLink('b/Y', 'a/X.md', nested)).toBe(true);
		expect(isAmbiguousLink('b/Y', 'c/X.md', nested)).toBe(false);
		expect(shortestLink('a/b/Y.md', 'a/X.md', nested)).toBe('[[a/b/Y]]');
	});
});
