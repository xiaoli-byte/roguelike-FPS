/**
 * 肥遗（feiyi，第一章精英）：《山海经·北山经》「有蛇一首两身，名曰肥遗，见则其国大旱」。设计稿 docs/ch1-elites-bosses.md 第 4 节。
 * 大旱的征兆。狡猾、贪，喜欢把猎物圈起来。天生精英（rank: 'elite'）。
 *
 * - 两条身子（程序化的管子，贴图是身子四视图绕圆柱展开的 public/assets/desert/feiyi_body.webp）：各自从一处沙洞拱出来，
 *   像两条没头的蛇立在沙上摆，尾尖朝着人。横扫（贴地扫一扇面，跳得过去）、砸地（立直了往人那边拍下来，先亮一条线）；
 *   出过两招就钻回沙里，沙面鼓着一道走到人身边另一处再拱出来。身子挡路也挡子弹，打身子只有三成伤害。
 * - 头（Tripo 模型 SK_Elite_Feiyi：蛇头连脖子，脖子上一道金箍，金箍以下分叉的两截埋在沙里）：平时藏在沙下。
 *   每隔一阵从两条身子中间（两个沙洞的正中）先鼓一个沙包、钻出来，露头两秒半：人在近处就咬，远了就吐三团日火（落地烧一片）。
 *   额上的日鳞是弱点（爆头）。
 * - 半血后：两条身子收成一个圈把人围在里头，越绞越小——圈是一道道拱出沙面、绕着圈游的身子，碰到就挨一下、被弹回圈里；
 *   头在圈里从人脚下连咬三口（脚下先鼓沙包）。咬完松开，过一阵再绞。
 * 弱点：头（露头时）/ 额上日鳞（暴击）。
 *
 * 状态机（头，this.state）：under → mound → rise → up → sink → under。
 * 身子各自：hidden → emerge → idle ⇄ 横扫（sweepWind → sweep → recover）/ 砸地（slamWind → slam → lie → rise）→ burrow → travel → emerge；
 * 绞：两条身子 burrow → coil（圈，coilWarn → coilEmerge → coil → coilSink）→ 回到上面那套。
 */
import * as THREE from 'three';
import type { DamageRequest, DamageResult, GameContext, SpawnOptions } from '../../core/types';
import { clamp01 } from '../../core/math';
import type { ScaledEnemyDef } from '../EnemyBase';
import { StandardEnemy } from '../StandardEnemy';
import type { NativeBody } from '../../assets/NativeRig';
import { attackDirector } from '../AttackTokens';
import { HazardSet } from '../bosses/Hazards';
import { Geo, flat, joint, part } from '../Models';
import { rayCapsuleEnter, raySphereEnter, WEAKPOINT_WINDOW } from '../../combat/HitZone';

export const FEIYI_DEF: ScaledEnemyDef = {
  id: 'feiyi',
  name: '肥遗',
  // 天生精英：血、甲 × 2.6、体型 × 1.25、伤害 × 1.25 是基类按 rank 加的；这里写的是加之前的数
  hp: 820,
  armor: 50,
  speed: 6,
  radius: 0.4,
  height: 1.3,
  damage: 28,
  coins: [20, 28],
  essence: 6,
  headY: 1.0,
  headRadius: 0.42,
  knockbackResist: 1,
  color: 0xd0582a,
  scale: 1.55,
  rank: 'elite',
  affixExclusions: ['swift', 'shielded', 'volatile', 'frenzied'],
  weakBone: 'sun',
  role: 'heavy',
  placement: 'assault',
};

const C = {
  sand: 0x8c7253, sandTop: 0xa8895f, dust: 0xd8bb8a, red: 0xc0462a, gold: 0xe8b040,
  sun: 0xffb830, sunHot: 0xfff2c0, fire: 0xff7a20, warn: 0xff6a20, body: 0xb84a2c, belly: 0xead2a0,
};

// ───────────── 尺寸（模型单位，× sizeScale = 米；sizeScale = 1.55 × 精英 1.25 ≈ 1.94：头露出沙面 2.3 米高、两米宽） ─────────────
/** 金箍上沿（露头时埋到这里：沙面上露出金箍以上的脖子和头） */
const RING_Y = 1.82;
/** 头顶（藏着时整颗头埋到沙面以下） */
const HEAD_TOP = 3.02;
/** 头、日鳞、嘴在模型空间的位置（X = 左、Y = 上、Z = 前；骨骼配置 creature_rigs/SK_Elite_Feiyi.json 换过来的） */
const HEAD_C: readonly [number, number, number] = [0, 2.62, 0.08];
const SUN_C: readonly [number, number, number] = [0, 2.77, 0.3];
const MOUTH_C: readonly [number, number, number] = [0, 2.42, 0.5];
const HEAD_R = 0.46;
const SUN_R = 0.17;
/** 身子半径（0.58 米，比头下的脖子粗一圈）、露出沙面的长度（6.6 米）、埋着的一截 */
const BODY_R = 0.3;
const BODY_VIS = 3.4;
const BODY_BURY = 1.3;
/** 贴图一段（金箍正中到下一道金箍正中）长多少个身子半径（feiyi_body_texture.py：244 / 75 像素） */
const TILE_R = 244 / 75;
/** 管子沿长度的圈数、一圈的边数、链条节数 */
const RINGS = 72;
const SIDES = 14;
const K = 24;

// ───────────── 招式 ─────────────
const HOME_R = 24;
/** 身子挨打的倍率（头之外） */
const BODY_TAKEN = 0.3;
// 头
const HEAD_CD = [6.5, 8.5] as const;
const MOUND_TIME = 1.0;
const RISE_TIME = 0.3;
const UP_TIME = 2.5;
const SINK_TIME = 0.4;
const BITE_RANGE = 3.6;
const BITE_DAMAGE = 1.1;
const RISE_DAMAGE = 0.8;
const SPIT_DAMAGE = 0.7;
const FIRE_DAMAGE = 0.22;
// 身子
const BODY_ATK_GAP = [1.4, 2.4] as const;
const SWEEP_WIND = 0.8;
const SWEEP_TIME = 0.5;
const SWEEP_HALF = 1.15;
const SWEEP_DAMAGE = 0.8;
const SLAM_WIND = 0.95;
const SLAM_TIME = 0.16;
const SLAM_LIE = 1.1;
const SLAM_DAMAGE = 1.0;
const BURROW_TIME = 0.55;
const EMERGE_TIME = 0.6;
const TRAVEL_SPEED = 11;
// 绞
const COIL_HP = 0.5;
const COIL_CD = [10, 13] as const;
const COIL_R0 = 8;
const COIL_RMIN = 3.6;
const COIL_TIME = 8.5;
const COIL_WARN = 0.9;
const COIL_BITES = 3;
const COIL_DAMAGE = 0.5;
const COIL_UP = 1.5;

/** 身子正在出招（这时候不能叫它钻下去绞人） */
const ATTACKING = /^(sweepWind|sweep|slamWind|slam)$/;

const AX = new THREE.Vector3(1, 0, 0);
const AY = new THREE.Vector3(0, 1, 0);
const AZ = new THREE.Vector3(0, 0, 1);
const _p = new THREE.Vector3();
const _q = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _t = new THREE.Vector3();
const _n = new THREE.Vector3();
const _bn = new THREE.Vector3();

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const smooth = (t: number): number => { const x = clamp01(t); return x * x * (3 - 2 * x); };
const wrapPi = (a: number): number => { let x = (a + Math.PI) % (Math.PI * 2); if (x < 0) x += Math.PI * 2; return x - Math.PI; };

// ───────────── 身子的贴图（模块加载时就开始载，第一只冒出来之前早就到了） ─────────────

