import type { TerrainOp, V2, WbBlock, WbMat, WhiteboxSpec } from '../whitebox/types';
import { Kit } from './kit';
import { inPoly, moduleById } from './modules';
import { pinnedCrack } from './active';
import { crackKinds, rngOf, type CrackKind, type PlacedRoom, type Rng, type RoomCrack, type RoomFragment, type RoomGate, type RoomTheme } from './types';

/**
 * 房间链生成器：按图号和随机种子拼一关。
 *   起点小院 → 战斗房 ×3 →（补给站 → 精英房）→ 出口院，房间沿东西向排开、南北错位，中间是十几米的夹道；
 *   其中两条夹道加长，北墙或南墙上各开一道金色裂缝，后面是挑战房（地窟：守陵 / 破瓮 / 点灯；天井：追贡——一关两条、不重样）。
 * 做法：整张图先是一整块岩台地（高 wall 米），房间和夹道是从台地里挖出来的——四面都是崖壁，不靠空气墙；
 * 输出白盒（WhiteboxSpec）+ 房间表（rooms）：编译、探针、导航、装点照旧，结界 / 裂缝 / 商店的运行时读房间表（runtime.ts）。
 */

export interface StageRecipe {
  theme: RoomTheme;
  /** 岩台地（房间四面的崖壁）有多高 */
  wall: number;
  /** 地面和崖的材质 */
  floor: WbMat;
  rock: WbMat;
  /**
   * 主线上的房间，按顺序：module 给几个候选就随机挑一个（同一关里已经出过的先不挑，免得一关两间一样的房）；site = 这间打哪场仗的名字，
   * reward = 清场宝箱（缺省：精英房 weapon:min=1，其余 scroll）；波次按模块出（rooms/play.ts）。不打仗的房间（起点、补给站、出口）不写 site
   */
  rooms: { module: string[]; site?: string; reward?: string }[];
  /**
   * 这张图的名字、母题、氛围一句话、太阳（方位 / 仰角）和风向：光影雾（redo/maps.ts 的 look）、特效、天气都是照这一句调的。
   * 2026-12-11 以前借这张图手写大图的同名字段，手写大图删了以后搬到这里
   */
  look: { name: string; motif: string; mood: string; sun: { azimuth: number; elevation: number }; wind: V2 };
}

