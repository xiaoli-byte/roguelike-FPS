/**
 * 载乐驼（band_camel，第一章精英）：背上驮着一支乐队的唐三彩双峰驼。设计稿 docs/ch1-elites-bosses.md 第 2 节。
 * 古墓里陪葬的骆驼载乐俑，墓主人爱听曲，它们就一直奏着；古城沉进流沙以后也没停。骆驼傲慢、不慌不忙，乐俑只顾着奏乐。
 * 天生精英（rank: 'elite'）：吻尖约 4 米高，驼背平台 2.9 米。
 *
 * 四个乐俑各是一个实体（{@link BandMusician}，和铁甲将军的日丸同一套做法）：坐在两个驼峰两侧的坐垫上、面朝外，
 * 跟着骆驼的 body 骨头走，各有各的血、能单独打掉。乐队按拍子出招（鼓先起拍，其余三件按小节轮流）：
 * - 鼓手：每小节第一、三拍震出一圈贴地的音波（跳过去 / 站上掩体）；只剩鼓手时每拍都震。
 * - 琵琶手：一小节里拨两次，每次三道弦光扇形飞来。
 * - 筚篥手：先抬管子瞄你（一拍的细瞄准线），然后三拍的音柱跟着人慢慢扫，掩体挡得住。
 * - 拍板手：你脚下亮一个圈，两拍以后「板一合」原地炸起（地上冒出两块大拍板合上）；一小节两个圈。
 * 乐俑每少一个，拍子快一档（0.75 → 0.64 → 0.54 → 0.46 秒一拍）。打掉哪个，哪一招就没了。
 * 骆驼自己：慢慢踱着跟人保持十几米；贴到 4.5 米内跺脚（一圈短音波 + 脚下重击）。
 * 四个全打掉：骆驼发狂——仰头长嘶，两个驼峰中间的陶胎裂开、釉浆往外涌（空腔是弱点，发光、冒釉滴）；
 * 改成啐釉浆（落地一滩烧人的黏釉）和踩踏冲撞（先刨地、直线冲，撞墙踉跄）。
 * 弱点：乐俑的头；骆驼的头；发狂以后驼峰间的空腔。
 *
 * 状态机（骆驼）：walk ⇄ stomp；发狂：roar → walk ⇄ spit / paw → charge → (stumble)
 */
import * as THREE from 'three';
import type { DamageResult, GameContext, SpawnOptions } from '../../core/types';
import { clamp01 } from '../../core/math';
import type { ScaledEnemyDef } from '../EnemyBase';
import { StandardEnemy } from '../StandardEnemy';
import type { NativeBody } from '../../assets/NativeRig';
import { attackDirector } from '../AttackTokens';
import { HazardSet } from '../bosses/Hazards';
import type { BeamMesh } from '../bosses/Visuals';
import { Geo, flat, joint, part } from '../Models';
import { rayCapsuleEnter, raySphereEnter, WEAKPOINT_WINDOW } from '../../combat/HitZone';

export const BAND_CAMEL_DEF: ScaledEnemyDef = {
  id: 'band_camel',
  name: '载乐驼',
  // 天生精英：血、甲 × 2.6、体型 × 1.25、伤害 × 1.25 是基类按 rank 加的；这里写的是加之前的数。四个乐俑另有自己的血
  hp: 860,
  armor: 140,
  speed: 2.3,
  radius: 0.95,
  height: 2.6,
  damage: 28,
  coins: [18, 26],
  essence: 6,
  headY: 3.15,
  headRadius: 0.34,
  knockbackResist: 1,
  color: 0xe0a040,
  scale: 0.92,
  rank: 'elite',
  affixExclusions: ['swift', 'shielded', 'volatile', 'frenzied'],
  weakBone: 'head',
  role: 'heavy',
  placement: 'assault',
  groundOnly: true,
};

export type BandPart = 'drum' | 'pipa' | 'bili' | 'clapper';

interface SeatSpec {
  part: BandPart;
  id: string;
  name: string;
  /** 座位（骆驼模型空间，米，未乘体型；X = 骆驼左侧、Y = 上、Z = 前）：坐垫顶面 */
  x: number; y: number; z: number;
  /** 朝外的方向（绕 Y；左侧座位朝 +X，前排略朝前、后排略朝后） */
  yaw: number;
  robe: number;
}

/** 四个座位：前驼峰两侧（鼓、琵琶）、后驼峰两侧（筚篥、拍板）。坐垫中心实测 (±0.38, 0.05) / (±0.38, 0.8)，往外挪一点让背离开驼峰 */
const SEATS: readonly SeatSpec[] = [
  { part: 'drum', id: 'band_drummer', name: '鼓手', x: 0.42, y: 2.54, z: -0.05, yaw: Math.PI / 2 - 0.35, robe: 0xd8642a },
  { part: 'pipa', id: 'band_lutist', name: '琵琶手', x: -0.42, y: 2.54, z: -0.05, yaw: -(Math.PI / 2 - 0.35), robe: 0x4f8a3a },
  { part: 'bili', id: 'band_piper', name: '筚篥手', x: 0.42, y: 2.555, z: -0.8, yaw: Math.PI / 2 + 0.35, robe: 0x2c3c86 },
  { part: 'clapper', id: 'band_clapper', name: '拍板手', x: -0.42, y: 2.555, z: -0.8, yaw: -(Math.PI / 2 + 0.35), robe: 0xb03028 },
];
/** 乐俑模型（1 米高）坐到驼背上缩多少（再乘骆驼的体型） */
const SEAT_SCALE = 0.6;

const musicianDef = (s: SeatSpec): ScaledEnemyDef => ({
  id: s.id,
  name: s.name,
  hp: 260,
  speed: 0,
  radius: 0.32,
  height: 0.95,
  damage: 0,
  coins: [2, 4],
  essence: 1,
  headY: 0.74,
  headRadius: 0.17,
  knockbackResist: 1,
  color: s.robe,
  scale: SEAT_SCALE,
  groundOnly: true,
});
/** 四个乐俑（附属件：只由载乐驼生成，图鉴不列；各有美术资产 SK_Elite_Band{Drum,Pipa,Bili,Clapper}） */
export const BAND_MUSICIAN_DEFS: readonly ScaledEnemyDef[] = SEATS.map(musicianDef);

const C = {
  amber: 0xe0a040, cream: 0xf2e2bc, green: 0x6a9a3a, brown: 0x8a4a22, red: 0xb03028, blue: 0x2c3c86, gold: 0xffd27a,
  ring: 0xffc860, string: 0x9ff4ff, stringHot: 0xffffff, beam: 0x7ad8ff, clap: 0xff6a40, glaze: 0xffa030, glazeHot: 0xfff0b0, sand: 0xd8b888,
};

// 节拍
const BEAT0 = 0.75;
const BEAT_SPEEDUP = 0.85;
/** 每几小节歇一小节（只有鼓）——三件轮着出招中间喘口气 */
const REST_EVERY = 3;

// 鼓手：音波
const RING_SPEED = 7.5;
const RING_MAX = 15;
const RING_DAMAGE = 0.4;
// 琵琶手：弦光
const PIPA_FAN = 0.24;
const PIPA_SPEED = 19;
const PIPA_DAMAGE = 0.36;
// 筚篥手：音柱
const BILI_RANGE = 32;
const BILI_TURN = 0.8;
const BILI_TICK = 0.18;
const BILI_DAMAGE = 0.13;
const BILI_RADIUS = 0.42;
// 拍板手：脚下起爆
const CLAP_RADIUS = 2.3;
const CLAP_DAMAGE = 0.8;
// 骆驼自己
const KEEP_RANGE = [9, 16] as const;
const STOMP_RANGE = 4.5;
const STOMP_WINDUP = 0.62;
const STOMP_TIME = 1.1;
const STOMP_COOLDOWN = [3.5, 5] as const;
const STOMP_RADIUS = 2.6;
const STOMP_DAMAGE = 0.9;
const BRAY_EVERY = [11, 16] as const;
const BRAY_TIME = 1.3;
// 发狂
const ROAR_TIME = 2.0;
const RAGE_SPEED = 1.7;
const SPIT_RANGE = [7, 30] as const;
const SPIT_WINDUP = 0.75;
const SPIT_TIME = 1.25;
const SPIT_COOLDOWN = [3.2, 4.5] as const;
const SPIT_DAMAGE = 0.7;
const GLAZE_RADIUS = 2.4;
const GLAZE_TIME = 6;
const GLAZE_DAMAGE = 0.12;
const PAW_TIME = 0.95;
const CHARGE_RANGE = [6, 26] as const;
const CHARGE_SPEED = 10.5;
const CHARGE_MAX = 2.3;
const CHARGE_COOLDOWN = [5, 7] as const;
const CHARGE_DAMAGE = 1.1;
const STUMBLE_TIME = 1.6;
const CORE_RADIUS = 0.45;

// 步态：骆驼是顺拐（同侧前后腿一起迈）
const GAIT_DUTY = 0.62;
const GAIT_STRIDE = 0.62;
const GAIT_LIFT = 0.2;
const GAIT_FREQ = [0.55, 2.4] as const;
const LEGS = [
  { id: 'FL', side: 1, front: true },
  { id: 'FR', side: -1, front: true },
  { id: 'HL', side: 1, front: false },
  { id: 'HR', side: -1, front: false },
] as const;

