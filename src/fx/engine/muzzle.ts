/**
 * 枪口火焰（Unity MuzzleFlashes.cs + FxShotAssets.Muzzle）：每把枪按 Fx.MuzzleStyleOf 取一套「样式」，
 * 一套 = 几片面片（T_Fx_MuzzleSet 形状集 4 × 4 的格）+ 世界里的火星 / 余烬 / 烟 / 光点 + 一盏闪光灯：
 *   冲锋枪：短促六芒 + 两片短火舌；步枪 / 点射：十字星芒 + 两片中火舌；机炮：十字星芒 + 一道长火舌；
 *   霰弹：宽散射喷口 + 两片扇形火舌 + 火星 + 余烬 + 一小团烟；狙击：扩散的冲击环 + 十字星芒 + 两道长火舌 + 烟；
 *   灵炮：冲击环 + 符环 + 长火舌 + 能量流（偏虹紫，带光点）；左轮：粗短火团 + 两片粗火舌 + 余烬；
 *   能量类（光束 / 雷蛊 / 蛊灯）：扩散的能量波纹 + 符环 + 能量流，没有火；喷火：引火的一小团；
 *   榴弹：八角爆星 + 火团 + 粗火舌 + 烟和余烬；飞弹：火团 + 尾焰；弩：弦响的一圈气浪（不打灯）。
 * 每片有白热芯 / 主色两种着色；正面片朝枪管方向（第一人称里正对镜头），侧面片沿枪管放、两片十字交叉。
 * 材质：形状集的预乘混合（One, OneMinusSrcAlpha，盖住身后八成）——纯加法在亮沙、雪地上只剩一团白，预乘以后三段色阶看得出来。
 * 第一人称：画在枪模场景（viewScene）里，跟着枪模的枪口挂点走；没有挂点时把主相机里的常数枪口换到枪模相机里同一个屏幕位置。
 *   不挡准星：正面片半径不超过离准星距离的 72%、火舌长度不超过深度，开镜时侧面片再淡一些。
 * 同一帧的请求合成一次（挂点优先、显式颜色优先、强度取大），只出一次火焰一盏灯。
 * 🔶 网页没有第三人称那份（Unity 只给截图 / 侧面相机画）；第一人称补偿调色（FirstPersonView.GradeEffect）随 M10 的枪模调色。
 */
import * as THREE from 'three';
import { srgbToLinear } from './color';
import type { FxLightPool } from './lights';
import { type FxRgba, type MuzzleStyle, elementColor, lerpRgba, rgba, WHITE } from './presets';
import type { FxRuntime } from './runtime';
import { BOW_TINT } from './shot';
import { fxTexture } from './textures';

export const MUZZLE_POOL = 6, MAX_PARTS = 5;
/** 枪模原来的闪光精灵在火焰亮着时挪去的层（枪模相机只画第 0 层） */
const LEGACY_HIDDEN_LAYER = 31;
/** 没有元素的枪：橙色主色（形状集的三段乘出来是 白热芯 / 橙 / 赭边） */
export const MUZZLE_DEFAULT_COLOR: Readonly<FxRgba> = Object.freeze(rgba(1, 0.64, 0.28, 1));
const WARM_WHITE = rgba(1, 0.95, 0.82, 1);
/** 预乘时火焰片的不透明度：盖住身后八成、留两成透出背景 */
export const PREMUL_OPACITY = 0.8;
const RAIL_TINT = rgba(0.79, 0.66, 1, 1);

/** 形状集格号（T_Fx_MuzzleSet） */
export const MUZZLE_CELL = {
  Cross: 0, Spray: 1, Fireball: 2, Ring: 3, Ripple: 4, Core: 5, Star6: 6, Rune: 7, LongTongue: 8, FatTongue: 9, Fan: 10, MidTongue: 11, EnergyFlow: 12, Burst8: 13,
} as const;

