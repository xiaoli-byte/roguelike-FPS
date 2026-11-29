/**
 * 投射物系统：对象池、运动（速度 + 重力 + 追踪）、逐帧线段检测防穿透、反弹 / 滚动、穿透、爆炸与回调。
 *
 * 碰撞规则：
 *  - 墙体：ctx.world.raycast，按投射物半径（上限 0.25 米）提前停下；bounces>0 时按法线反射并损失能量，
 *    会反弹的投射物低速落地时改为贴地滚动（不消耗反弹次数），否则命中结算。
 *  - 玩家投射物 vs 敌人：精确射线（ctx.enemies.raycast）+ 按投射物半径膨胀的胶囊 / 头部球补测。
 *  - 敌方投射物 vs 玩家：线段到玩家胶囊（脚底到头顶）的距离 ≤ 玩家半径 + 投射物半径。冲刺无敌时穿过。
 *  - 有爆炸半径的投射物命中时只结算爆炸伤害（不再额外结算直击伤害；爆心放在被命中敌人的表面，直击目标吃满伤害）。
 *
 *  - 敌方投射物 vs 挡弹圆盘（setWard，碎刃「碎刃屏障」）：运动线段穿过圆盘即被销毁，先于玩家判定；
 *    被挡下时不触发 onImpact（避免落地类效果在盾面上生效），而是回调可选的 onBlocked（见 BlockableProjectileSpec），
 *    让投射物自带的外观（如冻鲛人的飞矛）当场碎掉。
 *
 *  - 回旋（ProjectileSpec.returnAfter > 0，回雪环刃）：去程飞够 returnAfter 米、撞墙 / 落地、或飞出场外就折返（onTurn），
 *    之后每帧对准玩家飞回去——回程不认墙和地面、重新计命中（去程打过的敌人还能再中一次），飞进 catchRadius 算接住（onCatch）后消失；
 *    玩家倒下时回程的弹体直接消失。折返后最多再飞 RETURN_LIFE 秒。
 *
 * onImpact(point 副本, hitEnemy) 在碰到敌人（穿透时每个敌人一次）、玩家、墙体 / 地面时触发；
 * 没有伤害也没有爆炸的「载体」投射物（手雷、信标）到期时也会在原地触发一次（hitEnemy = null）。
 */
import * as THREE from 'three';
import type { DamageRequest, Element, GameContext, IEnemy, IProjectileSystem, ProjectileSpec, ProjectileVisual, ProjectileWard } from '../core/types';
import type { StaticBox, WorldRayHit } from '../world/Collision';
import { clamp, clamp01, distSqPointSegment, raySphere, rayVerticalCapsule } from '../core/math';
import { PROJECTILE_VISUALS, ProjectileView, tailOffset, Trail, viewSize } from './ProjectileVisuals';

/**
 * ProjectileSpec 的可选扩展（不改 core/types）：敌方投射物被挡弹圆盘销毁时回调一次（point 为穿过盾面的位置副本）。
 * 用法：const spec: ProjectileSpec & BlockableProjectileSpec = { ..., onBlocked }; ctx.projectiles.spawn(spec);
 */
export interface BlockableProjectileSpec {
  onBlocked?: (point: THREE.Vector3) => void;
}
import { blastPlayer, lineClear } from './Blast';

// ───────────── 参数 ─────────────

/** 与墙体碰撞时使用的半径上限（大光球不至于离墙老远就爆） */
const WALL_PAD_MAX = 0.25;
/** 小于此半径不做膨胀补测 */
const INFLATE_MIN_RADIUS = 0.06;
/** 落地法向速度低于此值时改为滚动 */
const ROLL_SPEED = 2.2;
/** 滚动摩擦（每秒指数衰减）：Unity ProjectileMath.RollFriction = 2.5（TS 原值 2.8，Unity 沿用了调过的现值） */
const ROLL_FRICTION = 2.5;
/** 反弹用完后开始滚动（rollAfter）那一下保留的速度（Unity ProjectileMath.RollEntryKeep） */
const ROLL_ENTRY_KEEP = 0.7;
/** 弱点规则：身体命中之后再往前看多远（Unity WeakpointRule.Window；同 combat/HitZone.ts，这里不 import 免得测试打桩） */
const WEAKPOINT_WINDOW = 1.5;
const BOUNCE_NORMAL_KEEP = 0.55;
const BOUNCE_TANGENT_KEEP = 0.78;
/** 玩家追踪弹：发射后多久开始转向（让齐射散开） */
const PLAYER_HOMING_DELAY = 0.1;
const PLAYER_HOMING_RANGE = 40;
const HOMING_RETARGET = 0.25;
/** 敌方追踪弹瞄准的胸口高度 */
const PLAYER_CHEST = 1.15;
/** 非爆炸投射物到期前的缩小淡出时长 */
const EXPIRE_FADE = 0.12;
const MAX_SUBSTEPS = 5;
/** 回旋弹体（回雪环刃）回程飞到玩家身边多近算接住的缺省值（米；ProjectileSpec.catchRadius 可改） */
const CATCH_RADIUS = 1.6;
/** 回旋弹体回程瞄的高度（玩家身高的比例）：胸口偏上，从第一人称看是飞回准星下方的手里 */
const RETURN_AIM_HEIGHT = 0.72;
/** 回旋弹体去程的最后这一段路程（占 returnAfter 的比例）里减速，减到巡航速度的这么多：到头「悬」一下再甩回来 */
const RETURN_BRAKE_SPAN = 0.22;
const RETURN_BRAKE_KEEP = 0.38;
/** 折返后用这么久（秒）从刹车后的速度加速到回程全速 */
const RETURN_ACCEL_TIME = 0.16;
/** 折返后最多再飞这么久（秒）；回程不认墙、一直对准玩家，正常一秒内就到，飞不回来（玩家瞬移走了）才靠它收尾 */
const RETURN_LIFE = 3;
/** 回程飞到离接住还剩这么多米时开始缩小（缩到 RETURN_SHRINK_MIN 倍）：看着是收进手里，不是一个大环在脸前凭空消失 */
const RETURN_SHRINK_SPAN = 3;
const RETURN_SHRINK_MIN = 0.45;
/** 回旋弹体（'glaive' 造型）飞行中每隔这么久落一道刃风残影 */
const GLAIVE_WAKE_INTERVAL = 0.03;
/** 出手后过这么久才落第一道（约飞出 2 米） */
const GLAIVE_WAKE_DELAY = 0.06;

/**
 * 回旋弹体去程的速度系数（× 巡航速度）：x = 已飞路程 / returnAfter。
 * 前段全速；最后 RETURN_BRAKE_SPAN 按二次曲线减到 RETURN_BRAKE_KEEP（越接近折返点减得越狠）。
 */
export function returnOutSpeed(x: number): number {
  if (!(x > 1 - RETURN_BRAKE_SPAN)) return 1;
  const u = Math.min(1, (x - (1 - RETURN_BRAKE_SPAN)) / RETURN_BRAKE_SPAN);
  return 1 - (1 - RETURN_BRAKE_KEEP) * u * u;
}

/** 回旋弹体回程的速度系数（× 巡航速度 × returnSpeedMult）：折返后 t 秒，从 RETURN_BRAKE_KEEP 平滑加速到 1 */
export function returnBackSpeed(t: number): number {
  if (!(t > 0)) return RETURN_BRAKE_KEEP;
  const u = Math.min(1, t / RETURN_ACCEL_TIME);
  return RETURN_BRAKE_KEEP + (1 - RETURN_BRAKE_KEEP) * u * u * (3 - 2 * u);
}

