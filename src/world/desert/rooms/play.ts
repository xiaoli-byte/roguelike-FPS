import type { UnityWave, UnityWaveEntry } from '../../UnityLevelLibrary';
import type { MapPlay, PlayEncounter, RoomPlayBase } from '../redo/play';
import type { RoomsLayout } from './generate';
import { rngOf, type CrackKind, type Rng } from './types';
import { pickRoomElite } from './elites';

/**
 * 房间链的遭遇编制。手写大图的波次是照那张图的地形写的（「贴着长城残墙推进」「上河心洲」），房间是模块拼的、地形不一样，
 * 所以每个模块有自己的一套波次：一间房问一个问题——问题出在这间房的掩体 / 高低差和这一波怪的机制上，提示写的也是这间房里看得见的东西。
 * 据点的名字、奖励沿用手写图那一处的（奖励是按全章的经济排的）；波次强度按这是第几间（depth）、第几张图（stage）往上加。
 *
 * 怪：跳鼠刀客 jerboa_blade（近战、会跳）、蝎卫 scorpion_archer（弩手）、火浣鼠 fire_rat（滚过来自爆）、蜃楼蟾 mirage_toad（吊射 + 分身）、
 * 沙魇 sand_wraith（潜沙伏击）、镇墓兽 tomb_beast（正面格挡的重甲）、飞天 apsara（给同伴加护的辅助）。
 * 精英房最后一波出这一章新做的精英怪（elites.ts 的 ROOM_ELITE_POOLS，每局按种子抽一只；还没做的房间先用现有怪加精英词缀顶着）。
 */
type Entry = Partial<Omit<UnityWaveEntry, 'enemy' | 'count'>>;
const e = (enemy: string, count: number, o: Entry = {}): UnityWaveEntry => ({
  enemy, count, elite: false, affix: '', role: 0, arrivalDelay: -1, lane: -1, holdBack: true, via: 0, ...o,
});
const wave = (label: string, hint: string, entries: UnityWaveEntry[], triggerRemaining = 1, delay = 1.6): UnityWave => ({
  label, hint, triggerRemaining, delay, entries: entries.filter(x => x.count > 0),
});

interface Tune {
  /** 这是这张图的第几场仗（0 起） */
  depth: number;
  /** 第几张图（1-1 = 0，1-2 / 1-A = 1，1-3 = 2） */
  stage: number;
  r: Rng;
}
/** 数量随进度加：每深一间 / 每后一张图多半只 */
const n = (t: Tune, base: number, gain = 0.5): number => Math.round(base + (t.depth + t.stage) * gain);

type WaveMaker = (t: Tune) => UnityWave[];

