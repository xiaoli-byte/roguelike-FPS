/**
 * 投射物的程序化外观：8 种造型（orb / bolt / rocket / arrow / grenade / shard / flame，网页原创枪的 glaive）+ 带状拖尾；
 * 火鸟（firebird）和回雪环刃的月轮（glaive）用交进来的模型，交过来之前各有程序化的兜底。
 * 本文件被测试当成只替换了 '../core/math' 的单个模块加载（tests/frost-pack）：不能新增其他运行时 import。
 *
 * - 几何体、共享的受光材质、发光贴图全部模块级缓存，永不释放。
 * - 每个 ProjectileView 自带一套发光材质（换色 / 淡出不影响别人），由 ProjectileSystem 对象池复用。
 * - 发光部分用 MeshBasic + 加法混合 + 关闭色调映射与雾，保证在任何主题下都醒目；
 *   实心内核不透明，亮背景（荒漠天空）下也能看清。
 */
import * as THREE from 'three';
import type { ProjectileVisual } from '../core/types';
import { clamp, clamp01, TAU } from '../core/math';

const Z_AXIS = new THREE.Vector3(0, 0, 1);
const WHITE = new THREE.Color(0xffffff);
const WARM = new THREE.Color(0xffd9a0);
/** 火鸟兜底火球的芯往这个金黄混 */
const FIREBALL_HOT = new THREE.Color(1.0, 0.72, 0.14);

/** 火鸟扇翅：每秒几下、下扇占一个周期的比例、翅尖最高 / 最低角（弧度）、身子起伏（翼展 ±1 的单位） */
const FIREBIRD_FLAP = { hz: 3.5, down: 0.38, high: 0.9, low: -0.75, bob: 0.1 } as const;

/** 火鸟模型（weapons/styled 读进来后交过来）：几何体与贴图共享、常驻 */
let fireBird: { geometry: THREE.BufferGeometry; map: THREE.Texture | null } | null = null;
/** 交火鸟模型（朱雀吐息的弹体）；已经在飞的火鸟下一帧换上 */
export function setFireBirdModel(geometry: THREE.BufferGeometry, map: THREE.Texture | null): void {
  fireBird = { geometry, map };
}
/** 月轮模型（回雪环刃的弹体 = 月轮法器架上那一枚，weapons/styled 读完枪模后交过来）：环面在 XZ 平面、外沿半径 1；几何体与贴图共享、常驻 */
let glaiveModel: { geometry: THREE.BufferGeometry; map: THREE.Texture | null; glow: THREE.Texture | null } | null = null;
/** 交月轮模型（glow = 发光遮罩，没有传 null）；已经在飞的环刃下一帧换上 */
export function setGlaiveModel(geometry: THREE.BufferGeometry, map: THREE.Texture | null, glow: THREE.Texture | null): void {
  glaiveModel = { geometry, map, glow };
}
const _col = new THREE.Color();

// ───────────────────────────── 共享资源 ─────────────────────────────

function lazy<T>(make: () => T): () => T {
  let v: T | undefined;
  return () => {
    if (v === undefined) v = make();
    return v;
  };
}

/** 柔和的径向发光贴图（程序生成，白色 + alpha 衰减） */
const glowTexture = lazy(() => {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = ((x + 0.5) / size) * 2 - 1;
      const dy = ((y + 0.5) / size) * 2 - 1;
      const t = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy));
      const a = Math.min(1, t * t * 1.1 + Math.pow(t, 6) * 0.9);
      const i = (y * size + x) * 4;
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
      data[i + 3] = Math.round(a * 255);
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
});

/** 两片正交的十字面片（YZ 与 XZ 平面，z ∈ [-0.5, 0.5]），用作箭羽 */
function crossQuads(): THREE.BufferGeometry {
  const p = [
    0, -0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5,
    -0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  g.computeBoundingSphere();
  return g;
}

const G = {
  sphere: lazy(() => new THREE.IcosahedronGeometry(1, 2)),
  sphereLow: lazy(() => new THREE.IcosahedronGeometry(1, 1)),
  octa: lazy(() => new THREE.OctahedronGeometry(1, 0)),
  /** 轴向为 Z、长度 1、居中 */
  cylZ: lazy(() => new THREE.CylinderGeometry(1, 1, 1, 10, 1).rotateX(Math.PI / 2)),
  cylZThin: lazy(() => new THREE.CylinderGeometry(1, 1, 1, 6, 1).rotateX(Math.PI / 2)),
  /** 尖端朝 +Z、长度 1、居中 */
  coneZ: lazy(() => new THREE.ConeGeometry(1, 1, 10, 1).rotateX(Math.PI / 2)),
  box: lazy(() => new THREE.BoxGeometry(1, 1, 1)),
  torus: lazy(() => new THREE.TorusGeometry(1, 0.22, 6, 18)),
  cross: lazy(crossQuads),
};

const M = {
  metal: lazy(() => new THREE.MeshStandardMaterial({ color: 0x2c2f36, metalness: 0.55, roughness: 0.42 })),
  wood: lazy(() => new THREE.MeshStandardMaterial({ color: 0x6b5238, roughness: 0.8 })),
  bone: lazy(() => new THREE.MeshStandardMaterial({ color: 0xd9cdb0, roughness: 0.7 })),
};

function additive(opacity: number): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
    fog: false,
  });
}

