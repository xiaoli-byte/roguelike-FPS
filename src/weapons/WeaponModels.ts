/**
 * 程序化低多边形枪模（Box / Cylinder 组合）。
 *
 * 约定：枪管沿 −Z，原点在右手握把顶部（持枪手位置），+Y 向上，单位约等于米（第一人称尺度）。
 * 每把枪 = 枪身配色 + 稀有度色发光条 + 元素色能量槽。几何体与材质做模块级缓存，
 * 调用者移除模型时**不要 dispose 几何体 / 材质**（它们是共享的）。
 */
import * as THREE from 'three';
import type { Element, Rarity } from '../core/types';
import { ELEMENT_COLORS, RARITY_COLORS } from '../core/types';
import { getWeaponDef } from './WeaponDefs';
import { AssetLibrary } from '../assets/AssetLibrary';
import { attachRigidParts } from '../assets/RigidParts';
import { buildDemonBlade, type DemonBladeModel } from './demonBlade/BladeModel';
import type { ViewmodelState } from './Viewmodel';
import { styledGunModel, styledPending } from './styled/StyledWeapons';

export interface GunModel {
  root: THREE.Group;
  /** 枪口（本地空挂点） */
  muzzle: THREE.Object3D;
  /** 换弹时移动的部件（弹匣 / 转轮 / 能量罐 / 弹箱） */
  mag: THREE.Object3D | null;
  /** 转轮（左轮 / 榴弹鼓），每发转动 1/steps 圈 */
  cylinder: THREE.Object3D | null;
  cylinderSteps: number;
  /** 机炮枪管组（绕 Z 旋转） */
  spinner: THREE.Object3D | null;
  /** 霰弹枪护木（泵动） */
  pump: THREE.Object3D | null;
  /** 焚城榴弹（骨龙重炮）的上 / 下颌：开火时绕各自铰点（分组原点，绕 X 轴）张开再合上；其他武器不设 */
  jaws?: { upper: THREE.Object3D; lower: THREE.Object3D } | null;
  /** 弩：弩箭（上弦完成后可见） */
  bolt: THREE.Object3D | null;
  /** 弩：弓弦两半（由 setCrossbowString 调整） */
  stringHalves: [THREE.Mesh, THREE.Mesh] | null;
  /** 弩：弓梢位置（x 为右梢，左梢取负）与弦所在高度 */
  stringTip: { x: number; y: number; z: number } | null;
  /** 元素能量槽网格（第一人称会替换为可脉动的独立材质） */
  energy: THREE.Mesh[];
  /** 左手握点与所在父节点（霰弹枪挂在护木上随泵动） */
  leftHand: THREE.Vector3 | null;
  leftParent: THREE.Object3D | null;
  /**
   * 换弹时左手抓弹匣的位置：相对 mag 节点的偏移（根节点坐标）。不给时按持握表的 load 点（它是给程序化枪模定的）；
   * 新画风的独立枪模（weapons/styled）结构不同，自己给，左手才会真的托着弹匣走（朱雀步枪的葫芦）
   */
  loadGrab?: THREE.Vector3;
  /** 美术枪模的实例材质（带自发光遮罩时）：自发光颜色 = 元素色（无元素时稀有度色）；userData.glowBase 是基准色，第一人称在其上做脉动 */
  artGlow: THREE.MeshStandardMaterial | null;
  /** 碎刃的静态整刀（掉落 / 商店展示；第一人称另由 demonBlade/BladeView 构建）；其他武器为 null */
  blade: DemonBladeModel | null;

  // ───── 网页原创枪（连珠雷铳 / 回雪环刃 / 爆竹钉铳 / 逐日机铳）的专属部件；其他武器不设 ─────
  /** 专属活动部件，按名字取（buildXxx 里登记：电弧件 / 架上的环刃 / 散热片…），anim 回调驱动 */
  parts?: Record<string, THREE.Object3D>;
  /**
   * 专属部件动画：第一人称每帧调一次（Viewmodel.animateParts 末尾；掉落 / 图鉴模型不调）。
   * s = 本帧的 ViewmodelState（heat / overdrive / bladeOut / sinceCatch / ammoFrac / sinceShot / reloading…），dt 秒，time = 游戏时间。
   * 只动本模型自己的节点和 ownedMats，不新建几何体 / 材质
   */
  anim?: (s: Readonly<ViewmodelState>, dt: number, time: number) => void;
  /** 本模型独享、随模型释放的材质（anim 里逐帧改色的发光件；模块级缓存的共享材质不要放进来） */
  ownedMats?: THREE.Material[];
}



/**
 * 美术资产接管枪身后仍保留程序化的部件（按节点名）：开镜视线要穿过的中空瞄具、按上弦状态显隐的弩箭、
 * 按上弦程度拉伸的弓弦、骨龙重炮藏在骨壳里的铁炮膛（maw，张嘴才露出来）。美术管线导出白模时把它们排除在外，运行时也不隐藏它们。
 */
export const PROCEDURAL_PARTS = ['sight', 'bolt', 'string_l', 'string_r', 'maw'];

interface Palette {
  body: number;
  dark: number;
  accent: number;
  grip: number;
}

const PALETTES: Record<string, Palette> = {
  revolver: { body: 0xa0603a, dark: 0x2a2522, accent: 0xd8a24a, grip: 0x6b3f22 },
  smg: { body: 0x3b3f46, dark: 0x1e2024, accent: 0xe6b422, grip: 0x26282c },
  rifle: { body: 0x56624e, dark: 0x23252a, accent: 0xb9bcc0, grip: 0x3a3f36 },
  burst: { body: 0x2f3b52, dark: 0x1b1f2a, accent: 0x9fb4d8, grip: 0x252c3b },
  shotgun: { body: 0x4b4f55, dark: 0x2a2c30, accent: 0x8a7a66, grip: 0x6a4428 },
  sniper: { body: 0x3e4a3a, dark: 0x1d211c, accent: 0xd9c89a, grip: 0x4c3a28 },
  launcher: { body: 0x7a2e20, dark: 0x2e2a28, accent: 0xe0a040, grip: 0x3a2a22 },
  crossbow: { body: 0x5a3e2a, dark: 0x2a2d31, accent: 0x8a96a0, grip: 0x3e2a1c },
  beam: { body: 0x2a3448, dark: 0x161b26, accent: 0xc07a3a, grip: 0x222838 },
  minigun: { body: 0x3a3d40, dark: 0x1f2124, accent: 0xd0a040, grip: 0x2a2c2f },
  swarm: { body: 0x4a5a3a, dark: 0x25292c, accent: 0xe8c040, grip: 0x2f3530 },
  flamer: { body: 0x8a2a1a, dark: 0x2a1a14, accent: 0xffb03a, grip: 0x3a2a20 },
  stormpod: { body: 0x2f4a3a, dark: 0x1a2620, accent: 0xb08a3a, grip: 0x3a3026 },
  magmashot: { body: 0x5a1e14, dark: 0x1e1410, accent: 0xff6a1f, grip: 0x6b4a2a },
  trinity: { body: 0x3a3a44, dark: 0x1c1c22, accent: 0xe8d6a0, grip: 0x2a4a3a },
  railgun: { body: 0x3a3f4a, dark: 0x1b1d24, accent: 0xc9a8ff, grip: 0x24242a },
  lantern: { body: 0x2f3a2a, dark: 0x161b14, accent: 0xc8b070, grip: 0x3b2c1e },
  demon_blade: { body: 0xd4d9ed, dark: 0x111a25, accent: 0x69d5ff, grip: 0x263744 },
  // 网页原创：靛钢银轨 / 木架冷钢 / 朱漆描金 / 暗铜鎏金
  arcchain: { body: 0x2c3a52, dark: 0x151a26, accent: 0xb9c6d8, grip: 0x23293a },
  glaive: { body: 0x5b4632, dark: 0x24262b, accent: 0xc9d2de, grip: 0x3d2c1e },
  firecracker: { body: 0x8a2a22, dark: 0x2a1a16, accent: 0xe0b040, grip: 0x4a3424 },
  sunchaser: { body: 0x7a5230, dark: 0x241d19, accent: 0xe0a83a, grip: 0x3a2a1f },
};

/** 三才转轮弹膛的元素顺序（与 WeaponDefs 中 trinity.cycle 一致） */
const TRINITY_CYCLE: readonly Element[] = ['fire', 'shock', 'corrode'];

// ───────────────────────────── 缓存 ─────────────────────────────

const geoCache = new Map<string, THREE.BufferGeometry>();
const matCache = new Map<string, THREE.Material>();

const q = (n: number): number => Math.round(n * 10000);

/** 共享立方体几何（按尺寸缓存） */
export function boxGeo(w: number, h: number, d: number): THREE.BufferGeometry {
  const key = `b${q(w)}_${q(h)}_${q(d)}`;
  let g = geoCache.get(key);
  if (!g) {
    g = new THREE.BoxGeometry(w, h, d);
    geoCache.set(key, g);
  }
  return g;
}

/** 圆柱：rA 为 +axis 端半径，rB 为 −axis 端半径 */
function cylGeo(rA: number, rB: number, len: number, seg: number, axis: 'x' | 'y' | 'z', open = false): THREE.BufferGeometry {
  const key = `c${q(rA)}_${q(rB)}_${q(len)}_${seg}_${axis}${open ? 'o' : ''}`;
  let g = geoCache.get(key);
  if (!g) {
    g = new THREE.CylinderGeometry(rA, rB, len, seg, 1, open);
    if (axis === 'z') g.rotateX(Math.PI / 2);
    else if (axis === 'x') g.rotateZ(-Math.PI / 2);
    geoCache.set(key, g);
  }
  return g;
}

/** 圆环（默认在 XY 平面、绕 Z 轴；arc 为弧长弧度） */
function torusGeo(r: number, tube: number, radial: number, tubular: number, arc = Math.PI * 2): THREE.BufferGeometry {
  const key = `r${q(r)}_${q(tube)}_${radial}_${tubular}_${q(arc)}`;
  let g = geoCache.get(key);
  if (!g) {
    g = new THREE.TorusGeometry(r, tube, radial, tubular, arc);
    geoCache.set(key, g);
  }
  return g;
}

/** 低多边形球（二十面体细分 1 次） */
function ballGeo(r: number): THREE.BufferGeometry {
  const key = `i${q(r)}`;
  let g = geoCache.get(key);
  if (!g) {
    g = new THREE.IcosahedronGeometry(r, 1);
    geoCache.set(key, g);
  }
  return g;
}

/** 低多边形实体材质（平直着色） */
export function solidMat(color: number, metalness = 0.35, roughness = 0.55): THREE.MeshStandardMaterial {
  const key = `s${color}_${metalness}_${roughness}`;
  let m = matCache.get(key) as THREE.MeshStandardMaterial | undefined;
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, metalness, roughness, flatShading: true });
    matCache.set(key, m);
  }
  return m;
}

/** 自发光材质（不受光照、不做色调映射，保证颜色鲜明） */
export function glowMat(color: number, doubleSide = false): THREE.MeshBasicMaterial {
  const key = `g${color}${doubleSide ? 'd' : ''}`;
  let m = matCache.get(key) as THREE.MeshBasicMaterial | undefined;
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color, toneMapped: false, side: doubleSide ? THREE.DoubleSide : THREE.FrontSide });
    matCache.set(key, m);
  }
  return m;
}

/** 双面实体材质（开口镜筒：开镜时能从内部看穿） */
function tubeMat(color: number): THREE.MeshStandardMaterial {
  const key = `t${color}`;
  let m = matCache.get(key) as THREE.MeshStandardMaterial | undefined;
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, metalness: 0.6, roughness: 0.45, flatShading: true, side: THREE.DoubleSide });
    matCache.set(key, m);
  }
  return m;
}

/**
 * 固定颜色的发光标记（三才弹膛帽、赤蛟管口环等）。与 glowMat 分开缓存：glowMat 按颜色共享，
 * 若颜色恰好等于武器元素色会与 Builder.energyMat 是同一实例，从而被当成能量槽替换 / 脉动 / 改色。
 */
function markMat(color: number): THREE.MeshBasicMaterial {
  const key = `k${color}`;
  let m = matCache.get(key) as THREE.MeshBasicMaterial | undefined;
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color, toneMapped: false });
    matCache.set(key, m);
  }
  return m;
}

/** 半透明加法发光材质（灯纱等；不投射阴影） */
function veilMat(color: number, opacity: number): THREE.MeshBasicMaterial {
  const key = `v${color}_${opacity}`;
  let m = matCache.get(key) as THREE.MeshBasicMaterial | undefined;
  if (!m) {
    m = new THREE.MeshBasicMaterial({
      color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
    });
    matCache.set(key, m);
  }
  return m;
}

/** 红点 / 瞄准镜分划的准心点颜色 */
const RETICLE_COLOR = 0xff3a3a;

export function elementColor(e: Element): number {
  return ELEMENT_COLORS[e];
}

let flashTex: THREE.CanvasTexture | null = null;
let glowTex: THREE.CanvasTexture | null = null;

/** 枪口火焰贴图（白色星芒，材质颜色着色） */
export function getFlashTexture(): THREE.Texture {
  if (flashTex) return flashTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.22, 'rgba(255,255,255,0.85)');
  grd.addColorStop(0.55, 'rgba(255,255,255,0.28)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  g.globalCompositeOperation = 'lighter';
  g.fillStyle = 'rgba(255,255,255,0.55)';
  for (let i = 0; i < 6; i++) {
    g.save();
    g.translate(32, 32);
    g.rotate((i * Math.PI) / 3 + 0.25);
    g.beginPath();
    g.moveTo(0, -3.2);
    g.lineTo(31, 0);
    g.lineTo(0, 3.2);
    g.closePath();
    g.fill();
    g.restore();
  }
  flashTex = new THREE.CanvasTexture(c);
  flashTex.colorSpace = THREE.SRGBColorSpace;
  return flashTex;
}

