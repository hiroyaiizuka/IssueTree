import { Plugin } from 'obsidian';
import { handBranchToAi } from './hand-branch';
import { t } from './strings';
import { treeListingBranch } from './tree-location';
import { revealTreeView, TREE_VIEW_TYPE, TreeView } from './tree-view';

// main.ts は登録とライフサイクルだけ。機能は src/ の下のモジュールに置く。
export default class IssueTreePlugin extends Plugin {
	async onload() {
		this.registerView(TREE_VIEW_TYPE, (leaf) => new TreeView(leaf));

		this.addCommand({
			id: 'open-tree',
			name: t.openTree,
			callback: () => void revealTreeView(this.app),
		});

		this.addCommand({
			id: 'hand-branch-to-ai',
			name: t.handBranchToAi,
			checkCallback: (checking) => {
				const file = this.app.workspace.getActiveFile();
				const tree = file && treeListingBranch(this.app, file);
				if (!file || !tree) return false;
				if (!checking) void handBranchToAi(this.app, file, tree);
				return true;
			},
		});
	}
}
