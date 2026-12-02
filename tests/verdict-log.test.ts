import { describe, expect, it } from 'vitest';
import { appendSectionLine, removeAppendedLine, VERDICT_LOG_HEADING, verdictLogLine } from '../src/core/verdict-log';

const LINE = '- 2026-12-02 確かめ直し：火曜の朝に出す（本人）';
const FM = '---\ntype: issue-tree\nverdict: miss\n---\n';
const append = (text: string) => appendSectionLine(text, VERDICT_LOG_HEADING, LINE);

/** Appends, checks the text, then checks that removing the appended line gives back the text exactly. */
function roundTrip(before: string, after: string): void {
	const result = append(before);
	expect(result.text).toBe(after);
	expect(removeAppendedLine(result.text, result.appended)).toBe(before);
}

describe('verdictLogLine', () => {
	it('writes the date, the kind, the hypothesis and who, with the note at the end', () => {
		expect(verdictLogLine({ date: '2026-12-02', kind: '確かめ直し', hypothesis: '火曜の朝に出す' })).toBe(LINE);
		expect(verdictLogLine({ date: '2026-12-02', kind: '確かめ直し', hypothesis: 'A', note: '一言' })).toBe('- 2026-12-02 確かめ直し：A（本人）一言');
		expect(verdictLogLine({ date: '2026-12-02', kind: '確かめ直し', hypothesis: null })).toBe('- 2026-12-02 確かめ直し（本人）');
	});
});

describe('appendSectionLine', () => {
	it('adds the line after the last line of the section, before the next heading and the blank lines', () => {
		roundTrip(
			`${FM}\n## 結論\n\n- a\n\n## 答え合わせ\n\n- 2026-11-30 外れ：前（本人）\n\n## 次にやること\n\n- [ ] b\n`,
			`${FM}\n## 結論\n\n- a\n\n## 答え合わせ\n\n- 2026-11-30 外れ：前（本人）\n${LINE}\n\n## 次にやること\n\n- [ ] b\n`,
		);
	});

	it('adds the heading and the line at the end of the body when there is no such heading', () => {
		roundTrip(`${FM}\n## 結論\n\n- a\n`, `${FM}\n## 結論\n\n- a\n\n## 答え合わせ\n${LINE}\n`);
		// Already ends with a blank line: no second one.
		roundTrip(`${FM}\n## 結論\n\n- a\n\n`, `${FM}\n## 結論\n\n- a\n\n## 答え合わせ\n${LINE}\n`);
		// Only the frontmatter.
		roundTrip(FM, `${FM}\n## 答え合わせ\n${LINE}\n`);
		roundTrip('', `## 答え合わせ\n${LINE}\n`);
	});

	it('ends the last line first when the note does not end with a line break', () => {
		roundTrip(`${FM}本文`, `${FM}本文\n\n## 答え合わせ\n${LINE}\n`);
		roundTrip(`${FM}## 答え合わせ\n- 前`, `${FM}## 答え合わせ\n- 前\n${LINE}`);
	});

	it('adds right after the heading when the section is empty', () => {
		roundTrip(`${FM}## 答え合わせ\n\n## 次にやること\n`, `${FM}## 答え合わせ\n${LINE}\n\n## 次にやること\n`);
		roundTrip(`${FM}## 答え合わせ\n`, `${FM}## 答え合わせ\n${LINE}\n`);
		roundTrip(`${FM}## 答え合わせ`, `${FM}## 答え合わせ\n${LINE}`);
	});

	it('uses the first of two headings with the name and leaves the second alone', () => {
		roundTrip(
			`${FM}## 答え合わせ\n- 1\n\n## 答え合わせ\n- 2\n`,
			`${FM}## 答え合わせ\n- 1\n${LINE}\n\n## 答え合わせ\n- 2\n`,
		);
	});

	it('reads only a level 2 heading: ### 答え合わせ is not the section', () => {
		roundTrip(`${FM}### 答え合わせ\n- 1\n`, `${FM}### 答え合わせ\n- 1\n\n## 答え合わせ\n${LINE}\n`);
	});

	it('keeps a level 3 heading inside the section and ends at a level 1 heading', () => {
		roundTrip(`${FM}## 答え合わせ\n- 1\n### 補足\n- 2\n# 次\n`, `${FM}## 答え合わせ\n- 1\n### 補足\n- 2\n${LINE}\n# 次\n`);
	});

	it('does not read a heading inside the frontmatter or a code block', () => {
		const frontmatter = '---\nhypothesis: |\n  ## 答え合わせ\n---\n';
		roundTrip(`${frontmatter}本文\n`, `${frontmatter}本文\n\n## 答え合わせ\n${LINE}\n`);
		roundTrip('```\n## 答え合わせ\n```\n', `\`\`\`\n## 答え合わせ\n\`\`\`\n\n## 答え合わせ\n${LINE}\n`);
		// A code block inside the section belongs to it, and a heading in it does not end the section.
		roundTrip(`## 答え合わせ\n~~~\n## 次\n~~~\n\n## 次\n`, `## 答え合わせ\n~~~\n## 次\n~~~\n${LINE}\n\n## 次\n`);
	});

	it('accepts the heading with a closing sequence and indentation, as Markdown does', () => {
		roundTrip(`  ## 答え合わせ ##\n- 1\n`, `  ## 答え合わせ ##\n- 1\n${LINE}\n`);
	});

	it('keeps CRLF line breaks', () => {
		roundTrip('---\r\na: 1\r\n---\r\n## 答え合わせ\r\n- 1\r\n\r\n## 次\r\n', `---\r\na: 1\r\n---\r\n## 答え合わせ\r\n- 1\r\n${LINE}\r\n\r\n## 次\r\n`);
		roundTrip('---\r\na: 1\r\n---\r\n本文\r\n', `---\r\na: 1\r\n---\r\n本文\r\n\r\n## 答え合わせ\r\n${LINE}\r\n`);
	});
});

describe('removeAppendedLine', () => {
	it('removes nothing when the line is no longer the last line of the section', () => {
		const { text, appended } = append(`${FM}## 答え合わせ\n- 1\n\n## 次\n`);
		expect(removeAppendedLine(text.replace(`${LINE}\n`, `${LINE}\n- 後から足した\n`), appended)).toBeNull();
		expect(removeAppendedLine(text.replace(LINE, `${LINE} 直した`), appended)).toBeNull();
		expect(removeAppendedLine(text.replace(`${LINE}\n`, ''), appended)).toBeNull();
	});

	it('removes the line even when other parts of the note changed', () => {
		const { text, appended } = append(`${FM}## 結論\n- a\n## 答え合わせ\n- 1\n`);
		expect(removeAppendedLine(text.replace('- a', '- a 直した'), appended)).toBe(`${FM}## 結論\n- a 直した\n## 答え合わせ\n- 1\n`);
	});

	it('removes the added heading only while the note still ends with what was added', () => {
		const { text, appended } = append(`${FM}本文\n`);
		expect(removeAppendedLine(`${text}- 後から足した\n`, appended)).toBeNull();
		expect(removeAppendedLine(text.replace('本文', '本文を直した'), appended)).toBe(`${FM}本文を直した\n`);
	});
});
