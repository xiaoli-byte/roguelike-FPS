import * as THREE from 'three';
import type { DesertPart, Rgb } from './spec';

/**
 * 地面散布（level-art.md「细节」；照第一章构图概念图的近景：压暗的砾石路肩、枯草一丛丛、碎石、古道上的两道车辙）。
 *   - 枯草：一丛 7 片细叶，根暗梢亮（干草的土黄），顶点着色器里随风摆；
 *   - 碎石：低多边形的小石块（0.08–0.5 m），几种灰褐 / 赭色；
 *   - 路面：沿每条路贴地的一条带，乘法混合压暗——中间两道车辙、两边一溜砾石路肩（断断续续，不是两条直线）。
 * 草和石按 96 m 一块分组（每块每样一个实例网格，看不见的块整块剔掉），离镜头 70–90 m 以外缩没（远处是几个像素的细点，会闪）。
 * 背光面补一点自发光（场景里没有给标准材质的环境光，同 banners.ts）。
 */
export interface ScatterSurface {
  /** 渲染高度（地形网格） */
  height(x: number, z: number): number;
  /** 这一点的地面（白盒材质名：sand / dune / gravel / road / mud / rock / earth / stone …）；null = 不放（压在体块下、水里、图外） */
  kind(x: number, z: number): string | null;
}

export interface ScatterRoad {
  pts: [number, number][];
  /** 路面半宽（m） */
  half: number;
}

/** 物件占地：盒（中心、半宽 hx / 半深 hz、俯视逆时针转角，度）或圆（round：半径 hx） */
export interface ScatterSkirt {
  x: number;
  z: number;
  hx: number;
  hz: number;
  rot: number;
  round?: boolean;
}

export interface GroundScatterOptions {
  /** 散布范围 [x0, z0, x1, z1] */
  bounds: [number, number, number, number];
  roads: ScatterRoad[];
  wind: [number, number];
  /** 枯草密度（丛 / m²，按地面材质；没写的 = 0） */
  grass?: Partial<Record<string, number>>;
  /** 碎石密度（块 / m²） */
  pebbles?: Partial<Record<string, number>>;
  /** 灌丛（骆驼刺、红柳）：现成的件按密度实例化（public/assets/props/<asset>.glb），路肩上加 shoulder 的密度 */
  shrubs?: { asset: string; density: Partial<Record<string, number>>; shoulder?: number; scale?: [number, number]; /** 件脚下额外的密度（丛 / m²） */ skirt?: number; /** 件在 scale = 1 时的高度（m，只用来算影子），缺省 0.6 */ height?: number }[];
  /** 路肩：路边多宽算路肩（m），路肩上额外加的草 / 石密度 */
  shoulder?: { width: number; grass: number; pebbles: number };
  /** 这些圆里密度减半（据点场地中心：交战区不要满地碎东西） */
  calm?: { x: number; z: number; r: number }[];
  /**
   * 盖了顶的室内（房间链的地窟，[x, z] 多边形）：不长枯草、灌丛、芦苇，碎石照撒（洞顶掉下来的碎渣），
   * 草石的贴地影子不画（影子是按太阳方向倒的，洞里没有太阳）
   */
  indoor?: [number, number][][];
  /**
   * 聚散（2026-11-30，level-art.md「聚散有致：物件成簇摆，簇间留空，不均匀撒点」）：0 = 均匀撒（原来的样子），1 = 一片密一片空。
   * 草、碎石、石块簇、灌丛各用一张低频噪声（尺度不同、互相错开），密度乘 0.12–2.2。缺省 0.85
   */
  clump?: number;
  /**
   * 石块簇（簇 / 100 m²，按地面材质）：一簇 = 一块 0.4–0.7 m 宽的扁石带着 3–8 块小石，簇的位置也按噪声成片。
   * 石块没有碰撞（最高 0.25 m，迈得过去）；再大的石头要挡路，写在白盒里
   */
  stones?: Partial<Record<string, number>>;
  /** 物件的占地（墙、车、石、台）：脚下一圈加碎石、枯草、石块簇，盖住件和地面的接缝（level-art.md「物件和地面的接缝用碎石、草…盖住」） */
  skirts?: ScatterSkirt[];
  /** 裙边：离占地多远算脚下（m），圈里额外加的草 / 碎石密度（个 / m²）、石块簇（簇 / 100 m²） */
  skirt?: { width: number; grass: number; pebbles: number; stones: number };
  /**
   * 草和石的影子（贴地的软椭圆，乘法混合）：dir = 影子倒向（网页 XZ 单位向量，背着太阳），elevation = 太阳仰角（度）。
   * 草石太小，进不了实时阴影；低太阳角下概念图里每丛草、每块石头都拖着一道长影，地面的「笔触」一半是它。不给 = 不画
   */
  shadows?: { dir: [number, number]; elevation: number; tint?: Rgb; opacity?: number };
  /**
   * 芦苇（2026-11-29 自查：概念图 1-4 泉心机位，月牙泉岸边一圈带穗的芦苇丛）：只种在地面高度落在 band（世界 y）里的地方
   * ——水面上下一小段 = 浅水里和岸边那一圈。复用枯草的实例网格，放大成 1 m 多高、换黄绿色，不加绘制次数
   */
  reeds?: { density: number; band: [number, number]; scale?: number; color?: Rgb };
  /** 草丛整体缩放（缺省 1）：概念图近景的枯草丛 0.4–0.6 m 高、一丛丛很显眼（2026-11-28） */
  grassScale?: number;
  /** 枯草颜色：根、梢（sRGB） */
  grassColor?: [Rgb, Rgb];
  pebbleColors?: Rgb[];
  /** 车辙 + 路肩压暗带；false = 不要 */
  ruts?: boolean;
  /** 车辙 / 路肩压暗的颜色（sRGB，乘到地面上） */
  rutTint?: Rgb;
  seed?: number;
  low?: boolean;
}

