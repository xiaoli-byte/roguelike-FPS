import type { PieceRequest } from '../redo/compile';
import type { ResolvedBlock } from '../whitebox/terrain';
import { Kit, PAL, hash01, lin, loadPropGlb, mix, roof, roofHeightAt, shade, timberMaterial, type RGB } from './timber';
import { ADOBE, adobeMaterial, groupByName, localCtx, mergePlaced, solidBoxes, toLocal, toWorld, type Frame, type Placed } from './placement';
import type { BuiltPiece, LabPiece, PieceContext, V2, V3 } from './types';

/**
 * 白模回补的两种「土坯 + 灰瓦」件（2026-11-28 照玩家视角构图概念图补进白模，这里做成程序化件）：
 *
 * 敌楼（1-3 ×5：北墙马面、东墙马面、东北 / 东南 / 西南角楼顶上）——概念图 1-3_s2 左上、1-3_s3 左侧墙上、1-3_spawn 右侧墙上：
 *   墩台顶上一座小楼：浅黄土坯墙身（下碱略深）+ 朱红壁柱 + 每开间一樘直棂小窗 + 土朱阑额，檐下一排小斗拱，
 *   灰筒瓦歇山顶四面出檐 0.8 m、四角起翘，正脊两头鸱吻、山花土朱。白模：墙身 5.2 × 3.6 到墩台顶 +2.6（实心，碰撞照它），
 *   出檐 6.8 × 5.2（+2.6 → +3.4）、屋脊 4.6 × 1.6 到 +4.2（悬空，只画）。墙身往下多伸 1.4 m 埋进墩台（墩台件顶上有垛口，台面比 13 m 低）。
 *
 * 瓦顶女儿墙（1-2 ×5 个屋面，屋脊之海）——概念图 1-2_s2 近景整条瓦沿：平顶土坯房屋沿一圈 0.6 m 厚的矮墙，
 *   顶上压一排横着的灰筒瓦（朝外斜、带圆瓦当，挑出墙面 0.14 m），瓦下是底瓦、里沿一道抹泥的压顶；外侧墙面一道土朱彩绘带接屋身。
 *   露出屋面 0.4 m、悬空（canopy）不给碰撞——屋顶链要从上面迈过。转角两边都有时做一块斜脊的角瓦；只有一边的那头齐头收。
 *   五个屋面的全部瓦沿合成一个网格。
 */

// ───────────── 敌楼 ─────────────

/** 白模的墙身高（watchHouse：墩台顶 + 2.6） */
const WATCH_WALL = 2.6;

interface WatchDims {
  /** 墙身占地（碰撞） */
  W: number;
  D: number;
  /** 出檐占地 */
  EW: number;
  ED: number;
  /** 檐底 / 屋脊顶（离墩台顶） */
  eave: number;
  top: number;
  /** 正脊长 */
  ridge: number;
}

/** 窗：暗色窗洞 + 土朱窗框 + 两根直棂（a = 窗心，out = 朝外法线方向的单位向量，along = 沿墙方向） */
function smallWindow(kit: Kit, c: V3, along: [number, number], out: [number, number], w: number, h: number): void {
  const yaw = (Math.atan2(-along[1], along[0]) * 180) / Math.PI;
  const P = (t: number, y: number, n: number): V3 => [c[0] + along[0] * t + out[0] * n, c[1] + y, c[2] + along[1] * t + out[1] * n];
  kit.boxYaw(P(0, 0, 0.0), [w, h, 0.06], yaw, PAL.interior, 'paint', { skipBottom: true });
  kit.boxYaw(P(0, h / 2 + 0.05, 0.03), [w + 0.2, 0.1, 0.1], yaw, PAL.lattice, 'paint', { skipBottom: true });
  kit.boxYaw(P(0, -h / 2 - 0.05, 0.03), [w + 0.2, 0.1, 0.12], yaw, PAL.lattice, 'paint');
  for (const t of [-w / 6, w / 6]) kit.boxYaw(P(t, 0, 0.04), [0.05, h, 0.05], yaw, PAL.lattice, 'paint', { skipBottom: true });
}

