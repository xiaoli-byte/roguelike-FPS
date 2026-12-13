/**
 * 主菜单、选将、结算共用的实时演武台。与战斗复用一个 WebGLRenderer，由 Game.render 独占绘制该帧。
 * 角色在同一场景内换位，镜头按实测的待机和亮相范围跟拍。模型自有材质和共享资源的克隆由舞台释放。
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { GameContext, HeroDef, Settings } from '../core/types';
import { DEG, angleDiff, clamp, clamp01, damp, lerp } from '../core/math';
import { getWeaponDef, hasWeaponDef } from '../weapons/WeaponDefs';
import { preloadStyledModels } from '../weapons/styled/StyledWeapons';
import { buildDisplayProp, cloneDisplayMaterial } from './heroPreview/heroes/displayProp';
import { SkyCourt } from './heroPreview/SkyCourt';
import { buildAltar, type Altar } from './heroPreview/altar';
import { ambienceKind, createAmbience, type Ambience, type AmbienceFrame, type AmbienceKind } from './heroPreview/ambience';
import { buildHeroModel, type HeroRig } from './heroPreview/heroes/index';
import { AssetLibrary } from '../assets/AssetLibrary';
import { makeGlowTexture, makePillarTexture, makeRuneTexture, makeSparkTexture } from './heroPreview/textures';

// ───────────────────────────── 取景 ─────────────────────────────
// 调整构图只需要改这一组常量（syncCamera 用它们解出相机距离与镜头平移）。

/** 竖直视场角（度）：偏窄，透视变形小 */
const FOV = 30;
const TAN_HALF_FOV = Math.tan((FOV * DEG) / 2);
/** 机位高度与注视点高度（占英雄身高的比例）：机位在腰下、注视胸口 → 略微仰拍 */
const CAM_Y = 0.36;
const AIM_Y = 0.68;
const TOP_FRAC = .085;
/** 身高差保留（SIZE_KEEP）让高个子英雄变大时，最高点至少离顶边这么多（占画面高度） */
const TOP_HARD = 0.065;
const FEET_FRAC = .14;
/** 身高差保留：英雄在画面中的高度 ∝ (身高 / REF_H)^SIZE_KEEP（0 = 人人一样高，1 = 按真实比例） */
const REF_H = 1.95;
const SIZE_KEEP = 0.3;
/** 水平：英雄（含尾巴 / 翅膀 / 枪）待机时绕转轴的最大水平半径至多占画面半宽的比例，超出时拉远相机 */
const WIDTH_FILL = 0.9;
/** 亮相动作（默认朝向下）伸展的水平半宽至多占画面半宽的比例；最高点离顶边至少多少（占画面高度） */
const INTRO_WIDTH_FILL = 0.96;
const INTRO_EDGE = 0.03;
/**
 * 亮相拉远的包络（自 playIntro 起的秒数）：PULL_IN_A→B 拉远，保持到 PULL_HOLD，PULL_HOLD→PULL_OUT 推回。
 * 覆盖三位英雄动作最舒展的一段（雷隼约 0.1–1.3 秒展翅收翅，狐尾 0.12–1.05 秒扇形展开）；
 * 动作中途切走英雄时按 PULL_RELEASE 的速率平滑推回。
 */
const PULL_IN_A = 0.02;
const PULL_IN_B = 0.3;
const PULL_HOLD = 1.0;
const PULL_OUT = 1.7;
const PULL_RELEASE = 5;
/** 环境反射强度（金属部件没有环境贴图时几乎是黑的） */
const ENV_INTENSITY = 0.45;

// ───────────────────────────── 动画 ─────────────────────────────

/** 默认朝向：配合右前方的镜头，将脸和肩饰分开 */
const BASE_YAW = 5 * DEG;
/** 待机轻摆：幅度与角频率（rad/s，周期约 12.6 秒） */
const SWAY_AMP = 4 * DEG;
const SWAY_RATE = 0.5;
/** 拖拽：每像素转角、角速度上限；松手后惯性衰减率与回正弹簧的角频率 */
const DRAG_YAW = 0.011;
const SPIN_MAX = 8;
const INERTIA_DECAY = 4;
const RETURN_OMEGA = 4.2;
/** 松手后多久开始转回默认朝向（秒）；回正弹簧约 1.1 秒到位，松手后约 3 秒回到默认朝向 */
const RETURN_DELAY = 1.6;
/** 英雄入场前等待、淡入与淡出时长（秒） */
const ENTER_DELAY = 0.12;
const IN_DELAY = 0.16;
const IN_TIME = 0.6;
const OUT_TIME = 0.32;
/** 自带入场的英雄（空降 / 滑翔）的淡入时长 */
const SELF_FADE = 0.12;
/** 氛围交叉淡入淡出时长（秒）；取景跟随新英雄身高的速率 */
const AMB_FADE = 0.45;
const FIT_RATE = 5;
/** 减弱动态时粒子 / 符文 / 待机动画的速度倍率 */
const REDUCED_SPEED = 0.35;
const MAX_DT = 0.05;
/** 最多缓存的英雄模型数（超出时释放最久未用且已隐藏的） */
const MAX_SLOTS = 3;
/** 预热（prewarm）两步之间至少间隔多久（秒）：一步搭建一位英雄，下一步预编译它的着色器 */
const WARM_GAP = 0.45;
const DENSITY: Record<Settings['quality'], number> = { low: 0.55, medium: 0.8, high: 1 };

// ───────────────────────────── 灯光 ─────────────────────────────

/** 轮廓光（英雄色，后左上 / 后右下）基础强度，切换闪光时追加的倍率 */
const RIM_A = 2.6;
const RIM_B = 1.7;
const RIM_SURGE = 0.6;
/** 符文环附近点光源（脚下的英雄色反光）基础强度，电弧闪光 / 切换闪光的追加强度 */
const POINT_BASE = 1.3;
const POINT_FLASH = 1.6;
const POINT_SURGE = 2.4;

interface Pose {
  /** 相对祭台顶面的高度偏移（米） */
  y: number;
  /** 缩放倍率 */
  s: number;
  /** 不透明度 */
  o: number;
  /** 相对当前朝向的额外转角（弧度，升起时转身入场） */
  r: number;
}

const REST: Readonly<Pose> = { y: 0, s: 1, o: 1, r: 0 };
const FADED: Readonly<Pose> = { y: .14, s: .98, o: 0, r: -.27 };
const HIDDEN_NATIVE: Readonly<Pose> = { ...REST, o: 0 };

interface FadeMat {
  readonly mat: THREE.Material;
  /** 原始不透明度与 transparent 标记（完全显现时恢复） */
  base: number;
  readonly transparent: boolean;
}

interface HeroSlot {
  readonly id: string;
  readonly rig: HeroRig;
  /** 搭建时已用上发布的美术资产（false = 程序化回退，资产到达后重建） */
  readonly art: boolean;
  /** 手里的初始武器搭建时已用上美术枪模（没有初始武器也算 true）；false = 枪模读到后重建 */
  readonly gunArt: boolean;
  /** 位置（升降）/ 朝向 / 缩放；rig.root 挂在下面，本类不改 rig.root 的变换 */
  readonly pivot: THREE.Group;
  /** 挂在 rig.hand 上的枪模根节点（释放前先摘下） */
  readonly gun: ReturnType<typeof buildDisplayProp> | null;
  /** 参与淡入淡出的材质：rig.materials + 克隆体 */
  readonly fades: FadeMat[];
  /** 本类克隆的材质（共享缓存的替身），释放时只释放这些 */
  readonly clones: THREE.Material[];
  /** 站立高度（rig.height，氛围按它定位） */
  readonly height: number;
  /** 取景：画面里的等效总高（实测最高点，含火焰等高出头顶的部分，计入前倾 / 后掠的透视）、绕转轴的最大水平半径 */
  readonly frameH: number;
  readonly radius: number;
  /** 取景：亮相动作伸展到的等效最高点、默认朝向下的等效水平半宽（米，用来保证亮相时也不出画） */
  readonly introTop: number;
  readonly introHalfW: number;
  /** 模型自己的时钟（秒）：rig.update 的 t；只在模型更新时推进 */
  clock: number;
  /** 距上次 playIntro 的秒数（亮相拉远包络用；未在亮相时为 −1） */
  introT: number;
  /** 亮相拉远包络的保持 / 推回时刻（秒）：专属演出按出场时长，旧模型为 PULL_HOLD / PULL_OUT */
  introHold: number;
  introOut: number;
  /** 氛围：包围盒中心高度、身体半宽 */
  readonly cy: number;
  readonly halfW: number;
  /** 过渡：从 from 缓动到 REST（showing）或 FADED */
  readonly from: Pose;
  readonly cur: Pose;
  showing: boolean;
  t: number;
  dur: number;
  /** 当前是否处于半透明（材质已切到 transparent） */
  fading: boolean;
  /** 到位后播放亮相动作 */
  introPending: boolean;
  /** 模型 update / playIntro 抛过异常：之后不再调用，避免每帧刷屏 */
  broken: boolean;
  used: number;
}

