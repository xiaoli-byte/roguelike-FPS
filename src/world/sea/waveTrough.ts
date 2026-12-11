/**
 * 第二章 · 北冥冻潮 · 2-1 浪谷的实机样片（docs/level-design/scenes-v4/ch2.md「2-1 浪谷」，feasibility.md「样片二」及补记）。
 * 谷底北面是一道十层楼高、早冻住的大浪（半透明的冰里悬着整条帆船、一群鱼、泼出来的货）；南边是冰缘，冰缘外是活的风暴海（liveSea.ts）。
 * 主视觉从谷底往南看一条海峡（概念图 raw/2-1_v5.png 的构图）：
 * - 右边一道活浪沿着冰缘从西边扫过来，在卷到最高处冻住（全图规则「浪扑冰墙」，冻之前浪里先看见怪的影子）；
 * - 左边一道早冻成墙的老冰浪，冰里斜悬一条红帆船，浪唇垂着冰溜子；
 * - 正中露出活海：落雷、一条挂灯的船；天上一道金色的云缝（seaSky.ts），冰面上拉出一道金色的倒影（iceFloor.ts）。
 * 全图规则「冰里有影」：怪出来之前，先在冰墙里看见它的影子游过来。
 *
 * 冰的「半透明」：不做折射。浪是一张卷起来的曲面，两层（外层混合透明、底下厚浪尖薄；里层不透明的冰芯），里面的船和鱼是真模型，
 * 隔着冰被染色；背光的浪尖按「看向光的程度 × 薄的程度」透出暖光；冰分一格一格的晶面。光、出图后期照第四章进游戏那一层（检视页 sampleLab.ts）。
 * 坐标：谷底沿 x 东西向，北面大浪的浪脚在 z ≈ 0，冰缘在 z = EDGE（72）；海峡两道墙南北向，在 x ≈ −40 和 46。
 */
import * as THREE from 'three';
import { HeightGrid } from '../plateau/grid';
import { WORLD_UNIFORMS, patchMaterial } from '../plateau/materials';
import { CollisionWorld } from '../plateau/walker';
import { canvasTexture, rng, strokes } from '../samples/paint';
import { meshStats, type Sample, type SampleModule, type SampleRig } from '../samples/types';
import { Weather } from '../plateau/weather';
import { buildJunk } from './junk';
import { IceFloorMaterial } from './iceFloor';
import { EDGE, LiveSea, SEA_Y, SURGE_TIMES, Surge, frozenWaveGeometry, lipAt, seaHeight, seaRain } from './liveSea';
import { buildSeaSky } from './seaSky';

const SUN_DIR = new THREE.Vector3(0.3, 0.3, -1).normalize();
/**
 * 南边天上一道云缝漏下来的夕照（离地约 32°、略偏西）：主视觉从谷底往南看海，它在画面正上方，正好在扑来的那道浪背后——
 * 那道浪的浪尖、冰面上那道金色的倒影都是它的光。北面冻浪照旧吃北边的主光（从谷底看不见北边的地平线，那边被浪挡着）
 */
const SEAM_DIR = new THREE.Vector3(-0.07, 0.53, 0.845).normalize();

export const WAVE = {
  /** 谷底可走的范围：北面浪脚到冰缘（south 比冰缘 EDGE 收进 4 m）、东西各 150 m */
  north: 2.5, south: 68, halfX: 150,
  light: {
    sunDir: SUN_DIR,
    /**
     * 夕照：从北面大浪背后低低地照过来，整条谷底都在浪的影子里——所以主光不投影（实测：投影时这一遍阴影贴图占了每帧显卡时间的三分之二），
     * 只留一点点；浪尖的透光、冰里的暖光都在冰的着色器和冰里的两盏点光里
     */
    sun: '#ffc278', sunIntensity: 0.5, castShadow: false,
    /** 半球光：天 = 雷暴天的冷蓝，地 = 冰面反上来的青白：影子是冷的 */
    hemiSky: '#93abc9', hemiGround: '#4a6479', hemiIntensity: 1.6,
    /** 雾 = 天边的深蓝灰（同 seaSky 的 horizon），远海、远处的冻墙退进去 */
    horizon: '#3a4a60', fog: { near: 90, far: 1900 },
    exposure: 1.25,
    shadowReach: 200,
  },
  /**
   * 老冰（北面那道早冻住的浪、冰缘上早冻成墙的）：浪底的深蓝 → 中段的灰蓝 → 薄处的蓝白；透过来的夕照。
   * 冻得越久越白、越蓝（冰里的气泡多）；刚冻的是清透的青（FRESH）
   */
  ice: { deep: '#173d60', mid: '#5591bd', light: '#c4e3f3', glow: '#ffc56e', sky: '#8eaac6' },
  /** 刚冻的冰（扑上来那道浪）：清透的青 */
  fresh: { deep: '#0a3644', mid: '#16b0b6', light: '#74ece4' },
};

// ───────────────────────────── 浪的形 ─────────────────────────────

/**
 * 浪的横截面（z = 离浪脚多远，往北为负；y = 高），从浪脚前的地面起，顺着浪面往上，卷过浪尖、绕过垂下来的浪唇，再从浪背下去。
 * CURL = 正在卷的那一段，PLAIN = 两头没卷起来的（陡一点的圆浪）；同样多的点，沿 x 按 curlAt(x) 插值
 */
const CURL: [number, number][] = [
  [3, -0.6], [0, 0], [-4, 4], [-8, 10], [-10.5, 17], [-11.5, 24], [-10.5, 31], [-7, 37], [-1, 41.5], [6, 43.5], [13, 42.5], [18.5, 39], [21.5, 34.5],
  [22.5, 31], [23.5, 32.5], [23, 37], [19.5, 43], [12, 48], [2, 50.5], [-10, 50.5], [-24, 47], [-40, 39], [-60, 27], [-85, 14], [-115, 5], [-150, -1],
];
const PLAIN: [number, number][] = [
  [3, -0.6], [0, 0], [-4, 3.5], [-8, 8], [-12, 13], [-16, 18], [-20, 22.5], [-24, 26.5], [-28, 29.5], [-32, 31.5], [-36, 32.8], [-40, 33.5], [-43, 33.7],
  [-45, 33.7], [-46, 33.8], [-47, 33.9], [-49, 33.9], [-52, 33.5], [-56, 32.6], [-61, 31], [-67, 28.5], [-76, 24], [-88, 18], [-102, 11], [-124, 4], [-150, -1],
];
/** 各控制点有多「薄」（0 = 浪脚、浪背的厚冰，1 = 浪唇）：薄处更透、透出夕照 */
const THIN = [0, 0, 0.05, 0.12, 0.2, 0.28, 0.38, 0.5, 0.65, 0.78, 0.88, 0.95, 1, 1, 1, 0.95, 0.85, 0.7, 0.55, 0.45, 0.35, 0.25, 0.15, 0.08, 0.03, 0];

