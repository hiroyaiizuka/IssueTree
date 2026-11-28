import { type App, getFrontMatterInfo, MarkdownView, Notice, type TFile } from 'obsidian';
import { buildHandoffBundle } from './core/handoff-bundle';
import type { IssueTree } from './core/issue-tree';
import { t } from './strings';

/**
 * 枝のノートを読み、束を作る。読むだけで、ファイルは書き換えない。
 * そのノートを開いている編集画面があれば、その中身を使う（保存の前に打った分も入れるため。フォーカスがサイドパネルにあっても）。
 */
export async function readHandoffBundle(app: App, file: TFile, tree: IssueTree): Promise<string | null> {
	const view = app.workspace.getLeavesOfType('markdown')
		.map((leaf) => leaf.view)
		.find((v): v is MarkdownView => v instanceof MarkdownView && v.file === file);
	const content = view ? view.editor.getValue() : await app.vault.cachedRead(file);
	return buildHandoffBundle({
		tree,
		branchPath: file.path,
		noteBody: content.slice(getFrontMatterInfo(content).contentStart),
		destination: { folder: tree.branchFolder, indexPath: tree.indexPath },
	});
}

/** コマンド hand-branch-to-ai。束をクリップボードに入れて Notice で知らせる。通信もファイルの書き込みもしない。 */
export async function handBranchToAi(app: App, file: TFile, tree: IssueTree): Promise<void> {
	const bundle = await readHandoffBundle(app, file, tree);
	if (bundle === null) {
		new Notice(t.notABranch(file.basename));
		return;
	}
	try {
		await navigator.clipboard.writeText(bundle);
	} catch (error) {
		console.error('IssueTree: could not write the bundle to the clipboard', error);
		new Notice(t.copyFailed);
		return;
	}
	new Notice(t.copiedBundle(file.basename));
}
