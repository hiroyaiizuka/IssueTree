import { type App, Notice } from 'obsidian';
import { type DropTarget, type MovePlan, type MoveKind, type MoveScope, planDrop, planMove, type PlacementWrite } from './core/branch-moves';
import { type ChildPlace, numericOrder } from './core/child-order';
import { cachedPlaceKey } from './core/recent-writes';
import { applyFocus, type FocusRecord, focusReversal, toggledFocus } from './core/focus';
import { isBranchNote, isIssueTreeNote } from './core/issue-tree';
import { canStartTesting, type HitRecord, type HitWrite } from './core/start-testing';
import { readHitKeys } from './core/hit-keys';
import {
	applyPlacementKeys,
	MoveHistory,
	type MoveRecord,
	type NoteChange,
	type PanelRecord,
	type PlacementKeys,
	placementKeys,
	recordSubject,
	reversals,
	samePlacementKeys,
	sameValue,
} from './core/move-history';
import { type NoteIndex, noteName, shortestLink } from './core/vault-links';
import type { RecentChildWrites } from './child-writes';
import { revertHit, writeHit } from './hit-writes';
import { t } from './strings';
import { today } from './today';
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
 * コマンド toggle-focus の checkCallback。パネルが前にあればパネルで選んでいる枝を、そうでなければ開いているノートの★を
 * 付け外しする。木の枝（根を除く）のときだけ出す。
 */
export function toggleFocusCheck(app: App, mover: BranchMover): (checking: boolean) => boolean {
	return (checking) => {
		const view = app.workspace.getActiveViewOfType(TreeView);
		if (view) {
			if (view.selectedBranch() === null) return false;
			if (!checking) void view.toggleSelectedFocus();
			return true;
		}
		const file = app.workspace.getActiveFile();
		if (!file || !isBranchNote(app.metadataCache.getFileCache(file)?.frontmatter) || !mover.inTree(file.path)) return false;
		if (!checking) void mover.toggleFocus(file.path);
		return true;
	};
}

/**
 * コマンド start-testing の checkCallback。パネルが前にあればパネルで選んでいる枝を、そうでなければ開いているノートを
 * 検証中にする。木の枝（根を除く）で、当たりがあり、状態が `open`・`hit`・`miss` のときだけ出す。
 */
export function startTestingCheck(app: App, mover: BranchMover): (checking: boolean) => boolean {
	return (checking) => {
		const view = app.workspace.getActiveViewOfType(TreeView);
		const path = view ? view.selectedBranch() : app.workspace.getActiveFile()?.path ?? null;
		if (path === null) return false;
		const frontmatter = app.metadataCache.getCache(path)?.frontmatter;
		if (!isBranchNote(frontmatter) || !canStartTesting(readHitKeys(frontmatter, today()))) return false;
		if (!view && !mover.inTree(path)) return false;
		if (!checking) void mover.writeHit(path, { startTesting: true });
		return true;
	};
}

