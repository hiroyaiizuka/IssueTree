import { Plugin } from 'obsidian';
import { addChildCheck, openAddChild } from './add-child';
import { attachParentCheck, openAttachParent } from './attach-parent';
import { RecentChildWrites } from './child-writes';
import { handBranchCheck } from './hand-branch';
import { importLongformCheck, openImportFor } from './import-longform';
import { BranchMover, moveBranchCheck, startTestingCheck, toggleFocusCheck } from './move-branch';
import { t } from './strings';
import { revealTreeView, TREE_VIEW_TYPE, TreeView } from './tree-view';

// main.ts は登録とライフサイクルだけ。機能は src/ の下のモジュールに置く。
export default class IssueTreePlugin extends Plugin {
	async onload() {
		const writes = new RecentChildWrites();
		this.register(() => writes.dispose());
		this.registerEvent(this.app.metadataCache.on('changed', (file) => writes.settle(this.app, file.path)));
		const mover = new BranchMover(this.app, writes);

		this.registerView(TREE_VIEW_TYPE, (leaf) => new TreeView(leaf, {
			importFor: (file) => openImportFor(this.app, file),
			addChildTo: (file) => openAddChild(this.app, writes, file),
			attachParentOf: (file) => openAttachParent(this.app, writes, file),
		}, mover));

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

		// パネルの中では Space や行の☆でも付け外しする。既定のホットキーは付けない。
		this.addCommand({
			id: 'toggle-focus',
			name: t.toggleFocus,
			checkCallback: toggleFocusCheck(this.app, mover),
		});

		// パネルの中では T や行の右クリックでも打つ。既定のホットキーは付けない。
		this.addCommand({
			id: 'start-testing',
			name: t.startTesting,
			checkCallback: startTestingCheck(this.app, mover),
		});

		// パネルの中では Alt+↑↓・Tab・Shift+Tab で動かす。コマンドは、好きなホットキーを付けるため（既定のホットキーは付けない）。
		const moves = [
			['move-branch-up', t.moveBranchUp, 'up'],
			['move-branch-down', t.moveBranchDown, 'down'],
			['indent-branch', t.indentBranch, 'indent'],
			['outdent-branch', t.outdentBranch, 'outdent'],
		] as const;
		for (const [id, name, kind] of moves) {
			this.addCommand({ id, name, checkCallback: moveBranchCheck(this.app, mover, kind) });
		}
	}
}
