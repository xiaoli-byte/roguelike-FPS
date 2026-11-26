/**
 * 线状特效（Unity FxLines.cs + Lightning.cs，替换网页原来的 Trails.ts）：弹道曳光（普通 + 火 / 雷 / 蚀三种元素形状）、持续光束、锯齿闪电（含贴骨电弧 Chain）。
 *   曳光：整段弹道 + 明亮的弹头拖尾，弹头在寿命的 55% 内飞完全程；生成的那一帧不推进年龄（卡顿帧也至少画一帧）；
 *     出膛拉伸（头 0.02 s 拉到 1.8 倍）、出膛那几帧整段更亮、离相机远的一端按距离加宽（8 m 后线性，最多 2.6 倍）、后半段追尾；
 *     火 = 橙红弹头 + 红光晕 + 沿途往上飘的火星；雷 = 每 0.025 s 重抖的蓝白锯齿、亮度闪烁、沿途电弧碎纹；蚀 = 粗绿长拖尾留 0.35 s、往下滴蚀液；
 *     元素弹头下垫一道普通混合的暗色线（深红 / 深蓝 / 深绿），亮沙 / 雪地上元素色才托得出来。
 *   光束：外层光晕 + 中层 + 白热核心三层，宽度高频抖动；末端持续溅火花；每帧连续调用（同一发射点、同色）合并成同一条；取消 = 0.1 s 线性淡出。
 *   闪电：主干折线（随机游走 + 正弦包络）+ 八成概率一条分叉，每 0.035 s 重抖，寿命 0.15–0.19 s，亮度 (1 − k²) × 闪烁；两端电火花 + 光团、落点闪灯；
 *     Chain = 沿一串点贴着走的细电弧（不分叉、不闪灯，末端两三颗电火花）。
 * 池：曳光 96、光束 24、闪电 40（满了复用进度最靠后的 / 最旧的）。
 */
import * as THREE from 'three';
import { FxHandle, FxSlot } from './handle';
import { LineBatch } from './lineBatch';
import { type FxRgba, type Element, lerpRgba, rgba, WHITE } from './presets';
import type { FxRuntime } from './runtime';
import type { FxLightPool } from './lights';

export type TracerKind = 'Plain' | 'Fire' | 'Shock' | 'Corrode';

export const MAX_TRACERS = 96, MAX_BEAMS = 24, MAX_BOLTS = 40;
export const BEAM_CANCEL_FADE = 0.1;
export const JAG_POINTS = 8, JAG_INTERVAL = 0.025, CORRODE_LINGER = 0.35;
const BOLT_SEGMENTS = 16, BRANCH_SEGMENTS = 5, MAX_WAYPOINTS = 6, BOLT_WIDTH = 0.07;

/** Fx.TracerKindOf */
export function tracerKindOf(e: Element): TracerKind {
  return e === 'Fire' ? 'Fire' : e === 'Shock' ? 'Shock' : e === 'Corrode' ? 'Corrode' : 'Plain';
}

/**
 * 网页的 ctx.fx.tracer 只给颜色：弹道色就是元素色（Firing.shotColor），按元素色认出形状（差 0.03 以内），其余是普通曳光
 */
export function tracerKindOfColor(c: FxRgba): TracerKind {
  const near = (h: number) => Math.abs(c.r - ((h >> 16) & 255) / 255) + Math.abs(c.g - ((h >> 8) & 255) / 255) + Math.abs(c.b - (h & 255) / 255) < 0.03;
  return near(0xff6a1f) ? 'Fire' : near(0x6fd8ff) ? 'Shock' : near(0x9dff4a) ? 'Corrode' : 'Plain';
}

/** 曳光的三段寿命（FxLines.Tracer）：整条 life、弹头飞完全程 fly、弹头 headLife */
export function tracerTiming(dist: number, kind: TracerKind): { life: number; fly: number; headLife: number } {
  const base = Math.min(0.1, 0.06 + dist * 0.0008);
  return {
    fly: base * 0.55,
    headLife: kind === 'Shock' ? base * 1.6 : base,
    life: kind === 'Fire' ? base * 1.5 : kind === 'Shock' ? base * 1.8 : kind === 'Corrode' ? Math.max(CORRODE_LINGER, base) : base,
  };
}