/**
 * キーボードとドラッグで枝を動かし、★を付け外しし、当たりと状態を書き、パネルの取り消し・やり直しを受ける。書くのは動かした枝と、振り直しが
 * 要るときの兄弟の `parent`・`order`、★ならその枝の `focus`、当たりと状態ならその枝の `hypothesis`・`verdict`・`updated` と本文の
 * `## 答え合わせ` への 1 行だけ（hit-writes.ts）。続けて押しても、前の書き込みが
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

	/** コマンドの一覧を開くと 5 つのコマンドが続けて聞くので、同じ一続きの処理の中では組んだ木を使い回す。 */
	private checkingForest(): ParentLinkForest {
		if (!this.checking) {
			this.checking = this.readForest().forest;
			window.setTimeout(() => (this.checking = null));
		}
		return this.checking;
	}

	canMove(path: string, kind: MoveKind, scopeFor?: (forest: ParentLinkForest) => MoveScope | undefined): boolean {
		const forest = this.checkingForest();
		return planMove(forest, path, kind, scopeFor?.(forest)) !== null;
	}

	/** 木の枝（根でなく、親をたどって根に着く）か。★を付け外しできるのはこれだけ。 */
	inTree(path: string): boolean {
		return this.checkingForest().place(path)?.kind === 'branch';
	}

	/**
	 * 1 枚でも書いたら true。動かせない位置（先頭で Alt+↑ など）なら何も書かずに false。scopeFor は絞り込んだパネルの範囲を、
	 * 書く直前の木で決める（続けて押したときも、前の移動の後の木で見えている兄弟を数える）。
	 */
	move(path: string, kind: MoveKind, scopeFor?: (forest: ParentLinkForest) => MoveScope | undefined): Promise<boolean> {
		return this.enqueue(() => this.runPlan((forest) => planMove(forest, path, kind, scopeFor?.(forest))));
	}

	/** その枝の★を付け外しする。書いたら true。木の枝でない（根・木の外）ときは何も書かずに false。 */
	toggleFocus(path: string): Promise<boolean> {
		return this.enqueue(() => this.runToggleFocus(path));
	}

	/** その枝に当たりと状態を書く（「この当たりを確かめ始める」「当たりを書く…」）。書いたら true。木の枝でなければ何も書かずに false。 */
	writeHit(path: string, write: HitWrite): Promise<boolean> {
		return this.enqueue(async () => {
			if (this.readForest().forest.place(path)?.kind !== 'branch') {
				new Notice(t.hitChanged(noteName(path)));
				return false;
			}
			const record = await writeHit(this.app, path, write);
			if (record) this.history.push(record);
			return record !== null;
		});
	}

	/** ドラッグで落とした枝を、キーボードと同じ規則で書く。落とせない所（自分の子孫の中・今と同じ位置）なら何も書かずに false。 */
	drop(path: string, target: DropTarget, scopeFor?: (forest: ParentLinkForest) => MoveScope | undefined): Promise<boolean> {
		return this.enqueue(() => this.runPlan((forest) => planDrop(forest, path, target, scopeFor?.(forest))));
	}

	/**
	 * 取り消した（やり直した）手（移動か★の付け外し）。取り消せなければ null。shown は、その枝が今パネルに
	 * 出ている木にあるか（前の書き込みを終えてから確かめる。見えない木のノートは書き換えない）。
	 */
	undo(direction: 'undo' | 'redo', shown: (path: string) => boolean): Promise<PanelRecord | null> {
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
		if (changes.length > 0) this.history.push({ kind: 'move', moved: plan.moved, changes });
		return changes.length > 0;
	}

	private async runToggleFocus(path: string): Promise<boolean> {
		const file = this.app.vault.getFileByPath(path);
		// 根と木の外のノートには書かない（processFrontMatter は何も変えなくてもファイルを書き直すので、先に確かめる）。
		if (!file || this.readForest().forest.place(path)?.kind !== 'branch') return false;
		let record = null as FocusRecord | null;
		try {
			let pending = null as FocusRecord | null;
			await this.app.fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
				if (!isBranchNote(frontmatter)) return;
				const before: unknown = frontmatter.focus;
				const after = toggledFocus(before);
				applyFocus(frontmatter, after);
				pending = { kind: 'focus', path, before, after };
			});
			// 書けてから覚える（コールバックはファイルに書く前に走る）。
			record = pending;
		} catch (error) {
			console.error(`IssueTree: could not write focus of ${path}`, error);
		}
		if (!record) {
			new Notice(t.focusFailed(noteName(path)));
			return false;
		}
		this.history.push(record);
		return true;
	}

	private async runUndo(direction: 'undo' | 'redo', shown: (path: string) => boolean): Promise<PanelRecord | null> {
		const record = direction === 'undo' ? this.history.nextUndo() : this.history.nextRedo();
		if (!record) {
			new Notice(direction === 'undo' ? t.nothingToUndo : t.nothingToRedo);
			return null;
		}
		const subject = recordSubject(record);
		if (!shown(subject)) {
			new Notice(t.undoInOtherTree(noteName(subject)));
			return null;
		}
		const next = await this.reverse(record, direction);
		if (!next) return null;
		if (direction === 'undo') this.history.undid(record, next);
		else this.history.redid(record, next);
		const name = noteName(subject);
		const [undid, redid] = record.kind === 'move'
			? [t.undidMove, t.redidMove]
			: record.kind === 'focus' ? [t.undidFocus, t.redidFocus] : [t.undidHit, t.redidHit];
		new Notice(direction === 'undo' ? undid(name) : redid(name));
		return record;
	}

	/** 手を書き戻す。書き戻せたら、その後に覚えておく手（書き戻せなければ null）。 */
	private async reverse(record: PanelRecord, direction: 'undo' | 'redo'): Promise<PanelRecord | null> {
		switch (record.kind) {
			case 'move': return await this.undoMove(record, direction) ? record : null;
			case 'focus': return await this.undoFocus(record, direction) ? record : null;
			case 'hit': return this.undoHit(record, direction);
		}
	}

	/** 当たりと状態を書き戻す。外から書き換わっていたら書かない（★と同じ規則）。 */
	private async undoHit(record: HitRecord, direction: 'undo' | 'redo'): Promise<HitRecord | null> {
		const result = await revertHit(this.app, record, direction);
		if (result === 'changed') this.stop(t.hitUndoChanged(noteName(record.path)));
		else if (result === 'failed') this.stop(t.hitUndoFailed(noteName(record.path)));
		return typeof result === 'string' ? null : result;
	}

	/** ★の付け外しを書き戻す。今の `focus` が付け外しの後（やり直しなら前）と違えば、外から書き換わったので書かない。 */
	private async undoFocus(record: FocusRecord, direction: 'undo' | 'redo'): Promise<boolean> {
		const { expected, write } = focusReversal(record, direction);
		const file = this.app.vault.getFileByPath(record.path);
		const current = file && await readDiskFrontmatter(this.app, file);
		if (!file || !current || !isBranchNote(current) || !sameValue(current.focus, expected)) {
			this.stop(t.focusUndoChanged(noteName(record.path)));
			return false;
		}
		let written = false;
		try {
			let applied = false;
			await this.app.fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
				if (!isBranchNote(frontmatter) || !sameValue(frontmatter.focus, expected)) return;
				applyFocus(frontmatter, write);
				applied = true;
			});
			written = applied;
		} catch (error) {
			console.error(`IssueTree: could not write focus of ${record.path}`, error);
		}
		if (!written) this.stop(t.focusUndoFailed(noteName(record.path)));
		return written;
	}

	private async undoMove(record: MoveRecord, direction: 'undo' | 'redo'): Promise<boolean> {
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
		return true;
	}

	/** 取り消しの手順をたどれなくなったので、覚えた手をみな捨てて知らせる。 */
	private stop(message: string): false {
		this.history.clear();
		new Notice(message);
		return false;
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
