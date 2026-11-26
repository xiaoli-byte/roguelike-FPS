/**
 * 粒子运行时（Unity FxRuntime + FxSetup）：
 *   每种粒子风格一个共享发射器（世界空间、逐颗发射），GPU 上是一份实例化面片（一次绘制）；CPU 积分速度、重力、阻尼、贴地弹跳、自转，
 *   大小随寿命线性变到 grow 倍、透明度按 FxSetup.FadeGradient 的关键帧插值（同 Shuriken 的渐变）。
 *   每次 Fx 调用占一个「作业」槽（池化，上限 384）：记着发进了哪些发射器、闪光灯、贴地环、还没到点的延迟层；
 *   句柄取消时把这一次发出的粒子寿命截到 0.08 s，灯和环一起淡出。
 *   预算：每层数量 × 画质密度（至少 1 颗），再过同屏总预算（budget.ts）；每种风格的上限 = maxParticles × 画质倍率（满了新发的丢弃）。
 * 冲击环的竖直光墙（Unity FxRuntime.Wall）也在这里池化。
 */
import * as THREE from 'three';
import type { QualityProfile } from '../../core/QualityTiers';
import { FxBudget, roundHalfEven } from './budget';
import { linear, srgbToLinear } from './color';
import { FxHandle, FxSlot } from './handle';
import type { FxLightPool } from './lights';
import { KIND_ATLAS, KIND_PROC, KIND_TOON, PARTICLE_VERT, particleFrag } from './particleShader';
import {
  type FxLayer, type FxParticleDef, type FxPreset, type FxRgba, allPresets, colorOf, getPreset, isDustColor, lerpRgba, rgba, toneGround, WHITE,
} from './presets';
import { ATLAS_COLUMNS, ATLAS_ROWS, BLAST_COLUMNS, BLAST_ROWS, fxTexture } from './textures';
import type { FxDecalKind, FxFade } from './types';
import { FX_TEXTURE_CELL } from './types';

const MAX_JOBS = 384;

/** 特效系统对外界的需求（FxSystem 用 GameContext 实现；测试 / 检视页可以给假的） */
export interface FxHost {
  camera(): THREE.Camera | null;
  /** (x, z) 处、y 以下 maxDrop 米内的地面高度；没有返回 −Infinity */
  groundY(x: number, y: number, z: number, maxDrop: number): number;
  quality(): QualityProfile;
  /** 章节（1 起算）：烟尘按章节换调子（FxTone） */
  chapter(): number;
  /** 关卡 id（如 "3-2"）：第三章的危险预警换品红 */
  levelId(): string;
  frame(): number;
  /** 震屏（已按距离衰减过的强度、时长） */
  shake(strength: number, duration: number): void;
  /** 枪模相机 / 场景（第一人称枪口火焰画进去；M11b 第二段）。检视页 / 测试桩没有 */
  viewCamera?(): THREE.PerspectiveCamera | null;
  viewScene?(): THREE.Scene | null;
  /** 玩家速度（抛壳带上，跑动时弹壳不往后飞） */
  playerVelocity?(out: THREE.Vector3): THREE.Vector3;
  /** 在世界里播一个音效（抛壳落地的叮当） */
  sound?(id: string, at: THREE.Vector3, volume: number, pitch: number): void;
}

/** 运行时要调用的兄弟模块（engine 组装时接上） */
export interface FxRuntimeLinks {
  lights: FxLightPool;
  /** Fx.Ring：贴地冲击环（预警系统的冲击环 + 中小型环的竖直光墙） */
  ring(center: THREE.Vector3, radius: number, color: FxRgba, duration: number, band: boolean): FxHandle;
  /** FxDecals.Sprite：贴花（爆炸焦痕、蚀液溅痕） */
  decal(kind: FxDecalKind, point: THREE.Vector3, normal: THREE.Vector3, size: number, heat: number, life: number): FxHandle;
}

// ───────────────────────────── 透明度曲线（FxSetup.FadeGradient） ─────────────────────────────

type Keys = { t: Float32Array; a: Float32Array };

function keysOf(fade: FxFade | 'WebOut' | 'WebSmoke' | 'WebHold', a0: number): Keys {
  const make = (f: (t: number) => number, ts: number[]): Keys => ({ t: Float32Array.from(ts), a: Float32Array.from(ts.map(t => a0 * f(t))) });
  switch (fade) {
    case 'Quadratic': return make(t => (1 - t) * (1 - t), [0, 0.15, 0.35, 0.6, 1]);
    case 'Smoke': return make(t => Math.min(1, t * 7) * (1 - t) * (1 - t * 0.3), [0, 0.143, 0.3, 0.5, 0.7, 0.85, 1]);
    case 'Hold': return { t: Float32Array.from([0, 0.7, 1]), a: Float32Array.from([a0, a0, 0]) };
    case 'Flicker': {
      const t: number[] = [], a: number[] = [];
      for (let i = 0; i < 8; i++) {
        const x = i / 7;
        t.push(x);
        a.push(a0 * (1 - x) * (i % 2 === 0 ? 1 : 0.62));
      }
      return { t: Float32Array.from(t), a: Float32Array.from(a) };
    }
    case 'Streak': return make(t => (1 - t) * (1 - t * 0.4), [0, 0.5, 1]);
    case 'Linger': {
      const ss = (e0: number, e1: number, x: number) => {
        const k = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
        return k * k * (3 - 2 * k);
      };
      return make(t => ss(0, 1, t / 0.25) * ss(0, 1, (1 - t) / 0.35), [0, 0.12, 0.25, 0.45, 0.65, 0.82, 1]);
    }
    default: return { t: Float32Array.from([0, 1]), a: Float32Array.from([a0, 0]) };
  }
}

function sampleKeys(k: Keys, t: number): number {
  const ts = k.t, as = k.a;
  if (t <= ts[0]) return as[0];
  for (let i = 1; i < ts.length; i++) {
    if (t <= ts[i]) {
      const u = (t - ts[i - 1]) / (ts[i] - ts[i - 1]);
      return as[i - 1] + (as[i] - as[i - 1]) * u;
    }
  }
  return as[as.length - 1];
}

