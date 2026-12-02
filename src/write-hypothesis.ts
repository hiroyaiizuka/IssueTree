import { type App, Modal, Setting } from 'obsidian';
import { noteName } from './core/vault-links';
import type { BranchMover } from './move-branch';
import { t } from './strings';

/** 当たりが空の枝の「当たりを書く…」：当たりを 1 行入れる画面を開く。 */
export function openWriteHypothesis(app: App, mover: BranchMover, path: string): void {
	new WriteHypothesisModal(app, mover, path).open();
}

/**
 * 当たり 1 行を入れて `hypothesis` に書く画面。「書いて確かめ始める」なら同じ 1 回の書き込みで検証中にもする。
 * 書くボタン（か Enter）を押す前に Esc・×・「やめる」で閉じたときは何も書かない。
 */
class WriteHypothesisModal extends Modal {
	private text = '';
	private running = false;
	private readonly buttons: HTMLButtonElement[] = [];

	constructor(app: App, private readonly mover: BranchMover, private readonly path: string) {
		super(app);
	}

	onOpen(): void {
		this.modalEl.addClass('issue-tree-write-hypothesis-modal');
		this.setTitle(t.writeHypothesisTitle);
		const { contentEl } = this;
		contentEl.createEl('p', { cls: 'issue-tree-write-hypothesis-for', text: t.writeHypothesisFor(noteName(this.path)) });
		new Setting(contentEl).setClass('issue-tree-write-hypothesis-setting').setName(t.hypothesisText).addText((text) => {
			text.setPlaceholder(t.hypothesisPlaceholder).onChange((value) => {
				this.text = value;
				this.update();
			});
			text.inputEl.addClass('issue-tree-write-hypothesis-input');
			text.inputEl.addEventListener('keydown', (event) => {
				if (event.key !== 'Enter' || event.isComposing) return;
				event.preventDefault();
				void this.write(true);
			});
			window.setTimeout(() => text.inputEl.focus());
		});
		new Setting(contentEl)
			.addButton((button) => {
				this.buttons.push(button.buttonEl);
				button.setButtonText(t.writeAndStartTesting).setCta().onClick(() => void this.write(true));
			})
			.addButton((button) => {
				this.buttons.push(button.buttonEl);
				button.setButtonText(t.writeOnly).onClick(() => void this.write(false));
			})
			.addButton((button) => button.setButtonText(t.cancel).onClick(() => this.close()));
		this.update();
	}

	private update(): void {
		for (const button of this.buttons) button.disabled = this.hypothesis() === null || this.running;
	}

	onClose(): void {
		this.contentEl.empty();
	}

	/** 入れた文を 1 行にしたもの（改行だけを空白にし、全角の空白などはそのまま残す）。空白だけなら null。 */
	private hypothesis(): string | null {
		const line = this.text.replace(/[\r\n]+/g, ' ').trim();
		return line === '' ? null : line;
	}

	/** 書けたら閉じる。書けなければ（その間に当たりや状態が変わっていた）入れた文を残して開いたままにする。 */
	private async write(startTesting: boolean): Promise<void> {
		const hypothesis = this.hypothesis();
		if (this.running || hypothesis === null) return;
		this.running = true;
		this.update();
		const written = await this.mover.writeHit(this.path, { hypothesis, startTesting });
		this.running = false;
		if (written) this.close();
		else this.update();
	}
}
