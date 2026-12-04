/**
 * 负岳（fuyue，第一章精英 · 雅丹石傀）：一座被旱魃的日火烧活了的雅丹。迟缓、沉默，不追着人跑——
 * 它用掷岩和裂地把场地改掉，逼人离开舒服的掩体。设计稿 docs/ch1-elites-bosses.md。
 * 天生精英（rank: 'elite'，不带随机词缀）：体型在定义上再放大 1.25 倍 ≈ 3.4 米。
 *
 * - 掷岩（8–42 米，主招）：弯腰从地里拔出一块岩（脚下飞石扬尘）→ 举过头顶，背上的沙心烧亮、胸口的缝透光（约 1.1 秒，
 *   这时弱点判定从背上的沙心挪到胸口，正面也打得出暴击）→ 抛出，落点一个预警圈；砸中重伤加击退，躲在半身掩体后面没用（岩是吊过来的）。
 * - 裂地（6–22 米、基本正对时）：双拳举过头再砸地，朝玩家起一道 15 米长的岩刺墙（直线预警 0.9 秒）。被刺到重伤加挑飞；
 *   岩刺留 9 秒——挡子弹、挡路，是新的掩体，也把场地切开。砸完双拳陷在地里 1 秒（输出窗口）。
 * - 震步（贴身 5.5 米内）：抬脚重踏，爆心重击，再推出一圈贴地扩散的冲击波（9 米，跳起能躲）。
 * - 暴怒（半血）：沙心常亮，掷岩改成三连抛（各自瞄人当时的位置），冷却缩短。
 * - 弱点：背上的六角沙心（平时）。转身慢（每秒 1.1 弧度），绕到背后打；或者等它举岩。
 *
 * 状态机：advance → hurlLift → hurlHold → hurlThrow → recover → advance
 *         advance → riftWindup → rift（= 双拳陷地）→ advance
 *         advance → stompWindup → stomp → advance
 */
import * as THREE from 'three';
import type { DamageResult, GameContext, SpawnOptions } from '../../core/types';
import { clamp01 } from '../../core/math';
import { StandardEnemy } from '../StandardEnemy';
import type { ScaledEnemyDef } from '../EnemyBase';
import type { NativeBody } from '../../assets/NativeRig';
import { attackDirector } from '../AttackTokens';
import { blastPlayer } from '../Hazards';
import { GroundDecal } from '../bosses/Visuals';
import { Geo, flat, joint, part } from '../Models';

export const FUYUE_DEF: ScaledEnemyDef = {
  id: 'fuyue',
  name: '负岳',
  // 天生精英：血、甲 × 2.6、体型 × 1.25、伤害 × 1.25 是基类按 rank 加的；这里写的是加之前的数
  hp: 900,
  armor: 220,
  speed: 1.7,
  radius: 0.85,
  height: 2.6,
  damage: 30,
  coins: [18, 26],
  essence: 6,
  headY: 2.0,
  headRadius: 0.34,
  knockbackResist: 1,
  color: 0xc0703a,
  scale: 1,
  rank: 'elite',
  affixExclusions: ['swift', 'shielded', 'volatile', 'frenzied'],
  weakBone: 'heart',
  role: 'heavy',
  placement: 'artillery',
  groundOnly: true,
};

const C = { rock: 0xa85c38, rockDark: 0x7a4028, band: 0xd8a868, dust: 0xcfa878, amber: 0xffb030, amberHot: 0xfff0b0, warn: 0xff9a3c };

const TURN_RATE = 1.1;
/** 掷岩：距离、三段时长、冷却、落点半径、伤害倍率、岩在空中的时间（按距离夹） */
const HURL_RANGE = [8, 42] as const;
const HURL_LIFT = 0.9;
const HURL_HOLD = 0.6;
const HURL_THROW = 0.34;
const HURL_RELEASE = 0.14;
const HURL_COOLDOWN = [4.2, 6] as const;
const HURL_RADIUS = 3.4;
const HURL_DAMAGE_MULT = 1.5;
const HURL_FLIGHT = [0.85, 1.5] as const;
const HURL_GRAVITY = 24;
/** 裂地：距离、蓄力、冷却、岩刺几根 / 间距、波面速度、伤害倍率、岩刺留多久、砸完陷地多久 */
const RIFT_RANGE = [6, 22] as const;
const RIFT_WINDUP = 0.9;
const RIFT_COOLDOWN = [9, 12] as const;
const RIFT_SPIKES = 10;
const RIFT_STEP = 1.5;
const RIFT_START = 2.6;
const RIFT_SPEED = 26;
const RIFT_HALF_WIDTH = 1.3;
const RIFT_DAMAGE_MULT = 1.2;
const RIFT_STAY = 9;
const RIFT_STUCK = 1.0;
/** 震步 */
const STOMP_RANGE = 5.5;
const STOMP_WINDUP = 0.75;
const STOMP_COOLDOWN = [5, 7] as const;
const STOMP_CORE = 2.8;
const WAVE_RADIUS = 9;
const WAVE_SPEED = 11;
const WAVE_DAMAGE_MULT = 0.6;
const WAVE_JUMP_CLEAR = 0.9;
const RAGE_AT = 0.5;
/** 步态：步频（步 / 秒）、触地占比、步幅上限、抬脚高度（模型单位） */
const GAIT_FREQ = 0.62;
const GAIT_DUTY = 0.62;
const GAIT_SWEEP = 0.7;
const GAIT_LIFT = 0.2;

