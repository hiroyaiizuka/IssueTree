import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// `obsidian` の npm パッケージは型だけで、実行できる中身が無い。単体テストでは小さな代役に差し替える。
// Obsidian に依存しない処理は src/core/ に置くと、代役なしでそのまま試せる。
export default defineConfig({
	resolve: {
		alias: {
			obsidian: fileURLToPath(new URL('./tests/obsidian-stub.ts', import.meta.url)),
		},
	},
	test: {
		include: ['tests/**/*.test.ts', 'e2e/**/*.test.ts'],
	},
});