/** 各模块的波次。每条注释写的是这间房问的问题 */
const WAVES: Record<string, WaveMaker> = {
  // 戈壁残营：营火圈（两顶帐篷、货摊）是场地中间的一坨大掩体——蝎卫隔着它对射，跳鼠绕过来。问：先收拾绕后的，还是顶着弩箭冲过去
  'gravel-camp': t => [
    wave('营地哨兵', '蝎卫隔着营帐压制——贴着矮墙换掩体，先收拾绕过来的跳鼠', [e('jerboa_blade', n(t, 4)), e('scorpion_archer', 2, { arrivalDelay: 1.2, role: 3 })]),
    wave('沙下回马枪', '沙魇从营火旁的沙里钻出来——脚下亮圈就跑开', [e('sand_wraith', 1 + (t.stage > 0 ? 1 : 0)), e('jerboa_blade', n(t, 2)), e('fire_rat', t.depth + t.stage > 0 ? 2 : 0)], 2),
  ],
  // 雅丹石阵：三四座残墩把视线切成几条巷子——蜃楼蟾躲在墩后吊射，直线打不着。问：绕哪条巷子去找真身
  'yardang-field': t => [
    wave('石阵蜃影', '蜃楼蟾躲在残墩后面吊射——绕着墩子找真身，分身打不坏', [e('mirage_toad', 2, { role: 5 }), e('jerboa_blade', n(t, 3))]),
    wave('绕墩伏击', '跳鼠贴着墩脚包过来，沙魇在巷子的沙里——别在窄处停', [e('jerboa_blade', n(t, 3)), e('sand_wraith', 1), e('scorpion_archer', t.stage > 0 ? 2 : 1, { role: 3 })], 2, 1.2),
  ],
  // 烽燧台：一侧 3.6 m 的夯土台，弩卫在台上俯射，两头各一条坡道。问：抢哪条坡道上台，还是贴着台根走死角
  'beacon-fort': t => [
    wave('台上弩阵', '蝎卫在烽燧台上俯射——从两头的坡道抢上台，或者贴着台根走它的死角', [e('scorpion_archer', n(t, 2, 0.34), { role: 4 }), e('jerboa_blade', n(t, 3))]),
    wave('冲坡', '镇墓兽顺着坡道冲下来——侧闪，打它背后的裂缝', [e('tomb_beast', 1), e('jerboa_blade', n(t, 2)), e('apsara', t.depth + t.stage > 1 ? 1 : 0, { arrivalDelay: 1.5 })], 1, 1.8),
  ],
  // 屋脊之海：只露屋顶的民居，屋脊上能站。火浣鼠只在沙面上滚。问：上不上屋顶
  'buried-roofs': t => [
    wave('沙下的街', '火浣鼠贴着沙面滚过来会炸——跳上屋脊让它滚过去', [e('fire_rat', n(t, 3)), e('sand_wraith', 1 + (t.stage > 1 ? 1 : 0)), e('jerboa_blade', 2)]),
    wave('飞天降临', '飞天在给同伴加护——先打她的琵琶，再清屋脊间的弩卫', [e('apsara', 1), e('scorpion_archer', 2, { role: 3 }), e('fire_rat', n(t, 2))], 1, 2),
  ],
  // 残街：一条长街，两排店铺夹着，店铺之间有巷口。问：镇墓兽顺街冲过来时躲进哪个巷口
  'ruin-street': t => [
    wave('长街伏兵', '弩卫守着街那头——借货摊和矮墙一段一段往前推', [e('jerboa_blade', n(t, 3)), e('scorpion_archer', 2, { role: 4 })]),
    wave('顺街冲锋', '镇墓兽顺街冲过来——闪进店铺之间的巷口，等它冲过头再打背后', [e('tomb_beast', 1), e('apsara', 1, { arrivalDelay: 1.2 }), e('jerboa_blade', n(t, 2)), e('fire_rat', t.stage > 1 ? 2 : 0)], 1, 1.8),
  ],
  // 井台集市：正中一圈下沉的井台是个坑，台沿一圈石柱。问：站坑里（柱子挡弩箭、火浣鼠会滚下来）还是站台沿
  'well-plaza': t => [
    wave('井台蜃影', '蜃楼蟾蹲在井台沿上吊射——借石柱挡，绕过去打真身', [e('mirage_toad', 2, { role: 5 }), e('jerboa_blade', n(t, 3))]),
    wave('集市乱战', '火浣鼠往井台里滚——别待在坑底，上台沿', [e('fire_rat', n(t, 3)), e('scorpion_archer', 2, { role: 3 }), e('jerboa_blade', 2)]),
  ],
  // 坎儿井：两道两米深的暗渠斜穿场地，土桥过渠，渠两头土坡下渠。问：下渠躲弩箭（火浣鼠会滚进来、两头一堵就是死胡同），还是在渠沿上跳着打
  'karez-trench': t => [
    wave('隔渠对射', '蝎卫隔着暗渠放箭——下到渠里走，弩箭打不着；渠两头有土坡上下', [e('scorpion_archer', n(t, 2, 0.34), { role: 3 }), e('jerboa_blade', n(t, 3))]),
    wave('渠里的东西', '沙魇和跳鼠从渠底钻出来，火浣鼠往渠里滚——别在渠底停，走土桥和渠沿', [e('sand_wraith', 1 + (t.stage > 0 ? 1 : 0)), e('fire_rat', n(t, 2)), e('jerboa_blade', n(t, 2)), e('apsara', t.depth + t.stage > 2 ? 1 : 0, { arrivalDelay: 1.5 })], 1, 1.6),
  ],
  // 沙丘脊：一道四五米高的沙丘脊横在中间，西坡缓、东坡陡，净路从鞍口过。问：爬上脊顶居高打（站在脊线上一排弩箭都看得见你），还是从鞍口钻过去
  'dune-ridge': t => [
    wave('脊后的弩阵', '蝎卫守在沙脊背后——脊顶站不住，从鞍口或者脊的两头绕过去；跳鼠会翻脊扑下来', [e('scorpion_archer', n(t, 2, 0.34), { role: 4 }), e('jerboa_blade', n(t, 3))]),
    wave('落沙面', '火浣鼠顺着陡坡滚下来——别站在陡坡底下；蜃楼蟾躲在脊后吊射，翻过去打真身', [e('fire_rat', n(t, 3)), e('mirage_toad', 1 + (t.stage > 0 ? 1 : 0), { role: 5 }), e('jerboa_blade', 2)], 1, 1.6),
  ],
  // ── 精英场（比普通房大一圈，三波，最后一波是精英） ──
  // 驼队大营：下沉的沙洼，营帐和残车绕着洼底，四周坡上是弩卫。最后一波的精英每局在池子里抽（elites.ts）
  'caravan-basin': t => {
    // 精英池按种子抽一只（只抽一次：t.r 每调一次就往下走一个数）
    const elite = pickRoomElite('caravan-basin', t.r);
    // 第一关（1-1）的精英战：上一波清干净精英才来、身边少带一个弩手——自动对战测下来，精英那一波里小怪的伤害比精英本身还多一半，
    // 头一回见精英要能专心看它的招（2026-12-08）。1-2 起照常和残兵叠在一起
    const gate = t.stage > 0 ? 1 : 0;
    return [
      wave('沙暴前锋', '火浣鼠顺着洼坡滚下来——别待在洼底', [e('fire_rat', n(t, 3)), e('jerboa_blade', n(t, 3), { arrivalDelay: 1 }), e('scorpion_archer', 2, { role: 3 })]),
      wave('风沙压境', '蜃楼蟾在营帐后面吊射，跳鼠借着残车逼近', [e('mirage_toad', 1 + (t.stage > 0 ? 1 : 0), { role: 5 }), e('jerboa_blade', n(t, 3)), e('sand_wraith', 1)], 2, 1.5),
      elite === 'band_camel'
        // 载乐驼（天生精英）：站在洼底，背上四个乐俑按鼓点轮番出招；洼沿高，站上坡才看得清驼背——问：先打掉哪个乐俑
        ? wave('载乐驼', '听鼓点：鼓声一响地上起音波圈，跳过去；先把驼背上的乐俑一个个打下来——少一个少一招，但拍子越来越急', [e('band_camel', 1), e('scorpion_archer', t.stage > 0 ? 1 : 0, { role: 4 }), e('jerboa_blade', n(t, 2), { arrivalDelay: 2.5 })], gate, 2.2)
        // 肥遗（天生精英）：两条身子在残车之间拱出来扫、砸，头藏在沙下、只从两条身子正中钻出来——问：站哪儿等它露头
        : elite === 'feiyi'
        ? wave('肥遗', '头只从两条身子正中钻出来（先鼓沙包）——打它额上的日鳞；打身子只吃三成伤害。半血后两身绞成圈，圈里脚下鼓沙就挪', [e('feiyi', 1), e('scorpion_archer', t.stage > 0 ? 1 : 0, { role: 4 }), e('jerboa_blade', n(t, 2), { arrivalDelay: 2.5 })], gate, 2.2)
        // 铁甲将军（天生精英）：日丸挡在正面，蹬出去在营帐、残车之间反弹；洼底是丸滚得最快的地方
        : wave('铁甲将军', '日丸挡在它前面——等它把丸蹬出去、跑去捡的时候打背上的日斑；丸打爆了它会翻倒', [e('scarab_general', 1), e('scorpion_archer', t.stage > 0 ? 2 : 1, { role: 4 }), e('jerboa_blade', n(t, 2), { arrivalDelay: 2 })], gate, 2.2),
    ];
  },
  // 塔尖广场：正中一座覆钵塔立在矮环台上，把场地变成一圈环形跑道。问：绕着塔跟精英兜圈子，谁先绕到谁背后
  'stupa-plaza': t => [
    wave('镇墓', '镇墓兽正面格挡——绕着塔兜到它背后打裂缝', [e('tomb_beast', 1), e('jerboa_blade', n(t, 3)), e('scorpion_archer', 2, { role: 3 })]),
    wave('塔前混编', '蜃楼蟾隔着塔吊射——塔身挡得住，别站在落点上', [e('mirage_toad', 2, { role: 5 }), e('fire_rat', n(t, 3)), e('apsara', 1, { arrivalDelay: 1.5 })], 2, 1.6),
    pickRoomElite('stupa-plaza', t.r) === 'yong'
      // 颙（天生精英）：栖在塔顶、残墩上，看得见你就抽干你的护盾——问：绕着塔走断它的视线，还是顶着它打眼睛
      ? wave('颙', '被它盯着护盾回不来——躲到塔后面、残墩后面断它的视线；四只眼全睁开的时候打眼睛，把它打下来', [e('yong', 1), e('jerboa_blade', n(t, 3), { arrivalDelay: 2 }), e('fire_rat', n(t, 2), { arrivalDelay: 4 })], 1, 2.2)
      : wave('守塔的', '精英弩卫快得很——借残墩卡它的视线，先清掉给它加护的飞天', [e('scorpion_archer', 1, { elite: true, affix: 'swift', role: 4 }), e('tomb_beast', 1, { elite: t.stage > 1 }), e('jerboa_blade', n(t, 2))], 1, 2.2),
  ],
  // 寺院前庭：坐像压在正面，两侧回廊，庭中碑、香炉、矮墙。问：回廊的柱列是掩体也是它们的——抢哪一侧
  'temple-court': t => [
    wave('前庭守卫', '镇墓兽正面格挡——借庭中的碑绕到它背后', [e('tomb_beast', 1), e('jerboa_blade', n(t, 3)), e('scorpion_archer', 2, { role: 4 })]),
    wave('飞天赐福', '先打飞天的琵琶，再清滚进来的火浣鼠', [e('apsara', 1), e('fire_rat', n(t, 3)), e('mirage_toad', 1, { role: 5 })], 2, 1.6),
    pickRoomElite('temple-court', t.r) === 'nine_deer'
      // 九色鹿（天生精英）：一跃十几米、越过人落到身后，起跳处留一张壁画影，两秒后影子照着路线贴地冲一遍——问：别站在它跳过的那条线上
      ? wave('九色鹿', '它跳过的地方会留下壁画影，地上亮着的那条线两秒后影子会冲过来——让开；它停下来回头看你的时候是破绽，打头', [e('nine_deer', 1), e('scorpion_archer', 1, { role: 4 }), e('jerboa_blade', n(t, 2), { arrivalDelay: 2.5 })], 1, 2.2)
      : wave('护法', '精英护法一对——回廊的柱子挡得住弩箭，把镇墓兽引到柱列里打', [e('tomb_beast', 1, { elite: true }), e('scorpion_archer', 1, { elite: true, role: 4 }), e('jerboa_blade', n(t, 2))], 1, 2.2),
  ],
};

