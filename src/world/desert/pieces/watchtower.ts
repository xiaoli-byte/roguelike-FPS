import * as THREE from 'three';
import type { PieceRequest } from '../redo/compile';
import { buildTerrain, type ResolvedBlock } from '../whitebox/terrain';
import type { WbBlock } from '../whitebox/types';
import { WB_1_4 } from '../whitebox/maps/1-4';
import { Kit, PAL, lin, mix, shade, type RGB } from './timber';
import { buildTimberStair, labGround, labTerrainPatch, railSkipFor, stairFromWhitebox } from './timberStairs';
import { groupByName, mergePlaced, solidBoxes, tube } from './placement';
import type { BuiltPiece, LabPiece, PieceContext, V2, V3 } from './types';

/**
 * 1-4 白模回补的三种素木件（2026-11-28；构图概念图 1-4_spawn 左上 / 左下、1-4_sB 左上）：
 *
 * 望楼（东脊上，在软边界外）：四根方木立柱（碰撞照白模的四根圆柱）+ 两根不挡路的中柱，柱间两道横枋、每格一个剪刀撑，
 *   7 m 高的木平台（8 × 7 m，木板 + 边枋 + 搁栅、四角斜撑托着出挑），台沿一圈素木栏杆（寻杖 + 腰枋 + 栏条）；
 *   北边两个台角各一根幡杆（杆 + 绑在角柱上的麻绳箍；幡和杆头横杆是特效层 fxMaps 画的，杆脚位置和它对上）。
 *   白模的栈梯从台脚西边的地面起步、台面在 7 m 上：台西沿补一跑陡木梯（约 60°，船梯）+ 上下两个小平台把两者接上。
 *
 * 望楼栈梯（装饰，canopy）：白模是 12 块贴坡的踏板（每跑 3 块），这里连成之字形的木栈梯——
 *   每跑沿块心连线一段段铺踏板（踏面高 = 白模踏板顶，跟着坡面变陡），两侧梯梁、两侧素木扶手、梁下短木桩落到坡面，
 *   转折处一块方平台；最下一跑塌断：梯梁折断后头，下半截的梁和踏板散落在沙坡上。
 *
 * 栈道栏杆（之字木栈道头一跑南沿）：0.3 m 方木柱（柱顶劈裂的斜面）+ 木扶手 + 绕柱一圈后垂下的麻绳，高 1.1 m；
 *   碰撞照白模的五根柱子；之字木栈道自己的勾栏在这一段只留碰撞不画（timberStairs.ts 的 skipRail），两道栏杆不叠。
 */

// ───────────── 素木的颜色 ─────────────

const WOOD = {
  /** 风吹日晒的灰褐旧木（概念图 1-4_spawn 近景栏杆量色：受光面约 (120, 85, 60)、背光 (60, 40, 30)；游戏里的风格化光会把它提亮一截） */
  base: [0.36, 0.29, 0.23],
  /** 朝天的面（晒得发白一点） */
  top: [0.5, 0.42, 0.34],
  /** 梁、撑、背阴 */
  dark: [0.27, 0.21, 0.17],
  deep: [0.2, 0.16, 0.13],
  /** 踏板 / 台面 */
  plank: [0.42, 0.35, 0.28],
  rope: [0.52, 0.42, 0.3],
} satisfies Record<string, RGB>;

/** 一段素木栏杆：a → b 是栏杆脚下的线（可以一高一低），柱距 ≤ post，栏条间距 baluster（0 = 不要） */
function plainRail(kit: Kit, a: V3, b: V3, o: { h?: number; post?: number; baluster?: number; ends?: [boolean, boolean]; w?: number } = {}): void {
  const h = o.h ?? 1.05, len = Math.hypot(b[0] - a[0], b[2] - a[2]);
  if (len < 0.1) return;
  const at = (t: number, dy: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + dy, a[2] + (b[2] - a[2]) * t];
  const n = Math.max(1, Math.ceil(len / (o.post ?? 1.8))), w = o.w ?? 0.13;
  for (let i = 0; i <= n; i++) {
    if ((i === 0 && o.ends?.[0] === false) || (i === n && o.ends?.[1] === false)) continue;
    const p = at(i / n, 0);
    kit.box([p[0], p[1] + (h + 0.05) / 2 - 0.05, p[2]], [w, h + 0.05, w], WOOD.base, 'wood', { grain: 1, skipBottom: true, top: WOOD.top });
  }
  kit.beam(at(0, h - 0.03), at(1, h - 0.03), 0.11, 0.07, WOOD.top, 'wood');
  kit.beam(at(0, h * 0.5), at(1, h * 0.5), 0.07, 0.06, WOOD.dark, 'wood');
  if (o.baluster) {
    const m = Math.max(1, Math.round(len / o.baluster));
    for (let i = 1; i < m; i++) {
      if (i % Math.max(1, Math.round(m / n)) === 0) continue;
      const p = at(i / m, 0);
      kit.box([p[0], p[1] + (h - 0.06) / 2, p[2]], [0.05, h - 0.06, 0.05], WOOD.dark, 'paint', { skipBottom: true });
    }
  }
}

