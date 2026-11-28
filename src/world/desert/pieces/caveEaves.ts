import * as THREE from 'three';
import type { PieceRequest } from '../redo/compile';
import { buildTerrain, type ResolvedBlock } from '../whitebox/terrain';
import { WB_1_A } from '../whitebox/maps/1-A';
import { Kit, PAL, bracket, loadPropGlb, mix, pentRoof, shade, timberMaterial } from './timber';
import { labGround, labTerrainPatch } from './timberStairs';
import { localCtx, mergePlaced, solidBoxes, toLocal, type Frame } from './placement';
import type { BuiltPiece, LabPiece, PieceContext, V3 } from './types';

/**
 * 窟檐门廊（1-A ③ 西崖窟檐平台，2026-11-28 白模回补；概念图 1-A_s3 右半屏）：贴着上崖佛龛崖壁的单层木构窟檐。
 *   一排 5 根朱红檐柱（高方石础、梭柱）立在 +8 m 的窟檐层上，柱头土朱阑额（七朱八白）+ 雀替 + 普拍枋 + 一排斗拱（柱头 5 朵、补间 4 朵），
 *   斗拱托撩檐檩；乳栿从柱头插回崖壁，上面立蜀柱托中檩，崖面上一道承椽枋——人从檐下抬头看得见木骨。
 *   灰筒瓦单坡顶从崖壁挑出（白模：悬空 14 → 16.5 m、进深 4.2、长 17.5），两头悬山出际、博风板，
 *   山面沿坡一道垂脊、檐角翘起一截卷尾（概念图近端那个卷起的脊头）。檐下的幡是特效层画的。
 * 碰撞照白模：五根檐柱（圆柱 r 0.35 → 0.7 m 方盒），屋顶悬空不给。
 */

const COL_R = 0.33;