/** 一片：形状集的格、正面 / 侧面、尺寸（× 单位）、侧面的宽、白热芯、扩散（冲击环 / 波纹）、寿命倍率、透明度 */
export interface MuzzlePart { cell: number; side: boolean; hot: boolean; expand: boolean; size: number; width: number; life: number; alpha: number }
export interface MuzzleLook {
  parts: MuzzlePart[];
  life: number; light: number;
  sparks: number; embers: number; smoke: number; motes: number;
  cone: number; sparkSpeed: number;
  tint: FxRgba | null; tintMix: number;
}

const front = (cell: number, size: number, o: { hot?: boolean; expand?: boolean; life?: number; alpha?: number } = {}): MuzzlePart =>
  ({ cell, side: false, hot: !!o.hot, expand: !!o.expand, size, width: 0, life: o.life ?? 1, alpha: o.alpha ?? 1 });
const side = (cell: number, length: number, width: number, life = 1, alpha = 1): MuzzlePart =>
  ({ cell, side: true, hot: false, expand: false, size: length, width, life, alpha });
const look = (o: Partial<MuzzleLook> & { parts: MuzzlePart[] }): MuzzleLook =>
  ({ life: 0.055, light: 1, sparks: 0, embers: 0, smoke: 0, motes: 0, cone: 12, sparkSpeed: 18, tint: null, tintMix: 0, ...o });

const K = MUZZLE_CELL;
/** MuzzleFlashes.Looks（逐项照抄） */
export const MUZZLE_LOOKS: Readonly<Record<Exclude<MuzzleStyle, 'None'>, MuzzleLook>> = {
  Smg: look({ life: 0.045, sparks: 1, parts: [front(K.Star6, 1.3), front(K.Core, 0.55, { hot: true }), side(K.MidTongue, 1.9, 0.6), side(K.MidTongue, 1.7, 0.5)] }),
  Rifle: look({ life: 0.055, sparks: 1, parts: [front(K.Cross, 1.5), front(K.Core, 0.6, { hot: true }), side(K.MidTongue, 2.6, 0.75), side(K.MidTongue, 2.3, 0.6)] }),
  Minigun: look({ life: 0.04, sparks: 1, parts: [front(K.Cross, 1.35), front(K.Core, 0.55, { hot: true }), side(K.LongTongue, 3, 0.65)] }),
  Shotgun: look({
    life: 0.08, light: 1.3, sparks: 9, embers: 4, smoke: 2, cone: 13, sparkSpeed: 20,
    parts: [front(K.Spray, 1.9), front(K.Core, 0.75, { hot: true }), side(K.Fan, 2.6, 1.9), side(K.Fan, 2.3, 1.7)],
  }),
  Sniper: look({
    life: 0.09, light: 1.3, smoke: 2, sparks: 2,
    parts: [front(K.Ring, 1.4, { expand: true, life: 1.3 }), front(K.Cross, 1), front(K.Core, 0.6, { hot: true }), side(K.LongTongue, 4.4, 0.8), side(K.LongTongue, 4, 0.7)],
  }),
  Railgun: look({
    life: 0.1, light: 1.2, motes: 5, tint: RAIL_TINT, tintMix: 0.55,
    parts: [front(K.Ring, 1.6, { expand: true, life: 1.3 }), front(K.Rune, 1.1), front(K.Core, 0.6, { hot: true }), side(K.LongTongue, 4.6, 0.8), side(K.EnergyFlow, 3, 0.9)],
  }),
  Revolver: look({
    life: 0.07, light: 1.1, embers: 3, smoke: 1,
    parts: [front(K.Fireball, 1.45), front(K.Core, 0.7, { hot: true }), side(K.FatTongue, 1.8, 1.3), side(K.FatTongue, 1.6, 1.2)],
  }),
  Energy: look({
    life: 0.1, light: 0.7, motes: 4,
    parts: [front(K.Ripple, 1.3, { expand: true, life: 1.2 }), front(K.Rune, 0.95, { alpha: 0.85 }), front(K.Core, 0.45), side(K.EnergyFlow, 2, 0.9)],
  }),
  Flamer: look({ life: 0.05, light: 0.6, parts: [front(K.Fireball, 0.8), front(K.Core, 0.45, { hot: true }), side(K.FatTongue, 1.2, 0.9)] }),
  Launcher: look({
    life: 0.085, light: 1.4, smoke: 4, embers: 4,
    parts: [front(K.Burst8, 1.5), front(K.Fireball, 1.1), front(K.Core, 0.7, { hot: true }), side(K.FatTongue, 1.7, 1.4), side(K.FatTongue, 1.5, 1.2)],
  }),
  Rocket: look({ life: 0.06, light: 1, smoke: 2, sparks: 3, cone: 18, sparkSpeed: 12, parts: [front(K.Fireball, 0.9), front(K.Core, 0.5, { hot: true }), side(K.LongTongue, 2, 0.8)] }),
  Crossbow: look({ life: 0.09, light: 0, tint: BOW_TINT, tintMix: 0.8, parts: [front(K.Ripple, 1, { expand: true, alpha: 0.85 }), side(K.EnergyFlow, 1.5, 0.55, 1, 0.7)] }),
};