const AX = new THREE.Vector3(1, 0, 0);
const AY = new THREE.Vector3(0, 1, 0);
const AZ = new THREE.Vector3(0, 0, 1);
const _v = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _h = new THREE.Vector3();
const _t = new THREE.Vector3();
const _s = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _quat2 = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _m2 = new THREE.Matrix4();
const _legT = LEGS.map(() => new THREE.Vector3());

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const smooth = (t: number): number => { const x = clamp01(t); return x * x * (3 - 2 * x); };
const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

let dotTex: THREE.DataTexture | null = null;
/** 一团中间亮、四周淡出的软光（釉浆涌出来的那团光） */
function softDot(): THREE.DataTexture {
  if (dotTex) return dotTex;
  const n = 64, d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const r = Math.hypot(x - n / 2 + 0.5, y - n / 2 + 0.5) / (n / 2);
    const a = Math.max(0, 1 - r) ** 2;
    const i = (y * n + x) * 4;
    d[i] = d[i + 1] = d[i + 2] = 255;
    d[i + 3] = Math.round(a * 255);
  }
  dotTex = new THREE.DataTexture(d, n, n);
  dotTex.needsUpdate = true;
  return dotTex;
}

let boardGeo: THREE.BoxGeometry | null = null;

// ───────────── 乐俑 ─────────────

/**
 * 驼背上的一个乐俑。位置不走重力和碰撞：每帧从骆驼 body 骨头下挂的座位锚点取世界变换（骆驼走、晃、人立，它都跟着）。
 * 主人写 phase / pulse / cast / turnWant，它自己摆姿势；打掉了从驼背上栽下去、摔碎（死亡动画）。主人死了它自己碎（不算击杀）。
 */
export class BandMusician extends StandardEnemy {
  owner: BandCamel | null = null;
  seat = 0;
  readonly part: BandPart;
  /** 主人写：这一拍的进度（0..1）、拍点脉冲（拍到时置 1，自己衰减）、招式蓄 / 放（0..1）、相对朝外方向的偏转目标 */
  phase = 0;
  pulse = 0;
  cast = 0;
  turnWant = 0;
  /** 鼓手：下一拍落哪只手（1 = 左，-1 = 右） */
  hand = 1;
  private turn = 0;
  private orphan = -1;
  private expired = false;
  private shattered = false;
  private readonly fallDir = new THREE.Vector3();
  // 白模
  private bodyPart!: THREE.Object3D;
  private headPart!: THREE.Object3D;
  private armPart!: THREE.Object3D;

  constructor(ctx: GameContext, opts: SpawnOptions, part: BandPart) {
    super(ctx, BAND_MUSICIAN_DEFS[SEATS.findIndex(s => s.part === part)], opts);
    this.part = part;
    this.spawnDuration = 0.01;
    this.deathDuration = 0.6;
    this.state = 'play';
  }

  /** 陶俑：挨打不后仰 */
  override get superArmor(): boolean {
    return true;
  }

  /** 骆驼还在出场（从沙里长出来）时打不到 */
  override get untargetable(): boolean {
    const o = this.owner;
    return super.untargetable || !o || o.age < o.spawnDuration;
  }

  protected override buildModel(): THREE.Object3D {
    const root = new THREE.Group();
    const spec = SEATS.find(s => s.part === this.part)!;
    const robe = flat(spec.robe), cream = flat(C.cream), skin = flat(0xf0d6b0), wood = flat(C.brown);
    this.bodyPart = joint(root, 0, 0.0, 0);
    part(this.bodyPart, Geo.box(0.8, 0.28, 0.62), robe, 0, 0.14, 0);
    part(this.bodyPart, Geo.box(0.52, 0.34, 0.4), robe, 0, 0.44, 0.02);
    part(this.bodyPart, Geo.box(0.56, 0.06, 0.44), cream, 0, 0.6, 0.02);
    this.headPart = joint(this.bodyPart, 0, 0.62, 0.02);
    part(this.headPart, Geo.ico(0.15, 1), skin, 0, 0.12, 0);
    part(this.headPart, Geo.box(0.16, 0.26, 0.16, 'bottom'), robe, 0, 0.22, -0.02);
    this.armPart = joint(this.bodyPart, 0, 0.42, 0.14);
    part(this.armPart, Geo.box(0.28, 0.16, 0.16), wood, 0, -0.02, 0.12);
    this.setHeadAnchor(this.headPart, 0, 0.12, 0);
    return root;
  }

  protected override afterInit(): void {
    const head = this.nativeBody?.pose.bone('head');
    if (head) this.setHeadAnchor(head, 0, 0.14, 0);
  }

  /** 位置跟座位走：先跑基类（思考、姿势、闪白、死亡计时），再把根节点放到座位上 */
  override update(dt: number): void {
    this.velocity.set(0, 0, 0);
    super.update(dt);
    this.velocity.set(0, 0, 0);
    this.follow();
  }

  /** 座位的世界变换 → 根节点（缩放 = 骆驼当前的模型缩放；乐俑自己的 0.6 在 model 上） */
  private follow(): void {
    const o = this.owner, a = o?.seatAnchor(this.seat);
    if (!a) return;
    a.updateWorldMatrix(true, false);
    a.matrixWorld.decompose(_p, _quat, _s);
    this.root.position.copy(_p);
    this.root.quaternion.copy(_quat).multiply(_quat2.setFromAxisAngle(AY, this.turn));
    this.root.scale.setScalar(_s.x);
    if (!this.alive) {
      // 栽下驼背：朝外翻出去、往下掉，落地摔碎
      const t = clamp01(this.deathTime / this.deathDuration);
      if (this.fallDir.lengthSq() === 0) this.fallDir.set(0, 0, 1).applyQuaternion(this.root.quaternion).setY(0).normalize();
      const drop = Math.max(0, _p.y - (o?.position.y ?? _p.y)) * t * t;
      this.root.position.addScaledVector(this.fallDir, 0.9 * t * _s.x).setY(_p.y - drop);
      this.model.rotation.x = 1.4 * t;
      if (t >= 0.97 && !this.shattered) this.shatter(true);
    }
  }

  /** 世界坐标里的头心（打头是暴击） */
  override getHeadCenter(out: THREE.Vector3): THREE.Vector3 {
    return this.model.localToWorld(out.set(0, 0.74, 0.02));
  }

  override getBodyCenter(out: THREE.Vector3): THREE.Vector3 {
    return this.model.localToWorld(out.set(0, 0.36, 0));
  }

  /** 乐器上发招的那一点（世界坐标）：鼓面 / 琵琶的音箱 / 筚篥的喇叭口 / 拍板 */
  instrument(out: THREE.Vector3): THREE.Vector3 {
    switch (this.part) {
      case 'drum': return this.model.localToWorld(out.set(0, 0.36, 0.22));
      case 'pipa': return this.model.localToWorld(out.set(0, 0.32, 0.25));
      case 'bili': return this.model.localToWorld(out.set(0, 0.56, 0.54));
      default: return this.model.localToWorld(out.set(0, 0.52, 0.22));
    }
  }

  /** 命中：坐着的身子一根竖胶囊 + 头 */
  override raycastHit(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, out: { distance: number; headshot: boolean }): boolean {
    if (!this.alive || this.untargetable) return false;
    const k = this.root.scale.x * SEAT_SCALE;
    this.getHeadCenter(_h);
    const th = raySphereEnter(origin, dir, _h, 0.17 * k, maxDist);
    const tb = rayCapsuleEnter(origin, dir, this.model.localToWorld(_a.set(0, 0.12, 0)), this.model.localToWorld(_b.set(0, 0.5, 0)), 0.31 * k, maxDist);
    if (th >= 0 && (tb < 0 || th <= tb)) { out.distance = th; out.headshot = true; return true; }
    if (tb < 0) return false;
    out.distance = tb;
    out.headshot = th >= 0 && th < tb + WEAKPOINT_WINDOW;
    return true;
  }

  /** 主人死了 / 清场：自己碎掉（不经过战斗结算，没有击杀事件） */
  expire(): void {
    if (!this.alive) return;
    this.expired = true;
    this.onKilled({ request: { base: 0, element: 'none', source: 'status' } } as unknown as DamageResult);
  }

  protected override ai(dt: number): void {
    this.stopMoving();
    const o = this.owner;
    if ((!o || !o.alive) && this.orphan < 0) this.orphan = 0.15 + this.seat * 0.12;
    if (this.orphan >= 0 && (this.orphan -= dt) <= 0) { this.expire(); return; }
    this.turn = mix(this.turn, THREE.MathUtils.clamp(this.turnWant, -1.05, 1.05), 1 - Math.exp(-5 * dt));
    this.pulse = Math.max(0, this.pulse - dt * 5);
  }

  protected override onHurt(r: DamageResult): void {
    super.onHurt(r);
    if (r.killed || !(r.dealt > 0)) return;
    const at = r.request.point ?? this.getBodyCenter(_p);
    this.ctx.fx.burst(at, SEATS[this.seat].robe, 3, 3, 0.35, 0.06, 12);
    if (this.part === 'pipa') this.ctx.audio.play('pipa_hit', { position: at, volume: 0.5 });
  }