/** 一跑开放式木梯（只有踏板没有踢板）：a = 上端、b = 下端（踏面中线，高 = 踏面），宽 W；两侧梯梁、扶手，梁下短木桩落地 */
function openFlight(kit: Kit, a: V3, b: V3, W: number, o: { rails?: boolean; posts?: boolean; railStart?: boolean; maxTread?: number; riseStep?: number } = {}): void {
  const dx = b[0] - a[0], dz = b[2] - a[2], run = Math.hypot(dx, dz), rise = a[1] - b[1];
  if (run < 0.2) return;
  const dir: V2 = [dx / run, dz / run], lat: V2 = [-dir[1], dir[0]];
  const yaw = (Math.atan2(-dir[1], dir[0]) * 180) / Math.PI;
  const n = Math.max(2, Math.round(Math.max(Math.abs(rise) / (o.riseStep ?? 0.22), run / (o.maxTread ?? 0.42))));
  const P = (s: number, l: number, y: number): V3 => [a[0] + dir[0] * s + lat[0] * l, y, a[2] + dir[1] * s + lat[1] * l];
  const line = (s: number): number => a[1] - (s / run) * rise;
  const q = run / n;
  for (let k = 0; k < n; k++) {
    const s = (k + 0.5) * q;
    kit.boxYaw(P(s, 0, line(s) - 0.03), [Math.min(q * 0.82, 0.36), 0.06, W - 0.06], yaw, WOOD.plank, 'wood', { grain: 2, skipBottom: true, top: mix(WOOD.plank, WOOD.top, 0.3) });
  }
  // 梯梁：两侧，上沿比踏面低 0.02
  const depth = 0.26;
  for (const side of [-1, 1]) {
    const l = side * (W / 2 - 0.04);
    kit.beam(P(-0.02, l, line(-0.02) - 0.04 - depth / 2), P(run + 0.02, l, line(run + 0.02) - 0.04 - depth / 2), 0.09, depth, WOOD.dark, 'wood');
  }
  // 短木桩：梁下落到坡面（离地 < 0.12 就不要）
  if (o.posts !== false) {
    const m = Math.max(1, Math.round(run / 2.2));
    for (let i = 0; i <= m; i++) {
      const s = Math.min(run - 0.15, Math.max(0.15, (run * i) / m));
      for (const side of [-1, 1]) {
        const p = P(s, side * (W / 2 - 0.04), 0), top = line(s) - 0.04 - depth, g = kit.ctx.ground(p[0], p[2]);
        if (top - g < 0.12) continue;
        kit.box([p[0], (top + g - 0.25) / 2, p[2]], [0.16, top - g + 0.25, 0.16], WOOD.deep, 'wood', { grain: 1, dust: 1, skipBottom: true });
      }
    }
  }
  if (o.rails !== false) {
    for (const side of [-1, 1]) {
      const l = side * (W / 2 - 0.02);
      plainRail(kit, P(0, l, line(0)), P(run, l, line(run)), { h: 0.95, post: 2.2, ends: [o.railStart !== false, true], w: 0.1 });
    }
  }
}

/** 方平台（踏面高 y、中心 c、边长 size、转角 yaw） */
function landing(kit: Kit, c: V2, y: number, size: [number, number], yaw: number): void {
  kit.boxYaw([c[0], y - 0.05, c[1]], [size[0], 0.1, size[1]], yaw, WOOD.plank, 'wood', { grain: 0, top: mix(WOOD.plank, WOOD.top, 0.3), bottom: WOOD.deep });
  const r = (yaw * Math.PI) / 180, ux = Math.cos(r), uz = -Math.sin(r), vx = Math.sin(r), vz = Math.cos(r);
  for (const [i, k] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const x = c[0] + ux * i * (size[0] / 2 - 0.1) + vx * k * (size[1] / 2 - 0.1), z = c[1] + uz * i * (size[0] / 2 - 0.1) + vz * k * (size[1] / 2 - 0.1);
    const g = kit.ctx.ground(x, z);
    if (y - 0.1 - g > 0.1) kit.box([x, (y - 0.1 + g - 0.25) / 2, z], [0.18, y - 0.1 - g + 0.25, 0.18], WOOD.deep, 'wood', { grain: 1, dust: 1, skipBottom: true });
  }
}

