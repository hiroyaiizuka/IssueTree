import { type App, ItemView, Keymap, Notice, type PaneType, type TFile, TFolder } from 'obsidian';
import type { IssueTreeNode } from './core/issue-tree';
import type { TreeLocation } from './core/locate-tree';
import { t } from './strings';
import { updateIndexPaths } from './core/longform-index';
import { findIndexPaths, locateOpenNote } from './tree-location';

export const TREE_VIEW_TYPE = 'issue-tree-view';

/** 木のパネルを右のサイドバーに開く（既にあればそれを前に出す）。 */
export async function revealTreeView(app: App): Promise<void> {
	await app.workspace.ensureSideLeaf(TREE_VIEW_TYPE, 'right', { active: true, reveal: true });
}

/** 開いているノートの木を出すサイドパネル。読むだけで、ファイルは書き換えない。 */
export class TreeView extends ItemView {
	private file: TFile | null = null;
	private indexPaths = new Set<string>();
	private renderedKey = '';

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
		this.registerDomEvent(this.contentEl, 'click', (event) => this.onLinkClick(event, Keymap.isModEvent(event)));
		this.registerDomEvent(this.contentEl, 'auxclick', (event) => {
			if (event.button === 1) this.onLinkClick(event, 'tab');
		});

		// file-open は埋め込みのノートでも来るので、開いているノートは workspace に聞く。
		this.registerEvent(workspace.on('file-open', (file) => {
			this.file = workspace.getActiveFile() ?? file;
			this.refresh();
		}));
		this.registerEvent(metadataCache.on('changed', (file, _data, cache) => {
			const touchedIndex = updateIndexPaths(this.indexPaths, file.path, cache.frontmatter);
			if (touchedIndex || file === this.file) this.refresh();
		}));
		// フォルダごとの改名・削除だけ全体を読み直す。ファイル 1 つなら一覧を差し替えるだけにする
		// （起動時や同期では create が大量に来るため）。
		const rescan = () => {
			if (this.file && !vault.getFileByPath(this.file.path)) this.file = null;
			this.indexPaths = findIndexPaths(this.app);
			this.refresh();
		};
		this.registerEvent(vault.on('rename', (file, oldPath) => {
			if (file instanceof TFolder) return rescan();
			if (this.indexPaths.delete(oldPath)) this.indexPaths.add(file.path);
			this.refresh();
		}));
		this.registerEvent(vault.on('delete', (file) => {
			if (file instanceof TFolder) return rescan();
			this.indexPaths.delete(file.path);
			if (file === this.file) this.file = null;
			this.refresh();
		}));

		this.file = workspace.getActiveFile();
		rescan();
		// 起動時にパネルが復元されると、ノートより先に開くことがある。create は Vault を読み込む間
		// 既にあるファイルごとにも来るので、レイアウトが整ってから受ける。
		const wasReady = workspace.layoutReady;
		workspace.onLayoutReady(() => {
			if (this.leaf.view !== this) return;
			this.registerEvent(vault.on('create', () => this.refresh()));
			if (wasReady) return;
			this.file ??= workspace.getActiveFile();
			rescan();
		});
	}

	private refresh(): void {
		const location = locateOpenNote(this.app, this.file, this.indexPaths);
		const missing = location.kind === 'tree' ? this.missingPaths(location.tree.roots) : [];
		// 同じ中身なら描き直さない（スクロールの位置を保つ）。
		const key = JSON.stringify([location, missing]);
		if (key === this.renderedKey) return;
		this.renderedKey = key;
		this.render(location, new Set(missing));
	}

	private missingPaths(nodes: IssueTreeNode[]): string[] {
		return nodes.flatMap((node) => [
			...(this.app.vault.getFileByPath(node.path) ? [] : [node.path]),
			...this.missingPaths(node.children),
		]);
	}

	private render(location: TreeLocation, missing: Set<string>): void {
		const root = this.contentEl;
		root.empty();
		if (location.kind !== 'tree') {
			root.createDiv({ cls: 'issue-tree-message', text: messageFor(location.kind) });
			return;
		}

		const { tree, trail } = location;
		const active = trail[trail.length - 1];

		const crumbs = root.createDiv({ cls: 'issue-tree-breadcrumb' });
		linkTo(crumbs.createSpan({ cls: 'issue-tree-crumb', text: tree.title }), tree.title, tree.indexPath);
		for (const node of trail) {
			crumbs.createSpan({ cls: 'issue-tree-crumb-separator', text: '›' });
			linkTo(crumbs.createSpan({ cls: 'issue-tree-crumb', text: node.name }), node.name, node.path);
		}
		if (!location.inTree) root.createDiv({ cls: 'issue-tree-message', text: t.notInTree });

		const list = root.createDiv({ cls: 'issue-tree-branches' });
		const renderNodes = (parent: HTMLElement, nodes: IssueTreeNode[], prefix: string) => {
			nodes.forEach((node, i) => {
				const number = `${prefix}${i + 1}`;
				const item = parent.createDiv({ cls: 'tree-item issue-tree-branch' });
				const self = linkTo(
					item.createDiv({ cls: 'tree-item-self is-clickable issue-tree-branch-self' }),
					node.name,
					node.path,
				);
				self.toggleClass('is-active', node === active);
				self.toggleClass('is-missing', missing.has(node.path));
				self.createSpan({ cls: 'issue-tree-number', text: number });
				self.createSpan({ cls: 'tree-item-inner issue-tree-name', text: node.name });
				if (node.children.length > 0) {
					renderNodes(item.createDiv({ cls: 'tree-item-children' }), node.children, `${number}.`);
				}
			});
		};
		renderNodes(list, tree.roots, '');
		list.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
	}

	private onLinkClick(event: MouseEvent, paneType: PaneType | boolean): void {
		const link = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('[data-path]') : null;
		const { path, name } = link?.dataset ?? {};
		if (path === undefined || name === undefined) return;
		const file = this.app.vault.getFileByPath(path);
		if (!file) {
			new Notice(t.missingNote(name));
			return;
		}
		void this.app.workspace.getLeaf(paneType).openFile(file);
	}
}

function linkTo(el: HTMLElement, name: string, path: string): HTMLElement {
	el.dataset.path = path;
	el.dataset.name = name;
	return el;
}

function messageFor(kind: Exclude<TreeLocation['kind'], 'tree'>): string {
	switch (kind) {
		case 'no-file': return t.noFile;
		case 'no-tree': return t.noTree;
		case 'single-note': return t.singleNote;
	}
}