const AX = new THREE.Vector3(1, 0, 0);
const AY = new THREE.Vector3(0, 1, 0);
const AZ = new THREE.Vector3(0, 0, 1);
const _v = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Vector3();
const _t = new THREE.Vector3();
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const smooth = (t: number): number => { const x = clamp01(t); return x * x * (3 - 2 * x); };

interface WorldBoxes {
  addBox?(minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number, tag?: string, noRaycast?: boolean): unknown;
  remove?(box: unknown): void;
}

let rockGeo: THREE.BufferGeometry | null = null;
/** 一块有棱角的岩（掷的岩、岩刺的碎块共用）：二十面体按噪声挤一挤 */
function rockGeometry(): THREE.BufferGeometry {
  if (rockGeo) return rockGeo;
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = 0.82 + 0.3 * Math.abs(Math.sin(x * 5.1 + y * 3.7) * Math.cos(z * 4.3 + x * 2.2));
    p.setXYZ(i, x * n, y * n * 0.86, z * n);
  }
  g.computeVertexNormals();
  rockGeo = g;
  return g;
}
let spikeGeo: THREE.BufferGeometry | null = null;
/** 岩刺：歪一点的五棱锥，底埋在地里 */
function spikeGeometry(): THREE.BufferGeometry {
  if (spikeGeo) return spikeGeo;
  const g = new THREE.ConeGeometry(0.78, 3, 5, 2);
  g.translate(0, 1.5, 0);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    p.setX(i, p.getX(i) * (1 + 0.16 * Math.sin(y * 3.1 + i)) + y * 0.08);
  }
  g.computeVertexNormals();
  spikeGeo = g;
  return g;
}
// 带一点自发光：逆光 / 背阴处普通材质的岩块会黑成一坨（场景里的岩是风格化材质，暗部有抬亮）
const rockMat = (c = C.rock): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: c, roughness: 0.95, metalness: 0, flatShading: true, emissive: c, emissiveIntensity: 0.28 });

export class Fuyue extends StandardEnemy {
  private hurlCd: number;
  private riftCd: number;
  private stompCd = 2;
  private enraged = false;
  private volley = 0;
  private released = false;
  private stompHit = false;
  /** 手里的岩（拔起 → 举着），抛出后换成飞行的那一块 */
  private readonly held: THREE.Mesh;
  private aim: GroundDecal | null = null;
  private lane: GroundDecal | null = null;
  private readonly riftDir = new THREE.Vector3();
  private readonly riftFrom = new THREE.Vector3();
  private windTime = 1;
  // 姿态参数（平滑后）
  private pGrab = 0;
  private pRaise = 0;
  private pThrow = 0;
  private pUp = 0;
  private pDown = 0;
  private pStomp = 0;
  private pHeat = 0.3;
  private gait = 0;
  private readonly legU = [0, 0.5];
  // 白模
  private body!: THREE.Object3D;
  private readonly arms: THREE.Object3D[] = [];
  private readonly legs: THREE.Object3D[] = [];
  private heartAnchor!: THREE.Object3D;
  private coreBone: THREE.Object3D | null = null;
  private heartBone: THREE.Object3D | null = null;
  /** 还立着的岩刺（死的时候 / 清场时一起收） */
  private readonly walls: { release(): void }[] = [];

  constructor(ctx: GameContext, opts: SpawnOptions) {
    super(ctx, FUYUE_DEF, opts);
    this.state = 'advance';
    this.hurlCd = ctx.rng.range(1.2, 2.2);
    this.riftCd = ctx.rng.range(5, 7);
    this.held = new THREE.Mesh(rockGeometry(), rockMat());
    this.held.castShadow = true;
    this.held.visible = false;
  }

  override get speed(): number {
    return super.speed * (this.enraged ? 1.2 : 1);
  }

  /** 双拳陷地、举岩时不吃硬直以外的打断：石头不后仰 */
  override get superArmor(): boolean {
    return true;
  }

  // ───────────── 模型（白模兜底：美术没载到时的样子） ─────────────

  protected override buildModel(): THREE.Object3D {
    const root = new THREE.Group();
    const rock = flat(C.rock, { rough: 0.95 }), dark = flat(C.rockDark, { rough: 0.95 }), band = flat(C.band, { rough: 0.95 });
    const body = joint(root, 0, 1.25, 0);
    this.body = body;
    part(body, Geo.box(1.1, 0.9, 0.8), rock, 0, 0.1, 0);
    part(body, Geo.box(1.25, 0.24, 0.9), band, 0, 0.3, 0.02);
    part(body, Geo.box(2.0, 0.5, 1.0), rock, 0, 0.72, 0);
    part(body, Geo.box(2.1, 0.16, 1.1), dark, 0, 1.04, 0);
    part(body, Geo.box(0.4, 0.4, 0.4), dark, 0, 1.02, 0.2);
    this.heartAnchor = joint(body, 0, 0.75, -0.52);
    this.glowPart(this.heartAnchor, Geo.box(0.36, 0.36, 0.06), C.amber, C.amberHot, 0, 0, 0);
    this.setHeadAnchor(this.heartAnchor, 0, 0, 0);
    for (const s of [1, -1]) {
      const arm = joint(body, s * 0.92, 0.62, 0);
      part(arm, Geo.box(0.42, 0.8, 0.46, 'top'), rock, 0, 0, 0);
      part(arm, Geo.box(0.52, 0.7, 0.54, 'top'), band, s * 0.06, -0.8, 0);
      this.arms.push(arm);
      const leg = joint(root, s * 0.36, 1.1, 0);
      part(leg, Geo.box(0.5, 1.1, 0.52, 'top'), rock, 0, 0, 0);
      part(leg, Geo.box(0.64, 0.2, 0.9), dark, 0, -1.0, 0.14);
      this.legs.push(leg);
    }
    return root;
  }