// ───────────────────────────── 发射器 ─────────────────────────────

/** 网页特效分层的扩展（webStyles.ts）：程序形状、网页的透明度曲线、落地即停 */
export interface WebParticleExt {
  /** 程序形状号（particleShader.ts FRAG_PROC：0 柔光 1 火花 2 团块烟 3 碎屑 4 火舌 5 星芒 6 符点） */
  proc?: number;
  /** 网页的透明度曲线：烟 / 保持 / 闪烁（sin）/ 线性 */
  webFade?: 'out' | 'smoke' | 'hold' | 'flicker';
  /** 有重力的粒子落地停住（不弹的就贴地滑停，同原 Particles.ts） */
  land?: boolean;
}

const QUAD = (() => {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
})();

const _c = rgba(0, 0, 0, 1);
const _lin = { r: 0, g: 0, b: 0 };

export class Emitter {
  readonly id: string;
  readonly def: FxParticleDef & WebParticleExt;
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  capacity: number;
  n = 0;

  // CPU 状态（压紧存放：[0, n) 都活着）
  private px!: Float32Array; private py!: Float32Array; private pz!: Float32Array;
  private vx!: Float32Array; private vy!: Float32Array; private vz!: Float32Array;
  private size0!: Float32Array; private age!: Float32Array; private life!: Float32Array;
  private rot!: Float32Array; private spin!: Float32Array; private grav!: Float32Array; private ground!: Float32Array;
  private cr!: Float32Array; private cg!: Float32Array; private cb!: Float32Array; private ca!: Float32Array;
  private rnd!: Float32Array; private tag!: Uint32Array;
  // GPU
  private geo!: THREE.InstancedBufferGeometry;
  private aPos!: THREE.InstancedBufferAttribute; private aVel!: THREE.InstancedBufferAttribute;
  private aSizeRot!: THREE.InstancedBufferAttribute; private aColor!: THREE.InstancedBufferAttribute; private aMisc!: THREE.InstancedBufferAttribute;
  private readonly keys: Keys | null;
  private readonly frameFirst: number;
  private readonly frameSpan: number;
  private readonly cycles: number;

  constructor(preset: FxPreset, capacity: number) {
    this.id = preset.id;
    const def = preset.particle as FxParticleDef & WebParticleExt;
    this.def = def;
    this.capacity = Math.max(16, capacity);
    this.keys = def.webFade ? null : keysOf(def.fade, def.alpha);
    const fb = def.flipbook;
    if (fb) {
      const total = Math.max(1, fb.columns * fb.rows);
      const first = Math.min(total - 1, Math.max(0, fb.first));
      const count = Math.min(total - first, Math.max(1, fb.count));
      this.frameFirst = first;
      this.frameSpan = count <= 1 ? 0 : count - 0.001;
      this.cycles = Math.max(0.05, fb.cycles);
    } else {
      this.frameFirst = FX_TEXTURE_CELL[def.texture] ?? 0;
      this.frameSpan = 0;
      this.cycles = 1;
    }
    this.material = makeMaterial(def);
    this.allocate(this.capacity);
    this.mesh = new THREE.Mesh(this.geo, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.name = `fx.style.${preset.id}`;
    this.mesh.renderOrder = renderOrderOf(def);
  }

  private allocate(cap: number): void {
    const F = (k = 1) => new Float32Array(cap * k);
    const old = this.n > 0 ? this.snapshot() : null;
    this.px = F(); this.py = F(); this.pz = F(); this.vx = F(); this.vy = F(); this.vz = F();
    this.size0 = F(); this.age = F(); this.life = F(); this.rot = F(); this.spin = F(); this.grav = F(); this.ground = F();
    this.cr = F(); this.cg = F(); this.cb = F(); this.ca = F(); this.rnd = F(); this.tag = new Uint32Array(cap);
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', QUAD.getAttribute('position'));
    geo.setIndex(QUAD.getIndex());
    const inst = (k: number) => new THREE.InstancedBufferAttribute(new Float32Array(cap * k), k).setUsage(THREE.DynamicDrawUsage);
    this.aPos = inst(3); this.aVel = inst(3); this.aSizeRot = inst(2); this.aColor = inst(4); this.aMisc = inst(4);
    geo.setAttribute('iPos', this.aPos);
    geo.setAttribute('iVel', this.aVel);
    geo.setAttribute('iSizeRot', this.aSizeRot);
    geo.setAttribute('iColor', this.aColor);
    geo.setAttribute('iMisc', this.aMisc);
    geo.instanceCount = 0;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.geo?.dispose();
    this.geo = geo;
    if (this.mesh) this.mesh.geometry = geo;
    this.n = 0;
    if (old) for (const p of old) if (this.n < cap) this.restore(p);
  }

  private snapshot(): number[][] {
    const out: number[][] = [];
    for (let i = 0; i < this.n; i++) {
      out.push([this.px[i], this.py[i], this.pz[i], this.vx[i], this.vy[i], this.vz[i], this.size0[i], this.age[i], this.life[i], this.rot[i], this.spin[i],
        this.grav[i], this.ground[i], this.cr[i], this.cg[i], this.cb[i], this.ca[i], this.rnd[i], this.tag[i]]);
    }
    return out;
  }

  private restore(p: number[]): void {
    const i = this.n++;
    [this.px[i], this.py[i], this.pz[i], this.vx[i], this.vy[i], this.vz[i], this.size0[i], this.age[i], this.life[i], this.rot[i], this.spin[i],
      this.grav[i], this.ground[i], this.cr[i], this.cg[i], this.cb[i], this.ca[i], this.rnd[i], this.tag[i]] = p;
  }

  /** 画质变了：上限按新倍率重设（存活的尽量保留） */
  resize(cap: number): void {
    cap = Math.max(16, cap);
    if (cap === this.capacity) return;
    this.capacity = cap;
    this.allocate(cap);
  }

  /**
   * 发一颗：世界坐标 / 速度；size 是直径（米）；颜色是线性 rgb + 透明度；ground = 落地高度（−Infinity = 不落地）。
   * 满了丢弃（Unity 发射器 ringBufferMode = Disabled）。返回是否发出
   */
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, r: number, g: number, b: number, a: number,
    tag: number, ground: number, gravity = this.def.gravity): boolean {
    if (this.n >= this.capacity || !(life > 0) || !(size > 0) || !Number.isFinite(x + y + z + vx + vy + vz + gravity)) return false;
    const i = this.n++;
    this.px[i] = x; this.py[i] = y; this.pz[i] = z;
    this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
    this.size0[i] = size; this.age[i] = 0; this.life[i] = life;
    this.rot[i] = this.def.randomRotation ? Math.random() * Math.PI * 2 : 0;
    const spin = (this.def.spin * Math.PI) / 180;
    this.spin[i] = spin > 0 ? (Math.random() * 2 - 1) * spin : 0;
    this.grav[i] = gravity;
    this.ground[i] = ground;
    this.cr[i] = r; this.cg[i] = g; this.cb[i] = b; this.ca[i] = a;
    this.rnd[i] = Math.random();
    this.tag[i] = tag;
    return true;
  }

