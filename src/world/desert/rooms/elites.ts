/**
 * 第一章的精英怪（docs/ch1-elites-bosses.md）：哪个精英房出哪只。做好一只加一只——还没做的房间先用现有怪加精英词缀顶着（play.ts）。
 * 没有依赖：遭遇编制（play.ts）和进关预载（assets/StageArt.ts）都引它。
 */

/** 精英房 → 这间房的精英池（每局按种子抽一只；只放已经进游戏的） */
export const ROOM_ELITE_POOLS: Readonly<Record<string, readonly string[]>> = {
  // 驼队大营（迷失商队的残营，下沉的沙洼）——用户 2026-12-05：「载乐驼这个是可以放到迷失商队的那一块区域作为精英的」
  //  · 铁甲将军（推着日丸倒着走的大蜣螂）：丸挡正面、蹬出去在残车和矮墙之间弹，洼地里丸滚得更快
  //  · 载乐驼（背上驮着一支乐队的三彩骆驼）：站在洼底，洼沿高——站上沿坡才看得清驼背上的乐俑
  //  · 肥遗（一首两身的旱蛇）：两条身子从营帐、残车之间的空沙地拱出来，头只从两身正中钻出来；残车挡得住扫尾和拍地
  'caravan-basin': ['scarab_general', 'band_camel', 'feiyi'],
  // 寺院前庭：坐像压在正面，两侧回廊，庭中碑、香炉、矮墙
  //  · 九色鹿（从壁画里走出来的鹿王）：跃得过矮墙和香炉，跃不过回廊；壁画影沿它跳过的路线冲——回廊的柱子挡得住人，挡不住影子
  'temple-court': ['nine_deer'],
  // 塔尖广场：正中一座覆钵塔立在矮环台上，四周残墩、幡杆
  //  · 颙（人面四目的大猫头鹰）：栖在塔顶、残墩顶上盯人——绕着塔走断它的视线回盾，四目全睁时打眼睛把它打下来
  'stupa-plaza': ['yong'],
  // 沙下地窟（金色裂缝后面的挑战房「守陵」）：打退两拨，棺台上起来的那只——墓里的东西
  //  · 载乐驼（唐三彩骆驼载乐俑，本来就是墓里的明器）：站在棺台前，乐俑按鼓点轮着出招；地窟窄，两排石柱挡得住乐俑的弹幕
  //  · 铁甲将军（推丸的大蜣螂）：丸在两排石柱和墙之间弹，地窟窄、弹得更密
  crypt: ['band_camel', 'scarab_general'],
};

/** 从精英池里按种子抽一只（r 是这张图的随机数，0..1）；房间没有池子返回 null */
export function pickRoomElite(room: string, r: () => number): string | null {
  const pool = ROOM_ELITE_POOLS[room];
  if (!pool?.length) return null;
  return pool[Math.min(pool.length - 1, Math.floor(r() * pool.length))];
}

/** 精英身上挂的附属件：单独的实体、单独的美术资产（载乐驼背上的四个乐俑），进关时和精英一起预载 */
export const CH1_ELITE_PARTS: readonly string[] = ['band_drummer', 'band_lutist', 'band_piper', 'band_clapper'];

/** 裂缝房「追贡」的宝怪（rooms/chase.ts）：哪一关抽到追贡看种子，所以每张图都预载 */
export const CH1_TREASURE_IDS: readonly string[] = ['tribute_ostrich'];

/** 这一章会出场的精英怪、它们的附属件和宝怪 id（进第一章的图时一并预载模型，不然第一只冒出来的是白模） */
export const CH1_ELITE_IDS: readonly string[] = [...new Set([...Object.values(ROOM_ELITE_POOLS).flat(), ...CH1_ELITE_PARTS, ...CH1_TREASURE_IDS])];
