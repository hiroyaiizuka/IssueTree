import { type LongformIndex, joinVaultPath, scenePath, sceneParents } from './longform-index';
import { nameKey, type NoteIndex, noteName, parentFolder, shortestLink } from './vault-links';

// Longform の木を 1 回だけ親リンクの木に取り込む（docs/architecture.md の「取り込み」）。
// ここは「どのノートに何を足すか」を決めるだけ。書くのは src/ の薄い層。

/** scenes に載ったノートの今の frontmatter のうち、取り込みが見る分。 */
export interface SceneNote {
	/** `type` キーがあるか。 */
	hasType: boolean;
	type: unknown;
	/** `parent` キーが無ければ null。link はリンクの文字列（リンクでなければ null）、resolvedPath は Obsidian が解いた先。 */
	parent: { link: string | null; resolvedPath: string | null } | null;
	/** 今の `order` の値。キーが無ければ undefined。 */
	order: unknown;
}

export interface ImportInput {
	index: LongformIndex;
	/** scenes のノートのパス → 読み。ファイルが無ければ入れない。 */
	notes: ReadonlyMap<string, SceneNote>;
	/** Vault の全ノート（名前の重なりと、書くリンクの形を決める）。 */
	vault: NoteIndex;
	/** そのパスが `type: issue-tree` かつ `root: true` のノートか。 */
	isRoot(path: string): boolean;
}

export type SkipReason
	= | { kind: 'missing' }
		| { kind: 'other-type'; type: string }
		| { kind: 'has-parent'; link: string | null }
		| { kind: 'duplicate' };

export interface SkippedScene {
	name: string;
	reason: SkipReason;
}

export interface NoteWrite {
	path: string;
	name: string;
	/** 書く `parent` の値（`[[…]]`）。 */
	parent: string;
	order: number;
	/** 今ある `order` の値を書き換えるとき、その値。 */
	replacesOrder: string | null;
	addType: boolean;
	/** scenes の上の親を飛ばして付け直したとき、その飛ばした親の名前。 */
	reattachedFrom: string | null;
}

/** 根の名前の決め方。前の取り込みの続きなら名前は決まっている。 */
export type RootChoice
	= | { kind: 'continue'; name: string; link: string; existingPath: string | null }
		| { kind: 'new'; suggested: string };

export interface ImportPlan {
	rootName: string;
	rootPath: string;
	/** 根のノートを作る（前の取り込みで作っていなければ）。 */
	createRoot: boolean;
	/** 根の名前が Vault のほかのノートと重なる（新しく取り込むときだけ）。押せなくする。 */
	nameTaken: boolean;
	writes: NoteWrite[];
	/** 前の取り込みで既に同じ parent を持つノートの名前。 */
	imported: string[];
	skipped: SkippedScene[];
	/** 前の取り込みの続きで、書くものも作る根も無い（取り込み済み）。 */
	upToDate: boolean;
	/** 「取り込む」を押せる。新しく取り込むときは、書くノートが 1 枚以上要る（空の根だけを作らない）。 */
	canImport: boolean;
}

const MAX_NAME_CHARS = 80;
const MAX_FILE_BYTES = 255;

/**
 * 根の名前を決める。根の段のノートのうち parent を持つものがみな同じリンクの文字列 T を持ち、
 * T が枝のフォルダの根のノートに解ける、または何にも解けないなら、前の取り込みの続きと見る。
 */
export function chooseRoot(input: ImportInput): RootChoice {
	const { index, notes } = input;
	const parents = sceneParents(index.scenes);
	const links = index.scenes
		.filter((_, i) => parents[i] === null)
		.map((scene) => notes.get(scenePath(index, scene.title)))
		// 取り込みで飛ばすノート（type が別の値）の parent は、前の取り込みの印ではない。
		.filter((note) => note !== undefined && !(note.hasType && note.type !== 'issue-tree'))
		.flatMap((note) => (note?.parent ? [note.parent] : []));
	const [first] = links;
	if (first?.link && links.every((parent) => parent.link !== null && nameKey(parent.link) === nameKey(first.link!))) {
		const target = first.resolvedPath;
		// 前の取り込みが書くのは、フォルダの無い `[[根の名前]]` だけ。解けないなら、枝のフォルダにその名前で根を作る。
		const fromThisImport = target === null
			? !first.link.includes('/')
			: input.isRoot(target) && parentFolder(target) === index.branchFolder;
		if (fromThisImport) {
			return { kind: 'continue', name: noteName(first.link), link: `[[${first.link}]]`, existingPath: target };
		}
	}
	return newRoot(input);
}

/** 前の取り込みとみなさず、新しく取り込むときの根の名前。 */
export function newRoot(input: ImportInput): RootChoice {
	return { kind: 'new', suggested: freeName(rootNameFrom(input.index.title), input.vault) };
}

