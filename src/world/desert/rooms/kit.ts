import type { V2, WbBlock } from '../whitebox/types';

/**
 * 房间模块用的摆件（2026-12-01 第一章改成房间链）。都是已发布的沙漠资产，尺寸照 whitebox/assets.ts 的包围盒；
 * 坐标是模块的本地坐标（入口在 −X、出口在 +X），rot 俯视逆时针（度），资产正面朝 +Z、长向沿 X。
 * 半身掩体露出 1.0–1.1 m，全身掩体 ≥ 2.2 m（whitebox/types.ts 的全章度量）。
 */
const r2 = (v: number): number => Math.round(v * 100) / 100;
const DEG = Math.PI / 180;

/** 体块自己的 (dx, dz) 转到所在坐标系（rot 俯视逆时针，同 WbBlock.rot） */
export const off = (at: V2, rot: number, dx: number, dz: number): V2 => {
  const c = Math.cos(rot * DEG), s = Math.sin(rot * DEG);
  return [r2(at[0] + dx * c + dz * s), r2(at[1] - dx * s + dz * c)];
};

/** 一套摆件（带自己的命名前缀：同名的体块算同一件，整张图里名字不能撞） */
export class Kit {
  private seq = 0;
  constructor(private readonly prefix: string) {}
  private name(what: string): string { return `${this.prefix}${what}${++this.seq}`; }

  // ── 半身掩体 ──
  /** 彩绘土坯矮墙 3.92 × 1.15 × 1.31，n 段连排 */
  lowWall(at: V2, rot = 0, n = 1): WbBlock {
    return { kind: 'box', at, size: [r2(3.92 * n), 1.31], h: 1.1, rot, mat: 'earth', asset: 'SM_Tripo_DesertAdobeLowWall', sink: 0.05 };
  }
  /** 拒马 4.77 × 1.2 × 1.18 */
  barricade(at: V2, rot = 0): WbBlock {
    return { kind: 'box', at, size: [4.77, 1.18], h: 1.1, rot, mat: 'timber', asset: 'SM_Tripo_DesertBarricade', sink: 0.1 };
  }
  /** 驼队残车 3.79 × 1.82 × 4.03：半埋是半身，整车是全身 */
  wreck(at: V2, rot = 0, full = false): WbBlock {
    return full
      ? { kind: 'box', at, size: [4.93, 5.24], h: 2.37, rot, mat: 'timber', asset: 'SM_Tripo_DesertCaravanWreck' }
      : { kind: 'box', at, size: [3.79, 4.03], h: 1.07, rot, mat: 'timber', asset: 'SM_Tripo_DesertCaravanWreck', sink: 0.75 };
  }
  /** 货堆 1.68 × 1.6 × 1.28：半埋是半身，放大 1.5 倍是全身 */
  goods(at: V2, rot = 0, full = false): WbBlock {
    return full
      ? { kind: 'box', at, size: [2.52, 1.92], h: 2.4, rot, mat: 'timber', asset: 'SM_Tripo_DesertGoodsPile' }
      : { kind: 'box', at, size: [1.7, 1.3], h: 1.1, rot, mat: 'timber', asset: 'SM_Tripo_DesertGoodsPile', sink: 0.5 };
  }
  /** 倒伏石柱 4.24 × 1.56 × 3.36 */
  columnRuin(at: V2, rot = 0): WbBlock {
    return { kind: 'box', at, size: [4.24, 3.36], h: 1.06, rot, mat: 'stone', asset: 'SM_Tripo_DesertColumnRuin', sink: 0.5 };
  }
  /** 矮卧石（两种轮流） */
  lowRock(at: V2, rot = 0): WbBlock {
    return this.seq++ % 2 === 0
      ? { kind: 'box', at, size: [3.65, 1.89], h: 1.0, rot, mat: 'rock', asset: 'SM_Tripo_DesertLowRockA' }
      : { kind: 'box', at, size: [1.78, 1.59], h: 1.2, rot, mat: 'rock', asset: 'SM_Tripo_DesertLowRockB' };
  }
  /** 掩体矮墙 4.91 × 2.6 × 0.99：埋下去是半身，整段立着是全身 */
  coverWall(at: V2, rot = 0, full = false): WbBlock {
    return full
      ? { kind: 'box', at, size: [4.91, 0.99], h: 2.6, rot, mat: 'earth', asset: 'SM_Tripo_DesertCoverWall' }
      : { kind: 'box', at, size: [4.91, 0.99], h: 1.05, rot, mat: 'earth', asset: 'SM_Tripo_DesertCoverWall', sink: 1.55 };
  }