// ───────────────────────────── 尺寸约定 ─────────────────────────────

/**
 * 视觉整体缩放。orb / bolt / shard / flame 以「投射物半径」为单位建模；
 * arrow / rocket / grenade 以米为单位建模，再按半径适度缩放（避免碰撞半径大时模型夸张）。
 */
export function viewSize(kind: ProjectileVisual, radius: number, scale: number): number {
  switch (kind) {
    case 'arrow':
      return scale * clamp(radius / 0.1, 0.8, 1.6);
    case 'rocket':
      return scale * clamp(radius / 0.14, 0.6, 2);
    case 'grenade':
      return scale * clamp(radius / 0.12, 0.7, 2.2);
    default:
      return Math.max(0.04, radius) * scale;
  }
}

/** 拖尾挂点相对中心向后的距离（× size） */
export function tailOffset(kind: ProjectileVisual): number {
  return kind === 'rocket' ? 0.42 : kind === 'arrow' ? 0.45 : 0;
}

/** 全部造型（换关时逐一预热；新增造型记得加进来） */
export const PROJECTILE_VISUALS: readonly ProjectileVisual[] = ['orb', 'bolt', 'rocket', 'arrow', 'grenade', 'shard', 'flame', 'glaive', 'firebird', 'windPearl'];
const windBlade = lazy(() => crescent(1.33, 1.27, 0.28, 24).rotateX(Math.PI / 2));

// ───────────────────────────── 投射物外观 ─────────────────────────────

export class ProjectileView {
  readonly root = new THREE.Group();
  /** 自转 / 翻滚层 */
  private readonly spin = new THREE.Group();
  private readonly coreMat: THREE.MeshBasicMaterial;
  private readonly glowMat: THREE.MeshBasicMaterial;
  private readonly accentMat: THREE.MeshBasicMaterial;
  private readonly haloMat: THREE.SpriteMaterial;
  private readonly halo: THREE.Sprite;
  private glow: THREE.Mesh | null = null;
  private accent: THREE.Mesh | null = null;
  /** 箭杆（敌方骨白 / 玩家木色） */
  private shaft: THREE.Mesh | null = null;

  /** 内核向白色混合的比例 */
  private coreWhiten = 0.45;
  private glowOpacity = 0.5;
  private haloScale = 3;
  private accentLen = 1;
  private size = 1;
  private hostile = false;
  private phase = 0;

