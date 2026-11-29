// Vault の中のパスとリンクの文字列の比べ方。Obsidian と同じく、大文字と小文字を区別せず NFC にそろえ、
// リンクの文字列をパスの末尾として比べる（docs/architecture.md の「リンクの解き方」）。

/** ノートの名前（拡張子なし）の比べ方の鍵 → その名前のノートのパス。 */
export type NoteIndex = ReadonlyMap<string, readonly string[]>;

export function nameKey(text: string): string {
	return text.normalize('NFC').toLowerCase();
}

export function noteName(path: string): string {
	return withoutExtension(path.slice(path.lastIndexOf('/') + 1));
}

export function parentFolder(path: string): string {
	const slash = path.lastIndexOf('/');
	return slash === -1 ? '' : path.slice(0, slash);
}

export function indexNotes(paths: Iterable<string>): NoteIndex {
	const index = new Map<string, string[]>();
	for (const path of paths) {
		const key = nameKey(noteName(path));
		const list = index.get(key);
		if (list) list.push(path);
		else index.set(key, [path]);
	}
	return index;
}

/**
 * リンクの文字列が当たりうるノート。リンクの文字列（相対パスなら fromPath のフォルダから直したもの）が
 * パスの末尾として一致するノートを返す。完全なパス（Vault の根から。フォルダつきのリンクは fromPath のフォルダからも）と
 * 一致するノートがあれば、Obsidian はそれに解くので、それだけを返す（両方にあれば 2 枚）。
 */
export function linkTargets(link: string, fromPath: string, index: NoteIndex): string[] {
	const target = nameKey(vaultLinkpath(link, fromPath));
	const folder = nameKey(parentFolder(fromPath));
	// フォルダつきのリンクは、リンクを持つノートのフォルダからのパスとしても読める。名前だけのリンクは末尾の一致で数える。
	const besideSource = target.includes('/') && folder !== '' ? `${folder}/${target}` : target;
	const candidates = index.get(target.slice(target.lastIndexOf('/') + 1)) ?? [];
	const exact = candidates.filter((path) => {
		const key = nameKey(withoutExtension(path));
		return key === target || key === besideSource;
	});
	if (exact.length > 0) return exact;
	return candidates.filter((path) => nameKey(withoutExtension(path)).endsWith(`/${target}`));
}

/** リンクの文字列が Vault の 2 枚以上のノートに当たりうる。 */
export function isAmbiguousLink(link: string, fromPath: string, index: NoteIndex): boolean {
	return linkTargets(link, fromPath, index).length > 1;
}

/**
 * Obsidian の設定によらず、fromPath のノートからそのノートに一意に解ける最短の wikilink。同じ名前が無ければ `[[名前]]`、
 * あれば 1 枚に決まるまでフォルダを足す。足しきった完全なパスは必ず 1 枚に決まる。
 */
export function shortestLink(path: string, fromPath: string, index: NoteIndex): string {
	const segments = withoutExtension(path).split('/');
	for (let start = segments.length - 1; start > 0; start--) {
		const linkpath = segments.slice(start).join('/');
		const targets = linkTargets(linkpath, fromPath, index);
		if (targets.length === 1 && targets[0] === path) return `[[${linkpath}]]`;
	}
	return `[[${segments.join('/')}]]`;
}

/** リンクの文字列を Vault の中のパス（拡張子なし）に直す。`./`・`../` で始まるものだけを相対パスとして読む。 */
function vaultLinkpath(link: string, fromPath: string): string {
	const path = withoutExtension(link.replace(/\\/g, '/'));
	if (!path.startsWith('./') && !path.startsWith('../')) return path.replace(/^\/+/, '');
	const segments = parentFolder(fromPath).split('/').filter((segment) => segment !== '');
	for (const segment of path.split('/')) {
		if (segment === '..') segments.pop();
		else if (segment !== '.' && segment !== '') segments.push(segment);
	}
	return segments.join('/');
}

function withoutExtension(path: string): string {
	return path.replace(/\.md$/i, '');
}