const TILE = 96;
const AMBIENT = 0.42;
/**
 * 碎石的自发光只给草的一半：自发光不管有没有被挡住都一样亮，阴影里的石头会比旁边背光的地面还亮，
 * 读成一块块浅色的东西（2026-12-09 走查：近处的大石块像没上材质的占位）
 */
const PEBBLE_AMBIENT = AMBIENT * 0.5;

/** 点在多边形（[x, z] 顶点）里 */
function insidePoly(poly: readonly (readonly [number, number])[], x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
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

function hash2(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
/** 值噪声 0..1 */
function vnoise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed), c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * ux + (c + (d - c) * ux - a - (b - a) * ux) * uz;
}

/** 影子片：本地 x ∈ [0, 1] 是影子从脚下往外倒的方向，z ∈ [−0.5, 0.5] 是宽 */
function shadowGeometry(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.5, 0, 0, 0.5, 1, 0, 0.5, 1, 0, -0.5], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, -1, 0, 1, 1, 1, 1, -1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

const SHADOW_VERTEX = /* glsl */ `
varying vec2 vUv;
varying vec3 vWorld;
void main() {
  vUv = uv;
  vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const SHADOW_FRAGMENT = /* glsl */ `
uniform vec3 uTint;
uniform float uOpacity;
varying vec2 vUv;
varying vec3 vWorld;
void main() {
  // 脚下最实、往外渐淡，两侧软边；影子头是圆的
  float along = vUv.x, across = abs(vUv.y);
  float body = (1.0 - smoothstep(0.35, 1.0, across)) * (1.0 - smoothstep(0.55, 1.0, along)) * smoothstep(0.0, 0.06, along);
  float a = body * (0.55 + 0.45 * (1.0 - along)) * uOpacity;
  a *= 1.0 - smoothstep(48.0, 66.0, distance(cameraPosition.xz, vWorld.xz));
  gl_FragColor = vec4(mix(vec3(1.0), uTint, a), 1.0);
}`;

/** 一丛枯草：20 根细丝从中心往外弯（矮、蓬、细，放大对比概念图：是一团干草丝，不是芦荟那样的宽叶），根部 0.5 倍色、梢 1.15 倍色（实例色再乘上去） */
function tuftGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], nrm: number[] = [];
  const r = rng(7);
  for (let i = 0; i < 20; i++) {
    const a = r() * Math.PI * 2, lean = 0.3 + r() * 0.6, w = 0.007 + r() * 0.007, h = 0.16 + r() * 0.26;
    const ox = Math.cos(a) * r() * 0.08, oz = Math.sin(a) * r() * 0.08;
    const px = -Math.sin(a) * w, pz = Math.cos(a) * w;
    const mx = ox + Math.cos(a) * lean * h * 0.45, mz = oz + Math.sin(a) * lean * h * 0.45;
    const tx = ox + Math.cos(a) * lean * h, tz = oz + Math.sin(a) * lean * h;
    // 两段：根 → 中（宽）→ 梢（尖），叶子往外弯
    const quad = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, wa: number, wb: number, ca: number, cb: number): void => {
      pos.push(ax - px * wa, ay, az - pz * wa, ax + px * wa, ay, az + pz * wa, bx + px * wb, by, bz + pz * wb);
      pos.push(ax - px * wa, ay, az - pz * wa, bx + px * wb, by, bz + pz * wb, bx - px * wb, by, bz - pz * wb);
      for (const c of [ca, ca, cb, ca, cb, cb]) col.push(c, c, c * 0.95);
      for (let k = 0; k < 6; k++) nrm.push(0, 1, 0);
    };
    quad(ox, 0, oz, mx, h * 0.55, mz, 1, 0.8, 0.72, 0.9);
    quad(mx, h * 0.55, mz, tx, h, tz, 0.8, 0.05, 0.85, 1.15);
  }
  // 两面都朝上受光：每个三角形反着再来一份（不用 DoubleSide，它会把背面法线翻成朝下）
  const n = pos.length / 9;
  for (let t = 0; t < n; t++) for (const v of [0, 2, 1]) {
    const k = t * 3 + v;
    pos.push(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]);
    col.push(col[k * 3], col[k * 3 + 1], col[k * 3 + 2]);
    nrm.push(0, 1, 0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** 小石块：二十面体顶点随机推拉、压扁，平面着色 */
function pebbleGeometry(seed: number): THREE.BufferGeometry {
  const base = new THREE.IcosahedronGeometry(1, 0);
  const r = rng(seed);
  const p = base.getAttribute('position');
  const key = (x: number, y: number, z: number): string => `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
  const offs = new Map<string, number>();
  for (let i = 0; i < p.count; i++) {
    const k = key(p.getX(i), p.getY(i), p.getZ(i));
    if (!offs.has(k)) offs.set(k, 0.75 + r() * 0.5);
    const s = offs.get(k)!;
    p.setXYZ(i, p.getX(i) * s, Math.max(-0.3, p.getY(i) * s * 0.72), p.getZ(i) * s);
  }
  const g = base.toNonIndexed();
  base.dispose();
  g.computeVertexNormals();
  // 顶点色按面朝向（平面着色，一个面三个顶点同一个法线）：朝天的面 0.86、侧面往下渐暗到 0.5——
  // 原来全是 1，一块大石头被太阳照着就是一张平涂的浅色卡片，在阴影里又靠自发光亮成一块浅蓝灰（2026-12-09 走查）
  const nrm = g.getAttribute('normal');
  const cols = new Float32Array(nrm.count * 3);
  for (let i = 0; i < nrm.count; i++) {
    const t = Math.min(1, Math.max(0, (nrm.getY(i) + 0.2) / 1.1));
    cols.fill(0.5 + 0.36 * t * t * (3 - 2 * t), i * 3, i * 3 + 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
}

/** 标准材质 + 自发光补环境光（ambient，缺省 AMBIENT）+ 离镜头远了缩没 + （草）随风摆 */
function scatterMaterial(uniforms: Record<string, THREE.IUniform>, fade: [number, number], sway: boolean, ambient = AMBIENT): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, emissive: new THREE.Color(ambient, ambient, ambient) });
  m.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
