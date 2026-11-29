import { describe, expect, it } from 'vitest';
import { buildHandoffBundle } from '../src/core/handoff-bundle';
import type { IssueTree, IssueTreeNode } from '../src/core/issue-tree';
import { arraysToIndentedScenes, sceneParents } from '../src/core/longform-index';
import { noteName, parentFolder } from '../src/core/vault-links';

/** 入れ子の配列（Longform の scenes と同じ形）で書いた木。枝のノートは folder に置く。 */
function treeOf(rootPath: string, folder: string, scenes: unknown[]): IssueTree {
	const flat = arraysToIndentedScenes(scenes);
	const parents = sceneParents(flat);
	const nodes = flat.map((scene): IssueTreeNode => ({
		name: scene.title,
		path: folder === '' ? `${scene.title}.md` : `${folder}/${scene.title}.md`,
		children: [],
	}));
	const roots: IssueTreeNode[] = [];
	nodes.forEach((node, i) => {
		const parent = parents[i];
		(parent === null || parent === undefined ? roots : nodes[parent]!.children).push(node);
	});
	return { title: noteName(rootPath), rootPath, roots };
}

const bundleFor = (tree: IssueTree, branchPath: string, noteBody = '') =>
	buildHandoffBundle({
		tree,
		branchPath,
		noteBody,
		destination: { folder: parentFolder(branchPath) },
	});

const fixture = treeOf('読書会の集客/読書会の集客.md', '読書会の集客', [
	'木の全体',
	'枝0 何を回すか',
	['詰まりの場所', '告知の実務タスク'],
	'枝1 改善のループ',
	['問い - 始まるか', '問い - 数字は届くか'],
	'資料1 調査レポート',
]);

const section = (bundle: string | null, heading: string): string => {
	const start = bundle?.indexOf(`## ${heading}\n`) ?? -1;
	if (!bundle || start === -1) throw new Error(`no section ${heading}`);
	const next = bundle.indexOf('\n## ', start + 1);
	return bundle.slice(start, next === -1 ? undefined : next).trim();
};