/** 回旋弹体回程的外观缩放：gap = 离接住还剩几米（到玩家的距离 − 接住半径） */
export function returnShrink(gap: number): number {
  if (!(gap < RETURN_SHRINK_SPAN)) return 1;
  return RETURN_SHRINK_MIN + (1 - RETURN_SHRINK_MIN) * Math.max(0, gap) / RETURN_SHRINK_SPAN;
}

// ───────────── 临时量 ─────────────

const _dir = new THREE.Vector3();
const _origin = new THREE.Vector3();
const _end = new THREE.Vector3();
const _want = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _tmp = new THREE.Vector3();
const _head = new THREE.Vector3();
const _pt = new THREE.Vector3();
const _hitPoint = new THREE.Vector3();
const _wallN = new THREE.Vector3();
const _wallP = new THREE.Vector3();
const _tail = new THREE.Vector3();
const _probe = new THREE.Vector3();
const _color = new THREE.Color();
const _warm = new THREE.Color(0xffe0b0);
const _wallHit: WorldRayHit = { distance: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(), box: null as unknown as StaticBox };

interface SweepHit {
  enemy: IEnemy | null;
  distance: number;
  point: THREE.Vector3;
  headshot: boolean;
}
const _sweep: SweepHit = { enemy: null, distance: 0, point: new THREE.Vector3(), headshot: false };

/**
 * 火鸟（'firebird'，朱雀吐息）：飞出 range 米长到 scale 倍、爆炸半径从 blastFrom 倍长到全值；
 * 身后一条 trailWidth × 大小的橙色飘带（跟着变宽）。不再沿路落火舌和火星（11-29 用户：「看着很不干净」，散在火鸟周围成了杂点）
 */
const FIREBIRD = { range: 18, scale: 4, blastFrom: 0.45, trailWidth: 0.2 } as const;

interface Projectile {
  active: boolean;
  owner: 'player' | 'enemy';
  readonly pos: THREE.Vector3;
  readonly vel: THREE.Vector3;
  /** 最近一次有效的运动方向（静止时沿用） */
  readonly heading: THREE.Vector3;
  gravity: number;
  radius: number;
  lifetime: number;
  age: number;
  damage: DamageRequest | null;
  enemyDamage: number;
  element: Element;
  explosionRadius: number;
  selfDamage: number;
  pierce: number;
  bounces: number;
  canRoll: boolean;
  /** 反弹用完后贴地滚动到寿命耗尽（青冥雷蛊） */
  rollAfter: boolean;
  /** 正在贴地滚动（rollAfter 进入） */
  rolling: boolean;
  homing: number;
  color: number;
  visual: ProjectileVisual;
  size: number;
  explodeOnExpire: boolean;
  sourceEnemy: IEnemy | null;
  onImpact: ((point: THREE.Vector3, hitEnemy: IEnemy | null) => void) | null;
  onBlocked: ((point: THREE.Vector3) => void) | null;
  readonly hitSet: Set<IEnemy>;
  homingTarget: IEnemy | null;
  retargetTimer: number;
  smokeTimer: number;
  /** 火鸟（'firebird'）：出生时的碰撞半径、显示大小、爆炸半径，与已飞的路程（越飞越大，见 FIREBIRD） */
  fbRadius: number;
  fbSize: number;
  fbBlast: number;
  fbDist: number;
  view: ProjectileView | null;
  trail: Trail | null;
  // ───── 网页原创枪（ProjectileSpec 里同名的可选项；spawn 逐个重置、kill 清回调）─────
  /** 穿透所有敌人，不消耗 pierce（回雪环刃） */
  pierceAll: boolean;
  /** 回旋：飞出这么多米或撞墙后折返（0 = 不折返）、回程速度倍率、接住半径 */
  returnAfter: number;
  returnSpeedMult: number;
  catchRadius: number;
  /** 回旋：已经折返、正在飞回玩家；已飞出的路程（米，只在去程累计） */
  returning: boolean;
  travelled: number;
  /** 回旋：发射时的速度大小（去程刹车 / 回程加速都以它为基准）、折返后过了多久（秒） */
  cruise: number;
  turnAge: number;
  onTurn: ((point: THREE.Vector3, wall: boolean) => void) | null;
  onCatch: ((point: THREE.Vector3) => void) | null;
  /** 黏附（爆竹钉铳）：碰到敌人 / 墙时回调并销毁 */
  onStick: ((point: THREE.Vector3, enemy: IEnemy | null, dir: THREE.Vector3, normal: THREE.Vector3 | null) => void) | null;
}

function createProjectile(): Projectile {
  return {
    active: false, owner: 'player',
    pos: new THREE.Vector3(), vel: new THREE.Vector3(), heading: new THREE.Vector3(0, 0, 1),
    gravity: 0, radius: 0.1, lifetime: 1, age: 0,
    damage: null, enemyDamage: 0, element: 'none', explosionRadius: 0, selfDamage: 0,
    pierce: 0, bounces: 0, canRoll: false, rollAfter: false, rolling: false, homing: 0,
    color: 0xffffff, visual: 'orb', size: 1, explodeOnExpire: false,
    sourceEnemy: null, onImpact: null, onBlocked: null, hitSet: new Set(),
    homingTarget: null, retargetTimer: 0, smokeTimer: 0,
    fbRadius: 0, fbSize: 0, fbBlast: 0, fbDist: 0,
    view: null, trail: null,
    pierceAll: false, returnAfter: 0, returnSpeedMult: 1, catchRadius: CATCH_RADIUS, returning: false, travelled: 0,
    cruise: 0, turnAge: 0,
    onTurn: null, onCatch: null, onStick: null,
  };
}

/** 有限数值，否则取缺省值（防止上游传入 NaN / Infinity 污染运动积分） */
function num(v: number | undefined, fallback: number): number {
  return v !== undefined && Number.isFinite(v) ? v : fallback;
}

/**
 * 线段 origin + dir × [0, segLen]（dir 为单位向量）被挡弹区挡下的位置（沿线段的距离；−1 = 没挡）。Unity ProjectileMath：
 *   圆盘（CrossesDisc）：穿过圆盘平面、穿过点在半径内，两面都挡，与圆盘平行的不算；
 *   球罩（EntersSphere）：从球外进入球，起点已在球内的不算（罩子里打出去的不被自己的罩子吃掉）。
 */
export function wardEntry(w: Pick<ProjectileWard, 'center' | 'normal' | 'radius' | 'shape'>, origin: THREE.Vector3, dir: THREE.Vector3, segLen: number): number {
  if (!(w.radius > 0)) return -1;
  const c = w.center;
  if (w.shape === 'sphere') {
    const mx = origin.x - c.x, my = origin.y - c.y, mz = origin.z - c.z;
    const cc = mx * mx + my * my + mz * mz - w.radius * w.radius;
    if (cc <= 0) return -1;
    const b = mx * dir.x + my * dir.y + mz * dir.z;
    if (b > 0) return -1;
    const disc = b * b - cc;
    if (disc < 0) return -1;
    const t = -b - Math.sqrt(disc);
    return t >= 0 && t <= segLen ? t : -1;
  }
  const n = w.normal;
  const dn = dir.x * n.x + dir.y * n.y + dir.z * n.z;
  if (Math.abs(dn) < 1e-5) return -1;
  const t = ((c.x - origin.x) * n.x + (c.y - origin.y) * n.y + (c.z - origin.z) * n.z) / dn;
  if (t < 0 || t > segLen) return -1;
  const px = origin.x + dir.x * t - c.x, py = origin.y + dir.y * t - c.y, pz = origin.z + dir.z * t - c.z;
  return px * px + py * py + pz * pz <= w.radius * w.radius ? t : -1;
}

