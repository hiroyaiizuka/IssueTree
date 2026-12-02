// 枝ノートの当たりのキー（要件 PR #8 の docs/architecture.md「当たりのキー → キーと値」の読む規則）。読むだけで、書かない。
// ステータス契約のキー（status・canonical・normative など）は読まない。
import { isFocusedValue } from './focus';

export const VERDICTS = ['open', 'testing', 'hit', 'miss', 'dropped'] as const;
export type Verdict = typeof VERDICTS[number];

/** `check_by` の読み。date は `YYYY-MM-DD`。 */
export type CheckBy
	= | { kind: 'none' }
		| { kind: 'date'; date: string }
		/** 暦の日付として読めない値（`2026-13-45`・`2026/11/30`・時刻つき・数など）。 */
		| { kind: 'unreadable' };

export interface HitKeys {
	/** `hypothesis` の空白でない最初の行。無い・空白だけ・文字列でないときは null（当たりが空）。 */
	hypothesis: string | null;
	/** `kill_if`。読み方は hypothesis と同じ。 */
	killIf: string | null;
	checkBy: CheckBy;
	/** 無ければ `open`。決まった 5 つ以外（大文字違いを含む）は null（状態が読めない）。 */
	verdict: Verdict | null;
	/** `focus: true`（真偽）のときだけ★。 */
	focus: boolean;
	/** 判定日が来た：当たりがあり、判定日が today 以前（当日を含む）で、状態が `open` か `testing`。 */
	due: boolean;
}

/**
 * 枝ノートの frontmatter から当たりのキーを読む。today は利用者の時間帯の今日（`YYYY-MM-DD`）。
 * 根のノート（`root: true`）は当たりのキーを持っていても読まず、null を返す。
 */
export function readHitKeys(frontmatter: Readonly<Record<string, unknown>> | null | undefined, today: string): HitKeys | null {
	const fm = frontmatter ?? {};
	if (fm.root === true) return null;
	const hypothesis = firstLine(fm.hypothesis);
	const checkBy = readCheckBy(fm.check_by);
	const verdict = readVerdict(fm.verdict);
	return {
		hypothesis,
		killIf: firstLine(fm.kill_if),
		checkBy,
		verdict,
		focus: isFocusedValue(fm.focus),
		due: hypothesis !== null && checkBy.kind === 'date' && checkBy.date <= today
			&& (verdict === 'open' || verdict === 'testing'),
	};
}

/** 無い・null・空白だけの文字列。 */
export function isBlank(value: unknown): boolean {
	return value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
}

function firstLine(value: unknown): string | null {
	if (typeof value !== 'string') return null;
	return value.split(/\r?\n/).map((line) => line.trim()).find((line) => line !== '') ?? null;
}

function readVerdict(value: unknown): Verdict | null {
	if (isBlank(value)) return 'open';
	return VERDICTS.find((verdict) => verdict === value) ?? null;
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function readCheckBy(value: unknown): CheckBy {
	if (isBlank(value)) return { kind: 'none' };
	// YAML の読み手が日付の型を返したときは、書かれた年・月・日（UTC の 0 時として読まれる）をそのまま使う。
	// 時刻つきの値（UTC の 0 時でない）と、4 桁に収まらない年は、文字列のときと同じく読めない。
	if (value instanceof Date) {
		const iso = Number.isNaN(value.getTime()) ? '' : value.toISOString();
		return /^\d{4}-\d{2}-\d{2}T00:00:00\.000Z$/.test(iso) ? { kind: 'date', date: iso.slice(0, 10) } : { kind: 'unreadable' };
	}
	if (typeof value !== 'string') return { kind: 'unreadable' };
	const text = value.trim();
	const parts = text.match(ISO_DATE)?.slice(1).map(Number);
	if (!parts) return { kind: 'unreadable' };
	const [y = 0, m = 0, d = 0] = parts;
	const date = new Date(0);
	date.setUTCFullYear(y, m - 1, d);
	const real = date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
	return real ? { kind: 'date', date: text } : { kind: 'unreadable' };
}