uniform float uTime;
uniform vec2 uWind;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
{
  vec3 origin = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  vec3 wo = (modelMatrix * vec4(origin, 1.0)).xyz;
  float d = distance(cameraPosition.xz, wo.xz);
  transformed *= 1.0 - smoothstep(${fade[0].toFixed(1)}, ${fade[1].toFixed(1)}, d);
  ${sway ? `float k = position.y * position.y * 2.2;
  float ph = wo.x * 0.13 + wo.z * 0.17;
  float g = sin(uTime * 1.7 + ph) * 0.6 + sin(uTime * 2.9 + ph * 1.9) * 0.25 + 0.55;
  transformed.xz += uWind * k * g * 0.18;` : ''}
}`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance *= vColor.rgb;`);
  };
  return m;
}

const RUT_VERTEX = /* glsl */ `
attribute vec2 aRoad; // 横向偏移（m，带符号）, 沿路距离（m）
attribute float aHalf;
varying vec2 vRoad;
varying float vHalf;
varying vec3 vWorld;
void main() {
  vRoad = aRoad;
  vHalf = aHalf;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const RUT_FRAGMENT = /* glsl */ `
uniform vec3 uTint;
uniform float uShoulder;
varying vec2 vRoad;
varying float vHalf;
varying vec3 vWorld;
float h(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float n(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1.0, 0.0)), u.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), u.x), u.y);
}
void main() {
  float u = vRoad.x, s = vRoad.y, au = abs(u);
  // 两道车辙：离路中线 ±0.85 m，宽约 0.4 m，沿路时深时浅
  float r = abs(au - 0.85 - 0.12 * (n(vec2(s * 0.07, 3.0)) - 0.5));
  float rut = (1.0 - smoothstep(0.06, 0.24, r)) * (0.45 + 0.55 * n(vec2(s * 0.35, u * 2.0)));
  // 路中间的土比两边略亮、两道车辙之间夹一溜浅色
  // 路肩：路边往外一溜砾石，内沿被噪声啃得断断续续，外沿淡出
  float ragged = (n(vec2(s * 0.22, u * 0.6)) - 0.5) * 1.6;
  float edge = smoothstep(vHalf - 1.1 + ragged, vHalf + 0.3 + ragged, au) * (1.0 - smoothstep(vHalf + uShoulder * 0.45, vHalf + uShoulder, au));
  float grit = 0.55 + 0.45 * n(vec2(s * 1.3, u * 1.3)) * n(vec2(s * 4.1, u * 4.3) + 7.0);
  // 整条路面再压一层灰褐（概念图的土路是压实的灰褐土，不是亮黄的沙），中间被车轮磨得略浅
  float bed = (1.0 - smoothstep(vHalf - 0.6, vHalf + 0.6, au)) * (0.16 + 0.08 * n(vec2(s * 0.5, u * 0.8))) * (1.0 - 0.5 * (1.0 - smoothstep(0.0, 0.7, au)));
  float dark = max(max(rut * 0.48, edge * 0.55 * grit), bed);
  dark *= 1.0 - smoothstep(110.0, 170.0, distance(cameraPosition, vWorld));
  gl_FragColor = vec4(mix(vec3(1.0), uTint, dark), 1.0);
}`;

/** 一点到一串折线的最近距离 */
function roadDistance(x: number, z: number, roads: readonly ScatterRoad[]): number {
  let best = Infinity;
  for (const road of roads) for (let k = 0; k < road.pts.length - 1; k++) {
    const [ax, az] = road.pts[k], [bx, bz] = road.pts[k + 1];
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t) - road.half);
  }
  return best;
}

export class GroundScatter implements DesertPart {
  readonly group = new THREE.Group();
  /** 枯草丛数、碎石块数 */
  readonly counts = { grass: 0, pebbles: 0 };
  private readonly uniforms = { uTime: { value: 0 }, uWind: { value: new THREE.Vector2(1, 0) } };
  private readonly owned: { dispose(): void }[] = [];

  constructor(surface: ScatterSurface, o: GroundScatterOptions) {
    this.group.name = 'DesertGroundScatter';
    const wl = Math.hypot(o.wind[0], o.wind[1]) || 1;
    this.uniforms.uWind.value.set(o.wind[0] / wl, o.wind[1] / wl);
    const r = rng(o.seed ?? 2711), thin = o.low ? 0.55 : 1;
    const [x0, z0, x1, z1] = o.bounds;
    const shoulder = o.shoulder ?? { width: 0, grass: 0, pebbles: 0 };
    type Inst = { x: number; y: number; z: number; s: number; yaw: number; tilt: number; c: Rgb };
    const tiles = new Map<string, { grass: Inst[]; pebbles: Inst[] }>();
    const tileOf = (x: number, z: number) => {
      const key = `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;
      let t = tiles.get(key);
      if (!t) tiles.set(key, t = { grass: [], pebbles: [] });
      return t;
    };
    const calmAt = (x: number, z: number): number => (o.calm ?? []).some(c => Math.hypot(x - c.x, z - c.z) < c.r) ? 0.5 : 1;
    const rooms = (o.indoor ?? []).map(poly => {
      const xs = poly.map(q => q[0]), zs = poly.map(q => q[1]);
      return { poly, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
    });
    const indoorAt = (x: number, z: number): boolean => rooms.some(k => x >= k.x0 && x <= k.x1 && z >= k.z0 && z <= k.z1 && insidePoly(k.poly, x, z));
    // 聚散：低频噪声把密度拉成一片密、一片空（两层：大片 + 小簇）
    const clumpK = o.clump ?? 0.85;
    const clumpAt = (x: number, z: number, scale: number, seed: number): number => {
      const n = vnoise(x / scale, z / scale, seed) * 0.62 + vnoise(x / scale * 2.7, z / scale * 2.7, seed + 13) * 0.38;
      const k = Math.min(1, Math.max(0, (n - 0.36) / 0.28));
      return 1 - clumpK + clumpK * (0.12 + 2.1 * k * k * (3 - 2 * k));
    };
    // 物件脚下：1 m 一格的距离场（到最近一件占地的距离，圈外 = 很大）
    const skirt = o.skirt ?? { width: 0, grass: 0, pebbles: 0, stones: 0 };
    const sw = Math.max(1, Math.ceil(x1 - x0)), sh = Math.max(1, Math.ceil(z1 - z0));
    const skirtField = o.skirts?.length && skirt.width > 0 ? new Float32Array(sw * sh).fill(1e9) : null;
    if (skirtField) for (const b of o.skirts!) {
      const reach = Math.hypot(b.hx, b.hz) + skirt.width + 1, cs = Math.cos(b.rot * Math.PI / 180), sn = Math.sin(b.rot * Math.PI / 180);
      for (let j = Math.max(0, Math.floor(b.z - reach - z0)); j <= Math.min(sh - 1, Math.ceil(b.z + reach - z0)); j++) {
        for (let i = Math.max(0, Math.floor(b.x - reach - x0)); i <= Math.min(sw - 1, Math.ceil(b.x + reach - x0)); i++) {
          const dx = x0 + i + 0.5 - b.x, dz = z0 + j + 0.5 - b.z;
          let d: number;
          if (b.round) d = Math.hypot(dx, dz) - b.hx;
          else {
            const u = Math.abs(dx * cs - dz * sn) - b.hx, v = Math.abs(dx * sn + dz * cs) - b.hz;
            d = Math.hypot(Math.max(u, 0), Math.max(v, 0)) + Math.min(0, Math.max(u, v));
          }
          const k = j * sw + i;
          if (d < skirtField[k]) skirtField[k] = d;
        }
      }
    }
    /** 脚下系数 0..1：贴着件 = 1，到裙边宽度处 = 0 */
    const nearAt = (x: number, z: number): number => {
      if (!skirtField) return 0;
      const i = Math.floor(x - x0), j = Math.floor(z - z0);
      if (i < 0 || j < 0 || i >= sw || j >= sh) return 0;
      const d = skirtField[j * sw + i];
      return d < skirt.width ? 1 - Math.max(0, d) / skirt.width : 0;
    };
    type Shade = { x: number; y: number; z: number; len: number; wid: number };
    const shades = new Map<string, Shade[]>();
    const cotSun = o.shadows ? 1 / Math.tan(Math.max(8, o.shadows.elevation) * Math.PI / 180) : 0;
    /** 记一道影子：h = 东西有多高（m），w = 多宽 */
    const shade = (x: number, y: number, z: number, h: number, w: number): void => {
      if (!o.shadows || o.low || indoorAt(x, z)) return;
      const key = `${Math.floor(x / TILE)},${Math.floor(z / TILE)}`;
      let list = shades.get(key);
      if (!list) shades.set(key, list = []);
      list.push({ x, y, z, len: Math.min(2.6, h * cotSun) + w * 0.5, wid: w });
    };
    const slopeOk = (x: number, z: number, h: number): boolean => {
      const dx = surface.height(x + 0.7, z) - h, dz = surface.height(x, z + 0.7) - h;
      return Math.hypot(dx, dz) / 0.7 < 0.55;  // ≈ 29°
    };
    // 2026-11-28 游戏内复核：原来梢色 (0.84, 0.71, 0.48) 在抬高的环境光下读成灰白；概念图近景的枯草是饱和的金褐 → 压深、加彩度
    const [root, tip] = o.grassColor ?? [[0.42, 0.31, 0.18], [0.74, 0.55, 0.27]];
    const stones = o.pebbleColors ?? [[0.66, 0.59, 0.51], [0.73, 0.63, 0.5], [0.58, 0.51, 0.45], [0.76, 0.58, 0.42], [0.5, 0.44, 0.39]];
    // 抖动网格：每格按密度掷骰子（1 m 一格放碎石，1.4 m 一格放草）
    const pushStone = (px: number, pz: number, y: number, s: number, c: Rgb): void => {
      tileOf(px, pz).pebbles.push({ x: px, y: y - s * 0.18, z: pz, s, yaw: r() * Math.PI * 2, tilt: (r() - 0.5) * 0.5, c });
      if (s >= 0.1) shade(px, y + 0.02, pz, s * 0.52, s * 1.7);
    };
    const place = (cell: number, density: (kind: string, road: number, near: number) => number, out: 'grass' | 'pebbles', scale: number, seed: number): void => {
      for (let z = z0; z < z1; z += cell) for (let x = x0; x < x1; x += cell) {
        const px = x + r() * cell, pz = z + r() * cell;
        const kind = surface.kind(px, pz);
        if (!kind) continue;
        const road = o.roads.length ? roadDistance(px, pz, o.roads) : Infinity;
        const near = nearAt(px, pz);
        // 路肩和件脚下不跟着聚散走（那两处本来就该一直有）
        const lump = clumpAt(px, pz, scale, seed);
        const p = density(kind, road, near) * cell * cell * thin * calmAt(px, pz) * (near > 0 || (road > -0.6 && road < shoulder.width) ? Math.max(1, lump) : lump);
        if (p <= 0 || r() > p) continue;
        const y = surface.height(px, pz);
        if (!Number.isFinite(y) || !slopeOk(px, pz, y)) continue;
        if (out === 'grass') {
          if (indoorAt(px, pz)) continue;
          const t = r();
          const c: Rgb = [root[0] + (tip[0] - root[0]) * t * 0.3, root[1] + (tip[1] - root[1]) * t * 0.3, root[2] + (tip[2] - root[2]) * t * 0.3];
          // 实例色 = 梢色的 0.85–1.1（几何里已经带了根暗梢亮）
          const k = 0.85 + r() * 0.25;
          // 十丛里一丛是大丛（芨芨草墩，两倍大、颜色深一点）：大小错开，草才不像一个模子撒出来的
          const tall = r() < 0.1 ? 1.7 + r() * 0.7 : 1, dim = tall > 1 ? 0.86 : 1;
          const s = (0.85 + r() * 0.75) * (o.grassScale ?? 1) * tall;
          tileOf(px, pz).grass.push({ x: px, y: y - 0.03, z: pz, s, yaw: r() * Math.PI * 2, tilt: 0, c: [(tip[0] * k * 0.92 + c[0] * 0.08) * dim, (tip[1] * k * 0.92 + c[1] * 0.08) * dim, (tip[2] * k * 0.92 + c[2] * 0.08) * dim] });
          shade(px, y + 0.02, pz, 0.3 * s, 0.34 * s);
        } else {
          const big = r() < 0.04;
          const s = big ? 0.24 + r() * 0.16 : 0.06 + r() * r() * 0.18;
          pushStone(px, pz, y, s, stones[Math.floor(r() * stones.length)]);
        }
      }
    };
    const inShoulder = (road: number): boolean => road > -0.6 && road < shoulder.width;
    place(1.4, (kind, road, near) => (o.grass?.[kind] ?? 0) + ((inShoulder(road) ? shoulder.grass : 0) + near * skirt.grass) * (kind === 'rock' ? 0 : 1), 'grass', 13, 71);
    place(1, (kind, road, near) => (o.pebbles?.[kind] ?? 0) + (inShoulder(road) ? shoulder.pebbles : 0) + near * skirt.pebbles, 'pebbles', 9, 83);
    // 石块簇：6 m 一格掷骰子；一簇 = 一块主石（0.4–0.7 m 宽）+ 3–8 块小的，围着主石越远越小
    if (o.stones || skirt.stones > 0) {
      for (let z = z0; z < z1; z += 6) for (let x = x0; x < x1; x += 6) {
        const cx = x + r() * 6, cz = z + r() * 6;
        const kind = surface.kind(cx, cz);
        if (!kind) continue;
        const road = o.roads.length ? roadDistance(cx, cz, o.roads) : Infinity;
        if (road < 1.2) continue;
        const near = nearAt(cx, cz);
        const p = ((o.stones?.[kind] ?? 0) * clumpAt(cx, cz, 27, 97) + near * skirt.stones) * 0.36 * thin * calmAt(cx, cz);
        if (p <= 0 || r() > p) continue;
        const base = stones[Math.floor(r() * stones.length)], n = 3 + Math.floor(r() * 6), spread = 0.7 + r() * 1.5;
        for (let i = 0; i <= n; i++) {
          const a = r() * Math.PI * 2, dist = i === 0 ? 0 : spread * (0.35 + 0.65 * Math.sqrt(r()));
          const px = cx + Math.cos(a) * dist, pz = cz + Math.sin(a) * dist;
          if (!surface.kind(px, pz)) continue;
          const y = surface.height(px, pz);
          if (!Number.isFinite(y) || !slopeOk(px, pz, y)) continue;
          const s = i === 0 ? 0.2 + r() * 0.14 : (0.05 + r() * r() * 0.15) * (1.2 - 0.5 * dist / (spread + 0.01));
          const k = 0.88 + r() * 0.2;
          pushStone(px, pz, y, s, [base[0] * k, base[1] * k, base[2] * k]);
        }
      }
    }
    if (o.reeds) {
      const reeds = o.reeds, [lo, hi] = reeds.band, rc = reeds.color ?? [0.62, 0.6, 0.32], rs = reeds.scale ?? 3.2;
      for (let z = z0; z < z1; z += 0.7) for (let x = x0; x < x1; x += 0.7) {
        const px = x + r() * 0.7, pz = z + r() * 0.7;
        if (!surface.kind(px, pz)) continue;
        const y = surface.height(px, pz);
        if (!Number.isFinite(y) || y < lo || y > hi || r() > reeds.density * 0.49 * thin || indoorAt(px, pz)) continue;
        const k = 0.85 + r() * 0.3;
        tileOf(px, pz).grass.push({ x: px, y: y - 0.05, z: pz, s: rs * (0.75 + r() * 0.5), yaw: r() * Math.PI * 2, tilt: 0, c: [rc[0] * k, rc[1] * k, rc[2] * k] });
      }
    }

    const tuft = tuftGeometry(), pebble = pebbleGeometry(5);
    const grassMat = scatterMaterial(this.uniforms, [55, 75], true), pebbleMat = scatterMaterial(this.uniforms, [70, 92], false, PEBBLE_AMBIENT);
    this.owned.push(tuft, pebble, grassMat, pebbleMat);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3(), col = new THREE.Color();
    const build = (list: Inst[], geo: THREE.BufferGeometry, mat: THREE.Material, name: string, flat = 1): void => {
      if (!list.length) return;
      const mesh = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((it, i) => {
        e.set(it.tilt, it.yaw, it.tilt * 0.6);
        q.setFromEuler(e);
        m4.compose(v.set(it.x, it.y, it.z), q, sc.set(it.s, it.s * flat, it.s));
        mesh.setMatrixAt(i, m4);
        col.setRGB(it.c[0], it.c[1], it.c[2], THREE.SRGBColorSpace);
        mesh.setColorAt(i, col);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.name = name;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.owned.push({ dispose: () => mesh.dispose() });
    };
    for (const [key, t] of tiles) {
      build(t.grass, tuft, grassMat, `DesertGroundScatter.grass ${key}`);
      build(t.pebbles, pebble, pebbleMat, `DesertGroundScatter.pebbles ${key}`);
      this.counts.grass += t.grass.length;
      this.counts.pebbles += t.pebbles.length;
    }

    if (o.ruts !== false && o.roads.length) this.buildRuts(surface, o);
    // 灌丛：位置现在就定（同一个随机序列），件异步载入后挂上
    for (const shrub of o.shrubs ?? []) {
      const list: Inst[] = [];
      const [s0, s1] = shrub.scale ?? [0.8, 1.3];
      for (let z = z0; z < z1; z += 4) for (let x = x0; x < x1; x += 4) {
        const px = x + r() * 4, pz = z + r() * 4;
        const kind = surface.kind(px, pz);
        if (!kind) continue;
        const road = o.roads.length ? roadDistance(px, pz, o.roads) : Infinity;
        // 路面上不长，路肩上加密
        if (road < -0.5) continue;
        const p = ((shrub.density[kind] ?? 0) * clumpAt(px, pz, 21, 101 + (o.shrubs ?? []).indexOf(shrub) * 7) + (road < shoulder.width + 1.5 ? shrub.shoulder ?? 0 : 0) + nearAt(px, pz) * (shrub.skirt ?? 0)) * 16 * thin * calmAt(px, pz);
        if (p <= 0 || r() > p) continue;
        const y = surface.height(px, pz);
        if (!Number.isFinite(y) || !slopeOk(px, pz, y) || indoorAt(px, pz)) continue;
        const s = s0 + r() * (s1 - s0);
        list.push({ x: px, y: y - 0.05, z: pz, s, yaw: r() * Math.PI * 2, tilt: 0, c: [1, 1, 1] });
        shade(px, y + 0.02, pz, (shrub.height ?? 0.6) * s, (shrub.height ?? 0.6) * s * 1.5);
      }
      if (list.length) void this.loadShrub(shrub.asset, list);
    }
    if (o.shadows && shades.size) this.buildShades(surface, shades, o.shadows);
  }

  /** 草石的影子：每块一个实例网格，片从脚下倒向 dir，贴着地形的坡（两头各取一次地面高度） */
  private buildShades(surface: ScatterSurface, shades: Map<string, { x: number; y: number; z: number; len: number; wid: number }[]>, s: NonNullable<GroundScatterOptions['shadows']>): void {
    const l = Math.hypot(s.dir[0], s.dir[1]) || 1, dx = s.dir[0] / l, dz = s.dir[1] / l;
    const geo = shadowGeometry();
    const tint = s.tint ?? [0.5, 0.52, 0.64];
    const mat = new THREE.ShaderMaterial({
      vertexShader: SHADOW_VERTEX, fragmentShader: SHADOW_FRAGMENT,
      uniforms: { uTint: { value: new THREE.Vector3(...tint) }, uOpacity: { value: s.opacity ?? 0.8 } },
      transparent: true, blending: THREE.MultiplyBlending, premultipliedAlpha: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, fog: false,
    });
    this.owned.push(geo, mat);
    const m4 = new THREE.Matrix4(), ax = new THREE.Vector3(), ay = new THREE.Vector3(), az = new THREE.Vector3();
    for (const [key, list] of shades) {
      if (!list.length) continue;
      const mesh = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((it, i) => {
        const ex = it.x + dx * it.len, ez = it.z + dz * it.len;
        const ey = surface.height(ex, ez);
        ax.set(ex - it.x, (Number.isFinite(ey) ? ey + 0.02 : it.y) - it.y, ez - it.z);
        az.set(-dz, 0, dx).multiplyScalar(it.wid);
        ay.crossVectors(az, ax).normalize();
        m4.makeBasis(ax, ay, az).setPosition(it.x - dx * it.wid * 0.25, it.y + 0.012, it.z - dz * it.wid * 0.25);
        mesh.setMatrixAt(i, m4);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.name = `DesertGroundScatter.shades ${key}`;
      mesh.renderOrder = -9;
      this.group.add(mesh);
      this.owned.push({ dispose: () => mesh.dispose() });
    }
  }

  /** 现成的灌丛件 → 实例化网格（材质补环境光、离镜头 80–110 m 缩没）；整件只一组实例，草 / 石那样分块不值得（几百棵） */
  private async loadShrub(asset: string, list: { x: number; y: number; z: number; s: number; yaw: number }[]): Promise<void> {
    const [{ GLTFLoader }, { DRACOLoader }] = await Promise.all([
      import('three/examples/jsm/loaders/GLTFLoader.js'),
      import('three/examples/jsm/loaders/DRACOLoader.js'),
    ]);
    // 发布的道具 GLB 是 Draco 压缩的（art/pipeline 导出）：不配解码器就读不出来，骆驼刺整片没了（2026-12-09 发布检查查出）
    const draco = new DRACOLoader();
    let gltf;
    try {
      gltf = await new GLTFLoader().setDRACOLoader(draco).loadAsync(`${import.meta.env.BASE_URL}assets/props/${asset}.glb`);
    } catch (e) {
      console.warn(`[groundScatter] ${asset} 载入失败`, e);
      return;
    } finally {
      draco.dispose();
    }
    if (this.disposed) return;
    gltf.scene.updateMatrixWorld(true);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    gltf.scene.traverse(obj => {
      const mesh = obj as THREE.Mesh;
      if (!mesh.isMesh || /_LOD[1-9]$/.test(mesh.name)) return;
      const src = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
      const mat = src.clone();
      // 背光面补环境光：自发光 = 贴图色 × 0.42
      mat.emissive = new THREE.Color(AMBIENT, AMBIENT, AMBIENT);
      mat.emissiveMap = src.map;
      mat.onBeforeCompile = shader => {
        shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
{
  vec3 wo = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  transformed *= 1.0 - smoothstep(80.0, 110.0, distance(cameraPosition.xz, wo.xz));
}`);
      };
      const inst = new THREE.InstancedMesh(mesh.geometry, mat, list.length);
      const local = mesh.matrixWorld;
      list.forEach((it, i) => {
        m4.compose(v.set(it.x, it.y, it.z), q.setFromAxisAngle(up, it.yaw), sc.set(it.s, it.s, it.s)).multiply(local);
        inst.setMatrixAt(i, m4);
      });
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      inst.name = `DesertGroundScatter.${asset}`;
      inst.receiveShadow = true;
      this.group.add(inst);
      this.owned.push({ dispose: () => { inst.dispose(); mat.dispose(); } });
    });
  }

  /** 每条路一条贴地带：1.5 m 一节，横向 13 个点（路面 + 两边路肩），乘法混合 */
  private buildRuts(surface: ScatterSurface, o: GroundScatterOptions): void {
    const shoulder = o.shoulder?.width ?? 2.5;
    const pos: number[] = [], road: number[] = [], half: number[] = [], idx: number[] = [];
    const ACROSS = 13;
    for (const rd of o.roads) {
      // 折线按 1.5 m 重采样，记沿路距离
      const pts: { x: number; z: number; s: number; nx: number; nz: number }[] = [];
      let s = 0;
      for (let k = 0; k < rd.pts.length - 1; k++) {
        const [ax, az] = rd.pts[k], [bx, bz] = rd.pts[k + 1], len = Math.hypot(bx - ax, bz - az);
        if (len < 1e-3) continue;
        const nx = -(bz - az) / len, nz = (bx - ax) / len, steps = Math.max(1, Math.round(len / 1.5));
        for (let i = 0; i < steps + (k === rd.pts.length - 2 ? 1 : 0); i++) {
          const t = i / steps;
          pts.push({ x: ax + (bx - ax) * t, z: az + (bz - az) * t, s: s + len * t, nx, nz });
        }
        s += len;
      }
      if (pts.length < 2) continue;
      const w = rd.half + shoulder, base = pos.length / 3;
      for (const p of pts) for (let c = 0; c < ACROSS; c++) {
        const u = (c / (ACROSS - 1) * 2 - 1) * w, x = p.x + p.nx * u, z = p.z + p.nz * u;
        const y = surface.height(x, z);
        pos.push(x, (Number.isFinite(y) ? y : 0) + 0.05, z);
        road.push(u, p.s);
        half.push(rd.half);
      }
      for (let i = 0; i < pts.length - 1; i++) for (let c = 0; c < ACROSS - 1; c++) {
        // 绕向：横向 u 朝路的左法线增大、b 沿路往前——(a, a+1, b) 才是朝上的面（反过来整条带背面朝上被剔掉）
        const a = base + i * ACROSS + c, b = a + ACROSS;
        idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    if (!idx.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aRoad', new THREE.Float32BufferAttribute(road, 2));
    g.setAttribute('aHalf', new THREE.Float32BufferAttribute(half, 1));
    g.setIndex(idx);
    g.computeBoundingSphere();
    const tint = o.rutTint ?? [0.6, 0.53, 0.46];
    const m = new THREE.ShaderMaterial({
      vertexShader: RUT_VERTEX, fragmentShader: RUT_FRAGMENT,
      uniforms: { uTint: { value: new THREE.Vector3(...tint) }, uShoulder: { value: shoulder } },
      transparent: true, blending: THREE.MultiplyBlending, premultipliedAlpha: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4, fog: false,
    });
    const mesh = new THREE.Mesh(g, m);
    mesh.name = 'DesertGroundScatter.ruts';
    mesh.renderOrder = -10;
    this.group.add(mesh);
    this.owned.push(g, m);
  }

  update(_dt: number, t: number): void {
    this.uniforms.uTime.value = t;
  }

  private disposed = false;

  dispose(): void {
    this.disposed = true;
    this.group.removeFromParent();
    for (const d of this.owned) d.dispose();
  }
}
