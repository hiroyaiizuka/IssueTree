import {
	type App,
	debounce,
	ItemView,
	Keymap,
	type Modifier,
	moment,
	Notice,
	type PaneType,
	Platform,
	Scope,
	setIcon,
	type TAbstractFile,
	TFile,
	type ViewStateResult,
	type WorkspaceLeaf,
} from 'obsidian';
import { type DropTarget, type MoveKind, planDrop, planMove } from './core/branch-moves';
import { type HitKeys, readHitKeys, type Verdict } from './core/hit-keys';
import type { IssueTree, IssueTreeNode } from './core/issue-tree';
import { isRecord, type LongformIndex } from './core/longform-index';
import { ancestorsOf, nextRow, outlineRows, visibleRows } from './core/outline';
import { canAttachParent, type OrphanReason, type ParentLinkForest } from './core/parent-links';
import { t } from './strings';
import type { BranchMover } from './move-branch';
import { BranchDrag } from './tree-drag';
import { longformIndexFor, readLongformIndexes, treeSignature } from './tree-location';

export const TREE_VIEW_TYPE = 'issue-tree-view';

/** パネルに出すもの。 */
type PanelState
	= | { kind: 'no-file' }
		/** importable は Longform の索引そのものか、その scenes に載っているとき。 */
		| { kind: 'no-tree'; importable: boolean }
		/** 根のノートを開いていれば trail は空。 */
		| { kind: 'tree'; tree: IssueTree; trail: IssueTreeNode[] }
		/** 親の無い枝。importable は Longform の索引の scenes に載っているとき。 */
		| { kind: 'orphan'; reason: OrphanReason; node: IssueTreeNode; importable: boolean };

/** パネルから打つ操作。どれも、そのノートについてコマンドを打つのと同じ。 */
export interface TreeActions {
	/** 「Longform の木を取り込む」。 */
	importFor(file: TFile): void;
	/** 「問いを子として足す」。 */
	addChildTo(file: TFile): void;
	/** 「親を付ける」。 */
	attachParentOf(file: TFile): void;
}

/** 木のパネルを右のサイドバーに開く（既にあればそれを前に出す）。 */
export async function revealTreeView(app: App): Promise<void> {
	await app.workspace.ensureSideLeaf(TREE_VIEW_TYPE, 'right', { active: true, reveal: true });
}

/**
 * 開いているノートの木を出すサイドパネル。見る・選ぶ・折りたたむだけでは、ファイルを書き換えない。
 * パネルが前にあるとき（このビューの葉が active のとき）だけ、キーで枝を選び、動かす。
 */
export class TreeView extends ItemView {
	private file: TFile | null = null;
	/** 組んだ木。ノートが変わったら捨て、次に出すときに組み直す（ノートを切り替えるだけなら組み直さない）。 */
	private forest: ParentLinkForest | null = null;
	private signatures = new Map<string, string>();
	private indexes: LongformIndex[] = [];
	// 同期やフォルダの改名で create・rename・delete がまとめて来ても、組み直しは 1 回にする。
	private readonly refreshSoon = debounce(() => this.refresh(), 100, true);
	private renderedKey = '';
	/** 枝の行の判定日が来た印を描いた日。 */
	private day = today();
	/** 描いている枝の行ごとに、当たりの部分を今の frontmatter で描き直す関数（パス → 関数）。 */
	private readonly hitRows = new Map<string, (day: string) => void>();
	/** キーで選んでいる枝。開いているノートが変わると、そのノートになる。 */
	private selected: string | null = null;
	/** 折りたたんだ枝のパス。ビューの状態（getState）で持ち、ファイルには書かない。 */
	private readonly collapsed = new Set<string>();
	/** 描いている枝（木の根の直下か、親の無い枝）。 */
	private shown: IssueTreeNode[] = [];
	/** 描いている枝の行（パス → .tree-item）。 */
	private readonly rows = new Map<string, HTMLElement>();
	/** 描いているのが木の枝（動かせる）か。親の無い枝は木に入っていないので動かさない。 */
	private movable = false;
	/** 次に描いたときに見えるよう祖先を広げ、選ぶ枝。 */
	private revealing: string | null = null;
	/** 描いている木の根のパス（親の無い枝を描いているときは null）。 */
	private rootPath: string | null = null;
	/** 今の行を描いた木。ドラッグの印は描いた行と同じこの木で決める（組み直しを待つ間も。木が変われば描き直してやめる）。 */
	private drawnForest: ParentLinkForest | null = null;
	private readonly drag = new BranchDrag({
		scroller: this.contentEl,
		rows: this.rows,
		outline: () => (this.movable && this.rootPath !== null
			? { rows: outlineRows(this.shown, this.collapsed, this.rootPath), rootPath: this.rootPath }
			: null),
		canDrop: (path, target) => this.drawnForest !== null && planDrop(this.drawnForest, path, target) !== null,
		expand: (path) => this.applyCollapsed(path, false),
		drop: (path, target) => void this.dropBranch(path, target),
	});