/** 蚀曳光用的绿：元素色往纯绿偏 */
const corrodeGreen = (c: FxRgba, out: FxRgba): FxRgba => {
  out.r = c.r * 0.55; out.g = c.g; out.b = c.b * 1.05; out.a = c.a;
  return out;
};
const set = (out: FxRgba, r: number, g: number, b: number, a: number): FxRgba => {
  out.r = r; out.g = g; out.b = b; out.a = a;
  return out;
};
const withA = (out: FxRgba, c: FxRgba, a: number) => set(out, c.r, c.g, c.b, a);
const hot = (out: FxRgba, c: FxRgba, k: number, a: number) => set(out, Math.min(1, c.r * k), Math.min(1, c.g * k), Math.min(1, c.b * k), a);
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const rand = (a: number, b: number) => a + (b - a) * Math.random();

/** 单位圆内的随机点（Random.insideUnitCircle） */
function inCircle(out: THREE.Vector2): THREE.Vector2 {
  const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random());
  return out.set(Math.cos(a) * r, Math.sin(a) * r);
}

/** 垂直于 dir 的两根单位轴 */
function basis(dir: THREE.Vector3, u: THREE.Vector3, v: THREE.Vector3): void {
  u.crossVectors(dir, Math.abs(dir.y) > 0.95 ? _RIGHT : _UP).normalize();
  v.crossVectors(dir, u);
}

const _UP = new THREE.Vector3(0, 1, 0);
const _RIGHT = new THREE.Vector3(1, 0, 0);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _p = new THREE.Vector3();
const _v = new THREE.Vector3();
const _cam = new THREE.Vector3();
const C = Array.from({ length: 6 }, () => rgba(0, 0, 0, 0));

class TracerSlot extends FxSlot {
  readonly a = new THREE.Vector3();
  readonly dir = new THREE.Vector3(0, 0, 1);
  readonly u = new THREE.Vector3();
  readonly v = new THREE.Vector3();
  dist = 0; width = 0.05; age = 0; life = 0.08; fly = 0.04; headLife = 0.08; lastHead = 0; emitAcc = 0; jitterAt = 0; flicker = 1;
  born = -1;
  kind: TracerKind = 'Plain';
  readonly color = rgba(1, 1, 1, 1);
  readonly jag = Array.from({ length: JAG_POINTS }, () => new THREE.Vector2());
  readonly head = Array.from({ length: JAG_POINTS }, () => new THREE.Vector3());
  headN = 2;

  cancelFx(): void {
    this.life = this.headLife = Math.min(this.life, this.age + 0.03);
  }

  override retargetFx(from: THREE.Vector3, to: THREE.Vector3): void {
    _v.subVectors(to, from);
    const len = _v.length();
    if (len < 0.05) return;
    this.a.copy(from);
    this.dir.copy(_v).multiplyScalar(1 / len);
    this.dist = len;
    basis(this.dir, this.u, this.v);
  }
}

class BeamSlot extends FxSlot {
  readonly a = new THREE.Vector3();
  readonly b = new THREE.Vector3();
  readonly color = rgba(1, 1, 1, 1);
  width = 0.18; age = 0; duration = 0.1; fadeWin = 0.05; seed = 0; sparkAcc = 0; touchedFrame = -1; stamp = 0;
  cancelled = false;

  cancelFx(): void {
    if (!this.active || this.cancelled) return;
    this.cancelled = true;
    const remain = Math.max(0, this.duration - this.age);
    const target = BEAM_CANCEL_FADE * Math.min(1, remain / this.fadeWin);
    if (remain > target) {
      this.duration = this.age + target;
      this.fadeWin = BEAM_CANCEL_FADE;
    }
  }

  override retargetFx(from: THREE.Vector3, to: THREE.Vector3): void {
    this.a.copy(from);
    this.b.copy(to);
  }
}

class BoltSlot extends FxSlot {
  readonly a = new THREE.Vector3();
  readonly b = new THREE.Vector3();
  readonly color = rgba(1, 1, 1, 1);
  age = 0; life = 0.15; rejitter = 0; flicker = 1; widthK = 1; n = 0; bn = 0; wayN = 0;
  readonly pts = Array.from({ length: BOLT_SEGMENTS + 1 }, () => new THREE.Vector3());
  readonly bpts = Array.from({ length: BRANCH_SEGMENTS + 1 }, () => new THREE.Vector3());
  readonly way = Array.from({ length: MAX_WAYPOINTS }, () => new THREE.Vector3());

  cancelFx(): void {
    this.life = Math.min(this.life, this.age + 0.05);
  }

  override retargetFx(from: THREE.Vector3, to: THREE.Vector3): void {
    this.a.copy(from);
    this.b.copy(to);
  }
}