/**
 * 线段 p1→q1 与竖直线段 (x, y0..y1, z) 的最近距离平方；线段 1 上最近点的参数写入 segS。
 * （Ericson《Real-Time Collision Detection》5.1.9，特化为第二条线段竖直）
 */
let segS = 0;
function segVerticalDistSq(p1: THREE.Vector3, q1: THREE.Vector3, x: number, y0: number, y1: number, z: number): number {
  const d1x = q1.x - p1.x, d1y = q1.y - p1.y, d1z = q1.z - p1.z;
  const d2y = y1 - y0;
  const rx = p1.x - x, ry = p1.y - y0, rz = p1.z - z;
  const a = d1x * d1x + d1y * d1y + d1z * d1z;
  const e = d2y * d2y;
  const f = d2y * ry;
  let s: number;
  let t: number;
  if (a <= 1e-10 && e <= 1e-10) {
    s = 0;
    t = 0;
  } else if (a <= 1e-10) {
    s = 0;
    t = clamp01(f / e);
  } else {
    const c = d1x * rx + d1y * ry + d1z * rz;
    if (e <= 1e-10) {
      t = 0;
      s = clamp01(-c / a);
    } else {
      const b = d1y * d2y;
      const denom = a * e - b * b;
      s = denom > 1e-10 ? clamp01((b * f - c * e) / denom) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clamp01(-c / a);
      } else if (t > 1) {
        t = 1;
        s = clamp01((b - c) / a);
      }
    }
  }
  segS = s;
  const cx = p1.x + d1x * s - x;
  const cy = p1.y + d1y * s - (y0 + d2y * t);
  const cz = p1.z + d1z * s - z;
  return cx * cx + cy * cy + cz * cz;
}

export class ProjectileSystem implements IProjectileSystem {
  private readonly group = new THREE.Group();
  private active: Projectile[] = [];
  private readonly free: Projectile[] = [];
  private readonly viewPools = new Map<ProjectileVisual, ProjectileView[]>();
  private readonly trailPool: Trail[] = [];
  private readonly dyingTrails: Trail[] = [];
  private live = 0;
  private floorY = 0;
  private ward: ProjectileWard | null = null;
  /** addWard 加的挡弹区（Unity 可以同时有多个：碎刃屏障 + 各种护盾），和 setWard 的那一个一起判，取最先挡下的 */
  private readonly extraWards: ProjectileWard[] = [];
  /** crossesWard 找到的那一个 */
  private blockingWard: ProjectileWard | null = null;

  constructor(readonly ctx: GameContext) {
    this.group.name = 'projectiles';
  }

  setWard(ward: ProjectileWard | null): void {
    this.ward = ward;
  }

  addWard(ward: ProjectileWard): () => void {
    this.extraWards.push(ward);
    return () => {
      const i = this.extraWards.indexOf(ward);
      if (i >= 0) this.extraWards.splice(i, 1);
    };
  }

  private get hasWard(): boolean {
    return this.ward !== null || this.extraWards.length > 0;
  }

  get count(): number {
    return this.live;
  }

  init(): void {
    this.ctx.scene.add(this.group);
    // 换关时（黑幕中）预热外观与着色器，避免第一次开火卡顿
    this.ctx.events.on('stage:loaded', () => this.warmUp());
  }

  /**
   * 每种造型取一个外观（池空时新建）+ 一条拖尾，缩成一点放在镜头前，预编译后再画一帧，然后隐藏放回对象池。
   * 只 compile 不够：第一次真正绘制时驱动还要再准备一遍（实测十几毫秒），这一帧在黑幕下看不到。
   * 受光材质随关卡灯光 / 雾变化，所以每次换关都做，已有的程序直接命中缓存。
   */
  private warmUp(): void {
    const { renderer, scene, camera } = this.ctx;
    camera.getWorldPosition(_tail).addScaledVector(camera.getWorldDirection(_dir), 2);
    const views: ProjectileView[] = [];
    for (const kind of PROJECTILE_VISUALS) {
      const view = this.acquireView(kind);
      view.setup(0xffffff, false, 1e-3);
      view.root.position.copy(_tail);
      views.push(view);
    }
    const trail = this.acquireTrail();
    trail.reset(_tail, 0x000000, 0, 1);
    trail.update(_tail);
    try {
      renderer.compile(this.group, camera, scene);
      renderer.render(scene, camera);
    } catch (err) {
      console.warn('[Projectiles] 预热失败（不影响运行）', err);
    }
    for (const view of views) {
      view.hide();
      this.viewPools.get(view.kind)!.push(view);
    }
    trail.hide();
    this.trailPool.push(trail);
  }

  // ───────────── 发射 ─────────────

