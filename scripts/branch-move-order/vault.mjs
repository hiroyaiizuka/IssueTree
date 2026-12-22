import { build } from 'esbuild';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual as equal } from 'node:util';
import assert from 'node:assert/strict';

// Bundle an isolated copy. Only the Obsidian API and the unused panel are doubles.
export async function product(mutation) {
	const { outputFiles } = await build({
		stdin: {
			resolveDir: process.cwd(),
			contents: `
				export { BranchMover } from './src/move-branch';
				export { RecentChildWrites } from './src/child-writes';
				export { readForest } from './src/tree-location';
				export { planMove, planDrop } from './src/core/branch-moves';
				export { t } from './src/strings';
				export { notices } from 'obsidian';
			`,
		},
		bundle: true, write: false, platform: 'node', format: 'esm',
		plugins: [{
			name: 'vault',
			setup(builder) {
				builder.onResolve({ filter: /^(obsidian|\.\/tree-view)$/ }, ({ path }) => ({ path, namespace: 'stub' }));
				builder.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({
					contents: `
						export class TreeView {}
						export const notices = [];
						export class Notice { constructor(message) { notices.push(message); } }
						export const getLanguage = () => 'en';
						export const getLinkpath = link => link;
						export const getFrontMatterInfo = frontmatter => ({ frontmatter });
						export const parseYaml = JSON.parse;
						export function moment() { throw Error('unexpected date access'); }
					`,
				}));
				if (mutation) builder.onLoad({ filter: /\/src\/move-branch\.ts$/ }, ({ path }) => {
					let contents = readFileSync(path, 'utf8');
					for (let i = 0; i < mutation.length; i += 2) {
						const from = mutation[i];
						assert.equal(contents.split(from).length, 2, from);
						contents = contents.replace(from, mutation[i + 1]);
					}
					return { contents, loader: 'ts' };
				});
			},
		}],
	});
	return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'));
}

export const paths = ['X.md', 'A.md', 'S.md'];
export const start = {
	'R.md': { type: 'issue-tree', root: true },
	'X.md': { type: 'issue-tree', parent: '[[A]]', order: 5 },
	'A.md': { type: 'issue-tree', parent: '[[R]]', order: 1 },
	'S.md': { type: 'issue-tree', parent: '[[R]]', order: 1 },
};
export const moved = paths.map((path, i) => ({
	path,
	before: { parent: start[path].parent, order: start[path].order },
	after: { parent: '[[R]]', order: [20, 10, 30][i] },
}));
export const place = keys => ({ parentPath: keys.parent.slice(2, -2) + '.md', order: keys.order });
export const keys = ({ parent, order }) => ({ parent, order });

export function vault(disk, processFrontMatter, reads) {
	const file = path => disk[path] && { path };
	return {
		vault: {
			getFileByPath: file,
			getMarkdownFiles: () => Object.keys(disk).map(file),
			async read({ path }) {
				reads.push({ path, value: keys(disk[path]) });
				return JSON.stringify(disk[path]);
			},
		},
		metadataCache: {
			getFileCache({ path }) {
				const frontmatter = structuredClone(disk[path]);
				return { frontmatter, frontmatterLinks: frontmatter.parent
					? [{ key: 'parent', link: frontmatter.parent.slice(2, -2) }] : [] };
			},
			getFirstLinkpathDest: link => file(link + '.md'),
		},
		fileManager: { processFrontMatter },
	};
}

// Cold load with no RecentChildWrites. Check both membership and each edge against disk.
export function inspect(api, disk) {
	const { forest } = api.readForest(vault(structuredClone(disk)));
	const edges = [];
	function visit(nodes, parent) {
		for (const { path, children } of nodes) {
			edges.push([path, parent]);
			if (edges.length > paths.length) return;
			visit(children, path);
		}
	}
	for (const tree of forest.trees) visit(tree.roots, tree.rootPath);
	const problems = [];
	if (!equal(edges.map(([path]) => path).sort(), [...paths].sort())) problems.push('membership');
	for (const parent of Object.keys(disk)) {
		const expected = paths.filter(path => place(disk[path]).parentPath === parent)
			.sort((a, b) => disk[a].order - disk[b].order || a.localeCompare(b));
		const actual = edges.filter(([, p]) => p === parent).map(([path]) => path);
		if (!equal(expected, actual)) problems.push('children:' + parent);
	}
	for (const path of paths) {
		const location = forest.place(path);
		if (location?.reason?.kind === 'cycle') problems.push('cycle:' + path);
		const { parentPath, order } = place(disk[path]);
		const copies = forest.children(parentPath).filter(child => child.path === path);
		if (location?.kind !== 'branch' || !edges.some(([p, parent]) => p === path && parent === parentPath)
			|| copies.length !== 1 || copies[0].order !== order) problems.push('edge:' + path);
	}
	return { edges, problems };
}
