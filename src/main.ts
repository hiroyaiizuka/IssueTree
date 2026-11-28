import { Plugin } from 'obsidian';
import { t } from './strings';
import { TREE_VIEW_TYPE, TreeView } from './tree-view';

// main.ts は登録とライフサイクルだけ。機能は src/ の下のモジュールに置く。
export default class IssueTreePlugin extends Plugin {
	async onload() {
		this.registerView(TREE_VIEW_TYPE, (leaf) => new TreeView(leaf));

		this.addCommand({
			id: 'open-tree',
			name: t.openTree,
			callback: () => void this.openTree(),
		});
	}

	private async openTree(): Promise<void> {
		const { workspace } = this.app;
		const leaf = workspace.getLeavesOfType(TREE_VIEW_TYPE)[0] ?? workspace.getRightLeaf(false);
		if (!leaf) return;
		await leaf.setViewState({ type: TREE_VIEW_TYPE, active: true });
		await workspace.revealLeaf(leaf);
	}
}
