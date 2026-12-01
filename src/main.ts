import { Plugin } from 'obsidian';
import { addChildCheck, openAddChild } from './add-child';
import { attachParentCheck, openAttachParent } from './attach-parent';
import { RecentChildWrites } from './child-writes';
import { handBranchCheck } from './hand-branch';
import { importLongformCheck, openImportFor } from './import-longform';
import { t } from './strings';
import { revealTreeView, TREE_VIEW_TYPE, TreeView } from './tree-view';

// main.ts は登録とライフサイクルだけ。機能は src/ の下のモジュールに置く。
export default class IssueTreePlugin extends Plugin {
	async onload() {
		const writes = new RecentChildWrites();
		this.registerEvent(this.app.metadataCache.on('changed', (file) => writes.settle(this.app, file.path)));

		this.registerView(TREE_VIEW_TYPE, (leaf) => new TreeView(leaf, {
			importFor: (file) => openImportFor(this.app, file),
			addChildTo: (file) => openAddChild(this.app, writes, file),
			attachParentOf: (file) => openAttachParent(this.app, writes, file),
		}));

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

		this.addCommand({
			id: 'add-child-question',
			name: t.addChildQuestion,
			checkCallback: addChildCheck(this.app, writes),
		});

		this.addCommand({
			id: 'attach-parent',
			name: t.attachParent,
			checkCallback: attachParentCheck(this.app, writes),
		});
	}
}