  /** 把带某个标签的粒子寿命截到 keep 秒（取消用） */
  kill(tag: number, keep: number): void {
    for (let i = 0; i < this.n; i++) {
      if (this.tag[i] !== tag) continue;
      if (this.life[i] - this.age[i] > keep) this.life[i] = this.age[i] + keep;
    }
  }

  clear(): void {
    this.n = 0;
    this.geo.instanceCount = 0;
  }

  update(dt: number): void {
    const d = this.def;
    if (dt > 0) {
      const damp = d.drag > 0 ? Math.exp(-d.drag * dt) : 1;
      const bounce = d.bounce, land = !!d.land;
      for (let i = 0; i < this.n; i++) {
        const age = this.age[i] + dt;
        if (age >= this.life[i]) {
          this.swapOut(i);
          i--;
          continue;
        }
        this.age[i] = age;
        let vx = this.vx[i] * damp, vy = this.vy[i] * damp - this.grav[i] * dt, vz = this.vz[i] * damp;
        let py = this.py[i] + vy * dt;
        const gy = this.ground[i];
        if ((bounce || land) && py < gy && vy < 0) {
          py = gy;
          if (bounce && vy < -1.2) {
            // Shuriken 碰撞：反弹 0.32、阻尼 0.45
            vy = -vy * 0.32;
            vx *= 0.55;
            vz *= 0.55;
          } else {
            vy = 0;
            vx *= 0.4;
            vz *= 0.4;
          }
        }
        this.vx[i] = vx; this.vy[i] = vy; this.vz[i] = vz;
        this.px[i] += vx * dt; this.py[i] = py; this.pz[i] += vz * dt;
        this.rot[i] += this.spin[i] * dt;
      }
    }
    this.upload();
  }

  private swapOut(i: number): void {
    const j = --this.n;
    if (i === j) return;
    this.px[i] = this.px[j]; this.py[i] = this.py[j]; this.pz[i] = this.pz[j];
    this.vx[i] = this.vx[j]; this.vy[i] = this.vy[j]; this.vz[i] = this.vz[j];
    this.size0[i] = this.size0[j]; this.age[i] = this.age[j]; this.life[i] = this.life[j];
    this.rot[i] = this.rot[j]; this.spin[i] = this.spin[j]; this.grav[i] = this.grav[j]; this.ground[i] = this.ground[j];
    this.cr[i] = this.cr[j]; this.cg[i] = this.cg[j]; this.cb[i] = this.cb[j]; this.ca[i] = this.ca[j];
    this.rnd[i] = this.rnd[j]; this.tag[i] = this.tag[j];
  }

  private upload(): void {
    const n = this.n, d = this.def;
    const P = this.aPos.array as Float32Array, V = this.aVel.array as Float32Array, S = this.aSizeRot.array as Float32Array;
    const C = this.aColor.array as Float32Array, M = this.aMisc.array as Float32Array;
    const grow = d.grow - 1;
    for (let i = 0; i < n; i++) {
      const t = Math.min(1, this.age[i] / this.life[i]);
      P[i * 3] = this.px[i]; P[i * 3 + 1] = this.py[i]; P[i * 3 + 2] = this.pz[i];
      V[i * 3] = this.vx[i]; V[i * 3 + 1] = this.vy[i]; V[i * 3 + 2] = this.vz[i];
      S[i * 2] = this.size0[i] * (1 + grow * t);
      S[i * 2 + 1] = this.rot[i];
      let fade: number;
      if (this.keys) fade = sampleKeys(this.keys, t);
      else {
        const a0 = d.alpha;
        switch (d.webFade) {
          case 'smoke': fade = a0 * Math.min(1, t * 7) * (1 - t) * (1 - t * 0.3); break;
          case 'hold': fade = t < 0.7 ? a0 : a0 * (1 - (t - 0.7) / 0.3); break;
          case 'flicker': fade = a0 * (1 - t) * (0.65 + 0.35 * Math.sin((this.life[i] - this.age[i]) * 37 + i)); break;
          default: fade = a0 * (1 - t);
        }
      }
      C[i * 4] = this.cr[i]; C[i * 4 + 1] = this.cg[i]; C[i * 4 + 2] = this.cb[i]; C[i * 4 + 3] = this.ca[i] * fade;
      let frame = this.frameFirst;
      if (this.frameSpan > 0) {
        const k = this.cycles === 1 ? t : Math.min(1, (t * this.cycles) % 1 + (t >= 1 ? 1 : 0));
        frame = this.frameFirst + this.frameSpan * k;
      }
      M[i * 4] = frame; M[i * 4 + 1] = t; M[i * 4 + 2] = this.rnd[i]; M[i * 4 + 3] = 0;
    }
    for (const a of [this.aPos, this.aVel, this.aSizeRot, this.aColor, this.aMisc]) {
      a.clearUpdateRanges();
      if (n > 0) {
        a.addUpdateRange(0, n * a.itemSize);
        a.needsUpdate = true;
      }
    }
    this.geo.instanceCount = n;
    this.mesh.visible = n > 0;
  }

  dispose(): void {
    this.geo.dispose();
    this.material.dispose();
  }
}

