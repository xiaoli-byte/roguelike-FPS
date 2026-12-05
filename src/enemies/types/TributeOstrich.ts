/**
 * 贡鸵（tribute_ostrich，第一章支线裂缝「追贡」的宝怪）：驮着四罐贡品、从驼队里跑丢的大鸵鸟。设计稿 docs/ch1-elites-bosses.md。
 * 用户定的方向（2026-12-05）：「这个怪物只有极小的攻击性，但是血量极其厚或者跑得快，玩家要想办法在限时的时间内击杀才会掉落丰厚奖励」。
 * 所以它不打人，只管跑——血厚、比人走得快，沿着房间里的环形跑道一圈一圈绕；限时由「追贡」挑战掐（world/desert/rooms/runtime.ts），
 * 到点它就钻进金色裂缝跑掉。
 *
 * 留给玩家「想办法」的口子：
 * - 堵路：站到它前面的跑道上，它急刹、掉头（刹车那 0.9 秒几乎不动，是输出窗口）；刚掉过头的几秒内再堵，它直接撞开人冲过去。
 * - 打疼：短时间内吃掉一成血，它吓得把头埋进沙里 2.4 秒（「我看不见你，你就看不见我」），翘起来的屁股是弱点；埋完拔腿猛冲一段。
 * - 爆头：平时弱点是头——脖子长、头小、一颠一颠，难打但值。
 * - 抄近路：跑道中间是矮台，站上去能一直打到它，也能跳下来截它。
 * - 贡罐：每掉两成血碎一只罐（共四只），金币当场洒在跑道上，没杀成也不白追；碎罐时它会踉跄半秒。
 *
 * 它的「极小的攻击性」只有两样，都是为了甩开人：
 * - 蹬沙：人紧跟在它身后 5 米内，它回头看一眼（0.3 秒），往后蹬一脚沙——伤害很低，把人推开。
 * - 冲撞：它跑的路上撞到人，把人拱到一边，伤害更低。
 *
 * 状态机：startle（出生后昂头叫一声）→ run ⇄ skid（急刹掉头）/ bury（埋头）；escapeTo() → flee（冲向裂缝）→ 消失
 */
import * as THREE from 'three';
import type { DamageResult, GameContext, SpawnOptions } from '../../core/types';
import { clamp01 } from '../../core/math';
import { StandardEnemy } from '../StandardEnemy';
import type { ScaledEnemyDef } from '../EnemyBase';
import type { NativeBody } from '../../assets/NativeRig';
import { attackDirector } from '../AttackTokens';
import { Geo, flat, joint, part } from '../Models';

export const TRIBUTE_OSTRICH_DEF: ScaledEnemyDef = {
  id: 'tribute_ostrich',
  name: '贡鸵',
  // 血厚：按第一章起手武器（每秒 130 上下）、五成命中算，50 秒的限时里刚好够杀；随关卡难度一起涨
  hp: 2400,
  speed: 9.4,
  radius: 0.85,
  height: 2.3,
  damage: 8,
  // 钱在罐子里（碎罐时洒）和「追贡」的奖励里，尸体上不再另掉
  coins: [0, 0],
  essence: 3,
  headY: 2.48,
  headRadius: 0.3,
  knockbackResist: 1,
  color: 0xe8c070,
  scale: 1.05,
  weakBone: 'head',
  role: 'melee',
  placement: 'flank',
  groundOnly: true,
};

/** 四只贡罐碎的顺序（后排先碎）与生命阈值；骨骼 jar_XX、发光壳 JarXX（creature_rigs/SK_Elite_Ostrich.json） */
const JARS = ['BL', 'BR', 'FL', 'FR'] as const;
export const TRIBUTE_JAR_AT: readonly number[] = [0.8, 0.6, 0.4, 0.2];
/** 每只罐洒多少金币 */
const JAR_COINS = 22;

const C = { feather: 0x5a3a26, cream: 0xf0dfb8, skin: 0xd98a78, red: 0xb03024, jar: 0x7a9a8c, gold: 0xffd060, goldHot: 0xfff2c0, sand: 0xd8b888 };

const TURN_RATE = 5.5;
const STARTLE_TIME = 1.1;
/** 跑道：离路点多近就换下一个 */
const WP_REACH = 2.8;
/** 速度档：人离得远（甩开了）放慢等人，贴得近加速；受惊后的猛冲；逃向裂缝 */
const FAR_RANGE = 24;
const FAR_MULT = 0.68;
const NEAR_RANGE = 8;
const NEAR_MULT = 1.22;
const SPRINT_MULT = 1.5;
const FLEE_MULT = 1.7;
const FLEE_MAX = 7;
/** 急刹掉头：前方多远有人算被堵、滑行多久、整段多久、冷却 */
const SKID_RANGE = 7.5;
const SKID_SLIDE = 0.5;
const SKID_TIME = 0.9;
const SKID_COOLDOWN = 5;
/** 埋头：2 秒左右吃掉这么多血（占满血的比例）就吓到、每秒忘掉多少、头扎下去要多久、埋多久、冷却、屁股弱点的半径 */
const PANIC_AT = 0.08;
const PANIC_DECAY = 0.018;
const BURY_DIVE = 0.32;
const BURY_TIME = 2.4;
const BURY_COOLDOWN = 8;
const RUMP_RADIUS = 0.5;
/** 蹬沙 */
const KICK_RANGE = 5.2;
const KICK_TELL = 0.3;
const KICK_TIME = 0.7;
const KICK_COOLDOWN = [4, 6] as const;
/** 步态：触地占比、步幅上限（模型单位，腿够得着的范围）、抬脚高度、步频上下限（每秒几个循环） */
const GAIT_DUTY = 0.36;
const GAIT_SWEEP = 0.9;
const GAIT_LIFT = 0.34;
const GAIT_FREQ = [1.3, 3.6] as const;

