import type { TerrainOp, V2, WbBlock } from '../whitebox/types';
import { Kit, off } from './kit';
import type { ModuleContext, Rng, RoomFragment, RoomModule, RoomTheme } from './types';

/**
 * 第一章的房间模块库。每个模块按随机种子搭一块房间片段（types.ts 的 RoomFragment）：
 * 轮廓、两头的门、地形上的大件（残墩、高台、下沉的井台）、成片的掩体、怪的入场点。
 *
 * 掩体怎么摆（用户：「战斗场景内容和遮挡物足够丰富，能够让玩家进行躲避远程怪物的袭击以达到拆怪逐个击破」）：
 *   - 从入口到出口留一条拐弯的净路（宽 6.8 m，不是一条直线——直线就是一条远程怪的射击走廊）；
 *   - 其余地面按 6–7 m 的间距撒掩体，半身 / 全身各一半上下，长边朝着切线方向（挡住从场地中心看过来的视线）；
 *   - 每个模块再加一两样自己的大件，站在哪儿都有东西可以绕。
 */
const TAU = Math.PI * 2, DEG = Math.PI / 180;
const r2 = (v: number): number => Math.round(v * 100) / 100;
const rnd = (r: Rng, a: number, b: number): number => a + r() * (b - a);
const pick = <T>(r: Rng, a: readonly T[]): T => a[Math.floor(r() * a.length)];

/** 圆角方（超椭圆）轮廓，边上带一点起伏；东西两端（门口）不动 */
function blob(r: Rng, w: number, d: number, e = 2.8, wobble = 0.06, n = 28): V2[] {
  const pts: V2[] = [];
  for (let k = 0; k < n; k++) {
    const t = k / n * TAU, c = Math.cos(t), s = Math.sin(t);
    const q = 1 + (Math.abs(s) < 0.34 ? 0 : (r() - 0.5) * 2 * wobble);
    pts.push([r2(w / 2 * Math.sign(c) * Math.pow(Math.abs(c), 2 / e) * q), r2(d / 2 * Math.sign(s) * Math.pow(Math.abs(s), 2 / e) * q)]);
  }
  return pts;
}

export function inPoly(p: V2, poly: V2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > p[1]) !== (zj > p[1]) && p[0] < (xj - xi) * (p[1] - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
function segDist(p: V2, a: V2, b: V2): number {
  const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2));
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t);
}
/** 到折线的距离 */
function lineDist(p: V2, pts: V2[]): number {
  let best = Infinity;
  for (let k = 0; k < pts.length - 1; k++) best = Math.min(best, segDist(p, pts[k], pts[k + 1]));
  return best;
}
/** 到轮廓边的距离（在里面为正） */
function wallDist(p: V2, poly: V2[]): number {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) best = Math.min(best, segDist(p, poly[j], poly[i]));
  return inPoly(p, poly) ? best : -best;
}

type Maker = (k: Kit, at: V2, rot: number, r: Rng) => WbBlock | WbBlock[];
/** 各题材的半身 / 全身掩体 */
const HALF: Record<RoomTheme, Maker[]> = {
  gobi: [(k, at, rot, r) => k.lowWall(at, rot, r() < 0.4 ? 2 : 1), (k, at, rot) => k.wreck(at, rot), (k, at, rot) => k.goods(at, rot), (k, at, rot) => k.barricade(at, rot), (k, at, rot) => k.lowRock(at, rot), (k, at, rot) => k.columnRuin(at, rot)],
  yardang: [(k, at, rot) => k.lowRock(at, rot), (k, at, rot) => k.boulder(at, rot, false), (k, at, rot) => k.columnRuin(at, rot), (k, at, rot) => k.lowWall(at, rot), (k, at, rot) => k.wreck(at, rot)],
  city: [(k, at, rot, r) => k.lowWall(at, rot, r() < 0.5 ? 2 : 1), (k, at, rot) => k.coverWall(at, rot), (k, at, rot) => k.goods(at, rot), (k, at, rot) => k.stall(at, rot), (k, at, rot) => k.columnRuin(at, rot), (k, at, rot) => k.barricade(at, rot)],
  cliff: [(k, at, rot) => k.lowRock(at, rot), (k, at, rot) => k.lowWall(at, rot), (k, at, rot) => k.columnRuin(at, rot), (k, at, rot) => k.goods(at, rot), (k, at, rot) => k.boulder(at, rot, false)],
};
const FULL: Record<RoomTheme, Maker[]> = {
  gobi: [(k, at, rot, r) => k.ruinBlock(at, rot, r2(rnd(r, 2.4, 2.9))), (k, at, rot, r) => k.wallEnd(at, rot, r2(rnd(r, 2.6, 3.2))), (k, at, rot) => k.boulder(at, rot), (k, at, rot) => k.wreck(at, rot, true), (k, at, rot) => k.goods(at, rot, true), (k, at, rot) => k.tent(at, rot)],
  yardang: [(k, at, rot) => k.boulder(at, rot), (k, at, rot, r) => k.ruinBlock(at, rot, r2(rnd(r, 2.4, 3))), (k, at, rot, r) => k.flatHouse(at, rot, 1.4, r2(rnd(r, 2.2, 2.7))), (k, at, rot, r) => k.house(at, rot, 1.5, r2(rnd(r, 3.6, 4.2))), (k, at, rot) => k.goods(at, rot, true)],
  city: [(k, at, rot) => k.coverWall(at, rot, true), (k, at, rot, r) => k.ruinBlock(at, rot, r2(rnd(r, 2.4, 2.9))), (k, at, rot) => k.stele(at, rot), (k, at, rot) => k.goods(at, rot, true), (k, at) => k.column(at), (k, at, rot, r) => k.wallEnd(at, rot, r2(rnd(r, 2.8, 3.4)))],
  cliff: [(k, at, rot) => k.boulder(at, rot), (k, at, rot) => k.stele(at, rot), (k, at, rot, r) => k.ruinBlock(at, rot, r2(rnd(r, 2.4, 2.9))), (k, at) => k.column(at), (k, at, rot) => k.wreck(at, rot, true)],
};
const FLOOR: Record<RoomTheme, RoomFragment['floor']> = { gobi: 'gravel', yardang: 'gravel', city: 'stone', cliff: 'gravel' };

interface Shell {
  kit: Kit;
  frag: RoomFragment;
  /** 入口 → 出口的净路（拐两个弯） */
  lane: V2[];
  /** 已经占掉的地方（大件、营帐…）：撒掩体时让开 */
  taken: { at: V2; r: number }[];
}

/** 一间房的壳：轮廓、门、净路 */
function shell(ctx: ModuleContext, module: string, name: string, kind: RoomFragment['kind'], w: number, d: number, o: { e?: number; wobble?: number; gateZ?: number; bend?: number; hug?: boolean; side?: 1 | -1 } = {}): Shell {
  const { r } = ctx, gz = o.gateZ ?? 0.2;
  const zi = r2(rnd(r, -gz, gz) * d), zo = r2(rnd(r, -gz, gz) * d);
  // 净路的两个拐点离中线 bend 米。缺省一个偏北一个偏南（路斜穿场地）；hug = 两个拐点在同一侧（场地中间有大件：路贴着一侧绕过去）
  const side = o.side ?? (r() < 0.5 ? 1 : -1), bend = o.bend ?? d * 0.2;
  const lane: V2[] = o.hug
    ? [[-w / 2 - 2, zi], [-w * 0.22, r2(side * bend)], [w * 0.22, r2(side * bend)], [w / 2 + 2, zo]]
    : [[-w / 2 - 2, zi], [-w * 0.22, r2(zi * 0.5 + side * bend)], [w * 0.22, r2(zo * 0.5 - side * bend)], [w / 2 + 2, zo]];
  return {
    kit: new Kit(`房${ctx.index}·`),
    frag: {
      module, name, kind, outline: blob(r, w, d, o.e ?? 2.8, o.wobble ?? 0.06), gateIn: [-w / 2, zi], gateOut: [w / 2, zo], lane, floor: FLOOR[ctx.theme],
      terrain: [], blocks: [], entries: [],
    },
    lane, taken: [],
  };
}

const push = (s: Shell, b: WbBlock | WbBlock[]): void => { s.frag.blocks.push(...(Array.isArray(b) ? b : [b])); };
/**
 * 交战场地：点位放在净路的中点上（不是房间正中）。遭遇是「走进场地半径 + 看得见场地中心」才触发的（StageDirector），
 * 中心要是压在营帐、井亭里就一直看不见；清场宝箱也出在这一点上，净路上肯定是空地
 */
const arena = (s: Shell, w: number, d: number): void => {
  s.frag.arena = { at: [r2((s.lane[1][0] + s.lane[2][0]) / 2), r2((s.lane[1][1] + s.lane[2][1]) / 2)], r: r2(Math.min(w, d) / 2 - 3) };
};
/** 在轮廓里找一处离净路 ≥ clear 米、离墙 ≥ wall 米、没被占的空地（摆营帐圈这类大件）；找不到返回 null */
function spot(s: Shell, r: Rng, clear: number, wall: number, rad: number): V2 | null {
  const xs = s.frag.outline.map(p => p[0]), zs = s.frag.outline.map(p => p[1]);
  for (let tries = 0; tries < 80; tries++) {
    const p: V2 = [r2(rnd(r, Math.min(...xs), Math.max(...xs)) * 0.7), r2(rnd(r, Math.min(...zs), Math.max(...zs)) * 0.7)];
    if (lineDist(p, s.lane) < clear || wallDist(p, s.frag.outline) < wall) continue;
    if (s.taken.some(t => Math.hypot(p[0] - t.at[0], p[1] - t.at[1]) < t.r + rad + 1)) continue;
    return p;
  }
  return null;
}
/** 摆一件大东西，并把它占的地方记下来 */
const place = (s: Shell, b: WbBlock | WbBlock[], at: V2, rad: number): void => { push(s, b); s.taken.push({ at, r: rad }); };