/** 一朵小斗拱：栌斗 + 沿墙的泥道栱 + 朝外的华栱 + 华栱头的散斗（4 块，远看是一行有节奏的木疙瘩） */
function miniBracket(kit: Kit, x: number, y: number, z: number, out: [number, number], s: number): number {
  const yaw = (Math.atan2(-out[1], out[0]) * 180) / Math.PI;
  const L = (lx: number, ly: number, lz: number): V3 => [x + (lx * out[0] - lz * out[1]) * s, y + ly * s, z + (lx * out[1] + lz * out[0]) * s];
  kit.boxYaw(L(0, 0.15, 0), [0.56 * s, 0.3 * s, 0.56 * s], yaw, PAL.bracketBlock, 'paint', { skipBottom: true });
  kit.boxYaw(L(0, 0.42, 0), [0.22 * s, 0.24 * s, 1.5 * s], yaw, PAL.bracket);
  kit.boxYaw(L(0.4, 0.42, 0), [1.0 * s, 0.24 * s, 0.22 * s], yaw, PAL.bracket);
  kit.boxYaw(L(0.82, 0.62, 0), [0.28 * s, 0.16 * s, 0.28 * s], yaw, PAL.bracketBlock, 'paint', { skipBottom: true });
  return y + 0.7 * s;
}

