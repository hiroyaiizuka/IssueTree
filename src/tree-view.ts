import { ItemView, Keymap, Notice, type TFile, type WorkspaceLeaf } from 'obsidian';
import { type IssueTreeNode, trailTo } from './core/issue-tree';
import { t } from './strings';
import { locateTree, type TreeLocation } from './tree-location';

export const TREE_VIEW_TYPE = 'issue-tree-view';

/** 開いているノートの木を出すサイドパネル。読むだけで、ファイルは書き換えない。 */
export class TreeView extends ItemView {
	private file: TFile | null = null;
	private renderedKey = '';

	constructor(leaf: WorkspaceLeaf) {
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
		this.contentEl.addClass('issue-tree-view');
		this.file = this.app.workspace.getActiveFile();
		this.registerEvent(this.app.workspace.on('file-open', (file) => {
			this.file = file;
			this.refresh();
		}));
		this.registerEvent(this.app.metadataCache.on('changed', () => this.refresh()));
		this.registerEvent(this.app.metadataCache.on('resolved', () => this.refresh()));
		this.registerEvent(this.app.vault.on('create', () => this.refresh()));
		this.registerEvent(this.app.vault.on('rename', () => this.refresh()));
		this.registerEvent(this.app.vault.on('delete', (deleted) => {
			if (deleted.path === this.file?.path) this.file = null;
			this.refresh();
		}));
		this.refresh();
	}

	private refresh(): void {
		const location = locateTree(this.app, this.file);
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

		const { tree, activePath } = location;
		const trail = trailTo(tree.roots, activePath) ?? [];
		const active = trail[trail.length - 1];

		const crumbs = root.createDiv({ cls: 'issue-tree-breadcrumb' });
		this.renderLink(crumbs, tree.title, tree.indexPath);
		for (const node of trail) {
			crumbs.createSpan({ cls: 'issue-tree-crumb-separator', text: '›' });
			this.renderLink(crumbs, node.name, node.path);
		}
		if (!location.inTree) root.createDiv({ cls: 'issue-tree-message', text: t.notInTree });

		const list = root.createDiv({ cls: 'issue-tree-branches' });
		const renderNodes = (parent: HTMLElement, nodes: IssueTreeNode[], prefix: string) => {
			nodes.forEach((node, i) => {
				const number = `${prefix}${i + 1}`;
				const item = parent.createDiv({ cls: 'tree-item issue-tree-branch' });
				const self = item.createDiv({ cls: 'tree-item-self is-clickable issue-tree-branch-self' });
				self.dataset.path = node.path;
				self.toggleClass('is-active', node === active);
				self.toggleClass('is-missing', missing.has(node.path));
				self.createSpan({ cls: 'issue-tree-number', text: number });
				self.createSpan({ cls: 'tree-item-inner issue-tree-name', text: node.name });
				this.registerDomEvent(self, 'click', (event) => this.open(node.name, node.path, event));
				if (node.children.length > 0) {
					renderNodes(item.createDiv({ cls: 'tree-item-children' }), node.children, `${number}.`);
				}
			});
		};
		renderNodes(list, tree.roots, '');
		list.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
	}

	private renderLink(parent: HTMLElement, name: string, path: string): void {
		const link = parent.createSpan({ cls: 'issue-tree-crumb', text: name });
		link.dataset.path = path;
		this.registerDomEvent(link, 'click', (event) => this.open(name, path, event));
	}

	private open(name: string, path: string, event: MouseEvent): void {
		const file = this.app.vault.getFileByPath(path);
		if (!file) {
			new Notice(t.missingNote(name));
			return;
		}
		void this.app.workspace.getLeaf(Keymap.isModEvent(event)).openFile(file);
	}
}

function messageFor(kind: Exclude<TreeLocation['kind'], 'tree'>): string {
	switch (kind) {
		case 'no-file': return t.noFile;
		case 'no-tree': return t.noTree;
		case 'single-note': return t.singleNote;
	}
}