  spawn(spec: ProjectileSpec): void {
    const sp = spec.position, sv = spec.velocity;
    if (!Number.isFinite(sp.x + sp.y + sp.z) || !Number.isFinite(sv.x + sv.y + sv.z)) return;
    const p = this.free.pop() ?? createProjectile();
    p.active = true;
    p.owner = spec.owner === 'enemy' ? 'enemy' : 'player';
    p.pos.copy(sp);
    p.vel.copy(sv);
    const speed = p.vel.length();
    if (speed > 1e-4) p.heading.copy(p.vel).multiplyScalar(1 / speed);
    else p.heading.set(0, 0, 1);
    p.gravity = num(spec.gravity, 0);
    p.radius = Math.max(0.01, num(spec.radius, 0.1));
    p.lifetime = num(spec.lifetime, 0) > 0 ? spec.lifetime : 5;
    p.age = 0;
    p.damage = spec.damage ? { ...spec.damage } : null;
    p.enemyDamage = Math.max(0, num(spec.enemyDamage, 0));
    p.element = spec.element ?? spec.damage?.element ?? 'none';
    p.explosionRadius = Math.max(0, num(spec.explosionRadius, 0));
    p.selfDamage = Math.max(0, num(spec.selfDamage, 0));
    p.pierce = Math.max(0, Math.floor(num(spec.pierce, 0)));
    p.bounces = Math.max(0, Math.floor(num(spec.bounces, 0)));
    p.canRoll = p.bounces > 0;
    p.rollAfter = spec.rollAfter === true;
    p.rolling = false;
    p.homing = Math.max(0, num(spec.homing, 0));
    p.color = num(spec.color, 0xffffff);
    p.visual = spec.visual ?? 'orb';
    p.size = viewSize(p.visual, p.radius, Math.max(0.05, num(spec.scale, 1)));
    p.explodeOnExpire = spec.explodeOnExpire ?? p.explosionRadius > 0;
    p.sourceEnemy = spec.sourceEnemy ?? null;
    p.onImpact = spec.onImpact ?? null;
    p.onBlocked = (spec as ProjectileSpec & BlockableProjectileSpec).onBlocked ?? null;
    p.hitSet.clear();
    p.homingTarget = null;
    p.retargetTimer = 0;
    // 回雪环刃的头一道刃风残影晚一点落：刚出手还在镜头前，环刃自己也还没长到全尺寸
    p.smokeTimer = p.visual === 'glaive' ? GLAIVE_WAKE_DELAY : 0;
    p.fbRadius = p.radius;
    p.fbSize = p.size;
    p.fbBlast = p.explosionRadius;
    p.fbDist = 0;
    if (p.visual === 'firebird') this.growFirebird(p, 0);
    // 网页原创枪的可选项（只认玩家投射物）
    const mine = p.owner === 'player';
    p.pierceAll = mine && spec.pierceAll === true;
    p.returnAfter = mine ? Math.max(0, num(spec.returnAfter, 0)) : 0;
    p.returnSpeedMult = Math.max(0.1, num(spec.returnSpeedMult, 1));
    p.catchRadius = Math.max(0.2, num(spec.catchRadius, CATCH_RADIUS));
    p.returning = false;
    p.travelled = 0;
    p.cruise = speed;
    p.turnAge = 0;
    p.onTurn = mine ? spec.onTurn ?? null : null;
    p.onCatch = mine ? spec.onCatch ?? null : null;
    p.onStick = mine ? spec.onStick ?? null : null;

    const view = this.acquireView(p.visual);
    view.setup(p.color, p.owner === 'enemy', p.size);
    view.root.position.copy(p.pos);
    view.animate(p.heading, 0, p.lifetime, 0, 1);
    p.view = view;

    p.trail = null;
    // 敌方弩矢也带一条细拖尾：飞行方向一眼可读，方便侧移躲避
    const hostileArrow = p.owner === 'enemy' && (p.visual === 'arrow' || p.visual === 'bolt');
    if (
      p.visual === 'rocket' || p.visual === 'grenade' || hostileArrow || p.visual === 'glaive' || p.visual === 'firebird'
      || (p.homing > 0 && p.visual !== 'arrow')
    ) {
      const trail = this.acquireTrail();
      let width: number;
      let spacing: number;
      _color.setHex(p.color);
      if (p.visual === 'glaive') {
        // 回雪环刃：一条冷白的宽带跟在环心后面（折返时自然弯回来）；压暗一点，亮的是环刃本身和刃风残影
        _color.multiplyScalar(0.55);
        width = 0.5 * p.size;
        spacing = 0.3;
      } else if (p.visual === 'firebird') {
        // 火鸟：身后一条橙色火光飘带（越飞越宽，growFirebird 里跟着改）；不往暖白混，混了在亮天空前是一道发白的米色带
        _color.multiplyScalar(0.9);
        width = FIREBIRD.trailWidth * p.size;
        spacing = 0.16;
      } else if (p.visual === 'rocket') {
        _color.lerp(_warm, 0.5);
        width = 0.11 * p.size;
        spacing = 0.22;
      } else if (p.visual === 'grenade') {
        width = 0.06 * p.size;
        spacing = 0.18;
      } else if (hostileArrow) {
        width = p.visual === 'arrow' ? 0.05 * p.size : 0.7 * p.size;
        spacing = 0.15;
      } else {
        width = p.size * (p.owner === 'enemy' ? 0.85 : 0.7);
        spacing = 0.2;
      }
      this.tailPoint(p, _tail);
      trail.reset(_tail, _color.getHex(), width, spacing);
      p.trail = trail;
    }

    this.active.push(p);
    this.live++;
  }

  // ───────────── 每帧 ─────────────

  update(dt: number): void {
    this.floorY = this.ctx.stage.arena?.floorY ?? 0;
    const list = this.active;
    const n = list.length;
    for (let i = 0; i < n; i++) {
      const p = list[i];
      if (p && p.active) this.step(p, dt);
    }

    // 压缩：死亡的投射物回到空闲池（循环中新发射的投射物保留在末尾）
    if (this.active === list) {
      let w = 0;
      for (let i = 0; i < list.length; i++) {
        const p = list[i];
        if (p.active) list[w++] = p;
        else this.free.push(p);
      }
      list.length = w;
    }

    // 拖尾
    const cam = this.ctx.camera.position;
    for (let i = 0; i < this.active.length; i++) {
      const t = this.active[i].trail;
      if (t) t.update(cam);
    }
    for (let i = this.dyingTrails.length - 1; i >= 0; i--) {
      const t = this.dyingTrails[i];
      if (t.tick(dt)) {
        t.update(cam);
      } else {
        t.hide();
        this.dyingTrails[i] = this.dyingTrails[this.dyingTrails.length - 1];
        this.dyingTrails.pop();
        this.trailPool.push(t);
      }
    }
  }