/** 一座敌楼（本地坐标：原点 = 墙身中心、墩台顶；x 沿 5.2 m 的长边） */
function watchHouseKits(ctx: PieceContext, d: WatchDims): Placed[] {
  const kit = new Kit(ctx, '敌楼'), adobe = new Kit(ctx, '敌楼土坯');
  const hw = d.W / 2, hd = d.D / 2, wallTop = 2.3, sunk = -3.0;
  // ── 墙身：下碱（略宽、略深）+ 墙身（四面比碰撞缩 0.1，壁柱外皮和碰撞齐平）──
  const base = 0.18;
  adobe.box([0, (sunk + base) / 2, 0], [d.W - 0.04, base - sunk, d.D - 0.04], ADOBE.low, 'plaster', { skipBottom: true, top: ADOBE.cap });
  adobe.box([0, (base + wallTop) / 2, 0], [d.W - 0.2, wallTop - base, d.D - 0.2], ADOBE.wall, 'plaster', { skipBottom: true });
  // ── 壁柱（朱红，长边三开间、短边两开间）──
  const xs = [-hw + 0.15, -d.W / 6, d.W / 6, hw - 0.15], zs = [-hd + 0.15, 0, hd - 0.15];
  for (const x of xs) for (const z of [-hd + 0.15, hd - 0.15]) {
    const corner = Math.abs(x) > hw - 0.2;
    kit.box([x, (base + wallTop) / 2, z], corner ? [0.3, wallTop - base, 0.3] : [0.26, wallTop - base, 0.3], mix(PAL.lacquer, PAL.lacquerFade, 0.15), 'paint', { skipBottom: true });
  }
  for (const x of [-hw + 0.15, hw - 0.15]) kit.box([x, (base + wallTop) / 2, 0], [0.3, wallTop - base, 0.26], mix(PAL.lacquer, PAL.lacquerFade, 0.15), 'paint', { skipBottom: true });
  // ── 窗：长边每开间一樘、短边两樘 ──
  const wy = 1.45, ww = 0.62, wh = 0.72;
  for (const sz of [-1, 1] as const) for (let i = 0; i < 3; i++) {
    const x = -d.W / 3 + (i * d.W) / 3;
    smallWindow(kit, [x, wy, sz * (hd - 0.1)], [1, 0], [0, sz], ww, wh);
  }
  for (const sx of [-1, 1] as const) for (const z of zs.slice(0, 1).concat(zs.slice(2))) {
    smallWindow(kit, [sx * (hw - 0.1), wy, z / 2], [0, 1], [sx, 0], ww * 0.85, wh);
  }
  // ── 阑额（土朱）+ 普拍枋（深）──
  for (const sz of [-1, 1]) kit.box([0, wallTop + 0.05, sz * (hd - 0.06)], [d.W + 0.02, 0.3, 0.14], PAL.beamRed, 'paint', { skipBottom: true });
  for (const sx of [-1, 1]) kit.box([sx * (hw - 0.06), wallTop + 0.05, 0], [0.14, 0.3, d.D - 0.1], PAL.beamRed, 'paint', { skipBottom: true });
  kit.box([0, wallTop + 0.25, 0], [d.W + 0.08, 0.1, d.D + 0.08], PAL.beam, 'paint');
  // ── 檐下小斗拱：柱头一朵（四角各出一朵斜的）──
  const by = wallTop + 0.3, bs = 0.36;
  for (const x of xs.slice(1, 3)) for (const sz of [-1, 1] as const) miniBracket(kit, x, by, sz * hd, [0, sz], bs);
  for (const sx of [-1, 1] as const) miniBracket(kit, sx * hw, by, 0, [sx, 0], bs);
  for (const sx of [-1, 1] as const) for (const sz of [-1, 1] as const) miniBracket(kit, sx * hw, by, sz * hd, [sx * Math.SQRT1_2, sz * Math.SQRT1_2], bs);
  // ── 歇山顶：檐底 = 白模出檐体块底，脊饰顶 ≈ 白模屋脊顶 ──
  const thick = 0.15, ridgeH = 0.32;
  roof(kit, {
    x: 0, z: 0, kind: 'xieshan', hx: d.EW / 2, hz: d.ED / 2, eave: d.eave + thick, ridge: d.top - 0.3, gableX: d.ridge / 2 - 0.45,
    // 起翘收着点（概念图 1-3_s2 / s3 的敌楼顶是紧凑的小歇山，角只微微翘起）
    lift: 0.26, flare: 0.14, liftR: 1.3, curve: 0.45, thick, ridgeH, ridgeW: 0.26, chiwei: 0.56, orn: 0.72,
    rafterOut: Math.min((d.EW - d.W) / 2, (d.ED - d.D) / 2), rafterStep: 0.6, res: ctx.low ? 1.2 : 0.75,
  });
  // 老角梁：四个翼角下各一根（屋面前后坡和山面坡在戗脊下的接缝从下面看会透一线天，角梁正好压住）
  {
    const hx = d.EW / 2, hz = d.ED / 2, dk = hx - (d.ridge / 2 - 0.45) - 0.45;
    const y0 = d.eave + thick + 0.26 - thick - 0.22, y1 = roofHeightAt({ eave: d.eave + thick, ridge: d.top - 0.3, hz, curve: 0.45 }, dk) - thick - 0.22;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      kit.beam([sx * (hx + 0.12), y0, sz * (hz + 0.12)], [sx * (hx - dk), y1, sz * (hz - dk)], 0.16, 0.16, PAL.rafter);
    }
  }
  // 山花板（plaster 桶）和漆木同一种无贴图材质：并进一个网格，少一次绘制
  return [{ kit, swap: { plaster: timberMaterial('paint', ctx.environment) } }, { kit: adobe, swap: { plaster: adobeMaterial(ctx.environment) } }];
}

/** 白模里一处敌楼的三块体块 → 尺寸 + 本地坐标系 */
function watchFromBlocks(parts: ResolvedBlock[]): { frame: Frame; dims: WatchDims } {
  const solid = parts.find(b => !b.canopy) ?? parts[0];
  const roofs = parts.filter(b => b.canopy).sort((a, b) => b.size[0] * b.size[1] - a.size[0] * a.size[1]);
  const eave = roofs[0], ridge = roofs[1];
  const base = solid.y1 - WATCH_WALL;
  return {
    frame: { at: solid.at, rot: solid.rot ?? 0, y: base },
    dims: {
      W: solid.size[0], D: solid.size[1], EW: eave?.size[0] ?? solid.size[0] + 1.6, ED: eave?.size[1] ?? solid.size[1] + 1.6,
      eave: (eave?.y0 ?? solid.y1) - base, top: (ridge?.y1 ?? eave?.y1 ?? solid.y1 + 1.6) - base, ridge: ridge?.size[0] ?? solid.size[0] - 0.6,
    },
  };
}