  protected override afterInit(): void {
    const n = this.nativeBody;
    this.heartBone = n?.pose.bone('heart') ?? null;
    this.coreBone = n?.pose.bone('core') ?? null;
    if (n && this.heartBone) {
      this.setHeadAnchor(this.heartBone, 0, 0, 0);
      this.heartAnchor.visible = false;
    }
    this.ctx.stageGroup.add(this.held);
  }

  // ───────────── 行为 ─────────────

  protected override ai(dt: number): void {
    const rate = this.attackRate * (this.enraged ? 1.4 : 1);
    this.hurlCd -= dt * rate;
    this.riftCd -= dt * rate;
    this.stompCd -= dt * rate;
    if (!this.enraged && this.hp / this.maxHp < RAGE_AT) this.enrage();
    switch (this.state) {
      case 'advance': {
        const d = this.distToPlayerXZ();
        this.facePlayer(TURN_RATE, dt);
        this.glowTarget[0] = (this.enraged ? 0.6 : 0.25) + 0.08 * Math.sin(this.age * 2.2);
        if (this.sees && !this.taunted) {
          if (d < STOMP_RANGE && this.stompCd <= 0 && this.requestAttack('heavy', 2)) { this.beginStomp(); break; }
          if (d >= RIFT_RANGE[0] && d <= RIFT_RANGE[1] && this.riftCd <= 0 && this.facingDot() > 0.8 && this.requestAttack('heavy', 2.6)) { this.beginRift(); break; }
          if (d >= HURL_RANGE[0] && d <= HURL_RANGE[1] && this.hurlCd <= 0 && this.requestAttack('heavy', 3.2)) { this.beginHurl(); break; }
        }
        // 不追着人跑：看得见、在十几米内就站定转身；太远或看不见才压上去
        if (!this.sees || d > 16) this.approachPlayer(this.speed, 9);
        else if (d < 4 && this.stompCd > 0.8) this.approachPlayer(this.speed * 0.6, 2.4);
        else this.stopMoving();
        break;
      }
      case 'hurlLift': {
        this.stopMoving();
        this.facePlayer(TURN_RATE * 0.8, dt);
        const t = this.stateTime / this.windTime;
        this.glowTarget[0] = 0.4 + 0.4 * t;
        // 前半段弯腰拔岩：脚前的地面飞石扬尘
        if (t < 0.5 && Math.random() < dt * 22) {
          this.localPoint((Math.random() - 0.5) * 1.2, 0.1, 1.1 + Math.random() * 0.5, _p);
          this.ctx.fx.burst(_p, Math.random() < 0.5 ? C.dust : C.rockDark, 2, 3.2, 0.5, 0.14 * this.sizeScale, 9);
        }
        if (this.stateTime >= this.windTime) {
          this.setState('hurlHold');
          this.aim = GroundDecal.acquire(this.ctx.stageGroup, C.warn);
          this.ctx.audio.play('telegraph', { position: this.position, volume: 0.9, pitch: 0.6 });
          if (this.coreBone) this.setHeadAnchor(this.coreBone, 0, 0, 0);
        }
        break;
      }
      case 'hurlHold': {
        this.stopMoving();
        this.facePlayer(TURN_RATE * 1.4, dt);
        const hold = this.windupFrac(HURL_HOLD, 0.6), t = clamp01(this.stateTime / hold);
        this.glowTarget[0] = 1;
        const pl = this.ctx.player.position;
        this.aim?.circle(pl.x, this.groundY(pl.x, pl.z, pl.y), pl.z, HURL_RADIUS);
        if (this.aim) { this.aim.fill = t * 0.5; this.aim.opacity = 0.35 + 0.3 * t; }
        if (this.stateTime >= hold) { this.released = false; this.setState('hurlThrow'); }
        break;
      }
      case 'hurlThrow': {
        this.stopMoving();
        if (!this.released && this.stateTime >= HURL_RELEASE) {
          this.released = true;
          this.throwRock();
        }
        if (this.stateTime >= HURL_THROW) {
          if (this.heartBone) this.setHeadAnchor(this.heartBone, 0, 0, 0);
          // 暴怒：三连抛——抛完一块马上再拔一块，蓄力减半
          if (this.volley > 0) { this.volley--; this.beginLift(0.5); break; }
          this.releaseAttack();
          this.hurlCd = this.ctx.rng.range(HURL_COOLDOWN[0], HURL_COOLDOWN[1]);
          this.setState('recover');
        }
        break;
      }
      case 'recover':
        this.stopMoving();
        this.facePlayer(TURN_RATE * 0.5, dt);
        if (this.stateTime >= 0.55) this.setState('advance');
        break;
      case 'riftWindup': {
        this.stopMoving();
        const t = clamp01(this.stateTime / this.windTime);
        this.glowTarget[0] = 0.5 + 0.5 * t;
        // 前六成还跟着人转，之后方向定死（给人往旁边闪的时间）
        if (t < 0.6) {
          this.facePlayer(TURN_RATE * 1.6, dt);
          this.aimRift();
        }
        if (this.lane) { this.lane.fill = t; this.lane.opacity = 0.35 + 0.5 * t; }
        if (this.stateTime >= this.windTime) this.rift();
        break;
      }
      case 'rift':
        this.stopMoving();
        this.glowTarget[0] = 0.15;
        if (this.stateTime >= RIFT_STUCK) {
          this.releaseAttack();
          this.riftCd = this.ctx.rng.range(RIFT_COOLDOWN[0], RIFT_COOLDOWN[1]);
          this.setState('advance');
        }
        break;
      case 'stompWindup': {
        this.stopMoving();
        this.facePlayer(TURN_RATE, dt);
        const t = clamp01(this.stateTime / this.windTime);
        this.glowTarget[0] = 0.4 + 0.5 * t;
        this.localPoint(-0.36, 0, 0.5, _p);
        this.aim?.circle(_p.x, this.position.y, _p.z, STOMP_CORE * this.sizeScale);
        if (this.aim) { this.aim.fill = t; this.aim.opacity = 0.35 + 0.5 * t; }
        if (this.stateTime >= this.windTime) this.stomp();
        break;
      }
      case 'stomp':
        this.stopMoving();
        if (this.stateTime >= 0.7) {
          this.releaseAttack();
          this.stompCd = this.ctx.rng.range(STOMP_COOLDOWN[0], STOMP_COOLDOWN[1]);
          this.setState('advance');
        }
        break;
      default:
        this.setState('advance');
    }
  }

