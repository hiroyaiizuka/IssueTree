import type { ChildPlace } from './child-order';
import type { FocusRecord } from './focus';
import type { HitRecord } from './start-testing';

// パネルの取り消しとやり直し。frontmatter の書き込みにはエディタの取り消しが効かないので、
// パネルで動かした手・★の付け外し・当たりと状態の書き込みを覚えておき、前の値を書き戻す。

/** frontmatter の `parent` と `order` の値そのもの。undefined はキーが無い。 */
export interface PlacementKeys {
	parent: unknown;
	order: unknown;
}

/** 1 枚のノートの、書く前か書いた後の状態。place はパネルの木に重ねる居場所。 */
export interface NoteState {
	keys: PlacementKeys;
	place: ChildPlace;
}

export interface NoteChange {
	path: string;
	before: NoteState;
	after: NoteState;
}

/** 1 回の移動で書いたノート。moved は動かした枝（取り消した後もそれを選ぶ）。 */
export interface MoveRecord {
	kind: 'move';
	moved: string;
	changes: NoteChange[];
}

/** 取り消し（やり直し）で 1 枚のノートに書くこと。今の値が expected と違えば、外から書き換わったので書かない。 */
export interface Reversal {
	path: string;
	expected: PlacementKeys;
	/** 書く前の居場所（今の居場所）。 */
	from: ChildPlace;
	write: NoteState;
}

export function placementKeys(frontmatter: Record<string, unknown>): PlacementKeys {
	return { parent: frontmatter.parent, order: frontmatter.order };
}

export function samePlacementKeys(a: PlacementKeys, b: PlacementKeys): boolean {
	return sameValue(a.parent, b.parent) && sameValue(a.order, b.order);
}

/** frontmatter の `parent` と `order` を keys にする（undefined ならキーを消す）。ほかのキーには触らない。 */
export function applyPlacementKeys(frontmatter: Record<string, unknown>, keys: PlacementKeys): void {
	for (const key of ['parent', 'order'] as const) {
		if (keys[key] === undefined) delete frontmatter[key];
		else frontmatter[key] = keys[key];
	}
}

/** 取り消しなら書いた後から書く前へ、やり直しならその逆。 */
export function reversals(record: MoveRecord, direction: 'undo' | 'redo'): Reversal[] {
	return record.changes.map(({ path, before, after }) => (direction === 'undo'
		? { path, expected: after.keys, from: after.place, write: before }
		: { path, expected: before.keys, from: before.place, write: after }));
}

/** パネルの取り消しに積む手：移動か、★の付け外しか、当たりと状態の書き込み。 */
export type PanelRecord = MoveRecord | FocusRecord | HitRecord;

/** 取り消した後に選ぶ枝（動かした枝か、書いた枝）。 */
export function recordSubject(record: PanelRecord): string {
	return record.kind === 'move' ? record.moved : record.path;
}

/** 直前の手から最大 limit 手を覚える。新しく手を打つと、やり直しの手は捨てる。 */
export class MoveHistory {
	private readonly done: PanelRecord[] = [];
	private undone: PanelRecord[] = [];

	constructor(private readonly limit = 20) {}

	push(record: PanelRecord): void {
		this.done.push(record);
		if (this.done.length > this.limit) this.done.shift();
		this.undone = [];
	}

	/** 次に取り消す手（取り消せたら undid を呼ぶ）。 */
	nextUndo(): PanelRecord | null {
		return this.done[this.done.length - 1] ?? null;
	}

	/** next は取り消した後に覚えておく手（取り消しで中身が変わったとき。既定は同じ手）。 */
	undid(record: PanelRecord, next: PanelRecord = record): void {
		if (this.done[this.done.length - 1] !== record) return;
		this.done.pop();
		this.undone.push(next);
	}

	/** 次にやり直す手（やり直せたら redid を呼ぶ）。 */
	nextRedo(): PanelRecord | null {
		return this.undone[this.undone.length - 1] ?? null;
	}

	/** next はやり直した後に覚えておく手（やり直しで本文に足し直した行など。既定は同じ手）。 */
	redid(record: PanelRecord, next: PanelRecord = record): void {
		if (this.undone[this.undone.length - 1] !== record) return;
		this.undone.pop();
		this.done.push(next);
	}

	/** 外から書き換わって手順をたどれなくなったとき、覚えた手をみな捨てる。 */
	clear(): void {
		this.done.length = 0;
		this.undone = [];
	}
}

/** frontmatter の値が同じか（配列やオブジェクトは中身で比べる）。 */
export function sameValue(a: unknown, b: unknown): boolean {
	return a === b || (typeof a === 'object' && a !== null && JSON.stringify(a) === JSON.stringify(b));
}
