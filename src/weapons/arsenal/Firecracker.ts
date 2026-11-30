/**
 * 爆竹钉铳的黏附引线（网页原创；参数在 WeaponDef.cracker）。
 *
 * 设计：爆竹钉命中敌人后钉在身上（跟着敌人走、跟着敌人转），引线 cracker.fuse 秒后炸开（半径 cracker.radius 的小爆炸，走 ctx.combat.explode，
 * 保留 source 'weapon' 与 weaponUid）；同一名敌人身上叠到 cracker.stack 枚立刻连环引爆、每枚伤害 × stackMult，相邻两枚错开 stagger 秒；
 * 钉在墙 / 地上的也到时炸；敌人先死则钉子就地炸。场上最多挂 cracker.cap 枚，超了让最旧的提前炸。
 *
 * 为什么不直接给弹体设爆炸半径：explosionRadius > 0 的弹体一碰就炸（Projectiles.onEnemyContact），没有「钉住等引线」这一段。
 * 所以弹体是普通直击弹（直击伤害 = 根字段 damage，照常结算），碰到敌人 / 墙时经 ProjectileSpec.onStick 回调把钉子交给本模块
 * （Projectiles 已经接好：回调之后弹体销毁），本模块自己管一个黏附队列（对象池，槽只增不减、按 live 复用）。
 *
 * 细则：
 *   · 结算只在 {@link Firecracker.update}：钉住的回调（{@link Firecracker.stick}）还在弹体的碰撞循环和直击伤害的结算里面，只入队、不碰 combat；
 *     每枚先把槽还掉、请求定好，再 combat.explode——伤害事件里同步发生什么（换关、又开一枪、敌人倒下）都不会让这一枚炸两次；
 *     一帧最多炸 MaxPopsPerFrame 枚，多的顺延到下一帧；
 *   · 爆炸请求是衍生伤害：procDepth 1（不再触发命中类词条效果、不吸血）+ tags ['fuse']——爆炸是这把枪的大半伤害、溅射击杀全靠它，
 *     所以击杀类效果凭这个标签照认（AffixEffects：击杀回填、涅槃；殉爆本来就认深度 1）；元素 / 元素几率 / 暴击倍率 / 「必暴」抄钉上的那一发，
 *     伤害 = cracker.damage × 本武器伤害倍率 × 这一发的倍率（传说「终焉」）×（连环时）stackMult，半径 × 玩家爆炸范围加成；不伤玩家；
 *   · 叠层只数「还没排进连环」的：第 5 枚钉上的那一刻，这名敌人身上的 5 枚按钉上的先后排成一串（第一枚下一帧就炸），
 *     之后再钉上的从 1 重新数。连环途中敌人倒下：剩下的留在原地照原来的时间炸，连环倍率保留；
 *   · 敌人先倒下（没排进连环的）：就地炸，按槽的先后依次错开 stagger 秒（听着是一串响）；直击打死敌人的那一枚也算（下一帧就炸）；
 *   · 钉在敌人身上的爆心收进敌人的胶囊里（{@link blastCenter}）：挂着它的那一个一定吃满，不因为钉在头顶 / 弱点窗口外沿而打折；
 *   · 已经钉出去的不跟着手上的枪走：切枪、换弹、丢枪都照炸（weaponUid 还是那把）；无限弹药期间没有特别处理（不退弹）；
 *     暂停 / 弹窗时 update 不跑，引线不走；换关 {@link Firecracker.clear} 全部作废（不炸）；首领 / 精英没有特别处理。
 * 约束与写法见 ./shared.ts 文件头。特效入口（实现在 src/fx/guns/FirecrackerFx.ts）：出膛 crackerShot、钉住 crackerStick、
 * 挂着的那枚网格 crackerNail（每帧刷新，槽号当 id）、引线火星 crackerFuse、炸开 crackerPop；弹体造型在 src/combat/ProjectileVisuals.ts 的 'cracker'。
 * 炸开的特效与声音由这里自己出（combat.explode 带 noFx：通用爆炸的火球 / 三米焦痕 / 震屏一秒六次会糊屏）；特效系统是桩时退回通用爆炸。
 * 音效不新增 SfxId：出膛 = 定义里的 shot_smg（音高 ×0.82）+ 这里叠的一声 burn_tick（引线点着的「嘶」）；挂着的引线每 0.1 秒一声 burn_tick，
 * 越接近爆炸音高越高；炸开 = explosion 提高音高（脆响），连环爆一枚比一枚高。
 */