  protected override onDeath(r: DamageResult): void {
    super.onDeath(r);
    if (attackDirector.purging) { this.shattered = true; return; }
    const c = this.getBodyCenter(new THREE.Vector3());
    // 一声脆响：陶胎裂了（琵琶手还断一根弦）
    this.ctx.audio.play('shield_break', { position: c, volume: 0.7, pitch: 1.35 });
    if (this.part === 'pipa') this.ctx.audio.play('pipa_snap', { position: c, volume: 0.8 });
    this.ctx.fx.burst(c, C.cream, 10, 4, 0.5, 0.07, 14);
    if (this.expired) this.shatter(false);
    else this.owner?.onMusicianLost(this);
  }

  /** 摔碎：釉色的碎片四散（landed = 从驼背上掉到地上那一下） */
  private shatter(landed: boolean): void {
    this.shattered = true;
    const c = this.getBodyCenter(new THREE.Vector3()), k = this.root.scale.x;
    for (const col of [SEATS[this.seat].robe, C.cream, C.amber, SEATS[this.seat].robe]) this.ctx.fx.burst(c, col, 12, 6, 0.9, 0.11 * k, 20);
    if (landed) {
      this.ctx.fx.burst(c, C.sand, 10, 3, 0.7, 0.3 * k, 6);
      this.ctx.audio.play('land', { position: c, volume: 0.7, pitch: 1.4 });
    }
    this.model.visible = false;
  }

  protected override animateDeath(_t: number): void {
    // 位置和翻滚在 follow 里（跟着座位往外翻）；模型大小不变，落地那一下摔碎
  }

  protected override pose(dt: number): void {
    const n = this.nativeBody;
    if (n) this.poseNative(n, dt);
    else this.poseBlockout();
  }

  private poseBlockout(): void {
    const b = this.pulse, c = this.cast;
    this.bodyPart.rotation.x = 0.06 * b - (this.part === 'bili' ? 0.2 * c : 0);
    this.headPart.rotation.x = 0.1 * b;
    this.armPart.rotation.x = this.part === 'drum' || this.part === 'clapper' ? 0.4 * b - 0.3 * smooth((this.phase - 0.55) / 0.45) : 0;
  }

  /**
   * 美术骨骼动画（creature_rigs/SK_Elite_Band*.json）。模型空间：X = 乐俑左侧，Y = 上，Z = 前；绕 +X 正转 = 前倾。
   * 幅度都压在 ROM 审查过的范围里（registry.toml 的 [assets.SK_Elite_Band*.rom]）：上身前后 ±0.1、头 ±0.12、鼓槌小臂 -0.25 ~ +0.38、拍板 -0.4 ~ +0.22。
   */
  private poseNative(n: NativeBody, _dt: number): void {
    const P = n.pose;
    P.reset();
    const b = this.pulse, c = this.cast, ph = this.phase, sway = Math.sin(this.age * 1.7 + this.seat);
    // 都跟着拍子：落拍时上身一顿、头一点，平时左右轻轻晃
    P.rotate('chest', AZ, 0.03 * sway);
    P.rotate('head', AZ, -0.04 * sway);
    switch (this.part) {
      case 'drum': {
        // 两只手轮流：下一拍要落的那只手在拍前半拍抬起，拍点砸下去
        const lift = smooth((ph - 0.5) / 0.5);
        for (const [bone, side] of [['forearm_L', 1], ['forearm_R', -1]] as const) {
          const next = this.hand === side, last = !next;
          P.rotate(bone, AX, next ? -0.25 * lift : 0.38 * b * (last ? 1 : 0) - 0.06);
        }
        P.rotate('chest', AX, 0.08 * b - 0.03 * lift);
        P.rotate('head', AX, 0.08 * b);
        break;
      }
      case 'pipa': {
        // 蓄（轮指）时往后一仰、右手急拨；拨出去那一下上身往前一送
        P.rotate('chest', AX, -0.08 * c * (1 - b) + 0.08 * b);
        P.rotate('head', AX, -0.08 * c + 0.06 * b);
        P.rotate('forearm_R', AX, 0.06 * Math.sin(this.age * (c > 0.1 ? 34 : 9)) * (0.4 + c));
        break;
      }
      case 'bili': {
        // 抬管子瞄人：整个上身往后仰（管子含在嘴里、钉在头上，抬上身就是抬管子）；吹的时候腮帮子一鼓一鼓
        P.rotate('chest', AX, -0.1 * c + 0.03 * Math.sin(this.age * 8) * c);
        P.rotate('head', AX, 0.04 * b);
        break;
      }
      default: {
        // 合板：拍前把一叠板抬到下巴前，拍点砸下来
        const lift = smooth((ph - 0.45) / 0.55) * (c > 0.05 ? 1 : 0.45);
        P.rotate('hands', AX, -0.4 * lift + 0.22 * b);
        P.rotate('chest', AX, -0.06 * lift + 0.1 * b);
        P.rotate('head', AX, -0.1 * lift + 0.06 * b);
      }
    }
  }
}

// ───────────── 骆驼 ─────────────

interface PendingClap { x: number; y: number; z: number; beat: number; boards: THREE.Group | null; mat: THREE.MeshBasicMaterial | null; t: number; fired: boolean; cancel: () => void }

export class BandCamel extends StandardEnemy {
  private readonly hazards: HazardSet;
  private readonly band: (BandMusician | null)[] = [null, null, null, null];
  private readonly anchors: THREE.Object3D[] = [];
  private bandMade = false;
  // 节拍
  private beatLen = BEAT0;
  private beatT = 0;
  private beat = -1;
  private bar = -1;
  private turnIdx = 0;
  /** 这一小节谁出招（null = 歇一小节，只有鼓） */
  private performer: BandMusician | null = null;
  // 招式
  private stompCd = 2;
  private brayCd: number;
  private stomped = false;
  private spitCd = 1.5;
  private chargeCd = 3;
  private spat = false;
  private readonly chargeDir = new THREE.Vector3();
  private chargeHit = false;
  private enraged = false;
  private laneCancel: (() => void) | null = null;
  // 筚篥的音柱
  private beam: BeamMesh | null = null;
  private aim: BeamMesh | null = null;
  private readonly beamDir = new THREE.Vector3(0, 0, 1);
  private beamTick = 0;
  private readonly claps: PendingClap[] = [];
  // 发狂后的空腔
  private coreBone: THREE.Object3D | null = null;
  private coreGlow: THREE.Sprite | null = null;
  /** 驼峰间往上涌的釉浆光柱（发狂后；弱点判定就在它上面，地上也看得见） */
  private plume: BeamMesh | null = null;
  private coreLevel = 0;
  private plumeAcc = 0;
  // 姿态参数（平滑后）
  private pStomp = 0;
  private pRear = 0;
  private pBray = 0;
  private pSpit = 0;
  private pPaw = 0;
  private pCharge = 0;
  private pStumble = 0;
  private gait = 0;
  private lastFacing = 0;
  private yawRate = 0;
  private readonly legU = [0, 0, 0, 0];
  // 白模
  private bodyPart!: THREE.Object3D;
  private neckPart!: THREE.Object3D;
  private headPart!: THREE.Object3D;
  private corePart!: THREE.Object3D;
  private readonly legParts: THREE.Object3D[] = [];

  constructor(ctx: GameContext, opts: SpawnOptions) {
    super(ctx, BAND_CAMEL_DEF, opts);
    this.state = 'walk';
    this.accel = 9;
    this.hazards = new HazardSet(ctx, this);
    this.brayCd = ctx.rng.range(5, 8);
    const pl = ctx.player?.position;
    if (pl) this.facing = Math.atan2(pl.x - this.position.x, pl.z - this.position.z);
    this.lastFacing = this.facing;
  }

  /** 陶胎：挨打不后仰 */
  override get superArmor(): boolean {
    return true;
  }

  /** 还在台上的乐俑数 */
  get bandSize(): number {
    let k = 0;
    for (const m of this.band) if (m?.alive) k++;
    return k;
  }

  /** 第 i 个座位的锚点（挂在 body 骨头下，乐俑每帧从这里取世界变换） */
  seatAnchor(i: number): THREE.Object3D | null {
    return this.anchors[i] ?? null;
  }

  // ───────────── 模型（白模兜底：美术没载到时的样子） ─────────────