  constructor(readonly kind: ProjectileVisual) {
    this.coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false });
    this.glowMat = additive(0.5);
    this.accentMat = additive(0.9);
    this.haloMat = new THREE.SpriteMaterial({
      map: glowTexture(),
      color: 0xffffff,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
      fog: false,
    });
    this.halo = new THREE.Sprite(this.haloMat);
    this.root.add(this.spin);
    this.spin.add(this.halo);
    this.root.visible = false;
    this.build();
  }

  private mesh(geo: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D = this.spin): THREE.Mesh {
    const m = new THREE.Mesh(geo, mat);
    parent.add(m);
    return m;
  }

  private build(): void {
    switch (this.kind) {
      case 'windPearl': {
        this.coreWhiten = 0.68;
        this.mesh(G.sphereLow(), this.coreMat).scale.setScalar(0.62);
        this.glow = this.mesh(G.sphereLow(), this.glowMat);
        this.glowOpacity = 0.6;
        this.haloScale = 5.8;
        for (let i = 0; i < 3; i++) {
          const blade = this.mesh(windBlade(), this.accentMat);
          blade.rotation.set(0.55, 0.2, i * TAU / 3, 'ZXY');
          blade.scale.set(1, 0.68, 1);
        }
        break;
      }
      case 'orb': {
        this.coreWhiten = 0.55;
        this.mesh(G.sphere(), this.coreMat).scale.setScalar(0.55);
        this.glow = this.mesh(G.sphereLow(), this.glowMat);
        this.glowOpacity = 0.5;
        this.haloScale = 4.2;
        break;
      }
      case 'bolt': {
        this.mesh(G.sphere(), this.coreMat).scale.set(0.5, 0.5, 1.9);
        this.glow = this.mesh(G.octa(), this.glowMat);
        this.glow.scale.set(0.95, 0.95, 4.2);
        this.glow.position.z = -1.1;
        this.glowOpacity = 0.55;
        this.haloScale = 3.4;
        break;
      }
      case 'shard': {
        this.coreWhiten = 0.5;
        // 弹幕类大量出现：只用内核 + 光晕两次绘制
        this.mesh(G.octa(), this.coreMat).scale.set(0.55, 0.55, 2.2);
        this.haloScale = 3.2;
        break;
      }
      case 'flame': {
        this.coreWhiten = 0.35;
        this.glow = this.mesh(G.sphereLow(), this.glowMat);
        this.glowOpacity = 0.6;
        this.mesh(G.sphereLow(), this.coreMat).scale.setScalar(0.5);
        this.accent = this.mesh(G.sphereLow(), this.accentMat);
        this.accent.scale.set(0.7, 0.7, 1.1);
        this.accent.position.z = -0.65;
        this.haloScale = 3.2;
        break;
      }
      case 'arrow': {
        this.coreWhiten = 0.35;
        const shaft = this.mesh(G.cylZThin(), M.wood());
        shaft.scale.set(0.022, 0.022, 0.72);
        shaft.position.z = -0.1;
        this.shaft = shaft;
        const head = this.mesh(G.coneZ(), this.coreMat);
        head.scale.set(0.05, 0.05, 0.16);
        head.position.z = 0.33;
        const fletch = this.mesh(G.cross(), this.glowMat);
        fletch.scale.set(0.12, 0.12, 0.16);
        fletch.position.z = -0.4;
        this.glowOpacity = 0.75;
        this.accent = this.mesh(G.octa(), this.accentMat);
        this.accent.scale.set(0.05, 0.05, 0.55);
        this.accent.position.z = -0.3;
        this.accentLen = 0.55;
        this.halo.position.z = 0.3;
        this.haloScale = 0.55;
        break;
      }
      case 'rocket': {
        this.coreWhiten = 0.3;
        this.mesh(G.cylZ(), M.metal()).scale.set(0.075, 0.075, 0.5);
        const nose = this.mesh(G.coneZ(), this.coreMat);
        nose.scale.set(0.075, 0.075, 0.16);
        nose.position.z = 0.33;
        const band = this.mesh(G.cylZ(), this.coreMat);
        band.scale.set(0.082, 0.082, 0.05);
        band.position.z = 0.12;
        for (let i = 0; i < 4; i++) {
          const fin = this.mesh(G.box(), M.metal());
          const a = (i / 4) * TAU;
          fin.scale.set(0.012, 0.085, 0.12);
          fin.rotation.z = a;
          fin.position.set(Math.sin(a) * -0.09, Math.cos(a) * 0.09, -0.19);
        }
        this.glow = this.mesh(G.sphereLow(), this.glowMat);
        this.glow.scale.setScalar(0.1);
        this.glow.position.z = -0.28;
        this.glowOpacity = 0.9;
        this.accent = this.mesh(G.coneZ(), this.accentMat);
        this.accent.rotation.y = Math.PI;
        this.accent.scale.set(0.065, 0.065, 0.32);
        this.accent.position.z = -0.42;
        this.accentLen = 0.32;
        this.halo.position.z = -0.3;
        this.haloScale = 0.8;
        break;
      }
      case 'grenade': {
        this.coreWhiten = 0.25;
        this.mesh(G.sphereLow(), M.metal()).scale.setScalar(0.11);
        this.mesh(G.torus(), this.coreMat).scale.setScalar(0.112);
        const cap = this.mesh(G.cylZ(), M.metal());
        cap.scale.set(0.03, 0.03, 0.06);
        cap.rotation.x = Math.PI / 2;
        cap.position.y = 0.115;
        this.accent = this.mesh(G.sphereLow(), this.accentMat);
        this.accent.scale.setScalar(0.035);
        this.accent.position.y = 0.155;
        this.haloScale = 0.55;
        break;
      }
      // 网页原创枪的造型在自己的方法里（本类末尾）：改造型只动自己那两个方法，不碰这个 switch
      case 'glaive':
        this.buildGlaive();
        break;
      case 'firebird':
        this.buildFirebird();
        break;
    }
  }

  /** 激活时配置：颜色、是否敌方（敌方更亮更大）、整体缩放 */
  setup(color: number, hostile: boolean, size: number): void {
    this.hostile = hostile;
    this.size = size;
    this.phase = Math.random() * TAU;
    _col.setHex(color);
    this.coreMat.color.copy(_col).lerp(WHITE, this.coreWhiten);
    this.glowMat.color.copy(_col);
    this.glowMat.opacity = Math.min(1, this.glowOpacity * (hostile ? 1.25 : 1));
    this.haloMat.color.copy(_col);
    this.haloMat.opacity = hostile ? 1 : 0.85;
    if (this.kind === 'rocket' || this.kind === 'flame') this.accentMat.color.copy(_col).lerp(WARM, 0.55);
    else if (this.kind === 'grenade') this.accentMat.color.copy(_col).lerp(WHITE, 0.35);
    else this.accentMat.color.copy(_col);
    this.accentMat.opacity = 0.9;
    this.halo.scale.setScalar(this.haloScale * (hostile ? 1.35 : 1));
    // 敌方弩矢用骨白箭杆，更容易与玩家的区分
    if (this.shaft) this.shaft.material = hostile ? M.bone() : M.wood();
    this.spin.rotation.set(0, 0, 0);
    this.root.quaternion.identity();
    this.root.scale.setScalar(size);
    this.root.visible = true;
  }

  /**
   * 每帧动画。dir 为单位速度方向；fade ∈ [0,1] 为到期淡出（1 = 正常）。
   */
  animate(dir: THREE.Vector3, age: number, lifetime: number, dt: number, fade: number): void {
    const kind = this.kind;
    if (kind !== 'orb' && kind !== 'grenade') this.root.quaternion.setFromUnitVectors(Z_AXIS, dir);
    const hs = this.haloScale * (this.hostile ? 1.35 : 1);
    const pulseAmp = this.hostile ? 0.18 : 0.1;
    let grow = 1;

    switch (kind) {
      case 'windPearl':
        this.spin.rotation.z = age * 12;
        this.glow!.scale.setScalar(0.88 + 0.07 * Math.sin(age * 32));
        grow = 0.36 + 0.64 * Math.min(1, age / 0.12);
        break;
      case 'orb': {
        const s = 1 + 0.12 * Math.sin(age * 18 + this.phase);
        this.glow!.scale.setScalar(s);
        this.halo.scale.setScalar(hs * (1 + pulseAmp * Math.sin(age * 11 + this.phase)));
        break;
      }
      case 'bolt':
      case 'arrow':
        this.halo.scale.setScalar(hs * (1 + pulseAmp * Math.sin(age * 14 + this.phase)));
        if (this.accent) this.accent.scale.z = this.accentLen * (0.85 + 0.3 * Math.random());
        break;
      case 'shard':
        this.spin.rotation.z += dt * 9;
        this.halo.scale.setScalar(hs * (1 + pulseAmp * Math.sin(age * 12 + this.phase)));
        break;
      case 'rocket': {
        const f = 0.8 + Math.random() * 0.5;
        this.accent!.scale.z = this.accentLen * f;
        this.halo.scale.setScalar(hs * (0.85 + 0.3 * Math.random()));
        break;
      }
      case 'grenade': {
        this.spin.rotation.x += dt * 13;
        this.spin.rotation.y += dt * 4;
        const left = lifetime - age;
        const rate = left < 1 ? 14 : 5;
        const on = Math.sin(age * rate * TAU + this.phase) > 0;
        this.accentMat.opacity = on ? 1 : 0.12;
        this.halo.scale.setScalar(hs * (on ? 1.15 : 0.7));
        break;
      }
      case 'flame': {
        const t = clamp01(age / Math.max(0.05, lifetime));
        grow = 0.7 + 1.1 * t;
        const flick = 0.9 + Math.random() * 0.2;
        this.glow!.scale.setScalar(flick);
        this.accent!.scale.set(0.7 * flick, 0.7 * flick, 1.1 * (0.8 + Math.random() * 0.5));
        const out = 1 - clamp01((t - 0.6) / 0.4);
        this.glowMat.opacity = this.glowOpacity * (this.hostile ? 1.25 : 1) * out;
        this.accentMat.opacity = 0.9 * out;
        this.haloMat.opacity = (this.hostile ? 1 : 0.85) * out;
        this.halo.scale.setScalar(hs * flick);
        break;
      }
      case 'glaive':
        this.animateGlaive(age, dt, hs, pulseAmp);
        break;
      case 'firebird':
        grow = this.animateFirebird(age, dt, hs);
        break;
    }
    this.root.scale.setScalar(this.size * grow * fade);
  }

  hide(): void {
    this.root.visible = false;
  }

  // ───────────── 朱雀火鸟（'firebird'）─────────────
  // 11-29 用户：「子弹不要用火球，而是改为飞出去的火鸟，火鸟进行建模，附加高亮的火光色特效」。
  // 模型是 Tripo 建的火鸟（public/assets/weapons/SM_Projectile_ZhuqueBird.glb，构建脚本 build_zhuque_firebird.py：鸟喙 +Z、背 +Y、翼展 ±1）。
  // 本模块不能 import 加载器（测试把它当单个模块加载），由 weapons/styled 读进来后 setFireBirdModel 交过来；交过来之前先显示卡通火球兜底。
  // 越飞越大：Projectiles.growFirebird 按飞行路程写 boost（1 → 4），这里乘进整体缩放。造型只在下面三个方法里。
  // 高亮火光：鸟身自发光（贴图色乘到 1 以上、不做色调映射，吃泛光）+ 翅膀在着色器里扇（按离中线的距离 |x| 弯折）+ 金色加法光晕；
  // 身后的飘带在 Projectiles 里（不再沿路落火舌，用户嫌杂）。

  /** 火鸟：Projectiles 按飞行路程写的放大倍数（其他造型不用） */
  boost = 1;
  private fbCore: THREE.Mesh | null = null;
  private fbMid: THREE.Mesh | null = null;
  private fbRim: THREE.Mesh | null = null;
  private bird: THREE.Mesh | null = null;
  private readonly flap = { value: 0 };

  private buildFirebird(): void {
    // 兜底的卡通火球：三层同心球（正面金黄芯、只画背面的橙色层和暗红层），模型交过来后藏起来
    const flat = (side: THREE.Side): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ color: 0xffffff, side, toneMapped: false, fog: false });
    this.fbCore = this.mesh(G.sphere(), flat(THREE.FrontSide));
    this.fbMid = this.mesh(G.sphere(), flat(THREE.BackSide));
    this.fbRim = this.mesh(G.sphere(), flat(THREE.BackSide));
    this.fbCore.scale.setScalar(0.4);
    this.fbMid.scale.setScalar(0.6);
    this.fbRim.scale.setScalar(0.7);
    this.haloScale = 2.2;
    this.boost = 1;
    this.attachBird();
  }

  /** 火鸟网格：共用模型几何体与贴图，每个外观一份扇翅材质（翅膀按 |x| 绕机身轴弯折，翅尖扇得最多） */
  private attachBird(): void {
    if (this.bird || !fireBird) return;
    const mat = new THREE.MeshBasicMaterial({ map: fireBird.map, color: 0xffffff, side: THREE.DoubleSide, toneMapped: false, fog: false });
    const flap = this.flap;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uFlap = flap;
      shader.vertexShader = shader.vertexShader
        .replace('void main() {', 'uniform float uFlap;\nvoid main() {')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float fbA = uFlap * (transformed.x >= 0.0 ? 1.0 : -1.0) * smoothstep(0.06, 0.8, abs(transformed.x));
          float fbC = cos(fbA), fbS = sin(fbA);
          transformed.xy = vec2(transformed.x * fbC - transformed.y * fbS, transformed.x * fbS + transformed.y * fbC);`);
    };
    mat.customProgramCacheKey = () => 'firebird-flap';
    this.bird = new THREE.Mesh(fireBird.geometry, mat);
    this.root.add(this.bird); // 不挂在 spin 下：鸟不自转，背一直朝上
    this.fbCore!.visible = this.fbMid!.visible = this.fbRim!.visible = false;
  }

  private animateFirebird(age: number, dt: number, hs: number): number {
    if (!this.bird) this.attachBird();
    _col.copy(this.glowMat.color); // setup 把投射物主色写进了 glowMat
    if (this.bird) {
      // 扇翅（11-29 用户：「扇翅动作再明显一点」）：每秒 3.5 下，下扇快（占一个周期的 38%）、上抬慢，
      // 翅尖从约 +52° 扇到约 −43°；下扇时身子被托起来
      const cyc = (age * FIREBIRD_FLAP.hz + this.phase / (Math.PI * 2)) % 1;
      const ease = (x: number): number => x * x * (3 - 2 * x);
      const up = cyc < FIREBIRD_FLAP.down ? 1 - ease(cyc / FIREBIRD_FLAP.down) : ease((cyc - FIREBIRD_FLAP.down) / (1 - FIREBIRD_FLAP.down));
      this.flap.value = FIREBIRD_FLAP.low + (FIREBIRD_FLAP.high - FIREBIRD_FLAP.low) * up;
      this.bird.position.y = FIREBIRD_FLAP.bob * (1 - up) - FIREBIRD_FLAP.bob * 0.4;
      // 高亮：贴图色往主色混一点再整体提亮到 1 以上（不做色调映射，泛光会把它烧亮；太亮会白成一团、看不清羽毛）
      (this.bird.material as THREE.MeshBasicMaterial).color.setRGB(1, 1, 1).lerp(_col, 0.2).multiplyScalar(1.25);
    } else {
      (this.fbMid!.material as THREE.MeshBasicMaterial).color.copy(_col);
      (this.fbCore!.material as THREE.MeshBasicMaterial).color.copy(_col).lerp(FIREBALL_HOT, 0.62);
      (this.fbRim!.material as THREE.MeshBasicMaterial).color.setRGB(_col.r * 0.42, _col.g * 0.12, _col.b * 0.06);
      this.spin.rotation.z += dt * 4;
    }
    // 暖橙火光晕：加法、跟着火鸟一起长大、轻轻跳；淡一点，只托出轮廓（原来金白偏亮，和泛光一起糊成白团）
    this.haloMat.color.setRGB(1, 0.42, 0.1);
    this.haloMat.opacity = 0.3;
    this.halo.scale.setScalar(hs * (0.9 + 0.12 * Math.sin(age * 37 + this.phase)));
    return this.boost;
  }

  // ───────────── 回雪环刃（'glaive'）─────────────
  // 以投射物半径为单位建模（viewSize 的缺省分支：size = 半径 × scale；外沿半径 = 1）。造型只在下面两个方法里；
  // 冷白拖尾在 Projectiles.spawn 的拖尾条件里，一路落下的刃风残影在 fx/guns/GlaiveFx（Projectiles.present 按路程调 glaiveWake）

  /** 回雪环刃的转轮（月牙们挂在它下面，绕环轴自转）；其他造型为 null */
  private wheel: THREE.Group | null = null;
  /** 兜底的两枚程序化月牙；月轮模型交过来后藏起来，换上模型（moon）和它的发光带（moonGlow） */
  private readonly crescents: THREE.Mesh[] = [];
  private moon: THREE.Mesh | null = null;
  private moonGlow: THREE.Mesh | null = null;

  /**
   * 旋转的月牙环：一大一小两枚月牙（偏心的环——一边厚、一边收成两个尖，缺口错开半圈，转起来一明一暗）+ 外沿一圈加法的刃光，
   * 底下垫一片很淡的整环（转得太快时看到的那一圈残影）。实心的月牙不透明、近白，亮天空底下也看得清。
   * 层次：root（+Z = 飞行方向）→ spin（固定倾角：环面朝掷出的人倾过来，不然从身后看只是一条线）→ wheel（自转）。
   */
  private buildGlaive(): void {
    this.coreWhiten = 0.78;
    // 月牙是单层面片，正反都要看得见（回程看到的是背面）
    this.coreMat.side = THREE.DoubleSide;
    const wheel = new THREE.Group();
    this.spin.add(wheel);
    this.wheel = wheel;
    this.crescents.push(this.mesh(glaiveCrescent(), this.coreMat, wheel));
    const inner = this.mesh(glaiveCrescent(), this.coreMat, wheel);
    inner.scale.setScalar(0.5);
    inner.rotation.y = Math.PI;
    this.crescents.push(inner);
    this.glow = this.mesh(glaiveEdge(), this.glowMat, wheel);
    this.glowOpacity = 0.7;
    this.accent = this.mesh(glaiveSweep(), this.accentMat);
    this.haloScale = 2.6;
    this.attachMoon();
  }

  /**
   * 月轮模型（2026-12-02：掷出去的就是月轮法器架上那一枚）：共用模型的几何体与贴图，每个外观一份材质。
   * 本体平涂贴图色（不受光、不做色调映射，亮天空底下也看得清），发光带用遮罩贴图再加法叠一层（颜色跟着弹体主色）。
   * 模型比程序化月牙厚（有上下两个面），竖着压到 MOON_FLAT 倍、转起来才像刃；刃光那圈细月牙和整环残影照旧
   */
  private attachMoon(): void {
    if (this.moon || !glaiveModel || !this.wheel) return;
    const mat = new THREE.MeshBasicMaterial({ map: glaiveModel.map, color: 0xffffff, side: THREE.DoubleSide, toneMapped: false, fog: false });
    this.moon = new THREE.Mesh(glaiveModel.geometry, mat);
    this.moon.scale.set(1, GLAIVE_MOON_FLAT, 1);
    this.wheel.add(this.moon);
    if (glaiveModel.glow) {
      const glow = additive(1);
      glow.map = glaiveModel.glow;
      this.moonGlow = new THREE.Mesh(glaiveModel.geometry, glow);
      this.moonGlow.scale.set(1.012, GLAIVE_MOON_FLAT * 1.04, 1.012);
      this.wheel.add(this.moonGlow);
    }
    for (const c of this.crescents) c.visible = false;
  }

  /**
   * 每帧：转轮自转，环面保持倾角、带一点晃；刚出手的一小段从小长到全尺寸（就在镜头前，别一出手就是一个大环）；
   * 刃光随转动闪，整环残影和光晕压得很淡（亮的是月牙本身）。hs = 光晕基准大小，pulseAmp = 呼吸幅度
   */
  private animateGlaive(age: number, dt: number, hs: number, pulseAmp: number): void {
    const wheel = this.wheel!;
    if (!this.moon) this.attachMoon();
    if (this.moon) {
      // 贴图色往弹体主色（setup 写进了 glowMat）混一点再提亮；发光带用主色
      _col.copy(this.glowMat.color);
      (this.moon.material as THREE.MeshBasicMaterial).color.setRGB(1, 1, 1).lerp(_col, 0.22).multiplyScalar(1.08);
      if (this.moonGlow) (this.moonGlow.material as THREE.MeshBasicMaterial).color.copy(_col).lerp(WHITE, 0.35).multiplyScalar(1.6);
    }
    // 和刃风残影同一个转向（fx/guns/GlaiveFx：粗头朝前 = 绕 −Y）
    wheel.rotation.y -= dt * GLAIVE_SPIN;
    this.spin.rotation.set(GLAIVE_BANK_X + 0.07 * Math.sin(age * 9 + this.phase), 0, GLAIVE_BANK_Z + 0.09 * Math.sin(age * 6.3 + this.phase * 1.7));
    this.spin.scale.setScalar(Math.min(1, 0.3 + age / GLAIVE_GROW_TIME * 0.7));
    const flick = 0.75 + 0.25 * Math.sin(age * 47 + this.phase);
    this.glowMat.opacity = this.glowOpacity * flick;
    this.accentMat.opacity = 0.16;
    this.haloMat.opacity = 0.4;
    this.halo.scale.setScalar(hs * (1 + pulseAmp * Math.sin(age * 16 + this.phase)));
  }
}

// ───────────────────────────── 回雪环刃的几何 ─────────────────────────────

/** 环面的固定倾角（弧度）：绕 X 往后仰（环面朝掷出的人）、绕 Z 侧倾一点。fx/guns/GlaiveFx.ts 的 BANK_X / BANK_Z 照抄这两个数 */
const GLAIVE_BANK_X = -0.95;
const GLAIVE_BANK_Z = 0.3;
/** 自转角速度（弧度 / 秒，约 4 圈 / 秒） */
const GLAIVE_SPIN = 26;
/** 出手后用这么久（秒）从三成大小长到全尺寸 */
const GLAIVE_GROW_TIME = 0.09;
/** 月轮模型沿环轴压扁到多少（模型的厚度是半径的 16%，飞起来要更像一片刃） */
const GLAIVE_MOON_FLAT = 0.7;

/**
 * 月牙（XZ 平面）：外沿是以原点为圆心、半径 outer 的圆，内沿是圆心偏到 (shift, 0)、半径 inner 的圆——
 * −X 一侧最厚（outer + shift − inner），往 +X 两边收成尖，+X 方向留一个缺口（要求 shift + inner > outer）。
 */
function crescent(outer: number, inner: number, shift: number, seg: number): THREE.BufferGeometry {
  /** 角度 a 方向上内沿到原点的距离 */
  const innerAt = (a: number): number => shift * Math.cos(a) + Math.sqrt(Math.max(0, inner * inner - shift * shift * Math.sin(a) * Math.sin(a)));
  // 两个尖的位置：内沿正好碰到外沿的角度（二分）
  let lo = 0, hi = Math.PI;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (innerAt(mid) > outer) lo = mid;
    else hi = mid;
  }
  const a0 = hi;
  const pos = new Float32Array((seg + 1) * 2 * 3);
  const idx: number[] = [];
  for (let i = 0; i <= seg; i++) {
    const a = a0 + (i / seg) * (TAU - 2 * a0);
    const r = i === 0 || i === seg ? outer : Math.min(outer, innerAt(a));
    const cs = Math.cos(a), sn = Math.sin(a);
    pos.set([cs * outer, 0, sn * outer, cs * r, 0, sn * r], i * 6);
    if (i < seg) {
      const o = i * 2;
      idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

/** 实心月牙：外沿半径 1，最厚处 0.5，缺口约 83° */
const glaiveCrescent = lazy(() => crescent(1, 0.8, 0.3, 40));
/** 外沿的刃光：贴着外沿的一道细月牙（最宽 0.12），比实心的大一圈 */
const glaiveEdge = lazy(() => crescent(1.1, 1.04, 0.07, 40));
/** 整环残影：不随转轮转的一片薄环（XZ 平面） */
const glaiveSweep = lazy(() => new THREE.RingGeometry(0.56, 1.03, 36).rotateX(-Math.PI / 2));

// ───────────────────────────── 拖尾 ─────────────────────────────

/** 拖尾最多保留的点数 */
const TRAIL_POINTS = 20;
/** 投射物消失后拖尾淡出的时长 */
const TRAIL_FADE = 0.35;

const trailIndex = lazy(() => {
  const idx: number[] = [];
  for (let k = 0; k < TRAIL_POINTS - 1; k++) {
    const a = k * 2, b = a + 1, c = a + 2, d = a + 3;
    idx.push(a, b, c, b, d, c);
  }
  return new THREE.Uint16BufferAttribute(idx, 1);
});

const trailMaterial = lazy(() => new THREE.MeshBasicMaterial({
  vertexColors: true,
  transparent: true,
  blending: THREE.AdditiveBlending,
  depthWrite: false,
  side: THREE.DoubleSide,
  toneMapped: false,
  fog: false,
}));

/**
 * 面向相机的带状拖尾（加法混合，尾部渐细渐暗）。点列按「最旧 → 最新」存放，
 * 最后一个点是跟随投射物的活动头部，距离上一个固定点超过 spacing 时固定下来。
 */
export class Trail {
  readonly mesh: THREE.Mesh;
  private readonly pts = new Float32Array(TRAIL_POINTS * 3);
  private count = 0;
  private readonly posAttr: THREE.BufferAttribute;
  private readonly colAttr: THREE.BufferAttribute;
  private readonly geo: THREE.BufferGeometry;
  private width = 0.1;
  private spacing = 0.25;
  private r = 1;
  private g = 1;
  private b = 1;
  private intensity = 1;
  private dyingTime = -1;
  private shrinkAcc = 0;

  constructor() {
    this.geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(new Float32Array(TRAIL_POINTS * 2 * 3), 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.BufferAttribute(new Float32Array(TRAIL_POINTS * 2 * 3), 3);
    this.colAttr.setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', this.posAttr);
    this.geo.setAttribute('color', this.colAttr);
    this.geo.setIndex(trailIndex());
    this.geo.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(this.geo, trailMaterial());
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  get dying(): boolean {
    return this.dyingTime >= 0;
  }

  reset(p: THREE.Vector3, color: number, width: number, spacing: number): void {
    const pts = this.pts;
    pts[0] = pts[3] = p.x;
    pts[1] = pts[4] = p.y;
    pts[2] = pts[5] = p.z;
    this.count = 2;
    _col.setHex(color);
    this.r = _col.r;
    this.g = _col.g;
    this.b = _col.b;
    this.width = width;
    this.spacing = Math.max(0.05, spacing);
    this.intensity = 1;
    this.dyingTime = -1;
    this.shrinkAcc = 0;
    this.geo.setDrawRange(0, 0);
    this.mesh.visible = true;
  }

  push(p: THREE.Vector3): void {
    const pts = this.pts;
    let i = (this.count - 1) * 3;
    pts[i] = p.x;
    pts[i + 1] = p.y;
    pts[i + 2] = p.z;
    const j = i - 3;
    const dx = pts[i] - pts[j], dy = pts[i + 1] - pts[j + 1], dz = pts[i + 2] - pts[j + 2];
    if (dx * dx + dy * dy + dz * dz < this.spacing * this.spacing) return;
    if (this.count >= TRAIL_POINTS) {
      pts.copyWithin(0, 3, this.count * 3);
      this.count--;
    }
    i = this.count * 3;
    pts[i] = p.x;
    pts[i + 1] = p.y;
    pts[i + 2] = p.z;
    this.count++;
  }

  startDying(): void {
    if (this.dyingTime < 0) this.dyingTime = 0;
  }

  /** 推进淡出；返回 false 表示已完全消失、可以回收 */
  tick(dt: number): boolean {
    if (this.dyingTime < 0) return true;
    this.dyingTime += dt;
    this.intensity = 1 - this.dyingTime / TRAIL_FADE;
    if (this.intensity <= 0) return false;
    // 尾部收缩
    this.shrinkAcc += dt;
    while (this.shrinkAcc > 0.02 && this.count > 2) {
      this.shrinkAcc -= 0.02;
      this.pts.copyWithin(0, 3, this.count * 3);
      this.count--;
    }
    return true;
  }

  /** 改带宽（越飞越大的火鸟：飘带跟着变宽） */
  setWidth(width: number): void {
    this.width = width;
  }

  /** 按相机位置重建带状顶点 */
  update(cam: THREE.Vector3): void {
    const n = this.count;
    if (n < 2) {
      this.geo.setDrawRange(0, 0);
      return;
    }
    const pts = this.pts;
    const pos = this.posAttr.array as Float32Array;
    const col = this.colAttr.array as Float32Array;
    const inv = 1 / (n - 1);
    for (let i = 0; i < n; i++) {
      const i0 = Math.max(0, i - 1) * 3;
      const i1 = Math.min(n - 1, i + 1) * 3;
      const tx = pts[i1] - pts[i0], ty = pts[i1 + 1] - pts[i0 + 1], tz = pts[i1 + 2] - pts[i0 + 2];
      const k = i * 3;
      const px = pts[k], py = pts[k + 1], pz = pts[k + 2];
      const vx = cam.x - px, vy = cam.y - py, vz = cam.z - pz;
      let sx = ty * vz - tz * vy;
      let sy = tz * vx - tx * vz;
      let sz = tx * vy - ty * vx;
      const u = i * inv;
      const w = this.width * (0.2 + 0.8 * u);
      const len = Math.sqrt(sx * sx + sy * sy + sz * sz);
      if (len < 1e-6) {
        sx = 0;
        sy = w;
        sz = 0;
      } else {
        const s = w / len;
        sx *= s;
        sy *= s;
        sz *= s;
      }
      const o = i * 6;
      pos[o] = px + sx;
      pos[o + 1] = py + sy;
      pos[o + 2] = pz + sz;
      pos[o + 3] = px - sx;
      pos[o + 4] = py - sy;
      pos[o + 5] = pz - sz;
      const a = u * u * this.intensity;
      col[o] = col[o + 3] = this.r * a;
      col[o + 1] = col[o + 4] = this.g * a;
      col[o + 2] = col[o + 5] = this.b * a;
    }
    this.posAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
    this.geo.setDrawRange(0, (n - 1) * 6);
  }

  hide(): void {
    this.mesh.visible = false;
    this.geo.setDrawRange(0, 0);
    this.dyingTime = -1;
  }
}
