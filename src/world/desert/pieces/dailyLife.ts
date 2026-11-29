import * as THREE from 'three';
import type { PieceRequest } from '../redo/compile';
import type { ResolvedBlock } from '../whitebox/terrain';
import { Kit, PAL, lin, shade, type RGB } from './timber';
import { toWorld, tube } from './placement';
import type { BuiltPiece, LabPiece, PieceContext, V3 } from './types';

/**
 * 日常小件（2026-11-29，地编验收清单第 9 条「生活痕迹」）：第一章原有的痕迹件只有行商、戍边、礼佛三类（残车、货堆、拒马、香炉……），
 * 居家和市井的一件没有。这里补六种，都是程序化的粗木 / 石 / 布小件（和栈梯、望楼同一套 Kit 和材质）：
 *   晾布绳：两根叉杆拉一道下垂的麻绳，晾着几块褪色的布（布走 Kit 的 cloth 桶，随风摆）
 *   梯子：两根杆 + 横档，斜靠在墙 / 屋檐上（墙在本地 −z 一侧）
 *   石磨：土坯墩 + 上下两扇磨盘 + 推杆，旁边一只筐
 *   灯笼：一根木杆挑出横臂，吊一只纸灯笼
 *   桌凳：一张矮桌、两条长凳（一条被拉开），桌上茶壶和碗——茶摊
 *   苇席：铺在地上的席子，晒着枣和一簸箕粮，旁边一卷卷起的席
 *
 * 白盒里一个体块 = 一件：at / rot 定位置和朝向，size[0] 是晾布绳的长度、苇席的长宽，h 是梯子 / 灯杆的高度。
 * 落脚高度 = 脚下地面；悬空体块（canopy）且 clear 明显高过地面时落在 clear 上（摆在屋顶上用）。
 * 碰撞只给石磨和桌子（半身以下，能跳过去）；杆、绳、布、席都不挡人。
 * 配色守第 10 条：布、木、石都在辅色档以内，不用点缀色（只有灯笼穗子一点朱红）。
 */

const DEG = Math.PI / 180;
const UP = new THREE.Vector3(0, 1, 0);

interface Spot {
  b: ResolvedBlock;
  /** 落脚的绝对高度 */
  y: number;
  rot: number;
  /** 本地（x 沿体块长向、z 朝体块本地 +z、dy 离落脚面）→ 世界 */
  P(lx: number, dy: number, lz: number): V3;
  /** 本地朝向（度，本地 +x 起逆时针）→ Kit.banner 的 facing */
  facing(localDeg: number): number;
}

function spot(ctx: PieceContext, b: ResolvedBlock): Spot {
  const f = { at: b.at, rot: b.rot ?? 0 };
  // 落脚面取占地里最高的地面：坡上的席子、桌子不会有一头埋进沙里（游戏里复核：1-A 沙洲坡上的席整张被沙盖住）
  const hx = b.kind === 'cyl' ? b.size[0] : b.size[0] / 2, hz = b.kind === 'cyl' ? b.size[0] : b.size[1] / 2;
  let g = ctx.ground(b.at[0], b.at[1]);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const [x, z] = toWorld(f, sx * hx, sz * hz); g = Math.max(g, ctx.ground(x, z)); }
  const y = b.canopy && b.clear !== undefined && b.clear > g + 0.3 ? b.clear : g;
  return {
    b, y, rot: f.rot,
    P: (lx, dy, lz) => { const [x, z] = toWorld(f, lx, lz); return [x, y + dy, z]; },
    facing: localDeg => f.rot + localDeg,
  };
}

/** 褪色的布：靛蓝、土黄、本白、茜红（都收过饱和度） */
const CLOTHS: RGB[] = [[0.27, 0.32, 0.4], [0.6, 0.47, 0.3], [0.76, 0.7, 0.58], [0.5, 0.29, 0.23], [0.42, 0.44, 0.36]];
const ROPE: RGB = [0.5, 0.42, 0.3];
// 游戏里复核：0.7 的浅草色在日光下的沙地上亮成一块白，压到和枯草、夯土一档
const STRAW: RGB = [0.56, 0.47, 0.31];
const BASKET: RGB = [0.58, 0.46, 0.3];
const GLAZE: RGB = [0.3, 0.22, 0.17];

