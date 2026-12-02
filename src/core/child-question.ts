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
	/** 長すぎて問いの文を切った。全文は本文の先頭に残す（childQuestionNote の question）。 */
	truncated: boolean;
}

/**
 * 問いの文から、まだ使われていないノートの名前を作る。isTaken は拡張子なしの名前を受け、
 * Vault のどこかに同じ名前（大文字と小文字・NFC と NFD の違いは同じとみなす）があれば true を返す。
 */
export function childQuestionName(question: string, isTaken: (name: string) => boolean): ChildQuestionName {
	// NFC → 置き換え → 続く空白を 1 つに → 先頭を落とす → 切る → 末尾を落とす、の順。NFC を置き換えより先にするのは、
	// `<` と結合文字の U+0338 が ≮ にまとまる前に `<` だけを空白にして、結合文字を 1 つ残さないため
	// （置き換えは空白を入れるだけなので、後で NFC にしても何もまとまらない）。
	// 先頭の空白と `.` はどのみち落とすので、切る前に落として 80 文字に数えない。
	const body = withoutControlCharacters(question.normalize('NFC').replace(UNSAFE_CHARACTERS, ' ').replace(PATH_SPACES, ' '))
		.replace(/ {2,}/g, ' ')
		.replace(LEADING_TRIM, '');
	for (let n = 1; ; n++) {
		const suffix = n === 1 ? '' : ` ${n}`;
		const { fitted, truncated } = fitQuestion(body, suffix);
		const name = `${QUESTION_PREFIX}${fitted}${suffix}`;
		if (!isTaken(name)) return { name, numbered: n > 1, truncated };
	}
}

/** 本文の先頭に残す問いの全文。1 行にそろえ（続く改行や制御文字は空白 1 つ）、NFC にし、前後の空白を落とす。 */
export function questionLine(question: string): string {
	let line = '';
	let afterControl = false;
	for (const char of question) {
		const control = isControlCharacter(char);
		if (!(control && afterControl)) line += control ? ' ' : char;
		afterControl = control;
	}
	return line.normalize('NFC').trim();
}

const LEADING_TRIM = /^[\s.]+/;
// 末尾の `.md` も落とす（残すと `….md.md` になり、名前からリンクを引くときに拡張子が 1 つ余る）。
const TRAILING_TRIM = /(?:[\s.]|\.md)+$/i;
/** 名前の後ろの残り全体が、末尾で落とす文字だけでできている（先頭から 1 回なめるので、長い文でも線形）。 */
const ONLY_TRIMMED = /^(?:[\s.]|\.md)*$/i;

/**
 * 書記素の切れ目で、80 文字（コードポイント。取り込みの根の名前と AI への束の規則と同じ数え方）以内かつ
 * ファイル名全体が 255 バイト以内になるまで切り、末尾の空白と `.` と `.md` を落とす。
 */
function fitQuestion(body: string, suffix: string): { fitted: string; truncated: boolean } {
	let bytesLeft = MAX_FILE_NAME_BYTES - byteLength(`${QUESTION_PREFIX}${suffix}${EXTENSION}`);
	let charsLeft = MAX_QUESTION_LENGTH;
	let fitted = '';
	for (const { segment } of graphemes.segment(body)) {
		const bytes = byteLength(segment);
		const chars = [...segment].length;
		if (bytes > bytesLeft || chars > charsLeft) break;
		fitted += segment;
		bytesLeft -= bytes;
		charsLeft -= chars;
	}
	const rest = body.slice(fitted.length);
	// 切り目が末尾の `.md` の `.m` と `d` の間に当たったら、`.m` も落とす（名前に `.m` を残さない）。
	const cutInsideExtension = /\.m$/i.test(fitted) && /^d/i.test(rest) && ONLY_TRIMMED.test(rest.slice(1));
	const trimmed = (cutInsideExtension ? fitted.slice(0, -2) : fitted).replace(TRAILING_TRIM, '');
	// 名前の後ろに残る全体が、どのみち落とす空白・`.`・`.md` だけなら、切ったとは言わない
	// （切り目が `.md` の途中に当たっても、切らなかったときと同じ名前になる）。
	return { fitted: trimmed || EMPTY_QUESTION, truncated: !ONLY_TRIMMED.test(body.slice(trimmed.length)) };
}

/** 貼り付けたタブなどの制御文字も、ファイル名に使えない OS があるので空白にする。 */
function withoutControlCharacters(text: string): string {
	return Array.from(text, (char) => (isControlCharacter(char) ? ' ' : char)).join('');
}

function isControlCharacter(char: string): boolean {
	const code = char.codePointAt(0) ?? 0;
	return code < 0x20 || code === 0x7f;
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
	/** 名前で問いの文を切ったときだけ、本文の先頭に残す全文（questionLine）。切らなかったら null。 */
	question: string | null;
}

/** 新しい子のノートの中身。契約で「判断根拠にしない」既定値を書き、当たりのキーは書かない（#33）。 */
export function childQuestionNote({ parent, order, updated, question }: ChildQuestionNote): string {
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
		...(question === null ? [] : [question, '']),
		'## 根拠',
		'',
		'## 答え合わせ',
		'',
		'## 次にやること',
		'',
	].join('\n');
}