/**
 * 掩体组：两三件摆成一个小据点（一件全身 + 一两件半身，拼成 L 形 / 一字排 / 一堆），比同样件数的散件挡得住人——
 * 躲在全身件后面换弹，探出半身件打；怪要绕过来才打得着。每件 = [怎么造, 沿切线偏多少, 朝场地中心偏多少, 再转多少度]
 */
type Part = [(k: Kit, at: V2, rot: number, r: Rng) => WbBlock | WbBlock[], number, number, number];
const CLUSTERS: Record<RoomTheme, Part[][]> = {
  gobi: [
    // 残墙角：一段夯土墙断口 + 垂直的一段矮墙 + 墙根的货
    [[(k, at, rot, r) => k.wallEnd(at, rot, r2(rnd(r, 2.7, 3.2))), 0, 0, 0], [(k, at, rot) => k.lowWall(at, rot), 3.7, 2.4, 90], [(k, at, rot) => k.goods(at, rot), -2.9, 2.2, 20]],
    // 车阵：整车 + 车后的货 + 车前一道拒马
    [[(k, at, rot) => k.wreck(at, rot, true), 0, 0, 0], [(k, at, rot) => k.goods(at, rot), 4.1, 0.9, 15], [(k, at, rot) => k.barricade(at, rot), -0.4, 4.4, 0]],
    // 石堆
    [[(k, at, rot) => k.boulder(at, rot), 0, 0, 0], [(k, at, rot) => k.lowRock(at, rot), 3.4, 1.1, 30], [(k, at, rot) => k.lowRock(at, rot), -2.9, 1.7, -25]],
    // 土墩一对 + 墩前矮墙
    [[(k, at, rot, r) => k.ruinBlock(at, rot, r2(rnd(r, 2.5, 2.9))), 0, 0, 0], [(k, at, rot) => k.ruinBlock(at, rot, 2.2), 3.6, -0.4, 14], [(k, at, rot) => k.coverWall(at, rot), 0.9, 3.1, 0]],
    // 货栈：两垛高的拼成直角 + 一垛矮的 + 陶瓮
    [[(k, at, rot) => k.goods(at, rot, true), 0, 0, 0], [(k, at, rot) => k.goods(at, rot, true), 2.6, 1.5, 90], [(k, at, rot) => k.goods(at, rot), -2.5, 1.1, 10], [(k, at) => k.urn(at), 0.4, 2.3, 0]],
    // 帐篷 + 柴垛 + 半埋的车
    [[(k, at, rot) => k.tent(at, rot), 0, 0, 0], [(k, at, rot) => k.brushwood(at, rot), 3.5, 1.6, 0], [(k, at, rot) => k.wreck(at, rot), -5.2, 1.2, 70]],
  ],
  yardang: [
    [[(k, at, rot) => k.boulder(at, rot), 0, 0, 0], [(k, at, rot) => k.lowRock(at, rot), 3.4, 1.1, 30], [(k, at, rot) => k.lowRock(at, rot), -2.9, 1.7, -25]],
    [[(k, at, rot) => k.boulder(at, rot), -1.9, 0, 10], [(k, at, rot) => k.boulder(at, rot), 1.9, 0.6, -30], [(k, at, rot) => k.columnRuin(at, rot), 0.3, 3.6, 12]],
    // 半埋的平顶房（屋顶站得上去）+ 墙根矮墙
    [[(k, at, rot, r) => k.flatHouse(at, rot, 1.4, r2(rnd(r, 2.2, 2.7))), 0, 0, 0], [(k, at, rot) => k.lowWall(at, rot), 4.6, 1.6, 90], [(k, at, rot) => k.lowRock(at, rot), -4, 1.4, 0]],
    [[(k, at, rot, r) => k.ruinBlock(at, rot, r2(rnd(r, 2.5, 3))), 0, 0, 0], [(k, at, rot) => k.ruinBlock(at, rot, 2.2), 3.6, -0.4, 14], [(k, at, rot) => k.lowWall(at, rot), 0.9, 3.1, 0]],
    [[(k, at, rot) => k.wreck(at, rot, true), 0, 0, 0], [(k, at, rot) => k.goods(at, rot), 4.1, 0.9, 15], [(k, at, rot) => k.lowRock(at, rot), -0.4, 4.2, 0]],
  ],
  city: [
    // 街垒：一段高墙 + 垂直的矮墙 + 货
    [[(k, at, rot) => k.coverWall(at, rot, true), 0, 0, 0], [(k, at, rot) => k.coverWall(at, rot), 3.2, 2.9, 90], [(k, at, rot) => k.goods(at, rot), -2.8, 1.6, 0]],
    // 柱列：两根立柱 + 一根倒的
    [[(k, at) => k.column(at), -2, 0, 0], [(k, at) => k.column(at), 2, 0, 0], [(k, at, rot) => k.columnRuin(at, rot), 0.4, 3.4, 18]],
    // 碑 + 矮墙
    [[(k, at, rot) => k.stele(at, rot), 0, 0, 0], [(k, at, rot) => k.lowWall(at, rot), 3.4, 1.2, 90], [(k, at) => k.urn(at), -1.7, 1.1, 0], [(k, at) => k.urn(at), -2.3, 0.2, 0]],
    // 货摊 + 高货垛
    [[(k, at, rot) => k.stall(at, rot), 0, 0, 0], [(k, at, rot) => k.goods(at, rot, true), 3.6, 0.3, 90], [(k, at, rot) => k.barricade(at, rot), -0.2, 3.4, 0]],
    [[(k, at, rot, r) => k.ruinBlock(at, rot, r2(rnd(r, 2.5, 2.9))), 0, 0, 0], [(k, at, rot, r) => k.wallEnd(at, rot, r2(rnd(r, 2.8, 3.3))), 4.4, 0.5, 80], [(k, at, rot) => k.lowWall(at, rot), -0.6, 3, 0]],
  ],
  cliff: [
    [[(k, at, rot) => k.boulder(at, rot), 0, 0, 0], [(k, at, rot) => k.lowRock(at, rot), 3.4, 1.1, 30], [(k, at, rot) => k.lowRock(at, rot), -2.9, 1.7, -25]],
    [[(k, at, rot) => k.stele(at, rot), 0, 0, 0], [(k, at, rot) => k.columnRuin(at, rot), 3.3, 1.6, 30], [(k, at) => k.urn(at), -1.7, 1.1, 0]],
    [[(k, at) => k.column(at), -2, 0, 0], [(k, at) => k.column(at), 2, 0, 0], [(k, at, rot) => k.lowWall(at, rot), 0, 2.6, 0]],
    [[(k, at, rot) => k.wreck(at, rot, true), 0, 0, 0], [(k, at, rot) => k.goods(at, rot), 4.1, 0.9, 15], [(k, at, rot) => k.barricade(at, rot), -0.4, 4.4, 0]],
    [[(k, at, rot, r) => k.ruinBlock(at, rot, r2(rnd(r, 2.5, 2.9))), 0, 0, 0], [(k, at, rot) => k.ruinBlock(at, rot, 2.2), 3.6, -0.4, 14], [(k, at, rot) => k.lowWall(at, rot), 0.9, 3.1, 0]],
  ],
};

/** 一道长墙：夯土墙件原长 4.5 m，拉长了贴图会糊——超过 5 m 的分成几段首尾相接（每段 ≤ 5 m） */
function wallRun(k: Kit, at: V2, rot: number, len: number, h: number): WbBlock[] {
  const parts = Math.max(1, Math.ceil(len / 5)), each = len / parts;
  return Array.from({ length: parts }, (_, i) => k.adobeWall(off(at, rot, (i - (parts - 1) / 2) * each, 0), rot, r2(each + 0.06), h));
}

/**
 * 撒掩体。先成组（CLUSTERS，组心之间隔 10 m 左右），再用散件（半身为主）补空档——一间 46 × 40 m 的房要有二十来件，
 * 人从任何一处往旁边跑三四步都够得着下一处掩体，远程怪没有一眼望穿全场的视线。
 * 每一件都单独查：离净路（主线留 6.8 m 宽）、离墙、离门口、离入场点和已占的地方够不够远；一组里摆不下的件丢掉、剩两件以上才成组。
 * gap = 疏密（缺省 6.6，越大越疏），max = 最多几件，clusters = false 只撒散件（地窟）。返回放了多少件。
 * 不限件数（战斗房）时撒不满 9 件（大件、地形占了大半个场地，净路又斜着切）就缩小间距、只撒散件再补一遍——每间战斗房至少八九件掩体
 */