function dryingLine(kit: Kit, s: Spot, k: number): void {
  const L = Math.max(2.4, s.b.size[0]), H = 2.3, sag = 0.2;
  for (const sd of [-1, 1]) {
    const x = (sd * L) / 2;
    // 叉杆（略往外倒）+ 斜撑 + 杆顶的叉
    kit.beam(s.P(x, -0.1, 0), s.P(x + sd * 0.1, H + 0.12, 0), 0.09, 0.09, PAL.weathered, 'wood', { dust: 0.7 });
    kit.beam(s.P(x - sd * 0.55, -0.05, 0.32), s.P(x + sd * 0.05, 1.45, 0.02), 0.07, 0.07, PAL.timberDark, 'wood', { dust: 0.7 });
    kit.beam(s.P(x + sd * 0.1, H + 0.05, 0), s.P(x + sd * 0.2, H + 0.32, 0.1), 0.06, 0.06, PAL.weathered, 'wood');
    kit.beam(s.P(x + sd * 0.1, H + 0.05, 0), s.P(x + sd * 0.04, H + 0.32, -0.1), 0.06, 0.06, PAL.weathered, 'wood');
  }
  const ropeY = (lx: number): number => H + 0.08 - sag * (1 - (2 * lx / L) ** 2);
  const pts: V3[] = [];
  for (let i = 0; i <= 10; i++) { const lx = -L / 2 - 0.08 + ((L + 0.16) * i) / 10; pts.push(s.P(lx, ropeY(lx), 0)); }
  tube(kit, pts, 0.022, lin(ROPE), 'paint', 4);
  // 布：沿绳排开，宽窄长短不一，留一个空档
  const n = Math.max(2, Math.floor((L - 0.7) / 1.05));
  for (let i = 0; i < n; i++) {
    if (n > 3 && i === (k + 1) % n) continue;
    const lx = -L / 2 + 0.6 + ((L - 1.2) * (i + 0.5)) / n;
    const w = 0.72 + 0.2 * ((i * 7 + k * 3) % 3) / 2, len = 0.95 + 0.38 * ((i * 5 + k) % 4) / 3;
    const col = CLOTHS[(i * 2 + k) % CLOTHS.length];
    kit.banner(s.P(lx, ropeY(lx) - 0.03, 0), w, len, s.facing(90), { col, trim: shade(col, 0.88), phase: i * 1.7 + k, amp: 0.1, tail: false });
  }
}

function ladder(kit: Kit, s: Spot): void {
  const H = Math.max(1.6, s.b.y1 - s.y), foot = 0.5, head = -0.14, half = 0.27;
  const at = (t: number, lx: number): V3 => s.P(lx * (1 - 0.1 * t), H * t, foot + (head - foot) * t);
  for (const sd of [-1, 1]) kit.beam(at(-0.03, sd * half), at(1.06, sd * half), 0.07, 0.09, PAL.weathered, 'wood', { dust: 0.7 });
  const n = Math.max(4, Math.round(H / 0.36));
  for (let i = 1; i < n; i++) {
    if (i === n - 3) continue; // 掉了一档
    const t = i / n;
    kit.beam(at(t, -half - 0.04), at(t, half + 0.04), 0.05, 0.05, i % 3 === 0 ? PAL.timberDark : PAL.plank, 'wood');
  }
}