/** 站位角色序列（0 自动 / 1 正面 / 2 侧袭 / 3 远程 / 4 狙击 / 5 炮手 / 6 辅助）：编译时按这间房的地形摆锚点，远程 / 狙击优先高处 */
const ROLES = [1, 1, 2, 2, 3, 3, 4, 5, 6, 1], LANES = [0, 1, 2, 0, 1, 2, 0, 1, 2, 1];

const STAGE_ORDER: Record<string, number> = { '1-1': 0, '1-2': 1, '1-A': 1, '1-3': 2 };

/**
 * 房间链那张图的玩法数据：光 / 雾 / 天气 / 调色照 base（redo/play.ts 的 ROOM_PLAY），遭遇一间房一场——
 * 名字照配方（generate.ts 的 RECIPES），波次按模块，前一间清了才开后一间；清场宝箱一律是秘卷三选一，精英房保底精良
 * （2026-12-12 用户：「每个关卡开出来的宝箱应该是密卷，然后从怪物身上有几率掉落枪械」——枪从怪身上掉，progression/Loot.ts）。
 * 藏宝、首领没有（地窟的挑战由房间运行时管）
 */
export function roomPlay(id: string, layout: RoomsLayout, base: RoomPlayBase | null): MapPlay | null {
  if (!base) return null;
  const r = rngOf((layout.seed ^ 0x51f15e) >>> 0);
  const stage = STAGE_ORDER[id] ?? 0;
  const encounters: PlayEncounter[] = [];
  const fights = layout.rooms.filter(x => x.title);
  fights.forEach((room, depth) => {
    const make = WAVES[room.module] ?? WAVES['gravel-camp'];
    const elite = room.kind === 'elite';
    encounters.push({
      title: room.title!, optional: false,
      requires: depth > 0 ? [fights[depth - 1].title!] : [],
      reward: elite ? 'scroll:min=1' : 'scroll', chestOffset: [0, 0, 0], difficulty: 0,
      // 房间是关着的：走进去十来米（场地半径以内 2 m）、看得见场地中心就开打
      triggerRadius: 18, arenaRadius: 16, entryDepth: 2, requireSight: true, autoTrigger: true, roadside: false,
      roles: ROLES, lanes: LANES,
      waves: make({ depth, stage, r }),
    });
  });
  return { ...base, encounters, caches: [], bosses: [] };
}