function cover(s: Shell, ctx: ModuleContext, o: { gap?: number; full?: number; max?: number; clusters?: boolean; refill?: boolean } = {}): number {
  const { r, theme } = ctx, { frag, lane, taken } = s, k = (o.gap ?? 6.6) / 6.6, max = o.max ?? 99;
  const xs = frag.outline.map(p => p[0]), zs = frag.outline.map(p => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  const reachOf = (b: WbBlock): number => (b.kind === 'cyl' ? b.size[0] : Math.hypot(b.size[0], b.size[1]) / 2);
  // 净路上每半米一个点：件的实际占地（转过的矩形）离这些点都要 ≥ 2.7 m——主线留 5.4 m 宽（探针要 4 m，半米格两边各吃掉半格）。
  // 按占地量而不是按外接圆：横在拐弯处的长墙、顺着路摆的矮墙才摆得下
  const laneDots: V2[] = [];
  for (let i = 0; i < lane.length - 1; i++) {
    const a = lane[i], b = lane[i + 1], steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.5));
    for (let q = 0; q <= steps; q++) laneDots.push([a[0] + (b[0] - a[0]) * q / steps, a[1] + (b[1] - a[1]) * q / steps]);
  }
  const laneGap = (b: WbBlock): number => laneDots.reduce((m, p) => Math.min(m, blockDist(p, b)), Infinity);
  const fits = (b: WbBlock, held: readonly { at: V2; r: number }[]): boolean => {
    const reach = reachOf(b), p = b.at;
    if (!inPoly(p, frag.outline) || wallDist(p, frag.outline) < reach + 0.6 || laneGap(b) < 2.7) return false;
    if (Math.hypot(p[0] - frag.gateIn[0], p[1] - frag.gateIn[1]) < 7.5 + reach || Math.hypot(p[0] - frag.gateOut[0], p[1] - frag.gateOut[1]) < 6.5 + reach) return false;
    return !held.some(t => Math.hypot(p[0] - t.at[0], p[1] - t.at[1]) < t.r + reach + 1);
  };
  /** 在轮廓里按最小间距找一批位置 */
  const spots = (gap: number, wall: number, clear: number, tries: number): V2[] => {
    const out: V2[] = [];
    for (let i = 0; i < tries; i++) {
      const p: V2 = [r2(rnd(r, x0, x1)), r2(rnd(r, z0, z1))];
      if (!inPoly(p, frag.outline) || wallDist(p, frag.outline) < wall || lineDist(p, lane) < clear) continue;
      if (out.some(q => Math.hypot(p[0] - q[0], p[1] - q[1]) < gap)) continue;
      out.push(p);
    }
    return out;
  };
  /** 长边朝切线方向（挡住从场地中心看过来的视线），带一点偏 */
  const facing = (p: V2): number => Math.round(Math.atan2(-p[0], -p[1]) / DEG + rnd(r, -26, 26));
  let n = 0;
  let twice = 0;
  for (let i = 0, j = frag.outline.length - 1; i < frag.outline.length; j = i++) twice += frag.outline[j][0] * frag.outline[i][1] - frag.outline[i][0] * frag.outline[j][1];
  const roomArea = Math.abs(twice) / 2;
  /** 摆一组（至少摆得下两件才成组）；返回摆了几件 */
  const cluster = (p: V2, rot: number): number => {
    const held = taken.slice();
    const parts = pick(r, CLUSTERS[theme]).flatMap(([make, dx, dz, dr]) => {
      const m = make(s.kit, off(p, rot, dx, dz), rot + dr, r), list = Array.isArray(m) ? m : [m];
      // 一件带顶的（货摊：柜台 + 悬空的篷）按实心那块查，整件一起留 / 一起丢
      return fits(list.find(b => !b.canopy) ?? list[0], held) ? [list] : [];
    });
    if (parts.length < 2) return 0;
    for (const list of parts) {
      push(s, list);
      const solid = list.find(b => !b.canopy) ?? list[0];
      taken.push({ at: solid.at, r: Math.max(1.2, reachOf(solid)) });
    }
    return parts.length;
  };
  const unit = (a: V2, b: V2): V2 => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
  /** 长边横在 u 这个走向上（体块本地 X = (cos rot, −sin rot) ⟂ u） */
  const across = (u: V2): number => Math.round(Math.atan2(-u[0], -u[1]) / DEG);
  if (o.clusters !== false) {
    // 门内掩体：进门 8–11 m、净路两侧各一组——开打线在进门 6.5 m，开打那一刻往旁边跨三四步就有全身掩体
    const u0 = unit(lane[0], lane[1]);
    for (const side of [1, -1]) for (const along of [11, 13, 9.5]) {
      if (n >= max) break;
      const got = cluster([r2(lane[0][0] + u0[0] * along - u0[1] * side * 6.4), r2(lane[0][1] + u0[1] * along + u0[0] * side * 6.4)], across(u0) + Math.round(rnd(r, -14, 14)));
      n += got;
      if (got) break;
      // 成组摆不下（门口这一侧贴着墙 / 有大件）：退一步，单摆一件全身件
      if (along === 9.5) for (const [al, lat] of [[10, 5.2], [12, 5.2], [8.5, 5.6], [13.5, 6]]) {
        const p: V2 = [r2(lane[0][0] + u0[0] * al - u0[1] * side * lat), r2(lane[0][1] + u0[1] * al + u0[0] * side * lat)];
        const made = pick(r, FULL[theme])(s.kit, p, across(u0), r), list = Array.isArray(made) ? made : [made], solid = list.find(b => !b.canopy) ?? list[0];
        if (!fits(solid, taken)) continue;
        push(s, list);
        taken.push({ at: p, r: Math.max(1.6, reachOf(solid)) });
        n++;
        break;
      }
    }
    // 拐弯处的照壁：顺着来路越过拐点再走几米，横着立一堵全身高的墙 / 一排巨砾。净路是折线，每一段直线尽头的视线都被截住——
    // 远程怪没有顺着路一眼望到门口的射界，人拐过弯就脱离上一段的火力
    for (const i of [1, 2]) {
      const u = unit(lane[i - 1], lane[i]);
      for (const beyond of [6.5, 8, 9.5, 11]) {
        if (n >= max) break;
        const p: V2 = [r2(lane[i][0] + u[0] * beyond), r2(lane[i][1] + u[1] * beyond)], rot = across(u) + Math.round(rnd(r, -10, 10));
        const wall: WbBlock[] = theme === 'gobi' || theme === 'city'
          ? wallRun(s.kit, p, rot, r2(rnd(r, 5.6, 7.4)), 2.9)
          : [s.kit.boulder(off(p, rot, -1.75, 0), rot + Math.round(rnd(r, -15, 15))), s.kit.boulder(off(p, rot, 1.75, 0.3), rot + Math.round(rnd(r, -15, 15)))];
        if (!wall.every(b => fits(b, taken))) continue;
        push(s, wall);
        for (const b of wall) taken.push({ at: b.at, r: Math.max(1.2, reachOf(b)) });
        n += wall.length;
        break;
      }
    }
    // 肋墙：垂直于房间长向（东西向）的全身高隔墙，从侧墙那边伸向净路、两侧交错——把净路两边的空地隔成一个个凹室。
    // 平面图审查（2026-12-01）：只有零散掩体时，顺着房间长向五到七成的远距离点对互相看得见（残街是一条 45 m 的直筒），
    // 远程怪一眼望穿全场；有了肋墙，凹室里的怪只看得见自己这一间和净路对面，人可以一间一间拆着打。
    // 做法：每隔 11–13 m 取一条南北向的线，沿线找「离净路 ≥ 3 m、离墙 ≥ 2.8 m（留一条贴墙的绕行道）、不压大件」的最长一段，够 4.5 m 就立墙。
    // 岩地题材是一道岩墩（地形），戈壁 / 古城是夯土墙
    {
      let flip = r() < 0.5 ? 1 : -1;
      for (let x = x0 + rnd(r, 11, 13); x < x1 - 9; x += rnd(r, 10.5, 13)) {
        if (n >= max) break;
        const tilt = rnd(r, -12, 12) * DEG, dir: V2 = [Math.sin(tilt), Math.cos(tilt)];
        // 沿线每半米一个点，标出能立墙的
        const free: boolean[] = [], pts: V2[] = [];
        for (let t = z0 - 2; t <= z1 + 2; t += 0.5) {
          const p: V2 = [x + dir[0] * t, dir[1] * t];
          pts.push(p);
          free.push(inPoly(p, frag.outline) && wallDist(p, frag.outline) >= 2.8 && laneDots.every(q => Math.hypot(q[0] - p[0], q[1] - p[1]) >= 3.1)
            && !taken.some(c => Math.hypot(p[0] - c.at[0], p[1] - c.at[1]) < c.r + 1.3)
            && Math.hypot(p[0] - frag.gateIn[0], p[1] - frag.gateIn[1]) > 11 && Math.hypot(p[0] - frag.gateOut[0], p[1] - frag.gateOut[1]) > 9);
        }
        // 最长的两段里挑一段（两侧交错：先看这一轮该在哪一侧）
        const runs: [number, number][] = [];
        for (let i = 0; i < free.length; i++) {
          if (!free[i]) continue;
          let j = i;
          while (j + 1 < free.length && free[j + 1]) j++;
          if ((j - i) * 0.5 >= 4.5) runs.push([i, j]);
          i = j;
        }
        if (!runs.length) continue;
        const mid = (run: [number, number]): V2 => pts[(run[0] + run[1]) >> 1];
        const laneZ = laneDots.reduce((b, q) => (Math.abs(q[0] - x) < Math.abs(b[0] - x) ? q : b), laneDots[0])[1];
        runs.sort((a, b) => (Math.sign(mid(b)[1] - laneZ) === flip ? 1 : 0) - (Math.sign(mid(a)[1] - laneZ) === flip ? 1 : 0) || (b[1] - b[0]) - (a[1] - a[0]));
        let [i, j] = runs[0];
        // 最长 10 m：从靠净路的那一头量起
        const cap = Math.round(10 / 0.5);
        if (j - i > cap) { if (Math.abs(pts[i][1] - laneZ) < Math.abs(pts[j][1] - laneZ)) j = i + cap; else i = j - cap; }
        const a = pts[i], b = pts[j], len = r2(Math.hypot(b[0] - a[0], b[1] - a[1])), at: V2 = [r2((a[0] + b[0]) / 2), r2((a[1] + b[1]) / 2)];
        const rot = Math.round(Math.atan2(-(b[1] - a[1]), b[0] - a[0]) / DEG);
        const rocky = theme === 'yardang' || theme === 'cliff' || (theme === 'gobi' && r() < 0.4);
        if (rocky) frag.terrain.push({ op: 'mound', at, r: [r2(len / 2), r2(rnd(r, 1.7, 2.2))], h: r2(rnd(r, 3.6, 4.4)), rot, shape: 'yardang', flat: 0.82, mat: 'rock', mode: 'add' });
        else { push(s, wallRun(s.kit, at, rot, len, r2(rnd(r, 2.9, 3.3)))); n++; }
        for (let q = i; q <= j; q += 4) taken.push({ at: pts[q], r: rocky ? 2.4 : 1.4 });
        taken.push({ at: b, r: rocky ? 2.4 : 1.4 });
        flip = -flip;
      }
    }
    for (const p of spots(9.2 * k, 3.4, 5, 1400)) {
      if (n >= max) break;
      n += cluster(p, facing(p));
    }
  }
  // 散件补空档。一遍补不到数（房间被净路斜着切成几小块、中间又有大件时位置难找）就把间距放小再补：
  // 每 105 m² 至少一件——46 × 40 m 的房十五六件，精英场二十五件以上
  const target = Math.min(max, Math.round(roomArea / 105));
  for (const [gap, wall, clear] of [[4.8 * k, 2.4, 4.2], [4, 2, 3.8], [3.4, 1.8, 3.6]]) {
    if (gap < 4.8 * k && n >= target) break;
    for (const p of spots(gap, wall, clear, 1800)) {
      if (n >= max || (gap < 4.8 * k && n >= target)) break;
      // 全身件占一半：半身件只有一米高，挡得住滚地的火浣鼠和近战的路，挡不住弩箭
      const full = r() < (o.full ?? 0.5);
      const made = pick(r, full ? FULL[theme] : HALF[theme])(s.kit, p, facing(p), r), list = Array.isArray(made) ? made : [made];
      const solid = list.find(b => !b.canopy) ?? list[0];
      if (!fits(solid, taken)) continue;
      push(s, list);
      taken.push({ at: p, r: Math.max(1.6, reachOf(solid)) });
      n++;
    }
  }
  if (o.max === undefined && !o.refill && n < 9) n += cover(s, ctx, { gap: 5.2, full: 0.4, clusters: false, refill: true });
  return n;
}

