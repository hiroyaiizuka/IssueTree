import { type App, Modal, moment, Notice, normalizePath, Setting, type TFile } from 'obsidian';
import { childQuestionName, childQuestionNote } from './core/child-question';
import { isIssueTreeNote } from './core/issue-tree';
import { nameKey, type NoteIndex, parentFolder, shortestLink } from './core/vault-links';
import type { RecentChildWrites } from './child-writes';
import { t } from './strings';
import { readForest, vaultNoteIndex } from './tree-location';

/** コマンド add-child-question の checkCallback。開いているノートが木の根か、木に載っている枝のときだけ出す。 */
export function addChildCheck(app: App, writes: RecentChildWrites): (checking: boolean) => boolean {
	return (checking) => {
		const file = app.workspace.getActiveFile();
		if (!file || !isOnTree(app, file)) return false;
		if (!checking) openAddChild(app, writes, file);
		return true;
	};
}

/** パネルの「＋」から打つ。 */
export function openAddChild(app: App, writes: RecentChildWrites, parent: TFile): void {
	new AddChildModal(app, writes, parent).open();
}

function isOnTree(app: App, file: TFile): boolean {
	// コマンドの一覧を開くたびに呼ばれるので、木に載りえないノートでは Vault 全体を読まない。
	const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter;
	if (!isIssueTreeNote(frontmatter) || (frontmatter?.root !== true && !('parent' in (frontmatter ?? {})))) return false;
	const place = readForest(app).forest.place(file.path);
	return place?.kind === 'root' || place?.kind === 'branch';
}

/** 問いの文を入れる画面。「足す」を押したときだけ、新しいノートを 1 枚作る。親もほかのノートも書き換えない。 */
class AddChildModal extends Modal {
	private question = '';
	private running = false;

	constructor(app: App, private readonly writes: RecentChildWrites, private readonly parent: TFile) {
		super(app);
	}

	onOpen(): void {
		this.modalEl.addClass('issue-tree-add-child-modal');
		this.setTitle(t.addChildQuestion);
		const { contentEl } = this;
		contentEl.createEl('p', { cls: 'issue-tree-add-child-under', text: t.addChildUnder(this.parent.basename) });

		let addButton: HTMLButtonElement | null = null;
		// 名前を打つたびに Vault を読み直さない。「足す」の直前に読み直す。
		const index = vaultNoteIndex(this.app);
		const preview = contentEl.createDiv({ cls: 'issue-tree-add-child-preview' });
		const update = () => {
			const empty = this.question.trim() === '';
			if (addButton) addButton.disabled = empty || this.running;
			preview.setText(empty ? '' : t.addChildCreates(this.target(index).path));
		};

		new Setting(contentEl).setName(t.addChildQuestionText).addText((text) => {
			text.setPlaceholder(t.addChildPlaceholder).onChange((value) => {
				this.question = value;
				update();
			});
			text.inputEl.addClass('issue-tree-add-child-input');
			text.inputEl.addEventListener('keydown', (event) => {
				if (event.key !== 'Enter' || event.isComposing) return;
				event.preventDefault();
				void this.add();
			});
			window.setTimeout(() => text.inputEl.focus());
		});
		new Setting(contentEl)
			.addButton((button) => {
				addButton = button.buttonEl;
				button.setButtonText(t.addChildRun).setCta().onClick(() => void this.add());
			})
			.addButton((button) => button.setButtonText(t.cancel).onClick(() => this.close()));
		update();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	/** 作るノートの名前とパス。親と同じフォルダに、Vault 全体で重ならない名前で置く。 */
	private target(index: NoteIndex): { name: string; numbered: boolean; path: string } {
		const { name, numbered } = childQuestionName(this.question, (candidate) => index.has(nameKey(candidate)));
		const folder = parentFolder(this.parent.path);
		return { name, numbered, path: normalizePath(folder === '' ? `${name}.md` : `${folder}/${name}.md`) };
	}

	private async add(): Promise<void> {
		if (this.running || this.question.trim() === '') return;
		this.running = true;
		const { app, parent, writes } = this;
		// 画面を開いた後に Vault が変わっていてもよいよう、押した時点の木と名前で決める。
		const { forest } = readForest(app);
		const place = forest.place(parent.path);
		if (place?.kind !== 'root' && place?.kind !== 'branch') {
			new Notice(t.addChildNotInTree(parent.basename));
			this.close();
			return;
		}
		const index = vaultNoteIndex(app);
		const { name, numbered, path } = this.target(index);
		const order = writes.appendOrder(app, forest, parent.path, null);
		const before = writes.cachedPlace(app, path);
		try {
			await app.vault.create(path, childQuestionNote({
				parent: shortestLink(parent.path, path, index),
				order,
				// 利用者の時間帯の日付。数字は、表示の言語によらず ASCII で書く。
				updated: moment().locale('en').format('YYYY-MM-DD'),
			}));
		} catch (error) {
			console.error(`IssueTree: could not create ${path}`, error);
			new Notice(t.addChildFailed(name));
			this.running = false;
			return;
		}
		writes.record(path, { parentPath: parent.path, order }, before);
		new Notice(numbered ? t.addedChildNumbered(name) : t.addedChild(name));
		this.close();
	}
}