import * as THREE from 'three';
import type { DamageRequest, Element, GameContext, IEnemy } from '../../core/types';
import { ELEMENT_COLORS } from '../../core/types';
import { fxExtras, type IFxExtras } from '../../fx/extras';
import type { CrackerParams, WeaponDef } from '../WeaponDefs';
import type { ArsenalHost, ArsenalShot } from './shared';

export const FIRECRACKER = {
  /** 钉尾（引线根）到钉入点的距离（米）：引线火星从这儿冒。同 fx/guns/FirecrackerFx.ts 的 NAIL_TAIL，改一边要改另一边 */
  TailLen: 0.24,
  /** 爆心 / 炸开的特效在钉入点往钉尾方向这么远（米；纸筒的中段）。钉在墙上时钉尾至少有一半朝外，所以爆心离墙面 ≥ 0.08 米，不会被墙自己挡住 */
  CenterAlong: 0.17,
  /** 引线火星多久冒一次（秒）：刚钉上 FuseTick，快炸时 FuseTickMin（见 fuseTickGap） */
  FuseTick: 0.11,
  FuseTickMin: 0.035,
  /** 场上所有挂着的引线合起来多久响一声「嘶」（秒），音量，音高（刚钉上 → 快炸） */
  HissGap: 0.1,
  HissVolume: 0.34,
  HissPitchLow: 1.0,
  HissPitchHigh: 1.9,
  /** 出膛叠在枪声上的那一声「嘶」 */
  FireHissVolume: 0.3,
  FireHissPitch: 1.5,
  /** 炸开的脆响（explosion 提高音高）；连环爆的每一枚再 × ChainPitchStep，音量用 ChainVolume */
  PopVolume: 0.5,
  PopPitch: 1.7,
  ChainVolume: 0.62,
  ChainPitchStep: 1.06,
  /** 一帧最多炸几枚（多的顺延到下一帧） */
  MaxPopsPerFrame: 6,
  /** 引线爆炸请求的标签（同 weapons/AffixEffects.ts 的 FUSE_TAG，改一边要改另一边）：击杀类词条效果凭它对深度 1 的爆炸照认 */
  FuseTag: 'fuse',
  /** 爆炸的击退冲量（米 / 秒；连环爆 × ChainKnockback） */
  Knockback: 0.5,
  ChainKnockback: 1.6,
  /** 炸开的屏震：贴脸时的强度（零散 / 连环）、多远以外不震（米）、时长（秒） */
  Shake: 0.05,
  ShakeChain: 0.09,
  ShakeRange: 16,
  ShakeTime: 0.1,
  /** 定义里的 cap 再大也不超过这个数（槽的硬上限） */
  HardCap: 96,
  /** 无元素时爆竹的颜色（定义里没写 projectile.color 时的兜底） */
  Paper: 0xff5a3a,
} as const;

/** 这把枪的弹体会钉住再炸（有 cracker 参数、弹体本身不爆炸） */
export function firecrackerHandles(def: WeaponDef | null | undefined): boolean {
  return !!def && !!def.cracker && !!def.projectile && def.projectile.explosionRadius <= 0;
}

/** 一枚爆竹的爆炸基础伤害（不含玩家 damagePct）：damage × 本武器伤害倍率 ×（连环爆时）stackMult */
export function crackerBlast(cracker: CrackerParams, damageMult: number, chained: boolean): number {
  return cracker.damage * damageMult * (chained ? cracker.stackMult : 1);
}

/** 引线的急迫程度 0..1：left = 剩余秒数。刚钉上为 0，快炸时接近 1（特效按它越闪越快） */
export function fuseUrgency(left: number, fuse: number): number {
  if (!(fuse > 0)) return 1;
  return Math.min(1, Math.max(0, 1 - left / fuse));
}

/** 同一名敌人身上已有 n 枚时再钉上一枚，是否触发连环引爆 */
export function reachesStack(cracker: CrackerParams, already: number): boolean {
  return already + 1 >= Math.max(1, cracker.stack);
}

/** 引线火星的间隔（秒）：急迫程度 0 → FuseTick，1 → FuseTickMin */
export function fuseTickGap(urgency: number): number {
  const u = Math.min(1, Math.max(0, Number.isFinite(urgency) ? urgency : 1));
  return FIRECRACKER.FuseTick + (FIRECRACKER.FuseTickMin - FIRECRACKER.FuseTick) * u;
}