/** 点到体块占地（转过的矩形 / 圆）的距离；在里面是 0。体块的本地 X = (cos rot, −sin rot) */
function blockDist(p: V2, b: WbBlock): number {
  const dx = p[0] - b.at[0], dz = p[1] - b.at[1];
  if (b.kind === 'cyl') return Math.max(0, Math.hypot(dx, dz) - b.size[0]);
  const a = (b.rot ?? 0) * DEG, c = Math.cos(a), s = Math.sin(a);
  return Math.hypot(Math.max(0, Math.abs(dx * c - dz * s) - b.size[0] / 2), Math.max(0, Math.abs(dx * s + dz * c) - b.size[1] / 2));
}

/** 怪的入场点：沿场地边缘（离墙 4 m）找 n 处，避开入口那一侧；现身 = 从地里 / 墙根冒出来 */
function entries(s: Shell, ctx: ModuleContext, n: number): void {
  const { r } = ctx, { frag } = s, c: V2 = [0, 0];
  const start = rnd(r, 0, TAU);
  // 黄金角一圈圈扫（离入口 20 m 以内的方向都要跳过，等分的方向数不够凑）
  for (let k = 0, found = 0; k < n * 12 && found < n; k++) {
    const a = start + k * 2.39996, dir: V2 = [Math.cos(a), Math.sin(a)];
    // 从中心往外走到离墙 4 m
    let p: V2 = c;
    for (let d = 4; d < 60; d += 1.5) {
      const q: V2 = [c[0] + dir[0] * d, c[1] + dir[1] * d];
      if (wallDist(q, frag.outline) < 4) break;
      p = q;
    }
    // 离入口 20 m 以上：开打线在进门 6.5 m 处，怪不能贴着人的脸冒出来
    if (Math.hypot(p[0] - frag.gateIn[0], p[1] - frag.gateIn[1]) < 20 || frag.entries.some(e => Math.hypot(e.at[0] - p[0], e.at[1] - p[1]) < (k < n * 6 ? 9 : 6.5))) continue;
    if (s.taken.some(t => Math.hypot(p[0] - t.at[0], p[1] - t.at[1]) < t.r + 1.4)) continue;
    // 按已经摆下的件的实际占地再查一遍（营帐、货摊是长方的，占位圆盖不全）：四周 3 m 没东西，体宽 2.1 m 的怪才走得出来
    if (frag.blocks.some(b => !b.canopy && blockDist(p, b) < 3)) continue;
    frag.entries.push({ at: [r2(p[0]), r2(p[1])], mode: 'walk', name: `${frag.name} · 入场点 ${++found}` });
    // 入场点周围留空（怪的体宽 2.1 m，要走得出来）
    s.taken.push({ at: [p[0], p[1]], r: 2.6 });
  }
}

/** 浅沙垄 / 沙堆：地面不是一张平桌子 */
function drifts(s: Shell, ctx: ModuleContext, n: number): void {
  const { r } = ctx;
  for (let k = 0; k < n; k++) {
    const xs = s.frag.outline.map(p => p[0]), zs = s.frag.outline.map(p => p[1]);
    const p: V2 = [r2(rnd(r, Math.min(...xs), Math.max(...xs)) * 0.8), r2(rnd(r, Math.min(...zs), Math.max(...zs)) * 0.8)];
    if (wallDist(p, s.frag.outline) < 2) continue;
    s.frag.terrain.push({ op: 'drift', at: p, r: [r2(rnd(r, 5, 9)), r2(rnd(r, 2.2, 3.6))], h: r2(rnd(r, 0.3, 0.7)), rot: Math.round(rnd(r, 0, 180)), mat: 'sand' });
  }
}

/** 雅丹残墩（地形上的大掩体：3–5 m 高的顺向小岩丘，绕着走、挡视线） */
function stub(s: Shell, ctx: ModuleContext, at: V2, len: number, h: number, rot: number): void {
  s.frag.terrain.push({ op: 'mound', at, r: [r2(len), r2(len * 0.36)], h, rot, shape: 'yardang', flat: 0.8, mat: 'rock', mode: 'add' });
  s.taken.push({ at, r: len * 0.8 });
}

// ───────────── 模块 ─────────────

/** 起点小院：驿站木门框框住第一间房，货摊、残车、火盆——没有仗 */
const startYard: RoomModule = {
  id: 'start-yard', name: '驿站小院', kind: 'start', themes: ['gobi', 'yardang', 'city', 'cliff'],
  build(ctx) {
    const s = shell(ctx, this.id, this.name, 'start', 26, 22, { gateZ: 0.06, bend: 0 });
    const { kit: k, frag } = s;
    frag.spawn = [-7, frag.gateOut[1]];
    push(s, k.timberGate([6, frag.gateOut[1]], 90));
    push(s, k.stall([-2, -6.2], 0));
    push(s, k.wreck([3.5, 6.4], 30));
    push(s, k.goods([-5.5, 6.8], 12));
    push(s, k.brazier([2.2, -5.2]));
    push(s, k.adobeWall([-9.6, -6], 90, 6, 2.9));
    frag.banners = [[7.4, frag.gateOut[1] - 5.4]];
    return frag;
  },
};

/** 戈壁残营：土坯矮墙、残车、帐篷围出来的营地（1-1 黑戈壁砾石滩那一路） */
const gravelCamp: RoomModule = {
  id: 'gravel-camp', name: '戈壁残营', kind: 'combat', themes: ['gobi', 'cliff'],
  build(ctx) {
    const { r } = ctx, w = rnd(r, 44, 50), d = rnd(r, 36, 42);
    const s = shell(ctx, this.id, this.name, 'combat', w, d);
    const { kit: k, frag } = s;
    arena(s, w, d);
    // 一处营火圈：两顶帐篷背靠背、火盆、货摊——绕着它打（摆在净路外）
    const c = spot(s, r, 10, 9, 6) ?? [0, s.lane[1][1] > 0 ? -d * 0.24 : d * 0.24], rot = Math.round(rnd(r, -30, 30));
    const at = (dx: number, dz: number): V2 => [r2(c[0] + dx), r2(c[1] + dz)];
    place(s, k.tent(at(-3, -2.4), rot), at(-3, -2.4), 3.4);
    place(s, k.tent(at(3, 2.8), rot + 180), at(3, 2.8), 3.4);
    place(s, k.stall(at(4.4, -4.2), rot + 90), at(4.4, -4.2), 2.6);
    push(s, k.brazier(at(0, 0.2)));
    s.taken.push({ at: c, r: 2 });
    frag.smokes = [{ at: at(0, 0.2), y: 2.2 }];
    frag.banners = [at(-6.4, 1.5)];
    entries(s, ctx, 5);
    drifts(s, ctx, 3);
    cover(s, ctx);
    return frag;
  },
};