export interface LinesHost {
  camera(): THREE.Camera | null;
  frame(): number;
}

export class FxLines {
  readonly group = new THREE.Group();
  private readonly add = new LineBatch(2400, true);
  private readonly back = new LineBatch(600, false);
  private readonly tracers: TracerSlot[] = [];
  private readonly beams: BeamSlot[] = [];
  private readonly bolts: BoltSlot[] = [];
  private time = 0;
  private stamp = 0;
  private hasCam = false;
  /** 累计（测试 / 自查）：曳光按样式、光束、闪电 */
  readonly stats = { Plain: 0, Fire: 0, Shock: 0, Corrode: 0, beams: 0, bolts: 0, chains: 0 };

  constructor(private readonly rt: FxRuntime, private readonly lights: FxLightPool, private readonly host: LinesHost) {
    this.group.name = 'fx.lines';
    this.group.add(this.back.mesh, this.add.mesh);
  }

  /** 离相机越远越宽：8 m 内不变，之后线性加宽，最多 2.6 倍 */
  private comp(p: THREE.Vector3): number {
    return this.hasCam ? Math.min(2.6, Math.max(1, _cam.distanceTo(p) / 8)) : 1;
  }

  private syncCam(): void {
    const cam = this.host.camera();
    this.hasCam = !!cam;
    if (cam) cam.getWorldPosition(_cam);
  }

  // ───────────── 曳光 ─────────────

  tracer(from: THREE.Vector3, to: THREE.Vector3, color: FxRgba, width: number, kind: TracerKind = 'Plain'): FxHandle {
    _v.subVectors(to, from);
    const dist = _v.length();
    if (!(dist >= 0.05) || !Number.isFinite(dist + from.x + from.y + from.z)) return FxHandle.NONE;
    const t = this.takeTracer();
    t.claim();
    t.a.copy(from);
    t.dir.copy(_v).multiplyScalar(1 / dist);
    basis(t.dir, t.u, t.v);
    t.dist = dist;
    Object.assign(t.color, color);
    t.kind = kind;
    t.width = Math.min(0.5, Math.max(0.003, width));
    t.age = 0;
    t.born = this.host.frame();
    const tm = tracerTiming(dist, kind);
    t.fly = tm.fly;
    t.headLife = tm.headLife;
    t.life = tm.life;
    t.lastHead = 0;
    t.emitAcc = 0;
    t.jitterAt = JAG_INTERVAL;
    t.flicker = 1;
    for (const j of t.jag) inCircle(j);
    t.headN = kind === 'Shock' ? JAG_POINTS : 2;
    this.stats[kind]++;
    return FxHandle.of(t);
  }

  private takeTracer(): TracerSlot {
    let oldest: TracerSlot | null = null;
    for (const t of this.tracers) {
      if (!t.active) return t;
      if (!oldest || t.age / t.life > oldest.age / oldest.life) oldest = t;
    }
    if (this.tracers.length < MAX_TRACERS) {
      const t = new TracerSlot();
      this.tracers.push(t);
      return t;
    }
    return oldest!;
  }