/** 连环里第 index 枚（0 起）离引爆还有多久（秒）：第一枚立刻，之后每枚错开 stagger */
export function chainFuse(cracker: CrackerParams, index: number): number {
  return Math.max(0, Math.floor(index)) * Math.max(0, cracker.stagger);
}

/** 场上最多挂几枚（定义里的 cap，钳在 1..HardCap） */
export function crackerCap(cracker: CrackerParams): number {
  const cap = Number.isFinite(cracker.cap) ? Math.floor(cracker.cap) : FIRECRACKER.HardCap;
  return Math.min(FIRECRACKER.HardCap, Math.max(1, cap));
}

/** 炸开那一声的音高倍率：零散的固定；连环里第 index 枚（0 起）一枚比一枚高，升到第 9 枚为止（音频那边的音高上限是 3） */
export function popPitch(chained: boolean, index: number): number {
  if (!chained) return FIRECRACKER.PopPitch;
  const steps = Math.min(8, Math.max(0, Number.isFinite(index) ? Math.floor(index) : 0));
  return FIRECRACKER.PopPitch * Math.pow(FIRECRACKER.ChainPitchStep, steps);
}

/** 炸开的屏震强度：dist = 爆点到玩家眼睛的距离（米）。贴脸最强，按距离平方衰减，ShakeRange 以外不震 */
export function popShake(dist: number, chained: boolean): number {
  if (!Number.isFinite(dist)) return 0;
  const k = Math.min(1, Math.max(0, 1 - Math.max(0, dist) / FIRECRACKER.ShakeRange));
  return (chained ? FIRECRACKER.ShakeChain : FIRECRACKER.Shake) * k * k;
}

/** 爆竹 / 火星的颜色：有元素用元素色，物理用定义里的弹体色 */
export function crackerColor(element: Element, base: number | undefined): number {
  return element === 'none' ? base ?? FIRECRACKER.Paper : ELEMENT_COLORS[element];
}

/** 四元数绕竖直轴的朝向角（弧度）：把 +Z 转过去以后在水平面里的方位。敌人转身时钉子跟着转用 */
export function yawOf(q: { x: number; y: number; z: number; w: number }): number {
  return Math.atan2(2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y));
}

/** 绕竖直轴把 v 转 angle 弧度，写进 out（可以是同一个对象）并返回 */
export function turnY<T extends { x: number; y: number; z: number }>(out: T, v: { x: number; y: number; z: number }, angle: number): T {
  const c = Math.cos(angle), s = Math.sin(angle);
  const x = v.x * c + v.z * s, z = -v.x * s + v.z * c;
  out.x = x;
  out.y = v.y;
  out.z = z;
  return out;
}

/**
 * 钉在敌人身上的那一枚的爆心：钉入点 nail 收进敌人的竖直胶囊（脚底 foot、半径 radius、身高 height）里——
 * 离胶囊轴线超过半径就拉回到表面上。Combat.explode 按「爆心到轴线的距离 − 半径」算衰减，这样挂着它的那一个一定吃满。写进 out 并返回
 */
export function blastCenter<T extends { x: number; y: number; z: number }>(
  out: T, nail: { x: number; y: number; z: number }, foot: { x: number; y: number; z: number }, radius: number, height: number,
): T {
  const r = Math.max(0, Number.isFinite(radius) ? radius : 0);
  const h = Math.max(0, Number.isFinite(height) ? height : 0);
  const lo = foot.y + Math.min(r, h * 0.5);
  const hi = Math.max(lo, foot.y + h - r);
  const ay = Math.min(hi, Math.max(lo, nail.y));
  const dx = nail.x - foot.x, dy = nail.y - ay, dz = nail.z - foot.z;
  const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
  const k = d > r && d > 1e-6 ? r / d : 1;
  out.x = foot.x + dx * k;
  out.y = ay + dy * k;
  out.z = foot.z + dz * k;
  return out;
}

/** 挂着的一枚爆竹钉（对象池的一个槽） */
interface Nail {
  live: boolean;
  /** 钉上的先后（越小越早） */
  seq: number;
  /** 钉在谁身上；null = 钉在墙 / 地上，或者敌人已经倒下、留在原地 */
  enemy: IEnemy | null;
  /** 钉在敌人身上时：钉入点相对敌人位置的偏移、钉尾朝向、当时敌人的朝向角（敌人转身时跟着转） */
  offset: THREE.Vector3;
  out0: THREE.Vector3;
  yaw0: number;
  /** 此刻的钉入点与钉尾朝向（单位向量；世界坐标） */
  pos: THREE.Vector3;
  out: THREE.Vector3;
  /** 离炸开还有多久、引线总长（秒）、离下一次冒火星还有多久 */
  left: number;
  fuse: number;
  tick: number;
  /** 排进连环了（伤害已乘 stackMult），在这一串里排第几（0 起） */
  chained: boolean;
  chainIndex: number;
  params: CrackerParams;
  /** 本武器伤害倍率 × 这一发的倍率（连环时重算 blast 用） */
  dmgMult: number;
  /** 爆炸的基础伤害、半径（米） */
  blast: number;
  radius: number;
  weaponUid: number;
  element: Element;
  elementChance: number;
  critMult: number;
  forceCrit: boolean;
  color: number;
}