function millstone(kit: Kit, s: Spot): void {
  const [x, y, z] = s.P(0, 0, 0);
  // 土坯墩、下扇（带一圈出料槽）、上扇
  kit.lathe(x, y - 0.1, z, [[0.64, 0], [0.64, 0.36], [0.58, 0.44]], PAL.stoneDark, 'stone', 12, 0.8);
  kit.lathe(x, y, z, [[0.56, 0.34], [0.58, 0.38], [0.58, 0.46], [0.5, 0.5], [0.5, 0.6]], PAL.stone, 'stone', 16);
  kit.lathe(x, y, z, [[0.45, 0.61], [0.47, 0.65], [0.47, 0.83], [0.43, 0.87], [0.13, 0.87], [0.11, 0.8]], shade(PAL.stone, 0.9), 'stone', 16);
  kit.column(x, z, y + 0.78, y + 1.02, 0.04, PAL.timberDark, { seg: 6, mat: 'wood' });
  // 推杆：穿在上扇的木耳上
  kit.beam(s.P(0.38, 0.74, 0), s.P(0.5, 0.74, 0), 0.12, 0.12, PAL.plank, 'wood');
  kit.beam(s.P(0.42, 0.76, -0.05), s.P(1.42, 0.86, 0.22), 0.065, 0.065, PAL.weathered, 'wood');
  // 一只筐
  const [bx, by, bz] = s.P(-0.95, 0, 0.5);
  kit.lathe(bx, by - 0.03, bz, [[0.2, 0], [0.27, 0.14], [0.28, 0.32], [0.25, 0.34], [0.22, 0.3]], BASKET, 'paint', 10, 0.5);
  kit.lathe(bx, by, bz, [[0.22, 0.26], [0.1, 0.33], [0.01, 0.34]], [0.78, 0.68, 0.43], 'paint', 10);
  kit.collide([x, y + 0.45, z], [1.1, 0.9, 1.1], '石磨');
}

function lantern(kit: Kit, s: Spot): void {
  const H = Math.max(2.2, s.b.y1 - s.y), [x, , z] = s.P(0, 0, 0);
  kit.box(s.P(0, 0.08, 0), [0.34, 0.3, 0.34], PAL.stoneDark, 'stone', { skipBottom: true, dust: 0.8 });
  kit.column(x, z, s.y + 0.1, s.y + H, 0.055, PAL.weathered, { seg: 6, taper: 0.15, dust: 0.6, mat: 'wood' });
  // 横臂 + 斜撑
  kit.beam(s.P(-0.12, H - 0.16, 0), s.P(0.74, H - 0.06, 0), 0.06, 0.07, PAL.timberDark, 'wood');
  kit.beam(s.P(0, H - 0.6, 0), s.P(0.44, H - 0.12, 0), 0.05, 0.05, PAL.timberDark, 'wood');
  // 吊绳、纸灯笼（上下木盖）、穗子
  const lx = 0.64, top = H - 0.3;
  tube(kit, [s.P(lx, H - 0.08, 0), s.P(lx, top, 0)], 0.012, lin(ROPE), 'paint', 4);
  const [ex, , ez] = s.P(lx, 0, 0), ly = s.y + top - 0.5;
  kit.lathe(ex, ly, ez, [[0.08, 0.02], [0.16, 0.08], [0.2, 0.2], [0.2, 0.3], [0.16, 0.42], [0.08, 0.48]], PAL.paper, 'paint', 10);
  kit.lathe(ex, ly, ez, [[0.1, 0.46], [0.1, 0.5], [0.03, 0.52]], PAL.beam, 'paint', 8);
  kit.lathe(ex, ly, ez, [[0.03, -0.02], [0.1, 0], [0.1, 0.04]], PAL.beam, 'paint', 8);
  tube(kit, [s.P(lx, top - 0.52, 0), s.P(lx + 0.01, top - 0.78, 0.01)], 0.02, lin(PAL.banner), 'paint', 4);
}