export function buildWatchHouses(ctx: PieceContext, blocks: ResolvedBlock[]): BuiltPiece {
  const parts: Placed[] = [];
  for (const g of groupByName(blocks)) {
    const { frame, dims } = watchFromBlocks(g);
    for (const p of watchHouseKits(localCtx(ctx, frame), dims)) parts.push({ ...p, frame });
  }
  return mergePlaced('敌楼', parts, solidBoxes(blocks, '敌楼 墙身'));
}

// ───────────── 瓦顶女儿墙 ─────────────

type Side = 'n' | 's' | 'w' | 'e';

interface RimGroup {
  frame: Frame;
  /** 屋面（女儿墙外皮）的长宽：本地 x / z */
  W: number;
  D: number;
  /** 墙厚 / 露出屋面的高度 */
  t: number;
  h: number;
  sides: Set<Side>;
}

/** 白模里一圈女儿墙（同名的 1–4 条）→ 屋面外框 + 哪几边 */
function rimFromBlocks(parts: ResolvedBlock[]): RimGroup {
  const rot = parts[0].rot ?? 0, origin = parts[0].at;
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  const local = parts.map(p => {
    const c = toLocal({ at: origin, rot }, p.at[0], p.at[1]);
    x0 = Math.min(x0, c[0] - p.size[0] / 2); x1 = Math.max(x1, c[0] + p.size[0] / 2);
    z0 = Math.min(z0, c[1] - p.size[1] / 2); z1 = Math.max(z1, c[1] + p.size[1] / 2);
    return { c, s: p.size };
  });
  const mid: V2 = [(x0 + x1) / 2, (z0 + z1) / 2];
  const sides = new Set<Side>();
  let t = Infinity;
  for (const { c, s } of local) {
    t = Math.min(t, s[0], s[1]);
    if (s[0] >= s[1]) sides.add(c[1] < mid[1] ? 'n' : 's');
    else sides.add(c[0] < mid[0] ? 'w' : 'e');
  }
  const y = parts[0].y0;
  return { frame: { at: toWorld({ at: origin, rot }, mid[0], mid[1]), rot, y }, W: x1 - x0, D: z1 - z0, t, h: parts[0].y1 - y, sides };
}

/** 女儿墙的筒瓦偏暖灰（概念图 1-2_s2 量色：筒瓦 (105, 82, 72)、瓦当 (75, 56, 47)、底瓦 (87, 71, 68)） */
const RIM_TILE: RGB = [0.45, 0.4, 0.37];
const TILE = { tube: lin(RIM_TILE), tubeDark: lin(shade(RIM_TILE, 0.62)), capRim: lin(shade(RIM_TILE, 0.66)), capCore: lin(shade(RIM_TILE, 0.76)) };

/** 屋面泥皮 / 女儿墙里沿压顶：红褐的抹泥（概念图 1-2_s2 屋面的颜色） */
const ROOF_MUD: RGB = [0.62, 0.45, 0.32];

