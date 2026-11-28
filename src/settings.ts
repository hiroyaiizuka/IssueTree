import { PluginSettingTab, SettingDefinitionItem } from 'obsidian';

export interface HarnessSettings {
	greeting: string;
}

export const DEFAULT_SETTINGS: HarnessSettings = {
	greeting: 'Hello',
};

// 宣言型の設定（Obsidian 1.13 以降）。Obsidian の設定検索にも出る。
// 値の読み書きは既定で this.plugin.settings に対して行われ、saveData まで済む。
export class HarnessSettingTab extends PluginSettingTab {
	getSettingDefinitions(): SettingDefinitionItem[] {
		return [
			{
				name: 'Greeting',
				desc: 'Shown when you run the greet command.',
				control: { type: 'text', key: 'greeting', defaultValue: DEFAULT_SETTINGS.greeting },
			},
		];
	}
}