// ───────────── 裂缝后面的挑战 ─────────────

export type VaultKind = CrackKind;
export interface VaultPlan {
  kind: VaultKind;
  title: string;
  /** 进去时的一句话（规则） */
  brief: string;
  /** 几波小怪（每波：怪 id → 只数），打完一波出下一波 */
  waves: { enemy: string; count: number; elite?: boolean; affix?: string; bier?: boolean }[][];
  /** 限时（秒）；0 = 不限时 */
  seconds: number;
  /** 追贡：那只宝怪的 id */
  runner?: string;
}

/**
 * 裂缝后面考什么。一关两条裂缝、各考哪一种由生成器按种子抽（types.ts 的 crackKinds），这里按种类出规则：
 *  - guardian 守陵（地窟）：两波小怪，最后棺台上起一只精英
 *  - urns 破瓮（地窟）：限时打碎满窟的鎏金瓮，小怪不停地骚扰——不用杀光，瓮碎完就算成；超时瓮里的东西化成精英
 *  - lamps 点灯（地窟）：四盏长明灯按亮起的顺序打，打错一盏就涌一波伏兵——全对一只怪都不用打
 *  - chase 追贡（天井）：一只驮着四罐贡品的贡鸵绕着岩台跑，不打人、血厚、跑得比人快；限时杀掉整驮都归你，杀不掉它钻缝跑了
 *    （用户 2026-12-05：「这个怪物只有极小的攻击性，但是血量极其厚或者跑得快，玩家要想办法在限时的时间内击杀才会掉落丰厚奖励」）
 * kind 不给 = 地窟那三种里按种子挑一种（老接口，检视页和测试用）
 */
