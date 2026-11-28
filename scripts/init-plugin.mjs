#!/usr/bin/env node
// 型リポジトリから作った直後に 1 回だけ使う：plugin ID と名前を書き換える。
//   npm run init:plugin -- <plugin-id> "<Plugin Name>" "<一文の説明>"
// manifest.json・package.json・AGENTS.md の名前とメモリのプロジェクト名をそろえる。
import fs from 'node:fs';

const [id, name, description] = process.argv.slice(2);
if (!id || !name || !description || !/^[a-z0-9-]+$/.test(id)) {
	console.error('usage: npm run init:plugin -- <plugin-id> "<Plugin Name>" "<一文の説明>"  (id は英小文字・数字・ハイフン)');
	process.exit(1);
}

const json = (path, edit) => {
	const data = JSON.parse(fs.readFileSync(path, 'utf8'));
	edit(data);
	fs.writeFileSync(path, `${JSON.stringify(data, null, '\t')}\n`);
};

json('manifest.json', (m) => {
	Object.assign(m, { id, name, description, version: '0.1.0' });
});
json('package.json', (p) => {
	Object.assign(p, { name: id, description, version: '0.1.0' });
});
fs.writeFileSync('versions.json', `${JSON.stringify({ '0.1.0': JSON.parse(fs.readFileSync('manifest.json', 'utf8')).minAppVersion }, null, '\t')}\n`);

const agents = fs.readFileSync('AGENTS.md', 'utf8')
	.replace(/^# Harness Starter 開発ハーネス/m, `# ${name} 開発ハーネス`)
	.replaceAll('harness-starter-memory', `${id}-memory`);
fs.writeFileSync('AGENTS.md', agents);

const skill = '.claude/skills/memory-manager/SKILL.md';
fs.writeFileSync(skill, fs.readFileSync(skill, 'utf8').replaceAll('<plugin-id>-memory', `${id}-memory`));

console.log(`plugin ID: ${id} / name: ${name}`);
console.log('次：README.md を書き換え、AGENTS.md の「このプラグインで絶対に守ること」を埋める。');
