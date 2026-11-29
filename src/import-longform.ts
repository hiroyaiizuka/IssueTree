import { type App, getFrontMatterInfo, Modal, moment, Notice, normalizePath, parseYaml, Setting, type TFile } from 'obsidian';
import { isIssueTreeNote } from './core/issue-tree';
import { isRecord, type LongformIndex, scenePath } from './core/longform-index';
import {
	chooseRoot,
	newRoot,
	type ImportInput,
	type ImportPlan,
	type NoteWrite,
	planImport,
	type RootChoice,
	type SceneNote,
	type SkipReason,
} from './core/longform-import';
import { parentFolder } from './core/vault-links';
import { t } from './strings';
import { longformIndexFor, readLongformIndexes, readParentLink, vaultNoteIndex } from './tree-location';

/** コマンド import-longform-tree の checkCallback。Longform の索引か、その scenes に載ったノートで出す。 */
export function importLongformCheck(app: App): (checking: boolean) => boolean {
	return (checking) => {
		const file = app.workspace.getActiveFile();
		const index = file && longformIndexFor(readLongformIndexes(app), file.path);
		if (!index) return false;
		if (!checking) new ImportModal(app, index).open();
		return true;
	};
}

/** パネルの「親の無い枝」の案内から打つ。 */
export function openImportFor(app: App, file: TFile): void {
	const index = longformIndexFor(readLongformIndexes(app), file.path);
	if (index) new ImportModal(app, index).open();
}

/** 取り込む前に、何をどう書くかを見せる画面。「取り込む」を押したときだけ書く。 */
class ImportModal extends Modal {
	/** 開いたときに 1 回だけ読む。名前を打つたびに Vault を読み直さない。「取り込む」の直前に読み直す。 */
	private input: ImportInput;
	private choice: RootChoice;
	private typedName: string;
	/** 見せているプレビュー。「取り込む」の直前に読み直した結果と違えば、書かずに見せ直す。 */
	private shownPlan = '';
	private running = false;

	constructor(app: App, private readonly index: LongformIndex) {
		super(app);
		this.input = this.readInput();
		this.choice = chooseRoot(this.input);
		this.typedName = this.choice.kind === 'new' ? this.choice.suggested : this.choice.name;
	}