interface AmbienceSlot {
  readonly kind: AmbienceKind;
  readonly amb: Ambience;
  vis: number;
  target: number;
}

const _box = new THREE.Box3();
const _v = new THREE.Vector3();

/** 估算透视放大时假定的相机距离（米，实际约 4.4–5.6） */
const PROBE_DIST = 4.6;
/** 搭建时快进模型的步长、待机步数、亮相步数（之后已回到待机）与其中参与测量的时长（秒） */
const PROBE_STEP = 1 / 30;
const PROBE_IDLE_STEPS = 24;
const PROBE_INTRO_STEPS = 75;
const PROBE_INTRO_SPAN = 1.8;

/**
 * 逐顶点测量英雄（Mesh.getVertexPosition 含蒙皮 / 变形），坐标相对 root 的父节点（搭建时 pivot 为单位变换）。
 * 包围盒在旋转后的网格上会偏大（狐尾的姿态包围盒把水平半径高估约 25%），所以取景改用顶点。
 * 搭建时先量几帧待机，再把亮相动作快进一遍量它伸展到多远（狐尾火焰升高、雷隼展翅），保证亮相时也不出画。
 */
class ExtentProbe {
  /**
   * 待机：换算到转轴平面上的等效最高点（默认朝向下前倾的头投影得更高、后掠的冠羽更低，已近似计入透视）、
   * 绕转轴（Y）的最大水平半径
   */
  top = -Infinity;
  radius = 0;
  /** 亮相：等效最高点、默认朝向 ± 轻摆下的等效水平半宽（同样计入透视放大） */
  introTop = -Infinity;
  introHalfW = 0;
  private readonly cos: number;
  private readonly sin: number;
  /** 亮相时的朝向范围：默认朝向 ± 待机轻摆幅度（远处的翼尖对朝向很敏感） */
  private readonly cosLo: number;
  private readonly sinLo: number;
  private readonly cosHi: number;
  private readonly sinHi: number;

  constructor(
    private readonly root: THREE.Object3D,
    yaw: number,
    sway: number,
    /** 相机高度（米），换算等效最高点用 */
    private readonly camY: number,
  ) {
    this.cos = Math.cos(yaw);
    this.sin = Math.sin(yaw);
    this.cosLo = Math.cos(yaw - sway);
    this.sinLo = Math.sin(yaw - sway);
    this.cosHi = Math.cos(yaw + sway);
    this.sinHi = Math.sin(yaw + sway);
  }

  get valid(): boolean {
    return Number.isFinite(this.top);
  }

  idle(stride: number): void {
    this.visit(stride, (v) => {
      const z = v.z * this.cos - v.x * this.sin;
      const top = this.camY + (v.y - this.camY) * (PROBE_DIST / Math.max(0.5, PROBE_DIST - z));
      if (top > this.top) this.top = top;
      const r = Math.hypot(v.x, v.z);
      if (r > this.radius) this.radius = r;
    });
  }

  intro(stride: number): void {
    this.visit(stride, (v) => {
      this.introAt(v, this.cosLo, this.sinLo);
      this.introAt(v, this.cosHi, this.sinHi);
    });
  }

  private introAt(v: THREE.Vector3, cos: number, sin: number): void {
    // 该朝向下的屏幕横向 / 朝镜头方向分量；离镜头越近投影越大
    const x = v.x * cos + v.z * sin;
    const z = v.z * cos - v.x * sin;
    const k = PROBE_DIST / Math.max(0.5, PROBE_DIST - z);
    const top = this.camY + (v.y - this.camY) * k;
    if (top > this.introTop) this.introTop = top;
    const hw = Math.abs(x) * k;
    if (hw > this.introHalfW) this.introHalfW = hw;
  }

  private visit(stride: number, fn: (v: THREE.Vector3) => void): void {
    const root = this.root;
    if (root.parent) root.parent.updateMatrixWorld(true);
    else root.updateMatrixWorld(true);
    root.traverseVisible((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      const pos = mesh.geometry.getAttribute('position');
      if (!pos) return;
      for (let i = 0; i < pos.count; i += stride) fn(mesh.getVertexPosition(i, _v).applyMatrix4(mesh.matrixWorld));
    });
  }
}

function smooth01(x: number): number {
  const k = clamp01(x);
  return k * k * (3 - 2 * k);
}

/** 亮相拉远包络：0（待机取景）→ 1（亮相取景）→ 0 */
function introEnvelope(t: number, hold = PULL_HOLD, out = PULL_OUT): number {
  if (t < 0) return 0;
  if (t < PULL_IN_B) return smooth01((t - PULL_IN_A) / (PULL_IN_B - PULL_IN_A));
  if (t < hold) return 1;
  return 1 - smooth01((t - hold) / (out - hold));
}

function copyPose(out: Pose, p: Readonly<Pose>): void {
  out.y = p.y;
  out.s = p.s;
  out.o = p.o;
  out.r = p.r;
}

function approach(v: number, target: number, step: number): number {
  return v < target ? Math.min(target, v + step) : Math.max(target, v - step);
}

export type StageView = 'home' | 'select' | 'summary';