  private drawTracer(t: TracerSlot): void {
    const k = clamp01(t.age / t.life);
    const kh = clamp01(t.age / t.headLife);
    const head = t.dist * Math.min(1, (t.age + 0.012) / t.fly);
    const stretch = 1 + 0.8 * (1 - clamp01(kh * 2.2));
    const streak = Math.min(t.dist * 0.6, (t.kind === 'Shock' ? 3.5 : 5) * stretch);
    const tail = Math.max(0, head - streak);
    const w = t.width;
    const fade = kh < 0.6 ? 1 : Math.max(0, 1 - (kh - 0.6) / 0.4);
    const c = t.color;
    const pHead = _a.copy(t.a).addScaledVector(t.dir, head);
    const pTail = _b.copy(t.a).addScaledVector(t.dir, tail);
    const compHead = this.comp(pHead), compTail = this.comp(pTail);
    const birth = 1 + 0.6 * (1 - clamp01(k / 0.35));
    const chase = t.kind === 'Corrode' ? 0 : clamp01((k - 0.3) / 0.7);
    const pStart = _p.copy(t.a).addScaledVector(t.dir, head * 0.85 * chase * chase);
    const compStart = this.comp(pStart) * (1 + 0.5 * (1 - clamp01(k / 0.4)));
    const [c0, c1, g0] = C;

    // 整段弹道：枪口那一头最亮
    switch (t.kind) {
      case 'Corrode': {
        let linger = k < 0.3 ? 1 : 1 - (k - 0.3) / 0.7;
        linger *= linger;
        corrodeGreen(c, g0);
        this.add.seg(pStart, pHead, w * 0.7 * compStart, w * 1.1 * compHead, withA(c0, g0, 0.55 * linger * c.a), withA(c1, g0, 0.7 * linger * c.a));
        break;
      }
      case 'Fire':
      case 'Shock':
        this.add.seg(pStart, pHead, w * 0.45 * compStart, w * 0.55 * compHead,
          withA(c0, c, Math.min(1, 0.45 * birth) * (1 - k) * t.flicker * c.a), withA(c1, c, Math.min(1, 0.4 * birth) * (1 - k) * t.flicker * c.a));
        break;
      default:
        this.add.seg(pStart, pHead, w * 0.25 * compStart, w * 0.45 * compHead,
          withA(c0, c, 0.28 * birth * (1 - k) * c.a), withA(c1, c, Math.min(1, 0.45 * birth) * (1 - k) * c.a));
        break;
    }

    // 明亮的弹头拖尾
    const hf = fade * t.flicker * c.a;
    let hw0: number, hw1: number;
    const H = t.head;
    if (t.kind === 'Shock') {
      const amp = Math.max(0.06, w * 1.6);
      for (let i = 0; i < JAG_POINTS; i++) {
        const s = i / (JAG_POINTS - 1);
        H[i].lerpVectors(pTail, pHead, s);
        if (i > 0 && i < JAG_POINTS - 1) H[i].addScaledVector(t.u, t.jag[i].x * amp).addScaledVector(t.v, t.jag[i].y * amp);
      }
      hw0 = w * 0.5 * compTail;
      hw1 = w * 0.9 * compHead;
      lerpRgba(c, WHITE, 0.1, c0); c0.a = 0.6 * hf;
      lerpRgba(c, WHITE, 0.35, c1); c1.a = hf;
    } else {
      H[0].copy(pTail);
      H[1].copy(pHead);
      if (t.kind === 'Fire') {
        hw0 = w * 0.45 * compTail;
        hw1 = w * 1.15 * compHead;
        set(c0, 0.85, 0.12, 0.03, 0.35 * hf);
        set(c1, 1, 0.5, 0.16, hf);
      } else if (t.kind === 'Corrode') {
        hw0 = w * 0.6 * compTail;
        hw1 = w * compHead;
        corrodeGreen(c, g0);
        withA(c0, g0, 0.3 * hf);
        hot(c1, g0, 1.2, hf);
      } else {
        hw0 = w * 0.3 * compTail;
        hw1 = w * 1.15 * compHead;
        withA(c0, c, 0);
        hot(c1, c, 1.4 * Math.min(1.3, birth), fade * c.a);
      }
    }
    const n = t.headN;

    // 元素弹头外层的同色光晕 + 普通混合的暗色垫底
    if (t.kind !== 'Plain') {
      const gw = t.kind === 'Shock' ? 3.4 : 3;
      const gc = t.kind === 'Fire' ? set(C[3], 1, 0.3, 0.06, 1) : t.kind === 'Corrode' ? corrodeGreen(c, C[3]) : withA(C[3], c, 1);
      this.add.seg(pTail, pHead, w * gw * 0.6 * compTail, w * gw * compHead, withA(C[4], gc, 0), withA(C[5], gc, (t.kind === 'Shock' ? 0.45 : 0.32) * hf));
      const bc = t.kind === 'Fire' ? set(C[3], 0.55, 0.06, 0.02, 1) : t.kind === 'Shock' ? set(C[3], 0.05, 0.22, 0.7, 1) : set(C[3], 0.08, 0.42, 0.06, 1);
      if (t.kind === 'Corrode') {
        let linger = k < 0.3 ? 1 : 1 - (k - 0.3) / 0.7;
        linger *= linger;
        this.back.seg(pStart, pHead, w * 1.1 * compStart, w * 1.7 * compHead, withA(C[4], bc, 0.35 * linger * c.a), withA(C[5], bc, 0.55 * linger * c.a));
      } else {
        const bw = t.kind === 'Shock' ? 2.6 : 1.6, ba = t.kind === 'Shock' ? 0.8 : 0.6;
        this.back.poly(H, n, hw0 * bw, hw1 * bw, withA(C[4], bc, ba * 0.35 * hf), withA(C[5], bc, ba * hf));
      }
    }
    this.add.poly(H, n, hw0, hw1, c0, c1);
  }