  private groundY(x: number, z: number, top: number): number {
    const g = this.ctx.world.groundHeight(x, z, top + 1.5);
    return Number.isFinite(g) ? g : top;
  }

  private quake(strength: number, range: number, dur = 0.3): void {
    const k = clamp01(1 - this.distToPlayerXZ() / range);
    if (k > 0) this.ctx.fx.shake(strength * k, dur);
  }

  private hideWarnings(): void {
    this.aim?.release();
    this.aim = null;
    this.lane?.release();
    this.lane = null;
  }

  private enrage(): void {
    this.enraged = true;
    this.localPoint(0, 2.2, -0.5, _p);
    this.ctx.audio.play('boss_roar', { position: _p, volume: 0.8, pitch: 0.55 });
    this.ctx.fx.burst(_p, C.amber, 30, 6, 1.0, 0.12 * this.sizeScale, -2);
    this.ctx.fx.ring(_q.copy(this.position).setY(this.position.y + 0.1), 7, C.amber, 0.7);
    this.quake(0.5, 30, 0.5);
    this.ctx.ui.toast('负岳的沙心烧透了——它要连着抛了', '#ffb060');
  }

  // ── 掷岩 ──

  private beginHurl(): void {
    this.volley = this.enraged ? 2 : 0;
    this.beginLift(1);
  }

  private beginLift(scale: number): void {
    this.windTime = this.windupFrac(HURL_LIFT * scale, 0.5);
    this.setState('hurlLift');
    this.hideWarnings();
    this.held.visible = true;
    this.held.scale.setScalar(0.05);
    this.ctx.audio.play('enemy_charge', { position: this.position, volume: 0.8, pitch: 0.5 });
  }

  /** 手里的岩跟着两只手的中点走（拔出来的过程从地里长大） */
  private updateHeld(): void {
    if (!this.held.visible) return;
    const n = this.nativeBody, k = this.sizeScale;
    const l = n?.pose.bone('hand_L'), r = n?.pose.bone('hand_R');
    if (l && r) {
      l.getWorldPosition(_p);
      r.getWorldPosition(_q);
      _p.add(_q).multiplyScalar(0.5);
      // 两拳托着岩：岩心在拳心连线上方一点、身前一点
      _p.y += 0.3 * k;
      _p.x += Math.sin(this.facing) * 0.25 * k;
      _p.z += Math.cos(this.facing) * 0.25 * k;
    } else this.localPoint(0, mix(0.4, 3.2, this.pRaise), mix(1.1, 0.2, this.pRaise), _p);
    const grow = this.state === 'hurlLift' ? smooth(this.stateTime / (this.windTime * 0.5)) : 1;
    this.held.position.copy(_p);
    this.held.scale.setScalar(mix(0.12, 0.74 * k, grow));
    this.held.rotation.set(this.age * 0.6, this.facing, 0.3);
  }

