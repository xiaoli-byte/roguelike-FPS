import type { TerrainOp, V2, WbBlock, WhiteboxSpec } from '../types';
import { WB_ASSETS } from '../assets';

/**
 * 1-2 雅丹迷城 · 白盒（版面见 docs/art/concepts/ch1-routes/1-2_route_concept.jpg，定稿 raw/1-2_v3.png）。
 * 一片顺风（自西向东）排列的赭红雅丹岛：迎风头在西、背风尾在东，岛与岛之间是分分合合的沙河道，每隔 30–50 m 一个风口垭口。
 *   北：北河道 → 屋脊之海（下沉沙盆，古城只露屋顶）；中：中河道，轴线正对佛塔塔尖；南：南河道，经供养窟绕到岩拱门。
 *   屋脊之海和塔尖广场之间隔一道岩脊，只有一个沙垭口能过（垭口正对塔尖：从 ② 透过豁口看得见它）；
 *   东端河道收成 V 字，穿过最后一道岩墙上的岩拱就是出口平台。
 * 外圈是更高的崖壁（两级，天际线留豁口）；入场点只开在崖壁的豁口（北 ×2、南 ×2）和两处岩台的跃下点。
 * 竖向：流沙盆 −1.6 / 河道 0 / 屋顶 +0.6（比盆底高 2.2 m）/ 广场 +1 / 环台 3.6、6 / 矮丘 4.6、5 / 雅丹岛 8–20 / 外崖 18–33 / 塔座 10 / 塔尖 29.8。
 *
 * 体块全部对着已发布的沙漠件摆（src/world/desert/whitebox/assets.ts，尺寸 = 资产尺寸 × 注释里的倍数）：
 * 大岛、外崖、环台、沙坡是地形；佛塔 / 岩拱 / 半埋屋顶 / 祭坛都是现成的件。
 * 2026-11-28 白模回补（照六个机位的构图概念图逐块放大对照）：出生点左手的狮身雅丹换成带垛口的夯土墩台 + 断墙；东北崖顶的舰形雅丹换成方烽燧，
 * 崖沿一道灰瓦顶的崖顶回廊；河道 / 广场 / 岩拱前的砂岩巨砾、卧石、倒柱、掩体矮墙换成土坯残墩（全身）和彩绘矮墙（半身）；
 * 屋脊之海的平顶屋屋沿一圈瓦顶女儿墙（新件）、两坡顶 / 大殿补上出檐轮廓；出口祭坛做成有门洞的石牌楼（立在两级石台上）。
 */

/** 顺风的雅丹岛：xa = 迎风头（西端）、xb = 背风尾（东端）、z = 轴线、w = 半宽。flat 取大 = 四面都是陡壁（背风尾也 ≥ 60°），岛顶上不去 */
const isle = (xa: number, xb: number, z: number, w: number, h: number, o: { rot?: number; flat?: number; base?: number; asset?: string } = {}): TerrainOp => {
  const r0 = (xb - xa) / 1.4;
  const at: V2 = [xa + r0 * 0.4, z];
  if (o.asset) return { op: 'mound', shape: 'yardang', at, r: [r0, w], h, rot: o.rot ?? 0, flat: o.flat ?? 0.84, base: o.base ?? 0, mat: 'rock', asset: o.asset };
  // 没挂模型的岛（2026-11-29 自查）：鲸背丘的两头和肩是一道圆弧、背风尾斜着往下，游戏里读成圆鼓鼓的条纹蛋糕卷；
  // 概念图的雅丹岛是平顶、直立崖面、轮廓有棱角 → 九边形台地，每个顶点的半径错开 ±12%（按岛的位置定，每次一样）
  const rot = (o.rot ?? 0) * Math.PI / 180, c = Math.cos(rot), s = Math.sin(rot);
  const pts: V2[] = [];
  for (let k = 0; k < 9; k++) {
    const t = (k + 0.5) / 9 * Math.PI * 2, n = Math.sin((xa * 12.9898 + z * 78.233 + k * 37.719) * 0.1) * 43758.5453;
    const j = 1 + ((n - Math.floor(n)) * 2 - 1) * 0.12;
    const u = Math.cos(t) * (Math.cos(t) < 0 ? r0 * 0.4 : r0) * j, v = Math.sin(t) * w * j;
    pts.push([Math.round((at[0] + u * c + v * s) * 10) / 10, Math.round((at[1] - u * s + v * c) * 10) / 10]);
  }
  // 崖脚过渡 2.2 → 1.4 m（2026-11-29 第二轮）：2.2 m 时台顶的肩是一道圆弧，① ④ 机位一座座岛读成条纹面包；概念图是直立崖面、顶边利落
  return { op: 'poly', pts, h: (o.base ?? 0) + h * 0.92, edge: 1.4, mode: 'max', mat: 'rock' };
};

/** 佛塔 / 环台的圆心 */
const STUPA: V2 = [248, 190];
/** 屋顶链的走向（西 → 东略偏北），半埋的屋顶都按它转 */
const ROOF_ROT = 10.6;
/** 中小岛搭正式场景时用雅丹件沿长向连排（大岛和外崖是高度场） */
// 2026-11-29 自查：Tripo 中 / 小雅丹（SM_Tripo_DesertYardangMedium / Small）不再用——底色贴图是红白两色的粗条纹（中号还夹着蓝色窗格），
// 轮廓是圆鲸背，游戏里一排排读成条纹蛋糕卷；概念图的雅丹是平顶直壁、层理细密。全换成地形台地（isle），岩面吃地形的岩层贴图

// ── 现成的件（尺寸 = 资产包围盒 × 倍数；sink = 换件时埋进地里几米）──
const r2 = (v: number): number => Math.round(v * 100) / 100;
let seq = 0;
const uid = (p: string): string => `${p}${++seq}`;
/** 体块自己的 (dx, dz) 转到世界坐标（rot 俯视逆时针，和 WbBlock.rot 一致） */
const off = (at: V2, rot: number, dx: number, dz: number): V2 => {
  const a = rot * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return [r2(at[0] + dx * c + dz * s), r2(at[1] - dx * s + dz * c)];
};
/** 沿长向连排 n 件：每件一个体块（换件时一对一） */
const row = (b: WbBlock, n: number): WbBlock[] =>
  Array.from({ length: n }, (_, i) => ({ ...b, at: off(b.at, b.rot ?? 0, (i - (n - 1) / 2) * b.size[0], 0) }));

// 2026-11-28 发布的第一章重建件（assets.ts 里有真实尺寸）；土坯残墩还没发布，照任务说明里的尺寸
const LOW_WALL = 'SM_Tripo_DesertAdobeLowWall', ADOBE_WALL = 'SM_Tripo_DesertAdobeWall', WALL_END = 'SM_Tripo_DesertAdobeWallEnd';
const BASTION = 'SM_Tripo_DesertAdobeBastion', KEEP = 'SM_Tripo_DesertBeaconKeep', CLOISTER = 'SM_Tripo_DesertCloister';
const RUIN_BLOCK = 'SM_Tripo_DesertAdobeRuinBlock', RUIN_SIZE: [number, number, number] = [3, 2.5, 2.05];
const size3 = (asset: string): [number, number, number] => WB_ASSETS[asset].size;