const AX = new THREE.Vector3(1, 0, 0);
const AY = new THREE.Vector3(0, 1, 0);
const AZ = new THREE.Vector3(0, 0, 1);
const _v = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Vector3();
const _t = new THREE.Vector3();
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const smooth = (t: number): number => { const x = clamp01(t); return x * x * (3 - 2 * x); };

export class TributeOstrich extends StandardEnemy {
  /** 首领血条按鸭子类型读这个（ui/hud/BossBar.ts 的 bossSource）：title 由「追贡」挑战每帧写成倒计时，刻度 = 四只罐的阈值 */
  readonly bdef: { name: string; title: string | null; barTicks: readonly number[] } = { name: '贡鸵', title: null, barTicks: TRIBUTE_JAR_AT };
  /** 钻进裂缝跑掉了（没杀成）；「追贡」挑战据此结算 */
  escaped = false;

  /** 碎了几只贡罐（「追贡」的血条副标题、结算用） */
  get jarsBroken(): number {
    return JARS.length - this.jarsLeft;
  }

  private readonly track: THREE.Vector3[] = [];
  private wp = 0;
  private dir: 1 | -1 = 1;
  private readonly exit = new THREE.Vector3();
  private jarsLeft = JARS.length;
  /** 每只罐碎了多久（秒；-1 = 还在）：碎的一瞬发光壳闪一下 */
  private readonly jarPop = [-1, -1, -1, -1];
  private panic = 0;
  private buryCd = 3;
  private skidCd = 2;
  private kickCd = 3;
  private shoveCd = 0;
  private sprint = 0;
  private stumble = 0;
  /** 蹬沙进行到第几秒（-1 = 没在蹬） */
  private kickT = -1;
  private kicked = false;
  private dug = false;
  private toldBury = false;
  private toldSkid = false;
  private toldJar = false;
  // 姿态参数（平滑后）
  private pRun = 0;
  private pBury = 0;
  private pSkid = 0;
  private pKick = 0;
  private pSquawk = 1;
  private look = 0;
  private gait = 0;
  private readonly legU = [0, 0.5];
  private headBone: THREE.Object3D | null = null;
  private rumpBone: THREE.Object3D | null = null;
  private restHeadRadius = 0;
  /** 埋头时头上那堆沙 */
  private digPuff = 0;
  // 白模
  private body!: THREE.Object3D;
  private neck!: THREE.Object3D;
  private readonly legs: THREE.Object3D[] = [];
  private readonly jarParts: THREE.Object3D[] = [];
  private headAnchorPart!: THREE.Object3D;
  private rumpAnchorPart!: THREE.Object3D;

  constructor(ctx: GameContext, opts: SpawnOptions) {
    super(ctx, TRIBUTE_OSTRICH_DEF, opts);
    this.state = 'startle';
    this.accel = 30;
  }

  /** 挨打不硬直：它的「受击」是踉跄（碎罐）和埋头，都自己管 */
  override get superArmor(): boolean {
    return true;
  }

  // ───────────── 跑道（「追贡」挑战给；没给就绕着出生点跑） ─────────────

  /** 环形跑道的路点（首尾相接，顺逆都能跑）。从离自己最近的一点起跑，方向取背离玩家的那一边 */
  setTrack(points: readonly THREE.Vector3[]): void {
    this.track.length = 0;
    for (const p of points) this.track.push(p.clone());
    this.pickStart();
  }

  /** 限时到：冲向裂缝，钻进去就没了。冲的这几秒里还打得死（绝杀照样算） */
  escapeTo(point: THREE.Vector3): void {
    if (!this.alive || this.state === 'flee') return;
    this.restoreHead();
    this.kickT = -1;
    this.exit.copy(point);
    this.accel = 34;
    this.setState('flee');
    this.ctx.audio.play('enemy_alert', { position: this.position, volume: 1, pitch: 1.5 });
  }