  private step(p: Projectile, dt: number): void {
    p.age += dt;
    if (p.age >= p.lifetime) {
      this.expire(p);
      return;
    }

    if (p.homing > 0) this.steer(p, dt);
    if (p.gravity !== 0) p.vel.y -= p.gravity * dt;
    // 回旋（回雪环刃）：去程按已飞路程定速（快到折返点时刹车），回程每帧对准玩家；回程飞进接住半径 / 玩家倒下就到此为止
    const boomerang = p.returnAfter > 0;
    if (boomerang && !this.flyReturn(p, dt)) return;
    // 回程不认墙和地面：玩家绕到墙后、跳上高台也飞得回来，不会卡在墙上
    const solid = !p.returning;

    _origin.copy(p.pos);
    let speed = p.vel.length();
    if (speed > 1e-4) {
      _dir.copy(p.vel).multiplyScalar(1 / speed);
      let remaining = speed * dt;
      // 去程这一帧最多飞到折返点；回程最多飞到玩家身上（不越过去再掉头）
      if (boomerang) remaining = Math.min(remaining, p.returning ? this.returnDist : Math.max(0, p.returnAfter - p.travelled));
      const pad = Math.min(p.radius, WALL_PAD_MAX);

      for (let iter = 0; iter < MAX_SUBSTEPS && remaining > 1e-6; iter++) {
        // 墙体 / 地面
        let tWall = Infinity;
        const wh = solid ? this.ctx.world.raycast(_origin, _dir, remaining + pad, _wallHit) : null;
        if (wh) {
          tWall = Math.max(0, wh.distance - pad);
          _wallN.copy(wh.normal);
          _wallP.copy(wh.point);
        }
        // 兜底：没有地面碰撞盒时按竞技场地面高度处理
        if (solid && _dir.y < 0) {
          const above = _origin.y - (this.floorY + pad);
          const tf = Math.max(0, above / -_dir.y);
          if (tf <= remaining && tf < tWall) {
            tWall = tf;
            _wallN.set(0, 1, 0);
            _wallP.copy(_origin).addScaledVector(_dir, tf);
            _wallP.y = this.floorY;
          }
        }
        const segLen = Math.min(remaining, tWall);

        if (p.owner === 'player') {
          const eh = this.sweepEnemies(p, _origin, _dir, segLen);
          if (eh) {
            this.onEnemyContact(p, eh);
            if (!p.active) return;
            // 穿透：从命中点继续这一帧剩余的路程
            const adv = Math.min(remaining, eh.distance + 0.02);
            _origin.addScaledVector(_dir, adv);
            remaining -= adv;
            continue;
          }
        } else if (this.hasWard && this.crossesWard(_origin, _dir, segLen)) {
          this.onWardBlock(p);
          return;
        } else if (this.touchesPlayer(p, _origin, _dir, segLen)) {
          this.onPlayerContact(p);
          return;
        }

        if (tWall > remaining) {
          _origin.addScaledVector(_dir, remaining);
          remaining = 0;
          break;
        }

        // 接触墙面 / 地面
        _origin.addScaledVector(_dir, tWall);
        remaining -= tWall;
        const vn = p.vel.dot(_wallN);
        if (vn >= 0) {
          // 已经在远离表面（起点贴墙等），推出一点继续
          _origin.addScaledVector(_wallN, 0.02);
          continue;
        }
        if (p.owner === 'player') wh?.box.onHit?.(p.damage?.base ?? p.enemyDamage);
        const floorLike = _wallN.y > 0.7;
        if (p.rolling) {
          // 滚动中（rollAfter）：贴着表面走，整体摩擦减速（Unity：ProjectOnPlane × e^(−摩擦·dt)）
          p.vel.addScaledVector(_wallN, -vn).multiplyScalar(Math.exp(-ROLL_FRICTION * dt));
        } else if (p.canRoll && floorLike && p.gravity > 0 && -vn < ROLL_SPEED) {
          // 贴地滚动：去掉法向速度 + 摩擦
          p.vel.addScaledVector(_wallN, -vn);
          const fr = Math.exp(-ROLL_FRICTION * dt);
          p.vel.x *= fr;
          p.vel.z *= fr;
        } else if (p.bounces > 0) {
          p.bounces--;
          // v = 切向 × 保留 − 法向 × 保留
          _tmp.copy(_wallN).multiplyScalar(vn);
          p.vel.sub(_tmp).multiplyScalar(BOUNCE_TANGENT_KEEP).addScaledVector(_tmp, -BOUNCE_NORMAL_KEEP);
          this.ctx.fx.impact(_wallP, _wallN, p.color, 0.25 * clamp(p.radius / 0.12, 0.6, 1.6));
        } else if (boomerang && !p.returning) {
          // 回旋弹体撞墙 / 落地：不结算、不销毁，溅一下火花当场折返（这一帧剩下的路程不走了）
          this.ctx.fx.impact(_wallP, _wallN, p.color, 0.45 * clamp(p.radius / 0.12, 0.6, 2));
          p.pos.copy(_origin).addScaledVector(_wallN, 0.02);
          this.turnBack(p, true);
          if (p.active) this.present(p, dt);
          return;
        } else if (p.rollAfter) {
          // 反弹用完（Unity rollAfter）：开始贴地滚动，直到寿命耗尽 / 碰到敌人；这一下保留 70% 的切向速度
          p.rolling = true;
          p.vel.addScaledVector(_wallN, -vn).multiplyScalar(ROLL_ENTRY_KEEP);
          _origin.addScaledVector(_wallN, 0.01);
        } else {
          this.onWallContact(p, _wallP, _wallN);
          return;
        }
        _origin.addScaledVector(_wallN, 0.01);
        const ns = p.vel.length();
        if (ns < 1e-4) break;
        remaining *= ns / speed;
        speed = ns;
        _dir.copy(p.vel).multiplyScalar(1 / ns);
      }
    } else {
      // 静止（滚停的手雷、悬停的法球）：原地做一次重叠检测
      _dir.copy(p.heading);
      if (p.owner === 'enemy') {
        if (this.touchesPlayer(p, _origin, _dir, 0)) {
          this.onPlayerContact(p);
          return;
        }
      } else {
        const r = Math.max(p.radius, 0.1);
        _probe.copy(_origin).addScaledVector(_dir, -r);
        const eh = this.sweepEnemies(p, _probe, _dir, 2 * r);
        if (eh) {
          this.onEnemyContact(p, eh);
          if (!p.active) return;
        }
      }
    }

    const moved = boomerang ? _origin.distanceTo(p.pos) : 0;
    p.pos.copy(_origin);
    if (!this.inBounds(p.pos)) {
      // 回旋弹体飞出场外不白丢：去程当场折返，回程照常往玩家那儿飞
      if (!boomerang) {
        this.kill(p);
        return;
      }
      if (!p.returning) this.turnBack(p, false);
    }
    if (boomerang) {
      if (p.returning) {
        if (this.aimAtPlayer(p) <= p.catchRadius) {
          this.catchReturn(p);
          return;
        }
      } else {
        p.travelled += moved;
        if (p.travelled >= p.returnAfter - 1e-4) this.turnBack(p, false);
      }
    }
    this.present(p, dt);
  }

  // ───────────── 回旋（回雪环刃）─────────────

  /** flyReturn / aimAtPlayer 算出的「到玩家接刃点的距离」（米） */
  private returnDist = 0;

  /** 弹体 → 玩家接刃点（胸口偏上）的向量写入 _want，返回距离并记进 returnDist */
  private aimAtPlayer(p: Projectile): number {
    const pl = this.ctx.player;
    _want.set(pl.position.x, pl.position.y + pl.height * RETURN_AIM_HEIGHT, pl.position.z).sub(p.pos);
    return (this.returnDist = _want.length());
  }

  /**
   * 回旋弹体这一帧的速度：去程只改大小（方向照旧，快到折返点时刹车）；回程整个对准玩家。
   * 返回 false = 弹体已经没了（回程被接住，或玩家倒下、没人可回）。
   */
  private flyReturn(p: Projectile, dt: number): boolean {
    if (!p.returning) {
      const speed = p.vel.length();
      if (speed > 1e-4) p.vel.multiplyScalar((p.cruise * returnOutSpeed(p.travelled / p.returnAfter)) / speed);
      return true;
    }
    if (!this.ctx.player.alive) {
      this.kill(p);
      return false;
    }
    p.turnAge += dt;
    const d = this.aimAtPlayer(p);
    if (d <= p.catchRadius) {
      this.catchReturn(p);
      return false;
    }
    p.vel.copy(_want).multiplyScalar((p.cruise * p.returnSpeedMult * returnBackSpeed(p.turnAge)) / d);
    return true;
  }

  /**
   * 折返（飞够了路程 / 撞墙 / 飞出场外）：从这一刻起对准玩家飞回去。回程重新计命中（去程打过的还能再打一次）、
   * 不再受重力和追踪影响，寿命改成「折返后最多 RETURN_LIFE 秒」。最后回调 onTurn(折返点副本, 是否撞墙)。
   */
  private turnBack(p: Projectile, wall: boolean): void {
    p.returning = true;
    p.turnAge = 0;
    p.hitSet.clear();
    p.homing = 0;
    p.homingTarget = null;
    p.gravity = 0;
    p.lifetime = p.age + RETURN_LIFE;
    const speed = p.cruise * p.returnSpeedMult * returnBackSpeed(0);
    const d = this.aimAtPlayer(p);
    if (d > 1e-4) p.vel.copy(_want).multiplyScalar(speed / d);
    else p.vel.copy(p.heading).multiplyScalar(-speed);
    const cb = p.onTurn;
    if (!cb) return;
    try {
      cb(p.pos.clone(), wall);
    } catch (err) {
      console.error('[Projectiles] onTurn threw', err);
    }
  }

  /** 回程被玩家接住：先回收弹体，再回调 onCatch(位置副本)——回调里再发射也不会踩到这一枚 */
  private catchReturn(p: Projectile): void {
    const cb = p.onCatch;
    const at = p.pos.clone();
    this.kill(p, at);
    if (!cb) return;
    try {
      cb(at);
    } catch (err) {
      console.error('[Projectiles] onCatch threw', err);
    }
  }

