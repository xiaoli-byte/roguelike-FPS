/**
 * 冰爆的主形（Unity Fx/FrostBurst.cs + SF_FxCrystal.shader，fx-style §三「冰」：块面清楚的低多边形冰晶，亮面白、暗面冰蓝、暗边蓝灰）：
 *   一簇冰晶从爆心往外「长」出来（蓄，0.08 s，带一点过冲）→ 0.1 s 时整簇崩开、和一把碎冰一起往外翻飞（爆）→ 落地弹一下，
 *   最后四成寿命里一面一面地碎掉（余韵，0.65 s 内全部退场）。
 *   冰晶是不透明的卡通冰：每个面按主光分三阶（亮面 / 冰蓝 / 蓝灰）、面法线哈希错开一点明暗、棱边一道蓝灰暗线（顶点色 = 到棱的距离），
 *   离镜头 1.6 m 以内的面也一块块掉（贴脸的冰爆不挡屏）；三种程序网格（长六棱、粗五棱、扁四棱，确定性抖动）。
 *   预算：块数乘画质密度、过同屏粒子预算（一块算一颗）；全场上限 64 × 画质风格倍率（至少 8），满了不再生成。池化，换关清场。
 * 受光：和手绘弹孔同一组场景主光（FxSystem.syncSceneLight 换关时取），没有时用缺省的白天光。
 */
import * as THREE from 'three';
import { roundHalfEven } from './budget';
import type { FxRuntime } from './runtime';

export const FROST_BASE_CAP = 64;
export const FROST_GROW_TIME = 0.08, FROST_POP_AT = 0.1, FROST_GRAVITY = 18;
/** 冰的三阶 + 棱边（FxToon.Crystal 的 _Light / _Main / _Dark / _Edge，sRGB） */
export const CRYSTAL_COLORS = { light: [0.8, 0.92, 0.99], main: [0.36, 0.66, 0.93], dark: [0.22, 0.36, 0.58], edge: [0.15, 0.25, 0.42] } as const;

/** 全场同时存在的上限（按画质）：Max(8, Round(64 × StyleCapScale)) */
export function frostCap(styleCapScale: number): number {
  return Math.max(8, roundHalfEven(FROST_BASE_CAP * styleCapScale));
}

/** 一次冰爆的块数（预算之前；Mathf.RoundToInt = 银行家舍入）：爆心一簇 Clamp(Round((5 + 0.4 r) × 密度), 3, 8)，碎冰 Clamp(Round((5 + 1.5 r) × 密度), 2, 16)；r 先钳到 0.6–8 */
export function frostCounts(radius: number, density: number): { cluster: number; shards: number } {
  const r = Math.min(8, Math.max(0.6, radius));
  return {
    cluster: Math.min(8, Math.max(3, roundHalfEven((5 + r * 0.4) * density))),
    shards: Math.min(16, Math.max(2, roundHalfEven((5 + r * 1.5) * density))),
  };
}

/** 爆心冰晶的长度（Clamp(0.56 r, 0.4, 2.9)）与个头系数（Clamp(√(r / 3), 0.6, 1.7)） */
export const frostSpikeLength = (radius: number): number => Math.min(2.9, Math.max(0.4, Math.min(8, Math.max(0.6, radius)) * 0.56));
export const frostSizeK = (radius: number): number => Math.min(1.7, Math.max(0.6, Math.sqrt(Math.min(8, Math.max(0.6, radius)) / 3)));

/** 蓄：从爆心长出来（缓出 + 一点过冲），u = a / GrowTime */
export function frostGrow(u: number): number {
  u = Math.min(1, Math.max(0, u));
  return u * (2 - u) * (1 + 0.12 * Math.sin(u * Math.PI));
}

// ───────────────────────────── 网格 ─────────────────────────────

