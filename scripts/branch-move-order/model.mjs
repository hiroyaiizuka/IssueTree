import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { traces } from './projection.mjs';

const [work, out, mode] = process.argv.slice(2);
assert(['compare', 'smoke'].includes(mode));
const read = path => readFileSync(path, 'utf8');
const spec = read('.agents/skills/branch-move-order/Branch.tla');
const config = read('.agents/skills/branch-move-order/Branch.cfg');
const rules = ['Forest', 'OrderEdit', 'ParentEdit', 'AfterFailure', 'Callback', 'Cleared', 'Reported'];
assert.equal(config.match(/^INVARIANTS (.+)$/m)?.[1], rules.join(' '));
assert.match(config, /^CONSTANT Fault = "none"$/m);
const engines = { ts: [process.execPath, join(work, 'node_modules/tla/dist/cli.js')] };
if (mode === 'compare') engines.tlc = ['java', '-XX:ActiveProcessorCount=1', '-Xmx128m', '-cp', join(work, 'tla2tools.jar'), 'tlc2.TLC'];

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

function explore(engine, label, cfg, rule) {
	const dir = join(out, label, engine);
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, 'Branch.tla'), spec);
	writeFileSync(join(dir, 'Branch.cfg'), cfg);
	const [exe, ...args] = engines[engine];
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

let errors = 0;
const findings = [];
let original;
for (const [variant, checks] of [
	['none', rules], ['skip', ['Callback']], ['keep', ['Cleared']],
	['stale', ['AfterFailure']], ['report', ['Reported']], ['restore', []],
]) {
	const fault = variant === 'restore' ? 'none' : variant;
	for (const rule of [null, ...checks]) {
		const label = variant + '-' + (rule ?? 'graph');
		const cfg = config.replace('"none"', JSON.stringify(fault))
			.replace(/^INVARIANTS .+$/m, rule ? 'INVARIANT ' + rule : '');
		const results = [];
		for (const engine of Object.keys(engines)) {
			try {
				results.push(explore(engine, label, cfg, rule));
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
			if (result.graph) {
				assert.deepEqual(result.graph, expected, label + ' reachable states differ from replay');
				if (variant === 'none' && !rule) original = result.graph;
				if (variant === 'restore') assert.deepEqual(result.graph, original);
				assert(!rule || fault === 'none', 'undetected mutation');
				console.log(mode, label, 'initial 10 reachable', expected.length, 'terminal 10');
			} else {
				const scenario = result.trace[0].scenario;
				assert.deepEqual(result.trace, paths[scenario].slice(0, result.trace.length));
				if (fault === 'none') findings.push(rule);
				else assert.equal(scenario, { skip: 'guardUndo', keep: 'abortUndo', stale: 'stale', report: 'abortRedo' }[fault]);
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
process.exitCode = errors ? 2 : findings.length ? 1 : 0;