  /** 更新外观、拖尾与烟迹 */
  private present(p: Projectile, dt: number): void {
    const speed = p.vel.length();
    if (speed > 1e-3) p.heading.copy(p.vel).multiplyScalar(1 / speed);
    const view = p.view!;
    view.root.position.copy(p.pos);
    let fade = p.explodeOnExpire ? 1 : clamp01((p.lifetime - p.age) / EXPIRE_FADE);
    // 回旋弹体快飞回手里时缩小
    const shrink = p.returning ? returnShrink(this.aimAtPlayer(p) - p.catchRadius) : 1;
    fade *= shrink;
    if (p.visual === 'firebird') this.growFirebird(p, speed * dt);
    view.animate(p.heading, p.age, p.lifetime, dt, fade);
    if (p.trail || p.visual === 'rocket') this.tailPoint(p, _tail);
    if (p.trail) p.trail.push(_tail);
    if (p.visual === 'rocket') {
      p.smokeTimer -= dt;
      if (p.smokeTimer <= 0) {
        p.smokeTimer = 0.05;
        this.ctx.fx.burst(_tail, 0x8b857c, 1, 0.5, 0.7, 0.26 * p.size, -0.6);
      }
    } else if (p.visual === 'flame' && p.owner === 'player' && p.lifetime > 1) {
      // 火团身后一路落下火舌（docs/art/fx-style.md 5.2「飞行」）：飞行物本身只是亮芯，读出走向靠它身后这一串。
      // 只给玩家的、飞得久的火团（火灵）：喷火器的火流本来就是一串火，敌人的火弹要保持干净好认
      p.smokeTimer -= dt;
      if (p.smokeTimer <= 0) {
        p.smokeTimer = 0.035;
        // 不 import fx/extras：测试按模块名给本文件打桩，多一个引用就整份加载失败；这里只按能力判断
        const shed = (this.ctx.fx as unknown as { flameShed?: (pos: THREE.Vector3, vel: THREE.Vector3, color: number, size?: number) => void }).flameShed;
        if (typeof shed === 'function') shed.call(this.ctx.fx, p.pos, p.vel, p.color, 0.26 * p.size);
      }
    } else if (p.visual === 'glaive') {
      // 回雪环刃：一路落下刃风残影（fx/guns/GlaiveFx 的 glaiveWake；同上，不 import fx/extras，只按能力判断）
      p.smokeTimer -= dt;
      if (p.smokeTimer <= 0) {
        p.smokeTimer = GLAIVE_WAKE_INTERVAL;
        const wake = (this.ctx.fx as unknown as { glaiveWake?: (pos: THREE.Vector3, vel: THREE.Vector3, color: number, radius?: number) => void }).glaiveWake;
        // 残影跟着环刃的大小走：回程快到手里时一起缩小（就在镜头前，不糊屏）
        if (typeof wake === 'function') wake.call(this.ctx.fx, p.pos, p.vel, p.color, p.size * shrink);
      }
    }
  }

  /**
   * 火鸟越飞越大（11-29 用户：「根据距离由小变大」）：按已飞的路程，FIREBIRD.range 米内显示大小和碰撞半径从 1 倍长到 scale 倍
   * （先快后慢），爆炸半径从 blastFrom 倍长到全值、飘带跟着变宽——贴脸打是一只小火鸟，打远处是一只大火鸟炸一大片
   */
  private growFirebird(p: Projectile, step: number): void {
    p.fbDist += step;
    const u = Math.min(1, p.fbDist / FIREBIRD.range);
    const k = 1 - (1 - u) * (1 - u);
    const s = 1 + (FIREBIRD.scale - 1) * k;
    p.radius = p.fbRadius * s;
    p.size = p.fbSize * s;
    p.explosionRadius = p.fbBlast * (FIREBIRD.blastFrom + (1 - FIREBIRD.blastFrom) * k);
    if (p.view) p.view.boost = s;
    p.trail?.setWidth(FIREBIRD.trailWidth * p.size);
  }

  private tailPoint(p: Projectile, out: THREE.Vector3): THREE.Vector3 {
    return out.copy(p.pos).addScaledVector(p.heading, -tailOffset(p.visual) * p.size);
  }

  private inBounds(pos: THREE.Vector3): boolean {
    if (pos.y < this.floorY - 8 || pos.y > 90) return false;
    const a = this.ctx.stage.arena;
    if (!a) return Math.abs(pos.x) < 200 && Math.abs(pos.z) < 200;
    const m = 20;
    return pos.x > a.minX - m && pos.x < a.maxX + m && pos.z > a.minZ - m && pos.z < a.maxZ + m;
  }

  // ───────────── 追踪 ─────────────

  private steer(p: Projectile, dt: number): void {
    if (p.owner === 'enemy') {
      const pl = this.ctx.player;
      if (!pl.alive) return;
      _want.set(pl.position.x, pl.position.y + Math.min(PLAYER_CHEST, pl.height * 0.64), pl.position.z).sub(p.pos);
      // 已经飞过玩家：不再掉头追，保证可以闪避
      if (_want.dot(p.vel) <= 0) {
        p.homing = 0;
        return;
      }
    } else {
      if (p.age < PLAYER_HOMING_DELAY) return;
      p.retargetTimer -= dt;
      const cur = p.homingTarget;
      if (!cur || !cur.alive || cur.untargetable) {
        p.homingTarget = this.pickTarget(p);
        p.retargetTimer = HOMING_RETARGET;
      } else if (p.retargetTimer <= 0) {
        // 粘住当前目标（齐射的狐火 / 飞弹按发射方向分到不同目标后不会再挤到同一个身上），
        // 只有目标跑出范围或躲到掩体后才换
        p.retargetTimer = HOMING_RETARGET;
        cur.getBodyCenter(_tmp);
        if (_tmp.distanceToSquared(p.pos) > PLAYER_HOMING_RANGE * PLAYER_HOMING_RANGE || !lineClear(this.ctx.world, _tmp, p.pos, 0.1)) {
          p.homingTarget = this.pickTarget(p);
        }
      }
      if (!p.homingTarget) return;
      p.homingTarget.getBodyCenter(_want).sub(p.pos);
    }

    const speed = p.vel.length();
    const wl = _want.length();
    if (speed < 1e-4 || wl < 1e-4) return;
    _dir.copy(p.vel).multiplyScalar(1 / speed);
    _want.multiplyScalar(1 / wl);
    const ang = Math.acos(clamp(_dir.dot(_want), -1, 1));
    if (ang < 1e-4) return;
    const stepAng = Math.min(ang, p.homing * dt);
    _axis.crossVectors(_dir, _want);
    if (_axis.lengthSq() < 1e-10) {
      _axis.set(0, 1, 0).cross(_dir);
      if (_axis.lengthSq() < 1e-10) _axis.set(1, 0, 0);
    }
    _axis.normalize();
    _dir.applyAxisAngle(_axis, stepAng);
    p.vel.copy(_dir).multiplyScalar(speed);
  }