const _aim = new THREE.Vector3();
const _muzzle = new THREE.Vector3();
const _tail = new THREE.Vector3();
const _vis = new THREE.Vector3();
const _center = new THREE.Vector3();

/** 敌人此刻的朝向角；拿不到根节点（测试里的假敌人）当 0 */
function enemyYaw(e: IEnemy): number {
  const q = (e.root as THREE.Object3D | undefined)?.quaternion;
  return q ? yawOf(q) : 0;
}

export class Firecracker {
  private readonly nails: Nail[] = [];
  private live = 0;
  private seq = 0;
  /** 世代号：clear() 时 +1，结算循环靠它发现自己已经被清掉 */
  private gen = 0;
  /** 正在结算（combat.explode 里面）：这期间重入的 update 直接返回 */
  private popping = false;
  private hiss = 0;
  /** 叠满时把同一名敌人身上的钉子排队用的临时数组 */
  private readonly group: Nail[] = [];
  /** 这一帧刚倒下的敌人各有几枚已经排了就地炸的次序 */
  private readonly fallen = new Map<IEnemy, number>();
  /** 累计：炸了几枚 / 触发了几次连环（调试 / 测试读） */
  popped = 0;
  chains = 0;

  constructor(
    private readonly ctx: GameContext,
    private readonly host: ArsenalHost,
  ) {}

  /** 场上挂着的钉数（调试 / 测试读） */
  get stuck(): number {
    return this.live;
  }

  /** 这名敌人身上挂着几枚（chained：只数排进连环的 / 只数没排进的；缺省都数） */
  countOn(enemy: IEnemy, chained?: boolean): number {
    let n = 0;
    for (const o of this.nails) if (o.live && o.enemy === enemy && (chained === undefined || o.chained === chained)) n++;
    return n;
  }

  /** 一发：照普通投射物射出（直击伤害照常结算），碰到敌人 / 墙时回调 stick；枪声上叠一声引线的「嘶」，枪口迸几颗火星 */
  emit(shot: ArsenalShot): void {
    const ctx = this.ctx;
    this.host.projectile(shot, {
      onStick: (point, enemy, dir, normal) => this.stick(shot, point, enemy, dir, normal),
    });
    ctx.audio.play('burn_tick', { volume: FIRECRACKER.FireHissVolume, pitch: FIRECRACKER.FireHissPitch * (0.94 + Math.random() * 0.12) });
    const ex = fxExtras(ctx);
    if (ex?.crackerShot) {
      ctx.player.getAimDirection(_aim);
      ex.crackerShot(this.host.muzzle(_muzzle), _aim, crackerColor(shot.element, shot.R.def.projectile?.color));
    }
  }

