import { isDeepStrictEqual as equal } from 'node:util';
import { inspect, keys, moved, paths, place, start, vault } from './vault.mjs';

const directions = ['move', 'undo', 'redo'];
const target = { kind: 'between', parentPath: 'R.md', after: 'A.md' };
const plan = {
	moved: 'X.md', renumbered: true,
	writes: moved.map(({ path, before, after }) => ({
		path, from: place(before), place: place(after), writesParent: path === 'X.md',
	})),
};

export function* schedules() {
	yield { id: 'clean' };
	for (const op of directions) {
		for (const at of paths) {
			const failure = { op, at };
			yield { id: 'fail-' + op + at, failure };
			for (const path of paths) {
				for (const [key, value] of [['order', 99], ['parent', path === 'S.md' ? '[[A]]' : '[[S]]']]) {
					const edit = { path, key, value };
					const id = op + '-' + at + '-' + path + '-' + key;
					yield { id: 'before-' + id, edit: { ...edit, op, at } };
					yield { id: 'after-failure-' + id, failure, edit: { ...edit, op, after: true } };
					if (op === 'move' && at !== 'S.md') {
						yield { id: 'before-partial-' + id, edit: { ...edit, op, at },
							failure: { op, at: paths[paths.indexOf(at) + 1] } };
					}
				}
			}
		}
	}
	const parent = { path: 'A.md', key: 'parent', value: '[[X]]' };
	yield { id: 'partial-cycle', failure: { op: 'move', at: 'A.md' }, edit: { ...parent, op: 'move', after: true } };
	yield { id: 'undo-cycle', edit: { ...parent, op: 'undo', at: 'X.md' } };
}

