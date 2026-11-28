import { Editor, Notice, Plugin } from 'obsidian';
import { countWords } from './core/word-count';
import { DEFAULT_SETTINGS, HarnessSettings, HarnessSettingTab } from './settings';

// main.ts は登録とライフサイクルだけ。機能は src/ の下のモジュールに置く。
export default class HarnessPlugin extends Plugin {
	settings!: HarnessSettings;

	async onload() {
		await this.loadSettings();

		this.addCommand({
			id: 'greet',
			name: 'Greet',
			callback: () => {
				new Notice(this.settings.greeting);
			},
		});

		this.addCommand({
			id: 'count-selected-words',
			name: 'Count selected words',
			editorCallback: (editor: Editor) => {
				new Notice(`${countWords(editor.getSelection())} words`);
			},
		});

		this.addSettingTab(new HarnessSettingTab(this.app, this));
	}

	async loadSettings() {
		this.settings = Object.assign(
			{},
			DEFAULT_SETTINGS,
			(await this.loadData()) as Partial<HarnessSettings>,
		);
	}

	async saveSettings() {
		await this.saveData(this.settings);
	}
}
