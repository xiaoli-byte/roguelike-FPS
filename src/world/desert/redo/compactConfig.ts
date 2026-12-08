import type { CompactMapper } from '../whitebox/compact';
import type { TerrainOp, V2 } from '../whitebox/types';
import type { RedoFx } from './fx';
import type { RedoMapConfig } from './maps';

/**
 * 地图压缩（whitebox/compact.ts）之后，把按原坐标写的每图配置换算过去：maps.ts 的远景地标 / 中景地形环 / 流沙 / 铺地，
 * fxMaps.ts 的烟、尘卷风、流沙带、旗幡、沙瀑、浮尘。不压的图（mapper.k = 1）原样返回。
 */
const V3 = (p: readonly number[]): [number, number, number] => [p[0], p[1], p[2]];

export function mapConfig(c: RedoMapConfig, m: CompactMapper): RedoMapConfig {
  if (m.k === 1 && m.kv === 1) return c;
  const pt = (p: V2): V2 => m.point(p);
  /** 中景地形环的图章：位置跟着图缩（离可玩区近了、更围得住），大小和高度不变 */
  const outerOp = (o: TerrainOp): TerrainOp => {
    const out = structuredClone(o) as TerrainOp & { at?: V2; pts?: V2[] };
    if (out.at) out.at = pt(out.at);
    if (out.pts) out.pts = out.pts.map(pt);
    return out;
  };
  return {
    ...c,
    // 远景地标：位置跟着缩，件也按同一比例缩——从图里看过去张角不变（1-1 的远景坐佛）
    far: c.far?.map(f => ({ ...f, at: pt(f.at), scale: f.scale * m.k, ...(f.sink !== undefined ? { sink: f.sink * m.k } : {}), ...(f.mound ? { mound: { r: f.mound.r * m.k, h: f.mound.h * m.kv } } : {}) })),
    outer: c.outer && { ...c.outer, ops: c.outer.ops.map(outerOp) },
    quicksand: c.quicksand?.map(q => ({ at: pt(q.at), r: Math.max(Math.min(q.r, 3.5), q.r * m.scaleAt(q.at)) })),
    paving: c.paving?.map(p => {
      const a = pt([p.rect[0], p.rect[1]]), b = pt([p.rect[2], p.rect[3]]);
      return { ...p, rect: [a[0], a[1], b[0], b[1]] };
    }),
  };
}

export function mapFx(fx: RedoFx | undefined, m: CompactMapper): RedoFx | undefined {
  if (!fx || (m.k === 1 && m.kv === 1)) return fx;
  const pt = (p: readonly number[]): V2 => m.point([p[0], p[1]]);
  const p3 = (p: readonly number[]): [number, number, number] => m.point3(V3(p));
  return {
    ...fx,
    ridges: fx.ridges && { ...fx.ridges, skip: fx.ridges.skip?.map(s => ({ at: pt(s.at), r: s.r * m.k })) },
    extraRidges: fx.extraRidges?.map(r => ({ ...r, points: r.points.map(pt) })),
    smoke: fx.smoke?.map(s => ({ ...s, origin: p3(s.origin) })),
    devils: fx.devils?.map(d => ({ ...d, path: d.path.map(pt) })),
    falls: fx.falls?.map(f => ({ ...f, top: p3(f.top), ...(f.bottom !== undefined ? { bottom: f.bottom * m.kv } : {}) })),
    drift: fx.drift?.map(d => ({ ...d, center: pt(d.center), ...(d.size ? { size: [d.size[0] * m.k, d.size[1] * m.k] as V2 } : {}) })),
    banners: fx.banners?.map(b => ({ ...b, at: b.at.length === 2 ? pt(b.at) : p3(b.at) })),
    motes: fx.motes?.map(mt => ({ ...mt, center: p3(mt.center) })),
    // 鸟在 80 m 外的高处：只换算水平位置，高度不动
    birds: fx.birds?.map(b => { const c = pt([b.center[0], b.center[2]]); return { ...b, center: [c[0], b.center[1], c[1]] as [number, number, number] }; }),
    driftOptions: fx.driftOptions && { ...fx.driftOptions, avoid: fx.driftOptions.avoid?.map(a => { const c = pt([a.x, a.z]); return { x: c[0], z: c[1], r: a.r * m.k }; }) },
  };
}