  private throwRock(): void {
    const ctx = this.ctx, k = this.sizeScale;
    this.hideWarnings();
    this.held.visible = false;
    const from = this.held.position.clone();
    const pl = ctx.player.position, target = new THREE.Vector3(pl.x, 0, pl.z);
    // 带一点提前量：人在跑的话岩落在他前面一点
    const vel = (ctx.player as unknown as { velocity?: THREE.Vector3 }).velocity;
    const dist = Math.hypot(pl.x - from.x, pl.z - from.z);
    const T = THREE.MathUtils.clamp(dist / 15, HURL_FLIGHT[0], HURL_FLIGHT[1]);
    if (vel) target.addScaledVector(_v.set(vel.x, 0, vel.z), Math.min(0.45, T * 0.35));
    target.y = this.groundY(target.x, target.z, pl.y);
    const rock = new THREE.Mesh(rockGeometry(), this.held.material);
    rock.castShadow = true;
    rock.scale.setScalar(0.74 * k);
    rock.position.copy(from);
    ctx.stageGroup.add(rock);
    const v = new THREE.Vector3((target.x - from.x) / T, (target.y - from.y + 0.5 * HURL_GRAVITY * T * T) / T, (target.z - from.z) / T);
    const warn = GroundDecal.acquire(ctx.stageGroup, C.warn);
    warn.circle(target.x, target.y, target.z, HURL_RADIUS);
    const dmg = this.def.damage * this.damageMult * HURL_DAMAGE_MULT, source = this;
    let t = 0;
    ctx.audio.play('skill_throw', { position: from, volume: 1, pitch: 0.6 });
    ctx.tasks.add((dt) => {
      t += dt;
      v.y -= HURL_GRAVITY * dt;
      rock.position.addScaledVector(v, dt);
      rock.rotation.x += dt * 4;
      rock.rotation.z += dt * 2.6;
      warn.fill = clamp01(t / T);
      warn.opacity = 0.4 + 0.45 * clamp01(t / T);
      if (t < T && rock.position.y > target.y + 0.3) return false;
      warn.release();
      rock.removeFromParent();
      const at = new THREE.Vector3(target.x, target.y, target.z);
      ctx.audio.play('boss_slam', { position: at, volume: 1, pitch: 0.8 });
      ctx.audio.play('explosion', { position: at, volume: 0.5, pitch: 0.55 });
      ctx.fx.burst(at, C.dust, 34, 8, 1.0, 0.3, 9);
      ctx.fx.burst(at, C.rock, 16, 9, 0.9, 0.16, 20);
      ctx.fx.burst(at, C.band, 8, 7, 0.8, 0.12, 20);
      ctx.fx.ring(_q.copy(at).setY(at.y + 0.08), HURL_RADIUS * 1.25, C.dust, 0.5);
      if (source.alive) source.quake(0.7, 30, 0.35); else ctx.fx.shake(0.3, 0.3);
      blastPlayer(ctx, at.clone().setY(at.y + 0.6), HURL_RADIUS, dmg, 'none', source, 0.4, 0, 9);
      spawnRubble(ctx, at, 7, 0.34);
      return true;
    });
  }

  // ── 裂地 ──

  private beginRift(): void {
    this.windTime = this.windupFrac(RIFT_WINDUP, 0.55);
    this.setState('riftWindup');
    this.hideWarnings();
    this.lane = GroundDecal.acquire(this.ctx.stageGroup, C.warn);
    this.aimRift();
    this.ctx.audio.play('telegraph', { position: this.position, volume: 0.9, pitch: 0.45 });
  }

  private aimRift(): void {
    const sx = Math.sin(this.facing), sz = Math.cos(this.facing), k = this.sizeScale;
    this.riftDir.set(sx, 0, sz);
    this.riftFrom.set(this.position.x + sx * RIFT_START * k * 0.6, this.position.y, this.position.z + sz * RIFT_START * k * 0.6);
    this.lane?.rect(this.riftFrom.x, this.riftFrom.y, this.riftFrom.z, this.facing, RIFT_SPIKES * RIFT_STEP + 1, RIFT_HALF_WIDTH);
  }

  private rift(): void {
    const ctx = this.ctx;
    this.setState('rift');
    this.hideWarnings();
    this.localPoint(0, 0.1, 1.3, _p);
    ctx.audio.play('boss_slam', { position: _p, volume: 1, pitch: 0.6 });
    ctx.fx.burst(_p, C.dust, 30, 7, 0.9, 0.3 * this.sizeScale, 10);
    ctx.fx.burst(_p, C.rockDark, 12, 7, 0.8, 0.12, 18);
    this.quake(0.9, 30, 0.45);
    const dir = this.riftDir.clone(), from = this.riftFrom.clone(), source = this;
    const dmg = this.def.damage * this.damageMult * RIFT_DAMAGE_MULT;
    const world = ctx.world as unknown as WorldBoxes;
    const mat = rockMat(C.rock), matDark = rockMat(C.rockDark);
    const spikes: { mesh: THREE.Mesh; box: unknown; h: number; born: number }[] = [];
    let t = 0, next = 0, hit = false, done = false;
    const wall = {
      release(): void {
        if (done) return;
        done = true;
        for (const s of spikes) { s.mesh.removeFromParent(); if (s.box) world.remove?.(s.box); }
        mat.dispose();
        matDark.dispose();
      },
    };
    this.walls.push(wall);
    ctx.tasks.add((dt) => {
      if (done) return true;
      t += dt;
      // 波面沿线往前走，走到哪儿哪儿起刺
      while (next < RIFT_SPIKES && t * RIFT_SPEED >= next * RIFT_STEP) {
        const d = next * RIFT_STEP + 0.8, side = (next % 2 ? 1 : -1) * 0.28;
        const x = from.x + dir.x * d - dir.z * side, z = from.z + dir.z * d + dir.x * side;
        const gy = ctx.world.groundHeight(x, z, from.y + 2.5);
        // 落差太大（崖边、坑里）的不起刺
        if (Number.isFinite(gy) && Math.abs(gy - from.y) < 2.2) {
          const h = 2.2 + ((next * 7) % 5) * 0.22;
          const mesh = new THREE.Mesh(spikeGeometry(), next % 3 ? mat : matDark);
          mesh.castShadow = true;
          mesh.position.set(x, gy - 0.25, z);
          mesh.rotation.set((Math.random() - 0.5) * 0.24, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.24);
          mesh.scale.set(1, 0.02, 1);
          ctx.stageGroup.add(mesh);
          _p.set(x, gy + 0.2, z);
          ctx.fx.burst(_p, C.dust, 8, 5, 0.6, 0.22, 9);
          ctx.fx.burst(_p, C.rock, 4, 6, 0.6, 0.1, 18);
          const pl = ctx.player;
          const near = Math.hypot(pl.position.x - x, pl.position.z - z);
          if (!hit && pl.alive && !source.taunted && near < RIFT_HALF_WIDTH + 0.5 && pl.position.y - gy < 2.2) {
            hit = true;
            ctx.combat.damagePlayer(dmg, 'none', source, _p);
            // 往波面的侧面挑飞：别落回刺上
            const sgn = (pl.position.x - x) * -dir.z + (pl.position.z - z) * dir.x >= 0 ? 1 : -1;
            pl.applyImpulse(_v.set(-dir.z * sgn * 6, 9, dir.x * sgn * 6));
          }
          // 岩刺挡路、挡子弹（人正踩在这一根上的不加碰撞，免得被卡在石头里）
          const box = near > 1.5 ? world.addBox?.(x - 0.62, gy - 0.3, z - 0.62, x + 0.62, gy + h * 0.86, z + 0.62, 'fuyue-rift', false) ?? null : null;
          spikes.push({ mesh, box, h, born: t });
        }
        next++;
        if (next % 3 === 0) ctx.audio.play('enemy_melee', { position: _p, volume: 0.6, pitch: 0.5 });
      }
      // 起刺（0.14 秒长到位）→ 立着 → 最后 0.7 秒沉回地里
      const sink = clamp01((t - RIFT_STAY) / 0.7);
      for (const s of spikes) s.mesh.scale.y = Math.max(0.02, smooth((t - s.born) / 0.14) * (s.h / 3) * (1 - sink));
      if (sink >= 1) { wall.release(); return true; }
      if (sink > 0) for (const s of spikes) if (s.box) { world.remove?.(s.box); s.box = null; }
      return false;
    });
  }