/** Unity 的透明队列偏移：烟 / 透明粒子先画，发光的叠在上面；同一混合方式里 sortOrder 大的后画 */
function renderOrderOf(d: FxParticleDef & WebParticleExt): number {
  let q: number;
  if (d.flipbook) q = d.flipbook.material === 'M_Fx_ToonSmoke' ? 1 : d.flipbook.material === 'M_Fx_ToonGlow' ? 5 : 3;
  else q = d.blend === 'Additive' ? 4 : 2;
  return 10 + q + d.sortOrder * 0.5;
}

/** SF_FxToon 的材质参数（FxToon.Defs） */
const TOON: Record<string, { mode: number; erode: [number, number, number, number]; cool: [number, number, number, number]; bright: number }> = {
  M_Fx_ToonSmoke: { mode: 1, erode: [0.03, 0.96, 1.35, 0.015], cool: [0, 0, 1, 0], bright: 1 },
  M_Fx_ToonFire: { mode: 0, erode: [0.02, 0.97, 1.9, 0.015], cool: [1.0, 1.05, 0.94, 0], bright: 1.45 },
  M_Fx_ToonFlame: { mode: 0, erode: [0.02, 0.5, 2.2, 0.015], cool: [0.25, 1.1, 0.82, 0], bright: 1.45 },
  M_Fx_ToonGlow: { mode: 2, erode: [0.02, 0.95, 1.0, 0.01], cool: [0.2, 1, 0.22, 0], bright: 1.2 },
};

const materials = new Map<string, THREE.ShaderMaterial>();

function makeMaterial(d: FxParticleDef & WebParticleExt): THREE.ShaderMaterial {
  const toon = d.flipbook ? TOON[d.flipbook.material] : undefined;
  const kind = d.proc !== undefined ? KIND_PROC : toon ? KIND_TOON : KIND_ATLAS;
  const additive = kind === KIND_TOON ? false : d.blend === 'Additive';
  const render = d.render === 'Stretched' ? 'RENDER_STRETCHED' : d.render === 'Horizontal' ? 'RENDER_HORIZONTAL' : 'RENDER_BILLBOARD';
  const defines: Record<string, string> = { [render]: '' };
  if (kind === KIND_PROC) defines.KIND_PROC = '';
  if (additive) defines.ADDITIVE = '';
  const key = `${kind}|${additive}|${render}`;
  let base = materials.get(key);
  if (!base) {
    base = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        uMap: { value: null }, uGrid: { value: new THREE.Vector2(ATLAS_COLUMNS, ATLAS_ROWS) }, uStretch: { value: new THREE.Vector2(0.02, 1) },
        uBright: { value: 1 }, uNear: { value: new THREE.Vector2(0.12, 1 / 0.78) }, uToonMode: { value: 0 },
        uErode: { value: new THREE.Vector4() }, uCool: { value: new THREE.Vector4() }, uShape: { value: 0 },
      }]),
      vertexShader: PARTICLE_VERT,
      fragmentShader: particleFrag(kind, additive),
      defines,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      fog: true,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    });
    materials.set(key, base);
  }
  const m = base.clone();
  const u = m.uniforms;
  if (kind === KIND_TOON && toon) {
    u.uMap.value = fxTexture('T_Fx_Blast');
    u.uGrid.value = new THREE.Vector2(d.flipbook!.columns || BLAST_COLUMNS, d.flipbook!.rows || BLAST_ROWS);
    u.uToonMode.value = toon.mode;
    u.uErode.value = new THREE.Vector4(...toon.erode);
    u.uCool.value = new THREE.Vector4(...toon.cool);
    u.uBright.value = toon.bright;
  } else if (kind === KIND_PROC) {
    u.uShape.value = d.proc ?? 0;
    u.uBright.value = 1;
  } else {
    u.uMap.value = fxTexture('T_FxAtlas');
    u.uGrid.value = new THREE.Vector2(ATLAS_COLUMNS, ATLAS_ROWS);
    // M_Fx_ParticleAdd：HDR 偏亮 1.35（火花 / 闪光吃到泛光）；M_Fx_ParticleAlpha：1
    u.uBright.value = additive ? 1.35 : 1;
  }
  u.uStretch.value = new THREE.Vector2(d.stretchVelocity, d.stretchLength);
  m.name = `fx.particle.${kind}`;
  return m;
}

// ───────────────────────────── 作业 ─────────────────────────────

class Job extends FxSlot {
  tag = 0;
  start = 0;
  until = 0;
  readonly emitted = new Set<Emitter>();
  light = FxHandle.NONE;
  ring = FxHandle.NONE;
  extra = FxHandle.NONE;
  preset: FxPreset | null = null;
  readonly pos = new THREE.Vector3();
  readonly normal = new THREE.Vector3(0, 1, 0);
  readonly tint = rgba(1, 1, 1, 1);
  scale = 1;
  pending = 0;

  constructor(private readonly owner: FxRuntime) {
    super();
  }

  cancelFx(): void {
    this.owner.cancelJob(this);
  }

  override moveFx(position: THREE.Vector3): void {
    this.pos.copy(position);
    this.light.moveTo(position);
  }
}

// ───────────────────────────── 竖直光墙 ─────────────────────────────

class Band extends FxSlot {
  age = 0;
  duration = 1;
  radius = 1;
  height = 1;
  fade = -1;
  fadeFrom = 0;
  expand = true;
  readonly color = rgba(1, 1, 1, 1);

  constructor(readonly mesh: THREE.Mesh, readonly u: { uColor: { value: THREE.Color }; uOpacity: { value: number } }) {
    super();
  }

  cancelFx(): void {
    if (!this.active || this.fade >= 0) return;
    this.fade = 0;
    this.fadeFrom = bandOpacity(this);
  }
}

function bandOpacity(b: Band): number {
  const t = Math.min(1, Math.max(0, b.age / b.duration));
  return b.expand ? (1 - t) * 0.9 : Math.sin(t * Math.PI) * 0.85;
}

