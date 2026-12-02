// 本文の見出しの節の末尾に 1 行を足す（要件 PR #8 の docs/architecture.md の「本文の見出し」と「書き戻しの約束」）。
// 見出しは、本文の中で最初に出る同じ名前の 2 段目の見出し。無ければ本文の末尾に見出しごと足す。既にある行は直さない・消さない・並べ替えない。

export const VERDICT_LOG_HEADING = '答え合わせ';

/** 答え合わせの記録の 1 行に書く種類（今は「確かめ直し」だけ。LEV-442 で当たり・外れ・まだ・閉じた・もう一度追うを足す）。 */
export type VerdictLogKind = '確かめ直し';

export interface VerdictLogEntry {
	/** 利用者の時間帯の `YYYY-MM-DD`。 */
	date: string;
	kind: VerdictLogKind;
	/** そのときの当たりの文。null なら「：〈当たりの文〉」を書かない。 */
	hypothesis: string | null;
	/** 行の終わりに添える一言。 */
	note?: string;
}

/** `- 〈日付〉 〈種類〉：〈当たりの文〉（本人）〈一言〉`。 */
export function verdictLogLine({ date, kind, hypothesis, note = '' }: VerdictLogEntry): string {
	return `- ${date} ${kind}${hypothesis === null ? '' : `：${hypothesis}`}（本人）${note}`;
}

/** 足した 1 行。取り消しで、そのまま残っているときだけ消すために覚える。 */
export interface AppendedLine {
	heading: string;
	line: string;
	/** 見出しごと本文の末尾に足したときの、足した文字列そのもの。見出しの節の末尾に足したときは null。 */
	suffix: string | null;
}

/** ノートの全文（frontmatter を含む）に 1 行足した全文と、足したもの。frontmatter とコードブロックの中は見出しとして読まない。 */
export function appendSectionLine(text: string, heading: string, line: string): { text: string; appended: AppendedLine } {
	const eol = text.includes('\r\n') ? '\r\n' : '\n';
	const section = findSection(text, heading);
	if (section) {
		// 節の空白でない最後の行（節が空なら見出し）のすぐ後ろ。節の終わりの空行はそのまま後ろに残る。
		const after = section.lastFilled ?? section.heading;
		const next = after.next > after.end
			? `${text.slice(0, after.next)}${line}${eol}${text.slice(after.next)}`
			: `${text}${eol}${line}`;
		return { text: next, appended: { heading, line, suffix: null } };
	}
	// 見出しの前に空行を 1 つ置く（空のノートと、もう空行で終わっているノートを除く）。
	const lead = text === '' || text.endsWith('\n') ? '' : eol;
	const blank = text === '' || /(?:^|\n)[ \t]*\r?\n$/.test(text) ? '' : eol;
	const suffix = `${lead}${blank}## ${heading}${eol}${line}${eol}`;
	return { text: `${text}${suffix}`, appended: { heading, line, suffix } };
}

/** 足した 1 行（見出しごと足したなら見出しも）を消した全文。足した後に外から変わっていて、そのまま残っていなければ null。 */
export function removeAppendedLine(text: string, appended: AppendedLine): string | null {
	if (appended.suffix !== null) {
		return text.endsWith(appended.suffix) ? text.slice(0, text.length - appended.suffix.length) : null;
	}
	const last = findSection(text, appended.heading)?.lastFilled;
	if (!last || last.text !== appended.line) return null;
	if (last.next > last.end) return `${text.slice(0, last.start)}${text.slice(last.next)}`;
	// 改行で終わらないノートの最後の行：足すときに前に置いた改行ごと消す。
	const before = text.slice(0, last.start);
	return before.slice(0, before.length - (before.endsWith('\r\n') ? 2 : 1));
}

interface Line {
	start: number;
	/** 行の終わり（改行の前）。 */
	end: number;
	/** 次の行の始まり（改行の後）。改行で終わらない最後の行では end と同じ。 */
	next: number;
	/** 行末の `\r` を除いた中身。 */
	text: string;
}

function scanLines(text: string, from: number): Line[] {
	const lines: Line[] = [];
	let start = from;
	while (start < text.length) {
		const newline = text.indexOf('\n', start);
		const next = newline === -1 ? text.length : newline + 1;
		const raw = text.slice(start, newline === -1 ? text.length : newline);
		const body = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
		lines.push({ start, end: start + body.length, next, text: body });
		start = next;
	}
	return lines;
}

/** frontmatter（先頭の `---` から次の `---` の行まで）の長さ。無ければ 0。 */
function bodyStart(text: string): number {
	return text.match(/^---[ \t]*\r?\n(?:[\s\S]*?\r?\n)?---[ \t]*(?:\r?\n|$)/)?.[0].length ?? 0;
}

/** 本文の中で最初に出る `## 〈heading〉` の行と、その節の空白でない最後の行（節が空なら null）。 */
function findSection(text: string, heading: string): { heading: Line; lastFilled: Line | null } | null {
	let fence: string | null = null;
	let found: Line | null = null;
	let lastFilled: Line | null = null;
	for (const line of scanLines(text, bodyStart(text))) {
		const marker = line.text.match(/^ {0,3}(`{3,}|~{3,})/)?.[1];
		if (fence !== null || marker !== undefined) {
			// コードブロックの中（と開き・閉じの行）は見出しとして読まないが、節の中身ではある。
			if (fence === null) fence = marker ?? null;
			else if (marker !== undefined && marker[0] === fence[0] && marker.length >= fence.length && line.text.trim() === marker) fence = null;
			if (found) lastFilled = line;
			continue;
		}
		if (!found) {
			if (line.text.match(/^ {0,3}##[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/)?.[1] === heading) found = line;
			continue;
		}
		// 次の 1 段目か 2 段目の見出しで節が終わる。
		if (/^ {0,3}#{1,2}(?:[ \t]|$)/.test(line.text)) break;
		if (line.text.trim() !== '') lastFilled = line;
	}
	return found ? { heading: found, lastFilled } : null;
}