/**
 * 土坯残墩 AdobeRuinBlock（3.0 × 2.5 × 2.05，未发布）× s：全身掩体。构图概念图里河道、广场、岩拱前散着的方墩子——
 * 原来这些位置是砂岩巨砾（3.38 × 2.88 × 2.54），× 1.15 = 3.45 × 2.88 × 2.36 和巨砾一样高。
 */
const ruinBlock = (at: V2, rot: number, s = 1.15): WbBlock =>
  ({ kind: 'box', at, size: [r2(RUIN_SIZE[0] * s), r2(RUIN_SIZE[2] * s)], h: r2(RUIN_SIZE[1] * s), rot, mat: 'earth', asset: RUIN_BLOCK });
/** 彩绘土坯矮墙 AdobeLowWall（3.92 × 1.15 × 1.31，朱红波纹带）× s：半身掩体，底埋到露出 1.1 m；n 段连排 */
const lowWall = (at: V2, rot: number, s = 1, n = 1): WbBlock[] => {
  const [w, h, d] = size3(LOW_WALL);
  return row({ kind: 'box', at, size: [r2(w * s), r2(d * s)], h: 1.1, rot, mat: 'earth', asset: LOW_WALL, sink: r2(h * s - 1.1) }, n);
};
/** 夯土墙直段 AdobeWall（4.5 × 2.9 × 1.83）× s，底埋 sink：露出 2.9 s − sink */
const adobeWall = (at: V2, rot: number, s: number, sink = 0): WbBlock => {
  const [w, h, d] = size3(ADOBE_WALL);
  return { kind: 'box', at, size: [r2(w * s), r2(d * s)], h: r2(h * s - sink), rot, mat: 'earth', asset: ADOBE_WALL, ...(sink ? { sink } : {}) };
};
/** 夯土墙断口 AdobeWallEnd（6.7 × 3.5 × 2.56）× s：一头整墙、另一头台阶状塌落 */
const wallEnd = (at: V2, rot: number, s: number, sink = 0): WbBlock => {
  const [w, h, d] = size3(WALL_END);
  return { kind: 'box', at, size: [r2(w * s), r2(d * s)], h: r2(h * s - sink), rot, mat: 'earth', asset: WALL_END, ...(sink ? { sink } : {}) };
};
/**
 * 夯土墩台 / 城墙角楼 AdobeBastion（10.76 × 13 × 7.7，正面朝 +Z：收分墩台、垛口、凤鸟壁画）× s，顶在 top（绝对高度）。
 * 墩身实心到 top − 1，顶上一圈垛口画成小块（同名同件，写法同 1-3）。
 */
const bastion = (name: string, at: V2, s: number, rot: number, top: number, landmark?: string): WbBlock[] => {
  const [bw, , bd] = size3(BASTION), W = r2(bw * s), D = r2(bd * s);
  const part = (b: Pick<WbBlock, 'at' | 'size' | 'top'>): WbBlock => ({ name, asset: BASTION, kind: 'box', rot, mat: 'earth', ...b });
  return [
    { ...part({ at, size: [W, D], top: top - 1 }), ...(landmark ? { landmark } : {}) },
    ...[-0.5, -1 / 6, 1 / 6, 0.5].flatMap(k => [-1, 1].map(side => part({ at: off(at, rot, k * (W - 1.5), side * (D / 2 - 0.4)), size: [1.5, 0.8], top }))),
    ...[-1, 1].map(side => part({ at: off(at, rot, side * (W / 2 - 0.4), 0), size: [0.8, 1.5], top })),
  ];
};
/**
 * 崖顶回廊：寺院回廊 Cloister（6.17 × 7.5 × 2.85，前敞后实、灰瓦顶）× 0.8，沿崖沿从 a 排到 b（编译时按长度自动连排几跨）。
 * 构图概念图出生第一眼 / ①：东北外崖第二级的崖沿上一长道灰瓦顶的廊墙，一直连到烽燧。看得见走不到（崖顶上不去），
 * 后墙实心 + 瓦顶悬空出檐；front = 敞开的一面朝哪侧（1 = 沿 a→b 前进方向的右手）。
 */
const cliffGallery = (a: V2, b: V2, base: number, front: 1 | -1): WbBlock[] => {
  const [, h, d] = size3(CLOISTER), s = 0.8, H = r2(base + h * s), D = r2(d * s);
  const len = r2(Math.hypot(b[0] - a[0], b[1] - a[1])), rot = r2(Math.atan2(-(b[1] - a[1]), b[0] - a[0]) * 180 / Math.PI);
  const mid: V2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], name = uid('崖顶回廊');
  // 右手 = 本地 +z（rot 是俯视逆时针，本地 x 沿 a→b）
  return [
    { name, asset: CLOISTER, kind: 'box', at: off(mid, rot, 0, -front * (D / 2 - 0.4)), size: [len, 0.8], top: H, rot, mat: 'earth' },
    { name, asset: CLOISTER, kind: 'box', at: mid, size: [len, r2(D + 0.6)], top: H, clear: r2(H - 0.9), rot, canopy: true, mat: 'roof' },
  ];
};
/** 方烽燧 BeaconKeep（10.42 × 16 × 8.68，顶上垛口、飞天壁画）× s，立在 base 高的崖顶上 */
const beaconKeep = (at: V2, s: number, rot: number, base: number, landmark?: string): WbBlock => {
  const [w, h, d] = size3(KEEP);
  return { name: '东北崖烽燧', kind: 'box', at, size: [r2(w * s), r2(d * s)], top: r2(base + h * s), rot, mat: 'earth', asset: KEEP, ...(landmark ? { landmark } : {}) };
};

/** 半埋屋顶 · 平顶土坯房 ×1.8（6.41 × 6.48 × 6.97）：只露屋顶 */
const flatRoof = (at: V2, top: number, sink: number): WbBlock =>
  ({ kind: 'box', at, size: [6.41, 6.97], top, rot: ROOF_ROT, mat: 'earth', asset: 'SM_Tripo_DesertBuriedRoofFlat', sink });
/**
 * 瓦顶女儿墙（要新做的件）：构图概念图 ② 里每块平顶屋的屋沿都压着一圈灰筒瓦（带瓦当），墙面接着屋身的彩绘飞天——
 * 远看像「一圈带瓦顶的矮院墙」。悬空只画（屋顶链要从上面走过，正式件做成 0.4 m 迈得过去的矮沿）。
 * sides：要哪几边（n 北 / s 南 / w 西 / e 东；西三块北沿已经有烽燧垛墙，不再叠）。
 */
const NEED_RIM = '瓦顶女儿墙：平顶土坯房屋沿一圈压灰筒瓦（带瓦当）的矮女儿墙，露出屋面 0.4 m、厚 0.6 m，外侧墙面接屋身的彩绘飞天；按屋面 6.4 × 7.0 m 一圈（四段可拆），屋顶链从上面迈过';
const roofRim = (at: V2, top: number, sides: string): WbBlock[] => {
  const W = 6.41, D = 6.97, t = 0.6, name = uid('瓦顶女儿墙');
  const strip = (dx: number, dz: number, size: V2): WbBlock => ({ name, needs: NEED_RIM, kind: 'box', at: off(at, ROOF_ROT, dx, dz), size, top: r2(top + 0.4), clear: top, rot: ROOF_ROT, canopy: true, mat: 'roof' });
  const out: WbBlock[] = [];
  if (sides.includes('n')) out.push(strip(0, -(D - t) / 2, [W, t]));
  if (sides.includes('s')) out.push(strip(0, (D - t) / 2, [W, t]));
  if (sides.includes('w')) out.push(strip(-(W - t) / 2, 0, [t, D]));
  if (sides.includes('e')) out.push(strip((W - t) / 2, 0, [t, D]));
  return out;
};
/** 屋顶北沿的女儿墙：烽燧垛墙 1.89 × 1.1 × 0.38，三段连排 */
const parapet = (at: V2): WbBlock =>
  ({ kind: 'box', at, size: [5.67, 0.38], top: 1.7, rot: ROOF_ROT, mat: 'earth', asset: 'SM_Tripo_DesertBeaconParapet' });
