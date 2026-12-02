import type { DropTarget } from './core/branch-moves';
import { dropAt, type DropSpot, rowZone, type RowZone } from './core/drop-target';
import type { OutlineRow } from './core/outline';

// パネルの枝を、行の左の取っ手でドラッグして動かす（docs/requirements.md の 4.1「ドラッグで動かす」）。
// Pointer Events でパネルの中だけで完結させる（HTML5 のドラッグはエディタやファイル一覧へのドロップとぶつかる）。
// ドラッグ中は木を描き直さず、印（線と囲み）とゴーストの位置だけを動かす。書くのは離したときに host.drop の 1 回だけ。
// パネルはポップアウトの窓にもありうるので、document と window はパネルの要素のもの（doc・win）を使う。

/** これだけ動かしたらドラッグを始める（取っ手のクリックと分ける）。 */
const START_DISTANCE = 4;
/** 折りたたんだ枝の真ん中（囲みの出る所）にこれだけ止まると開く（ミリ秒）。 */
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
	/** 右から左に書く言語（段が左へ深くなる）。 */
	rtl: boolean;
	/** 今のポインタの位置で、1 フレームにスクロールする量。 */
	edge: number;
	/** 見えている行。ドラッグ中に変わるのは、折りたたんだ枝を開いたときだけ。 */
	rows: OutlineRow[];
	rootPath: string;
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

/** 行の上の位置。 */
interface Over {
	path: string;
	zone: RowZone;
}

export class BranchDrag {
	private session: Session | null = null;
	/** ドラッグの後の click を飲み込む仕掛けを外す。 */
	private unswallow: (() => void) | null = null;

	constructor(private readonly host: DragHost) {}

	/** 取っ手の pointerdown。マウスとペンだけ（タッチは対象外）。 */
	begin(event: PointerEvent, grip: HTMLElement, path: string): void {
		if (this.session || event.button !== 0 || event.pointerType === 'touch') return;
		const outline = this.host.outline();
		const row = outline?.rows.find((r) => r.path === path);
		if (!outline || !row) return;
		event.preventDefault();
		this.unswallow?.();
		const listeners = new AbortController();
		const at = { x: event.clientX, y: event.clientY };
		const session: Session = {
			path,
			pointerId: event.pointerId,
			grip,
			start: at,
			at,
			started: false,
			depth: row.depth,
			indent: 0,
			rtl: false,
			edge: 0,
			rows: outline.rows,
			rootPath: outline.rootPath,
			marks: null,
			target: null,
			hovering: null,
			expandTimer: null,
			frame: null,
			listeners,
		};
		this.session = session;
		// 窓の外へ出ても離したのが分かるよう取っ手で捕まえるが、受けるのは窓で受ける（捕まえが外れても続ける）。
		grip.setPointerCapture(event.pointerId);
		const { signal } = listeners;
		const win = grip.win;
		win.addEventListener('pointermove', (e) => this.onMove(session, e), { signal, capture: true });
		win.addEventListener('pointerup', (e) => this.onUp(session, e), { signal, capture: true });
		win.addEventListener('pointercancel', (e) => {
			if (e.pointerId === session.pointerId) this.cancel();
		}, { signal, capture: true });
		// 次の押下が来たら、前の押下を離したのを見落としている（窓の外で離した）。何も書かずにやめ、その押下のクリックは通す。
		win.addEventListener('pointerdown', (e) => {
			if (e.pointerId === session.pointerId) this.end('none');
		}, { signal, capture: true });
		// ドラッグ中は、エディタやほかのビューより先に Esc を受ける。始める前の Esc はふだんどおり通す。
		win.addEventListener('keydown', (e) => {
			if (e.key !== 'Escape') return;
			if (session.started) {
				e.preventDefault();
				e.stopPropagation();
			}
			this.cancel();
		}, { signal, capture: true });
	}

	/** 何も書かずにやめる（Esc・パネルの描き直し・閉じるとき）。 */
	cancel(): void {
		this.end('on-release');
	}

	/** パネルを閉じるとき。 */
	dispose(): void {
		this.cancel();
		this.unswallow?.();
	}

