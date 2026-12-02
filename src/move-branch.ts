import { type App, getFrontMatterInfo, Notice, parseYaml } from 'obsidian';
import { type MoveKind, planMove, type PlacementWrite } from './core/branch-moves';
import type { ChildPlace } from './core/child-order';
import { isIssueTreeNote } from './core/issue-tree';
import { isRecord } from './core/longform-index';
import {
	applyPlacementKeys,
	MoveHistory,
	type MoveRecord,
	type NoteChange,
	type PlacementKeys,
	placementKeys,
	reversals,
	samePlacementKeys,
} from './core/move-history';
import type { ParentLinkForest } from './core/parent-links';
import { noteName, shortestLink } from './core/vault-links';
import type { RecentChildWrites } from './child-writes';
import { t } from './strings';
import { TreeView } from './tree-view';
import { vaultNoteIndex } from './tree-location';

/**
 * コマンド move-branch-up・move-branch-down・indent-branch・outdent-branch の checkCallback。
 * パネルが前にあればパネルで選んでいる枝を、そうでなければ開いているノートを動かす。動かせる位置のときだけ出す。
 */
export function moveBranchCheck(app: App, mover: BranchMover, kind: MoveKind): (checking: boolean) => boolean {
	return (checking) => {
		const view = app.workspace.getActiveViewOfType(TreeView);
		const path = view ? view.selectedBranch() : app.workspace.getActiveFile()?.path ?? null;
		if (path === null || !mover.canMove(path, kind)) return false;
		if (!checking) {
			void mover.move(path, kind).then((moved) => {
				if (moved) view?.showMoved(path);
			});
		}
		return true;
	};
}

/**
 * キーボードで枝を動かし、パネルの取り消し・やり直しを受ける。書くのは動かした枝と、振り直しが要るときの兄弟の
 * `parent`・`order` だけ（processFrontMatter。ほかのキーと本文には触らない）。続けて押しても、前の書き込みが
 * 終わってから、書いたばかりの値を重ねた木で次を決める（RecentChildWrites）ので、`order` が重ならない。
 */
export class BranchMover {
	private readonly history = new MoveHistory();
	private queue: Promise<unknown> = Promise.resolve();

	constructor(private readonly app: App, private readonly writes: RecentChildWrites) {}

	/** パネルとコマンドが見る木（このセッションで書いたばかりの値を重ねる）。 */
	readForest(): ReturnType<RecentChildWrites['readForest']> {
		return this.writes.readForest(this.app);
	}

	canMove(path: string, kind: MoveKind): boolean {
		return planMove(this.readForest().forest, path, kind) !== null;
	}

	/** 動かせたら true。動かせない位置（先頭で Alt+↑ など）なら何も書かずに false。 */
	move(path: string, kind: MoveKind): Promise<boolean> {
		return this.enqueue(() => this.runMove(path, kind));
	}

	/** 取り消した（やり直した）移動で動いた枝のパス。取り消せなければ null。 */
	undo(direction: 'undo' | 'redo'): Promise<string | null> {
		return this.enqueue(() => this.runUndo(direction));
	}

	private enqueue<T>(task: () => Promise<T>): Promise<T> {
		const run = this.queue.then(task);
		this.queue = run.catch(() => undefined);
		return run;
	}

	private async runMove(path: string, kind: MoveKind): Promise<boolean> {
		const { forest } = this.readForest();
		const plan = planMove(forest, path, kind);
		if (!plan) return false;
		const parentPath = plan.writes[0]?.place.parentPath;
		if (plan.renumbered && parentPath) new Notice(t.renumbering(plan.writes.length, noteName(parentPath)));
		const index = vaultNoteIndex(this.app);
		const changes: NoteChange[] = [];
		for (const write of plan.writes) {
			const before = placeIn(forest, write.path);
			const change = before && await this.writeNote(write.path, (current) => keysAfter(current, write, index), before, write.place);
			if (!change) {
				new Notice(t.moveFailed(noteName(write.path)));
				break;
			}
			changes.push(change);
		}
		// 途中で止まっても、書けた分は取り消せるように覚える。
		if (changes.length > 0) this.history.push({ moved: plan.moved, changes });
		return changes.length === plan.writes.length;
	}