  // ── 全身掩体 ──
  /** 土坯残墩 3 × 2.5 × 2.05，按露出高度等比缩放 */
  ruinBlock(at: V2, rot = 0, h = 2.5): WbBlock {
    return { kind: 'box', at, size: [r2(3 * h / 2.5), r2(2.05 * h / 2.5)], h, rot, mat: 'earth', asset: 'SM_Tripo_DesertAdobeRuinBlock' };
  }
  /** 夯土墙断口 6.7 × 3.5 × 2.56，按高度等比缩放 */
  wallEnd(at: V2, rot = 0, h = 3): WbBlock {
    const s = h / 3.5;
    return { kind: 'box', at, size: [r2(6.7 * s), r2(2.56 * s)], h, rot, mat: 'earth', asset: 'SM_Tripo_DesertAdobeWallEnd' };
  }
  /** 夯土墙直段 4.5 × 2.9 × 1.83：len 米长、露出 h 米 */
  adobeWall(at: V2, rot: number, len: number, h = 2.9): WbBlock {
    return { kind: 'box', at, size: [r2(len), r2(1.83 * h / 2.9)], h, rot, mat: 'earth', asset: 'SM_Tripo_DesertAdobeWall' };
  }
  /** 砂岩巨砾 3.38 × 2.88 × 2.54：整块是全身，埋下去是半身 */
  boulder(at: V2, rot = 0, full = true): WbBlock {
    return full
      ? { kind: 'box', at, size: [3.38, 2.54], h: 2.4, rot, mat: 'rock', asset: 'SM_Env_DesertSandstone', sink: 0.48 }
      : { kind: 'box', at, size: [3.38, 2.54], h: 1.1, rot, mat: 'rock', asset: 'SM_Env_DesertSandstone', sink: 1.78 };
  }
  /** 驼队帐篷 5.2 × 2.8 × 3.8 */
  tent(at: V2, rot = 0): WbBlock {
    return { name: this.name('帐篷'), kind: 'box', at, size: [5.2, 3.8], h: 2.8, rot, mat: 'timber', asset: 'SM_Tripo_DesertCaravanTent' };
  }
  /** 货摊 3.7 × 3.6 × 2.2：柜台实心（半身）+ 篷布悬空 */
  stall(at: V2, rot = 0, s = 1): WbBlock[] {
    const name = this.name('货摊'), asset = 'SM_Tripo_DesertMarketStall';
    return [
      { name, asset, kind: 'box', at, size: [r2(3.7 * s), r2(1.4 * s)], h: 1.05, rot, mat: 'timber' },
      { name, asset, kind: 'box', at, size: [r2(3.7 * s), r2(2.2 * s)], h: r2(3.6 * s), rot, canopy: true, mat: 'roof' },
    ];
  }
  /** 石柱 1.9 × 5 × 1.9（圆柱碰撞） */
  column(at: V2, h = 5): WbBlock {
    return { kind: 'cyl', at, size: [0.85, 0.85], h, mat: 'stone', asset: 'SM_Tripo_DesertColumn' };
  }
  /** 龟趺碑 1.68 × 3.8 × 2.14 */
  stele(at: V2, rot = 0, s = 1): WbBlock {
    return { kind: 'box', at, size: [r2(1.68 * s), r2(2.14 * s)], h: r2(3.8 * s), rot, mat: 'stone', asset: 'SM_Prop_DesertStele' };
  }
  /** 两坡顶民居 4.76 × 4.5 × 3.16 × s，往地里埋 sink 米（半埋的屋顶就是掩体） */
  house(at: V2, rot = 0, s = 1.5, sink = 0): WbBlock[] {
    return this.roofed('SM_Tripo_DesertBuriedRoofHouse', at, [4.76 * s, 3.16 * s], 4.5 * s, rot, sink, '民居');
  }
  /** 歇山顶殿 6.48 × 5.5 × 3.7 × s */
  hall(at: V2, rot = 0, s = 1.3, sink = 0): WbBlock[] {
    return this.roofed('SM_Tripo_DesertBuriedRoofHall', at, [6.48 * s, 3.7 * s], 5.5 * s, rot, sink, '殿');
  }
  /** 平顶土坯房 3.6 × 3.6 × 3.9 × s */
  flatHouse(at: V2, rot = 0, s = 1.4, sink = 0): WbBlock {
    return { kind: 'box', at, size: [r2(3.6 * s), r2(3.9 * s)], h: r2(3.6 * s - sink), rot, mat: 'earth', asset: 'SM_Tripo_DesertBuriedRoofFlat', ...(sink ? { sink } : {}) };
  }
  private roofed(asset: string, at: V2, size: V2, h: number, rot: number, sink: number, what: string): WbBlock[] {
    const name = this.name(what), sz: V2 = [r2(size[0]), r2(size[1])], top = r2(h - sink);
    // 埋得只剩屋顶时整块实心（站得上去的掩体）；不埋时墙身实心 + 瓦顶悬空
    return sink > h * 0.45
      ? [{ name, asset, kind: 'box', at, size: sz, h: top, rot, mat: 'roof', sink }]
      : [{ name, asset, kind: 'box', at, size: sz, h: r2(top - 0.6), rot, mat: 'earth', ...(sink ? { sink } : {}) }, { name, asset, kind: 'box', at, size: sz, h: top, rot, canopy: true, mat: 'roof', ...(sink ? { sink } : {}) }];
  }
  /** 土坯店铺 6.9 × 8 × 4.3（正面朝 +Z）× s */
  shop(at: V2, rot = 0, s = 0.9): WbBlock {
    return { name: this.name('店铺'), kind: 'box', at, size: [r2(6.9 * s), r2(4.3 * s)], h: r2(8 * s), rot, mat: 'earth', asset: 'SM_Tripo_DesertAdobeShop' };
  }