  protected override buildModel(): THREE.Object3D {
    const root = new THREE.Group();
    const amber = flat(C.amber), cream = flat(C.cream), green = flat(C.green), rug = flat(C.red), blue = flat(C.blue), brown = flat(C.brown);
    const body = joint(root, 0, 1.85, 0);
    this.bodyPart = body;
    part(body, Geo.box(1.0, 0.85, 2.6), amber, 0, 0.05, -0.2);
    part(body, Geo.box(1.1, 0.12, 1.45), cream, 0, 0.55, -0.4);
    part(body, Geo.box(1.2, 0.75, 1.3), rug, 0, 0.2, -0.4);
    part(body, Geo.box(1.22, 0.2, 0.25), blue, 0, 0.2, -0.4);
    part(body, Geo.ico(0.32, 1), brown, 0, 0.82, 0.05);
    part(body, Geo.ico(0.32, 1), brown, 0, 0.82, -0.9);
    this.corePart = joint(body, 0, 0.66, -0.42);
    this.glowPart(this.corePart, Geo.box(0.3, 0.06, 0.3), C.glaze, C.glazeHot, 0, 0, 0);
    this.neckPart = joint(body, 0, 0.15, 1.15);
    part(this.neckPart, Geo.box(0.36, 1.2, 0.4, 'bottom'), green, 0, 0, 0.05).rotation.x = 0.15;
    this.headPart = joint(this.neckPart, 0, 1.15, 0.2);
    part(this.headPart, Geo.box(0.36, 0.36, 0.7), cream, 0, 0.05, 0.2).rotation.x = -0.4;
    part(this.headPart, Geo.box(0.5, 0.5, 0.35), brown, 0, 0.1, -0.1);
    for (const [x, z] of [[0.3, 0.48], [-0.3, 0.48], [0.32, -1.35], [-0.32, -1.35]] as const) {
      const j = joint(root, x, 1.5, z);
      part(j, Geo.box(0.22, 1.45, 0.24, 'top'), cream, 0, 0, 0);
      part(j, Geo.box(0.34, 0.16, 0.42), amber, 0, -1.42, 0.08);
      this.legParts.push(j);
    }
    this.setHeadAnchor(this.headPart, 0, 0.05, 0.15);
    return root;
  }

  protected override afterInit(): void {
    const n = this.nativeBody;
    const head = n?.pose.bone('head') ?? null;
    this.coreBone = n?.pose.bone('core') ?? null;
    if (n) this.corePart.visible = false;
    if (head) this.setHeadAnchor(head, 0, 0.3, 0);
    // 四个座位锚点：此刻是绑定姿势，按 body 骨头当前的世界矩阵换算成它的局部变换
    const body = n?.pose.bone('body') ?? this.bodyPart;
    this.root.updateMatrixWorld(true);
    _m.copy(body.matrixWorld).invert();
    for (const s of SEATS) {
      const a = new THREE.Object3D();
      _m2.compose(_p.set(s.x, s.y, s.z), _quat.setFromAxisAngle(AY, s.yaw), _s.set(1, 1, 1));
      a.matrix.multiplyMatrices(this.model.matrixWorld, _m2).premultiply(_m);
      a.matrix.decompose(a.position, a.quaternion, a.scale);
      body.add(a);
      this.anchors.push(a);
    }
    // 空腔里涌出来的那团光（发狂后）
    const glow = new THREE.Sprite(this.ownMaterial(new THREE.SpriteMaterial({
      map: softDot(), color: C.glaze, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    })));
    glow.visible = false;
    glow.renderOrder = 4;
    this.model.add(glow);
    this.coreGlow = glow;
    this.hazards.prewarm();
  }

  /** 生成四个乐俑（出场第一帧之后；EnemyManager 在更新循环里不能同步插入时由下一帧补） */
  private makeBand(): void {
    this.bandMade = true;
    for (const [i, s] of SEATS.entries()) {
      const at = this.anchors[i]?.getWorldPosition(new THREE.Vector3()) ?? this.position.clone();
      const e = this.ctx.enemies?.spawn?.(s.id, { position: at, level: this.level });
      if (!(e instanceof BandMusician)) continue;
      e.owner = this;
      e.seat = i;
      this.band[i] = e;
    }
  }

  /** 世界坐标里的空腔中心（驼峰之间、台面往上一点）：发狂后的弱点 */
  private coreCenter(out: THREE.Vector3): THREE.Vector3 {
    // 跟着 core 骨头走（人立、冲锋前倾时台面是斜的）；判定球心在台面往上半米（釉浆光柱的中段）
    const b = this.coreBone ?? this.corePart;
    b.getWorldPosition(out);
    out.y += 0.45 * this.sizeScale;
    return out;
  }

  /** 命中：一根沿身子的横胶囊、脖子、两个驼峰、四条腿；头（暴击）；发狂后驼峰间的空腔（暴击） */
  override raycastHit(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, out: { distance: number; headshot: boolean }): boolean {
    if (!this.alive) return false;
    if (this.age < this.spawnDuration) return super.raycastHit(origin, dir, maxDist, out);
    const s = this.sizeScale;
    let tb = -1;
    const take = (t: number): void => { if (t >= 0 && (tb < 0 || t < tb)) tb = t; };
    take(rayCapsuleEnter(origin, dir, this.localPoint(0, 1.95, 1.0, _a), this.localPoint(0, 1.9, -1.45, _b), 0.6 * s, maxDist));
    take(rayCapsuleEnter(origin, dir, this.localPoint(0, 2.05, 1.2, _a), this.localPoint(0, 2.85, 1.3, _b), 0.26 * s, maxDist));
    take(raySphereEnter(origin, dir, this.localPoint(0, 2.62, 0.05, _a), 0.28 * s, maxDist));
    take(raySphereEnter(origin, dir, this.localPoint(0, 2.62, -0.9, _a), 0.28 * s, maxDist));
    for (const [x, z] of [[0.3, 0.48], [-0.3, 0.48], [0.32, -1.38], [-0.32, -1.38]] as const) {
      take(rayCapsuleEnter(origin, dir, this.localPoint(x, 1.45, z, _a), this.localPoint(x * 1.12, 0.15, z + (z > 0 ? 0.05 : -0.07), _b), 0.15 * s, maxDist));
    }
    this.getHeadCenter(_h);
    let th = raySphereEnter(origin, dir, _h, this.headRadius, maxDist);
    if (this.enraged) {
      const tc = raySphereEnter(origin, dir, this.coreCenter(_t), CORE_RADIUS * s, maxDist);
      if (tc >= 0 && (th < 0 || tc < th)) th = tc;
    }
    if (th >= 0 && (tb < 0 || th <= tb)) { out.distance = th; out.headshot = true; return true; }
    if (tb < 0) return false;
    out.distance = tb;
    out.headshot = th >= 0 && th < tb + WEAKPOINT_WINDOW;
    return true;
  }

  override update(dt: number): void {
    super.update(dt);
    this.hazards.update(dt);
    if (this.alive && !this.bandMade && this.age > 0.05) this.makeBand();
    if (!this.alive || this.age >= this.spawnDuration || this.entering) return;
    const pl = this.ctx.player.position;
    this.facing = this.lastFacing = Math.atan2(pl.x - this.position.x, pl.z - this.position.z);
    this.root.rotation.y = this.facing;
  }

  // ───────────── 乐队 ─────────────

  /** 一个乐俑被打掉了：那一招没了，拍子快一档；全没了就发狂 */
  onMusicianLost(m: BandMusician): void {
    const i = this.band.indexOf(m);
    if (i >= 0) this.band[i] = null;
    if (this.performer === m) this.endPerformance();
    // 拍板手没了：还没合上的圈撤掉
    if (m.part === 'clapper') for (const c of this.claps) if (!c.fired) { c.fired = true; c.cancel(); }
    if (!this.alive) return;
    const left = this.bandSize;
    this.beatLen = BEAT0 * BEAT_SPEEDUP ** (4 - left);
    // 骆驼一惊：头往后一甩
    this.pBray = Math.max(this.pBray, 0.6);
    if (left === 0 && !this.enraged) this.enrage();
  }

  private member(part: BandPart): BandMusician | null {
    const m = this.band[SEATS.findIndex(s => s.part === part)];
    return m?.alive ? m : null;
  }

  /** 节拍：推进拍子，落拍时让鼓手敲、轮到的乐俑出招 */
  private conduct(dt: number): void {
    if (this.enraged || !this.bandMade) return;
    this.beatT += dt;
    const drum = this.member('drum');
    while (this.beatT >= this.beatLen) {
      this.beatT -= this.beatLen;
      this.beat++;
      const b = ((this.beat % 4) + 4) % 4;
      if (b === 0) this.nextBar();
      this.onBeat(b, drum);
    }
    const ph = this.beatT / this.beatLen;
    for (const m of this.band) if (m?.alive) m.phase = ph;
    this.tickPerformance(dt, ph);
    this.tickClaps(dt);
  }

  private nextBar(): void {
    this.bar++;
    this.endPerformance();
    const order: BandPart[] = ['pipa', 'bili', 'clapper'];
    const alive = order.map(p => this.member(p)).filter((m): m is BandMusician => !!m);
    // 每 REST_EVERY 小节歇一小节（乐队还齐的时候）；人越少歇得越少
    const rest = alive.length >= 2 && this.bar % REST_EVERY === REST_EVERY - 1;
    if (!alive.length || rest || this.distToPlayerXZ() > 42) { this.performer = null; return; }
    this.performer = alive[this.turnIdx++ % alive.length];
    this.performer.cast = 0.01;
  }