	constructor(leaf: WorkspaceLeaf, private readonly actions: TreeActions, private readonly mover: BranchMover) {
		super(leaf);
		this.scope = new Scope(this.app.scope);
		// run が false を返したキーは受けない（ふだんの動きのまま）。
		const keys: [Modifier[], string, () => boolean | void][] = [
			[[], 'ArrowUp', () => this.step('up')],
			[[], 'ArrowDown', () => this.step('down')],
			[[], 'Home', () => this.step('first')],
			[[], 'End', () => this.step('last')],
			[[], 'Enter', () => this.openSelected()],
			[[], 'ArrowLeft', () => this.setCollapsed(this.selected, true)],
			[[], 'ArrowRight', () => this.setCollapsed(this.selected, false)],
			[['Alt'], 'ArrowUp', () => void this.moveSelected('up')],
			[['Alt'], 'ArrowDown', () => void this.moveSelected('down')],
			[[], 'Tab', () => this.indentKey('indent')],
			[['Shift'], 'Tab', () => this.indentKey('outdent')],
			[['Mod'], 'z', () => void this.undo('undo')],
			[['Mod', 'Shift'], 'z', () => void this.undo('redo')],
			[['Mod', 'Shift'], 'Z', () => void this.undo('redo')],
		];
		for (const [modifiers, key, run] of keys) {
			this.scope.register(modifiers, key, (event) => {
				// パネルのボタン（取り込む・親を付ける）に移ったフォーカスでは、Enter と Tab をふだんどおりに効かせる。
				if (event.target instanceof Element && event.target.closest('button, input, textarea, select')) return true;
				// 枝を出していない（メッセージだけの）ときは、矢印などでふだんどおりスクロールできるようにする。取り消しは木によらない。
				if (this.shown.length === 0 && key.toLowerCase() !== 'z') return true;
				return run() === false;
			});
		}
	}

	getViewType(): string {
		return TREE_VIEW_TYPE;
	}

	getDisplayText(): string {
		return t.viewTitle;
	}

	getIcon(): string {
		return 'list-tree';
	}

	getState(): Record<string, unknown> {
		// 消えたノートの折りたたみは保存しない。
		const collapsed = [...this.collapsed].filter((path) => this.app.vault.getFileByPath(path) !== null);
		return { ...super.getState(), collapsed };
	}

	async setState(state: unknown, result: ViewStateResult): Promise<void> {
		if (isRecord(state) && Array.isArray(state.collapsed)) {
			const restored = new Set(state.collapsed.filter((path): path is string => typeof path === 'string'));
			// 行の並びが変わるなら、ドラッグは何も書かずにやめる（同じ状態をもう一度受けただけなら続ける）。
			if (restored.size !== this.collapsed.size || [...restored].some((path) => !this.collapsed.has(path))) this.drag.cancel();
			this.collapsed.clear();
			for (const path of restored) this.collapsed.add(path);
			for (const [path, item] of this.rows) this.showCollapsed(path, item);
		}
		await super.setState(state, result);
	}

	/** 動かす枝：パネルで選んでいて、今も行が見えている（折りたたまれた中にない）枝。 */
	private selectedBranch(): string | null {
		const path = this.selected;
		return this.movable && path !== null && visibleRows(this.shown, this.collapsed).includes(path) ? path : null;
	}

	/** コマンドを出すか。パネルが組んだ木で決める（コマンドの一覧を開くたびに Vault を読み直さない）。 */
	canMoveSelected(kind: MoveKind): boolean {
		const path = this.selectedBranch();
		if (path === null) return false;
		// 外の変更で組み直しを待っている間も、コマンドを落とさない（組み直しは refresh に任せ、this.forest は変えない）。
		return this.forest ? planMove(this.forest, path, kind) !== null : this.mover.canMove(path, kind);
	}

