import { WB_ASSETS } from './assets';
import { buildTerrain } from './terrain';
import type { TerrainOp, V2, V3, WbBlock, WbSite, WhiteboxSpec } from './types';

/**
 * 地图压缩（2026-12-01，用户：「现在地图做的太宏大了，枪火重生和雨中冒险的地图都没这么大吧？？」）。
 * 手写白盒是按 400 × 320 m、主线五百多米摆的：据点直径 56 m，两场仗之间空跑 30–60 m，同样多的东西摊得太开——「单薄」的根子在这儿。
 * 这里把版面整体压小，手写白盒（maps/）和各处按原坐标写的配置（装点、特效、远景）都不动，压缩在取图时做（index.ts：手写 → 压缩 → 装点 → 编辑器改动）。
 *
 * 压的是「空地」，不是「东西」：
 *   - 位置按 k 缩（据点、点位、路线、地形图章的中心和轮廓、体块的位置）；地形的高度按 kv 缩（缺省 = k，坡度不变）；
 *   - 体块的尺寸不变（道具、房子、门是按真人比例做的），同名的一组体块（一座楼的墙身 + 屋顶）整组刚性挪过去；
 *     只有连排的墙（夯土墙、城墙这类按长度连排的件）长度跟着缩；用绝对高度写的顶（top / clear）保持离地多高；
 *   - zones：圈里用另一个局部缩放（1 = 整圈原样搬过去）——关口门道、台顶、院子这种算好净宽的组合不能压；
 *   - 压完叠在一起的小道具删掉后放的那件（据点小了，掩体本来就该少）；地标、墙、zones 里原样搬的不删。
 * 别处的配置（redo/maps.ts 的远景地标 / 铺地、redo/fxMaps.ts 的烟 / 幡 / 沙瀑、dressing/ 的装点）用返回的 mapper 换算坐标。
 */
export interface CompactZone {
  at: V2;
  r: number;
  /** 圈里的局部缩放（圈心按全局 k 挪）：1 = 原尺寸整圈搬过去 */
  scale: number;
  /** 整圈再平移多少（压缩后的米）：圈里的东西和圈外的要对上一条视线 / 轴线时用 */
  offset?: V2;
  /** 圈里地形高度的缩放（缺省 = 全图的 kv）：圈里是按高差算好的建筑（二层台、木梯）时给 1，木梯顶才对得上楼板 */
  kv?: number;
}

export interface CompactConfig {
  /** 水平缩放 */
  k: number;
  /** 地形高度的缩放（缺省 = k：坡度不变；比 k 大一点 = 丘和台保住气势、坡跟着变陡） */
  kv?: number;
  zones?: CompactZone[];
  /** 据点场地半径的下限（m，缺省 16） */
  minArena?: number;
  /** 这些圈里的体块压完直接删（原坐标）：压小以后摆不下的 */
  drop?: { at: V2; r: number }[];
  /** 名字 / 件名里带这些字的体块压完不删（围成一圈的回廊少一段就豁了）：和它叠在一起的别的小件让路 */
  keep?: string[];
  /** 这些圈里的地形图章不要了（原坐标，按图章的中心 / 折线中点算）：大图里用来打断长平段的小土坎，图小了反而堵路 */
  dropTerrain?: { at: V2; r: number }[];
}

export interface CompactMapper {
  k: number;
  kv: number;
  /** 水平位置（原坐标 → 压缩后） */
  point(p: V2): V2;
  /** 这一点上长度怎么缩 */
  scaleAt(p: V2): number;
  /** 带高度的点：落在某件体块占地上的跟着那件走，高度保持离地多高 */
  point3(p: V3): V3;
  /** 绝对高度（原坐标 p 处）→ 压缩后的绝对高度：保持离地多高 */
  height(p: V2, y: number): number;
}

export const IDENTITY_MAPPER: CompactMapper = {
  k: 1, kv: 1, point: p => p, scaleAt: () => 1, point3: p => p, height: (_p, y) => y,
};

const DEG = Math.PI / 180;
const r2 = (v: number): number => Math.round(v * 100) / 100;
const mid = (pts: V2[]): V2 => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
/** 按长度连排的件（长度跟着版面缩）：墙（名字以 Wall / Rampart / RampartPlain / Panel 结尾，断口 End、角 Corner 不算）、女墙、贴崖的佛龛崖壁 */
const LINEAR = /(Wall|Rampart|RampartPlain|Panel|Parapet|Niches)$/;

