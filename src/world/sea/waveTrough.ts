/**
 * 第二章 · 北冥冻海 · 2-1 浪谷的实机样片（docs/level-design/scenes-v4/ch2.md「2-1 浪谷」，feasibility.md 乙档里风险最大的一项）。
 * 只搭那一个画面，不接玩法：站在两道冻浪之间的谷底往上看，北面一道十层楼高的浪冻在卷过来的那一刻，
 * 浪是半透明的冰：里面悬着一整条帆船、一群鱼、泼出来的货；浪尖冻成白色的碎花，夕照从浪尖透过来；
 * 谷底是冻住的浪涌，搁浅的舢板、货箱；半空里冻住的雨；远处一道闪电冻成一棵通天的白树。
 * 全图规则「冰里有影」：怪出来之前，先在冰墙里看见它的影子游过来。
 *
 * 冰的「半透明」：不做折射。浪是一张卷起来的曲面，混合透明（底下厚、浪尖薄），里面的船和鱼是真模型，隔着冰被染成青色；
 * 背光的浪尖按「看向太阳的程度 × 薄的程度」透出暖光。光、出图后期照第四章进游戏那一层（检视页 sampleLab.ts）。
 * 坐标：谷底沿 x 东西向，北面大浪的浪脚在 z ≈ 0，南面小浪的浪脚在 z ≈ 72；主视觉从谷底往北偏东仰看。
 */
import * as THREE from 'three';
import { buildSky } from '../plateau/backdrop';
import { srgb } from '../plateau/fx';
import { HeightGrid } from '../plateau/grid';
import { patchMaterial } from '../plateau/materials';
import { CollisionWorld } from '../plateau/walker';
import { canvasTexture, rng, strokes } from '../samples/paint';
import { meshStats, type Sample, type SampleModule, type SampleRig } from '../samples/types';
import { buildJunk } from './junk';

const SUN_DIR = new THREE.Vector3(0.3, 0.3, -1).normalize();