	async onOpen(): Promise<void> {
		const { workspace, metadataCache, vault } = this.app;
		this.contentEl.addClass('issue-tree-view');
		this.register(this.mover.onWritesExpire(() => this.rebuild()));
		this.register(() => this.drag.dispose());
		this.registerDomEvent(this.contentEl, 'click', (event) => this.onClick(event, Keymap.isModEvent(event)));
		this.registerDomEvent(this.contentEl, 'pointerdown', (event) => {
			const grip = event.target instanceof Element ? event.target.closest<HTMLElement>('.issue-tree-grip') : null;
			const path = grip?.closest<HTMLElement>('[data-path]')?.dataset.path;
			if (grip && path !== undefined) this.drag.begin(event, grip, path);
		});
		this.registerDomEvent(this.contentEl, 'auxclick', (event) => {
			if (event.button === 1) this.onClick(event, 'tab');
		});

		// file-open は埋め込みのノートでも来るので、開いているノートは workspace に聞く。
		this.registerEvent(workspace.on('file-open', (file) => {
			const opened = workspace.getActiveFile() ?? file;
			// 同じノートでまた来たとき（埋め込みなど）は、キーで選んだ枝をそのままにする。
			if (opened?.path !== this.file?.path) this.revealing = opened?.path ?? null;
			this.file = opened;
			this.refresh();
		}));
		this.registerEvent(metadataCache.on('changed', (file, _data, cache) => {
			if (treeSignature(cache) !== (this.signatures.get(file.path) ?? null)) this.rebuild();
			// 当たりのキーだけが変わったときは、木を組み直さずにその 1 枚の行だけ描き直す。
			this.hitRows.get(file.path)?.(today());
		}));
		// 名前が増える・減ると、ほかのノートの parent の解け方とあいまいさが変わるので、種類によらず組み直す。
		this.registerEvent(vault.on('rename', (file, oldPath) => {
			this.followRename(oldPath, file.path);
			this.rebuildFor(file);
		}));
		this.registerEvent(vault.on('delete', (file) => this.rebuildFor(file)));

		this.file = workspace.getActiveFile();
		this.revealing = this.file?.path ?? null;
		this.rebuild();
		// 判定日が来た印は日付で変わるので、パネルを開いたまま日付が変わったら、印の変わる行だけ描き直す。
		this.registerInterval(window.setInterval(() => {
			if (today() === this.day) return;
			this.day = today();
			for (const update of this.hitRows.values()) update(this.day);
		}, 60_000));
		// 起動時にパネルが復元されると、ノートより先に開くことがある。create は Vault を読み込む間
		// 既にあるファイルごとにも来るので、レイアウトが整ってから受ける。
		const wasReady = workspace.layoutReady;
		workspace.onLayoutReady(() => {
			if (this.leaf.view !== this) return;
			this.registerEvent(vault.on('create', (file) => this.rebuildFor(file)));
			if (wasReady) return;
			this.file ??= workspace.getActiveFile();
			if (this.selected === null) this.revealing = this.file?.path ?? null;
			this.rebuild();
		});
	}

	async onClose(): Promise<void> {
		this.refreshSoon.cancel();
	}

	/** 添付のファイルは木のリンクの解け方を変えないので、組み直さない。フォルダは中のノートごと動くので組み直す。 */
	private rebuildFor(file: TAbstractFile): void {
		if (file instanceof TFile && file.extension !== 'md') return;
		this.rebuild();
	}

	private rebuild(): void {
		this.forest = null;
		this.refreshSoon();
	}

	private refresh(): void {
		// フォルダごと消したときは、中のノートごとの delete が来ないことがある。
		if (this.file && !this.app.vault.getFileByPath(this.file.path)) this.file = null;
		if (!this.forest) {
			({ forest: this.forest, signatures: this.signatures } = this.mover.readForest());
			this.indexes = readLongformIndexes(this.app);
		}
		this.drawnForest = this.forest;
		const state = this.stateFor(this.forest);
		// 同じ中身なら描き直さない（スクロールの位置を保つ）。
		const key = JSON.stringify(state);
		if (key !== this.renderedKey) {
			this.renderedKey = key;
			this.render(state);
		}
		if (this.revealing !== null) {
			this.reveal(this.revealing);
			this.revealing = null;
		}
	}