export class HeroPreview {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.08, 180);
  private scenery: SkyCourt | null = null;
  private motionQuery: MediaQueryList | null = null;
  private reduced = false;
  private disposed = false;
  private running = false;
  private lost = false;
  private time = 0;
  private width = 1;
  private height = 1;
  private mode: StageView = 'home';
  private home = 1;
  private showcasing = false;
  private gallery = 0;
  /** 切人至首次可见帧期间收到的点播。只保留当前英雄的最后一次请求。 */
  private pendingMotion: number | null = null;
  private freeze = false;
  private steps = 0;
  private rate = 1;
  private report = 0;
  private zoom = 0;
  private zoomGoal = 0;
  private tilt = 0;
  private tiltGoal = 0;
  private dragY = 0;
  private lookX = 0;
  private lookY = 0;
  private pointerX = 0;
  private pointerY = 0;
  private loadingAssets = false;
  private assetsReady = false;
  private portraits = new Set<string>();
  onZoom: ((close: boolean) => void) | null = null;

  /** 目标英雄（start 之前设置也有效，场景建好后再搭建） */
  private hero: HeroDef | null = null;
  /** 待预热的英雄（prewarm），以及已搭建、等待预编译着色器的那一位 */
  private readonly warmQueue: HeroDef[] = [];
  private warmPending: HeroSlot | null = null;
  private warmAt = 0;
  private built = false;
  private shownOnce = false;

  // 场景
  private altar: Altar | null = null;
  private sparkTex: THREE.Texture | null = null;
  private glowTex: THREE.Texture | null = null;
  private readonly ownedTextures: THREE.Texture[] = [];
  /** PMREM 环境贴图（GPU 生成，上下文恢复后需重建） */
  private envTex: THREE.Texture | null = null;
  private envDirty = false;
  private readonly hemi = new THREE.HemisphereLight(0xfff1dc, 0x231a26, 1.1);
  /** 暖色主光（镜头右前上方，照亮英雄正脸）+ 冷色弱补光（镜头左侧）+ 两盏英雄色轮廓光（身后）+ 符文环点光源 */
  private readonly key = new THREE.DirectionalLight(0xffe2b8, 2.5);
  private readonly fill = new THREE.DirectionalLight(0xa9bcff, 0.45);
  private readonly rimA = new THREE.DirectionalLight(0xffffff, RIM_A);
  private readonly rimB = new THREE.DirectionalLight(0xffffff, RIM_B);
  private readonly point = new THREE.PointLight(0xffffff, POINT_BASE, 2.6, 2);
  /** 英雄 / 氛围缓存：Map 用于查找，数组用于每帧遍历（热路径不创建迭代器） */
  private readonly slots = new Map<string, HeroSlot>();
  private readonly slotList: HeroSlot[] = [];
  private current: HeroSlot | null = null;
  private readonly ambiences = new Map<AmbienceKind, AmbienceSlot>();
  private readonly ambienceList: AmbienceSlot[] = [];
  private readonly theme = new THREE.Color(0xd4a94e);
  private readonly themeTarget = new THREE.Color(0xd4a94e);
  private readonly frameInfo: AmbienceFrame;
  private flash = 0;

  /** 取景跟随的英雄尺寸（切换时平滑过渡）与上次取景所用的值 */
  private fitH = 1.9;
  private fitFrameH = 1.9;
  private fitIntroTop = 1.9;
  private fitIntroHW = 0.7;
  private fitR = 0.7;
  private fitCy = 0.95;
  private fitHalfW = 0.4;
  private introPull = 0;

  // 交互（拖拽旋转 + 惯性 + 回正）
  private yaw = BASE_YAW;
  private spinVel = 0;
  private idle = RETURN_DELAY;
  private dragId: number | null = null;
  private dragX = 0;
  private dragAcc = 0;

  constructor(private readonly ctx: GameContext, private readonly host: HTMLElement) {
    this.frameInfo = { dt: 0, t: 0, calm: false, yaw: BASE_YAW, cy: this.fitCy, halfW: this.fitHalfW, height: this.fitH, theme: this.theme };
    this.renderer = ctx.renderer;
    host.addEventListener('pointerdown', this.onPointerDown);
    host.addEventListener('pointermove', this.onPointerMove);
    host.addEventListener('pointerup', this.onPointerUp);
    host.addEventListener('pointercancel', this.onPointerUp);
    host.addEventListener('lostpointercapture', this.onPointerUp);
    host.addEventListener('wheel', this.onWheel, { passive: false });
    host.addEventListener('dblclick', this.onDoubleClick);
    ctx.dom.canvas.addEventListener('webglcontextlost', this.onContextLost);
    ctx.dom.canvas.addEventListener('webglcontextrestored', this.onContextRestored);
    if (typeof window.matchMedia === 'function') {
      this.motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.reduced = this.motionQuery.matches;
      this.motionQuery.addEventListener?.('change', this.onMotionPref);
    }
  }

  private loadModels(): void {
    if (this.loadingAssets) return;
    this.loadingAssets = true;
    const starting = [...new Set(this.ctx.heroes.map((h) => h.startingWeapon).filter((id) => hasWeaponDef(id)).map((id) => getWeaponDef(id).id))];
    this.host.classList.add('is-loading');
    void Promise.all([AssetLibrary.preload(), AssetLibrary.ensureBound('weapon', starting), preloadStyledModels(starting)])
      .catch(err => console.warn('[HeroPreview] 载入英雄资产失败，使用程序化模型', err))
      .then(() => {
        if (this.disposed) return;
        this.assetsReady = true;
        this.host.classList.remove('is-loading');
        if (this.running && this.hero) this.applyHero(this.hero);
      });
  }

  setHero(hero: HeroDef): void {
    if (this.disposed) return;
    if (this.hero && this.hero.id === hero.id) return;
    this.hero = hero;
    if (this.assetsReady && this.running) this.applyHero(hero);
  }

  /**
   * 预热：当前英雄登场、亮相结束后，趁舞台安静时逐个搭建其余英雄（模型 + 氛围）并预编译着色器（不透明 / 淡入淡出用的
   * 半透明两种变体），首次切换到他们时不再卡顿。总数受 MAX_SLOTS 限制。可重复调用。
   */
  prewarm(heroes: readonly HeroDef[]): void {
    if (this.disposed) return;
    for (const hero of heroes) {
      if (this.slots.size + this.warmQueue.length >= MAX_SLOTS) break;
      if (this.slots.has(hero.id) || this.warmQueue.some((q) => q.id === hero.id)) continue;
      if (this.hero && this.hero.id === hero.id) continue;
      this.warmQueue.push(hero);
    }
  }

  setView(mode: StageView): void {
    this.endDrag();
    this.setShowcase(false);
    this.mode = mode;
    this.host.dataset.view = mode;
    this.tiltGoal = this.pointerX = this.pointerY = 0;
    this.idle = RETURN_DELAY;
    this.setZoom(0);
    if (!this.running || this.reduced) {
      this.gallery = 0;
      this.home = mode === 'home' ? 1 : 0;
      this.report = mode === 'summary' ? 1 : 0;
      this.yaw = this.restYaw;
      this.zoom = this.tilt = this.spinVel = 0;
    }
  }

  private get restYaw(): number { return lerp(BASE_YAW - this.zoom * .17, -25 * DEG, this.home); }

  setShowcase(value: boolean): void {
    this.showcasing = value;
    if (!value) {
      this.pendingMotion = null;
      this.resumeMotion();
      this.rate = 1;
    }
    for (const slot of this.slotList) if (slot.rig.show) slot.rig.show.manual = value;
    if (!value) {
      this.idle = RETURN_DELAY;
      this.tiltGoal = 0;
    }
  }

  get show(): HeroRig['show'] { return this.current?.rig.show; }

  get frozen(): boolean { return this.freeze; }
  get playbackRate(): number { return this.rate; }

  /** 鉴赏只控制骨架时间。场景、旋转、缩放和按钮继续响应。 */
  toggleFreeze(): void {
    if (!this.showcasing) return;
    this.freeze = !this.freeze;
    this.steps = 0;
  }

  slowMotion(): void {
    if (!this.showcasing) return;
    this.rate = this.rate === 1 ? .5 : this.rate === .5 ? .25 : 1;
  }

  stepMotion(): void {
    if (!this.showcasing) return;
    this.freeze = true;
    this.steps++;
  }

  private resumeMotion(): void {
    this.freeze = false;
    this.steps = 0;
  }

  get motionIndex(): number {
    return this.pendingMotion ?? (this.current?.introPending ? 0 : this.show?.motion ?? 0);
  }

  get motionProgress(): number {
    return this.current?.introPending ? 0 : this.show?.progress ?? 1;
  }

  playMotion(index: number): void {
    if (!this.running || !this.showcasing) return;
    this.resumeMotion();
    if (index === 0) this.replay();
    else if (this.current?.introPending) this.pendingMotion = index;
    else this.show?.cue(index - 2);
  }

  /** 同一位英雄的远、近景切换；滚轮允许取中间的距离。 */
  setZoom(amount: number): void {
    this.zoomGoal = clamp01(amount);
    this.onZoom?.(this.zoomGoal > .45);
  }

  start(): void {
    if (this.running || this.disposed) return;
    if (!this.built) this.buildScene(this.renderer);
    this.running = true;
    if (!this.assetsReady) this.loadModels();
    else if (this.hero && this.current?.id !== this.hero.id) this.applyHero(this.hero);
    else if (this.mode === 'home') this.replayEntrance();
  }

  stop(): void {
    this.running = false;
    this.endDrag();
  }

  /** 重播角色自己的亮相，继续使用原模型和骨骼。 */
  replay(): void {
    if (!this.running || !this.current) return;
    this.setZoom(0);
    this.tiltGoal = 0;
    this.replayEntrance();
  }

  dispose(): void {
    if (this.disposed) return;
    this.stop();
    this.disposed = true;
    this.motionQuery?.removeEventListener?.('change', this.onMotionPref);
    this.motionQuery = null;

    for (const s of this.slotList) this.disposeSlot(s);
    this.warmQueue.length = 0;
    this.warmPending = null;
    this.slots.clear();
    this.slotList.length = 0;
    this.current = null;
    for (const a of this.ambienceList) {
      this.scene.remove(a.amb.group);
      a.amb.dispose();
    }
    this.ambiences.clear();
    this.ambienceList.length = 0;
    if (this.altar) {
      this.scene.remove(this.altar.group);
      this.altar.dispose();
      this.altar = null;
    }
    for (const t of this.ownedTextures) t.dispose();
    this.ownedTextures.length = 0;
    this.sparkTex = null;
    this.glowTex = null;
    this.envTex?.dispose();
    this.envTex = null;
    this.scene.environment = null;
    this.scene.clear();

    this.key.shadow.dispose();
    this.scenery?.dispose();
    this.scenery = null;
    const c = this.host;
    c.removeEventListener('pointerdown', this.onPointerDown);
    c.removeEventListener('pointermove', this.onPointerMove);
    c.removeEventListener('pointerup', this.onPointerUp);
    c.removeEventListener('pointercancel', this.onPointerUp);
    c.removeEventListener('lostpointercapture', this.onPointerUp);
    c.removeEventListener('wheel', this.onWheel);
    c.removeEventListener('dblclick', this.onDoubleClick);
    this.ctx.dom.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.ctx.dom.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.built = false;
    this.hero = null;
  }

  /** 用 RoomEnvironment 生成柔和的环境反射（只影响本预览场景） */
  private buildEnvironment(r: THREE.WebGLRenderer): void {
    this.envDirty = false;
    this.envTex?.dispose();
    this.envTex = null;
    let pmrem: THREE.PMREMGenerator | null = null;
    const room = new RoomEnvironment();
    try {
      pmrem = new THREE.PMREMGenerator(r);
      this.envTex = pmrem.fromScene(room, 0.04).texture;
    } catch (err) {
      console.warn('[HeroPreview] 环境贴图生成失败', err);
    } finally {
      room.dispose();
      pmrem?.dispose();
    }
    this.scene.environment = this.envTex;
    this.scene.environmentIntensity = ENV_INTENSITY;
  }

  private buildScene(r: THREE.WebGLRenderer): void {
    this.buildEnvironment(r);
    const spark = makeSparkTexture();
    const glow = makeGlowTexture();
    const rune = makeRuneTexture();
    const pillar = makePillarTexture();
    this.ownedTextures.push(spark, glow, rune, pillar);
    this.sparkTex = spark;
    this.glowTex = glow;

    this.altar = buildAltar(rune, pillar, glow);
    this.scene.add(this.altar.group);

    // 主光在镜头右前上方（英雄面朝画面右侧，正脸受光）；补光在镜头左侧（持枪手一侧不至于死黑）；
    // 两盏英雄色轮廓光在身后左上 / 右下，把剪影从深色背景里勾出来；点光源贴着符文环，给脚下一点英雄色反光。
    this.key.position.set(2.2, 3.8, 4.2);
    // 只让角色向台面投影。阴影相机只覆盖舞台，低画质沿用游戏的全局关闭设置。
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(1024, 1024);
    Object.assign(this.key.shadow.camera, { left: -1.8, right: 1.8, top: 2.4, bottom: -1.2, near: 2, far: 10 });
    this.key.shadow.camera.updateProjectionMatrix();
    this.key.shadow.bias = -.00055;
    this.key.shadow.normalBias = .008;
    this.altar.group.traverse(o => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshStandardMaterial) o.receiveShadow = true;
    });
    this.fill.position.set(-3.6, 1.4, 2.2);
    this.rimA.position.set(-2.8, 2.8, -3.4);
    this.rimB.position.set(3.0, 1.5, -3.0);
    this.point.position.set(0, 0.16, 0.5);
    this.scene.add(this.hemi, this.key, this.fill, this.rimA, this.rimB, this.point);

    this.built = true;
    this.scenery = new SkyCourt(this.scene, glow);
  }

  /** 切到某位英雄：主题色、英雄模型与祭台灯光、氛围（交叉淡入淡出） */
  private applyHero(hero: HeroDef): void {
    const first = !this.shownOnce;
    this.shownOnce = true;
    const instant = this.reduced || this.mode === 'summary';

    this.themeTarget.setHex(hero.color);
    if (first || instant) this.theme.copy(this.themeTarget);

    let slot = this.slots.get(hero.id);
    if (!slot) {
      slot = this.buildSlot(hero);
      this.slots.set(hero.id, slot);
      this.slotList.push(slot);
    }
    for (const s of this.slotList) if (s !== slot) this.retarget(s, false, 0, instant);
    this.retarget(slot, true, first ? ENTER_DELAY : IN_DELAY, instant);
    this.pendingMotion = null;
    this.resumeMotion();
    this.current = slot;
    if (this.showcasing && this.dragId === null) {
      this.yaw = this.restYaw;
      this.spinVel = 0;
    }
    if (slot.rig.show) slot.rig.show.manual = this.showcasing;
    this.trimSlots();
    if (first || instant) this.snapFit(slot);
    if (!instant) this.altar?.surge(1);
    // 新英雄以默认朝向登场（拖拽中则不打断）
    if (this.dragId === null) this.idle = Math.max(this.idle, RETURN_DELAY);

    // 氛围
    const kind = ambienceKind(hero.id);
    this.ensureAmbience(kind);
    for (const a of this.ambienceList) {
      a.target = a.kind === kind ? 1 : 0;
      if (instant) a.vis = a.target;
    }
  }

  /** 某种英雄氛围（按需创建一次，之后交叉淡入淡出复用） */
  private ensureAmbience(kind: AmbienceKind): AmbienceSlot | null {
    const had = this.ambiences.get(kind);
    if (had) return had;
    if (!this.sparkTex || !this.glowTex) return null;
    const amb = createAmbience(kind, {
      density: DENSITY[this.ctx.settings.quality] ?? 1,
      spark: this.sparkTex,
      glow: this.glowTex,
    });
    const a: AmbienceSlot = { kind, amb, vis: 0, target: 0 };
    amb.group.visible = false;
    this.scene.add(amb.group);
    this.ambiences.set(kind, a);
    this.ambienceList.push(a);
    return a;
  }

  /** 预热一步（见 prewarm）：只在舞台安静时做——当前英雄已到位、亮相结束，且没有别的英雄在过渡中 */
  private warmStep(): void {
    if (!this.warmPending && this.warmQueue.length === 0) return;
    if (this.time - this.warmAt < (this.portraits.size < MAX_SLOTS ? .12 : WARM_GAP)) return;
    const cur = this.current;
    if (!cur || !cur.showing || this.dragId !== null) return;
    if (this.portraits.size >= MAX_SLOTS && (cur.t < cur.dur || cur.introPending || cur.introT >= 0)) return;
    for (const s of this.slotList) if (s !== cur && s.pivot.parent) return;
    this.warmAt = this.time;
    const pending = this.warmPending;
    if (pending) {
      this.warmPending = null;
      if (this.slots.get(pending.id) === pending) this.compileSlot(pending);
      return;
    }
    const hero = this.warmQueue.shift();
    if (!hero || this.slots.has(hero.id) || this.slots.size >= MAX_SLOTS) return;
    const slot = this.buildSlot(hero);
    this.slots.set(hero.id, slot);
    this.slotList.push(slot);
    this.ensureAmbience(ambienceKind(hero.id));
    this.warmPending = slot;
  }

  /** 预编译一位（尚未上场的）英雄与其氛围的着色器：不透明一遍、淡入淡出用的半透明一遍（OPAQUE 宏不同，是两套程序） */
  private compileSlot(s: HeroSlot): void {
    const r = this.renderer;
    if (!r || this.lost) return;
    const fades = s.fades;
    try {
      r.compile(s.pivot, this.camera, this.scene);
      for (let i = 0; i < fades.length; i++) {
        fades[i].mat.transparent = true;
        fades[i].mat.needsUpdate = true;
      }
      r.compile(s.pivot, this.camera, this.scene);
      const amb = this.ambiences.get(ambienceKind(s.id));
      if (amb) r.compile(amb.amb.group, this.camera, this.scene);
    } catch (err) {
      console.warn('[HeroPreview] 预编译着色器失败', s.id, err);
    } finally {
      for (let i = 0; i < fades.length; i++) {
        const f = fades[i];
        f.mat.transparent = s.fading || f.transparent;
        f.mat.needsUpdate = true;
      }
    }
  }

  /** 重新进入本页：其他英雄立即隐藏，当前英雄回到默认朝向并重新亮相 */
  private replayEntrance(): void {
    this.pendingMotion = null;
    this.resumeMotion();
    const cur = this.current;
    if (!cur) return;
    for (const s of this.slotList) {
      // 上一次亮相的拉远包络作废（真正的亮相在重新到位后由 updateSlot 从 0 开始计时）
      s.introT = -1;
      if (s === cur) continue;
      s.showing = false;
      copyPose(s.cur, FADED);
      s.pivot.visible = false;
      this.scene.remove(s.pivot);
    }
    for (const a of this.ambienceList) a.vis = this.showcasing ? 0 : a.target;
    this.theme.copy(this.themeTarget);
    this.snapFit(cur);
    if (!this.showcasing) this.yaw = this.restYaw;
    this.spinVel = 0;
    this.idle = RETURN_DELAY;
    if (this.reduced && !this.showcasing) return;
    cur.showing = false;
    copyPose(cur.cur, FADED);
    this.retarget(cur, true, ENTER_DELAY, false);
    this.altar?.surge(0.85);
  }

  /**
   * 搭建一位展示英雄：buildHeroModel + 右手挂初始武器（buildGunModel，1:1）+ 整理可淡入淡出的材质 + 量尺寸。
   * 模型创建失败时退回占位模型（buildHeroModel 对未知 id 返回占位）。
   */
  private buildSlot(hero: HeroDef): HeroSlot {
    let rig: HeroRig;
    try {
      rig = buildHeroModel(hero.id, hero.color);
    } catch (err) {
      console.error('[HeroPreview] 英雄模型创建失败，改用占位模型', hero.id, err);
      rig = buildHeroModel('', hero.color);
    }
    const pivot = new THREE.Group();
    pivot.name = `heroPreview:${hero.id}`;
    pivot.visible = false;
    pivot.add(rig.root);

    // 手持初始武器：第一人称枪模（米制，原点在握把顶部、枪管沿 −Z），与 rig.hand 的约定一致，直接挂上
    let gun: ReturnType<typeof buildDisplayProp> | null = null;
    if (hasWeaponDef(hero.startingWeapon)) {
      try {
        gun = buildDisplayProp(hero.startingWeapon);
        rig.hand.add(gun);
      } catch (err) {
        console.warn('[HeroPreview] 初始武器模型创建失败', hero.startingWeapon, err);
        gun?.removeFromParent();
        gun = null;
      }
    }

    // 材质：模型自有的直接淡入淡出；其余（枪模 / 共享缓存）先克隆再替换，只改、只释放克隆体
    const owned = new Set<THREE.Material>(rig.materials);
    const fades: FadeMat[] = [];
    const clones: THREE.Material[] = [];
    const cloneOf = new Map<THREE.Material, THREE.Material>();
    const track = (m: THREE.Material): void => {
      fades.push({ mat: m, base: m.opacity, transparent: m.transparent });
    };
    for (const m of owned) track(m);
    const adopt = (m: THREE.Material): THREE.Material => {
      if (owned.has(m)) return m;
      let c = cloneOf.get(m);
      if (!c) {
        c = cloneDisplayMaterial(m);
        cloneOf.set(m, c);
        clones.push(c);
        track(c);
      }
      return c;
    };
    rig.root.traverse((o) => {
      const holder = o as THREE.Object3D & { material?: THREE.Material | THREE.Material[] };
      const m = holder.material;
      if (!m) return;
      holder.material = Array.isArray(m) ? m.map(adopt) : adopt(m);
      if (o instanceof THREE.Mesh && !(Array.isArray(m) ? m.every(mat => mat.transparent) : m.transparent)) o.castShadow = true;
    });

    // 量尺寸：取景用逐顶点测量（含蒙皮形变）——先跑几帧待机量最高点 / 水平半径 / 头顶前探，再把亮相动作快进一遍
    // 量它伸展到多远（模型用自己的时钟，快进不影响别的英雄；快进结束时已回到待机）。氛围锚点沿用各网格包围盒。
    const height0 = rig.height > 0.3 ? rig.height : 1.8;
    const probe = new ExtentProbe(rig.root, BASE_YAW, SWAY_AMP, CAM_Y * height0);
    let clock = 0;
    try {
      rig.update(0, clock);
      probe.idle(1);
      for (let i = 1; i <= PROBE_IDLE_STEPS; i++) {
        clock += PROBE_STEP;
        rig.update(PROBE_STEP, clock);
        if (i % 6 === 0) probe.idle(2);
      }
      rig.playIntro();
      // 专属演出：按出场时长快进，只从 frameFrom 起计入取景（滑翔 / 空降的前一段在画外）
      const span = rig.show ? rig.show.intro : PROBE_INTRO_SPAN;
      const from = rig.show ? rig.show.frameFrom : 0;
      const steps = rig.show ? Math.ceil((span + 0.3) / PROBE_STEP) : PROBE_INTRO_STEPS;
      for (let i = 1; i <= steps; i++) {
        clock += PROBE_STEP;
        rig.update(PROBE_STEP, clock);
        const at = i * PROBE_STEP;
        if (i % 2 === 0 && at >= from && at <= span) probe.intro(3);
      }
    } catch {
      /* 由每帧 update 处理（会记录一次并停用该模型的动画） */
    }
    pivot.updateMatrixWorld(true);
    let minY = Infinity;
    let maxY = -Infinity;
    let minX = Infinity;
    let maxX = -Infinity;
    let radius = 0;
    rig.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !mesh.geometry) return;
      const g = mesh.geometry;
      if (!g.boundingBox) g.computeBoundingBox();
      if (!g.boundingBox || g.boundingBox.isEmpty()) return;
      _box.copy(g.boundingBox).applyMatrix4(mesh.matrixWorld);
      minY = Math.min(minY, _box.min.y);
      maxY = Math.max(maxY, _box.max.y);
      minX = Math.min(minX, _box.min.x);
      maxX = Math.max(maxX, _box.max.x);
      const ax = Math.max(Math.abs(_box.min.x), Math.abs(_box.max.x));
      const az = Math.max(Math.abs(_box.min.z), Math.abs(_box.max.z));
      radius = Math.max(radius, Math.hypot(ax, az));
    });
    const hasBox = Number.isFinite(minY) && Number.isFinite(maxX);
    const height = rig.height > 0.3 ? rig.height : hasBox ? Math.max(0.5, maxY) : 1.8;
    const ext = probe.valid;
    if (ext) radius = probe.radius;
    // 取景高度取实测（rig.height 的 0.9–1.2 倍之间）：狐尾尖的火焰高过耳尖、岩熊的头前倾，雷隼的冠羽后掠显得矮些
    const frameH = ext ? clamp(probe.top, height * 0.9, height * 1.2) : height;

    this.capturePortrait(pivot, hero.id, height);
    return {
      id: hero.id,
      rig,
      art: !!AssetLibrary.findBound('hero', hero.id),
      gunArt: !hasWeaponDef(hero.startingWeapon) || !!AssetLibrary.findBound('weapon', getWeaponDef(hero.startingWeapon).id),
      pivot,
      gun,
      fades,
      clones,
      height,
      frameH,
      radius: clamp(hasBox || ext ? radius : height * 0.4, height * 0.25, height * 0.8),
      introTop: Number.isFinite(probe.introTop) ? clamp(probe.introTop, frameH, height * 1.35) : frameH,
      introHalfW: clamp(probe.introHalfW, 0, height),
      clock,
      introT: -1,
      introHold: rig.show ? Math.max(PULL_IN_B + 0.2, rig.show.intro - 0.5) : PULL_HOLD,
      introOut: rig.show ? rig.show.intro + 0.2 : PULL_OUT,
      cy: hasBox ? clamp((minY + maxY) / 2, height * 0.3, height * 0.7) : height * 0.5,
      halfW: clamp(hasBox ? (maxX - minX) / 2 : height * 0.25, height * 0.2, height * 0.42),
      from: { ...FADED },
      cur: { ...FADED },
      showing: false,
      t: 0,
      dur: IN_TIME,
      fading: false,
      introPending: false,
      broken: false,
      used: this.time,
    };
  }

  /** 切换某位英雄的目标姿态（从当前姿态缓动，过渡中途反转也连续）；显现时到位后亮相 */
  private retarget(s: HeroSlot, show: boolean, delay: number, instant: boolean): void {
    if (s.showing === show) return;
    s.showing = show;
    copyPose(s.from, s.cur);
    s.dur = show ? IN_TIME : OUT_TIME;
    if (show && s.rig.show && !instant) {
      // 原生动作内已经处理了起落，舞台只能淡入。否则脚底锁住后整个角色仍会滑动。
      copyPose(s.from, REST);
      s.from.o = s.cur.o;
      s.dur = s.rig.show.entrance === 'self' ? SELF_FADE : .24;
    }
    s.t = instant ? s.dur : show && s.cur.o < 0.02 ? -delay : 0;
    s.used = this.time;
    if (show) {
      // 快速切回仍在淡出的角色时延续当前姿势，不能在半透明时突然跳回起跳点。
      const resuming = !!s.rig.show && s.cur.o >= .02;
      s.introPending = !instant && !resuming;
      if (!resuming) s.introT = -1;
      if (!s.pivot.parent) this.scene.add(s.pivot);
    }
  }

  private trimSlots(): void {
    while (this.slots.size > MAX_SLOTS) {
      let victim: HeroSlot | null = null;
      for (const s of this.slotList) {
        if (s.showing || s.pivot.parent) continue;
        if (!victim || s.used < victim.used) victim = s;
      }
      if (!victim) return;
      this.slots.delete(victim.id);
      this.slotList.splice(this.slotList.indexOf(victim), 1);
      this.disposeSlot(victim);
    }
  }

  private disposeSlot(s: HeroSlot): void {
    this.scene.remove(s.pivot);
    // 先摘下枪模：它的几何体是 WeaponModels 的共享缓存，不能被模型的 dispose 波及
    s.gun?.removeFromParent();
    s.gun?.releasePreview();
    try {
      s.rig.dispose();
    } catch (err) {
      console.warn('[HeroPreview] 英雄模型释放失败', s.id, err);
    }
    for (const m of s.clones) m.dispose();
    s.clones.length = 0;
    s.fades.length = 0;
  }

  /** 取景立即对准某位英雄（首次 / 减弱动态 / 重新进入） */
  private snapFit(s: HeroSlot): void {
    this.fitH = s.height;
    this.fitFrameH = s.frameH;
    this.fitIntroTop = s.introTop;
    this.fitIntroHW = s.introHalfW;
    this.fitR = s.radius;
    this.fitCy = s.cy;
    this.fitHalfW = s.halfW;
    this.introPull = 0;
  }

  /** 取景平滑跟随当前英雄的尺寸（岩熊更高更宽，切换时镜头随之推拉） */
  private followFit(s: HeroSlot, dt: number, calm: boolean): void {
    const k = calm ? 1 : 1 - Math.exp(-FIT_RATE * dt);
    this.fitH += (s.height - this.fitH) * k;
    this.fitFrameH += (s.frameH - this.fitFrameH) * k;
    this.fitIntroTop += (s.introTop - this.fitIntroTop) * k;
    this.fitIntroHW += (s.introHalfW - this.fitIntroHW) * k;
    this.fitR += (s.radius - this.fitR) * k;
    this.fitCy += (s.cy - this.fitCy) * k;
    this.fitHalfW += (s.halfW - this.fitHalfW) * k;
  }

  /** 名录和 HUD 用相同模型在待机姿态下拍一次头像，不向主镜头拷贝任何图片。 */
  private capturePortrait(pivot: THREE.Group, id: string, height: number): void {
    if (!['fox', 'falcon', 'bear'].includes(id) || this.portraits.has(id)) return;
    const r = this.renderer;
    const side = 192;
    const rt = new THREE.WebGLRenderTarget(side, side, { samples: 4, colorSpace: THREE.SRGBColorSpace });
    const prior = r.getRenderTarget();
    const stage = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(24, 1, .05, 12);
    const faceY = height * (id === 'bear' ? .74 : .762);
    camera.position.set(0, faceY + .06, height * 1.27);
    camera.lookAt(0, faceY, 0);
    stage.environment = this.scene.environment;
    stage.environmentIntensity = .38;
    stage.background = new THREE.Color(0x1a3033);
    const main = new THREE.DirectionalLight(0xffe8c7, 2.35);
    const edge = new THREE.DirectionalLight(0xffc177, 3.1);
    main.position.set(2, 4, 4);
    edge.position.set(-2, 3, -1);
    stage.add(new THREE.HemisphereLight(0xfff8ef, 0x746177, 1.42), main, edge, pivot);
    pivot.visible = true;
    pivot.rotation.y = -.12;
    try {
      r.setRenderTarget(rt);
      r.clear();
      r.render(stage, camera);
      const data = new Uint8Array(side * side * 4);
      r.readRenderTargetPixels(rt, 0, 0, side, side, data);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = side;
      const context = canvas.getContext('2d');
      if (!context) return;
      const img = context.createImageData(side, side);
      for (let y = 0; y < side; y++) {
        const row = (side - 1 - y) * side * 4;
        img.data.set(data.subarray(row, row + side * 4), y * side * 4);
      }
      context.putImageData(img, 0, 0);
      this.ctx.dom.ui.style.setProperty('--portrait-' + id, `url("${canvas.toDataURL('image/webp', .94)}")`);
      this.portraits.add(id);
    } finally {
      stage.remove(pivot);
      pivot.rotation.y = 0;
      pivot.visible = false;
      r.setRenderTarget(prior);
      rt.dispose();
    }
  }

  /** 相机在 (0, yc, d) 注视 (0, yt, 0) 时，点 (0, y, z) 在像平面（焦距 = 1）上的竖直坐标 */
  private static projectY(d: number, yc: number, yt: number, y: number, z: number): number {
    const tanP = (yt - yc) / d;
    const D = d - z;
    const dy = y - yc;
    return (dy - D * tanP) / (dy * tanP + D);
  }

  /** 脚底到头顶（转轴上，高 H）在像平面上的竖直跨度；d 为相机到转轴的水平距离 */
  private static spanAt(d: number, H: number, yc: number, yt: number): number {
    return HeroPreview.projectY(d, yc, yt, H, 0) - HeroPreview.projectY(d, yc, yt, 0, 0);
  }

  /** 让脚底到高 H 在像平面上的跨度等于 S 的相机距离（跨度随距离近似反比，几步迭代即收敛） */
  private static solveDist(S: number, H: number, yc: number, yt: number): number {
    let d = H / S;
    for (let i = 0; i < 6; i++) d *= HeroPreview.spanAt(d, H, yc, yt) / S;
    return d;
  }

  /** 根据骨骼外沿解出机位，再用偏轴投影留出操作区。场景与人物始终在同一透视中。 */
  private syncCamera(dt: number): void {
    const w = this.width, h = this.height, aspect = w / h;
    const blend = (v: number, to: number, speed: number) => this.reduced ? to : damp(v, to, speed, dt);
    this.zoom = blend(this.zoom, this.zoomGoal, 8);
    this.tilt = blend(this.tilt, this.tiltGoal, 12);
    this.lookX = blend(this.lookX, this.reduced ? 0 : this.pointerX, 3);
    this.lookY = blend(this.lookY, this.reduced ? 0 : this.pointerY, 3);

    this.gallery = blend(this.gallery, this.showcasing ? 1 : 0, 7.5);
    const gallery = this.gallery;
    const portrait = aspect <= 1;
    const home = this.home, report = this.report;
    const wide = aspect > 1.9;
    const sheet = (wide ? 670 : aspect <= 1.4 ? 690 : 620) / Math.max(1920, 1080 * aspect);
    const listAxis = (1 - sheet - .0375) / 2 + .038;
    const x = lerp(portrait ? .53 : lerp(lerp(listAxis, .694, home), .28, report), portrait ? .505 : .525, gallery);
    const Hb = Math.max(.5, this.fitH);
    const H0 = Math.max(Hb, this.fitFrameH);
    const k2 = 2 * TAN_HALF_FOV;
    const zoom = this.zoom * (1 - this.introPull);
    const top = lerp(portrait ? .018 : lerp(lerp(TOP_FRAC, .134, home), .048, report), .045, gallery);
    const baseFeet = portrait ? lerp(aspect < .5 ? .408 : .341, .33, home) : lerp(lerp(1 - FEET_FRAC, .831, home), .806, report);
    // 接近方形的窗口，播放控件正好在台沿下方。给鞋尖留出旋转余量。
    const galleryFeet = portrait ? .789 - .05 * THREE.MathUtils.smoothstep(aspect, .79, 1) : .869;
    const feet = lerp(baseFeet, galleryFeet, gallery);
    const span = Math.min(feet - (portrait ? .008 : TOP_HARD), (feet - top) * Math.pow(H0 / REF_H, SIZE_KEEP));
    const yc = (lerp(CAM_Y, .71, zoom) + this.lookY * .025 + this.tilt) * Hb;
    const yt = lerp(AIM_Y * Hb, .705 * H0, zoom);
    const wideRoom = aspect * lerp(portrait ? .85 : Math.min(.57, 1.15 / aspect), portrait ? .94 : .73, gallery);
    const full = Math.max(
      HeroPreview.solveDist(span * k2, H0, yc, yt),
      this.fitR / (TAN_HALF_FOV * wideRoom * WIDTH_FILL),
      H0 * .8,
    );
    const extra = Math.max(0, span - HeroPreview.spanAt(full, H0, yc, yt) / k2);
    const feetRow = feet - extra * .5;
    const intro = Math.max(
      full,
      HeroPreview.solveDist((feetRow - (portrait ? .012 : INTRO_EDGE)) * k2, Math.max(H0, this.fitIntroTop), yc, yt),
      this.fitIntroHW / (TAN_HALF_FOV * wideRoom * INTRO_WIDTH_FILL),
    );
    const distance = lerp(full, intro, this.introPull) * (1 - .428 * zoom);
    const offset = HeroPreview.projectY(distance, yc, yt, 0, 0) - (.5 - feetRow) * k2;
    const closeCentre = portrait ? lerp(feet / 2, .425, gallery) : .517;
    const shift = lerp(offset, (closeCentre - .5) * k2, zoom);
    const travel = this.reduced ? 0 : Math.sin(this.time * .24) * .027 + this.lookX * .047;
    const angle = travel + lerp(.09, -.165, home) + gallery * (.15 * Math.sin(this.yaw) + this.lookX * .07);
    const cam = this.camera;
    cam.position.set(distance * Math.sin(angle), yc, distance * Math.cos(angle));
    cam.lookAt(0, yt, 0);
    cam.setViewOffset(w, h, (.5 - x) * w, -shift * h / k2, w, h);
  }

  /** 由 Game.render 驱动。复用游戏画布，不改设备像素比、帧率及后处理状态。 */
  render(rawDt: number): boolean {
    if (!this.running || this.disposed || this.lost || !this.built) return false;
    const r = this.renderer;
    const canvas = r.domElement;
    if (!canvas.width || !canvas.height) return false;
    this.width = canvas.width;
    this.height = canvas.height;
    const dt = Math.min(MAX_DT, Math.max(0, rawDt));
    if (this.envDirty) this.buildEnvironment(r);
    this.home = this.reduced ? +(this.mode === 'home') : damp(this.home, +(this.mode === 'home'), 5.5, dt);
    this.report = this.reduced ? +(this.mode === 'summary') : damp(this.report, +(this.mode === 'summary'), 6, dt);
    this.tick(dt);
    this.syncCamera(dt);
    this.scenery?.update(this.time, this.theme, this.altar?.flare ?? 0, this.home, this.reduced);
    r.clear();
    this.scenery?.draw(r, this.camera, this.zoom, this.ctx.settings.quality);
    r.render(this.scene, this.camera);
    return true;
  }

  private tick(dt: number): void {
    const calm = this.reduced;
    const motion = calm ? REDUCED_SPEED : 1;
    this.time += dt;
    const t = this.time;

    if (calm) this.theme.copy(this.themeTarget);
    else this.theme.lerp(this.themeTarget, 1 - Math.exp(-7 * dt));

    this.updateYaw(dt, calm);
    const cur = this.current;
    if (cur) this.followFit(cur, dt, calm);
    const slots = this.slotList;
    const moving = this.freeze ? (this.steps > 0 ? 1 / 60 : 0) : dt * this.rate;
    for (const slot of slots) {
      this.updateSlot(slot, dt, this.showcasing && slot === cur ? moving : dt * motion);
    }
    if (this.steps > 0 && cur?.pivot.visible && !cur.introPending) this.steps--;
    this.warmStep();

    // 亮相拉远：包络本身是平滑的，亮相中直接跟随；切走英雄等导致目标骤降时按 PULL_RELEASE 平滑推回
    // （亮相中途重播时包络从 0 重新开始：先平滑回落，等上升沿追上再跟随）
    const inIntro = !!cur && cur.showing && !calm && cur.introT >= 0;
    const pullTarget = inIntro ? introEnvelope(cur.introT, cur.introHold, cur.introOut) : 0;
    const follow = pullTarget >= this.introPull || (inIntro && cur.introT >= PULL_IN_B);
    let pull = follow ? pullTarget : damp(this.introPull, pullTarget, PULL_RELEASE, dt);
    if (pull < 1e-3) pull = 0;
    this.introPull = pull;

    // 氛围
    const f = this.frameInfo;
    f.dt = dt * motion;
    f.t = t;
    f.calm = calm;
    f.yaw = this.yaw + (cur ? cur.cur.r : 0);
    f.cy = this.fitCy;
    f.halfW = this.fitHalfW;
    f.height = this.fitH;
    let flash = 0;
    const ambs = this.ambienceList;
    for (let i = 0; i < ambs.length; i++) {
      const a = ambs[i];
      // 鉴赏时撤去游离的前景浮石与电弧，保留动作本身的粒子和角色光。
      const visibility = this.showcasing ? 0 : a.target;
      if (a.vis !== visibility) a.vis = calm ? visibility : approach(a.vis, visibility, dt / AMB_FADE);
      const visible = a.vis > 0.001;
      a.amb.group.visible = visible;
      if (!visible) continue;
      a.amb.update(f, a.vis * a.vis * (3 - 2 * a.vis));
      flash = Math.max(flash, a.amb.flash);
    }
    this.flash = damp(this.flash, flash, 18, dt);

    // 祭台与灯光
    const altar = this.altar;
    altar?.update(dt, t, this.theme, motion, calm);
    const surge = altar ? altar.flare : 0;
    this.rimA.color.copy(this.theme);
    this.rimB.color.copy(this.theme);
    this.rimA.intensity = RIM_A * (1 + RIM_SURGE * surge);
    this.rimB.intensity = RIM_B * (1 + RIM_SURGE * surge);
    this.point.color.copy(this.theme);
    this.point.intensity =
      POINT_BASE * (calm ? 1 : 0.85 + 0.15 * Math.sin(t * 1.6)) + this.flash * POINT_FLASH + surge * POINT_SURGE;
  }

  /**
   * 朝向：拖拽时跟手并估算角速度；松手后惯性衰减，RETURN_DELAY 秒后用临界阻尼弹簧就近转回默认朝向
   * （目标叠加很慢的 ±4° 轻摆）。不会持续自转。
   */
  private updateYaw(dt: number, calm: boolean): void {
    if (this.dragId !== null) {
      if (dt > 0) this.spinVel = damp(this.spinVel, clamp(this.dragAcc / dt, -SPIN_MAX, SPIN_MAX), 18, dt);
      this.dragAcc = 0;
    } else {
      this.idle += dt;
      if (this.idle < RETURN_DELAY || this.showcasing) {
        this.spinVel *= Math.exp(-(calm ? 8 : INERTIA_DECAY) * dt);
        this.yaw += this.spinVel * dt;
      } else {
        const sway = calm ? 0 : Math.sin(this.time * SWAY_RATE) * SWAY_AMP;
        const target = this.yaw + angleDiff(this.yaw, this.restYaw + sway);
        const w = RETURN_OMEGA;
        this.spinVel += (w * w * (target - this.yaw) - 2 * w * this.spinVel) * dt;
        this.yaw += this.spinVel * dt;
      }
    }
    // 规约到默认朝向附近（旋转是周期的，不产生跳变）
    if (this.idle > RETURN_DELAY && this.dragId === null && !this.showcasing && this.zoomGoal < .05) {
      this.tiltGoal = damp(this.tiltGoal, 0, 4, dt);
    }
    const rel = this.yaw - this.restYaw;
    if (rel > Math.PI || rel < -Math.PI) this.yaw = this.restYaw + angleDiff(0, rel);
  }

  private updateSlot(s: HeroSlot, dt: number, rigDt: number): void {
    if (!s.pivot.parent) return;
    s.t += dt;
    const k = clamp01(s.t / s.dur);
    const to = s.showing ? REST : s.rig.show ? HIDDEN_NATIVE : FADED;
    const c = s.cur;
    let arrived = false;
    if (k >= 1) {
      copyPose(c, to);
      if (!s.showing) {
        s.introT = -1;
        s.pivot.visible = false;
        this.scene.remove(s.pivot);
        return;
      }
      arrived = true;
    } else {
      const from = s.from;
      let ey: number;
      let eo: number;
      if (s.showing) {
        // 入场时先恢复不透明度，再缓动到位
        const u = 1 - k;
        ey = 1 - u * u * u;
        const ko = Math.min(1, k * 1.6);
        eo = 1 - (1 - ko) * (1 - ko);
      } else {
        // 原生角色原地淡出，兼容模型轻微上提。
        ey = k * k;
        eo = Math.min(1, k * 1.25);
      }
      c.y = lerp(from.y, to.y, ey);
      c.s = lerp(from.s, to.s, ey);
      c.r = lerp(from.r, to.r, ey);
      c.o = lerp(from.o, to.o, eo);
    }
    const p = s.pivot;
    // 透明度接近 0 时整体隐藏（避免看不见的模型仍写深度、挡住后面的粒子）
    p.visible = c.o > 0.01;
    p.position.y = c.y;
    p.rotation.y = this.yaw + c.r;
    p.scale.setScalar(c.s);
    if (s.introT >= 0) {
      s.introT += rigDt;
      if (s.introT > s.introOut) s.introT = -1;
    }
    // 专属演出：开始入场就播出场（「从光柱冒出来」本身是出场的第一段），在本帧 update 之前触发，
    // 免得自带入场的英雄先在原地以待机姿势闪一帧；旧模型到位后再亮相
    if (s.introPending && s.showing && (s.rig.show ? s.t >= 0 : arrived)) {
      s.introPending = false;
      if ((!this.reduced || this.showcasing) && !s.broken) {
        try {
          s.rig.playIntro();
          s.introT = 0;
          if (s === this.current && this.pendingMotion !== null) {
            s.rig.show?.cue(this.pendingMotion - 2);
            this.pendingMotion = null;
          }
        } catch (err) {
          console.error('[HeroPreview] 英雄亮相动作出错', s.id, err);
        }
      }
    }
    // 先撤销上一帧的整组淡出，再由骨架写当前帧的火花、裂纹等动态透明度。
    if (s.fading) for (const f of s.fades) f.mat.opacity = f.base;
    if (p.visible && !s.broken && (rigDt > 0 || s.introT === 0)) {
      try {
        s.clock += rigDt;
        s.rig.update(rigDt, s.clock);
      } catch (err) {
        s.broken = true;
        console.error('[HeroPreview] 英雄模型 update 出错，已停止其动画', s.id, err);
      }
    }
    // 过渡透明度与当前帧的特效强度相乘。
    this.applyFade(s, c.o);
  }

  /**
   * 淡入淡出：半透明期间把材质切成 transparent 并按比例缩放不透明度；完全显现后恢复原始 transparent 与不透明度
   * （不透明材质回到不透明队列，保证与模型自带的加性特效的绘制次序正确）。切换 transparent 需要 needsUpdate。
   */
  private applyFade(s: HeroSlot, o: number): void {
    const fading = o < 0.999;
    if (fading !== s.fading) {
      s.fading = fading;
      const fades = s.fades;
      for (let i = 0; i < fades.length; i++) {
        const f = fades[i];
        const want = fading || f.transparent;
        if (f.mat.transparent !== want) {
          f.mat.transparent = want;
          f.mat.needsUpdate = true;
        }
      }
    }
    if (fading) for (const f of s.fades) {
      f.base = f.mat.opacity;
      f.mat.opacity *= o;
    }
  }

  // ───────────────────────────── 事件 ─────────────────────────────

  private readonly onPointerDown = (e: PointerEvent): void => {
    if (this.dragId !== null || e.button !== 0) return;
    this.dragId = e.pointerId;
    this.dragX = e.clientX;
    this.dragY = e.clientY;
    this.dragAcc = this.spinVel = this.idle = 0;
    this.host.setPointerCapture(e.pointerId);
    this.host.style.cursor = 'grabbing';
    e.preventDefault();
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    this.pointerX = (2 * e.clientX / window.innerWidth) - 1;
    this.pointerY = (2 * e.clientY / window.innerHeight) - 1;
    if (e.pointerId !== this.dragId) return;
    const dx = (e.clientX - this.dragX) * DRAG_YAW;
    this.tiltGoal = clamp(this.tiltGoal + (e.clientY - this.dragY) * .0018, -.21, .48);
    this.dragX = e.clientX;
    this.dragY = e.clientY;
    this.yaw += dx;
    this.dragAcc += dx;
  };

  private readonly onPointerUp = (e: PointerEvent): void => {
    if (e.pointerId === this.dragId) this.endDrag();
  };

  private endDrag(): void {
    if (this.dragId === null) return;
    const id = this.dragId;
    this.dragId = null;
    this.idle = 0;
    this.host.style.cursor = '';
    if (this.host.hasPointerCapture(id)) this.host.releasePointerCapture(id);
  }

  private readonly onWheel = (e: WheelEvent): void => {
    if (e.ctrlKey || this.mode === 'summary') return;
    e.preventDefault();
    const delta = e.deltaY * (e.deltaMode === 1 ? 20 : e.deltaMode === 2 ? 180 : 1);
    this.setZoom(this.zoomGoal - clamp(delta * .0025, -.4, .4));
  };

  private readonly onDoubleClick = (): void => {
    if (this.mode !== 'summary') this.replay();
  };

  private readonly onContextLost = (e: Event): void => {
    e.preventDefault();
    this.lost = true;
  };

  private readonly onContextRestored = (): void => {
    this.lost = false;
    // PMREM 是 GPU 渲染出来的，上下文丢失后内容无法自动恢复；下一帧（three 自身完成恢复后）重建
    this.envDirty = true;
  };

  private readonly onMotionPref = (e: MediaQueryListEvent): void => {
    this.reduced = e.matches;
  };
}