	private async runUndo(direction: 'undo' | 'redo'): Promise<string | null> {
		const record = direction === 'undo' ? this.history.nextUndo() : this.history.nextRedo();
		if (!record) {
			new Notice(direction === 'undo' ? t.nothingToUndo : t.nothingToRedo);
			return null;
		}
		const steps = reversals(record, direction);
		// 1 枚でも外から書き換わっていたら、どれも書かない（半分だけ戻すと木が崩れる）。
		for (const step of steps) {
			const current = await this.readKeys(step.path);
			if (!current || !samePlacementKeys(current, step.expected)) return this.stop(t.undoChanged(noteName(step.path)));
		}
		for (const step of steps) {
			const from = direction === 'undo' ? afterOf(record, step.path) : beforeOf(record, step.path);
			const change = from && await this.writeNote(
				step.path,
				(current) => (samePlacementKeys(current, step.expected) ? step.write.keys : null),
				from,
				step.write.place,
			);
			if (!change) return this.stop(t.undoFailed(noteName(step.path)));
		}
		if (direction === 'undo') this.history.undid(record);
		else this.history.redid(record);
		new Notice(direction === 'undo' ? t.undidMove(noteName(record.moved)) : t.redidMove(noteName(record.moved)));
		return record.moved;
	}

	/** 取り消しの手順をたどれなくなったので、覚えた手をみな捨てて知らせる。 */
	private stop(message: string): null {
		this.history.clear();
		new Notice(message);
		return null;
	}

	/** ファイルの中身から読んだ `parent` と `order`。木の枝でなくなっていれば null。 */
	private async readKeys(path: string): Promise<PlacementKeys | null> {
		const file = this.app.vault.getFileByPath(path);
		if (!file) return null;
		try {
			const frontmatter: unknown = parseYaml(getFrontMatterInfo(await this.app.vault.read(file)).frontmatter);
			return isRecord(frontmatter) && isBranch(frontmatter) ? placementKeys(frontmatter) : null;
		} catch {
			return null;
		}
	}

	/**
	 * 1 枚のノートの `parent`・`order` を next の返す値にする。next が null を返す（書く値が決まらない）か、
	 * 木の枝でなくなっていれば書かない。processFrontMatter は何も変えなくてもファイルを書き直すので、先に中身を読んで外す。
	 */
	private async writeNote(
		path: string,
		next: (current: PlacementKeys) => PlacementKeys | null,
		from: ChildPlace,
		to: ChildPlace,
	): Promise<NoteChange | null> {
		const file = this.app.vault.getFileByPath(path);
		const current = await this.readKeys(path);
		if (!file || !current || next(current) === null) return null;
		const cached = this.writes.cachedPlace(this.app, path);
		let change = null as NoteChange | null;
		try {
			await this.app.fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
				if (!isBranch(frontmatter)) return;
				const before = placementKeys(frontmatter);
				const after = next(before);
				if (!after) return;
				applyPlacementKeys(frontmatter, after);
				change = { path, before: { keys: before, place: from }, after: { keys: placementKeys(frontmatter), place: to } };
			});
		} catch (error) {
			console.error(`IssueTree: could not move ${path}`, error);
			return null;
		}
		if (change) this.writes.record(path, to, cached);
		return change;
	}
}

/** 書いた後の `parent` と `order`。親を変えるときだけ、新しい親への一意に解ける最短のリンクを書く。 */
function keysAfter(current: PlacementKeys, write: PlacementWrite, index: ReturnType<typeof vaultNoteIndex>): PlacementKeys {
	return {
		parent: write.writesParent ? shortestLink(write.place.parentPath, write.path, index) : current.parent,
		order: write.place.order ?? undefined,
	};
}

/** 木の中のそのノートの今の居場所。 */
function placeIn(forest: ParentLinkForest, path: string): ChildPlace | null {
	const place = forest.place(path);
	if (place?.kind !== 'branch') return null;
	const parentPath = place.trail[place.trail.length - 2]?.path ?? place.tree.rootPath;
	const self = forest.children(parentPath).find((child) => child.path === path);
	return self ? { parentPath, order: self.order } : null;
}

function beforeOf(record: MoveRecord, path: string): ChildPlace | null {
	return record.changes.find((change) => change.path === path)?.before.place ?? null;
}

function afterOf(record: MoveRecord, path: string): ChildPlace | null {
	return record.changes.find((change) => change.path === path)?.after.place ?? null;
}

function isBranch(frontmatter: Record<string, unknown>): boolean {
	return isIssueTreeNote(frontmatter) && frontmatter.root !== true;
}