// ───────────── 望楼 ─────────────

export function buildWatchTower(ctx: PieceContext, blocks: ResolvedBlock[], head: StairHead | null = null): BuiltPiece {
  const kit = new Kit(ctx, '望楼');
  const posts = blocks.filter(b => !b.canopy);
  const deckB = blocks.find(b => b.canopy) ?? null;
  const xs = posts.map(p => p.at[0]), zs = posts.map(p => p.at[1]);
  const px0 = Math.min(...xs), px1 = Math.max(...xs), pz0 = Math.min(...zs), pz1 = Math.max(...zs);
  const cx = deckB?.at[0] ?? (px0 + px1) / 2, cz = deckB?.at[1] ?? (pz0 + pz1) / 2;
  const dw = deckB?.size[0] ?? px1 - px0 + 1, dd = deckB?.size[1] ?? pz1 - pz0 + 1;
  const top = deckB?.y0 ?? Math.max(...posts.map(p => p.y1));
  const railTop = (deckB?.y1 ?? top + 1.2) - top - 0.1;
  const x0 = cx - dw / 2, x1 = cx + dw / 2, z0 = cz - dd / 2, z1 = cz + dd / 2;
  const beamH = 0.36, th = 0.14, under = top - th - beamH;
  const g = (x: number, z: number): number => ctx.ground(x, z);

  // ── 立柱：四根角柱（方 0.42）+ 长边两根中柱（方 0.34，不挡路）──
  const pts: [number, number, number][] = [[px0, pz0, 0.5], [px1, pz0, 0.5], [px0, pz1, 0.5], [px1, pz1, 0.5], [(px0 + px1) / 2, pz0, 0.4], [(px0 + px1) / 2, pz1, 0.4]];
  for (const [x, z, w] of pts) {
    const y0 = g(x, z) - 0.4;
    kit.box([x, (y0 + under) / 2, z], [w, under - y0, w], WOOD.base, 'wood', { grain: 1, dust: 1, skipBottom: true });
  }
  // ── 横枋两道 + 每格剪刀撑 ──
  const gMax = Math.max(...pts.map(([x, z]) => g(x, z)));
  const lv = [gMax + 0.6, (gMax + 0.6 + under) / 2, under - 0.1];
  const faces: [V2, V2][] = [[[px0, pz0], [(px0 + px1) / 2, pz0]], [[(px0 + px1) / 2, pz0], [px1, pz0]], [[px0, pz1], [(px0 + px1) / 2, pz1]], [[(px0 + px1) / 2, pz1], [px1, pz1]], [[px0, pz0], [px0, pz1]], [[px1, pz0], [px1, pz1]]];
  for (const [p, q] of faces) {
    for (const y of lv.slice(0, 2)) kit.beam([p[0], y, p[1]], [q[0], y, q[1]], 0.18, 0.24, WOOD.dark, 'wood');
    for (let k = 0; k < 2; k++) {
      const ya = lv[k] + 0.1, yb = lv[k + 1] - 0.1;
      kit.beam([p[0], ya, p[1]], [q[0], yb, q[1]], 0.14, 0.18, WOOD.deep, 'wood');
      kit.beam([p[0], yb, p[1]], [q[0], ya, q[1]], 0.14, 0.18, WOOD.deep, 'wood');
    }
    // 柱脚到地的斜撑（坡低的一侧柱子长出来的那截）
    for (const [s, e] of [[p, q], [q, p]] as [V2, V2][]) {
      const gs = g(s[0], s[1]);
      if (lv[0] - gs < 1.4) continue;
      const m: V2 = [s[0] + (e[0] - s[0]) * 0.35, s[1] + (e[1] - s[1]) * 0.35];
      kit.beam([s[0], gs + 0.25, s[1]], [m[0], lv[0] - 0.05, m[1]], 0.1, 0.14, WOOD.deep, 'wood');
    }
  }
  // ── 台面：两根大梁（柱顶，沿 x）+ 搁栅 + 木板 + 边枋；四角斜撑托住出挑 ──
  for (const z of [pz0, pz1]) kit.beam([x0 + 0.1, under + beamH / 2, z], [x1 - 0.1, under + beamH / 2, z], 0.24, beamH, WOOD.dark, 'wood');
  for (let x = x0 + 0.35; x < x1 - 0.2; x += 1.05) kit.box([x, top - th - 0.09, cz], [0.12, 0.18, dd - 0.2], WOOD.deep, 'wood', { grain: 2 });
  kit.box([cx, top - th / 2, cz], [dw, th, dd], WOOD.plank, 'wood', { grain: 0, top: mix(WOOD.plank, WOOD.top, 0.35), bottom: WOOD.deep });
  // 台沿一圈厚边枋（远看是平台的一道深色厚边，概念图里很显眼）
  for (const z of [z0 + 0.09, z1 - 0.09]) kit.box([cx, top - th - 0.16, z], [dw, 0.32, 0.18], WOOD.dark, 'wood', { grain: 0 });
  for (const x of [x0 + 0.09, x1 - 0.09]) kit.box([x, top - th - 0.16, cz], [0.18, 0.32, dd - 0.36], WOOD.dark, 'wood', { grain: 2 });
  for (const [x, z] of [[px0, pz0], [px1, pz0], [px0, pz1], [px1, pz1]]) {
    const ex = x < cx ? x0 + 0.15 : x1 - 0.15, ez = z < cz ? z0 + 0.15 : z1 - 0.15;
    kit.beam([x, under - 0.9, z], [ex, under, z], 0.1, 0.12, WOOD.dark, 'wood');
    kit.beam([x, under - 0.9, z], [x, under, ez], 0.1, 0.12, WOOD.dark, 'wood');
  }

  // ── 白模栈梯从台脚的地面起步、台面在 7 m 上：台子靠起步点那一侧补一跑陡木梯（船梯）+ 上下两个小平台 ──
  let gap: [number, number] | null = null, gapWest = true;
  if (head) {
    gapWest = head.p[0] < cx;
    const sx = gapWest ? -1 : 1, edge = gapWest ? x0 : x1, fx = edge + sx * 1.0;
    // 往离起步点远的那头爬
    const north = Math.abs(head.landing[1] - z0) > Math.abs(head.landing[1] - z1);
    const sgn = north ? -1 : 1;
    const zLow = head.landing[1] - sgn * 1.15, zTop = north ? z0 + 1.1 : z1 - 1.1;
    if ((zLow - zTop) * -sgn > 1.2) {
      openFlight(kit, [fx, top, zTop], [fx, head.h, zLow], 1.6, { riseStep: 0.27, maxTread: 0.3 });
      const lz = north ? z0 + 0.55 : z1 - 0.55;
      landing(kit, [edge + sx * 0.9, lz], top, [1.8, 1.1], 0);
      plainRail(kit, [edge + sx * 1.75, top, zTop], [edge + sx * 1.75, top, north ? z0 + 0.05 : z1 - 0.05], { h: railTop, post: 1.2 });
      plainRail(kit, [edge + sx * 1.75, top, north ? z0 + 0.05 : z1 - 0.05], [edge, top, north ? z0 + 0.05 : z1 - 0.05], { h: railTop, post: 1.8, ends: [false, true] });
      gap = north ? [z0, zTop] : [zTop, z1];
    }
    landing(kit, head.landing, head.h, [2.3, 2.3], head.yaw);
  }

  // ── 台沿栏杆（留出陡梯上来的口）──
  const rail = (a: V3, b: V3, ends?: [boolean, boolean]): void => plainRail(kit, a, b, { h: railTop, post: 1.75, baluster: 0.6, ends });
  rail([x0 + 0.06, top, z0 + 0.06], [x1 - 0.06, top, z0 + 0.06]);
  rail([x0 + 0.06, top, z1 - 0.06], [x1 - 0.06, top, z1 - 0.06]);
  const sideX = (west: boolean): number => (west ? x0 + 0.06 : x1 - 0.06);
  for (const west of [true, false]) {
    const x = sideX(west);
    if (gap && west === gapWest) {
      const [ga, gb] = gap;
      if (ga - z0 > 0.4) rail([x, top, z0 + 0.06], [x, top, ga], [false, true]);
      if (z1 - gb > 0.4) rail([x, top, gb], [x, top, z1 - 0.06], [true, false]);
    } else rail([x, top, z0 + 0.06], [x, top, z1 - 0.06], [false, false]);
  }

  // ── 幡杆：北边两个台角（特效层的幡挂在这两根杆上：杆脚 = 白模角柱、台面 + 1.2）──
  for (const [x, z] of [[px0, pz0], [px1, pz0]]) {
    kit.column(x, z, top - 1.6, top + railTop + 0.1 + 5.75, 0.11, WOOD.dark, { seg: ctx.low ? 6 : 8, taper: 0.32, dust: 0, mat: 'wood' });
    for (const y of [top - 1.1, top + railTop - 0.15]) ropeRing(kit, x, y, z, 0.13, 2);
  }

  return mergePlaced('望楼', [{ kit }], solidBoxes(blocks, '望楼 立柱'));
}