let bodyMaps: { map: THREE.Texture; mr: THREE.Texture } | null = null;
function bodyTextures(): { map: THREE.Texture; mr: THREE.Texture } | null {
  if (bodyMaps || typeof document === 'undefined') return bodyMaps;
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  const load = (f: string, srgb: boolean): THREE.Texture => {
    const t = new THREE.TextureLoader().load(`${base}assets/desert/${f}`, undefined, undefined, err => console.warn('[feiyi] 身子贴图没载上', f, err));
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  bodyMaps = { map: load('feiyi_body.webp', true), mr: load('feiyi_body_mr.webp', false) };
  return bodyMaps;
}
bodyTextures();

/** 沙洞口 / 沙包：一圈（或一个鼓包）沙，外沿透明渐隐进地面。profile = [半径, 高] 列表（单位米，按 1 缩放） */
function sandGeometry(profile: readonly (readonly [number, number])[]): THREE.BufferGeometry {
  const pts = profile.map(([r, y]) => new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(pts, 28);
  const pos = g.getAttribute('position');
  const rMax = profile[profile.length - 1][0];
  const col = new Float32Array(pos.count * 4);
  const cBase = new THREE.Color(C.sand), cTop = new THREE.Color(C.sandTop);
  for (let i = 0; i < pos.count; i++) {
    const r = Math.hypot(pos.getX(i), pos.getZ(i));
    const k = clamp01(pos.getY(i) / 0.5);
    const c = cBase.clone().lerp(cTop, k);
    col[i * 4] = c.r; col[i * 4 + 1] = c.g; col[i * 4 + 2] = c.b;
    col[i * 4 + 3] = 0.85 * clamp01((rMax - r) / (rMax * 0.45));
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 4));
  return g;
}
let rimGeo: THREE.BufferGeometry | null = null;
let moundGeo: THREE.BufferGeometry | null = null;

interface Body {
  mesh: THREE.Mesh;
  geo: THREE.BufferGeometry;
  rim: THREE.Mesh;
  hole: THREE.Vector3;
  mode: 'stand' | 'coil';
  state: string;
  t: number;
  /** 露出多少：0 = 埋着，1 = 全出来 */
  e: number;
  th: Float32Array;
  ph: Float32Array;
  /** 链条节点（站着时，K + 1 个点） */
  chain: Float32Array;
  /** 管子每一圈的中心、半径、沿身子的弧长（贴图 v） */
  pts: Float32Array;
  rad: Float32Array;
  arc: Float32Array;
  /** 每一圈所在处的地面高 */
  gnd: Float32Array;
  seed: number;
  yaw: number;
  attacks: number;
  idleFor: number;
  // 横扫
  a0: number; a1: number; prevA: number; lag: number;
  // 砸地
  slamYaw: number; slamLen: number;
  hit: boolean;
  // 钻沙赶路
  from: THREE.Vector3; to: THREE.Vector3; travelTime: number; trailAcc: number;
  // 绞
  coilStart: number;
}

export class Feiyi extends StandardEnemy {
  private readonly hazards: HazardSet;
  private readonly home = new THREE.Vector3();
  /** 头钻出来的地方（两个沙洞的正中；绞的时候跟着人脚下）：y = 那儿的地面 */
  private readonly headAt = new THREE.Vector3();
  private readonly bodies: Body[] = [];
  private headLevel = 0;
  private headCd = 3;
  private bodyAtkCd = 1.5;
  private biteT = -1;
  private bitHit = false;
  private spitT = -1;
  private spat = false;
  private upActions = 0;
  // 绞
  private phase2 = false;
  private coiling = false;
  private coilCd = 0;
  private readonly coilC = new THREE.Vector3();
  private coilR = COIL_R0;
  private coilT = 0;
  private coilState = '';
  private coilBites = 0;
  private coilHitCd = 0;
  private coilOut = 0;
  private coilSpin = 0;
  private readonly coilGnd = new Float32Array(64);
  private readonly coilDive = new Float32Array(64);
  private coilSampledR = -1;
  // 姿态
  private pBite = 0;
  private pSpit = 0;
  private pRoar = 0;
  private pDeath = 0;
  // 模型锚点（头骨头的局部坐标）
  private headBone: THREE.Object3D | null = null;
  private readonly headLocal2 = new THREE.Vector3();
  private readonly sunLocal = new THREE.Vector3();
  private readonly mouthLocal = new THREE.Vector3();
  private mound: THREE.Mesh | null = null;
  private moundLevel = 0;
  private bodyMat: THREE.MeshStandardMaterial | null = null;
  private sparkAt = 0;
  private deathHeadFrom = 0;
  // 白模
  private headPart!: THREE.Object3D;

  constructor(ctx: GameContext, opts: SpawnOptions) {
    super(ctx, FEIYI_DEF, opts);
    this.state = 'under';
    this.hazards = new HazardSet(ctx, this);
    this.home.copy(this.position);
    this.headAt.copy(this.position);
    installBodyArmour(ctx);
  }

  /** 挨打不后仰、不被打断（头一钻出来就是两秒半的窗口） */
  override get superArmor(): boolean {
    return true;
  }

  /** 它在沙下听得见脚步：这间房里就看得见 */
  override canSeePlayer(): boolean {
    return this.distToPlayerXZ() < 70;
  }

  private get headUp(): boolean {
    return this.headLevel > 0.5;
  }

  // ───────────── 模型（白模兜底：美术没载到时的样子） ─────────────

  protected override buildModel(): THREE.Object3D {
    const root = new THREE.Group();
    const red = flat(C.red), belly = flat(C.belly), gold = flat(C.gold, { rough: 0.35 });
    const neck = joint(root, 0, RING_Y, 0);
    part(neck, Geo.box(0.42, 0.14, 0.42), gold, 0, 0, 0);
    part(neck, Geo.box(0.36, 0.6, 0.36, 'bottom'), belly, 0, 0.05, 0);
    this.headPart = joint(neck, 0, 0.6, 0);
    part(this.headPart, Geo.ico(0.42, 1), red, 0, 0.2, 0.05).scale.set(1.1, 0.8, 1.2);
    part(this.headPart, Geo.ico(0.12, 1), gold, 0, 0.42, 0.25);
    this.setHeadAnchor(this.headPart, 0, 0.2, 0.05);
    return root;
  }

  protected override afterInit(): void {
    const n = this.nativeBody;
    const head = n?.pose.bone('head') ?? null;
    this.root.updateMatrixWorld(true);
    // 头心、日鳞、嘴：模型空间的位置换成头骨头的局部坐标（此刻是绑定姿势），之后跟着骨骼动画走
    const host = head ?? this.headPart;
    this.headBone = host;
    const toLocal = (p: readonly [number, number, number], out: THREE.Vector3): void => {
      this.model.localToWorld(out.set(p[0], p[1], p[2]));
      host.worldToLocal(out);
    };
    toLocal(HEAD_C, this.headLocal2);
    toLocal(SUN_C, this.sunLocal);
    toLocal(MOUTH_C, this.mouthLocal);
    this.setHeadAnchor(host, this.headLocal2.x, this.headLocal2.y, this.headLocal2.z);
    // 精英金环挂在模型脚底（分叉那两截的底），埋在沙里看不见；肥遗的位置靠两条身子和沙包认
    for (const c of this.model.children) if ((c as THREE.Mesh).geometry instanceof THREE.TorusGeometry) c.visible = false;
    this.makeBodies();
    this.hazards.prewarm();
  }

  private makeBodies(): void {
    const maps = bodyTextures();
    const mat = new THREE.MeshStandardMaterial({
      color: 0xf2e6dc, map: maps?.map ?? null, roughnessMap: maps?.mr ?? null, metalnessMap: maps?.mr ?? null,
      // 场景没有环境贴图：金属度拉满的金箍只剩高光、一片发黑；压到 0.4，金还是金、又有一点光泽
      roughness: maps ? 1 : 0.62, metalness: maps ? 0.4 : 0, emissive: 0x000000,
    });
    this.bodyMat = this.ownMaterial(mat);
    this.flashMats.push({ mat, baseEmissive: mat.emissive.clone(), baseIntensity: mat.emissiveIntensity });
    rimGeo ??= sandGeometry([[0.0, -0.3], [0.5, -0.05], [0.56, 0.16], [0.72, 0.26], [0.98, 0.17], [1.3, 0.06], [1.75, 0]]);
    moundGeo ??= sandGeometry([[0, 0.62], [0.35, 0.57], [0.75, 0.42], [1.1, 0.22], [1.45, 0.07], [1.8, 0]]);
    const sandMat = this.ownMaterial(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, transparent: true, depthWrite: false, roughness: 1, metalness: 0 }));
    const vtx = (RINGS + 1) * (SIDES + 1);
    for (let k = 0; k < 2; k++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vtx * 3), 3).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(vtx * 3), 3).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(vtx * 2), 2).setUsage(THREE.DynamicDrawUsage));
      const idx: number[] = [];
      for (let i = 0; i < RINGS; i++) for (let j = 0; j < SIDES; j++) {
        const a = i * (SIDES + 1) + j, b = a + SIDES + 1;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
      geo.setIndex(idx);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.visible = false;
      this.ctx.scene.add(mesh);
      const rim = new THREE.Mesh(rimGeo, sandMat);
      rim.visible = false;
      rim.renderOrder = 2;
      this.ctx.scene.add(rim);
      const b: Body = {
        mesh, geo, rim, hole: new THREE.Vector3(), mode: 'stand', state: 'hidden', t: 0, e: 0,
        th: new Float32Array(K), ph: new Float32Array(K), chain: new Float32Array((K + 1) * 3),
        pts: new Float32Array((RINGS + 1) * 3), rad: new Float32Array(RINGS + 1), arc: new Float32Array(RINGS + 1), gnd: new Float32Array(RINGS + 1),
        seed: k * 2.3 + this.ctx.rng.range(0, 6), yaw: 0, attacks: 0, idleFor: 0,
        a0: 0, a1: 0, prevA: 0, lag: 1, slamYaw: 0, slamLen: 0, hit: false,
        from: new THREE.Vector3(), to: new THREE.Vector3(), travelTime: 1, trailAcc: 0, coilStart: 0,
      };
      this.bodies.push(b);
    }
    const mound = new THREE.Mesh(moundGeo, sandMat);
    mound.visible = false;
    mound.renderOrder = 2;
    this.ctx.scene.add(mound);
    this.mound = mound;
    // 出生：两个沙洞挑在人身边，两条身子先后拱出来
    this.pickHoles(true);
    for (const [k, b] of this.bodies.entries()) {
      this.idleShape(b, 0);
      for (let j = 0; j < K; j++) { b.th[j] = this.tth[j]; b.ph[j] = this.tph[j]; }
      b.state = 'wait';
      b.t = -0.25 - 0.45 * k;
    }
  }

  // ───────────── 位置 / 命中 ─────────────

  private headPoint(local: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const h = this.headBone;
    if (!h) return out.set(this.headAt.x, this.headAt.y + 1, this.headAt.z);
    h.updateWorldMatrix(true, false);
    return out.copy(local).applyMatrix4(h.matrixWorld);
  }

  /** 血条、伤害数字按头算：头藏着的时候放在沙包（两条身子正中）上方 */
  override getHeadCenter(out: THREE.Vector3): THREE.Vector3 {
    if (this.alive && this.age >= this.spawnDuration && !this.headUp) return out.set(this.headAt.x, this.headAt.y + 1.25 * this.sizeScale, this.headAt.z);
    return super.getHeadCenter(out);
  }

  /** 追踪弹、范围伤害瞄哪儿：露头时瞄头；不然瞄离人近的那条身子露出来的中段 */
  override getBodyCenter(out: THREE.Vector3): THREE.Vector3 {
    if (this.headUp || !this.alive) return this.headPoint(this.headLocal2, out);
    let best = Infinity;
    const pl = this.ctx.player.position;
    out.set(this.headAt.x, this.headAt.y + 1, this.headAt.z);
    for (const b of this.bodies) {
      if (b.e < 0.2 || !b.mesh.visible) continue;
      for (let i = 8; i <= RINGS; i += 8) {
        if (b.pts[i * 3 + 1] < b.gnd[i] + 0.2) continue;
        const dx = b.pts[i * 3] - pl.x, dz = b.pts[i * 3 + 2] - pl.z, d = dx * dx + dz * dz;
        if (d < best) { best = d; out.set(b.pts[i * 3], b.pts[i * 3 + 1], b.pts[i * 3 + 2]); }
      }
    }
    return out;
  }

  /** 命中：露头时头一颗球、额上日鳞（暴击）；两条身子露出沙面的部分一串胶囊（挡子弹） */
  override raycastHit(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, out: { distance: number; headshot: boolean }): boolean {
    if (!this.alive) return false;
    if (this.age < this.spawnDuration) return false;
    let tb = this.rayBodies(origin, dir, maxDist);
    let th = -1;
    if (this.headLevel > 0.35) {
      const s = this.sizeScale;
      const tHead = raySphereEnter(origin, dir, this.headPoint(this.headLocal2, _a), HEAD_R * s, maxDist);
      if (tHead >= 0 && (tb < 0 || tHead < tb)) tb = tHead;
      th = raySphereEnter(origin, dir, this.headPoint(this.sunLocal, _a), SUN_R * s, maxDist);
    }
    if (th >= 0 && (tb < 0 || th <= tb)) { out.distance = th; out.headshot = true; return true; }
    if (tb < 0) return false;
    out.distance = tb;
    out.headshot = th >= 0 && th < tb + WEAKPOINT_WINDOW * 0.3;
    return true;
  }

  private rayBodies(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): number {
    let best = -1;
    for (const b of this.bodies) {
      if (!b.mesh.visible) continue;
      for (let i = 0; i < RINGS; i += 3) {
        const j = Math.min(RINGS, i + 3);
        const r = Math.max(b.rad[i], b.rad[j]);
        if (r < 0.05) continue;
        if (b.pts[i * 3 + 1] + r < b.gnd[i] && b.pts[j * 3 + 1] + r < b.gnd[j]) continue;
        _a.set(b.pts[i * 3], b.pts[i * 3 + 1], b.pts[i * 3 + 2]);
        _b.set(b.pts[j * 3], b.pts[j * 3 + 1], b.pts[j * 3 + 2]);
        const t = rayCapsuleEnter(origin, dir, _a, _b, r, maxDist);
        if (t >= 0 && (best < 0 || t < best)) best = t;
      }
    }
    return best;
  }

  /** 这一下的倍率：落在身子上（不是头、不是日鳞）只吃三成，迸金屑 */
  armourFactor(req: DamageRequest): number {
    if (req.source === 'status' || req.headshot) return 1;
    const p = req.point;
    if (this.headLevel > 0.35) {
      if (!p) return 1;
      if (p.distanceTo(this.headPoint(this.headLocal2, _q)) < HEAD_R * this.sizeScale + 0.35) return 1;
    }
    const now = this.ctx.time.now;
    if (p && now - this.sparkAt > 0.08) {
      this.sparkAt = now;
      this.ctx.fx.burst(p, Math.random() < 0.5 ? C.gold : C.red, 5, 4, 0.3, 0.06 * this.sizeScale, 8);
      this.ctx.audio.play('hit_armor', { position: p, volume: 0.35, pitch: 0.8 });
    }
    return BODY_TAKEN;
  }

  // ───────────── 每帧 ─────────────

  override update(dt: number): void {
    super.update(dt);
    this.hazards.update(dt);
    if (this.bodies.length === 0) return;
    if (this.alive && this.age >= this.spawnDuration) {
      for (const b of this.bodies) this.stepBody(b, dt);
      if (this.coiling) this.stepCoil(dt);
      this.pushPlayer();
    }
    for (const b of this.bodies) this.buildBody(b);
    this.placeHead(dt);
  }

  /** 头：模型按露出多少往沙下沉；位置 = 沙包处（头藏着的时候逻辑位置挪到沙下，不挡人、不跟别的怪挤） */
  private placeHead(dt: number): void {
    const s = this.sizeScale;
    const lvl = this.alive ? this.headLevel : Math.max(this.headLevel, this.pDeath);
    this.root.position.set(this.headAt.x, this.headAt.y, this.headAt.z);
    // 出生那 0.7 秒基类在放大模型：头照样埋着（不然整条「倒 Y」带着分叉从沙面上长出来）
    const sink = (RING_Y + (1 - lvl) * (HEAD_TOP - RING_Y + 0.15)) * s;
    this.model.position.set(0, -sink - (this.alive ? 0 : this.deathSink()), 0.4 * this.pBite * s);
    this.model.visible = lvl > 0.01;
    this.position.set(this.headAt.x, this.headAt.y - (this.headUp || !this.alive ? 0 : 4), this.headAt.z);
    this.velocity.set(0, 0, 0);
    this.radius = this.headUp ? 0.45 * s : 0.01;
    // 沙包：鼓起来、头钻出来以后留一圈在脖子周围
    const m = this.mound;
    if (m) {
      const want = this.state === 'mound' ? smooth(this.stateTime / MOUND_TIME) : 0;
      this.moundLevel = mix(this.moundLevel, want, 1 - Math.exp(-10 * dt));
      const collar = this.alive ? lvl : 0;
      m.visible = this.moundLevel > 0.02 || collar > 0.02;
      if (m.visible) {
        m.geometry = this.moundLevel >= collar * 0.6 ? (moundGeo as THREE.BufferGeometry) : (rimGeo as THREE.BufferGeometry);
        const ws = 0.95 * s;
        m.position.set(this.headAt.x, this.headAt.y - 0.02, this.headAt.z);
        if (m.geometry === moundGeo) m.scale.set(ws * (0.7 + 0.3 * this.moundLevel), ws * this.moundLevel, ws * (0.7 + 0.3 * this.moundLevel));
        else m.scale.set(ws * 0.8, ws * 0.8 * collar, ws * 0.8);
      }
    }
  }

  // ───────────── 头 ─────────────

  protected override ai(dt: number): void {
    const rate = this.attackRate;
    this.headCd -= dt * rate;
    this.bodyAtkCd -= dt * rate;
    this.coilCd -= dt * rate;
    this.glowTarget[0] = 0;
    const pl = this.ctx.player.position;
    // 半血：绞
    if (!this.phase2 && this.hp <= this.maxHp * COIL_HP) {
      this.phase2 = true;
      this.coilCd = 0;
      this.ctx.audio.play('boss_roar', { position: this.headAt, volume: 0.9, pitch: 0.75 });
    }
    // 该绞了：不再出新招，等两条身子手上的那一招打完、头缩回去，就一起钻下去
    if (this.phase2 && !this.coiling && this.coilCd <= 0 && this.state === 'under' && this.bodies.every(b => !ATTACKING.test(b.state))) this.beginCoil();
    switch (this.state) {
      case 'under':
        this.headLevel = 0;
        if (this.coiling) {
          if (this.coilState === 'coil' && this.coilBites < COIL_BITES && this.headCd <= 0) this.beginMound();
        } else if (this.headCd <= 0 && !(this.phase2 && this.coilCd <= 0) && this.bodies.every(b => b.mode === 'stand' && b.e > 0.9 && b.state !== 'travel')) {
          if (this.requestAttack('heavy', MOUND_TIME + RISE_TIME + UP_TIME)) this.beginMound();
          else this.headCd = 0.5;
        }
        break;
      case 'mound': {
        // 绞的时候沙包跟着人脚下走（最后 0.45 秒锁住）
        if (this.coiling && this.stateTime < MOUND_TIME - 0.45) this.spotAt(pl.x, pl.z, true);
        this.faceTowards(pl, 3, dt);
        if (Math.random() < dt * 14) this.ctx.fx.burst(_p.set(this.headAt.x + (Math.random() - 0.5) * 1.6, this.headAt.y + 0.2, this.headAt.z + (Math.random() - 0.5) * 1.6), C.dust, 2, 2.5, 0.5, 0.16 * this.sizeScale, 6);
        if (this.stateTime >= MOUND_TIME) this.beginRise();
        break;
      }
      case 'rise':
        this.headLevel = smooth(this.stateTime / RISE_TIME);
        this.faceTowards(pl, 6, dt);
        if (this.stateTime >= RISE_TIME) {
          this.headLevel = 1;
          this.setState('up');
          this.upActions = 0;
        }
        break;
      case 'up': {
        this.headLevel = 1;
        this.faceTowards(pl, this.biteT >= 0 ? 1 : 4, dt);
        this.glowTarget[0] = 1;
        const upTime = this.coiling ? COIL_UP : UP_TIME;
        const d = Math.hypot(pl.x - this.headAt.x, pl.z - this.headAt.z);
        if (this.biteT < 0 && this.spitT < 0 && this.stateTime >= 0.2 && this.stateTime < upTime - 0.7 && this.upActions < 2) {
          if (d <= BITE_RANGE * this.sizeScale / 1.6) this.beginBite();
          else if (!this.coiling && this.upActions === 0) this.beginSpit();
        }
        this.tickBite(dt);
        this.tickSpit(dt);
        if (this.stateTime >= upTime && this.biteT < 0 && this.spitT < 0) this.beginSink();
        break;
      }
      case 'sink':
        this.headLevel = 1 - smooth(this.stateTime / SINK_TIME);
        if (this.stateTime >= SINK_TIME) {
          this.headLevel = 0;
          this.setState('under');
          this.releaseAttack();
          this.headCd = this.coiling ? 0.5 : this.ctx.rng.range(HEAD_CD[0], HEAD_CD[1]);
          if (!this.coiling) this.spotMid();
        }
        break;
      default:
        this.setState('under');
    }
    if (!this.coiling) this.scheduleBodies(dt);
  }

  private beginMound(): void {
    if (!this.coiling) this.spotMid();
    else this.spotAt(this.ctx.player.position.x, this.ctx.player.position.z, true);
    this.setState('mound');
    this.hazards.groundWarning(this.headAt.x, this.headAt.y + 0.05, this.headAt.z, 1.45 * this.sizeScale / 1.6 + 0.4, MOUND_TIME, C.warn);
    this.ctx.audio.play('skill_earth', { position: this.headAt, volume: 0.6, pitch: 0.7 });
  }

  /** 破沙：站在沙包上的被顶飞 */
  private beginRise(): void {
    this.setState('rise');
    const s = this.sizeScale;
    this.hazards.blast(this.headAt.x, this.headAt.y, this.headAt.z, 1.35 * s / 1.6 + 0.3, FEIYI_DEF.damage * RISE_DAMAGE * (this.coiling ? 1.2 : 1), { knockback: 6, knockUp: 7, maxHeight: 2.2 });
    this.ctx.fx.burst(_p.set(this.headAt.x, this.headAt.y + 0.4, this.headAt.z), C.dust, 26, 6, 0.9, 0.3 * s, 7);
    this.ctx.fx.burst(_p, C.sand, 14, 4, 0.7, 0.18 * s, 9);
    this.ctx.audio.play('explosion', { position: this.headAt, volume: 0.55, pitch: 0.6 });
    this.ctx.audio.play('boss_roar', { position: this.headAt, volume: 0.6, pitch: 1.35 });
    this.quake(0.25, 18, 0.25);
    if (this.coiling) this.coilBites++;
  }

  private beginSink(): void {
    this.setState('sink');
    this.ctx.fx.burst(_p.set(this.headAt.x, this.headAt.y + 0.3, this.headAt.z), C.dust, 14, 3.5, 0.7, 0.24 * this.sizeScale, 6);
    this.ctx.audio.play('skill_earth', { position: this.headAt, volume: 0.45, pitch: 0.9 });
  }

  /** 咬：往前一探，探到头的那一下嘴前一团判定 */
  private beginBite(): void {
    this.biteT = 0;
    this.bitHit = false;
    this.upActions++;
    this.ctx.audio.play('enemy_melee', { position: this.headAt, volume: 0.8, pitch: 0.6 });
  }

  private tickBite(dt: number): void {
    if (this.biteT < 0) return;
    this.biteT += dt;
    if (!this.bitHit && this.biteT >= 0.22) {
      this.bitHit = true;
      this.headPoint(this.mouthLocal, _a);
      const s = this.sizeScale;
      _a.x += Math.sin(this.facing) * 0.35 * s;
      _a.z += Math.cos(this.facing) * 0.35 * s;
      if (this.hazards.blast(_a.x, this.headAt.y, _a.z, 0.85 * s, FEIYI_DEF.damage * BITE_DAMAGE, { knockback: 8, knockUp: 3, maxHeight: 2.6 })) {
        this.ctx.audio.play('blade_hit', { position: _a, volume: 0.9, pitch: 0.7 });
      }
      this.ctx.fx.burst(_a, C.belly, 6, 3, 0.3, 0.08 * s, 6);
    }
    if (this.biteT >= 0.75) this.biteT = -1;
  }

  /** 吐日火：仰头张嘴，三团日火落在人脚下和两边，落地烧一片 */
  private beginSpit(): void {
    this.spitT = 0;
    this.spat = false;
    this.upActions++;
    this.ctx.audio.play('enemy_charge', { position: this.headAt, volume: 0.8, pitch: 0.75 });
  }

  private tickSpit(dt: number): void {
    if (this.spitT < 0) return;
    this.spitT += dt;
    if (!this.spat && this.spitT >= 0.6) {
      this.spat = true;
      const pl = this.ctx.player, s = this.sizeScale;
      this.headPoint(this.mouthLocal, _a);
      const dx = pl.position.x - this.headAt.x, dz = pl.position.z - this.headAt.z, d = Math.max(1, Math.hypot(dx, dz));
      const sx = -dz / d, sz = dx / d;
      for (const k of [0, -1, 1]) {
        const lead = k === 0 ? 0.55 : 0.25;
        const tx = pl.position.x + pl.velocity.x * lead + sx * k * 2.8, tz = pl.position.z + pl.velocity.z * lead + sz * k * 2.8;
        let ty = this.ctx.world.groundHeight(tx, tz, pl.position.y + 2);
        if (!Number.isFinite(ty)) ty = pl.position.y;
        this.hazards.lob({
          from: _a.clone(), to: new THREE.Vector3(tx, ty, tz), time: 0.85 + 0.12 * Math.abs(k), arc: 2.4, radius: 1.5,
          damage: FEIYI_DEF.damage * SPIT_DAMAGE, color: C.sun, kind: 'meteor', element: 'fire', scale: 0.32,
          onLand: (p) => {
            this.hazards.zone({ x: p.x, y: p.y, z: p.z, radius: 1.5, duration: 2.6, arm: 0.05, damage: FEIYI_DEF.damage * FIRE_DAMAGE, interval: 0.5, color: C.fire, element: 'fire', embers: C.sun });
          },
        });
      }
      this.ctx.fx.burst(_a, C.sunHot, 12, 5, 0.4, 0.1 * s, -1);
      this.ctx.audio.play('skill_fire', { position: _a, volume: 0.9, pitch: 0.8 });
    }
    if (this.spitT >= 1.05) this.spitT = -1;
  }

  /** 头钻出来的地方 = 两个沙洞的正中 */
  private spotMid(): void {
    const [a, b] = this.bodies;
    if (!a || !b) return;
    this.spotAt((a.hole.x + b.hole.x) / 2, (a.hole.z + b.hole.z) / 2, false);
  }

  private spotAt(x: number, z: number, inCoil: boolean): void {
    if (inCoil) {
      // 绞的时候不出圈
      const dx = x - this.coilC.x, dz = z - this.coilC.z, d = Math.hypot(dx, dz), lim = Math.max(0.5, this.coilR - 1.6);
      if (d > lim) { x = this.coilC.x + dx / d * lim; z = this.coilC.z + dz / d * lim; }
    }
    const g = this.ctx.world.groundHeight(x, z, this.headAt.y + 3);
    this.headAt.set(x, Number.isFinite(g) ? g : this.headAt.y, z);
  }

  protected override cancelAttack(): void {
    if (this.state === 'mound') { this.setState('under'); this.headCd = 1; }
  }

  // ───────────── 两条身子：调度 ─────────────

  private scheduleBodies(dt: number): void {
    if (this.phase2 && this.coilCd <= 0) return;
    const pl = this.ctx.player.position;
    for (const b of this.bodies) {
      if (b.state !== 'idle') continue;
      b.idleFor += dt;
      if (b.idleFor < 1.0) continue;
      const d = Math.hypot(pl.x - b.hole.x, pl.z - b.hole.z);
      const other = this.bodies.find(o => o !== b)!;
      const otherBusy = other.state !== 'idle' && other.state !== 'wait';
      // 出过两招、或者人跑远了：钻回沙里换个地方（另一条正在动的时候不换，免得两条都钻下去）
      if ((b.attacks >= 2 || d > 13) && !otherBusy && this.state === 'under') { this.beginBurrow(b, false); continue; }
      if (this.bodyAtkCd > 0) continue;
      const s = this.sizeScale;
      const sweepR = BODY_VIS * s * 0.92;
      if (d < sweepR + 0.6 && this.ctx.rng.next() < 0.6 && this.beginSweep(b)) continue;
      if (d < BODY_VIS * s + 1.5 && this.beginSlam(b)) continue;
      if (d < sweepR + 0.6 && this.beginSweep(b)) continue;
      b.attacks++;
    }
  }

  /** 横扫：先往一边蜷、尾尖抖，地上亮一扇；然后贴地扫过这一扇（离地半米来高，跳得过去）。扇面上有矮墙货车挡着就扫不过去：只扫空着的那段 */
  private beginSweep(b: Body): boolean {
    const pl = this.ctx.player.position, s = this.sizeScale;
    const toward = Math.atan2(pl.x - b.hole.x, pl.z - b.hole.z);
    const R = BODY_VIS * s * 0.92;
    const free = (a: number): boolean => {
      const y = b.hole.y + 0.7;
      _a.set(b.hole.x, y, b.hole.z);
      _b.set(b.hole.x + Math.sin(a) * R, y, b.hole.z + Math.cos(a) * R);
      return !this.ctx.world.segmentBlocked(_a, _b);
    };
    if (!free(toward)) return false;
    let lo = 0, hi = 0;
    while (lo < SWEEP_HALF && free(toward - lo - 0.15)) lo += 0.15;
    while (hi < SWEEP_HALF && free(toward + hi + 0.15)) hi += 0.15;
    if (lo + hi < 1.0) return false;
    const sign = this.ctx.rng.next() < 0.5 ? 1 : -1;
    b.a0 = sign > 0 ? toward - lo : toward + hi;
    b.a1 = sign > 0 ? toward + hi : toward - lo;
    b.prevA = b.a0;
    b.lag = sign;
    b.hit = false;
    b.state = 'sweepWind';
    b.t = 0;
    const mid = (b.a0 + b.a1) / 2, half = Math.abs(b.a1 - b.a0) / 2;
    this.hazards.sectorWarning(b.hole.x, b.hole.y + 0.05, b.hole.z, mid, half + 0.08, R + 0.6, SWEEP_WIND, C.warn);
    this.ctx.audio.play('telegraph', { position: b.hole, volume: 0.6, pitch: 0.8 });
    this.bodyAtkCd = this.ctx.rng.range(BODY_ATK_GAP[0], BODY_ATK_GAP[1]) + SWEEP_WIND;
    return true;
  }

  /** 砸地：立直了往后仰、地上亮一条线；然后整条往人那边拍下来。线上有墙就拍短一截 */
  private beginSlam(b: Body): boolean {
    const pl = this.ctx.player.position, s = this.sizeScale;
    const yaw = Math.atan2(pl.x - b.hole.x, pl.z - b.hole.z);
    const maxLen = BODY_VIS * s * 0.95;
    _a.set(b.hole.x, b.hole.y + 0.6, b.hole.z);
    _b.set(Math.sin(yaw), 0, Math.cos(yaw));
    const hit = this.ctx.world.raycast(_a, _b, maxLen);
    const len = hit ? hit.distance - 0.4 : maxLen;
    if (len < 3.5) return false;
    b.slamYaw = yaw;
    b.slamLen = len;
    b.hit = false;
    b.state = 'slamWind';
    b.t = 0;
    this.hazards.lineWarning(b.hole.x, b.hole.y + 0.05, b.hole.z, yaw, len, 0.95 * s / 1.6 + 0.35, SLAM_WIND, C.warn);
    this.ctx.audio.play('telegraph', { position: b.hole, volume: 0.6, pitch: 0.65 });
    this.bodyAtkCd = this.ctx.rng.range(BODY_ATK_GAP[0], BODY_ATK_GAP[1]) + SLAM_WIND;
    return true;
  }

  /** 钻回沙里（coil = 接着去绞人） */
  private beginBurrow(b: Body, coil: boolean): void {
    b.state = coil ? 'burrowCoil' : 'burrow';
    b.t = 0;
    this.ctx.fx.burst(_p.set(b.hole.x, b.hole.y + 0.3, b.hole.z), C.dust, 16, 4, 0.7, 0.26 * this.sizeScale, 6);
    this.ctx.audio.play('skill_earth', { position: b.hole, volume: 0.5, pitch: 0.8 });
  }

  // ───────────── 两条身子：每帧 ─────────────

  private readonly tth = new Float32Array(K);
  private readonly tph = new Float32Array(K);

  /** 站着摆：出洞先往后仰、再往人那边弯过去（S 形），尾尖像问号一样勾着对着人，整条左右慢慢游 */
  private idleShape(b: Body, rattle: number): void {
    const t = this.age, sd = b.seed;
    for (let j = 0; j < K; j++) {
      const u = j / (K - 1);
      this.tth[j] = -0.3 + 1.8 * u ** 1.25 + 0.2 * Math.sin(t * 1.7 + 4 * u + sd) * u + rattle * 0.06 * Math.sin(t * 38 + j) * u;
      this.tph[j] = b.yaw + 0.5 * Math.sin(t * 1.1 + 3.2 * u + sd) * u;
    }
  }

  private stepBody(b: Body, dt: number): void {
    b.t += dt;
    const pl = this.ctx.player.position, s = this.sizeScale;
    let rate = 5;
    const toward = Math.atan2(pl.x - b.hole.x, pl.z - b.hole.z);
    b.yaw += wrapPi(toward - b.yaw) * (1 - Math.exp(-2.2 * dt));
    // 出招、躺地、回身这几个状态身子都是全露着的（万一从半截钻沙里被叫起来，也先长回来）
    if (b.mode === 'stand' && /^(sweep|recover|slam|lie|rise)/.test(b.state)) b.e = Math.min(1, b.e + dt / EMERGE_TIME);
    switch (b.state) {
      case 'wait':
        b.e = 0;
        this.idleShape(b, 0);
        if (b.t >= 0) this.beginEmerge(b);
        break;
      case 'hidden':
        b.e = 0;
        this.idleShape(b, 0);
        break;
      case 'emerge':
        b.e = smooth(b.t / EMERGE_TIME);
        this.idleShape(b, 0);
        rate = 8;
        if (b.t >= EMERGE_TIME) { b.state = 'idle'; b.idleFor = 0; b.attacks = 0; }
        break;
      case 'idle':
        b.e = 1;
        this.idleShape(b, 0);
        break;
      case 'sweepWind': {
        // 往扫的起点那边蜷低、尾尖抖
        const k = smooth(b.t / (SWEEP_WIND * 0.6));
        for (let j = 0; j < K; j++) {
          const u = j / (K - 1);
          this.tth[j] = mix(-0.3 + 1.8 * u ** 1.25, 0.2 + 0.7 * u, k) + 0.07 * Math.sin(this.age * 40 + j) * u * k;
          this.tph[j] = b.a0 - b.lag * (0.5 + 0.35 * u) * k;
        }
        rate = 7;
        if (b.t >= SWEEP_WIND) { b.state = 'sweep'; b.t = 0; this.ctx.audio.play('dash', { position: b.hole, volume: 0.8, pitch: 0.55 }); }
        break;
      }
      case 'sweep': {
        const u0 = smooth(b.t / SWEEP_TIME), a = mix(b.a0, b.a1, u0);
        this.sweepShape(b, a);
        rate = 30;
        this.checkSweep(b, b.prevA, a);
        b.prevA = a;
        if (Math.random() < dt * 30) {
          const r = this.ctx.rng.range(2, BODY_VIS * s * 0.9);
          this.ctx.fx.burst(_p.set(b.hole.x + Math.sin(a) * r, b.hole.y + 0.15, b.hole.z + Math.cos(a) * r), C.dust, 3, 3, 0.5, 0.2 * s, 6);
        }
        if (b.t >= SWEEP_TIME) { b.state = 'recover'; b.t = 0; b.attacks++; }
        break;
      }
      case 'recover':
        this.sweepShape(b, b.a1);
        rate = 3;
        if (b.t >= 0.45) { b.state = 'idle'; b.idleFor = 0.3; }
        break;
      case 'slamWind': {
        const k = smooth(b.t / (SLAM_WIND * 0.7));
        for (let j = 0; j < K; j++) {
          const u = j / (K - 1);
          this.tth[j] = mix(-0.3 + 1.8 * u ** 1.25, -0.24 + 0.12 * u, k) + 0.05 * Math.sin(this.age * 36 + j) * u * k;
          this.tph[j] = b.slamYaw;
        }
        rate = 6;
        if (b.t >= SLAM_WIND) { b.state = 'slam'; b.t = 0; }
        break;
      }
      case 'slam':
        this.lieShape(b, 0);
        rate = 34;
        if (b.t >= SLAM_TIME && !b.hit) this.slamImpact(b);
        if (b.t >= SLAM_TIME + 0.05) { b.state = 'lie'; b.t = 0; b.attacks++; }
        break;
      case 'lie':
        this.lieShape(b, 1);
        rate = 10;
        if (b.t >= SLAM_LIE) { b.state = 'rise'; b.t = 0; }
        break;
      case 'rise':
        this.idleShape(b, 0);
        rate = 3.5;
        if (b.t >= 0.6) { b.state = 'idle'; b.idleFor = 0.4; }
        break;
      case 'burrow':
      case 'burrowCoil':
        b.e = 1 - smooth(b.t / BURROW_TIME);
        rate = 4;
        if (b.t >= BURROW_TIME) {
          b.e = 0;
          if (b.state === 'burrowCoil') { b.state = 'hidden'; b.t = 0; break; }
          this.beginTravel(b);
        }
        break;
      case 'travel': {
        // 沙下赶路：沙面鼓着一道往新洞口走，一路扬沙
        const u = clamp01(b.t / b.travelTime);
        _p.lerpVectors(b.from, b.to, u);
        b.trailAcc += dt;
        if (b.trailAcc > 0.06) {
          b.trailAcc = 0;
          this.ctx.fx.burst(_p.setY(_p.y + 0.15), C.dust, 3, 2.2, 0.6, 0.24 * s, 5);
          if (Math.random() < 0.3) this.ctx.fx.burst(_p, C.sand, 2, 1.5, 0.5, 0.14 * s, 8);
        }
        if (u >= 1) { b.hole.copy(b.to); this.beginEmerge(b); }
        break;
      }
      default:
        break;
    }
    if (b.mode === 'stand') {
      const k = 1 - Math.exp(-rate * dt);
      for (let j = 0; j < K; j++) {
        b.th[j] = mix(b.th[j], this.tth[j], k);
        b.ph[j] += wrapPi(this.tph[j] - b.ph[j]) * k;
      }
    }
  }

  /** 横扫的形：出洞半米就弯成水平，离地半米来高贴着扫；后半截拖着一点（扫的时候是甩过去的） */
  private sweepShape(b: Body, a: number): void {
    for (let j = 0; j < K; j++) {
      const u = j / (K - 1);
      this.tth[j] = Math.min(1.6, 0.3 + 7 * u);
      this.tph[j] = a - b.lag * 0.35 * u;
    }
  }

  /** 砸在地上的形：整条拍平在线上（writhe = 躺着时轻轻扭） */
  private lieShape(b: Body, writhe: number): void {
    for (let j = 0; j < K; j++) {
      const u = j / (K - 1);
      this.tth[j] = Math.min(1.62, 1.1 + 9 * u);
      this.tph[j] = b.slamYaw + writhe * 0.12 * Math.sin(this.age * 5 + 6 * u);
    }
  }

  private checkSweep(b: Body, prev: number, cur: number): void {
    if (b.hit) return;
    const p = this.ctx.player;
    const dx = p.position.x - b.hole.x, dz = p.position.z - b.hole.z, d = Math.hypot(dx, dz);
    const R = BODY_VIS * this.sizeScale * 0.92 + 0.5;
    if (d > R || d < 0.3) return;
    const ap = Math.atan2(dx, dz);
    const lo = Math.min(prev, cur), hi = Math.max(prev, cur);
    const rel = lo + (((ap - lo) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    if (rel > hi + 0.12) return;
    // 贴地扫：跳起来脚底高过身子就躲过去了
    if (p.position.y - b.hole.y > 0.95 * this.sizeScale / 1.6 + 0.35) return;
    b.hit = true;
    this.hazards.hurt(FEIYI_DEF.damage * SWEEP_DAMAGE, 'none', b.hole);
    const side = b.lag;
    p.applyImpulse(_p.set(Math.cos(ap) * side * 9, 3.5, -Math.sin(ap) * side * 9));
    this.ctx.audio.play('blade_hit', { position: p.position, volume: 0.8, pitch: 0.55 });
  }

  private slamImpact(b: Body): void {
    b.hit = true;
    const s = this.sizeScale;
    _a.set(b.hole.x, b.hole.y + 0.4, b.hole.z);
    _b.set(b.hole.x + Math.sin(b.slamYaw) * b.slamLen, b.hole.y + 0.4, b.hole.z + Math.cos(b.slamYaw) * b.slamLen);
    if (this.hazards.segmentHitsPlayer(_a, _b, 0.95 * s / 1.6 + 0.2)) {
      this.hazards.hurt(FEIYI_DEF.damage * SLAM_DAMAGE, 'none', _a);
      this.ctx.player.applyImpulse(_p.set(0, 7, 0));
    }
    for (let k = 1; k <= 6; k++) {
      _p.lerpVectors(_a, _b, k / 6).setY(b.hole.y + 0.2);
      this.ctx.fx.burst(_p, C.dust, 6, 4.5, 0.8, 0.3 * s, 6);
      this.ctx.fx.burst(_p, C.sand, 3, 3, 0.6, 0.16 * s, 9);
    }
    this.ctx.audio.play('boss_slam', { position: _b, volume: 0.85, pitch: 0.9 });
    this.quake(0.35, 22, 0.3);
  }

  private beginEmerge(b: Body): void {
    b.state = 'emerge';
    b.t = 0;
    b.mode = 'stand';
    const pl = this.ctx.player.position;
    b.yaw = Math.atan2(pl.x - b.hole.x, pl.z - b.hole.z);
    this.idleShape(b, 0);
    for (let j = 0; j < K; j++) { b.th[j] = this.tth[j]; b.ph[j] = this.tph[j]; }
    const s = this.sizeScale;
    this.hazards.blast(b.hole.x, b.hole.y, b.hole.z, BODY_R * s + 0.6, FEIYI_DEF.damage * 0.6, { knockback: 7, knockUp: 6, maxHeight: 2 });
    this.ctx.fx.burst(_p.set(b.hole.x, b.hole.y + 0.3, b.hole.z), C.dust, 20, 5, 0.8, 0.28 * s, 6);
    this.ctx.fx.burst(_p, C.sand, 10, 4, 0.6, 0.16 * s, 9);
    this.ctx.audio.play('skill_earth', { position: b.hole, volume: 0.6, pitch: 0.65 });
  }

  /** 钻下去以后：在人身边另找一处沙洞（和另一条身子的洞隔开 5–11 米，头从两洞正中出来的地方离人近） */
  private beginTravel(b: Body): void {
    const other = this.bodies.find(o => o !== b)!;
    const to = this.findHole(other.hole, b.hole) ?? b.hole.clone();
    b.from.copy(b.hole);
    b.to.copy(to);
    b.travelTime = THREE.MathUtils.clamp(b.from.distanceTo(b.to) / TRAVEL_SPEED, 0.5, 2.2);
    b.trailAcc = 0;
    b.state = 'travel';
    b.t = 0;
  }

  /** 沙洞挑在空地上：四周 2 米没有墙和货摊、地面平（不出房间：离出生点 24 米以内，和房间地面高差 1.6 米以内） */
  private holeOk(x: number, z: number): number | null {
    const w = this.ctx.world, y0 = this.home.y;
    if (Math.hypot(x - this.home.x, z - this.home.z) > HOME_R) return null;
    const g = w.groundHeight(x, z, y0 + 4);
    if (!Number.isFinite(g) || Math.abs(g - y0) > 1.6) return null;
    const r = 2;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2, px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r;
      const g2 = w.groundHeight(px, pz, g + 3);
      if (!Number.isFinite(g2) || Math.abs(g2 - g) > 0.6) return null;
      if (w.segmentBlocked(_a.set(x, g + 1.0, z), _b.set(px, g + 1.0, pz))) return null;
    }
    return g;
  }

  /**
   * 找一处沙洞：先围着人（离人 4.5–10 米）；partner = 另一条身子的洞（两洞隔 5–11 米，正中——头钻出来的地方——离人近、也是空地）。
   * 找不到就放宽一档，再找不到改围着出生点找（人还在房间边上、营帐残车挤着的时候）
   */
  private findHole(partner: THREE.Vector3 | null, avoid: THREE.Vector3 | null): THREE.Vector3 | null {
    const pl = this.ctx.player.position;
    const inRoom = Math.hypot(pl.x - this.home.x, pl.z - this.home.z) < HOME_R;
    const centers = inRoom ? [pl, pl, this.home] : [this.home, this.home];
    for (const [pass, c] of centers.entries()) {
      const loose = pass > 0;
      for (let k = 0; k < 40; k++) {
        const a = this.ctx.rng.range(0, Math.PI * 2), r = this.ctx.rng.range(loose ? 3.5 : 4.5, loose ? 13 : 10);
        const x = c.x + Math.sin(a) * r, z = c.z + Math.cos(a) * r;
        if (Math.hypot(x - pl.x, z - pl.z) < 3) continue;
        if (avoid && Math.hypot(x - avoid.x, z - avoid.z) < 3) continue;
        if (partner) {
          const dp = Math.hypot(x - partner.x, z - partner.z);
          if (dp < (loose ? 4 : 5) || dp > (loose ? 13 : 11)) continue;
          const mx = (x + partner.x) / 2, mz = (z + partner.z) / 2;
          if (Math.hypot(mx - c.x, mz - c.z) > (loose ? 10 : 6.5)) continue;
          if (this.holeOk(mx, mz) === null) continue;
        }
        const g = this.holeOk(x, z);
        if (g !== null) return new THREE.Vector3(x, g, z);
      }
    }
    return null;
  }

  /** 一对沙洞（出生、绞完以后）；实在找不到就留在原来的洞 */
  private pickHoles(first: boolean): void {
    const [a, b] = this.bodies;
    for (let tries = 0; tries < 3; tries++) {
      const h1 = this.findHole(null, null);
      const h2 = h1 && this.findHole(h1, null);
      if (h1 && h2) { a.hole.copy(h1); b.hole.copy(h2); this.spotMid(); return; }
    }
    if (first) {
      const g = this.home.y;
      a.hole.set(this.home.x - 3, g, this.home.z);
      b.hole.set(this.home.x + 3, g, this.home.z);
    }
    this.spotMid();
  }

  // ───────────── 绞 ─────────────

  private beginCoil(): void {
    this.coiling = true;
    this.coilState = 'burrow';
    this.coilT = 0;
    this.coilBites = 0;
    for (const b of this.bodies) {
      if (b.state === 'hidden' || b.state === 'wait' || b.state === 'travel' || b.e < 0.05) { b.state = 'hidden'; b.e = 0; b.t = 0; }
      else if (b.state !== 'burrowCoil') this.beginBurrow(b, true);
    }
    this.releaseAttack();
  }

  private stepCoil(dt: number): void {
    this.coilT += dt;
    this.coilHitCd -= dt;
    const pl = this.ctx.player.position, s = this.sizeScale;
    switch (this.coilState) {
      case 'burrow':
        if (this.bodies.every(b => b.state === 'hidden' || b.state === 'wait')) {
          this.pickCoilCenter();
          this.coilR = COIL_R0;
          this.coilSampledR = -1;
          this.coilSpin = this.ctx.rng.range(0, Math.PI * 2);
          this.hazards.annulusWarning(this.coilC.x, this.coilC.y + 0.05, this.coilC.z, COIL_R0 - 0.8, COIL_R0 + 0.8, COIL_WARN, C.warn);
          this.ctx.audio.play('telegraph', { position: this.coilC, volume: 0.7, pitch: 0.55 });
          this.coilState = 'warn';
          this.coilT = 0;
          for (const [k, b] of this.bodies.entries()) {
            b.mode = 'coil';
            b.state = 'coil';
            b.e = 0;
            b.coilStart = k * Math.PI;
          }
        }
        break;
      case 'warn':
        if (this.coilT >= COIL_WARN) {
          this.coilState = 'emerge';
          this.coilT = 0;
          this.ctx.audio.play('boss_roar', { position: this.coilC, volume: 0.8, pitch: 0.7 });
          this.quake(0.3, 25, 0.5);
        }
        break;
      case 'emerge':
        for (const b of this.bodies) b.e = smooth(this.coilT / 0.8);
        this.coilContact(true);
        if (this.coilT >= 0.8) { this.coilState = 'coil'; this.coilT = 0; this.headCd = 0.8; }
        break;
      case 'coil': {
        const u = clamp01(this.coilT / COIL_TIME);
        this.coilR = mix(COIL_R0, COIL_RMIN, smooth(u));
        this.coilContact(false);
        // 人跳出圈：松开
        const dp = Math.hypot(pl.x - this.coilC.x, pl.z - this.coilC.z);
        this.coilOut = dp > this.coilR + 1.6 ? this.coilOut + dt : 0;
        const done = (this.coilBites >= COIL_BITES && this.state === 'under' && u > 0.6) || this.coilOut > 1.2 || this.coilT > COIL_TIME + 3;
        if (done && (this.state === 'under')) {
          this.coilState = 'sink';
          this.coilT = 0;
          this.ctx.audio.play('skill_earth', { position: this.coilC, volume: 0.7, pitch: 0.7 });
        }
        break;
      }
      case 'sink':
        for (const b of this.bodies) b.e = 1 - smooth(this.coilT / 0.7);
        if (this.coilT >= 0.7) {
          this.coiling = false;
          this.coilState = '';
          this.coilCd = this.ctx.rng.range(COIL_CD[0], COIL_CD[1]);
          this.headCd = this.ctx.rng.range(HEAD_CD[0], HEAD_CD[1]) * 0.6;
          this.pickHoles(false);
          for (const [k, b] of this.bodies.entries()) {
            b.mode = 'stand';
            b.state = 'wait';
            b.t = -0.2 - 0.4 * k;
            b.e = 0;
          }
        }
        break;
      default:
        break;
    }
    // 绕着圈游
    this.coilSpin += dt * 0.22;
    for (const [k, b] of this.bodies.entries()) b.coilStart = this.coilSpin + k * Math.PI;
    if (Math.abs(this.coilR - this.coilSampledR) > 0.35) this.sampleCoil();
  }

  /**
   * 圈心：人脚下和四周 3.5 米的八处里，挑圈上被营帐残车挡得最少的那处（人得在圈里、离圈至少两米）；
   * 都差不多就是人脚下。往家里收一点，圈别出房间太多
   */
  private pickCoilCenter(): void {
    const pl = this.ctx.player.position, w = this.ctx.world;
    let best = Infinity;
    const c = new THREE.Vector3();
    for (let k = -1; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2, r = k < 0 ? 0 : 3.5;
      let x = pl.x + Math.sin(a) * r, z = pl.z + Math.cos(a) * r;
      const dh = Math.hypot(x - this.home.x, z - this.home.z), lim = Math.max(0, HOME_R - COIL_R0 * 0.6);
      if (dh > lim) { x = this.home.x + (x - this.home.x) / dh * lim; z = this.home.z + (z - this.home.z) / dh * lim; }
      if (Math.hypot(pl.x - x, pl.z - z) > COIL_R0 - 2) continue;
      const g = w.groundHeight(x, z, pl.y + 2), y = Number.isFinite(g) ? g : pl.y;
      let blocked = 0;
      for (let i = 0; i < 32; i++) {
        const a1 = (i / 32) * Math.PI * 2, a2 = ((i + 1) / 32) * Math.PI * 2;
        const x1 = x + Math.sin(a1) * COIL_R0, z1 = z + Math.cos(a1) * COIL_R0;
        const g1 = w.groundHeight(x1, z1, y + 3);
        if ((Number.isFinite(g1) && g1 - y > 0.5) || w.segmentBlocked(_a.set(x1, y + 0.6, z1), _b.set(x + Math.sin(a2) * COIL_R0, y + 0.6, z + Math.cos(a2) * COIL_R0))) blocked++;
      }
      const score = blocked + (k < 0 ? -1.5 : 0);
      if (score < best) { best = score; c.set(x, y, z); }
    }
    if (best === Infinity) c.copy(pl);
    this.coilC.copy(c);
  }

  /** 圈上每 1/64 圈：地面高、有没有东西挡着（墙、货车：身子从底下钻过去） */
  private sampleCoil(): void {
    this.coilSampledR = this.coilR;
    const w = this.ctx.world, c = this.coilC, R = this.coilR;
    for (let k = 0; k < 64; k++) {
      const a = (k / 64) * Math.PI * 2, a2 = ((k + 1) / 64) * Math.PI * 2;
      const x = c.x + Math.sin(a) * R, z = c.z + Math.cos(a) * R;
      const g = w.groundHeight(x, z, c.y + 3);
      const gy = Number.isFinite(g) ? g : c.y;
      // 圈上这一处被抬高了（站在货车、矮墙顶上）或者到下一处之间隔着东西：身子从下面钻过去
      const blocked = gy - c.y > 0.5 || w.segmentBlocked(_a.set(x, c.y + 0.6, z), _b.set(c.x + Math.sin(a2) * R, c.y + 0.6, c.z + Math.cos(a2) * R));
      this.coilGnd[k] = Math.min(gy, c.y + 0.5);
      this.coilDive[k] = blocked ? 1 : 0;
    }
    // 钻下去的地方两边各宽出一格，免得从墙里冒头
    const d = Float32Array.from(this.coilDive);
    for (let k = 0; k < 64; k++) this.coilDive[k] = Math.max(d[k], 0.8 * d[(k + 63) % 64], 0.8 * d[(k + 1) % 64]);
  }

  private coilSample(arr: Float32Array, a: number): number {
    const f = ((a / (Math.PI * 2)) % 1 + 1) % 1 * 64, i = Math.floor(f) % 64, t = f - Math.floor(f);
    return mix(arr[i], arr[(i + 1) % 64], t);
  }

  /** 圈在 arc（从这条身子起点量的弧长）处的中心高度（相对地面） */
  private coilY(b: Body, arc: number, len: number): number {
    const s = this.sizeScale;
    let y = (0.22 + 0.24 * Math.sin((arc / (2.8 * s)) * Math.PI - this.age * 3.2 + b.seed)) * s;
    const end = Math.min(arc, len - arc), endZone = 1.3 * s;
    if (end < endZone) y -= (1 - smooth(end / endZone)) * 1.8 * s;
    const a = b.coilStart + arc / this.coilR;
    y -= this.coilSample(this.coilDive, a) * 1.6 * s;
    y -= (1 - b.e) * 2.4 * s;
    return y;
  }

  /** 碰到圈：挨一下、弹回圈里。true = 这是冒出来的那一下（站在线上的被顶） */
  private coilContact(emerging: boolean): void {
    if (this.coilHitCd > 0) return;
    const p = this.ctx.player;
    const dx = p.position.x - this.coilC.x, dz = p.position.z - this.coilC.z, dp = Math.hypot(dx, dz);
    const r = BODY_R * this.sizeScale;
    if (Math.abs(dp - this.coilR) > r + p.radius + 0.15) return;
    const ap = Math.atan2(dx, dz);
    // 这个角度上是哪条身子、它在这儿露不露出沙面
    let top = -Infinity;
    const len = Math.PI * this.coilR * 1.08;
    for (const b of this.bodies) {
      let rel = ((ap - b.coilStart) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
      if (rel * this.coilR > len) rel -= Math.PI * 2;
      const arc = rel * this.coilR;
      if (arc < 0 || arc > len) continue;
      top = Math.max(top, this.coilSample(this.coilGnd, ap) + this.coilY(b, arc, len) + r);
    }
    if (!Number.isFinite(top) || top < this.coilSample(this.coilGnd, ap) + 0.15) return;
    if (p.position.y > top + 0.1) return;
    this.coilHitCd = 0.8;
    this.hazards.hurt(FEIYI_DEF.damage * COIL_DAMAGE * (emerging ? 1.2 : 1), 'none', _p.set(this.coilC.x + Math.sin(ap) * this.coilR, top, this.coilC.z + Math.cos(ap) * this.coilR));
    const k = dp > 0.1 ? 1 / dp : 0;
    p.applyImpulse(_p.set(-dx * k * 9, 4.5, -dz * k * 9));
    this.ctx.audio.play('hit_armor', { position: p.position, volume: 0.7, pitch: 0.5 });
  }

  /** 两条身子挡路：人贴上去就被推开（扫、拍的那一下不推，那一下是伤害） */
  private pushPlayer(): void {
    const p = this.ctx.player;
    if (!p.alive) return;
    let px = 0, pz = 0;
    for (const b of this.bodies) {
      if (!b.mesh.visible || b.mode !== 'stand' || b.state === 'sweep' || b.state === 'slam') continue;
      for (let i = 0; i < RINGS; i += 2) {
        const r = b.rad[i];
        if (r < 0.08) continue;
        const y = b.pts[i * 3 + 1];
        if (y + r < p.position.y + 0.1 || y - r > p.position.y + p.height || y + r < b.gnd[i]) continue;
        const dx = p.position.x - b.pts[i * 3], dz = p.position.z - b.pts[i * 3 + 2], d = Math.hypot(dx, dz), min = r + p.radius;
        if (d >= min || d < 1e-4) continue;
        px += (dx / d) * (min - d);
        pz += (dz / d) * (min - d);
      }
    }
    const len = Math.hypot(px, pz);
    if (len < 1e-4) return;
    const nx = px / len, nz = pz / len, want = Math.min(6, len * 14);
    const v = p.velocity, cur = v.x * nx + v.z * nz;
    if (cur < want) { v.x += nx * (want - cur); v.z += nz * (want - cur); }
  }

  // ───────────── 管子 ─────────────

  private buildBody(b: Body): void {
    const s = this.sizeScale;
    const rb = BODY_R * s;
    const visible = this.alive || this.deathTime < this.deathDuration;
    const e = this.alive ? b.e : b.e * (1 - smooth(this.deathTime / this.deathDuration * 1.3));
    b.mesh.visible = visible && e > 0.005 && b.state !== 'travel';
    b.rim.visible = b.mesh.visible && b.mode === 'stand';
    if (!b.mesh.visible) return;
    const pts = b.pts, rad = b.rad, arc = b.arc, gnd = b.gnd;
    if (b.mode === 'stand') {
      const vis = BODY_VIS * s, bury = BODY_BURY * s, Lb = vis + bury, ds = vis / K;
      const ch = b.chain;
      ch[0] = b.hole.x; ch[1] = b.hole.y; ch[2] = b.hole.z;
      for (let j = 0; j < K; j++) {
        const th = b.th[j], ph = b.ph[j];
        ch[(j + 1) * 3] = ch[j * 3] + ds * Math.sin(th) * Math.sin(ph);
        ch[(j + 1) * 3 + 1] = ch[j * 3 + 1] + ds * Math.cos(th);
        ch[(j + 1) * 3 + 2] = ch[j * 3 + 2] + ds * Math.sin(th) * Math.cos(ph);
      }
      const tip = e * vis;
      for (let i = 0; i <= RINGS; i++) {
        const sa = tip - Lb + (Lb * i) / RINGS;
        if (sa <= 0) {
          pts[i * 3] = b.hole.x; pts[i * 3 + 1] = b.hole.y + sa; pts[i * 3 + 2] = b.hole.z;
        } else {
          const f = Math.min(K - 1e-4, sa / ds), j = Math.floor(f), t = f - j;
          for (let c = 0; c < 3; c++) pts[i * 3 + c] = mix(ch[j * 3 + c], ch[(j + 1) * 3 + c], t);
        }
        // 尾巴最后三成收细到一个圆钝的尾尖
        const fromTip = (RINGS - i) / (RINGS * 0.3);
        rad[i] = rb * (fromTip >= 1 ? 1 : 0.1 + 0.9 * Math.sqrt(Math.max(0, fromTip)));
        arc[i] = ((RINGS - i) * Lb) / RINGS;
        gnd[i] = b.hole.y;
      }
      b.rim.position.set(b.hole.x, b.hole.y - 0.02, b.hole.z);
      b.rim.scale.setScalar(rb / 0.8);
    } else {
      const R = this.coilR, len = Math.PI * R * 1.08;
      for (let i = 0; i <= RINGS; i++) {
        const a2 = (len * i) / RINGS, ang = b.coilStart + a2 / R;
        const g = this.coilSample(this.coilGnd, ang);
        pts[i * 3] = this.coilC.x + Math.sin(ang) * R;
        pts[i * 3 + 1] = g + this.coilY(b, a2, len);
        pts[i * 3 + 2] = this.coilC.z + Math.cos(ang) * R;
        rad[i] = rb;
        arc[i] = len - a2;
        gnd[i] = g;
      }
    }
    this.writeTube(b, b.mode === 'stand' ? null : AY);
  }

  /** 沿中心线扫一圈圈：平行移动标架（背脊 u = 0 朝外：站着时朝背后、躺倒 / 绕圈时朝天） */
  private writeTube(b: Body, upHint: THREE.Vector3 | null): void {
    const pos = b.geo.getAttribute('position') as THREE.BufferAttribute;
    const nor = b.geo.getAttribute('normal') as THREE.BufferAttribute;
    const uv = b.geo.getAttribute('uv') as THREE.BufferAttribute;
    const P = pos.array as Float32Array, N = nor.array as Float32Array, U = uv.array as Float32Array;
    const pts = b.pts, tile = TILE_R * BODY_R * this.sizeScale;
    for (let i = 0; i <= RINGS; i++) {
      const i0 = Math.max(0, i - 1), i1 = Math.min(RINGS, i + 1);
      _t.set(pts[i1 * 3] - pts[i0 * 3], pts[i1 * 3 + 1] - pts[i0 * 3 + 1], pts[i1 * 3 + 2] - pts[i0 * 3 + 2]);
      if (_t.lengthSq() < 1e-10) _t.set(0, 1, 0);
      _t.normalize();
      if (i === 0) {
        // 起始的背脊方向：站着时 = 背离它弯过去的方向（水平），绕圈时 = 朝天
        if (upHint) _n.copy(upHint);
        else _n.set(-Math.sin(b.ph[K - 1]), 0, -Math.cos(b.ph[K - 1]));
      }
      _n.addScaledVector(_t, -_n.dot(_t));
      if (_n.lengthSq() < 1e-8) _n.set(1, 0, 0).addScaledVector(_t, -_t.x);
      _n.normalize();
      _bn.crossVectors(_t, _n);
      const r = b.rad[i], v = b.arc[i] / tile;
      for (let j = 0; j <= SIDES; j++) {
        const a = (j / SIDES) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        const k = i * (SIDES + 1) + j;
        const nx = ca * _n.x + sa * _bn.x, ny = ca * _n.y + sa * _bn.y, nz = ca * _n.z + sa * _bn.z;
        P[k * 3] = pts[i * 3] + nx * r; P[k * 3 + 1] = pts[i * 3 + 1] + ny * r; P[k * 3 + 2] = pts[i * 3 + 2] + nz * r;
        N[k * 3] = nx; N[k * 3 + 1] = ny; N[k * 3 + 2] = nz;
        U[k * 2] = j / SIDES; U[k * 2 + 1] = v;
      }
    }
    pos.needsUpdate = true;
    nor.needsUpdate = true;
    uv.needsUpdate = true;
  }

  // ───────────── 受伤 / 死亡 ─────────────

  protected override onDeath(r: DamageResult): void {
    super.onDeath(r);
    this.hazards.clear();
    this.releaseAttack();
    this.deathHeadFrom = this.headLevel;
    if (attackDirector.purging) return;
    const s = this.sizeScale;
    for (const b of this.bodies) {
      if (!b.mesh.visible) continue;
      for (let i = RINGS; i > 0; i -= 12) {
        _p.set(b.pts[i * 3], b.pts[i * 3 + 1], b.pts[i * 3 + 2]);
        this.ctx.fx.burst(_p, Math.random() < 0.5 ? C.red : C.gold, 8, 3.5, 1.1, 0.12 * s, 4);
      }
    }
    this.ctx.audio.play('boss_roar', { position: this.headAt, volume: 0.9, pitch: 0.55 });
  }

  /** 死：头整颗钻出来仰天一声，然后一头栽倒、陷回沙里；两条身子瘫下去沉进沙里 */
  protected override animateDeath(t: number): void {
    this.pDeath = Math.max(this.deathHeadFrom, smooth(t / 0.2));
    this.model.rotation.x = 1.1 * smooth((t - 0.35) / 0.4);
    const s = this.sizeScale;
    this.model.scale.setScalar(s);
    if (Math.random() < 0.3 && t < 0.8) this.ctx.fx.burst(_p.set(this.headAt.x, this.headAt.y + 0.3, this.headAt.z), C.dust, 3, 2.5, 0.8, 0.25 * s, 5);
  }

  private deathSink(): number {
    const t = clamp01(this.deathTime / this.deathDuration);
    return smooth((t - 0.55) / 0.45) * (HEAD_TOP - RING_Y + 0.4) * this.sizeScale;
  }

  protected override onDispose(): void {
    super.onDispose();
    this.hazards.clear();
    for (const b of this.bodies) {
      b.mesh.removeFromParent();
      b.rim.removeFromParent();
      b.geo.dispose();
    }
    this.bodies.length = 0;
    this.mound?.removeFromParent();
    this.mound = null;
  }

  private quake(strength: number, range: number, dur = 0.3): void {
    const k = clamp01(1 - this.distToPlayerXZ() / range);
    if (k > 0) this.ctx.fx.shake(strength * k, dur);
  }

  // ───────────── 姿态 ─────────────

  protected override pose(dt: number): void {
    const k = (rate: number): number => 1 - Math.exp(-rate * dt);
    const biting = this.biteT >= 0 ? (this.biteT < 0.2 ? smooth(this.biteT / 0.2) : 1 - smooth((this.biteT - 0.32) / 0.4)) : 0;
    this.pBite = mix(this.pBite, biting, k(24));
    const spitting = this.spitT >= 0 ? (this.spitT < 0.6 ? smooth(this.spitT / 0.6) : 1 - smooth((this.spitT - 0.65) / 0.4)) : 0;
    this.pSpit = mix(this.pSpit, spitting, k(14));
    this.pRoar = mix(this.pRoar, this.state === 'rise' || (this.state === 'up' && this.stateTime < 0.35) ? 1 : 0, k(10));
    if (this.nativeBody) this.poseNative(this.nativeBody);
    else this.headPart.rotation.x = 0.4 * this.pBite - 0.3 * this.pSpit;
    // 额上日鳞：露头时亮，吐火时最亮
    const shell = this.nativeBody?.glowShells?.Sun ?? this.nativeBody?.glowShell ?? null;
    if (shell) shell.opacity = this.headLevel * (0.45 + 0.25 * Math.sin(this.age * 6) + 0.3 * this.pSpit);
  }

  /**
   * 美术骨骼动画（creature_rigs/SK_Elite_Feiyi.json）。模型空间：X = 左，Y = 上，Z = 前；绕 +X 正转 = 低头。
   * ROM 审查过的幅度：咬（脖子两节各 0.2、头 0.15、下颌 0.35）、吐（往后仰 0.15 / 0.2、下颌 0.4）、摆（脖子扭 0.25）。
   */
  private poseNative(n: NativeBody): void {
    const P = n.pose;
    P.reset();
    const bite = this.pBite, spit = this.pSpit, roar = this.pRoar;
    const lvl = this.alive ? this.headLevel : 1;
    const sway = Math.sin(this.age * 1.3) * lvl * (1 - bite);
    P.rotate('neck_1', AY, 0.18 * sway);
    P.rotate('neck_1', AZ, 0.07 * Math.sin(this.age * 1.1 + 1) * lvl);
    P.rotate('neck_1', AX, 0.2 * bite - 0.15 * spit - 0.12 * roar + 0.04 * Math.sin(this.age * 2));
    P.rotate('neck_2', AX, 0.2 * bite - 0.15 * spit - 0.1 * roar);
    P.rotate('neck_2', AY, 0.12 * sway);
    P.rotate('head', AX, 0.15 * bite - 0.2 * spit - 0.15 * roar - 0.25 * this.pDeath * (this.alive ? 0 : 1));
    const open = Math.max(spit, roar, bite > 0.05 && this.biteT < 0.22 ? bite : 0);
    P.rotate('jaw', AX, 0.38 * open - 0.1 * (this.biteT >= 0.22 ? bite : 0));
  }
}

/** 身子挡子弹只吃三成：全局伤害修正，只对肥遗生效（每个 ctx 装一次） */
const armourInstalled = new WeakSet<object>();
function installBodyArmour(ctx: GameContext): void {
  if (armourInstalled.has(ctx)) return;
  armourInstalled.add(ctx);
  ctx.combat.addOutgoingModifier((enemy, req) => (enemy instanceof Feiyi ? enemy.armourFactor(req) : 1));
}