	onOpen(): void {
		this.modalEl.addClass('issue-tree-import');
		this.setTitle(t.importLongformTree);
		this.renderPreview();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private readInput(): ImportInput {
		const { vault, metadataCache } = this.app;
		const vaultIndex = vaultNoteIndex(this.app);
		const notes = new Map<string, SceneNote>();
		for (const scene of this.index.scenes) {
			const path = scenePath(this.index, scene.title);
			const file = vault.getFileByPath(path);
			if (!file || notes.has(path)) continue;
			const cache = metadataCache.getFileCache(file);
			const frontmatter = cache?.frontmatter ?? {};
			const parent = readParentLink(this.app, file, cache, vaultIndex);
			notes.set(path, {
				hasType: 'type' in frontmatter,
				type: frontmatter.type,
				order: frontmatter.order,
				isLongformIndex: 'longform' in frontmatter,
				root: frontmatter.root === true,
				parent: parent.kind === 'none'
					? null
					: parent.kind === 'link' ? { link: parent.link, resolvedPath: parent.resolvedPath } : { link: null, resolvedPath: null },
			});
		}
		return {
			index: this.index,
			notes,
			vault: vaultIndex,
			isRoot: (path) => {
				const file = vault.getFileByPath(path);
				const frontmatter = file && metadataCache.getFileCache(file)?.frontmatter;
				return isIssueTreeNote(frontmatter) && frontmatter?.root === true;
			},
		};
	}

	private plan(): ImportPlan {
		return planImport(this.input, this.choice, this.typedName);
	}

	private renderPreview(): void {
		const { contentEl } = this;
		contentEl.empty();
		const plan = this.plan();

		if (plan.upToDate) {
			contentEl.createDiv({ cls: 'issue-tree-import-done', text: t.importUpToDate });
			this.renderSkipped(contentEl, plan);
			new Setting(contentEl).addButton((button) => button.setButtonText(t.close).onClick(() => this.close()));
			return;
		}

		const nameSetting = new Setting(contentEl).setName(t.importRootName);
		const problem = contentEl.createDiv({ cls: 'issue-tree-import-problem' });
		if (this.choice.kind === 'continue') {
			nameSetting.setDesc(t.importContinuing(this.choice.name));
			// 根の段の parent が、手で付けた解けないリンクだったときのため。
			nameSetting.addButton((button) => button.setButtonText(t.importAsNew).onClick(() => {
				this.choice = newRoot(this.input);
				this.typedName = this.choice.kind === 'new' ? this.choice.suggested : this.typedName;
				this.renderPreview();
			}));
		} else {
			nameSetting.setDesc(t.importRootNameDesc(this.index.branchFolder || '/'));
			nameSetting.addText((text) => text.setValue(this.typedName).onChange((value) => {
				this.typedName = value;
				this.renderLists(listEl, problem, importButton);
			}));
		}

		const listEl = contentEl.createDiv({ cls: 'issue-tree-import-lists' });
		let importButton: HTMLButtonElement | null = null;
		new Setting(contentEl)
			.addButton((button) => {
				importButton = button.buttonEl;
				button.setButtonText(t.importRun).setCta().onClick(() => void this.run());
			})
			.addButton((button) => button.setButtonText(t.close).onClick(() => this.close()));
		this.renderLists(listEl, problem, importButton);
	}

	private renderLists(listEl: HTMLElement, problem: HTMLElement, importButton: HTMLButtonElement | null): void {
		const plan = this.plan();
		this.shownPlan = JSON.stringify(plan);
		problem.setText(plan.nameTaken ? t.importNameTaken(plan.rootName) : plan.canImport ? '' : t.importNothing);
		if (importButton) importButton.disabled = !plan.canImport || this.running;

		listEl.empty();
		listEl.createEl('p', {
			cls: 'issue-tree-import-root',
			text: plan.createRoot ? t.importCreatesRoot(plan.rootPath) : t.importRootExists(plan.rootPath),
		});

		listEl.createEl('h4', { text: t.importWritesHeading(plan.writes.length) });
		const writes = listEl.createEl('ul', { cls: 'issue-tree-import-writes' });
		for (const write of plan.writes) {
			const item = writes.createEl('li', { attr: { 'data-name': write.name } });
			item.createSpan({ cls: 'issue-tree-import-name', text: write.name });
			const order = write.replacesOrder === null ? `order: ${write.order}` : `order: ${write.replacesOrder} → ${write.order}`;
			const keys = [`parent: "${write.parent}"`, order, ...(write.addType ? ['type: issue-tree'] : [])];
			item.createSpan({ cls: 'issue-tree-import-keys', text: ` ＋ ${keys.join('、')}` });
			if (write.reattachedFrom !== null) {
				item.createDiv({ cls: 'issue-tree-import-reattached', text: t.importReattached(write.reattachedFrom) });
			}
		}

		if (plan.imported.length > 0) {
			listEl.createEl('p', { cls: 'issue-tree-import-imported', text: t.importAlreadyImported(plan.imported.length) });
		}

		this.renderSkipped(listEl, plan);
	}

	private renderSkipped(parent: HTMLElement, plan: ImportPlan): void {
		if (plan.skipped.length === 0) return;
		parent.createEl('h4', { text: t.importSkippedHeading(plan.skipped.length) });
		const skipped = parent.createEl('ul', { cls: 'issue-tree-import-skipped' });
		for (const scene of plan.skipped) {
			skipped.createEl('li', { text: `${scene.name}：${skipReasonText(scene.reason)}`, attr: { 'data-name': scene.name } });
		}
	}

	/** ノートを先に書き、根を最後に作る。途中で止まっても、もう一度打てば続きから終わる。 */
	private async run(): Promise<void> {
		if (this.running) return;
		// プレビューの後に Vault が変わっていれば、新しい中身で見せ直す。続きか新しくかも決め直す（利用者が選んだ「新しく」は保つ）。
		this.input = this.readInput();
		// 続きの根がプレビューの後に消えていたら、決め直す。
		if (this.choice.kind === 'continue' && this.choice.existingPath !== null && !this.input.isRoot(this.choice.existingPath)) {
			this.choice = chooseRoot(this.input);
		}
		const plan = this.plan();
		if (JSON.stringify(plan) !== this.shownPlan) {
			new Notice(t.importChanged);
			this.renderPreview();
			return;
		}
		if (!plan.canImport) return;
		if (plan.createRoot && this.app.vault.getAbstractFileByPath(plan.rootPath) && !this.input.isRoot(plan.rootPath)) {
			// 根の場所に根でないノートがある。ノートを書く前に止める。
			new Notice(t.importRootTaken(plan.rootPath));
			return;
		}
		this.running = true;
		const { vault, fileManager } = this.app;
		let written = 0;
		// プレビューの後に変わった・読めなかったノートは書かずに飛ばし、最後に知らせる（1 枚のせいで全体を止めない）。
		const left: string[] = [];
		for (const write of plan.writes) {
			const file = vault.getFileByPath(write.path);
			try {
				// processFrontMatter は何も変えなくてもファイルを書き直すので、書かないノートは先に読んで外す。
				const current: unknown = file && parseYaml(getFrontMatterInfo(await vault.read(file)).frontmatter);
				if (!file || !stillWritable(isRecord(current) ? current : {}, write)) {
					left.push(write.name);
					continue;
				}
				let changed = false;
				await fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
					if (!stillWritable(frontmatter, write)) return;
					frontmatter.parent = write.parent;
					frontmatter.order = write.order;
					if (!('type' in frontmatter)) frontmatter.type = 'issue-tree';
					changed = true;
				});
				if (changed) written += 1;
				else left.push(write.name);
			} catch (error) {
				console.warn(`IssueTree: could not import ${write.path}`, error);
				left.push(write.name);
			}
		}
		const branchCount = written + plan.imported.length;
		let rootProblem: string | null = null;
		try {
			// 子の無い根は作らない。
			const existing = vault.getAbstractFileByPath(plan.rootPath);
			if (plan.createRoot && branchCount > 0 && !existing) {
				const folder = parentFolder(plan.rootPath);
				if (folder !== '' && !vault.getFolderByPath(folder)) await vault.createFolder(folder);
				await vault.create(normalizePath(plan.rootPath), rootNote());
			} else if (plan.createRoot && branchCount > 0 && !this.input.isRoot(plan.rootPath)) {
				// プレビューの後に、根の場所に別のノートができた。書き換えずに知らせる。
				rootProblem = t.importRootTaken(plan.rootPath);
			}
		} catch (error) {
			console.error('IssueTree: could not create the root note', error);
			new Notice(t.importFailed);
			this.running = false;
			this.input = this.readInput();
			// 書いたノートは [[根の名前]] を持つので、続きとして見せ直す（cache の追いつきを待たない）。もう一度押せば根を作る。
			if (this.choice.kind === 'new') {
				this.choice = { kind: 'continue', name: plan.rootName, link: `[[${plan.rootName}]]`, existingPath: null };
			}
			this.renderPreview();
			return;
		}
		this.renderFinished(branchCount, left, rootProblem);
	}

	private renderFinished(branchCount: number, left: string[], rootProblem: string | null): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createDiv({ cls: 'issue-tree-import-finished', text: branchCount > 0 ? t.importFinished(branchCount) : t.importNothing });
		if (rootProblem !== null) contentEl.createEl('p', { cls: 'issue-tree-import-problem', text: rootProblem });
		if (left.length > 0) {
			contentEl.createEl('p', { cls: 'issue-tree-import-problem', text: t.importLeft(left.join('、')) });
		}
		new Setting(contentEl).addButton((button) => button.setButtonText(t.close).setCta().onClick(() => this.close()));
		new Notice(t.importFinished(branchCount));
	}
}

