import type { CompactMapper } from './compact';
import { buildTerrain, pointInPolygon } from './terrain';
import type { TerrainOp, V2, WbBlock, WhiteboxSpec } from './types';

/**
 * 地景装点（2026-11-30，用户：「现在的场景感觉很单薄」）：手写白盒只有大形（丘、台、墙、屋）和一件件摆出来的道具，
 * 中间那一档——风积沙、红柳包、卧石簇、枯树、雅丹残墩、残墙——几乎没有，地面是一张平毯子，道具像摆在桌面上。
 * 这里按每张图的配置把这一档补上，结果是普通的地形图章和体块，接在手写白盒后面：探针、导航、碰撞、地图编辑器看到的都是装点过的版面。
 *
 *   沙尾   每件露出地面 1.6 m 以上、够宽的实心体块，背风面拖一道沙（drift 图章，几道叠在一起取高的不累加）：墙根积沙、车后沙舌。
 *          半身掩体（< 1.6 m）不拖——脚下的地面抬高，掩体就矮了
 *   小起伏 砾石滩 / 沙地加一层十几米尺度的缓起伏（插在手写白盒的第一层起伏后面，后面的台、洼、铺平照样盖过它）
 *   沙条   开阔地上顺风的浅沙垄（drift）
 *   成片的装点（groves）：我定在哪儿放、放几组，位置由种子随机，自动避开主线 / 侧翼走廊、据点场地、点位、路、水、已有体块：
 *     boulders 卧石簇（砂岩巨砾 + 一两块矮石，全身 / 半身掩体）    nebkha 红柳包（沙包 + 红柳）
 *     stubs    雅丹残墩（2–4 m 的顺风小岩丘，陡壁）                deadwood 枯胡杨（一到三棵）
 *     ruins    残墙（夯土断口 + 残墩 + 矮墙，排成一线）            bones 驼骨
 *     buttes   雅丹孤丘（7–11 m 高、三四十米长的顺风岩丘，中景的大体量；走不上去）
 *   大起伏（swells）：几十米尺度的缓丘 / 洼地，让地面自己分出前后层次（走上丘顶才看见下一片）
 *
 * 节奏（level-art.md「空间节奏」的疏密）：装点不是均匀撒——groves 落在收口两侧、据点场地的外沿、主线看过去的中景；
 * 据点中心、quiet 圈（留白）、主线走廊里不放。
 */
export type GroveKind = 'boulders' | 'nebkha' | 'stubs' | 'buttes' | 'deadwood' | 'ruins' | 'bones';

export interface Grove {
  kind: GroveKind;
  at: V2;
  /** 在这个半径的圆里找位置 */
  r: number;
  /** 放几组 */
  count: number;
  /** 整体大小倍率（缺省 1） */
  scale?: number;
  /**
   * 这一片的第一组东西旁边藏一处宝（值 = 藏宝点的名字）：探索要有回报——走到主线外的残墙、驼骨、卧石跟前能捡到东西。
   * 编进游戏是一处无守军的藏宝（玩法数据里没有同名条目时奖励是金币）；地图压缩时带藏宝的片不会被减掉
   */
  cache?: string;
}

export interface DressConfig {
  seed?: number;
  /** 沙尾高度倍率（1 = 件高 × 0.3，封顶 0.9 m）；false = 不要 */
  tails?: number | false;
  /** 小起伏：±amp / 2，尺度 scale（m） */
  hummock?: { amp: number; scale: number };
  /**
   * 大起伏：缓丘（h > 0）/ 洼地（h < 0），余弦丘，半轴 r = [沿 rot, 垂直]。接在小起伏后面、手写白盒别的图章前面：
   * 后面用绝对高度写的台、渠、坡道照样盖过它——所以别放在河床、坡道脚、台沿旁边（两头接不上会出坎，探针会报）
   */
  swells?: { at: V2; r: V2; h: number; rot?: number }[];
  /** 顺风浅沙条：条数、长度范围（m）、高度范围（m） */
  streaks?: { count: number; len?: [number, number]; h?: [number, number] };
  groves?: Grove[];
  /** 留白：这些圆里什么都不放（沙尾除外） */
  quiet?: { at: V2; r: number }[];
  /** 净道：沙尾也不许落在这些折线上（房间链「追贡」的环形跑道——贡鸵全速跑的地方得是平的） */
  lanes?: { pts: V2[]; half: number }[];
}