/** 半圆筒瓦（上半圈，a → b 顺坡往外）+ b 端的圆瓦当 */
function tubeTile(kit: Kit, a: V3, b: V3, r: number, rc: number, seg: number): void {
  const bk = kit.bucket('paint');
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len = Math.hypot(dx, dy, dz);
  const tx = dx / len, ty = dy / len, tz = dz / len;
  // 横向（水平、垂直于轴）和「上」（垂直于轴）
  let sx = -tz, sz = tx;
  const sl = Math.hypot(sx, sz) || 1;
  sx /= sl; sz /= sl;
  let ux = ty * sz, uy = tz * sx - tx * sz, uz = -ty * sx;
  if (uy < 0) { ux = -ux; uy = -uy; uz = -uz; }
  const rows: number[][] = [];
  for (const [p, k] of [[a, 0.9], [b, 1]] as [V3, number][]) {
    const row: number[] = [];
    for (let j = 0; j <= seg; j++) {
      const ang = (j / seg) * Math.PI, c = Math.cos(ang), s = Math.sin(ang);
      const nx = sx * c + ux * s, ny = uy * s, nz = sz * c + uz * s;
      // 贴着底瓦的两侧压暗（瓦缝里的影），上端插进压顶的一头也暗一点
      const side = Math.abs(c) > 0.8 ? 0.72 : 1, col = k < 1 ? TILE.tubeDark : TILE.tube;
      row.push(bk.vert(p[0] + nx * r, p[1] + ny * r, p[2] + nz * r, nx, ny, nz, [col[0] * side, col[1] * side, col[2] * side], 0, 0));
    }
    rows.push(row);
  }
  for (let j = 0; j < seg; j++) bk.quad(rows[0][j], rows[0][j + 1], rows[1][j + 1], rows[1][j]);
  // 瓦当：轴向朝外的一张圆片（略大于筒），中心暗、边一圈亮
  const n = 10, cx = b[0] + tx * 0.012, cy = b[1] + ty * 0.012, cz = b[2] + tz * 0.012;
  const center = bk.vert(cx, cy, cz, tx, ty, tz, TILE.capCore, 0, 0);
  const ring: number[] = [];
  for (let j = 0; j <= n; j++) {
    const ang = (j / n) * Math.PI * 2, c = Math.cos(ang), s = Math.sin(ang);
    ring.push(bk.vert(cx + (sx * c + ux * s) * rc, cy + uy * s * rc, cz + (sz * c + uz * s) * rc, tx, ty, tz, TILE.capRim, 0, 0));
  }
  for (let j = 0; j < n; j++) bk.tri(center, ring[j], ring[j + 1]);
}

