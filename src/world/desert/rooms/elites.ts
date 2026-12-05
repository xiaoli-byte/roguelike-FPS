/**
 * 第一章的精英怪（docs/ch1-elites-bosses.md）：哪个精英房出哪只。做好一只加一只——还没做的房间先用现有怪加精英词缀顶着（play.ts）。
 * 没有依赖：遭遇编制（play.ts）和进关预载（assets/StageArt.ts）都引它。
 */
export const ROOM_ELITES: Readonly<Record<string, string>> = {
  // 铁甲将军（推着日丸倒着走的大蜣螂）：丸挡正面、蹬出去在残车和矮墙之间弹，洼地里丸滚得更快
  'caravan-basin': 'scarab_general',
};

/** 裂缝房「追贡」的宝怪（rooms/chase.ts）：哪一关抽到追贡看种子，所以每张图都预载 */
export const CH1_TREASURE_IDS: readonly string[] = ['tribute_ostrich'];

/** 这一章会出场的精英怪和宝怪 id（进第一章的图时一并预载模型，不然第一只冒出来的是白模） */
export const CH1_ELITE_IDS: readonly string[] = [...new Set([...Object.values(ROOM_ELITES), ...CH1_TREASURE_IDS])];