	private stateFor(forest: ParentLinkForest): PanelState {
		if (!this.file) return { kind: 'no-file' };
		const place = forest.place(this.file.path);
		if (!place) return { kind: 'no-tree', importable: longformIndexFor(this.indexes, this.file.path) !== null };
		switch (place.kind) {
			case 'root': return { kind: 'tree', tree: place.tree, trail: [] };
			case 'branch': return { kind: 'tree', tree: place.tree, trail: place.trail };
			case 'orphan': return {
				kind: 'orphan',
				reason: place.reason,
				node: place.node,
				importable: longformIndexFor(this.indexes, this.file.path) !== null,
			};
		}
	}

	private render(state: PanelState): void {
		const root = this.contentEl;
		// 木が組み直されて行が変わったら、ドラッグは何も書かずにやめる。
		this.drag.cancel();
		root.empty();
		this.hitRows.clear();
		this.rows.clear();
		this.shown = [];
		this.movable = state.kind === 'tree';
		this.rootPath = state.kind === 'tree' ? state.tree.rootPath : null;
		switch (state.kind) {
			case 'no-file':
				root.createDiv({ cls: 'issue-tree-message', text: t.noFile });
				return;
			case 'no-tree':
				root.createDiv({ cls: 'issue-tree-message', text: t.noTree });
				if (state.importable) this.renderImportHint(root.createDiv({ cls: 'issue-tree-orphan' }));
				return;
			case 'orphan':
				this.renderOrphan(state.reason, state.node, state.importable);
				return;
			case 'tree':
				this.renderTree(state.tree, state.trail);
		}
	}

	private renderTree(tree: IssueTree, trail: IssueTreeNode[]): void {
		const crumbs = this.contentEl.createDiv({ cls: 'issue-tree-breadcrumb' });
		let last = linkTo(crumbs.createSpan({ cls: 'issue-tree-crumb', text: tree.title }), tree.title, tree.rootPath);
		// 根の直下に足す入口。根は枝の行に出ないので、根の名前のすぐ後ろに置く（枝がまだ無い木でも押せる）。
		addChildButton(crumbs, tree.title, tree.rootPath);
		for (const node of trail) {
			crumbs.createSpan({ cls: 'issue-tree-crumb-separator', text: '›' });
			last = linkTo(crumbs.createSpan({ cls: 'issue-tree-crumb', text: node.name }), node.name, node.path);
		}
		last.addClass('is-current');
		this.renderBranches(tree.roots, trail[trail.length - 1], true);
	}

	private renderOrphan(reason: OrphanReason, node: IssueTreeNode, importable: boolean): void {
		const box = this.contentEl.createDiv({ cls: 'issue-tree-orphan' });
		box.createDiv({ cls: 'issue-tree-orphan-title', text: t.orphanTitle });
		box.createDiv({ cls: 'issue-tree-orphan-reason', text: orphanReasonText(reason) });
		if (canAttachParent({ kind: 'orphan', reason, node })) box.createEl('button', { cls: 'issue-tree-attach-button', text: t.attachParent });
		if (importable) this.renderImportHint(box);
		// 親の無い枝は木に入っていないので、子を足す「＋」を出さない。
		this.renderBranches([node], node, false);
	}

	private renderImportHint(parent: HTMLElement): void {
		const hint = parent.createDiv({ cls: 'issue-tree-orphan-import' });
		hint.createSpan({ text: t.orphanImportHint });
		hint.createEl('button', { cls: 'issue-tree-import-button', text: t.importLongformTree });
	}