/** 決めた根の名前で、どのノートに何を足すか。 */
export function planImport(input: ImportInput, choice: RootChoice, typedName?: string): ImportPlan {
	const { index, notes, vault } = input;
	const rootName = choice.kind === 'continue' ? choice.name : rootNameFrom(typedName ?? choice.suggested);
	const rootPath = choice.kind === 'continue' && choice.existingPath !== null
		? choice.existingPath
		: joinVaultPath(index.branchFolder, `${rootName}.md`);
	const rootLink = choice.kind === 'continue' ? choice.link : `[[${rootName}]]`;
	const createRoot = !(choice.kind === 'continue' && choice.existingPath !== null);

	const parents = sceneParents(index.scenes);
	const paths = index.scenes.map((scene) => scenePath(index, scene.title));
	const firstAt = paths.map((path) => paths.indexOf(path));
	const skipped: SkippedScene[] = [];
	// 位置ごとに、木に入れるか。2 回目以降の位置は入れない。
	const kept = index.scenes.map((scene, i) => {
		const note = notes.get(paths[i]!);
		const reason: SkipReason | null = !note
			? { kind: 'missing' }
			: note.hasType && note.type !== 'issue-tree'
				? { kind: 'other-type', type: String(note.type) }
				: firstAt[i] !== i ? { kind: 'duplicate' } : null;
		if (reason) skipped.push({ name: scene.title, reason });
		return reason === null;
	});
	// 2 回目以降の位置の子は、そのノート（最初の位置）の下に入る。
	const keptAsParent = (i: number) => kept[firstAt[i]!]!;

	const childCount = new Map<string, number>();
	const writes: NoteWrite[] = [];
	const imported: string[] = [];
	index.scenes.forEach((scene, i) => {
		if (!kept[i]) return;
		let parent = parents[i] ?? null;
		let reattachedFrom: string | null = null;
		while (parent !== null && !keptAsParent(parent)) {
			reattachedFrom ??= index.scenes[parent]!.title;
			parent = parents[parent] ?? null;
		}
		const parentPath = parent === null ? null : paths[parent]!;
		const link = parentPath === null ? rootLink : shortestLink(parentPath, vault);
		const key = parentPath ?? rootPath;
		const order = ((childCount.get(key) ?? 0) + 1) * 10;
		childCount.set(key, order / 10);

		const path = paths[i]!;
		const note = notes.get(path)!;
		if (note.parent) {
			// 前の取り込みで書いた parent か。根がまだ無いときは、書いたリンクの文字列で見る。
			const { resolvedPath } = note.parent;
			const same = resolvedPath === null
				? parentPath === null && createRoot && note.parent.link !== null && nameKey(`[[${note.parent.link}]]`) === nameKey(rootLink)
				: resolvedPath === key;
			if (same) imported.push(scene.title);
			else skipped.push({ name: scene.title, reason: { kind: 'has-parent', link: note.parent.link } });
			return;
		}
		const replacesOrder = note.order === undefined || note.order === order ? null : JSON.stringify(note.order);
		writes.push({ path, name: scene.title, parent: link, order, replacesOrder, addType: !note.hasType, reattachedFrom });
	});

	const nameTaken = choice.kind === 'new' && vault.has(nameKey(rootName));
	return {
		rootName,
		rootPath,
		createRoot,
		nameTaken,
		writes,
		imported,
		skipped,
		upToDate: writes.length === 0 && !createRoot,
		canImport: !nameTaken && (writes.length > 0 || (choice.kind === 'continue' && createRoot)),
	};
}

/**
 * 根のノートの名前。「問いを子として足す」と同じ規則（docs/requirements.md の 4.1）で、接頭辞は付けない。
 * 使えない文字を空白に置き換え、NFC にそろえ、長すぎれば書記素の切れ目で切る。
 */
export function rootNameFrom(text: string): string {
	// 重なりを避けて付けた ` 2` などは、切る長さに数えない（切って消えると、また重なる）。
	const [, base = text, suffix = ''] = /^(.*?)( \d+)?$/su.exec(text.trimEnd()) ?? [];
	const replaced = base.replace(/[/\\:*?"<>|#^[\]]/g, ' ').normalize('NFC');
	const graphemes = [...new Intl.Segmenter('ja', { granularity: 'grapheme' }).segment(replaced)].map((s) => s.segment);
	// 末尾に付ける ` 99` と拡張子の分を残す。
	const budget = MAX_FILE_BYTES - new TextEncoder().encode(' 99.md').length;
	let name = '';
	let chars = 0;
	for (const grapheme of graphemes) {
		const next = name + grapheme;
		chars += [...grapheme].length;
		if (chars > MAX_NAME_CHARS || new TextEncoder().encode(next).length > budget) break;
		name = next;
	}
	name = name.trim().replace(/^\.+|\.+$/g, '').trim();
	return `${name === '' ? '問い' : name}${suffix}`;
}

/** Vault のどこにも無い名前。重なれば末尾に ` 2`、` 3` … を付ける。 */
function freeName(name: string, vault: NoteIndex): string {
	if (!vault.has(nameKey(name))) return name;
	for (let n = 2; ; n++) {
		const candidate = `${name} ${n}`;
		if (!vault.has(nameKey(candidate))) return candidate;
	}
}
