import { describe, expect, it } from 'vitest';
import { arraysToIndentedScenes, readLongformIndex, sceneParents, scenePath } from '../src/core/longform-index';

/** 場面の名前と、その親の名前（根の段は null）。 */
function parentNames(scenes: unknown): [string, string | null][] {
	const flat = arraysToIndentedScenes(scenes);
	const parents = sceneParents(flat);
	return flat.map((scene, i) => {
		const parent = parents[i];
		return [scene.title, parent === null || parent === undefined ? null : flat[parent]!.title];
	});
}

describe('arraysToIndentedScenes', () => {
	it('reads the nested example from Longform docs/MULTIPLE_SCENE_PROJECTS.md', () => {
		expect(arraysToIndentedScenes(['first scene', ['second scene', 'third scene'], 'fourth'])).toEqual([
			{ title: 'first scene', indent: 0 },
			{ title: 'second scene', indent: 1 },
			{ title: 'third scene', indent: 1 },
			{ title: 'fourth', indent: 0 },
		]);
	});

	it('reads the arbitrarily nested example from the same doc', () => {
		const scenes = [[['first scene'], 'second scene'], 'third scene', [[[[[['fourth']]]]]]];
		expect(arraysToIndentedScenes(scenes)).toEqual([
			{ title: 'first scene', indent: 2 },
			{ title: 'second scene', indent: 1 },
			{ title: 'third scene', indent: 0 },
			{ title: 'fourth', indent: 6 },
		]);
	});

	it('leaves the input array as it was', () => {
		const scenes = ['a', ['b']];
		arraysToIndentedScenes(scenes);
		expect(scenes).toEqual(['a', ['b']]);
	});
});

describe('sceneParents', () => {
	it('gives each scene the last scene before it with a smaller indent', () => {
		expect(parentNames(['木の全体', '枝0', ['詰まり', '告知'], '枝1', ['始まるか']])).toEqual([
			['木の全体', null],
			['枝0', null],
			['詰まり', '枝0'],
			['告知', '枝0'],
			['枝1', null],
			['始まるか', '枝1'],
		]);
	});

	it('accepts indents that skip, putting a scene with no shallower scene before it at the root', () => {
		expect(parentNames([[['first scene'], 'second scene'], 'third scene', [[[[[['fourth']]]]]]])).toEqual([
			['first scene', null],
			['second scene', null],
			['third scene', null],
			['fourth', 'third scene'],
		]);
	});

	it('keeps an existing parent when a deeper scene follows a shallower one', () => {
		expect(parentNames(['a', [['deep'], 'child'], 'b'])).toEqual([
			['a', null],
			['deep', 'a'],
			['child', 'a'],
			['b', null],
		]);
	});
});

describe('readLongformIndex', () => {
	it('reads the title, the branch folder and the scenes of a scenes index', () => {
		const index = readLongformIndex('読書会/Index.md', {
			longform: { format: 'scenes', title: '読書会の集客', sceneFolder: '/', scenes: ['木の全体', ['詰まり']], ignoredFiles: [] },
		});
		expect(index).toEqual({
			indexPath: '読書会/Index.md',
			title: '読書会の集客',
			branchFolder: '読書会',
			scenes: [{ title: '木の全体', indent: 0 }, { title: '詰まり', indent: 1 }],
		});
	});

	it('resolves notes under sceneFolder relative to the index folder', () => {
		const at = (indexPath: string, sceneFolder: string | undefined) => {
			const index = readLongformIndex(indexPath, { longform: { format: 'scenes', sceneFolder, scenes: ['x'] } });
			return index ? scenePath(index, 'x') : undefined;
		};
		expect(at('Index.md', '/')).toBe('x.md');
		expect(at('Index.md', undefined)).toBe('x.md');
		expect(at('p/Index.md', 'scenes')).toBe('p/scenes/x.md');
		expect(at('p/Index.md', '/scenes/')).toBe('p/scenes/x.md');
		// Obsidian の normalizePath と同じく '.' は畳まない（Longform もそのパスで探す）。
		expect(at('p/Index.md', './')).toBe('p/./x.md');
	});

	it('falls back to the index name when there is no title', () => {
		expect(readLongformIndex('p/My Index.md', { longform: { format: 'scenes', scenes: [] } })?.title).toBe('My Index');
	});

	it('returns null for a single-note project, notes without longform and unknown formats', () => {
		expect(readLongformIndex('Draft.md', { longform: { format: 'single', title: 'x' } })).toBeNull();
		expect(readLongformIndex('a.md', undefined)).toBeNull();
		expect(readLongformIndex('a.md', { type: 'issue-tree' })).toBeNull();
		expect(readLongformIndex('a.md', { longform: { format: 'other' } })).toBeNull();
		expect(readLongformIndex('a.md', { longform: 'scenes' })).toBeNull();
	});
});
