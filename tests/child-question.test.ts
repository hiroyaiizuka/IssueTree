import { describe, expect, it } from 'vitest';
import { childQuestionName, childQuestionNote, questionLine } from '../src/core/child-question';
import { indexNotes, nameKey } from '../src/core/vault-links';

const free = () => false;
const nameOf = (question: string) => childQuestionName(question, free).name;
const bytes = (text: string) => new TextEncoder().encode(text).length;

describe('childQuestionName', () => {
	it('prefixes the question', () => {
		expect(childQuestionName('数字は届くか', free)).toEqual({ name: '問い - 数字は届くか', numbered: false, truncated: false });
	});

	it('turns characters a file name or a link cannot hold into spaces, then trims the ends', () => {
		expect(nameOf('a/b\\c:d*e?f"g<h>i|j#k^l[m]n')).toBe('問い - a b c d e f g h i j k l m n');
		// Neighbouring replacements leave a single space.
		expect(nameOf('d?"e')).toBe('問い - d e');
		expect(nameOf('a / b')).toBe('問い - a b');
		expect(nameOf('理由\t\t?は')).toBe('問い - 理由 は');
		expect(nameOf('a\u00A0 \u202Fb')).toBe('問い - a b');
		expect(nameOf('届くか?')).toBe('問い - 届くか');
		expect(nameOf('[[届くか]]')).toBe('問い - 届くか');
	});

	it('keeps full-width look-alikes, which are safe in file names and links', () => {
		expect(nameOf('今週／来週？')).toBe('問い - 今週／来週？');
	});

	it('drops spaces and dots at both ends, and falls back to 問い when nothing is left', () => {
		expect(nameOf('  ..届くか.. ')).toBe('問い - 届くか');
		expect(nameOf('　届くか　')).toBe('問い - 届くか');
		expect(nameOf('')).toBe('問い - 問い');
		expect(nameOf('/?#')).toBe('問い - 問い');
		expect(nameOf('...')).toBe('問い - 問い');
	});

	it('composes the question to NFC', () => {
		const nfd = 'か\u3099くか Cafe\u0301';
		expect(nameOf(nfd)).toBe('問い - がくか Café');
		expect(nameOf(nfd)).toBe(nameOf(nfd).normalize('NFC'));
	});

	it('keeps a question of exactly 80 characters and cuts a longer one to 80', () => {
		expect(childQuestionName('a'.repeat(80), free)).toEqual({ name: `問い - ${'a'.repeat(80)}`, numbered: false, truncated: false });
		expect(childQuestionName('a'.repeat(81), free)).toEqual({ name: `問い - ${'a'.repeat(80)}`, numbered: false, truncated: true });
		expect(nameOf('あ'.repeat(100))).toBe(`問い - ${'あ'.repeat(80)}`);
	});

	it('counts and cuts at grapheme boundaries, so emoji and combining marks stay whole', () => {
		const family = '👨‍👩‍👧';
		const cut = nameOf(family.repeat(81)).slice('問い - '.length);
		// 18 bytes each: 13 fit in the 243 bytes left after the prefix and the extension.
		expect(cut).toBe(family.repeat(13));
		expect(bytes(`問い - ${family.repeat(13)}.md`)).toBe(246);
		expect(bytes(`問い - ${family.repeat(14)}.md`)).toBeGreaterThan(255);

		// NFC turns e + U+0301 into é; U+0302 stays a combining mark: 2 code points a grapheme, so 40 graphemes.
		const accented = 'e\u0301\u0302';
		expect(nameOf(accented.repeat(90))).toBe(`問い - ${'\u00e9\u0302'.repeat(40)}`);
		// 79 code points leave no room for one more two-code-point grapheme.
		expect(nameOf(`${'a'.repeat(79)}${accented}`)).toBe(`問い - ${'a'.repeat(79)}`);
	});

	it('keeps the whole file name, numbering and extension included, within 255 bytes of UTF-8', () => {
		const long = '😀'.repeat(80);
		const first = nameOf(long);
		expect(bytes(`${first}.md`)).toBeLessThanOrEqual(255);
		expect(bytes(`${first}.md`)).toBeGreaterThan(250);

		const taken = new Set([first]);
		const second = childQuestionName(long, (name) => taken.has(name));
		expect(second.numbered).toBe(true);
		expect(second.name.endsWith(' 2')).toBe(true);
		expect(bytes(`${second.name}.md`)).toBeLessThanOrEqual(255);
	});

	it('turns the spaces normalizePath rewrites into plain spaces, so the name matches the path it gets', () => {
		expect(nameOf('a\u00A0b\u202Fc')).toBe('問い - a b c');
	});

	it('turns control characters, such as a pasted tab, into spaces', () => {
		expect(nameOf('理由\tは\u0000か\u007f')).toBe('問い - 理由 は か');
	});

	it('drops a trailing .md, which would leave the note with two extensions', () => {
		expect(nameOf('設定は config.md')).toBe('問い - 設定は config');
		expect(nameOf('a.MD.md .')).toBe('問い - a');
		expect(nameOf('mdを読む')).toBe('問い - mdを読む');
	});

	it('collapses the spaces before cutting, so they do not use up the 80 characters', () => {
		const spaced = `${'a??'.repeat(30)}b`;
		expect(childQuestionName(spaced, free)).toEqual({ name: `問い - ${'a '.repeat(30)}b`, numbered: false, truncated: false });
	});

	it('does not count dropping spaces, dots or a trailing .md at the ends as cutting', () => {
		expect(childQuestionName('  届くか?.md ', free).truncated).toBe(false);
		// Past the 80th character there is only what the trim drops anyway.
		expect(childQuestionName(`${'a'.repeat(80)}?`, free)).toEqual({ name: `問い - ${'a'.repeat(80)}`, numbered: false, truncated: false });
		expect(childQuestionName(`${'a'.repeat(80)} ..md`, free).truncated).toBe(false);
		expect(childQuestionName(`${'a'.repeat(80)} b`, free).truncated).toBe(true);
	});

	it('decides whether it cut in linear time, even for a very long paste', () => {
		const started = performance.now();
		expect(childQuestionName(`${'.'.repeat(50_000)}x${'\u3000'.repeat(50_000)}y`, free).truncated).toBe(true);
		// Linear takes a few milliseconds; the quadratic version took seconds.
		expect(performance.now() - started).toBeLessThan(2_000);
	});

	it('does not count a cut in the middle of a trailing .md as cutting', () => {
		expect(childQuestionName(`${'a'.repeat(79)}.md`, free)).toEqual({ name: `問い - ${'a'.repeat(79)}`, numbered: false, truncated: false });
		expect(childQuestionName(`${'a'.repeat(78)}.md`, free)).toEqual({ name: `問い - ${'a'.repeat(78)}`, numbered: false, truncated: false });
		expect(childQuestionName(`${'a'.repeat(77)}..md`, free)).toEqual({ name: `問い - ${'a'.repeat(77)}`, numbered: false, truncated: false });
		// A real cut that happens to land after ".m" keeps it.
		expect(childQuestionName(`${'a'.repeat(78)}.md を読む`, free)).toEqual({ name: `問い - ${'a'.repeat(78)}.m`, numbered: false, truncated: true });
	});

	it('keeps < with a combining long solidus as the single character it composes to', () => {
		expect(nameOf('<\u0338 は成り立つか')).toBe('問い - \u226e は成り立つか');
	});

	it('drops leading spaces and dots before cutting, so they do not use up the 80 characters', () => {
		expect(childQuestionName(` ..${'a'.repeat(80)}`, free)).toEqual({ name: `問い - ${'a'.repeat(80)}`, numbered: false, truncated: false });
	});

	it('says it cut when the bytes, not the characters, ran out', () => {
		expect(childQuestionName('😀'.repeat(80), free).truncated).toBe(true);
	});

	it('trims a space left at the cut', () => {
		expect(nameOf(`${'a'.repeat(79)} b`)).toBe(`問い - ${'a'.repeat(79)}`);
	});

	it('adds 2, then 3, when the name is taken anywhere in the vault, ignoring case and NFC/NFD', () => {
		const vault = indexNotes(['木/問い - Café.md', '別/問い - cafe\u0301 2.md']);
		const isTaken = (name: string) => vault.has(nameKey(name));
		expect(childQuestionName('CAFÉ', isTaken)).toEqual({ name: '問い - CAFÉ 3', numbered: true, truncated: false });
		expect(childQuestionName('Tea', isTaken)).toEqual({ name: '問い - Tea', numbered: false, truncated: false });
	});
});

