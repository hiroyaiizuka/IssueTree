import { describe, expect, it } from 'vitest';
import { readLongformIndex } from '../src/core/longform-index';
import { chooseRoot, type ImportInput, newRoot, planImport, rootNameFrom, type SceneNote } from '../src/core/longform-import';
import { indexNotes } from '../src/core/vault-links';

const FOLDER = '読書会の集客';
const plain: SceneNote = { hasType: true, type: 'issue-tree', parent: null, order: undefined, isLongformIndex: false, root: false };

/** scenes と、ノートごとの今の frontmatter。notes に無い名前はファイルが無い。 */
function inputOf(scenes: unknown[], notes: Record<string, SceneNote>, others: string[] = [], roots: string[] = []): ImportInput {
	const index = readLongformIndex(`${FOLDER}/Index.md`, { longform: { format: 'scenes', title: FOLDER, sceneFolder: '/', scenes } });
	if (!index) throw new Error('not an index');
	const paths = Object.keys(notes).map((name) => `${FOLDER}/${name}.md`);
	return {
		index,
		notes: new Map(Object.entries(notes).map(([name, note]) => [`${FOLDER}/${name}.md`, note])),
		vault: indexNotes([`${FOLDER}/Index.md`, ...paths, ...others, ...roots]),
		isRoot: (path) => roots.includes(path),
	};
}

const OWNER_SCENES = ['木の全体', '枝0', ['詰まり', '告知'], '枝1', ['始まるか', '数字は届くか'], '資料1'];
const ownerNotes = (): Record<string, SceneNote> => ({
	木の全体: plain,
	枝0: plain,
	詰まり: plain,
	告知: plain,
	枝1: plain,
	始まるか: plain,
	数字は届くか: plain,
	資料1: { hasType: false, type: undefined, parent: null, order: undefined, isLongformIndex: false, root: false },
});

const writesOf = (input: ImportInput, typedName?: string) => {
	const plan = planImport(input, chooseRoot(input), typedName);
	return plan.writes.map((write) => [write.name, write.parent, write.order, write.addType]);
};