/** 柔和圆形光晕贴图 */
export function getGlowTexture(): THREE.Texture {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,0.9)');
  grd.addColorStop(0.35, 'rgba(255,255,255,0.35)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

const haloMats = new Map<number, THREE.SpriteMaterial>();

function haloMat(rarity: Rarity): THREE.SpriteMaterial {
  let m = haloMats.get(rarity);
  if (!m) {
    m = new THREE.SpriteMaterial({
      map: getGlowTexture(),
      color: RARITY_COLORS[rarity],
      transparent: true,
      opacity: 0.22 + rarity * 0.09,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    haloMats.set(rarity, m);
  }
  return m;
}

// ───────────────────────────── 建模工具 ─────────────────────────────

class Builder {
  readonly root = new THREE.Group();
  readonly energy: THREE.Mesh[] = [];
  readonly body: THREE.Material;
  readonly dark: THREE.Material;
  readonly accent: THREE.Material;
  readonly grip: THREE.Material;
  readonly rarity: THREE.Material;
  readonly energyMat: THREE.Material;
  readonly rarityLevel: Rarity;
  readonly element: Element;

  constructor(pal: Palette, rarity: Rarity, element: Element) {
    this.rarityLevel = rarity;
    this.element = element;
    this.body = solidMat(pal.body, 0.4, 0.5);
    this.dark = solidMat(pal.dark, 0.6, 0.45);
    this.accent = solidMat(pal.accent, 0.55, 0.4);
    this.grip = solidMat(pal.grip, 0.05, 0.85);
    this.rarity = glowMat(RARITY_COLORS[rarity]);
    this.energyMat = glowMat(ELEMENT_COLORS[element]);
  }

  box(parent: THREE.Object3D, mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Mesh {
    const m = new THREE.Mesh(boxGeo(w, h, d), mat);
    m.position.set(x, y, z);
    if (rx !== 0 || ry !== 0 || rz !== 0) m.rotation.set(rx, ry, rz);
    parent.add(m);
    if (mat === this.energyMat) this.energy.push(m);
    return m;
  }

  /** 沿 axis 的圆柱；rEnd 为 −axis 端半径（缺省 = r） */
  cyl(parent: THREE.Object3D, mat: THREE.Material, r: number, len: number, x: number, y: number, z: number, axis: 'x' | 'y' | 'z' = 'z', seg = 8, rEnd = r): THREE.Mesh {
    const m = new THREE.Mesh(cylGeo(r, rEnd, len, seg, axis), mat);
    m.position.set(x, y, z);
    parent.add(m);
    if (mat === this.energyMat) this.energy.push(m);
    return m;
  }

  /** 开口镜筒（沿 Z，双面），开镜时视线从中间穿过 */
  tube(parent: THREE.Object3D, color: number, r: number, len: number, x: number, y: number, z: number, seg = 10, rEnd = r): THREE.Mesh {
    const m = new THREE.Mesh(cylGeo(r, rEnd, len, seg, 'z', true), tubeMat(color));
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }

  /** 发光环（开口短筒，双面） */
  ring(parent: THREE.Object3D, color: number, r: number, len: number, x: number, y: number, z: number, seg = 10): THREE.Mesh {
    const m = new THREE.Mesh(cylGeo(r, r, len, seg, 'z', true), glowMat(color, true));
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }

  /**
   * 红点瞄具：中空方框 + 准心点（中心在 (0, cy, cz)，开镜时准心点落在屏幕中央）。
   */
  redDot(parent: THREE.Object3D, cy: number, cz: number, frameColor: THREE.Material, baseY: number): void {
    const s = 0.032, t = 0.004, d = 0.05;
    this.box(parent, frameColor, s, t, d, 0, cy + s / 2 - t / 2, cz);
    this.box(parent, frameColor, s, t, d, 0, cy - s / 2 + t / 2, cz);
    this.box(parent, frameColor, t, s, d, s / 2 - t / 2, cy, cz);
    this.box(parent, frameColor, t, s, d, -s / 2 + t / 2, cy, cz);
    const mh = Math.max(0.002, cy - s / 2 - baseY);
    this.box(parent, this.dark, 0.02, mh, 0.04, 0, baseY + mh / 2, cz);
    this.box(parent, glowMat(RETICLE_COLOR), 0.0035, 0.0035, 0.002, 0, cy, cz - d / 2 + 0.002);
  }

  /** 双柱照门（中间留缺口，不挡视线） */
  rearNotch(parent: THREE.Object3D, y: number, z: number, h = 0.02, gap = 0.012): void {
    this.box(parent, this.dark, 0.005, h, 0.012, gap / 2 + 0.0025, y, z);
    this.box(parent, this.dark, 0.005, h, 0.012, -gap / 2 - 0.0025, y, z);
  }

  group(parent: THREE.Object3D, x: number, y: number, z: number): THREE.Group {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    parent.add(g);
    return g;
  }

  /** 手枪式握把（顶部约在原点） */
  pistolGrip(parent: THREE.Object3D, mat: THREE.Material, y = -0.055, z = 0.035, h = 0.11, tilt = -0.3): void {
    this.box(parent, mat, 0.04, h, 0.052, 0, y, z, tilt);
  }

  /** 扳机与护圈 */
  trigger(parent: THREE.Object3D, z = -0.02): void {
    this.box(parent, this.dark, 0.008, 0.008, 0.05, 0, -0.03, z - 0.005);
    this.box(parent, this.dark, 0.008, 0.03, 0.008, 0, -0.016, z - 0.03);
    this.box(parent, this.accent, 0.006, 0.02, 0.006, 0, -0.012, z + 0.004, 0.3);
  }
}

function blankModel(b: Builder): GunModel {
  const muzzle = new THREE.Object3D();
  b.root.add(muzzle);
  return {
    root: b.root, muzzle, mag: null, cylinder: null, cylinderSteps: 6, spinner: null, pump: null,
    bolt: null, stringHalves: null, stringTip: null, energy: b.energy, leftHand: null, leftParent: null, artGlow: null, blade: null,
  };
}

// ───────────────────────────── 各武器 ─────────────────────────────

function buildRevolver(b: Builder, m: GunModel): void {
  const r = b.root;
  b.pistolGrip(r, b.grip, -0.058, 0.032, 0.115, -0.32);
  b.box(r, b.dark, 0.044, 0.018, 0.06, 0, -0.116, 0.052, -0.32);
  b.box(r, b.body, 0.04, 0.05, 0.13, 0, 0.03, -0.025);
  b.box(r, b.body, 0.034, 0.03, 0.05, 0, 0.012, 0.045);
  b.trigger(r, -0.03);
  const cyl = b.group(r, 0, 0.038, -0.05);
  b.cyl(cyl, b.dark, 0.031, 0.062, 0, 0, 0, 'z', 8);
  b.cyl(cyl, b.accent, 0.011, 0.066, 0, 0, 0, 'z', 6);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    b.cyl(cyl, b.body, 0.006, 0.064, Math.cos(a) * 0.02, Math.sin(a) * 0.02, 0, 'z', 5);
  }
  m.cylinder = cyl;
  m.cylinderSteps = 8;
  m.mag = cyl;
  b.cyl(r, b.body, 0.014, 0.17, 0, 0.056, -0.165, 'z', 8);
  b.box(r, b.body, 0.014, 0.018, 0.17, 0, 0.068, -0.165);
  b.box(r, b.accent, 0.006, 0.014, 0.012, 0, 0.083, -0.24);
  b.box(r, b.dark, 0.018, 0.012, 0.012, 0, 0.076, 0.03);
  b.box(r, b.dark, 0.012, 0.03, 0.02, 0, 0.066, 0.058, 0.4);
  b.box(r, b.rarity, 0.004, 0.008, 0.11, 0.021, 0.03, -0.03);
  b.box(r, b.rarity, 0.004, 0.008, 0.11, -0.021, 0.03, -0.03);
  b.box(r, b.energyMat, 0.005, 0.05, 0.022, 0.023, -0.055, 0.03, -0.32);
  b.box(r, b.energyMat, 0.005, 0.05, 0.022, -0.023, -0.055, 0.03, -0.32);
  m.muzzle.position.set(0, 0.056, -0.255);
}

function buildSmg(b: Builder, m: GunModel): void {
  const r = b.root;
  b.box(r, b.body, 0.052, 0.068, 0.27, 0, 0.038, -0.07);
  b.box(r, b.accent, 0.03, 0.012, 0.21, 0, 0.078, -0.07);
  b.box(r, b.dark, 0.022, 0.006, 0.03, 0, 0.087, 0.03);
  b.rearNotch(r, 0.097, 0.03, 0.016, 0.012);
  b.box(r, b.dark, 0.006, 0.02, 0.012, 0, 0.09, -0.19);
  b.cyl(r, b.dark, 0.022, 0.1, 0, 0.042, -0.25, 'z', 8);
  for (let i = 0; i < 3; i++) b.box(r, b.accent, 0.047, 0.006, 0.012, 0, 0.042, -0.22 - i * 0.03);
  b.cyl(r, b.dark, 0.011, 0.05, 0, 0.042, -0.325, 'z', 6);
  b.pistolGrip(r, b.grip);
  b.trigger(r);
  const mag = b.group(r, 0, 0.004, -0.11);
  b.box(mag, b.dark, 0.034, 0.15, 0.042, 0, -0.07, 0.006, 0.12);
  b.box(mag, b.accent, 0.036, 0.012, 0.044, 0, -0.035, 0.004, 0.12);
  b.box(mag, b.accent, 0.036, 0.012, 0.044, 0, -0.09, 0.011, 0.12);
  m.mag = mag;
  b.box(r, b.dark, 0.012, 0.012, 0.15, 0.018, 0.03, 0.14);
  b.box(r, b.dark, 0.012, 0.012, 0.15, -0.018, 0.03, 0.14);
  b.box(r, b.grip, 0.05, 0.06, 0.02, 0, 0.015, 0.215);
  b.box(r, b.rarity, 0.004, 0.008, 0.2, 0.028, 0.048, -0.07);
  b.box(r, b.rarity, 0.004, 0.008, 0.2, -0.028, 0.048, -0.07);
  b.box(r, b.energyMat, 0.006, 0.026, 0.06, 0.029, 0.02, -0.16);
  b.box(r, b.energyMat, 0.006, 0.026, 0.06, -0.029, 0.02, -0.16);
  m.muzzle.position.set(0, 0.042, -0.355);
  m.leftHand = new THREE.Vector3(0, 0.02, -0.235);
}

function buildRifle(b: Builder, m: GunModel): void {
  const r = b.root;
  b.box(r, b.body, 0.058, 0.08, 0.34, 0, 0.04, -0.07);
  b.box(r, b.dark, 0.05, 0.062, 0.24, 0, 0.037, -0.36);
  for (let i = 0; i < 4; i++) b.box(r, b.body, 0.054, 0.008, 0.02, 0, 0.07, -0.28 - i * 0.055);
  b.cyl(r, b.dark, 0.011, 0.12, 0, 0.042, -0.54, 'z', 6);
  b.box(r, b.dark, 0.028, 0.028, 0.05, 0, 0.042, -0.615);
  b.box(r, b.accent, 0.03, 0.006, 0.03, 0, 0.042, -0.615);
  // 红点瞄具（中空，开镜时准心点在屏幕中央）；分组在原点，只用来按名字保留程序化（见 PROCEDURAL_PARTS）
  const sight = b.group(r, 0, 0, 0);
  sight.name = 'sight';
  b.redDot(sight, 0.1, -0.03, b.dark, 0.08);
  b.box(r, b.rarity, 0.004, 0.004, 0.05, 0.0165, 0.114, -0.03);
  b.box(r, b.dark, 0.008, 0.026, 0.01, 0, 0.081, -0.46);
  const mag = b.group(r, 0, 0.0, -0.13);
  b.box(mag, b.dark, 0.034, 0.09, 0.058, 0, -0.045, 0, 0.12);
  b.box(mag, b.dark, 0.034, 0.08, 0.054, 0, -0.118, 0.018, 0.38);
  m.mag = mag;
  b.pistolGrip(r, b.grip, -0.055, 0.045);
  b.trigger(r, 0.0);
  b.box(r, b.body, 0.046, 0.06, 0.2, 0, 0.03, 0.2);
  b.box(r, b.grip, 0.05, 0.1, 0.035, 0, 0.012, 0.31);
  b.box(r, b.dark, 0.052, 0.104, 0.01, 0, 0.012, 0.332);
  b.box(r, b.rarity, 0.004, 0.01, 0.28, 0.03, 0.05, -0.07);
  b.box(r, b.rarity, 0.004, 0.01, 0.28, -0.03, 0.05, -0.07);
  b.box(r, b.energyMat, 0.006, 0.03, 0.12, 0.026, 0.035, -0.36);
  b.box(r, b.energyMat, 0.006, 0.03, 0.12, -0.026, 0.035, -0.36);
  m.muzzle.position.set(0, 0.042, -0.645);
  m.leftHand = new THREE.Vector3(0, 0.006, -0.36);
}

function buildBurst(b: Builder, m: GunModel): void {
  const r = b.root;
  b.box(r, b.body, 0.066, 0.1, 0.46, 0, 0.045, -0.08);
  b.box(r, b.dark, 0.07, 0.03, 0.2, 0, 0.1, -0.1);
  // 筒式瞄具（中空，开镜视线从中间穿过）；分组在原点，只用来按名字保留程序化（见 PROCEDURAL_PARTS）
  const sight = b.group(r, 0, 0, 0);
  sight.name = 'sight';
  b.tube(sight, PALETTES.burst.dark, 0.02, 0.14, 0, 0.132, -0.06, 8);
  b.tube(sight, PALETTES.burst.dark, 0.024, 0.02, 0, 0.132, -0.13, 8);
  b.ring(sight, RARITY_COLORS[b.rarityLevel], 0.0215, 0.006, 0, 0.132, -0.141, 8);
  b.box(sight, b.dark, 0.012, 0.018, 0.03, 0, 0.113, -0.06);
  b.box(sight, glowMat(RETICLE_COLOR), 0.003, 0.003, 0.002, 0, 0.132, -0.128);
  for (let i = 0; i < 3; i++) b.cyl(r, b.accent, 0.009, 0.13, 0, 0.018 + i * 0.027, -0.37, 'z', 6);
  b.box(r, b.dark, 0.03, 0.09, 0.02, 0, 0.045, -0.425);
  b.pistolGrip(r, b.grip);
  b.trigger(r, -0.01);
  const mag = b.group(r, 0, -0.005, 0.1);
  b.box(mag, b.dark, 0.036, 0.1, 0.06, 0, -0.05, 0, -0.08);
  m.mag = mag;
  b.box(r, b.grip, 0.06, 0.11, 0.03, 0, 0.04, 0.165);
  for (let i = 0; i < 3; i++) {
    b.box(r, b.rarity, 0.004, 0.012, 0.03, 0.034, 0.05, -0.12 - i * 0.05);
    b.box(r, b.rarity, 0.004, 0.012, 0.03, -0.034, 0.05, -0.12 - i * 0.05);
  }
  b.box(r, b.energyMat, 0.03, 0.02, 0.06, 0, 0.107, 0.08);
  m.muzzle.position.set(0, 0.045, -0.44);
  m.leftHand = new THREE.Vector3(0, -0.005, -0.24);
}

function buildShotgun(b: Builder, m: GunModel): void {
  const r = b.root;
  b.box(r, b.body, 0.06, 0.08, 0.2, 0, 0.04, -0.03);
  // 碎岩镶嵌
  b.box(r, b.accent, 0.02, 0.035, 0.05, 0.032, 0.05, -0.04, 0.3, 0.2, 0.4);
  b.box(r, b.accent, 0.02, 0.03, 0.04, -0.032, 0.045, -0.08, -0.2, 0.3, 0.5);
  b.cyl(r, b.dark, 0.02, 0.42, 0, 0.062, -0.34, 'z', 8);
  b.cyl(r, b.dark, 0.015, 0.34, 0, 0.022, -0.3, 'z', 8);
  b.cyl(r, b.accent, 0.025, 0.024, 0, 0.062, -0.54, 'z', 7);
  const pump = b.group(r, 0, 0.022, -0.3);
  b.box(pump, b.grip, 0.054, 0.048, 0.13, 0, 0, 0);
  for (let i = 0; i < 3; i++) b.box(pump, b.dark, 0.058, 0.008, 0.012, 0, -0.012, -0.04 + i * 0.04);
  m.pump = pump;
  b.pistolGrip(r, b.grip, -0.05, 0.06, 0.1, -0.45);
  b.trigger(r, 0.0);
  b.box(r, b.grip, 0.05, 0.075, 0.24, 0, 0.018, 0.19, 0.1);
  b.box(r, b.dark, 0.052, 0.1, 0.02, 0, 0.0, 0.31, 0.1);
  b.box(r, b.rarity, 0.006, 0.006, 0.36, 0, 0.085, -0.34);
  b.box(r, b.dark, 0.012, 0.016, 0.012, 0, 0.088, -0.53);
  for (let i = 0; i < 3; i++) b.box(r, b.energyMat, 0.012, 0.028, 0.013, 0.034, 0.03, 0.02 - i * 0.022);
  m.muzzle.position.set(0, 0.062, -0.56);
  m.leftHand = new THREE.Vector3(0, -0.024, 0);
  m.leftParent = pump;
}

function buildSniper(b: Builder, m: GunModel): void {
  const r = b.root;
  b.box(r, b.body, 0.056, 0.072, 0.3, 0, 0.038, -0.05);
  b.box(r, b.body, 0.05, 0.056, 0.22, 0, 0.032, -0.3);
  b.cyl(r, b.dark, 0.012, 0.36, 0, 0.045, -0.56, 'z', 8);
  b.box(r, b.dark, 0.034, 0.03, 0.07, 0, 0.045, -0.76);
  b.box(r, b.accent, 0.036, 0.008, 0.05, 0, 0.045, -0.76);
  // 瞄准镜
  b.box(r, b.dark, 0.02, 0.03, 0.02, 0, 0.088, 0.02);
  b.box(r, b.dark, 0.02, 0.03, 0.02, 0, 0.088, -0.12);
  b.tube(r, PALETTES.sniper.dark, 0.024, 0.26, 0, 0.12, -0.05, 10);
  b.tube(r, PALETTES.sniper.dark, 0.032, 0.05, 0, 0.12, -0.2, 10, 0.026);
  b.tube(r, PALETTES.sniper.dark, 0.028, 0.04, 0, 0.12, 0.09, 10);
  b.ring(r, RARITY_COLORS[b.rarityLevel], 0.0325, 0.006, 0, 0.12, -0.226, 10);
  b.box(r, glowMat(RETICLE_COLOR), 0.0025, 0.0025, 0.002, 0, 0.12, -0.17);
  b.cyl(r, b.accent, 0.012, 0.03, 0.03, 0.12, -0.05, 'x', 8);
  b.cyl(r, b.accent, 0.012, 0.03, 0, 0.15, -0.05, 'y', 8);
  // 枪栓
  b.cyl(r, b.accent, 0.007, 0.05, 0.045, 0.05, 0.06, 'x', 6);
  b.box(r, b.accent, 0.018, 0.018, 0.018, 0.072, 0.05, 0.06);
  const mag = b.group(r, 0, 0.002, -0.1);
  b.box(mag, b.dark, 0.04, 0.07, 0.08, 0, -0.035, 0);
  m.mag = mag;
  b.pistolGrip(r, b.grip, -0.055, 0.05, 0.11, -0.35);
  b.trigger(r, 0.0);
  b.box(r, b.grip, 0.05, 0.08, 0.26, 0, 0.02, 0.23);
  b.box(r, b.grip, 0.046, 0.03, 0.12, 0, 0.07, 0.22);
  b.box(r, b.dark, 0.052, 0.11, 0.02, 0, 0.01, 0.37);
  b.box(r, b.rarity, 0.004, 0.01, 0.2, 0.026, 0.03, 0.22);
  b.box(r, b.rarity, 0.004, 0.01, 0.2, -0.026, 0.03, 0.22);
  b.box(r, b.energyMat, 0.006, 0.024, 0.1, 0.029, 0.04, -0.07);
  b.box(r, b.energyMat, 0.006, 0.024, 0.1, -0.029, 0.04, -0.07);
  m.muzzle.position.set(0, 0.045, -0.8);
  m.leftHand = new THREE.Vector3(0, 0.004, -0.3);
}

/**
 * 焚城榴弹 = 骨龙重炮（2026-11-27 照用户概念图「骨龙重炮_炮口双状态_握把修正版」重做，美术走 Tripo）：
 * 骨质龙颅包着铁炮管——下部铁机匣、尾部铁箍 + 骨质尾钮、顶部铁框提把（红绳缠杆）、右侧横握把（红绳缠杆、尾端六角帽）、
 * 颅顶向后掠的骨板夹暗红甲片、两侧一线齿列、头顶铁座上一支暗红弯角；炮口是一圈分节、鼓肚、前沿外翻的骨质口冠。
 * 口冠连同前段吻部分成上颌 / 下颌两件（jaws），开火时绕各自铰点张开、露出里面的铁炮膛，再合上（Viewmodel.animateParts）。
 * 造型照《枪火重生》的武器：多面体的弧面、收窄 / 后掠的尖片，不用方盒（它同时是美术管线的白模，概念图要贴着它的剪影画）。
 *
 * 右手握右侧横握把（模型原点 = 握把中心），所以整把炮挂在 frame 分组下、用「炮身坐标」摆：炮膛轴线在 x = y = 0，
 * 炮口朝 −Z；frame 的位置 = −握把中心。左手托在机匣前段下面。
 * 美术管线按「离哪个白模部件的包围盒最近」把网格切给各关节，所以颌上的件都是贴身的小件（口冠分八节），不跨到炮膛里去。
 */
function buildLauncher(b: Builder, m: GunModel): void {
  const bone = solidMat(0xd9ceb2, 0.02, 0.78);
  const blood = solidMat(0x5e1d1f, 0.08, 0.62);
  const iron = solidMat(0x35363c, 0.6, 0.5);
  const wrap = solidMat(0x7c2c25, 0.05, 0.85);
  const hole = solidMat(0x0a0a0b, 0, 1);
  const GRIP = [0.13, -0.05, 0.03] as const; // 右侧横握把中心（炮身坐标）
  const f = b.group(b.root, -GRIP[0], -GRIP[1], -GRIP[2]);
  /** 任意几何体的一件（缩放 / 旋转后挂到 parent 下） */
  const put = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number,
    sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.scale.set(sx, sy, sz);
    mesh.rotation.set(rx, ry, rz);
    parent.add(mesh);
    return mesh;
  };
  /** 压扁的四棱锥尖片（骨板 / 甲片 / 骨刺）：尖朝 +Z（后），底宽 w、厚 t、长 len */
  const shard = (parent: THREE.Object3D, mat: THREE.Material, w: number, t: number, len: number, x: number, y: number, z: number,
    rx = 0, ry = 0, rz = 0): THREE.Mesh => put(parent, cylGeo(0, 0.5, 1, 4, 'z'), mat, x, y, z, w, t, len, rx, ry, rz);

  // ── 机匣：八棱的铁底座 + 底龙骨、两侧铆钉；尾部铁箍 + 骨质尾钮 + 六角螺母 ──
  put(f, cylGeo(0.09, 0.09, 0.42, 8, 'z'), iron, 0, -0.09, 0.105, 1, 0.42, 1);
  put(f, cylGeo(0.06, 0.05, 0.36, 8, 'z'), iron, 0, -0.128, 0.09, 1, 0.35, 1);
  for (const sx of [1, -1]) for (const z of [0.24, 0.12, 0, -0.08]) b.cyl(f, iron, 0.009, 0.012, sx * 0.09, -0.088, z, 'x', 6);
  b.cyl(f, iron, 0.098, 0.05, 0, 0.005, 0.3, 'z', 8);
  b.cyl(f, bone, 0.036, 0.065, 0, 0.005, 0.355, 'z', 7, 0.075);
  b.cyl(f, iron, 0.022, 0.025, 0, 0.005, 0.4, 'z', 6);

  // ── 龙颅（不动的后段）：多面的长椭球，一圈黑口缝，上下两排尖齿 ──
  put(f, ballGeo(1), bone, 0, 0.045, 0.075, 0.105, 0.092, 0.188);
  put(f, ballGeo(1), hole, 0, 0.002, 0.08, 0.104, 0.012, 0.17);
  for (const sx of [1, -1]) {
    for (let i = 0; i < 6; i++) {
      const z = 0.19 - i * 0.05, k = Math.cos(((z - 0.08) / 0.19) * 1.2); // 齿按椭球的腰收进去
      b.cyl(f, bone, 0.012, 0.03, sx * 0.1 * k, -0.003, z, 'y', 4, 0);
      b.cyl(f, bone, 0, 0.026, sx * 0.098 * k, 0.003, z - 0.025, 'y', 4, 0.011);
    }
    // 颅侧后掠的骨刺、暗红甲片；吻根两侧的暗红颊甲 + 铁卡
    for (const [z, y] of [[0.16, 0.075], [0.06, 0.085], [-0.03, 0.08]]) shard(f, bone, 0.05, 0.02, 0.11, sx * 0.095, y, z, -0.15, sx * 0.35, sx * 0.5);
    shard(f, blood, 0.06, 0.02, 0.1, sx * 0.088, 0.1, 0.11, -0.2, sx * 0.2, sx * 0.7);
    shard(f, blood, 0.05, 0.03, 0.09, sx * 0.09, 0.04, -0.07, 0, sx * 0.25, 0);
    b.cyl(f, iron, 0.016, 0.03, sx * 0.1, 0.07, -0.08, 'x', 6);
  }
  // 颅顶三层向后掠的大骨板，板间露出暗红甲片
  for (const [z, y] of [[0.17, 0.125], [0.06, 0.14], [-0.04, 0.148]]) shard(f, bone, 0.13, 0.04, 0.17, 0, y, z, 0.12);
  for (const [z, y] of [[0.12, 0.14], [0.01, 0.152]]) shard(f, blood, 0.09, 0.03, 0.12, 0, y, z, 0.1);

  // ── 顶部提把：两根铁立柱、六角角块（侧面带栓），横杆缠红绳 ──
  b.cyl(f, iron, 0.02, 0.13, 0, 0.19, 0.272, 'y', 6, 0.028);
  b.cyl(f, iron, 0.02, 0.1, 0, 0.205, 0.05, 'y', 6, 0.026);
  for (const z of [0.27, 0.05]) {
    b.cyl(f, iron, 0.032, 0.056, 0, 0.255, z, 'x', 6);
    b.cyl(f, iron, 0.01, 0.064, 0, 0.255, z, 'x', 6);
  }
  b.cyl(f, wrap, 0.022, 0.17, 0, 0.255, 0.16, 'z', 8);
  for (let i = 0; i < 5; i++) b.cyl(f, blood, 0.0235, 0.006, 0, 0.255, 0.1 + i * 0.03, 'z', 8);

  // ── 右侧横握把：红绳缠杆，尾端六角帽 + 螺母，前端铁箍插进骨颊；两根铁支杆挂在机匣侧面 ──
  b.cyl(f, wrap, 0.024, 0.18, GRIP[0], GRIP[1], GRIP[2], 'z', 8);
  for (let i = 0; i < 6; i++) b.cyl(f, blood, 0.0255, 0.005, GRIP[0], GRIP[1], -0.045 + i * 0.03, 'z', 8);
  b.cyl(f, iron, 0.042, 0.04, GRIP[0], GRIP[1], 0.14, 'z', 6);
  b.cyl(f, iron, 0.02, 0.014, GRIP[0], GRIP[1], 0.166, 'z', 6);
  b.cyl(f, iron, 0.036, 0.026, GRIP[0], GRIP[1], -0.072, 'z', 8);
  for (const z of [0.14, -0.072]) b.cyl(f, iron, 0.014, 0.05, 0.105, GRIP[1], z, 'x', 6);

  // ── 铁炮膛（口冠里面那一圈铁，颌张开时露出来）+ 黑膛口：美术网格是闭嘴态的一层外壳、里面没有炮膛，
  //    所以这一组按名字保留程序化（PROCEDURAL_PARTS 的 maw）——闭嘴时藏在骨壳里，张嘴时露出来 ──
  const maw = b.group(f, 0, 0, 0);
  maw.name = 'maw';
  b.cyl(maw, iron, 0.062, 0.3, 0, 0, -0.265, 'z', 10);
  for (const z of [-0.2, -0.3]) b.cyl(maw, iron, 0.066, 0.022, 0, 0, z, 'z', 10);
  b.cyl(maw, iron, 0.066, 0.02, 0, 0, -0.408, 'z', 10);
  b.cyl(maw, hole, 0.05, 0.012, 0, 0, -0.413, 'z', 10);
  // 两道铰轴、下铰两端六角栓
  b.cyl(f, iron, 0.016, 0.2, 0, 0.1, -0.1, 'x', 6);
  b.cyl(f, iron, 0.018, 0.21, 0, -0.075, -0.1, 'x', 6);
  for (const sx of [1, -1]) b.cyl(f, iron, 0.026, 0.014, sx * 0.108, -0.075, -0.1, 'x', 6);

  // 稀有度条（机匣两侧）、元素能量槽（机匣尾段两侧）：运行时贴到美术网格表面
  for (const sx of [1, -1]) {
    b.box(f, b.rarity, 0.004, 0.01, 0.22, sx * 0.088, -0.1, 0.12);
    b.box(f, b.energyMat, 0.004, 0.022, 0.05, sx * 0.088, -0.07, 0.25);
  }

  /** 口冠四节：鼓肚、前沿外翻的骨环截面绕炮膛轴转 45°（节间留 1° 缝），中心角 a0 起每 45° 一节 */
  const crown = (g: THREE.Object3D, a0: number, py: number, pz: number): void => {
    for (let k = 0; k < 4; k++) put(g, crownSegGeo(a0 + (k * Math.PI) / 4), bone, 0, -py, -0.37 - pz);
  };
  /** 吻部的半壳（上半 / 下半）：后粗前细的半个多面圆筒，炮身 z −0.12 … −0.31 */
  const shell = (g: THREE.Object3D, upperHalf: boolean, py: number, pz: number): void => {
    put(g, snoutShellGeo(upperHalf), bone, 0, -py, -0.215 - pz, 1, 0.95, 1);
  };

  // ── 上颌：铰点在弯角后面的颅顶（炮身 y 0.1, z −0.1）；含上半圈口冠、吻部上半壳、吻脊骨板、铁角座与暗红弯角 ──
  const UP = [0.1, -0.1] as const;
  const upper = b.group(f, 0, UP[0], UP[1]);
  shell(upper, true, UP[0], UP[1]);
  crown(upper, Math.PI / 8, UP[0], UP[1]);
  shard(upper, bone, 0.08, 0.035, 0.17, 0, 0.098 - UP[0], -0.235 - UP[1], 0.08);
  for (const sx of [1, -1]) shard(upper, bone, 0.04, 0.02, 0.12, sx * 0.07, 0.08 - UP[0], -0.25 - UP[1], 0.05, sx * 0.3, sx * 0.6);
  b.cyl(upper, iron, 0.046, 0.075, 0, 0.145 - UP[0], -0.155 - UP[1], 'y', 6, 0.05);
  // 弯角：根段从铁座往上、略前倾，中段继续前弯，尖段向前上方挑出去
  b.cyl(upper, blood, 0.029, 0.06, 0, 0.21 - UP[0], -0.16 - UP[1], 'y', 5, 0.036).rotation.x = -0.3;
  b.cyl(upper, blood, 0.022, 0.06, 0, 0.255 - UP[0], -0.19 - UP[1], 'y', 5, 0.029).rotation.x = -0.75;
  b.cyl(upper, blood, 0.022, 0.09, 0, 0.283 - UP[0], -0.25 - UP[1], 'z', 5, 0).rotation.x = 0.3;

  // ── 下颌：铰点在握把前端的机匣前下角（炮身 y −0.075, z −0.1）；含下半圈口冠、吻部下半壳、颏骨、口冠下两侧向后的骨刺 ──
  const LO = [-0.075, -0.1] as const;
  const lower = b.group(f, 0, LO[0], LO[1]);
  shell(lower, false, LO[0], LO[1]);
  crown(lower, Math.PI + Math.PI / 8, LO[0], LO[1]);
  shard(lower, bone, 0.07, 0.03, 0.16, 0, -0.098 - LO[0], -0.24 - LO[1], -0.1);
  for (const sx of [1, -1]) b.cyl(lower, bone, 0, 0.08, sx * 0.08, -0.08 - LO[0], -0.3 - LO[1], 'z', 5, 0.02).rotation.set(0.45, sx * 0.2, 0);
  m.jaws = { upper, lower };

  m.muzzle.position.set(-GRIP[0], -GRIP[1], -0.44 - GRIP[2]);
  m.leftHand = new THREE.Vector3(-0.15, -0.098, -0.11);
}

/** 骨龙口冠的一节（缓存）：鼓肚、前沿外翻的骨环截面，绕炮膛轴（Z）转 45° 减 1° 缝，中心角 a */
function crownSegGeo(a: number): THREE.BufferGeometry {
  const key = `crown${q(a)}`;
  let g = geoCache.get(key);
  if (!g) {
    const prof = [[0.068, 0.06], [0.07, -0.06], [0.1, -0.068], [0.116, -0.046], [0.118, 0], [0.11, 0.044], [0.094, 0.062], [0.068, 0.06]];
    const span = Math.PI / 4 - 0.018;
    // Lathe 绕 Y 转、角度 φ 处的点是 (r sinφ, h, r cosφ)；转到绕 Z 后炮口截面里的角度 = φ − 90°
    g = new THREE.LatheGeometry(prof.map(([r, h]) => new THREE.Vector2(r, h)), 3, a + Math.PI / 2 - span / 2, span);
    g.rotateX(Math.PI / 2);
    geoCache.set(key, g);
  }
  return g;
}

/** 骨龙吻部的半壳（缓存）：后半径 0.104、前半径 0.098、长 0.19 的半个九棱圆筒（上半 / 下半），两端封口、剖面敞着 */
function snoutShellGeo(upperHalf: boolean): THREE.BufferGeometry {
  const key = `snout${upperHalf ? 'u' : 'l'}`;
  let g = geoCache.get(key);
  if (!g) {
    // Cylinder 的 θ 同 Lathe 的 φ：转到绕 Z 后截面角 = θ − 90°，上半（0…180°）对应 θ 从 90° 起
    g = new THREE.CylinderGeometry(0.104, 0.098, 0.19, 9, 1, false, upperHalf ? Math.PI / 2 : Math.PI * 1.5, Math.PI);
    g.rotateX(Math.PI / 2);
    geoCache.set(key, g);
  }
  return g;
}

function buildCrossbow(b: Builder, m: GunModel): void {
  const r = b.root;
  b.box(r, b.body, 0.046, 0.05, 0.5, 0, 0.035, -0.14);
  b.box(r, b.accent, 0.012, 0.01, 0.4, 0, 0.064, -0.18);
  // 弓臂（弓梢向后掠）
  b.box(r, b.dark, 0.06, 0.03, 0.04, 0, 0.05, -0.36);
  b.box(r, b.accent, 0.2, 0.018, 0.028, -0.094, 0.05, -0.326, 0, 0.35, 0);
  b.box(r, b.accent, 0.2, 0.018, 0.028, 0.094, 0.05, -0.326, 0, -0.35, 0);
  b.box(r, b.rarity, 0.012, 0.024, 0.012, -0.188, 0.05, -0.292);
  b.box(r, b.rarity, 0.012, 0.024, 0.012, 0.188, 0.05, -0.292);
  // 弓弦（单位长度，缩放到实际长度）
  const strMat = solidMat(0xe8e0d0, 0, 0.9);
  const sl = new THREE.Mesh(boxGeo(1, 0.004, 0.004), strMat);
  const sr = new THREE.Mesh(boxGeo(1, 0.004, 0.004), strMat);
  sl.name = 'string_l';
  sr.name = 'string_r';
  r.add(sl, sr);
  m.stringHalves = [sl, sr];
  m.stringTip = { x: 0.188, y: 0.05, z: -0.292 };
  // 弩箭
  const bolt = b.group(r, 0, 0.074, -0.24);
  bolt.name = 'bolt';
  b.box(bolt, b.dark, 0.008, 0.008, 0.26, 0, 0, 0);
  b.box(bolt, b.energyMat, 0.014, 0.014, 0.03, 0, 0, -0.14);
  b.box(bolt, b.rarity, 0.022, 0.003, 0.03, 0, 0, 0.115);
  m.bolt = bolt;
  // 顶部箭匣（连弩）
  const mag = b.group(r, 0, 0.11, -0.12);
  b.box(mag, b.body, 0.05, 0.06, 0.2, 0, 0, 0);
  b.box(mag, b.accent, 0.052, 0.008, 0.2, 0, 0.026, 0);
  b.box(mag, b.dark, 0.01, 0.02, 0.01, 0, 0.04, -0.08);
  b.box(mag, b.dark, 0.02, 0.012, 0.01, 0, 0.036, 0.09);
  m.mag = mag;
  b.pistolGrip(r, b.grip, -0.05, 0.04);
  b.trigger(r, 0.0);
  b.box(r, b.body, 0.046, 0.07, 0.16, 0, 0.02, 0.18);
  b.box(r, b.dark, 0.05, 0.09, 0.02, 0, 0.015, 0.27);
  b.box(r, b.rarity, 0.004, 0.01, 0.3, 0.025, 0.035, -0.12);
  b.box(r, b.rarity, 0.004, 0.01, 0.3, -0.025, 0.035, -0.12);
  m.muzzle.position.set(0, 0.074, -0.4);
  m.leftHand = new THREE.Vector3(0, 0.01, -0.25);
  setCrossbowString(m, 1);
}

function buildBeam(b: Builder, m: GunModel): void {
  const r = b.root;
  b.box(r, b.body, 0.066, 0.086, 0.3, 0, 0.043, -0.06);
  b.box(r, b.dark, 0.07, 0.02, 0.2, 0, 0.096, -0.06);
  b.cyl(r, b.accent, 0.02, 0.12, 0, 0.045, -0.27, 'z', 8);
  for (let i = 0; i < 3; i++) b.cyl(r, b.energyMat, 0.038 - i * 0.005, 0.014, 0, 0.045, -0.23 - i * 0.035, 'z', 10);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + Math.PI / 2;
    b.box(r, b.dark, 0.012, 0.012, 0.1, Math.cos(a) * 0.042, 0.045 + Math.sin(a) * 0.042, -0.3);
  }
  b.cyl(r, b.energyMat, 0.01, 0.02, 0, 0.045, -0.335, 'z', 6);
  const cell = b.group(r, 0, 0.125, -0.02);
  b.cyl(cell, b.energyMat, 0.02, 0.1, 0, 0, 0, 'z', 8);
  b.cyl(cell, b.dark, 0.024, 0.016, 0, 0, 0.055, 'z', 8);
  b.cyl(cell, b.dark, 0.024, 0.016, 0, 0, -0.055, 'z', 8);
  m.mag = cell;
  b.pistolGrip(r, b.grip, -0.055, 0.04);
  b.trigger(r, -0.01);
  b.box(r, b.body, 0.05, 0.07, 0.1, 0, 0.035, 0.13);
  b.box(r, b.rarity, 0.004, 0.012, 0.24, 0.034, 0.03, -0.06);
  b.box(r, b.rarity, 0.004, 0.012, 0.24, -0.034, 0.03, -0.06);
  m.muzzle.position.set(0, 0.045, -0.345);
  m.leftHand = new THREE.Vector3(0, 0.0, -0.17);
}

function buildMinigun(b: Builder, m: GunModel): void {
  const r = b.root;
  b.box(r, b.body, 0.11, 0.11, 0.22, 0, 0.04, -0.06);
  b.box(r, b.dark, 0.09, 0.05, 0.08, 0, 0.04, 0.08);
  b.cyl(r, b.dark, 0.035, 0.05, 0, 0.04, 0.14, 'z', 8);
  const sp = b.group(r, 0, 0.045, -0.17);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    b.cyl(sp, b.dark, 0.011, 0.4, Math.cos(a) * 0.032, Math.sin(a) * 0.032, -0.2, 'z', 6);
  }
  b.cyl(sp, b.body, 0.05, 0.03, 0, 0, -0.02, 'z', 10);
  b.cyl(sp, b.body, 0.048, 0.02, 0, 0, -0.2, 'z', 10);
  b.cyl(sp, b.accent, 0.048, 0.02, 0, 0, -0.38, 'z', 10);
  b.cyl(sp, b.dark, 0.012, 0.42, 0, 0, -0.21, 'z', 6);
  m.spinner = sp;
  b.box(r, b.dark, 0.02, 0.05, 0.02, 0, 0.12, 0.0);
  b.box(r, b.dark, 0.02, 0.05, 0.02, 0, 0.12, -0.14);
  b.box(r, b.grip, 0.026, 0.024, 0.18, 0, 0.15, -0.07);
  const mag = b.group(r, -0.1, 0.0, -0.04);
  b.box(mag, b.body, 0.08, 0.1, 0.12, 0, 0, 0);
  b.box(mag, b.accent, 0.082, 0.014, 0.122, 0, 0.03, 0);
  b.box(mag, b.dark, 0.03, 0.02, 0.08, 0.05, 0.04, 0);
  m.mag = mag;
  b.pistolGrip(r, b.grip, -0.06, 0.02, 0.1, -0.2);
  b.trigger(r, -0.02);
  // 左侧握把
  b.box(r, b.dark, 0.03, 0.02, 0.05, -0.07, 0.04, -0.2);
  b.box(r, b.grip, 0.024, 0.08, 0.026, -0.085, 0.0, -0.2);
  b.box(r, b.rarity, 0.004, 0.014, 0.18, 0.057, 0.05, -0.06);
  b.box(r, b.rarity, 0.004, 0.014, 0.1, -0.057, 0.07, -0.12);
  for (let i = 0; i < 3; i++) b.box(r, b.energyMat, 0.006, 0.01, 0.04, 0.057, 0.02, -0.02 - i * 0.05);
  m.muzzle.position.set(0, 0.045, -0.58);
  m.leftHand = new THREE.Vector3(-0.085, 0.03, -0.2);
}