const DEG = Math.PI / 180;
const r2 = (v: number): number => Math.round(v * 100) / 100;

/**
 * 地图压缩（compact.ts）之后，把按原坐标写的装点配置换算过去：位置跟着挪，圈的半径跟着缩（不小于 6 m），
 * 每片放几组按面积减；小起伏是真人尺度的，不缩
 */
export function mapDress(cfg: DressConfig | undefined, m: CompactMapper): DressConfig | undefined {
  if (!cfg || (m.k === 1 && m.kv === 1)) return cfg;
  // 组数按面积减（× k²）：零头往后攒，攒够一组才放——只有一组的片有的整片不要，总数和面积成比例，疏密的节拍还在
  let carry = 0.5;
  const fewer = (n: number): number => {
    carry += n * m.k * m.k;
    const keep = Math.floor(carry);
    carry -= keep;
    return keep;
  };
  return {
    ...cfg,
    swells: cfg.swells?.map(s => ({ ...s, at: m.point(s.at), r: [s.r[0] * m.scaleAt(s.at), s.r[1] * m.scaleAt(s.at)] as V2, h: s.h * m.kv })),
    streaks: cfg.streaks && { ...cfg.streaks, count: Math.max(1, Math.round(cfg.streaks.count * m.k * m.k)) },
    groves: cfg.groves?.map(g => ({ ...g, at: m.point(g.at), r: Math.max(Math.min(g.r, 6), g.r * m.scaleAt(g.at)), count: g.cache ? Math.max(1, fewer(g.count)) : fewer(g.count) })).filter(g => g.count > 0),
    quiet: cfg.quiet?.map(q => ({ at: m.point(q.at), r: q.r * m.scaleAt(q.at) })),
  };
}

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function segDist(px: number, pz: number, a: V2, b: V2): number {
  const dx = b[0] - a[0], dz = b[1] - a[1], l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / l2));
  return Math.hypot(px - a[0] - dx * t, pz - a[1] - dz * t);
}
function lineDist(px: number, pz: number, pts: V2[]): number {
  let best = Infinity;
  for (let k = 0; k < pts.length - 1; k++) best = Math.min(best, segDist(px, pz, pts[k], pts[k + 1]));
  return best;
}

/** 体块占地在方向 d（单位向量）上的半宽（支撑函数）：盒的本地 x 轴 = (cos, −sin)，z 轴 = (sin, cos)（同 compile.ts 的 toWorld） */
function support(b: WbBlock, d: V2): number {
  if (b.kind === 'cyl') return b.size[0];
  const c = Math.cos((b.rot ?? 0) * DEG), s = Math.sin((b.rot ?? 0) * DEG);
  return Math.abs(d[0] * c - d[1] * s) * b.size[0] / 2 + Math.abs(d[0] * s + d[1] * c) * b.size[1] / 2;
}