describe('chooseRoot', () => {
	it('suggests the Longform title for a first import', () => {
		expect(chooseRoot(inputOf(OWNER_SCENES, ownerNotes()))).toEqual({ kind: 'new', suggested: FOLDER });
	});

	it('adds " 2" when a note of that name is anywhere in the vault, ignoring case and NFC/NFD', () => {
		expect(chooseRoot(inputOf(OWNER_SCENES, ownerNotes(), [`archive/${FOLDER}.md`]))).toEqual({ kind: 'new', suggested: `${FOLDER} 2` });
		expect(chooseRoot(inputOf(OWNER_SCENES, ownerNotes(), [`a/${FOLDER}.md`, `b/${FOLDER} 2.md`]))).toEqual({ kind: 'new', suggested: `${FOLDER} 3` });
	});

	it('continues an import whose root-level notes all point to one root that does not exist yet', () => {
		const notes = ownerNotes();
		notes.木の全体 = { ...plain, parent: { link: '読書会の集客', resolvedPath: null } };
		expect(chooseRoot(inputOf(OWNER_SCENES, notes))).toEqual({ kind: 'continue', name: FOLDER, link: `[[${FOLDER}]]`, existingPath: null });
	});

	it('continues when they point to a root note in the branch folder, even under another name', () => {
		const notes = ownerNotes();
		const root = `${FOLDER}/読書会.md`;
		notes.木の全体 = { ...plain, parent: { link: '読書会', resolvedPath: root } };
		notes.枝0 = { ...plain, parent: { link: '読書会', resolvedPath: root } };
		expect(chooseRoot(inputOf(OWNER_SCENES, notes, [], [root]))).toEqual({ kind: 'continue', name: '読書会', link: '[[読書会]]', existingPath: root });
	});

	it('gives the new-import name when the user chooses to import as a new tree', () => {
		const notes = ownerNotes();
		notes.木の全体 = { ...plain, parent: { link: 'Ideas', resolvedPath: null } };
		const input = inputOf(OWNER_SCENES, notes);
		expect(chooseRoot(input).kind).toBe('continue');
		expect(newRoot(input)).toEqual({ kind: 'new', suggested: FOLDER });
		expect(planImport(input, newRoot(input)).skipped).toEqual([{ name: '木の全体', reason: { kind: 'has-parent', link: 'Ideas' } }]);
	});

	it('ignores the parent of a root-level note it will skip, and compares links ignoring case', () => {
		const notes = ownerNotes();
		notes.木の全体 = { hasType: true, type: 'moc', parent: { link: 'Home', resolvedPath: 'Home.md' }, order: undefined, isLongformIndex: false, root: false };
		notes.枝0 = { ...plain, parent: { link: 'Root', resolvedPath: null } };
		notes.枝1 = { ...plain, parent: { link: 'root', resolvedPath: null } };
		expect(chooseRoot(inputOf(OWNER_SCENES, notes))).toMatchObject({ kind: 'continue', name: 'Root' });
	});

	it('continues the existing root even when one root-level note was moved under another note by hand', () => {
		const root = `${FOLDER}/${FOLDER}.md`;
		const notes = ownerNotes();
		notes.木の全体 = { ...plain, parent: { link: FOLDER, resolvedPath: root } };
		notes.枝1 = { ...plain, parent: { link: '別の枝', resolvedPath: 'other/別の枝.md' } };
		expect(chooseRoot(inputOf(OWNER_SCENES, notes, [], [root]))).toEqual({ kind: 'continue', name: FOLDER, link: `[[${FOLDER}]]`, existingPath: root });
	});

	it('looks at notes that moved up under the root because their root-level parent is skipped', () => {
		const notes = ownerNotes();
		notes.枝0 = { hasType: true, type: 'moc', parent: null, order: undefined, isLongformIndex: false, root: false };
		notes.木の全体 = { hasType: true, type: 'moc', parent: null, order: undefined, isLongformIndex: false, root: false };
		notes.詰まり = { ...plain, parent: { link: 'Custom', resolvedPath: null } };
		expect(chooseRoot(inputOf(OWNER_SCENES, notes))).toMatchObject({ kind: 'continue', name: 'Custom' });
	});

	it('keeps continuing a half-finished import when another root-level note has a hand-set parent that resolves', () => {
		const notes = ownerNotes();
		notes.木の全体 = { ...plain, parent: { link: 'Other', resolvedPath: 'x/Other.md' } };
		notes.枝0 = { ...plain, parent: { link: 'MyRoot', resolvedPath: null } };
		notes.詰まり = { ...plain, parent: { link: '枝0', resolvedPath: `${FOLDER}/枝0.md` } };
		expect(chooseRoot(inputOf(OWNER_SCENES, notes))).toEqual({ kind: 'continue', name: 'MyRoot', link: '[[MyRoot]]', existingPath: null });
	});

	it('follows the root that most notes point to when two roots share the branch folder', () => {
		const a = `${FOLDER}/A.md`;
		const b = `${FOLDER}/B.md`;
		const notes = ownerNotes();
		notes.木の全体 = { ...plain, parent: { link: 'A', resolvedPath: a } };
		notes.枝0 = { ...plain, parent: { link: 'A', resolvedPath: a } };
		notes.詰まり = { ...plain, parent: { link: 'B', resolvedPath: b } };
		expect(chooseRoot(inputOf(OWNER_SCENES, notes, [], [a, b]))).toMatchObject({ kind: 'continue', existingPath: a });
	});

	it('does not take a hand-written placeholder parent deeper in scenes for a stopped import', () => {
		const notes = ownerNotes();
		notes.詰まり = { ...plain, parent: { link: 'TODO', resolvedPath: null } };
		expect(chooseRoot(inputOf(OWNER_SCENES, notes)).kind).toBe('new');
	});

	it('skips a scene note that is already a root and hangs its children under the new root', () => {
		const notes = ownerNotes();
		notes.枝0 = { ...plain, root: true };
		const input = inputOf(OWNER_SCENES, notes);
		const plan = planImport(input, chooseRoot(input));
		expect(plan.skipped).toEqual([{ name: '枝0', reason: { kind: 'root' } }]);
		expect(plan.writes.find((write) => write.name === '詰まり')).toMatchObject({ parent: '[[読書会の集客]]', reattachedFrom: '枝0' });
	});

	it('passes over a first note whose parent is plain text when it looks for a stopped import', () => {
		const notes = ownerNotes();
		notes.木の全体 = { ...plain, parent: { link: null, resolvedPath: null } };
		notes.枝0 = { ...plain, parent: { link: 'MyRoot', resolvedPath: null } };
		expect(chooseRoot(inputOf(OWNER_SCENES, notes))).toMatchObject({ kind: 'continue', name: 'MyRoot' });
	});

	it('does not continue from an unresolved link with a folder, which no import writes', () => {
		const notes = ownerNotes();
		notes.木の全体 = { ...plain, parent: { link: 'sub/Root', resolvedPath: null } };
		expect(chooseRoot(inputOf(OWNER_SCENES, notes)).kind).toBe('new');
	});

	it('starts a new import when root-level notes point to different notes, or to a note that is not this import\'s root', () => {
		const split = ownerNotes();
		split.木の全体 = { ...plain, parent: { link: 'A', resolvedPath: null } };
		split.枝0 = { ...plain, parent: { link: 'B', resolvedPath: null } };
		expect(chooseRoot(inputOf(OWNER_SCENES, split)).kind).toBe('new');

		const elsewhere = ownerNotes();
		elsewhere.木の全体 = { ...plain, parent: { link: '別の木', resolvedPath: 'other/別の木.md' } };
		expect(chooseRoot(inputOf(OWNER_SCENES, elsewhere, [], ['other/別の木.md'])).kind).toBe('new');
	});
});