/** 第一章各图的配方。据点名字、奖励和顺序沿用从前手写大图的（波次强度是照这个顺序往上排的），最后一间是这张图的高潮（精英场），前面放补给站 */
export const RECIPES: Record<string, StageRecipe> = {
  '1-1': {
    theme: 'gobi', wall: 10, floor: 'gravel', rock: 'rock',
    rooms: [
      { module: ['start-yard'] },
      { module: ['gravel-camp', 'karez-trench', 'dune-ridge'], site: '黑戈壁砾石滩', reward: 'weapon:beam' },
      { module: ['yardang-field', 'buried-roofs', 'dune-ridge'], site: '雅丹石阵', reward: 'pet' },
      { module: ['beacon-fort', 'karez-trench', 'gravel-camp'], site: '烽燧台地', reward: 'weapon:swarm:1' },
      { module: ['supply-yard'] },
      { module: ['caravan-basin'], site: '驼队残骸营地', reward: 'scroll' },
      { module: ['exit-yard'] },
    ],
    look: {
      name: '古道穿越戈壁', motif: '开阔',
      mood: '破晓后一小时，迎着朝阳向东赶路：长影朝玩家倒过来，烽燧狼烟逆光直上，东边天际压着将来的沙暴。',
      sun: { azimuth: 102, elevation: 19 }, wind: [-0.82, 0.57],
    },
  },
  '1-2': {
    theme: 'yardang', wall: 12, floor: 'gravel', rock: 'rock',
    rooms: [
      { module: ['start-yard'] },
      { module: ['yardang-field', 'dune-ridge', 'karez-trench'], site: '河口三叉', reward: 'weapon' },
      { module: ['buried-roofs', 'yardang-field'], site: '屋脊之海', reward: 'scroll' },
      { module: ['well-plaza', 'beacon-fort', 'karez-trench'], site: '岩拱门', reward: 'upgrade' },
      { module: ['supply-yard'] },
      { module: ['stupa-plaza'], site: '塔尖广场', reward: 'weapon:min=1' },
      { module: ['exit-yard'] },
    ],
    look: {
      name: '雅丹迷城', motif: '收紧',
      mood: '起风的上午，太阳在前进方向右前方：扬沙贴着河道往前流、逆光发亮，岩墙一面暖橙一面冷紫，塔尖和岩拱是沙雾里的剪影。',
      sun: { azimuth: 120, elevation: 42 }, wind: [1, 0],
    },
  },
  '1-3': {
    theme: 'city', wall: 9, floor: 'stone', rock: 'earth',
    rooms: [
      { module: ['start-yard'] },
      { module: ['buried-roofs', 'well-plaza'], site: '灌沙城门', reward: 'scroll' },
      { module: ['ruin-street'], site: '三路长街', reward: 'weapon' },
      { module: ['well-plaza', 'buried-roofs'], site: '集市井台', reward: 'scroll' },
      { module: ['supply-yard'] },
      { module: ['temple-court'], site: '寺院前庭', reward: 'weapon:min=1' },
      { module: ['exit-yard'] },
    ],
    look: {
      name: '沉沙古城', motif: '城市 · 三层并行',
      mood: '午后高日：街巷里是又深又冷的影，沙瀑从墙头倾进城里发亮；寺塔始终立在天际线上。',
      sun: { azimuth: 315, elevation: 48 }, wind: [0.71, 0.71],
    },
  },
  '1-A': {
    theme: 'cliff', wall: 13, floor: 'gravel', rock: 'rock',
    rooms: [
      { module: ['start-yard'] },
      { module: ['gravel-camp', 'karez-trench'], site: '河洲驼队', reward: 'upgrade' },
      { module: ['yardang-field', 'well-plaza', 'dune-ridge'], site: '大佛窟前', reward: 'weapon' },
      { module: ['beacon-fort', 'karez-trench', 'gravel-camp'], site: '西崖窟檐', reward: 'scroll' },
      { module: ['supply-yard'] },
      { module: ['stupa-plaza', 'temple-court'], site: '崖顶塔院', reward: 'weapon:min=1' },
      { module: ['exit-yard'] },
    ],
    look: {
      name: '千佛崖', motif: '竖向分层',
      mood: '午后斜阳从西南照过来，把千佛崖照成一面金壁；崖脚的河床还在冷影里，寺塔的塔尖是全场最亮的一点。',
      sun: { azimuth: 165, elevation: 33 }, wind: [0.94, 0.34],
    },
  },
};

/** 拼好的一关里、白盒之外运行时要用的东西（挂在 spec.rooms 上） */
export interface RoomsLayout {
  seed: number;
  theme: RoomTheme;
  wall: number;
  rooms: PlacedRoom[];
  gates: RoomGate[];
  /** 金色裂缝（一关两条，按主线上的先后排） */
  cracks: RoomCrack[];
  /** 补给站：商人摆在哪、面朝哪（度，0 = +Z） */
  camp: { at: V2; yaw: number } | null;
  /** 旗幡（杆脚）和烟（起点，带高度） */
  banners: V2[];
  smokes: [number, number, number][];
  /** 主线依次经过的点（出生 → 各房间的净路 → 出口） */
  lane: V2[];
}

const DEG = Math.PI / 180;
const r2 = (v: number): number => Math.round(v * 100) / 100;
const rnd = (r: Rng, a: number, b: number): number => a + r() * (b - a);
const pick = <T>(r: Rng, a: readonly T[]): T => a[Math.floor(r() * a.length)];

/** 片段 → 世界：先（可选）南北镜像，再绕原点转 rot 度（俯视逆时针，同 WbBlock.rot），再平移到 at */
interface Xf { at: V2; rot: number; mirror: boolean }
const xfPoint = (t: Xf, p: V2): V2 => {
  const z = t.mirror ? -p[1] : p[1], c = Math.cos(t.rot * DEG), s = Math.sin(t.rot * DEG);
  return [r2(t.at[0] + p[0] * c + z * s), r2(t.at[1] - p[0] * s + z * c)];
};
const xfRot = (t: Xf, rot: number | undefined): number => (t.mirror ? -(rot ?? 0) : rot ?? 0) + t.rot;
function xfOp(t: Xf, o: TerrainOp): TerrainOp {
  const c = structuredClone(o) as TerrainOp & { at?: V2; pts?: V2[]; rot?: number; side?: 1 | -1; keep?: { at: V2; r: number }[] };
  if (c.at) c.at = xfPoint(t, c.at);
  if (c.pts) c.pts = c.pts.map(p => xfPoint(t, p));
  if (c.keep) c.keep = c.keep.map(k => ({ ...k, at: xfPoint(t, k.at) }));
  if (o.op === 'mound' || o.op === 'drift') c.rot = xfRot(t, c.rot);
  if (o.op === 'ridge' && t.mirror) c.side = (-(c.side ?? 1)) as 1 | -1;
  return c;
}
const xfBlock = (t: Xf, b: WbBlock): WbBlock => ({ ...b, at: xfPoint(t, b.at), ...(b.kind === 'box' || b.rot !== undefined ? { rot: xfRot(t, b.rot) } : {}) });