  /**
   * 玩家追踪弹选目标：以「偏离当前飞行方向的角度」为主、距离为辅，需要视线。
   * 这样飞弹会去准星附近的敌人，而不是被侧面更近的敌人拐走。
   */
  private pickTarget(p: Projectile): IEnemy | null {
    const list = this.ctx.enemies.list;
    const speed = p.vel.length();
    if (speed < 1e-4) return null;
    const hx = p.vel.x / speed, hy = p.vel.y / speed, hz = p.vel.z / speed;
    let best: IEnemy | null = null;
    let bestScore = Infinity;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e.alive || e.untargetable || p.hitSet.has(e)) continue;
      e.getBodyCenter(_tmp);
      const dx = _tmp.x - p.pos.x, dy = _tmp.y - p.pos.y, dz = _tmp.z - p.pos.z;
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d > PLAYER_HOMING_RANGE || d < 1e-3) continue;
      const cos = (dx * hx + dy * hy + dz * hz) / d;
      if (cos < -0.1) continue;
      // 偏 10° ≈ 0.45 分、45° ≈ 8.8 分；每米 0.15 分
      const score = (1 - cos) * 30 + d * 0.15;
      if (score >= bestScore) continue;
      if (!lineClear(this.ctx.world, _tmp, p.pos, 0.1)) continue;
      best = e;
      bestScore = score;
    }
    return best;
  }

  // ───────────── 命中检测 ─────────────

  /** 玩家投射物沿 origin + dir × [0, maxDist] 扫掠敌人，返回最近的命中 */
  private sweepEnemies(p: Pick<Projectile,'radius'|'hitSet'>, origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): SweepHit | null {
    if (maxDist <= 1e-6) return null;
    const exclude = p.hitSet.size > 0 ? p.hitSet : undefined;
    let found = false;
    const h = this.ctx.enemies.raycast(origin, dir, maxDist, exclude);
    if (h && h.enemy.alive && !h.enemy.untargetable && h.distance <= maxDist) {
      _sweep.enemy = h.enemy;
      _sweep.distance = h.distance;
      _sweep.point.copy(h.point);
      _sweep.headshot = h.headshot;
      found = true;
    }

    // 膨胀补测：投射物有体积，擦边也算命中。
    // 几何与 EnemyBase.raycastHit 一致（身体胶囊顶压在头心下 0.3 个头半径、头部优先），只是各自膨胀了投射物半径。
    // 首领覆盖了 raycastHit（多段命中体 + 登场期间不可命中），通用胶囊对不上，只用上面的精确射线。
    const r = p.radius;
    if (r >= INFLATE_MIN_RADIUS) {
      const list = this.ctx.enemies.list;
      _end.copy(origin).addScaledVector(dir, maxDist);
      const limit = found ? _sweep.distance : maxDist;
      let bestT = limit;
      let bestE: IEnemy | null = null;
      let bestHead = false;
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (!e.alive || e.isBoss || e.untargetable || (exclude && exclude.has(e)) || (found && e === _sweep.enemy)) continue;
        e.getBodyCenter(_tmp);
        const reach = e.height * 0.5 + e.radius + r + 0.3;
        if (distSqPointSegment(_tmp, origin, _end) > reach * reach) continue;
        e.getHeadCenter(_head);
        const defR = e.def.radius > 0 ? e.def.radius : e.radius;
        const headR = (e.def.headRadius ?? e.def.radius * 0.55) * (e.radius / defR);
        const yMin = e.position.y + Math.min(e.radius, e.height * 0.3);
        const yMax = Math.max(yMin, _head.y - headR * 0.3 - e.radius);
        const tb = rayVerticalCapsule(origin, dir, e.position.x, e.position.z, yMin, yMax, e.radius + r);
        const th = raySphere(origin, dir, _head, headR + r);
        // 弱点规则（Unity WeakpointRule）：头先中 = 爆头；先进身体、往前 1.5 m 内穿过头部也按爆头算（距离仍是身体的）
        let t = -1;
        let head = false;
        const bodyOk = tb >= 0 && tb <= maxDist;
        if (th >= 0 && th <= maxDist && (!bodyOk || th <= tb)) {
          t = th;
          head = true;
        } else if (bodyOk) {
          t = tb;
          head = th >= 0 && th < tb + WEAKPOINT_WINDOW;
        }
        if (t >= 0 && t < bestT) {
          bestT = t;
          bestE = e;
          bestHead = head;
        }
      }
      if (bestE) {
        _sweep.enemy = bestE;
        _sweep.distance = bestT;
        _sweep.point.copy(origin).addScaledVector(dir, bestT);
        _sweep.headshot = bestHead;
        found = true;
      }
    }
    return found ? _sweep : null;
  }

  /** 敌方投射物这一段是否碰到玩家；命中点写入 _hitPoint */
  private touchesPlayer(p: Projectile, origin: THREE.Vector3, dir: THREE.Vector3, segLen: number): boolean {
    const pl = this.ctx.player;
    // 冲刺 / 武器技能突进的无敌帧内直接穿过（闪避手感）；其他无敌只是不掉血，投射物照常被吃掉
    if (!pl.alive || ((pl.isDashing || pl.isLunging) && pl.invulnerableTime > 0)) return false;
    const R = pl.radius + p.radius;
    const px = pl.position.x, pz = pl.position.z;
    // 水平粗筛
    const mx = origin.x + dir.x * segLen * 0.5 - px;
    const mz = origin.z + dir.z * segLen * 0.5 - pz;
    const reach = segLen * 0.5 + R + 0.1;
    if (mx * mx + mz * mz > reach * reach) return false;
    const y0 = pl.position.y + pl.radius;
    const y1 = pl.position.y + Math.max(pl.radius, pl.height - pl.radius);
    _end.copy(origin).addScaledVector(dir, segLen);
    if (segVerticalDistSq(origin, _end, px, y0, y1, pz) > R * R) return false;
    _hitPoint.copy(origin).addScaledVector(dir, segLen * segS);
    return true;
  }

  // ───────────── 命中结算 ─────────────

  /**
   * 这一段（origin + dir × [0, segLen]）是否被挡弹区挡下（Unity ProjectileWard.TryBlock：多个挡弹区取最先挡下的）；
   * 挡弹点写入 _hitPoint、挡下它的写入 blockingWard
   */
  private crossesWard(origin: THREE.Vector3, dir: THREE.Vector3, segLen: number): boolean {
    let best = Infinity;
    this.blockingWard = null;
    const n = this.extraWards.length;
    for (let i = -1; i < n; i++) {
      const w = i < 0 ? this.ward : this.extraWards[i];
      if (!w) continue;
      const t = wardEntry(w, origin, dir, segLen);
      if (t >= 0 && t < best) {
        best = t;
        this.blockingWard = w;
      }
    }
    if (!this.blockingWard) return false;
    _hitPoint.copy(origin).addScaledVector(dir, best);
    return true;
  }

  private onWardBlock(p: Projectile): void {
    const ward = this.blockingWard ?? this.ward!;
    _pt.copy(_hitPoint);
    // 敌方爆炸弹在盾面引爆（爆炸伤害仍按到玩家的距离结算）
    if (p.explosionRadius > 0) this.detonate(p, _pt);
    ward.onBlock(_pt, p.enemyDamage);
    const cb = p.onBlocked;
    if (cb) {
      try {
        cb(_pt.clone());
      } catch (err) {
        console.error('[Projectiles] onBlocked threw', err);
      }
    }
    this.kill(p, _pt);
  }

  private onEnemyContact(p: Projectile, hit: SweepHit): void {
    const enemy = hit.enemy!;
    _pt.copy(hit.point);
    if (p.explosionRadius > 0) {
      // hit.point 是投射物中心（膨胀补测时离敌人表面还有一个投射物半径）；
      // 爆心放到敌人真实表面上，直接命中的目标吃满爆炸伤害，而不是按距离衰减掉几个百分点
      _pt.addScaledVector(_dir, Math.min(p.radius, WALL_PAD_MAX));
      this.detonate(p, _pt);
      this.impactCallback(p, _pt, enemy);
      this.kill(p, hit.point);
      return;
    }
    if (p.damage) {
      this.ctx.combat.damageEnemy(enemy, {
        ...p.damage,
        point: _pt.clone(),
        direction: _dir.clone(),
        headshot: hit.headshot || !!p.damage.headshot,
      });
    }
    this.impactCallback(p, _pt, enemy);
    if (!p.active) return;
    // 黏附（爆竹钉铳）：直击伤害已经结算，交给回调把钉子挂到敌人身上，弹体到此为止
    if (p.onStick) {
      this.stickCallback(p, _pt, enemy, null);
      this.kill(p, hit.point);
      return;
    }
    // 穿透所有敌人（回雪环刃）：不消耗 pierce，这一段飞行里同一个敌人只中一次
    if (p.pierceAll) {
      p.hitSet.add(enemy);
      return;
    }
    if (p.pierce > 0) {
      p.pierce--;
      p.hitSet.add(enemy);
      if (p.homingTarget === enemy) p.homingTarget = null;
      return;
    }
    this.kill(p, hit.point);
  }

  private onPlayerContact(p: Projectile): void {
    const at = _hitPoint.clone();
    if (p.explosionRadius > 0) {
      this.enemyBlast(p, at);
    } else {
      this.ctx.combat.damagePlayer(p.enemyDamage, p.element, p.sourceEnemy, at);
      this.ctx.fx.burst(at, p.color, 8, 3, 0.3, 0.08 * clamp(p.radius / 0.2, 0.7, 2), 4);
    }
    this.impactCallback(p, at, null);
    this.kill(p, at);
  }

  private onWallContact(p: Projectile, point: THREE.Vector3, normal: THREE.Vector3): void {
    // 爆心稍离开表面，避免被自己所在的墙面遮挡
    _pt.copy(point).addScaledVector(normal, 0.08);
    if (p.explosionRadius > 0) {
      if (p.owner === 'player') this.detonate(p, _pt);
      else this.enemyBlast(p, _pt);
    } else {
      const s = p.owner === 'enemy' ? 0.8 : 0.55;
      this.ctx.fx.impact(point, normal, p.color, s * clamp(p.radius / 0.12, 0.6, 2));
    }
    this.impactCallback(p, _pt, null);
    // 黏附（爆竹钉铳）：钉在墙 / 地面上（point 取表面上的点，不是离开表面的 _pt）
    if (p.active && p.onStick) this.stickCallback(p, point, null, normal);
    this.kill(p, _pt);
  }

  private expire(p: Projectile): void {
    if (p.explodeOnExpire && p.explosionRadius > 0) {
      _pt.copy(p.pos);
      if (p.owner === 'player') this.detonate(p, _pt);
      else this.enemyBlast(p, _pt);
    } else if (p.onImpact && !p.damage && p.explosionRadius <= 0) {
      // 「载体」投射物（手雷、信标：没有伤害，效果全在 onImpact 里）一直没碰到东西就到期时，
      // 在原地触发一次（hitEnemy = null），免得技能充能白白浪费
      _pt.copy(p.pos);
      this.impactCallback(p, _pt, null);
    }
    this.kill(p);
  }

  /**
   * 玩家方爆炸：交给 Combat.explode。source / weaponUid / procDepth 保持原样（武器的爆炸仍算武器命中，
   * 吃武器伤害、吸血与武器词条），由 explode 统一加上 'explosion' 标签以计入爆炸伤害加成。
   */
  private detonate(p: Projectile, center: THREE.Vector3): void {
    const base = p.damage;
    let req: DamageRequest;
    if (base) {
      req = { ...base, headshot: false, point: undefined, direction: undefined };
    } else {
      req = { base: 0, element: p.element, source: 'explosion' };
    }
    this.ctx.combat.explode(center, p.explosionRadius, req, { playerDamage: p.selfDamage, color: p.color });
  }

  /** 敌方爆炸弹：只伤玩家（按距离衰减、墙体遮挡）。震屏由 fx.explosion 按距离处理 */
  private enemyBlast(p: Projectile, center: THREE.Vector3): void {
    const ctx = this.ctx;
    const r = p.explosionRadius;
    ctx.fx.explosion(center, r, p.color);
    ctx.audio.play('explosion', { position: center, volume: clamp(0.45 + r * 0.08, 0.45, 0.95), pitch: clamp(1.2 - r * 0.05, 0.8, 1.15) });
    blastPlayer(ctx, center, r, p.enemyDamage, 0.5, p.element, p.sourceEnemy);
  }

  private impactCallback(p: Projectile, point: THREE.Vector3, enemy: IEnemy | null): void {
    const cb = p.onImpact;
    if (!cb) return;
    try {
      cb(point.clone(), enemy);
    } catch (err) {
      console.error('[Projectiles] onImpact threw', err);
    }
  }

  /** 黏附回调（爆竹钉铳）：point / 飞行方向 / 法线都传副本；方向取弹体当前朝向（本帧的 _dir 可能已被回调里的结算改写） */
  private stickCallback(p: Projectile, point: THREE.Vector3, enemy: IEnemy | null, normal: THREE.Vector3 | null): void {
    const cb = p.onStick;
    if (!cb) return;
    const speed = p.vel.length();
    const dir = speed > 1e-4 ? p.vel.clone().multiplyScalar(1 / speed) : p.heading.clone();
    try {
      cb(point.clone(), enemy, dir, normal ? normal.clone() : null);
    } catch (err) {
      console.error('[Projectiles] onStick threw', err);
    }
  }

  // ───────────── 回收 ─────────────

  private kill(p: Projectile, _at = p.pos): void {
    if (!p.active) return;
    p.active = false;
    this.live--;
    if (p.view) {
      p.view.hide();
      this.viewPools.get(p.visual)!.push(p.view);
      p.view = null;
    }
    if (p.trail) {
      p.trail.startDying();
      this.dyingTrails.push(p.trail);
      p.trail = null;
    }
    p.damage = null;
    p.sourceEnemy = null;
    p.onImpact = null;
    p.onBlocked = null;
    p.onTurn = null;
    p.onCatch = null;
    p.onStick = null;
    p.homingTarget = null;
    p.hitSet.clear();
  }

  private acquireView(kind: ProjectileVisual): ProjectileView {
    let pool = this.viewPools.get(kind);
    if (!pool) {
      pool = [];
      this.viewPools.set(kind, pool);
    }
    let v = pool.pop();
    if (!v) {
      v = new ProjectileView(kind);
      this.group.add(v.root);
    }
    return v;
  }

  private acquireTrail(): Trail {
    let t = this.trailPool.pop();
    if (!t) {
      t = new Trail();
      this.group.add(t.mesh);
    }
    return t;
  }

  /** 回收全部投射物与拖尾（换关 / 新开一局） */
  clear(): void {
    for (let i = 0; i < this.active.length; i++) {
      const p = this.active[i];
      if (p.active) this.kill(p);
      this.free.push(p);
    }
    this.active = [];
    this.live = 0;
    for (const t of this.dyingTrails) {
      t.hide();
      this.trailPool.push(t);
    }
    this.dyingTrails.length = 0;
  }
}
