import { mkdirSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual as equal } from 'node:util';
import { join } from 'node:path';
import { product } from './vault.mjs';
import { replay, schedules } from './replay.mjs';

globalThis.window = globalThis;
const out = process.argv[2];
mkdirSync(out, { recursive: true });
const cases = [...schedules()];
const error = console.error;
console.error = (message, cause) => {
	if (cause?.message !== 'Home172 injected save failure') error(message, cause);
};
const controls = [
	['partial', 'fail-moveA.md', 'history', 'if (changes.length > 0) this.history.push', 'if (changes.length === 3) this.history.push'],
	['clear', 'fail-undoA.md', 'history', 'this.history.clear();', ''],
	['guard', 'before-undo-A.md-A.md-order', 'lost-order',
		'samePlacementKeys(current, step.expected) ? step.write.keys : null', 'step.write.keys'],
	['stale', 'after-failure-move-A.md-X.md-order', 'lost-order',
		'!samePlacementKeys(keys, step.expected)', 'false',
		'samePlacementKeys(current, step.expected) ? step.write.keys : null', 'step.write.keys'],
	['parent', 'clean', 'cycle:X.md', 'write.writesParent ? shortestLink(write.place.parentPath, write.path, index)', "write.writesParent ? '[[X]]'"],
	['success', 'fail-redoA.md', 'reversal-result', 'if (!change) return this.stop(t.undoFailed(noteName(step.path)));', 'if (!change) return true;'],
];

function reportFailure(label, cause) {
	error('VERIFIER', label, cause);
	process.exitCode = 2;
}
async function run(label, mutation, selected) {
	const rows = [];
	try {
		const api = await product(mutation);
		for (const route of ['drop', 'move']) for (const scenario of selected) {
			try {
				rows.push(await replay(api, route, scenario));
			} catch (cause) {
				reportFailure([label, route, scenario.id], cause);
			}
		}
		writeFileSync(join(out, label + '.json'), JSON.stringify(rows));
	} catch (cause) {
		reportFailure(label, cause);
	}
	return rows;
}
const original = await run('actual', null, cases);
if (cases.length !== 132 || new Set(cases.map(c => c.id)).size !== cases.length) reportFailure('schedules', cases.length);
for (const [label, id, issue, ...mutation] of controls) {
	const rows = await run(label, mutation, cases.filter(c => c.id === id));
	const baseline = original.filter(row => row.id === id);
	if (baseline.length !== 2 || baseline.some(row => row.issues.length)
		|| rows.length !== 2 || rows.some(row => !row.issues.includes(issue))) reportFailure(label, 'control failed');
	else console.log('CONTROL', label, id, issue, 'both routes');
}
// A safe implementation should keep the hand edit and undo/redo only X.
// In the second schedule this also prevents reaching the intended S failure.
const stop = 'before-move-A.md-A.md-order';
const unreachable = 'before-partial-move-A.md-A.md-order';
const guarded = await run('safe-stop', [
	'(current) => keysAfter(current, write, index)',
	'(latest) => samePlacementKeys(latest, current[changes.length]) ? keysAfter(latest, write, index) : null',
], cases.filter(c => c.id === stop || c.id === unreachable));
for (const id of [stop, unreachable]) {
	const rows = guarded.filter(row => row.id === id);
	const expected = id === stop ? [] : ['missed-failure'];
	if (rows.length !== 2 || rows.some(({ operations, issues }) =>
		!equal(issues, expected) || !equal(operations.map(op => op.callbacks.map(c => c.path)),
			[['X.md', 'A.md'], ['X.md'], ['X.md']])
		|| operations.some(op => !op.result || op.reload.disk['A.md'].order !== 99))) {
		reportFailure('safe-stop', id);
	} else console.log('CONTROL safe-stop', id, expected[0] ?? 'preserved', 'both routes');
}
const restored = await run('restored', null, cases);
if (!equal(original, restored) || original.length !== cases.length * 2) reportFailure('restore', 'replay mismatch');
else console.log('RESTORED', original.length, 'identical replays');
let findings = 0;
const incomplete = issue => issue.startsWith('missed-') || issue === 'invalid-edit-input';
for (const { route, id, issues } of original) {
	const violations = issues.filter(issue => !incomplete(issue));
	if (issues.some(incomplete)) reportFailure([route, id], issues.filter(incomplete));
	if (violations.length) {
		console.log('FAIL', route, id, violations.join(','));
		findings++;
	}
}
console.log('replay', original.length, 'failures', findings);
if (findings && !process.exitCode) process.exitCode = 1;
writeFileSync(join(out, 'replay.status'), String(process.exitCode ?? 0));
