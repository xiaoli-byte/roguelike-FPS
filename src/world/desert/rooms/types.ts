import type { EntryMode, TerrainOp, V2, WbBlock, WbMat } from '../whitebox/types';

/**
 * 第一章的房间链（2026-12-01，用户定的方向：像《Hades》《枪火重生》那样程序化拼关——
 * 「每个场景都是一个能足够开展战斗的封闭关卡」「进入时做回程边界限制」「击杀完所有怪物可以开启宝箱并解封战斗结界」
 * 「主线必须经过的戈壁带有金色的裂缝…进入挑战房间」「BOSS 战、精英战…稍微宏大一些…战前进行补给的站点和商人、商店」）。
 *
 * 一关 = 起点小院 → 几间战斗房 → （补给站 → 精英房）→ 出口，房间之间是十几米的夹道；主线墙上有一道金色裂缝通进挑战地窟。
 * 房间是模块（modules.ts）：每个模块按随机种子搭出一块「房间片段」，生成器（generate.ts）把片段沿东西向串起来、
 * 在一整块岩台地里挖出房间和夹道，输出白盒（WhiteboxSpec）——编译、探针、导航、装点、散布照旧。
 */
export type Rng = () => number;
export function rngOf(seed: number): Rng {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 图的题材：定岩壁、地面、掩体用哪一路件 */
export type RoomTheme = 'gobi' | 'yardang' | 'city' | 'cliff';
export type RoomKind = 'start' | 'combat' | 'elite' | 'supply' | 'vault' | 'exit';
/**
 * 金色裂缝后面那间挑战房考什么（2026-12-05 用户：「游戏可以多一些支线裂缝」——一关开两条，四种里按种子不重复地抽）：
 * 守陵 / 破瓮 / 点灯在盖了顶的地窟里（crypt 模块），追贡在露天的天井里（tribute-run 模块，追一只驮着贡罐逃跑的贡鸵）
 */
export type CrackKind = 'guardian' | 'urns' | 'lamps' | 'chase';
export const CRACK_KINDS: readonly CrackKind[] = ['guardian', 'urns', 'lamps', 'chase'];
/** 一关开几条裂缝 */
export const CRACKS_PER_STAGE = 2;
/** 这一关的几条裂缝各考什么：按种子洗牌取前几种（同一关里不重样）；pin 钉死第一条（调试：网址 crack=chase） */
export function crackKinds(seed: number, pin?: CrackKind | null): CrackKind[] {
  const r = rngOf((seed ^ 0x7a11f) >>> 0), a = [...CRACK_KINDS];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  if (pin && CRACK_KINDS.includes(pin)) { a.splice(a.indexOf(pin), 1); a.unshift(pin); }
  return a.slice(0, CRACKS_PER_STAGE);
}

/** 一个模块搭出来的房间片段。本地坐标：x 向东（入口在 −X、出口在 +X），z 向南，原点在房间中心，地面高度 0 */
export interface RoomFragment {
  module: string;
  name: string;
  kind: RoomKind;
  /** 房间轮廓（本地多边形）：里面是地面，外面是岩壁 */
  outline: V2[];
  /** 入口 / 出口的门洞中心（落在轮廓的西沿 / 东沿上） */
  gateIn: V2;
  gateOut: V2;
  /** 净路：入口外 → 两个拐点 → 出口外（撒掩体时让开的那条线；主线的路线点取它的两个拐点） */
  lane: V2[];
  floor: WbMat;
  terrain: TerrainOp[];
  blocks: WbBlock[];
  /** 交战场地（据点）：中心和半径。没有 = 这间不打仗 */
  arena?: { at: V2; r: number };
  /** 怪的入场点 */
  entries: { at: V2; mode: EntryMode; from?: V2; name: string }[];
  /** 出生点（起点小院）、出口祭坛前（出口院）、补给营 / 商人（补给站） */
  spawn?: V2;
  exit?: V2;
  camp?: V2;
  /** 补给站的货摊背后（靠墙那一侧）的一点：商店的摊位弧背对它、门面朝 camp → 净路 */
  campBack?: V2;
  /**
   * 挑战房：进去以后站哪儿、宝箱摆哪儿；open = 露天（不盖岩顶）。
   * 追贡的天井另给：track = 贡鸵绕的环形跑道（首尾相接的路点）、runner = 它从哪儿出来、escape = 限时到了它钻进去的那道缝（贴着墙）
   */
  vault?: { enter: V2; chest: V2; open?: boolean; track?: V2[]; runner?: V2; escape?: V2 };
  /** 旗幡（杆脚）、火盆的烟：交给特效 */
  banners?: V2[];
  smokes?: { at: V2; y: number }[];
}

export interface ModuleContext {
  r: Rng;
  theme: RoomTheme;
  /** 这间在链上的序号（名字前缀、摆件命名用） */
  index: number;
}

export interface RoomModule {
  id: string;
  name: string;
  kind: RoomKind;
  /** 适合哪些题材 */
  themes: RoomTheme[];
  build(ctx: ModuleContext): RoomFragment;
}

/**
 * 房间口的结界：立在夹道接进房间的那一头（离房间口 1.5 m 的夹道里），把仗关在房间里——不让人退回夹道里卡着口子打。
 * 出口那道从进关起就封着（不清场过不去），入口那道开打时升起，清场两道一起解
 */
export interface RoomGate {
  at: V2;
  /** 穿过结界的方向（单位向量，指向房间里） */
  dir: V2;
  width: number;
  /** 属于第几间房；side = 这间房的入口还是出口 */
  room: number;
  side: 'in' | 'out';
}

/** 拼好的一间房（世界坐标）：结界、宝箱、小地图用 */
export interface PlacedRoom {
  index: number;
  module: string;
  name: string;
  kind: RoomKind;
  /** 世界坐标的轮廓 */
  outline: V2[];
  center: V2;
  /** 对应的据点（白盒点位 id）；不打仗的房间没有 */
  site?: string;
  /** 这间房那场仗的名字（场景文档里遭遇的 title，运行时按它查打没打完） */
  title?: string;
  /**
   * 触发区（世界坐标多边形）：人站进来就开打。= 房间轮廓切掉入口那一侧 8 m（从入口结界算起）——
   * 进门走六七步才开打（入口结界在身后升起、脚边有门内掩体），又横贯整间房，绕不过去
   */
  trigger?: V2[];
  /** 清场宝箱出在哪儿 */
  chest?: V2;
}

/** 金色裂缝：堵在主线墙上的一道裂岩，打开后通进挑战房（一关两条：RoomsLayout.cracks） */
export interface RoomCrack {
  /** 第几条（1 起）：路线 id = vault-<id> */
  id: number;
  /** 后面那间考什么（玩法数据 play.ts 的 vaultPlan 按它出规则） */
  kind: CrackKind;
  /** 挑战房盖不盖岩顶（地窟盖；追贡的天井露天） */
  roofed: boolean;
  /** 裂缝中心（世界坐标，在侧洞口上）和朝向（单位向量，从主线指进地窟） */
  at: V2;
  dir: V2;
  width: number;
  /** 地窟是第几间房、按键进去后站哪儿、宝箱在哪儿、地窟的驻守点 id */
  room: number;
  enter: V2;
  chest: V2;
  site: string;
  /** 挑战房的门口（侧洞接进房间的那一点）、小怪的入场点 */
  door: V2;
  mobs: V2[];
  /** 追贡：环形跑道、贡鸵的出生点、逃跑钻的缝（世界坐标） */
  track?: V2[];
  runner?: V2;
  escape?: V2;
}