function buildSwarm(b: Builder, m: GunModel): void {
  const r = b.root;
  b.box(r, b.body, 0.13, 0.12, 0.28, 0, 0.09, -0.12);
  b.box(r, b.dark, 0.136, 0.02, 0.29, 0, 0.09, -0.12);
  b.box(r, b.dark, 0.14, 0.126, 0.02, 0, 0.09, -0.26);
  const tubes: [number, number][] = [[0, 0], [-0.035, 0.032], [0.035, 0.032], [-0.035, -0.032], [0.035, -0.032]];
  const tips = b.group(r, 0, 0.09, -0.27);
  for (const [x, y] of tubes) {
    b.cyl(r, b.dark, 0.019, 0.02, x, 0.09 + y, -0.272, 'z', 8);
    b.cyl(tips, b.energyMat, 0.013, 0.03, x, y, -0.006, 'z', 6, 0.004);
  }
  m.mag = tips;
  b.box(r, b.dark, 0.04, 0.03, 0.14, 0, 0.018, -0.05);
  b.pistolGrip(r, b.grip, -0.05, 0.04);
  b.trigger(r, -0.01);
  b.box(r, b.grip, 0.032, 0.08, 0.035, 0, -0.01, -0.2);
  b.box(r, b.body, 0.06, 0.05, 0.12, 0, 0.06, 0.08);
  b.box(r, b.dark, 0.02, 0.04, 0.04, 0, 0.17, -0.06);
  b.box(r, b.rarity, 0.018, 0.02, 0.004, 0, 0.18, -0.082);
  b.box(r, b.rarity, 0.004, 0.012, 0.26, 0.067, 0.12, -0.12);
  b.box(r, b.rarity, 0.004, 0.012, 0.26, -0.067, 0.12, -0.12);
  b.box(r, b.accent, 0.132, 0.01, 0.03, 0, 0.152, -0.2);
  m.muzzle.position.set(0, 0.09, -0.29);
  m.leftHand = new THREE.Vector3(0, 0.0, -0.2);
}

