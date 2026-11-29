// Longform 2.1.0 の索引（frontmatter の `longform:`）を読む。木のビューは読まない。
// オーナーの今の木を 1 回だけ取り込むため（longform-import.ts）にだけ使う。

export interface IndentedScene {
	title: string;
	indent: number;
}

/** `longform.format: scenes` の索引。 */
export interface LongformIndex {
	indexPath: string;
	/** `longform.title`。無ければ索引のノートの名前。 */
	title: string;
	/** 枝のノートが置かれるフォルダ（Vault の根は ''）。 */
	branchFolder: string;
	scenes: IndentedScene[];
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
 * 段つきの列の、それぞれの親の位置。親は「前にあって indent が小さい要素のうち最も後ろのもの」。
 * そういう要素が無ければ null（根の段。段が飛ぶ形も受け付ける）。
 */
export function sceneParents(scenes: readonly IndentedScene[]): (number | null)[] {
	const open: number[] = [];
	return scenes.map((scene, i) => {
		while (open.length > 0 && scenes[open[open.length - 1]!]!.indent >= scene.indent) open.pop();
		const parent = open[open.length - 1] ?? null;
		open.push(i);
		return parent;
	});
}

/** ノートの frontmatter を索引として読む。`longform.format: scenes` でなければ null。 */
export function readLongformIndex(indexPath: string, frontmatter: unknown): LongformIndex | null {
	if (!isRecord(frontmatter) || !isRecord(frontmatter.longform)) return null;
	const longform = frontmatter.longform;
	if (longform.format !== 'scenes') return null;

	const indexFolder = indexPath.includes('/') ? indexPath.slice(0, indexPath.lastIndexOf('/')) : '';
	const sceneFolder = typeof longform.sceneFolder === 'string' ? longform.sceneFolder : '/';
	const title = typeof longform.title === 'string' && longform.title !== ''
		? longform.title
		: indexPath.slice(indexPath.lastIndexOf('/') + 1).replace(/\.md$/, '');
	return {
		indexPath,
		title,
		branchFolder: joinVaultPath(indexFolder, sceneFolder),
		scenes: arraysToIndentedScenes(longform.scenes ?? []),
	};
}

/** その場面（枝）のノートのパス。 */
export function scenePath(index: LongformIndex, title: string): string {
	return joinVaultPath(index.branchFolder, `${title}.md`);
}

// Longform は normalizePath(`${folder}/${sceneFolder}/${name}.md`) で枝の場所を決める。それと同じ結果にする。
export function joinVaultPath(...parts: string[]): string {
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