export function compactWhitebox(spec: WhiteboxSpec, cfg: CompactConfig | undefined): { spec: WhiteboxSpec; mapper: CompactMapper; dropped: string[] } {
  if (!cfg || (cfg.k === 1 && (cfg.kv ?? 1) === 1 && !cfg.zones?.length)) return { spec, mapper: IDENTITY_MAPPER, dropped: [] };
  const k = cfg.k, kv = cfg.kv ?? k, zones = cfg.zones ?? [];
  const zoneOf = (p: V2): CompactZone | undefined => zones.find(z => Math.hypot(p[0] - z.at[0], p[1] - z.at[1]) <= z.r);
  const M = (p: V2): V2 => {
    const z = zoneOf(p);
    return z
      ? [r2(z.at[0] * k + (z.offset?.[0] ?? 0) + (p[0] - z.at[0]) * z.scale), r2(z.at[1] * k + (z.offset?.[1] ?? 0) + (p[1] - z.at[1]) * z.scale)]
      : [r2(p[0] * k), r2(p[1] * k)];
  };
  const S = (p: V2): number => zoneOf(p)?.scale ?? k;
  /** 这一点上地形高度怎么缩 */
  const KV = (p: V2): number => zoneOf(p)?.kv ?? kv;
  /**
   * 折线 / 多边形的图章：所有顶点都落在同一个圈里才按那个圈缩，否则按全图的——
   * 拿顶点的中点去找圈会出错（围着碗的一圈沙山脊，中点正好落在碗里的建筑圈上，坡宽就不缩了、内坡变缓能走出碗去）
   */
  const zoneOfAll = (pts: V2[]): CompactZone | undefined => {
    const z = zoneOf(pts[0]);
    return z && pts.every(p => zoneOf(p) === z) ? z : undefined;
  };
  const SL = (pts: V2[]): number => zoneOfAll(pts)?.scale ?? k;
  const KVL = (pts: V2[]): number => zoneOfAll(pts)?.kv ?? kv;

  // ── 地形 ──
  const mapOp = (o: TerrainOp): TerrainOp => {
    switch (o.op) {
      case 'base': return { ...o, h: r2(o.h * kv) };
      case 'noise': return { ...o, amp: r2(o.amp * kv), scale: r2(o.scale * k), keep: o.keep?.map(c => ({ at: M(c.at), r: r2(c.r * S(c.at)) })) };
      case 'ridge': {
        const s = SL(o.pts);
        return {
          ...o, pts: o.pts.map(M), h: typeof o.h === 'number' ? r2(o.h * KVL(o.pts)) : o.h.map((v, n) => r2(v * KV(o.pts[n]))), stoss: r2(o.stoss * s),
          ...(o.slip !== undefined ? { slip: r2(o.slip * s) } : {}), ...(o.base !== undefined ? { base: r2(o.base * KVL(o.pts)) } : {}), ...(o.taper !== undefined ? { taper: r2(o.taper * s) } : {}),
        };
      }
      case 'mound': {
        const s = S(o.at);
        return { ...o, at: M(o.at), r: [r2(o.r[0] * s), r2(o.r[1] * s)], h: r2(o.h * KV(o.at)), ...(o.base !== undefined ? { base: r2(o.base * KV(o.at)) } : {}) };
      }
      case 'drift': {
        const s = S(o.at);
        return { ...o, at: M(o.at), r: [r2(o.r[0] * s), r2(o.r[1] * s)], h: r2(o.h * KV(o.at)) };
      }
      case 'poly': return { ...o, pts: o.pts.map(M), h: r2(o.h * KVL(o.pts)), edge: r2(o.edge * SL(o.pts)) };
      case 'disc': {
        const s = S(o.at);
        return { ...o, at: M(o.at), r: r2(o.r * s), h: r2(o.h * KV(o.at)), edge: r2(o.edge * s) };
      }
      case 'channel': {
        const s = SL(o.pts);
        return { ...o, pts: o.pts.map(M), half: r2(o.half * s), h: r2(o.h * KVL(o.pts)), bank: r2(o.bank * s) };
      }
      case 'ramp': {
        // 能走的坡道 / 栈道（半宽 ≥ 3 m）宽度不缩（到 4.5 m 为止）：主线要留 4 m 净宽，坡道两侧各有一米上下是陡边，3.4 m 半宽实测只剩 2–4 m 净宽；
        // 窄的（土坎、栈梯）照常缩
        const s = SL(o.pts);
        return { ...o, pts: o.pts.map(M), hs: o.hs.map((v, n) => r2(v * KV(o.pts[n]))), half: r2(o.half >= 3 ? Math.max(o.half * s, Math.min(o.half, 4.5)) : Math.max(o.half * s, Math.min(o.half, 1.2))), ...(o.edge !== undefined ? { edge: r2(o.edge * s) } : {}) };
      }
      case 'paint': {
        const at = o.at ?? (o.pts ? mid(o.pts) : [0, 0] as V2), s = S(at);
        return {
          ...o, ...(o.pts ? { pts: o.pts.map(M) } : {}), ...(o.at ? { at: M(o.at) } : {}), ...(o.r !== undefined ? { r: r2(o.r * s) } : {}),
          // 路面半宽不低于 2.6 m（车辙、路肩是按真实尺寸画的）
          ...(o.half !== undefined ? { half: r2(o.mat === 'road' ? Math.max(o.half * s, Math.min(o.half, 2.6)) : o.half * s) } : {}),
        };
      }
    }
  };
  const opAt = (o: TerrainOp): V2 | null => 'at' in o && o.at ? o.at : 'pts' in o && o.pts ? mid(o.pts) : null;
  const terrain = spec.terrain
    .filter(o => { const c = opAt(o); return !c || !(cfg.dropTerrain ?? []).some(d => Math.hypot(c[0] - d.at[0], c[1] - d.at[1]) <= d.r); })
    .map(mapOp);
  const size: V2 = [Math.ceil(spec.size[0] * k), Math.ceil(spec.size[1] * k)];
  const bare = { blocks: [], water: undefined, play: undefined };
  const before = buildTerrain({ ...spec, ...bare }, 1);
  const after = buildTerrain({ ...spec, ...bare, size, terrain }, 1);
  const height = (p: V2, y: number, to: V2 = M(p)): number => r2(y - before.groundAt(p[0], p[1]) + after.groundAt(to[0], to[1]));

  // ── 体块：同名一组刚性挪，连排的墙缩长度 ──
  const groups = new Map<string, number[]>();
  spec.blocks.forEach((b, i) => {
    const key = b.name ? `n:${b.name}|${b.asset ?? ''}` : b.needs ? `p:${b.needs}|${b.at[0]},${b.at[1]}` : `#${i}`;
    const list = groups.get(key) ?? [];
    list.push(i);
    groups.set(key, list);
  });
  const reach = (b: WbBlock): number => b.kind === 'cyl' ? b.size[0] : Math.hypot(b.size[0], b.size[1]) / 2;
  const out: (WbBlock | null)[] = spec.blocks.map(() => null);
  /** 每组：原中心、新中心、占地半径、能不能删 */
  const placed: { from: V2; to: V2; rad: number; keep: boolean; indices: number[]; label: string; asset: string }[] = [];
  const dropped: string[] = [];
  for (const indices of groups.values()) {
    const parts = indices.map(i => spec.blocks[i]);
    const from = mid(parts.map(b => b.at)), to = M(from), s = S(from);
    const label = `${parts[0].name ?? parts[0].asset?.replace(/^SM_(Tripo_|Env_|Prop_)?Desert/, '') ?? parts[0].needs?.split('：')[0] ?? '体块'}@${Math.round(from[0])},${Math.round(from[1])}`;
    if ((cfg.drop ?? []).some(d => Math.hypot(from[0] - d.at[0], from[1] - d.at[1]) <= d.r)) { dropped.push(`${label}（配置里删的）`); continue; }
    let wall = false;
    parts.forEach((b, n) => {
      const at: V2 = [r2(to[0] + b.at[0] - from[0]), r2(to[1] + b.at[1] - from[1])];
      let sizeNow = b.size;
      const module = b.asset && LINEAR.test(b.asset) ? WB_ASSETS[b.asset]?.size[0] ?? 0 : 0;
      if (b.kind === 'box' && parts.length === 1 && module > 0 && Math.max(b.size[0], b.size[1]) >= module * 1.4) {
        // 连排的墙：长边跟着缩，不短于一段
        wall = true;
        const long = Math.max(module, Math.max(b.size[0], b.size[1]) * s);
        sizeNow = b.size[0] >= b.size[1] ? [r2(long), b.size[1]] : [b.size[0], r2(long)];
      } else if (b.kind === 'box' && !b.asset && !b.needs && parts.length === 1) {
        // 没有件的体块（只有碰撞的版面体积）：跟着版面缩
        sizeNow = [r2(b.size[0] * s), r2(b.size[1] * s)];
      }
      out[indices[n]] = {
        ...b, at, size: sizeNow,
        ...(b.top !== undefined ? { top: height(b.at, b.top, at) } : {}),
        ...(b.clear !== undefined ? { clear: height(b.at, b.clear, at) } : {}),
      };
    });
    const rad = Math.max(...parts.map(b => Math.hypot(b.at[0] - from[0], b.at[1] - from[1]) + reach(b)));
    const keep = wall || s >= 0.99 || parts.some(b => !!b.landmark || b.mat === 'plant' || b.canopy && parts.length === 1) || rad > 7
      || (cfg.keep ?? []).some(w => label.includes(w));
    placed.push({ from, to, rad, keep, indices, label, asset: parts[0].asset ?? parts[0].needs?.split('：')[0] ?? '' });
  }
  // 压完叠在一起的小件：两件都能删时删后放的；一件不能删（墙、地标、原样搬的）时删能删的那件
  const gone = new Set<number>();
  for (let j = 0; j < placed.length; j++) {
    const b = placed[j];
    if (b.keep) continue;
    for (let i = 0; i < placed.length; i++) {
      if (i === j || gone.has(i)) continue;
      const a = placed[i];
      if (!a.keep && i > j) continue;
      // 同一种件排成一排的（回廊一段接一段、一排店铺、一排民居）是故意挨着的，压近了互相咬进去一点也不删
      if (a.asset && a.asset === b.asset) continue;
      // 原来就挨着 / 叠着的不算（手写白盒里故意靠在一起的车和货堆）
      const was = Math.hypot(a.from[0] - b.from[0], a.from[1] - b.from[1]), now = Math.hypot(a.to[0] - b.to[0], a.to[1] - b.to[1]);
      const touch = (a.keep ? Math.min(a.rad, 2.5) : a.rad) + b.rad;
      if (now < touch * 0.62 && was >= touch * 0.62) { gone.add(j); dropped.push(`${b.label}（和 ${a.label} 叠在一起）`); break; }
    }
  }
  for (const j of gone) for (const i of placed[j].indices) out[i] = null;
  const blocks = out.filter((b): b is WbBlock => !!b);

  // ── 点位、路线、视线、机位、可玩区、水 ──
  const minArena = cfg.minArena ?? 16;
  const site = <T extends WbSite>(s: T, floor = 0): T => ({
    ...s, at: M(s.at), ...(s.r !== undefined ? { r: r2(Math.max(Math.min(s.r, floor), s.r * S(s.at))) } : {}), ...(s.from ? { from: M(s.from) } : {}),
  });
  const via = (v: string | V2): string | V2 => typeof v === 'string' ? v : M(v);
  const compact: WhiteboxSpec = {
    ...spec, size, terrain, blocks,
    water: spec.water?.map(w => ({ pts: w.pts.map(M), level: r2(w.level * KVL(w.pts)) })),
    play: spec.play?.map(M),
    spawn: site(spec.spawn),
    strongholds: spec.strongholds.map(s => site(s, minArena)),
    guards: spec.guards.map(s => site(s)),
    entries: spec.entries.map(s => site(s)),
    caches: spec.caches.map(s => site(s, 10)),
    exit: site(spec.exit),
    extras: spec.extras?.map(s => site(s, 8)),
    routes: spec.routes.map(rt => ({ ...rt, via: rt.via.map(via) })),
    sights: spec.sights.map(st => ({ ...st, from: via(st.from) })),
    views: spec.views.map(v => ({
      ...v,
      ...(v.eye ? { eye: [r2(v.eye[0] * k), r2(v.eye[1] * k), r2(v.eye[2] * k)] as V3 } : {}),
      ...(v.look ? { look: [r2(v.look[0] * k), r2(v.look[1] * kv), r2(v.look[2] * k)] as V3 } : {}),
    })),
  };

  /** 落在某件体块占地上（放宽 1.5 m）的点跟着那件走：挂在门楣上的幡、塔顶的烟 */
  const attach = (p: V2): V2 | null => {
    for (const g of placed) {
      for (const i of g.indices) {
        const b = spec.blocks[i];
        const dx = p[0] - b.at[0], dz = p[1] - b.at[1];
        let hit: boolean;
        if (b.kind === 'cyl') hit = Math.hypot(dx, dz) <= b.size[0] + 1.5;
        else {
          const c = Math.cos((b.rot ?? 0) * DEG), sn = Math.sin((b.rot ?? 0) * DEG);
          hit = Math.abs(dx * c - dz * sn) <= b.size[0] / 2 + 1.5 && Math.abs(dx * sn + dz * c) <= b.size[1] / 2 + 1.5;
        }
        if (hit) return [r2(g.to[0] + p[0] - g.from[0]), r2(g.to[1] + p[1] - g.from[1])];
      }
    }
    return null;
  };
  const mapper: CompactMapper = {
    k, kv, point: M, scaleAt: S,
    point3: p => {
      const to = attach([p[0], p[2]]) ?? M([p[0], p[2]]);
      return [to[0], height([p[0], p[2]], p[1], to), to[1]];
    },
    height: (p, y) => height(p, y),
  };
  return { spec: compact, mapper, dropped };
}
