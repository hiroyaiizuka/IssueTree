import type { DropTarget } from './core/branch-moves';
import { dropAt, type DropSpot, type OutlineRow, rowZone } from './core/drop-target';

// パネルの枝を、行の左の取っ手でドラッグして動かす（docs/requirements.md の 4.1「ドラッグで動かす」）。
// Pointer Events でパネルの中だけで完結させる（HTML5 のドラッグはエディタやファイル一覧へのドロップとぶつかる）。
// ドラッグ中は木を描き直さず、印（線と囲み）とゴーストの位置だけを動かす。書くのは離したときに host.drop の 1 回だけ。

/** これだけ動かしたらドラッグを始める（取っ手のクリックと分ける）。 */
const START_DISTANCE = 4;
/** 折りたたんだ枝の上でこれだけ止まると開く（ミリ秒）。 */
const EXPAND_AFTER = 600;
/** パネルの上端・下端からこの幅に入るとスクロールする。 */
const EDGE = 32;
/** 1 フレームでスクロールする最大の量。 */
const MAX_SCROLL = 14;

/** ドラッグが木のパネルに求めること。 */
export interface DragHost {
	/** スクロールする入れ物（パネルの中身）。この外で離すと何も書かない。 */
	readonly scroller: HTMLElement;
	/** 描いている枝の行（パス → .tree-item）。 */
	readonly rows: ReadonlyMap<string, HTMLElement>;
	/** 見えている行と根のパス。動かせる木を出していなければ null。 */
	outline(): { rows: OutlineRow[]; rootPath: string } | null;
	canDrop(path: string, target: DropTarget): boolean;
	/** 子があって折りたたんである枝か。 */
	isCollapsed(path: string): boolean;
	expand(path: string): void;
	drop(path: string, target: DropTarget): void;
}

interface Pointer {
	x: number;
	y: number;
}

/** 取っ手を押してから、離すかやめるまで。started はしきいを越えてドラッグを始めたか。 */
interface Session {
	path: string;
	pointerId: number;
	grip: HTMLElement;
	start: Pointer;
	at: Pointer;
	started: boolean;
	/** つかんだ枝の段と、1 段の幅（px）。 */
	depth: number;
	indent: number;
	marks: Marks | null;
	target: DropTarget | null;
	/** 開くのを待っている、折りたたんだ枝。 */
	hovering: string | null;
	expandTimer: number | null;
	frame: number | null;
	listeners: AbortController;
}

/** ドラッグ中だけある要素。 */
interface Marks {
	list: HTMLElement;
	line: HTMLElement;
	box: HTMLElement;
	ghost: HTMLElement;
}

export class BranchDrag {
	private session: Session | null = null;

	constructor(private readonly host: DragHost) {}

	/** 取っ手の pointerdown。マウスとペンだけ（タッチは対象外）。 */
	begin(event: PointerEvent, grip: HTMLElement, path: string): void {
		if (this.session || event.button !== 0 || event.pointerType === 'touch') return;
		const outline = this.host.outline();
		const row = outline?.rows.find((r) => r.path === path);
		if (!outline || !row) return;
		event.preventDefault();
		grip.setPointerCapture(event.pointerId);
		const listeners = new AbortController();
		const at = { x: event.clientX, y: event.clientY };
		this.session = {
			path,
			pointerId: event.pointerId,
			grip,
			start: at,
			at,
			started: false,
			depth: row.depth,
			indent: this.indentWidth(outline.rows),
			marks: null,
			target: null,
			hovering: null,
			expandTimer: null,
			frame: null,
			listeners,
		};
		const { signal } = listeners;
		grip.addEventListener('pointermove', (e) => this.onMove(e), { signal });
		grip.addEventListener('pointerup', (e) => this.onUp(e), { signal });
		grip.addEventListener('pointercancel', () => this.cancel(), { signal });
		grip.addEventListener('lostpointercapture', () => this.cancel(), { signal });
		// エディタやほかのビューより先に Esc を受ける。
		window.addEventListener('keydown', (e) => {
			if (e.key !== 'Escape') return;
			e.preventDefault();
			e.stopPropagation();
			this.cancel();
		}, { signal, capture: true });
	}

	/** 何も書かずにやめる（Esc・パネルの描き直し・閉じるとき）。 */
	cancel(): void {
		this.end(false);
	}