/** 書く直前の frontmatter で、プレビューのとおりに書いてよいかを確かめ直す（cache は遅れて変わる）。 */
function stillWritable(frontmatter: Record<string, unknown>, write: NoteWrite): boolean {
	const parent = frontmatter.parent;
	if ((parent !== undefined && parent !== null && parent !== '') || 'longform' in frontmatter || frontmatter.root === true) return false;
	if ('type' in frontmatter && frontmatter.type !== 'issue-tree') return false;
	// プレビューで見せた order と違う値を黙って書き換えない。
	const order = frontmatter.order === undefined ? null : JSON.stringify(frontmatter.order);
	return order === null || order === (write.replacesOrder ?? JSON.stringify(write.order));
}

/** 新しく作る根のノート。契約で「判断根拠にしない」既定値を書く（オーナー承認 2026-11-29、#33）。 */
function rootNote(): string {
	return [
		'---',
		'type: issue-tree',
		'root: true',
		'status: draft',
		'canonical: false',
		'normative: false',
		`updated: ${moment().format('YYYY-MM-DD')}`,
		'---',
		'',
	].join('\n');
}

function skipReasonText(reason: SkipReason): string {
	switch (reason.kind) {
		case 'missing': return t.skipMissing;
		case 'other-type': return t.skipOtherType(reason.type);
		case 'has-parent': return t.skipHasParent(reason.link);
		case 'duplicate': return t.skipDuplicate;
		case 'index': return t.skipIndex;
		case 'root': return t.skipRoot;
	}
}
