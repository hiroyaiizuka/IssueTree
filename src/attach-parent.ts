import { type App, type FuzzyMatch, FuzzySuggestModal, getFrontMatterInfo, Notice, parseYaml, type TFile } from 'obsidian';
import { numericOrder } from './core/child-order';
import { isIssueTreeNote } from './core/issue-tree';
import { isRecord } from './core/longform-index';
import { type OrphanReason, type ParentChoice, parentChoices } from './core/parent-links';
import { shortestLink } from './core/vault-links';
import type { RecentChildWrites } from './child-writes';
import { t } from './strings';
import { notePlace, readForest, readParentLink, vaultNoteIndex } from './tree-location';

/** コマンド attach-parent の checkCallback。「親の無い枝」か「親があいまい」の枝を開いているときだけ出す。 */
export function attachParentCheck(app: App, writes: RecentChildWrites): (checking: boolean) => boolean {
	return (checking) => {
		const file = app.workspace.getActiveFile();
		if (!file || !needsParent(app, file)) return false;
		if (!checking) openAttachParent(app, writes, file);
		return true;
	};
}

/** パネルの「親の無い枝」の表示から打つ。 */
export function openAttachParent(app: App, writes: RecentChildWrites, file: TFile): void {
	const vault = vaultNoteIndex(app);
	const parent = readParentLink(app, file, app.metadataCache.getFileCache(file), vault);
	const current = parent.kind === 'link' ? parent.resolvedPath : null;
	const choices = parentChoices(readForest(app).forest.trees, file.path);
	// 今 Obsidian が解いている親を先頭に置き、選ばれた状態で開く。
	choices.sort((a, b) => Number(b.path === current) - Number(a.path === current));
	new AttachParentModal(app, writes, file, choices, current).open();
}

/**
 * 自分の `parent` が原因で木に着かない枝と、親があいまいな枝。祖先が親の無い枝なだけのノートは外す
 * （自分の `parent` は正しいので、書き換えると祖先から離れてしまう。直すのは祖先）。
 */
function needsParent(app: App, file: TFile): boolean {
	const place = notePlace(app, file);
	if (place?.kind === 'orphan') return canAttachOrphan(place.reason);
	return place?.kind === 'branch' && place.trail[place.trail.length - 1]?.ambiguousParent === true;
}

export function canAttachOrphan(reason: OrphanReason): boolean {
	return reason.kind !== 'orphan-ancestor';
}

/** 木のノートを選ぶ画面。選んだときだけ、開いているノート 1 枚の `parent` と `order` を書く。 */
class AttachParentModal extends FuzzySuggestModal<ParentChoice> {
	constructor(
		app: App,
		private readonly writes: RecentChildWrites,
		private readonly file: TFile,
		private readonly choices: ParentChoice[],
		private readonly current: string | null,
	) {
		super(app);
		this.modalEl.addClass('issue-tree-attach');
		this.setPlaceholder(t.attachPlaceholder(file.basename));
		this.emptyStateText = t.attachNoChoices;
	}

	getItems(): ParentChoice[] {
		return this.choices;
	}

	getItemText(choice: ParentChoice): string {
		return choice.trail.join(' › ');
	}

	renderSuggestion(match: FuzzyMatch<ParentChoice>, el: HTMLElement): void {
		super.renderSuggestion(match, el);
		if (match.item.path === this.current) {
			el.createSpan({ cls: 'issue-tree-attach-current', text: t.attachCurrentParent });
		}
		// 同じ名前の根や枝を見分けられるよう、パスを添える。
		el.createDiv({ cls: 'issue-tree-attach-path', text: match.item.path });
	}

	onChooseItem(choice: ParentChoice): void {
		void attach(this.app, this.writes, this.file, choice.path);
	}
}

/**
 * 選んだ親の子の末尾に入れる。書くのはそのノートの `parent` と `order` だけ（`order` を書かない規則なら消す）。
 * 今の親を選び直したとき（親があいまいなリンクをパス付きに直すだけ）は、並びを変えないよう `order` に触らない。
 */
async function attach(app: App, writes: RecentChildWrites, file: TFile, parentPath: string): Promise<void> {
	// 画面を開いた後に木が変わっていてもよいよう、選んだ時点の木で確かめ直す（自分や子孫を親にしない）。
	const { forest } = readForest(app);
	const parent = app.vault.getFileByPath(parentPath);
	if (!parent || !parentChoices(forest.trees, file.path).some((choice) => choice.path === parentPath)) {
		new Notice(t.attachChanged);
		return;
	}
	const vault = vaultNoteIndex(app);
	const current = readParentLink(app, file, app.metadataCache.getFileCache(file), vault);
	const sameParent = current.kind === 'link' && current.resolvedPath === parentPath;
	const link = shortestLink(parentPath, file.path, vault);
	const appended = sameParent ? null : writes.appendOrder(app, forest, parentPath, file.path);
	const before = writes.cachedPlace(app, file.path);
	let order: number | null = null;
	let written = false;
	try {
		// cache は遅れるので、書く直前の中身で木のノートかを確かめ直す。processFrontMatter は何も変えなくても
		// ファイルを書き直すので、書かないノートは先に読んで外す。
		const onDisk: unknown = parseYaml(getFrontMatterInfo(await app.vault.read(file)).frontmatter);
		if (!isRecord(onDisk) || !canAttach(onDisk)) throw new Error('not an issue-tree branch any more');
		await app.fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
			if (!canAttach(frontmatter)) return;
			frontmatter.parent = link;
			if (sameParent) {
				order = numericOrder(frontmatter.order);
			} else {
				order = appended;
				if (appended === null) delete frontmatter.order;
				else frontmatter.order = appended;
			}
			written = true;
		});
	} catch (error) {
		console.error(`IssueTree: could not attach ${file.path}`, error);
		written = false;
	}
	if (!written) {
		new Notice(t.attachFailed(file.basename));
		return;
	}
	writes.record(file.path, { parentPath, order }, before);
	new Notice(t.attached(file.basename, parent.basename));
}

function canAttach(frontmatter: Record<string, unknown>): boolean {
	return isIssueTreeNote(frontmatter) && frontmatter.root !== true;
}
