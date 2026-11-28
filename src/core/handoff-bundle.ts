import { type IssueTree, type IssueTreeNode, trailTo } from './issue-tree';

// 枝を AI に渡す束（docs/product-plan.md の「渡す束の形」）。A のクリップボードと B の `claude -p` が共用する。
// 木の型だけを見て、保存形式は知らない。置き場と索引の場所は、木の持ち方を知る呼び出し側が渡す。

/** AI が新しいノートを書く場所と、触らせない索引。 */
export interface HandoffDestination {
	/** 新しいノートを書くフォルダ（Vault の根は ''）。 */
	folder: string;
	/** 木の索引のノートのパス。 */
	indexPath: string;
}

export interface HandoffBundleInput {
	tree: IssueTree;
	/** 渡す枝のノートのパス。木の並び順で最初に見つかった枝を使う（木のビューと同じ）。 */
	branchPath: string;
	/** その枝のノートの本文。frontmatter は除いておく。 */
	noteBody: string;
	destination: HandoffDestination;
}

/** 束の Markdown。枝が木に載っていなければ null。 */
export function buildHandoffBundle({ tree, branchPath, noteBody, destination }: HandoffBundleInput): string | null {
	const trail = trailTo(tree.roots, branchPath);
	const branch = trail?.[trail.length - 1];
	if (!trail || !branch) return null;
	const parent = trail[trail.length - 2];
	const siblings = (parent ? parent.children : tree.roots).filter((node) => node !== branch);
	// 先頭の空行と末尾の空白だけを落とす。1 行目の字下げ（コードのブロックなど）は残す。
	const body = noteBody.replace(/^(?:[ \t]*\n)+/, '').trimEnd();

	return [
		`# 深掘りの依頼：${branch.name}`,
		'',
		'## 木の全体像',
		'',
		...outline(tree.roots, branch, '', 0),
		'',
		'## この枝までの問い',
		'',
		...trail.map((node, i) => `${i + 1}. ${node.name}`),
		'',
		'## 兄弟の枝',
		'',
		...(siblings.length > 0 ? siblings.map((node) => `- ${node.name}`) : ['- （なし）']),
		'',
		'## この枝のノート',
		'',
		body === '' ? '（本文なし）' : body,
		'',
		'## 返す形',
		'',
		...returnShape(destination),
		'',
	].join('\n');
}

/** 木のビューと同じ番号（1、2、2.1 …）を付けたアウトライン。 */
function outline(nodes: IssueTreeNode[], branch: IssueTreeNode, prefix: string, depth: number): string[] {
	return nodes.flatMap((node, i) => {
		const number = `${prefix}${i + 1}`;
		const here = node === branch ? ' ← いまここ' : '';
		return [
			`${'  '.repeat(depth)}- ${number} ${node.name}${here}`,
			...outline(node.children, branch, `${number}.`, depth + 1),
		];
	});
}

function returnShape({ folder: vaultFolder, indexPath }: HandoffDestination): string[] {
	const folder = vaultFolder === '' ? '/' : `${vaultFolder}/`;
	return [
		`- **置き場**：Vault の \`${folder}\`。新しい子ノートをここに 1 枚書く。`,
		`- **索引（\`${indexPath}\`）には触らない。ノートだけを書く。** 木への追加は IssueTree が行う。既にあるノートも書き換えない。`,
		'- **ファイル名**：`問い - 〈問いの短い名前〉.md`。〈問いの短い名前〉は次の規則で作る。',
		'  - OS がファイル名に使えない文字（`/ \\ : * ? " < > |`）と、Obsidian のリンクを壊す文字（`# ^ [ ]`）は半角の空白に置き換える。',
		'  - Unicode の NFC にそろえる。',
		'  - 長すぎるときはコードポイントで 80 文字に切る。切った後に、前後の空白と、先頭と末尾の `.` を落とす。残りが空なら `問い` とする。',
		'  - 同じ名前のノートが既にあるとき、または木の全体像に同じ名前があるとき（大文字と小文字だけが違う名前や、NFC と NFD だけが違う名前も同じとみなす）は、上書きせず、名前の末尾に ` 2`（それもあれば ` 3` …）を付ける。',
		'- **frontmatter**（この 5 つのキーだけ。キーを増やさない。`updated` は書いた日の日付）：',
		'',
		'  ```yaml',
		'  ---',
		'  type: issue-tree',
		'  status: draft',
		'  canonical: false',
		'  normative: false',
		'  updated: YYYY-MM-DD',
		'  ---',
		'  ```',
		'',
		'- **本文**：`## 結論`（日時と誰が決めたかを添える）と `## 次にやること`（チェックボックス）の見出しを持つ。調べた中身はその間や下に書いてよい。',
	];
}