/** 一圈女儿墙（本地坐标：原点 = 屋面中心、屋面高度） */
function rimKits(ctx: PieceContext, g: RimGroup): Placed[] {
  const kit = new Kit(ctx, '瓦顶女儿墙'), adobe = new Kit(ctx, '女儿墙土坯');
  const { W, D, t, h } = g;
  const seg = ctx.low ? 3 : 4, pitch = 0.31, r = 0.078, rc = 0.095, over = 0.2;
  // 本地剖面（w = 离外皮朝外的距离，负 = 往里；y = 离屋面）
  const yIn = h - 0.05, yOut = h - 0.24;
  const frames: Record<Side, { o: V2; u: V2; n: V2; L: number; adj: [Side, Side] }> = {
    n: { o: [0, -D / 2], u: [1, 0], n: [0, -1], L: W, adj: ['w', 'e'] },
    s: { o: [0, D / 2], u: [1, 0], n: [0, 1], L: W, adj: ['w', 'e'] },
    w: { o: [-W / 2, 0], u: [0, 1], n: [-1, 0], L: D, adj: ['n', 's'] },
    e: { o: [W / 2, 0], u: [0, 1], n: [1, 0], L: D, adj: ['n', 's'] },
  };
  for (const side of g.sides) {
    const f = frames[side];
    const P = (u: number, w: number, y: number): V3 => [f.o[0] + f.u[0] * u + f.n[0] * w, y, f.o[1] + f.u[1] * u + f.n[1] * w];
    const shared: [boolean, boolean] = [g.sides.has(f.adj[0]), g.sides.has(f.adj[1])];
    const yaw = (Math.atan2(-f.u[1], f.u[0]) * 180) / Math.PI;
    // 墙芯：南北两边通长，东西两边在有南北边的那头让开一个墙厚
    const along = side === 'n' || side === 's';
    const c0 = -f.L / 2 + (!along && shared[0] ? t : 0), c1 = f.L / 2 - (!along && shared[1] ? t : 0);
    const core = P((c0 + c1) / 2, -t / 2, (yOut - 0.02 - 0.15) / 2);
    adobe.boxYaw(core, [c1 - c0, yOut - 0.02 + 0.15, t], yaw, ADOBE.wall, 'plaster', { skipBottom: true, top: ADOBE.cap });
    // 外皮一道土朱彩绘带（瓦下），中间一行青绿 / 金的点（远看是一条有节奏的彩带）
    kit.boxYaw(P(0, 0.008, yOut - 0.1), [f.L, 0.13, 0.016], yaw, shade(PAL.beamRed, 0.92), 'paint', { skipBottom: true });
    for (let u = -f.L / 2 + 0.4; u < f.L / 2 - 0.2; u += 0.8) kit.boxYaw(P(u, 0.018, yOut - 0.1), [0.34, 0.05, 0.008], yaw, Math.round(u / 0.8) % 2 ? PAL.teal : PAL.gold, 'paint');
    // 瓦：两头有转角的让给角瓦
    const a0 = -f.L / 2 + (shared[0] ? t : 0), a1 = f.L / 2 - (shared[1] ? t : 0);
    if (a1 - a0 < 0.2) continue;
    // 底瓦：一整条斜板（里高外低、挑出墙面）
    kit.beam(P((a0 + a1) / 2, -t + 0.12, yIn - 0.06), P((a0 + a1) / 2, over, yOut - 0.04), a1 - a0, 0.05, shade(RIM_TILE, 0.72), 'paint');
    // 筒瓦一排 + 瓦当
    const n = Math.max(1, Math.floor((a1 - a0) / pitch));
    const step = (a1 - a0) / n;
    for (let i = 0; i < n; i++) {
      const u = a0 + (i + 0.5) * step;
      tubeTile(kit, P(u, -t + 0.2, yIn), P(u, over, yOut), r, rc, seg);
    }
    // 里沿压顶（抹泥，圆脊）
    kit.beam(P(a0, -t + 0.17, yIn + 0.02), P(a1, -t + 0.17, yIn + 0.02), 0.34, 0.14, ROOF_MUD, 'paint');
  }
  // ── 屋面泥皮：白模的屋面高度（玩家站的就是这层；屋子本身埋在沙里，概念图里是一整片抹平的红褐泥顶）──
  {
    const xa = -W / 2 + (g.sides.has('w') ? t : 0), xb = W / 2 - (g.sides.has('e') ? t : 0);
    const za = -D / 2 + (g.sides.has('n') ? t : 0), zb = D / 2 - (g.sides.has('s') ? t : 0);
    const bk = kit.bucket('paint'), nx = 6, nz = 6, rows: number[][] = [];
    for (let j = 0; j <= nz; j++) {
      const row: number[] = [];
      for (let i = 0; i <= nx; i++) {
        const x = xa + ((xb - xa) * i) / nx, z = za + ((zb - za) * j) / nz;
        // 泥皮的明暗：低频起伏 + 贴着女儿墙一圈略暗（墙根积的土）
        const edge = Math.min(i, nx - i, j, nz - j) === 0 ? 0.88 : 1;
        const k = (0.94 + 0.08 * Math.sin(x * 1.3 + z * 0.7) * Math.cos(z * 1.1 - x * 0.4)) * edge;
        row.push(bk.vert(x, -0.015, z, 0, 1, 0, lin(ROOF_MUD, k), 0, 0));
      }
      rows.push(row);
    }
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) bk.quad(rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]);
    // 干裂的泥皮：几道折线裂缝（按屋面位置定种子，每个屋面不一样）
    const seed = Math.round(g.frame.at[0] * 13 + g.frame.at[1] * 7);
    const crack = shade(ROOF_MUD, 0.62);
    for (let c = 0; c < 7; c++) {
      let x = xa + (xb - xa) * (0.1 + 0.8 * hash01(seed + c * 31)), z = za + (zb - za) * (0.1 + 0.8 * hash01(seed + c * 57));
      let ang = hash01(seed + c * 89) * Math.PI * 2;
      for (let k = 0; k < 4; k++) {
        const len = 0.35 + 0.5 * hash01(seed + c * 13 + k * 7);
        ang += (hash01(seed + c * 17 + k * 11) - 0.5) * 1.4;
        const x2 = Math.min(xb - 0.05, Math.max(xa + 0.05, x + Math.cos(ang) * len)), z2 = Math.min(zb - 0.05, Math.max(za + 0.05, z + Math.sin(ang) * len));
        const dx = x2 - x, dz = z2 - z, l = Math.hypot(dx, dz) || 1, w = 0.016 * (1 - k * 0.2), nx2 = (-dz / l) * w, nz2 = (dx / l) * w;
        kit.quad('paint', [[x + nx2, -0.007, z + nz2], [x2 + nx2, -0.007, z2 + nz2], [x2 - nx2, -0.007, z2 - nz2], [x - nx2, -0.007, z - nz2]], crack, [0, 1, 0]);
        x = x2; z = z2;
      }
    }
  }
  // ── 转角：两边都有时一块斜脊角瓦（两片三角底瓦 + 一根斜筒瓦 + 角上瓦当）──
  for (const [a, b] of [['n', 'w'], ['n', 'e'], ['s', 'w'], ['s', 'e']] as [Side, Side][]) {
    if (!g.sides.has(a) || !g.sides.has(b)) continue;
    const sx = b === 'w' ? -1 : 1, sz = a === 'n' ? -1 : 1;
    const ox = sx * (W / 2 + over), oz = sz * (D / 2 + over), ix = sx * (W / 2 - t), iz = sz * (D / 2 - t);
    const I: V3 = [ix, yIn - 0.04, iz], O: V3 = [ox, yOut - 0.04, oz];
    const A: V3 = [ix, yOut - 0.04, oz], B: V3 = [ox, yOut - 0.04, iz];
    kit.quad('paint', [I, A, O], shade(RIM_TILE, 0.72), [0, 1, 0]);
    kit.quad('paint', [I, O, B], shade(RIM_TILE, 0.72), [0, 1, 0]);
    tubeTile(kit, [ix + sx * 0.14, yIn + 0.01, iz + sz * 0.14], [ox, yOut + 0.02, oz], r * 0.9, rc, seg);
  }
  return [{ kit }, { kit: adobe, swap: { plaster: adobeMaterial(ctx.environment) } }];
}