const smooth = (a: number, b: number, v: number): number => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
/** 卷的程度：东边一段卷得最狠，往西慢慢变成圆浪 */
const curlAt = (x: number): number => smooth(-120, -20, x) * (1 - smooth(110, 200, x));
/** 浪的高矮、浪脚线的弯 */
const heightAt = (x: number): number => 1 + 0.12 * Math.sin(x / 47 + 0.8) + 0.06 * Math.sin(x / 19);
const footAt = (x: number): number => 3.5 * Math.sin(x / 90 + 0.6);

/** 截面沿控制点做 Catmull-Rom 细分（每段 sub 份），带上「薄」 */
function profileAt(x: number, sub = 4, curl = 1): { z: number; y: number; thin: number }[] {
  const w = curlAt(x) * curl, hs = heightAt(x), zb = footAt(x);
  const pts = CURL.map((c, i) => [c[0] * w + PLAIN[i][0] * (1 - w), (c[1] * w + PLAIN[i][1] * (1 - w)) * hs] as [number, number]);
  const out: { z: number; y: number; thin: number }[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let k = 0; k < sub; k++) {
      const t = k / sub, t2 = t * t, t3 = t2 * t;
      const cr = (a: number, b: number, c: number, d: number): number => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ z: zb + cr(p0[0], p1[0], p2[0], p3[0]), y: cr(p0[1], p1[1], p2[1], p3[1]), thin: (THIN[i] * (1 - t) + THIN[i + 1] * t) * (0.35 + 0.65 * w) });
    }
  }
  const last = pts[pts.length - 1];
  out.push({ z: zb + last[0], y: last[1], thin: 0 });
  return out;
}