/** 雅丹石阵：三四座残墩把场地切成几条巷子，巷口有卧石（1-1 雅丹石阵 / 1-2 河口三叉那一路） */
const yardangField: RoomModule = {
  id: 'yardang-field', name: '雅丹石阵', kind: 'combat', themes: ['gobi', 'yardang', 'cliff'],
  build(ctx) {
    const { r } = ctx, w = rnd(r, 46, 54), d = rnd(r, 38, 44);
    const s = shell(ctx, this.id, this.name, 'combat', w, d, { bend: d * 0.26 });
    const { frag } = s;
    arena(s, w, d);
    const n = 3 + Math.floor(r() * 2), base = rnd(r, 0, 180);
    for (let i = 0; i < n; i++) {
      // 残墩绕中心一圈、离净路 7 m 以上
      for (let tries = 0; tries < 30; tries++) {
        const a = base * DEG + i / n * TAU + rnd(r, -0.3, 0.3), dist = rnd(r, 6, Math.min(w, d) * 0.3);
        const p: V2 = [r2(Math.cos(a) * dist), r2(Math.sin(a) * dist)];
        const len = r2(rnd(r, 6, 9));
        if (lineDist(p, s.lane) < len + 4.5 || wallDist(p, frag.outline) < 4 || s.taken.some(t => Math.hypot(p[0] - t.at[0], p[1] - t.at[1]) < t.r + len + 1)) continue;
        stub(s, ctx, p, len, r2(rnd(r, 3.2, 4.8)), Math.round(base + rnd(r, -25, 25)));
        break;
      }
    }
    entries(s, ctx, 5);
    drifts(s, ctx, 4);
    cover(s, ctx, { gap: 6.6 });
    return frag;
  },
};

/** 烽燧台：场地一侧一座 3.6 m 的夯土台，台上烽燧和女墙，两条坡道上台——高低差的仗（1-1 烽燧台地那一路） */
const beaconFort: RoomModule = {
  id: 'beacon-fort', name: '烽燧台', kind: 'combat', themes: ['gobi', 'yardang'],
  build(ctx) {
    const { r } = ctx, w = rnd(r, 50, 56), d = rnd(r, 42, 46);
    const s = shell(ctx, this.id, this.name, 'combat', w, d, { gateZ: 0.12, hug: true, bend: d * 0.2 });
    const { kit: k, frag } = s;
    arena(s, w, d);
    // 台在北或南半边、靠墙；净路贴着另一半边过
    const side = s.lane[1][1] > 0 ? -1 : 1, H = 3.6, cz = side * (d / 2 - 12);
    const px0 = -9, px1 = 9, pz0 = cz - 6.5, pz1 = cz + 6.5;
    frag.terrain.push({ op: 'poly', pts: [[px0, pz0], [px1, pz0], [px1, pz1], [px0, pz1]], h: H, edge: 0.9, mode: 'max', mat: 'earth' });
    // 两条坡道：东西两头各一条，朝场地中间落（长 9.5 m 爬 3.6 m ≈ 21°），顶上留 2 m 平段
    const inner = cz - side * 3.2;
    frag.terrain.push({ op: 'ramp', pts: [[px0 + 2.2, inner], [px0 - 0.2, inner], [px0 - 9.6, inner]], hs: [H, H, 0], half: 2.9, edge: 1.2, mode: 'max', mat: 'earth' });
    frag.terrain.push({ op: 'ramp', pts: [[px1 - 2.2, inner], [px1 + 0.2, inner], [px1 + 9.6, inner]], hs: [H, H, 0], half: 2.9, edge: 1.2, mode: 'max', mat: 'earth' });
    s.taken.push({ at: [0, cz], r: 11 }, { at: [px0 - 5, inner], r: 5.5 }, { at: [px1 + 5, inner], r: 5.5 });
    // 台上：烽燧靠外沿，朝场地那一沿两段女墙（半身，守台的怪从这儿往下打）
    push(s, k.keep([0, cz + side * 3.2], 0.5, side > 0 ? 180 : 0, H, '烽燧'));
    push(s, { kind: 'box', at: [-5, cz - side * 5.9], size: [5.2, 1.1], top: H + 1.1, mat: 'earth', asset: 'SM_Tripo_DesertAdobeLowWall' });
    push(s, { kind: 'box', at: [5, cz - side * 5.9], size: [5.2, 1.1], top: H + 1.1, mat: 'earth', asset: 'SM_Tripo_DesertAdobeLowWall' });
    frag.smokes = [{ at: [0, cz + side * 3.2], y: H + 8.4 }];
    frag.banners = [[px1 - 1, cz + side * 5.6]];
    entries(s, ctx, 5);
    drifts(s, ctx, 2);
    cover(s, ctx);
    // 台上再加一个入场点（远程怪守台）
    frag.entries.push({ at: [r2(rnd(r, -4, 4)), r2(cz - side * 2)], mode: 'walk', name: `${frag.name} · 台上` });
    return frag;
  },
};

/** 屋脊之海：一片沙盆，只露出屋顶的民居是掩体，屋脊上能站（1-2 屋脊之海那一路） */
const buriedRoofs: RoomModule = {
  id: 'buried-roofs', name: '屋脊之海', kind: 'combat', themes: ['yardang', 'city', 'gobi'],
  build(ctx) {
    const { r } = ctx, w = rnd(r, 46, 52), d = rnd(r, 38, 44);
    const s = shell(ctx, this.id, this.name, 'combat', w, d);
    const { kit: k, frag } = s;
    frag.floor = 'sand';
    arena(s, w, d);
    const n = 5 + Math.floor(r() * 2);
    for (let i = 0, tries = 0; i < n && tries < 200; tries++) {
      const p: V2 = [r2(rnd(r, -w * 0.36, w * 0.36)), r2(rnd(r, -d * 0.34, d * 0.34))];
      if (lineDist(p, s.lane) < 8 || wallDist(p, frag.outline) < 6 || s.taken.some(t => Math.hypot(p[0] - t.at[0], p[1] - t.at[1]) < t.r + 6)) continue;
      const rot = Math.round(rnd(r, 0, 180)), kind = r();
      place(s, kind < 0.4 ? k.house(p, rot, 1.6, r2(rnd(r, 4.4, 5.2))) : kind < 0.75 ? k.hall(p, rot, 1.3, r2(rnd(r, 4.4, 5.2))) : k.flatHouse(p, rot, 1.5, r2(rnd(r, 2.8, 3.4))), p, 4.4);
      i++;
    }
    entries(s, ctx, 5);
    drifts(s, ctx, 6);
    cover(s, ctx);
    return frag;
  },
};

/** 残街：长方的一段街，两侧是土坯店铺的门脸，街心货摊和矮墙（1-3 三路长街那一路） */
const ruinStreet: RoomModule = {
  id: 'ruin-street', name: '残街', kind: 'combat', themes: ['city'],
  build(ctx) {
    const { r } = ctx, w = rnd(r, 52, 58), d = rnd(r, 32, 36);
    const s = shell(ctx, this.id, this.name, 'combat', w, d, { e: 6, wobble: 0.02, gateZ: 0.14, bend: d * 0.16 });
    const { kit: k, frag } = s;
    arena(s, w, d + 12);
    // 南北两排店铺贴墙（门脸朝街心），中间留空档当巷口
    // 每排在离入口 22 m 以外至少留一个巷口：巷口就是怪的入场点（从巷子里涌出来）
    for (const side of [-1, 1] as const) {
      const slots: number[] = [];
      for (let x = -w / 2 + 8; x < w / 2 - 8; x += 6.6) slots.push(x);
      const far = slots.map((x, i) => (x > -w / 2 + 22 ? i : -1)).filter(i => i >= 0);
      const gaps = new Set<number>(far.length ? [far[Math.floor(r() * far.length)]] : []);
      slots.forEach((_, i) => { if (r() < 0.16) gaps.add(i); });
      slots.forEach((x, i) => {
        const at: V2 = [r2(x + 2.9), side * (d / 2 - 3.2)];
        if (!gaps.has(i)) { place(s, k.shop(at, side < 0 ? 0 : 180, 0.85), at, 3.6); return; }
        if (x <= -w / 2 + 22) return;
        const p: V2 = [at[0], r2(side * (d / 2 - 4.8))];
        frag.entries.push({ at: p, mode: 'walk', name: `${frag.name} · 巷口 ${frag.entries.length + 1}` });
        s.taken.push({ at: p, r: 2.6 });
      });
    }
    frag.banners = [[-w * 0.2, -d / 2 + 6.2], [w * 0.24, d / 2 - 6.2]];
    entries(s, ctx, Math.max(2, 5 - frag.entries.length));
    cover(s, ctx, { gap: 6.2 });
    return frag;
  },
};