export function vaultPlan(id: string, seed: number, kind?: VaultKind): VaultPlan {
  const r = rngOf((seed ^ 0x7a11f) >>> 0), stage = STAGE_ORDER[id] ?? 0;
  kind ??= (['guardian', 'urns', 'lamps'] as const)[Math.floor(r() * 3)];
  if (kind === 'chase') return {
    kind, title: '追贡', brief: '驮着贡罐的贡鸵不咬人、只管跑——限时杀掉它，整驮贡品都归你',
    waves: [], seconds: 50 - stage * 2, runner: 'tribute_ostrich',
  };
  if (kind === 'urns') return {
    kind, title: '破瓮', brief: '限时打碎窟里所有的鎏金瓮——不用理小怪，瓮碎完就算成',
    waves: [[{ enemy: 'jerboa_blade', count: 3 }], [{ enemy: 'jerboa_blade', count: 2 }, { enemy: 'fire_rat', count: 2 }]],
    seconds: 40 - stage * 3,
  };
  if (kind === 'lamps') return {
    kind, title: '点灯', brief: '四盏长明灯会依次亮一遍——照着顺序打；打错一盏，墓里的东西就醒一批',
    waves: [[{ enemy: 'jerboa_blade', count: 3 }, { enemy: 'sand_wraith', count: 1 }], [{ enemy: 'scorpion_archer', count: 2 }, { enemy: 'fire_rat', count: 2 }], [{ enemy: 'tomb_beast', count: 1 }, { enemy: 'jerboa_blade', count: 2 }]],
    seconds: 0,
  };
  // 最后一波：棺台上起来一只「墓里的东西」（elites.ts 的地窟精英池，按种子抽；天生精英，不挂词缀），bier = 从棺台上现身
  const tomb = pickRoomElite('crypt', r) ?? 'tomb_beast';
  return {
    kind, title: '守陵', brief: '打退守陵的两拨，棺台上的东西才会起来',
    waves: [
      [{ enemy: 'jerboa_blade', count: 4 }, { enemy: 'scorpion_archer', count: 1 }],
      [{ enemy: 'sand_wraith', count: 2 }, { enemy: 'fire_rat', count: 2 + stage }],
      [{ enemy: tomb, count: 1, bier: true, ...(tomb === 'tomb_beast' ? { elite: true } : {}) }, { enemy: 'jerboa_blade', count: 1 + Math.min(1, stage) }],
    ],
    seconds: 0,
  };
}