	private renderBranches(nodes: IssueTreeNode[], active: IssueTreeNode | undefined, addable: boolean): void {
		const list = this.contentEl.createDiv({ cls: 'issue-tree-branches' });
		const day = this.day = today();
		this.shown = nodes;
		const renderNodes = (parent: HTMLElement, level: IssueTreeNode[], prefix: string) => {
			level.forEach((node, i) => {
				const number = `${prefix}${i + 1}`;
				const item = parent.createDiv({ cls: 'tree-item issue-tree-branch' });
				const self = linkTo(
					item.createDiv({ cls: 'tree-item-self is-clickable issue-tree-branch-self' }),
					node.name,
					node.path,
				);
				self.toggleClass('is-active', node.path === active?.path);
				self.toggleClass('issue-tree-selected', node.path === this.selected);
				this.rows.set(node.path, item);
				// 動かせる木の枝だけ、行の左に取っ手を置く。タッチ（モバイル）では出さない。
				if (addable && !Platform.isMobile) {
					setIcon(self.createSpan({ cls: 'issue-tree-grip', attr: { 'aria-label': t.dragToMove } }), 'grip-vertical');
				}
				const toggle = self.createSpan({ cls: 'issue-tree-collapse' });
				if (node.children.length > 0) {
					toggle.addClass('clickable-icon');
					toggle.dataset.collapse = node.path;
					setIcon(toggle, 'right-triangle');
					item.addClass('mod-collapsible');
					this.showCollapsed(node.path, item);
				}
				self.createSpan({ cls: 'issue-tree-number', text: number });
				this.trackHitRow(self.createDiv({ cls: 'tree-item-inner issue-tree-body' }), node, day);
				if (node.ambiguousParent) {
					// 押すと「親を付ける」（今解けている親が選ばれた状態で開く）。親があいまいな枝は、木に載っていても
					// 親の無い枝の下にあっても、親を付けられる（canAttachParent）。
					self.createSpan({
						cls: 'issue-tree-ambiguous issue-tree-attach-mark',
						text: t.ambiguousParent,
						attr: { title: `${t.ambiguousParentHint} ${t.ambiguousParentAction}` },
					});
				}
				if (addable) addChildButton(self, node.name, node.path);
				if (node.children.length > 0) {
					renderNodes(item.createDiv({ cls: 'tree-item-children' }), node.children, `${number}.`);
				}
			});
		};
		renderNodes(list, nodes, '');
		list.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
	}

	/** 枝の名前と当たりの部分を描き、当たりのキーが変わったときに描き直せるようにする。 */
	private trackHitRow(body: HTMLElement, node: IssueTreeNode, day: string): void {
		let shown = '';
		const update = (date: string) => {
			const keys = readHitKeys(this.app.metadataCache.getCache(node.path)?.frontmatter, date);
			const key = JSON.stringify(keys);
			if (key === shown) return;
			shown = key;
			body.empty();
			renderBranchBody(body, node.name, keys);
		};
		update(day);
		this.hitRows.set(node.path, update);
	}

	/** ↑↓・Home・End。折りたたんだ枝の子孫は飛ばす。 */
	private step(direction: 'up' | 'down' | 'first' | 'last'): void {
		this.select(nextRow(visibleRows(this.shown, this.collapsed), this.selected, direction));
	}

	private select(path: string | null): void {
		if (this.selected !== null) this.rows.get(this.selected)?.querySelector('.issue-tree-branch-self')?.removeClass('issue-tree-selected');
		this.selected = path;
		const self = path === null ? null : this.rows.get(path)?.querySelector('.issue-tree-branch-self');
		self?.addClass('issue-tree-selected');
		self?.scrollIntoView({ block: 'nearest' });
	}

	private openSelected(): void {
		if (this.selected === null || !this.rows.has(this.selected)) return;
		const file = this.app.vault.getFileByPath(this.selected);
		if (!file) {
			new Notice(t.missingNote(this.rows.get(this.selected)?.querySelector<HTMLElement>('[data-name]')?.dataset.name ?? this.selected));
			return;
		}
		void this.app.workspace.getLeaf(false).openFile(file);
	}

	/**
	 * ←→ と三角。子の無い枝では何もしない。選んでいた枝が隠れたら、折りたたんだ枝を選ぶ。
	 * 行の並びが変わるので、ドラッグ中ならやめる（ドラッグが自分で開くときは applyCollapsed）。
	 */
	private setCollapsed(path: string | null, collapse: boolean): void {
		if (this.applyCollapsed(path, collapse)) this.drag.cancel();
	}

