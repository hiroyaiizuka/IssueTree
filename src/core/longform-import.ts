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
	/** frontmatter に `longform:` を持つ（どれかの Longform の索引）。索引には書かない。 */
	isLongformIndex: boolean;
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
		| { kind: 'duplicate' }
		/** scenes に索引のノートそのものが載っている。索引には書かない。 */
		| { kind: 'index' };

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
 * 根の名前を決める。根の直下に入るノート（根の段のノートと、飛ばすノートの下から上がってくるノート）の parent を見る。
 * そのどれかが枝のフォルダの根のノートに解ければ、その根の続き。どれも解けず、みな同じフォルダの無いリンク T なら、
 * 根を作る前に止まった取り込みの続き（根の名前は T）。どちらでもなければ新しく取り込む。
 */
export function chooseRoot(input: ImportInput): RootChoice {
	const { index, notes } = input;
	const parents = sceneParents(index.scenes);
	const paths = index.scenes.map((scene) => scenePath(index, scene.title));
	const skips = paths.map((path, i) => skipReason(path === index.indexPath, notes.get(path), paths.indexOf(path) !== i) !== null);
	const underRoot = (i: number): boolean => {
		for (let parent = parents[i] ?? null; parent !== null; parent = parents[parent] ?? null) {
			if (!skips[parent]) return false;
		}
		return true;
	};
	const links = paths
		.filter((_, i) => !skips[i] && underRoot(i))
		.flatMap((path) => {
			const parent = notes.get(path)?.parent;
			return parent?.link ? [{ link: parent.link, resolvedPath: parent.resolvedPath }] : [];
		});

	// 枝のフォルダの根を指すノートが 1 枚でもあれば、その根の続き。手で付けた親の下から上がったノートも拾うため、全部の位置を見る。
	const existing = paths
		.filter((_, i) => !skips[i])
		.map((path) => notes.get(path)?.parent)
		.find((parent) => parent?.link && parent.resolvedPath !== null
			&& input.isRoot(parent.resolvedPath) && parentFolder(parent.resolvedPath) === index.branchFolder);
	if (existing?.link && existing.resolvedPath !== null) {
		return { kind: 'continue', name: noteName(existing.link), link: `[[${existing.link}]]`, existingPath: existing.resolvedPath };
	}
	// 前の取り込みが書くのは、フォルダの無い `[[根の名前]]` だけ。
	const [first] = links;
	if (first && !first.link.includes('/')
		&& links.every(({ link, resolvedPath }) => resolvedPath === null && nameKey(link) === nameKey(first.link))) {
		return { kind: 'continue', name: noteName(first.link), link: `[[${first.link}]]`, existingPath: null };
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
	const firstOf = new Map<string, number>();
	paths.forEach((path, i) => {
		if (!firstOf.has(path)) firstOf.set(path, i);
	});
	const firstAt = paths.map((path) => firstOf.get(path)!);
	const skipped: SkippedScene[] = [];
	// 位置ごとに、木に入れるか。2 回目以降の位置は入れない。
	const kept = index.scenes.map((scene, i) => {
		const reason = skipReason(paths[i] === index.indexPath, notes.get(paths[i]!), firstAt[i] !== i);
		if (reason) skipped.push({ name: scene.title, reason });
		return reason === null;
	});
	// 手で付けた別の親を持つノートは、この取り込みの木に入らないので、その子の親にしない。
	const foreignParent = new Set<number>();
	// 2 回目以降の位置の子は、そのノート（最初の位置）の下に入る。scenes では親が子より前にあるので、親の分は決まっている。
	const keptAsParent = (i: number) => kept[firstAt[i]!]! && !foreignParent.has(firstAt[i]!);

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
		const link = parentPath === null ? rootLink : shortestLink(parentPath, paths[i]!, vault);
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
			else {
				foreignParent.add(i);
				skipped.push({ name: scene.title, reason: { kind: 'has-parent', link: note.parent.link } });
			}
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

/** そのノートを書かずに飛ばす理由。飛ばさないなら null。 */
function skipReason(isIndex: boolean, note: SceneNote | undefined, repeated: boolean): SkipReason | null {
	if (isIndex || note?.isLongformIndex) return { kind: 'index' };
	if (!note) return { kind: 'missing' };
	if (note.hasType && note.type !== 'issue-tree') return { kind: 'other-type', type: String(note.type) };
	return repeated ? { kind: 'duplicate' } : null;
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
	// 末尾の番号（無ければ、後で付けうる ` 99`）と拡張子の分を残す。
	const encoder = new TextEncoder();
	const budget = MAX_FILE_BYTES - encoder.encode(`${suffix === '' ? ' 99' : suffix}.md`).length;
	let name = '';
	let chars = 0;
	let bytes = 0;
	for (const grapheme of graphemes) {
		chars += [...grapheme].length;
		bytes += encoder.encode(grapheme).length;
		if (chars > MAX_NAME_CHARS || bytes > budget) break;
		name += grapheme;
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