const BAND_VERT = /* glsl */ `
varying vec2 vUv;
#include <fog_pars_vertex>
void main() {
  vUv = uv;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;
const BAND_FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vUv;
#include <fog_pars_fragment>
void main() {
  vec4 t = texture2D(uMap, vUv);
  vec3 col = uColor * t.rgb * 1.25;
  float a = uOpacity * t.a;
  ${'#ifdef USE_FOG\n  float fogF = smoothstep(fogNear, fogFar, vFogDepth);\n  a *= 1.0 - fogF;\n#endif'}
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
}
`;

let bandGeo: THREE.BufferGeometry | null = null;
/** 开口圆柱面：半径 1、高 1（底在原点），uv.y = 高度 */
function bandGeometry(): THREE.BufferGeometry {
  if (bandGeo) return bandGeo;
  const segs = 48;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    pos.push(Math.sin(a), 0, Math.cos(a), Math.sin(a), 1, Math.cos(a));
    uv.push(i / segs, 0, i / segs, 1);
  }
  for (let i = 0; i < segs; i++) {
    const a = i * 2, b = a + 2;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  bandGeo = g;
  return g;
}

// ───────────────────────────── 运行时 ─────────────────────────────

const _n = new THREE.Vector3();
const _p = new THREE.Vector3();
const _d = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _fwd = new THREE.Vector3(0, 0, 1);
const _cam = new THREE.Vector3();
const _hot = rgba(1, 1, 1, 1);
const _ground = rgba(1, 1, 1, 1);
const _layerC = rgba(1, 1, 1, 1);

function onUnitSphere(out: THREE.Vector3): THREE.Vector3 {
  const u = Math.random() * 2 - 1;
  const th = Math.random() * Math.PI * 2;
  const s = Math.sqrt(1 - u * u);
  return out.set(s * Math.cos(th), u, s * Math.sin(th));
}

const range = (a: number, b: number) => a + (b - a) * Math.random();

export class FxRuntime {
  readonly group = new THREE.Group();
  readonly budget: FxBudget;
  /** 运行时钟（秒）：update 的 dt 累加 */
  now = 0;
  private readonly emitters = new Map<string, Emitter>();
  private readonly missing = new Set<string>();
  private readonly jobs: Job[] = [];
  private readonly freeJobs: Job[] = [];
  private nextTag = 0;
  private readonly bands: Band[] = [];
  private styleCapScale = 1;
  links: FxRuntimeLinks | null = null;

  constructor(readonly host: FxHost) {
    this.group.name = 'fx.runtime';
    this.budget = new FxBudget(() => host.quality());
    this.styleCapScale = host.quality().styleCapScale;
  }

  get density(): number {
    return this.budget.density;
  }

  // ── 发射器 ──

  /** 按风格预设 id 取发射器（第一次用时建；不是粒子风格返回 null，只警告一次） */
  emitter(id: string | null | undefined): Emitter | null {
    if (!id) return null;
    let e = this.emitters.get(id);
    if (e) return e;
    const p = getPreset(id);
    if (!p?.particle) {
      if (!this.missing.has(id)) {
        this.missing.add(id);
        console.warn(`[Fx] 没有粒子风格「${id}」`);
      }
      return null;
    }
    e = new Emitter(p, Math.round(p.particle.maxParticles * this.styleCapScale));
    this.emitters.set(id, e);
    this.group.add(e.mesh);
    return e;
  }

  /** 画质变了：每种风格的上限按新倍率重设 */
  applyQuality(): void {
    const k = this.host.quality().styleCapScale;
    if (k === this.styleCapScale) return;
    this.styleCapScale = k;
    for (const e of this.emitters.values()) e.resize(Math.round((getPreset(e.id)?.particle?.maxParticles ?? 1000) * k));
  }

  /** 预热：每种 Unity 粒子风格都建好发射器（材质在换关黑幕里编好，第一次爆炸不卡） */
  warmUp(): void {
    for (const p of allPresets()) if (p.particle) this.emitter(p.id);
  }

  /** 直接发一颗（sRGB 颜色；DeathDissolve 的灰烬、网页分层的单颗粒子用） */
  emitOne(e: Emitter, pos: THREE.Vector3, vel: THREE.Vector3, size: number, life: number, color: FxRgba, tag = 0, gravity?: number): boolean {
    linear(color, _lin);
    const ground = e.def.bounce || e.def.land ? this.host.groundY(pos.x, pos.y + 0.1, pos.z, 20) : -Infinity;
    return e.emit(pos.x, pos.y, pos.z, vel.x, vel.y, vel.z, size, life, _lin.r, _lin.g, _lin.b, Math.min(1, Math.max(0, color.a)), tag, ground, gravity);
  }

  /** 发一颗（线性 rgb；原 ParticlePool.spawn 的颜色约定） */
  emitLinear(e: Emitter, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, r: number, g: number, b: number,
    a: number, gravity?: number): boolean {
    const ground = (e.def.bounce || e.def.land) && (gravity ?? e.def.gravity) > 0 ? this.host.groundY(x, y + 0.1, z, 20) : -Infinity;
    return e.emit(x, y, z, vx, vy, vz, size, life, r, g, b, a, 0, ground, gravity);
  }

  // ── 作业 ──

  private takeJob(): Job {
    let j: Job;
    if (this.freeJobs.length > 0) j = this.freeJobs.pop()!;
    else if (this.jobs.length < MAX_JOBS) j = new Job(this);
    else {
      j = this.jobs.shift()!;
      j.active = false;
    }
    j.claim();
    this.nextTag = (this.nextTag + 1) >>> 0 || 1;
    j.tag = this.nextTag;
    j.start = this.now;
    j.until = this.now;
    j.emitted.clear();
    j.light = FxHandle.NONE;
    j.ring = FxHandle.NONE;
    j.extra = FxHandle.NONE;
    j.preset = null;
    j.pending = 0;
    this.jobs.push(j);
    return j;
  }

  /** 空作业（给 Fx.Ring 这类只挂灯 / 环的调用一个可取消的句柄） */
  holdJob(until: number, ring: FxHandle = FxHandle.NONE, extra: FxHandle = FxHandle.NONE): FxHandle {
    const j = this.takeJob();
    j.until = this.now + until;
    j.ring = ring;
    j.extra = extra;
    return FxHandle.of(j);
  }