export function buildCaveEaves(ctx: PieceContext, blocks: ResolvedBlock[]): BuiltPiece {
  const roofB = blocks.find(b => b.canopy) ?? null;
  const posts = blocks.filter(b => !b.canopy);
  if (!roofB) return mergePlaced('窟檐门廊', [], solidBoxes(blocks, '窟檐门廊 檐柱'));
  // 本地坐标：x 沿崖面、z 朝外（崖面在 z = −D/2、檐口在 +D/2），高度用绝对高度
  const frame: Frame = { at: roofB.at, rot: roofB.rot ?? 0, y: 0 };
  const L = roofB.size[0], D = roofB.size[1], zWall = -D / 2, zEave = D / 2;
  const eave = roofB.y0 + 0.2, top = roofB.y1 - 0.1;
  const kit = new Kit(localCtx(ctx, frame), '窟檐门廊');
  const lp = posts.map(p => ({ l: toLocal(frame, p.at[0], p.at[1]), g: ctx.ground(p.at[0], p.at[1]), top: p.y1 })).sort((a, b) => a.l[0] - b.l[0]);
  const zp = lp.length ? lp.reduce((s, p) => s + p.l[1], 0) / lp.length : 0.5;
  const colTop = (lp.length ? Math.min(...lp.map(p => p.top)) : roofB.y0) - 0.55;
  const xa = lp.length ? lp[0].l[0] : -L / 2 + 0.9, xb = lp.length ? lp[lp.length - 1].l[0] : L / 2 - 0.9;

  // ── 檐柱：高方石础 + 朱红梭柱（柱脚一段积沙、上段褪色）──
  for (const p of lp) {
    const [x, z] = p.l, g = p.g;
    kit.box([x, g + 0.15, z], [0.8, 0.7, 0.8], PAL.stone, 'stone', { skipBottom: true, top: shade(PAL.stone, 1.04) });
    kit.box([x, g + 0.56, z], [0.66, 0.12, 0.66], PAL.stoneDark, 'stone', { skipBottom: true });
    kit.column(x, z, g + 0.6, colTop + 0.05, COL_R, mix(PAL.lacquer, PAL.lacquerFade, 0.12), { seg: ctx.low ? 8 : 12, taper: 0.08, dust: 0.8 });
  }
  // ── 阑额（土朱、七朱八白）+ 雀替 + 普拍枋 ──
  kit.beam([xa - 0.45, colTop - 0.02, zp], [xb + 0.45, colTop - 0.02, zp], 0.3, 0.46, PAL.beamRed);
  const n8 = Math.max(4, Math.round((xb - xa) / 2.2));
  for (let i = 0; i < n8; i++) {
    const x = xa + ((xb - xa) * (i + 0.5)) / n8;
    kit.box([x, colTop - 0.02, zp + 0.155], [((xb - xa) / n8) * 0.5, 0.18, 0.02], PAL.plaster, 'plaster');
  }
  for (const p of lp) for (const sd of [-1, 1]) {
    if ((p === lp[0] && sd < 0) || (p === lp[lp.length - 1] && sd > 0)) continue;
    kit.beam([p.l[0] + sd * 0.2, colTop - 0.4, zp], [p.l[0] + sd * 1.0, colTop - 0.27, zp], 0.16, 0.2, PAL.beamRed);
  }
  kit.beam([xa - 0.55, colTop + 0.27, zp], [xb + 0.55, colTop + 0.27, zp], 0.44, 0.12, PAL.beam);
  // ── 斗拱：柱头一朵、补间一朵（朝外）──
  const by = colTop + 0.33, bs = 0.52;
  let bTop = by;
  for (const p of lp) bTop = bracket(kit, p.l[0], by, zp, [0, 1], bs, { tiers: 1 });
  for (let i = 0; i + 1 < lp.length; i++) bracket(kit, (lp[i].l[0] + lp[i + 1].l[0]) / 2, by, zp, [0, 1], bs, { tiers: 1 });
  // ── 檩、乳栿、蜀柱、承椽枋（檐下抬头看得见的木骨）──
  const yAt = (z: number): number => {
    // 单坡屋面上表面（同 pentRoof：a = 0.75 的举折）
    const t = Math.max(0, Math.min(1, (zEave - z) / D));
    return eave + (top - eave) * (0.75 * t + 0.25 * t * t);
  };
  const thick = 0.26;
  const under = (z: number): number => yAt(z) - thick - 0.13;
  const purlin = (z: number, r: number): void => {
    const y = under(z) - r;
    kit.beam([-L / 2 + 0.15, y, z], [L / 2 - 0.15, y, z], r * 2, r * 2, PAL.rafter);
  };
  // 撩檐檩（斗拱外跳上）、柱缝檩、中檩、崖面承椽枋
  purlin(zp + 0.33, 0.13);
  purlin(zp - 0.05, 0.16);
  const zMid = (zp + zWall) / 2 + 0.1;
  purlin(zMid, 0.16);
  kit.beam([-L / 2 + 0.1, under(zWall + 0.25) - 0.18, zWall + 0.2], [L / 2 - 0.1, under(zWall + 0.25) - 0.18, zWall + 0.2], 0.36, 0.36, PAL.beam);
  for (const p of lp) {
    const x = p.l[0], y = Math.max(bTop - 0.2, colTop + 0.6);
    kit.beam([x, y, zp + 0.25], [x, y, zWall + 0.05], 0.28, 0.4, PAL.beamRed);
    const yTop = under(zMid) - 0.3;
    if (yTop - (y + 0.2) > 0.15) kit.box([x, (y + 0.2 + yTop) / 2, zMid], [0.22, yTop - y - 0.2, 0.22], PAL.beam);
  }
  // ── 屋面：单坡、两头悬山出际（pentRoof 只要朝外一面）──
  const ext = 0.55;
  pentRoof(kit, {
    x0: -L / 2 + ext, x1: L / 2 - ext, z0: zWall, z1: zWall, top, eave, out: D, sides: { s: true }, endExt: ext, thick,
    rafterStep: 0.48, res: ctx.low ? 1.2 : 0.7,
  });
  // ── 山面垂脊：顶头（贴崖、正脊两端）一只卷尾的鸱吻（概念图 1-A_s3 近端那个卷起的脊头），檐角翘起一截 + 青绿套兽 ──
  for (const sd of [-1, 1]) {
    const x = sd * (L / 2 - 0.05), pts: V3[] = [];
    for (let i = 0; i <= 6; i++) {
      const z = zWall + 0.15 + ((zEave - zWall - 0.15) * i) / 6;
      pts.push([x, yAt(z) + 0.18, z]);
    }
    for (let i = 0; i < 6; i++) kit.beam(pts[i], pts[i + 1], 0.28, 0.32, PAL.ridge);
    // 鸱吻：从脊头竖起、往外（朝檐口）卷回来
    const t0 = pts[0], h = 0.95;
    const P = (dz: number, dy: number): V3 => [t0[0] + sd * 0.02, t0[1] + dy, t0[2] + dz];
    kit.beam(P(0.05, 0.05), P(0.12, h * 0.62), 0.3, 0.34, PAL.tileDark);
    kit.beam(P(0.12, h * 0.58), P(0.42, h), 0.27, 0.24, PAL.tileDark);
    kit.beam(P(0.42, h), P(0.62, h * 0.82), 0.22, 0.16, PAL.tileDark);
    kit.beam(P(0.62, h * 0.82), P(0.6, h * 0.62), 0.18, 0.12, PAL.tileDark);
    kit.beam(P(-0.06, 0.1), P(-0.04, h * 0.55), 0.12, 0.14, PAL.ridge);
    // 檐角：垂脊尾往外上方翘一截 + 套兽
    const c = pts[6];
    kit.beam(c, [c[0] + sd * 0.04, c[1] + 0.22, c[2] + 0.34], 0.22, 0.22, PAL.tileDark);
    kit.beam([c[0], c[1] - 0.46, c[2] - 0.1], [c[0], c[1] - 0.4, c[2] + 0.28], 0.18, 0.18, PAL.teal);
  }
  // 七朱八白（plaster 桶）和漆木同一种无贴图材质：并进一个网格
  return mergePlaced('窟檐门廊', [{ kit, frame, swap: { plaster: timberMaterial('paint', ctx.environment) } }], solidBoxes(blocks, '窟檐门廊 檐柱'));
}

