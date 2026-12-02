// ★の付け外し（docs/architecture.md の「選ぶ」）。書くのは枝ノートの `focus` だけで、ほかのキーと `updated` には触らない。
// 付けるときは `focus: true`、外すときはキーを消す（`false` を書かない。無いことが既定）。

/** frontmatter の `focus` の値そのもの。undefined はキーが無い。 */
export type FocusValue = unknown;

/** パネルと readHitKeys が★と読むのは、真偽の `true` だけ。 */
export function isFocusedValue(value: FocusValue): boolean {
	return value === true;
}

/** 付け外しした後の値：★なら消す（undefined）、★でなければ（無い・`false`・文字列の `"true"` など）`true`。 */
export function toggledFocus(current: FocusValue): FocusValue {
	return isFocusedValue(current) ? undefined : true;
}

/** frontmatter の `focus` を value にする（undefined ならキーを消す）。ほかのキーには触らない。 */
export function applyFocus(frontmatter: Record<string, unknown>, value: FocusValue): void {
	if (value === undefined) delete frontmatter.focus;
	else frontmatter.focus = value;
}

/** 1 回の★の付け外し。before・after は書く前と書いた後の `focus`。 */
export interface FocusRecord {
	kind: 'focus';
	path: string;
	before: FocusValue;
	after: FocusValue;
}

/** 取り消し（やり直し）で書くこと。今の `focus` が expected と違えば、外から書き換わったので書かない。 */
export function focusReversal(record: FocusRecord, direction: 'undo' | 'redo'): { expected: FocusValue; write: FocusValue } {
	return direction === 'undo'
		? { expected: record.after, write: record.before }
		: { expected: record.before, write: record.after };
}
