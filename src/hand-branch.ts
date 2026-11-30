import { type App, getFrontMatterInfo, MarkdownView, Notice, type TFile } from 'obsidian';
import { buildHandoffBundle } from './core/handoff-bundle';
import type { IssueTree } from './core/issue-tree';
import { parentFolder } from './core/vault-links';
import { t } from './strings';
import { treeListingBranch } from './tree-location';

/** コマンド hand-branch-to-ai の checkCallback。開いているノートが木の枝のときだけ出す。 */
export function handBranchCheck(app: App): (checking: boolean) => boolean {
	return (checking) => {
		const file = app.workspace.getActiveFile();
		const tree = file && treeListingBranch(app, file);
		if (!file || !tree) return false;
		if (!checking) void handBranchToAi(app, file, tree);
		return true;
	};
}

/**
 * 枝のノートを読み、束を作る。読むだけで、ファイルは書き換えない。
 * そのノートを開いている編集画面（ホバーのポップアップを含む）があれば、その中身を使う
 * （保存の前に打った分も入れるため。フォーカスがサイドパネルにあっても）。
 */
export async function readHandoffBundle(app: App, file: TFile, tree: IssueTree): Promise<string | null> {
	const content = openEditorText(app, file) ?? await app.vault.cachedRead(file);
	return buildHandoffBundle({
		tree,
		branchPath: file.path,
		noteBody: content.slice(getFrontMatterInfo(content).contentStart),
		destination: { folder: parentFolder(file.path) },
	});
}

function openEditorText(app: App, file: TFile): string | null {
	const active = app.workspace.activeEditor;
	if (active?.file === file && active.editor) return active.editor.getValue();
	const view = app.workspace.getLeavesOfType('markdown')
		.map((leaf) => leaf.view)
		.find((v): v is MarkdownView => v instanceof MarkdownView && v.file === file);
	return view ? view.editor.getValue() : null;
}

/** 束をクリップボードに入れて Notice で知らせる。通信もファイルの書き込みもしない。 */
async function handBranchToAi(app: App, file: TFile, tree: IssueTree): Promise<void> {
	try {
		const bundle = await readHandoffBundle(app, file, tree);
		if (bundle === null) {
			new Notice(t.notABranch(file.basename));
			return;
		}
		await navigator.clipboard.writeText(bundle);
	} catch (error) {
		console.error('IssueTree: could not copy the bundle', error);
		new Notice(t.copyFailed);
		return;
	}
	new Notice(t.copiedBundle(file.basename));
}