/** 单位 = 0.14 × √clamp(强度, 0.3, 4)（再 ±10% 随机）；寿命 = 样式寿命 × lerp(0.9, 1.15, 强度 0.5 → 3) */
export function muzzleUnit(strength: number): number {
  return 0.14 * Math.sqrt(Math.min(4, Math.max(0.3, strength)));
}

export function muzzleLife(l: MuzzleLook, strength: number): number {
  const t = Math.min(1, Math.max(0, (strength - 0.5) / 2.5));
  return l.life * (0.9 + 0.25 * t);
}

/**
 * 不挡准星（FitToCrosshair）：火焰在枪模相机里离屏幕中心 r（半个屏高 = 1），正面片半径 ≤ 0.72 r（留空），火舌长度 ≤ 深度；开镜（r 小）时侧面片淡一些。
 * local = 火焰在枪模相机局部坐标（x 右、y 上、z 前），vfovDeg = 枪模相机竖直视角
 */
export function fitToCrosshair(l: MuzzleLook, unit: number, local: { x: number; y: number; z: number }, vfovDeg: number): { scale: number; tongue: number; aimFade: number } {
  if (local.z < 0.05) return { scale: 1, tongue: 1, aimFade: 1 };
  const tanV = Math.tan((vfovDeg * 0.5 * Math.PI) / 180);
  const r = Math.hypot(local.x, local.y) / (local.z * tanV);
  const maxR = 0.72 * r * local.z * tanV;
  let frontR = 0, tongue = 0;
  for (const p of l.parts) {
    if (p.side) tongue = Math.max(tongue, p.size * unit);
    else frontR = Math.max(frontR, p.size * unit * 0.5 * (p.expand ? 1.45 : 1.15));
  }
  const t = Math.min(1, Math.max(0, (r - 0.12) / (0.45 - 0.12)));
  return {
    scale: frontR > maxR ? Math.max(0.15, maxR / frontR) : 1,
    tongue: tongue > local.z ? Math.max(0.15, local.z / tongue) : 1,
    aimFade: 0.4 + 0.6 * t,
  };
}

