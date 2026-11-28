import type { IssueTree, IssueTreeNode } from './issue-tree';

// Longform 2.1.0 の索引（frontmatter の `longform:`）を IssueTree の木に読む。
// 保存形式が変わったら、このファイルだけを差し替える。

export interface IndentedScene {
	title: string;
	indent: number;
}

/**
 * Longform の `arraysToIndentedScenes` と同じ意味。配列が 1 段深くなるごとに indent が 1 増える。
 * Longform の実装と違い、引数の配列を壊さない。
 */
export function arraysToIndentedScenes(scenes: unknown, indent = -1): IndentedScene[] {
	if (Array.isArray(scenes)) {
		return scenes.flatMap((item) => arraysToIndentedScenes(item, indent + 1));
	}
	if (typeof scenes === 'string') return [{ title: scenes, indent }];
	if (typeof scenes === 'number' || typeof scenes === 'boolean') {
		return [{ title: String(scenes), indent }];
	}
	return [];
}

/**
 * 段つきの列を木にする。親は「前にあって indent が小さい要素のうち最も後ろのもの」。
 * そういう要素が無ければ根の段に置く（段が飛ぶ形も受け付ける）。
 */
export function indentedScenesToNodes(
	scenes: IndentedScene[],
	pathOf: (title: string) => string,
): IssueTreeNode[] {
	const roots: IssueTreeNode[] = [];
	const open: { indent: number; node: IssueTreeNode }[] = [];
	for (const scene of scenes) {
		const node: IssueTreeNode = { name: scene.title, path: pathOf(scene.title), children: [] };
		while (open.length > 0 && open[open.length - 1]!.indent >= scene.indent) open.pop();
		const parent = open[open.length - 1];
		(parent ? parent.node.children : roots).push(node);
		open.push({ indent: scene.indent, node });
	}
	return roots;
}

export type IndexReading
	= | { kind: 'tree'; tree: IssueTree }
		| { kind: 'single-note'; indexPath: string };

/**
 * ノートの frontmatter を索引として読む。`longform:` が無ければ null。
 * `format: scenes` は木、`format: single`（1 枚のノートのプロジェクト）は木として扱わない。
 */
export function readLongformIndex(indexPath: string, frontmatter: unknown): IndexReading | null {
	if (!isRecord(frontmatter) || !isRecord(frontmatter.longform)) return null;
	const longform = frontmatter.longform;
	if (longform.format === 'single') return { kind: 'single-note', indexPath };
	if (longform.format !== 'scenes') return null;

	const indexFolder = parentFolder(indexPath);
	const sceneFolder = typeof longform.sceneFolder === 'string' ? longform.sceneFolder : '/';
	const branchFolder = joinVaultPath(indexFolder, sceneFolder);
	const title = typeof longform.title === 'string' && longform.title !== ''
		? longform.title
		: baseName(indexPath);
	const roots = indentedScenesToNodes(
		arraysToIndentedScenes(longform.scenes ?? []),
		(name) => joinVaultPath(branchFolder, `${name}.md`),
	);
	return { kind: 'tree', tree: { title, indexPath, branchFolder, roots } };
}

/** 索引のノートかもしれない（`longform:` を持つ）。中身が木かどうかは readLongformIndex で決める。 */
export function hasIndexFrontmatter(frontmatter: unknown): boolean {
	return isRecord(frontmatter) && 'longform' in frontmatter;
}

/** ノートの frontmatter が変わったときに一覧を直す。索引だった、または索引になったなら true。 */
export function updateIndexPaths(indexPaths: Set<string>, path: string, frontmatter: unknown): boolean {
	const wasIndex = indexPaths.has(path);
	const isIndex = hasIndexFrontmatter(frontmatter);
	if (isIndex) indexPaths.add(path);
	else indexPaths.delete(path);
	return wasIndex || isIndex;
}

export function parentFolder(path: string): string {
	const slash = path.lastIndexOf('/');
	return slash === -1 ? '' : path.slice(0, slash);
}

function baseName(path: string): string {
	return path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/, '');
}

// Longform は normalizePath(`${folder}/${sceneFolder}/${name}.md`) で枝の場所を決める。それと同じ結果にする。
function joinVaultPath(...parts: string[]): string {
	return parts
		.join('/')
		.replace(/\\/g, '/')
		.replace(/[\u00A0\u202F]/g, ' ')
		.normalize('NFC')
		.split('/')
		.filter((segment) => segment !== '')
		.join('/');
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}
