// 「この当たりを確かめ始める」と「当たりを書く…」（要件 PR #8 の docs/requirements.md の 4.2 と 4.4）。
// 書くキーは `hypothesis`（当たりを書くときだけ）・`verdict`・`updated` だけで、ほかのキーの値と順序には触らない。
import { type HitKeys, readHitKeys, type Verdict } from './hit-keys';
import { type AppendedLine, verdictLogLine } from './verdict-log';

/** 確かめ始められる状態。`testing` は押しても何も進まず、`dropped` は「もう一度追う」で戻す。 */
const STARTABLE: readonly Verdict[] = ['open', 'hit', 'miss'];

function startable(keys: HitKeys | null): keys is HitKeys {
	return keys !== null && keys.verdict !== null && STARTABLE.includes(keys.verdict);
}

/** 「この当たりを確かめ始める」を出すか：当たりがあり、状態が `open`・`hit`・`miss`。keys が null（根）なら出さない。 */
export function canStartTesting(keys: HitKeys | null): boolean {
	return startable(keys) && keys.hypothesis !== null;
}

/**
 * 「当たりを書く…」を出すか：`hypothesis` が無いか空白だけで、書けばそのまま確かめ始められる枝。文字列でない値（リストや数）は
 * パネルでは当たりが空と読むが、利用者の値なので上書きしない。
 */
export function canWriteHypothesis(frontmatter: Readonly<Record<string, unknown>> | null | undefined, today: string): boolean {
	return startable(readHitKeys(frontmatter, today)) && blank(frontmatter?.hypothesis);
}

function blank(value: unknown): boolean {
	return value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
}

export type HitKey = 'hypothesis' | 'verdict' | 'updated';

/** 1 つのキーの書く前と書いた後。undefined はキーが無い。 */
export interface KeyChange {
	key: HitKey;
	before: unknown;
	after: unknown;
}

/** 1 回の書き込み（パネルの取り消しに積む）。appended は本文に足した行（足さなかった・足せなかったなら null）。 */
export interface HitRecord {
	kind: 'hit';
	path: string;
	changes: KeyChange[];
	appended: AppendedLine | null;
}

/** 頼まれた書き込み。hypothesis は「当たりを書く…」で入れた文。 */
export interface HitWrite {
	hypothesis?: string;
	startTesting: boolean;
}

/**
 * frontmatter（processFrontMatter のコールバックに渡る値）を書き換え、変えたキーと本文に足す行を返す。
 * 書けない枝（根・当たりの有無や状態が頼んだときと違う）なら何も変えずに null。today は利用者の時間帯の `YYYY-MM-DD`。
 */
export function applyHitWrite(
	frontmatter: Record<string, unknown>,
	write: HitWrite,
	today: string,
): { changes: KeyChange[]; logLine: string | null } | null {
	const keys = readHitKeys(frontmatter, today);
	if (!startable(keys)) return null;
	if (write.hypothesis === undefined ? keys.hypothesis === null : !blank(frontmatter.hypothesis)) return null;
	const hypothesis = write.hypothesis ?? keys.hypothesis;
	const next: [HitKey, unknown][] = [];
	if (write.hypothesis !== undefined) next.push(['hypothesis', write.hypothesis]);
	if (write.startTesting) next.push(['verdict', 'testing']);
	next.push(['updated', today]);
	const changes = next.map(([key, after]) => ({ key, before: frontmatter[key], after }));
	applyKeys(frontmatter, changes, 'after');
	// `open` から始めたときは記録しない（まだ一度も確かめていない）。
	const logLine = write.startTesting && keys.verdict !== 'open'
		? verdictLogLine({ date: today, kind: '確かめ直し', hypothesis })
		: null;
	return { changes, logLine };
}

/** changes の side（書く前か書いた後）の値を書く。undefined ならキーを消す。 */
export function applyKeys(frontmatter: Record<string, unknown>, changes: readonly KeyChange[], side: 'before' | 'after'): void {
	for (const change of changes) {
		const value = change[side];
		if (value === undefined) delete frontmatter[change.key];
		else frontmatter[change.key] = value;
	}
}