// ───────────── 武器库扩充（docs/arsenal-expansion.md 第 3 节） ─────────────

/** 朱雀吐息：赤红枪身、外扩喷口与金环、朱雀头罩，枪身下挂燃料罐 */
function buildFlamer(b: Builder, m: GunModel): void {
  const r = b.root;
  const pal = PALETTES.flamer;
  // 枪身、稀有度条、尾盖
  b.box(r, b.body, 0.07, 0.07, 0.32, 0, 0.02, -0.12);
  b.box(r, b.rarity, 0.004, 0.008, 0.2, 0.036, 0.02, -0.12);
  b.box(r, b.rarity, 0.004, 0.008, 0.2, -0.036, 0.02, -0.12);
  b.box(r, b.dark, 0.074, 0.074, 0.014, 0, 0.02, 0.045);
  // 顶部隔热罩，散热窗透出火光
  b.box(r, b.dark, 0.05, 0.012, 0.22, 0, 0.061, -0.14);
  for (let i = 0; i < 4; i++) b.box(r, b.energyMat, 0.034, 0.004, 0.008, 0, 0.0675, -0.07 - i * 0.04);
  // 喷口（−Z 端外扩）与三道金环，口内火光
  b.cyl(r, b.dark, 0.022, 0.16, 0, 0.03, -0.36, 'z', 10, 0.034);
  for (const z of [-0.3, -0.34, -0.38]) b.ring(r, pal.accent, 0.03, 0.012, 0, 0.03, z);
  b.cyl(r, b.energyMat, 0.025, 0.004, 0, 0.03, -0.441, 'z', 10);
  // 朱雀头罩、冠羽、喙与双目
  b.box(r, b.accent, 0.05, 0.03, 0.06, 0, 0.065, -0.33, 0.3);
  b.box(r, b.accent, 0.008, 0.03, 0.02, 0.012, 0.085, -0.31, -0.4);
  b.box(r, b.accent, 0.008, 0.03, 0.02, -0.012, 0.085, -0.31, -0.4);
  b.box(r, b.accent, 0.018, 0.012, 0.03, 0, 0.058, -0.37, 0.55);
  b.box(r, b.energyMat, 0.004, 0.006, 0.008, 0.0255, 0.068, -0.345);
  b.box(r, b.energyMat, 0.004, 0.006, 0.008, -0.0255, 0.068, -0.345);
  // 引火苗与点火座
  b.box(r, b.dark, 0.016, 0.01, 0.05, 0, -0.004, -0.385);
  b.cyl(r, b.energyMat, 0.006, 0.02, 0, -0.005, -0.41, 'y', 6);
  // 压力表（左侧，第一人称可见）
  b.cyl(r, b.dark, 0.016, 0.01, -0.04, 0.03, 0.015, 'x', 10);
  b.cyl(r, b.energyMat, 0.012, 0.003, -0.0455, 0.03, 0.015, 'x', 10);
  // 燃料罐（cell 换弹时向下卸出）
  const tank = b.group(r, 0, -0.07, -0.088);
  b.cyl(tank, b.body, 0.035, 0.16, 0, 0, 0, 'z', 10);
  b.cyl(tank, b.dark, 0.037, 0.012, 0, 0, 0.052, 'z', 10);
  b.cyl(tank, b.dark, 0.037, 0.012, 0, 0, -0.052, 'z', 10);
  b.cyl(tank, b.dark, 0.024, 0.01, 0, 0, -0.084, 'z', 10, 0.014);
  b.box(tank, b.energyMat, 0.012, 0.03, 0.07, 0.036, 0, 0);
  b.box(tank, b.energyMat, 0.012, 0.03, 0.07, -0.036, 0, 0);
  m.mag = tank;
  // 握把：后握、扳机、前竖握
  b.pistolGrip(r, b.grip, -0.06, 0.05, 0.11, -0.25);
  b.trigger(r, 0.02);
  b.box(r, b.grip, 0.025, 0.07, 0.03, 0, -0.04, -0.26);
  b.box(r, b.dark, 0.03, 0.01, 0.034, 0, -0.078, -0.26);
  m.leftHand = new THREE.Vector3(0, -0.03, -0.26);
  m.muzzle.position.set(0, 0.03, -0.45);
}

/** 青冥雷蛊：青铜炮管、五罐转鼓（贴符）、顶部青铜导轨 */
function buildStormpod(b: Builder, m: GunModel): void {
  const r = b.root;
  const pal = PALETTES.stormpod;
  // 炮管、前后铜箍、管口内辉
  b.tube(r, pal.dark, 0.04, 0.2, 0, 0.04, -0.2, 12);
  b.tube(r, pal.accent, 0.044, 0.02, 0, 0.04, -0.292, 12);
  b.tube(r, pal.accent, 0.044, 0.016, 0, 0.04, -0.115, 12);
  b.cyl(r, b.energyMat, 0.03, 0.01, 0, 0.04, -0.29, 'z', 12);
  // 炮管左侧的镇雷符
  const paper = solidMat(0xe8d9a0, 0, 0.9);
  b.box(r, paper, 0.002, 0.036, 0.022, -0.0405, 0.04, -0.17, 0, 0, -0.06);
  b.box(r, markMat(0xd23a2a), 0.003, 0.008, 0.008, -0.041, 0.046, -0.17);
  // 蛊罐转鼓：5 个罐包 + 中轴，转鼓上贴符纸与朱印
  const drum = b.group(r, 0, 0.03, -0.03);
  b.cyl(drum, b.body, 0.05, 0.09, 0, 0, 0, 'z', 10);
  b.cyl(drum, b.accent, 0.01, 0.097, 0, 0, 0, 'z', 6);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    b.cyl(drum, b.energyMat, 0.012, 0.095, Math.cos(a) * 0.033, Math.sin(a) * 0.033, 0, 'z', 6);
  }
  b.box(drum, paper, 0.025, 0.05, 0.002, 0.055, 0, -0.05, 0, 0, 0.15);
  b.box(drum, markMat(0xd23a2a), 0.008, 0.008, 0.003, 0.0555, -0.012, -0.05);
  m.cylinder = drum;
  m.mag = drum;
  m.cylinderSteps = 5;
  // 下机架（连接握把、转鼓与前握）
  b.box(r, b.dark, 0.056, 0.018, 0.3, 0, -0.005, -0.08);
  // 顶部青铜导轨（两个导轨座）与准星
  b.box(r, b.accent, 0.012, 0.008, 0.22, 0, 0.088, -0.12);
  b.box(r, b.dark, 0.008, 0.006, 0.012, 0, 0.082, -0.2);
  b.box(r, b.dark, 0.008, 0.006, 0.012, 0, 0.082, -0.13);
  b.box(r, b.accent, 0.006, 0.012, 0.006, 0, 0.098, -0.225);
  // 稀有度条
  b.box(r, b.rarity, 0.004, 0.008, 0.12, 0.03, -0.01, -0.15);
  b.box(r, b.rarity, 0.004, 0.008, 0.12, -0.03, -0.01, -0.15);
  // 握把、前握、短托
  b.pistolGrip(r, b.grip, -0.06, 0.05, 0.11, -0.3);
  b.trigger(r, 0);
  b.box(r, b.grip, 0.024, 0.05, 0.03, 0, -0.03, -0.2);
  b.box(r, b.body, 0.04, 0.05, 0.1, 0, 0.0, 0.12);
  b.box(r, b.dark, 0.046, 0.066, 0.016, 0, -0.004, 0.176);
  m.leftHand = new THREE.Vector3(0, -0.02, -0.2);
  m.muzzle.position.set(0, 0.04, -0.31);
}

/** 赤蛟霰铳：并列双管、龙鳞脊、火蚀双色标记的折开式霰弹枪 */
function buildMagmashot(b: Builder, m: GunModel): void {
  const r = b.root;
  // 并列双管与中脊 / 下肋
  b.cyl(r, b.body, 0.017, 0.36, 0.019, 0.04, -0.2, 'z', 10);
  b.cyl(r, b.body, 0.017, 0.36, -0.019, 0.04, -0.2, 'z', 10);
  b.box(r, b.dark, 0.01, 0.012, 0.34, 0, 0.052, -0.2);
  b.box(r, b.dark, 0.01, 0.012, 0.3, 0, 0.028, -0.21);
  // 龙鳞脊 6 片与蛟首准星
  for (let i = 0; i < 6; i++) b.box(r, b.accent, 0.012, 0.006, 0.03, 0, 0.062, -0.05 - i * 0.056);
  b.box(r, b.accent, 0.005, 0.012, 0.005, 0, 0.066, -0.365);
  // 蚀色导槽（两侧）与火色管口环（固定颜色，一眼可见双元素）
  b.box(r, markMat(0x9dff4a), 0.004, 0.01, 0.05, 0.037, 0.04, -0.25);
  b.box(r, markMat(0x9dff4a), 0.004, 0.01, 0.05, -0.037, 0.04, -0.25);
  b.cyl(r, markMat(0xff6a1f), 0.02, 0.008, 0.019, 0.04, -0.37, 'z', 10);
  b.cyl(r, markMat(0xff6a1f), 0.02, 0.008, -0.019, 0.04, -0.37, 'z', 10);
  b.cyl(r, b.dark, 0.011, 0.004, 0.019, 0.04, -0.381, 'z', 8);
  b.cyl(r, b.dark, 0.011, 0.004, -0.019, 0.04, -0.381, 'z', 8);
  // 机匣：能量槽、稀有度条、铰链、顶杆与双击锤
  b.box(r, b.dark, 0.05, 0.06, 0.12, 0, 0.025, 0.02);
  b.box(r, b.energyMat, 0.004, 0.012, 0.08, 0.026, 0.025, 0.02);
  b.box(r, b.energyMat, 0.004, 0.012, 0.08, -0.026, 0.025, 0.02);
  b.box(r, b.rarity, 0.004, 0.008, 0.1, 0.026, 0, 0.02);
  b.box(r, b.rarity, 0.004, 0.008, 0.1, -0.026, 0, 0.02);
  b.cyl(r, b.accent, 0.007, 0.054, 0, 0.004, -0.035, 'x', 8);
  b.box(r, b.accent, 0.012, 0.006, 0.04, 0, 0.058, 0.05);
  b.box(r, b.dark, 0.008, 0.022, 0.012, 0.013, 0.062, 0.072, -0.5);
  b.box(r, b.dark, 0.008, 0.022, 0.012, -0.013, 0.062, 0.072, -0.5);
  // 枪托与托底板
  b.box(r, b.grip, 0.04, 0.06, 0.18, 0, -0.01, 0.15, -0.15);
  b.box(r, b.dark, 0.044, 0.066, 0.012, 0, 0.004, 0.245, -0.15);
  b.pistolGrip(r, b.grip, -0.05, 0.06, 0.1, -0.4);
  b.trigger(r, 0.0);
  // 护木（贴住双管底部）与防滑槽
  b.box(r, b.grip, 0.05, 0.04, 0.12, 0, 0.003, -0.16);
  for (let i = 0; i < 3; i++) b.box(r, b.dark, 0.054, 0.006, 0.01, 0, -0.008, -0.2 + i * 0.04);
  m.leftHand = new THREE.Vector3(0, -0.02, -0.16);
  m.muzzle.position.set(0, 0.04, -0.39);
}

/** 三才转轮：六膛转轮（火雷蚀弹膛帽），卦象肋与随下一发元素变色的灵纹 */
function buildTrinity(b: Builder, m: GunModel): void {
  const r = b.root;
  // 握把、握把底、扳机、框架、后背
  b.pistolGrip(r, b.grip, -0.058, 0.032, 0.115, -0.32);
  b.box(r, b.dark, 0.044, 0.018, 0.06, 0, -0.116, 0.052, -0.32);
  b.trigger(r, -0.03);
  b.box(r, b.body, 0.042, 0.052, 0.13, 0, 0.03, -0.025);
  b.box(r, b.body, 0.034, 0.03, 0.05, 0, 0.012, 0.045);
  // 转轮：弹膛 i 位于 π/2 − i·60°，每发前转一格后，正上方（对准枪管）恰为下一发的元素
  const cy = b.group(r, 0, 0.04, -0.05);
  b.cyl(cy, b.dark, 0.034, 0.066, 0, 0, 0, 'z', 10);
  b.cyl(cy, b.accent, 0.008, 0.07, 0, 0, 0, 'z', 6);
  for (let i = 0; i < 6; i++) {
    const a = Math.PI / 2 - (i / 6) * Math.PI * 2;
    b.cyl(cy, markMat(ELEMENT_COLORS[TRINITY_CYCLE[i % 3]]), 0.0065, 0.068, Math.cos(a) * 0.022, Math.sin(a) * 0.022, 0, 'z', 6);
  }
  m.cylinder = cy;
  m.mag = cy;
  m.cylinderSteps = 6;
  // 枪管与下挂凸耳；卦象肋三道
  b.cyl(r, b.body, 0.015, 0.2, 0, 0.058, -0.18, 'z', 8);
  b.box(r, b.body, 0.012, 0.016, 0.18, 0, 0.044, -0.18);
  for (const z of [-0.12, -0.16, -0.2]) b.box(r, b.accent, 0.03, 0.004, 0.01, 0, 0.076, z);
  // 灵纹条（动态变色：下一发的元素）
  b.box(r, b.energyMat, 0.004, 0.01, 0.12, 0.016, 0.058, -0.18);
  b.box(r, b.energyMat, 0.004, 0.01, 0.12, -0.016, 0.058, -0.18);
  // 稀有度条
  b.box(r, b.rarity, 0.004, 0.008, 0.11, 0.022, 0.03, -0.03);
  b.box(r, b.rarity, 0.004, 0.008, 0.11, -0.022, 0.03, -0.03);
  // 三才徽记（框架两侧三色点）
  for (let i = 0; i < 3; i++) {
    const mat = markMat(ELEMENT_COLORS[TRINITY_CYCLE[i]]);
    b.box(r, mat, 0.003, 0.006, 0.006, 0.0215, 0.014, -0.006 + i * 0.012);
    b.box(r, mat, 0.003, 0.006, 0.006, -0.0215, 0.014, -0.006 + i * 0.012);
  }
  // 照门座、照门、击锤、准星（开镜时准星顶端落在屏幕中央）
  b.box(r, b.body, 0.026, 0.02, 0.03, 0, 0.066, 0.022);
  b.rearNotch(r, 0.083, 0.022, 0.014, 0.01);
  b.box(r, b.dark, 0.012, 0.03, 0.02, 0, 0.056, 0.052, 0.4);
  b.box(r, b.accent, 0.005, 0.017, 0.012, 0, 0.0815, -0.265);
  m.muzzle.position.set(0, 0.058, -0.285);
}

/** 贯虹灵炮：双导轨夹发光芯，四道旋转线圈（随蓄力加速），顶置电容 */
function buildRailgun(b: Builder, m: GunModel): void {
  const r = b.root;
  const pal = PALETTES.railgun;
  // 机匣与两侧散热槽
  b.box(r, b.body, 0.07, 0.09, 0.3, 0, 0.02, -0.02);
  for (let i = 0; i < 4; i++) {
    b.box(r, b.dark, 0.004, 0.03, 0.01, 0.036, 0.012, -0.12 + i * 0.026);
    b.box(r, b.dark, 0.004, 0.03, 0.01, -0.036, 0.012, -0.12 + i * 0.026);
  }
  // 双导轨与发光芯；前端上下导轨桥
  b.box(r, b.dark, 0.012, 0.05, 0.55, 0.022, 0.035, -0.425);
  b.box(r, b.dark, 0.012, 0.05, 0.55, -0.022, 0.035, -0.425);
  b.box(r, markMat(pal.accent), 0.006, 0.02, 0.52, 0, 0.035, -0.42);
  b.box(r, b.dark, 0.056, 0.01, 0.024, 0, 0.065, -0.66);
  b.box(r, b.dark, 0.056, 0.01, 0.024, 0, 0.005, -0.66);
  // 线圈：4 个发光环，各带一颗能量块让旋转看得见；两根笼条连成一体
  const sp = b.group(r, 0, 0.035, -0.42);
  for (const z of [-0.18, -0.06, 0.06, 0.18]) {
    b.ring(sp, pal.accent, 0.045, 0.012, 0, 0, z);
    b.box(sp, b.energyMat, 0.01, 0.01, 0.014, 0, 0.045, z);
  }
  for (const a of [Math.PI * 7 / 6, Math.PI * 11 / 6]) b.box(sp, b.dark, 0.004, 0.004, 0.37, Math.cos(a) * 0.045, Math.sin(a) * 0.045, 0);
  m.spinner = sp;
  // 电容（cell 换弹时向上抽出）
  const cap = b.group(r, 0, 0.085, 0.02);
  b.cyl(cap, b.dark, 0.03, 0.12, 0, 0, 0, 'z', 10);
  b.cyl(cap, b.energyMat, 0.031, 0.015, 0, 0, 0.035, 'z', 10);
  b.cyl(cap, b.energyMat, 0.031, 0.015, 0, 0, -0.035, 'z', 10);
  b.cyl(cap, b.accent, 0.022, 0.008, 0, 0, 0.062, 'z', 10);
  b.cyl(cap, b.accent, 0.022, 0.008, 0, 0, -0.062, 'z', 10);
  m.mag = cap;
  // 枪托、托底板、握把、扳机
  b.box(r, b.body, 0.04, 0.07, 0.16, 0, 0, 0.2);
  b.box(r, b.dark, 0.046, 0.08, 0.014, 0, 0, 0.285);
  b.pistolGrip(r, b.grip, -0.058, 0.05, 0.11, -0.3);
  b.trigger(r, 0.0);
  // 照门（立柱支撑）、准星与虹光觇环（开镜时觇环中心落在屏幕中央）
  b.box(r, b.dark, 0.016, 0.06, 0.012, 0, 0.095, 0.092);
  b.rearNotch(r, 0.13, 0.08);
  b.box(r, b.dark, 0.006, 0.018, 0.006, 0, 0.072, -0.66);
  b.box(r, b.dark, 0.004, 0.036, 0.006, 0, 0.098, -0.66);
  b.ring(r, pal.accent, 0.014, 0.005, 0, 0.13, -0.66, 12);
  // 稀有度条
  b.box(r, b.rarity, 0.004, 0.008, 0.24, 0.036, 0.04, -0.02);
  b.box(r, b.rarity, 0.004, 0.008, 0.24, -0.036, 0.04, -0.02);
  // 线圈下方的握脊（左手握持）
  b.box(r, b.dark, 0.022, 0.016, 0.28, 0, -0.026, -0.31);
  m.leftHand = new THREE.Vector3(0, -0.02, -0.32);
  m.muzzle.position.set(0, 0.035, -0.72);
}