export function buildRoofRims(ctx: PieceContext, blocks: ResolvedBlock[]): BuiltPiece {
  const parts: Placed[] = [];
  for (const g of groupByName(blocks)) {
    const rim = rimFromBlocks(g);
    for (const p of rimKits(localCtx(ctx, rim.frame), rim)) parts.push({ ...p, frame: rim.frame });
  }
  // 悬空（canopy）只画不挡：屋顶链从上面迈过
  return mergePlaced('瓦顶女儿墙', parts, solidBoxes(blocks, '瓦顶女儿墙'));
}

// ───────────── 运行时 ─────────────

const blocksOf = (req: PieceRequest): ResolvedBlock[] => {
  if (req.kind !== 'named') throw new Error(`[adobeRoofs] 要的是白模体块件，拿到 ${req.kind}`);
  return req.blocks;
};

export const REDO_BUILDERS: Record<string, (ctx: PieceContext, req: PieceRequest) => BuiltPiece> = {
  敌楼: (ctx, req) => buildWatchHouses(ctx, blocksOf(req)),
  瓦顶女儿墙: (ctx, req) => buildRoofRims(ctx, blocksOf(req)),
};

// ───────────── 检视页 ─────────────

/** 检视页：照 1-3 watchHouse 摆一处（墩台顶 13 m） */
export function labWatchBlocks(at: V2 = [0, 0], rot = 0, base = 13): ResolvedBlock[] {
  const b = (size: V2, y0: number, y1: number, canopy: boolean): ResolvedBlock => ({ name: '敌楼1', needs: '敌楼', kind: 'box', at, size, rot, mat: canopy ? 'roof' : 'earth', canopy: canopy || undefined, top: y1, y0, y1, ...(canopy ? { clear: y0 } : {}) });
  return [b([5.2, 3.6], -0.6, base + 2.6, false), b([6.8, 5.2], base + 2.6, base + 3.4, true), b([4.6, 1.6], base + 3.4, base + 4.2, true)];
}