function teaTable(kit: Kit, s: Spot, k: number): void {
  const yaw = s.rot;
  const q = new THREE.Quaternion().setFromAxisAngle(UP, yaw * DEG);
  // 矮桌：面板、四腿、两道枨
  kit.boxYaw(s.P(0, 0.7, 0), [1.34, 0.06, 0.74], yaw, PAL.plank, 'wood', { grain: 0, bottom: PAL.timberDark });
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) kit.boxYaw(s.P(sx * 0.58, 0.33, sz * 0.29), [0.07, 0.72, 0.07], yaw, PAL.weathered, 'wood', { dust: 0.8, skipBottom: true });
    kit.beam(s.P(sx * 0.58, 0.22, -0.29), s.P(sx * 0.58, 0.22, 0.29), 0.05, 0.05, PAL.timberDark, 'wood');
  }
  // 长凳：一条摆正，一条被人起身时拉开、斜着
  const bench = (lx: number, lz: number, turn: number): void => {
    const c = Math.cos(turn * DEG), n = Math.sin(turn * DEG);
    const B = (dx: number, dy: number, dz: number): V3 => s.P(lx + dx * c + dz * n, dy, lz - dx * n + dz * c);
    kit.boxYaw(B(0, 0.42, 0), [1.2, 0.05, 0.26], yaw + turn, PAL.plank, 'wood', { grain: 0, bottom: PAL.timberDark });
    for (const sx of [-1, 1]) {
      kit.beam(B(sx * 0.46, -0.03, -0.12), B(sx * 0.44, 0.4, -0.08), 0.05, 0.05, PAL.weathered, 'wood', { dust: 0.8 });
      kit.beam(B(sx * 0.46, -0.03, 0.12), B(sx * 0.44, 0.4, 0.08), 0.05, 0.05, PAL.weathered, 'wood', { dust: 0.8 });
    }
  };
  bench(0, 0.66, 0);
  bench(0.12, -0.84, 16 + (k % 2) * 8);
  // 桌上：茶壶、三只碗（一只倒扣）
  const [tx, ty, tz] = s.P(-0.3, 0.73, 0.05);
  kit.lathe(tx, ty, tz, [[0.05, 0], [0.1, 0.03], [0.11, 0.1], [0.08, 0.16], [0.035, 0.18], [0.02, 0.21]], GLAZE, 'paint', 10);
  kit.beam(s.P(-0.2, 0.83, 0.05), s.P(-0.1, 0.89, 0.07), 0.025, 0.025, GLAZE);
  const bowl = (lx: number, lz: number, flip = false): void => {
    const [x, y, z] = s.P(lx, 0.73, lz);
    kit.lathe(x, y, z, flip ? [[0.07, 0], [0.06, 0.03], [0.03, 0.05]] : [[0.03, 0], [0.06, 0.03], [0.07, 0.05], [0.055, 0.045]], PAL.plaster, 'paint', 8);
  };
  bowl(0.15, -0.14);
  bowl(0.36, 0.16);
  bowl(0.02, 0.2, true);
  kit.collide(s.P(0, 0.37, 0), [1.34, 0.74, 0.74], '桌凳', q);
}

function reedMat(kit: Kit, s: Spot): void {
  const L = Math.max(1.2, s.b.size[0]), W = Math.max(0.8, s.b.size[1]), yaw = s.rot;
  kit.boxYaw(s.P(0, 0.02, 0), [L, 0.035, W], yaw, STRAW, 'paint', { skipBottom: true });
  // 编席的经纬：几道深色的压条、一圈包边
  const strips = Math.max(3, Math.round(L / 0.34));
  for (let i = 1; i < strips; i++) kit.boxYaw(s.P(-L / 2 + (L * i) / strips, 0.04, 0), [0.035, 0.012, W - 0.06], yaw, shade(STRAW, i % 2 ? 0.8 : 0.9), 'paint', { skipBottom: true });
  for (const sd of [-1, 1]) kit.boxYaw(s.P(0, 0.04, (sd * W) / 2), [L, 0.02, 0.05], yaw, shade(STRAW, 0.72), 'paint', { skipBottom: true });
  // 晒着的枣、一簸箕粮
  const [dx, dy, dz] = s.P(L * 0.2, 0.04, -W * 0.1);
  kit.lathe(dx, dy, dz, [[0.34, 0], [0.24, 0.06], [0.08, 0.1], [0.01, 0.105]], [0.33, 0.19, 0.15], 'paint', 10);
  const [gx, gy, gz] = s.P(-L * 0.24, 0.04, W * 0.12);
  kit.lathe(gx, gy, gz, [[0.28, 0], [0.33, 0.05], [0.32, 0.07], [0.29, 0.05]], BASKET, 'paint', 12);
  kit.lathe(gx, gy, gz, [[0.27, 0.04], [0.12, 0.09], [0.01, 0.1]], [0.78, 0.68, 0.43], 'paint', 10);
  // 旁边一卷卷起的席
  tube(kit, [s.P(-L * 0.32, 0.1, W / 2 + 0.3), s.P(L * 0.36, 0.1, W / 2 + 0.36)], 0.1, lin(shade(STRAW, 0.82)), 'paint', 8);
  for (const e of [-L * 0.32, L * 0.36]) { const [cx, cy, cz] = s.P(e, 0.1, W / 2 + (e < 0 ? 0.3 : 0.36)); kit.box([cx, cy, cz], [0.03, 0.15, 0.15], shade(STRAW, 0.62), 'paint', {}, new THREE.Quaternion().setFromAxisAngle(UP, s.rot * DEG)); }
}

