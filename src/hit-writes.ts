import { type App, Notice, type TFile } from 'obsidian';
import { isBranchNote } from './core/issue-tree';
import { sameValue } from './core/move-history';
import { applyHitWrite, applyKeys, type HitRecord, type HitWrite } from './core/start-testing';
import { type AppendedLine, appendSectionLine, removeAppendedLine, VERDICT_LOG_HEADING } from './core/verdict-log';
import { noteName } from './core/vault-links';
import { t } from './strings';
import { today } from './today';
import { readDiskFrontmatter } from './tree-location';

// 当たりと状態の書き込み。frontmatter（`hypothesis`・`verdict`・`updated`）を processFrontMatter で先に書き、
// 本文の `## 答え合わせ` への 1 行を vault.process で後に足す。本文が書けなくても frontmatter は戻さず、そのことを知らせる
// （状態は利用者の押した手のとおりで、記録の 1 行だけが欠ける。欠けたことは Notice で分かる）。

/** path の枝に write を書き、取り消しに積む手を返す。書けなければ知らせて null。木の枝かは呼ぶ側が確かめる。 */
export async function writeHit(app: App, path: string, write: HitWrite): Promise<HitRecord | null> {
	const name = noteName(path);
	const file = app.vault.getFileByPath(path);
	// processFrontMatter は何も変えなくてもファイルを書き直すので、書ける枝かを先にファイルの中身で確かめる。
	const current = file && await readDiskFrontmatter(app, file);
	if (!file || !current || !isBranchNote(current) || !applyHitWrite(structuredClone(current), write, today())) {
		new Notice(t.hitChanged(name));
		return null;
	}
	let written = null as ReturnType<typeof applyHitWrite>;
	try {
		await app.fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
			if (isBranchNote(frontmatter)) written = applyHitWrite(frontmatter, write, today());
		});
	} catch (error) {
		console.error(`IssueTree: could not write the hypothesis keys of ${path}`, error);
		new Notice(t.hitWriteFailed(name));
		return null;
	}
	if (!written) {
		new Notice(t.hitChanged(name));
		return null;
	}
	const appended = written.logLine === null ? null : await appendLog(app, file, written.logLine);
	if (written.logLine !== null && !appended) new Notice(t.logLineFailed(name));
	return { kind: 'hit', path, changes: written.changes, appended };
}

/**
 * 取り消し（やり直し）で書き戻す。今の値が書いた後（やり直しなら前）と違う・足した行が節の末尾にそのまま無いなら、
 * 何も書かずに 'changed'。書き戻した後に覚えておく手を返す（やり直しで足し直した行は、足した場所が変わりうる）。
 * 書くときと同じく frontmatter を先に戻し、本文の 1 行を消せない（足せない）ときは frontmatter を戻したまま知らせ、
 * 行の無い手として覚える（次のやり直し・取り消しで、その行に触らない）。
 */
export async function revertHit(app: App, record: HitRecord, direction: 'undo' | 'redo'): Promise<HitRecord | 'changed' | 'failed'> {
	const [expected, write] = direction === 'undo' ? ['after', 'before'] as const : ['before', 'after'] as const;
	const matches = (frontmatter: Record<string, unknown>) => isBranchNote(frontmatter)
		&& record.changes.every((change) => sameValue(frontmatter[change.key], change[expected]));
	const file = app.vault.getFileByPath(record.path);
	if (!file) return 'changed';
	try {
		const current = await readDiskFrontmatter(app, file);
		if (!current || !matches(current)) return 'changed';
		if (direction === 'undo' && record.appended && removeAppendedLine(await app.vault.read(file), record.appended) === null) return 'changed';
		let applied = false;
		await app.fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
			if (!matches(frontmatter)) return;
			applyKeys(frontmatter, record.changes, write);
			applied = true;
		});
		if (!applied) return 'changed';
	} catch (error) {
		console.error(`IssueTree: could not write the hypothesis keys of ${record.path} back`, error);
		return 'failed';
	}
	const added = record.appended;
	if (!added) return record;
	if (direction === 'redo') {
		const appended = await appendLog(app, file, added.line);
		if (!appended) new Notice(t.logLineFailed(noteName(record.path)));
		return { ...record, appended };
	}
	let removed = false;
	try {
		await app.vault.process(file, (content) => {
			const next = removeAppendedLine(content, added);
			removed = next !== null;
			return next ?? content;
		});
	} catch (error) {
		console.error(`IssueTree: could not remove the line added to ${record.path}`, error);
	}
	if (removed) return record;
	new Notice(t.logLineKept(noteName(record.path)));
	return { ...record, appended: null };
}

/** 本文の `## 答え合わせ` の末尾に line を足す。足せなければ null。 */
async function appendLog(app: App, file: TFile, line: string): Promise<AppendedLine | null> {
	let appended = null as AppendedLine | null;
	try {
		await app.vault.process(file, (content) => {
			const result = appendSectionLine(content, VERDICT_LOG_HEADING, line);
			appended = result.appended;
			return result.text;
		});
	} catch (error) {
		console.error(`IssueTree: could not add a line to ## ${VERDICT_LOG_HEADING} of ${file.path}`, error);
		return null;
	}
	return appended;
}