  cancelJob(j: Job): void {
    if (!j.active) return;
    for (const e of j.emitted) e.kill(j.tag, 0.08);
    j.light.cancel();
    j.ring.cancel();
    j.extra.cancel();
    j.pending = 0;
    j.until = Math.min(j.until, this.now + 0.1);
  }

  /** 按预设播放：发全部层（延迟层到点再发）+ 闪光灯 + 贴地环 + 震屏 + 贴花 */
  play(p: FxPreset, pos: THREE.Vector3, normal: THREE.Vector3 | null, tint: FxRgba, scale = 1): FxHandle {
    if (!Number.isFinite(pos.x + pos.y + pos.z)) return FxHandle.NONE;
    const s = Math.min(p.scaleMax, Math.max(p.scaleMin, Number.isFinite(scale) ? scale : 1));
    if (normal && Number.isFinite(normal.x + normal.y + normal.z) && normal.lengthSq() > 1e-6) _n.copy(normal).normalize();
    else _n.set(0, 1, 0);
    const j = this.takeJob();
    j.preset = p;
    j.pos.copy(pos);
    j.normal.copy(_n);
    Object.assign(j.tint, tint);
    j.scale = s;
    if (p.includes) {
      for (const id of p.includes) {
        const inc = getPreset(id);
        if (!inc || inc === p) continue;
        for (const L of inc.layers) {
          j.until = Math.max(j.until, this.now + L.life[1]);
          this.emitLayer(j, inc, L, pos, _n, tint, s);
        }
      }
    }
    for (let i = 0; i < p.layers.length; i++) {
      const L = p.layers[i];
      j.until = Math.max(j.until, this.now + L.delay + L.life[1]);
      if (L.delay > 0 && i < 31) j.pending |= 1 << i;
      else this.emitLayer(j, p, L, pos, _n, tint, s);
    }
    const links = this.links;
    const chapter = this.host.chapter();
    if (p.light && links) {
      const spec = p.light;
      const c = colorOf(spec.color, tint, spec.fixedColor, spec.mix, chapter, _layerC);
      _p.copy(pos).addScaledVector(_n, spec.lift);
      j.light = links.lights.flash(_p, c, spec.intensity.eval(s), spec.range.eval(s), spec.life);
    }
    if (p.ring && links) {
      const spec = p.ring;
      const gy = this.host.groundY(pos.x, pos.y + 0.1, pos.z, 20);
      if (pos.y - gy < spec.heightFactor * s) j.ring = links.ring(_p.set(pos.x, gy, pos.z), spec.radius.eval(s), tint, spec.duration, spec.band);
    }
    if (p.shake) this.shakeFrom(p, pos, s);
    if (p.decal && links) {
      const spec = p.decal;
      const gy = this.host.groundY(pos.x, pos.y + 0.1, pos.z, spec.heightFactor * s + 0.1);
      if (Number.isFinite(gy)) links.decal(spec.kind, _p.set(pos.x, gy, pos.z), _d.set(0, 1, 0), spec.size.eval(s), spec.heat, spec.life);
    }
    return FxHandle.of(j);
  }

  private shakeFrom(p: FxPreset, pos: THREE.Vector3, s: number): void {
    const cam = this.host.camera();
    const spec = p.shake!;
    if (!cam) return;
    cam.getWorldPosition(_cam);
    const r = Math.max(0.1, spec.range.eval(s));
    const k = Math.min(1, Math.max(0, 1 - _cam.distanceTo(pos) / r));
    if (k <= 0.05) return;
    this.host.shake(spec.strength.eval(s) * k * k, spec.duration.eval(s) + spec.durationPerK * k);
  }

  private emitLayer(j: Job, p: FxPreset, L: FxLayer, pos: THREE.Vector3, n: THREE.Vector3, tint: FxRgba, s: number): void {
    const e = this.emitter(L.style ?? p.id);
    if (!e) return;
    const baseCount = L.count.eval(s);
    if (baseCount < 0.5) return;
    let count = Math.min(Math.max(1, L.maxCount), Math.max(1, roundHalfEven(baseCount * (L.density ? this.density : 1))));
    count = this.budget.allow(count, !L.density, this.host.frame());
    if (count <= 0) return;
    j.emitted.add(e);
    const speedK = L.speedScale.eval(s), sizeK = L.sizeScale.eval(s), spread = L.spread.eval(s);
    const bx = pos.x + n.x * L.offset, by = pos.y + n.y * L.offset, bz = pos.z + n.z * L.offset;
    const chapter = this.host.chapter();
    lerpRgba(tint, WHITE, L.mix, _hot);
    if (L.color === 'Ground') lerpRgba(toneGround(L.fixedColor, chapter, _ground), tint, L.mix, _ground);
    const shaded = L.shade[0] !== 1 || L.shade[1] !== 1;
    const ground = e.def.bounce ? this.host.groundY(bx, by + 0.1, bz, 20) : -Infinity;
    const every = Math.max(1, L.every);
    for (let i = 0; i < count; i++) {
      direction(L, n, i, count, _d);
      let ox = 0, oy = 0, oz = 0;
      if (spread > 0) {
        if (_d.lengthSq() <= 0.01) onUnitSphere(_p);
        else _p.copy(_d);
        const k = range(L.spreadMin, 1) * spread;
        ox = _p.x * k; oy = _p.y * k * L.spreadY; oz = _p.z * k;
      }
      const sp = range(L.speed[0], L.speed[1]) * speedK;
      let vx = _d.x * sp, vy = _d.y * sp + L.up, vz = _d.z * sp;
      if (L.upJitter > 0) vy += range(-L.upJitter, L.upJitter);
      let c: FxRgba;
      switch (L.color) {
        case 'Hot': c = _hot; break;
        case 'Alternate': c = i % every === 0 ? _hot : tint; break;
        case 'White': c = WHITE; break;
        case 'Fixed': c = lerpRgba(L.fixedColor, tint, L.mix, _c); break;
        case 'RandomMix': c = lerpRgba(L.fixedColor, tint, Math.random(), _c); break;
        case 'Ground': c = _ground; break;
        default: c = tint;
      }
      let r = c.r, g = c.g, b = c.b;
      if (shaded) {
        const sh = range(L.shade[0], L.shade[1]);
        r *= sh; g *= sh; b *= sh;
      }
      const a = Math.min(1, Math.max(0, tint.a * L.alpha));
      const size = range(L.size[0], L.size[1]) * sizeK;
      const life = range(L.life[0], L.life[1]);
      if (!(size > 0) || !(life > 0)) continue;
      e.emit(bx + ox, by + oy, bz + oz, vx, vy, vz, size, life, srgbToLinear(Math.max(0, r)), srgbToLinear(Math.max(0, g)), srgbToLinear(Math.max(0, b)), a,
        j.tag, ground);
    }
  }