  // ── 大件、地标 ──
  /** 方形夯土烽燧 10.42 × 16 × 8.68 × s，立在 base 高的台面上 */
  keep(at: V2, s: number, rot: number, base = 0, landmark?: string): WbBlock {
    return { kind: 'box', at, size: [r2(10.42 * s), r2(8.68 * s)], top: r2(base + 16 * s), rot, mat: 'earth', asset: 'SM_Tripo_DesertBeaconKeep', ...(landmark ? { landmark } : {}) };
  }
  /** 夯土墩台 10.76 × 13 × 7.7 × s */
  bastion(at: V2, s: number, rot = 0, landmark?: string): WbBlock {
    return { kind: 'box', at, size: [r2(10.76 * s), r2(7.7 * s)], h: r2(13 * s), rot, mat: 'earth', asset: 'SM_Tripo_DesertAdobeBastion', ...(landmark ? { landmark } : {}) };
  }
  /** 木门框 9.4 × 6.8 × 2.8：两根柱子实心、门楣悬空，门洞净宽 6.4 m。rot = 0 时门洞朝 ±Z（人沿 Z 穿过）；沿 X 穿过给 rot 90 */
  timberGate(at: V2, rot = 0): WbBlock[] {
    const name = this.name('木门框'), asset = 'SM_Tripo_DesertTimberGate';
    return [
      { name, asset, kind: 'box', at: off(at, rot, -3.95, 0), size: [1.5, 1.5], h: 6, rot, mat: 'timber' },
      { name, asset, kind: 'box', at: off(at, rot, 3.95, 0), size: [1.5, 1.5], h: 6, rot, mat: 'timber' },
      { name, asset, kind: 'box', at, size: [9.4, 2.8], h: 6.8, rot, canopy: true, mat: 'timber' },
    ];
  }
  /** 城门 / 门楼 13.52 × 11 × 4.01 × s：两座门墩实心、门洞上方悬空（门洞净宽约 5.4 m × s）。rot 同 timberGate */
  gateway(at: V2, rot = 0, s = 1): WbBlock[] {
    const name = this.name('门楼'), asset = 'SM_Tripo_DesertGateway', pier = 4.05 * s;
    return [
      { name, asset, kind: 'box', at: off(at, rot, -(13.52 * s - pier) / 2, 0), size: [r2(pier), r2(4.01 * s)], h: r2(11 * s), rot, mat: 'earth' },
      { name, asset, kind: 'box', at: off(at, rot, (13.52 * s - pier) / 2, 0), size: [r2(pier), r2(4.01 * s)], h: r2(11 * s), rot, mat: 'earth' },
      { name, asset, kind: 'box', at, size: [r2(13.52 * s), r2(4.01 * s)], h: r2(11 * s), rot, canopy: true, mat: 'roof' },
    ];
  }
  /** 出口祭坛（传送门件 9.7 × 11 × 3.3，门面朝 +Z） */
  portal(at: V2, rot = 0): WbBlock {
    return { kind: 'box', at, size: [9.7, 3.3], h: 11, rot, mat: 'stone', landmark: '出口祭坛', asset: 'SM_Tripo_DesertPortalShrine' };
  }
  /** 寺院回廊一跨 6.17 × 7.5 × 2.85：屋顶悬空 + 两根檐柱 */
  cloister(at: V2, rot = 0): WbBlock[] {
    const name = this.name('回廊'), asset = 'SM_Tripo_DesertCloister';
    return [
      { name, asset, kind: 'box', at, size: [6.17, 2.85], h: 7.5, rot, canopy: true, mat: 'roof' },
      { name, asset, kind: 'cyl', at: off(at, rot, -2.8, 1.1), size: [0.3, 0.3], h: 7.5, mat: 'timber' },
      { name, asset, kind: 'cyl', at: off(at, rot, 2.8, 1.1), size: [0.3, 0.3], h: 7.5, mat: 'timber' },
    ];
  }
  /** 半埋的覆钵塔 9.5 × 11 × 8.9 × s */
  stupa(at: V2, s = 0.8, landmark?: string): WbBlock {
    return { kind: 'box', at, size: [r2(9.5 * s), r2(8.9 * s)], h: r2(11 * s), mat: 'stone', asset: 'SM_Tripo_DesertStupaBuried', ...(landmark ? { landmark } : {}) };
  }
  /** 敦煌坐像 12 × 20 × 9.8 × s */
  colossus(at: V2, rot: number, s = 0.6, landmark?: string): WbBlock {
    return { kind: 'box', at, size: [r2(12 * s), r2(9.8 * s)], h: r2(20 * s), rot, mat: 'stone', asset: 'SM_Tripo_DesertSeatedColossus', ...(landmark ? { landmark } : {}) };
  }
  /** 井亭 2.8 × 3.4 × 2.2 × s */
  well(at: V2, s = 1.6): WbBlock {
    return { kind: 'box', at, size: [r2(2.8 * s), r2(2.2 * s)], h: r2(3.4 * s), mat: 'timber', asset: 'SM_Tripo_DesertWellPavilion' };
  }
  /** 坎儿井竖井口：夯土堆起的井口、木框、辘轳（SM_Prop_DesertKarezShaft，2026-12-08 Blender 程序化配方；Omni 那版投影叠影弃用）。全身掩体 */
  karezShaft(at: V2, rot = 0): WbBlock {
    return { name: this.name('竖井口'), kind: 'box', at, size: [2.44, 2.52], h: 2.21, rot, mat: 'earth', asset: 'SM_Prop_DesertKarezShaft' };
  }