/** 绕柱几圈的麻绳箍 */
function ropeRing(kit: Kit, x: number, y: number, z: number, r: number, turns: number): void {
  const col = lin(WOOD.rope), n = 6;
  const pts: V3[] = [];
  for (let i = 0; i <= n * turns; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push([x + Math.cos(a) * r, y + (i / n) * 0.055, z + Math.sin(a) * r]);
  }
  tube(kit, pts, 0.03, col, 'paint', 3);
}

// ───────────── 望楼栈梯 ─────────────

interface StairNode { p: V2; h: number }
interface StairRun { blocks: ResolvedBlock[]; dir: V2 }

const blockDir = (b: ResolvedBlock): V2 => {
  const r = ((b.rot ?? 0) * Math.PI) / 180;
  return [Math.cos(r), -Math.sin(r)];
};

/** 白模的踏板 → 一跑一跑（相邻、转角差 < 8° 的算同一跑），方向朝下坡 */
function stairRuns(blocks: ResolvedBlock[]): StairRun[] {
  const steps = blocks.filter(b => b.canopy).sort((a, b) => b.y1 - a.y1);
  const runs: StairRun[] = [];
  for (const b of steps) {
    const last = runs[runs.length - 1];
    if (last && Math.abs(((((b.rot ?? 0) - (last.blocks[0].rot ?? 0)) % 360) + 540) % 360 - 180) < 8) last.blocks.push(b);
    else runs.push({ blocks: [b], dir: blockDir(b) });
  }
  // 方向：跑里从第一块指向下一块；只有一块的跑跟着上一跑的走向
  for (const r of runs) {
    let d = r.dir;
    if (r.blocks.length > 1) {
      const a = r.blocks[0].at, b = r.blocks[1].at;
      if ((b[0] - a[0]) * d[0] + (b[1] - a[1]) * d[1] < 0) d = [-d[0], -d[1]];
    }
    r.dir = d;
  }
  return runs;
}

