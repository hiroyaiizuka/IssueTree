import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { traces } from './projection.mjs';

const [work, out, mode] = process.argv.slice(2);
const read = path => readFileSync(path, 'utf8');

// Decide from both routes' replay projection, independently of checker output.
const cycle = s => s.xp === 'A' && s.ap === 'X';
const violates = {
	Forest: cycle,
	OrderEdit: s => s.scenario === 'order' && s.edited && s.xo !== 99,
	ParentEdit: s => s.scenario === 'parent' && s.edited && s.xp !== 'S',
	AfterFailure: s => s.scenario === 'stale' && s.edited && s.xo !== 99,
	Callback: s => ['guardUndo', 'guardRedo'].includes(s.scenario) && s.edited && s.ao !== 99,
	Cleared: s => s.pc === 'done' && s.op !== 'move' && !s.ok && !(s.op === 'redo' && cycle(s))
		&& (s.size !== 0 || s.stack !== 'empty'),
	Reported: s => s.pc === 'done' && s.ok && ((s.scenario === 'abortUndo' && s.op === 'undo')
		|| (s.scenario === 'abortRedo' && s.op === 'redo')),
};
const rules = Object.keys(violates);

function firstViolation(paths, rule) {
	if (!rule) return null;
	let shortest = null;
	for (const path of Object.values(paths)) {
		const index = path.findIndex(violates[rule]);
		if (index >= 0 && (!shortest || index + 1 < shortest.length)) shortest = path.slice(0, index + 1);
	}
	return shortest;
}

function states(text) {
	return text.split(/^State \d+:.*$/m).slice(1).map(block => {
		const pairs = [...block.matchAll(/^\/\\ (\w+) = (.+)$/gm)].map(([, key, value]) =>
			[key, JSON.parse(value === 'TRUE' || value === 'FALSE' ? value.toLowerCase() : value)]);
		assert.equal(pairs.length, 12, block);
		return Object.fromEntries(pairs);
	});
}
function canonical(rows) {
	const values = rows.map(row => JSON.stringify(row, Object.keys(row).sort()));
	assert.equal(new Set(values).size, rows.length);
	return values.sort();
}

function explore(engine, command, label, spec, cfg, rule) {
	const dir = join(out, label, engine);
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, 'Branch.tla'), spec);
	writeFileSync(join(dir, 'Branch.cfg'), cfg);
	const [exe, ...args] = command;
	const run = spawnSync(exe, [...args, '-workers', '1', '-config', 'Branch.cfg', '-dump', 'graph.dump', 'Branch.tla'],
		{ cwd: dir, encoding: 'utf8', timeout: 30000 });
	if (run.error) throw run.error;
	const text = run.stdout + run.stderr;
	writeFileSync(join(dir, 'result.log'), text);
	if (run.status === 0) {
		assert.match(text, /Model checking completed\. No error has been found\./);
		const graph = canonical(states(read(join(dir, 'graph.dump'))));
		assert(text.split(/\r?\n/).includes((graph.length + 10) + ' states generated, ' + graph.length
			+ ' distinct states found, 0 states left on queue.'), text.slice(-700));
		return { graph };
	}
	assert.equal(run.status, 12, text.slice(-1200));
	assert(rule);
	const violation = text.match(/Invariant (\w+) is violated/)?.[1];
	assert.equal(violation, rule);
	const trace = states(text);
	assert(trace.length > 1);
	return { violation, trace };
}

function verify(spec, config) {
	assert(['compare', 'smoke'].includes(mode));
	const engines = { ts: [process.execPath, join(work, 'node_modules/tla/dist/cli.js')] };
	if (mode === 'compare') engines.tlc = ['java', '-XX:ActiveProcessorCount=1', '-Xmx128m', '-cp', join(work, 'tla2tools.jar'), 'tlc2.TLC'];
	assert.equal(config.match(/^INVARIANTS (.+)$/m)?.[1], rules.join(' '));
	assert.match(config, /^CONSTANT Fault = "none"$/m);
	let errors = 0;
	const findings = [];
	const original = new Map();
	for (const [variant, checks] of [
		['none', rules], ['skip', ['Callback']], ['keep', ['Cleared']],
		['stale', ['AfterFailure']], ['report', ['Reported']], ['restore', rules],
	]) {
		const fault = variant === 'restore' ? 'none' : variant;
		for (const rule of [null, ...checks]) {
			const label = variant + '-' + (rule ?? 'graph');
			const cfg = config.replace('"none"', JSON.stringify(fault))
				.replace(/^INVARIANTS .+$/m, rule ? 'INVARIANT ' + rule : '');
			const results = [];
			for (const [engine, command] of Object.entries(engines)) {
				try {
					results.push(explore(engine, command, label, spec, cfg, rule));
				} catch (error) {
					console.error('ENGINE', label, engine, error);
					errors++;
				}
			}
			try {
				assert.equal(results.length, Object.keys(engines).length);
				const [result, reference] = results;
				if (reference) assert.deepEqual(result, reference, label + ' engine mismatch');
				const paths = traces(out, variant);
				const expected = canonical(Object.values(paths).flat());
				if (fault === 'none') assert.equal(expected.length, 118);
				const witness = firstViolation(paths, rule);
				assert.equal(result.violation, witness ? rule : undefined, label + ' verdict differs from replay');
				if (variant === 'none') original.set(rule, result);
				if (variant === 'restore') assert.deepEqual(result, original.get(rule), label + ' not restored');
				if (!witness) {
					assert.deepEqual(result.graph, expected, label + ' reachable states differ from replay');
					assert(!rule || fault === 'none', 'undetected mutation');
					console.log(mode, label, 'initial 10 reachable', expected.length, 'terminal 10');
				} else {
					assert.deepEqual(result.trace, witness, label + ' must end at the first violation');
					const scenario = witness[0].scenario;
					if (variant === 'none') findings.push(rule);
					if (fault !== 'none') assert.equal(scenario, { skip: 'guardUndo', keep: 'abortUndo', stale: 'stale', report: 'abortRedo' }[fault]);
					console.log(mode, fault === 'none' ? 'FAIL' : 'CONTROL', label, scenario,
						result.trace.map(state => state.op + '/' + state.pc).join(' -> '));
				}
			} catch (error) {
				console.error('VERIFIER', label, error);
				errors++;
			}
		}
	}
	console.log(mode, 'verifier errors', errors, 'model violations', findings);
	return errors ? 2 : findings.length ? 1 : 0;
}

try {
	process.exitCode = verify(read('.agents/skills/branch-move-order/Branch.tla'), read('.agents/skills/branch-move-order/Branch.cfg'));
	writeFileSync(join(out, 'model.status'), String(process.exitCode));
} catch (error) {
	console.error('VERIFIER model', error);
	process.exitCode = 2;
}
