import type { RedoFx } from '../redo/fx';
import { mesa, sandRidge, type RedoMapConfig } from '../redo/maps';
import type { TerrainOp, V2, WhiteboxSpec } from '../whitebox/types';
import type { RoomsLayout } from './generate';
import { rngOf } from './types';

/**
 * 房间链的图编进游戏时用的每图配置：光影雾 / 地形调色 / 远景剪影环照这张图手写版的（redo/maps.ts 的 look——氛围不变），
 * 按手写坐标写的东西（远景地标、中景地形环、流沙、铺地、周期沙暴）不要，中景地形环按种子另生成一圈。
 */
export function roomsConfig(c: RedoMapConfig, spec: WhiteboxSpec, layout: RoomsLayout): RedoMapConfig {
  return {
    // 图外一圈接着岩台地往外平铺：不抬升，只留一点起伏
    margin: { rise: 0, dunes: 2.5 },
    poplar: c.poplar, layerTone: c.layerTone, layerTint: c.layerTint, look: c.look,
    outer: { ops: outerRing(spec.size, layout.seed) },
  };
}

/**
 * 中景地形环：房间是从岩台地里挖出来的，人站在房间里抬头只看得见崖沿以上——崖沿后面隔两三百米起一圈高台地和沙山，
 * 天际线不是一条平线。台地摆在离图幅 190–400 m 的一圈上（高度场外 40 m 内、环外沿 80 m 内的高度会被收平，摆在这两条线之间）
 */
function outerRing(size: V2, seed: number): TerrainOp[] {
  const r = rngOf((seed ^ 0x0a7e12) >>> 0), rnd = (a: number, b: number): number => a + (b - a) * r();
  const [W, D] = size, cx = W / 2, cz = D / 2;
  const ops: TerrainOp[] = [{ op: 'noise', amp: 12, scale: 110, seed: (seed % 997) + 5 }];
  const count = 9, a0 = rnd(0, Math.PI * 2);
  for (let k = 0; k < count; k++) {
    const a = a0 + (k + rnd(-0.28, 0.28)) / count * Math.PI * 2, dir: V2 = [Math.cos(a), Math.sin(a)];
    // 从图心沿这个方向走到图幅边，再往外 190–400 m
    const edge = Math.min(Math.abs((W / 2) / (dir[0] || 1e-6)), Math.abs((D / 2) / (dir[1] || 1e-6)));
    const dist = edge + rnd(190, 400), at: V2 = [Math.round(cx + dir[0] * dist), Math.round(cz + dir[1] * dist)];
    // 长轴大致垂直于视线（台地横在天际上），三座里一座换成沙山
    const rot = Math.round(-a * 180 / Math.PI + 90 + rnd(-18, 18));
    if (k % 3 === 2) {
      const len = rnd(150, 240), ux = Math.cos((rot) * Math.PI / 180), uz = -Math.sin(rot * Math.PI / 180);
      ops.push(sandRidge([[at[0] - ux * len / 2, at[1] - uz * len / 2], [at[0], at[1]], [at[0] + ux * len / 2, at[1] + uz * len / 2]].map(p => [Math.round(p[0]), Math.round(p[1])] as V2), [rnd(10, 16), rnd(22, 34), rnd(10, 18)], 70));
    } else ops.push(...mesa(at, [Math.round(rnd(70, 130)), Math.round(rnd(30, 48))], Math.round(rnd(48, 96)), rot));
  }
  return ops;
}

/** 赭黄的幡（同 banners.ts 的 BANNER_COLORS.ochre；这里不引那个文件——它带着 three，编译器在 node 里也要跑） */
const OCHRE: [number, number, number] = [0.78, 0.56, 0.24];

/** 房间链的特效：地面散布 / 烟的配色 / 天边沙暴墙照手写版的；烟柱、旗幡按房间里火盆、幡杆的位置出；沙脊吹沙没有（房间里没有沙丘脊） */
export function roomsFx(c: RedoFx | undefined, layout: RoomsLayout): RedoFx {
  // 盖了顶的挑战房（地窟）；追贡的天井是露天的，火盆照常出烟
  const vaults = layout.cracks.filter(c => c.roofed).map(c => layout.rooms[c.room].outline);
  const inside = (poly: readonly V2[], x: number, z: number): boolean => {
    let hit = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j];
      if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) hit = !hit;
    }
    return hit;
  };
  return {
    ground: c?.ground, smokeOptions: c?.smokeOptions, storm: c?.storm, bannerWind: c?.bannerWind,
    ridges: false,
    // 烟柱最多 4 根（sandFx 的上限）：地窟里的香炉在洞顶底下、不出烟；其余按高的优先（烽燧台的狼烟最要紧）
    smoke: layout.smokes.filter(s => !vaults.some(v => inside(v, s[0], s[2]))).sort((a, b) => b[1] - a[1]).slice(0, 4)
      .map(s => ({ origin: [s[0], s[1], s[2]], height: s[1] > 8 ? 46 : 13, width: s[1] > 8 ? 3.2 : 0.9, opacity: s[1] > 8 ? 0.85 : 0.5, rise: 1.4, count: s[1] > 8 ? 40 : 22 })),
    banners: layout.banners.map((p, k) => ({ kind: 'pole' as const, at: p, height: 6, length: 3, width: 0.8, ...(k % 3 === 1 ? { color: OCHRE } : {}) })),
  };
}