/** 一跑的上 / 下端（沿块心连线外推半块，高度按相邻块的坡度外推） */
function runEnds(r: StairRun): { s: StairNode; e: StairNode; nodes: StairNode[] } {
  const nodes = r.blocks.map(b => ({ p: b.at, h: b.y1 }));
  const half0 = r.blocks[0].size[0] / 2, halfN = r.blocks[r.blocks.length - 1].size[0] / 2;
  const slope = (i: number, j: number): number => (nodes[i].h - nodes[j].h) / Math.max(0.5, Math.hypot(nodes[j].p[0] - nodes[i].p[0], nodes[j].p[1] - nodes[i].p[1]));
  const s0 = nodes.length > 1 ? slope(0, 1) : 0.3, s1 = nodes.length > 1 ? slope(nodes.length - 2, nodes.length - 1) : 0.3;
  const a = nodes[0], b = nodes[nodes.length - 1];
  return {
    s: { p: [a.p[0] - r.dir[0] * half0, a.p[1] - r.dir[1] * half0], h: a.h + s0 * half0 },
    e: { p: [b.p[0] + r.dir[0] * halfN, b.p[1] + r.dir[1] * halfN], h: b.h - s1 * halfN },
    nodes,
  };
}

/** 白模栈梯的起步（顶上那头）：望楼的陡梯从这里接下来 */
export interface StairHead { p: V2; h: number; landing: V2; yaw: number }

export function stairHeadFrom(stairBlocks: ResolvedBlock[]): StairHead | null {
  const runs = stairRuns(stairBlocks);
  if (!runs.length) return null;
  const { s } = runEnds(runs[0]);
  const d = runs[0].dir;
  return { p: s.p, h: s.h, landing: [s.p[0] - d[0] * 1.15, s.p[1] - d[1] * 1.15], yaw: (Math.atan2(-d[1], d[0]) * 180) / Math.PI };
}

