import { type App, Notice } from 'obsidian';
import { type DropTarget, type MovePlan, type MoveKind, planDrop, planMove, type PlacementWrite } from './core/branch-moves';
import { type ChildPlace, numericOrder } from './core/child-order';
import { cachedPlaceKey } from './core/recent-writes';
import { isBranchNote, isIssueTreeNote } from './core/issue-tree';
import {
	applyPlacementKeys,
	MoveHistory,
	type NoteChange,
	type PlacementKeys,
	placementKeys,
	reversals,
	samePlacementKeys,
} from './core/move-history';
import { type NoteIndex, noteName, shortestLink } from './core/vault-links';
import type { RecentChildWrites } from './child-writes';
import { t } from './strings';
import { TreeView } from './tree-view';
import { readDiskFrontmatter, vaultNoteIndex } from './tree-location';
import type { ParentLinkForest } from './core/parent-links';

/**
 * コマンド move-branch-up・move-branch-down・indent-branch・outdent-branch の checkCallback。
 * パネルが前にあればパネルで選んでいる枝を、そうでなければ開いているノートを動かす。動かせる位置のときだけ出す。
 */
export function moveBranchCheck(app: App, mover: BranchMover, kind: MoveKind): (checking: boolean) => boolean {
	return (checking) => {
		// パネルは組んだ木を持っているので、コマンドの一覧を開くたびに Vault 全体を読み直さない。
		const view = app.workspace.getActiveViewOfType(TreeView);
		if (view) {
			if (!view.canMoveSelected(kind)) return false;
			if (!checking) void view.moveSelected(kind);
			return true;
		}
		const file = app.workspace.getActiveFile();
		if (!file || !isIssueTreeNote(app.metadataCache.getFileCache(file)?.frontmatter) || !mover.canMove(file.path, kind)) return false;
		if (!checking) void mover.move(file.path, kind);
		return true;
	};
}

/**
 * キーボードとドラッグで枝を動かし、パネルの取り消し・やり直しを受ける。書くのは動かした枝と、振り直しが要るときの兄弟の
 * `parent`・`order` だけ（processFrontMatter。ほかのキーと本文には触らない）。続けて押しても、前の書き込みが
 * 終わってから、書いたばかりの値を重ねた木で次を決める（RecentChildWrites）ので、`order` が重ならない。
 */
export class BranchMover {
	private readonly history = new MoveHistory();
	private queue: Promise<unknown> = Promise.resolve();
	private checking: ParentLinkForest | null = null;

	constructor(private readonly app: App, private readonly writes: RecentChildWrites) {}

	/** 書いたばかりの値を時間で忘れたときに呼ぶ（パネルが木を組み直す）。返す関数で外す。 */
	onWritesExpire(listener: () => void): () => void {
		return this.writes.onExpire(listener);
	}

	/** パネルとコマンドが見る木（このセッションで書いたばかりの値を重ねる）。 */
	readForest(): ReturnType<RecentChildWrites['readForest']> {
		return this.writes.readForest(this.app);
	}

	/** コマンドの一覧を開くと 4 つのコマンドが続けて聞くので、同じ一続きの処理の中では組んだ木を使い回す。 */
	canMove(path: string, kind: MoveKind): boolean {
		return planMove(this.checkingForest(), path, kind) !== null;
	}

	/** ドラッグ中、パネルが組み直しを待っている間に、落とせる所かを聞く。 */
	canDrop(path: string, target: DropTarget): boolean {
		return planDrop(this.checkingForest(), path, target) !== null;
	}

	private checkingForest(): ParentLinkForest {
		if (!this.checking) {
			this.checking = this.readForest().forest;
			window.setTimeout(() => (this.checking = null));
		}
		return this.checking;
	}

	/** 1 枚でも書いたら true。動かせない位置（先頭で Alt+↑ など）なら何も書かずに false。 */
	move(path: string, kind: MoveKind): Promise<boolean> {
		return this.enqueue(() => this.runPlan((forest) => planMove(forest, path, kind)));
	}

	/** ドラッグで落とした枝を、キーボードと同じ規則で書く。落とせない所（自分の子孫の中・今と同じ位置）なら何も書かずに false。 */
	drop(path: string, target: DropTarget): Promise<boolean> {
		return this.enqueue(() => this.runPlan((forest) => planDrop(forest, path, target)));
	}

	/**
	 * 取り消した（やり直した）移動で動いた枝のパス。取り消せなければ null。shown は、その枝が今パネルに出ている木にあるか
	 * （前の移動を書き終えてから確かめる。見えない木のノートは書き換えない）。
	 */
	undo(direction: 'undo' | 'redo', shown: (path: string) => boolean): Promise<string | null> {
		return this.enqueue(() => this.runUndo(direction, shown));
	}

	private enqueue<T>(task: () => Promise<T>): Promise<T> {
		const run = this.queue.then(task);
		this.queue = run.catch(() => undefined);
		return run;
	}