/** 井台集市：中间一圈下沉 1.4 m 的井台，井亭在正中，周围货摊和石柱（1-3 集市井台那一路） */
const wellPlaza: RoomModule = {
  id: 'well-plaza', name: '井台集市', kind: 'combat', themes: ['city', 'yardang'],
  build(ctx) {
    const { r } = ctx, w = rnd(r, 46, 50), d = rnd(r, 42, 46);
    const s = shell(ctx, this.id, this.name, 'combat', w, d, { e: 3.4, bend: d * 0.36, hug: true });
    const { kit: k, frag } = s;
    arena(s, w, d);
    frag.terrain.push({ op: 'disc', at: [0, 0], r: 8.5, h: -1.4, edge: 4.2, mode: 'min', mat: 'stone' });
    // 只留坑底（半径 8.5 m）不撒件；坑沿的斜坡和台沿照常摆掩体、立肋墙——原来整圈 12.4 m 都留空，一间房中间空出二十五米
    place(s, k.well([0, 0]), [0, 0], 9.2);
    // 坑里绕着井亭三段矮墙：下到坑里也有东西挡（火浣鼠滚下来时翻过矮墙躲）
    const b0 = rnd(r, 0, TAU);
    for (let i = 0; i < 3; i++) {
      const a = b0 + i / 3 * TAU, p: V2 = [r2(Math.cos(a) * 5.8), r2(Math.sin(a) * 5.8)];
      push(s, k.lowWall(p, Math.round(-a / DEG + 90)));
    }
    // 台沿一圈石柱（全身掩体，站在台里往外打有柱子挡）
    // 台沿一圈八处：照壁（全身高的矮墙，顺着台沿）和石柱 / 碑相间——站在台里往外打有墙挡，墙与墙之间是射击口
    const n = 8, a0 = rnd(r, 0, TAU);
    for (let i = 0; i < n; i++) {
      const a = a0 + i / n * TAU, p: V2 = [r2(Math.cos(a) * 13.6), r2(Math.sin(a) * 13.6)];
      if (lineDist(p, s.lane) < (i % 2 ? 4.5 : 6.2)) continue;
      push(s, i % 2 ? (i % 4 === 1 ? k.column(p) : k.stele(p, Math.round(-a / DEG + 90))) : k.coverWall(p, Math.round(-a / DEG + 90), true));
      s.taken.push({ at: p, r: i % 2 ? 1.6 : 2.9 });
    }
    frag.banners = [[-w * 0.3, -d * 0.3], [w * 0.3, d * 0.3]];
    entries(s, ctx, 5);
    cover(s, ctx, { gap: 6.4 });
    return frag;
  },
};

/** 驼队大营（精英场）：下沉的沙洼，三顶营帐、成排的残车和货堆，比普通房大一圈 */
const caravanBasin: RoomModule = {
  id: 'caravan-basin', name: '驼队大营', kind: 'elite', themes: ['gobi', 'cliff'],
  build(ctx) {
    const { r } = ctx, w = rnd(r, 60, 66), d = rnd(r, 50, 54);
    const s = shell(ctx, this.id, this.name, 'elite', w, d, { bend: d * 0.26, hug: true });
    const { kit: k, frag } = s;
    arena(s, w, d);
    frag.terrain.push({ op: 'disc', at: [0, 0], r: Math.min(w, d) * 0.3, h: -1.6, edge: 9, mode: 'min', mat: 'gravel' });
    const a0 = rnd(r, 0, TAU);
    for (let i = 0; i < 3; i++) {
      const a = a0 + i / 3 * TAU, p: V2 = [r2(Math.cos(a) * 15), r2(Math.sin(a) * 13)];
      if (lineDist(p, s.lane) < 9.5) continue;
      place(s, k.tent(p, Math.round(-a / DEG + 90)), p, 3.8);
    }
    place(s, k.stall([0, 0], Math.round(rnd(r, 0, 180)), 1.3), [0, 0], 3.4);
    push(s, k.brazier([3.4, 2.6], 2.4));
    frag.smokes = [{ at: [3.4, 2.6], y: 3 }];
    frag.banners = [[-10, 10], [11, -9], [0, -16]];
    entries(s, ctx, 7);
    drifts(s, ctx, 4);
    cover(s, ctx, { gap: 6.8 });
    return frag;
  },
};

/** 塔尖广场（精英场）：正中一座半埋的覆钵塔立在矮环台上，四周残墩，幡杆夹道 */
const stupaPlaza: RoomModule = {
  id: 'stupa-plaza', name: '塔尖广场', kind: 'elite', themes: ['yardang', 'cliff', 'gobi'],
  build(ctx) {
    const { r } = ctx, w = rnd(r, 60, 66), d = rnd(r, 52, 56);
    const s = shell(ctx, this.id, this.name, 'elite', w, d, { bend: d * 0.36, hug: true });
    const { kit: k, frag } = s;
    arena(s, w, d);
    frag.terrain.push({ op: 'disc', at: [0, 0], r: 9.5, h: 1.6, edge: 4.4, mode: 'max', mat: 'stone' });
    // 留空到环台的台沿（9.5 m + 坡），台外照常摆掩体、立肋墙
    place(s, k.stupa([0, 0], 0.85, '佛塔'), [0, 0], 11.5);
    const n = 4, a0 = rnd(r, 0, TAU);
    for (let i = 0; i < n; i++) {
      const a = a0 + i / n * TAU, p: V2 = [r2(Math.cos(a) * 20), r2(Math.sin(a) * 17)];
      const len = r2(rnd(r, 6, 8));
      if (lineDist(p, s.lane) < len + 4.5) continue;
      stub(s, ctx, p, len, r2(rnd(r, 3.4, 4.6)), Math.round(-a / DEG + rnd(r, 60, 120)));
    }
    frag.banners = [[-13, -12], [13, 12], [-13, 12], [13, -12]];
    entries(s, ctx, 7);
    drifts(s, ctx, 3);
    cover(s, ctx, { gap: 7 });
    return frag;
  },
};

/** 寺院前庭（精英场）：坐像压在正面，两侧回廊，庭中龟趺碑、香炉和矮墙 */
const templeCourt: RoomModule = {
  id: 'temple-court', name: '寺院前庭', kind: 'elite', themes: ['city', 'cliff'],
  build(ctx) {
    const { r } = ctx, w = rnd(r, 62, 66), d = rnd(r, 50, 54);
    const s = shell(ctx, this.id, this.name, 'elite', w, d, { e: 5, wobble: 0.02, gateZ: 0.1, bend: d * 0.18, hug: true, side: 1 });
    const { kit: k, frag } = s;
    frag.floor = 'stone';
    arena(s, w, d);
    // 坐像靠北墙正中、面朝庭院
    const nz = -d / 2 + 7;
    place(s, k.colossus([0, nz], 0, 0.62, '坐像'), [0, nz], 8);
    push(s, k.burner([-6, nz + 8]));
    push(s, k.burner([6, nz + 8]));
    s.taken.push({ at: [-6, nz + 8], r: 1.4 }, { at: [6, nz + 8], r: 1.4 });
    // 南墙一排回廊（屋顶悬空，柱间能穿），东西墙各两跨
    for (let x = -w / 2 + 12; x < w / 2 - 12; x += 6.17) { const at: V2 = [r2(x + 3), d / 2 - 2.6]; push(s, k.cloister(at, 180)); s.taken.push({ at, r: 3 }); }
    frag.smokes = [{ at: [-6, nz + 8], y: 2.8 }, { at: [6, nz + 8], y: 2.8 }];
    frag.banners = [[-10, nz + 3], [10, nz + 3]];
    entries(s, ctx, 7);
    cover(s, ctx, { gap: 6.6 });
    return frag;
  },
};

/** 补给站：商队歇脚的小院，商人的货摊、营帐、火盆——没有仗（精英 / 首领战前） */
const supplyYard: RoomModule = {
  id: 'supply-yard', name: '商队歇脚处', kind: 'supply', themes: ['gobi', 'yardang', 'city', 'cliff'],
  build(ctx) {
    // 净路贴着一侧过（两个拐点同侧），另一侧整半边给商队：商店的摊位（运行时摆，Loot.spawnShop——七个摊位排在 camp 背后半径 6.4 m 的弧上，
    // 占 x ±6.8、camp 往墙那边 1.2–7 m）正对着净路，营帐、货堆、火盆摆在弧的两头和背后，不占摊位和顾客站的地方
    const s = shell(ctx, this.id, this.name, 'supply', 36, 30, { gateZ: 0.08, bend: 6, hug: true });
    const { kit: k, frag } = s;
    const side = s.lane[1][1] > 0 ? -1 : 1;
    frag.camp = [0, side * 2];
    frag.campBack = [0, side * 9];
    push(s, k.tent([-12.4, side * 7.4], side * 60));
    push(s, k.goods([11.6, side * 8.4], 20, true));
    push(s, k.goods([12.8, side * 5.4], -30));
    push(s, k.brazier([-8.6, side * 0.6], 2.4));
    push(s, k.urn([-7, side * 11.6]));
    push(s, k.urn([-5.8, side * 12.3]));
    push(s, k.urn([6.4, side * 12]));
    frag.smokes = [{ at: [-8.6, side * 0.6], y: 3 }];
    frag.banners = [[-9.4, side * 11.4], [9.4, side * 11.4]];
    return frag;
  },
};

/** 出口院：传送祭坛立在尽头 */
const exitYard: RoomModule = {
  id: 'exit-yard', name: '出口祭坛', kind: 'exit', themes: ['gobi', 'yardang', 'city', 'cliff'],
  build(ctx) {
    const s = shell(ctx, this.id, this.name, 'exit', 28, 24, { gateZ: 0.05, bend: 0 });
    const { kit: k, frag } = s;
    frag.gateOut = [14, 0];
    frag.exit = [5, 0];
    push(s, k.portal([10.4, 0], -90));
    push(s, k.brazier([3.5, -6], 2.4));
    push(s, k.brazier([3.5, 6], 2.4));
    frag.banners = [[6, -8.6], [6, 8.6]];
    return frag;
  },
};