/** 蚀蛊灯：握杆前端挂一盏铜骨蛊灯，灯纱透出蛊火 */
function buildLantern(b: Builder, m: GunModel): void {
  const r = b.root;
  // 握杆与铜箍、杆尾
  b.cyl(r, b.grip, 0.018, 0.22, 0, 0, -0.08, 'z', 8);
  b.cyl(r, b.accent, 0.02, 0.012, 0, 0, -0.182, 'z', 8);
  b.cyl(r, b.accent, 0.02, 0.012, 0, 0, 0.022, 'z', 8);
  b.cyl(r, b.accent, 0.012, 0.024, 0, 0, 0.04, 'z', 8, 0.02);
  b.pistolGrip(r, b.grip, -0.055, 0.04, 0.1, -0.3);
  b.trigger(r, 0);
  // 横梁，立柱与挑臂（灯钩挂在挑臂下）
  b.box(r, b.accent, 0.012, 0.012, 0.08, 0, 0.02, -0.2);
  b.box(r, b.accent, 0.008, 0.05, 0.008, 0, 0.04, -0.19);
  b.box(r, b.accent, 0.008, 0.008, 0.08, 0, 0.064, -0.23);
  // 灯笼：6 根灯骨、上下灯盖、吊钩、铜坠与红穗、灯纱
  const lg = b.group(r, 0, -0.03, -0.26);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    b.box(lg, b.dark, 0.004, 0.11, 0.004, Math.cos(a) * 0.05, 0, Math.sin(a) * 0.05);
  }
  b.cyl(lg, b.accent, 0.054, 0.01, 0, 0.055, 0, 'y', 10);
  b.cyl(lg, b.accent, 0.054, 0.01, 0, -0.055, 0, 'y', 10);
  b.box(lg, b.accent, 0.004, 0.03, 0.004, 0, 0.075, 0);
  b.cyl(lg, b.accent, 0.006, 0.03, 0, -0.075, 0, 'y', 6);
  b.box(lg, solidMat(0xb02a22, 0, 0.9), 0.006, 0.03, 0.006, 0, -0.104, 0);
  b.cyl(lg, veilMat(0x9dff4a, 0.16), 0.048, 0.1, 0, 0, 0, 'y', 12);
  // 灯芯（cell 换弹时向上抽出）与焰尖
  const wick = b.group(lg, 0, 0, 0);
  b.cyl(wick, b.energyMat, 0.03, 0.07, 0, 0, 0, 'y', 10);
  b.cyl(wick, b.energyMat, 0.002, 0.014, 0, 0.042, 0, 'y', 8, 0.016);
  m.mag = wick;
  // 稀有度条
  b.box(r, b.rarity, 0.004, 0.008, 0.14, 0.02, 0, -0.08);
  b.box(r, b.rarity, 0.004, 0.008, 0.14, -0.02, 0, -0.08);
  m.leftHand = new THREE.Vector3(0, -0.02, -0.12);
  m.muzzle.position.set(0, -0.03, -0.33);
}

// ───────────────────────────── 网页原创枪 ─────────────────────────────
// 下面四把各有一个 buildXxx（挂点、活动部件的分组和名字是和 WeaponDefs / WeaponHandling / 测试之间的约定），改枪模只改自己那一个：
//   · m.muzzle / m.leftHand / m.mag 的位置改了，要同步 WeaponDefs 的 viewOffset / aimOffset 和 WeaponHandling 的握点；
//   · 会动的部件先 b.group() 再登记到 m.parts.<名字>，动画写在 m.anim 里（Viewmodel 每帧调，读 ViewmodelState 的
//     heat / overdrive / bladeOut / sinceCatch / ammoFrac / sinceShot…）；
//   · 逐帧改色的发光件自己 new 材质并放进 m.ownedMats（随第一人称模型释放）；其余一律用缓存的 solidMat / markMat / veilMat / b.energyMat。

// ───── 连珠雷铳 ─────

/** 连珠雷铳的枪模动画节奏（秒）：开火后叉尖放电叉火亮多久；这段时间里轨间电弧全灭（电放出去了），之后从轭根重新往上爬 */
const ARCCHAIN_FORK_TIME = 0.07;
/** 轨间电弧每隔这么久重新折一次（跳动感）；电弧爬轨的速度：待机 / 刚开过火（圈 / 秒；一圈 = 从轭根爬到叉尖） */
const ARCCHAIN_REJITTER = 0.045;
const ARCCHAIN_CLIMB_IDLE = 1.1;
const ARCCHAIN_CLIMB_HOT = 3.5;

/**
 * 连珠雷铳：音叉状的双轨枪管——瓷瓶绝缘子串着的叉柄、U 形叉轭、两根银叉臂（内侧各一条暗色触轨）；
 *   · 轨间一串往叉尖爬的电弧（parts.arc，雅各布天梯）：开火那一下全放掉，再从轭根一道道爬回来，头一道爬到叉尖差不多正好是下一发；
 *     换弹中（电容匣拔了）和弹匣打空时不起弧；
 *   · 顶部电容匣（mag，cell 换弹时向上抽出）：四道电荷环按弹匣余量从前往后熄，刚打完的那一道闪一下；
 *   · 叉尖的放电叉火（parts.spark）：开火后 70 ms 的分叉电火，每发朝向都不一样——这把枪的「枪口焰」（定义里的 flash 只留一点芯光）。
 * 发光件只靠显隐 / 位置 / 缩放动，材质全是缓存的共享材质：掉落 / 图鉴模型也走这个函数，不能留下要单独释放的东西。
 */
function buildArcchain(b: Builder, m: GunModel): void {
  const r = b.root;
  const ceramic = solidMat(0xd9dee6, 0.05, 0.6);
  const copper = solidMat(0xb87333, 0.7, 0.35);
  const hot = markMat(0xeaffff);
  /** 元素色的小光球（b.box / b.cyl 会自动登记能量槽，球要手动登记） */
  const orb = (parent: THREE.Object3D, radius: number, x: number, y: number, z: number): THREE.Mesh => {
    const mesh = new THREE.Mesh(ballGeo(radius), b.energyMat);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    b.energy.push(mesh);
    return mesh;
  };

  // 机匣（两侧各三道散热槽 + 一格电量窗）、骨架枪托与贴腮、托底板、握把、扳机
  b.box(r, b.body, 0.058, 0.08, 0.25, 0, 0.03, -0.035);
  for (const x of [0.0295, -0.0295]) {
    for (let i = 0; i < 3; i++) b.box(r, b.dark, 0.004, 0.024, 0.008, x, 0.016, i * 0.022);
    b.box(r, b.energyMat, 0.004, 0.02, 0.05, x, 0.016, -0.11);
  }
  b.box(r, b.body, 0.036, 0.05, 0.14, 0, 0.014, 0.16);
  b.box(r, b.accent, 0.026, 0.006, 0.09, 0, 0.042, 0.165);
  b.box(r, b.dark, 0.044, 0.074, 0.014, 0, 0.012, 0.237);
  b.pistolGrip(r, b.grip, -0.058, 0.045, 0.11, -0.3);
  b.trigger(r, 0);

  // 叉柄：三片瓷瓶绝缘子，片间两圈线圈（元素色）
  b.cyl(r, b.dark, 0.017, 0.06, 0, 0.04, -0.185, 'z', 8);
  for (const z of [-0.168, -0.183, -0.198]) b.cyl(r, ceramic, 0.03, 0.007, 0, 0.04, z, 'z', 10);
  for (const z of [-0.1755, -0.1905]) b.cyl(r, b.energyMat, 0.021, 0.006, 0, 0.04, z, 'z', 10);
  // 叉轭：半个圆环平放，开口朝前（−Z）；压扁的环管竖着拉高，和叉臂一样厚。整支音叉是银的（配色的 accent）
  const yoke = new THREE.Mesh(torusGeo(0.032, 0.008, 5, 12, Math.PI), b.accent);
  yoke.rotation.x = Math.PI / 2;
  yoke.scale.z = 1.9;
  yoke.position.set(0, 0.04, -0.245);
  r.add(yoke);
  // 两根银叉臂：后半截包着枪身色的护套，内侧贴一条暗色的触轨（电弧搭在它上面，白弧才衬得出来），叉尖铜电极 + 朝里的放电针
  for (const sx of [1, -1]) {
    const x = sx * 0.032;
    b.box(r, b.accent, 0.013, 0.03, 0.365, x, 0.04, -0.4275);
    b.box(r, b.body, 0.019, 0.034, 0.11, x, 0.04, -0.305);
    b.box(r, b.dark, 0.003, 0.022, 0.34, sx * 0.0245, 0.04, -0.435);
    b.box(r, copper, 0.015, 0.034, 0.016, x, 0.04, -0.612);
    b.box(r, copper, 0.009, 0.007, 0.012, sx * 0.021, 0.04, -0.612);
  }

  // 轨间电弧：三道横在两条触轨之间的折线（白热的弧 + 两端和折点的元素色光点 + 一片淡淡的辉光），anim 里沿轨往叉尖爬、每 45 ms 重新折一次
  const arc = b.group(r, 0, 0.04, -0.43);
  const haze = veilMat(ELEMENT_COLORS[b.element], 0.22);
  /** 触轨内侧面到中线的距离 */
  const HALF = 0.023;
  /** 电弧在 arc 组里的行程：从轭根（+Z）爬到叉尖（−Z） */
  const ROOT_Z = 0.165, SPAN = 0.33;
  interface Rung { root: THREE.Group; a: THREE.Mesh; b: THREE.Mesh; kink: THREE.Mesh; lit: boolean }
  const rungs: Rung[] = [];
  /** 把一道电弧折成「左轨 → 折点 → 右轨」：折点沿轨方向偏 kz，整道再绕轨向歪 roll */
  const fold = (g: Rung, kz: number, roll: number): void => {
    const len = Math.hypot(HALF, kz) / HALF;
    g.a.position.set(-HALF / 2, 0, kz / 2);
    g.a.rotation.y = Math.atan2(-kz, HALF);
    g.a.scale.x = len;
    g.b.position.set(HALF / 2, 0, kz / 2);
    g.b.rotation.y = Math.atan2(kz, HALF);
    g.b.scale.x = len;
    g.kink.position.z = kz;
    g.root.rotation.z = roll;
  };
  for (let i = 0; i < 3; i++) {
    // 没人驱动时（掉落 / 图鉴）的静止样子：三道均匀排开、各折各的
    const root = b.group(arc, 0, 0, ROOT_Z - ((i + 0.5) / 3) * SPAN);
    const g: Rung = {
      root,
      a: b.box(root, hot, HALF, 0.0036, 0.0036, 0, 0, 0),
      b: b.box(root, hot, HALF, 0.0036, 0.0036, 0, 0, 0),
      kink: orb(root, 0.004, 0, 0, 0),
      lit: true,
    };
    orb(root, 0.0052, -HALF, 0, 0);
    orb(root, 0.0052, HALF, 0, 0);
    b.box(root, haze, HALF * 2, 0.012, 0.028, 0, 0, 0);
    fold(g, [0.01, -0.012, 0.008][i], [0.12, -0.2, 0.16][i]);
    rungs.push(g);
  }

  // 顶部电容匣（cell 换弹时向上抽出）：卧着的电容筒、两头银盖、四道电荷环；筒前两个接线柱
  const cap = b.group(r, 0, 0.085, 0.0);
  b.cyl(cap, b.dark, 0.025, 0.1, 0, 0.005, 0, 'z', 10);
  b.cyl(cap, b.accent, 0.027, 0.008, 0, 0.005, 0.054, 'z', 10);
  b.cyl(cap, b.accent, 0.027, 0.008, 0, 0.005, -0.054, 'z', 10);
  /** 电荷环：下标 0 最靠后，余弹少了从最前面那道开始熄 */
  const cells: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) cells.push(b.cyl(cap, b.energyMat, 0.0262, 0.011, 0, 0.005, 0.033 - i * 0.022, 'z', 10));
  for (const x of [0.011, -0.011]) b.cyl(cap, copper, 0.005, 0.014, x, 0.005, -0.062, 'z', 6);
  m.mag = cap;
  // 两根铜缆：从接线柱前面沿机匣顶斜着下到叉柄（不跟着电容匣走）
  for (const x of [0.016, -0.016]) b.box(r, copper, 0.005, 0.005, 0.124, x, 0.074, -0.131, -0.245);

  // 叉尖的放电叉火：三股从枪口往前岔开的折线电火（白热的主干 + 元素色的岔枝）和一道横跨两根放电针的弧；平时缩成一点藏着，anim 在开火后亮 70 ms
  const spark = b.group(r, 0, 0.04, -0.62);
  b.box(spark, hot, 0.034, 0.004, 0.004, 0, 0, 0.008);
  interface Prong { root: THREE.Group; branch: THREE.Group; twig: THREE.Group }
  const prongs: Prong[] = [];
  for (let i = 0; i < 3; i++) {
    const root = b.group(spark, 0, 0, 0);
    b.box(root, hot, 0.0035, 0.0035, 0.09, 0, 0, -0.045);
    const branch = b.group(root, 0, 0, -0.09);
    b.box(branch, b.energyMat, 0.003, 0.003, 0.07, 0, 0, -0.035);
    const twig = b.group(root, 0, 0, -0.045);
    b.box(twig, b.energyMat, 0.0025, 0.0025, 0.04, 0, 0, -0.02);
    prongs.push({ root, branch, twig });
  }
  /** 每发把三股叉火重新岔一遍：主干偏离枪口朝向 ≤ 0.45 弧度，岔枝和细枝偏得更开 */
  const fork = (): void => {
    const turn = Math.random() * Math.PI * 2;
    for (let i = 0; i < prongs.length; i++) {
      const a = turn + (i / prongs.length) * Math.PI * 2, tilt = 0.2 + Math.random() * 0.25;
      const p = prongs[i];
      p.root.rotation.set(Math.sin(a) * tilt, Math.cos(a) * tilt, 0);
      p.branch.rotation.set((Math.random() * 2 - 1) * 0.9, (Math.random() * 2 - 1) * 0.9, 0);
      p.twig.rotation.set((Math.random() * 2 - 1) * 1.2, (Math.random() * 2 - 1) * 1.2, 0);
    }
  };
  fork();
  spark.visible = false;
  spark.scale.setScalar(0.001);

  // 照门（立柱）；叉尖的人字瓷架托着觇环：开镜时觇环中心落在屏幕中央（aimOffset.y = −0.13）
  b.box(r, b.dark, 0.014, 0.05, 0.012, 0, 0.1, 0.09);
  b.rearNotch(r, 0.13, 0.09);
  b.box(r, ceramic, 0.004, 0.0698, 0.005, -0.017, 0.0865, -0.6, 0, 0, -0.444);
  b.box(r, ceramic, 0.004, 0.0698, 0.005, 0.017, 0.0865, -0.6, 0, 0, 0.444);
  // 觇环用实心的细圆环（开口短筒从正后方看只剩一条线，开镜时几乎看不见），固定的青白色、自发光
  const aperture = new THREE.Mesh(torusGeo(0.012, 0.0016, 4, 16), markMat(0xbfefff));
  aperture.position.set(0, 0.13, -0.6);
  r.add(aperture);
  // 稀有度条；叉轭下的吊柱、轨下握脊与裹皮前握（左手）
  b.box(r, b.rarity, 0.004, 0.008, 0.2, 0.0295, 0.05, -0.035);
  b.box(r, b.rarity, 0.004, 0.008, 0.2, -0.0295, 0.05, -0.035);
  b.box(r, b.dark, 0.014, 0.03, 0.02, 0, 0.022, -0.232);
  b.box(r, b.dark, 0.02, 0.016, 0.21, 0, 0.012, -0.335);
  b.box(r, b.grip, 0.032, 0.03, 0.1, 0, -0.006, -0.32);
  m.leftHand = new THREE.Vector3(0, -0.012, -0.32);
  m.muzzle.position.set(0, 0.04, -0.62);
  m.parts = { arc, spark };

  // 动画状态（每个模型实例一份）：电弧爬到哪儿了、上一帧距开火多久、离下一次重新折还有多久、上一帧有没有电
  let phase = 1, lastSince = 99, rejitter = 0, powered = true;
  m.anim = (s, dt) => {
    const since = s.sinceShot;
    const fired = since < lastSince - 1e-4;
    lastSince = since;
    const frac = s.ammoFrac ?? 1;
    const power = !s.reloading && frac > 0;
    // 开火把电放空、换上新电容匣：电弧都从轭根重新起
    if (fired || (power && !powered)) phase = 0;
    powered = power;

    // 叉尖叉火：亮起时最粗，70 ms 里一边变细一边往前窜
    const k = since < ARCCHAIN_FORK_TIME ? 1 - since / ARCCHAIN_FORK_TIME : 0;
    if (fired) fork();
    spark.visible = k > 0;
    if (k > 0) spark.scale.set(0.35 + 0.65 * k, 0.35 + 0.65 * k, 0.8 + 0.5 * (1 - k));
    else spark.scale.setScalar(0.001);

    // 轨间电弧：放电的那 70 ms 全灭；之后往叉尖爬，刚开过火爬得快（约 0.3 秒爬完一趟，正好一个射击间隔），闲着慢慢爬
    const live = power && k <= 0;
    if (live) {
      const hotness = Math.max(0, 1 - (since - ARCCHAIN_FORK_TIME) / 0.3);
      phase += dt * (ARCCHAIN_CLIMB_IDLE + (ARCCHAIN_CLIMB_HOT - ARCCHAIN_CLIMB_IDLE) * hotness);
    }
    rejitter -= dt;
    const jolt = rejitter <= 0;
    if (jolt) rejitter = ARCCHAIN_REJITTER;
    for (let i = 0; i < rungs.length; i++) {
      const g = rungs[i];
      // 三道电弧相隔三分之一圈；从轭根重新起的时候后面两道晚一点才出现
      const q = phase - i / rungs.length;
      if (jolt) {
        fold(g, (Math.random() * 2 - 1) * 0.014, (Math.random() * 2 - 1) * 0.35);
        g.lit = Math.random() > 0.12;
      }
      g.root.visible = live && q >= 0 && g.lit;
      g.root.position.z = ROOT_Z - (q - Math.floor(q)) * SPAN;
    }

    // 电荷环：按余弹从前往后熄；刚打完的那一道闪一下。换弹中：旧电容匣是空的，新的装上来（后半程）是满的
    const lit = s.reloading ? ((s.reloadP ?? 0) > 0.5 ? cells.length : 0) : Math.ceil(Math.min(1, Math.max(0, frac)) * cells.length - 1e-6);
    for (let i = 0; i < cells.length; i++) cells[i].visible = i < lit && !(i === lit - 1 && since < 0.09 && !s.reloading);
  };
}

