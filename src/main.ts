import { Plugin } from 'obsidian';
import { t } from './strings';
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
	}
}