/** FrostBurst.Hash：确定性抖动 */
export function crystalHash(i: number, seed: number): number {
  let h = (Math.imul(i, 374761393) + Math.imul(seed, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return (h & 0xffffff) / 16777215;
}

type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * 冰晶网格（中心在原点、沿 y 长 1、截面半径约 0.5）：0 = 长六棱双尖、1 = 粗五棱（顶尖歪一点）、2 = 扁四棱碎片。
 * 侧面是四边形（两个三角形，对角线那条棱不画），上下各收成一个尖。每个三角形独立顶点 + 面法线，顶点色 = 重心坐标（不画的棱那一维抬到 1）
 */
export function crystalGeometry(variant: number): THREE.BufferGeometry {
  const n = variant === 1 ? 5 : variant === 2 ? 4 : 6;
  const yA = variant === 1 ? -0.22 : -0.3, yB = variant === 1 ? 0.14 : 0.22;
  const ringA: V3[] = [], ringB: V3[] = [];
  for (let i = 0; i < n; i++) {
    const ang = ((i + crystalHash(i, 3 + variant) * 0.35) * Math.PI * 2) / n;
    const ra = 0.5 * (0.82 + 0.3 * crystalHash(i, 11 + variant));
    const rb = ra * (0.78 + 0.2 * crystalHash(i, 17 + variant));
    const sx = variant === 2 ? 1.25 : 1, sz = variant === 2 ? 0.45 : 1;
    ringA.push([Math.cos(ang) * ra * sx, yA + 0.06 * (crystalHash(i, 23 + variant) - 0.5), Math.sin(ang) * ra * sz]);
    ringB.push([Math.cos(ang) * rb * sx, yB + 0.08 * (crystalHash(i, 29 + variant) - 0.5), Math.sin(ang) * rb * sz]);
  }
  const top: V3 = [variant === 1 ? 0.12 : 0.03, 0.5, variant === 1 ? -0.06 : 0.02];
  const bottom: V3 = [-0.02, variant === 1 ? -0.4 : -0.5, 0.03];
  const tris: V3[] = [], hide: number[] = [];
  const add = (a: V3, b: V3, c: V3, hideEdge: number) => {
    const center: V3 = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
    // 朝外：叉积指向远离中心的一侧（同样的坐标、同样的叉积公式，Unity 左手顺时针 = 三右手逆时针，照抄即可）
    if (dot(cross(sub(b, a), sub(c, a)), center) < 0) {
      [b, c] = [c, b];
      if (hideEdge === 1) hideEdge = 2;
      else if (hideEdge === 2) hideEdge = 1;
    }
    tris.push(a, b, c);
    hide.push(hideEdge);
  };
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    add(ringA[i], ringB[j], ringA[j], 2);
    add(ringA[i], ringB[i], ringB[j], 1);
    add(ringB[i], top, ringB[j], -1);
    add(ringA[j], bottom, ringA[i], -1);
  }
  const pos = new Float32Array(tris.length * 3), nrm = new Float32Array(tris.length * 3), col = new Float32Array(tris.length * 3);
  for (let t = 0; t < tris.length; t += 3) {
    const fn = cross(sub(tris[t + 1], tris[t]), sub(tris[t + 2], tris[t]));
    const l = Math.hypot(fn[0], fn[1], fn[2]) || 1;
    const h = hide[t / 3];
    for (let k = 0; k < 3; k++) {
      const o = (t + k) * 3;
      pos.set(tris[t + k], o);
      nrm.set([fn[0] / l, fn[1] / l, fn[2] / l], o);
      col.set([k === 0 || h === 0 ? 1 : 0, k === 1 || h === 1 ? 1 : 0, k === 2 || h === 2 ? 1 : 0], o);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

// ───────────────────────────── 着色（SF_FxCrystal） ─────────────────────────────

const VERT = /* glsl */ `
attribute vec3 color;
varying vec3 vN;
varying vec3 vW;
varying vec3 vBary;
varying float vFogDepth;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vBary = color;
  vec4 mv = viewMatrix * w;
  vFogDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const FRAG = /* glsl */ `
uniform vec4 uParams;
uniform vec3 uLight; uniform vec3 uMain; uniform vec3 uDark; uniform vec3 uEdge;
uniform vec3 uLightDir; uniform vec3 uLightCol;
varying vec3 vN;
varying vec3 vW;
varying vec3 vBary;
varying float vFogDepth;
#ifdef USE_FOG
  uniform vec3 fogColor;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
#endif
float crystalStep(float v, float edge) {
  float w = max(fwidth(v), 1e-3) * 1.2;
  return clamp((v - edge) / w + 0.5, 0.0, 1.0);
}
void main() {
  vec3 N = normalize(vN);
  // 面哈希：同一个面上是常数（面法线 + 种子），决定这一面的明暗错位、碎掉的先后
  float facet = fract(sin(dot(floor(N * 9.0 + 0.5) + uParams.z, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  float camDist = distance(vW, cameraPosition);
  float near = 1.0 - clamp((camDist - 0.5) / 1.1, 0.0, 1.0);
  if (facet - max(clamp(uParams.x, 0.0, 1.0), near) * 1.02 + 0.01 < 0.0) discard;
  float ndl = dot(N, normalize(uLightDir)) * 0.5 + 0.5;
  float v = ndl + (facet - 0.5) * 0.3 + clamp(uParams.y, 0.0, 1.0) * 0.25;
  // 亮面只给最朝光的那几面（逆光、顺光都是冰蓝为主，不会整簇发白）
  float lit = crystalStep(v, 0.8), mid = crystalStep(v, 0.36);
  vec3 col = mix(uDark, uMain, mid);
  col = mix(col, uLight, lit);
  // 场景太暗时（夜里的冰窟）跟着压一点，但不压到发黑
  float lum = clamp(dot(uLightCol, vec3(0.3, 0.59, 0.11)), 0.0, 1.0);
  col *= mix(0.78, 1.0, lum);
  // 棱边：到棱的最近距离（按屏幕导数 1–1.5 像素宽），蓝灰暗线
  float e = min(vBary.x, min(vBary.y, vBary.z));
  float ew = fwidth(e);
  float edge = 1.0 - smoothstep(ew * 0.5, ew * 1.5, e);
  col = mix(col, uEdge, edge * 0.85);
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogF = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
  #else
    float fogF = smoothstep(fogNear, fogFar, vFogDepth);
  #endif
  col = mix(col, fogColor, fogF);
#endif
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

const srgb = (c: readonly number[]): THREE.Color => new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);

interface Shard {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  pos: THREE.Vector3; vel: THREE.Vector3; dir: THREE.Vector3; spinAxis: THREE.Vector3;
  rot: THREE.Quaternion;
  age: number; delay: number; life: number; size: number; length: number; spin: number; groundY: number; seed: number;
  cluster: boolean; flying: boolean;
}

/** 场景主光（同手绘弹孔：FxDecals.light） */
export interface CrystalLight { dir: THREE.Vector3; color: THREE.Vector3 }

const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class FrostBurst {
  readonly group = new THREE.Group();
  private readonly live: Shard[] = [];
  private readonly pool: Shard[] = [];
  private geos: THREE.BufferGeometry[] | null = null;
  private base: THREE.ShaderMaterial | null = null;
  /** 累计生成的块数（测试 / 实机核对） */
  readonly stats = { spawned: 0, bursts: 0 };

  constructor(private readonly rt: FxRuntime, private readonly light: CrystalLight) {
    this.group.name = 'fx.frostBurst';
  }

  /** 场上的冰晶块数 */
  get activeCount(): number {
    return this.live.length;
  }

  get cap(): number {
    return frostCap(this.rt.budget.styleCapScale);
  }

  private material(): THREE.ShaderMaterial {
    if (!this.base) {
      this.base = new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
          uParams: { value: new THREE.Vector4() },
          uLight: { value: srgb(CRYSTAL_COLORS.light) }, uMain: { value: srgb(CRYSTAL_COLORS.main) },
          uDark: { value: srgb(CRYSTAL_COLORS.dark) }, uEdge: { value: srgb(CRYSTAL_COLORS.edge) },
          uLightDir: { value: new THREE.Vector3(0.4, 0.8, 0.3) }, uLightCol: { value: new THREE.Vector3(1, 1, 1) },
        }]),
        vertexShader: VERT, fragmentShader: FRAG, fog: true, side: THREE.FrontSide,
      });
      this.base.name = 'fx.crystal';
    }
    return this.base;
  }

  private take(variant: number): Shard {
    this.geos ??= [crystalGeometry(0), crystalGeometry(1), crystalGeometry(2)];
    let s = this.pool.pop();
    if (!s) {
      const mat = this.material().clone();
      // 场景主光两边共用一份（换关时 syncSceneLight 写进 FxDecals.light）
      mat.uniforms.uLightDir.value = this.light.dir;
      mat.uniforms.uLightCol.value = this.light.color;
      const mesh = new THREE.Mesh(this.geos[0], mat);
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.name = 'fx.crystal';
      s = {
        mesh, pos: new THREE.Vector3(), vel: new THREE.Vector3(), dir: new THREE.Vector3(), spinAxis: new THREE.Vector3(), rot: new THREE.Quaternion(),
        age: 0, delay: 0, life: 1, size: 1, length: 1, spin: 0, groundY: 0, seed: 0, cluster: false, flying: false,
      };
    }
    s.mesh.geometry = this.geos[Math.min(2, Math.max(0, variant))];
    s.age = 0;
    s.seed = Math.random() * 40;
    return s;
  }

  /**
   * 一次冰爆的冰晶：center = 爆心，radius = 冰爆半径（0.6–8 m）。返回实际生成的块数（预算 / 上限砍掉的不算）。
   * 爆心一簇 5–8 根（长 0.56 r、≤ 2.9 m）+ 碎冰 5 + 1.5 r 块（≤ 16），都乘画质密度
   */
  spawn(center: THREE.Vector3, radius: number): number {
    if (!Number.isFinite(center.x + center.y + center.z) || !(radius > 0)) return 0;
    radius = Math.min(8, Math.max(0.6, radius));
    let { cluster: nCluster, shards: nShards } = frostCounts(radius, this.rt.density);
    const room = this.cap - this.live.length;
    let want = Math.min(nCluster + nShards, Math.max(0, room));
    want = this.rt.budget.allow(want, false, this.rt.host.frame());
    if (want <= 0) return 0;
    nCluster = Math.min(nCluster, want);
    nShards = want - nCluster;
    let gy = this.rt.host.groundY(center.x, center.y + 0.5, center.z, radius * 1.5 + 2);
    if (!Number.isFinite(gy)) gy = center.y - 50;
    const sizeK = frostSizeK(radius);
    const spikeLen = frostSpikeLength(radius);
    const az0 = Math.random() * Math.PI * 2;
    const R = (a: number, b: number) => a + Math.random() * (b - a);
    // 爆心一簇：往上半球张开的冰晶，从爆心长出来
    for (let i = 0; i < nCluster; i++) {
      const az = az0 + (i * Math.PI * 2) / nCluster + R(-0.3, 0.3);
      const el = R(0.25, 1.05);
      const s = this.take(i % 3 === 1 ? 1 : 0);
      s.cluster = true;
      s.flying = false;
      s.dir.set(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
      s.pos.copy(center);
      s.length = spikeLen * R(0.75, 1.15);
      s.size = s.length * R(0.4, 0.5);
      s.rot.setFromUnitVectors(UP, s.dir).multiply(_q.setFromAxisAngle(UP, Math.random() * Math.PI * 2));
      // 崩开时沿自己的方向飞出去（贴地的少飞一点，往上的多翻一点）
      s.vel.copy(s.dir).multiplyScalar(R(3.5, 6.5) * sizeK).add(_v.set(0, R(1.5, 3), 0));
      s.spin = R(240, 520);
      randomOnSphere(s.spinAxis);
      s.delay = 0;
      s.life = FROST_POP_AT + R(0.42, 0.52);
      s.groundY = gy;
      this.begin(s);
    }
    // 碎冰：崩开那一刻一起往外翻
    for (let i = 0; i < nShards; i++) {
      const s = this.take(i % 3);
      const d = randomOnSphere(s.dir);
      d.y = Math.abs(d.y) * 0.8 + 0.2;
      d.normalize();
      s.cluster = false;
      s.flying = true;
      s.pos.copy(center).addScaledVector(d, radius * 0.12);
      s.size = R(0.2, 0.42) * sizeK;
      s.length = s.size * R(1.5, 2.3);
      randomRotation(s.rot);
      s.vel.copy(d).multiplyScalar(R(5, 10) * sizeK).add(_v.set(0, R(1.5, 3.5), 0));
      s.spin = R(360, 760);
      randomOnSphere(s.spinAxis);
      s.delay = FROST_POP_AT - 0.02;
      s.life = R(0.42, 0.55);
      s.groundY = gy;
      this.begin(s);
    }
    this.stats.spawned += want;
    this.stats.bursts++;
    return want;
  }

  private begin(s: Shard): void {
    this.live.push(s);
    this.group.add(s.mesh);
    s.mesh.visible = s.delay <= 0;
    this.place(s, 0);
  }

  update(dt: number): void {
    if (!(dt > 0)) return;
    for (let i = this.live.length - 1; i >= 0; i--) {
      const s = this.live[i];
      s.age += dt;
      if (s.age < s.delay) continue;
      s.mesh.visible = true;
      const a = s.age - s.delay;
      if (a >= s.life) {
        s.mesh.visible = false;
        s.mesh.removeFromParent();
        this.pool.push(s);
        this.live.splice(i, 1);
        continue;
      }
      if (s.cluster && !s.flying && a >= FROST_POP_AT) {
        // 整簇崩开：从「长在爆心的冰晶」变成往外飞的一块（位置挪到冰晶中段，免得一下跳到爆心）
        s.flying = true;
        s.pos.addScaledVector(s.dir, s.length * 0.5);
      }
      if (s.flying) {
        s.vel.y -= FROST_GRAVITY * dt;
        s.vel.multiplyScalar(Math.exp(-0.8 * dt));
        s.pos.addScaledVector(s.vel, dt);
        s.rot.premultiply(_q.setFromAxisAngle(s.spinAxis, (s.spin * dt * Math.PI) / 180));
        const floor = s.groundY + s.size * 0.35;
        if (s.pos.y < floor) {
          // 落地弹一下、就地打转减慢
          s.pos.y = floor;
          if (s.vel.y < 0) s.vel.y = -s.vel.y * 0.3;
          s.vel.x *= 0.55;
          s.vel.z *= 0.55;
          s.spin *= 0.6;
        }
      }
      this.place(s, a);
    }
  }

  private place(s: Shard, a: number): void {
    const k = s.life > 0 ? a / s.life : 0;
    // 余韵：最后四成寿命里一面一面地碎掉，同时缩一点
    const shatter = Math.min(1, Math.max(0, (k - 0.6) / 0.4));
    const shrink = 1 - 0.35 * shatter;
    // 刚崩开的那一下亮一点（往亮面推），0.12 s 内退掉
    const flash = s.cluster ? Math.min(1, Math.max(0, 1 - Math.abs(a - FROST_POP_AT) / 0.1)) * 0.45 : Math.min(1, Math.max(0, 1 - a / 0.1)) * 0.3;
    const m = s.mesh;
    if (s.cluster && !s.flying) {
      // 蓄：从爆心长出来，根部钉在爆心
      const grow = frostGrow(a / FROST_GROW_TIME);
      const len = Math.max(0.02, s.length * grow);
      m.position.copy(s.pos).addScaledVector(s.dir, len * 0.5);
      m.quaternion.copy(s.rot);
      const w = s.size * Math.max(0.15, grow);
      m.scale.set(w, len, w);
    } else {
      m.position.copy(s.pos);
      m.quaternion.copy(s.rot);
      m.scale.set(s.size * shrink, s.length * shrink, s.size * shrink);
    }
    (m.material.uniforms.uParams.value as THREE.Vector4).set(shatter, flash, s.seed, 0);
  }

  clear(): void {
    for (const s of this.live) {
      s.mesh.visible = false;
      s.mesh.removeFromParent();
      this.pool.push(s);
    }
    this.live.length = 0;
  }
}

function randomOnSphere(out: THREE.Vector3): THREE.Vector3 {
  const z = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - z * z);
  return out.set(r * Math.cos(a), z, r * Math.sin(a));
}

function randomRotation(out: THREE.Quaternion): THREE.Quaternion {
  const u1 = Math.random(), u2 = Math.random() * Math.PI * 2, u3 = Math.random() * Math.PI * 2;
  const a = Math.sqrt(1 - u1), b = Math.sqrt(u1);
  return out.set(a * Math.sin(u2), a * Math.cos(u2), b * Math.sin(u3), b * Math.cos(u3));
}