	/** 折りたたむ・広げる。変えたら true。 */
	private applyCollapsed(path: string | null, collapse: boolean): boolean {
		const item = path === null ? undefined : this.rows.get(path);
		if (path === null || !item?.hasClass('mod-collapsible') || this.collapsed.has(path) === collapse) return false;
		if (collapse) this.collapsed.add(path);
		else this.collapsed.delete(path);
		this.showCollapsed(path, item);
		if (this.selected !== null && !visibleRows(this.shown, this.collapsed).includes(this.selected)) this.select(path);
		this.app.workspace.requestSaveLayout();
		return true;
	}

	private showCollapsed(path: string, item: HTMLElement): void {
		if (!item.hasClass('mod-collapsible')) return;
		const collapsed = this.collapsed.has(path);
		item.toggleClass('is-collapsed', collapsed);
		const toggle = item.querySelector<HTMLElement>(':scope > .issue-tree-branch-self > .issue-tree-collapse');
		toggle?.toggleClass('is-collapsed', collapsed);
		toggle?.setAttribute('aria-label', collapsed ? t.expand : t.collapse);
	}

	/** その枝が見えるよう祖先を広げ、選ぶ。 */
	private reveal(path: string): void {
		let changed = false;
		for (const ancestor of ancestorsOf(this.shown, path)) {
			if (!this.collapsed.delete(ancestor)) continue;
			changed = true;
			const item = this.rows.get(ancestor);
			if (item) this.showCollapsed(ancestor, item);
		}
		if (changed) this.app.workspace.requestSaveLayout();
		this.select(this.rows.has(path) ? path : null);
	}

	/** 動かせる枝を選んでいないとき（親の無い枝・根を開いたまま）は Tab を受けず、ふだんどおりフォーカスを移せるようにする。 */
	private indentKey(kind: 'indent' | 'outdent'): boolean {
		if (this.selectedBranch() === null) return false;
		void this.moveSelected(kind);
		return true;
	}

	/** Alt+↑↓・Tab・Shift+Tab とコマンド。動かした枝は選んだまま、新しい位置で見せる。 */
	async moveSelected(kind: MoveKind): Promise<void> {
		const path = this.selectedBranch();
		if (path === null) return;
		// キーやコマンドで木を動かすなら、ドラッグは何も書かずにやめる（落とす先は動かす前の木で決めている）。
		this.drag.cancel();
		if (!(await this.mover.move(path, kind))) return;
		// 書いている間にキーで別の枝を選んでいたら、その選択を残す。
		this.showMoved(this.selected === path ? path : null);
	}

	/** ドラッグで落とした枝。キーボードで動かしたときと同じく、動かした枝を選んだまま見せる。 */
	private async dropBranch(path: string, target: DropTarget): Promise<void> {
		// 取っ手を押してもフォーカスは移らない（pointerdown を止める）ので、続けてキー（取り消しなど）が効くようパネルを前にする。
		this.app.workspace.setActiveLeaf(this.leaf, { focus: true });
		if (await this.mover.drop(path, target)) this.showMoved(path);
	}

	/** 取り消すのは、今出している木の中の移動だけ（見えない木のノートを書き換えない）。 */
	private async undo(direction: 'undo' | 'redo'): Promise<void> {
		this.drag.cancel();
		const path = await this.mover.undo(direction, (moved) => this.rows.has(moved));
		if (path !== null) this.showMoved(path);
	}

	/** 書いたばかりの値を重ねた木で、待たずに描き直す（cache が追いつくのを待たない）。 */
	private showMoved(path: string | null): void {
		this.revealing = path ?? this.selected;
		this.refreshSoon.cancel();
		this.forest = null;
		this.refresh();
	}

	/** 改名・移動したノートとフォルダに、折りたたみと選んでいる枝を付いていかせる。 */
	private followRename(oldPath: string, newPath: string): void {
		const renamed = (path: string) => {
			if (path === oldPath) return newPath;
			return path.startsWith(`${oldPath}/`) ? `${newPath}${path.slice(oldPath.length)}` : path;
		};
		const collapsed = [...this.collapsed].map(renamed);
		this.collapsed.clear();
		for (const path of collapsed) this.collapsed.add(path);
		if (this.selected !== null) this.selected = renamed(this.selected);
	}