  /** 元素曳光沿途的粒子（火星 / 电弧碎纹 / 蚀液滴）与雷曳光的重抖 */
  private tracerExtras(t: TracerSlot): void {
    if (t.kind === 'Shock' && t.age >= t.jitterAt) {
      t.jitterAt = t.age + JAG_INTERVAL;
      for (const j of t.jag) inCircle(j);
      t.flicker = 0.45 + 0.55 * Math.random();
    }
    if (t.kind === 'Plain' || t.color.a <= 0.01) return;
    const head = t.dist * Math.min(1, (t.age + 0.012) / t.fly);
    const from = t.lastHead;
    t.lastHead = head;
    if (head <= from + 1e-3) return;
    const spacing = t.kind === 'Fire' ? 1.8 : t.kind === 'Shock' ? 2.6 : 3;
    const cap = t.kind === 'Fire' ? 10 : 6;
    t.emitAcc += ((head - from) / spacing) * this.rt.density;
    const e = t.emitAcc >= 1 ? this.rt.emitter(t.kind === 'Fire' ? 'Ember' : t.kind === 'Shock' ? 'Crackle' : 'Drop') : null;
    let n = 0;
    while (t.emitAcc >= 1) {
      t.emitAcc -= 1;
      if (!e || n >= cap) continue;
      n++;
      _p.copy(t.a).addScaledVector(t.dir, rand(from, head));
      if (t.kind === 'Fire') {
        _v.copy(t.u).multiplyScalar(rand(-1, 1) * 1.2).addScaledVector(t.v, rand(-1, 1) * 1.2).addScaledVector(t.dir, rand(0.5, 2));
        _v.y += rand(0.4, 1.6);
        const col = Math.random() < 0.5 ? set(C[0], 1, 0.55, 0.15, 1) : set(C[0], 1, 0.28, 0.06, 1);
        this.rt.emitOne(e, _p, _v, rand(0.05, 0.09), rand(0.25, 0.5), col);
      } else if (t.kind === 'Shock') {
        this.rt.emitOne(e, _p, _v.set(0, 0, 0), rand(0.18, 0.3), rand(0.06, 0.11), lerpRgba(t.color, WHITE, 0.4, C[0]));
      } else {
        this.rt.emitOne(e, _p, _v.set(0, -rand(0.2, 0.8), 0), rand(0.04, 0.07), rand(0.35, 0.6), t.color);
      }
    }
  }

  // ───────────── 光束 ─────────────

  beam(from: THREE.Vector3, to: THREE.Vector3, color: FxRgba, width: number, duration: number): FxHandle {
    if (!Number.isFinite(from.x + from.y + from.z + to.x + to.y + to.z)) return FxHandle.NONE;
    const frame = this.host.frame();
    for (const bm of this.beams) {
      if (!bm.active || bm.cancelled || bm.touchedFrame === frame || bm.age <= 0) continue;
      if (frame - bm.touchedFrame > 3 || !sameColor(bm.color, color)) continue;
      if (bm.a.distanceToSquared(from) > 0.35 * 0.35) continue;
      bm.a.copy(from);
      bm.b.copy(to);
      bm.width = width;
      bm.touchedFrame = frame;
      bm.duration = bm.age + Math.max(bm.duration - bm.age, duration);
      bm.fadeWin = Math.min(0.12, Math.max(0.02, duration * 0.5));
      return FxHandle.of(bm);
    }
    const b = this.takeBeam();
    b.claim();
    b.a.copy(from);
    b.b.copy(to);
    Object.assign(b.color, color);
    b.width = width;
    b.age = 0;
    b.duration = Math.max(0.03, duration);
    b.fadeWin = Math.min(0.12, Math.max(0.02, b.duration * 0.5));
    b.seed = Math.random() * 100;
    b.sparkAcc = 0;
    b.touchedFrame = frame;
    b.stamp = ++this.stamp;
    b.cancelled = false;
    this.stats.beams++;
    return FxHandle.of(b);
  }

  private takeBeam(): BeamSlot {
    let oldest: BeamSlot | null = null, fading: BeamSlot | null = null;
    for (const b of this.beams) {
      if (!b.active) return b;
      if (b.cancelled && !fading) fading = b;
      if (!oldest || b.age > oldest.age) oldest = b;
    }
    if (this.beams.length < MAX_BEAMS) {
      const b = new BeamSlot();
      this.beams.push(b);
      return b;
    }
    return fading ?? oldest!;
  }