// ───── 回雪环刃 ─────

/**
 * 月牙（XZ 平面，单层面片）：外沿是以原点为圆心、半径 outer 的圆，内沿是圆心偏到 (shift, 0)、半径 inner 的圆——
 * −X 一侧最厚，往 +X 两边收成尖，+X 方向留一个缺口（要求 shift + inner > outer）。和弹体外观的月牙是同一个形状
 * （combat/ProjectileVisuals.ts 的 crescent；那个文件不能多 import，这里各写一份）。
 */
function crescentGeo(outer: number, inner: number, shift: number, seg: number): THREE.BufferGeometry {
  const key = `m${q(outer)}_${q(inner)}_${q(shift)}_${seg}`;
  let g = geoCache.get(key);
  if (g) return g;
  /** 角度 a 方向上内沿到原点的距离 */
  const innerAt = (a: number): number => shift * Math.cos(a) + Math.sqrt(Math.max(0, inner * inner - shift * shift * Math.sin(a) * Math.sin(a)));
  // 两个尖的位置：内沿正好碰到外沿的角度（二分）
  let lo = 0, hi = Math.PI;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (innerAt(mid) > outer) lo = mid;
    else hi = mid;
  }
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= seg; i++) {
    const a = hi + (i / seg) * (Math.PI * 2 - 2 * hi);
    const rIn = i === 0 || i === seg ? outer : Math.min(outer, innerAt(a));
    const cs = Math.cos(a), sn = Math.sin(a);
    pos.push(cs * outer, 0, sn * outer, cs * rIn, 0, sn * rIn);
    if (i < seg) {
      const o = i * 2;
      idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
  }
  g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  geoCache.set(key, g);
  return g;
}

/** 回雪环刃的枪模动画：弩臂松开 / 拉满时往后掠的角度（弧度）、弦扣（推环刃的滑块）松开 / 拉满时的 z */
const GLAIVE_LIMB_REST = 0.3;
const GLAIVE_LIMB_DRAWN = 0.56;
const GLAIVE_NOCK_FRONT = -0.262;
const GLAIVE_NOCK_BACK = -0.115;
/** 架上的环刃：待机 / 刚上架、刚接住时的转速（弧度 / 秒）、上架长出来用多久（秒）、接住后亮一下的十字星芒留多久（秒） */
const GLAIVE_RACK_SPIN = 7;
const GLAIVE_RACK_SPIN_HOT = 40;
const GLAIVE_RACK_POP = 0.16;
const GLAIVE_GLINT_TIME = 0.13;

/**
 * 回雪环刃：臂弩式的发射架——木弩身、冷钢发射轨、轨头的弩轭上两片往后掠的短弩臂（臂梢反曲）、一根元素色的灵弦；
 *   · 架上的环刃（parts.blade）：一大一小两枚月牙拼成的环，浮在轨上的托盘上方慢慢转。掷出后隐去（弩臂弹开、弦扣窜到轨头、弦抖几下），
 *     下一枚从匣里转上来时弦跟着拉满；接住飞回的那一枚时环刃鼓一下、转得飞快，托盘上闪一枚十字星芒（parts.glint）；
 *   · 环刃匣（mag，boltClip 换弹时向上抽出）：一根芯轴串着三枚备用环刃，按弹匣余量一枚枚少下去；
 *   · 照门立柱 + 弩轭上的觇环：开镜时环心落在屏幕中央（aimOffset.y = −0.12），架上的环刃在视线下方。
 * 活动件只靠显隐 / 位置 / 旋转 / 缩放动，材质全是缓存的共享材质：掉落 / 图鉴模型也走这个函数（静止样子 = 弦拉满、环刃在架）。
 */
function buildGlaive(b: Builder, m: GunModel): void {
  const r = b.root;
  /** 环刃的钢（单层面片，双面受光）与刃口的冷白（固定色，不随元素变） */
  const steel = tubeMat(0xdfe6ee);
  const edge = glowMat(0xe8f4ff, true);
  /** 一枚环刃：大月牙 + 反着的小月牙 + 刃口的白线，半径 radius，挂在 parent 下 */
  const crescents = (parent: THREE.Object3D, radius: number): void => {
    const big = new THREE.Mesh(crescentGeo(1, 0.8, 0.3, 28), steel);
    big.scale.setScalar(radius);
    const small = new THREE.Mesh(crescentGeo(1, 0.8, 0.3, 28), steel);
    small.scale.setScalar(radius * 0.5);
    small.rotation.y = Math.PI;
    const rim = new THREE.Mesh(crescentGeo(1.04, 1, 0.06, 28), edge);
    rim.scale.setScalar(radius);
    rim.position.y = 0.0006;
    parent.add(big, small, rim);
  };

  // 弩身（木）、托尾、缠在握把上方的皮带、握把、扳机；两侧钢护板
  b.box(r, b.body, 0.034, 0.036, 0.33, 0, 0.02, -0.105);
  b.box(r, b.body, 0.036, 0.042, 0.02, 0, 0.018, 0.07);
  b.box(r, b.grip, 0.03, 0.036, 0.003, 0, 0.018, 0.0815);
  b.box(r, b.grip, 0.038, 0.04, 0.022, 0, 0.02, 0.028);
  b.pistolGrip(r, b.grip, -0.055, 0.04, 0.1, -0.3);
  b.trigger(r, 0);
  for (const x of [0.0182, -0.0182]) {
    b.box(r, b.accent, 0.003, 0.02, 0.13, x, 0.022, -0.185);
    b.box(r, b.rarity, 0.004, 0.008, 0.14, x, 0.022, -0.05);
  }
  // 发射轨、托盘（环刃浮在它上方）与盘心的灵核（转起来从月牙的缺口里一闪一闪地露出来）
  b.box(r, b.dark, 0.018, 0.008, 0.27, 0, 0.042, -0.13);
  b.cyl(r, b.dark, 0.034, 0.004, 0, 0.048, -0.2, 'y', 12);
  b.cyl(r, b.energyMat, 0.012, 0.004, 0, 0.0505, -0.2, 'y', 8);
  // 弩轭（轨头的横块）+ 前挡片
  b.box(r, b.dark, 0.056, 0.04, 0.036, 0, 0.03, -0.288);
  b.box(r, b.accent, 0.03, 0.024, 0.008, 0, 0.03, -0.31);

  // 两片短弩臂：臂根挂在弩轭两肩，往后掠；臂梢反曲朝前、套一枚稀有度色的弦扣。anim 里绕臂根开合
  interface Limb { root: THREE.Group; sx: number; half: THREE.Mesh }
  const limbs: Limb[] = [];
  /** 臂梢挂弦的点（臂的本地坐标，右臂；左臂 x 取反）、弦的高度 */
  const TIP_X = 0.146, TIP_Z = -0.023, STRING_Y = 0.058;
  const PIVOT_X = 0.022, PIVOT_Z = -0.29;
  for (const sx of [1, -1]) {
    const root = b.group(r, sx * PIVOT_X, 0.05, PIVOT_Z);
    b.box(root, b.dark, 0.022, 0.018, 0.028, sx * 0.008, 0, 0);
    b.box(root, b.accent, 0.1, 0.013, 0.024, sx * 0.05, 0, 0);
    b.box(root, b.accent, 0.055, 0.011, 0.018, sx * 0.122, 0, -0.01, 0, sx * 0.5, 0);
    b.box(root, b.rarity, 0.01, 0.018, 0.01, sx * TIP_X, 0.002, TIP_Z);
    // 灵弦的一半（单位长度，anim 里缩放到实际长度）：元素色，会随能量槽一起脉动
    const half = new THREE.Mesh(boxGeo(1, 0.003, 0.003), b.energyMat);
    r.add(half);
    b.energy.push(half);
    limbs.push({ root, sx, half });
  }
  // 弦扣：推着环刃后沿的小滑块，跟着弦前后走
  const nock = b.group(r, 0, STRING_Y, GLAIVE_NOCK_BACK);
  b.box(nock, b.accent, 0.02, 0.012, 0.01, 0, 0, 0);
  b.box(nock, b.dark, 0.006, 0.008, 0.016, 0.011, 0, -0.008);
  b.box(nock, b.dark, 0.006, 0.008, 0.016, -0.011, 0, -0.008);
  /** 摆弩臂和弦：draw = 0 松开 … 1 拉满；shake = 弦扣额外的前后抖动（米） */
  const pose = (draw: number, shake: number): void => {
    const theta = GLAIVE_LIMB_REST + (GLAIVE_LIMB_DRAWN - GLAIVE_LIMB_REST) * draw;
    const nz = GLAIVE_NOCK_FRONT + (GLAIVE_NOCK_BACK - GLAIVE_NOCK_FRONT) * draw + shake;
    nock.position.z = nz;
    const cs = Math.cos(theta), sn = Math.sin(theta);
    // 臂梢的位置（右臂；绕 Y 转 −θ）
    const tx = PIVOT_X + TIP_X * cs - TIP_Z * sn, tz = PIVOT_Z + TIP_X * sn + TIP_Z * cs;
    const len = Math.hypot(tx, nz - tz);
    for (const limb of limbs) {
      limb.root.rotation.y = -limb.sx * theta;
      // 弦：臂梢 → 弦扣
      limb.half.position.set(limb.sx * tx * 0.5, STRING_Y, (tz + nz) * 0.5);
      limb.half.rotation.y = Math.atan2(-(nz - tz), -limb.sx * tx);
      limb.half.scale.x = len;
    }
  };
  pose(1, 0);

  // 架上的环刃：平躺着浮在托盘上方，绕竖轴转；掷出后隐去，下一枚转上来 / 接住时回来
  const BLADE_Y = 0.066;
  const blade = b.group(r, 0, BLADE_Y, -0.2);
  crescents(blade, 0.07);
  b.box(blade, b.energyMat, 0.022, 0.002, 0.005, -0.052, 0.001, 0);
  // 接住时托盘上闪的十字星芒：平时缩成一点藏着（免得撑大包围盒）
  const glint = b.group(r, 0, BLADE_Y + 0.004, -0.2);
  const star = markMat(0xffffff);
  b.box(glint, star, 0.2, 0.002, 0.005, 0, 0, 0);
  b.box(glint, star, 0.005, 0.002, 0.2, 0, 0, 0);
  b.box(glint, star, 0.012, 0.004, 0.012, 0, 0, 0, 0, Math.PI / 4, 0);
  glint.visible = false;
  glint.scale.setScalar(0.001);

  // 环刃匣（boltClip 换弹时向上抽出）：底盘 + 芯轴 + 三枚错开叠着的备用环刃 + 顶帽
  const clip = b.group(r, 0, 0.05, -0.045);
  b.cyl(clip, b.dark, 0.036, 0.006, 0, 0, 0, 'y', 12);
  b.cyl(clip, b.dark, 0.006, 0.036, 0, 0.018, 0, 'y', 6);
  b.cyl(clip, b.accent, 0.012, 0.004, 0, 0.036, 0, 'y', 8);
  const spares: THREE.Group[] = [];
  for (let i = 0; i < 3; i++) {
    const spare = b.group(clip, 0, 0.008 + i * 0.008, 0);
    spare.rotation.y = 0.9 + i * 2.1;
    crescents(spare, 0.04);
    spares.push(spare);
  }
  m.mag = clip;

  // 照门（立柱）与弩轭上的觇环（实心细圆环、固定的冷白色）：开镜时环心落在屏幕中央（aimOffset.y = −0.12）
  b.box(r, b.dark, 0.008, 0.064, 0.008, 0, 0.078, 0.045);
  b.box(r, b.dark, 0.024, 0.004, 0.008, 0, 0.11, 0.045);
  b.rearNotch(r, 0.12, 0.045, 0.02, 0.012);
  b.box(r, b.accent, 0.004, 0.062, 0.005, 0, 0.081, -0.3);
  const aperture = new THREE.Mesh(torusGeo(0.008, 0.0014, 4, 14), markMat(0xe8f4ff));
  aperture.position.set(0, 0.12, -0.3);
  r.add(aperture);
  // 前托（左手）
  b.box(r, b.grip, 0.04, 0.03, 0.1, 0, -0.012, -0.2);
  m.leftHand = new THREE.Vector3(0, -0.03, -0.2);
  m.muzzle.position.set(0, BLADE_Y, -0.33);
  m.parts = { blade, glint, nock, clip };

  // 动画状态（每个模型实例一份）：弦拉了多少、弦还在抖多少、架上的环刃长出来多少、上一帧距开火多久
  let draw = 1, twang = 0, pop = 1, lastSince = 99;
  m.anim = (s, dt, time) => {
    const out = !!s.bladeOut;
    const since = s.sinceShot;
    const sinceCatch = s.sinceCatch ?? 99;
    const fired = since < lastSince - 1e-4;
    lastSince = since;

    // 弦：出手那一下直接弹到头、抖几下；下一枚上架时拉回来（拉得比松得慢）
    if (fired) {
      draw = 0;
      twang = 1;
    } else {
      const want = out ? 0 : 1;
      draw += (want - draw) * (1 - Math.exp(-dt * (want > draw ? 13 : 40)));
    }
    twang *= Math.exp(-dt * 13);
    pose(draw, twang > 0.02 ? Math.sin(time * 95) * 0.007 * twang : 0);

    // 架上的环刃：不在就藏起来；上架时从托盘上长出来（略微过冲），接住时再鼓一下
    blade.visible = !out;
    pop = out ? 0 : Math.min(1, pop + dt / GLAIVE_RACK_POP);
    const e = 1 - pop;
    const grown = 1 + 0.18 * Math.sin(Math.PI * pop) - e * e;
    const bump = sinceCatch < 0.2 ? 0.2 * Math.sin((Math.PI * sinceCatch) / 0.2) : 0;
    blade.scale.setScalar(Math.max(0.001, grown) * (1 + bump));
    blade.position.y = BLADE_Y - e * 0.012;
    // 转速：刚上架 / 刚接住时飞快，半秒里落回待机
    const hot = Math.max(e, sinceCatch < 0.5 ? 1 - sinceCatch / 0.5 : 0);
    blade.rotation.y -= dt * (GLAIVE_RACK_SPIN + (GLAIVE_RACK_SPIN_HOT - GLAIVE_RACK_SPIN) * hot);

    // 匣里的备用环刃：弹匣余量减去架上那一枚；换弹的后半程（新匣压下来）是满的
    const rounds = Math.round(Math.min(1, Math.max(0, s.ammoFrac ?? 1)) * (spares.length + 1));
    const left = s.reloading && (s.reloadP ?? 0) > 0.5 ? spares.length : rounds - (out ? 0 : 1);
    for (let i = 0; i < spares.length; i++) spares[i].visible = i < left;

    // 接住的十字星芒：一边转一边从大缩小
    const g = sinceCatch < GLAIVE_GLINT_TIME ? 1 - sinceCatch / GLAIVE_GLINT_TIME : 0;
    glint.visible = g > 0;
    if (g > 0) {
      glint.scale.setScalar(0.35 + 0.65 * g);
      glint.rotation.y = time * 11;
    } else {
      glint.scale.setScalar(0.001);
    }
  };
}

// ───── 爆竹钉铳 ─────

/** 爆竹钉铳的枪模动画：鞭炮链一共画几枚、相邻两枚的间距（米）、每发往上窜一下用多久（秒）、送弹口的火星亮多久（秒） */
const CRACKER_BELT_ROUNDS = 10;
const CRACKER_BELT_PITCH = 0.0155;
const CRACKER_BELT_HOP = 0.1;
const CRACKER_FLARE_TIME = 0.06;

/**
 * 爆竹钉铳：朱漆描金的短铳——
 *   · 竹节铳管：三节青竹（节上一圈深色的竹节环），根部铜箍、管口铁箍，管口一截熏黑；第一道竹节上系一段红绸；
 *   · 侧挂的鞭炮弹链（mag，ammoBox 换弹时整串摘下；parts.belt）：从机匣左侧的送弹口垂下来的一挂鞭炮，十枚红纸筒一左一右编在芯绳上。
 *     按弹匣余量从下往上一枚枚少下去；每打一发整串往上窜一下、前后甩起来（parts.chain 是会甩的那一层），送弹口迸一颗火星（parts.flare）；
 *   · 机匣两侧各贴一张斗方（描金的菱形红纸），顶上左后方夹着一截火绳、绳头一点元素色的火（能量槽，会脉动）；
 *   · 短托尾挂一枚金结红穗（parts.tassel），开火时跟着晃；
 *   · 照门（双柱）+ 竹节上的准星（柱顶描金）：开镜时准星顶落在屏幕中央（aimOffset.y = −0.1），其余部件都在视线下方。
 * 活动件只靠显隐 / 位置 / 旋转 / 缩放动，材质全是缓存的共享材质：掉落 / 图鉴模型也走这个函数（静止样子 = 整挂鞭炮垂着）。
 */