export function buildWatchStair(ctx: PieceContext, blocks: ResolvedBlock[]): BuiltPiece {
  const kit = new Kit(ctx, '望楼栈梯');
  const runs = stairRuns(blocks);
  const W = Math.max(...blocks.map(b => b.size[1])) || 2.2;
  const ends = runs.map(runEnds);
  // 跑与跑之间的转折平台：两跑端点的中点、两端高度的平均
  const turns: StairNode[] = [];
  for (let i = 0; i + 1 < runs.length; i++) {
    const e = ends[i].e, s = ends[i + 1].s;
    turns.push({ p: [(e.p[0] + s.p[0]) / 2, (e.p[1] + s.p[1]) / 2], h: (e.h + s.h) / 2 });
  }
  const lastRun = runs.length - 1;
  runs.forEach((r, i) => {
    const d = r.dir;
    // 这一跑的折线：上端（顶平台边 / 转折平台边）→ 块心 → 下端
    const startNode: StairNode = i === 0 ? ends[0].s : { p: [turns[i - 1].p[0] + d[0] * 1.15, turns[i - 1].p[1] + d[1] * 1.15], h: turns[i - 1].h };
    const endNode: StairNode = i < lastRun ? { p: [turns[i].p[0] - d[0] * 1.15, turns[i].p[1] - d[1] * 1.15], h: turns[i].h } : ends[i].e;
    const line = [startNode, ...ends[i].nodes, endNode];
    let cut: V3 | null = null;
    for (let k = 0; k + 1 < line.length; k++) {
      const a = line[k], b = line[k + 1];
      const A: V3 = [a.p[0], a.h, a.p[1]], B: V3 = [b.p[0], b.h, b.p[1]];
      if (i === lastRun && line.length >= 4 && k >= line.length - 3) {
        // 最下一跑塌断：倒数第二段只剩上半截（梁头折断、几块踏板歪着挂），断口往下整个塌在沙坡上
        if (k === line.length - 3) cut = brokenFlight(kit, A, B, W);
        else collapsed(kit, cut ?? A, B, W);
        continue;
      }
      openFlight(kit, A, B, W, { railStart: k === 0 ? i === 0 : false });
    }
    if (i < lastRun) {
      const t = turns[i], yaw = (Math.atan2(-(d[1] + runs[i + 1].dir[1]), d[0] + runs[i + 1].dir[0]) * 180) / Math.PI;
      landing(kit, t.p, t.h, [2.5, 2.5], yaw);
    }
  });
  // 装饰件，全部悬空（白模 canopy）：不给碰撞
  return mergePlaced('望楼栈梯', [{ kit }], solidBoxes(blocks, '望楼栈梯'));
}

/** 塌断的一段：上半截照常（梁头参差折断），后面几块踏板歪挂着、扶手断掉 */
function brokenFlight(kit: Kit, a: V3, b: V3, W: number): V3 {
  const cut = 0.45;
  const m: V3 = [a[0] + (b[0] - a[0]) * cut, a[1] + (b[1] - a[1]) * cut, a[2] + (b[2] - a[2]) * cut];
  openFlight(kit, a, m, W, { railStart: false });
  const dx = b[0] - a[0], dz = b[2] - a[2], run = Math.hypot(dx, dz);
  const dir: V2 = [dx / run, dz / run], lat: V2 = [-dir[1], dir[0]];
  const slope = (a[1] - b[1]) / run;
  // 两根梁头伸出去一截，长短不齐、往下耷拉
  for (const [side, ext, sag] of [[-1, 0.9, 0.25], [1, 0.45, 0.12]] as [number, number, number][]) {
    const l = side * (W / 2 - 0.04);
    const p0: V3 = [m[0] + lat[0] * l, m[1] - 0.17, m[2] + lat[1] * l];
    const p1: V3 = [p0[0] + dir[0] * ext, p0[1] - slope * ext - sag, p0[2] + dir[1] * ext];
    kit.beam(p0, p1, 0.09, 0.24, WOOD.dark, 'wood');
  }
  // 两块踏板一头还钉在梁上、一头垂下来
  const yaw = (Math.atan2(-dir[1], dir[0]) * 180) / Math.PI;
  for (const [s, drop] of [[0.25, 0.18], [0.6, 0.42]]) {
    const c: V3 = [m[0] + dir[0] * s - lat[0] * 0.35, m[1] - slope * s - drop, m[2] + dir[1] * s - lat[1] * 0.35];
    kit.box(c, [0.3, 0.06, W - 0.4], WOOD.plank, 'wood', { grain: 2 }, tilted(yaw, 0.35, 0.5));
  }
  return m;
}