  private onBeat(b: number, drum: BandMusician | null): void {
    if (drum) {
      drum.pulse = 1;
      drum.hand = -drum.hand;
      const accent = b === 0 || b === 2 || this.bandSize === 1;
      this.ctx.audio.play(accent ? 'boss_slam' : 'land', { position: drum.getBodyCenter(_p), volume: accent ? 0.42 : 0.5, pitch: accent ? 1.7 : 0.8 });
      if (accent) this.drumRing();
    }
    // 别的乐俑也跟着点头
    for (const m of this.band) if (m?.alive && m !== drum && m !== this.performer) m.pulse = Math.max(m.pulse, 0.35);
    const p = this.performer;
    if (!p?.alive) return;
    switch (p.part) {
      case 'pipa':
        if (b === 0) { p.cast = 1; this.ctx.audio.play('pipa_roll', { position: p.getBodyCenter(_p), volume: 0.9 }); }
        if (b === 1 || b === 3) this.pluck(p, b === 3 ? 0.5 : 0);
        break;
      case 'bili':
        if (b === 0) this.raisePipe(p);
        if (b === 1) this.startBeam(p);
        break;
      case 'clapper':
        p.pulse = 1;
        if (b === 0 || b === 1) this.markClap(p, b + 2);
        break;
      default:
    }
  }

  /** 鼓手的音波：从骆驼脚下贴地扩散的一圈（跳过去 / 站上掩体躲） */
  private drumRing(): void {
    const y = this.position.y;
    this.hazards.wave({
      x: this.position.x, y, z: this.position.z, speed: RING_SPEED, maxRadius: RING_MAX, startRadius: 1.4 * this.sizeScale,
      damage: this.def.damage * RING_DAMAGE, color: C.ring, width: 0.7, height: 0.7, knockback: 4, dust: C.sand,
    });
    this.quake(0.12, 18, 0.18);
  }

  /** 琵琶：三道弦光扇形飞出（第二次错开半格） */
  private pluck(p: BandMusician, offset: number): void {
    p.pulse = 1;
    const from = p.instrument(new THREE.Vector3());
    this.playerChest(_t);
    const dx = _t.x - from.x, dz = _t.z - from.z, d = Math.hypot(dx, dz) || 1;
    const base = Math.atan2(dx, dz);
    for (let k = -1; k <= 1; k++) {
      const a = base + (k + offset * (k === 0 ? 0 : Math.sign(k))) * PIPA_FAN;
      _q.set(from.x + Math.sin(a) * d, _t.y, from.z + Math.cos(a) * d);
      this.shoot({ from, target: _q, speed: PIPA_SPEED, damage: this.def.damage * PIPA_DAMAGE, visual: 'bolt', color: C.string, radius: 0.24, scale: 1.4, lead: k === 0 ? 0.4 : 0 });
    }
    this.ctx.fx.burst(from, C.string, 8, 4, 0.3, 0.07, -1);
    this.ctx.audio.play('pipa_chord', { position: from, volume: 0.9, pitch: 1 + 0.06 * Math.sin(this.beat) });
  }

  /** 筚篥：抬管子瞄人（一拍的细瞄准线） */
  private raisePipe(p: BandMusician): void {
    p.cast = 1;
    const from = p.instrument(new THREE.Vector3());
    this.playerChest(_t);
    this.beamDir.subVectors(_t, from).normalize();
    this.aim = this.hazards.beam(C.beam, 0xe8fbff);
    this.ctx.audio.play('enemy_charge', { position: from, volume: 0.8, pitch: 1.35 });
  }

  private startBeam(p: BandMusician): void {
    this.hazards.releaseBeam(this.aim);
    this.aim = null;
    this.beam = this.hazards.beam(C.beam, 0xf4fdff);
    this.beamTick = 0;
    this.ctx.audio.play('shot_beam', { position: p.getBodyCenter(_p), volume: 0.7, pitch: 0.55 });
  }

  /** 拍板：在人脚下亮一个圈，beat 那一拍合板炸起 */
  private markClap(p: BandMusician, beat: number): void {
    const pl = this.ctx.player.position;
    const g = this.ctx.world.groundHeight(pl.x, pl.z, pl.y + 1);
    const y = Number.isFinite(g) && Math.abs(g - pl.y) < 2 ? g : pl.y;
    const lead = this.beat + (beat - (((this.beat % 4) + 4) % 4));
    const cancel = this.hazards.groundWarning(pl.x, y, pl.z, CLAP_RADIUS, this.beatLen * (lead - this.beat) - this.beatT, C.clap, 'hazard');
    this.claps.push({ x: pl.x, y, z: pl.z, beat: lead, boards: null, mat: null, t: 0, fired: false, cancel });
    this.ctx.audio.play('hit_armor', { position: p.getBodyCenter(_p), volume: 0.7, pitch: 1.45 });
  }

  /** 进行中的招式（每帧）：琵琶 / 筚篥的蓄放、筚篥的瞄准线和音柱、乐俑转身朝人 */
  private tickPerformance(dt: number, ph: number): void {
    const p = this.performer;
    for (const m of this.band) {
      if (!m?.alive) continue;
      if (m === p && p.part !== 'clapper') {
        // 出招的乐俑在坐垫上转过来朝人（相对座位朝外的方向）
        m.getBodyCenter(_p);
        const pl = this.ctx.player.position;
        const want = Math.atan2(pl.x - _p.x, pl.z - _p.z);
        _v.set(0, 0, 1).applyQuaternion(this.seatAnchor(m.seat)!.getWorldQuaternion(_quat));
        m.turnWant = wrapAngle(want - Math.atan2(_v.x, _v.z));
      } else m.turnWant = 0.12 * Math.sin(this.age * 0.6 + m.seat * 1.7);
      if (m !== p) m.cast = Math.max(0, m.cast - dt * 3);
    }
    if (!p?.alive) return;
    if (p.part === 'pipa') p.cast = Math.max(0, p.cast - dt * 0.6);
    if (p.part !== 'bili') return;
    const from = p.instrument(_a);
    this.playerChest(_t);
    _v.subVectors(_t, from).normalize();
    // 慢慢转向人（每秒最多 BILI_TURN 弧度）：侧着跑就甩得掉
    const ang = this.beamDir.angleTo(_v);
    if (ang > 1e-4) {
      const k = Math.min(1, (BILI_TURN * dt) / ang);
      this.beamDir.lerp(_v, k).normalize();
    }
    const hit = this.ctx.world.raycast(from, this.beamDir, BILI_RANGE);
    const len = hit ? hit.distance : BILI_RANGE;
    _b.copy(from).addScaledVector(this.beamDir, len);
    if (this.aim) {
      this.aim.set(from, _b, 0.025 + 0.02 * ph);
      this.aim.setOpacity(0.35 + 0.45 * ph);
      this.aim.flicker(0.6 + 0.4 * Math.sin(this.age * 30));
    }
    if (this.beam) {
      this.beam.set(from, _b, BILI_RADIUS * (0.85 + 0.15 * Math.sin(this.age * 40)));
      this.beam.flicker(0.8 + 0.2 * Math.sin(this.age * 23));
      p.cast = 1;
      if ((this.beamTick -= dt) <= 0 && this.hazards.segmentHitsPlayer(from, _b, BILI_RADIUS * 0.8)) {
        this.beamTick = BILI_TICK;
        this.hazards.hurt(BAND_CAMEL_DEF.damage * BILI_DAMAGE, 'none', from);
      }
      if (Math.random() < dt * 30) this.ctx.fx.burst(_b, C.beam, 2, 3, 0.3, 0.08, -1);
    }
  }

  private endPerformance(): void {
    this.hazards.releaseBeam(this.beam);
    this.hazards.releaseBeam(this.aim);
    this.beam = null;
    this.aim = null;
    if (this.performer) this.performer.cast = Math.min(this.performer.cast, 0.4);
    this.performer = null;
  }

  /** 拍板的圈：后一拍里地上冒出两块张开的大拍板，到拍点合上、原地炸起 */
  private tickClaps(dt: number): void {
    const toBeat = (c: PendingClap): number => (c.beat - this.beat) * this.beatLen - this.beatT;
    for (let i = this.claps.length - 1; i >= 0; i--) {
      const c = this.claps[i];
      const left = toBeat(c);
      if (!c.fired && left <= this.beatLen && !c.boards) this.raiseBoards(c);
      if (c.boards && c.mat) {
        const open = clamp01(left / this.beatLen);
        if (!c.fired) {
          c.boards.scale.setScalar(this.sizeScale * (0.5 + 0.5 * smooth(1 - open)));
          // 像一本书：两块板底下扎在一起，张开 ±40°，拍点「啪」地面对面合上
          const [l, r] = c.boards.children;
          l.rotation.x = 0.7 * open;
          r.rotation.x = -0.7 * open;
          c.mat.opacity = 0.75 * smooth(1 - open);
        } else {
          c.t += dt;
          c.mat.opacity = Math.max(0, 0.9 * (1 - c.t / 0.35));
          c.boards.position.y = c.y - c.t * 1.5;
        }
      }
      if (!c.fired && left <= 0) {
        c.fired = true;
        c.t = 0;
        if (this.member('clapper')) this.clap(c);
      }
      if (c.fired && (!c.boards || c.t >= 0.35)) {
        c.boards?.removeFromParent();
        c.mat?.dispose();
        this.claps.splice(i, 1);
      }
    }
  }