/** 一道浪的曲面：沿 x 扫截面。mirror = 南面那道（浪面朝北），scale = 高矮，curl = 卷不卷（0 = 圆浪） */
function waveGeometry(x0: number, x1: number, step: number, mirror: boolean, scale: number, zOff: number, curl = 1): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], thin: number[] = [], idx: number[] = [];
  let cols = 0, rows = 0;
  for (let x = x0; x <= x1 + 1e-6; x += step) {
    const prof = profileAt(mirror ? -x * 0.7 + 40 : x, 4, curl);
    rows = prof.length;
    let arc = 0;
    prof.forEach((p, j) => {
      if (j > 0) arc += Math.hypot(p.z - prof[j - 1].z, p.y - prof[j - 1].y);
      const z = mirror ? zOff - p.z * scale : zOff + p.z * scale;
      pos.push(x, p.y * scale, z);
      uv.push(x / 40, arc / 20);
      thin.push(p.thin);
    });
    cols++;
  }
  for (let i = 0; i < cols - 1; i++) for (let j = 0; j < rows - 1; j++) {
    const a = i * rows + j, b = a + rows;
    if (mirror) idx.push(a, a + 1, b, b, a + 1, b + 1);
    else idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aThin', new THREE.Float32BufferAttribute(thin, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ───────────────────────────── 冰 ─────────────────────────────

const ICE_VS = /* glsl */ `
attribute float aThin;
varying vec3 vW;
varying vec3 vN;
varying float vThin;
varying vec2 vUv;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vThin = aThin;
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const ICE_FS = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uGlow;
uniform vec3 uDeep;
uniform vec3 uMid;
uniform vec3 uLight;
uniform vec3 uSky;
uniform vec3 uFogCol;
uniform vec2 uFogNF;
uniform float uTop;
uniform vec2 uFacet;
// 冰里有影：一只鲛人的影子在冰里 z = uShade.z 那一层（x, y = 位置，w = 大小），uShadeK = 浓淡（0 = 没有）
uniform vec4 uShade;
uniform float uShadeK;
varying vec3 vW;
varying vec3 vN;
varying float vThin;
varying vec2 vUv;
float h(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float n(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1.0, 0.0)), u.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), u.x), u.y);
}
float ell(vec2 q, vec2 c, vec2 r) { return length((q - c) / r) - 1.0; }
/** 冰的晶面：Voronoi 的格子，一格一面；xyz = 这一格的三个随机数（拿来歪法线、调明暗），w = 离格子边多近（1 = 正在棱上：晶面的棱亮一道） */
vec4 facet(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float md = 8.0, md2 = 8.0; vec2 mc = i;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    vec2 r = g + vec2(h(i + g), h(i + g + 17.0)) - f;
    float d = dot(r, r);
    if (d < md) { md2 = md; md = d; mc = i + g; } else if (d < md2) { md2 = d; }
  }
  float e = 1.0 - smoothstep(0.0, 0.045, sqrt(md2) - sqrt(md));
  return vec4(h(mc + 3.1), h(mc + 5.3), h(mc + 9.7), e);
}
/** 影子的浓度：视线穿过冰面以后，打到冰里那一层上，那一点落在剪影里多深（边是糊的） */
float shade() {
  if (uShadeK <= 0.0) return 0.0;
  vec3 d = vW - cameraPosition;
  if (abs(d.z) < 1e-3) return 0.0;
  float t = (uShade.z - cameraPosition.z) / d.z;
  if (t <= 1.0) return 0.0;
  vec2 q = (cameraPosition.xy + d.xy * t - uShade.xy) / uShade.w;
  float s = ell(q, vec2(0.0), vec2(2.6, 0.85));
  s = min(s, ell(q, vec2(-2.5, 0.1), vec2(0.75, 0.7)));
  s = min(s, ell(q, vec2(3.1, 0.55), vec2(1.2, 0.35)));
  s = min(s, ell(q, vec2(3.1, -0.55), vec2(1.2, 0.35)));
  s = min(s, ell(q, vec2(-0.2, 1.05), vec2(1.0, 0.45)));
  s = min(s, ell(q, vec2(-0.2, -1.05), vec2(1.0, 0.45)));
  return (1.0 - smoothstep(-0.35, 0.45, s)) * uShadeK;
}
void main() {
  vec4 fr = facet(vUv * uFacet);
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
  N = normalize(N + (fr.xyz - 0.5) * 0.8);
  vec3 V = normalize(cameraPosition - vW);
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 3.0);
  float hy = clamp(vW.y / uTop, 0.0, 1.0);
  // 固有色：浪底墨青 → 中段青绿 → 薄处浅青；顺着浪流的方向冻住的纹（大、中两个尺度）
  vec3 body = mix(uDeep, uMid, smoothstep(0.0, 0.75, hy));
  body = mix(body, uLight, vThin * 0.55);
  float warp = n(vUv * vec2(0.5, 0.9)) * 2.0;
  float flow = n(vec2(vUv.x * 0.35, vUv.y * 2.6 + warp));
  body *= 0.78 + 0.44 * flow;
  float band = smoothstep(0.66, 0.72, n(vec2(vUv.x * 0.2 + warp * 0.2, vUv.y * 5.0)));
  body += uLight * band * 0.28;
  float fleck = step(0.985, h(floor(vUv * vec2(60.0, 90.0))));
  body += vec3(0.9) * fleck * 0.12 * (0.3 + vThin);
  body *= 0.86 + 0.28 * fr.z;
  // 光：两档（迎光面亮、背光面压暗），影子偏冷——冰自己就是冷色
  float ndl = dot(N, uSunDir);
  vec3 col = body * mix(0.62, 1.05, smoothstep(-0.1, 0.25, ndl));
  // 透光：顺着视线往太阳那边看、冰又薄的地方，夕照透过来（浪尖、浪唇最亮）
  float tr = pow(max(dot(-V, uSunDir), 0.0), 3.0);
  col += uGlow * vThin * vThin * (0.18 + 1.5 * tr) * smoothstep(0.25, 0.9, hy);
  // 掠射处映天；晶面的棱亮一道
  col = mix(col, uSky, fres * 0.15);
  col += uLight * fr.w * step(0.45, fr.y) * (0.06 + 0.14 * vThin);
  float sh = shade();
  col = mix(col, uDeep * 0.25, sh * 0.85);
  float alpha = clamp(mix(0.78, 0.3, vThin) * mix(1.0, 0.82, smoothstep(0.2, 0.6, hy)) + fres * 0.15 + sh * 0.25, 0.0, 1.0);
  float fd = length(cameraPosition - vW);
  col = mix(col, uFogCol, clamp((fd - uFogNF.x) / (uFogNF.y - uFogNF.x), 0.0, 1.0));
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/**
 * 冰芯：同一个浪形的朝里那一面，不透明。从谷底看进浪里，视线穿过外层的透明冰、穿过冰里的船和鱼，最后落在它上面——
 * 背后的天不会透过来，浪读成一整块冰。越低越深越暗，浪尖薄处透夕照
 */
const CORE_FS = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uGlow;
uniform vec3 uDeep;
uniform vec3 uMid;
uniform vec3 uFogCol;
uniform vec2 uFogNF;
uniform float uTop;
varying vec3 vW;
varying vec3 vN;
varying float vThin;
varying vec2 vUv;
float h(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float n(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1.0, 0.0)), u.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), u.x), u.y);
}
void main() {
  vec3 V = normalize(cameraPosition - vW);
  float hy = clamp(vW.y / uTop, 0.0, 1.0);
  vec3 col = mix(uDeep * 0.55, uMid * 0.8, smoothstep(0.05, 0.95, hy));
  col *= 0.85 + 0.3 * n(vUv * vec2(0.4, 1.6));
  float tr = pow(max(dot(-V, uSunDir), 0.0), 2.0);
  col += uGlow * smoothstep(0.35, 1.0, hy) * (0.25 + 0.9 * tr) * (0.3 + 0.7 * vThin);
  float fd = length(cameraPosition - vW);
  col = mix(col, uFogCol, clamp((fd - uFogNF.x) / (uFogNF.y - uFogNF.x), 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const lin = (hex: string): THREE.Vector3 => { const c = new THREE.Color(hex); return new THREE.Vector3(c.r, c.g, c.b); };

function iceMaterial(top: number, core = false, I: typeof WAVE.ice = WAVE.ice): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: ICE_VS, fragmentShader: core ? CORE_FS : ICE_FS, transparent: !core, side: core ? THREE.BackSide : THREE.FrontSide,
    uniforms: {
      uSunDir: { value: SUN_DIR }, uGlow: { value: lin(I.glow) }, uDeep: { value: lin(I.deep) }, uMid: { value: lin(I.mid) },
      uLight: { value: lin(I.light) }, uSky: { value: lin(I.sky) }, uFogCol: { value: new THREE.Vector3(0.5, 0.6, 0.65) },
      uFogNF: { value: new THREE.Vector2(90, 1900) }, uTop: { value: top }, uFacet: { value: new THREE.Vector2(5, 3.5) },
      uShade: { value: new THREE.Vector4(0, 0, 0, 1) }, uShadeK: { value: 0 },
    },
  });
}

// ───────────────────────────── 谷底 ─────────────────────────────

/** 冻住的浪涌：缓缓起伏的冰面 */
const swell = (x: number, z: number): number => 0.35 * Math.sin(x / 17 + z / 23) + 0.25 * Math.sin(x / 31 - z / 13 + 1.3) - 0.2 * smooth(0, 14, 14 - z) - 0.15 * smooth(56, 70, z);

class TroughFloor extends HeightGrid {
  constructor() {
    super({ minX: -280, maxX: 280, minZ: -30, maxZ: 110 });
    for (let j = 0; j < this.nz; j++) for (let i = 0; i < this.nx; i++) {
      const k = this.idx(i, j), x = this.X(i), z = this.Z(j);
      this.h[k] = swell(x, z);
      this.basin[k] = Math.max(WAVE.north - z, z - WAVE.south, Math.abs(x) - WAVE.halfX);
      this.colors.set([0.7, 0.8, 0.85], k * 3);
      this.mat.set([0, 0, 1, 0], k * 4);
    }
  }
  waterLevelAt(): number { return -Infinity; }
}

function crateTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 256, 41, (g, w, h, r) => {
    g.fillStyle = '#7a5236';
    g.fillRect(0, 0, w, h);
    strokes(g, w, h, r, '#94694a', '#4e3220', 'h', 0.3);
    g.fillStyle = '#3a2416';
    for (let k = 0; k <= 4; k++) g.fillRect(0, (k / 4) * (h - 10), w, 10);
    g.fillRect(0, 0, 14, h);
    g.fillRect(w - 14, 0, 14, h);
  });
}

// ───────────────────────────── 远处：冻住的闪电 ─────────────────────────────

/** 一棵从云里长到海面的白树：主干折几折，一路分叉 */
function lightningTree(seed: number): THREE.BufferGeometry {
  const r = rng(seed);
  const parts: THREE.BufferGeometry[] = [];
  const seg = (a: THREE.Vector3, b: THREE.Vector3, rad: number): void => {
    const len = a.distanceTo(b);
    const geo = new THREE.CylinderGeometry(rad * 0.7, rad, len, 6, 1);
    geo.translate(0, len / 2, 0);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    geo.applyMatrix4(new THREE.Matrix4().compose(a, q, new THREE.Vector3(1, 1, 1)));
    parts.push(geo);
  };
  const grow = (from: THREE.Vector3, dir: THREE.Vector3, len: number, rad: number, depth: number): void => {
    let p = from.clone();
    const steps = 5 + Math.floor(r() * 4);
    for (let i = 0; i < steps; i++) {
      const d = dir.clone().add(new THREE.Vector3((r() - 0.5) * 0.9, 0, (r() - 0.5) * 0.5)).normalize();
      const q = p.clone().addScaledVector(d, len / steps);
      seg(p, q, rad);
      if (depth < 3 && r() < 0.45) grow(q, new THREE.Vector3((r() - 0.5) * 2, -0.6 - r() * 0.6, (r() - 0.5) * 0.6).normalize(), len * 0.45, rad * 0.55, depth + 1);
      p = q;
      rad *= 0.93;
    }
  };
  grow(new THREE.Vector3(0, 430, 0), new THREE.Vector3(0, -1, 0), 440, 5, 0);
  // 云底横着散开的几枝
  for (let k = 0; k < 4; k++) grow(new THREE.Vector3(0, 430, 0), new THREE.Vector3((r() - 0.5) * 2, -0.15, (r() - 0.5)).normalize(), 160, 1.6, 2);
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
}

/** 几何体合并（只有位置、法线、uv、索引；不引 BufferGeometryUtils，免得多一个依赖面） */
function mergeGeometries(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  let base = 0;
  for (const g of list) {
    const p = g.getAttribute('position'), n = g.getAttribute('normal');
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i)); }
    const ix = g.index!;
    for (let i = 0; i < ix.count; i++) idx.push(ix.getX(i) + base);
    base += p.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setIndex(idx);
  return out;
}

// ───────────────────────────── 组装 ─────────────────────────────

function build(rig: SampleRig): Sample {
  const group = new THREE.Group();
  group.name = 'wave-trough';
  const terrain = new TroughFloor();
  const world = new CollisionWorld(terrain);
  const R = rng(2101);

  // ── 天：压得很低的深蓝雷暴天，南边一道金色的云缝（seaSky.ts） ──
  const sky = buildSeaSky(SEAM_DIR);

  // ── 北面的大浪（早冻住的那道，卷着）；南面不再是冻浪，是冰缘和活海（见下面「冻线」）──
  const iceN = iceMaterial(52), iceF = iceMaterial(40);
  const coreN = iceMaterial(52, true), coreF = iceMaterial(40, true);
  const northGeo = waveGeometry(-300, 300, 2.5, false, 1, 0);
  const north = new THREE.Mesh(northGeo, iceN);
  north.castShadow = true;
  north.renderOrder = 2;
  group.add(north, new THREE.Mesh(northGeo, coreN));

  // ── 冰里的东西：一整条帆船（斜着悬在浪里）、泼出来的货、一群鱼 ──
  const inIce = new THREE.Group();
  {
    // 侧面朝谷底、船头朝东往上翘、甲板往谷底这边侧过来（从谷底仰看看得见帆）
    const ship = buildJunk({ length: 44, masts: 3, castle: true });
    ship.position.set(12, 20, -21);
    ship.rotation.set(0.5, 0, 0.42, 'XYZ');
    inIce.add(ship);
    const crateMat = patchMaterial(new THREE.MeshStandardMaterial({ map: crateTexture(), roughness: 0.8 }), {});
    for (let i = 0; i < 16; i++) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(1.6 + R() * 1.6, 1.2 + R() * 1.2, 1.6 + R() * 1.4), crateMat);
      c.position.set(-20 + R() * 60, 6 + R() * 30, -12 - R() * 16);
      c.rotation.set(R() * 3, R() * 3, R() * 3);
      inIce.add(c);
    }
    // 鱼群：一条弯弯的银带，从浪底往浪尖游
    const fishGeo = new THREE.ConeGeometry(0.28, 1.6, 6);
    fishGeo.rotateZ(-Math.PI / 2);
    const fishMat = new THREE.MeshStandardMaterial({ color: '#c8dde2', emissive: '#4a7680', emissiveIntensity: 0.5, roughness: 0.4, metalness: 0.3 });
    const fish = new THREE.InstancedMesh(fishGeo, fishMat, 520);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    for (let i = 0; i < fish.count; i++) {
      const t = R(), s = 0.8 + R() * 0.8;
      const x = -60 + t * 110 + (R() - 0.5) * 10, y = 8 + t * 22 + Math.sin(t * 6) * 4 + (R() - 0.5) * 5, z = -9 - (R() * 6) - t * 3;
      e.set(0, 0.2 + (R() - 0.5) * 0.4, 0.35 + (R() - 0.5) * 0.3);
      q.setFromEuler(e);
      fish.setMatrixAt(i, m4.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s, s, s)));
    }
    inIce.add(fish);
  }
  group.add(inIce);
  // 夕照透过浪尖散进冰里：浪尖底下一盏暖光，照亮冰里的船（不投影）
  const inner = new THREE.PointLight('#ffcf8e', 4200, 40, 2);
  inner.position.set(14, 14, -4);
  const inner2 = new THREE.PointLight('#ffd9a6', 2600, 60, 2);
  inner2.position.set(34, 32, -6);
  group.add(inner, inner2);

  // 冰里有影：一只鲛人的影子贴着冰面里头游过来，越来越大、越来越近（8 s 一圈）——画在北面大浪的冰着色器里（ICE_FS 的 shade）

  // ── 浪尖冻成的白花（浪唇上一溜碎冰，往上溅的冻在半空）+ 浪唇下垂的冰溜子 ──
  {
    const lace = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), patchMaterial(new THREE.MeshStandardMaterial({ color: '#f2fafa', emissive: '#9cc6ca', emissiveIntensity: 0.3, roughness: 0.55, flatShading: true }), { rim: 0.45 }), 900);
    const drip = new THREE.InstancedMesh(new THREE.ConeGeometry(0.45, 3, 6), lace.material as THREE.Material, 260);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    let k = 0, d = 0;
    // 沿浪唇一簇一簇（簇心隔 2–7 m），每簇一团碎冰，三成的簇往上溅出一枝冻住的水花
    for (let x = -110; x <= 190; x += 2 + R() * 5) {
      const w = curlAt(x);
      if (w < 0.25) continue;
      const prof = profileAt(x, 1);
      const lip = prof[13], top = prof[16];
      const n = 5 + Math.floor(R() * 10), big = 0.6 + R() * 1.4;
      const plume = R() < 0.3;
      for (let j = 0; j < n && k < lace.count; j++) {
        const a = R();
        const p = new THREE.Vector3(x + (R() - 0.5) * 3, lip.y + (top.y - lip.y) * a + (R() - 0.3) * 2 * w, lip.z + (top.z - lip.z) * a + (R() - 0.3) * 2.5);
        if (plume) p.add(new THREE.Vector3((R() - 0.5) * 2, j * 0.7 * w, j * 0.45 * w));
        const s = (0.25 + R() * 0.9) * big * (0.4 + w) * (plume ? 1 - j / (n + 2) : 1);
        e.set(R() * 3, R() * 3, R() * 3);
        q.setFromEuler(e);
        lace.setMatrixAt(k++, m4.compose(p, q, new THREE.Vector3(s * (0.8 + R() * 0.8), s * (0.35 + R() * 0.6), s * (0.6 + R() * 0.6))));
      }
      for (let j = 0; j < 3 && d < drip.count; j++) {
        if (R() > 0.7 * w) continue;
        const s = 0.4 + R() * 1.1, dx = (R() - 0.5) * 4;
        q.setFromEuler(e.set(Math.PI, 0, 0));
        const lp = profileAt(x + dx, 1)[13];
        drip.setMatrixAt(d++, m4.compose(new THREE.Vector3(x + dx, lp.y - 1.2 * s, lp.z - 0.3), q, new THREE.Vector3(s, s * (1 + R()), s)));
      }
    }
    lace.count = k;
    drip.count = d;
    group.add(lace, drip);
  }

  // ── 谷底：冰面、搁浅的舢板、货箱和缸 ──
  const floorMat = new IceFloorMaterial(SEAM_DIR, { gold: '#ffc46a', skyRef: '#1c3049', amb: '#6a8cab' });
  {
    // 冰面：北面浪脚到冰缘（z = EDGE）为止，冰缘外是活海
    const geo = new THREE.PlaneGeometry(1400, EDGE + 30, 350, Math.round((EDGE + 30) / 2));
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, (EDGE - 30) / 2);
    const p = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) p.setY(i, swell(p.getX(i), p.getZ(i)));
    geo.computeVertexNormals();
    group.add(new THREE.Mesh(geo, floorMat));

    // 主视觉左下角：搁浅的舢板，船头一根桅、挂一条红布（概念图左下那条）
    const boat = buildJunk({ length: 11, masts: 1, furled: true });
    boat.position.set(17, swell(17, 56) - 0.35, 56);
    boat.rotation.set(0, 2.3, 0.14);
    group.add(boat);
    world.add({ kind: 'box', x: 17, z: 56, hx: 5.5, hz: 2, yaw: -2.3, y0: -1, y1: 2.4, walkable: false });
    {
      // 红布：一条长布条从桅顶斜着被风扯出去，顶点里摆一摆
      const geo = new THREE.PlaneGeometry(5.5, 0.9, 16, 1);
      geo.translate(2.75, 0, 0);
      const flag = new THREE.Mesh(geo, new THREE.ShaderMaterial({
        side: THREE.DoubleSide, uniforms: { uTime: WORLD_UNIFORMS.uTime, uCol: { value: new THREE.Color('#a8261c') } },
        vertexShader: `uniform float uTime; varying float vU;
void main() { vec3 p = position; vU = p.x / 5.5; p.y += sin(p.x * 1.4 - uTime * 7.0) * 0.35 * vU - vU * vU * 1.2; p.z += sin(p.x * 0.9 - uTime * 5.0) * 0.5 * vU; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
        fragmentShader: `uniform vec3 uCol; varying float vU; void main() { gl_FragColor = vec4(uCol * (0.85 + 0.3 * vU), 1.0); }`,
      }));
      flag.position.set(17 - 2.2, swell(17, 56) + 6.3, 56 + 1.4);
      flag.rotation.y = 2.6;
      group.add(flag);
    }
    // 冰块：主视觉两个下角一堆大冰块（概念图前景框住画面的那几块），老冰的蓝白
    {
      const blockMat = patchMaterial(new THREE.MeshStandardMaterial({ color: '#d4ecf7', emissive: '#3f86aa', emissiveIntensity: 0.4, roughness: 0.18, metalness: 0.05, flatShading: true }), { rim: 0.7 });
      const blocks: [number, number, number][] = [[8, 44, 1.4], [10.5, 46.5, 0.9], [6, 46.5, 0.7], [-8, 45, 1.2], [-10.5, 47.5, 1.6], [-6, 47.5, 0.7], [24, 64, 1.5], [-21, 60, 1.3], [27, 67, 0.9]];
      for (const [x, z, r] of blocks) {
        const b = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), blockMat);
        b.scale.set(1.3 + R() * 0.5, 0.9 + R() * 0.7, 1.1 + R() * 0.4);
        b.position.set(x, swell(x, z) + r * 0.35, z);
        b.rotation.set((R() - 0.5) * 0.6, R() * 3, (R() - 0.5) * 0.5);
        group.add(b);
        world.add({ kind: 'cyl', x, z, r: r * 1.1, y0: -1, y1: r * 1.6, walkable: true });
      }
    }

    const crateMat = patchMaterial(new THREE.MeshStandardMaterial({ map: crateTexture(), roughness: 0.8 }), { rim: 0.2 });
    const snowMat = patchMaterial(new THREE.MeshStandardMaterial({ color: '#eef6f7', roughness: 0.9 }), {});
    const jarPts = [[0, 0], [0.7, 0.05], [0.95, 0.5], [0.9, 1.1], [0.55, 1.45], [0.6, 1.6], [0, 1.6]].map(([a, b]) => new THREE.Vector2(a, b));
    const jarMat = patchMaterial(new THREE.MeshStandardMaterial({ color: '#7a4a32', roughness: 0.4 }), { rim: 0.3 });
    const lidMat = patchMaterial(new THREE.MeshStandardMaterial({ color: '#a0342a', roughness: 0.8 }), {});
    const cluster = (cx: number, cz: number, n: number): void => {
      for (let i = 0; i < n; i++) {
        const sx = 1.8 + R() * 1.2, sy = 1.4 + R() * 1.1, x = cx + (R() - 0.5) * 7, z = cz + (R() - 0.5) * 5, y = swell(x, z);
        const c = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sx * (0.8 + R() * 0.4)), crateMat);
        c.position.set(x, y + sy / 2 - 0.1, z);
        c.rotation.y = R() * 1.5;
        c.castShadow = c.receiveShadow = true;
        const snow = new THREE.Mesh(new THREE.BoxGeometry(sx * 0.96, 0.18, sx * 0.8), snowMat);
        snow.position.y = sy / 2 + 0.05;
        c.add(snow);
        group.add(c);
        world.add({ kind: 'box', x, z, hx: sx / 2, hz: sx / 2, yaw: -c.rotation.y, y0: y - 1, y1: y + sy, walkable: true });
      }
      for (let i = 0; i < 2; i++) {
        const x = cx + 3 + i * 1.8, z = cz + 2.5 - i, y = swell(x, z);
        const j = new THREE.Mesh(new THREE.LatheGeometry(jarPts, 16), jarMat);
        j.scale.setScalar(1.3);
        j.position.set(x, y - 0.05, z);
        const lid = new THREE.Mesh(new THREE.SphereGeometry(0.85, 12, 6, 0, Math.PI * 2, 0, 1.2), lidMat);
        lid.position.y = 1.55;
        lid.scale.y = 0.6;
        j.add(lid);
        j.castShadow = true;
        group.add(j);
        world.add({ kind: 'cyl', x, z, r: 1.2, y0: y - 1, y1: y + 2.1, walkable: true });
      }
    };
    cluster(-12, 53, 3);
    cluster(44, 40, 4);
    cluster(10, 14, 3);
  }

  // ── 冻住的雨：半空里一根根冰针 ──
  {
    const geo = new THREE.CylinderGeometry(0.018, 0.008, 0.9, 4);
    const rain = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: '#d4eef0', transparent: true, opacity: 0.4, depthWrite: false }), 2600);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    for (let i = 0; i < rain.count; i++) {
      const x = -90 + R() * 220, z = 4 + R() * 64, y = 3 + R() * 42;
      q.setFromEuler(e.set((R() - 0.5) * 0.12, 0, 0.12 + (R() - 0.5) * 0.08));
      const s = 0.7 + R() * 0.8;
      rain.setMatrixAt(i, m4.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, s, 1)));
    }
    rain.renderOrder = 3;
    group.add(rain);
  }

  // ── 云缝里斜照下来的夕照：加法混合的光柱。一根从西北高处斜到北面浪尖（北面几个机位），两根从南边云缝斜到海上（主视觉，概念图里那把斜光） ──
  const shaft = (from: THREE.Vector3, to: THREE.Vector3, r0: number, r1: number, k: number): void => {
    const len = from.distanceTo(to);
    const geo = new THREE.CylinderGeometry(r0, r1, len, 32, 1, true);
    geo.translate(0, -len / 2, 0);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
      uniforms: { uCol: { value: new THREE.Color(1.0, 0.72, 0.38).multiplyScalar(k) }, uLen: { value: len } },
      vertexShader: `varying vec3 vN; varying vec3 vW; varying float vT; uniform float uLen;
void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vT = -position.y / uLen; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform vec3 uCol; varying vec3 vN; varying vec3 vW; varying float vT;
void main() { vec3 v = normalize(cameraPosition - vW); float e = pow(abs(dot(normalize(vN), v)), 2.0); float a = e * smoothstep(0.0, 0.25, vT) * (1.0 - smoothstep(0.75, 1.0, vT)) * 0.85; gl_FragColor = vec4(uCol, a); }`,
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(from);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), to.clone().sub(from).normalize());
    m.renderOrder = 4;
    m.frustumCulled = false;
    group.add(m);
  };
  shaft(new THREE.Vector3(-260, 210, -120), new THREE.Vector3(-30, 34, -2), 60, 30, 1);
  shaft(SEAM_DIR.clone().multiplyScalar(620).add(new THREE.Vector3(0, 0, 34)), new THREE.Vector3(14, -2, 150), 70, 26, 0.45);
  shaft(SEAM_DIR.clone().multiplyScalar(620).add(new THREE.Vector3(60, 0, 34)), new THREE.Vector3(34, -2, 120), 40, 14, 0.35);

  // ── 远处：西边一道冻住的闪电（白树），北面远处一线矮浪 ──
  {
    const tree = new THREE.Mesh(lightningTree(77), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.6, 3.0), fog: false }));
    tree.position.set(-560, -10, -70);
    group.add(tree);
    const farGeo = waveGeometry(-900, 900, 12, false, 0.6, -420, 0.4);
    group.add(new THREE.Mesh(farGeo, iceF), new THREE.Mesh(farGeo, coreF));
  }

  // ── 冻线：冰缘的断面、活海、扑上来的浪（三段冰缘轮流来）、浮冰、海上的雨 ──
  const sea = new LiveSea(SEAM_DIR);
  group.add(sea.mesh);
  {
    // 冰缘的断面：一条参差的冰崖，从冰面往下切到海里
    const pos: number[] = [], idx: number[] = [];
    const xs: number[] = [];
    for (let x = -700; x <= 700; x += 2) xs.push(x);
    xs.forEach((x, i) => {
      const jag = 0.8 * Math.sin(x * 0.21) + 0.5 * Math.sin(x * 0.53 + 1.7);
      pos.push(x, swell(x, EDGE) + 0.05, EDGE + jag, x, SEA_Y - 2.5, EDGE + 1.6 + jag * 1.3);
      if (i > 0) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    group.add(new THREE.Mesh(g, patchMaterial(new THREE.MeshStandardMaterial({ color: '#6fb3bd', roughness: 0.4, side: THREE.DoubleSide }), { rim: 0.4 })));
  }
  const I = WAVE.ice;
  const sprayMat = patchMaterial(new THREE.MeshStandardMaterial({ color: '#eefbf8', emissive: '#7fd6cf', emissiveIntensity: 0.55, roughness: 0.35, flatShading: true }), { rim: 0.5 });
  // 三段冰缘轮流来浪。中间那道对着主视觉：浪身南北向，从冰缘一直伸到海里，浪面朝东、对着两道浪中间那条海峡——
  // 它沿着冰缘从西边横扫过来，浪唇往海峡上空甩；从谷底往南看，看得见卷过来的浪肚子和远头那个钩
  // （正面迎着看，浪唇冲着人来，只读得出一个圆顶）。浪面背着南边的云缝：浪身暗、薄处透金光
  const F = WAVE.fresh;
  const colors = {
    waterDeep: '#174640', waterMid: '#2f7468', waterGlow: '#4fae8f', foam: '#e2eef0', sky: '#4c5e74',
    iceDeep: F.deep, iceMid: F.mid, iceLight: F.light, glow: I.glow,
  };
  const surges = [
    new Surge({ x: -240, z: EDGE + 2, width: 80, sunDir: SEAM_DIR, backDir: SEAM_DIR, colors, sprayMat }),
    new Surge({ x: -40, z: 127, yaw: -Math.PI / 2, width: 130, scale: 1, sunDir: SEAM_DIR, backDir: SEAM_DIR, colors, sprayMat }),
    new Surge({ x: 200, z: EDGE + 2, width: 80, sunDir: SEAM_DIR, backDir: SEAM_DIR, colors, sprayMat }),
  ];
  for (const sg of surges) group.add(sg.mesh);
  // 左边：海峡另一边一道早冻住的墙（老冰，蓝白），南北向，浪面朝西对着海峡，冰里斜悬着一条红帆船（概念图左边那道）
  const OLD_TOP = 50 * 0.62;
  const iceL = iceMaterial(OLD_TOP), coreL = iceMaterial(OLD_TOP, true);
  {
    // 近头伸到人身边（出画），远头停在画面左边三分之一处：后面露出海（概念图左边那道浪后面是海）
    const W = 100, S = 0.62;
    const geo = frozenWaveGeometry(W, S);
    const wall = new THREE.Group();
    wall.position.set(46, SEA_Y + 0.4, 75);
    wall.rotation.y = Math.PI / 2;
    const outer = new THREE.Mesh(geo, iceL);
    outer.renderOrder = 2;
    wall.add(outer, new THREE.Mesh(geo, coreL));
    // 冰里的红帆船：船身顺着浪身（本地 +x = 北，靠近人那一头），侧面对着海峡，船头往上翘
    const ship = buildJunk({ length: 21, masts: 3, castle: true });
    ship.position.set(-24, 5.5, 12);
    ship.rotation.set(0.08, 0.15, 0.2);
    wall.add(ship);
    const lamp = new THREE.PointLight('#d6ecff', 2200, 45, 2);
    lamp.position.set(-22, 14, 4);
    wall.add(lamp);
    // 浪唇：一溜垂下来的冰溜子，唇尖上碎冰（老冰冻久了才有冰溜子；刚冻的浪没有）
    const icicles = new THREE.InstancedMesh(new THREE.ConeGeometry(0.5, 3.2, 5), sprayMat, 160);
    const chunks = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), sprayMat, 220);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    let ki = 0, kc = 0;
    for (let i = 0; i < 160; i++) {
      const u = 0.06 + R() * 0.88, p = lipAt(u, W, S), s = 0.5 + R() * 1.1;
      q.setFromEuler(e.set(Math.PI + (R() - 0.5) * 0.2, 0, (R() - 0.5) * 0.2));
      icicles.setMatrixAt(ki++, m4.compose(p.add(new THREE.Vector3(0, -1.4 * s * (1 + R() * 0.6), (R() - 0.5) * 0.8)), q, new THREE.Vector3(s, s * (1 + R() * 1.2), s)));
    }
    for (let i = 0; i < 220; i++) {
      const u = 0.06 + R() * 0.88, p = lipAt(u, W, S), s = 0.3 + R() * 0.9;
      q.setFromEuler(e.set(R() * 3, R() * 3, R() * 3));
      chunks.setMatrixAt(kc++, m4.compose(p.add(new THREE.Vector3(0, (R() - 0.2) * 1.8, -(R() - 0.3) * 2.2)), q, new THREE.Vector3(s * 1.3, s * 0.7, s)));
    }
    wall.add(icicles, chunks);
    group.add(wall);
  }
  // 浮冰：冰缘外一片碎冰，跟着浪起伏
  const floes: { m: THREE.Mesh; x: number; z: number; r: number }[] = [];
  {
    const floeMat = patchMaterial(new THREE.MeshStandardMaterial({ color: '#cfe8ea', roughness: 0.6, flatShading: true }), { rim: 0.3 });
    for (let i = 0; i < 36; i++) {
      const x = -200 + R() * 400, z = EDGE + 6 + Math.pow(R(), 1.6) * 70, r = 1.2 + R() * 3.5;
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.1, 0.7, 6 + Math.floor(R() * 3)), floeMat);
      m.rotation.y = R() * 3;
      floes.push({ m, x, z, r });
      group.add(m);
    }
  }
  group.add(seaRain(2400, 911));
  // 远海上一条还在跑的帆船，桅上一盏灯（概念图正中那条）：跟着浪起伏
  const farJunk = buildJunk({ length: 16, masts: 2 });
  farJunk.rotation.y = 0.25;
  {
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.5, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffd08a' }));
    lamp.position.set(0, 6, -6);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ color: '#ffb560', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.scale.setScalar(7);
    lamp.add(glow);
    farJunk.add(lamp);
  }
  group.add(farJunk);
  // 活雷：南边远海上（离冰缘 250–550 m）一道道劈下来；雷暴的天、雾、光照我们自己的，只借它的闪电、闪光和落雷
  const weather = new Weather({
    scene: group, sun: rig.sun, hemi: rig.hemi, fog: rig.fog,
    clearFog: { color: rig.fog.color.clone(), near: rig.fog.near, far: rig.fog.far }, stormFog: rig.fog.color.clone(),
  }, terrain, []);
  weather.builtinRain = false;
  weather.boltScale = 8;
  weather.stormy = true;
  // 落点：你正看着的那片远海（离你 380–580 m、偏左偏右二十度以内），至少在冰缘外 40 m；落雷的钟我们自己拨（拍图时要定在哪一帧）
  weather.autoStrike = false;
  const fwd = new THREE.Vector3(), Rs = rng(77);
  weather.attract = (_x, _z, r) => {
    rig.camera.getWorldDirection(fwd);
    const yaw = Math.atan2(fwd.z, fwd.x) + (r - 0.5) * 0.7, d = 380 + Rs() * 200, c = rig.camera.position;
    const z = c.z + Math.sin(yaw) * d;
    return new THREE.Vector3(c.x + Math.cos(yaw) * d, SEA_Y, z < EDGE + 40 ? EDGE + 40 + Rs() * 80 : z);
  };
  let strikeT = 2;
  const baseFog = { color: rig.fog.color.clone(), near: rig.fog.near, far: rig.fog.far };

  // 可走范围：北面浪脚和冰缘之间（浪本身不进碰撞：浪脚、冰缘就是可玩区的边）
  const bound = (x: number, z: number): number => Math.max(WAVE.north + footAt(x) - z, z - WAVE.south, Math.abs(x) - WAVE.halfX);
  const fog = rig.fog;
  const ices = [iceN, iceF, coreN, coreF, iceL, coreL];
  let shadeT = 0, surgeT = 0;
  const stats = meshStats(group);
  return {
    id: '2-1', title: '北冥冻潮 · 2-1 浪谷',
    subtitle: '冻线上：活浪扑上冰缘、在卷到最高处冻住；身后的冻浪里悬着整条船；冰里有影',
    group, sky, terrain, world, bound,
    views: [
      { id: 'key', name: '主视觉：从谷底往南看海峡，活浪扑上来冻住', pos: [0, 0, 34], look: [0, 12, 200], walk: true, fov: 76 },
      { id: 'sea', name: '海峡尽头的活海、活雷', pos: [2, 0, 66], look: [0, 9, 240], walk: true, fov: 72 },
      { id: 'edge', name: '顺着冰缘看：冻住的浪一道道', pos: [250, 1.8, 58], look: [40, 12, 74], walk: false, fov: 72 },
      { id: 'surge', name: '浪里有影：迎面扑来的活浪', pos: [6, 0, 66], look: [-40, 16, 112], walk: true, fov: 74 },
      { id: 'trough', name: '顺着谷底往东看', pos: [-50, 0, 50], look: [40, 16, 38], walk: true, fov: 76 },
      { id: 'ship', name: '冰里的船', pos: [16, 0, 10], look: [12, 22, -20], walk: true, fov: 72 },
      { id: 'shadow', name: '冰里有影', pos: [-10, 0, 16], look: [-22, 15, -8], walk: true, fov: 70 },
      { id: 'wide', name: '高处总览（飞行）', pos: [40, 45, 10], look: [-10, 0, 110], walk: false, fov: 75 },
    ],
    // at = 中间那道浪（对着主视觉）自己的钟，拍的那一刻 = at + after：推过来 0–6 s，6–7.6 s 冻，之后立着。名字带 bolt 的拍在劈下来后 0.17 s
    shots: [
      { name: '2-1_key', view: 'key', after: 0.2, at: 6.6 },
      { name: '2-1_key_bolt', view: 'key', after: 1.37, at: 5.43 },
      { name: '2-1_key_surge', view: 'key', after: 0.2, at: 4.6 },
      { name: '2-1_key_frozen', view: 'key', after: 0.2, at: 12 },
      { name: '2-1_sea_bolt', view: 'sea', after: 1.37, at: 0.3 },
      { name: '2-1_edge', view: 'edge', after: 0.2, at: 15 },
      { name: '2-1_surge_shadow', view: 'surge', after: 0.2, at: 4.3 },
      { name: '2-1_trough', view: 'trough', after: 0.2, at: 12 },
      { name: '2-1_ship', view: 'ship', after: 0.2, at: 12 },
      { name: '2-1_shadow', view: 'shadow', after: 0.2, at: 12 },
      { name: '2-1_key_nopost', view: 'key', after: 0.2, post: false, at: 6.6 },
    ],
    update(dt) {
      for (const m of ices) {
        (m.uniforms.uFogCol.value as THREE.Vector3).set(fog.color.r, fog.color.g, fog.color.b);
        (m.uniforms.uFogNF.value as THREE.Vector2).set(fog.near, fog.far);
      }
      // 影子：从冰的深处（离浪面 9 m）斜着游到贴着浪面（0.8 m），越来越大
      shadeT = (shadeT + dt) % 8;
      const k = shadeT / 8, ease = k * k * (3 - 2 * k);
      (iceN.uniforms.uShade.value as THREE.Vector4).set(-40 + ease * 22, 15 + ease * 3 + Math.sin(shadeT * 2) * 0.5, -18 + ease * 6 + footAt(-30), 1.3 + ease * 1.1);
      iceN.uniforms.uShadeK.value = 0.25 + 0.75 * ease;
      // 冻线：三段冰缘轮流来浪，每 10 s 一道（第二段对着主视觉）
      surgeT += dt;
      surges.forEach((sg, i) => {
        const tau = (((surgeT - (i - 1) * 10) % SURGE_TIMES.cycle) + SURGE_TIMES.cycle) % SURGE_TIMES.cycle;
        sg.set(tau);
        sg.update(fog, rig.camera.position);
      });
      const t = surgeT;
      for (const f of floes) {
        f.m.position.set(f.x, seaHeight(f.x, f.z, t) + 0.15, f.z);
        f.m.rotation.z = 0.08 * Math.sin(t * 1.1 + f.x);
      }
      sea.update(fog);
      floorMat.update(fog);
      // 远海上那条帆船：主视觉正中、浪缝里那一小块海上，慢慢往西开
      farJunk.position.set(18 - t * 1.2, seaHeight(18 - t * 1.2, 330, t) + 0.2, 330);
      farJunk.rotation.z = 0.06 * Math.sin(t * 0.9);
      farJunk.rotation.x = 0.04 * Math.sin(t * 1.3 + 1);
      // 活雷：只借闪电和闪光；天、雾、主光照我们自己的
      strikeT -= dt;
      if (strikeT <= 0) { weather.strikeNow(rig.camera.position); strikeT = 3 + Rs() * 5; }
      weather.update(dt, rig.camera.position);
      fog.color.copy(baseFog.color);
      fog.near = baseFog.near;
      fog.far = baseFog.far;
      rig.sun.intensity = WAVE.light.sunIntensity;
      // 雷劈在四五百米外的海上：闪一下只亮一点，不把整个画面洗白
      WORLD_UNIFORMS.uFlash.value *= 0.3;
      rig.hemi.intensity = WAVE.light.hemiIntensity + WORLD_UNIFORMS.uFlash.value * 1.5;
    },
    prepareShot(s) {
      shadeT = s.view === 'shadow' ? 5.5 : 0;
      surgeT = s.at ?? 0;
      strikeT = s.name.includes('bolt') ? 0 : 99;
    },
    stats,
  };
}

export const WAVE_SAMPLE: SampleModule = { light: WAVE.light, build };
