import { getLanguage } from 'obsidian';

const en = {
	openTree: 'Open tree',
	viewTitle: 'Issue tree',
	noFile: 'Open a note to see the tree it belongs to.',
	noTree: 'This note is not in an issue tree. A tree is an index note whose frontmatter has longform.format: scenes.',
	singleNote: 'This index is a single-note project (longform.format: single), so it is not shown as a tree.',
	notInTree: 'The open note is in this tree\'s folder but not in the tree.',
	missingNote: (name: string) => `There is no note named "${name}".`,
	handBranchToAi: 'Hand this branch to AI',
	copiedBundle: (name: string) => `Copied the bundle for "${name}" to the clipboard. Paste it into your AI agent.`,
	copyFailed: 'Could not copy the bundle to the clipboard. Click in the note and try again.',
	notABranch: (name: string) => `"${name}" is no longer a branch of the tree, so nothing was copied.`,
};

const ja: typeof en = {
	openTree: '木を開く',
	viewTitle: 'イシューツリー',
	noFile: 'ノートを開くと、そのノートの木が出ます。',
	noTree: 'このノートはどの木にも入っていません。木は、frontmatter に longform.format: scenes を持つ索引のノートです。',
	singleNote: 'この索引は 1 枚のノートのプロジェクト（longform.format: single）なので、木として出しません。',
	notInTree: '開いているノートは、この木のフォルダにありますが、木には入っていません。',
	missingNote: (name: string) => `「${name}」というノートはありません。`,
	handBranchToAi: 'この枝を AI に渡す',
	copiedBundle: (name: string) => `「${name}」の束をクリップボードにコピーしました。AI のエージェントに貼ってください。`,
	copyFailed: '束をクリップボードにコピーできませんでした。ノートをクリックしてから、もう一度打ってください。',
	notABranch: (name: string) => `「${name}」はもう木の枝ではないので、何もコピーしませんでした。`,
};

export const t = getLanguage().startsWith('ja') ? ja : en;
