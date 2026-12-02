import { type App, debounce, ItemView, Keymap, moment, Notice, type PaneType, setIcon, type TAbstractFile, TFile, type WorkspaceLeaf } from 'obsidian';
import { type HitKeys, readHitKeys, type Verdict } from './core/hit-keys';
import type { IssueTree, IssueTreeNode } from './core/issue-tree';
import type { LongformIndex } from './core/longform-index';
import { canAttachParent, type OrphanReason, type ParentLinkForest } from './core/parent-links';
import { t } from './strings';
import { longformIndexFor, readForest, readLongformIndexes, treeSignature } from './tree-location';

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

/** 開いているノートの木を出すサイドパネル。読むだけで、ファイルは書き換えない。 */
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

	constructor(leaf: WorkspaceLeaf, private readonly actions: TreeActions) {
		super(leaf);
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

	async onOpen(): Promise<void> {
		const { workspace, metadataCache, vault } = this.app;
		this.contentEl.addClass('issue-tree-view');
		this.registerDomEvent(this.contentEl, 'click', (event) => this.onClick(event, Keymap.isModEvent(event)));
		this.registerDomEvent(this.contentEl, 'auxclick', (event) => {
			if (event.button === 1) this.onClick(event, 'tab');
		});

		// file-open は埋め込みのノートでも来るので、開いているノートは workspace に聞く。
		this.registerEvent(workspace.on('file-open', (file) => {
			this.file = workspace.getActiveFile() ?? file;
			this.refresh();
		}));
		this.registerEvent(metadataCache.on('changed', (file, _data, cache) => {
			if (treeSignature(cache) !== (this.signatures.get(file.path) ?? null)) this.rebuild();
			// 当たりのキーだけが変わったときは、木を組み直さずにその 1 枚の行だけ描き直す。
			this.hitRows.get(file.path)?.(today());
		}));
		// 名前が増える・減ると、ほかのノートの parent の解け方とあいまいさが変わるので、種類によらず組み直す。
		this.registerEvent(vault.on('rename', (file) => this.rebuildFor(file)));
		this.registerEvent(vault.on('delete', (file) => this.rebuildFor(file)));

		this.file = workspace.getActiveFile();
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
			({ forest: this.forest, signatures: this.signatures } = readForest(this.app));
			this.indexes = readLongformIndexes(this.app);
		}
		const state = this.stateFor(this.forest);
		// 同じ中身なら描き直さない（スクロールの位置を保つ）。
		const key = JSON.stringify(state);
		if (key === this.renderedKey) return;
		this.renderedKey = key;
		this.render(state);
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
		root.empty();
		this.hitRows.clear();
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

	private onClick(event: MouseEvent, paneType: PaneType | boolean): void {
		const target = event.target instanceof Element ? event.target : null;
		// 中クリックや Mod クリックは、ボタンを動かさない。枝の上ならノートを開く（行と同じ）。
		const plain = paneType === false;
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
