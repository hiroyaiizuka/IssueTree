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
 * Esc・×・「やめる」で閉じたときは何も書かない。
 */
class WriteHypothesisModal extends Modal {
	private text = '';
	private running = false;

	constructor(app: App, private readonly mover: BranchMover, private readonly path: string) {
		super(app);
	}

	onOpen(): void {
		this.modalEl.addClass('issue-tree-write-hypothesis-modal');
		this.setTitle(t.writeHypothesisTitle);
		const { contentEl } = this;
		contentEl.createEl('p', { cls: 'issue-tree-write-hypothesis-for', text: t.writeHypothesisFor(noteName(this.path)) });
		const buttons: HTMLButtonElement[] = [];
		const update = () => {
			for (const button of buttons) button.disabled = this.hypothesis() === null || this.running;
		};
		new Setting(contentEl).setName(t.hypothesisText).addText((text) => {
			text.setPlaceholder(t.hypothesisPlaceholder).onChange((value) => {
				this.text = value;
				update();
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
				buttons.push(button.buttonEl);
				button.setButtonText(t.writeAndStartTesting).setCta().onClick(() => void this.write(true));
			})
			.addButton((button) => {
				buttons.push(button.buttonEl);
				button.setButtonText(t.writeOnly).onClick(() => void this.write(false));
			})
			.addButton((button) => button.setButtonText(t.cancel).onClick(() => this.close()));
		update();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	/** 入れた文を 1 行にしたもの。空白だけなら null。 */
	private hypothesis(): string | null {
		const line = this.text.replace(/\s+/g, ' ').trim();
		return line === '' ? null : line;
	}

	private async write(startTesting: boolean): Promise<void> {
		const hypothesis = this.hypothesis();
		if (this.running || hypothesis === null) return;
		this.running = true;
		this.close();
		await this.mover.writeHit(this.path, { hypothesis, startTesting });
	}
}