export const WAVE = {
  /** 谷底可走的范围：两道浪脚之间、东西各 150 m */
  north: 2.5, south: 68, halfX: 150,
  light: {
    sunDir: SUN_DIR,
    /**
     * 夕照：从北面大浪背后低低地照过来，整条谷底都在浪的影子里——所以主光不投影（实测：投影时这一遍阴影贴图占了每帧显卡时间的三分之二），
     * 只留一点点；浪尖的透光、冰里的暖光都在冰的着色器和冰里的两盏点光里
     */
    sun: '#ffc278', sunIntensity: 0.5, castShadow: false,
    /** 半球光：天 = 阴天的冷青灰，地 = 冰面反上来的青白：影子是冷的 */
    hemiSky: '#9cc0cf', hemiGround: '#4d7680', hemiIntensity: 1.35,
    horizon: '#8fa6b0', fog: { near: 90, far: 1900 },
    exposure: 1.25,
    shadowReach: 200,
  },
  /** 冰：浪底的墨青 → 中段的青绿 → 薄处的浅青；透过来的夕照 */
  ice: { deep: '#0c3446', mid: '#26a3a6', light: '#82e0d4', glow: '#ffc56e', sky: '#a9c8cc' },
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
  vec3 N = normalize(vN);
  if (!gl_FrontFacing) N = -N;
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
  // 光：两档（迎光面亮、背光面压暗），影子偏冷——冰自己就是冷色
  float ndl = dot(N, uSunDir);
  vec3 col = body * mix(0.62, 1.05, smoothstep(-0.1, 0.25, ndl));
  // 透光：顺着视线往太阳那边看、冰又薄的地方，夕照透过来（浪尖、浪唇最亮）
  float tr = pow(max(dot(-V, uSunDir), 0.0), 3.0);
  col += uGlow * vThin * vThin * (0.18 + 1.5 * tr) * smoothstep(0.25, 0.9, hy);
  // 掠射处映天
  col = mix(col, uSky, fres * 0.15);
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

function iceMaterial(top: number, core = false): THREE.ShaderMaterial {
  const I = WAVE.ice;
  return new THREE.ShaderMaterial({
    vertexShader: ICE_VS, fragmentShader: core ? CORE_FS : ICE_FS, transparent: !core, side: core ? THREE.BackSide : THREE.FrontSide,
    uniforms: {
      uSunDir: { value: SUN_DIR }, uGlow: { value: lin(I.glow) }, uDeep: { value: lin(I.deep) }, uMid: { value: lin(I.mid) },
      uLight: { value: lin(I.light) }, uSky: { value: lin(I.sky) }, uFogCol: { value: new THREE.Vector3(0.5, 0.6, 0.65) },
      uFogNF: { value: new THREE.Vector2(90, 1900) }, uTop: { value: top },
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

/** 冰面：浅青白，几道冻住的浪纹、细裂纹、浪脚一带积的雪 */
function floorTexture(): THREE.CanvasTexture {
  return canvasTexture(1024, 1024, 31, (g, w, h, r) => {
    g.fillStyle = '#98c8d4';
    g.fillRect(0, 0, w, h);
    strokes(g, w, h, r, '#c6e6ec', '#5f93a4', 'h', 2.2);
    // 霜点：一颗颗亮点和暗点（小尺度笔触）
    for (let i = 0; i < 9000; i++) {
      g.globalAlpha = 0.18 + r() * 0.25;
      g.fillStyle = r() < 0.55 ? '#e6f6f8' : '#4c7e90';
      g.fillRect(r() * w, r() * h, 1 + r() * 2.5, 1 + r() * 2.5);
    }
    g.globalAlpha = 1;
    // 冻住的浪纹：一道道弯弯的浅色长条
    g.strokeStyle = 'rgba(235,248,250,0.35)';
    for (let i = 0; i < 26; i++) {
      g.lineWidth = 3 + r() * 6;
      g.beginPath();
      const y = r() * h;
      g.moveTo(0, y);
      for (let x = 0; x <= w; x += 64) g.lineTo(x, y + Math.sin(x / 90 + i) * 18 + (r() - 0.5) * 6);
      g.stroke();
    }
    // 裂纹
    g.strokeStyle = 'rgba(70,105,118,0.45)';
    g.lineWidth = 1.5;
    for (let i = 0; i < 110; i++) {
      let x = r() * w, y = r() * h;
      g.beginPath();
      g.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += (r() - 0.5) * 70; y += (r() - 0.5) * 70; g.lineTo(x, y); }
      g.stroke();
    }
  }, [30, 8]);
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

  // ── 天：阴沉的风暴天，北边低处一道夕照的缝 ──
  const sky = buildSky();
  {
    const u = (sky.material as THREE.ShaderMaterial).uniforms;
    u.uTop.value = srgb('#121a28');
    u.uMid.value = srgb('#243448');
    u.uHorizon.value = srgb('#d6b07a');
    u.uStormHorizon.value = srgb('#4a5868');
    u.uSunDir.value = SUN_DIR;
    // 云压得低、成团（天空着色器的雷暴档只用来压云，不接天气）
    u.uStorm = { value: 0.72 };
  }

  // ── 北面的大浪（卷着的那道）+ 南面一道矮一点的（不卷，浪面朝北）──
  const iceN = iceMaterial(52), iceS = iceMaterial(40), iceF = iceMaterial(40);
  const coreN = iceMaterial(52, true), coreS = iceMaterial(40, true), coreF = iceMaterial(40, true);
  const northGeo = waveGeometry(-300, 300, 2.5, false, 1, 0), southGeo = waveGeometry(-300, 300, 3, true, 0.78, 72, 0);
  const north = new THREE.Mesh(northGeo, iceN);
  north.castShadow = true;
  north.renderOrder = 2;
  const south = new THREE.Mesh(southGeo, iceS);
  south.castShadow = true;
  south.renderOrder = 2;
  group.add(north, south, new THREE.Mesh(northGeo, coreN), new THREE.Mesh(southGeo, coreS));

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
  {
    const geo = new THREE.PlaneGeometry(560, 140, 280, 70);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, 40);
    const p = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) p.setY(i, swell(p.getX(i), p.getZ(i)));
    geo.computeVertexNormals();
    const floor = new THREE.Mesh(geo, patchMaterial(new THREE.MeshStandardMaterial({ map: floorTexture(), roughness: 0.32, metalness: 0.05 }), {}));
    floor.receiveShadow = true;
    group.add(floor);

    const boat = buildJunk({ length: 10, masts: 1, furled: true });
    boat.position.set(30, swell(30, 18) - 0.3, 18);
    boat.rotation.set(0, 0.5, 0.16);
    group.add(boat);
    world.add({ kind: 'box', x: 30, z: 18, hx: 5, hz: 2, yaw: 0.5, y0: -1, y1: 2.4, walkable: false });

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
    cluster(44, 40, 4);
    cluster(10, 14, 3);
    cluster(-30, 46, 3);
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

  // ── 云缝里斜照下来的夕照：一根加法混合的光柱，从西北高处的云缝斜到浪尖 ──
  {
    const from = new THREE.Vector3(-260, 210, -120), to = new THREE.Vector3(-30, 34, -2);
    const len = from.distanceTo(to);
    const geo = new THREE.CylinderGeometry(60, 30, len, 32, 1, true);
    geo.translate(0, -len / 2, 0);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
      uniforms: { uCol: { value: new THREE.Color(1.0, 0.72, 0.38) }, uLen: { value: len } },
      vertexShader: `varying vec3 vN; varying vec3 vW; varying float vT; uniform float uLen;
void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vT = -position.y / uLen; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `uniform vec3 uCol; varying vec3 vN; varying vec3 vW; varying float vT;
void main() { vec3 v = normalize(cameraPosition - vW); float e = pow(abs(dot(normalize(vN), v)), 2.0); float a = e * smoothstep(0.0, 0.25, vT) * (1.0 - smoothstep(0.75, 1.0, vT)) * 0.85; gl_FragColor = vec4(uCol, a); }`,
    });
    const shaft = new THREE.Mesh(geo, mat);
    shaft.position.copy(from);
    shaft.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), to.clone().sub(from).normalize());
    shaft.renderOrder = 4;
    shaft.frustumCulled = false;
    group.add(shaft);
  }

  // ── 远处：西边一道冻住的闪电（白树），北面远处一线矮浪 ──
  {
    const tree = new THREE.Mesh(lightningTree(77), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.6, 3.0), fog: false }));
    tree.position.set(-560, -10, -70);
    group.add(tree);
    const farGeo = waveGeometry(-900, 900, 12, false, 0.6, -420, 0.4);
    group.add(new THREE.Mesh(farGeo, iceF), new THREE.Mesh(farGeo, coreF));
  }

  // 可走范围：两道浪脚之间（浪本身不进碰撞：浪脚就是可玩区的边）
  const bound = (x: number, z: number): number => Math.max(WAVE.north + footAt(x) - z, z - WAVE.south, Math.abs(x) - WAVE.halfX);
  const fog = rig.fog;
  const ices = [iceN, iceS, iceF, coreN, coreS, coreF];
  let shadeT = 0;
  const stats = meshStats(group);
  return {
    id: '2-1', title: '北冥冻海 · 2-1 浪谷',
    subtitle: '十层楼高的冻浪，浪里悬着整条船；半透明的冰、透光的浪尖、冰里的影子',
    group, sky, terrain, world, bound,
    views: [
      { id: 'key', name: '主视觉（对照概念图）', pos: [46, 0, 22], look: [2, 22, -10], walk: true, fov: 76 },
      { id: 'ship', name: '冰里的船', pos: [16, 0, 10], look: [12, 22, -20], walk: true, fov: 72 },
      { id: 'lip', name: '浪唇底下抬头', pos: [50, 0, 6], look: [56, 44, 16], walk: true, fov: 80 },
      { id: 'trough', name: '顺着谷底看', pos: [-70, 0, 36], look: [40, 10, 30], walk: true },
      { id: 'shadow', name: '冰里有影', pos: [-10, 0, 16], look: [-22, 15, -8], walk: true, fov: 70 },
      { id: 'rain', name: '冻住的雨', pos: [6, 0, 58], look: [-20, 8, 28], walk: true },
      { id: 'wide', name: '高处总览（飞行）', pos: [-10, 18, 66], look: [30, 24, -20], walk: false, fov: 75 },
    ],
    shots: [
      { name: '2-1_key', view: 'key', after: 0.3, at: 0 },
      { name: '2-1_ship', view: 'ship', after: 0.3, at: 0 },
      { name: '2-1_lip', view: 'lip', after: 0.3, at: 0 },
      { name: '2-1_trough', view: 'trough', after: 0.3, at: 0 },
      { name: '2-1_shadow', view: 'shadow', after: 0.3, at: 5.5 },
      { name: '2-1_rain', view: 'rain', after: 0.3, at: 0 },
      { name: '2-1_key_nopost', view: 'key', after: 0.3, post: false, at: 0 },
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
    },
    prepareShot(s) { shadeT = s.at ?? 0; },
    stats,
  };
}

export const WAVE_SAMPLE: SampleModule = { light: WAVE.light, build };