const MAKERS: Record<string, (kit: Kit, s: Spot, k: number) => void> = {
  晾布绳: dryingLine, 梯子: ladder, 石磨: millstone, 灯笼: lantern, 桌凳: teaTable, 苇席: reedMat,
};

/** 一种小件的全部实例合成一件（同材质一个网格；布是一张动态网格） */
export function buildDailyLife(name: string, ctx: PieceContext, blocks: ResolvedBlock[]): BuiltPiece {
  const make = MAKERS[name];
  if (!make) throw new Error(`[dailyLife] 没有这种小件：${name}`);
  const kit = new Kit(ctx, name);
  blocks.forEach((b, k) => make(kit, spot(ctx, b), k));
  return kit.build();
}

const blocksOf = (req: PieceRequest): ResolvedBlock[] => {
  if (req.kind !== 'named') throw new Error(`[dailyLife] 要的是白模体块件，拿到 ${req.kind}`);
  return req.blocks;
};

export const REDO_BUILDERS: Record<string, (ctx: PieceContext, req: PieceRequest) => BuiltPiece> = Object.fromEntries(
  Object.keys(MAKERS).map(name => [name, (ctx: PieceContext, req: PieceRequest) => buildDailyLife(name, ctx, blocksOf(req))]),
);

// ───────────── 检视页：六种各摆一件，后面立一道土墙给梯子靠 ──

const labBlock = (at: [number, number], size: [number, number], h: number, rot = 0): ResolvedBlock =>
  ({ kind: 'box', at, size, h, rot, mat: 'timber', y0: 0, y1: h });

export const LAB: LabPiece[] = [
  {
    id: 'daily-life',
    title: '日常小件',
    note: '晾布绳、梯子、石磨、灯笼、桌凳、苇席：1-2 被埋的村子、1-3 长街和集市、1-A 渡口和驼队用的生活痕迹件',
    build(ctx) {
      const group = new THREE.Group();
      const parts: BuiltPiece[] = [
        buildDailyLife('晾布绳', ctx, [labBlock([-3.2, -1.2], [4.4, 0.4], 2.4)]),
        buildDailyLife('梯子', ctx, [labBlock([3.4, -2.3], [0.6, 1], 2.6)]),
        buildDailyLife('石磨', ctx, [labBlock([4.6, 1.4], [1.2, 1.2], 0.95)]),
        buildDailyLife('灯笼', ctx, [labBlock([0.6, -2.2], [0.3, 0.3], 2.7)]),
        buildDailyLife('桌凳', ctx, [labBlock([0.4, 1.3], [1.5, 1.9], 0.75, 12)]),
        buildDailyLife('苇席', ctx, [labBlock([-3.6, 2.2], [1.9, 1.25], 0.1, -10)]),
      ];
      const wall = new Kit(ctx, '检视墙');
      wall.box([3.4, 1.3, -3.1], [4.2, 2.6, 0.5], PAL.plaster, 'plaster', { dust: 0.6 });
      parts.push(wall.build());
      for (const p of parts) group.add(p.object);
      return {
        object: group,
        colliders: parts.flatMap(p => p.colliders),
        update: (dt, t) => { for (const p of parts) p.update?.(dt, t); },
        dispose: () => { for (const p of parts) p.dispose(); },
      };
    },
    views: [
      { name: 'all', eye: [1.5, 2.2, 9.5], look: [0.5, 0.9, 0], fov: 55 },
      { name: 'line-mat', eye: [-1.2, 1.6, 6], look: [-3.4, 1.1, 0], fov: 55 },
      { name: 'table-lantern', eye: [3.2, 1.6, 5.2], look: [0.8, 0.9, -0.4], fov: 55 },
      { name: 'mill-ladder', eye: [8.2, 1.7, 4.6], look: [4, 1, -0.8], fov: 55 },
    ],
  },
];