describe('childQuestionNote', () => {
	it('writes the agreed frontmatter and the three headings', () => {
		expect(childQuestionNote({ parent: '[[枝A 集める]]', order: 30, updated: '2026-12-02', question: null })).toBe([
			'---',
			'type: issue-tree',
			'status: draft',
			'canonical: false',
			'normative: false',
			'updated: 2026-12-02',
			'parent: "[[枝A 集める]]"',
			'order: 30',
			'---',
			'',
			'## 根拠',
			'',
			'## 答え合わせ',
			'',
			'## 次にやること',
			'',
		].join('\n'));
	});

	it('puts the whole question right after the frontmatter, before the headings, when the name cut it', () => {
		const note = childQuestionNote({ parent: '[[根]]', order: 10, updated: '2026-12-02', question: 'とても長い問い？' });
		expect(note).toContain('order: 10\n---\n\nとても長い問い？\n\n## 根拠\n\n## 答え合わせ\n\n## 次にやること\n');
	});

	it('leaves order out when the rule says not to write it', () => {
		const note = childQuestionNote({ parent: '[[根]]', order: null, updated: '2026-12-02', question: null });
		expect(note).not.toContain('order');
		expect(note).toContain('parent: "[[根]]"\n---\n');
	});

	it('quotes a parent link that holds a double quote or a backslash', () => {
		expect(childQuestionNote({ parent: '[[a"b\\c]]', order: 10, updated: '2026-12-02', question: null })).toContain('parent: "[[a\\"b\\\\c]]"\n');
	});
});

describe('questionLine', () => {
	it('keeps the question as typed, characters a file name cannot hold included, on one trimmed NFC line', () => {
		expect(questionLine('  a/b? [[c]] #d\u3099  ')).toBe('a/b? [[c]] #d\u3099'.normalize('NFC'));
		expect(questionLine('か\u3099\r\nくか')).toBe('が くか');
		expect(questionLine('a\t\tb  c')).toBe('a b  c');
	});
});
