import { Plugin } from 'obsidian';
import { handBranchCheck } from './hand-branch';
import { importLongformCheck, openImportFor } from './import-longform';
import { t } from './strings';
import { revealTreeView, TREE_VIEW_TYPE, TreeView } from './tree-view';

// main.ts は登録とライフサイクルだけ。機能は src/ の下のモジュールに置く。
export default class IssueTreePlugin extends Plugin {
	async onload() {
		this.registerView(TREE_VIEW_TYPE, (leaf) => new TreeView(leaf, (file) => openImportFor(this.app, file)));

		this.addCommand({
			id: 'open-tree',
			name: t.openTree,
			callback: () => void revealTreeView(this.app),
		});

		this.addCommand({
			id: 'hand-branch-to-ai',
			name: t.handBranchToAi,
			checkCallback: handBranchCheck(this.app),
		});

		this.addCommand({
			id: 'import-longform-tree',
			name: t.importLongformTree,
			checkCallback: importLongformCheck(this.app),
		});
	}
}