/** 地窟（挑战房）：金色裂缝后面的一间石室——石柱、龟趺碑、陶罐，正中矮坛上放宝 */
const crypt: RoomModule = {
  id: 'crypt', name: '沙下地窟', kind: 'vault', themes: ['gobi', 'yardang', 'city', 'cliff'],
  build(ctx) {
    const { r } = ctx;
    const s = shell(ctx, this.id, this.name, 'vault', 34, 28, { e: 4, wobble: 0.03, gateZ: 0, bend: 0 });
    const { kit: k, frag } = s;
    frag.floor = 'stone';
    frag.gateIn = [-17, 0];
    frag.gateOut = [-17, 0];
    frag.arena = { at: [2, 0], r: 13 };
    frag.terrain.push({ op: 'disc', at: [9, 0], r: 4.2, h: 0.5, edge: 1.6, mode: 'max', mat: 'stone' });
    frag.vault = { enter: [-9, 0], chest: [9, 0] };
    s.taken.push({ at: [9, 0], r: 5 }, { at: [-11, 0], r: 6 });
    // 两排石柱（全身掩体）+ 墙根的碑和陶罐
    for (const z of [-7.5, 7.5]) for (const x of [-6, 2, 10]) { push(s, k.column([x, z])); s.taken.push({ at: [x, z], r: 1.6 }); }
    push(s, k.stele([13.4, -4.6], 90));
    push(s, k.stele([13.4, 4.6], 90));
    push(s, k.burner([5.4, -3.4]));
    push(s, k.burner([5.4, 3.4]));
    // 小怪的入场点：两排石柱外侧、靠墙的四处（柱子之间的空当，四周 3 m 没东西）。地窟太小，通用的找点办法（离入口 20 m 以上）凑不出三个
    const ins: V2[] = [[6, -10.8], [6, 10.8], [-2, -10.8], [-2, 10.8]];
    ins.forEach((at, i) => { frag.entries.push({ at, mode: 'walk', name: `${frag.name} · 入场点 ${i + 1}` }); s.taken.push({ at, r: 2.6 }); });
    for (let i = 0, tries = 0; i < 5 && tries < 40; tries++) {
      const at: V2 = [r2(rnd(r, -13, 13)), r2((r() < 0.5 ? -1 : 1) * rnd(r, 10.4, 11.6))];
      if (ins.some(e => Math.hypot(e[0] - at[0], e[1] - at[1]) < 3.4)) continue;
      push(s, k.urn(at));
      i++;
    }
    frag.smokes = [{ at: [5.4, -3.4], y: 2.8 }, { at: [5.4, 3.4], y: 2.8 }];
    s.lane = frag.lane = [[-19, 0], [-4, 0], [4, 0], [5, 0]];
    cover(s, ctx, { gap: 7, max: 5, full: 0.3 });
    return frag;
  },
};

/**
 * 天井贡场（挑战房 · 追贡）：金色裂缝后面一口塌出来的露天沙井。正中一座花生形的矮岩台，四周一圈环形跑道——
 * 驮着贡罐的贡鸵绕着岩台一圈一圈跑（enemies/types/TributeOstrich.ts），人得想办法在限时里杀掉它：
 * 站到跑道上堵它（它急刹掉头）、上岩台居高打整圈（台沿四根残柱会断视线）、跟在后面追（它会蹬沙）。
 * 跑道上不摆东西；散落的贡品、陶瓮、火盆都贴着外墙，尽头的墙上是它逃跑要钻的那道金缝
 */
const tributeRun: RoomModule = {
  id: 'tribute-run', name: '天井贡场', kind: 'vault', themes: ['gobi', 'yardang', 'city', 'cliff'],
  build(ctx) {
    const { r } = ctx, W = 44, D = 34;
    const s = shell(ctx, this.id, this.name, 'vault', W, D, { e: 3.4, wobble: 0.03, gateZ: 0, bend: 0 });
    const { kit: k, frag } = s;
    frag.gateIn = [-W / 2, 0];
    frag.gateOut = [-W / 2, 0];
    // 岩台：两个圆台连成一条，1.5 m 高、3 m 宽的缓坡（走得上去）；台顶中间留给宝箱
    for (const x of [-4.6, 4.6]) frag.terrain.push({ op: 'disc', at: [x, 0], r: 4.4, h: 1.5, edge: 3, mode: 'max', mat: 'stone' });
    // 跑道：椭圆，长轴沿进门的方向；离岩台坡脚 3.6 m 以上、离外墙 5.6 m 以上
    const A = 15.6, B = 11.4, N = 14;
    const track: V2[] = [];
    for (let i = 0; i < N; i++) track.push([r2(Math.cos(i / N * TAU) * A), r2(Math.sin(i / N * TAU) * B)]);
    frag.vault = { enter: [-W / 2 + 3.2, 0], chest: [0, 0], open: true, track, runner: [A, 0], escape: [W / 2 - 1.3, 0] };
    frag.arena = { at: [0, 0], r: 16 };
    // 台沿四根残柱（全身高）：站在台上打跑道，鸵鸟每圈有四小段躲在柱子后面
    for (const [x, z] of [[-6.4, -3.4], [-6.4, 3.4], [6.4, -3.4], [6.4, 3.4]] as V2[]) push(s, k.column([x, z], r2(rnd(r, 3.6, 4.8))));
    // 台子朝里的那一头：一对香炉分在中轴两侧，把尽头墙上的金缝框在中间（中轴上不立东西——那道缝是贡鸵的终点，进门就得看得见）
    push(s, k.burner([8.2, -1.9]));
    push(s, k.burner([8.2, 1.9]));
    // 贴外墙的东西：洒了一路的贡品、陶瓮；避开门口和尽头那道缝
    const rim = (deg: number, kx = 1.26, kz = 1.3): V2 | null => {
      const a = deg * DEG, p: V2 = [r2(Math.cos(a) * A * kx), r2(Math.sin(a) * B * kz)];
      return wallDist(p, frag.outline) > 1.4 ? p : wallDist([r2(p[0] * 0.94), r2(p[1] * 0.94)], frag.outline) > 1.4 ? [r2(p[0] * 0.94), r2(p[1] * 0.94)] : null;
    };
    for (const deg of [52, 128, 232, 308]) { const p = rim(deg + rnd(r, -8, 8)); if (p) push(s, r() < 0.5 ? k.goods(p, Math.round(rnd(r, 0, 180)), true) : k.wreck(p, Math.round(-deg + 90), r() < 0.4)); }
    for (const deg of [28, 76, 104, 152, 208, 256, 284, 332]) { const p = rim(deg + rnd(r, -6, 6), 1.3, 1.36); if (p) push(s, k.urn(p)); }
    // 尽头那道缝的两侧各一只火盆；四角幡杆
    const ex = W / 2 - 2.6;
    push(s, k.brazier([ex, -3.8], 2.4));
    push(s, k.brazier([ex, 3.8], 2.4));
    frag.smokes = [{ at: [ex, -3.8], y: 3 }, { at: [ex, 3.8], y: 3 }];
    frag.banners = [[-12.5, -13.6], [12.5, -13.6], [-12.5, 13.6], [12.5, 13.6]];
    s.lane = frag.lane = [[-W / 2 - 2, 0], [-W / 2 + 3.2, 0], [-A + 1, 0], [-A + 2, 0]];
    return frag;
  },
};

/** 折线上横坐标 x 处的纵坐标（净路是自西向东的折线；x 落在两端以外取端点） */
function laneZAt(lane: V2[], x: number): number {
  for (let k = 0; k < lane.length - 1; k++) {
    const a = lane[k], b = lane[k + 1];
    if ((x - a[0]) * (x - b[0]) <= 0 && a[0] !== b[0]) return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]);
  }
  return x < lane[0][0] ? lane[0][1] : lane[lane.length - 1][1];
}

/**
 * 坎儿井：两道两米深的暗渠（坎儿井塌了顶的明渠段）南北向斜穿场地，净路过渠的地方留一道土桥，渠两头各一段土坡下渠；
 * 渠边一溜竖井口（小土堆 + 辘轳亭）。问：下到渠里走（弩箭打不着，但火浣鼠会滚进来、两头一堵就是死胡同），还是在渠沿上跳着走
 */