  // ── 震步 ──

  private beginStomp(): void {
    this.windTime = this.windupFrac(STOMP_WINDUP, 0.55);
    this.setState('stompWindup');
    this.hideWarnings();
    this.stompHit = false;
    this.aim = GroundDecal.acquire(this.ctx.stageGroup, C.warn);
    this.ctx.audio.play('telegraph', { position: this.position, volume: 0.8, pitch: 0.5 });
  }

  private stomp(): void {
    const ctx = this.ctx, k = this.sizeScale;
    this.setState('stomp');
    this.hideWarnings();
    this.localPoint(-0.36, 0, 0.5, _p);
    const ground = new THREE.Vector3(_p.x, this.groundY(_p.x, _p.z, this.position.y), _p.z);
    ctx.audio.play('boss_slam', { position: ground, volume: 1, pitch: 0.7 });
    ctx.fx.burst(ground, C.dust, 30, 8, 0.9, 0.3 * k, 10);
    ctx.fx.burst(ground, C.rockDark, 12, 7, 0.7, 0.1 * k, 18);
    ctx.fx.ring(ground, WAVE_RADIUS, C.dust, WAVE_RADIUS / WAVE_SPEED);
    this.quake(0.9, 26, 0.45);
    blastPlayer(ctx, ground.clone().setY(ground.y + 0.6), STOMP_CORE * k, this.def.damage * this.damageMult, 'none', this, 0.3, 0, 8);
    // 贴地扩散的冲击波：扫过地上的人（只打一次）并往外推；跳起能躲
    const dmg = this.def.damage * this.damageMult * WAVE_DAMAGE_MULT, inner = STOMP_CORE * k, source = this;
    let r = 0, prev = 0, hit = false, acc = 0;
    ctx.tasks.add((dt) => {
      prev = r;
      r = Math.min(WAVE_RADIUS, r + WAVE_SPEED * dt);
      const pl = ctx.player;
      if (!hit && pl.alive && !source.taunted) {
        const dx = pl.position.x - ground.x, dz = pl.position.z - ground.z, dist = Math.hypot(dx, dz), rise = pl.position.y - ground.y;
        if (dist > inner && dist >= prev - 0.4 && dist <= r + 0.4 && rise > -0.6 && rise < WAVE_JUMP_CLEAR) {
          hit = true;
          ctx.combat.damagePlayer(dmg, 'none', source, ground);
          pl.applyImpulse(_v.set(dx, 0, dz).normalize().multiplyScalar(8).setY(5));
        }
      }
      acc += (r - prev) * 2.4;
      while (acc >= 1) {
        acc -= 1;
        const a = Math.random() * Math.PI * 2;
        ctx.fx.burst(_p.set(ground.x + Math.cos(a) * r, ground.y + 0.1, ground.z + Math.sin(a) * r), C.dust, 2, 2.4, 0.5, 0.2, 6);
      }
      return r >= WAVE_RADIUS;
    });
  }

  protected override cancelAttack(): void {
    this.hideWarnings();
    this.held.visible = false;
    this.volley = 0;
    if (this.heartBone) this.setHeadAnchor(this.heartBone, 0, 0, 0);
    if (this.state !== 'advance') this.setState('advance');
  }

