/**
 * 注册全部 8 种普通敌人（grunt / archer / brute / bomber / wisp / shaman / mortar / marksman）。
 * Game 在构造时调用一次；Boss 由 bosses/index.ts 另行注册。
 */
import { registerEnemy } from './Registry';
import { registerCourtGuard } from './palace/ClayGuard';
import { APSARA_DEF, Apsara } from './types/Apsara';
import { BAND_CAMEL_DEF, BAND_MUSICIAN_DEFS, BandCamel, BandMusician, type BandPart } from './types/BandCamel';
import { NINE_DEER_DEF, NineDeer } from './types/NineDeer';
import { YONG_DEF, Yong } from './types/Yong';
import { FEIYI_DEF, Feiyi } from './types/Feiyi';
import { ARCHER_DEF, Archer } from './types/Archer';
import { BOMBER_DEF, GILT_BEETLE_DEF, Bomber } from './types/Bomber';
import { BRUTE_DEF, Brute } from './types/Brute';
import { FIRE_RAT_DEF, FireRat } from './types/FireRat';
import { GRUNT_DEF, Grunt } from './types/Grunt';
import { JERBOA_BLADE_DEF, JerboaBlade } from './types/JerboaBlade';
import { SCARAB_GENERAL_DEF, SUN_BALL_DEF, ScarabGeneral, SunBall } from './types/ScarabGeneral';
import { SCORPION_ARCHER_DEF, ScorpionArcher } from './types/ScorpionArcher';
import { SAND_WRAITH_DEF, SandWraith } from './types/SandWraith';
import { TOMB_BEAST_DEF, TombBeast } from './types/TombBeast';
import { TRIBUTE_OSTRICH_DEF, TributeOstrich } from './types/TributeOstrich';
import { MARKSMAN_DEF, Marksman } from './types/Marksman';
import { MIRAGE_TOAD_DECOY_DEF, MIRAGE_TOAD_DEF, MirageToad, MirageToadDecoy } from './types/MirageToad';
import { MORTAR_DEF, Mortar } from './types/Mortar';
import { SHAMAN_DEF, Shaman } from './types/Shaman';
import { WISP_DEF, Wisp } from './types/Wisp';
import { registerFrostEnemies } from './frost';
import { registerInfernoEnemies } from './inferno';
import { registerPlateauEnemies } from './plateau';

/** 普通敌人 id（与 DESIGN.md 第 8 节一致） */
export const STANDARD_ENEMY_IDS = ['grunt', 'archer', 'brute', 'bomber', 'wisp', 'shaman', 'mortar', 'marksman'] as const;
export type StandardEnemyId = (typeof STANDARD_ENEMY_IDS)[number];

let registered = false;

export function registerStandardEnemies(): void {
  if (registered) return;
  registered = true;
  registerCourtGuard();
  registerEnemy(GRUNT_DEF, (ctx, opts) => new Grunt(ctx, opts));
  registerEnemy(ARCHER_DEF, (ctx, opts) => new Archer(ctx, opts));
  registerEnemy(BRUTE_DEF, (ctx, opts) => new Brute(ctx, opts));
  registerEnemy(BOMBER_DEF, (ctx, opts) => new Bomber(ctx, opts));
  registerEnemy(GILT_BEETLE_DEF, (ctx, opts) => new Bomber(ctx, opts, GILT_BEETLE_DEF));
  registerEnemy(WISP_DEF, (ctx, opts) => new Wisp(ctx, opts));
  registerEnemy(SHAMAN_DEF, (ctx, opts) => new Shaman(ctx, opts));
  registerEnemy(MORTAR_DEF, (ctx, opts) => new Mortar(ctx, opts));
  registerEnemy(MARKSMAN_DEF, (ctx, opts) => new Marksman(ctx, opts));
  // 第一章新阵容（docs/art/enemy-roster-v2.md）：逐个实装中
  registerEnemy(MIRAGE_TOAD_DEF, (ctx, opts) => new MirageToad(ctx, opts));
  registerEnemy(MIRAGE_TOAD_DECOY_DEF, (ctx, opts) => new MirageToadDecoy(ctx, opts));
  registerEnemy(JERBOA_BLADE_DEF, (ctx, opts) => new JerboaBlade(ctx, opts));
  registerEnemy(SCORPION_ARCHER_DEF, (ctx, opts) => new ScorpionArcher(ctx, opts));
  registerEnemy(SAND_WRAITH_DEF, (ctx, opts) => new SandWraith(ctx, opts));
  registerEnemy(FIRE_RAT_DEF, (ctx, opts) => new FireRat(ctx, opts));
  // 坦克位：三彩镇墓兽（2026-10-07 替换驼碑力士）
  registerEnemy(TOMB_BEAST_DEF, (ctx, opts) => new TombBeast(ctx, opts));
  // 辅助位：邪飞天（悬浮琵琶单独建模）
  registerEnemy(APSARA_DEF, (ctx, opts) => new Apsara(ctx, opts));
  // 第一章精英（docs/ch1-elites-bosses.md）：铁甲将军（推着「日丸」倒着走的大蜣螂）和它的日丸（附属件：挡子弹、能打爆，图鉴不列）
  registerEnemy(SCARAB_GENERAL_DEF, (ctx, opts) => new ScarabGeneral(ctx, opts));
  registerEnemy(SUN_BALL_DEF, (ctx, opts) => new SunBall(ctx, opts));
  // 第一章精英 · 载乐驼（背上驮着一支乐队的三彩骆驼）和它背上的四个乐俑（附属件：各有血、能单独打掉，图鉴不列）
  registerEnemy(BAND_CAMEL_DEF, (ctx, opts) => new BandCamel(ctx, opts));
  const BAND_PARTS: readonly BandPart[] = ['drum', 'pipa', 'bili', 'clapper'];
  BAND_MUSICIAN_DEFS.forEach((def, i) => registerEnemy(def, (ctx, opts) => new BandMusician(ctx, opts, BAND_PARTS[i])));
  // 第一章精英 · 九色鹿（从敦煌壁画里走出来的鹿王：一跃留一张壁画影，影子两秒后照着路线再冲一遍）
  registerEnemy(NINE_DEER_DEF, (ctx, opts) => new NineDeer(ctx, opts));
  // 第一章精英 · 颙（人面四目的大猫头鹰：栖在高处盯着你，看得见你就抽干你的护盾；四目全睁射日光）
  registerEnemy(YONG_DEF, (ctx, opts) => new Yong(ctx, opts));
  // 第一章精英 · 肥遗（一首两身的旱蛇：两条身子从沙里拱出来扫、砸、挡子弹，头从两身中间钻出来咬人吐日火；半血后两身绞成圈）
  registerEnemy(FEIYI_DEF, (ctx, opts) => new Feiyi(ctx, opts));
  // 第一章支线裂缝「追贡」的宝怪：贡鸵（不打人，只管跑；限时杀掉才有重赏）
  registerEnemy(TRIBUTE_OSTRICH_DEF, (ctx, opts) => new TributeOstrich(ctx, opts));
  // 第二章新阵容：分组注册（src/enemies/frost/）
  registerFrostEnemies();
  // 第三章新阵容：分组注册（src/enemies/inferno/）
  registerInfernoEnemies();
  registerPlateauEnemies();
}