function buildFirecracker(b: Builder, m: GunModel): void {
  const r = b.root;
  const bamboo = solidMat(0x7d9a3c, 0.05, 0.65);
  const node = solidMat(0x4c6626, 0.05, 0.7);
  const soot = solidMat(0x2f3320, 0.1, 0.8);
  const paper = solidMat(0xd4261c, 0, 0.85);
  const lacquer = solidMat(0x6e1c18, 0.3, 0.45);
  const cord = solidMat(0xb89a6a, 0, 0.9);
  const gold = markMat(0xffd27a);

  // 机匣（朱漆）、描金的顶盖与前后箍、短托（两根木梁 + 托尾）、握把、扳机
  b.box(r, b.body, 0.05, 0.062, 0.22, 0, 0.036, -0.06);
  b.box(r, lacquer, 0.034, 0.008, 0.2, 0, 0.071, -0.06);
  b.box(r, b.accent, 0.003, 0.009, 0.2, 0.0165, 0.071, -0.06);
  b.box(r, b.accent, 0.003, 0.009, 0.2, -0.0165, 0.071, -0.06);
  b.box(r, b.accent, 0.053, 0.065, 0.01, 0, 0.036, -0.166);
  // 后箍只描两侧和顶上三条边：机匣的后脸留着朱漆（开镜时它就在眼前，整面金的会抢准星）
  b.box(r, b.accent, 0.003, 0.065, 0.01, 0.0255, 0.036, 0.046);
  b.box(r, b.accent, 0.003, 0.065, 0.01, -0.0255, 0.036, 0.046);
  b.box(r, b.accent, 0.053, 0.003, 0.01, 0, 0.0675, 0.046);
  b.box(r, b.grip, 0.012, 0.012, 0.13, 0.018, 0.03, 0.12);
  b.box(r, b.grip, 0.012, 0.012, 0.13, -0.018, 0.03, 0.12);
  b.box(r, b.grip, 0.05, 0.06, 0.02, 0, 0.016, 0.19);
  b.box(r, b.accent, 0.052, 0.004, 0.022, 0, 0.047, 0.19);
  b.pistolGrip(r, b.grip);
  b.trigger(r);
  // 斗方：机匣两侧各一张描金的菱形红纸（在鞭炮链后面一点，第一人称看得见左边那张）
  for (const x of [0.0258, -0.0258]) {
    b.box(r, b.accent, 0.002, 0.03, 0.03, x, 0.036, 0.008, Math.PI / 4);
    b.box(r, paper, 0.0026, 0.021, 0.021, x, 0.036, 0.008, Math.PI / 4);
    b.box(r, b.rarity, 0.004, 0.006, 0.17, x * 1.05, 0.0625, -0.06);
  }

  // 竹节铳管：根部铜箍 → 三节青竹（每节往前略收）→ 管口熏黑的一截 + 铁箍；节与节之间一圈深色的竹节环
  const BY = 0.042;
  b.cyl(r, b.accent, 0.0245, 0.022, 0, BY, -0.181, 'z', 10);
  const joints = [-0.192, -0.276, -0.36, -0.44];
  for (let i = 0; i < 3; i++) {
    const z0 = joints[i], z1 = joints[i + 1];
    b.cyl(r, bamboo, 0.02 - i * 0.0004, z0 - z1, 0, BY, (z0 + z1) / 2, 'z', 10, 0.0188 - i * 0.0004);
    if (i > 0) {
      b.cyl(r, node, 0.0222, 0.007, 0, BY, z0, 'z', 10);
      b.cyl(r, bamboo, 0.0212, 0.003, 0, BY, z0 + 0.005, 'z', 10);
    }
  }
  b.cyl(r, soot, 0.0192, 0.03, 0, BY, -0.428, 'z', 10);
  b.cyl(r, b.dark, 0.0218, 0.018, 0, BY, -0.451, 'z', 10);
  b.cyl(r, markMat(0x0c0807), 0.0125, 0.002, 0, BY, -0.4605, 'z', 8);
  // 第一道竹节上系的红绸：绕一圈，垂下两条
  b.cyl(r, paper, 0.0228, 0.006, 0, BY, -0.268, 'z', 10);
  b.box(r, paper, 0.003, 0.034, 0.008, -0.021, BY - 0.02, -0.268, 0, 0, 0.22);
  b.box(r, paper, 0.003, 0.026, 0.007, -0.019, BY - 0.017, -0.262, 0.25, 0, -0.1);

  // 送弹口（机匣左侧）：铁框 + 铜唇；口上迸的火星平时藏着
  b.box(r, b.dark, 0.008, 0.026, 0.04, -0.027, 0.03, -0.08);
  b.box(r, b.accent, 0.01, 0.005, 0.044, -0.028, 0.044, -0.08);
  const flare = b.group(r, -0.034, 0.03, -0.08);
  b.box(flare, gold, 0.004, 0.03, 0.004, 0, 0, 0, 0, 0, 0.5);
  b.box(flare, gold, 0.004, 0.03, 0.004, 0, 0, 0, 0, 0, -0.9);
  b.box(flare, gold, 0.004, 0.004, 0.03, 0, 0, 0, 0.4, 0, 0);
  flare.visible = false;

  // 侧挂的鞭炮弹链（ammoBox 换弹时整串摘下）：挂钩不动；chain 这一层会甩——芯绳 + 十枚一左一右编上去的红纸筒（两头金箍、朝里一截引线）
  const belt = b.group(r, -0.04, 0.012, -0.08);
  b.box(belt, b.dark, 0.006, 0.02, 0.01, 0.012, 0.012, 0);
  const chain = b.group(belt, 0, 0, 0);
  const string = b.box(chain, cord, 0.003, 1, 0.003, 0, 0, 0);
  const rounds: THREE.Group[] = [];
  for (let i = 0; i < CRACKER_BELT_ROUNDS; i++) {
    const side = i % 2 === 0 ? 1 : -1;
    const g = b.group(chain, -0.007, -0.01 - i * CRACKER_BELT_PITCH, side * 0.004);
    // 一枚朝前外、一枚朝后外，略往下垂：从后面看是一串人字
    g.rotation.set(0, side * 0.75, 0.22);
    b.cyl(g, paper, 0.0085, 0.032, -0.006, 0, 0, 'x', 7);
    b.cyl(g, b.accent, 0.0092, 0.004, -0.02, 0, 0, 'x', 7);
    b.cyl(g, b.accent, 0.0092, 0.004, 0.008, 0, 0, 'x', 7);
    b.box(g, cord, 0.008, 0.002, 0.002, 0.014, 0, 0);
    rounds.push(g);
  }
  /** 芯绳垂到第 n 枚为止 */
  const hang = (n: number): void => {
    const len = 0.012 + Math.max(0, n) * CRACKER_BELT_PITCH;
    string.scale.y = len;
    string.position.y = -len / 2;
  };
  hang(CRACKER_BELT_ROUNDS);
  m.mag = belt;

  // 火绳：从机匣左侧绕上来夹在顶盖左后方，绳头一点火（元素色的能量槽，第一人称里会脉动）；左侧顶盖下一道引线槽
  b.box(r, cord, 0.003, 0.032, 0.003, -0.0262, 0.058, -0.03, 0, 0, -0.12);
  b.box(r, b.accent, 0.008, 0.006, 0.01, -0.022, 0.076, -0.03);
  b.box(r, b.energyMat, 0.006, 0.006, 0.007, -0.021, 0.081, -0.03);
  b.box(r, b.energyMat, 0.003, 0.005, 0.07, -0.0258, 0.0625 - 0.008, -0.125);

  // 照门（底座 + 双柱）与竹节上的准星（柱顶描金）：开镜时柱顶落在屏幕中央（aimOffset.y = −0.1）
  b.box(r, b.dark, 0.022, 0.009, 0.014, 0, 0.0795, 0.03);
  b.rearNotch(r, 0.092, 0.03, 0.016, 0.012);
  b.box(r, b.dark, 0.005, 0.03, 0.008, 0, 0.079, -0.36);
  b.box(r, gold, 0.005, 0.006, 0.008, 0, 0.097, -0.36);

  // 前握（左手）：竖着的一截竹筒，铜托连在铳管下。放在第二节竹子下面（离侧挂的鞭炮链远一点，左前臂不从链子里穿过去）
  b.box(r, b.accent, 0.014, 0.014, 0.03, 0, 0.02, -0.3);
  b.cyl(r, bamboo, 0.0145, 0.05, 0, -0.008, -0.3, 'y', 8, 0.0135);
  b.cyl(r, node, 0.0158, 0.005, 0, -0.012, -0.3, 'y', 8);
  m.leftHand = new THREE.Vector3(0, -0.01, -0.3);

  // 托尾的金结红穗：金结（菱形）、一截绳、金帽、红穗；anim 里绕挂点晃
  const tassel = b.group(r, 0, -0.014, 0.19);
  b.box(tassel, b.accent, 0.016, 0.016, 0.005, 0, -0.008, 0, 0, 0, Math.PI / 4);
  b.box(tassel, paper, 0.003, 0.016, 0.003, 0, -0.024, 0);
  b.box(tassel, b.accent, 0.012, 0.007, 0.012, 0, -0.034, 0);
  b.box(tassel, paper, 0.01, 0.044, 0.01, 0, -0.059, 0);

  m.muzzle.position.set(0, BY, -0.465);
  m.parts = { belt, chain, flare, tassel };

  // 动画状态（每个模型实例一份）：上一帧距开火多久、这一发往上窜到哪儿了、鞭炮链前后 / 左右甩的角度与角速度、红穗晃的角度与角速度
  let lastSince = 99, hop = 0, swing = 0, swingV = 0, sway = 0, swayV = 0, dangle = 0, dangleV = 0;
  m.anim = (s, dtIn, time) => {
    // 弹簧按小步长积分：掉帧时钳住，暂停 / 非法的 dt 当 0
    const dt = dtIn > 0 ? Math.min(0.033, dtIn) : 0;
    const since = s.sinceShot;
    const fired = since < lastSince - 1e-4;
    lastSince = since;

    // 弹链按弹匣余量从下往上少下去；换弹的后半程（新的一挂挂上来）是满的
    const frac = Math.min(1, Math.max(0, s.ammoFrac ?? 1));
    const left = s.reloading && (s.reloadP ?? 0) > 0.5 ? rounds.length : Math.ceil(frac * rounds.length - 1e-6);
    for (let i = 0; i < rounds.length; i++) rounds[i].visible = i < left;
    hang(left);

    // 每发：整串往上窜一下（送弹），前后甩一下、左右带一点；红穗跟着一抖
    if (fired) {
      hop = 1;
      swingV += 6;
      swayV += (Math.random() * 2 - 1) * 3;
      dangleV += 5;
    }
    hop = Math.max(0, hop - dt / CRACKER_BELT_HOP);
    chain.position.y = Math.sin(Math.PI * hop) * CRACKER_BELT_PITCH * 0.7;
    // 两根阻尼弹簧（钟摆）：前后甩得大、左右只是带一下；闲着的时候慢慢荡
    swingV += (-70 * swing - 6 * swingV) * dt;
    swing = Math.min(0.55, Math.max(-0.55, swing + swingV * dt));
    swayV += (-60 * sway - 5 * swayV) * dt;
    sway = Math.min(0.3, Math.max(-0.3, sway + swayV * dt));
    chain.rotation.x = swing + Math.sin(time * 1.9) * 0.025;
    chain.rotation.z = sway + Math.sin(time * 1.3 + 1) * 0.02;
    dangleV += (-38 * dangle - 3.5 * dangleV) * dt;
    dangle = Math.min(0.7, Math.max(-0.7, dangle + dangleV * dt));
    tassel.rotation.x = dangle + Math.sin(time * 1.6) * 0.04;
    tassel.rotation.z = Math.sin(time * 1.1 + 2) * 0.03 - sway * 0.5;

    // 送弹口的火星：开火后亮 60 ms，每发转一个角度、从大缩小
    const k = since < CRACKER_FLARE_TIME && left > 0 ? 1 - since / CRACKER_FLARE_TIME : 0;
    flare.visible = k > 0;
    if (k > 0) {
      if (fired) flare.rotation.x = Math.random() * Math.PI;
      flare.scale.setScalar(0.4 + 0.6 * k);
    }
  };
}

// ───── 逐日机铳 ─────

/** 逐日机铳的枪模动画：散热片过载时掀开的角度（弧度；鸥翼式，从贴着机匣侧面掀到往外上方）、没过载时随热度微张的比例（占全开的几成） */
const SUN_FIN_OPEN = 1.85;
const SUN_FIN_WARM = 0.16;
/** 散热片的弹簧：劲度 / 阻尼（欠阻尼，弹开、合上都带一点过冲） */
const SUN_FIN_STIFF = 260;
const SUN_FIN_DAMP = 17;
/** 过载时枪口那一轮日芒亮多久（秒）；每发后坐的那根枪管往后缩多少（米）；日轮瞄具一圈几道日芒 */
const SUN_BURST_TIME = 0.055;
const SUN_BARREL_KICK = 0.014;
const SUN_RAYS = 8;
/** 枪管热套的颜色：冷铁（几乎不亮）→ 暗红 → 橙红 → 亮金，按热度分段线性 */
const SUN_HEAT_STOPS: readonly (readonly [number, number])[] = [[0, 0x2a0f0a], [0.35, 0x9a1f0c], [0.7, 0xff5a14], [1, 0xffc23a]];
const _sunHi = new THREE.Color();

/**
 * 枪口日芒的材质参数：加法、不写深度、双面一遍画完（forceSinglePass：加法两面叠加与先后无关，不必背面、正面各画一遍）。
 * 每把枪各 new 一份（逐帧改 opacity，放 ownedMats 随模型释放），另有一份常驻的同参数材质见 {@link sunRayKeeper}
 */
const SUN_RAY_MAT = {
  color: 0xffe6a0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, forceSinglePass: true,
} as const;
/** 日芒预热最多占几次 anim（没有渲染器来画的环境——测试、图鉴——到数就不再等） */
const SUN_WARM_CALLS = 30;

/**
 * 日芒那一档着色器变体（半透明、加法、不受光的 basic）的常驻件：整把枪别的材质都是不透明的，日芒又只在过载开火时才亮，
 * 这个变体平时没人编译，要到第一次过载的那一发才现编（连射中卡一下）；每把枪独享的那份材质随模型释放，程序跟着销毁，下一把又来一遍。
 * 所以日芒组里放一枚用这份常驻材质的小片（永远全透明、不参与视锥剔除）：枪刚拿上手的头几帧让日芒组以全透明画出来（buildSunchaser 的 anim），
 * 着色器就在拿枪的那一下、按真实的渲染状态编好；这份材质永不释放，程序一直有人引用，之后再拿到逐日机铳直接命中缓存
 */
function sunRayKeeper(): THREE.MeshBasicMaterial {
  const key = 'sunray';
  let m = matCache.get(key) as THREE.MeshBasicMaterial | undefined;
  if (!m) {
    m = new THREE.MeshBasicMaterial({ ...SUN_RAY_MAT, opacity: 0 });
    matCache.set(key, m);
  }
  return m;
}

/** 热度 heat（0..1；非法值按 0）对应的热套颜色，写进 out（线性空间） */
export function sunHeatColor(heat: number, out: THREE.Color): THREE.Color {
  const h = heat > 0 ? Math.min(1, heat) : 0;
  for (let i = 1; i < SUN_HEAT_STOPS.length; i++) {
    const [h1, c1] = SUN_HEAT_STOPS[i];
    if (h > h1) continue;
    const [h0, c0] = SUN_HEAT_STOPS[i - 1];
    return out.setHex(c0).lerp(_sunHi.setHex(c1), (h - h0) / (h1 - h0));
  }
  return out.setHex(SUN_HEAT_STOPS[SUN_HEAT_STOPS.length - 1][1]);
}

/**
 * 逐日机铳：暗铜鎏金的三管短机铳——
 *   · 三根并列的枪管（parts.glow 这一组；每根自己一个子组）：钢管外面套一截热套（独享材质，按热度从暗红烧到亮金，每发再亮一下），
 *     热套上四道深色散热肋把亮光切成一格一格；鎏金的喇叭口。每发轮着一根往后缩一下（左 → 中 → 右）；
 *   · 两侧散热片（parts.finL / finR，鸥翼式：铰在机匣上沿）：冷枪贴着机匣侧面，随热度微微张开，过载时「啪」地掀到往外上方（弹簧带过冲、
 *     每发跟着抖一下），露出机匣侧面烧亮的格栅；回落时合上。片上四道透光槽和格栅是同一份独享材质，跟着热度亮；
 *   · 顶部日轮瞄具（按名字保留程序化的 'sight' 组）：觇环外一圈八道日芒，随热度一道道点亮（枪上的热度表），过载全亮；
 *     开镜时环心落在屏幕中央（aimOffset.y = −0.115），前面管箍上的准星环同高；散热片掀开也在视线下方、两侧；
 *   · 枪口的一轮日芒（parts.burst）：过载时每发亮 55 ms 的日轮 + 十二道长短相间的尖芒，每发转一个角度、一边变大一边淡掉——
 *     过载的「枪口焰」（定义里的 flash 仍是那一小团火，日芒叠在它外面）；平时缩成一点藏着，免得撑大包围盒；
 *   · 下挂弹鼓（mag，magazine 换弹时向下卸）：七十发的鼓，左面一枚鎏金的日纹转盘（parts.key）每发转一格。
 * 独享材质三份（热套 / 格栅与透光槽 / 日芒）放在 ownedMats，随第一人称模型释放；掉落 / 图鉴模型也走这个函数、没人调 anim：
 * 静止样子 = 冷枪（热套暗、散热片合着、日芒藏着），那三份小材质跟着模型一起被回收，不占共享缓存。
 */