  // ── 参数化爆发（Fx.Burst） ──

  /** Three.js fx.burst：发光粒（按重力选风格）+ 快的时候带拉丝火花 + 数量够时中心一闪；尘土色改走烟尘粒子 */
  burst(pos: THREE.Vector3, color: FxRgba, count: number, speed: number, life: number, size: number, gravity: number): FxHandle {
    if (!Number.isFinite(pos.x + pos.y + pos.z) || count < 1) return FxHandle.NONE;
    speed = Number.isFinite(speed) ? Math.max(0, speed) : 4;
    life = Math.min(5, Number.isFinite(life) && life > 0 ? life : 0.5);
    size = Math.min(3, Number.isFinite(size) && size > 0 ? size : 0.12);
    gravity = Number.isFinite(gravity) ? gravity : 0;
    const j = this.takeJob();
    const frame = this.host.frame();
    const n = this.budget.allow(Math.min(240, Math.max(1, roundHalfEven(count * this.density))), false, frame);
    if (n <= 0) return FxHandle.of(j);
    linear(color, _lin);
    const a = Math.min(1, Math.max(0, color.a));
    if (isDustColor(color)) {
      const dust = this.emitter('Dust');
      if (dust) {
        j.emitted.add(dust);
        for (let i = 0; i < n; i++) {
          onUnitSphere(_d);
          const sp = speed * range(0.3, 1), shade = range(0.82, 1.12);
          dust.emit(pos.x, pos.y, pos.z, _d.x * sp, Math.abs(_d.y) * sp * 0.7 + speed * 0.12, _d.z * sp, size * range(1.3, 2.1), life * range(0.9, 1.5),
            srgbToLinear(color.r * shade), srgbToLinear(color.g * shade), srgbToLinear(color.b * shade), a, j.tag, -Infinity);
        }
      }
      if (speed >= 5) {
        const chunk = this.emitter('Chunk');
        if (chunk) {
          j.emitted.add(chunk);
          const ground = this.host.groundY(pos.x, pos.y + 0.1, pos.z, 20);
          const m = Math.min(16, roundHalfEven(n / 3));
          for (let i = 0; i < m; i++) {
            onUnitSphere(_d);
            const sp = speed * range(0.6, 1.2);
            chunk.emit(pos.x, pos.y, pos.z, _d.x * sp, Math.abs(_d.y) * sp + 2, _d.z * sp, Math.min(0.2, size * range(0.25, 0.5)), range(0.6, 1.1),
              srgbToLinear(color.r * 0.55), srgbToLinear(color.g * 0.55), srgbToLinear(color.b * 0.55), 1, j.tag, ground);
          }
        }
      }
      j.until = this.now + life * 1.5 + 1.1;
      return FxHandle.of(j);
    }
    const glow = this.emitter(gravity < -0.5 ? 'GlowRise' : gravity <= 0.5 ? 'Glow' : gravity <= 9 ? 'GlowFall' : 'GlowHeavy');
    lerpRgba(color, WHITE, 0.5, _hot);
    const hr = srgbToLinear(_hot.r), hg = srgbToLinear(_hot.g), hb = srgbToLinear(_hot.b);
    if (glow) {
      j.emitted.add(glow);
      const ground = glow.def.bounce ? this.host.groundY(pos.x, pos.y + 0.1, pos.z, 20) : -Infinity;
      for (let i = 0; i < n; i++) {
        onUnitSphere(_d);
        const sp = speed * range(0.35, 1);
        const hot = i % 4 === 0;
        glow.emit(pos.x, pos.y, pos.z, _d.x * sp, _d.y * sp, _d.z * sp, size * range(0.7, 1.35), life * range(0.7, 1.2),
          hot ? hr : _lin.r, hot ? hg : _lin.g, hot ? hb : _lin.b, a, j.tag, ground);
      }
      if (count >= 6) {
        const core = this.emitter('Glow') ?? glow;
        j.emitted.add(core);
        core.emit(pos.x, pos.y, pos.z, 0, 0, 0, size * (2 + Math.min(2, count / 15)) + 0.12, Math.min(0.12, life * 0.3), hr, hg, hb, a, j.tag, -Infinity);
      }
    }
    if (speed >= 5) {
      const streak = this.emitter(gravity > 9 ? 'Streak' : 'StreakLight');
      if (streak) {
        j.emitted.add(streak);
        const ground = this.host.groundY(pos.x, pos.y + 0.1, pos.z, 20);
        const m = Math.min(60, roundHalfEven(n / 3));
        for (let i = 0; i < m; i++) {
          onUnitSphere(_d);
          const sp = speed * range(0.8, 1.6);
          streak.emit(pos.x, pos.y, pos.z, _d.x * sp, _d.y * sp, _d.z * sp, 0.04, life * range(0.4, 0.8), _lin.r, _lin.g, _lin.b, a, j.tag, ground);
        }
      }
    }
    j.until = this.now + life * 1.2 + 0.1;
    return FxHandle.of(j);
  }

  // ── 竖直光墙 ──

