import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { start } from './vault.mjs';

const ids = {
	clean: 'clean',
	partial: 'fail-moveA.md',
	abortUndo: 'fail-undoA.md',
	abortRedo: 'fail-redoA.md',
	cycle: 'partial-cycle',
	stale: 'after-failure-move-A.md-X.md-order',
	order: 'before-partial-move-X.md-X.md-order',
	parent: 'before-partial-move-X.md-X.md-parent',
	guardUndo: 'before-undo-A.md-A.md-order',
	guardRedo: 'before-redo-A.md-A.md-order',
};

// Collapse the synchronous end of a command into its final callback (or blocked read).
// Reconstruct the *whole* path from measured callback inputs, reloads, results and stacks.
function project(scenario, row) {
	const trace = [];
	let disk = start;
	let edited = false;
	let stack = 'empty';
	let size = 0;
	for (const { op, callbacks, manual, reload, history, result } of row.operations) {
		function capture(pc) {
			const x = disk['X.md'];
			const a = disk['A.md'];
			trace.push({
				scenario, op, pc, xp: x.parent.slice(2, -2), xo: x.order,
				ap: a.parent.slice(2, -2), ao: a.order, so: disk['S.md'].order,
				edited, size, stack, ok: pc === 'done' && !!result,
			});
		}
		function hand(pc) {
			edited = true;
			disk = manual.observed.disk;
			capture(pc);
		}
		capture('read');
		for (const event of callbacks) {
			const pc = event.path.slice(0, -3);
			capture(pc);
			if (manual?.edit.at === event.path) hand(pc);
			disk = event.reload.disk;
		}
		stack = history.undo.length ? 'undo' : history.redo.length ? 'redo' : 'empty';
		size = history[stack]?.[0].changes.length ?? 0;
		capture('done');
		if (manual?.edit.after) hand('done');
		assert.deepEqual(disk, reload.disk);
	}
	return trace;
}

export function traces(out, fault) {
	const read = label => JSON.parse(readFileSync(join(out, label + '.json'), 'utf8'));
	const rows = read(fault === 'restore' ? 'restored' : 'actual');
	const scenarios = {};
	for (const [scenario, id] of Object.entries(ids)) {
		let source = rows;
		if (fault === 'skip' && scenario === 'guardUndo') source = read('guard');
		if (fault === 'keep' && scenario === 'abortUndo') source = read('clear');
		if (fault === 'stale' && scenario === 'stale') source = read('stale');
		if (fault === 'report' && scenario === 'abortRedo') source = read('success');
		const routes = ['drop', 'move'].map(route => {
			const found = source.filter(row => row.route === route && row.id === id);
			assert.equal(found.length, 1, route + ':' + id);
			return project(scenario, found[0]);
		});
		assert.deepEqual(...routes);
		scenarios[scenario] = routes[0];
	}
	return scenarios;
}