	/** released はボタンを離したところか（離す前にやめたなら、離したときの click を待って飲み込む）。 */
	private end(released: boolean): void {
		const session = this.session;
		if (!session) return;
		this.session = null;
		session.listeners.abort();
		if (session.started) swallowClick(session.pointerId, released);
		if (session.expandTimer !== null) window.clearTimeout(session.expandTimer);
		if (session.frame !== null) window.cancelAnimationFrame(session.frame);
		if (session.grip.hasPointerCapture(session.pointerId)) session.grip.releasePointerCapture(session.pointerId);
		if (session.marks) {
			session.marks.line.remove();
			session.marks.box.remove();
			session.marks.ghost.remove();
		}
		this.host.rows.get(session.path)?.removeClass('issue-tree-drag-source');
		this.host.scroller.removeClass('issue-tree-dragging', 'issue-tree-no-drop');
		document.body.removeClass('issue-tree-dragging', 'issue-tree-no-drop');
	}

	private onMove(event: PointerEvent): void {
		const session = this.session;
		if (!session || event.pointerId !== session.pointerId) return;
		session.at = { x: event.clientX, y: event.clientY };
		if (!session.started) {
			if (Math.hypot(session.at.x - session.start.x, session.at.y - session.start.y) < START_DISTANCE) return;
			this.start(session);
		}
		this.update(session);
	}

	private onUp(event: PointerEvent): void {
		const session = this.session;
		if (!session || event.pointerId !== session.pointerId) return;
		session.at = { x: event.clientX, y: event.clientY };
		if (session.started) this.update(session);
		const target = session.started ? session.target : null;
		this.end(true);
		if (target) this.host.drop(session.path, target);
	}

	private start(session: Session): void {
		const list = this.host.scroller.querySelector<HTMLElement>('.issue-tree-branches');
		if (!list) {
			this.cancel();
			return;
		}
		session.started = true;
		const name = this.host.rows.get(session.path)?.querySelector<HTMLElement>('[data-name]')?.dataset.name ?? '';
		session.marks = {
			list,
			line: list.createDiv({ cls: 'issue-tree-drop-line' }),
			box: list.createDiv({ cls: 'issue-tree-drop-into' }),
			ghost: document.body.createDiv({ cls: 'issue-tree-drag-ghost', text: name }),
		};
		this.host.rows.get(session.path)?.addClass('issue-tree-drag-source');
		this.host.scroller.addClass('issue-tree-dragging');
		document.body.addClass('issue-tree-dragging');
		const scroll = () => {
			session.frame = window.requestAnimationFrame(scroll);
			if (this.scrollNearEdge(session)) this.update(session);
		};
		session.frame = window.requestAnimationFrame(scroll);
	}

	/** ポインタの位置から落とす先を決め直し、印を動かす。 */
	private update(session: Session): void {
		const { marks } = session;
		if (!marks) return;
		marks.ghost.setCssProps({ '--issue-tree-ghost-x': `${session.at.x}px`, '--issue-tree-ghost-y': `${session.at.y}px` });
		const outline = this.host.outline();
		const over = outline && this.rowAt(outline.rows, session.at);
		this.waitToExpand(session, over?.path ?? null);
		const found = outline && over
			? dropAt(outline.rows, outline.rootPath, session.path, {
					over: over.path,
					zone: rowZone(over.fraction),
					depth: session.depth + Math.round((session.at.x - session.start.x) / session.indent),
				})
			: null;
		const spot = found && this.host.canDrop(session.path, found.target) ? found.spot : null;
		session.target = spot && found ? found.target : null;
		this.host.scroller.toggleClass('issue-tree-no-drop', spot === null);
		document.body.toggleClass('issue-tree-no-drop', spot === null);
		this.place(marks, spot, outline?.rows ?? [], session.indent);
	}

	/** ポインタが乗っている行と、行の中の高さ（0〜1）。パネルの外・先頭の行より上（根のパンくず）では null。最後の行より下は最後の行の後。 */
	private rowAt(rows: readonly OutlineRow[], at: Pointer): { path: string; fraction: number } | null {
		const bounds = this.host.scroller.getBoundingClientRect();
		if (at.x < bounds.left || at.x > bounds.right || at.y < bounds.top || at.y > bounds.bottom) return null;
		let found: { path: string; fraction: number } | null = null;
		for (const row of rows) {
			const rect = this.selfOf(row.path)?.getBoundingClientRect();
			if (!rect || rect.top > at.y) break;
			found = { path: row.path, fraction: rect.height > 0 ? Math.min(1, (at.y - rect.top) / rect.height) : 1 };
		}
		return found;
	}