/** 塌在沙坡上的一段：梁、踏板、扶手散一地 */
function collapsed(kit: Kit, a: V3, b: V3, W: number): void {
  const dx = b[0] - a[0], dz = b[2] - a[2], run = Math.hypot(dx, dz);
  const dir: V2 = [dx / run, dz / run], lat: V2 = [-dir[1], dir[0]];
  const yaw = (Math.atan2(-dir[1], dir[0]) * 180) / Math.PI;
  const at = (s: number, l: number): V3 => {
    const x = a[0] + dir[0] * s + lat[0] * l, z = a[2] + dir[1] * s + lat[1] * l;
    return [x, kit.ctx.ground(x, z), z];
  };
  // 一根断梁斜插在沙里
  const p = at(run * 0.35, -0.6), q = at(run * 0.95, 0.2);
  kit.beam([p[0], p[1] + 0.05, p[2]], [q[0], q[1] + 0.12, q[2]], 0.09, 0.24, WOOD.dark, 'wood');
  // 散落的踏板（半埋）
  const planks: [number, number, number, number][] = [[0.15, 0.4, 25, 0.12], [0.3, -0.5, -40, 0.3], [0.5, 0.8, 70, -0.2], [0.65, -0.2, 10, 0.25], [0.85, 0.5, -65, -0.15]];
  for (const [s, l, turn, roll] of planks) {
    const c = at(run * s, l);
    kit.box([c[0], c[1] + 0.02, c[2]], [0.3, 0.06, W * 0.75], WOOD.plank, 'wood', { grain: 2 }, tilted(yaw + turn, roll, 0.08));
  }
  // 一截扶手
  const r0 = at(run * 0.2, 1.1), r1 = at(run * 0.6, 1.4);
  kit.beam([r0[0], r0[1] + 0.05, r0[2]], [r1[0], r1[1] + 0.05, r1[2]], 0.08, 0.07, WOOD.top, 'wood');
}

/** 绕 y 转 yaw（度）、再绕本地 x 滚 roll、绕本地 z 俯仰 pitch（弧度） */
function tilted(yaw: number, roll: number, pitch: number): THREE.Quaternion {
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(roll, (yaw * Math.PI) / 180, pitch, 'YXZ'));
}

// ───────────── 栈道栏杆 ─────────────

export function buildBoardwalkRail(ctx: PieceContext, blocks: ResolvedBlock[]): BuiltPiece {
  const kit = new Kit(ctx, '栈道栏杆');
  const parts: ResolvedBlock[][] = groupByName(blocks);
  for (const g of parts) {
    const posts = g.filter(b => !b.canopy);
    if (!posts.length) continue;
    // 柱子沿栏杆线排好（按第一根到最后一根的方向）
    const a = posts[0].at, b = posts[posts.length - 1].at;
    const ux = b[0] - a[0], uz = b[1] - a[1];
    posts.sort((p, q) => (p.at[0] - a[0]) * ux + (p.at[1] - a[1]) * uz - ((q.at[0] - a[0]) * ux + (q.at[1] - a[1]) * uz));
    const tops = posts.map(p => p.y1);
    const rope = lin(WOOD.rope);
    posts.forEach((p, i) => {
      const [x, z] = p.at, gy = ctx.ground(x, z) - 0.35, t = tops[i];
      const w = Math.min(0.3, p.size[0] * 2 - 0.02);
      kit.box([x, (gy + t - 0.06) / 2, z], [w, t - 0.06 - gy, w], WOOD.base, 'wood', { grain: 1, dust: 0.6, skipBottom: true });
      // 柱头：一刀劈出的斜面 + 一道裂口
      kit.box([x, t - 0.03, z], [w - 0.03, 0.06, w - 0.03], WOOD.top, 'wood', { grain: 1, skipBottom: true }, tilted(17 * i, 0.12, 0.08));
      kit.box([x + 0.02, t - 0.12, z], [w + 0.006, 0.12, 0.02], WOOD.deep, 'paint', { skipBottom: true });
      // 麻绳：柱上绕两圈
      ropeRing(kit, x, t - 0.42, z, w * 0.72, 2);
    });
    for (let i = 0; i + 1 < posts.length; i++) {
      const p = posts[i], q = posts[i + 1];
      // 木扶手（白模悬空的扶手体块：柱顶下 0.15）
      kit.beam([p.at[0], tops[i] - 0.21, p.at[1]], [q.at[0], tops[i + 1] - 0.21, q.at[1]], 0.15, 0.09, WOOD.top, 'wood');
      // 柱间垂下来的麻绳（悬链）
      const pts: V3[] = [];
      const y0 = tops[i] - 0.4, y1 = tops[i + 1] - 0.4, sag = 0.3;
      for (let k = 0; k <= 10; k++) {
        const t = k / 10;
        pts.push([p.at[0] + (q.at[0] - p.at[0]) * t, y0 + (y1 - y0) * t - sag * 4 * t * (1 - t), p.at[1] + (q.at[1] - p.at[1]) * t]);
      }
      tube(kit, pts, 0.03, rope, 'paint', 4);
    }
  }
  return mergePlaced('栈道栏杆', [{ kit }], solidBoxes(blocks, '栈道栏杆 柱'));
}

// ───────────── 运行时 ─────────────

const blocksOf = (req: PieceRequest): ResolvedBlock[] => {
  if (req.kind !== 'named') throw new Error(`[watchtower] 要的是白模体块件，拿到 ${req.kind}`);
  return req.blocks;
};