/**
 * 半埋屋顶 · 民居两坡顶 BuriedRoofHouse（4.76 × 4.5 × 3.16）× s：露 2.4 m = 全身掩体；只露屋脊 1.05 m = 半身掩体。
 * 构图概念图 ②：这些沙里冒出来的块画成「土坯墙身 + 出檐灰瓦顶」的小屋——墙身实心（往里收 0.5 m，高度不变 = 掩体高度不变），
 * 出檐的瓦顶悬空罩住整件占地（同名同件）。
 */
const gableRoof = (at: V2, rot: number, deep = false, s = 1.5): WbBlock[] => {
  const [w, h, d] = size3('SM_Tripo_DesertBuriedRoofHouse'), name = uid('半埋民居'), asset = 'SM_Tripo_DesertBuriedRoofHouse';
  const top = deep ? -0.55 : 0.8, sink = r2(h * s - (top + 1.6)), W = r2(w * s), D = r2(d * s);
  return [
    { name, asset, kind: 'box', at, size: [r2(W - 1), r2(D - 1)], top, rot, mat: deep ? 'roof' : 'earth', sink },
    { name, asset, kind: 'box', at, size: [W, D], top: r2(top + 0.05), clear: r2(top - 0.55), rot, canopy: true, mat: 'roof' },
  ];
};
/** 塔刹 2.53 × 5.5 × 2.28：半埋，露 3 m */
const finial = (at: V2): WbBlock => ({ kind: 'box', at, size: [2.53, 2.28], h: 3, mat: 'stone', asset: 'SM_Tripo_DesertFinial', sink: 2.5 });
/** 货堆 ×1.2（2.02 × 1.92 × 1.54），半埋在沙里露 1.1 m */
const goods = (at: V2, rot: number): WbBlock =>
  ({ kind: 'box', at, size: [2.02, 1.54], h: 1.1, rot, mat: 'timber', asset: 'SM_Tripo_DesertGoodsPile', sink: 0.82 });
/** 陶罐 ×1.25（1.03 × 1.05 × 0.99） */
const urn = (at: V2): WbBlock => ({ kind: 'box', at, size: [1.03, 0.99], h: 1.05, mat: 'earth', asset: 'SM_Prop_DesertUrns' });
// 生活痕迹小件（2026-11-29 验收清单第 9 条：① ② ④ 三个据点不足三样）：都贴着现有的墙 / 屋摆，离场地中心 12 m 以外
/** 拒马（4.77 × 1.18，半身） */
// 日常小件（2026-11-29，pieces/dailyLife.ts；验收清单第 9 条）：晾布绳、梯子、石磨、灯笼、桌凳、苇席——杆、绳、布、席不挡人，石磨和桌子是矮障碍
const NEED_LINE = '晾布绳：两根叉杆拉一道麻绳，晾着几块褪色的布', NEED_LADDER = '梯子：斜靠在墙 / 屋檐上的木梯', NEED_MILL = '石磨：土坯墩上的两扇磨盘和推杆';
const NEED_LANTERN = '灯笼：木杆挑出横臂吊一只纸灯笼', NEED_TABLE = '桌凳：矮桌、两条长凳、茶壶和碗', NEED_MAT = '苇席：铺在地上晒枣和粮的席子';
const barricade = (at: V2, rot: number): WbBlock => ({ kind: 'box', at, size: [4.77, 1.18], h: 1.1, rot, mat: 'timber', asset: 'SM_Tripo_DesertBarricade', sink: 0.1 });
/** 火盆 ×0.58（1.4 m） */
const brazier = (at: V2): WbBlock => ({ kind: 'cyl', at, size: [0.35, 0.35], h: 1.4, mat: 'stone', asset: 'SM_Tripo_DesertBrazier' });
/** 柴堆 ×0.85（1.02 × 1.01 × 1.1，半身） */
const brushwood = (at: V2, rot = 0): WbBlock => ({ kind: 'box', at, size: [1.02, 1.01], h: 1.1, rot, mat: 'timber', asset: 'SM_Tripo_DesertBrushwoodPile' });
/**
 * 岩拱 15.68 × 13 × 6.61 × s：两根岩柱（实心）+ 拱顶（悬空）。洞口宽 6 s、净高 7.5 s。
 * axis = 'x'：人沿东西向穿过（拱横在南北向）；'z'：人沿南北向穿过。
 */
const rockArch = (name: string, at: V2, s: number, axis: 'x' | 'z', landmark?: string): WbBlock[] => {
  const pillar = 4.84 * s, open = 6 * s, deep = 6.61 * s, top = 13 * s, off = (open + pillar) / 2;
  const size = (w: number): V2 => axis === 'x' ? [deep, w] : [w, deep];
  const shift = (d: number): V2 => axis === 'x' ? [at[0], at[1] + d] : [at[0] + d, at[1]];
  const base = { name, kind: 'box' as const, mat: 'rock' as const, asset: 'SM_Tripo_DesertRockArch', top };
  return [
    { ...base, at: shift(-off), size: size(pillar) },
    { ...base, at: shift(off), size: size(pillar) },
    { ...base, at, size: size(open), canopy: true, clear: 7.5 * s, ...(landmark ? { landmark } : {}) },
  ];
};
/**
 * 出口石牌楼：出口祭坛 PortalShrine（9.68 × 11 × 3.3）× 1，正面朝西对着拱洞。构图概念图「出口」：岩缝尽头一座有门洞的石牌楼
 * （两侧门墩刻飞天、灰瓦顶出檐、立在两级石台上），门洞宽约 3.2 m、净高约 5.2 m——两侧门墩实心，门洞上方的额枋和瓦顶悬空（同名同件）。
 */
const SHRINE_AT: V2 = [384, 140.8], SHRINE_BASE = 1.4;
const shrine = (): WbBlock[] => {
  const [w, h, d] = size3('SM_Tripo_DesertPortalShrine'), W = w, D = d, H = r2(SHRINE_BASE + h), pier = 3.24, rot = -90;
  const part = (b: Pick<WbBlock, 'at' | 'size'> & Partial<WbBlock>): WbBlock => ({ name: '出口石牌楼', asset: 'SM_Tripo_DesertPortalShrine', kind: 'box', top: r2(SHRINE_BASE + 8.4), rot, mat: 'stone', ...b });
  return [
    part({ at: off(SHRINE_AT, rot, -(W - pier) / 2, 0), size: [pier, r2(D - 0.6)] }),
    part({ at: off(SHRINE_AT, rot, (W - pier) / 2, 0), size: [pier, r2(D - 0.6)] }),
    // 门洞上的额枋（净高 5.2 m）+ 出檐的灰瓦顶
    part({ at: SHRINE_AT, size: [r2(W - 0.6), r2(D - 0.6)], clear: SHRINE_BASE + 5.2, canopy: true }),
    part({ at: SHRINE_AT, size: [W, D], top: H, clear: SHRINE_BASE + 8.4, canopy: true, mat: 'roof', landmark: '出口祭坛' }),
  ];
};