const karezTrench: RoomModule = {
  id: 'karez-trench', name: '坎儿井', kind: 'combat', themes: ['gobi', 'yardang', 'cliff'],
  build(ctx) {
    const { r } = ctx, w = rnd(r, 48, 54), d = rnd(r, 40, 46);
    const s = shell(ctx, this.id, this.name, 'combat', w, d, { bend: d * 0.18 });
    const { kit: k, frag } = s;
    arena(s, w, d);
    // 渠底宽 4 m（怪体宽 2.1 m，要在渠里走得开），两岸 0.8 m 的陡坎（跳不上来，只能走两头的土坡）
    const DEPTH = -1.9, HALF = 2, BANK = 0.8, z0 = -d * 0.34, z1 = d * 0.34;
    const xs = [r2(-w * rnd(r, 0.16, 0.22)), r2(w * rnd(r, 0.12, 0.2))];
    for (const [ci, cx] of xs.entries()) {
      const tilt = rnd(r, -0.12, 0.12) * d, mid = rnd(r, -1.5, 1.5);
      const A: V2 = [r2(cx - tilt / 2), r2(z0)], M: V2 = [r2(cx + mid), 0], B: V2 = [r2(cx + tilt / 2), r2(z1)];
      frag.terrain.push({ op: 'channel', pts: [A, M, B], half: HALF, h: DEPTH, bank: BANK, mat: 'gravel' });
      // 两头各一段土坡（渠底 → 地面，长 6 m ≈ 18°），坡顶再往外铺 3.4 m 平地（盖住渠头的圆坑），两侧带 1.6 m 的缓边：
      // 坡顶是一块和渠一样宽的平地，体宽 2.1 m 的怪从渠里走得出来
      const toward = (p: V2, q: V2, t: number): V2 => [r2(p[0] + (q[0] - p[0]) * t), r2(p[1] + (q[1] - p[1]) * t)];
      const beyond = (p: V2, q: V2, m: number): V2 => { const l = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1; return [r2(p[0] + (p[0] - q[0]) / l * m), r2(p[1] + (p[1] - q[1]) / l * m)]; };
      frag.terrain.push({ op: 'ramp', pts: [toward(A, M, 0.36), A, beyond(A, M, HALF + BANK + 0.6)], hs: [DEPTH, 0, 0], half: HALF + BANK, edge: 1.6, mode: 'max', mat: 'earth' });
      frag.terrain.push({ op: 'ramp', pts: [toward(B, M, 0.36), B, beyond(B, M, HALF + BANK + 0.6)], hs: [DEPTH, 0, 0], half: HALF + BANK, edge: 1.6, mode: 'max', mat: 'earth' });
      // 土桥：净路过渠的地方填回地面（沿渠宽 12 m：净路斜着过渠也留得够主线宽）
      // 净路在渠这一带的纵坐标 → 渠上同一纵坐标的那一点（渠是 A–M–B 两段折线，按所在那段插值）
      const bz = r2(laneZAt(s.lane, cx));
      const [P, Q] = bz < M[1] ? [A, M] : [M, B];
      const bx = r2(P[0] + (Q[0] - P[0]) * (bz - P[1]) / (Q[1] - P[1]));
      const sl = Math.hypot(Q[0] - P[0], Q[1] - P[1]), ux = (Q[0] - P[0]) / sl, uz = (Q[1] - P[1]) / sl;
      const across: V2 = [uz, -ux];
      frag.terrain.push({ op: 'ramp', pts: [[r2(bx - across[0] * 4.6), r2(bz - across[1] * 4.6)], [r2(bx + across[0] * 4.6), r2(bz + across[1] * 4.6)]], hs: [0, 0], half: 6, edge: 0, mode: 'max', mat: 'earth' });
      // 渠占的地方不撒掩体；渠底留两个入场点（沙魇、跳鼠从渠里钻出来）
      for (let t = 0; t <= 1.0001; t += 0.06) {
        const p: V2 = t < 0.5 ? toward(A, M, t * 2) : toward(M, B, (t - 0.5) * 2);
        s.taken.push({ at: p, r: HALF + BANK + 0.3 });
      }
      // 渠沿的土埂：渠两边交错几段矮墙（半身），站在渠上面打的人有东西挡，渠里的人从埂下面看不见
      for (const [j, t] of [0.08, 0.2, 0.32, 0.68, 0.8, 0.92].entries()) {
        const p0: V2 = t < 0.5 ? toward(A, M, t * 2) : toward(M, B, (t - 0.5) * 2);
        const sd = (j + ci) % 2 ? 1 : -1, p: V2 = [r2(p0[0] + across[0] * sd * (HALF + BANK + 1.1)), r2(p0[1] + across[1] * sd * (HALF + BANK + 1.1))];
        if (lineDist(p, s.lane) < 4 || wallDist(p, frag.outline) < 2) continue;
        push(s, k.lowWall(p, Math.round(Math.atan2(-uz, ux) / DEG)));
        s.taken.push({ at: p, r: 2.2 });
      }
      for (const t of [0.26, 0.74]) {
        const p: V2 = t < 0.5 ? toward(A, M, t * 2) : toward(M, B, (t - 0.5) * 2);
        if (Math.hypot(p[0] - frag.gateIn[0], p[1] - frag.gateIn[1]) < 20 || Math.abs(p[1] - bz) < 8) continue;
        frag.entries.push({ at: p, mode: 'walk', name: `${frag.name} · 渠${ci + 1}` });
      }
      // 竖井口：渠边两三个小土堆，堆上辘轳亭（全身掩体；坎儿井每隔几十步一口竖井）
      for (const t of [0.18, 0.5, 0.82]) {
        if (r() < 0.25) continue;
        const p0: V2 = t < 0.5 ? toward(A, M, t * 2) : toward(M, B, (t - 0.5) * 2);
        const sd = r() < 0.5 ? 1 : -1, p: V2 = [r2(p0[0] + across[0] * sd * (HALF + BANK + 2.2)), r2(p0[1] + across[1] * sd * (HALF + BANK + 2.2))];
        if (lineDist(p, s.lane) < 5 || wallDist(p, frag.outline) < 3) continue;
        frag.terrain.push({ op: 'disc', at: p, r: 2, h: 0.6, edge: 1.2, mode: 'max', mat: 'earth' });
        place(s, k.well(p, 0.9), p, 2.6);
      }
    }
    frag.banners = [[r2(xs[0] - 3), r2(-d * 0.3)]];
    entries(s, ctx, 4);
    drifts(s, ctx, 3);
    cover(s, ctx);
    return frag;
  },
};

/**
 * 沙丘脊：一道四五米高的新月沙丘脊南北向横在场地中间，西坡缓（爬得上去）、东坡是陡的落沙面；净路过脊的地方是一处低鞍口。
 * 两侧坡上半埋着残车、货垛。问：爬上脊顶居高打（站在脊线上对面一排弩箭都看得见你），还是从鞍口钻过去（窄、怪都堵在那儿）
 */
const duneRidge: RoomModule = {
  id: 'dune-ridge', name: '沙丘脊', kind: 'combat', themes: ['gobi', 'yardang', 'cliff'],
  build(ctx) {
    const { r } = ctx, w = rnd(r, 50, 56), d = rnd(r, 40, 46);
    const s = shell(ctx, this.id, this.name, 'combat', w, d, { bend: d * 0.14 });
    const { kit: k, frag } = s;
    frag.floor = 'sand';
    arena(s, w, d);
    const cx = r2(rnd(r, -3, 3)), lz = laneZAt(s.lane, cx), H = r2(rnd(r, 4.4, 5)), SADDLE = 1.1;
    // 脊线：南北向，过净路的地方压成鞍口（两侧 7 m 内由高到低）
    const pts: V2[] = [[r2(cx - 2), r2(-d / 2 - 3)], [r2(cx - 1), r2(lz - 9)], [cx, r2(lz)], [r2(cx - 1), r2(lz + 9)], [r2(cx - 2), r2(d / 2 + 3)]];
    frag.terrain.push({ op: 'ridge', pts, h: [H * 0.9, H, SADDLE, H, H * 0.9], stoss: 10, slip: 4.6, side: 1, taper: 0, mode: 'max', mat: 'sand' });
    s.taken.push({ at: [cx, lz], r: 4.5 });
    // 脊身（西坡到东坡脚）不放入场点、不撒掩体：脊本身就是掩体，入场点落在陡坡上怪走不出来
    const ridgeBand: { at: V2; r: number }[] = [];
    for (let z = -d / 2; z <= d / 2; z += 2.5) if (Math.abs(z - lz) > 5) ridgeBand.push({ at: [r2(cx + 0.5), r2(z)], r: 4.2 });
    s.taken.push(...ridgeBand);
    // 坡上的残骸：西坡（缓坡）半埋的车和货，东坡脚一两件——爬坡的时候有东西挡
    for (let i = 0, tries = 0; i < 5 && tries < 60; tries++) {
      const z = rnd(r, -d * 0.38, d * 0.38);
      if (Math.abs(z - lz) < 8) continue;
      const west = r() < 0.65, x = r2(cx + (west ? -rnd(r, 3, 7) : rnd(r, 5.5, 8)));
      const p: V2 = [x, r2(z)];
      if (s.taken.some(t => Math.hypot(p[0] - t.at[0], p[1] - t.at[1]) < t.r + 3) || wallDist(p, frag.outline) < 3) continue;
      const rot = Math.round(rnd(r, -40, 40));
      place(s, r() < 0.5 ? k.wreck(p, rot, west) : k.goods(p, rot, !west), p, 2.8);
      i++;
    }
    // 脊顶两处骨架 / 柴垛（脊线上唯一能躲一下的东西）
    for (const sz of [-1, 1]) {
      const p: V2 = [r2(cx - 1.2), r2(lz + sz * rnd(r, 12, 15))];
      if (wallDist(p, frag.outline) > 3) place(s, r() < 0.5 ? k.bones(p, Math.round(rnd(r, 0, 180))) : k.brushwood(p), p, 1.8);
    }
    frag.banners = [[r2(cx + 6), r2(lz + (lz > 0 ? -10 : 10))]];
    entries(s, ctx, 5);
    drifts(s, ctx, 4);
    cover(s, ctx, { gap: 7 });
    return frag;
  },
};

export const ROOM_MODULES: RoomModule[] = [startYard, gravelCamp, yardangField, beaconFort, buriedRoofs, ruinStreet, wellPlaza, karezTrench, duneRidge, caravanBasin, stupaPlaza, templeCourt, supplyYard, exitYard, crypt, tributeRun];
export const moduleById = (id: string): RoomModule => {
  const m = ROOM_MODULES.find(x => x.id === id);
  if (!m) throw new Error(`[rooms] 没有模块 ${id}`);
  return m;
};
export type { TerrainOp };