/**
 * 望楼要知道白模栈梯从哪起步（两件分开建、各自只拿到自己的体块）：从白模里取离望楼最近的「望楼栈梯」踏板。
 * 踏板体块的顶 / 底都是绝对高度（top / clear），不用重算地形。
 */
function headNear(towerBlocks: ResolvedBlock[], spec: { blocks: WbBlock[] } = WB_1_4): StairHead | null {
  const t = towerBlocks.find(b => b.canopy) ?? towerBlocks[0];
  if (!t) return null;
  const steps = spec.blocks
    .filter(b => (b.needs ?? '').split('：')[0] === '望楼栈梯' && b.top !== undefined && b.clear !== undefined && Math.hypot(b.at[0] - t.at[0], b.at[1] - t.at[1]) < 80)
    .map((b): ResolvedBlock => ({ ...b, y0: b.clear!, y1: b.top! }));
  return steps.length ? stairHeadFrom(steps) : null;
}

export const REDO_BUILDERS: Record<string, (ctx: PieceContext, req: PieceRequest) => BuiltPiece> = {
  望楼: (ctx, req) => buildWatchTower(ctx, blocksOf(req), headNear(blocksOf(req))),
  望楼栈梯: (ctx, req) => buildWatchStair(ctx, blocksOf(req)),
  栈道栏杆: (ctx, req) => buildBoardwalkRail(ctx, blocksOf(req)),
};

// ───────────── 检视页 ─────────────

const need = (b: ResolvedBlock): string => (b.needs ?? '').split('：')[0];
let LAB_BLOCKS: ResolvedBlock[] | null = null;
function labBlocks(name: string): ResolvedBlock[] {
  LAB_BLOCKS ??= buildTerrain(WB_1_4).blocks;
  return LAB_BLOCKS.filter(b => need(b) === name);
}

export const LAB: LabPiece[] = [
  {
    id: 'watchtower',
    title: '望楼 + 望楼栈梯',
    note: '1-4 东脊（软边界外）：木望楼（7 m 台、8 × 7 m、两根幡杆）+ 之字栈梯四跑下到坡脚、最下一跑塌断；检视页垫了白盒地形',
    build(ctx) {
      const c: PieceContext = { ...ctx, ground: labGround(WB_1_4) };
      const tower = buildWatchTower(c, labBlocks('望楼'), stairHeadFrom(labBlocks('望楼栈梯')));
      const stair = buildWatchStair(c, labBlocks('望楼栈梯'));
      tower.object.add(stair.object, labTerrainPatch(WB_1_4, 215, 300, 70, 120));
      const dispose = tower.dispose;
      return { ...tower, dispose() { dispose(); stair.dispose(); } };
    },
    views: [
      { name: 'spawn-far', eye: [95.5, 17.6, 81.5], look: [262, 26, 96], fov: 22 },
      { name: 'sB-far', eye: [128.6, 1.6, 114.9], look: [262, 28, 96], fov: 24 },
      { name: 'tower', eye: [262, 30, 112], look: [278, 35, 92], fov: 55 },
      { name: 'stair', eye: [236, 16, 120], look: [255, 18, 97], fov: 60 },
      { name: 'deck', eye: [281, 39.3, 94], look: [255, 25, 98], fov: 70 },
      { name: 'broken', eye: [226, 6, 112], look: [234, 6, 102], fov: 60 },
    ],
  },
  {
    id: 'boardwalk-rail',
    title: '栈道栏杆',
    note: '1-4 之字木栈道头一跑南沿（出生第一眼左下角）：方木柱 + 木扶手 + 麻绳；之字木栈道的勾栏这段只留碰撞',
    build(ctx) {
      const c: PieceContext = { ...ctx, ground: labGround(WB_1_4) };
      const rail = buildBoardwalkRail(c, labBlocks('栈道栏杆'));
      const walk = buildTimberStair(c, { ...stairFromWhitebox(WB_1_4, '之字木栈道'), skipRail: railSkipFor(WB_1_4, '之字木栈道') ?? undefined });
      rail.object.add(walk.object, labTerrainPatch(WB_1_4, 80, 135, 62, 112));
      const dispose = rail.dispose;
      return { ...rail, colliders: [...rail.colliders, ...walk.colliders], dispose() { dispose(); walk.dispose(); } };
    },
    views: [
      { name: 'spawn', eye: [95.5, 17.6, 81.5], look: [123.29, 16.6, 110.27], fov: 70 },
      { name: 'close', eye: [99, 17.4, 80.2], look: [104, 16.6, 83], fov: 60 },
      { name: 'side', eye: [104, 15, 92], look: [104, 16.5, 82.5], fov: 55 },
    ],
  },
];