	private place(marks: Marks, spot: DropSpot | null, rows: readonly OutlineRow[], indent: number): void {
		const origin = marks.list.getBoundingClientRect();
		marks.line.toggle(spot?.kind === 'line');
		marks.box.toggle(spot?.kind === 'into');
		if (spot?.kind === 'into') {
			const rect = this.selfOf(spot.path)?.getBoundingClientRect();
			if (!rect) return;
			marks.box.setCssProps({
				'--issue-tree-drop-top': `${rect.top - origin.top}px`,
				'--issue-tree-drop-left': `${rect.left - origin.left}px`,
				'--issue-tree-drop-width': `${rect.width}px`,
				'--issue-tree-drop-height': `${rect.height}px`,
			});
		} else if (spot?.kind === 'line') {
			const first = rows[0] ? this.selfOf(rows[0].path)?.getBoundingClientRect() : undefined;
			const below = spot.below === null ? undefined : this.selfOf(spot.below)?.getBoundingClientRect();
			const top = below ? below.bottom : first?.top ?? origin.top;
			const left = (first?.left ?? origin.left) - origin.left + spot.depth * indent;
			marks.line.setCssProps({ '--issue-tree-drop-top': `${top - origin.top}px`, '--issue-tree-drop-left': `${left}px` });
			marks.line.dataset.depth = String(spot.depth);
		}
	}

	/** 折りたたんだ枝の上で EXPAND_AFTER 止まったら開き、開いた行で落とす先を決め直す。 */
	private waitToExpand(session: Session, over: string | null): void {
		const path = over !== null && over !== session.path && this.host.isCollapsed(over) ? over : null;
		if (path === session.hovering) return;
		session.hovering = path;
		if (session.expandTimer !== null) window.clearTimeout(session.expandTimer);
		session.expandTimer = path === null
			? null
			: window.setTimeout(() => {
					session.expandTimer = null;
					if (this.session !== session) return;
					this.host.expand(path);
					session.hovering = null;
					this.update(session);
				}, EXPAND_AFTER);
	}

	/** ポインタがパネルの上端・下端の近くにあればスクロールする。スクロールしたら true。 */
	private scrollNearEdge(session: Session): boolean {
		const { scroller } = this.host;
		const bounds = scroller.getBoundingClientRect();
		const { x, y } = session.at;
		if (x < bounds.left || x > bounds.right) return false;
		let step = 0;
		if (y < bounds.top + EDGE) step = -MAX_SCROLL * Math.min(1, (bounds.top + EDGE - y) / EDGE);
		else if (y > bounds.bottom - EDGE) step = MAX_SCROLL * Math.min(1, (y - (bounds.bottom - EDGE)) / EDGE);
		if (step === 0) return false;
		const before = scroller.scrollTop;
		scroller.scrollTop = before + step;
		return scroller.scrollTop !== before;
	}

	private selfOf(path: string): HTMLElement | null {
		return this.host.rows.get(path)?.querySelector<HTMLElement>(':scope > .issue-tree-branch-self') ?? null;
	}

	/** 1 段の幅：子の行と親の行の左端の差。子の見えている行が無ければ、パネルの CSS と同じ式で求める。 */
	private indentWidth(rows: readonly OutlineRow[]): number {
		for (const row of rows) {
			if (row.depth === 0) continue;
			const own = this.selfOf(row.path)?.getBoundingClientRect();
			const parent = this.selfOf(row.parentPath)?.getBoundingClientRect();
			if (own && parent && own.left > parent.left) return own.left - parent.left;
		}
		const step = parseFloat(getComputedStyle(this.host.scroller).getPropertyValue('--size-4-2'));
		return Number.isFinite(step) && step > 0 ? step * 2 + 1 : 17;
	}
}

/**
 * ドラッグを終えた後の click を、パネルが受けないようにする（行の上で離すと、その行のノートが開いてしまう）。
 * ボタンをまだ押している（Esc でやめた）なら、離したときの click を飲み込む。
 */
function swallowClick(pointerId: number, released: boolean): void {
	const swallow = (event: MouseEvent) => {
		event.preventDefault();
		event.stopPropagation();
	};
	const arm = () => {
		window.addEventListener('click', swallow, { capture: true, once: true });
		// click は離したのと同じ入力の処理の中で来る。来なければ、次のクリックは飲み込まない。
		window.setTimeout(() => window.removeEventListener('click', swallow, { capture: true }));
	};
	if (released) {
		arm();
		return;
	}
	const up = (event: PointerEvent) => {
		if (event.pointerId !== pointerId) return;
		window.removeEventListener('pointerup', up, { capture: true });
		arm();
	};
	window.addEventListener('pointerup', up, { capture: true });
}