  /**
   * 钉住：enemy = null 表示钉在墙 / 地上（这时才有 normal）。point / dir / normal 都是副本。只入队，不结算（见文件头）。
   * 直击已经把敌人打死（enemy 不再 alive）：留在命中点，下一帧就炸。
   */
  private stick(shot: ArsenalShot, point: THREE.Vector3, enemy: IEnemy | null, dir: THREE.Vector3, normal: THREE.Vector3 | null): void {
    const def = shot.R.def;
    const params = def.cracker;
    if (!params) return;
    const n = this.take();
    const id = this.nails.indexOf(n);
    const host = enemy && enemy.alive ? enemy : null;
    n.seq = ++this.seq;
    n.enemy = host;
    // 钉尾朝着来的方向；钉在墙上时再往法线那边掰一半（贴着墙面擦过去的也立得起来，爆心离得开墙）
    n.out0.copy(dir).multiplyScalar(-1);
    if (!host && normal) n.out0.add(normal);
    if (n.out0.lengthSq() < 1e-8) n.out0.set(0, 1, 0);
    else n.out0.normalize();
    n.out.copy(n.out0);
    n.pos.copy(point);
    if (host) {
      n.offset.subVectors(point, host.position);
      n.yaw0 = enemyYaw(host);
    } else {
      n.offset.set(0, 0, 0);
      n.yaw0 = 0;
    }
    n.fuse = Math.max(0.05, params.fuse);
    n.left = enemy && !host ? 0 : n.fuse;
    n.tick = 0;
    n.chained = false;
    n.chainIndex = 0;
    n.params = params;
    n.dmgMult = shot.R.damageMult * shot.mult;
    n.blast = crackerBlast(params, n.dmgMult, false);
    n.radius = params.radius * shot.R.blastMult;
    n.weaponUid = shot.inst.uid;
    n.element = shot.element;
    n.elementChance = shot.R.elementChance;
    n.critMult = shot.R.critMult;
    n.forceCrit = shot.forceCrit;
    n.color = crackerColor(shot.element, def.projectile?.color);

    // 叠满：这名敌人身上还没排进连环的（含刚钉上的这一枚）按钉上的先后排成一串
    if (host) {
      const g = this.group;
      g.length = 0;
      for (const o of this.nails) if (o.live && o.enemy === host && !o.chained) g.push(o);
      if (reachesStack(params, g.length - 1)) {
        g.sort((a, b) => a.seq - b.seq);
        for (let i = 0; i < g.length; i++) {
          const o = g[i];
          o.chained = true;
          o.chainIndex = i;
          o.left = chainFuse(params, i);
          o.blast = crackerBlast(o.params, o.dmgMult, true);
        }
        this.chains++;
      }
      g.length = 0;
    }

    // 场上挂满了：让最旧的一枚（还在等引线的）提前炸
    if (this.live > crackerCap(params)) {
      let oldest: Nail | null = null;
      for (const o of this.nails) if (o.live && o.left > 0 && !o.chained && o !== n && (!oldest || o.seq < oldest.seq)) oldest = o;
      if (oldest) oldest.left = 0;
    }

    const ex = fxExtras(this.ctx);
    ex?.crackerStick?.(n.pos, n.out, n.color);
    ex?.crackerNail?.(n.pos, n.out, n.color, fuseUrgency(n.left, n.fuse), id);
  }

  /** 取一个空槽（标成 live 并计数）；没有就新建；到了硬上限就顶掉最旧的一枚（那一枚悄悄作废，正常情况到不了这儿） */
  private take(): Nail {
    let oldest: Nail | null = null;
    for (const o of this.nails) {
      if (!o.live) {
        o.live = true;
        this.live++;
        return o;
      }
      if (!oldest || o.seq < oldest.seq) oldest = o;
    }
    if (this.nails.length < FIRECRACKER.HardCap || !oldest) {
      const o: Nail = {
        live: true, seq: 0, enemy: null, offset: new THREE.Vector3(), out0: new THREE.Vector3(0, 1, 0), yaw0: 0,
        pos: new THREE.Vector3(), out: new THREE.Vector3(0, 1, 0), left: 0, fuse: 1, tick: 0, chained: false, chainIndex: 0,
        params: null as never, dmgMult: 1, blast: 0, radius: 0, weaponUid: 0, element: 'none', elementChance: 0, critMult: 2, forceCrit: false, color: 0,
      };
      this.nails.push(o);
      this.live++;
      return o;
    }
    return oldest;
  }

