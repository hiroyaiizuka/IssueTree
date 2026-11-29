// 毎日の lint。Obsidian の推奨ルール（eslint-plugin-obsidianmd）に、整形のルール（@stylistic）を足したもの。
// `npm run format`、Claude の編集後フック、コミット前フックが、ここに書いたルールで eslint --fix をかける。
// リリース前の審査ゲートは eslint.review.config.mjs（`npm run review:obsidian`）で、こちらとは別。
import obsidianmd from 'eslint-plugin-obsidianmd';
import stylistic from '@stylistic/eslint-plugin';
import globals from 'globals';
import { globalIgnores, defineConfig } from 'eslint/config';

export default defineConfig(
	globalIgnores([
		'node_modules',
		'dist',
		'main.js',
		'e2e',
		'e2e-results',
		'scripts',
		'*.mjs',
		'*.mts',
		'versions.json',
		'package.json',
		'package-lock.json',
		'tsconfig.json',
		'obsidian-review.json',
		'test-vault',
		'tmp',
	]),
	{
		languageOptions: {
			globals: {
				...globals.browser,
			},
			parserOptions: {
				projectService: {
					allowDefaultProject: ['manifest.json', 'tests/*.ts'],
				},
				tsconfigRootDir: import.meta.dirname,
				extraFileExtensions: ['.json'],
			},
		},
	},
	...obsidianmd.configs.recommended,
	{
		// Tests the E2E launcher, which runs in Node and never ships to mobile.
		files: ['tests/e2e-launch-spec.test.ts'],
		rules: { 'obsidianmd/no-nodejs-modules': 'off' },
	},
	{
		files: ['src/**/*.ts', 'tests/**/*.ts'],
		...stylistic.configs.customize({
			indent: 'tab',
			quotes: 'single',
			semi: true,
			braceStyle: '1tbs',
			arrowParens: true,
		}),
	},
);