	/** 前の書き込みを終えてから、書いたばかりの値を重ねた木で計画し直して書く。 */
	private async runPlan(planFor: (forest: ParentLinkForest) => MovePlan | null): Promise<boolean> {
		const plan = planFor(this.readForest().forest);
		if (!plan) return false;
		// 振り直しを途中で止めて木が崩れないよう、書く前にみな今も木の枝で、`order` が計画のときのままかを確かめる
		// （cache が外の書き換えに追いついていなければ、計画が古い）。
		const current = await Promise.all(plan.writes.map((write) => this.readKeys(write.path)));
		const changed = plan.writes.find((write, i) => {
			const keys = current[i];
			return !keys || numericOrder(keys.order) !== write.from.order;
		});
		if (changed) {
			new Notice(t.moveFailed(noteName(changed.path)));
			return false;
		}
		const parentPath = plan.writes[0]?.place.parentPath;
		if (plan.renumbered && parentPath) new Notice(t.renumbering(plan.writes.length, noteName(parentPath)));
		const index = vaultNoteIndex(this.app);
		const changes: NoteChange[] = [];
		for (const write of plan.writes) {
			const change = await this.writeNote(write.path, (current) => keysAfter(current, write, index), write.from, write.place, index);
			if (!change) {
				new Notice(t.moveFailed(noteName(write.path)));
				break;
			}
			changes.push(change);
		}
		// 途中で止まっても、書けた分は取り消せるように覚え、パネルに見せる。
		if (changes.length > 0) this.history.push({ moved: plan.moved, changes });
		return changes.length > 0;
	}

	private async runUndo(direction: 'undo' | 'redo', shown: (path: string) => boolean): Promise<string | null> {
		const record = direction === 'undo' ? this.history.nextUndo() : this.history.nextRedo();
		if (!record) {
			new Notice(direction === 'undo' ? t.nothingToUndo : t.nothingToRedo);
			return null;
		}
		if (!shown(record.moved)) {
			new Notice(t.undoInOtherTree(noteName(record.moved)));
			return null;
		}
		const steps = reversals(record, direction);
		const index = vaultNoteIndex(this.app);
		// 1 枚でも外から書き換わっていたら、どれも書かない（半分だけ戻すと木が崩れる）。
		const current = await Promise.all(steps.map((step) => this.readKeys(step.path)));
		const changed = steps.find((step, i) => {
			const keys = current[i];
			return !keys || !samePlacementKeys(keys, step.expected);
		});
		if (changed) return this.stop(t.undoChanged(noteName(changed.path)));
		for (const step of steps) {
			const change = await this.writeNote(
				step.path,
				(current) => (samePlacementKeys(current, step.expected) ? step.write.keys : null),
				step.from,
				step.write.place,
				index,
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
		const frontmatter = file && await readDiskFrontmatter(this.app, file);
		return frontmatter && isBranchNote(frontmatter) ? placementKeys(frontmatter) : null;
	}

	/** 1 枚のノートの `parent`・`order` を next の返す値にする。next が null を返すか、木の枝でなくなっていれば書かない。 */
	private async writeNote(
		path: string,
		next: (current: PlacementKeys) => PlacementKeys | null,
		from: ChildPlace,
		to: ChildPlace,
		index: NoteIndex,
	): Promise<NoteChange | null> {
		// 呼ぶ前に readKeys で今も木の枝かを確かめておく（processFrontMatter は何も変えなくてもファイルを書き直す）。
		const file = this.app.vault.getFileByPath(path);
		if (!file) return null;
		const cached = this.writes.cachedPlace(this.app, path, index);
		let change = null as NoteChange | null;
		let undoRecord: (() => void) | null = null;
		try {
			await this.app.fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
				if (!isBranchNote(frontmatter)) return;
				const before = placementKeys(frontmatter);
				const after = next(before);
				if (!after) return;
				applyPlacementKeys(frontmatter, after);
				change = { path, before: { keys: before, place: from }, after: { keys: placementKeys(frontmatter), place: to } };
				// ファイルに書く前に覚える。書いている間は cache がそのノートを持たないので、その間に木を組んでも枝が消えない。
				undoRecord = this.writes.record(path, to, [cached, cachedPlaceKey(from.parentPath, from.order)]);
			});
		} catch (error) {
			console.error(`IssueTree: could not move ${path}`, error);
			(undoRecord as (() => void) | null)?.();
			return null;
		}
		return change;
	}
}

/** 書いた後の `parent` と `order`。親を変えるときだけ、新しい親への一意に解ける最短のリンクを書く。 */
function keysAfter(current: PlacementKeys, write: PlacementWrite, index: NoteIndex): PlacementKeys {
	return {
		parent: write.writesParent ? shortestLink(write.place.parentPath, write.path, index) : current.parent,
		order: write.place.order ?? undefined,
	};
}