export async function replay(api, route, scenario) {
	const { id, failure, edit } = scenario;
	const disk = structuredClone(start);
	const recent = new api.RecentChildWrites();
	const operations = [];
	const issues = new Set();
	const check = (ok, issue) => { if (!ok) issues.add(issue); };
	let current, hand, injected = false;
	const reads = [];
	const t = api.t;

	function snapshot() {
		const tree = inspect(api, disk);
		for (const problem of tree.problems) issues.add(problem);
		if (hand && disk[hand.path][hand.key] !== hand.value) issues.add('lost-' + hand.key);
		return { disk: structuredClone(disk), ...tree };
	}
	function manual() {
		hand = edit;
		disk[edit.path][edit.key] = edit.value;
		const observed = snapshot();
		check(observed.problems.length === 0, 'invalid-edit-input');
		current.manual = { edit, observed };
	}

	async function processFrontMatter({ path }, callback) {
		const op = current.op;
		const event = { path, readCount: reads.length };
		current.callbacks.push(event);
		if (edit?.op === op && edit.at === path) manual();
		const draft = structuredClone(disk[path]);
		event.before = keys(draft);
		callback(draft);
		event.draft = keys(draft);
		if (failure?.op === op && failure.at === path) {
			injected = true;
			event.failed = true;
			event.reload = snapshot();
			throw Error('Home172 injected save failure');
		}
		disk[path] = draft;
		event.reload = snapshot();
	}

	const app = vault(disk, processFrontMatter, reads);
	const mover = new api.BranchMover(app, recent);
	const forest = mover.readForest().forest;
	check(equal(route === 'drop' ? api.planDrop(forest, 'X.md', target) : api.planMove(forest, 'X.md', 'outdent'), plan), 'plan');
	let record = null;
	let next = null;
	const saved = [];
	const expectedDisk = structuredClone(start);
	try {
		for (const op of directions) {
			const forward = op === 'move';
			const undo = op === 'undo';
			const visible = inspect(api, disk).edges.map(([path]) => path);
			const hidden = next === op && !visible.includes('X.md');
			const steps = forward ? moved : next === op && !hidden ? saved : [];
			const from = undo ? 'after' : 'before';
			const to = undo ? 'before' : 'after';
			const expectedReads = steps.map(({ path }) => ({ path, value: keys(expectedDisk[path]) }));
			const conflict = !forward && steps.find(({ path, [from]: value }) => !equal(value, keys(expectedDisk[path])));
			reads.length = 0;
			api.notices.length = 0;
			const pending = forward ? null : structuredClone(undo ? mover.history.nextUndo() : mover.history.nextRedo());
			current = { op, callbacks: [], shown: [] };
			operations.push(current);
			current.result = forward
				? await (route === 'drop' ? mover.drop('X.md', target) : mover.move('X.md', 'outdent'))
				: await mover.undo(op, path => {
					current.shown.push(path);
					return visible.includes(path);
				});
			current.reads = [...reads];
			current.notices = [...api.notices];
			check(equal(reads, expectedReads), 'preflight');
			check(equal(current.shown, next === op ? ['X.md'] : []), 'shown');
			const notices = forward ? [t.renumbering(3, 'R')] : [];
			const attempted = [];
			let stopped = null;
			const applyEdit = () => { expectedDisk[edit.path][edit.key] = edit.value; };
			if (!conflict) for (const step of steps) {
				const { path } = step;
				const preflight = reads[attempted.length];
				const event = current.callbacks[attempted.length];
				attempted.push(path);
				if (edit?.op === op && edit.at === path) applyEdit();
				const before = keys(expectedDisk[path]);
				check(event?.readCount === steps.length && equal(event?.before, before), 'callback-input');
				// A move can detect a concurrent edit and decline this write.
				// Only an unchanged draft on an actual conflict qualifies. The
				// prefix, stop notice, persisted data and history are checked below.
				const rejected = forward
					? preflight?.path === path && !equal(before, preflight.value) && equal(event?.draft, before)
					: !equal(before, step[from]);
				const failed = failure?.op === op && failure.at === path;
				const after = rejected ? before : { ...step[to] };
				if (forward && path !== 'X.md') after.parent = before.parent;
				check(equal(event?.draft, after), 'callback-output');
				if (!failed && !rejected) {
					Object.assign(expectedDisk[path], after);
					if (forward) saved.push({ path, before, after });
				}
				check(equal(event?.reload.disk, expectedDisk), 'save');
				if (failed || rejected) {
					stopped = path.slice(0, -3);
					break;
				}
			}
			check(equal(current.callbacks.map(event => event.path), attempted), 'attempt-order');
			if (forward) {
				if (stopped) notices.push(t.moveFailed(stopped));
				check(current.result === (saved.length > 0), 'move-result');
				if (saved.length) {
					record = { kind: 'move', moved: 'X.md', changes: saved.map(({ path, before, after }) => ({
						path, before: { keys: before, place: place(before) }, after: { keys: after, place: place(after) },
					})) };
					next = 'undo';
				}
			} else {
				const success = steps.length > 0 && !conflict && !stopped;
				if (hidden) notices.push(t.undoInOtherTree('X'));
				else if (!steps.length) notices.push(undo ? t.nothingToUndo : t.nothingToRedo);
				else if (conflict) notices.push(t.undoChanged(conflict.path.slice(0, -3)));
				else if (stopped) notices.push(t.undoFailed(stopped));
				else notices.push(undo ? t.undidMove('X') : t.redidMove('X'));
				check(success ? !!pending && equal(current.result, pending) : current.result === null, 'reversal-result');
				if (!hidden) next = success ? (undo ? 'redo' : 'undo') : null;
			}
			check(equal(current.notices, notices), 'notice');
			current.history = structuredClone({ undo: mover.history.done, redo: mover.history.undone });
			for (const entry of [...current.history.undo, ...current.history.redo]) {
				for (const { before, after } of entry.changes) {
					check(equal(place(before.keys), before.place) && equal(place(after.keys), after.place), 'history-place');
				}
			}
			check(equal(current.history, { undo: next === 'undo' ? [record] : [], redo: next === 'redo' ? [record] : [] }), 'history');
			if (edit?.op === op && edit.after && injected) {
				manual();
				applyEdit();
			}
			current.reload = snapshot();
			check(equal(disk, expectedDisk), 'disk');
		}
		check(!failure || injected, 'missed-failure');
		check(!edit || !!hand, 'missed-edit');
		return { route, id, operations, issues: [...issues] };
	} finally {
		recent.dispose();
	}
}