describe('planImport', () => {
	it('adds parent and order following scenes, and type only to notes without a type key', () => {
		const input = inputOf(OWNER_SCENES, ownerNotes());
		const plan = planImport(input, chooseRoot(input));
		expect(plan.rootName).toBe(FOLDER);
		expect(plan.rootPath).toBe(`${FOLDER}/${FOLDER}.md`);
		expect(plan.createRoot).toBe(true);
		expect(plan.nameTaken).toBe(false);
		expect(plan.upToDate).toBe(false);
		expect(plan.skipped).toEqual([]);
		expect(writesOf(input)).toEqual([
			['木の全体', '[[読書会の集客]]', 10, false],
			['枝0', '[[読書会の集客]]', 20, false],
			['詰まり', '[[枝0]]', 10, false],
			['告知', '[[枝0]]', 20, false],
			['枝1', '[[読書会の集客]]', 30, false],
			['始まるか', '[[枝1]]', 10, false],
			['数字は届くか', '[[枝1]]', 20, false],
			['資料1', '[[読書会の集客]]', 40, true],
		]);
	});

	it('writes a link with folders when the parent\'s name is also used elsewhere in the vault', () => {
		const input = inputOf(OWNER_SCENES, ownerNotes(), ['archive/枝0.md']);
		expect(writesOf(input)[2]).toEqual(['詰まり', `[[${FOLDER}/枝0]]`, 10, false]);
	});

	it('skips missing notes, other types and repeats, and puts their children under the nearest kept ancestor', () => {
		const notes = ownerNotes();
		delete notes.枝0;
		notes.枝1 = { hasType: true, type: 'table', parent: null, order: undefined, isLongformIndex: false, root: false };
		const input = inputOf([...OWNER_SCENES, '詰まり', ['二回目の子']], { ...notes, 二回目の子: plain });
		const plan = planImport(input, chooseRoot(input));
		expect(plan.skipped).toEqual([
			{ name: '枝0', reason: { kind: 'missing' } },
			{ name: '枝1', reason: { kind: 'other-type', type: 'table' } },
			{ name: '詰まり', reason: { kind: 'duplicate' } },
		]);
		expect(plan.writes.map((write) => [write.name, write.parent, write.order, write.reattachedFrom])).toEqual([
			['木の全体', '[[読書会の集客]]', 10, null],
			['詰まり', '[[読書会の集客]]', 20, '枝0'],
			['告知', '[[読書会の集客]]', 30, '枝0'],
			['始まるか', '[[読書会の集客]]', 40, '枝1'],
			['数字は届くか', '[[読書会の集客]]', 50, '枝1'],
			['資料1', '[[読書会の集客]]', 60, null],
			// 2 回目の位置の子は、そのノートの最初の位置の下に入る。
			['二回目の子', '[[詰まり]]', 10, null],
		]);
	});

	it('leaves notes that already have a parent and lists them, without joining another tree', () => {
		const notes = ownerNotes();
		notes.木の全体 = { ...plain, parent: { link: '別の木', resolvedPath: 'other/別の木.md' } };
		notes.詰まり = { ...plain, parent: { link: '手で付けた親', resolvedPath: null } };
		const input = inputOf(OWNER_SCENES, notes, [], ['other/別の木.md']);
		const plan = planImport(input, chooseRoot(input));
		expect(plan.skipped).toEqual([
			{ name: '木の全体', reason: { kind: 'has-parent', link: '別の木' } },
			{ name: '詰まり', reason: { kind: 'has-parent', link: '手で付けた親' } },
		]);
		expect(plan.writes.map((write) => write.name)).toEqual(['枝0', '告知', '枝1', '始まるか', '数字は届くか', '資料1']);
		// 書かないノートも位置は数えるので、続きから打っても order がずれない。
		expect(plan.writes.find((write) => write.name === '告知')?.order).toBe(20);
	});

	it('finishes an import that stopped half way, without a second root', () => {
		const notes = ownerNotes();
		notes.木の全体 = { ...plain, parent: { link: FOLDER, resolvedPath: null } };
		notes.枝0 = { ...plain, parent: { link: FOLDER, resolvedPath: null } };
		notes.詰まり = { ...plain, parent: { link: '枝0', resolvedPath: `${FOLDER}/枝0.md` } };
		const input = inputOf(OWNER_SCENES, notes);
		const plan = planImport(input, chooseRoot(input));
		expect(plan.imported).toEqual(['木の全体', '枝0', '詰まり']);
		expect(plan.skipped).toEqual([]);
		expect(plan.createRoot).toBe(true);
		expect(plan.rootPath).toBe(`${FOLDER}/${FOLDER}.md`);
		expect(writesOf(input).map(([name, , order]) => [name, order])).toEqual([
			['告知', 20], ['枝1', 30], ['始まるか', 10], ['数字は届くか', 20], ['資料1', 40],
		]);
	});

	it('writes nothing once every note and the root are there', () => {
		const root = `${FOLDER}/${FOLDER}.md`;
		const done = ownerNotes();
		const parentsOf: Record<string, string> = { 詰まり: '枝0', 告知: '枝0', 始まるか: '枝1', 数字は届くか: '枝1' };
		for (const name of Object.keys(done)) {
			const parent = parentsOf[name] ?? FOLDER;
			done[name] = { ...plain, parent: { link: parent, resolvedPath: `${FOLDER}/${parent}.md` } };
		}
		const input = inputOf(OWNER_SCENES, done, [], [root]);
		const plan = planImport(input, chooseRoot(input));
		expect(plan.writes).toEqual([]);
		expect(plan.createRoot).toBe(false);
		expect(plan.upToDate).toBe(true);
		expect(plan.imported).toHaveLength(8);
	});

	it('counts a note as imported when its parent resolves to the planned parent, even if the link would now be written longer', () => {
		const root = `${FOLDER}/${FOLDER}.md`;
		const notes = ownerNotes();
		notes.木の全体 = { ...plain, parent: { link: FOLDER, resolvedPath: root } };
		notes.詰まり = { ...plain, parent: { link: '枝0', resolvedPath: `${FOLDER}/枝0.md` } };
		const input = inputOf(OWNER_SCENES, notes, ['archive/枝0.md'], [root]);
		const plan = planImport(input, chooseRoot(input));
		expect(plan.imported).toEqual(['木の全体', '詰まり']);
		expect(plan.writes.find((write) => write.name === '告知')?.parent).toBe(`[[${FOLDER}/枝0]]`);
	});

	it('shows an order it replaces, since a note without parent may still have one', () => {
		const notes = ownerNotes();
		notes.枝0 = { ...plain, order: 3 };
		notes.枝1 = { ...plain, order: 30 };
		const input = inputOf(OWNER_SCENES, notes);
		const plan = planImport(input, chooseRoot(input));
		expect(plan.writes.find((write) => write.name === '枝0')).toMatchObject({ order: 20, replacesOrder: '3' });
		expect(plan.writes.find((write) => write.name === '枝1')).toMatchObject({ order: 30, replacesOrder: null });
	});

	it('cannot import when every note is skipped, instead of saying it is already imported', () => {
		const input = inputOf(['無い', '表'], { 表: { hasType: true, type: 'table', parent: null, order: undefined, isLongformIndex: false, root: false } });
		const plan = planImport(input, chooseRoot(input));
		expect(plan.writes).toEqual([]);
		expect(plan.upToDate).toBe(false);
		expect(plan.canImport).toBe(false);
		expect(plan.skipped.map((scene) => scene.reason.kind)).toEqual(['missing', 'other-type']);
	});

	it('does not hang children under a note that keeps a hand-made parent, and never writes the index itself', () => {
		const notes = ownerNotes();
		notes.枝0 = { hasType: false, type: undefined, parent: { link: 'Elsewhere', resolvedPath: 'other/Elsewhere.md' }, order: undefined, isLongformIndex: false, root: false };
		const input = inputOf([...OWNER_SCENES, 'Index'], { ...notes, Index: { ...plain, hasType: false } });
		const plan = planImport(input, chooseRoot(input));
		expect(plan.writes.filter((write) => ['詰まり', '告知'].includes(write.name)).map((write) => [write.parent, write.reattachedFrom]))
			.toEqual([['[[読書会の集客]]', '枝0'], ['[[読書会の集客]]', '枝0']]);
		expect(plan.writes.map((write) => write.path)).not.toContain(`${FOLDER}/Index.md`);
		expect(plan.skipped).toContainEqual({ name: 'Index', reason: { kind: 'index' } });
	});

	it('does not write into another Longform project\'s index listed as a scene', () => {
		const input = inputOf(['木の全体', ['別の原稿']], { 木の全体: plain, 別の原稿: { ...plain, hasType: false, isLongformIndex: true } });
		const plan = planImport(input, chooseRoot(input));
		expect(plan.writes.map((write) => write.name)).toEqual(['木の全体']);
		expect(plan.skipped).toEqual([{ name: '別の原稿', reason: { kind: 'index' } }]);
	});

	it('sees an earlier import from a note that moved up under the root past a hand-parented note', () => {
		const root = `${FOLDER}/${FOLDER}.md`;
		const input = inputOf(['F', ['C']], {
			F: { ...plain, parent: { link: 'Z', resolvedPath: 'z/Z.md' } },
			C: { ...plain, parent: { link: FOLDER, resolvedPath: root } },
		}, [], [root]);
		expect(chooseRoot(input)).toMatchObject({ kind: 'continue', existingPath: root });
		expect(planImport(input, chooseRoot(input))).toMatchObject({ upToDate: true, imported: ['C'] });
	});

	it('blocks a typed root name that another note has, and cleans the name it uses', () => {
		const input = inputOf(OWNER_SCENES, ownerNotes(), ['archive/取り込んだ木.md']);
		expect(planImport(input, chooseRoot(input), '取り込んだ木').nameTaken).toBe(true);
		expect(planImport(input, chooseRoot(input), 'ＳＮＳ').nameTaken).toBe(false);
		expect(planImport(input, chooseRoot(input), '枝0').nameTaken).toBe(true);
		const cleaned = planImport(input, chooseRoot(input), ' a/b: c ');
		expect(cleaned.rootName).toBe('a b  c');
		expect(cleaned.writes[0]?.parent).toBe('[[a b  c]]');
	});
});