// ───────────────────────────── 着色 ─────────────────────────────

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform vec4 uRect;
uniform vec4 uColor;
varying vec2 vUv;
void main() {
  vec4 t = texture2D(uMap, uRect.xy + vUv * uRect.zw);
  vec4 c = t * uColor;
  if (c.a < 0.002 && max(c.r, max(c.g, c.b)) < 0.002) discard;
  gl_FragColor = c;
}
`;

/** 单位面片：正面 x、y ∈ ±0.5（朝 +z）；侧面 z 从 0 伸到 1、y ±0.5（沿枪管，x = 0 平面） */
function quad(sideQuad: boolean): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const p = sideQuad ? [0, -0.5, 0, 0, -0.5, 1, 0, 0.5, 0, 0, 0.5, 1] : [-0.5, -0.5, 0, 0.5, -0.5, 0, -0.5, 0.5, 0, 0.5, 0.5, 0];
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
  g.setIndex([0, 1, 2, 1, 3, 2]);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2);
  return g;
}

const lin = (c: number) => (c <= 0 ? 0 : c <= 0.04045 ? c * 0.0773993808 : srgbToLinear(c));

interface View {
  root: THREE.Group;
  parts: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[];
  look: MuzzleLook;
  count: number;
  roll: number[];
  age: number; life: number; unit: number; fpScale: number; fpTongue: number; aimFade: number;
  readonly color: FxRgba;
  active: boolean;
  socket: THREE.Object3D | null;
}

export interface MuzzleHost {
  camera(): THREE.Camera | null;
  viewCamera(): THREE.PerspectiveCamera | null;
  viewScene(): THREE.Scene | null;
}

/** 一次请求：socket = 枪模的枪口挂点（在枪模场景里，-z 是枪管方向）；fallback = 主相机里的枪口点（世界）；dir = 主场景里的枪管方向 */
export interface MuzzleRequest {
  style: MuzzleStyle;
  socket: THREE.Object3D | null;
  fallback: THREE.Vector3;
  dir: THREE.Vector3;
  color: FxRgba | null;
  strength: number;
  light: boolean;
}

const _p = new THREE.Vector3();
const _d = new THREE.Vector3();
const _up = new THREE.Vector3();
const _r = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _lc = rgba(0, 0, 0, 1);
const C0 = rgba(0, 0, 0, 1);

export class MuzzleFlashes {
  private readonly views: View[] = [];
  private next = 0;
  private pending: MuzzleRequest | null = null;
  private pendingFrame = -1;
  private readonly frontGeo = quad(false);
  private readonly sideGeo = quad(true);
  private readonly baseMat: THREE.ShaderMaterial;
  private attachedTo: THREE.Scene | null = null;
  /** 测试 / 自查：最近一次真正画出来的火焰（时间、样式、是否挂在挂点上、第一人称缩放） */
  readonly last = { time: -1, style: 'None' as MuzzleStyle, onSocket: false, fpScale: 1, count: 0 };
  private time = 0;

  constructor(private readonly rt: FxRuntime, private readonly lights: FxLightPool, private readonly host: MuzzleHost) {
    this.baseMat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: fxTexture('T_Fx_MuzzleSet') }, uRect: { value: new THREE.Vector4(0, 0, 0.25, 0.25) }, uColor: { value: new THREE.Vector4(1, 1, 1, 1) } },
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide, toneMapped: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
  }

  /** 登记一次枪口火焰（本帧推进时合并处理）：挂点优先、显式颜色优先、强度取大 */
  request(r: MuzzleRequest, frame: number): void {
    if (!(r.strength > 0) || !Number.isFinite(r.fallback.x + r.fallback.y + r.fallback.z) || r.style === 'None') return;
    if (this.pendingFrame !== frame || !this.pending) {
      this.pending = { ...r, fallback: r.fallback.clone(), dir: r.dir.clone(), color: r.color ? { ...r.color } : null };
      this.pendingFrame = frame;
      return;
    }
    const p = this.pending;
    if (r.socket) {
      p.socket = r.socket;
      p.fallback.copy(r.fallback);
    }
    if (r.dir.lengthSq() > 1e-6) p.dir.copy(r.dir).normalize();
    if (r.color) p.color = { ...r.color };
    p.strength = Math.max(p.strength, r.strength);
    p.light ||= r.light;
  }

  /** 每帧：先把本帧的请求合成一次火焰，再推进已有的 */
  update(dt: number, frame: number): void {
    this.time += dt;
    if (this.pending && this.pendingFrame === frame) {
      const p = this.pending;
      this.pending = null;
      if (dt > 0) this.spawn(p);
    } else if (this.pending && this.pendingFrame < frame - 1) this.pending = null;
    if (!(dt > 0)) return;
    for (const v of this.views) {
      if (!v.active) continue;
      v.age += dt;
      if (v.age >= v.life) {
        this.hide(v);
        continue;
      }
      this.draw(v);
    }
    this.syncLegacy();
  }

  /**
   * 枪模自己原来的枪口闪光（Viewmodel 挂在枪口挂点下的一张加法精灵，M10 的文件）：这套火焰在挂点上亮着的时候把它挪到枪模相机不画的层，
   * 火焰收掉后还原（蓄力辉光、光束的持续辉光照旧由它画）。只改它的 layers，不碰别的状态
   */
  private readonly legacyHidden = new Set<THREE.Object3D>();
  private syncLegacy(): void {
    const want = new Set<THREE.Object3D>();
    for (const v of this.views) {
      if (!v.active || !v.socket) continue;
      for (const c of v.socket.children) if ((c as THREE.Sprite).isSprite) want.add(c);
    }
    for (const o of this.legacyHidden) {
      if (want.has(o)) continue;
      o.layers.set(0);
      this.legacyHidden.delete(o);
    }
    for (const o of want) {
      if (this.legacyHidden.has(o)) continue;
      o.layers.set(LEGACY_HIDDEN_LAYER);
      this.legacyHidden.add(o);
    }
  }

  /** 正在显示的火焰数 */
  get activeCount(): number {
    let n = 0;
    for (const v of this.views) if (v.active) n++;
    return n;
  }

  private ensureScene(): THREE.Scene | null {
    const scene = this.host.viewScene();
    if (scene && scene !== this.attachedTo) {
      for (const v of this.views) scene.add(v.root);
      this.attachedTo = scene;
    }
    return scene;
  }

  private take(): View | null {
    const scene = this.ensureScene();
    if (!scene) return null;
    let v = this.views[this.next];
    if (!v) {
      const root = new THREE.Group();
      root.name = 'fx.muzzle';
      const parts: View['parts'] = [];
      for (let i = 0; i < MAX_PARTS; i++) {
        const m = new THREE.Mesh(this.frontGeo, this.baseMat.clone());
        m.frustumCulled = false;
        m.renderOrder = 10;
        m.visible = false;
        root.add(m);
        parts.push(m);
      }
      v = {
        root, parts, look: MUZZLE_LOOKS.Rifle, count: 0, roll: new Array(MAX_PARTS).fill(0), age: 0, life: 0.05, unit: 0.14, fpScale: 1, fpTongue: 1, aimFade: 1,
        color: rgba(1, 1, 1, 1), active: false, socket: null,
      };
      scene.add(root);
      this.views[this.next] = v;
    }
    this.next = (this.next + 1) % MUZZLE_POOL;
    return v;
  }

  private spawn(p: MuzzleRequest): void {
    const cam = this.host.camera() as THREE.PerspectiveCamera | null, vm = this.host.viewCamera();
    if (!cam || p.style === 'None') return;
    const l = MUZZLE_LOOKS[p.style];
    const v = this.take();
    if (!v || !vm) return;
    const color = p.color ? { ...p.color } : { ...MUZZLE_DEFAULT_COLOR };
    if (l.tint) lerpRgba(color, l.tint, l.tintMix, color);
    const s = Math.min(6, Math.max(0.2, p.strength));
    v.look = l;
    v.count = Math.min(MAX_PARTS, l.parts.length);
    Object.assign(v.color, color);
    v.unit = muzzleUnit(s) * (0.9 + Math.random() * 0.2);
    v.life = muzzleLife(l, s);
    v.age = 0;
    v.active = true;
    v.socket = p.socket && p.socket.parent ? p.socket : null;
    this.place(v, p);
    _p.copy(v.root.position);
    vm.updateMatrixWorld();
    const local = vm.worldToLocal(_p);
    const fit = fitToCrosshair(l, v.unit, { x: local.x, y: local.y, z: -local.z }, vm.fov);
    v.fpScale = fit.scale;
    v.fpTongue = fit.tongue;
    v.aimFade = fit.aimFade;
    const roll = Math.random() * Math.PI * 2;
    for (let i = 0; i < MAX_PARTS; i++) {
      const m = v.parts[i];
      if (i >= v.count) {
        m.visible = false;
        continue;
      }
      const part = l.parts[i];
      v.roll[i] = part.side ? roll + (i % 2) * (Math.PI / 2) : Math.random() * Math.PI * 2;
      m.geometry = part.side ? this.sideGeo : this.frontGeo;
      const col = part.cell % 4, row = Math.floor(part.cell / 4);
      m.material.uniforms.uRect.value.set(col * 0.25, 1 - (row + 1) * 0.25, 0.25, 0.25);
      m.visible = true;
    }
    this.draw(v);
    this.last.time = this.time;
    this.last.style = p.style;
    this.last.onSocket = !!v.socket;
    this.last.fpScale = v.fpScale;
    this.last.count++;
    if (p.light && l.light > 0) {
      this.lights.flash(p.fallback, lerpRgba(color, WHITE, 0.2, _lc), Math.min(30, 6 * s * l.light), 6 * Math.min(2.5, Math.max(1, Math.sqrt(s))), 0.07);
    }
    this.emitWorld(l, p.fallback, p.dir, color, s);
  }

  /** 第一人称那份的位置 / 朝向：挂点（枪模场景里，-z 是枪管）或主相机常数枪口换到枪模相机里同一屏幕位置、同一深度 */
  private place(v: View, p: MuzzleRequest): void {
    const vm = this.host.viewCamera()!, cam = this.host.camera() as THREE.PerspectiveCamera;
    vm.updateMatrixWorld();
    _up.setFromMatrixColumn(vm.matrixWorld, 1).normalize();
    if (v.socket) {
      v.socket.updateWorldMatrix(true, false);
      v.root.position.setFromMatrixPosition(v.socket.matrixWorld);
      _d.setFromMatrixColumn(v.socket.matrixWorld, 2).normalize().negate();
    } else {
      cam.updateMatrixWorld();
      const local = cam.worldToLocal(_p.copy(p.fallback));
      const tanV = Math.tan((vm.fov * Math.PI) / 360), tanM = Math.tan((cam.fov * Math.PI) / 360);
      local.x *= tanV / tanM;
      local.y *= tanV / tanM;
      v.root.position.copy(vm.localToWorld(local));
      _d.setFromMatrixColumn(vm.matrixWorld, 2).negate();
    }
    // root：+z = 枪管方向、+y = 镜头上方（Quaternion.LookRotation(barrel, up)）
    _r.crossVectors(_up, _d);
    if (_r.lengthSq() < 1e-6) _r.set(1, 0, 0);
    _r.normalize();
    _up.crossVectors(_d, _r);
    v.root.quaternion.setFromRotationMatrix(_m.makeBasis(_r, _up, _d));
    v.root.updateMatrixWorld();
  }

  private draw(v: View): void {
    if (v.socket) {
      // 挂点跟着枪模走（后坐时火焰也在枪口上）
      if (!v.socket.parent) v.socket = null;
      else {
        v.socket.updateWorldMatrix(true, false);
        v.root.position.setFromMatrixPosition(v.socket.matrixWorld);
      }
    }
    const k0 = v.age / Math.max(0.001, v.life);
    for (let i = 0; i < v.count; i++) {
      const part = v.look.parts[i];
      const m = v.parts[i];
      const k = Math.min(1, Math.max(0, k0 / Math.max(0.2, part.life)));
      const alpha = (part.expand ? Math.pow(1 - k, 1.2) : 1 - k * k) * part.alpha;
      const c = part.hot ? lerpRgba(v.color, WARM_WHITE, 0.7, C0) : { r: v.color.r, g: v.color.g, b: v.color.b, a: 1 };
      const gain = part.hot ? 1.7 : 1.3;
      const a = alpha * (part.side ? v.aimFade : 1);
      if (part.side) {
        const len = part.size * v.unit * (1 - 0.3 * k) * v.fpTongue * v.fpScale;
        const wid = part.width * v.unit * (1.15 - 0.45 * k) * v.fpScale;
        m.scale.set(1, Math.max(1e-4, wid), Math.max(1e-4, len));
      } else {
        const grow = part.expand ? 0.55 + 0.9 * Math.sqrt(k) : 1.15 - 0.45 * k;
        const sz = Math.max(1e-4, part.size * v.unit * grow * v.fpScale);
        m.scale.set(sz, sz, sz);
      }
      m.rotation.set(0, 0, v.roll[i]);
      // 预乘：RGB × 透明度、A × 0.8（颜色是 HDR 的 sRGB 数值，换成线性再上 GPU）
      m.material.uniforms.uColor.value.set(lin(c.r * gain) * a, lin(c.g * gain) * a, lin(c.b * gain) * a, a * PREMUL_OPACITY);
    }
  }

  private hide(v: View): void {
    v.active = false;
    v.socket = null;
    for (const m of v.parts) m.visible = false;
  }

  /** 世界里的火星 / 余烬 / 烟 / 光点（从主相机里的枪口沿枪管方向出去） */
  private emitWorld(l: MuzzleLook, at: THREE.Vector3, dir: THREE.Vector3, color: FxRgba, s: number): void {
    if (l.sparks + l.embers + l.smoke + l.motes <= 0) return;
    const rt = this.rt;
    const fwd = _d.copy(dir).normalize();
    _r.crossVectors(Math.abs(fwd.y) > 0.99 ? _p.set(1, 0, 0) : _p.set(0, 1, 0), fwd).normalize();
    _up.crossVectors(fwd, _r);
    const emit = (style: string, n: number, sp0: number, sp1: number, cone: number, size0: number, size1: number, life0: number, life1: number, c: FxRgba, up: number) => {
      if (n <= 0) return;
      const count = rt.budget.allow(Math.max(1, Math.round(n * rt.density)), false, rt.host.frame());
      if (count <= 0) return;
      const e = rt.emitter(style);
      if (!e) return;
      const cosA = Math.cos((cone * Math.PI) / 180);
      for (let i = 0; i < count; i++) {
        const z = cosA + (1 - cosA) * Math.random();
        const phi = Math.random() * Math.PI * 2;
        const r = Math.sqrt(Math.max(0, 1 - z * z));
        const dx = _r.x * r * Math.cos(phi) + _up.x * r * Math.sin(phi) + fwd.x * z;
        const dy = _r.y * r * Math.cos(phi) + _up.y * r * Math.sin(phi) + fwd.y * z;
        const dz = _r.z * r * Math.cos(phi) + _up.z * r * Math.sin(phi) + fwd.z * z;
        const sp = sp0 + (sp1 - sp0) * Math.random();
        rt.emitOne(e, _q2v.set(at.x + dx * 0.04, at.y + dy * 0.04, at.z + dz * 0.04), _v2.set(dx * sp, dy * sp + up, dz * sp),
          size0 + (size1 - size0) * Math.random(), life0 + (life1 - life0) * Math.random(), c);
      }
    };
    const hot = lerpRgba(color, WHITE, 0.4, rgba(0, 0, 0, 1));
    emit('StreakLight', l.sparks, l.sparkSpeed * 0.75, l.sparkSpeed * 1.25, l.cone, 0.025, 0.035, 0.08, 0.15, hot, 0);
    emit('Ember', l.embers, 2.5, 5, l.cone * 2.5, 0.04, 0.07, 0.25, 0.45, color, 0.6);
    const ks = Math.sqrt(Math.min(3, Math.max(0.5, s)));
    emit('Smoke', l.smoke, 0.6, 1.6, 25, 0.14 * ks, 0.24 * ks, 0.35, 0.6, rgba(0.62, 0.6, 0.58, 0.55), 0.5);
    emit('Mote', l.motes, 1.2, 2.6, 40, 0.04, 0.07, 0.25, 0.4, lerpRgba(color, WHITE, 0.3, rgba(0, 0, 0, 1)), 0.3);
  }

  clear(): void {
    this.pending = null;
    for (const v of this.views) if (v) this.hide(v);
    this.syncLegacy();
  }
}

const _q2v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
void _q;

/** 武器的枪口火焰主色：有元素用元素色，没有用橙色（MuzzleFlashes.WeaponColor） */
export function muzzleColorOf(element: 'None' | 'Fire' | 'Shock' | 'Corrode'): FxRgba {
  return element !== 'None' ? elementColor(element) : { ...MUZZLE_DEFAULT_COLOR };
}