/** 开打线离入口结界多远（m）：结界在夹道里离房间口 1.5 m，所以是进房间 6.5 m */
const TRIGGER_DEPTH = 8;

/** 多边形只留「从 at 沿 dir 往前 depth 米以外」的那一半（Sutherland–Hodgman，对半平面裁一刀） */
function clipBeyond(poly: readonly V2[], at: V2, dir: V2, depth: number): V2[] {
  const side = (p: V2): number => (p[0] - at[0]) * dir[0] + (p[1] - at[1]) * dir[1] - depth;
  const out: V2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], sa = side(a), sb = side(b);
    if (sa >= 0) out.push(a);
    if ((sa >= 0) !== (sb >= 0)) { const t = sa / (sa - sb); out.push([r2(a[0] + (b[0] - a[0]) * t), r2(a[1] + (b[1] - a[1]) * t)]); }
  }
  return out;
}

export function generateStage(id: string, seed: number): WhiteboxSpec & { rooms: RoomsLayout } {
  const recipe = RECIPES[id];
  if (!recipe) throw new Error(`[rooms] ${id} 没有配方`);
  const r = rngOf((seed ^ 0x9e3779b9) >>> 0 || 1);
  const { theme, wall } = recipe;

  // ── 每间房搭片段 ──
  const used = new Set<string>();
  const frags: RoomFragment[] = recipe.rooms.map((slot, i) => {
    const free = slot.module.filter(m => !used.has(m));
    const id = pick(r, free.length ? free : slot.module);
    used.add(id);
    return moduleById(id).build({ r, theme, index: i });
  });
  // 裂缝开在哪几条夹道上：精英房之前、每间战斗房后面那条夹道里不重复地挑（主线必经）。各考什么按种子抽（types.ts 的 crackKinds）
  const combat = recipe.rooms.map((s, i) => (s.site ? i : -1)).filter(i => i >= 0);
  const kinds = crackKinds(seed, pinnedCrack() as CrackKind | null);
  const cand = combat.slice(0, -1);
  for (let i = cand.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [cand[i], cand[j]] = [cand[j], cand[i]]; }
  const afters = cand.slice(0, kinds.length).sort((a, b) => a - b);
  /** 一条裂缝一间挑战房：after = 开在第几间房后面的夹道上；len = 那条夹道多长（挑战房横在夹道一侧的岩体里，夹道要比它宽出 5 m） */
  const vaults = afters.map((after, k) => {
    const kind = kinds[k], f = moduleById(kind === 'chase' ? 'tribute-run' : 'crypt').build({ r, theme, index: frags.length + k });
    const zs = f.outline.map(p => p[1]);
    return { after, kind, f, len: Math.max(34, Math.ceil(Math.max(...zs) - Math.min(...zs) + 5)), spot: null as { at: V2; side: 1 | -1 } | null, xf: null as Xf | null };
  });

  // ── 沿东西向排开 ──
  const span = (f: RoomFragment): { x0: number; x1: number; z0: number; z1: number } => {
    const xs = f.outline.map(p => p[0]), zs = f.outline.map(p => p[1]);
    return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
  };
  const xfs: Xf[] = [];
  const corridors: { pts: V2[]; from: number }[] = [];
  let x = 0, gateZ = 0;
  frags.forEach((f, i) => {
    const mirror = r() < 0.5, zi = mirror ? -f.gateIn[1] : f.gateIn[1];
    const t: Xf = { at: [r2(x - f.gateIn[0]), r2(gateZ - zi)], rot: 0, mirror };
    xfs.push(t);
    const out = xfPoint(t, f.gateOut);
    if (i === frags.length - 1) return;
    // 夹道：带裂缝的那条 34–41 m（挑战房夹在两间房之间的岩体里，夹道比它宽出 5 m），直的 10–13 m；将近一半的夹道斜着走（下一间南北错开 4–9 m，
    // 斜段占满全长：拐急了两段平行的夹道只在拐角搭上一点，净宽就没了）
    const vault = vaults.find(v => v.after === i), bent = !vault && r() < 0.45;
    const len = vault ? vault.len : bent ? r2(rnd(r, 14, 18)) : r2(rnd(r, 10, 13));
    const dz = bent ? r2(rnd(r, 4, len * 0.5) * (r() < 0.5 ? 1 : -1)) : 0;
    const a: V2 = [out[0] - 4, out[1]], b: V2 = [out[0] + len + 4, r2(out[1] + dz)];
    const pts: V2[] = dz === 0 ? [a, b] : [a, [r2(out[0] + 2), out[1]], [r2(out[0] + len - 2), b[1]], b];
    corridors.push({ pts, from: i });
    if (vault) vault.spot = { at: [r2(out[0] + len / 2), out[1]], side: r() < 0.5 ? 1 : -1 };
    x = out[0] + len;
    gateZ = out[1] + dz;
  });

  // 挑战房：贴在裂缝夹道的北侧或南侧，入口朝着夹道（片段的入口在本地 −X：朝北开转 −90°，朝南开转 90°）
  const SIDE_LEN = 9;
  for (const v of vaults) {
    const cs = v.spot;
    if (!cs) continue;
    // side = 1：挑战房在南（+z），入口（本地 −X）要指向北 → 本地 +X 指向南 = (0, 1) = (cos θ, −sin θ) → θ = −90
    const rot = cs.side > 0 ? -90 : 90, gx = Math.abs(v.f.gateIn[0]);
    v.xf = { at: [cs.at[0], r2(cs.at[1] + cs.side * (4.5 + SIDE_LEN + gx))], rot, mirror: false };
  }
  const built = vaults.filter((v): v is typeof v & { spot: { at: V2; side: 1 | -1 }; xf: Xf } => !!v.spot && !!v.xf);

  // ── 画布：四周留 44 m 岩体，整体平移到正坐标 ──
  const MARGIN = 44;
  const all: V2[] = frags.flatMap((f, i) => f.outline.map(p => xfPoint(xfs[i], p)));
  for (const v of built) all.push(...v.f.outline.map(p => xfPoint(v.xf, p)));
  const minX = Math.min(...all.map(p => p[0])), maxX = Math.max(...all.map(p => p[0]));
  const minZ = Math.min(...all.map(p => p[1])), maxZ = Math.max(...all.map(p => p[1]));
  const shift: V2 = [r2(MARGIN - minX), r2(MARGIN - minZ)];
  const size: V2 = [Math.ceil(maxX - minX + MARGIN * 2), Math.ceil(maxZ - minZ + MARGIN * 2)];
  const mv = (p: V2): V2 => [r2(p[0] + shift[0]), r2(p[1] + shift[1])];
  for (const t of xfs) t.at = mv(t.at);
  for (const v of built) { v.xf.at = mv(v.xf.at); v.spot.at = mv(v.spot.at); }
  for (const c of corridors) c.pts = c.pts.map(mv);

  // ── 地形：岩台地 → 挖房间 → 挖夹道 → 各房间自己的大件 ──
  const terrain: TerrainOp[] = [
    { op: 'base', h: wall, mat: recipe.rock },
    { op: 'noise', amp: 3.4, scale: 36, seed: (seed % 9973) + 3 },
  ];
  const placed: { f: RoomFragment; t: Xf; outline: V2[] }[] = frags.map((f, i) => ({ f, t: xfs[i], outline: f.outline.map(p => xfPoint(xfs[i], p)) }));
  for (const v of built) placed.push({ f: v.f, t: v.xf, outline: v.f.outline.map(p => xfPoint(v.xf, p)) });
  // 台地顶上的孤丘：崖沿后面起几座高低不一的岩丘，站在房间里抬头看天际线不是一条平线
  for (let k = 0; k < placed.length * 4; k++) {
    const p: V2 = [r2(rnd(r, 10, size[0] - 10)), r2(rnd(r, 10, size[1] - 10))];
    if (placed.some(q => inPoly(p, q.outline) || q.outline.some(v => Math.hypot(v[0] - p[0], v[1] - p[1]) < 9))) continue;
    if (corridors.some(c => c.pts.some(v => Math.hypot(v[0] - p[0], v[1] - p[1]) < 14))) continue;
    terrain.push({ op: 'mound', at: p, r: [r2(rnd(r, 9, 18)), r2(rnd(r, 5, 9))], h: r2(rnd(r, 3, 8)), rot: Math.round(rnd(r, 0, 180)), shape: r() < 0.5 ? 'mesa' : 'yardang', flat: 0.72, mat: recipe.rock, mode: 'add' });
  }
  for (const q of placed) terrain.push({ op: 'poly', pts: q.outline, h: 0, edge: 1, mode: 'set', mat: q.f.floor });
  for (const c of corridors) terrain.push({ op: 'ramp', pts: c.pts, hs: c.pts.map(() => 0), half: 4.5, edge: 1, mode: 'min', mat: recipe.floor });
  const cracks: RoomCrack[] = [];
  const alt: WhiteboxSpec['routes'] = [];
  built.forEach((v, k) => {
    const cs = v.spot, vt = v.xf, room = v.f.vault!, w = (p: V2): V2 => xfPoint(vt, p);
    const mouth: V2 = [cs.at[0], r2(cs.at[1] + cs.side * 4.5)], door = w(v.f.gateIn);
    // 侧洞：从夹道的墙根通到挑战房门口，宽 6 m
    terrain.push({ op: 'ramp', pts: [[cs.at[0], cs.at[1]], [door[0], r2(door[1] + cs.side * 3)]], hs: [0, 0], half: 3, edge: 0.8, mode: 'min', mat: 'stone' });
    const enter = w(room.enter), chest = w(room.chest);
    cracks.push({
      id: k + 1, kind: v.kind, roofed: !room.open,
      at: [mouth[0], r2(mouth[1] + cs.side * 1.2)], dir: [0, cs.side], width: 6, room: frags.length + k, enter, chest, site: `V${k + 1}`,
      door, mobs: v.f.entries.map(e => w(e.at)),
      ...(room.track ? { track: room.track.map(w) } : {}), ...(room.runner ? { runner: w(room.runner) } : {}), ...(room.escape ? { escape: w(room.escape) } : {}),
    });
    alt.push({ id: `vault-${k + 1}`, name: `金色裂缝 → ${v.f.name}`, kind: 'alt', via: [cs.at, enter, chest] });
  });
  // 各房间的大件。风积沙（drift）统一放到最后：它从第一枚 drift 执行时的地面算起，后面的房间要是还有没挖的洼地，沙垄会在洼底垫出一个台子
  const feats = placed.flatMap(q => q.f.terrain.map(o => xfOp(q.t, o)));
  terrain.push(...feats.filter(o => o.op !== 'drift'), ...feats.filter(o => o.op === 'drift'));

  // ── 体块：各房间的摆件 + 每间房入口外的门 ──
  const blocks: WbBlock[] = placed.flatMap(q => q.f.blocks.map(b => xfBlock(q.t, b)));
  const gateKit = new Kit('门·');
  const gates: RoomGate[] = [];
  corridors.forEach(c => {
    // 一条夹道一道门（景，框住下一间房）：立在夹道最长那一段的中间（斜着走的夹道，门跟着斜；带裂缝的长夹道立在靠后四分之一处，裂缝在门前面）
    const next = c.from + 1, k = c.pts.length === 2 ? 0 : 1, a = c.pts[k], b = c.pts[k + 1];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, d: V2 = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    const t = vaults.some(v => v.after === c.from) ? 0.78 : 0.5, at: V2 = [r2(a[0] + (b[0] - a[0]) * t), r2(a[1] + (b[1] - a[1]) * t)];
    // 门柱那根轴（体块的本地 X = (cos rot, −sin rot)）垂直于夹道走向
    const rot = Math.round(Math.atan2(-d[0], -d[1]) / DEG);
    // 城门放大一档：门洞净宽 6.2 m（斜着立的门墩在半米格上还要吃掉半格，原尺寸 5.4 m 的门洞量出来不到 4 m）
    blocks.push(...(theme === 'city' ? gateKit.gateway(at, rot, 1.15) : gateKit.timberGate(at, rot)));
    // 结界不立在门上，立在夹道两头（离房间口 1.5 m）：仗关在房间里，夹道不是藏身处。夹道两头那一小段都是东西向的
    const p0 = c.pts[0], p1 = c.pts[c.pts.length - 1];
    gates.push({ at: [r2(p0[0] + 1.5), p0[1]], dir: [-1, 0], width: 12, room: c.from, side: 'out' }, { at: [r2(p1[0] - 1.5), p1[1]], dir: [1, 0], width: 12, room: next, side: 'in' });
  });

  // ── 点位 ──
  const rooms: PlacedRoom[] = [];
  const strongholds: WhiteboxSpec['strongholds'] = [], entries: WhiteboxSpec['entries'] = [];
  const lane: V2[] = [];
  let spawn: V2 = [MARGIN, size[1] / 2], exit: V2 = [size[0] - MARGIN, size[1] / 2];
  let camp: RoomsLayout['camp'] = null;
  const banners: V2[] = [], smokes: [number, number, number][] = [];
  placed.forEach((q, i) => {
    const slot = recipe.rooms[i], world = (p: V2): V2 => xfPoint(q.t, p);
    const room: PlacedRoom = { index: i, module: q.f.module, name: q.f.name, kind: q.f.kind, outline: q.outline, center: world([0, 0]) };
    if (q.f.arena && slot?.site) {
      const sid = String(strongholds.length + 1), at = world(q.f.arena.at);
      strongholds.push({ id: sid, name: slot.site, at, r: q.f.arena.r, note: `${q.f.name}（房间 ${i}）` });
      room.site = sid;
      room.title = slot.site;
      room.chest = at;
      const seal = gates.find(g => g.room === i && g.side === 'in');
      room.trigger = seal ? clipBeyond(q.outline, seal.at, seal.dir, TRIGGER_DEPTH) : q.outline;
      q.f.entries.forEach((e, k) => entries.push({ id: `N${i}-${k + 1}`, name: e.name, at: world(e.at), mode: e.mode, ...(e.from ? { from: world(e.from) } : {}) }));
    }
    if (q.f.spawn) spawn = world(q.f.spawn);
    if (q.f.exit) exit = world(q.f.exit);
    if (q.f.camp) {
      // 商店的朝向（Loot.spawnShop：门面朝 (sin yaw, cos yaw)）：从货摊背后指向 camp
      const at = world(q.f.camp), back = world(q.f.campBack ?? [q.f.camp[0], q.f.camp[1] - 6]);
      camp = { at, yaw: r2(Math.atan2(at[0] - back[0], at[1] - back[1])) };
    }
    for (const b of q.f.banners ?? []) banners.push(world(b));
    for (const s of q.f.smokes ?? []) { const p = world(s.at); smokes.push([p[0], s.y, p[1]]); }
    rooms.push(room);
    // 主线依次经过打仗的房间的：净路第一个拐点 → 场地点 → 第二个拐点（净路两侧 3.4 m 不摆东西）。
    // 不打仗的房间（小院、补给站、出口院）不设点——摆件是手摆的，让探针自己找路穿过去
    if (i < frags.length && q.f.arena && slot?.site) lane.push(world(q.f.lane[1]), world(q.f.arena.at), world(q.f.lane[2]));
  });
  const hand = id;   // 氛围 / 太阳 / 风沿用这张图手写白盒的（光影雾配置是照它调的），取图时由 index.ts 填
  const spec: WhiteboxSpec & { rooms: RoomsLayout } = {
    id: hand, name: id, motif: '房间链', mood: '',
    size, sun: { azimuth: 100, elevation: 30 }, wind: [1, 0],
    terrain, blocks,
    spawn: { id: 'S', name: '出生 · 驿站小院', at: spawn, yaw: 90 },
    strongholds, guards: [], entries, caches: [],
    exit: { id: 'E', name: '出口祭坛', at: exit },
    // 补给站的商人和货摊由房间运行时摆（rooms/runtime.ts 读 rooms.camp）：不走场景文档的补给营——那一套是首领关门外营地的（安全区、「进入主战区迎战首领」的提示）
    extras: [],
    routes: [{ id: 'main', name: '主线：一间一间打过去', kind: 'main', via: ['S', ...lane.map((p): string | V2 => strongholds.find(s => s.at[0] === p[0] && s.at[1] === p[1])?.id ?? p), 'E'] }, ...alt],
    sights: [],
    views: [{ name: 'concept', title: '斜俯瞰', eye: [size[0] / 2, Math.max(size[0], size[1]) * 0.5, size[1] + size[0] * 0.3], look: [size[0] / 2, 0, size[1] / 2], fov: 40 }],
    rooms: { seed, theme, wall, rooms, gates, cracks, camp, banners, smokes, lane },
  };
  return spec;
}
