import { moment } from 'obsidian';

/** 利用者の時間帯の今日（`YYYY-MM-DD`）。数字は、表示の言語によらず ASCII で書く。 */
export function today(): string {
	return moment().locale('en').format('YYYY-MM-DD');
}