describe('buildHandoffBundle', () => {
	it('builds the whole bundle for a branch two levels down', () => {
		const bundle = bundleFor(fixture, '読書会の集客/問い - 数字は届くか.md', '\n## 結論\n\n- （まだ無い）\n');
		expect(bundle).toBe(`# 深掘りの依頼：問い - 数字は届くか

## 木の全体像

- 1 木の全体
- 2 枝0 何を回すか
  - 2.1 詰まりの場所
  - 2.2 告知の実務タスク
- 3 枝1 改善のループ
  - 3.1 問い - 始まるか
  - 3.2 問い - 数字は届くか ← いまここ
- 4 資料1 調査レポート

## この枝までの問い

1. 枝1 改善のループ
2. 問い - 数字は届くか

## 兄弟の枝

- 問い - 始まるか

## この枝のノート

## 結論

- （まだ無い）

## 返す形

- **置き場**：Vault の \`読書会の集客/\`。新しい子ノートをここに 1 枚書く。
- **ノートだけを書く。** 木への追加は IssueTree が行う。既にあるノートは書き換えない。
- **ファイル名**：\`問い - 〈問いの短い名前〉.md\`。〈問いの短い名前〉は次の規則で作る。
  - OS がファイル名に使えない文字（\`/ \\ : * ? " < > |\`）と、Obsidian のリンクを壊す文字（\`# ^ [ ]\`）は半角の空白に置き換える。
  - Unicode の NFC にそろえる。
  - 長すぎるときはコードポイントで 80 文字に切る。切った後に、前後の空白と、先頭と末尾の \`.\` を落とす。残りが空なら \`問い\` とする。
  - 同じ名前のノートが既にあるとき、または木の全体像に同じ名前があるとき（大文字と小文字だけが違う名前や、NFC と NFD だけが違う名前も同じとみなす）は、上書きせず、名前の末尾に \` 2\`（それもあれば \` 3\` …）を付ける。
- **frontmatter**（この 5 つのキーだけ。キーを増やさない。\`updated\` は書いた日の日付）：

  \`\`\`yaml
  ---
  type: issue-tree
  status: draft
  canonical: false
  normative: false
  updated: YYYY-MM-DD
  ---
  \`\`\`

- **本文**：\`## 結論\`（日時と誰が決めたかを添える）と \`## 次にやること\`（チェックボックス）の見出しを持つ。調べた中身はその間や下に書いてよい。
`);
	});

	it('lists the other root branches as siblings of a branch at the root', () => {
		const bundle = bundleFor(fixture, '読書会の集客/枝0 何を回すか.md', '');
		expect(section(bundle, 'この枝までの問い')).toBe('## この枝までの問い\n\n1. 枝0 何を回すか');
		expect(section(bundle, '兄弟の枝')).toBe('## 兄弟の枝\n\n- 木の全体\n- 枝1 改善のループ\n- 資料1 調査レポート');
		expect(section(bundle, 'この枝のノート')).toBe('## この枝のノート\n\n（本文なし）');
		expect(section(bundle, '木の全体像')).toContain('- 2 枝0 何を回すか ← いまここ\n  - 2.1 詰まりの場所');
	});

	it('numbers by tree depth when the scenes skip a level, like the tree view', () => {
		const skipped = treeOf('Root.md', 'branches', ['a', [['deep', 'deeper']], 'b']);
		const bundle = bundleFor(skipped, 'branches/deeper.md', 'body');
		expect(section(bundle, '木の全体像')).toBe(
			'## 木の全体像\n\n- 1 a\n  - 1.1 deep\n  - 1.2 deeper ← いまここ\n- 2 b',
		);
		expect(section(bundle, 'この枝までの問い')).toBe('## この枝までの問い\n\n1. a\n2. deeper');
		expect(section(bundle, '兄弟の枝')).toBe('## 兄弟の枝\n\n- deep');
		expect(section(bundle, '返す形')).toContain('Vault の `branches/`');
		expect(section(bundle, '返す形')).toContain('- **ノートだけを書く。** 木への追加は IssueTree が行う。');
	});

	it('keeps the indentation of the first line of the body', () => {
		const bundle = bundleFor(fixture, '読書会の集客/木の全体.md', '\n\n    const x = 1\n\n');
		expect(section(bundle, 'この枝のノート')).toBe('## この枝のノート\n\n    const x = 1');
	});

	it('says there are no siblings for an only child', () => {
		const only = treeOf('t/Root.md', 't', ['parent', ['child']]);
		const bundle = bundleFor(only, 't/child.md', 'x');
		expect(section(bundle, '兄弟の枝')).toBe('## 兄弟の枝\n\n- （なし）');
	});

	it('fills the folder from the destination, naming the vault root as /', () => {
		const bundle = buildHandoffBundle({
			tree: fixture,
			branchPath: '読書会の集客/木の全体.md',
			noteBody: '',
			destination: { folder: '' },
		});
		expect(section(bundle, '返す形')).toContain('- **置き場**：Vault の `/`。');
		expect(section(bundle, '返す形')).not.toContain('索引');
	});

	it('marks only the first of two branches with the same name, as the tree view does', () => {
		const twice = treeOf('t/Root.md', 't', ['a', ['dup'], 'b', ['dup']]);
		const bundle = bundleFor(twice, 't/dup.md', '');
		expect(section(bundle, '木の全体像')).toBe(
			'## 木の全体像\n\n- 1 a\n  - 1.1 dup ← いまここ\n- 2 b\n  - 2.1 dup',
		);
	});

	it('returns null for a note the tree does not list', () => {
		expect(bundleFor(fixture, '読書会の集客/メモ 下書き.md', '')).toBeNull();
		expect(bundleFor(fixture, '読書会の集客/読書会の集客.md', '')).toBeNull();
	});
});