  private drawBeam(bm: BeamSlot, alpha: number): void {
    const wob = 1 + 0.14 * Math.sin(this.time * 70 + bm.seed) + 0.06 * Math.sin(this.time * 131 + bm.seed * 3);
    const w = bm.width * wob;
    const c = bm.color;
    const [c0, c1] = C;
    set(c0, c.r * 0.9, c.g * 0.9, c.b * 0.9, alpha * 0.45);
    this.add.seg(bm.a, bm.b, w * 2.2, w * 2.4, c0, withA(c1, c0, alpha * 0.4));
    set(c0, Math.min(1, c.r * 1.3), Math.min(1, c.g * 1.3), Math.min(1, c.b * 1.3), alpha * 0.8);
    this.add.seg(bm.a, bm.b, w, w * 1.05, c0, withA(c1, c0, alpha * 0.75));
    set(c0, Math.min(1, 0.8 + c.r * 0.4), Math.min(1, 0.8 + c.g * 0.4), Math.min(1, 0.8 + c.b * 0.4), alpha);
    this.add.seg(bm.a, bm.b, w * 0.3, w * 0.3, c0, c0);
  }

  // ───────────── 闪电 ─────────────

  /**
   * 从 from 到 to 劈一道闪电（width 0.07 = 标准粗细，按比例缩放光晕和细芯）。
   * light = false 是网页分层的扩展：弹着点贴着表面爬的小电弧一次好几道，不各点一盏灯（灯池只有 4 盏）
   */
  lightning(from: THREE.Vector3, to: THREE.Vector3, color: FxRgba, width = BOLT_WIDTH, light = true): FxHandle {
    if (!Number.isFinite(from.x + from.y + from.z + to.x + to.y + to.z)) return FxHandle.NONE;
    this.stats.bolts++;
    return this.takeBolt(from, to, color, width, null, 0, true, light);
  }

  /** 沿一串点（骨骼位置，2..6 个）劈一道贴着走的细电弧：不分叉、不闪灯，末端只溅两三颗电火花 */
  lightningChain(points: readonly THREE.Vector3[], count: number, color: FxRgba, width = 0.04): FxHandle {
    count = Math.min(count, points.length, MAX_WAYPOINTS);
    if (count < 2) return FxHandle.NONE;
    for (let i = 0; i < count; i++) if (!Number.isFinite(points[i].x + points[i].y + points[i].z)) return FxHandle.NONE;
    this.stats.chains++;
    return this.takeBolt(points[0], points[count - 1], color, width, points, count, false);
  }

  private takeBolt(from: THREE.Vector3, to: THREE.Vector3, color: FxRgba, width: number, way: readonly THREE.Vector3[] | null, wayN: number,
    full: boolean, light = true): FxHandle {
    let bo: BoltSlot | null = null, oldest: BoltSlot | null = null;
    for (const x of this.bolts) {
      if (!x.active) { bo = x; break; }
      if (!oldest || x.age / x.life > oldest.age / oldest.life) oldest = x;
    }
    if (!bo) {
      if (this.bolts.length < MAX_BOLTS) {
        bo = new BoltSlot();
        this.bolts.push(bo);
      } else bo = oldest!;
    }
    bo.claim();
    bo.a.copy(from);
    bo.b.copy(to);
    Object.assign(bo.color, color);
    bo.age = 0;
    bo.life = 0.15 + Math.random() * 0.04;
    bo.rejitter = 0.035;
    bo.widthK = Math.min(4, Math.max(0.3, width / BOLT_WIDTH));
    bo.wayN = way ? wayN : 0;
    for (let i = 0; i < bo.wayN; i++) bo.way[i].copy(way![i]);
    jag(bo);
    const rt = this.rt;
    if (!full) {
      const sp = rt.emitter('StreakLight');
      if (sp) for (let i = 0; i < 3; i++) rt.emitOne(sp, to, onSphere(_v).multiplyScalar(rand(2, 4.5)), 0.03, rand(0.08, 0.16), color);
      return FxHandle.of(bo);
    }
    const sparks = rt.emitter('StreakLight');
    if (sparks) for (let i = 0; i < 5; i++) rt.emitOne(sparks, to, _v.set(rand(-6, 6), rand(-1, 5), rand(-6, 6)), 0.036, rand(0.12, 0.28), color);
    const glow = rt.emitter('Glow');
    if (glow) {
      const bright = set(C[0], Math.min(1, color.r * 1.6), Math.min(1, color.g * 1.6), Math.min(1, color.b * 1.6), 1);
      rt.emitOne(glow, to, _v.set(0, 0, 0), 0.9 * Math.sqrt(bo.widthK), 0.12, bright);
      rt.emitOne(glow, from, _v.set(0, 0, 0), 0.5 * Math.sqrt(bo.widthK), 0.1, color);
    }
    if (light) this.lights.flash(to, lerpRgba(color, WHITE, 0.3, C[1]), 7.2, 6, 0.1);
    return FxHandle.of(bo);
  }