export function dressWhitebox(spec: WhiteboxSpec, cfg: DressConfig | undefined): WhiteboxSpec {
  if (!cfg) return spec;
  const [W, D] = spec.size;
  const rand = rng(cfg.seed ?? 20261130);
  // 装点前的地面（1 m 一格就够）：查高度、材质、坡度、体块露出多高
  const base = buildTerrain(spec, 1);
  const wl = Math.hypot(spec.wind[0], spec.wind[1]) || 1, wind: V2 = [spec.wind[0] / wl, spec.wind[1] / wl];
  /** 顺风方向当长轴的图章转角（mound / drift 的长轴 = (cos θ, −sin θ)） */
  const windRot = Math.atan2(-wind[1], wind[0]) / DEG;
  const slopeAt = (x: number, z: number, span = 2): number => {
    const h = base.groundAt(x, z);
    return Math.atan(Math.hypot(base.groundAt(x + span, z) - h, base.groundAt(x, z + span) - h) / span) / DEG;
  };

  // ── 不能放东西的地方 ──
  const sites = new Map<string, V2>();
  const allSites = [spec.spawn, ...spec.strongholds, ...spec.guards, ...spec.entries, ...spec.caches, spec.exit, ...(spec.extras ?? [])];
  for (const s of allSites) sites.set(s.id, s.at);
  const corridors = spec.routes.map(rt => ({
    half: rt.kind === 'main' ? 7 : 4.5,
    pts: rt.via.map(v => typeof v === 'string' ? sites.get(v) : v).filter((p): p is V2 => !!p),
  }));
  const roads: { pts: V2[]; half: number }[] = [];
  for (const o of spec.terrain) {
    if (o.op === 'paint' && o.mat === 'road' && o.pts && o.half && !o.closed) roads.push({ pts: o.pts, half: o.half });
    else if (o.op === 'ramp') roads.push({ pts: o.pts, half: o.half + (o.edge ?? 0) * 0.5 });
  }
  roads.push(...(cfg.lanes ?? []));
  const circles: { at: V2; r: number }[] = [
    { at: spec.spawn.at, r: 12 }, { at: spec.exit.at, r: 10 },
    ...spec.strongholds.map(s => ({ at: s.at, r: (s.r ?? 26) * 0.72 })),
    ...spec.guards.map(s => ({ at: s.at, r: 9 })),
    ...spec.entries.flatMap(s => [{ at: s.at, r: 7 }, ...(s.from ? [{ at: s.from, r: 5 }] : [])]),
    ...spec.caches.map(s => ({ at: s.at, r: 6 })),
    ...(spec.extras ?? []).map(s => ({ at: s.at, r: s.kind === 'boss' ? 16 : 8 })),
    ...(cfg.quiet ?? []),
  ];
  const added: { at: V2; r: number }[] = [];
  const blockReach = (b: WbBlock): number => b.kind === 'cyl' ? b.size[0] : Math.hypot(b.size[0], b.size[1]) / 2;
  const SOFT = new Set(['gravel', 'sand', 'dune', 'mud', 'earth', 'stone']);
  /** p 处能不能放一件占地半径 rad 的东西 */
  const free = (x: number, z: number, rad: number, maxSlope = 14): boolean => {
    if (x < 6 || z < 6 || x > W - 6 || z > D - 6) return false;
    if (!SOFT.has(base.matAt(x, z)) || slopeAt(x, z) > maxSlope) return false;
    for (const c of circles) if (Math.hypot(x - c.at[0], z - c.at[1]) < c.r + rad) return false;
    for (const c of corridors) if (c.pts.length > 1 && lineDist(x, z, c.pts) < c.half + rad) return false;
    for (const rd of roads) if (lineDist(x, z, rd.pts) < rd.half + 1.5 + rad) return false;
    for (const b of spec.blocks) if (Math.hypot(x - b.at[0], z - b.at[1]) < blockReach(b) + rad + 2.2) return false;
    for (const a of added) if (Math.hypot(x - a.at[0], z - a.at[1]) < a.r + rad + 1.5) return false;
    for (const w of spec.water ?? []) if (pointInPolygon(x, z, w.pts)) return false;
    return true;
  };

  const ops: TerrainOp[] = [], blocks: WbBlock[] = [];
  const caches: WhiteboxSpec['caches'] = [];
  /** 在 (x, z) 这组东西旁边找一处站得住、不压在体块里的点当藏宝点：先试正中（残墙的缺口），再绕一圈 */
  const stash = (x: number, z: number, rad: number, name: string): void => {
    const clear = (px: number, pz: number): boolean => px > 4 && pz > 4 && px < W - 4 && pz < D - 4
      && SOFT.has(base.matAt(px, pz)) && slopeAt(px, pz) < 16
      && ![...spec.blocks, ...blocks].some(b => !b.canopy && Math.hypot(px - b.at[0], pz - b.at[1]) < blockReach(b) + 0.9)
      && !(spec.water ?? []).some(w => pointInPolygon(px, pz, w.pts));
    const tries: V2[] = [[x, z], ...Array.from({ length: 12 }, (_, n): V2 => [x + Math.cos(n / 12 * Math.PI * 2) * (rad * 0.5 + 1.6), z + Math.sin(n / 12 * Math.PI * 2) * (rad * 0.5 + 1.6)])];
    const at = tries.find(p => clear(p[0], p[1]));
    if (at) caches.push({ id: `D${caches.length + 1}`, name, at: [r2(at[0]), r2(at[1])], r: 10, note: '地景装点带的藏宝（无守军）' });
  };

  // ── 沙尾 ──
  if (cfg.tails !== false) {
    const k = cfg.tails ?? 1, perp: V2 = [-wind[1], wind[0]];
    for (const b of spec.blocks) {
      if (b.canopy || b.mat === 'plant') continue;
      const ground = base.groundAt(b.at[0], b.at[1]);
      const expose = (b.top ?? ground + (b.h ?? 1)) - ground;
      const half = support(b, perp);
      if (expose < 1.6 || half < 0.9) continue;
      const len = Math.min(9, Math.max(2.6, expose * 2.2)), h = Math.min(0.9, expose * 0.3) * k;
      const reach = support(b, wind) + len * 0.4;
      const at: V2 = [r2(b.at[0] + wind[0] * reach), r2(b.at[1] + wind[1] * reach)];
      if (at[0] < 2 || at[1] < 2 || at[0] > W - 2 || at[1] > D - 2) continue;
      const m = base.matAt(at[0], at[1]);
      if (m === 'water' || m === 'timber' || m === 'roof' || m === 'rock' || slopeAt(at[0], at[1]) > 18) continue;
      if (roads.some(rd => lineDist(at[0], at[1], rd.pts) < rd.half + len * 0.4)) continue;
      if ((spec.water ?? []).some(w => pointInPolygon(at[0], at[1], w.pts))) continue;
      ops.push({ op: 'drift', at, r: [r2(len / 2 + 0.8), r2(Math.min(half * 0.92, 14) + 0.6)], h: r2(h), rot: r2(windRot), mat: 'sand' });
    }
  }

  // ── 顺风浅沙条 ──
  if (cfg.streaks) {
    const [l0, l1] = cfg.streaks.len ?? [14, 30], [h0, h1] = cfg.streaks.h ?? [0.3, 0.6];
    let left = cfg.streaks.count;
    for (let tries = 0; tries < cfg.streaks.count * 40 && left > 0; tries++) {
      const x = 8 + rand() * (W - 16), z = 8 + rand() * (D - 16);
      const m = base.matAt(x, z);
      if ((m !== 'gravel' && m !== 'mud' && m !== 'earth' && m !== 'stone') || !free(x, z, 3, 10)) continue;
      const len = l0 + rand() * (l1 - l0);
      ops.push({ op: 'drift', at: [r2(x), r2(z)], r: [r2(len / 2), r2(2.2 + rand() * 2.6)], h: r2(h0 + rand() * (h1 - h0)), rot: r2(windRot + (rand() - 0.5) * 16), mat: 'sand' });
      added.push({ at: [x, z], r: 2 });
      left--;
    }
  }

  // ── 成片的装点 ──
  const SANDSTONE = 'SM_Env_DesertSandstone', ROCK_A = 'SM_Tripo_DesertLowRockA', ROCK_B = 'SM_Tripo_DesertLowRockB';
  const groveRadius: Record<GroveKind, number> = { boulders: 3.4, nebkha: 4, stubs: 8, buttes: 16, deadwood: 3, ruins: 6, bones: 2 };
  (cfg.groves ?? []).forEach((g, gi) => {
    const s = g.scale ?? 1, rad = groveRadius[g.kind] * Math.max(0.8, s);
    let left = g.count;
    for (let tries = 0; tries < g.count * 60 && left > 0; tries++) {
      const a = rand() * Math.PI * 2, d = g.r * Math.sqrt(rand());
      const x = r2(g.at[0] + Math.cos(a) * d), z = r2(g.at[1] + Math.sin(a) * d);
      if (!free(x, z, rad, g.kind === 'stubs' || g.kind === 'buttes' ? 10 : 14)) continue;
      const rot = Math.round(rand() * 360), tag = `${gi + 1}.${g.count - left + 1}`;
      switch (g.kind) {
        case 'boulders': {
          // 主石：砂岩巨砾，露 1.3–2.2 m（埋掉下半截），旁边一两块矮石
          const k = (0.8 + rand() * 0.4) * s, h = r2(Math.min(2.88 * k - 0.3, (1.3 + rand() * 0.9) * s));
          blocks.push({ kind: 'box', at: [x, z], size: [r2(3.38 * k), r2(2.54 * k)], h, rot, mat: 'rock', asset: SANDSTONE, sink: r2(2.88 * k - h) });
          const n = 1 + Math.floor(rand() * 2);
          for (let i = 0; i < n; i++) {
            const b = rand() * Math.PI * 2, dist = (2.6 + rand() * 1.4) * k, bx = r2(x + Math.cos(b) * dist), bz = r2(z + Math.sin(b) * dist);
            if (rand() < 0.5) blocks.push({ kind: 'box', at: [bx, bz], size: [r2(3.65 * s), r2(1.89 * s)], h: r2(1.0 * s), rot: Math.round(rand() * 360), mat: 'rock', asset: ROCK_A });
            else blocks.push({ kind: 'box', at: [bx, bz], size: [r2(1.78 * s), r2(1.59 * s)], h: r2(1.2 * s), rot: Math.round(rand() * 360), mat: 'rock', asset: ROCK_B });
          }
          break;
        }
        case 'nebkha': {
          // 红柳包：背风拖长的沙包（坡 ≤ 26°，走得上去），顶上偏上风一丛红柳，三成再带一丛小的
          const h = (0.9 + rand() * 0.7) * s, rx = h * (3.4 + rand() * 0.8), rz = h * (2.4 + rand() * 0.6);
          ops.push({ op: 'drift', at: [x, z], r: [r2(rx), r2(rz)], h: r2(h), rot: r2(windRot), mat: 'sand' });
          const tx = r2(x - wind[0] * rx * 0.2), tz = r2(z - wind[1] * rx * 0.2);
          blocks.push({ kind: 'cyl', at: [tx, tz], size: [0.45, 0.45], h: r2((2.1 + rand() * 0.9) * s), rot, mat: 'plant', asset: 'SM_Env_DesertTamarisk' });
          if (rand() < 0.35) blocks.push({ kind: 'cyl', at: [r2(tx + wind[1] * 1.9), r2(tz - wind[0] * 1.9)], size: [0.4, 0.4], h: r2((1.4 + rand() * 0.5) * s), rot: rot + 70, mat: 'plant', asset: 'SM_Env_DesertTamarisk' });
          break;
        }
        case 'stubs': {
          // 雅丹残墩：顺风的小鲸背丘，陡壁平顶（岩层纹自己出形），迎风头朝上风
          const h = (2 + rand() * 1.8) * s;
          ops.push({ op: 'mound', at: [x, z], r: [r2((5 + rand() * 4) * s), r2((1.9 + rand() * 1.2) * s)], h: r2(h), rot: r2(windRot), shape: 'yardang', flat: 0.8, mat: 'rock', mode: 'add' });
          break;
        }
        case 'buttes': {
          // 雅丹孤丘：比残墩大一档，陡壁平顶；背风尾拖长
          const h = (7 + rand() * 4) * s;
          ops.push({ op: 'mound', at: [x, z], r: [r2((13 + rand() * 7) * s), r2((5 + rand() * 3) * s)], h: r2(h), rot: r2(windRot + (rand() - 0.5) * 14), shape: 'yardang', flat: 0.8, mat: 'rock', mode: 'add' });
          break;
        }
        case 'deadwood': {
          const n = 1 + Math.floor(rand() * 3);
          for (let i = 0; i < n; i++) {
            const b = rand() * Math.PI * 2, dist = i === 0 ? 0 : 2.8 + rand() * 2.6;
            blocks.push({ kind: 'cyl', at: [r2(x + Math.cos(b) * dist), r2(z + Math.sin(b) * dist)], size: [0.5, 0.5], h: r2((4.2 + rand() * 2.2) * s), rot: Math.round(rand() * 360), mat: 'plant', asset: 'SM_Tripo_DesertDeadPoplar' });
          }
          break;
        }
        case 'ruins': {
          // 残墙：断口 + 残墩 + 矮墙沿一条线，中间留缺口
          const c = Math.cos(rot * DEG), sn = Math.sin(rot * DEG), on = (t: number): V2 => [r2(x + c * t), r2(z - sn * t)];
          const eh = r2((2.4 + rand() * 0.9) * s), es = eh / 3.5;
          blocks.push({ name: `残墙${tag}a`, kind: 'box', at: on(-3.6 * s), size: [r2(6.7 * es), r2(2.56 * es)], h: eh, rot, mat: 'earth', asset: 'SM_Tripo_DesertAdobeWallEnd' });
          const bh = r2((2.2 + rand() * 0.4) * s);
          blocks.push({ name: `残墙${tag}b`, kind: 'box', at: on(3.4 * s), size: [r2(3 * bh / 2.5), r2(2.05 * bh / 2.5)], h: bh, rot: rot + Math.round((rand() - 0.5) * 30), mat: 'earth', asset: 'SM_Tripo_DesertAdobeRuinBlock' });
          if (rand() < 0.6) blocks.push({ name: `残墙${tag}c`, kind: 'box', at: on(8.2 * s), size: [3.92, 1.31], h: 1.1, rot, mat: 'earth', asset: 'SM_Tripo_DesertAdobeLowWall', sink: 0.05 });
          break;
        }
        case 'bones':
          blocks.push({ kind: 'box', at: [x, z], size: [2.7, 1.8], h: 1.0, rot, mat: 'stone', asset: 'SM_Tripo_DesertCamelSkeleton' });
          break;
      }
      added.push({ at: [x, z], r: rad });
      if (g.cache && left === g.count) stash(x, z, rad, g.cache);
      left--;
    }
  });

  // ── 接回白盒 ──
  const terrain = [...spec.terrain];
  if (cfg.hummock) {
    // 接在手写白盒的第一层起伏后面（没有就接在铺底后面）：后面的台、洼、铺平照样盖过它；据点场地、出生、出口保持平整
    let at = terrain.findIndex(o => o.op === 'noise');
    if (at < 0) at = terrain.findIndex(o => o.op === 'base');
    terrain.splice(at + 1, 0, {
      op: 'noise', amp: cfg.hummock.amp, scale: cfg.hummock.scale, seed: (cfg.seed ?? 1) + 5,
      keep: [...spec.strongholds.map(s => ({ at: s.at, r: (s.r ?? 26) * 0.8 })), { at: spec.spawn.at, r: 14 }, { at: spec.exit.at, r: 12 }],
    });
  }
  if (cfg.swells?.length) {
    let at = terrain.findIndex(o => o.op === 'noise');
    if (at < 0) at = terrain.findIndex(o => o.op === 'base');
    if (cfg.hummock) at++;
    terrain.splice(at + 1, 0, ...cfg.swells.map((s): TerrainOp => ({ op: 'mound', at: s.at, r: s.r, h: s.h, rot: s.rot ?? 0, mode: 'add' })));
  }
  // 沙和残墩接在最后一串「只改材质」的图章前面：路、铺地的材质照样盖在沙上
  let tail = terrain.length;
  while (tail > 0 && terrain[tail - 1].op === 'paint') tail--;
  terrain.splice(tail, 0, ...ops);
  return { ...spec, terrain, blocks: [...spec.blocks, ...blocks], caches: [...spec.caches, ...caches] };
}