  /** 竖直光墙：expand = true 时半径缓出扩散（冲击波），否则原地升起（光柱） */
  wall(center: THREE.Vector3, radius: number, height: number, color: FxRgba, duration: number, expand: boolean): FxHandle {
    let b: Band | null = null;
    for (const x of this.bands) if (!x.active) { b = x; break; }
    if (!b) {
      if (this.bands.length >= 32) {
        b = this.bands[0];
        for (const x of this.bands) if (x.age / x.duration > b.age / b.duration) b = x;
      } else b = this.makeBand();
    }
    b.claim();
    b.age = 0;
    b.duration = Math.max(0.05, duration);
    b.radius = radius;
    b.height = height;
    Object.assign(b.color, color);
    b.expand = expand;
    b.fade = -1;
    b.mesh.position.set(center.x, center.y + 0.02, center.z);
    if (expand) b.mesh.scale.set(0.01, height, 0.01);
    else b.mesh.scale.set(radius, 0.01, radius);
    b.mesh.updateMatrix();
    b.mesh.visible = true;
    linear(color, b.u.uColor.value);
    b.u.uOpacity.value = 0;
    return FxHandle.of(b);
  }

  private makeBand(): Band {
    const mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uMap: { value: null }, uColor: { value: new THREE.Color(1, 1, 1) }, uOpacity: { value: 0 } }]),
      vertexShader: BAND_VERT,
      fragmentShader: BAND_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: true,
    });
    mat.uniforms.uMap.value = fxTexture('T_Fx_Band');
    const mesh = new THREE.Mesh(bandGeometry(), mat);
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = 12;
    mesh.name = 'fx.band';
    this.group.add(mesh);
    const b = new Band(mesh, mat.uniforms as unknown as Band['u']);
    this.bands.push(b);
    return b;
  }

  private updateBands(dt: number): void {
    for (const b of this.bands) {
      if (!b.active) continue;
      if (b.fade >= 0) {
        b.fade += dt;
        const o = b.fade / 0.1;
        if (o >= 1) {
          b.active = false;
          b.mesh.visible = false;
          continue;
        }
        b.u.uOpacity.value = Math.max(0, Math.min(1, b.fadeFrom * (1 - o) * (1 - o))) * b.color.a;
        continue;
      }
      b.age += dt;
      const t = b.age / b.duration;
      if (t >= 1) {
        b.active = false;
        b.mesh.visible = false;
        continue;
      }
      if (b.expand) {
        const r = Math.max(0.01, b.radius * (1 - (1 - t) * (1 - t) * (1 - t)));
        b.mesh.scale.set(r, b.height, r);
      } else {
        const rise = 1 - Math.pow(1 - Math.min(1, t * 2.2), 2);
        const w = b.radius * (1 - t * 0.6);
        b.mesh.scale.set(w, Math.max(0.01, b.height * rise), w);
      }
      b.mesh.updateMatrix();
      b.u.uOpacity.value = Math.max(0, Math.min(1, bandOpacity(b))) * b.color.a;
    }
  }

  // ── 推进 / 清场 ──

  update(dt: number): void {
    let live = 0;
    for (const e of this.emitters.values()) live += e.n;
    this.budget.live = live;
    if (live > this.budget.peak) this.budget.peak = live;
    if (dt > 0) {
      this.now += dt;
      const now = this.now;
      for (let i = this.jobs.length - 1; i >= 0; i--) {
        const j = this.jobs[i];
        if (j.pending !== 0 && j.preset) {
          const layers = j.preset.layers;
          for (let k = 0; k < layers.length && k < 31; k++) {
            if ((j.pending & (1 << k)) === 0 || now - j.start < layers[k].delay) continue;
            j.pending &= ~(1 << k);
            this.emitLayer(j, j.preset, layers[k], j.pos, j.normal, j.tint, j.scale);
          }
        }
        if (j.pending !== 0 || now < j.until || j.light.alive || j.ring.alive || j.extra.alive) continue;
        j.active = false;
        j.preset = null;
        this.jobs.splice(i, 1);
        this.freeJobs.push(j);
      }
      this.updateBands(dt);
    }
    for (const e of this.emitters.values()) e.update(dt);
  }

  clear(): void {
    for (const e of this.emitters.values()) e.clear();
    for (const j of this.jobs) {
      j.active = false;
      j.preset = null;
      this.freeJobs.push(j);
    }
    this.jobs.length = 0;
    for (const b of this.bands) {
      b.active = false;
      b.mesh.visible = false;
    }
  }

  /** 统计：发射器数、作业数、同屏粒子数 */
  stats(): { emitters: number; jobs: number; live: number; peak: number; dropped: number } {
    let live = 0;
    for (const e of this.emitters.values()) live += e.n;
    return { emitters: this.emitters.size, jobs: this.jobs.length, live, peak: this.budget.peak, dropped: this.budget.dropped };
  }

  /** 某个风格现在有多少颗（测试） */
  count(id: string): number {
    return this.emitters.get(id)?.n ?? 0;
  }

  dispose(): void {
    for (const e of this.emitters.values()) e.dispose();
    this.emitters.clear();
  }
}

/** FxRuntime.Direction：发射方向 */
function direction(L: FxLayer, n: THREE.Vector3, i: number, count: number, out: THREE.Vector3): THREE.Vector3 {
  switch (L.shape) {
    case 'Point': return out.set(0, 0, 0);
    case 'UpperSphere': onUnitSphere(out); out.y = Math.abs(out.y); return out;
    case 'MostlyUp': onUnitSphere(out); if (out.y < -0.2) out.y = -out.y * 0.5; return out;
    case 'Hemisphere': {
      onUnitSphere(out);
      const k = out.dot(n);
      if (k < 0) out.addScaledVector(n, -2 * k);
      return out.addScaledVector(n, L.normalBias).normalize();
    }
    case 'Cone': {
      const cosA = Math.cos((L.coneAngle * Math.PI) / 180);
      const z = range(cosA, 1);
      const phi = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.max(0, 1 - z * z));
      out.set(r * Math.cos(phi), r * Math.sin(phi), z);
      _q.setFromUnitVectors(_fwd, n);
      return out.applyQuaternion(_q);
    }
    case 'Disc': {
      const a = (i / Math.max(1, count)) * Math.PI * 2 + Math.random() * 0.3;
      return out.set(Math.cos(a), 0, Math.sin(a));
    }
    default: return onUnitSphere(out);
  }
}