  private drawBolt(bo: BoltSlot, alpha: number): void {
    const c = bo.color;
    const core = set(C[0], Math.min(1, 0.75 + c.r * 0.5), Math.min(1, 0.75 + c.g * 0.5), Math.min(1, 0.75 + c.b * 0.5), alpha);
    const glow = set(C[1], c.r, c.g, c.b, alpha * 0.55);
    this.add.poly(bo.pts, bo.n + 1, 0.09 * bo.widthK, 0.09 * bo.widthK, glow, glow);
    this.add.poly(bo.pts, bo.n + 1, 0.02 * bo.widthK, 0.02 * bo.widthK, core, core);
    if (bo.bn > 0) {
      const g2 = set(C[2], glow.r, glow.g, glow.b, glow.a * 0.7), c2 = set(C[3], core.r, core.g, core.b, core.a * 0.7);
      this.add.poly(bo.bpts, bo.bn + 1, 0.055 * bo.widthK, 0.055 * bo.widthK, g2, g2);
      this.add.poly(bo.bpts, bo.bn + 1, 0.012 * bo.widthK, 0.012 * bo.widthK, c2, c2);
    }
  }

  // ───────────── 推进 ─────────────

  update(dt: number): void {
    if (!(dt > 0)) return;
    this.time += dt;
    this.syncCam();
    const frame = this.host.frame();
    this.add.begin(_cam);
    this.back.begin(_cam);
    for (const t of this.tracers) {
      if (!t.active) continue;
      if (t.born !== frame) t.age += dt;
      if (t.age >= t.life) {
        t.active = false;
        continue;
      }
      this.tracerExtras(t);
      this.drawTracer(t);
    }
    const rt = this.rt;
    for (const bm of this.beams) {
      if (!bm.active) continue;
      bm.age += dt;
      if (bm.age >= bm.duration) {
        bm.active = false;
        continue;
      }
      const fin = Math.min(1, bm.age / 0.035 + 0.25);
      const fout = Math.min(1, (bm.duration - bm.age) / bm.fadeWin);
      this.drawBeam(bm, fin * fout);
      if (bm.cancelled) continue;
      bm.sparkAcc += dt * 45 * rt.density;
      const sparks = bm.sparkAcc >= 1 ? rt.emitter('StreakLight') : null;
      while (bm.sparkAcc >= 1) {
        bm.sparkAcc -= 1;
        if (sparks) rt.emitOne(sparks, bm.b, _v.set(rand(-5, 5), rand(0, 5), rand(-5, 5)), 0.04, rand(0.1, 0.25), bm.color);
      }
      if (Math.random() < dt * 30) {
        const glow = rt.emitter('Glow');
        if (glow) rt.emitOne(glow, bm.b, _v.set(0, 0, 0), bm.width * 5 + 0.3, 0.08, bm.color);
        const spark = rt.emitter('Spark');
        if (spark) rt.emitOne(spark, bm.a, _v.set(0, 0, 0), bm.width * 2.5 + 0.15, 0.06, bm.color);
      }
    }
    for (const bo of this.bolts) {
      if (!bo.active) continue;
      bo.age += dt;
      if (bo.age >= bo.life) {
        bo.active = false;
        continue;
      }
      bo.rejitter -= dt;
      if (bo.rejitter <= 0) {
        bo.rejitter = 0.035;
        jag(bo);
      }
      const k = bo.age / bo.life;
      this.drawBolt(bo, (1 - k * k) * bo.flicker);
    }
    this.add.end();
    this.back.end();
  }

  get activeCount(): number {
    let n = 0;
    for (const t of this.tracers) if (t.active) n++;
    for (const b of this.beams) if (b.active) n++;
    for (const b of this.bolts) if (b.active) n++;
    return n;
  }