  private raiseBoards(c: PendingClap): void {
    boardGeo ??= new THREE.BoxGeometry(1.5, 2.3, 0.12).translate(0, 1.15, 0);
    const mat = new THREE.MeshBasicMaterial({ color: C.clap, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const g = new THREE.Group();
    for (const s of [1, -1]) {
      const pivot = new THREE.Group();
      const board = new THREE.Mesh(boardGeo, mat);
      board.position.z = s * 0.07;
      pivot.add(board);
      g.add(pivot);
    }
    g.position.set(c.x, c.y, c.z);
    // 板面朝着骆驼（从它那边看过来，两块板一前一后合上）
    g.rotation.y = Math.atan2(this.position.x - c.x, this.position.z - c.z);
    this.ctx.stageGroup.add(g);
    c.boards = g;
    c.mat = mat;
  }

  private clap(c: PendingClap): void {
    _p.set(c.x, c.y + 0.4, c.z);
    this.hazards.blast(c.x, c.y, c.z, CLAP_RADIUS, BAND_CAMEL_DEF.damage * CLAP_DAMAGE, { maxHeight: 1.6, knockUp: 7, knockback: 3 });
    this.ctx.fx.burst(_p, C.clap, 22, 7, 0.5, 0.12, 6);
    this.ctx.fx.burst(_p, C.gold, 12, 5, 0.4, 0.08, -1);
    this.ctx.fx.ring(_q.set(c.x, c.y + 0.08, c.z), CLAP_RADIUS * 1.15, C.clap, 0.35);
    this.ctx.audio.play('hit_armor', { position: _p, volume: 1, pitch: 1.2 });
    this.ctx.audio.play('explosion', { position: _p, volume: 0.45, pitch: 1.5 });
    this.quake(0.2, 14, 0.2);
  }

  private clearClaps(): void {
    for (const c of this.claps) { if (!c.fired) c.cancel(); c.boards?.removeFromParent(); c.mat?.dispose(); }
    this.claps.length = 0;
  }

  // ───────────── 行为 ─────────────

  protected override ai(dt: number): void {
    const rate = this.attackRate;
    this.stompCd -= dt * rate;
    this.brayCd -= dt;
    this.spitCd -= dt * rate;
    this.chargeCd -= dt * rate;
    this.conduct(dt);
    const d = this.distToPlayerXZ();
    this.glowTarget[0] = this.enraged ? 0.85 + 0.15 * Math.sin(this.age * 5) : 0;
    switch (this.state) {
      case 'walk': {
        const sp = this.speed * (this.enraged ? RAGE_SPEED : 1);
        if (this.enraged) {
          // 发狂：直冲着人来，够得着就啐、远一点就刨地冲
          if (this.chargeCd <= 0 && d >= CHARGE_RANGE[0] && d <= CHARGE_RANGE[1] && this.sees && this.requestAttack('heavy', 3)) { this.beginPaw(); break; }
          if (this.spitCd <= 0 && d >= SPIT_RANGE[0] && d <= SPIT_RANGE[1] && this.sees && this.requestAttack('ranged', 1.6)) { this.beginSpit(); break; }
          if (d < STOMP_RANGE && this.stompCd <= 0) { this.beginStomp(); break; }
          this.approachPlayer(sp, 3.5);
          this.faceMovement(2.2, dt);
          if (d < 6) this.facePlayer(2.4, dt);
          break;
        }
        if (d < STOMP_RANGE && this.stompCd <= 0 && this.requestAttack('melee', 1.2)) { this.beginStomp(); break; }
        if (this.brayCd <= 0 && d < 30) { this.setState('bray'); this.brayCd = this.ctx.rng.range(BRAY_EVERY[0], BRAY_EVERY[1]); this.ctx.audio.play('boss_roar', { position: this.position, volume: 0.65, pitch: 1.3 }); break; }
        // 不慌不忙：远了慢慢踱过去，近了横着踱步（让驼背上的乐队对着人）
        if (d > KEEP_RANGE[1] || !this.sees) this.approachPlayer(sp, KEEP_RANGE[1] - 1);
        else this.keepRange(KEEP_RANGE[0], KEEP_RANGE[1], sp * 0.8, 0.5);
        this.facePlayer(1.4, dt);
        break;
      }
      case 'bray':
        this.stopMoving();
        this.facePlayer(1.2, dt);
        if (this.stateTime >= BRAY_TIME) this.setState('walk');
        break;
      case 'stomp':
        this.stopMoving();
        this.facePlayer(3, dt);
        if (!this.stomped && this.stateTime >= STOMP_WINDUP) { this.stomped = true; this.stomp(); }
        if (this.stateTime >= STOMP_TIME) { this.releaseAttack(); this.setState('walk'); }
        break;
      case 'roar':
        this.stopMoving();
        if (this.stateTime >= ROAR_TIME) this.setState('walk');
        break;
      case 'spit':
        this.stopMoving();
        this.facePlayer(3, dt);
        if (!this.spat && this.stateTime >= SPIT_WINDUP) { this.spat = true; this.spit(); }
        if (this.stateTime >= SPIT_TIME) { this.releaseAttack(); this.setState('walk'); }
        break;
      case 'paw':
        this.stopMoving();
        this.facePlayer(2, dt);
        if (Math.random() < dt * 14) {
          this.localPoint(0.3, 0.05, 0.75, _p);
          this.ctx.fx.burst(_p, C.sand, 3, 3, 0.5, 0.25 * this.sizeScale, 5);
        }
        if (this.stateTime >= PAW_TIME) this.beginCharge();
        break;
      case 'charge': {
        const v = CHARGE_SPEED;
        this.desiredX = this.velocity.x = this.chargeDir.x * v;
        this.desiredZ = this.velocity.z = this.chargeDir.z * v;
        this.facing = Math.atan2(this.chargeDir.x, this.chargeDir.z);
        if (!this.chargeHit && d < 2.2 * this.sizeScale) {
          this.chargeHit = true;
          this.hazards.blast(this.position.x, this.position.y, this.position.z, 2.4 * this.sizeScale, BAND_CAMEL_DEF.damage * CHARGE_DAMAGE, { knockback: 12, knockUp: 5, maxHeight: 2.5 });
          this.ctx.audio.play('enemy_melee', { position: this.position, volume: 1, pitch: 0.6 });
        }
        if (Math.random() < dt * 20) {
          this.localPoint((Math.random() - 0.5) * 1.2, 0.1, -0.5, _p);
          this.ctx.fx.burst(_p, C.sand, 3, 3, 0.5, 0.3 * this.sizeScale, 5);
        }
        if (this.moveResult.hitWall && this.stateTime > 0.15) { this.crash(); break; }
        if (this.stateTime >= CHARGE_MAX) { this.endCharge(); }
        break;
      }
      case 'stumble':
        this.stopMoving();
        if (this.stateTime >= STUMBLE_TIME) { this.releaseAttack(); this.setState('walk'); }
        break;
      default:
        this.setState('walk');
    }
  }

  private beginStomp(): void {
    this.stomped = false;
    this.stompCd = this.ctx.rng.range(STOMP_COOLDOWN[0], STOMP_COOLDOWN[1]);
    this.setState('stomp');
    this.ctx.audio.play('telegraph', { position: this.position, volume: 0.6 });
  }

  /** 跺脚：前蹄一砸，脚下重击 + 一圈短音波 */
  private stomp(): void {
    this.localPoint(0.3, 0, 0.9, _p);
    const y = this.position.y;
    this.hazards.blast(_p.x, y, _p.z, STOMP_RADIUS * this.sizeScale, BAND_CAMEL_DEF.damage * STOMP_DAMAGE, { knockback: 8, knockUp: 5, maxHeight: 1.6 });
    this.hazards.wave({ x: _p.x, y, z: _p.z, speed: 9, maxRadius: 7, startRadius: 1, damage: BAND_CAMEL_DEF.damage * 0.4, color: C.ring, width: 0.7, height: 0.7, knockback: 4, dust: C.sand });
    this.ctx.fx.burst(_q.set(_p.x, y + 0.2, _p.z), C.sand, 26, 6, 0.8, 0.4 * this.sizeScale, 6);
    this.ctx.audio.play('boss_slam', { position: _p, volume: 0.8, pitch: 0.9 });
    this.quake(0.4, 22, 0.3);
  }

  private beginSpit(): void {
    this.spat = false;
    this.spitCd = this.ctx.rng.range(SPIT_COOLDOWN[0], SPIT_COOLDOWN[1]);
    this.setState('spit');
    this.ctx.audio.play('boss_roar', { position: this.position, volume: 0.5, pitch: 1.6 });
  }

  /** 啐釉浆：一团滚烫的釉抛到人脚下，落地一滩黏釉（站在里面烧人） */
  private spit(): void {
    const n = this.nativeBody;
    const head = n?.pose.bone('jaw') ?? this.headPart;
    head.getWorldPosition(_a);
    const pl = this.ctx.player.position;
    const g = this.ctx.world.groundHeight(pl.x, pl.z, pl.y + 1);
    _t.set(pl.x + this.ctx.player.velocity.x * 0.35, Number.isFinite(g) ? g : pl.y, pl.z + this.ctx.player.velocity.z * 0.35);
    const power = BAND_CAMEL_DEF.damage;
    this.hazards.groundWarning(_t.x, _t.y, _t.z, GLAZE_RADIUS, 0.9, C.glaze, 'hazard');
    this.shoot({
      from: _a, target: _t, speed: 16, gravity: 14, damage: power * SPIT_DAMAGE, visual: 'orb', color: C.glaze, radius: 0.4, scale: 2.2,
      explosionRadius: 1.6, element: 'fire',
    });
    // 落点那一滩：按飞行时间到点铺开（弹体撞到人或掩体提前炸的，那一滩照样铺在瞄的地方）
    const flight = Math.hypot(_t.x - _a.x, _t.z - _a.z) / 16;
    const x = _t.x, y = _t.y, z = _t.z;
    this.hazards.later(flight, () => {
      this.hazards.zone({ x, y, z, radius: GLAZE_RADIUS, duration: GLAZE_TIME, arm: 0.1, damage: power * GLAZE_DAMAGE, interval: 0.5, color: C.glaze, element: 'fire', embers: C.glazeHot });
      this.ctx.fx.burst(_p.set(x, y + 0.3, z), C.glaze, 18, 5, 0.6, 0.14, 12);
    });
    this.ctx.fx.burst(_a, C.glaze, 10, 4, 0.4, 0.1, 8);
  }

  private beginPaw(): void {
    this.chargeCd = this.ctx.rng.range(CHARGE_COOLDOWN[0], CHARGE_COOLDOWN[1]);
    this.setState('paw');
    const pl = this.ctx.player.position;
    this.chargeDir.set(pl.x - this.position.x, 0, pl.z - this.position.z).normalize();
    this.laneCancel = this.hazards.lineWarning(this.position.x, this.position.y, this.position.z, Math.atan2(this.chargeDir.x, this.chargeDir.z), CHARGE_SPEED * CHARGE_MAX, 1.4 * this.sizeScale, PAW_TIME, C.glaze);
    this.ctx.audio.play('boss_roar', { position: this.position, volume: 0.8, pitch: 1.1 });
  }

  private beginCharge(): void {
    this.chargeHit = false;
    this.accel = 60;
    this.setState('charge');
    this.ctx.audio.play('enemy_charge', { position: this.position, volume: 1, pitch: 0.7 });
  }

  private endCharge(): void {
    this.accel = 9;
    this.laneCancel?.();
    this.laneCancel = null;
    this.releaseAttack();
    this.setState('walk');
  }

  /** 冲锋撞墙：一个趔趄（这一下站着不动，空腔正好对着人） */
  private crash(): void {
    this.accel = 9;
    this.velocity.set(0, this.velocity.y, 0);
    this.laneCancel?.();
    this.laneCancel = null;
    this.localPoint(0, 1.6, 1.6, _p);
    this.ctx.fx.burst(_p, C.sand, 30, 6, 0.9, 0.4 * this.sizeScale, 8);
    this.ctx.fx.burst(_p, C.amber, 12, 5, 0.6, 0.12 * this.sizeScale, 16);
    this.ctx.audio.play('boss_slam', { position: _p, volume: 1, pitch: 0.7 });
    this.quake(0.5, 26, 0.35);
    this.setState('stumble');
  }

  /** 乐俑全没了：仰头长嘶，驼峰间的陶胎裂开、釉浆涌出来 */
  private enrage(): void {
    this.enraged = true;
    this.endPerformance();
    this.clearClaps();
    this.cancelAttack();
    this.releaseAttack();
    this.spitCd = 1.2;
    this.chargeCd = 2.5;
    this.setState('roar');
    this.coreCenter(_p);
    this.ctx.fx.burst(_p, C.glazeHot, 30, 6, 0.8, 0.14 * this.sizeScale, -1);
    for (const col of [C.amber, C.cream, C.green]) this.ctx.fx.burst(_p, col, 12, 6, 1, 0.14 * this.sizeScale, 18);
    this.ctx.audio.play('boss_roar', { position: this.position, volume: 1, pitch: 0.95 });
    this.ctx.audio.play('shield_break', { position: _p, volume: 0.9, pitch: 0.8 });
    this.quake(0.5, 30, 0.6);
  }

  private quake(strength: number, range: number, dur = 0.3): void {
    const k = clamp01(1 - this.distToPlayerXZ() / range);
    if (k > 0) this.ctx.fx.shake(strength * k, dur);
  }

  // ───────────── 打断 / 死亡 ─────────────

  protected override cancelAttack(): void {
    const st = this.state;
    if (st === 'charge' || st === 'paw') { this.laneCancel?.(); this.laneCancel = null; this.accel = 9; }
    if (st === 'stomp' || st === 'spit' || st === 'paw' || st === 'charge') this.setState('walk');
  }

  protected override onDeath(r: DamageResult): void {
    super.onDeath(r);
    this.endPerformance();
    this.clearClaps();
    this.hazards.clear();
    if (this.coreGlow) this.coreGlow.visible = false;
    for (const m of this.band) m?.expire();
    if (attackDirector.purging) return;
    // 陶胎崩开：三彩的碎片四散，釉浆淌一地
    const ctx = this.ctx, k = this.sizeScale, c = this.getBodyCenter(new THREE.Vector3());
    c.y += 0.6 * k;
    for (const col of [C.amber, C.cream, C.green, C.brown, C.red, C.blue]) ctx.fx.burst(c, col, 14, 8, 1.2, 0.18 * k, 18);
    ctx.fx.burst(c, C.glazeHot, 24, 7, 0.7, 0.14 * k, -1);
    ctx.fx.burst(c, C.sand, 30, 5, 1.2, 0.4 * k, 4);
    ctx.fx.ring(_q.copy(this.position).setY(this.position.y + 0.1), 6 * k, C.sand, 0.7);
    ctx.audio.play('shield_break', { position: c, volume: 1, pitch: 0.6 });
    ctx.audio.play('explosion', { position: c, volume: 0.7, pitch: 0.7 });
    this.quake(0.6, 30, 0.45);
  }

  protected override onDispose(): void {
    super.onDispose();
    this.endPerformance();
    this.clearClaps();
    this.hazards.clear();
    // 清场 / 换关：乐俑跟着收（不算击杀）
    for (const m of this.band) if (m?.alive) m.expire();
  }

  // ───────────── 姿态 ─────────────

  protected override pose(dt: number): void {
    const st = this.state;
    const k = (rate: number): number => 1 - Math.exp(-rate * dt);
    const stompU = st === 'stomp' ? this.stateTime / STOMP_WINDUP : 0;
    this.pStomp = mix(this.pStomp, st === 'stomp' ? (stompU < 1 ? smooth(stompU) : Math.max(0, 1 - (this.stateTime - STOMP_WINDUP) * 6)) : 0, k(st === 'stomp' ? 20 : 8));
    this.pRear = mix(this.pRear, st === 'roar' ? Math.sin(Math.PI * clamp01(this.stateTime / ROAR_TIME)) : st === 'paw' ? 0.35 : 0, k(6));
    this.pBray = mix(this.pBray, st === 'bray' || st === 'roar' ? 1 : 0, k(st === 'bray' || st === 'roar' ? 6 : 3));
    const spitU = st === 'spit' ? this.stateTime / SPIT_WINDUP : 0;
    this.pSpit = mix(this.pSpit, st === 'spit' ? (spitU < 1 ? -smooth(spitU) * 0.7 : 1) : 0, k(st === 'spit' && spitU >= 1 ? 26 : 9));
    this.pPaw = mix(this.pPaw, st === 'paw' ? 1 : 0, k(10));
    this.pCharge = mix(this.pCharge, st === 'charge' ? 1 : 0, k(8));
    this.pStumble = mix(this.pStumble, st === 'stumble' ? 1 : 0, k(st === 'stumble' ? 12 : 4));
    if (dt > 0) this.yawRate = mix(this.yawRate, wrapAngle(this.facing - this.lastFacing) / dt, k(10));
    this.lastFacing = this.facing;
    if (this.nativeBody) this.poseNative(this.nativeBody, dt);
    else this.poseBlockout();
    this.poseCore(dt);
  }

  private poseBlockout(): void {
    const amp = Math.min(1, Math.hypot(this.velocity.x, this.velocity.z) / Math.max(0.5, this.def.speed)), ph = this.walkPhase;
    this.bodyPart.rotation.set(-0.3 * this.pRear + 0.08 * this.pCharge, 0, 0.04 * Math.sin(ph) * amp);
    this.neckPart.rotation.x = 0.25 * this.pSpit - 0.15 * this.pBray + 0.2 * this.pCharge;
    this.headPart.rotation.x = -0.2 * this.pBray + 0.2 * this.pSpit;
    for (const [i, leg] of this.legParts.entries()) {
      const pace = i % 2 === 0 ? 0 : Math.PI;
      leg.rotation.x = Math.sin(ph + pace) * 0.35 * amp - (i === 0 ? 0.6 * this.pStomp : 0) - (i < 2 ? 0.5 * this.pRear : 0);
    }
  }

  /**
   * 美术骨骼动画（creature_rigs/SK_Elite_BandCamel.json）。模型空间：X = 骆驼左侧，Y = 上，Z = 前；绕 +X 正转 = 前倾（低头）。
   * - 步态：顺拐（左边前后腿一起迈、右边一起迈），身子随步子左右摇；每只脚触地时按「身体相对地面的速度 + 转身」反着划，脚不打滑。
   * - 脖子：天鹅颈，平时头微微点着拍子；驼叫 / 发狂长嘶时仰头张嘴；啐釉浆先往后一缩再往前一伸、下颌张开。
   * - 跺脚：左前蹄抬起再砸下；刨地：前腿交替刨、身子往后坐；冲锋：低头、脖子往前伸、步子跑开；踉跄：头一歪、身子一晃。
   * - 发狂长嘶：前半身抬起（人立一半），两条前腿蜷着。
   * 幅度压在 ROM 审查过的范围里（registry.toml 的 [assets.SK_Elite_BandCamel.rom]）。尾巴不动（陶的，尾根一动就扯）。
   */
  private poseNative(n: NativeBody, dt: number): void {
    const P = n.pose, s = this.sizeScale;
    P.reset();
    const sn = Math.sin(this.facing), cs = Math.cos(this.facing);
    const vx = (this.velocity.x * cs - this.velocity.z * sn) / s, vz = (this.velocity.x * sn + this.velocity.z * cs) / s;
    const yaw = THREE.MathUtils.clamp(this.yawRate, -2, 2);
    const measure = Math.hypot(vx, vz) + Math.abs(yaw) * 1.3 + 0.6 * this.pPaw;
    const moving = clamp01(measure / 0.3);
    const run = clamp01((Math.hypot(vx, vz) - 2.5) / 4);
    const duty = mix(GAIT_DUTY, 0.45, run), stride = mix(GAIT_STRIDE, 1.0, run);
    const freq = measure > 0.05 ? THREE.MathUtils.clamp((measure * duty) / stride, GAIT_FREQ[0], GAIT_FREQ[1]) : 0;
    this.gait = (this.gait + freq * dt) % 1;
    const ph = this.gait * Math.PI * 2;
    const stance = freq > 0 ? duty / freq : 0;
    const beat = this.enraged ? 0 : Math.sin(Math.PI * clamp01(this.beatT / this.beatLen)) ** 8;
    const rear = this.pRear, stomp = this.pStomp, bray = this.pBray, spit = this.pSpit, charge = this.pCharge, stumble = this.pStumble;
    // 身子：顺拐的左右摇、起伏；人立（前半身抬起）、冲锋前倾、踉跄一晃
    P.translate('hips', 0, 0.035 * moving * Math.abs(Math.sin(ph)) + 0.18 * rear - 0.05 * charge, -0.05 * rear);
    P.rotate('hips', AX, -0.3 * rear + 0.07 * charge + 0.05 * stomp + 0.06 * Math.sin(this.age * 9) * stumble);
    P.rotate('hips', AZ, 0.05 * Math.sin(ph) * moving + 0.1 * Math.sin(this.age * 5) * stumble);
    // 脖子和头：平时随拍子轻点；驼叫仰头张嘴；啐釉浆先缩后伸；冲锋低头前伸；踉跄歪头
    const nod = 0.04 * beat + 0.02 * Math.sin(this.age * 1.3);
    P.rotate('neck_1', AX, -0.1 * bray + 0.18 * Math.max(0, spit) - 0.1 * Math.max(0, -spit) + 0.15 * charge + 0.04 * Math.sin(ph * 2) * moving);
    P.rotate('neck_2', AX, -0.12 * bray + 0.15 * Math.max(0, spit) - 0.08 * Math.max(0, -spit) + 0.08 * charge + nod);
    P.rotate('head', AX, -0.15 * bray + 0.2 * Math.max(0, spit) - 0.1 * Math.max(0, -spit) + 0.1 * charge + nod);
    P.rotate('neck_1', AY, THREE.MathUtils.clamp(-yaw * 0.12, -0.15, 0.15) + 0.15 * Math.sin(this.age * 3) * stumble);
    P.rotate('head', AZ, 0.18 * stumble);
    P.rotate('jaw', AX, 0.22 * Math.max(bray, Math.max(0, spit)) + 0.08 * charge);
    // 腿：顺拐两组两骨 IK（左边前后一组、右边一组）
    for (const [i, leg] of LEGS.entries()) {
      const b1 = `leg_${leg.id}_1`, b2 = `leg_${leg.id}_2`, b3 = `foot_${leg.id}`;
      const rest = P.restPosition(b3);
      if (!rest) continue;
      const tgt = _legT[i];
      const fx = -vx + yaw * rest.z, fz = -vz - yaw * rest.x;
      let sx = fx * stance, sz = fz * stance;
      const sl = Math.hypot(sx, sz);
      if (sl > stride) { sx *= stride / sl; sz *= stride / sl; }
      const u = (this.gait + (leg.side > 0 ? 0 : 0.5)) % 1;
      if (moving > 0.4 && this.legU[i] > duty && u < duty) this.footfall(b3);
      this.legU[i] = u;
      let along: number, dy = 0;
      if (u < duty) along = u / duty - 0.5;
      else {
        const t = (u - duty) / (1 - duty);
        along = 0.5 - t * t * (3 - 2 * t);
        dy = Math.sin(t * Math.PI) * GAIT_LIFT * moving * (1 + run);
      }
      tgt.set(rest.x + sx * along, rest.y + dy, rest.z + sz * along);
      if (leg.front) {
        // 人立：两条前腿蜷起来离地；跺脚：左前蹄抬起再砸；刨地：前腿交替刨
        tgt.y += 0.75 * rear + (leg.id === 'FL' ? 0.55 * stomp : 0) + (this.pPaw * 0.3 * Math.max(0, Math.sin(this.age * 11 + (leg.side > 0 ? 0 : Math.PI))));
        tgt.z += 0.35 * rear + (leg.id === 'FL' ? 0.2 * stomp : 0) + 0.12 * this.pPaw * Math.sin(this.age * 11 + (leg.side > 0 ? 0 : Math.PI));
      } else tgt.z -= 0.1 * rear;
      P.twoBoneIK(b1, b2, b3, tgt, leg.front ? 1 - 0.6 * rear : 1);
    }
  }

  /** 空腔：发狂后台面那层发光壳脉动、上面一团光、往上冒釉滴 */
  private poseCore(dt: number): void {
    const on = this.alive && this.enraged ? 1 : 0;
    this.coreLevel = mix(this.coreLevel, on, 1 - Math.exp(-3 * dt));
    const pulse = 0.5 + 0.5 * Math.sin(this.age * 6);
    const shell = this.nativeBody?.glowShells?.Core ?? this.nativeBody?.glowShell ?? null;
    if (shell) shell.opacity = this.coreLevel * (0.6 + 0.4 * pulse);
    const g = this.coreGlow;
    if (!g) return;
    g.visible = this.coreLevel > 0.02;
    if (!g.visible) {
      if (this.plume) { this.hazards.releaseBeam(this.plume); this.plume = null; }
      return;
    }
    const anchor = this.coreBone ?? this.corePart;
    anchor.updateWorldMatrix(true, false);
    anchor.getWorldPosition(_p);
    _p.y += 0.25 * this.sizeScale;
    const world = _q.copy(_p);
    this.model.worldToLocal(_p);
    g.position.copy(_p);
    this.model.getWorldScale(_s);
    g.scale.setScalar(((2.0 + 0.5 * pulse) * this.sizeScale) / Math.max(1e-3, _s.x));
    (g.material as THREE.SpriteMaterial).opacity = this.coreLevel * (0.7 + 0.3 * pulse);
    // 釉浆光柱：从台面往上涌一米来高，一鼓一鼓的
    this.plume ??= this.hazards.beam(C.glaze, C.glazeHot);
    _a.copy(world).setY(world.y - 0.25 * this.sizeScale);
    _b.copy(_a).setY(_a.y + (0.9 + 0.35 * pulse) * this.sizeScale * this.coreLevel);
    this.plume.set(_a, _b, (0.16 + 0.06 * pulse) * this.sizeScale);
    this.plume.setOpacity(this.coreLevel);
    this.plume.flicker(0.75 + 0.25 * Math.sin(this.age * 17));
    // 釉滴往上冒、落回驼背
    this.plumeAcc += dt * this.coreLevel;
    if (this.plumeAcc > 0.05 && this.distToPlayerXZ() < 45) {
      this.plumeAcc = 0;
      _q.copy(world).setY(world.y + 0.6 * this.sizeScale);
      this.ctx.fx.burst(_q, Math.random() < 0.5 ? C.glaze : C.glazeHot, 3, 3.2, 0.8, 0.12 * this.sizeScale, 9);
    }
  }

  private footfall(bone: string): void {
    const b = this.nativeBody?.pose.bone(bone);
    if (!b || this.distToPlayerXZ() > 30) return;
    b.getWorldPosition(_p);
    _p.y = this.position.y + 0.05;
    this.ctx.fx.burst(_p, C.sand, 3, 1.8, 0.45, 0.2 * this.sizeScale, 5);
    if (bone.endsWith('L')) this.ctx.audio.play('footstep', { position: _p, volume: 0.45, pitch: 0.6 });
  }
}