  protected override onDeath(r: DamageResult): void {
    super.onDeath(r);
    this.hideWarnings();
    this.held.removeFromParent();
    for (const w of this.walls) w.release();
    this.walls.length = 0;
    if (attackDirector.purging) return;
    // 从沙心处崩解：金光一闪，整座石身垮成一堆岩块，沙从缝里流尽
    const ctx = this.ctx, k = this.sizeScale;
    const center = this.getBodyCenter(new THREE.Vector3());
    ctx.fx.burst(center, C.amberHot, 30, 9, 0.8, 0.14 * k, -1);
    for (const col of [C.rock, C.rockDark, C.band]) ctx.fx.burst(center, col, 18, 8, 1.2, 0.18 * k, 18);
    ctx.fx.burst(center, C.dust, 40, 6, 1.4, 0.4 * k, 4);
    ctx.fx.ring(_q.copy(this.position).setY(this.position.y + 0.1), 6 * k, C.dust, 0.8);
    ctx.audio.play('explosion', { position: center, volume: 0.9, pitch: 0.5 });
    this.quake(0.8, 34, 0.5);
    spawnRubble(ctx, _q.copy(this.position), 14, 0.5 * k, 2.4 * k);
    // 石身当场垮掉：基类的死亡动画是整只怪发白淡出，石头不该那样——金光闪过就把模型收起来，只留一地岩块
    ctx.tasks.delay(0.1, () => { this.model.visible = false; });
  }

  // ───────────── 姿态 ─────────────

  protected override pose(dt: number): void {
    const st = this.state;
    let grab = 0, raise = 0, thr = 0, up = 0, down = 0, stomp = 0, rate = 9;
    if (st === 'hurlLift') {
      const t = this.stateTime / this.windTime;
      grab = t < 0.5 ? 1 : 1 - smooth((t - 0.5) / 0.5);
      raise = smooth((t - 0.45) / 0.55);
      rate = 12;
    } else if (st === 'hurlHold') raise = 1;
    else if (st === 'hurlThrow') { thr = 1; rate = 26; }
    else if (st === 'riftWindup') { up = smooth(this.stateTime / (this.windTime * 0.6)); rate = 14; }
    else if (st === 'rift') { down = 1; rate = 30; }
    else if (st === 'stompWindup') { stomp = smooth(this.stateTime / this.windTime); rate = 16; }
    const k = 1 - Math.exp(-rate * dt);
    this.pGrab = mix(this.pGrab, grab, k);
    this.pRaise = mix(this.pRaise, raise, k);
    this.pThrow = mix(this.pThrow, thr, k);
    this.pUp = mix(this.pUp, up, k);
    this.pDown = mix(this.pDown, down, k);
    this.pStomp = mix(this.pStomp, stomp, st === 'stomp' ? 1 - Math.exp(-40 * dt) : k);
    this.pHeat = mix(this.pHeat, Math.max(this.enraged ? 0.7 : 0.3, clamp01(this.glowLevel[0])), 1 - Math.exp(-6 * dt));
    if (this.nativeBody) this.poseNative(this.nativeBody, dt);
    else this.poseBlockout();
    this.updateHeld();
  }

  private poseBlockout(): void {
    const amp = Math.min(1, Math.hypot(this.velocity.x, this.velocity.z) / Math.max(0.5, this.def.speed));
    const ph = this.walkPhase;
    this.body.position.y = 1.25 + Math.abs(Math.sin(ph)) * 0.05 * amp;
    this.body.rotation.x = 0.5 * this.pGrab - 0.2 * this.pRaise + 0.5 * this.pThrow + 0.55 * this.pDown - this.hurtKick * 0.1;
    let a = 0;
    a = mix(a, -0.9, this.pGrab); a = mix(a, -2.9, this.pRaise); a = mix(a, -1.5, this.pThrow); a = mix(a, -2.7, this.pUp); a = mix(a, -0.75, this.pDown);
    for (const [i, arm] of this.arms.entries()) arm.rotation.x = a + Math.sin(ph + i * Math.PI) * 0.25 * amp;
    for (const [i, leg] of this.legs.entries()) leg.rotation.x = Math.sin(ph + i * Math.PI) * 0.45 * amp - (i === 1 ? this.pStomp * 0.9 : 0);
  }