const blocksOf = (req: PieceRequest): ResolvedBlock[] => {
  if (req.kind !== 'named') throw new Error(`[caveEaves] 要的是白模体块件，拿到 ${req.kind}`);
  return req.blocks;
};

export const REDO_BUILDERS: Record<string, (ctx: PieceContext, req: PieceRequest) => BuiltPiece> = {
  窟檐门廊: (ctx, req) => buildCaveEaves(ctx, blocksOf(req)),
};

// ───────────── 检视页：白盒地形 + 上崖佛龛崖壁件（照白模体块摆）──

let LAB_BLOCKS: ResolvedBlock[] | null = null;
const labBlocks = (): ResolvedBlock[] => (LAB_BLOCKS ??= buildTerrain(WB_1_A).blocks);
const need = (b: ResolvedBlock): string => (b.needs ?? '').split('：')[0];

/** 佛龛崖壁件按白模体块连排（同编译器 fitAsset 的做法：按体块的长 / 高 / 进深各自缩放） */
async function labNiches(ctx: PieceContext, group: THREE.Object3D): Promise<void> {
  const src = await loadPropGlb('SM_Tripo_DesertCliffNiches', ctx);
  const box = new THREE.Box3().setFromObject(src), size = box.getSize(new THREE.Vector3());
  for (const b of labBlocks().filter(x => x.asset === 'SM_Tripo_DesertCliffNiches' && x.name?.startsWith('佛龛崖壁 上 4'))) {
    const h = b.y1 - 8, sy = h / size.y, n = Math.max(1, Math.round(b.size[0] / (size.x * sy)));
    const sx = b.size[0] / n / size.x, sz = b.size[1] / size.z, r = ((b.rot ?? 0) * Math.PI) / 180;
    for (let i = 0; i < n; i++) {
      const o = src.clone();
      o.scale.set(sx, sy, sz);
      o.rotation.y = r;
      const lx = (i - (n - 1) / 2) * (b.size[0] / n) - ((box.min.x + box.max.x) / 2) * sx, lz = -((box.min.z + box.max.z) / 2) * sz;
      o.position.set(b.at[0] + lx * Math.cos(r) + lz * Math.sin(r), 8 - box.min.y * sy, b.at[1] - lx * Math.sin(r) + lz * Math.cos(r));
      group.add(o);
    }
  }
}

export const LAB: LabPiece[] = [
  {
    id: 'cave-eaves',
    title: '窟檐门廊',
    note: '1-A ③ 西崖窟檐平台：贴上崖佛龛崖壁的单层窟檐，5 根朱柱（柱高 6 m）、灰瓦单坡顶挑出 4.2 m、长 17.5 m；检视页垫了白盒地形 + 佛龛崖壁件',
    async build(ctx) {
      const all = labBlocks().filter(b => need(b) === '窟檐门廊');
      const built = buildCaveEaves({ ...ctx, ground: labGround(WB_1_A) }, all);
      built.object.add(labTerrainPatch(WB_1_A, 100, 175, 95, 150, 1));
      try {
        await labNiches(ctx, built.object);
      } catch (err) {
        console.warn('[caveEaves] 佛龛崖壁件没加载上', err);
      }
      return built;
    },
    views: [
      { name: 'concept-s3', eye: [164.32, 9.6, 116.13], look: [134.1, 9.2, 127.5], fov: 62 },
      { name: 'front', eye: [148, 10.2, 140], look: [143, 13, 117], fov: 60 },
      { name: 'under', eye: [146.5, 9.6, 121], look: [140, 15.2, 116], fov: 75 },
      { name: 'end-east', eye: [160, 12, 118], look: [146, 14, 116.5], fov: 50 },
      { name: 'far', eye: [190, 14, 175], look: [143, 13, 118], fov: 40 },
    ],
  },
];