	private onClick(event: MouseEvent, paneType: PaneType | boolean): void {
		const target = event.target instanceof Element ? event.target : null;
		// 中クリックや Mod クリックは、ボタンを動かさない。枝の上ならノートを開く（行と同じ）。
		const plain = paneType === false;
		// 取っ手はドラッグだけに使う（押しても開かない）。
		if (target?.closest('.issue-tree-grip')) return;
		const toggle = target?.closest<HTMLElement>('[data-collapse]');
		if (toggle) {
			const path = toggle.dataset.collapse ?? null;
			if (plain) this.setCollapsed(path, !this.collapsed.has(path ?? ''));
			return;
		}
		if (target?.closest('.issue-tree-import-button')) {
			if (plain && this.file) this.actions.importFor(this.file);
			return;
		}
		if (target?.closest('.issue-tree-attach-button')) {
			if (plain && this.file) this.actions.attachParentOf(this.file);
			return;
		}
		const { path, name } = target?.closest<HTMLElement>('[data-path]')?.dataset ?? {};
		if (path === undefined || name === undefined) return;
		const file = this.app.vault.getFileByPath(path);
		if (!file) {
			new Notice(t.missingNote(name));
			return;
		}
		if (plain && target?.closest('.issue-tree-add-child')) this.actions.addChildTo(file);
		else if (plain && target?.closest('.issue-tree-attach-mark')) this.actions.attachParentOf(file);
		else void this.app.workspace.getLeaf(paneType).openFile(file);
	}
}

/** 利用者の時間帯の今日（`YYYY-MM-DD`）。 */
function today(): string {
	return moment().locale('en').format('YYYY-MM-DD');
}

const VERDICT_TEXT: Record<Verdict, string> = {
	open: t.verdictOpen,
	testing: t.verdictTesting,
	hit: t.verdictHit,
	miss: t.verdictMiss,
	dropped: t.verdictDropped,
};

/** 1 行目に★と名前、2 行目に状態のバッジ・当たり 1 行・判定日の印。keys が null（根）なら名前だけ。 */
function renderBranchBody(body: HTMLElement, name: string, keys: HitKeys | null): void {
	const head = body.createDiv({ cls: 'issue-tree-head' });
	if (keys?.focus) head.createSpan({ cls: 'issue-tree-focus', text: '★', attr: { 'role': 'img', 'aria-label': t.focused } });
	head.createSpan({ cls: 'issue-tree-name', text: name });
	if (!keys) return;

	const line = body.createDiv({ cls: 'issue-tree-hit' });
	if (keys.verdict === null) {
		line.createSpan({
			cls: 'issue-tree-verdict',
			text: t.verdictUnreadable,
			attr: { 'data-verdict': 'unreadable', 'title': t.verdictUnreadableHint },
		});
	} else {
		line.createSpan({ cls: 'issue-tree-verdict', text: VERDICT_TEXT[keys.verdict], attr: { 'data-verdict': keys.verdict } });
	}
	if (keys.hypothesis === null) line.createSpan({ cls: 'issue-tree-hypothesis is-empty', text: t.noHypothesis });
	else line.createSpan({ cls: 'issue-tree-hypothesis', text: keys.hypothesis, attr: { title: keys.hypothesis } });
	if (keys.due && keys.checkBy.kind === 'date') {
		line.createSpan({ cls: 'issue-tree-due', text: t.due, attr: { title: t.dueHint(keys.checkBy.date) } });
	}
	if (keys.checkBy.kind === 'unreadable') {
		line.createSpan({ cls: 'issue-tree-check-by-unreadable', text: t.checkByUnreadable, attr: { title: t.checkByUnreadableHint } });
	}
}

function addChildButton(parent: HTMLElement, name: string, path: string): void {
	const button = parent.createSpan({ cls: 'clickable-icon issue-tree-add-child', attr: { 'aria-label': t.addChildTo(name) } });
	setIcon(linkTo(button, name, path), 'plus');
}

function linkTo(el: HTMLElement, name: string, path: string): HTMLElement {
	el.dataset.path = path;
	el.dataset.name = name;
	return el;
}

function orphanReasonText(reason: OrphanReason): string {
	switch (reason.kind) {
		case 'no-parent': return t.orphanNoParent;
		case 'not-a-link': return t.orphanNotALink;
		case 'unresolved': return t.orphanUnresolved(reason.link);
		case 'not-issue-tree': return t.orphanNotIssueTree(reason.name);
		case 'cycle': return t.orphanCycle;
		case 'orphan-ancestor': return t.orphanAncestor(reason.ancestor);
	}
}