  private defaultTrack(): void {
    const n = 10, r = 9;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      this.track.push(new THREE.Vector3(this.position.x + Math.cos(a) * r - r, this.position.y, this.position.z + Math.sin(a) * r));
    }
    this.pickStart();
  }

  private pickStart(): void {
    const n = this.track.length;
    if (!n) return;
    let best = 0, bd = Infinity;
    for (let i = 0; i < n; i++) {
      const d = Math.hypot(this.track[i].x - this.position.x, this.track[i].z - this.position.z);
      if (d < bd) { bd = d; best = i; }
    }
    // 两个方向里挑下一个路点离玩家更远的
    const pl = this.ctx.player.position;
    const far = (i: number): number => Math.hypot(this.track[(i + n) % n].x - pl.x, this.track[(i + n) % n].z - pl.z);
    this.dir = far(best + 1) >= far(best - 1) ? 1 : -1;
    this.wp = (best + this.dir + n) % n;
  }

  // ───────────── 模型（白模兜底：美术没载到时的样子） ─────────────

  protected override buildModel(): THREE.Object3D {
    const root = new THREE.Group();
    const feather = flat(C.feather), cream = flat(C.cream), skin = flat(C.skin), red = flat(C.red), jar = flat(C.jar, { rough: 0.5 });
    const body = joint(root, 0, 1.3, 0);
    this.body = body;
    part(body, Geo.box(1.25, 0.95, 1.9), feather, 0, 0, 0);
    part(body, Geo.box(1.3, 0.14, 1.3), red, 0, 0.52, 0.05);
    part(body, Geo.box(0.9, 0.9, 0.5), cream, 0, 0.45, -1.1, -0.5);
    this.rumpAnchorPart = joint(body, 0, 0.3, -0.95);
    for (const [i, [x, z]] of ([[0.36, -0.3], [-0.36, -0.3], [0.36, 0.3], [-0.36, 0.3]] as const).entries()) {
      const j = joint(body, x, 0.6, z);
      part(j, Geo.ico(0.33, 1), jar, 0, 0.3, 0);
      this.glowPart(j, Geo.box(0.2, 0.08, 0.2), C.gold, C.goldHot, 0, 0.66, 0, Math.min(2, i));
      this.jarParts.push(j);
    }
    const neck = joint(body, 0, 0.3, 0.9);
    this.neck = neck;
    part(neck, Geo.box(0.22, 0.95, 0.22, 'bottom'), skin, 0, 0, 0);
    part(neck, Geo.box(0.44, 0.36, 0.6), feather, 0, 1.08, 0.12);
    part(neck, Geo.box(0.16, 0.1, 0.32), cream, 0, 1.02, 0.52);
    this.headAnchorPart = joint(neck, 0, 1.1, 0.12);
    this.setHeadAnchor(this.headAnchorPart, 0, 0, 0);
    for (const s of [1, -1]) {
      const leg = joint(root, s * 0.34, 1.0, 0.1);
      part(leg, Geo.box(0.2, 1.0, 0.2, 'top'), skin, 0, 0, 0);
      part(leg, Geo.box(0.3, 0.1, 0.55), skin, 0, -0.97, 0.16);
      this.legs.push(leg);
    }
    return root;
  }

  protected override afterInit(): void {
    const n = this.nativeBody;
    this.headBone = n?.pose.bone('head') ?? null;
    this.rumpBone = n?.pose.bone('tail_1') ?? null;
    this.restHeadRadius = this.headRadius;
    // 模型载到了：白模的罐子节点（上面挂着发光的罐盖）收起来——发光走模型自己的罐壳（glowShells）
    if (n) for (const j of this.jarParts) j.visible = false;
    this.restoreHead();
  }

  /** 弱点回到头上（埋头结束 / 被打断） */
  private restoreHead(): void {
    if (this.nativeBody && this.headBone) this.setHeadAnchor(this.headBone, 0, 0.16, 0);
    else this.setHeadAnchor(this.headAnchorPart, 0, 0, 0);
    if (this.restHeadRadius > 0) this.headRadius = this.restHeadRadius;
  }

  // ───────────── 行为 ─────────────

  protected override ai(dt: number): void {
    this.buryCd -= dt;
    this.skidCd -= dt;
    this.kickCd -= dt;
    this.shoveCd -= dt;
    this.sprint = Math.max(0, this.sprint - dt);
    this.stumble = Math.max(0, this.stumble - dt);
    this.panic = Math.max(0, this.panic - PANIC_DECAY * dt);
    if (!this.track.length) this.defaultTrack();
    if (this.kickT >= 0) {
      this.kickT += dt;
      if (!this.kicked && this.kickT >= KICK_TELL) { this.kicked = true; this.kickSand(); }
      if (this.kickT >= KICK_TIME) this.kickT = -1;
    }
    switch (this.state) {
      case 'startle':
        this.stopMoving();
        this.facePlayer(5, dt);
        if (this.stateTime >= STARTLE_TIME) { this.pickStart(); this.sprint = 1; this.setState('run'); }
        break;
      case 'run':
        this.run(dt);
        break;
      case 'skid': {
        this.stopMoving();
        const target = this.track[this.wp];
        if (this.stateTime < SKID_SLIDE) {
          // 两只脚犁着沙往前滑
          if (Math.random() < dt * 40) {
            this.localPoint((Math.random() - 0.5) * 0.8, 0.08, 0.5 + Math.random() * 0.5, _p);
            this.ctx.fx.burst(_p, C.sand, 3, 3.5, 0.5, 0.24 * this.sizeScale, 5);
          }
        } else if (target) this.faceTowards(target, 10, dt);
        if (this.stateTime >= SKID_TIME) { this.accel = 30; this.sprint = 0.6; this.setState('run'); }
        break;
      }
      case 'bury':
        this.stopMoving();
        if (!this.dug && this.stateTime >= BURY_DIVE) this.dig();
        // 头在沙里拱：扎下去的地方一阵一阵地冒沙
        if (this.dug && (this.digPuff -= dt) <= 0) {
          this.digPuff = 0.16 + Math.random() * 0.14;
          const at = this.headGround(_q);
          this.ctx.fx.burst(_p.set(at.x + (Math.random() - 0.5) * 0.5, at.y + 0.12, at.z + (Math.random() - 0.5) * 0.5), C.sand, 4, 2.6, 0.55, 0.26 * this.sizeScale, 6);
        }
        if (this.stateTime >= BURY_TIME) this.endBury();
        break;
      case 'flee': {
        const d = Math.hypot(this.exit.x - this.position.x, this.exit.z - this.position.z);
        if (d < 1.8 || this.stateTime > FLEE_MAX) { this.vanish(); break; }
        this.moveTo(this.exit, this.speed * FLEE_MULT, 0.3);
        this.faceMovement(9, dt);
        if (Math.random() < dt * 26) this.ctx.fx.burst(this.getBodyCenter(_p), C.gold, 1, 1.6, 0.5, 0.1, -1);
        break;
      }
      default:
        this.setState('run');
    }
  }

  private run(dt: number): void {
    const n = this.track.length, pl = this.ctx.player;
    if (!n) return;
    if (this.panic >= PANIC_AT && this.buryCd <= 0) { this.beginBury(); return; }
    let target = this.track[this.wp];
    for (let i = 0; i < n && Math.hypot(target.x - this.position.x, target.z - this.position.z) < WP_REACH; i++) {
      this.wp = (this.wp + this.dir + n) % n;
      target = this.track[this.wp];
    }
    const dxp = pl.position.x - this.position.x, dzp = pl.position.z - this.position.z, dp = Math.hypot(dxp, dzp) || 1e-3;
    const level = Math.abs(pl.position.y - this.position.y) < 1.6;
    const tx = target.x - this.position.x, tz = target.z - this.position.z, tl = Math.hypot(tx, tz) || 1e-3;
    const ahead = (dxp * tx + dzp * tz) / (dp * tl);
    const fwd = (dxp * Math.sin(this.facing) + dzp * Math.cos(this.facing)) / dp;
    if (pl.alive && level && this.sees) {
      // 前面的跑道上站着人：急刹掉头（冷却里就硬冲过去）
      if (ahead > 0.72 && dp < SKID_RANGE && dp > 2.4 && this.skidCd <= 0) { this.beginSkid(); return; }
      // 人紧跟在屁股后面：回头看一眼，蹬沙
      if (fwd < -0.6 && dp < KICK_RANGE && this.kickCd <= 0 && this.kickT < 0) {
        this.kickT = 0;
        this.kicked = false;
        this.kickCd = this.ctx.rng.range(KICK_COOLDOWN[0], KICK_COOLDOWN[1]);
        this.ctx.audio.play('enemy_alert', { position: this.position, volume: 0.8, pitch: 1.7 });
      }
    }
    // 跑的路上撞到人：拱到一边
    if (pl.alive && level && fwd > 0.3 && dp < this.radius + 1.0 && this.shoveCd <= 0) {
      this.shoveCd = 1.2;
      const side = dxp * Math.cos(this.facing) - dzp * Math.sin(this.facing) >= 0 ? 1 : -1;
      this.ctx.combat.damagePlayer(this.def.damage * this.damageMult * 0.6, 'none', this, this.position);
      pl.applyImpulse(_v.set(Math.cos(this.facing) * side * 7 + Math.sin(this.facing) * 3, 3.5, -Math.sin(this.facing) * side * 7 + Math.cos(this.facing) * 3));
      this.ctx.audio.play('enemy_melee', { position: this.position, volume: 0.8, pitch: 1.2 });
      this.ctx.fx.burst(this.getBodyCenter(_p), C.cream, 8, 4, 0.6, 0.12, 6);
    }
    let sp = this.speed;
    if (this.sprint > 0) sp *= SPRINT_MULT;
    else if (dp > FAR_RANGE) sp *= FAR_MULT;
    else if (dp < NEAR_RANGE) sp *= NEAR_MULT;
    if (this.stumble > 0) sp *= 0.45;
    this.moveTo(target, sp, 0.4);
    this.faceMovement(TURN_RATE, dt);
  }

  private beginSkid(): void {
    const n = this.track.length;
    this.setState('skid');
    this.skidCd = SKID_COOLDOWN;
    this.kickT = -1;
    // 刹车：加速度调小，身子带着惯性往前滑半秒
    this.accel = 15;
    this.dir = this.dir > 0 ? -1 : 1;
    this.wp = (this.wp + this.dir + n) % n;
    this.ctx.audio.play('dash', { position: this.position, volume: 0.9, pitch: 0.6 });
    this.ctx.audio.play('enemy_alert', { position: this.position, volume: 0.9, pitch: 1.9 });
    if (!this.toldSkid) {
      this.toldSkid = true;
      this.ctx.ui.toast('堵在它前面它就急刹掉头——趁它打滑多打几枪', '#ffd27a');
    }
  }

  private beginBury(): void {
    this.setState('bury');
    this.panic = 0;
    this.buryCd = BURY_COOLDOWN;
    this.kickT = -1;
    this.dug = false;
    this.ctx.audio.play('enemy_alert', { position: this.position, volume: 1, pitch: 2.1 });
    // 头进了沙：弱点挪到翘起来的屁股上（更大，好打）
    if (this.nativeBody && this.rumpBone) this.setHeadAnchor(this.rumpBone, 0, 0.1, 0);
    else this.setHeadAnchor(this.rumpAnchorPart, 0, 0, 0);
    this.headRadius = RUMP_RADIUS * this.sizeScale;
    if (!this.toldBury) {
      this.toldBury = true;
      this.ctx.ui.toast('贡鸵吓得把头埋进了沙里——打它翘起来的屁股', '#ffd27a');
    }
  }

  /** 头扎进沙的那一下：扬起一圈沙 */
  private dig(): void {
    this.dug = true;
    const at = this.headGround(_q);
    this.digPuff = 0.2;
    this.ctx.fx.burst(_p.copy(at).setY(at.y + 0.2), C.sand, 22, 5, 0.8, 0.28 * this.sizeScale, 7);
    this.ctx.fx.ring(_p.copy(at).setY(at.y + 0.06), 1.8 * this.sizeScale, C.sand, 0.4);
    this.ctx.audio.play('land', { position: at, volume: 0.9, pitch: 0.7 });
  }

  private endBury(): void {
    this.restoreHead();
    this.dug = false;
    this.sprint = 1.6;
    this.setState('run');
    const at = this.headGround(_q);
    this.ctx.fx.burst(_p.copy(at).setY(at.y + 0.3), C.sand, 16, 6, 0.7, 0.24 * this.sizeScale, 9);
    this.ctx.audio.play('enemy_alert', { position: this.position, volume: 0.9, pitch: 1.6 });
  }

  /** 头埋下去的地方（身前约 1.7 米的地面） */
  private headGround(out: THREE.Vector3): THREE.Vector3 {
    this.localPoint(0, 0, 1.72, out);
    const g = this.ctx.world.groundHeight(out.x, out.z, this.position.y + 1.5);
    out.y = Number.isFinite(g) && Math.abs(g - this.position.y) < 1.2 ? g : this.position.y;
    return out;
  }

  /** 往后蹬一脚沙：身后一个扇面，伤害很低，把人推开 */
  private kickSand(): void {
    const ctx = this.ctx, pl = ctx.player, k = this.sizeScale;
    const bx = -Math.sin(this.facing), bz = -Math.cos(this.facing);
    for (let i = 0; i < 5; i++) {
      this.localPoint((Math.random() - 0.5) * (0.6 + i * 0.5), 0.25 + i * 0.12, -1.1 - i * 0.95, _p);
      ctx.fx.burst(_p, C.sand, 7, 4 + i * 1.2, 0.7, 0.3 * k, 5);
    }
    ctx.audio.play('enemy_melee', { position: this.position, volume: 0.9, pitch: 0.7 });
    const dx = pl.position.x - this.position.x, dz = pl.position.z - this.position.z, d = Math.hypot(dx, dz) || 1e-3;
    if (!pl.alive || d > KICK_RANGE + 0.8 || (dx * bx + dz * bz) / d < 0.5 || Math.abs(pl.position.y - this.position.y) > 2) return;
    ctx.combat.damagePlayer(this.def.damage * this.damageMult, 'none', this, this.position);
    pl.applyImpulse(_v.set(bx * 8, 3.5, bz * 8));
  }

  private vanish(): void {
    const ctx = this.ctx, c = this.getBodyCenter(_p);
    this.escaped = true;
    ctx.fx.burst(c, C.gold, 40, 8, 0.9, 0.16, -1);
    ctx.fx.burst(c, C.cream, 16, 5, 1.0, 0.14, 4);
    ctx.fx.ring(_q.copy(this.position).setY(this.position.y + 0.1), 4, C.gold, 0.5);
    ctx.audio.play('portal', { position: this.position, volume: 0.9, pitch: 1.3 });
    // 不是被杀：不走击杀结算（不发 enemy:killed），敌人管理器下一帧把它收掉
    this.alive = false;
    this.removed = true;
  }

  // ───────────── 贡罐 ─────────────

  private jarWorld(i: number, out: THREE.Vector3): THREE.Vector3 {
    const b = this.nativeBody?.pose.bone(`jar_${JARS[i]}`) ?? this.jarParts[i];
    if (b) {
      b.getWorldPosition(out);
      out.y += 0.3 * this.sizeScale;
      return out;
    }
    return this.localPoint(0, 2.2, 0, out);
  }

  private breakJar(coins: boolean): void {
    const ctx = this.ctx, i = JARS.length - this.jarsLeft, k = this.sizeScale;
    if (i >= JARS.length) return;
    this.jarsLeft--;
    this.jarPop[i] = 0;
    const at = this.jarWorld(i, new THREE.Vector3());
    ctx.fx.burst(at, C.jar, 16, 6, 0.8, 0.13 * k, 18);
    ctx.fx.burst(at, C.gold, 24, 7, 0.9, 0.1 * k, 12);
    ctx.fx.burst(at, C.goldHot, 8, 3, 0.5, 0.2 * k, -1);
    ctx.audio.play('shield_break', { position: at, volume: 0.9, pitch: 1.35 });
    ctx.audio.play('pickup_coin', { position: at, volume: 0.9, pitch: 0.8 });
    if (this.jarParts[i]) this.jarParts[i].visible = false;
    if (!coins) return;
    ctx.loot.dropCoins(_q.set(at.x, this.position.y + 0.4, at.z), Math.round(JAR_COINS * (0.8 + 0.2 * this.level)));
    this.stumble = 0.7;
    this.hurtKick = 1.1;
    if (!this.toldJar) {
      this.toldJar = true;
      ctx.ui.toast('贡罐碎了一只——金币洒在跑道上', '#ffd27a');
    }
  }

  protected override onHurt(r: DamageResult): void {
    super.onHurt(r);
    if (!this.alive || r.killed) return;
    this.panic += r.dealt / Math.max(1, this.maxHp);
    const frac = this.hp / Math.max(1, this.maxHp);
    while (this.jarsLeft > 0 && frac <= TRIBUTE_JAR_AT[JARS.length - this.jarsLeft]) this.breakJar(true);
  }

  protected override cancelAttack(): void {
    this.kickT = -1;
    if (this.state === 'bury') { this.restoreHead(); this.dug = false; }
    if (this.state === 'skid') this.accel = 30;
    if (this.state !== 'flee' && this.state !== 'run') this.setState('run');
  }

  protected override onDeath(r: DamageResult): void {
    super.onDeath(r);
    this.restoreHead();
    if (attackDirector.purging) return;
    // 剩下的罐子一起摔碎（一枪打穿好几个阈值的时候），钱照洒
    while (this.jarsLeft > 0) this.breakJar(true);
    const ctx = this.ctx, k = this.sizeScale, c = this.getBodyCenter(new THREE.Vector3());
    for (const col of [C.feather, C.cream, C.cream]) ctx.fx.burst(c, col, 20, 6, 1.4, 0.16 * k, 3);
    ctx.fx.burst(c, C.gold, 30, 8, 1.0, 0.12 * k, 8);
    ctx.fx.ring(_q.copy(this.position).setY(this.position.y + 0.1), 5 * k, C.gold, 0.6);
    ctx.audio.play('chest_open', { position: c, volume: 0.9, pitch: 1.2 });
  }

  protected override onDispose(): void {
    super.onDispose();
  }

  // ───────────── 姿态 ─────────────

  protected override pose(dt: number): void {
    const st = this.state;
    const sp = Math.hypot(this.velocity.x, this.velocity.z);
    const k = (rate: number): number => 1 - Math.exp(-rate * dt);
    this.pRun = mix(this.pRun, clamp01(sp / 5), k(8));
    this.pBury = mix(this.pBury, st === 'bury' ? 1 : 0, k(st === 'bury' ? 10 : 7));
    this.pSkid = mix(this.pSkid, st === 'skid' && this.stateTime < SKID_SLIDE ? 1 : 0, k(12));
    this.pSquawk = mix(this.pSquawk, st === 'startle' ? 1 : 0, k(9));
    this.pKick = mix(this.pKick, this.kickT >= KICK_TELL - 0.06 && this.kickT < KICK_TELL + 0.2 ? 1 : 0, k(28));
    // 回头看：人在身后十几米内时隔一会儿回头瞄一眼；要蹬沙之前盯着看
    let look = 0;
    if (st === 'run' && this.ctx.player.alive) {
      const pl = this.ctx.player.position;
      const dx = pl.x - this.position.x, dz = pl.z - this.position.z, d = Math.hypot(dx, dz) || 1e-3;
      const fwd = (dx * Math.sin(this.facing) + dz * Math.cos(this.facing)) / d;
      const left = dx * Math.cos(this.facing) - dz * Math.sin(this.facing) >= 0 ? 1 : -1;
      if (this.kickT >= 0 && this.kickT < KICK_TELL + 0.15) look = left;
      else if (fwd < 0.1 && d < 18 && Math.sin(this.age * 2.3) > 0.25) look = left * 0.85;
    }
    this.look = mix(this.look, look, k(8));
    for (let i = 0; i < this.jarPop.length; i++) if (this.jarPop[i] >= 0) this.jarPop[i] += dt;
    // 下一只要碎的罐：离阈值越近越亮（白模用发光通道，美术用发光壳）
    const next = JARS.length - this.jarsLeft;
    const frac = this.hp / Math.max(1, this.maxHp);
    for (let i = 0; i < 3; i++) this.glowTarget[i] = 0.15;
    if (next < JARS.length) this.glowTarget[Math.min(2, next)] = this.jarHeat(next, frac);
    if (this.nativeBody) this.poseNative(this.nativeBody, dt, sp, frac);
    else this.poseBlockout();
  }

  /** 第 i 只罐的亮度：还没轮到 0.15，轮到了随血量逼近它的阈值升到 1，并带一点心跳 */
  private jarHeat(i: number, frac: number): number {
    const near = clamp01(1 - (frac - TRIBUTE_JAR_AT[i]) / 0.2);
    return 0.2 + 0.8 * near * (0.8 + 0.2 * Math.sin(this.age * (5 + 9 * near)));
  }

  private poseBlockout(): void {
    const bury = smooth(this.pBury), ph = this.walkPhase;
    this.body.position.y = 1.3 - 0.14 * this.pRun - 0.25 * bury + Math.abs(Math.sin(ph)) * 0.06 * this.pRun;
    this.body.rotation.x = 0.2 * this.pRun * (1 - bury) + 0.95 * bury - 0.3 * this.pSkid - this.hurtKick * 0.1;
    this.neck.rotation.x = 0.25 * this.pRun * (1 - bury) + 0.9 * bury - 0.2 * this.pSquawk;
    this.neck.rotation.y = this.look * 1.4 * (1 - bury);
    for (const [i, leg] of this.legs.entries()) {
      leg.rotation.x = Math.sin(ph + i * Math.PI) * 0.8 * this.pRun * (1 - bury) - (i === 1 ? this.pKick * 1.1 : 0) + 0.4 * this.pSkid;
    }
  }

  /**
   * 美术骨骼动画（creature_rigs/SK_Elite_Ostrich.json）。模型空间：X = 生物左侧，Y = 上，Z = 前；绕 +X 正转 = 前倾，
   * 垂着的腿 / 流苏绕 +X 负转 = 往前摆。左翅抬起 = 绕 +Z 正转。
   * - 奔跑：髋压低一点、上身前倾，两条腿两骨 IK 交替蹬地（触地占 36%，有腾空段，步频跟着速度走，脚不打滑）；
   *   脖子前探、头反向找平、随步子点头；小翅膀张开找平衡；尾羽、流苏、罐子跟着颠。
   * - 回头：脖子三节加头一起拧过去（最多约 1.9 弧度）。
   * - 急刹：身子后仰下坐，两脚前伸犁地，翅膀全张。
   * - 埋头：整个身子绕髋前栽 1 弧度，脖子三节往下够，头进沙；翅膀半张、尾羽翘起。
   * - 蹬沙：右腿向后上方蹬出去。
   * - 昂头叫（出生）：脖子拔直后仰、翅膀全张、冠羽竖起、头抖。
   * 幅度都压在 ROM 审查过的范围里（art/pipeline/registry.toml 的 [assets.SK_Elite_Ostrich.rom]）。
   */
  private poseNative(n: NativeBody, dt: number, sp: number, frac: number): void {
    const P = n.pose, s = this.sizeScale;
    P.reset();
    const bury = smooth(this.pBury), up = 1 - bury, run = this.pRun * up, skid = this.pSkid, sq = this.pSquawk, kick = this.pKick;
    const freq = sp > 0.4 ? THREE.MathUtils.clamp((sp * GAIT_DUTY) / (GAIT_SWEEP * s), GAIT_FREQ[0], GAIT_FREQ[1]) : 0;
    this.gait = (this.gait + freq * dt) % 1;
    const ph = this.gait * Math.PI * 2;
    const sweep = freq > 0 ? Math.min(GAIT_SWEEP, (sp * GAIT_DUTY) / (freq * s)) : 0;
    const idle = Math.sin(this.age * 1.7);
    // 髋：压低、前倾、随步子颠和拧
    const crouch = 0.14 * run + 0.44 * bury + 0.2 * skid;
    const bounce = 0.05 * run * Math.sin(ph * 2 + 0.6);
    P.translate('hips', 0, bounce - crouch, -0.08 * skid);
    P.rotate('hips', AX, 0.2 * run + 1.0 * bury - 0.34 * skid - 0.1 * sq + 0.12 * kick - this.hurtKick * 0.12 + 0.012 * idle);
    P.rotate('hips', AZ, Math.sin(ph) * 0.05 * run);
    P.rotate('hips', AY, -Math.sin(ph) * 0.06 * run);
    // 腿：脚踝的目标点在模型空间里
    for (const [i, sd] of (['L', 'R'] as const).entries()) {
      const rest = P.restPosition(`foot_${sd}`);
      if (!rest) continue;
      const u = (this.gait + (i ? 0.5 : 0)) % 1;
      if (run > 0.3 && this.legU[i] > GAIT_DUTY && u < GAIT_DUTY) this.footfall(sd);
      this.legU[i] = u;
      let dz = 0, dy = 0, hang = 0;
      if (u < GAIT_DUTY) dz = sweep * (0.5 - u / GAIT_DUTY);
      else {
        const t = (u - GAIT_DUTY) / (1 - GAIT_DUTY);
        dz = sweep * (-0.5 + t * t * (3 - 2 * t));
        dy = Math.sin(t * Math.PI) * GAIT_LIFT;
        hang = Math.sin(t * Math.PI);
      }
      let x = rest.x, y = rest.y + dy * run, z = rest.z + dz * run + 0.3 * skid;
      if (sd === 'R' && kick > 0.02) { y += 0.5 * kick; z -= 0.75 * kick; hang = Math.max(hang, kick); }
      x += (sd === 'L' ? 0.08 : -0.08) * skid;
      _t.set(x, y, z);
      // 腾空的脚跟着小腿垂下去一些，脚趾勾起来
      P.twoBoneIK(`thigh_${sd}`, `shin_${sd}`, `foot_${sd}`, _t, 1 - 0.55 * hang * Math.max(run, kick));
      P.rotate(`toe_${sd}`, AX, 0.5 * hang * Math.max(run, kick));
    }
    // 脖子和头
    const bob = Math.sin(ph * 2 + 1.3) * 0.05 * run;
    const yaw = this.look * up;
    P.rotate('neck_1', AX, 0.24 * run + 0.3 * bury - 0.14 * sq + 0.16 * skid + bob);
    P.rotate('neck_2', AX, 0.08 * run + 0.4 * bury - 0.1 * sq - 0.5 * bob);
    P.rotate('neck_3', AX, 0.35 * bury + 0.06 * sq);
    P.rotate('head', AX, -0.3 * run + 0.6 * bury - 0.3 * sq - 0.2 * skid - 0.5 * bob);
    P.rotate('neck_1', AY, 0.12 * yaw);
    P.rotate('neck_2', AY, 0.5 * yaw);
    P.rotate('neck_3', AY, 0.6 * yaw);
    P.rotate('head', AY, 0.65 * yaw);
    P.rotate('head', AZ, Math.sin(this.age * 31) * 0.06 * sq);
    P.rotate('crest', AX, -0.25 * run - 0.45 * sq + 0.2 * skid + 0.05 * idle);
    // 翅膀：张开找平衡，随步子扇
    const raise = Math.min(0.9, 0.3 * run + 0.75 * sq + 0.6 * skid + 0.5 * bury + 0.3 * kick + (0.12 * run + 0.08 * bury) * Math.sin(ph * 2 + this.age * 9 * bury) + 0.14 * sq * Math.sin(this.age * 24));
    P.rotate('wing_L', AZ, raise);
    P.rotate('wing_R', AZ, -raise);
    // 尾羽：跑起来翘一点、左右甩；埋头时竖着抖
    P.rotate('tail_1', AX, 0.1 * run + 0.2 * bury + 0.2 * kick + 0.15 * skid - 0.06 * run * Math.sin(ph * 2));
    P.rotate('tail_1', AY, Math.sin(ph) * 0.12 * run + Math.sin(this.age * 17) * 0.05 * bury);
    P.rotate('tail_2', AX, 0.08 * run + 0.12 * bury - 0.05 * run * Math.sin(ph * 2 + 0.7));
    // 流苏：往后飘、跟着颠
    const sway = 0.1 * run + 0.05 * run * Math.sin(ph * 2 + 0.9) - 0.12 * skid;
    P.rotate('tassel_M', AX, sway);
    P.rotate('tassel_L', AX, sway);
    P.rotate('tassel_R', AX, sway);
    P.rotate('tassel_L', AZ, 0.06 * run * Math.sin(ph));
    P.rotate('tassel_R', AZ, 0.06 * run * Math.sin(ph));
    // 贡罐：碎了的缩没，剩下的跟着步子晃；发光壳——轮到的那只随血量变亮，碎的一瞬闪一下
    const next = JARS.length - this.jarsLeft;
    for (const [i, name] of JARS.entries()) {
      const bone = `jar_${name}`, shell = n.glowShells?.[`Jar${name}`];
      const pop = this.jarPop[i];
      if (pop >= 0) {
        P.scale(bone, 0.001);
        if (shell) shell.opacity = 0;
        continue;
      }
      P.rotate(bone, AZ, Math.sin(ph * 2 + i * 1.7) * 0.035 * run);
      P.rotate(bone, AX, Math.sin(ph * 2 + i * 0.9) * 0.03 * run);
      if (shell) shell.opacity = i === next ? this.jarHeat(i, frac) * 0.9 : 0.1;
    }
  }

  private footfall(side: 'L' | 'R'): void {
    const b = this.nativeBody?.pose.bone(`foot_${side}`);
    if (!b) return;
    b.getWorldPosition(_p);
    _p.y = this.position.y + 0.05;
    this.ctx.fx.burst(_p, C.sand, 3, 2.2, 0.45, 0.2 * this.sizeScale, 5);
    if (this.distToPlayerXZ() < 26) this.ctx.audio.play('footstep', { position: _p, volume: 0.55, pitch: 1.5 });
  }
}