function buildSunchaser(b: Builder, m: GunModel): void {
  const r = b.root;
  const steel = solidMat(0x2b2724, 0.75, 0.38);
  const bore = markMat(0x0c0807);
  const lit = markMat(0xffd76a);
  const heatMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const ventMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  const rayMat = new THREE.MeshBasicMaterial({ ...SUN_RAY_MAT, opacity: 1 });
  sunHeatColor(0, heatMat.color);
  sunHeatColor(0, ventMat.color).multiplyScalar(0.8);
  m.ownedMats = [heatMat, ventMat, rayMat];

  // 机匣（暗铜）、深色顶板与鎏金脊、后挡板、短托与托底、握把、扳机
  b.box(r, b.body, 0.07, 0.082, 0.3, 0, 0.035, -0.05);
  b.box(r, b.dark, 0.05, 0.004, 0.27, 0, 0.078, -0.05);
  b.box(r, b.accent, 0.02, 0.004, 0.19, 0, 0.081, -0.075);
  b.box(r, b.dark, 0.072, 0.084, 0.008, 0, 0.035, 0.102);
  b.box(r, b.body, 0.04, 0.05, 0.11, 0, 0.022, 0.158);
  b.box(r, b.grip, 0.05, 0.075, 0.016, 0, 0.018, 0.22);
  // 托底只在后脸描一道金线：托顶不贴金（开镜时它就在眼皮底下，一整条金的会抢准星）
  b.box(r, b.accent, 0.052, 0.006, 0.003, 0, 0.03, 0.2285);
  b.pistolGrip(r, b.grip, -0.056, 0.045, 0.11, -0.3);
  b.trigger(r, 0);
  for (const sx of [1, -1]) {
    // 机匣后段两侧的日纹：元素色的环（能量槽）套着一枚鎏金圆片；顶板两边各一条稀有度条
    b.cyl(r, b.energyMat, 0.016, 0.002, sx * 0.0355, 0.036, 0.066, 'x', 10);
    b.cyl(r, b.accent, 0.011, 0.004, sx * 0.0355, 0.036, 0.066, 'x', 8);
    b.box(r, b.rarity, 0.004, 0.005, 0.2, sx * 0.027, 0.0805, -0.06);
    // 散热片底下的格栅：六道竖槽，跟着热度亮（冷枪时几乎是黑的）
    for (let i = 0; i < 6; i++) b.box(r, ventMat, 0.003, 0.04, 0.012, sx * 0.0345, 0.042, -0.15 + i * 0.03);
  }
  b.box(r, b.energyMat, 0.006, 0.003, 0.04, 0, 0.0835, -0.15);

  // 管座与鎏金箍；三根并列的枪管（每根一个子组，轮流后坐）：钢管、热套、四道散热肋、喇叭口、膛口
  b.box(r, b.dark, 0.086, 0.04, 0.03, 0, 0.045, -0.213);
  b.box(r, b.accent, 0.09, 0.044, 0.006, 0, 0.045, -0.201);
  const glow = b.group(r, 0, 0.045, 0);
  const tubes: THREE.Group[] = [];
  for (const x of [-0.026, 0, 0.026]) {
    const tube = b.group(glow, x, 0, 0);
    b.cyl(tube, steel, 0.0105, 0.25, 0, 0, -0.35, 'z', 8);
    b.cyl(tube, heatMat, 0.0128, 0.13, 0, 0, -0.325, 'z', 8);
    for (let k = 0; k < 4; k++) b.cyl(tube, b.dark, 0.0146, 0.007, 0, 0, -0.27 - k * 0.0365, 'z', 8);
    b.cyl(tube, b.accent, 0.0125, 0.024, 0, 0, -0.466, 'z', 8, 0.015);
    b.cyl(tube, bore, 0.0085, 0.002, 0, 0, -0.4785, 'z', 8);
    tubes.push(tube);
  }
  // 前管箍（不跟着后坐）：上下两条 + 两侧夹板
  b.box(r, b.body, 0.09, 0.007, 0.022, 0, 0.0265, -0.425);
  b.box(r, b.body, 0.09, 0.006, 0.022, 0, 0.063, -0.425);
  for (const sx of [1, -1]) b.box(r, b.body, 0.006, 0.0425, 0.022, sx * 0.045, 0.0448, -0.425);

  // 两侧散热片（鸥翼式）：铰轴在机匣上沿，片身朝下贴着侧面；外面五道百叶肋、下沿描金，四道透光槽（和格栅同一份材质）
  const finL = b.group(r, -0.0365, 0.076, -0.075);
  const finR = b.group(r, 0.0365, 0.076, -0.075);
  for (const [fin, sx] of [[finL, -1], [finR, 1]] as const) {
    b.cyl(fin, b.accent, 0.004, 0.2, 0, 0, 0, 'z', 6);
    b.box(fin, b.dark, 0.004, 0.056, 0.19, sx * 0.0035, -0.03, 0);
    b.box(fin, b.accent, 0.005, 0.006, 0.19, sx * 0.0035, -0.058, 0);
    for (let i = 0; i < 5; i++) b.box(fin, b.body, 0.006, 0.04, 0.008, sx * 0.0045, -0.03, -0.072 + i * 0.036);
    for (let i = 0; i < 4; i++) b.box(fin, ventMat, 0.0046, 0.036, 0.01, sx * 0.0035, -0.03, -0.054 + i * 0.036);
  }

  // 日轮瞄具：立柱托着觇环（固定的金色、自发光：暗处开镜也看得见），环外一圈八道鎏金日芒；每道外面套一片亮的，anim 按热度一道道点亮。
  // 开镜时环心落在屏幕中央（aimOffset.y = −0.115）；按名字保留程序化（PROCEDURAL_PARTS）
  const sight = b.group(r, 0, 0, 0);
  sight.name = 'sight';
  b.box(sight, b.dark, 0.01, 0.019, 0.01, 0, 0.0895, 0.03);
  const aperture = new THREE.Mesh(torusGeo(0.016, 0.002, 5, 20), markMat(0xd9a441));
  aperture.position.set(0, 0.115, 0.03);
  sight.add(aperture);
  /** 点亮的日芒：下标 0 在正上方偏右，顺时针（从枪后面看）一道道往下排 */
  const rays: THREE.Mesh[] = [];
  for (let i = 0; i < SUN_RAYS; i++) {
    const a = Math.PI / 2 - ((i + 0.5) / SUN_RAYS) * Math.PI * 2;
    const x = Math.cos(a) * 0.0235, y = 0.115 + Math.sin(a) * 0.0235;
    b.box(sight, b.accent, 0.0035, 0.009, 0.004, x, y, 0.03, 0, 0, a - Math.PI / 2);
    const ray = b.box(sight, lit, 0.0043, 0.0098, 0.0046, x, y, 0.03, 0, 0, a - Math.PI / 2);
    ray.visible = false;
    rays.push(ray);
  }
  // 准星：前管箍上的细柱 + 和觇环同高的小金环
  b.box(r, b.dark, 0.004, 0.0435, 0.005, 0, 0.0877, -0.425);
  const bead = new THREE.Mesh(torusGeo(0.005, 0.0012, 4, 12), markMat(0xd9a441));
  bead.position.set(0, 0.115, -0.425);
  r.add(bead);

  // 下挂弹鼓（magazine 换弹时向下卸）：供弹塔、鼓身、两道金箍；左面的日纹转盘每发转一格
  const mag = b.group(r, 0, -0.004, -0.12);
  b.box(mag, b.dark, 0.034, 0.03, 0.05, 0, -0.012, 0);
  b.cyl(mag, b.dark, 0.044, 0.046, 0, -0.066, 0, 'x', 14);
  b.cyl(mag, b.accent, 0.0455, 0.005, 0.0235, -0.066, 0, 'x', 14);
  b.cyl(mag, b.accent, 0.0455, 0.005, -0.0235, -0.066, 0, 'x', 14);
  b.cyl(mag, b.accent, 0.011, 0.004, 0.0245, -0.066, 0, 'x', 8);
  const key = b.group(mag, -0.0245, -0.066, 0);
  b.cyl(key, b.accent, 0.011, 0.004, 0, 0, 0, 'x', 8);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    b.box(key, b.accent, 0.003, 0.004, 0.02, 0, Math.sin(a) * 0.022, Math.cos(a) * 0.022, -a);
  }
  m.mag = mag;

  // 护木（左手）：裹皮的木托，两头鎏金箍，后面一截下轨连着机匣
  b.box(r, b.dark, 0.03, 0.012, 0.06, 0, 0.006, -0.22);
  b.box(r, b.grip, 0.078, 0.028, 0.13, 0, 0.014, -0.31);
  b.box(r, b.accent, 0.08, 0.03, 0.006, 0, 0.014, -0.247);
  b.box(r, b.accent, 0.08, 0.03, 0.006, 0, 0.014, -0.373);
  m.leftHand = new THREE.Vector3(0, -0.012, -0.31);
  m.muzzle.position.set(0, 0.045, -0.48);

  // 枪口的一轮日芒：日轮（一枚薄圆片）+ 十二道长短相间的尖芒，都在垂直于枪管的平面里；平时缩成一点藏着
  const burst = b.group(r, 0, 0.045, -0.482);
  b.cyl(burst, rayMat, 0.014, 0.0006, 0, 0, 0, 'z', 12);
  for (let i = 0; i < 12; i++) {
    const spike = b.group(burst, 0, 0, 0);
    spike.rotation.z = (i / 12) * Math.PI * 2;
    const len = i % 2 === 0 ? 0.075 : 0.042;
    b.cyl(spike, rayMat, 0.0002, len, 0, 0.016 + len / 2, 0, 'y', 4, 0.0036);
  }
  // 着色器预热 / 常驻的那一小片（见 sunRayKeeper）：全透明、不剔除；它真的被画到的那一帧记下「编好了」
  const keeper = b.cyl(burst, sunRayKeeper(), 0.004, 0.0006, 0, 0, 0, 'z', 12);
  keeper.frustumCulled = false;
  let warmed = false, warmCalls = 0;
  keeper.onBeforeRender = () => {
    warmed = true;
  };
  burst.visible = false;
  burst.scale.setScalar(0.001);

  m.parts = { finL, finR, glow, sight, burst, key };

  // 动画状态（每个模型实例一份）：上一帧距开火多久、下一发轮到哪根枪管、三根枪管各自后坐到哪儿、散热片张开的程度与速度、转盘转到哪儿 / 要转到哪儿
  let lastSince = 99, turn = 0, open = 0, openV = 0, keyAngle = 0, keyTarget = 0;
  const kicks = [0, 0, 0];
  m.anim = (s, dtIn, time) => {
    // 弹簧按小步长积分：掉帧时钳住，暂停 / 非法的 dt 当 0
    const dt = dtIn > 0 ? Math.min(0.033, dtIn) : 0;
    const heat = s.heat !== undefined && s.heat > 0 ? Math.min(1, s.heat) : 0;
    const od = !!s.overdrive;
    const since = Number.isFinite(s.sinceShot) ? s.sinceShot : 99;
    const fired = since < lastSince - 1e-4;
    lastSince = since;
    /** 刚开过火的那 60 ms：1 → 0 */
    const pulse = since >= 0 && since < 0.06 ? 1 - since / 0.06 : 0;

    // 三根枪管轮流后坐，弹鼓的转盘转一格
    if (fired) {
      kicks[turn] = 1;
      turn = (turn + 1) % tubes.length;
      keyTarget += Math.PI / 5;
    }
    const decay = Math.exp(-dt * 26);
    for (let i = 0; i < tubes.length; i++) {
      kicks[i] *= decay;
      tubes[i].position.z = kicks[i] * SUN_BARREL_KICK;
    }
    keyAngle += (keyTarget - keyAngle) * (1 - Math.exp(-dt * 30));
    key.rotation.x = keyAngle;

    // 热套 / 格栅：颜色跟热度，每发再亮一下；过载时整体更亮、带一点火苗似的抖
    sunHeatColor(heat, heatMat.color).multiplyScalar(od ? 1.2 + 0.12 * Math.sin(time * 38) + 0.2 * pulse : 1 + 0.3 * pulse * heat);
    sunHeatColor(heat, ventMat.color).multiplyScalar(od ? 0.95 + 0.15 * Math.sin(time * 31 + 1) : 0.8);

    // 散热片：过载全开，否则随热度微张；阻尼弹簧（弹开 / 合上都带过冲），合到底轻轻弹一下
    const want = od ? 1 : SUN_FIN_WARM * heat;
    openV += (SUN_FIN_STIFF * (want - open) - SUN_FIN_DAMP * openV) * dt;
    open += openV * dt;
    if (open < 0) {
      open = 0;
      if (openV < 0) openV = -openV * 0.3;
    }
    const angle = open * SUN_FIN_OPEN + (od ? 0.04 * pulse : 0);
    finR.rotation.z = angle;
    finL.rotation.z = -angle;

    // 日轮瞄具的日芒：按热度一道道点亮（枪上的热度表），过载全亮
    const litN = od ? rays.length : Math.floor(heat * rays.length + 1e-6);
    for (let i = 0; i < rays.length; i++) rays[i].visible = i < litN;

    // 枪口的日芒：只在过载时亮，每发转一个角度、一边变大一边淡掉；开镜时缩小一半（别盖住准星）
    const k = od && since >= 0 && since < SUN_BURST_TIME ? 1 - since / SUN_BURST_TIME : 0;
    // 预热：刚拿上手、日芒还没被画过时，让它以全透明、缩成一点的样子留在画面里，直到真的画过一帧（着色器在这时编好，见 sunRayKeeper）
    const warming = !warmed && warmCalls < SUN_WARM_CALLS;
    if (warming) warmCalls++;
    burst.visible = k > 0 || warming;
    if (k > 0) {
      if (fired) burst.rotation.z = Math.random() * Math.PI * 2;
      const aim = s.aimT > 0 ? Math.min(1, s.aimT) : 0;
      const size = (0.6 + 0.55 * (1 - k)) * (1 - 0.5 * aim);
      burst.scale.set(size, size, 1);
      rayMat.opacity = Math.min(1, 0.25 + k);
    } else {
      burst.scale.setScalar(0.001);
      if (warming) rayMat.opacity = 0;
    }
  };
}

const BUILDERS: Record<string, (b: Builder, m: GunModel) => void> = {
  revolver: buildRevolver,
  smg: buildSmg,
  rifle: buildRifle,
  burst: buildBurst,
  shotgun: buildShotgun,
  sniper: buildSniper,
  launcher: buildLauncher,
  crossbow: buildCrossbow,
  beam: buildBeam,
  minigun: buildMinigun,
  swarm: buildSwarm,
  flamer: buildFlamer,
  stormpod: buildStormpod,
  magmashot: buildMagmashot,
  trinity: buildTrinity,
  railgun: buildRailgun,
  lantern: buildLantern,
  demon_blade: (b) => bladeGun(b),
  arcchain: buildArcchain,
  glaive: buildGlaive,
  firecracker: buildFirecracker,
  sunchaser: buildSunchaser,
};

/** 碎刃的静态整刀：刀身轴（模型 +Y）转到枪模约定的 −Z，刃口朝下 */
function bladeGun(b: Builder): GunModel {
  const model = buildDemonBlade(false);
  model.root.rotation.set(-Math.PI / 2, 0, Math.PI / 2);
  b.root.add(model.root);
  const gun = blankModel(b);
  gun.blade = model;
  return gun;
}

/**
 * 调整弩弦：t = 1 为上弦（弦拉到扳机处），t = 0 为松弦（弦贴近弓臂）。
 */
export function setCrossbowString(m: GunModel, t: number): void {
  if (!m.stringHalves || !m.stringTip) return;
  const tip = m.stringTip;
  const nockZ = tip.z + (-0.1 - tip.z) * t;
  const dz = tip.z - nockZ;
  const len = Math.hypot(tip.x, dz);
  const ang = Math.atan2(-dz, tip.x);
  const [sl, sr] = m.stringHalves;
  sr.position.set(tip.x * 0.5, tip.y, (tip.z + nockZ) * 0.5);
  sr.rotation.set(0, ang, 0);
  sr.scale.set(len, 1, 1);
  sl.position.set(-tip.x * 0.5, tip.y, (tip.z + nockZ) * 0.5);
  sl.rotation.set(0, -ang, 0);
  sl.scale.set(len, 1, 1);
}

/** 美术枪模雕刻纹路的自发光强度（按稀有度；Unity WeaponTint.Glow） */
export const ART_GLOW: Record<Rarity, number> = { 0: 0.5, 1: 0.8, 2: 1.1, 3: 1.5, 4: 2.0 };
/** 美术材质的自发光基准（Unity M_Weapon_* 的 _EmissionColor = 1.6 白；WeaponTint.MaterialBase） */
export const ART_GLOW_BASE = 1.6;

/**
 * 纹路发光色（Unity WeaponTint）：有元素 = 元素色 × 稀有度亮度 × 1.6；无元素 = 保留美术原样的白色纹路（1.6 白，不随稀有度）。
 * 网页原来无元素时用稀有度色——Unity 改成保留美术白纹，「不改普通枪的观感」。
 */
export function weaponGlowColor(element: Element, rarity: Rarity, out = new THREE.Color()): THREE.Color {
  if (element === 'none') return out.setRGB(ART_GLOW_BASE, ART_GLOW_BASE, ART_GLOW_BASE);
  return out.setHex(ELEMENT_COLORS[element]).multiplyScalar(ART_GLOW[rarity] * ART_GLOW_BASE);
}

/** 构建一把枪（第一人称与掉落共用） */
export function buildGunModel(defId: string, rarity: Rarity, element: Element, opts: { art?: boolean } = {}): GunModel {
  const def = getWeaponDef(defId);
  // 新画风的独立模型（weapons/styled）：读完了就整把用它；没读完先用下面的程序化枪模，读完后调用方原地换上
  const styled = opts.art === false ? null : styledGunModel(def.id, rarity, element);
  if (styled) return styled;
  const pal = PALETTES[def.id] ?? PALETTES.rifle;
  const b = new Builder(pal, rarity, element);
  const m = blankModel(b);
  (BUILDERS[def.id] ?? buildRifle)(b, m);
  b.root.name = `gun:${def.id}`;
  // 美术资产（art/pipeline 发布的刚体部件资产）：按部件挂到程序化节点上，活动部件照旧由程序动画驱动；
  // 资产缺失 / 未加载完 / ?classic 时保留程序化枪模
  const asset = opts.art === false ? null : AssetLibrary.findBound('weapon', def.id);
  const art = asset ? attachRigidParts(b.root, asset, PROCEDURAL_PARTS) : null;
  if (art?.emissive) {
    // 雕刻纹路发光（Unity WeaponTint）：元素色 × 稀有度亮度 × 1.6；无元素时保留美术的白色纹路
    const base = weaponGlowColor(element, rarity);
    art.material.emissive.copy(base);
    art.material.userData.glowBase = base;
    m.artGlow = art.material;
  }
  return m;
}

const _box = new THREE.Box3();
const _center = new THREE.Vector3();
const _size = new THREE.Vector3();

/** 掉落 / 商店用的枪模：缩放后以包围盒中心为原点挂到 holder 下（_size 留着这把枪的尺寸给光晕用） */
function placeWorldGun(holder: THREE.Group, defId: string, worldScale: number, rarity: Rarity, element: Element): void {
  const gun = buildGunModel(defId, rarity, element);
  gun.root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    // 半透明灯纱不投射阴影
    if (mesh.isMesh) mesh.castShadow = !(mesh.material as THREE.Material).transparent;
  });
  gun.root.scale.setScalar(worldScale);
  gun.root.updateMatrixWorld(true);
  _box.setFromObject(gun.root);
  _box.getCenter(_center);
  _box.getSize(_size);
  gun.root.position.sub(_center);
  holder.add(gun.root);
}

/**
 * 世界掉落模型：缩放后的枪模 + 稀有度光晕（不含灯光）。
 * 模型以包围盒中心为原点，枪管朝 −Z。调用者负责加入场景与移除（不要 dispose 共享资源）。
 */
export function buildWorldModel(defId: string, rarity: Rarity, element: Element): THREE.Group {
  const def = getWeaponDef(defId);
  const holder = new THREE.Group();
  holder.name = `weaponDrop:${def.id}`;
  placeWorldGun(holder, def.id, def.worldScale, rarity, element);
  // 新画风模型还在读：先摆程序化枪模，读完后原地换上
  void styledPending(def.id)?.then(() => {
    const old = holder.getObjectByName(`gun:${def.id}`);
    if (!old) return;
    holder.remove(old);
    placeWorldGun(holder, def.id, def.worldScale, rarity, element);
  });
  // 枪模按需读（AssetLibrary 的 weapons 范围，换关释放手上没有的）：还没读到时先摆程序化枪模，读到后原地换上
  if (!AssetLibrary.findBound('weapon', def.id) && AssetLibrary.request('weapon', def.id)) {
    void AssetLibrary.ensureBound('weapon', [def.id]).then(() => {
      const old = holder.getObjectByName(`gun:${def.id}`);
      if (!old || !AssetLibrary.findBound('weapon', def.id)) return;
      holder.remove(old);
      placeWorldGun(holder, def.id, def.worldScale, rarity, element);
    });
  }
  // 光晕随枪身长度与稀有度放大（贴图边缘透明，可见范围约为尺寸的一半）
  const halo = new THREE.Sprite(haloMat(rarity));
  const len = Math.max(_size.x, _size.z);
  const s = 0.95 + rarity * 0.12;
  halo.scale.set(len * 1.3 * s, Math.max(0.45, _size.y * 2.2) * s, 1);
  halo.renderOrder = 2;
  holder.add(halo);
  holder.userData.weaponDefId = def.id;
  holder.userData.rarity = rarity;
  return holder;
}