  /**
   * 每帧（WeaponSystem 的三个出口都会调；手上拿什么都照常推进）：跟着敌人走、引线倒计时、冒火星、到时引爆。dt ≤ 0（暂停）不走。
   */
  update(dt: number): void {
    if (!(dt > 0) || this.live <= 0 || this.popping) return;
    const ctx = this.ctx;
    const nails = this.nails;
    const ex = fxExtras(ctx);
    const fallen = this.fallen;
    let hissAt: Nail | null = null;
    let hissU = -1;
    this.hiss -= dt;
    for (let i = 0; i < nails.length; i++) {
      const n = nails[i];
      if (!n.live) continue;
      const e = n.enemy;
      if (e) {
        if (e.alive) {
          // 跟着敌人走、跟着敌人转
          const turn = enemyYaw(e) - n.yaw0;
          if (turn !== 0) {
            turnY(n.pos, n.offset, turn).add(e.position);
            turnY(n.out, n.out0, turn);
          } else {
            n.pos.addVectors(e.position, n.offset);
          }
        } else {
          // 敌人先倒下：就地炸。没排进连环的按槽的先后依次错开（一串响）；连环里的照原来的时间
          n.enemy = null;
          if (!n.chained) {
            const k = fallen.get(e) ?? 0;
            fallen.set(e, k + 1);
            n.left = Math.min(n.left, chainFuse(n.params, k));
          }
        }
      }
      n.left -= dt;
      const u = fuseUrgency(Math.max(0, n.left), n.fuse);
      ex?.crackerNail?.(n.pos, n.out, n.color, u, i);
      n.tick -= dt;
      if (n.tick <= 0 && n.left > 0) {
        n.tick = fuseTickGap(u) * (0.8 + 0.4 * Math.random());
        _tail.copy(n.pos).addScaledVector(n.out, FIRECRACKER.TailLen);
        ex?.crackerFuse?.(_tail, n.color, u);
        if (u > hissU) {
          hissU = u;
          hissAt = n;
        }
      }
    }
    if (fallen.size > 0) fallen.clear();
    // 引线的「嘶」：全场合起来每 HissGap 秒一声，跟最急的那一枚（音高随急迫程度升）
    if (hissAt && this.hiss <= 0) {
      this.hiss = FIRECRACKER.HissGap;
      ctx.audio.play('burn_tick', {
        position: hissAt.pos, volume: FIRECRACKER.HissVolume,
        pitch: FIRECRACKER.HissPitchLow + (FIRECRACKER.HissPitchHigh - FIRECRACKER.HissPitchLow) * Math.max(0, hissU),
      });
    }

    // 到时的引爆。按下标走：结算途中新钉上的只会占空槽 / 追加在末尾，不会打乱正在走的这一轮
    const gen = this.gen;
    this.popping = true;
    try {
      let pops = 0;
      for (let i = 0; i < nails.length && pops < FIRECRACKER.MaxPopsPerFrame; i++) {
        const n = nails[i];
        if (!n.live || n.left > 0) continue;
        pops++;
        this.pop(n, i, ex);
        // 伤害事件里换关了（clear）：这一轮到此为止
        if (gen !== this.gen) return;
      }
    } finally {
      this.popping = false;
    }
  }

  /** 炸一枚：先把槽还掉、请求定好，再出特效 / 声音，最后结算（之后不再用模块级临时向量） */
  private pop(n: Nail, id: number, ex: IFxExtras | null): void {
    const ctx = this.ctx;
    const chained = n.chained, index = n.chainIndex, radius = n.radius, color = n.color;
    const host = n.enemy;
    n.live = false;
    n.enemy = null;
    this.live = Math.max(0, this.live - 1);
    this.popped++;
    // 特效在纸筒中段（朝着玩家来的那一边，不埋在身体里）；爆心：钉在活着的敌人身上的收进它的胶囊，其余的就是纸筒中段
    _vis.copy(n.pos).addScaledVector(n.out, FIRECRACKER.CenterAlong);
    if (host && host.alive) blastCenter(_center, n.pos, host.position, host.radius, host.height);
    else _center.copy(_vis);
    const req: DamageRequest = {
      base: n.blast,
      element: n.element,
      source: 'weapon',
      elementChance: n.elementChance,
      critMult: n.critMult,
      weaponUid: n.weaponUid,
      knockback: FIRECRACKER.Knockback * (chained ? FIRECRACKER.ChainKnockback : 1),
      procDepth: 1,
      tags: [FIRECRACKER.FuseTag],
    };
    if (n.forceCrit) req.forceCrit = true;
    // 自己的炸开特效 + 脆响；特效系统是桩（没有 crackerPop）时让 combat.explode 出通用的爆炸
    const own = typeof ex?.crackerPop === 'function';
    if (own) {
      ex!.crackerPop!(_vis, color, radius, chained, id);
      ctx.audio.play('explosion', { position: _vis, volume: chained ? FIRECRACKER.ChainVolume : FIRECRACKER.PopVolume, pitch: popPitch(chained, index) });
      const k = popShake(_vis.distanceTo(ctx.player.eye), chained);
      if (k > 0.004) ctx.fx.shake(k, FIRECRACKER.ShakeTime);
    }
    ctx.combat.explode(_center, radius, req, { color, noFx: own });
  }

  /** 换关 / 回菜单：挂着的钉子全部作废（不炸）；钉在目标上的网格由特效那边自己收（没人刷新就藏起来） */
  clear(): void {
    for (const o of this.nails) {
      o.live = false;
      o.enemy = null;
    }
    this.live = 0;
    this.gen++;
    this.hiss = 0;
    this.group.length = 0;
    this.fallen.clear();
  }
}
