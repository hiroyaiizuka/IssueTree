import { type App, getFrontMatterInfo, Notice, type TFile } from 'obsidian';
import { buildHandoffBundle } from './core/handoff-bundle';
import type { IssueTree } from './core/issue-tree';
import { t } from './strings';
import { findIndexPaths, locateOpenNote } from './tree-location';

/** 開いているノートが木に載っている枝なら、その木を返す。索引そのものや木の外のノートでは null。 */
export function branchTreeOf(app: App, file: TFile | null): IssueTree | null {
	if (!file) return null;
	const location = locateOpenNote(app, file, findIndexPaths(app));
	return location.kind === 'tree' && location.trail.length > 0 ? location.tree : null;
}

/** 枝のノートを読み、束を作る。読むだけで、ファイルは書き換えない。 */
export async function readHandoffBundle(app: App, file: TFile, tree: IssueTree): Promise<string | null> {
	const content = await app.vault.cachedRead(file);
	const noteBody = content.slice(getFrontMatterInfo(content).contentStart);
	return buildHandoffBundle({ tree, branchPath: file.path, noteBody });
}

/** コマンド hand-branch-to-ai。束をクリップボードに入れて Notice で知らせる。通信もファイルの書き込みもしない。 */
export async function handBranchToAi(app: App, file: TFile, tree: IssueTree): Promise<void> {
	const bundle = await readHandoffBundle(app, file, tree);
	if (bundle === null) return;
	try {
		await navigator.clipboard.writeText(bundle);
	} catch (error) {
		console.error('IssueTree: could not write the bundle to the clipboard', error);
		new Notice(t.copyFailed);
		return;
	}
	new Notice(t.copiedBundle(file.basename));
}