  // ── 小件、植物 ──
  brazier(at: V2, h = 1.4): WbBlock { return { kind: 'cyl', at, size: [h > 2 ? 0.65 : 0.35, h > 2 ? 0.65 : 0.35], h, mat: 'stone', asset: 'SM_Tripo_DesertBrazier' }; }
  burner(at: V2): WbBlock { return { kind: 'cyl', at, size: [0.65, 0.65], h: 2.6, mat: 'stone', asset: 'SM_Prop_DesertIncenseBurner' }; }
  urn(at: V2): WbBlock { return { kind: 'cyl', at, size: [0.45, 0.45], h: 0.84, mat: 'stone', asset: 'SM_Prop_DesertUrns' }; }
  hoard(at: V2, rot = 0): WbBlock { return { kind: 'box', at, size: [2.6, 1.9], h: 1.8, rot, mat: 'timber', asset: 'SM_Tripo_DesertTreasureHoard' }; }
  reliquary(at: V2, rot = 0): WbBlock { return { kind: 'box', at, size: [1.52, 0.58], h: 2.46, rot, mat: 'stone', asset: 'SM_Prop_DesertReliquary' }; }
  bones(at: V2, rot = 0): WbBlock { return { kind: 'box', at, size: [2.7, 1.8], h: 1.0, rot, mat: 'stone', asset: 'SM_Tripo_DesertCamelSkeleton' }; }
  brushwood(at: V2, rot = 0): WbBlock { return { kind: 'box', at, size: [1.02, 1.01], h: 1.1, rot, mat: 'timber', asset: 'SM_Tripo_DesertBrushwoodPile' }; }
  tamarisk(at: V2, h = 2.6): WbBlock { return { kind: 'cyl', at, size: [0.6, 0.6], h, mat: 'plant', asset: 'SM_Env_DesertTamarisk' }; }
  deadwood(at: V2, h = 5, rot = 0): WbBlock { return { kind: 'cyl', at, size: [0.5, 0.5], h, rot, mat: 'plant', asset: 'SM_Tripo_DesertDeadPoplar' }; }
  /** 白杨（程序化的树：细干实心 + 树冠悬空） */
  poplar(at: V2, tall = 9): WbBlock[] {
    const needs = '白杨：通直灰白树干 + 瘦高柱状树冠，高 5–12 m（程序化的树）', rad = r2(Math.max(0.8, tall * 0.11));
    return [
      { kind: 'cyl', at, size: [0.3, 0.3], h: r2(tall - 1), mat: 'plant', needs },
      { kind: 'cyl', at, size: [rad, rad], h: tall, canopy: true, mat: 'plant', needs },
    ];
  }
}