export const WB_1_2: WhiteboxSpec = {
  id: '1-2',
  name: '雅丹迷城',
  motif: '收紧',
  mood: '起风的上午，太阳在前进方向右前方：扬沙贴着河道往前流、逆光发亮，岩墙一面暖橙一面冷紫，塔尖和岩拱是沙雾里的剪影。',
  size: [400, 300],
  // 太阳在东北、偏高（2026-11-27 照构图概念图：出生第一眼太阳在左上、③ 白塔从左前方受光；原来 112° 正对着机位，全图逆光成剪影）
  // 游戏内复核（2026-11-28）：55° 时太阳在出生 / ① 机位的左前方，左手河口墩台朝镜头的面全在阴影里（只有概念图亮度的三分之一）；
  // 概念图和 look 的设定都是「太阳在前进方向右前方」→ 120°
  sun: { azimuth: 120, elevation: 42 },
  wind: [1, 0],
  terrain: [
    // 平地是灰褐砾石，走的河道是砂砾土（路材质）；亮沙只留在出生的河口沙扇、② 的沙盆和各处沙坡上。
    // 2026-11-29 配色复量（验收清单第 10 条）：原来整张图铺暖沙，③ ④ 机位亮橙沙 + 红岩占到画面的 45–54%（点缀档），
    // 概念图同机位只有 2–7%——能走的平地是灰褐砾石，沙只堆在岛脚和墙根
    { op: 'base', h: 0, mat: 'gravel' },
    { op: 'paint', mat: 'sand', at: [26, 159], r: 44 },
    { op: 'noise', amp: 0.7, scale: 42, seed: 12, keep: [{ at: [90, 160], r: 26 }, { at: [194, 88], r: 30 }, { at: [247, 180], r: 36 }, { at: [320, 144], r: 24 }, { at: [28, 159], r: 16 }, { at: [372, 142], r: 20 }] },
    // 古河床：三股辫状河道 + 一条辫流（刻下 0.4 m，颜色分得出走向）
    { op: 'channel', pts: [[40, 159], [88, 160], [130, 168], [170, 175], [212, 182]], half: 5, h: -0.4, bank: 6, mat: 'road' },
    { op: 'channel', pts: [[88, 158], [90, 130], [91, 108], [100, 94], [116, 91], [134, 86]], half: 5, h: -0.4, bank: 6, mat: 'road' },
    { op: 'channel', pts: [[42, 174], [44, 204], [62, 213], [86, 216], [102, 232], [140, 243], [190, 247], [226, 243], [250, 228], [284, 226], [302, 224], [319, 214], [320, 196], [321, 166], [326, 148], [345, 142], [360, 142]], half: 5, h: -0.4, bank: 6, mat: 'road' },
    { op: 'channel', pts: [[100, 131], [130, 130], [182, 131], [206, 134], [224, 146]], half: 4, h: -0.4, bank: 5, mat: 'road' },
    // ② 屋脊之海：下沉 1.6 m 的宽沙盆
    { op: 'poly', pts: [[134, 64], [150, 48], [180, 43], [214, 45], [236, 56], [240, 80], [236, 96], [214, 101], [170, 101], [140, 98], [131, 80]], h: -1.6, edge: 12, mode: 'min', mat: 'dune' },
    // S 河口沙扇（+3 m），向东缓缓落进河道
    { op: 'disc', at: [10, 159], r: 22, h: 3, edge: 30, mode: 'max', mat: 'dune' },
    // ③ 夯土广场（+1 m）、出口平台
    { op: 'disc', at: [246, 186], r: 32, h: 1, edge: 8, mode: 'set', mat: 'earth' },
    { op: 'poly', pts: [[353, 119], [392, 119], [392, 165], [353, 165]], h: 0.6, edge: 3, mode: 'set', mat: 'stone' },
    // ① 河心洲（砾石，+1.3 m，两头缓）
    { op: 'mound', at: [100, 169], r: [13, 5.5], h: 1.3, rot: -8, mat: 'gravel' },
    // 雅丹岛（头西尾东）。屋脊之海南缘一排：A / B / C /（沙垭口）/ C2 / 东北大岛；辫流南边一排：D / E；中、南河道之间的大岛 G（南壁有供养窟）
    isle(99, 128, 114.5, 9, 11),
    isle(138, 176, 114, 10, 15, { base: -1.6, rot: 3 }),
    isle(184, 203, 114, 9, 11, { base: -1.6 }),
    isle(214, 246, 113, 11, 13),
    isle(238, 292, 112, 12, 16, { flat: 0.88 }),
    isle(136, 180, 148, 12, 14, { rot: -5, flat: 0.86 }),
    isle(190, 222, 152, 10, 10, { rot: -6 }),
    isle(96, 200, 206, 26, 20, { rot: -3, flat: 0.92 }),
    isle(150, 206, 205, 17, 14, { rot: -4, flat: 0.88 }),
    // 出生点右手第一座岛：构图概念图里它在画面右缘的顶在 28% 高处（白模原来 11 m 只到 33%）——加到 12.5 m
    isle(46, 90, 196, 13, 12.5),
    isle(196, 226, 229, 7.5, 8),
    isle(280, 314, 210, 9, 10, { rot: 8 }),
    isle(258, 308, 132, 12, 14, { rot: -4, flat: 0.88 }),
    // 河道里的雅丹岩丘：把南河道两处宽口劈成两股；④ 北面的小岩丘（原来是 Tripo 中 / 小雅丹的体块，见文件头）
    isle(55.5, 76.5, 222, 4.2, 13.5),
    isle(251.5, 272.5, 239, 4.2, 13.5),
    isle(307.4, 316.6, 110, 2.8, 6.4),
    // 空间节奏（2026-11-29，docs/art/rhythm）：北河道进 ② 屋脊之海的谷口从南边伸出一道岩嘴，谷口从 25–30 m 收到 13 m 上下；
    // 原来一路 30 m 上下的半收、进盆反而比路上还窄（0.9×），现在出谷口一下子看到整片沙盆和屋脊
    isle(119, 133, 103, 6, 9),
    // 盆口北侧再伸一道从北崖塌下来的岩嘴（18 m，比北崖矮一截）：原来北崖到 x 130 就往北退，谷口慢慢张开，30 m 里只放大 2 倍；
    // 现在收口一直顶到盆沿（x 143），出了岩嘴就是下沉的沙盆和一片屋脊
    isle(128, 143, 73, 5, 18),
    // 两处矮鲸背丘（高路）：侧壁陡、背风尾缓，尾上再堆一道沙坡
    { op: 'mound', at: [101.4, 146], r: [18.6, 6.5], h: 4.6, shape: 'yardang', flat: 0.45, mat: 'rock' },
    { op: 'mound', at: [288.3, 175], r: [15.7, 6.5], h: 5, shape: 'yardang', flat: 0.45, mat: 'rock' },
    // ② → ③ 的岩脊（C 岛和 C2 岛之间的岩坎）+ 沙垭口：一条从沙盆爬上脊、再落到广场北口的缓沙坡，豁口正对塔尖
    { op: 'poly', pts: [[199, 103], [219, 103], [219, 126], [199, 126]], h: 6, edge: 2, mode: 'max', mat: 'rock' },
    { op: 'ramp', pts: [[197, 90], [203, 103]], hs: [-1.6, 1.2], half: 5, edge: 9, mode: 'max', mat: 'dune' },
    { op: 'ramp', pts: [[213.5, 126], [220, 142]], hs: [1.3, 0.5], half: 5, edge: 8, mode: 'max', mat: 'dune' },
    { op: 'ramp', pts: [[197, 90], [203, 103], [208.3, 115], [213.5, 126], [220, 142]], hs: [-1.6, 1.2, 2.6, 1.3, 0.5], half: 5, edge: 1.5, mode: 'set', mat: 'dune' },
    // 外圈崖壁（北 22–26 m，南 18–20 m——概念图机位从南往北看，南崖是前景）：西北 / 北 / 东北 / 西南 / 东南五段，段与段之间的缺口就是入场的豁口
    { op: 'poly', pts: [[-12, -12], [77, -12], [77, 50], [78, 76], [79, 90], [84, 100], [82, 112], [70, 118], [46, 120], [30, 124], [18, 132], [10, 140], [-12, 142]], h: 22, edge: 2.5, mode: 'max', mat: 'rock' },
    { op: 'poly', pts: [[91, -12], [91, 38], [92, 62], [98, 78], [116, 82], [130, 76], [136, 60], [140, 46], [150, 40], [164, 36], [164, -12]], h: 26, edge: 2.5, mode: 'max', mat: 'rock' },
    { op: 'poly', pts: [[178, -12], [178, 36], [200, 40], [226, 42], [242, 48], [248, 60], [250, 78], [262, 89], [300, 89], [316, 85], [328, 92], [336, 108], [360, 108], [412, 104], [412, -12]], h: 24, edge: 2.5, mode: 'max', mat: 'rock' },
    { op: 'poly', pts: [[-12, 177], [12, 177], [18, 198], [28, 216], [48, 232], [76, 239], [104, 239], [130, 252], [150, 257], [184, 257], [184, 312], [-12, 312]], h: 18, edge: 2.5, mode: 'max', mat: 'rock' },
    { op: 'poly', pts: [[196, 312], [196, 257], [206, 252], [232, 246], [272, 246], [292, 250], [310, 244], [324, 230], [326, 206], [328, 180], [346, 182], [412, 182], [412, 312]], h: 20, edge: 2.5, mode: 'max', mat: 'rock' },
    // 最后一道岩墙（17 m），中间留给岩拱的缺口（z 134.5–149.5，岩拱件的两根柱脚吃进墙里）
    { op: 'poly', pts: [[334, 104], [340.5, 134.5], [350, 134.5], [354, 116], [412, 116], [412, 100]], h: 17, edge: 1.5, mode: 'max', mat: 'rock' },
    { op: 'poly', pts: [[340.5, 149.5], [350, 149.5], [354, 168], [412, 168], [412, 186], [330, 186], [328, 172]], h: 17, edge: 1.5, mode: 'max', mat: 'rock' },
    // 岩台：屋脊之海东北角的岩肩（跃下点）、南河道东拐角的岩台（跃下点）、④ 北侧的守门岩台（俯射位）
    { op: 'poly', pts: [[238, 58], [248, 58], [252, 80], [244, 84], [238, 74]], h: 7, edge: 1.2, mode: 'max', mat: 'rock' },
    { op: 'poly', pts: [[292, 240], [308, 231], [318, 236], [314, 246], [294, 251]], h: 8, edge: 1.2, mode: 'max', mat: 'rock' },
    { op: 'poly', pts: [[319, 97], [328, 95], [335, 112], [339.5, 131], [333, 132], [327, 114]], h: 3.2, edge: 0.8, mode: 'max', mat: 'rock' },
    // 西南豁口：一条切穿崖壁的冲沟
    { op: 'channel', pts: [[44, 223], [30, 246], [14, 270], [2, 294]], half: 5, h: 0.3, bank: 2.5, mat: 'sand' },
    // 出口平台东缘：落到看得见古城的低地
    { op: 'poly', pts: [[394, 112], [412, 112], [412, 172], [394, 172]], h: -9, edge: 3, mode: 'min', mat: 'rock' },
    // 出口石牌楼的两级石台（构图概念图「出口」：牌楼立在宽出门墩一截的石阶台上；每级 0.4 m，迈得上去）
    { op: 'poly', pts: [[379.5, 132.8], [388.5, 132.8], [388.5, 148.8], [379.5, 148.8]], h: 1, edge: 0.2, mode: 'max', mat: 'stone' },
    { op: 'poly', pts: [[380.8, 134.4], [387.2, 134.4], [387.2, 147.2], [380.8, 147.2]], h: 1.4, edge: 0.2, mode: 'max', mat: 'stone' },
    // 外崖第二级（28–33 m，往里退 12 m 以上）：给天际线高低和豁口
    { op: 'poly', pts: [[-12, -12], [58, -12], [62, 40], [60, 96], [30, 108], [8, 120], [-12, 122]], h: 29, edge: 3, mode: 'max', mat: 'rock' },
    { op: 'poly', pts: [[102, -12], [102, 28], [124, 40], [148, 26], [154, -12]], h: 33, edge: 3, mode: 'max', mat: 'rock' },
    { op: 'poly', pts: [[192, -12], [192, 22], [236, 30], [258, 54], [296, 72], [318, 66], [326, -12]], h: 31, edge: 3, mode: 'max', mat: 'rock' },
    { op: 'poly', pts: [[40, 312], [58, 262], [118, 268], [168, 278], [174, 312]], h: 28, edge: 3, mode: 'max', mat: 'rock' },
    { op: 'poly', pts: [[208, 312], [212, 278], [268, 276], [306, 268], [346, 216], [412, 210], [412, 312]], h: 31, edge: 3, mode: 'max', mat: 'rock' },
    // 藏宝的两处岩龛：往岩壁里凹进去 12–14 m 就到头（龛口各立一座小岩拱当门脸）
    { op: 'disc', at: [108, 75], r: 6.5, h: 0.2, edge: 1.2, mode: 'min', mat: 'sand' },
    { op: 'channel', pts: [[108, 74], [108, 88]], half: 3.2, h: 0.2, bank: 1.2, mat: 'sand' },
    { op: 'disc', at: [137, 226.5], r: 7.5, h: 0.2, edge: 1.2, mode: 'min', mat: 'sand' },
    // ② 屋顶链：一道积沙脊从沙盆西口爬上屋檐，把西边三块平顶屋连成能走的高路；第三块南檐一道沙坡下回盆底；东端一道沙坡接第五块
    { op: 'ramp', pts: [[135.05, 83.8], [146.85, 81.59], [173.2, 76.66]], hs: [-1.6, 0.3, 0.3], half: 2, edge: 6, mode: 'max', mat: 'dune' },
    { op: 'ramp', pts: [[170.5, 79.5], [174.2, 93]], hs: [0.5, -1.6], half: 3, edge: 5, mode: 'max', mat: 'dune' },
    { op: 'ramp', pts: [[201.5, 76.5], [193.6, 73]], hs: [-1.6, 0.6], half: 2.5, edge: 4, mode: 'max', mat: 'dune' },
    // ③ 两级环台（3.6 / 6 m；挡土壁用台基块 ×1.26 贴面，二层同样再叠一圈）+ 二层中央的塔座（10 m，上不去，把佛塔托到 30 m）+ 三条上一层的夯土坡道（西北、西南、东）+ 北面上二层的坡道。
    // 坡道是地形：现有台阶件是 43° 的陡梯，比「能走的坡 ≤ 30°」陡，不用它
    { op: 'disc', at: STUPA, r: 18.5, h: 3.6, edge: 0.8, mode: 'max', mat: 'stone', asset: 'SM_Tripo_DesertPlatformBlock' },
    { op: 'disc', at: STUPA, r: 13, h: 6, edge: 0.6, mode: 'max', mat: 'stone' },
    { op: 'disc', at: STUPA, r: 9.3, h: 10, edge: 0.5, mode: 'max', mat: 'stone' },
    { op: 'ramp', pts: [[236.6, 216.1], [240.8, 206.5]], hs: [1, 3.6], half: 3, mat: 'stone' },
    { op: 'ramp', pts: [[274.8, 199.75], [264.9, 196.2]], hs: [1, 3.6], half: 3, mat: 'stone' },
    { op: 'ramp', pts: [[233.75, 165.3], [239, 174.4]], hs: [1, 3.6], half: 3, mat: 'stone' },
    { op: 'ramp', pts: [[248, 173.5], [248, 179.5]], hs: [3.6, 6], half: 2.2, mat: 'stone' },
    // 矮鲸背丘的背风沙坡
    { op: 'ramp', pts: [[127, 146.4], [109.8, 146]], hs: [0, 3.84], half: 3, edge: 4, mode: 'max', mat: 'dune' },
    { op: 'ramp', pts: [[311, 175.4], [295.4, 175]], hs: [0, 4.17], half: 3, edge: 4, mode: 'max', mat: 'dune' },
    // ④ 守门岩台的坡道
    { op: 'ramp', pts: [[327, 142], [334, 128.5]], hs: [0.1, 3.2], half: 2.5, mat: 'dune' },
    // 流沙 ×3（示意）
    { op: 'paint', mat: 'mud', at: [148, 97], r: 5 },
    { op: 'paint', mat: 'mud', at: [162, 96], r: 5.5 },
    { op: 'paint', mat: 'mud', at: [181, 100], r: 5 },
  ],
  blocks: [
    // 河口墩台（2026-11-28 照构图概念图「出生第一眼」换掉狮身雅丹）：左手是一座带垛口的浅黄夯土墩台 ×1.2（12.9 × 15.6 × 9.2），
    // 东头接一段低一级的带垛口城墙 ×1.3（10.4 × 11.7 × 3.7，西半截吃进墩台、东头只露出 6 m；墙头插旗——旗是特效层）。背靠西北崖、正面朝南对着河口沙扇
    ...bastion('河口墩台', [52, 129.6], 1.2, 0, 15.6, '河口墩台'),
    { kind: 'box', at: [59.5, 131.5], size: [10.36, 3.7], h: 11.7, mat: 'earth', asset: 'SM_Tripo_DesertRampart' },
    // ① 河口三叉：照构图概念图 ①——河道里散着土坯残墩（全身）和彩绘矮墙（半身），商队残车的位置是一段塌了半截的夯土断墙；货堆留着
    wallEnd([101, 156], 75, 0.85, 0.5),
    goods([105.5, 159.5], -15),
    goods([106, 154], 30),
    // 河口是关卡：墩台脚下一道拒马、一只火盆，断墙根的水罐
    barricade([73.5, 147.5], 15),
    brazier([80.8, 150.2]),
    urn([103.2, 153.2]),
    { needs: NEED_LANTERN, kind: 'cyl', at: [77.5, 146.2], size: [0.15, 0.15], h: 2.7, rot: -60, mat: 'timber' },
    ...lowWall([78, 152], 60),
    ...lowWall([84, 174], -20, 0.8),
    ...lowWall([99, 169], 10, 0.8),
    ruinBlock([75, 169], 10),
    ruinBlock([112, 164], -30),
    // ② 屋脊之海：五块平顶屋（埋到屋檐，只露屋顶）。西三块坐在积沙脊上能走过去，东两块隔 3.8 m 要跳；屋沿一圈瓦顶女儿墙（概念图 ②）
    flatRoof([150, 81], 0.6, 6.18),
    flatRoof([160.03, 79.12], 0.6, 6.18),
    flatRoof([170.05, 77.25], 0.6, 6.18),
    flatRoof([180.08, 75.37], 0.7, 4.18),
    flatRoof([190.1, 73.49], 0.7, 4.18),
    ...roofRim([150, 81], 0.6, 'swe'),
    ...roofRim([160.03, 79.12], 0.6, 'swe'),
    ...roofRim([170.05, 77.25], 0.6, 'swe'),
    ...roofRim([180.08, 75.37], 0.7, 'nswe'),
    ...roofRim([190.1, 73.49], 0.7, 'nswe'),
    parapet([149.4, 77.8]),
    parapet([159.43, 75.94]),
    parapet([169.45, 74.07]),
    // 歇山顶大殿 ×1.8（11.66 × 9.9 × 6.66）：概念图 ② 里它在屋顶链尽头画成「土坯墙身（带窗）+ 出檐歇山顶」，顶 3.0 m（离盆底 4.6 m）。
    // 墙身实心往里收 0.6 m、到檐下 0.6 m（离盆底 2.2 m，全身）；出檐的瓦顶和屋脊悬空（同名同件）
    { name: '歇山顶大殿', kind: 'box', at: [207, 64], size: [10.46, 5.46], top: 0.6, rot: ROOF_ROT, mat: 'earth', asset: 'SM_Tripo_DesertBuriedRoofHall', sink: 5.3 },
    { name: '歇山顶大殿', kind: 'box', at: [207, 64], size: [11.66, 6.66], top: 1.9, clear: 0.4, rot: ROOF_ROT, canopy: true, mat: 'roof', asset: 'SM_Tripo_DesertBuriedRoofHall', landmark: '歇山顶大殿' },
    { name: '歇山顶大殿', kind: 'box', at: [207, 64], size: [7.6, 2.2], top: 3, clear: 1.9, rot: ROOF_ROT, canopy: true, mat: 'roof', asset: 'SM_Tripo_DesertBuriedRoofHall' },
    // 沙里冒出来的两坡顶（墙身 + 出檐，盆底的掩体）、塔刹
    ...gableRoof([158, 63], ROOF_ROT),
    ...gableRoof([215, 86], -12),
    ...gableRoof([184, 91], 8, true),
    ...gableRoof([204, 80], ROOF_ROT, true),
    finial([176, 63]),
    // 被埋的村子还留着过日子的东西：屋檐下露出半截的水缸、墙根的柴垛、没搬走的货
    urn([180.8, 88.6]),
    urn([181.9, 87.9]),
    goods([207.5, 83.5], 25),
    brushwood([208.5, 92.5], 20),
    brushwood([209.7, 93.3], -30),
    // 盆底南沿（沙垭口坡脚东侧）：概念图 ② 远处画的是一座两坡顶小屋（原来是塔刹）——两坡顶 ×1.1 露 2.4 m（全身）
    // 屋顶上还晾着布、晒着粮（落在平顶屋的屋面 0.6 m 上，靠北沿女儿墙，不挡屋顶链的走法）；盆底小屋檐下靠着一架梯子
    { needs: NEED_LINE, kind: 'box', at: off([160.03, 79.12], ROOF_ROT, 0, -2.3), size: [4.4, 0.4], top: 3, clear: 0.6, canopy: true, rot: ROOF_ROT, mat: 'timber' },
    { needs: NEED_MAT, kind: 'box', at: off([170.05, 77.25], ROOF_ROT, -1.2, -1.7), size: [1.9, 1.25], top: 0.86, clear: 0.76, canopy: true, rot: ROOF_ROT + 8, mat: 'plant' },
    { needs: NEED_LADDER, kind: 'box', at: off([213, 96], -12, -0.9, 2.1), size: [0.6, 1], h: 2.2, rot: -12, mat: 'timber' },
    { name: '盆底小屋', kind: 'box', at: [213, 96], size: [4.24, 2.48], h: 2.4, rot: -12, mat: 'earth', asset: 'SM_Tripo_DesertBuriedRoofHouse', sink: 2.55 },
    { name: '盆底小屋', kind: 'box', at: [213, 96], size: [5.24, 3.48], h: 2.45, rot: -12, clear: -0.5, canopy: true, mat: 'roof', asset: 'SM_Tripo_DesertBuriedRoofHouse' },
    finial([152, 93]),
    // 盆口岩嘴（isle 128–143）东头脚下的落石（2026-11-29 美术：岩嘴形体读成一道平顶岩舌，脚下没有落石就看不出是从北崖塌下来的；
    // 只放在岩嘴朝盆里的东头和北侧，不进谷口；件 ×1.8，对着 18 m 的岩嘴原尺寸只有 1 m 上下，看不见）
    { kind: 'box', at: [146.6, 72.4], size: [6.08, 4.57], h: 2.4, rot: 25, mat: 'rock', asset: 'SM_Env_DesertSandstone', sink: 2.9 },
    { kind: 'box', at: [149.6, 76.6], size: [3.2, 2.86], h: 2.2, rot: -35, mat: 'rock', asset: 'SM_Tripo_DesertLowRockB' },
    { kind: 'box', at: [145.2, 66.8], size: [6.57, 3.4], h: 1.8, rot: 60, mat: 'rock', asset: 'SM_Tripo_DesertLowRockA' },
    // ③ 半埋佛塔 ×1.8（17 × 19.8 × 16，坐在 10 m 的塔座上，塔尖 29.8 m）：自带的两级小台 + 覆钵 + 相轮塔刹
    // 白色覆钵塔（Tripo 件 SM_Tripo_DesertWhiteStupa，2026-11-27 换掉暗色的半埋层塔，照概念图）：12.2 × 19.8 m 立在 10 m 塔座上；
    // 三段圆柱只是碰撞（方台 + 鼓座、覆钵、相轮），件按高度等比缩放
    { name: '佛塔', kind: 'cyl', at: STUPA, size: [6, 6], top: 13.6, mat: 'stone', asset: 'SM_Tripo_DesertWhiteStupa' },
    { name: '佛塔', kind: 'cyl', at: STUPA, size: [4.8, 4.8], top: 21.5, mat: 'stone', asset: 'SM_Tripo_DesertWhiteStupa' },
    { name: '佛塔', kind: 'cyl', at: STUPA, size: [1.2, 1.2], top: 29.8, mat: 'earth', asset: 'SM_Tripo_DesertWhiteStupa', landmark: '佛塔' },
    // ③ 北庭（据点场地）：照构图概念图 ③——一大段彩绘夯土墙（全身）、两座土坯残墩、一长一短两道彩绘矮墙（半身）、一座插旗的土坯方墩；陶罐、香炉留着
    adobeWall([232, 152], 25, 1.09, 0.5),
    ruinBlock([262, 150], -21, 1),
    ...lowWall([240, 150], -15, 1.25),
    ...lowWall([256, 170], 30),
    ...lowWall([226, 159.4], -24, 1.05),
    // 旗墩：概念图 ③ 塔前一座方墩上插着大旗（旗是特效层）。原来是 (252, 153) 的经函；沿机位视线往后挪出场地中心（离场地中心 12.8 m）、窄面朝来路
    ruinBlock([257.6, 156.5], -34),
    urn([258.6, 163.6]),
    { kind: 'box', at: [253, 170], size: [1.33, 1.16], h: 2.6, mat: 'stone', asset: 'SM_Prop_DesertIncenseBurner' },
    // ③ 南庭：夯土墙、彩绘矮墙、龟趺碑（概念图里环台前的废墟）
    adobeWall([226, 208], 75, 1.09, 0.5),
    ...lowWall([232, 214], -20, 1.25),
    ...lowWall([262, 212], 15),
    ...lowWall([254, 216], -25),
    { kind: 'box', at: [270, 210], size: [1.68, 2.14], h: 3.8, rot: 20, mat: 'stone', asset: 'SM_Prop_DesertStele' },
    // ④ 岩拱门 ×1.4（21.95 × 18.2 × 9.25，洞口宽 8.4、净高 10.5，人从拱下东西向穿过）；拱前照概念图 ④ 是一大一小两座土坯残墩 + 几道彩绘矮墙
    ...rockArch('岩拱', [345.25, 142], 1.4, 'x', '岩拱'),
    ...lowWall([311, 137], 30, 1.25),
    ...lowWall([316, 161], -25),
    ...lowWall([329, 153], 10, 0.8),
    ...lowWall([325, 133], 0),
    ruinBlock([303, 158], -10),
    ruinBlock([317, 128], 20, 1),
    // 拱门是进塔院的山门：拱脚一只香炉，矮墙后是守门人的货和水罐
    { kind: 'box', at: [333.2, 149.2], size: [1.33, 1.16], h: 2.6, mat: 'stone', asset: 'SM_Prop_DesertIncenseBurner' },
    goods([321.3, 130.6], 10),
    urn([313.2, 163.4]),
    urn([314.3, 164.1]),
    // 出口平台：石牌楼（出口祭坛 ×1，正面朝西对着拱洞，立在两级石台上；往北挪 1.2 m，出口机位里正对岩缝中线）
    ...shrine(),
    // 藏宝：北河道岩龛（小岩拱 ×0.6 当龛口 + 宝藏堆）、南河道供养窟（岩拱 ×0.8 当窟口 + 经函 + 香炉）
    ...rockArch('北河道岩龛', [108, 79.6], 0.6, 'z'),
    { kind: 'box', at: [108, 71.5], size: [2.6, 1.93], h: 1.8, mat: 'timber', asset: 'SM_Tripo_DesertTreasureHoard' },
    ...rockArch('供养窟', [137, 230.5], 0.8, 'z', '供养窟'),
    { kind: 'box', at: [137, 220.8], size: [1.52, 0.58], h: 2.46, mat: 'timber', asset: 'SM_Prop_DesertReliquary' },
    { kind: 'box', at: [133.6, 223], size: [1.33, 1.16], h: 2.6, mat: 'stone', asset: 'SM_Prop_DesertIncenseBurner' },
    // 北崖顶上的舰形雅丹 ×1.8（远景，天际线的记号）
    { kind: 'box', at: [128, 16], size: [8.08, 24.28], rot: 90, h: 18, mat: 'rock', asset: 'SM_Tripo_DesertYardangFleet' },
    // 东北崖顶（第二级 31 m）：构图概念图出生第一眼 / ① 里这里是一座带垛口的方烽燧（插旗）+ 一长道灰瓦顶的崖顶回廊，原来是舰形雅丹。
    // 烽燧 ×1.4（14.6 × 22.4 × 12.2），顶 53.4 m；回廊沿第二级崖沿三段，敞开的一面朝里（西南）
    beaconKeep([288, 46], 1.4, -15, 31),
    ...cliffGallery([206, 21.5], [237.5, 27.2], 31, 1),
    ...cliffGallery([238.8, 28.6], [260.2, 51.9], 31, 1),
    ...cliffGallery([261.3, 50.6], [297.3, 68.7], 31, 1),
  ],
  play: [[6, 138], [16, 131], [29, 121], [46, 117], [70, 115], [80, 110], [81, 100], [76, 90], [75, 76], [74, 46], [94, 46], [95, 62], [100, 75], [116, 79], [128, 73], [133, 58], [137, 44],
    [149, 37], [161, 33], [161, 26], [181, 26], [181, 33], [200, 37], [227, 39], [245, 46], [251, 59], [253, 77], [263, 85], [300, 87], [316, 83], [330, 90], [338, 106], [342, 132],
    [352, 132], [356, 117], [393, 116], [393, 168], [356, 167], [352, 152], [342, 152], [331, 173], [329, 206], [327, 231], [311, 247], [292, 252], [272, 249], [232, 250], [207, 255], [199, 260], [199, 274],
    [181, 274], [181, 260], [150, 260], [129, 255], [103, 243], [76, 241], [50, 235], [41.4, 242.6], [27.8, 234.2], [26, 218], [15, 199], [9, 181], [6, 180]],
  spawn: { id: 'S', name: '出生 · 河口沙扇', at: [28, 159], yaw: 92, note: '河口墩台旁；正前方中河道的尽头是塔尖，北河道口在墩台东侧，南河道口在右手沙扇尽头' },
  strongholds: [
    { id: '1', name: '河口三叉', at: [90, 160], r: 26, note: '2 波 10 只：河口伏击（跳鼠 ×3 + 蝎卫 ×2）→ 侧河道包抄（跳鼠 ×3 + 火浣鼠 ×2）；河心洲 + 矮岩台' },
    { id: '2', name: '屋脊之海', at: [194, 88], r: 28, note: '2 波 11 只：火浣鼠 ×3、沙魇 ×2、邪飞天 → 邪飞天、火浣鼠 ×2、蝎卫 ×2；盆底 3 处流沙，屋顶链是高路' },
    { id: '3', name: '塔尖广场', at: [246, 162], r: 28, note: '2 波 10 只含精英镇墓兽；半埋佛塔 + 两级环台（俯射位）' },
    { id: '4', name: '岩拱门', at: [320, 144], r: 24, note: '守门小队 7 只（升格 1 只精英）；北侧岩台有弩卫；穿过岩拱就是出口平台' },
  ],
  guards: [
    { id: 'G1', name: '北河道 · 岩龛前', at: [118, 93], note: '跳鼠 ×3 + 蝎卫' },
    { id: 'G2', name: '沙垭口', at: [208.3, 115], note: '蜃楼蟾 + 跳鼠 ×2 + 蝎卫' },
    { id: 'G3', name: '塔院东口', at: [286, 158], note: '跳鼠 ×2 + 沙魇 + 蝎卫' },
    { id: 'G4', name: '供养窟守军', at: [132, 242], note: '跳鼠 ×2 + 精英蝎卫（迅捷）+ 火浣鼠（守藏宝）' },
    // 2026-12-01 补内容：玩法数据里没用上的那份小遭遇，放回南河道（白线 B 过了供养窟往 ④ 去的半路）
    { id: 'G5', name: '南河道 · 缺口', at: [262, 226], note: '白线 B：南河道的缺口，走南线也有仗打' },
  ],
  entries: [
    { id: 'N1', name: '西北崖豁口', at: [84, 62], mode: 'walk' },
    { id: 'N2', name: '屋脊之海北缘豁口', at: [171, 40], mode: 'walk' },
    { id: 'N3', name: '东北岩肩跃下', at: [232.5, 73], mode: 'jump', from: [241, 72] },
    { id: 'N4', name: '西南冲沟', at: [39, 231], mode: 'walk' },
    { id: 'N5', name: '南崖豁口', at: [190, 261], mode: 'walk' },
    { id: 'N6', name: '东南岩台跃下', at: [300.5, 229.5], mode: 'jump', from: [304.5, 236.5] },
  ],
  caches: [
    { id: 'C1', name: '北河道岩龛 · 商队遗物', at: [108, 75.5], r: 14, note: '无守军，灵石' },
    { id: 'C2', name: '供养窟', at: [137, 224.5], r: 14, note: '有守军，灵兽封印；窟壁上是坐佛壁画（贴花，不是体块）' },
  ],
  exit: { id: 'E', name: '出口祭坛', at: [372, 142] },
  extras: [
    { id: 'P1', kind: 'perch', name: '河口矮岩台顶', at: [103, 146], note: '4.6 m，俯看 ①；东端背风沙坡上来' },
    { id: 'P2', kind: 'perch', name: '佛塔二层环台', at: [259.2, 190], note: '6 m，俯看广场四面' },
    { id: 'P3', kind: 'perch', name: '守门岩台', at: [331, 116], note: '3.2 m，守门弩卫的俯射位' },
    { id: 'P4', kind: 'perch', name: '塔院东矮丘顶', at: [290, 175], note: '5 m，俯看 ③ → ④ 的通道' },
  ],
  routes: [
    { id: 'main', name: '金线：沙扇 → ① → 北河道 → ② → 沙垭口 → ③ → ④ → 穿拱', kind: 'main', via: ['S', '1', [91, 112], 'G1', [150, 81], [170.05, 77.25], '2', 'G2', '3', 'G3', '4', [345.25, 142], 'E'] },
    { id: 'A', name: '白线 A：① 沿中河道直插 ③', kind: 'alt', via: ['1', [150, 170], [204, 178], '3'] },
    { id: 'B', name: '白线 B：南河道经供养窟 → ④', kind: 'alt', via: ['S', [40, 200], [104, 233], 'G4', [226, 243], [320, 200], '4'] },
    { id: 'H', name: '高路：① 矮岩台 → ③ 环台 → 东矮丘 → ④', kind: 'alt', via: ['1', [127, 146.4], 'P1', [127, 146.4], [204, 178], [233.75, 165.3], [232.25, 190], [274.8, 199.75], [311, 175.4], 'P4', [311, 175.4], '4'] },
  ],
  sights: [
    { from: 'S', to: '佛塔', why: '出生第一眼就看见塔尖' },
    { from: 'S', to: '河口墩台', why: '出生点看得见河口墩台（左手第一眼）' },
    { from: '1', to: '佛塔', why: '① 看得见塔尖（中河道轴线正对）' },
    { from: '2', to: '佛塔', why: '② 透过沙垭口看得见塔尖' },
    { from: '3', to: '岩拱', why: '③ 看得见岩拱' },
    { from: '4', to: '出口祭坛', why: '④ 从拱洞里看得见出口祭坛' },
  ],
  views: [
    { name: 'concept', title: '概念图机位（自南向北斜俯瞰）', eye: [200, 330, 455], look: [200, 0, 152], fov: 36 },
  ],
};