  /**
   * 美术骨骼动画（creature_rigs/SK_Elite_Fuyue.json）。模型空间：X = 生物左侧，Y = 上，Z = 前；绕 +X 正转 = 前倾，
   * 垂着的前臂绕 +X 负转 = 往前、往上抬。身体是一节一节的刚性石块（管线里在肘、髋、膝、踝切开）：
   * 躯干整块不弯，前倾靠 hips 带着上身压过去；短粗的上臂留在躯干上，整条前臂连拳头绕肘部转；腿三节两骨 IK。
   * - 步态：沉、慢，落脚扬尘、震屏；上身随步子左右晃，前臂小幅反摆。
   * - 掷岩：上身前压、双拳探到脚前 → 直身把岩举到头前（前臂抬过肩、向内收）→ 上身前压把岩推出去。
   * - 裂地：双拳举到头前 → 砸到身前地上（上身大幅前压，拳头陷地 1 秒）。
   * - 震步：右腿高抬 → 重踏。
   */
  private poseNative(n: NativeBody, dt: number): void {
    const P = n.pose;
    P.reset();
    const sp = Math.hypot(this.velocity.x, this.velocity.z);
    const move = clamp01(sp / 0.5);
    const busy = Math.max(this.pGrab, this.pRaise, this.pThrow, this.pUp, this.pDown);
    this.gait = (this.gait + GAIT_FREQ * dt * move * (this.enraged ? 1.2 : 1)) % 1;
    const ph = this.gait * Math.PI * 2;
    const sweep = Math.min(GAIT_SWEEP, (sp * GAIT_DUTY) / (GAIT_FREQ * this.sizeScale));
    // 上身：整块绕髋前倾 / 后仰，随步子左右晃
    const lean = 0.5 * this.pGrab - 0.12 * this.pRaise + 0.42 * this.pThrow - 0.14 * this.pUp + 0.5 * this.pDown - 0.1 * this.pStomp - this.hurtKick * 0.08
      + 0.012 * Math.sin(this.age * 1.4);
    const squat = 0.2 * this.pGrab + 0.18 * this.pDown;
    P.translate('hips', 0, -0.05 * move * (1 - Math.cos(ph * 2)) * 0.5 - squat, 0);
    P.rotate('hips', AX, lean);
    P.rotate('hips', AZ, Math.sin(ph) * 0.045 * move);
    P.rotate('hips', AY, -Math.sin(ph) * 0.05 * move);
    // 前臂（连拳头）：绕肘部
    let a = 0;
    a = mix(a, -0.75, this.pGrab); a = mix(a, -2.2, this.pRaise); a = mix(a, -1.5, this.pThrow); a = mix(a, -2.3, this.pUp); a = mix(a, -0.6, this.pDown);
    const close = 0.35 * Math.max(this.pRaise, this.pUp * 0.7) + 0.2 * this.pGrab;
    for (const [s, sign] of [['L', 1], ['R', -1]] as const) {
      const swing = Math.sin(ph + (sign > 0 ? Math.PI : 0)) * 0.16 * move * (1 - busy);
      P.rotate(`forearm_${s}`, AX, a + swing);
      P.rotate(`forearm_${s}`, AZ, sign * close);
    }
    // 腿：脚的目标点在模型空间里（上身前倾时脚还钉在原地）
    for (const [i, s] of (['L', 'R'] as const).entries()) {
      const rest = P.restPosition(`foot_${s}`);
      if (!rest) continue;
      if (s === 'R' && this.pStomp > 0.02) {
        _t.set(rest.x, rest.y + 0.7 * this.pStomp, rest.z + 0.3 * this.pStomp);
        P.twoBoneIK('thigh_R', 'shin_R', 'foot_R', _t, 1 - this.pStomp * 0.5);
        continue;
      }
      const u = (this.gait + (i ? 0.5 : 0)) % 1;
      if (move > 0.3 && this.legU[i] > GAIT_DUTY && u < GAIT_DUTY) this.footfall(`foot_${s}`);
      this.legU[i] = u;
      let dz: number, dy: number;
      if (u < GAIT_DUTY) { dz = sweep * (0.5 - u / GAIT_DUTY); dy = 0; }
      else { const t = (u - GAIT_DUTY) / (1 - GAIT_DUTY); dz = sweep * (-0.5 + t * t * (3 - 2 * t)); dy = Math.sin(t * Math.PI) * GAIT_LIFT * move; }
      _t.set(rest.x, rest.y + dy, rest.z + dz * move);
      P.twoBoneIK(`thigh_${s}`, `shin_${s}`, `foot_${s}`, _t, 1);
    }
    const heat = clamp01(Math.max(this.glowLevel[0], this.pHeat * 0.7)) * (0.85 + 0.15 * Math.sin(this.age * 5));
    if (n.glowShell) n.glowShell.opacity = heat;
    for (const m of Object.values(n.glowShells ?? {})) m.opacity = heat;
  }

  private footfall(bone: string): void {
    const b = this.nativeBody?.pose.bone(bone);
    if (!b) return;
    b.getWorldPosition(_p);
    _p.y = this.position.y + 0.05;
    this.ctx.fx.burst(_p, C.dust, 6, 2, 0.6, 0.22 * this.sizeScale, 6);
    this.quake(0.12, 22, 0.14);
    if (this.distToPlayerXZ() < 22) this.ctx.audio.play('footstep', { position: _p, volume: 0.7, pitch: 0.4 });
  }
}

/** 一地碎岩：几块小岩弹跳、滚落，一秒半后缩没（纯装饰） */
function spawnRubble(ctx: GameContext, at: THREE.Vector3, count: number, size: number, height = 0.4): void {
  const mat = rockMat(C.rockDark);
  const bits: { m: THREE.Mesh; v: THREE.Vector3; life: number }[] = [];
  for (let i = 0; i < count; i++) {
    const m = new THREE.Mesh(rockGeometry(), mat);
    m.scale.setScalar(size * (0.5 + Math.random() * 0.8));
    m.position.set(at.x + (Math.random() - 0.5) * 1.6, at.y + height * Math.random() + 0.3, at.z + (Math.random() - 0.5) * 1.6);
    m.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    ctx.stageGroup.add(m);
    bits.push({ m, v: new THREE.Vector3((Math.random() - 0.5) * 9, 3 + Math.random() * 6, (Math.random() - 0.5) * 9), life: 1.3 + Math.random() * 0.8 });
  }
  ctx.tasks.add((dt) => {
    let alive = 0;
    for (const b of bits) {
      if (b.life <= 0) continue;
      b.life -= dt;
      b.v.y -= 22 * dt;
      b.m.position.addScaledVector(b.v, dt);
      const g = ctx.world.groundHeight(b.m.position.x, b.m.position.z, b.m.position.y + 1);
      const floor = (Number.isFinite(g) ? g : at.y) + b.m.scale.x * 0.5;
      if (b.m.position.y < floor) { b.m.position.y = floor; b.v.y = Math.abs(b.v.y) * 0.32; b.v.x *= 0.6; b.v.z *= 0.6; }
      b.m.rotation.x += b.v.z * dt;
      b.m.rotation.z -= b.v.x * dt;
      if (b.life < 0.4) b.m.scale.multiplyScalar(Math.max(0.01, 1 - dt * 5));
      if (b.life <= 0) b.m.removeFromParent(); else alive++;
    }
    if (alive === 0) mat.dispose();
    return alive === 0;
  });
}