  clear(): void {
    for (const t of this.tracers) t.active = false;
    for (const b of this.beams) b.active = false;
    for (const b of this.bolts) b.active = false;
    this.add.begin(_cam);
    this.back.begin(_cam);
    this.add.end();
    this.back.end();
  }
}

const sameColor = (a: FxRgba, b: FxRgba) => a.r === b.r && a.g === b.g && a.b === b.b && a.a === b.a;

function onSphere(out: THREE.Vector3): THREE.Vector3 {
  const z = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - z * z);
  return out.set(r * Math.cos(a), r * Math.sin(a), z);
}

function inSphere(out: THREE.Vector3): THREE.Vector3 {
  return onSphere(out).multiplyScalar(Math.cbrt(Math.random()));
}

const _d = new THREE.Vector3();
const _u = new THREE.Vector3();
const _w = new THREE.Vector3();
const _f = new THREE.Vector3();

/** 重新生成闪电折线（Lightning.Jag：主干随机游走 + 正弦包络，端点固定；八成概率一条分叉） */
function jag(bo: BoltSlot): void {
  if (bo.wayN >= 2) {
    jagPath(bo);
    return;
  }
  _d.subVectors(bo.b, bo.a);
  const dist = _d.length();
  if (dist < 1e-4) {
    bo.n = 0;
    bo.bn = 0;
    return;
  }
  _d.multiplyScalar(1 / dist);
  _u.crossVectors(_d, Math.abs(_d.y) < 0.95 ? _UP : _RIGHT).normalize();
  _w.crossVectors(_d, _u).normalize();
  const n = Math.min(BOLT_SEGMENTS, Math.max(5, Math.round(dist / 0.65)));
  const amp = Math.min(1.1, 0.12 + dist * 0.08);
  bo.n = n;
  let ou = 0, ow = 0;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    ou = ou * 0.45 + rand(-amp, amp);
    ow = ow * 0.45 + rand(-amp, amp);
    const k = i === 0 || i === n ? 0 : Math.sin(Math.PI * t);
    bo.pts[i].copy(bo.a).addScaledVector(_d, dist * t).addScaledVector(_u, ou * k).addScaledVector(_w, ow * k);
  }
  if (n >= 6 && Math.random() < 0.8) {
    const from = Math.floor(n * rand(0.25, 0.7));
    bo.bn = BRANCH_SEGMENTS;
    const bl = dist * rand(0.18, 0.32);
    const su = rand(-1, 1), sw = rand(-1, 1);
    const p = _p.copy(bo.pts[from]);
    bo.bpts[0].copy(p);
    const step = bl / BRANCH_SEGMENTS;
    _f.copy(_d).multiplyScalar(0.6).addScaledVector(_u, su * 0.8).addScaledVector(_w, sw * 0.8);
    for (let i = 1; i <= BRANCH_SEGMENTS; i++) {
      p.addScaledVector(_f, step).add(inSphere(_v).multiplyScalar(step * 0.5));
      bo.bpts[i].copy(p);
    }
  } else bo.bn = 0;
  bo.flicker = rand(0.55, 1);
}

/** 沿骨架折线：每两点之间均分几段、垂直方向细碎抖动（两端固定在骨架点上），不分叉 */
function jagPath(bo: BoltSlot): void {
  const legs = bo.wayN - 1;
  const per = Math.max(1, Math.floor(BOLT_SEGMENTS / legs));
  let w = 0;
  bo.pts[w++].copy(bo.way[0]);
  for (let l = 0; l < legs && w <= BOLT_SEGMENTS; l++) {
    const p0 = bo.way[l], p1 = bo.way[l + 1];
    _d.subVectors(p1, p0);
    const dist = _d.length();
    const dn = dist > 1e-4 ? _f.copy(_d).multiplyScalar(1 / dist) : _f.set(0, 1, 0);
    _u.crossVectors(dn, Math.abs(dn.y) < 0.95 ? _UP : _RIGHT).normalize();
    _w.crossVectors(dn, _u);
    const amp = Math.min(0.09, Math.max(0.02, dist * 0.22));
    for (let j = 1; j <= per && w <= BOLT_SEGMENTS; j++) {
      const t = j / per;
      const k = j === per ? 0 : Math.sin(Math.PI * t);
      bo.pts[w++].copy(p0).addScaledVector(_d, t).addScaledVector(_u, rand(-amp, amp) * k).addScaledVector(_w, rand(-amp, amp) * k);
    }
  }
  bo.n = w - 1;
  bo.bn = 0;
  bo.flicker = rand(0.6, 1);
}