	/**
	 * swallow は、ドラッグの後の click をどう飲み込むか。now は今離したところ、on-release はまだ押している（離したときの click を飲み込む）、
	 * none は飲み込まない。
	 */
	private end(swallow: 'now' | 'on-release' | 'none'): void {
		const session = this.session;
		if (!session) return;
		this.session = null;
		session.listeners.abort();
		if (session.started && swallow !== 'none') this.swallowClick(session, swallow === 'now');
		if (session.expandTimer !== null) session.grip.win.clearTimeout(session.expandTimer);
		if (session.frame !== null) session.grip.win.cancelAnimationFrame(session.frame);
		if (session.grip.hasPointerCapture(session.pointerId)) session.grip.releasePointerCapture(session.pointerId);
		if (session.marks) {
			session.marks.line.remove();
			session.marks.box.remove();
			session.marks.ghost.remove();
		}
		this.host.rows.get(session.path)?.removeClass('issue-tree-drag-source');
		this.host.scroller.removeClass('issue-tree-dragging', 'issue-tree-no-drop');
		session.grip.doc.body.removeClass('issue-tree-dragging', 'issue-tree-no-drop');
	}

	private onMove(session: Session, event: PointerEvent): void {
		if (this.session !== session || event.pointerId !== session.pointerId) return;
		// 離したのを見落とした（窓の外で離した）まま動いたら、何も書かずにやめる。
		if ((event.buttons & 1) === 0) {
			this.end('now');
			return;
		}
		session.at = { x: event.clientX, y: event.clientY };
		if (!session.started) {
			if (Math.hypot(session.at.x - session.start.x, session.at.y - session.start.y) < START_DISTANCE) return;
			this.start(session);
		}
		this.update(session);
	}

	private onUp(session: Session, event: PointerEvent): void {
		if (this.session !== session || event.pointerId !== session.pointerId) return;
		session.at = { x: event.clientX, y: event.clientY };
		if (session.started) this.update(session);
		const target = session.started ? session.target : null;
		this.end('now');
		if (target) this.host.drop(session.path, target);
	}

	private start(session: Session): void {
		const list = this.host.scroller.querySelector<HTMLElement>('.issue-tree-branches');
		if (!list) {
			this.cancel();
			return;
		}
		session.started = true;
		const { doc, win } = session.grip;
		// 段の向きと幅は、ドラッグを始めたときに測る（取っ手のクリックだけなら測らない）。
		session.rtl = win.getComputedStyle(this.host.scroller).direction === 'rtl';
		session.indent = this.indentWidth(session.rows, session.rtl);
		const name = this.host.rows.get(session.path)?.querySelector<HTMLElement>('[data-name]')?.dataset.name ?? '';
		session.marks = {
			list,
			line: list.createDiv({ cls: 'issue-tree-drop-line' }),
			box: list.createDiv({ cls: 'issue-tree-drop-into' }),
			ghost: doc.body.createDiv({ cls: 'issue-tree-drag-ghost', text: name }),
		};
		this.host.rows.get(session.path)?.addClass('issue-tree-drag-source');
		this.host.scroller.addClass('issue-tree-dragging');
		doc.body.addClass('issue-tree-dragging');
	}