/** 检视页：照 1-2 roofRim 摆一圈（屋面 6.41 × 6.97、转 10.6°） */
export function labRimBlocks(at: V2, top: number, sides: string, name: string, rot = 10.6): ResolvedBlock[] {
  const W = 6.41, D = 6.97, t = 0.6, out: ResolvedBlock[] = [];
  const strip = (dx: number, dz: number, size: V2): ResolvedBlock => ({ name, needs: '瓦顶女儿墙', kind: 'box', at: toWorld({ at, rot }, dx, dz), size, rot, mat: 'roof', canopy: true, top: top + 0.4, clear: top, y0: top, y1: top + 0.4 });
  if (sides.includes('n')) out.push(strip(0, -(D - t) / 2, [W, t]));
  if (sides.includes('s')) out.push(strip(0, (D - t) / 2, [W, t]));
  if (sides.includes('w')) out.push(strip(-(W - t) / 2, 0, [t, D]));
  if (sides.includes('e')) out.push(strip((W - t) / 2, 0, [t, D]));
  return out;
}

const RIM_LAB: [V2, number, string][] = [[[0, 0], 0.6, 'swe'], [[10.03, -1.88], 0.6, 'swe'], [[20.05, -3.75], 0.7, 'nswe']];

export const LAB: LabPiece[] = [
  {
    id: 'watch-house',
    title: '敌楼',
    note: '1-3 城墙马面 / 角楼顶上的歇山灰瓦小楼（×5）：墙身 5.2 × 3.6 到墩台顶 +2.6 实心，出檐 6.8 × 5.2；检视页垫了墩台件（10.76 × 13 × 7.7）',
    async build(ctx) {
      const built = buildWatchHouses(ctx, labWatchBlocks());
      try {
        const bastion = await loadPropGlb('SM_Tripo_DesertAdobeBastion', ctx);
        built.object.add(bastion);
      } catch (err) {
        console.warn('[adobeRoofs] 墩台参照没加载上', err);
      }
      return built;
    },
    views: [
      { name: 'street', eye: [14, 1.6, 26], look: [0, 14.5, 0], fov: 55 },
      { name: 'wall-top', eye: [7.5, 14.6, 7.5], look: [0, 15, 0], fov: 70 },
      { name: 'eaves', eye: [3.4, 14.4, 3.2], look: [0, 16.4, 0], fov: 70 },
      { name: 'far', eye: [40, 8, 70], look: [0, 13, 0], fov: 30 },
      { name: 'bastion-top', eye: [2, 24, 9], look: [0, 12.5, 0], fov: 60 },
    ],
  },
  {
    id: 'roof-rim',
    title: '瓦顶女儿墙',
    note: '1-2 屋脊之海平顶屋屋沿（×5 个屋面）：露出屋面 0.4 m、厚 0.6 m，灰筒瓦横压、带瓦当，悬空只画；检视页垫了平顶屋件 ×1.8',
    async build(ctx) {
      const blocks = RIM_LAB.flatMap(([at, top, sides], i) => labRimBlocks(at, top, sides, `女儿墙${i}`));
      const built = buildRoofRims(ctx, blocks);
      try {
        const src = await loadPropGlb('SM_Tripo_DesertBuriedRoofFlat', ctx);
        for (const [at, top] of RIM_LAB) {
          const r = src.clone();
          r.scale.setScalar(1.8);
          r.rotation.y = (10.6 * Math.PI) / 180;
          r.position.set(at[0], top - 3.6 * 1.8, at[1]);
          built.object.add(r);
        }
      } catch (err) {
        console.warn('[adobeRoofs] 平顶屋参照没加载上', err);
      }
      return built;
    },
    views: [
      { name: 'concept-s2', eye: [-2.5, 2.0, 7.5], look: [6, 0.2, -2], fov: 60 },
      { name: 'close', eye: [1.5, 1.2, 5.2], look: [0, 0.6, 3.3], fov: 55 },
      { name: 'on-roof', eye: [0, 2.2, 0], look: [10, 0.6, -2], fov: 70 },
      { name: 'corner', eye: [-5.5, 1.4, 6.5], look: [-3.2, 0.6, 3.5], fov: 50 },
      { name: 'far', eye: [-8, 6, 22], look: [10, 0, -2], fov: 50 },
    ],
  },
];
