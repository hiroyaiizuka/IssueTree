// 「問いを子として足す」で作るノートの名前と中身（docs/requirements.md の 4.1「問いを子として足す」）。

export const QUESTION_PREFIX = '問い - ';
const EXTENSION = '.md';
const MAX_FILE_NAME_BYTES = 255;
const MAX_QUESTION_LENGTH = 80;
const EMPTY_QUESTION = '問い';

/** OS がファイル名に使えない文字と、Obsidian のリンクを壊す文字。 */
const UNSAFE_CHARACTERS = /[/\\:*?"<>|#^[\]]/g;
/** Obsidian の normalizePath が空白に直す文字。先に直しておき、重なりの判定と実際のパスを揃える。 */
const PATH_SPACES = /[\u00A0\u202F]/g;

const encoder = new TextEncoder();
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

export interface ChildQuestionName {
	/** 拡張子なしのノートの名前。 */
	name: string;
	/** 同じ名前があったので ` 2` などを付けた。 */
	numbered: boolean;
}

/**
 * 問いの文から、まだ使われていないノートの名前を作る。isTaken は拡張子なしの名前を受け、
 * Vault のどこかに同じ名前（大文字と小文字・NFC と NFD の違いは同じとみなす）があれば true を返す。
 */
export function childQuestionName(question: string, isTaken: (name: string) => boolean): ChildQuestionName {
	const text = withoutControlCharacters(question.normalize('NFC').replace(UNSAFE_CHARACTERS, ' ').replace(PATH_SPACES, ' '));
	for (let n = 1; ; n++) {
		const suffix = n === 1 ? '' : ` ${n}`;
		const name = `${QUESTION_PREFIX}${fitQuestion(text, suffix)}${suffix}`;
		if (!isTaken(name)) return { name, numbered: n > 1 };
	}
}

/**
 * 書記素の切れ目で、80 文字（コードポイント。取り込みの根の名前と AI への束の規則と同じ数え方）以内かつ
 * ファイル名全体が 255 バイト以内になるまで切り、前後の空白と `.` を落とす。
 */
function fitQuestion(text: string, suffix: string): string {
	let bytesLeft = MAX_FILE_NAME_BYTES - byteLength(`${QUESTION_PREFIX}${suffix}${EXTENSION}`);
	let charsLeft = MAX_QUESTION_LENGTH;
	let fitted = '';
	for (const { segment } of graphemes.segment(text)) {
		const bytes = byteLength(segment);
		const chars = [...segment].length;
		if (bytes > bytesLeft || chars > charsLeft) break;
		fitted += segment;
		bytesLeft -= bytes;
		charsLeft -= chars;
	}
	// 末尾の `.md` も落とす（残すと `….md.md` になり、名前からリンクを引くときに拡張子が 1 つ余る）。
	return fitted.replace(/^[\s.]+|(?:[\s.]|\.md)+$/gi, '') || EMPTY_QUESTION;
}

/** 貼り付けたタブなどの制御文字も、ファイル名に使えない OS があるので空白にする。 */
function withoutControlCharacters(text: string): string {
	return Array.from(text, (char) => {
		const code = char.codePointAt(0) ?? 0;
		return code < 0x20 || code === 0x7f ? ' ' : char;
	}).join('');
}

function byteLength(text: string): number {
	return encoder.encode(text).length;
}

export interface ChildQuestionNote {
	/** 親への一意に解けるリンク（`[[…]]`）。 */
	parent: string;
	/** 末尾に入れる規則の答え。null なら書かない。 */
	order: number | null;
	/** 今日（利用者の時間帯）の `YYYY-MM-DD`。 */
	updated: string;
}

/** 新しい子のノートの中身。契約で「判断根拠にしない」既定値を書き、当たりのキーは書かない（#33）。 */
export function childQuestionNote({ parent, order, updated }: ChildQuestionNote): string {
	return [
		'---',
		'type: issue-tree',
		'status: draft',
		'canonical: false',
		'normative: false',
		`updated: ${updated}`,
		// JSON の文字列は YAML の二重引用符の文字列としてそのまま読める。
		`parent: ${JSON.stringify(parent)}`,
		...(order === null ? [] : [`order: ${order}`]),
		'---',
		'',
		'## 根拠',
		'',
		'## 答え合わせ',
		'',
		'## 次にやること',
		'',
	].join('\n');
}