	/** ポインタの位置から落とす先を決め直し、印を動かす。先に位置を読んでから書く（書いてから読むと、そのたびに組版が走る）。 */
	private update(session: Session): void {
		const { marks } = session;
		if (!marks) return;
		const bounds = this.host.scroller.getBoundingClientRect();
		const within = inside(bounds, session.at);
		session.edge = within ? edgeStep(bounds, session.at) : 0;
		const over = within ? this.rowAt(session.rows, session.at) : null;
		const found = over
			? dropAt(session.rows, session.rootPath, session.path, {
					over: over.path,
					zone: over.zone,
					// 1 段分（インデントの幅）ずらすごとに段を変える。少しのぶれでは変えない。
					depth: session.depth + Math.trunc((session.at.x - session.start.x) * (session.rtl ? -1 : 1) / session.indent),
				})
			: null;
		const droppable = found && this.host.canDrop(session.path, found.target) ? found : null;
		const position = droppable && this.positionOf(marks.list, droppable.spot, session);
		// 印を置けない所には落とさない（見えない所へ書かない）。
		const placed = droppable && position ? { ...droppable, position } : null;
		session.target = placed?.target ?? null;

		marks.ghost.setCssProps({ '--issue-tree-ghost-x': `${session.at.x}px`, '--issue-tree-ghost-y': `${session.at.y}px` });
		this.host.scroller.toggleClass('issue-tree-no-drop', placed === null);
		session.grip.doc.body.toggleClass('issue-tree-no-drop', placed === null);
		marks.line.toggle(placed?.spot.kind === 'line');
		marks.box.toggle(placed?.spot.kind === 'into');
		if (placed?.spot.kind === 'line') {
			marks.line.setCssProps(placed.position);
			marks.line.dataset.depth = String(placed.spot.depth);
		} else if (placed?.spot.kind === 'into') {
			marks.box.setCssProps(placed.position);
		}
		this.waitToExpand(session, placed?.spot.kind === 'into' && over?.zone === 'into' && placed.spot.path === over.path ? over.path : null);
		this.keepScrolling(session);
	}

	/** ポインタが乗っている行と、行の中の所。先頭の行より上（根のパンくず）では null。最後の行より下は最後の行の後。 */
	private rowAt(rows: readonly OutlineRow[], at: Pointer): Over | null {
		// 行は上から順に並ぶので、上端がポインタより上にある最後の行を二分探索で探す。
		let low = 0;
		let high = rows.length - 1;
		let found: { path: string; rect: DOMRect } | null = null;
		while (low <= high) {
			const middle = (low + high) >> 1;
			const row = rows[middle];
			const rect = row && this.selfOf(row.path)?.getBoundingClientRect();
			if (!row || !rect) return null;
			if (rect.top <= at.y) {
				found = { path: row.path, rect };
				low = middle + 1;
			} else {
				high = middle - 1;
			}
		}
		if (!found) return null;
		const { rect } = found;
		return { path: found.path, zone: rowZone(rect.height > 0 ? Math.min(1, (at.y - rect.top) / rect.height) : 1) };
	}

	/** 印を置く位置（list の上端と、行の書き始めの側からの px。CSS の変数で渡す）。行が見つからなければ null。 */
	private positionOf(list: HTMLElement, spot: DropSpot, session: Session): Record<string, string> | null {
		const origin = list.getBoundingClientRect();
		const inset = (rect: DOMRect) => (session.rtl ? origin.right - rect.right : rect.left - origin.left);
		if (spot.kind === 'into') {
			const rect = this.selfOf(spot.path)?.getBoundingClientRect();
			if (!rect) return null;
			return {
				'--issue-tree-drop-top': `${rect.top - origin.top}px`,
				'--issue-tree-drop-start': `${inset(rect)}px`,
				'--issue-tree-drop-width': `${rect.width}px`,
				'--issue-tree-drop-height': `${rect.height}px`,
			};
		}
		const firstRow = session.rows[0];
		const first = firstRow && this.selfOf(firstRow.path)?.getBoundingClientRect();
		if (!first) return null;
		const below = spot.below === null ? first : this.selfOf(spot.below)?.getBoundingClientRect();
		if (!below) return null;
		const top = spot.below === null ? first.top : below.bottom;
		return {
			'--issue-tree-drop-top': `${top - origin.top}px`,
			'--issue-tree-drop-start': `${inset(first) + spot.depth * session.indent}px`,
		};
	}

	/** 折りたたんだ枝の真ん中に囲みを出したまま EXPAND_AFTER 止まったら開き、開いた行で落とす先を決め直す。boxed は囲んでいる行。 */
	private waitToExpand(session: Session, boxed: string | null): void {
		const path = boxed !== null && session.rows.find((r) => r.path === boxed)?.folded ? boxed : null;
		if (path === session.hovering) return;
		session.hovering = path;
		const { win } = session.grip;
		if (session.expandTimer !== null) win.clearTimeout(session.expandTimer);
		session.expandTimer = path === null
			? null
			: win.setTimeout(() => {
					session.expandTimer = null;
					if (this.session !== session) return;
					this.host.expand(path);
					session.rows = this.host.outline()?.rows ?? session.rows;
					// 開いて初めて子の行が見えたなら、段の幅を測り直す。
					session.indent = this.indentWidth(session.rows, session.rtl);
					session.hovering = null;
					this.update(session);
				}, EXPAND_AFTER);
	}