describe('rootNameFrom', () => {
	it('replaces characters that break file names or links, and trims dots and spaces', () => {
		expect(rootNameFrom('a/b\\c:d*e?f"g<h>i|j#k^l[m]n')).toBe('a b c d e f g h i j k l m n');
		expect(rootNameFrom('  ..名前..  ')).toBe('名前');
		expect(rootNameFrom('///')).toBe('問い');
	});

	it('keeps the " 2" that avoids a taken name when it cuts a long name, within 255 bytes', () => {
		expect(rootNameFrom(`${'あ'.repeat(90)} 2`)).toBe(`${'あ'.repeat(80)} 2`);
		const long = rootNameFrom(`${'😀'.repeat(80)} 20251129`);
		expect(new TextEncoder().encode(`${long}.md`).length).toBeLessThanOrEqual(255);
		expect(long.endsWith(' 20251129')).toBe(true);
	});

	it('cuts a long name at a grapheme boundary, within 80 characters and 255 bytes with " 99.md"', () => {
		expect(rootNameFrom('あ'.repeat(100))).toBe('あ'.repeat(80));
		// 1 つ 18 バイトの書記素は、` 99.md` を足して 255 バイトに収まる 13 個まで。
		expect(rootNameFrom('👨‍👩‍👧'.repeat(30))).toBe('👨‍👩‍👧'.repeat(13));
	});
});
