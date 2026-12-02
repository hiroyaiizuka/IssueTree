import { type IssueTree, type IssueTreeNode, trailTo } from './issue-tree';
import { noteName } from './vault-links';

// 親リンク方式の木（docs/architecture.md の「木の持ち方 → 決まった形（A）」）。
// `type: issue-tree` のノートの一覧から木を組む。リンクは呼び出し側が解いて渡す（Obsidian の metadata cache を使うため）。

/** ノートの `parent` の読み。 */
export type ParentLink
	= | { kind: 'none' }
		/** 配列やリンクでない文字列など。 */
		| { kind: 'not-a-link' }
		/** resolvedPath は Obsidian が解いた先（解けなければ null）。ambiguous は Vault の 2 枚以上に当たりうるとき。 */
		| { kind: 'link'; link: string; resolvedPath: string | null; ambiguous: boolean };

/** `type: issue-tree` のノート 1 枚。 */
export interface TreeNote {
	path: string;
	/** `root: true`（真偽）。 */
	root: boolean;
	/** `order` が数のときだけその値。 */
	order: number | null;
	parent: ParentLink;
}

/** 親をたどっても根に着かない理由。 */
export type OrphanReason
	= | { kind: 'no-parent' }
		| { kind: 'not-a-link' }
		| { kind: 'unresolved'; link: string }
		| { kind: 'not-issue-tree'; link: string; name: string }
		| { kind: 'cycle' }
		/** 自分の親は解けるが、祖先のどれかが上のどれか。 */
		| { kind: 'orphan-ancestor'; ancestor: string };

export type NotePlace
	= | { kind: 'root'; tree: IssueTree }
		| { kind: 'branch'; tree: IssueTree; trail: IssueTreeNode[] }
		/** 親の無い枝。node はそのノートと、その下の木。 */
		| { kind: 'orphan'; reason: OrphanReason; node: IssueTreeNode };

export interface ParentLinkForest {
	/** 根のパスの順。 */
	trees: IssueTree[];
	/** `type: issue-tree` のノートのパス → その居場所。 */
	place(path: string): NotePlace | null;
	/** そのノートを親とする（根でない）ノート。兄弟の順。 */
	children(path: string): readonly TreeNote[];
}

const collator = new Intl.Collator('ja', { numeric: true });

/** ノートの一覧から木を組む。輪があっても止まる。 */
export function buildForest(notes: readonly TreeNote[]): ParentLinkForest {
	const byPath = new Map(notes.map((note) => [note.path, note]));
	const parentOf = (note: TreeNote): TreeNote | OrphanReason => {
		const { parent } = note;
		if (parent.kind === 'none') return { kind: 'no-parent' };
		if (parent.kind === 'not-a-link') return { kind: 'not-a-link' };
		if (parent.resolvedPath === null) return { kind: 'unresolved', link: parent.link };
		return byPath.get(parent.resolvedPath)
			?? { kind: 'not-issue-tree', link: parent.link, name: noteName(parent.resolvedPath) };
	};

	const childrenOf = new Map<string, TreeNote[]>();
	for (const note of notes) {
		if (note.root) continue;
		const parent = parentOf(note);
		if (!isNote(parent)) continue;
		const list = childrenOf.get(parent.path);
		if (list) list.push(note);
		else childrenOf.set(parent.path, [note]);
	}
	for (const list of childrenOf.values()) list.sort(siblingOrder);

	// 子は親を 1 つしか持たないので、根から下へは輪にならない。輪の中のノートから下へたどるときだけ seen で止める。
	const nodeOf = (note: TreeNote, seen: Set<string>): IssueTreeNode => {
		seen.add(note.path);
		const children = (childrenOf.get(note.path) ?? [])
			.filter((child) => !seen.has(child.path))
			.map((child) => nodeOf(child, seen));
		return {
			name: noteName(note.path),
			path: note.path,
			children,
			...(note.parent.kind === 'link' && note.parent.ambiguous ? { ambiguousParent: true } : {}),
		};
	};

	const trees = notes
		.filter((note) => note.root)
		.sort((a, b) => collator.compare(a.path, b.path))
		.map((root): IssueTree => ({
			title: noteName(root.path),
			rootPath: root.path,
			roots: nodeOf(root, new Set()).children,
		}));
	const treeOfRoot = new Map(trees.map((tree) => [tree.rootPath, tree]));

	const place = (path: string): NotePlace | null => {
		const note = byPath.get(path);
		if (!note) return null;
		const rootTree = treeOfRoot.get(path);
		if (rootTree) return { kind: 'root', tree: rootTree };

		const seen = new Set<string>([note.path]);
		let current = note;
		for (;;) {
			const parent = parentOf(current);
			if (!isNote(parent)) {
				return {
					kind: 'orphan',
					reason: current === note ? parent : { kind: 'orphan-ancestor', ancestor: noteName(current.path) },
					node: nodeOf(note, new Set()),
				};
			}
			if (parent.root) {
				const tree = treeOfRoot.get(parent.path)!;
				return { kind: 'branch', tree, trail: trailTo(tree.roots, path) ?? [] };
			}
			if (seen.has(parent.path)) return { kind: 'orphan', reason: { kind: 'cycle' }, node: nodeOf(note, new Set()) };
			seen.add(parent.path);
			current = parent;
		}
	};

	return { trees, place, children: (path) => childrenOf.get(path) ?? [] };
}

/**
 * 「親を付ける」を出す居場所：自分の `parent` が原因で根に着かない枝と、親があいまいな枝。
 * 祖先が親の無い枝なだけのノートは外す（自分の `parent` は正しく、書き換えると祖先から離れる。直すのは祖先）。
 * ただし自分の `parent` があいまいなら、Obsidian が別の同じ名前のノートに解いたのが原因でありうるので出す。
 */
export function canAttachParent(place: NotePlace | null): boolean {
	if (place?.kind === 'orphan') return place.reason.kind !== 'orphan-ancestor' || place.node.ambiguousParent === true;
	return place?.kind === 'branch' && place.trail[place.trail.length - 1]?.ambiguousParent === true;
}

/** 「親を付ける」で選べる親：木に載っている根と枝。 */
export interface ParentChoice {
	path: string;
	/** 根からそのノートまでの名前。 */
	trail: string[];
}

/** 木に載っている根と枝のうち、self と self の子孫を除いたもの。木の並び順。 */
export function parentChoices(trees: readonly IssueTree[], self: string): ParentChoice[] {
	const choices: ParentChoice[] = [];
	const visit = (nodes: readonly IssueTreeNode[], above: string[]) => {
		for (const node of nodes) {
			if (node.path === self) continue;
			const trail = [...above, node.name];
			choices.push({ path: node.path, trail });
			visit(node.children, trail);
		}
	};
	for (const tree of trees) {
		if (tree.rootPath === self) continue;
		choices.push({ path: tree.rootPath, trail: [tree.title] });
		visit(tree.roots, [tree.title]);
	}
	return choices;
}

/** order の小さい順、同じなら名前の順。order の無いものはその後ろに名前の順。 */
function siblingOrder(a: TreeNote, b: TreeNote): number {
	if (a.order !== null && b.order !== null && a.order !== b.order) return a.order - b.order;
	if (a.order !== null && b.order === null) return -1;
	if (a.order === null && b.order !== null) return 1;
	return collator.compare(noteName(a.path), noteName(b.path));
}

function isNote(value: TreeNote | OrphanReason): value is TreeNote {
	return 'path' in value;
}