	/** ポインタがパネルの上端・下端の近くにある間だけ、フレームごとにスクロールして落とす先を決め直す。 */
	private keepScrolling(session: Session): void {
		if (session.frame !== null || session.edge === 0) return;
		session.frame = session.grip.win.requestAnimationFrame(() => {
			session.frame = null;
			if (this.session !== session) return;
			const { scroller } = this.host;
			const before = scroller.scrollTop;
			scroller.scrollTop = before + session.edge;
			// 端まで来て動かなければ止まる（次にポインタが動いたら、また確かめる）。
			if (scroller.scrollTop !== before) this.update(session);
		});
	}

	/**
	 * ドラッグを終えた後の click を、パネルが受けないようにする（行の上で離すと、その行のノートが開いてしまう）。
	 * ボタンをまだ押している（Esc でやめた）なら、離したときの click を飲み込む。離すより先に次の押下が来たら（窓の外で離した）何もしない。
	 */
	private swallowClick(session: Session, released: boolean): void {
		this.unswallow?.();
		const win = session.grip.win;
		const listeners = new AbortController();
		const { signal } = listeners;
		const off = () => {
			listeners.abort();
			if (this.unswallow === off) this.unswallow = null;
		};
		this.unswallow = off;
		const arm = () => {
			win.addEventListener('click', (e) => {
				e.preventDefault();
				e.stopPropagation();
				off();
			}, { signal, capture: true });
			// click は離したのと同じ入力の処理の中で来る。来なければ、次のクリックは飲み込まない。
			win.setTimeout(off);
		};
		if (released) {
			arm();
			return;
		}
		win.addEventListener('pointerdown', off, { signal, capture: true });
		win.addEventListener('pointerup', (e) => {
			if (e.pointerId === session.pointerId) arm();
		}, { signal, capture: true });
	}

	private selfOf(path: string): HTMLElement | null {
		return this.host.rows.get(path)?.querySelector<HTMLElement>(':scope > .issue-tree-branch-self') ?? null;
	}

	/** 1 段の幅：子の行と親の行の書き始めの差。子の見えている行が無ければ、パネルの CSS と同じ式で求める。 */
	private indentWidth(rows: readonly OutlineRow[], rtl: boolean): number {
		for (const row of rows) {
			if (row.depth === 0) continue;
			const own = this.selfOf(row.path)?.getBoundingClientRect();
			const parent = this.selfOf(row.parentPath)?.getBoundingClientRect();
			const width = own && parent ? (rtl ? parent.right - own.right : own.left - parent.left) : 0;
			if (width > 0) return width;
		}
		const step = parseFloat(this.host.scroller.win.getComputedStyle(this.host.scroller).getPropertyValue('--size-4-2'));
		return Number.isFinite(step) && step > 0 ? step * 2 + 1 : 17;
	}
}

function inside(bounds: DOMRect, at: Pointer): boolean {
	return at.x >= bounds.left && at.x <= bounds.right && at.y >= bounds.top && at.y <= bounds.bottom;
}

/**
 * パネルの中のポインタで、1 フレームにスクロールする量。上端・下端から内側 EDGE の帯で、端に近いほど速い。
 * パネルの外では呼ばない（外では落とせないので流さない。ほかのペインの上でパネルが流れない）。
 */
function edgeStep(bounds: DOMRect, at: Pointer): number {
	if (at.y < bounds.top + EDGE) return -MAX_SCROLL * Math.min(1, (bounds.top + EDGE - at.y) / EDGE);
	if (at.y > bounds.bottom - EDGE) return MAX_SCROLL * Math.min(1, (at.y - (bounds.bottom - EDGE)) / EDGE);
	return 0;
}
