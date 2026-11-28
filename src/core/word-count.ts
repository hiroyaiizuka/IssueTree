// Obsidian に依存しない処理はここ（src/core/）に置く。単体テストが代役なしで動く。
export function countWords(text: string): number {
	const words = text.trim().split(/\s+/u).filter((word) => word.length > 0);
	return words.length;
}
