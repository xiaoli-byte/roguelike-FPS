/**
 * 铁甲将军（scarab_general，第一章精英）：推着「日丸」倒着走的大蜣螂。设计稿 docs/ch1-elites-bosses.md 第 1 节。
 * 旱魃走过戈壁掉下一团日火，一只蜣螂把它当粪球滚了起来，越滚越大；它自己也被烤成了一身黑铜甲。自大、倔、把丸当宝贝——丸离了身就慌。
 * 天生精英（rank: 'elite'）：身长约 3.3 米，日丸直径 2.9 米。
 *
 * 日丸是另一个实体（{@link SunBall}，和狐巫的冰壁同一套做法）：有自己的血，挡子弹、能被打爆；它的位移走敌人基类的重力和碰撞，
 * 所以推着走的时候会被墙和掩体挡住、蹬出去以后撞墙反弹。
 *
 * - 推丸（平时）：屁股朝人倒着走，后足蹬着丸往前推——丸在它和人之间，正面的子弹全打在丸上。被丸碾到重伤加击退；它转身时丸跟着甩，也碾人。
 * - 蹬丸（7–46 米）：前足撑地，后足一蹬，丸沿直线滚出去，撞墙和掩体反弹（先亮两段预警线：第一段和第一次反弹）。
 *   丸离身后它调头六条腿小跑着去捡——这一段没有丸挡着，背上的日斑朝着人，是主要的输出窗口。
 * - 振翅（贴身 5 米内）：鞘翅下的膜翅一振，扬沙把人推开（伤害很低）。绕到它身边的人吃这一下。
 * - 丸能打爆：丸挨够了打裂缝越来越亮，最后炸开（周围重伤）。炸的时候它在 6 米内就被掀翻，肚皮朝天蹬腿 3.2 秒，腹部是弱点；
 *   爬起来以后从沙里重新滚一个（6 秒，这段时间没有盾）。
 * - 半血骑丸：爬到丸顶上踩着丸满场追人（转弯慢，侧闪躲得开），丸过处留一道灼地；撞上墙或掩体它从丸上栽下来，四脚朝天。
 * - 弱点：背上的日斑（平时被丸和壳挡着，绕侧面或等它去捡丸）；翻倒时换成腹部。
 *
 * 状态机：push ⇄ kickWindup → kick → fetch → grab → push
 *         push → mount → ride → dismount → push；ride 撞墙 → flipped → getup → fetch
 *         丸被打爆 → flipped（离得近）/ reform（离得远）→ push
 */
import * as THREE from 'three';
import type { DamageResult, GameContext, SpawnOptions } from '../../core/types';
import { clamp01 } from '../../core/math';
import { EnemyBase, type ScaledEnemyDef } from '../EnemyBase';
import { StandardEnemy } from '../StandardEnemy';
import type { NativeBody } from '../../assets/NativeRig';
import { attackDirector } from '../AttackTokens';
import { blastPlayer, zonePlayer } from '../Hazards';
import { GroundDecal } from '../bosses/Visuals';
import { Geo, flat, joint, part } from '../Models';
import { rayCapsuleEnter, raySphereEnter, WEAKPOINT_WINDOW } from '../../combat/HitZone';

/** 日丸半径（米；不随精英缩放） */
export const BALL_R = 1.45;

export const SCARAB_GENERAL_DEF: ScaledEnemyDef = {
  id: 'scarab_general',
  name: '铁甲将军',
  // 天生精英：血、甲 × 2.6、体型 × 1.25、伤害 × 1.25 是基类按 rank 加的；这里写的是加之前的数。日丸另有自己的血
  hp: 820,
  armor: 180,
  speed: 2.6,
  radius: 1.0,
  height: 1.6,
  damage: 30,
  coins: [18, 26],
  essence: 6,
  headY: 1.38,
  headRadius: 0.22,
  knockbackResist: 1,
  color: 0x3a5aa8,
  scale: 0.88,
  rank: 'elite',
  affixExclusions: ['swift', 'shielded', 'volatile', 'frenzied'],
  weakBone: 'sun',
  role: 'heavy',
  placement: 'assault',
  groundOnly: true,
};

/** 日丸：铁甲将军推着的那颗丸（不算阵容，只由铁甲将军生成；图鉴不列） */
export const SUN_BALL_DEF: ScaledEnemyDef = {
  id: 'scarab_sun_ball',
  name: '日丸',
  hp: 560,
  speed: 0,
  radius: BALL_R,
  height: BALL_R * 2,
  damage: 0,
  coins: [0, 0],
  essence: 0,
  headY: BALL_R * 2 + 0.2,
  headRadius: 0.05,
  knockbackResist: 1,
  color: 0xffb040,
};
export const SUN_BALL_ID = SUN_BALL_DEF.id;

const C = {
  shell: 0x24386e, shellDark: 0x16203c, gold: 0xc89a3c, red: 0x9c2c22, green: 0x2f6a58, leg: 0x1c1c26,
  sun: 0xffc860, sunHot: 0xfff4c8, rock: 0x9a5c34, rockDark: 0x6a3c24, ember: 0xff8a2a, sand: 0xd8b888, warn: 0xff9a3c, scorch: 0xff6a1c,
};

/** 身体中心到丸面的距离（模型单位，乘体型）：后足刚好够得着丸 */
const ATTACH = 1.36;
const PUSH_TURN = 1.4;
/** 丸落后于它该在的位置多少米算「被挡住了」 */
const LAG_SOFT = 0.35;
const LAG_HARD = 0.9;
/** 蹬丸：距离、前摇、前摇里跟着人转的那一段占比和转速、出脚后收招、冷却、丸速 */
const KICK_RANGE = [7, 46] as const;
const KICK_WINDUP = 0.95;
const KICK_TRACK = 0.65;
const KICK_TURN = 2.3;
const KICK_RECOVER = 0.5;
const KICK_COOLDOWN = [5.5, 7.5] as const;
const KICK_SPEED = 19;
const KICK_LANE = [46, 20] as const;
/** 丸：反弹留几成速度、最多弹几次（之后很快停）、滚动减速、下坡加速、各状态碾人的伤害倍率和起算速度 */
const BOUNCE_KEEP = 0.72;
const MAX_BOUNCES = 3;
const ROLL_DRAG = 2.4;
const SLOPE_PULL = 7;
const CRUSH = { held: [0.9, 1.0], rolling: [1.4, 2.5], ridden: [1.2, 2.5] } as const;
const CRUSH_COOLDOWN = 0.9;
/** 丸炸开：半径、伤害倍率、把主人掀翻的距离 */
const BURST_RADIUS = 5.5;
const BURST_DAMAGE = 1.1;
const BURST_FLIP_RANGE = 6.5;
/** 去捡丸：速度倍率、多近算够着了、最多追多久（追不到就不要了，重新滚一个）、抓稳要多久 */
const FETCH_MULT = 2.5;
const FETCH_REACH = 0.9;
const FETCH_MAX = 10;
const GRAB_TIME = 0.4;
/** 翻倒、爬起、重新滚丸 */
const FLIP_TIME = 3.2;
const GETUP_TIME = 0.6;
const REFORM_TIME = 6;
const BELLY_RADIUS = 0.62;
/** 振翅：多近触发、抖翅多久出手、整段多久、推开的半径、伤害倍率、冷却 */
const BUZZ_RANGE = 5;
const BUZZ_TELL = 0.45;
const BUZZ_TIME = 0.9;
const BUZZ_RADIUS = 6.2;
const BUZZ_DAMAGE = 0.35;
const BUZZ_COOLDOWN = [6, 8] as const;
/** 骑丸：半血、爬上去 / 跳下来多久、最高速度、加速、转弯、最多骑多久、冷却、撞墙多快算栽下来、坐在丸顶往下沉多少 */
const RAGE_AT = 0.5;
const MOUNT_TIME = 0.9;
const DISMOUNT_TIME = 0.6;
const RIDE_SPEED = 9.5;
const RIDE_ACCEL = 5.5;
const RIDE_TURN = 1.5;
const RIDE_MAX = 9;
const RIDE_COOLDOWN = [8, 11] as const;
const RIDE_CRASH = 4.5;
const RIDE_SINK = 0.45;
/** 灼地：隔多远留一块、半径、留多久、每跳伤害倍率、多久一跳、最多几块 */
const SCORCH_STEP = 1.5;
const SCORCH_RADIUS = 1.25;
const SCORCH_LIFE = 4.5;
const SCORCH_DAMAGE = 0.18;
const SCORCH_TICK = 0.45;
const SCORCH_MAX = 16;
/** 步态：六条腿三角步。触地占比、步幅上限（模型单位）、抬脚高度、步频上下限 */
const GAIT_DUTY = 0.56;
const GAIT_STRIDE = 0.46;
const GAIT_LIFT = 0.16;
const GAIT_FREQ = [0.9, 4.4] as const;
const LEGS = [
  { id: 'FL', group: 0 }, { id: 'MR', group: 0 }, { id: 'HL', group: 0 },
  { id: 'FR', group: 1 }, { id: 'ML', group: 1 }, { id: 'HR', group: 1 },
] as const;

const AX = new THREE.Vector3(1, 0, 0);
const AY = new THREE.Vector3(0, 1, 0);
const AZ = new THREE.Vector3(0, 0, 1);
const _v = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Vector3();
const _t = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _h = new THREE.Vector3();
const _n = new THREE.Vector3();
const _legT = LEGS.map(() => new THREE.Vector3());
const _sc = new THREE.Vector3();
const _prev = new THREE.Vector3();
const _prevBody = new THREE.Vector3();
/** 日丸一小步最多被抬高多少（再高就是被台子 / 车斗的顶面推上去的，当撞墙处理） */
const BALL_MAX_RISE = 0.6;
/** 推丸找路：从想去的方向往两边试的偏角（弧度），先近后远 */
const STEER_OFFSETS = [0, 0.35, 0.7, 1.05, 1.4, 1.75, 2.1, 2.6, Math.PI] as const;

/**
 * 这一小步算不算「爬墙」：一下抬高超过 BALL_MAX_RISE，或者比走出去的水平距离还高（坡度 > 45°）。
 * 地形高度图在碰撞里只要每一小步抬高不超过台阶高就能走，所以再陡的雅丹石柱、洼地陡沿也会被一步步「走」上去——
 * 日丸滚不上去，铁甲将军推着丸也不该上去。
 */
function climbedWall(from: THREE.Vector3, to: THREE.Vector3): boolean {
  const rise = to.y - from.y;
  return rise > BALL_MAX_RISE || (rise > 0.12 && rise > Math.hypot(to.x - from.x, to.z - from.z));
}

/** (x, z) 处地形的下坡方向（水平单位向量，写进 out）；坡缓得看不出来时返回 false */
function slopeNormal(ctx: GameContext, x: number, z: number, y: number, out: THREE.Vector3): boolean {
  const w = ctx.world, e = 0.5, top = y + 4;
  const hx0 = w.groundHeight(x - e, z, top), hx1 = w.groundHeight(x + e, z, top);
  const hz0 = w.groundHeight(x, z - e, top), hz1 = w.groundHeight(x, z + e, top);
  if (![hx0, hx1, hz0, hz1].every(Number.isFinite)) return false;
  out.set(hx0 - hx1, 0, hz0 - hz1);
  if (out.lengthSq() < 0.04) return false;
  out.normalize();
  return true;
}
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const smooth = (t: number): number => { const x = clamp01(t); return x * x * (3 - 2 * x); };
const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

interface RayHit { distance: number; point: THREE.Vector3; normal: THREE.Vector3 }
interface WorldLike {
  raycast?(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): RayHit | null;
  overlapsBody?(x: number, y: number, z: number, halfW: number, height: number): unknown;
}

/** 丸沿 dir 滚出去会在多远撞上墙（丸心高度的一条射线；坡面、地面不算墙）。返回撞点距离（没撞上 = max），法线写进 outNormal（没撞上为 0） */
function wallAhead(ctx: GameContext, from: THREE.Vector3, dx: number, dz: number, max: number, outNormal: THREE.Vector3): number {
  outNormal.set(0, 0, 0);
  const world = ctx.world as unknown as WorldLike;
  if (!world.raycast) return max;
  const hit = world.raycast(_a.set(from.x, from.y + 0.9, from.z), _b.set(dx, 0, dz).normalize(), max);
  if (!hit || Math.abs(hit.normal.y) > 0.7) return hit ? Math.min(max, hit.distance) : max;
  outNormal.set(hit.normal.x, 0, hit.normal.z).normalize();
  return Math.min(max, hit.distance);
}

// ───────────── 日丸的模型：一团烤硬的赭色沙岩，裂缝里透金白的光 ─────────────

let ballGeo: THREE.BufferGeometry | null = null;
let ballTex: THREE.DataTexture | null = null;
let ballMatTemplate: THREE.MeshStandardMaterial | null = null;
let haloGeo: THREE.BufferGeometry | null = null;
let softDotTex: THREE.DataTexture | null = null;

/** 软圆点（中心白、往外平滑淡掉）：腹板弱点的辉光精灵用 */
function softDotTexture(): THREE.DataTexture {
  if (softDotTex) return softDotTex;
  const N = 64, data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const d = Math.min(1, Math.hypot(x + 0.5 - N / 2, y + 0.5 - N / 2) / (N / 2));
      const f = 1 - d, a = f * f * (3 - 2 * f);
      const i = (y * N + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = 255;
      data[i + 3] = Math.round(255 * a * (0.35 + 0.65 * f));
    }
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return (softDotTex = tex);
}

let wingTex: THREE.DataTexture | null = null;

/**
 * 膜翅：琥珀色半透明的膜，深褐色翅脉从翅根放射出去，前缘一根粗脉、中段一块翅痣、一道横脉。
 * 纹理坐标对应膜翅形状的 x 0..2.1、y -0.3..0.5（翅根在 (0, 0)）。
 */
function wingTexture(): THREE.DataTexture {
  if (wingTex) return wingTex;
  const W = 128, H = 64, data = new Uint8Array(W * H * 4);
  // 前缘：形状上沿那条贝塞尔，按列取高度
  const lead = new Float32Array(W);
  for (let i = 0; i <= 256; i++) {
    const t = i / 256, mt = 1 - t;
    const x = 3 * mt * mt * t * 0.5 + 3 * mt * t * t * 1.5 + t * t * t * 2.1;
    const y = 3 * mt * mt * t * 0.42 + 3 * mt * t * t * 0.5 + t * t * t * 0.12;
    const c = Math.min(W - 1, Math.round((x / 2.1) * (W - 1)));
    lead[c] = Math.max(lead[c], y);
  }
  for (let c = 1; c < W; c++) if (lead[c] === 0) lead[c] = lead[c - 1];
  const veins = [0.17, 0.08, -0.01, -0.09];
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      const x = (i / (W - 1)) * 2.1, y = (j / (H - 1)) * 0.8 - 0.3;
      const rho = Math.hypot(x, y), phi = Math.atan2(y, x);
      let vein = Math.exp(-(((lead[i] - y) / 0.045) ** 2));
      for (const a of veins) vein = Math.max(vein, Math.exp(-(((rho * (phi - a)) / 0.018) ** 2)));
      vein = Math.max(vein, 0.8 * Math.exp(-(((rho - 0.85) / 0.018) ** 2)) * (y < lead[i] ? 1 : 0));
      vein = Math.max(vein, 0.9 * Math.exp(-(((x - 1.25) / 0.16) ** 2 + ((y - lead[i] + 0.06) / 0.05) ** 2)));
      const k = x / 2.1, o = (j * W + i) * 4;
      data[o] = Math.round(mix(238 - 18 * k, 64, vein));
      data[o + 1] = Math.round(mix(184 + 24 * k, 38, vein));
      data[o + 2] = Math.round(mix(104 + 50 * k, 18, vein));
      data[o + 3] = Math.round(mix(130 - 55 * k, 235, vein));
    }
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return (wingTex = tex);
}

function ballGeometry(): THREE.BufferGeometry {
  if (ballGeo) return ballGeo;
  const g = new THREE.IcosahedronGeometry(BALL_R, 8);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    _v.fromBufferAttribute(pos, i).normalize();
    // 大块起伏 + 小坑：按方向算，重合的顶点挪得一样，面不会裂开
    const lump = Math.sin(_v.x * 5.1 + 1.3) * Math.sin(_v.y * 4.3 + 0.4) * Math.sin(_v.z * 5.7 + 2.1);
    const pit = Math.sin(_v.x * 13 + _v.y * 11) * Math.sin(_v.z * 15 + _v.x * 9) * Math.sin(_v.y * 17 + 0.7);
    _v.multiplyScalar(BALL_R * (1 + 0.035 * lump + 0.018 * pit));
    pos.setXYZ(i, _v.x, _v.y, _v.z);
  }
  g.computeVertexNormals();
  return (ballGeo = g);
}

/** 裂缝的发光贴图（经纬展开）：十几道带分叉的折线，芯亮、边上一圈暗红的晕 */
function crackTexture(): THREE.DataTexture {
  if (ballTex) return ballTex;
  const W = 1024, H = 512, S = 2, heat = new Float32Array(W * H);
  let seed = 20261205;
  const rnd = (): number => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const stamp = (cx: number, cy: number, r: number, a: number): void => {
    const R = Math.ceil(r);
    for (let dy = -R; dy <= R; dy++) {
      const y = Math.round(cy) + dy;
      if (y < 0 || y >= H) continue;
      for (let dx = -R; dx <= R; dx++) {
        const d = Math.hypot(dx, dy);
        if (d > r) continue;
        const x = ((Math.round(cx) + dx) % W + W) % W;
        const f = 1 - d / r, v = a * f * f * (3 - 2 * f);
        if (v > heat[y * W + x]) heat[y * W + x] = v;
      }
    }
  };
  const crack = (x: number, y: number, ang: number, len: number, wide: number, depth: number): void => {
    for (let i = 0; i < len; i++) {
      ang += (rnd() - 0.5) * 0.9;
      if (rnd() < 0.07) ang += (rnd() - 0.5) * 2.2;
      x += Math.cos(ang) * 1.5 * S;
      y += Math.sin(ang) * 1.1 * S;
      if (y < H * 0.08 || y > H * 0.92) return;
      const taper = Math.sin(Math.PI * (i + 0.5) / len);
      stamp(x, y, (wide * (0.6 + 0.6 * taper) + 4) * S, 0.3 * taper);
      stamp(x, y, wide * (0.45 + 0.55 * taper) * S, 1);
      if (depth < 2 && rnd() < 0.03) crack(x, y, ang + (rnd() < 0.5 ? 1 : -1) * (0.6 + rnd() * 0.7), len * 0.45, wide * 0.7, depth + 1);
    }
  };
  for (let c = 0; c < 22; c++) crack(rnd() * W, H * (0.14 + rnd() * 0.72), rnd() * Math.PI * 2, 50 + rnd() * 110, 1.5 + rnd() * 1.6, 0);
  const data = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const h = heat[i];
    data[i * 4] = Math.round(255 * Math.min(1, h * 1.25));
    data[i * 4 + 1] = Math.round(255 * h * (0.35 + 0.6 * h));
    data[i * 4 + 2] = Math.round(255 * h * h * 0.6);
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return (ballTex = tex);
}

function ballMaterial(): THREE.MeshStandardMaterial {
  return (ballMatTemplate ??= new THREE.MeshStandardMaterial({
    color: C.rock, roughness: 0.95, metalness: 0, flatShading: true, emissive: 0xffffff, emissiveMap: crackTexture(), emissiveIntensity: 1,
  }));
}

export type BallMode = 'forming' | 'held' | 'rolling' | 'ridden' | 'rest';

/**
 * 日丸。五种状态：forming（刚从沙里滚出来，还在长大，打不到）/ held（被主人推着，朝主人给的落点追）/ rolling（蹬出去了，自己滚、撞墙反弹）/
 * ridden（主人骑着，速度由主人给）/ rest（停着）。位移全走 EnemyBase 的重力和碰撞（想去哪儿只写速度），所以不穿墙、会下坡、会上矮台阶。
 * 被打爆：周围一圈爆炸，通知主人；主人死了：半秒后自己碎掉（不算击杀、不炸）。
 */
export class SunBall extends EnemyBase {
  owner: ScarabGeneral | null = null;
  mode: BallMode = 'rest';
  /** 主人的攻击力（碾人、爆炸按它算） */
  power = 30;
  /** 成形进度（forming：0.05..1，模型按它缩放） */
  form = 1;
  /** 主人写：蹬丸前摇、骑丸时裂缝更亮（0..1） */
  heat = 0;
  /** 这一帧撞墙前的速度（主人读完清零）和撞到的墙面法线 */
  bump = 0;
  readonly bumpNormal = new THREE.Vector3();
  bounces = 0;
  /** 滚动 / 被骑时的水平速度 */
  private readonly roll = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private spin!: THREE.Group;
  private halo!: THREE.Mesh;
  private haloMat: THREE.MeshBasicMaterial | null = null;
  private hitCd = 0;
  private dust = 0;
  private orphanLife = -1;
  private expired = false;
  private glow = 0;

  constructor(ctx: GameContext, opts: SpawnOptions) {
    super(ctx, SUN_BALL_DEF, opts);
    this.spawnDuration = 0.01;
    this.deathDuration = 0.3;
    this.accel = 240;
    // 3 米的丸滚得过路坎，滚不上摊位台子：洼地边上地面抬高一点，台面就只比脚下高 0.45 米了
    this.stepUp = 0.3;
    this.target.copy(this.position);
  }

  get untargetable(): boolean {
    return this.mode === 'forming';
  }

  override update(dt: number): void {
    const n = this.alive ? Math.max(1, Math.min(6, Math.ceil((Math.hypot(this.velocity.x, this.velocity.z) * dt) / 0.25))) : 1;
    for (let i = 0; i < n && !this.removed; i++) this.substep(dt / n);
  }

  /**
   * 走一小步。丸不上台、不上陡坡：碰撞的水平推出遇到三角面碰撞体 / 斜放的盒子时会沿顶面法线往上推，丸的碰撞盒又宽，
   * 顶着 1 米高的摊位台子、车斗推一下就整个被抬上去（卡进摊位棚子里）。一步抬高超过 BALL_MAX_RISE 就退回原处，
   * 当成撞了墙：墙面法线用射线取（取不到就用来的方向反过来），推丸的沿墙横挪、滚着的照常反弹。
   */
  private substep(dt: number): void {
    const lift = Math.max(0, this.velocity.y) * dt, wasGround = this.onGround;
    _prev.copy(this.position);
    super.update(dt);
    // 自己往上飞的那一点不算（被炸飞、坡上弹起）；多出来的抬高才是被台子推上去 / 爬了陡坡
    _q.copy(this.position);
    _q.y -= lift;
    if (!this.alive || !climbedWall(_prev, _q)) return;
    const dx = this.position.x - _prev.x, dz = this.position.z - _prev.z, d = Math.hypot(dx, dz);
    this.position.copy(_prev);
    this.velocity.y = Math.min(0, this.velocity.y);
    this.onGround = wasGround;
    const r = this.moveResult;
    r.hitWall = true;
    r.onGround = wasGround;
    if (d > 1e-4) {
      _q.set(_prev.x, _prev.y - 0.4, _prev.z);
      wallAhead(this.ctx, _q, dx / d, dz / d, BALL_R + 1.5, _n);
      if (_n.lengthSq() > 0) r.wallNormal.copy(_n);
      else if (slopeNormal(this.ctx, _prev.x + (dx / d) * 0.6, _prev.z + (dz / d) * 0.6, _prev.y, _n)) r.wallNormal.copy(_n);
      else r.wallNormal.set(-dx / d, 0, -dz / d);
    } else if (r.wallNormal.lengthSq() === 0) r.wallNormal.set(-Math.sign(this.velocity.x) || 1, 0, 0).normalize();
  }

  /** 这一帧被墙 / 掩体挡住了（推着顶墙时每帧都是）和挡住它的墙面朝向（轴向） */
  get blocked(): boolean {
    return this.moveResult.hitWall;
  }

  get wallNormal(): THREE.Vector3 {
    return this.moveResult.wallNormal;
  }

  get speedXZ(): number {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  center(out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.position.x, this.position.y + BALL_R * this.form, this.position.z);
  }

  override getBodyCenter(out: THREE.Vector3): THREE.Vector3 {
    return this.center(out);
  }

  protected override buildModel(): THREE.Object3D {
    const root = new THREE.Group();
    this.spin = new THREE.Group();
    this.spin.position.y = BALL_R;
    this.spin.rotation.set(0.6, 1.1, 0.3);
    root.add(this.spin);
    this.spin.add(new THREE.Mesh(ballGeometry(), ballMaterial()));
    haloGeo ??= new THREE.SphereGeometry(BALL_R * 1.08, 24, 16);
    this.halo = new THREE.Mesh(haloGeo, new THREE.MeshBasicMaterial({
      color: C.ember, transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, side: THREE.BackSide, depthWrite: false,
    }));
    this.spin.add(this.halo);
    return root;
  }

  override init(): void {
    super.init();
    this.halo.castShadow = false;
    this.haloMat = this.halo.material as THREE.MeshBasicMaterial;
  }

  // ── 主人用的接口 ──

  /** 被推着：每帧给落点 */
  hold(): void {
    this.mode = 'held';
    this.bounces = 0;
    this.bump = 0;
  }

  follow(x: number, z: number): void {
    this.target.set(x, this.position.y, z);
  }

  /** 丸离它该在的位置多远（held / forming） */
  get lag(): number {
    return Math.hypot(this.target.x - this.position.x, this.target.z - this.position.z);
  }

  launch(vx: number, vz: number): void {
    this.mode = 'rolling';
    this.roll.set(vx, 0, vz);
    this.bounces = 0;
    this.bump = 0;
    this.hitCd = 0;
  }

  /** 被骑着：每帧给速度 */
  drive(vx: number, vz: number): void {
    this.mode = 'ridden';
    this.roll.set(vx, 0, vz);
  }

  settle(): void {
    if (this.mode === 'forming') return;
    this.mode = 'rest';
    this.roll.set(0, 0, 0);
  }

  /** 主人死了 / 丸捡不回来：自己碎掉（不经过战斗结算，没有击杀事件、不炸） */
  expire(): void {
    if (!this.alive) return;
    this.expired = true;
    this.onKilled({ request: { base: 0, element: 'none', source: 'status' } } as unknown as DamageResult);
  }

  // ── 逐帧 ──

  protected override think(dt: number): void {
    this.facing = 0;
    this.hitCd -= dt;
    const o = this.owner;
    if (o && !o.alive && this.orphanLife < 0) this.orphanLife = 0.45 + Math.random() * 0.3;
    if (this.orphanLife >= 0 && (this.orphanLife -= dt) <= 0) { this.expire(); return; }
    const r = this.moveResult;
    let vx = 0, vz = 0;
    switch (this.mode) {
      case 'forming':
      case 'held': {
        const dx = this.target.x - this.position.x, dz = this.target.z - this.position.z, d = Math.hypot(dx, dz);
        if (d > 0.01) {
          const sp = Math.min(d / Math.max(dt, 1e-3), 9);
          vx = (dx / d) * sp;
          vz = (dz / d) * sp;
        }
        break;
      }
      case 'ridden': {
        const sp = Math.hypot(this.roll.x, this.roll.z);
        if (r.hitWall && sp > 1 && this.reflect(r.wallNormal, 0.3)) {
          // 骑着撞墙：记下撞之前的速度（主人据此栽下来），丸弹回去一点自己停
          this.bump = sp;
          this.mode = 'rolling';
          this.bounces = MAX_BOUNCES;
          this.thud(sp);
        }
        vx = this.roll.x;
        vz = this.roll.z;
        break;
      }
      case 'rolling': {
        let sp = Math.hypot(this.roll.x, this.roll.z);
        if (r.hitWall && sp > 0.5 && this.reflect(r.wallNormal, BOUNCE_KEEP)) {
          this.bounces++;
          this.bump = sp;
          this.thud(sp);
        }
        // 下坡滚得更快（驼队大营是洼地）
        const g = this.ctx.world.groundHeight.bind(this.ctx.world), y = this.position.y + 1;
        const hx = g(this.position.x + 0.8, this.position.z, y) - g(this.position.x - 0.8, this.position.z, y);
        const hz = g(this.position.x, this.position.z + 0.8, y) - g(this.position.x, this.position.z - 0.8, y);
        if (Number.isFinite(hx + hz) && Math.abs(hx) < 1 && Math.abs(hz) < 1) {
          this.roll.x -= (hx / 1.6) * SLOPE_PULL * dt;
          this.roll.z -= (hz / 1.6) * SLOPE_PULL * dt;
        }
        sp = Math.hypot(this.roll.x, this.roll.z);
        const slow = Math.max(0, sp - (this.bounces >= MAX_BOUNCES ? 10 : ROLL_DRAG) * dt);
        if (slow < 1.2) this.settle();
        else this.roll.multiplyScalar(slow / sp);
        vx = this.roll.x;
        vz = this.roll.z;
        break;
      }
      default:
    }
    this.velocity.x = this.desiredX = vx;
    this.velocity.z = this.desiredZ = vz;
    this.crushPlayer();
  }

  /** 速度沿墙面法线反射（移动碰撞给的法线是轴向的；斜墙另打一条射线取真法线），留 keep 成。朝着离开墙的方向时不动、返回 false */
  private reflect(axisNormal: THREE.Vector3, keep: number): boolean {
    const sp = Math.hypot(this.roll.x, this.roll.z);
    wallAhead(this.ctx, this.position, this.roll.x, this.roll.z, BALL_R + 1.2, _n);
    if (_n.lengthSq() < 0.5) _n.set(axisNormal.x, 0, axisNormal.z);
    if (_n.lengthSq() < 1e-6) return false;
    _n.normalize();
    const vn = this.roll.x * _n.x + this.roll.z * _n.z;
    if (vn >= -0.05 * sp) return false;
    this.roll.x -= 2 * vn * _n.x;
    this.roll.z -= 2 * vn * _n.z;
    this.roll.multiplyScalar(keep);
    this.bumpNormal.copy(_n);
    return true;
  }

  private thud(speed: number): void {
    const ctx = this.ctx, k = clamp01(speed / KICK_SPEED);
    this.center(_p).addScaledVector(this.bumpNormal, -BALL_R * 0.9);
    ctx.fx.burst(_p, C.sand, 14 + Math.round(16 * k), 6, 0.8, 0.3, 8);
    ctx.fx.burst(_p, C.rockDark, 8, 7, 0.7, 0.13, 18);
    ctx.fx.burst(_p, C.sunHot, 6, 5, 0.4, 0.1, -1);
    ctx.audio.play('boss_slam', { position: _p, volume: 0.5 + 0.5 * k, pitch: 0.85 });
    const d = Math.hypot(ctx.player.position.x - this.position.x, ctx.player.position.z - this.position.z);
    const near = clamp01(1 - d / 28);
    if (near > 0) ctx.fx.shake(0.5 * k * near, 0.25);
  }

  /** 丸滚着 / 被推着压到人：重伤加击退（同一个人 0.9 秒只压一次；站在丸顶上方的不算） */
  /** 刚碾过人（冷却里）：骑丸的这时候不往人那边拐，直冲过去 */
  get justCrushed(): boolean {
    return this.hitCd > 0;
  }

  private crushPlayer(): void {
    const ctx = this.ctx, pl = ctx.player, m = this.mode;
    if (!pl.alive || m === 'forming' || m === 'rest') return;
    const [mult, min] = CRUSH[m];
    const sp = this.speedXZ;
    if (sp < min) return;
    const dx = pl.position.x - this.position.x, dz = pl.position.z - this.position.z, d = Math.hypot(dx, dz);
    if (d > BALL_R * 0.92 + pl.radius || pl.position.y > this.position.y + BALL_R * 1.7 || pl.position.y + pl.height < this.position.y) return;
    if (dx * this.velocity.x + dz * this.velocity.z <= 0) return;
    // 往丸去向的侧面甩出去：丸比人快，往前撞飞的话丸追上来又从人身上碾一遍
    const side = dx * this.velocity.z - dz * this.velocity.x >= 0 ? 1 : -1;
    const sx = (this.velocity.z / sp) * side, sz = -(this.velocity.x / sp) * side;
    if (this.hitCd > 0) {
      // 冷却里又贴上了：不再扣血，但人不能陷进丸里——往旁边蹭开（只补到 7 m/s，不每帧叠加）
      const lateral = pl.velocity.x * sx + pl.velocity.z * sz;
      if (lateral < 7) pl.applyImpulse(_v.set(sx * (7 - lateral), 0, sz * (7 - lateral)));
      return;
    }
    this.hitCd = CRUSH_COOLDOWN;
    ctx.combat.damagePlayer(this.power * mult, 'none', this.owner?.alive ? this.owner : this, this.center(_p));
    const k = Math.min(13, 6 + sp * 0.5) * 0.6;
    pl.applyImpulse(_v.set((this.velocity.x / sp) * k + sx * 8, 5.5, (this.velocity.z / sp) * k + sz * 8));
    ctx.fx.burst(_q.set(pl.position.x, pl.position.y + 0.8, pl.position.z), C.sand, 12, 5, 0.6, 0.2, 8);
    ctx.audio.play('enemy_melee', { position: this.position, volume: 1, pitch: 0.6 });
  }

  protected override animate(dt: number): void {
    const f = Math.max(0.05, this.form);
    this.spin.scale.setScalar(f);
    this.spin.position.y = BALL_R * f;
    const sp = this.speedXZ;
    if (sp > 0.05) {
      // 纯滚动：角速度 = 上 × 速度 / 半径
      _v.set(this.velocity.z, 0, -this.velocity.x).normalize();
      this.spin.rotateOnWorldAxis(_v, (sp * dt) / (BALL_R * f));
      this.dust += sp * dt;
      if (this.dust > 0.7) {
        this.dust = 0;
        this.ctx.fx.burst(_p.set(this.position.x - (this.velocity.x / sp) * 0.5, this.position.y + 0.12, this.position.z - (this.velocity.z / sp) * 0.5), C.sand, sp > 6 ? 5 : 2, 1.6 + sp * 0.12, 0.6, 0.24, 4);
      }
    }
    // 裂缝：挨的打越多越亮，快炸的时候急促地闪；蹬丸前摇 / 骑丸时主人另外加热
    const hurt = 1 - this.hp / Math.max(1, this.maxHp);
    const pulse = hurt > 0.7 ? 0.25 * (0.5 + 0.5 * Math.sin(this.age * (10 + 24 * (hurt - 0.7)))) : 0.05 * Math.sin(this.age * 2.1);
    const want = clamp01(0.12 + 0.75 * hurt * hurt + 0.6 * this.heat + pulse) * clamp01(this.form * 1.2);
    this.glow += (want - this.glow) * (1 - Math.exp(-10 * dt));
    for (const m of this.flashMats) m.baseIntensity = 0.55 + 3.2 * this.glow;
    if (this.haloMat) this.haloMat.opacity = 0.04 + 0.34 * this.glow;
  }

  override raycastHit(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, out: { distance: number; headshot: boolean }): boolean {
    if (!this.alive || this.mode === 'forming') return false;
    const t = raySphereEnter(origin, dir, this.center(_h), BALL_R, maxDist);
    if (t < 0) return false;
    out.distance = t;
    out.headshot = false;
    return true;
  }

  protected override onHurt(r: DamageResult): void {
    if (r.killed || !(r.dealt > 0)) return;
    const at = r.request.point ?? this.center(_p);
    this.ctx.fx.burst(at, C.rockDark, 3, 4, 0.4, 0.08, 14);
    if (this.hp / Math.max(1, this.maxHp) < 0.3) this.ctx.fx.burst(at, C.sunHot, 2, 3, 0.3, 0.07, -1);
  }

  protected override onDeath(_r: DamageResult): void {
    const ctx = this.ctx, c = this.center(new THREE.Vector3()), o = this.owner;
    this.mode = 'rest';
    if (attackDirector.purging) return;
    if (this.expired) {
      // 没人管的丸：塌成一堆沙
      ctx.fx.burst(c, C.sand, 30, 4, 1.0, 0.34, 6);
      ctx.fx.burst(c, C.rockDark, 14, 4, 0.9, 0.16, 16);
      ctx.audio.play('land', { position: c, volume: 0.8, pitch: 0.6 });
      return;
    }
    ctx.fx.explosion(c, BURST_RADIUS, C.ember);
    ctx.fx.burst(c, C.sunHot, 40, 12, 0.7, 0.16, -1);
    for (const col of [C.rock, C.rockDark, C.rock]) ctx.fx.burst(c, col, 18, 11, 1.1, 0.24, 20);
    ctx.fx.ring(_q.set(c.x, this.position.y + 0.1, c.z), BURST_RADIUS * 1.2, C.ember, 0.5);
    ctx.audio.play('explosion', { position: c, volume: 1, pitch: 0.7 });
    blastPlayer(ctx, c, BURST_RADIUS, this.power * BURST_DAMAGE, 'fire', o?.alive ? o : null, 0.5, 0.7, 9);
    o?.onBallBurst(c);
  }

  protected override animateDeath(t: number): void {
    this.velocity.set(0, 0, 0);
    this.model.scale.setScalar(Math.max(0.01, this.sizeScale * (1 - t)));
  }
}

// ───────────── 铁甲将军 ─────────────

interface ScorchPatch { decal: GroundDecal; x: number; y: number; z: number; t: number }

export class ScarabGeneral extends StandardEnemy {
  private ball: SunBall | null = null;
  private ballMade = false;
  private kickCd: number;
  private buzzCd = 2.5;
  private rideCd = 0;
  private enraged = false;
  private windTime = 1;
  private stuck = 0;
  private sidestep = 0;
  /**
   * 丸顶着墙时沿墙往哪边挪（+1 / -1，沿 (-n.z, n.x)）。不用基类的 strafeSign：那个是绕人横移用的，基类会定时随机翻它。
   * 换过边以后认定这一边走一阵（strafeLock，不然一离开夹角又被几何方向拉回去）；sideDir = 换边那一下退出去的方向
   */
  private slideSign = 1;
  private strafeLock = 0;
  private readonly sideDir = new THREE.Vector3();
  /** 推丸找路：按丸的体积试出来的方向（steerOk = 试到了），每 0.12 秒重试；steerSide = 上次往哪边偏（下次先试这边，免得左右来回摆） */
  private readonly steer = new THREE.Vector3();
  private steerOk = false;
  private steerT = 0;
  private steerSide = 1;
  /** 绕丸：要往背后那一侧推的时候，先绕着丸走到对面去（蜣螂换方向就是这么干的）；circleCd = 绕完歇一会儿再判 */
  private readonly circleDir = new THREE.Vector3();
  private circleCd = 0;
  /** 绕丸往哪边绕（0 = 还没定，按近的那边）；半秒挪不到 0.2 米就换另一边绕（被摊位、车挡住了） */
  private circleSign = 0;
  private circleT = 0;
  private readonly circleRef = new THREE.Vector3();
  /** 推丸的走向：丸到人的导航路径（从丸出发），每半秒重算 */
  private readonly pushPath: THREE.Vector3[] = [];
  private pushPathT = 0;
  private pushPathIdx = 0;
  private readonly heading = new THREE.Vector3();
  /** 卡住判定：每 2 秒看一次净位移和这段时间里丸顶着墙的时长（来回抖的不算在挪） */
  private progT = 0;
  private progWall = 0;
  private readonly progRef = new THREE.Vector3(NaN, 0, 0);
  /** 振翅进行到第几秒（-1 = 没在振） */
  private buzzT = -1;
  private buzzed = false;
  private lane1: GroundDecal | null = null;
  private lane2: GroundDecal | null = null;
  private readonly kickDir = new THREE.Vector3(0, 0, -1);
  /** 骑丸：行进方向、当前速度、丸顶上的位置、上下丸的进度（0 = 在地上，1 = 在丸顶）和它在地上的那一头 */
  private rideYaw = 0;
  private rideSpeed = 0;
  private seatK = 0;
  private seatRate = 0;
  private readonly seatTop = new THREE.Vector3();
  private readonly seatGround = new THREE.Vector3();
  private scorchAcc = 0;
  private scorchTick = 0;
  private readonly scorch: ScorchPatch[] = [];
  private stopScorch: (() => void) | null = null;
  private told = 0;
  /** 下一次搓丸要多久：丸被打爆以后要从沙里重新滚一整个（REFORM_TIME），捡不回来扔掉重搓的只要一下 */
  private reformTime = 1.2;
  // 姿态参数（平滑后）
  private pPush = 0;
  private pWind = 0;
  private pKick = 0;
  private pFlip = 0;
  private pRide = 0;
  private pBuzz = 0;
  private pKnead = 0;
  private gait = 0;
  private lastFacing = 0;
  private yawRate = 0;
  private readonly legU = [0, 0, 0, 0, 0, 0];
  private sunBone: THREE.Object3D | null = null;
  private bellyBone: THREE.Object3D | null = null;
  private restHeadRadius = 0;
  private wings: THREE.Group | null = null;
  private wingMat: THREE.MeshBasicMaterial | null = null;
  /** 四脚朝天时腹板上那团脉动的暖光（弱点在这儿） */
  private bellyGlow: THREE.Sprite | null = null;
  private bellyLevel = 0;
  // 白模
  private body!: THREE.Object3D;
  private headPart!: THREE.Object3D;
  private sunPart!: THREE.Object3D;
  private bellyPart!: THREE.Object3D;
  private readonly legParts: THREE.Object3D[] = [];

  constructor(ctx: GameContext, opts: SpawnOptions) {
    super(ctx, SCARAB_GENERAL_DEF, opts);
    this.state = 'push';
    this.kickCd = ctx.rng.range(2.2, 3.2);
    this.accel = 16;
    const pl = ctx.player?.position;
    if (pl) this.facing = Math.atan2(this.position.x - pl.x, this.position.z - pl.z);
    this.lastFacing = this.facing;
  }

  /** 蜣螂的甲壳：挨打不后仰 */
  override get superArmor(): boolean {
    return true;
  }

  /** 肚皮朝天（腹部是弱点） */
  get flipped(): boolean {
    return this.state === 'flipped';
  }

  /** 骑在丸上 */
  get riding(): boolean {
    return this.state === 'ride' || this.state === 'mount';
  }

  get sunBall(): SunBall | null {
    return this.ball?.alive ? this.ball : null;
  }

  // ───────────── 模型（白模兜底：美术没载到时的样子） ─────────────

  protected override buildModel(): THREE.Object3D {
    const root = new THREE.Group();
    const shell = flat(C.shell, { rough: 0.5 }), gold = flat(C.gold, { rough: 0.5 }), red = flat(C.red), leg = flat(C.leg), green = flat(C.green);
    const body = joint(root, 0, 0.8, 0);
    this.body = body;
    part(body, Geo.ico(0.82, 1), shell, 0, 0.12, -0.45).scale.set(1, 0.85, 1.25);
    part(body, Geo.box(1.4, 0.5, 0.7), green, 0, 0.2, 0.42);
    part(body, Geo.box(1.5, 0.28, 2.2), flat(C.shellDark), 0, -0.3, 0);
    part(body, Geo.box(0.08, 0.06, 1.6), gold, 0, 0.82, -0.5);
    this.sunPart = joint(body, 0, 0.58, 0.24);
    this.glowPart(this.sunPart, Geo.box(0.34, 0.08, 0.34), C.sun, C.sunHot, 0, 0, 0);
    this.bellyPart = joint(body, 0, -0.42, -0.15);
    this.headPart = joint(body, 0, -0.06, 0.78);
    part(this.headPart, Geo.box(1.3, 0.12, 0.8), red, 0, 0.16, 0.3);
    part(this.headPart, Geo.box(0.6, 0.3, 0.5), leg, 0, -0.1, 0.25);
    for (const [x, z] of [[0.6, 0.48], [0.8, -0.03], [0.55, -0.76]] as const) {
      for (const s of [1, -1]) {
        const j = joint(root, s * x, 0.68, z);
        part(j, Geo.box(0.2, 0.72, 0.2, 'top'), leg, s * 0.22, 0, z * 0.5).rotation.z = s * 0.5;
        part(j, Geo.box(0.34, 0.1, 0.4), gold, s * 0.44, -0.63, z * 0.6);
        this.legParts.push(j);
      }
    }
    this.setHeadAnchor(this.sunPart, 0, 0, 0);
    return root;
  }

  protected override afterInit(): void {
    const n = this.nativeBody;
    this.sunBone = n?.pose.bone('sun') ?? null;
    this.bellyBone = n?.pose.bone('belly') ?? null;
    this.restHeadRadius = this.headRadius;
    if (n) this.sunPart.visible = false;
    this.weakToSun();
    // 膜翅（振翅时从鞘翅下面抖出来的两片）：模型的鞘翅不开合，这一下用两片带翅脉的半透明薄翅做
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.bezierCurveTo(0.5, 0.42, 1.5, 0.5, 2.1, 0.12);
    shape.bezierCurveTo(1.7, -0.28, 0.6, -0.3, 0, 0);
    const geo = new THREE.ShapeGeometry(shape, 8);
    // 半透明的琥珀色膜带深色翅脉（加法混合的淡色在晴天沙地上看不见）；ShapeGeometry 的 UV 就是形状坐标，换算到 0..1
    const tex = wingTexture();
    tex.repeat.set(1 / 2.1, 1 / 0.8);
    tex.offset.set(0, 0.3 / 0.8);
    this.wingMat = this.ownMaterial(new THREE.MeshBasicMaterial({
      map: tex, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false,
    }));
    this.wings = new THREE.Group();
    for (const s of [1, -1]) {
      const pivot = new THREE.Group();
      // 鞘翅后缘的接缝（甲壳顶 1.6，两侧往下收）
      pivot.position.set(s * 0.62, 1.3, -0.45);
      const m = new THREE.Mesh(geo, this.wingMat);
      m.rotation.x = -Math.PI / 2;
      m.scale.set(s, 1, 1);
      m.castShadow = false;
      pivot.add(m);
      this.wings.add(pivot);
    }
    this.wings.visible = false;
    this.model.add(this.wings);
    const glow = new THREE.Sprite(this.ownMaterial(new THREE.SpriteMaterial({
      map: softDotTexture(), color: C.sun, transparent: true, opacity: 0, depthWrite: false,
      blending: THREE.AdditiveBlending, toneMapped: false,
    })));
    glow.visible = false;
    glow.renderOrder = 4;
    this.model.add(glow);
    this.bellyGlow = glow;
  }

  private weakToSun(): void {
    if (this.nativeBody && this.sunBone) this.setHeadAnchor(this.sunBone, 0, 0, 0);
    else this.setHeadAnchor(this.sunPart, 0, 0, 0);
    if (this.restHeadRadius > 0) this.headRadius = this.restHeadRadius;
  }

  private weakToBelly(): void {
    if (this.nativeBody && this.bellyBone) this.setHeadAnchor(this.bellyBone, 0, 0, 0);
    else this.setHeadAnchor(this.bellyPart, 0, 0, 0);
    this.headRadius = BELLY_RADIUS * this.sizeScale;
  }

  /** 命中体：沿身体长轴的一根横胶囊（蜣螂又宽又扁，基类的竖胶囊罩不住头甲和腹尖）+ 弱点球 */
  override raycastHit(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, out: { distance: number; headshot: boolean }): boolean {
    if (!this.alive) return false;
    if (this.age < this.spawnDuration) return super.raycastHit(origin, dir, maxDist, out);
    const s = this.sizeScale;
    this.getHeadCenter(_h);
    const th = raySphereEnter(origin, dir, _h, this.headRadius, maxDist);
    const tb = rayCapsuleEnter(origin, dir, this.localPoint(0, 0.82, -0.85, _a), this.localPoint(0, 0.78, 0.8, _b), 0.72 * s, maxDist);
    const bodyOk = tb >= 0;
    if (th >= 0 && (!bodyOk || th <= tb)) {
      out.distance = th;
      out.headshot = true;
      return true;
    }
    if (!bodyOk) return false;
    out.distance = tb;
    out.headshot = th >= 0 && th < tb + WEAKPOINT_WINDOW;
    return true;
  }

  override update(dt: number): void {
    // 推着丸 / 捡丸的时候不上陡坡、不被台子顶面推上去（同 SunBall.substep）；上下丸、翻倒被掀起来的不管
    const guard = this.alive && this.onGround && this.seatK === 0 && this.state !== 'flipped' && this.age >= this.spawnDuration;
    if (guard) _prevBody.copy(this.position);
    super.update(dt);
    if (guard && this.alive && this.seatK === 0 && this.state !== 'flipped' && climbedWall(_prevBody, this.position)) {
      this.position.copy(_prevBody);
      this.velocity.x = 0;
      this.velocity.z = 0;
      this.root.position.copy(this.position);
    }
    if (!this.alive || this.age >= this.spawnDuration || this.entering) return;
    // 出场：屁股朝人，丸跟着身子一起从沙里长出来
    const pl = this.ctx.player.position;
    this.facing = this.lastFacing = Math.atan2(this.position.x - pl.x, this.position.z - pl.z);
    this.root.rotation.y = this.facing;
    if (!this.ballMade && this.age > 0.05) this.makeBall(0.05, false);
    const b = this.sunBall;
    if (b) {
      b.form = Math.max(0.05, smooth(this.age / this.spawnDuration));
      b.follow(b.position.x, b.position.z);
    }
  }

  // ───────────── 丸 ─────────────

  /** 丸心该在的位置离身体中心多远（丸还在长的时候按它当前的大小） */
  private reach(form = 1): number {
    return ATTACH * this.sizeScale + BALL_R * form;
  }

  /**
   * 在屁股后面滚一个丸（按长成后的大小找一块站得下的空地；anyAngle = 正后方不行就往两边、往前找）。找不到返回 null。
   * 丸生出来就在那块地上长，不跟着身子挪；它自己走过去贴着（attachTo）。
   */
  private makeBall(form: number, anyAngle: boolean): SunBall | null {
    const world = this.ctx.world as unknown as WorldLike, d = this.reach(1);
    let found = false;
    for (const off of anyAngle ? [0, 0.7, -0.7, 1.5, -1.5, 2.4, -2.4, Math.PI] : [0]) {
      const a = this.facing + Math.PI + off;
      const x = this.position.x + Math.sin(a) * d, z = this.position.z + Math.cos(a) * d;
      const gy = this.ctx.world.groundHeight(x, z, this.position.y + 1.5);
      if (!Number.isFinite(gy) || Math.abs(gy - this.position.y) > 1) continue;
      if (world.overlapsBody?.(x, gy + 0.35, z, BALL_R * 0.85, BALL_R * 2 - 0.4)) continue;
      _p.set(x, gy, z);
      found = true;
      break;
    }
    this.ballMade = true;
    if (!found) return null;
    const e = this.ctx.enemies?.spawn?.(SUN_BALL_ID, { position: _p.clone(), level: this.level });
    if (!(e instanceof SunBall)) return null;
    e.owner = this;
    e.power = this.def.damage * this.damageMult;
    e.mode = 'forming';
    e.form = form;
    e.follow(_p.x, _p.z);
    return (this.ball = e);
  }

  /** 走到丸旁边、屁股对着丸（丸不动，长大的时候也不动）。贴好了返回 true */
  private attachTo(ball: SunBall, dt: number, turn: number): boolean {
    ball.follow(ball.position.x, ball.position.z);
    const bx = this.position.x - ball.position.x, bz = this.position.z - ball.position.z, bd = Math.hypot(bx, bz) || 1e-3;
    const yaw = Math.atan2(bx, bz), gap = bd - this.reach(ball.form);
    this.turnTo(yaw, turn, dt);
    if (Math.abs(gap) > 0.15) {
      const sg = gap > 0 ? -1 : 1;
      this.setMove((bx / bd) * sg, (bz / bd) * sg, this.speed * Math.min(1.6, 0.4 + Math.abs(gap)));
    } else this.stopMoving();
    return Math.abs(gap) < 0.35 && Math.abs(wrapAngle(yaw - this.facing)) < 0.3;
  }

  /**
   * 推丸往哪个方向走（单位向量，写进 out）：丸到人宽度够、直线不被挡（丸心和两侧各偏 1 米三条线）就直着推；
   * 不然沿导航网格的路径推——从丸出发算，丸前 1.6 米以内的路点跳过。摊位、木箱、残车扎堆的地方靠这个绕过去，
   * 光靠「顶墙沿墙滑」会在两样东西的夹角里来回顶。
   */
  private pushHeading(ball: SunBall, pl: THREE.Vector3, dt: number, out: THREE.Vector3): THREE.Vector3 {
    const bx = ball.position.x, bz = ball.position.z;
    this.pushPathT -= dt;
    if (this.pushPathT <= 0) {
      this.pushPathT = 0.5;
      this.pushPathIdx = 0;
      _p.set(bx, ball.position.y, bz);
      if (this.wideLaneClear(ball, pl) || !this.ctx.nav.findPath(_p, pl, this.pushPath)) this.pushPath.length = 0;
    }
    const path = this.pushPath;
    while (this.pushPathIdx < path.length - 1 && Math.hypot(path[this.pushPathIdx].x - bx, path[this.pushPathIdx].z - bz) < 1.6) this.pushPathIdx++;
    const wp = path.length ? path[this.pushPathIdx] : pl;
    out.set(wp.x - bx, 0, wp.z - bz);
    if (out.lengthSq() < 1e-4) out.set(pl.x - bx, 0, pl.z - bz);
    if (out.lengthSq() < 1e-6) out.set(-Math.sin(this.facing), 0, -Math.cos(this.facing));
    return out.normalize();
  }

  /**
   * 丸能不能往 (dx, dz) 滚 dist 米：沿途每 0.7 米把丸的碰撞盒放下去试一次——碰到东西不行；地面一步抬高超过 0.45 米（陡坡、雅丹、台子）
   * 或者一下掉下去 1.5 米以上也不行。
   */
  private ballFits(ball: SunBall, dx: number, dz: number, dist: number): boolean {
    const world = this.ctx.world as unknown as WorldLike;
    const hw = BALL_R * 0.85, h = BALL_R * 2;
    let y = ball.position.y;
    for (let t = 0.7; t <= dist + 1e-3; t += 0.7) {
      const x = ball.position.x + dx * t, z = ball.position.z + dz * t;
      const gy = this.ctx.world.groundHeight(x, z, y + 0.5, hw * 0.5);
      if (!Number.isFinite(gy) || gy - y > 0.45 || y - gy > 1.5) return false;
      if (world.overlapsBody?.(x, gy + 0.06, z, hw, h)) return false;
      y = gy;
    }
    return true;
  }

  /**
   * 推丸往哪儿走：从想去的方向（want）开始往两边按 STEER_OFFSETS 试，第一个丸放得下的方向写进 out。
   * 上次往哪边偏，这次同样的偏角先试那一边。都放不下返回 false（交给顶墙沿墙滑 / 卡住换边兜底）。
   */
  private steerBall(ball: SunBall, want: THREE.Vector3, out: THREE.Vector3): boolean {
    const base = Math.atan2(want.x, want.z);
    // 上次的方向还走得通就别急着换，只有偏角小 0.3 以上的新方向才换过去（不然丸动一点就在两个方向之间来回摆）
    let keep = Infinity;
    if (this.steerOk && this.ballFits(ball, out.x, out.z, 2.8)) keep = Math.abs(wrapAngle(Math.atan2(out.x, out.z) - base));
    for (const off of STEER_OFFSETS) {
      if (off > keep - 0.3) return true;
      for (const sign of off === 0 || off === Math.PI ? [1] : [this.steerSide, -this.steerSide]) {
        const a = base + off * sign, dx = Math.sin(a), dz = Math.cos(a);
        if (!this.ballFits(ball, dx, dz, 2.8)) continue;
        if (off > 0 && off < Math.PI) this.steerSide = sign;
        out.set(dx, 0, dz);
        return true;
      }
    }
    return false;
  }

  /** 丸到人：丸心一条、两侧各偏 1 米一条，离地 0.6 米，都不被挡才算能直着推过去 */
  private wideLaneClear(ball: SunBall, pl: THREE.Vector3): boolean {
    const dx0 = pl.x - ball.position.x, dz0 = pl.z - ball.position.z, d = Math.hypot(dx0, dz0);
    if (d < 1e-3) return true;
    const ux = dx0 / d, uz = dz0 / d, y = ball.position.y + 0.6;
    for (const side of [0, 1, -1]) {
      _a.set(ball.position.x + uz * side, y, ball.position.z - ux * side);
      _b.set(pl.x + uz * side, Math.max(y, pl.y + 0.6), pl.z - ux * side);
      if (this.ctx.world.segmentBlocked(_a, _b)) return false;
    }
    return true;
  }

  /**
   * 骑丸之前看一眼：丸到人那条路上至少空出 min(人距, 10) 米——丸心两根（低 / 高）、两边各偏 0.9 米一根，
   * 丸有将近 3 米宽，只看中间一根会擦着车角上去。不然刚爬上去就撞车栽下来，白白送一次翻倒。
   */
  private rideLaneClear(ball: SunBall, px: number, pz: number): boolean {
    const dx0 = px - ball.position.x, dz0 = pz - ball.position.z, d = Math.hypot(dx0, dz0);
    if (d < 1e-3) return false;
    const dx = dx0 / d, dz = dz0 / d, need = Math.min(d, 10), y = Math.min(this.position.y, ball.position.y);
    for (const [side, h] of [[0, 0.45], [0, 1.3], [0.9, 0.6], [-0.9, 0.6]] as const) {
      _q.set(ball.position.x + dz * side, y + h - 0.9, ball.position.z - dx * side);
      // 打在坡上的不算（洼地的坡丸滚得上去）：只有墙面（wallAhead 给了水平法线）才挡
      if (wallAhead(this.ctx, _q, dx, dz, need + 0.5, _n) < need && _n.lengthSq() > 0) return false;
    }
    // 也不往高处骑：路上地面抬起来超过 0.9 米（洼地的边、台子）丸冲上去就是一头撞上，骑丸只在洼底跑
    for (let t = 1.5; t < need; t += 1.5) {
      const gy = this.ctx.world.groundHeight(ball.position.x + dx * t, ball.position.z + dz * t, ball.position.y + 3);
      if (Number.isFinite(gy) && gy - ball.position.y > 0.9) return false;
    }
    return true;
  }

  /** 丸往屁股后面蹬出去，前面至少 6 米没墙（贴地和齐腰各打一条，从它脚下的地面量起；丸正顶着那个方向的墙也不行） */
  private kickLaneClear(ball: SunBall): boolean {
    const dx = -Math.sin(this.facing), dz = -Math.cos(this.facing), n = ball.wallNormal;
    if (ball.blocked && n.x * dx + n.z * dz < -0.3) return false;
    for (const h of [0.45, 1.3]) {
      _q.set(ball.position.x, this.position.y + h - 0.9, ball.position.z);
      if (wallAhead(this.ctx, _q, dx, dz, 7, _n) < 6) return false;
    }
    return true;
  }

  /** 推着丸走：想走的速度 (vx, vz)，再加上「丸跟不上（顶着墙、转身甩不动）就退回到丸前面」的那一份——身子不往丸里拱 */
  private moveWithBall(ball: SunBall, vx: number, vz: number): void {
    if (ball.lag > 0.2) {
      const d = this.reach();
      vx += (ball.position.x - (this.position.x - Math.sin(this.facing) * d)) * 9;
      vz += (ball.position.z - (this.position.z - Math.cos(this.facing) * d)) * 9;
    }
    const vl = Math.hypot(vx, vz);
    if (vl > 0.05) this.setMove(vx, vz, Math.min(vl, this.speed * 2.5));
    else this.stopMoving();
  }

  /** 丸的落点：屁股后面 */
  private placeBall(b: SunBall): void {
    const d = this.reach(b.form);
    b.follow(this.position.x - Math.sin(this.facing) * d, this.position.z - Math.cos(this.facing) * d);
  }

  /** 丸被打爆了（SunBall 调）：离得近就被掀翻，离得远就慌了——回去重新滚一个 */
  onBallBurst(at: THREE.Vector3): void {
    this.ball = null;
    if (!this.alive) return;
    this.reformTime = REFORM_TIME;
    const near = Math.hypot(at.x - this.position.x, at.z - this.position.z) < BURST_FLIP_RANGE;
    this.hideLanes();
    this.releaseAttack();
    if (near || this.seatK > 0.01) {
      // 爆炸把它掀起来：往背离爆心的方向翻出去
      _v.set(this.position.x - at.x, 0, this.position.z - at.z);
      if (_v.lengthSq() > 0.01 && this.seatK <= 0.01) this.velocity.addScaledVector(_v.normalize(), 5).setY(6);
      this.flip();
    } else if (this.state !== 'flipped' && this.state !== 'getup') {
      this.setState('reform');
      this.ctx.audio.play('enemy_alert', { position: this.position, volume: 1, pitch: 0.7 });
      this.tell(1, '日丸炸了——铁甲将军得从沙里重新滚一个，这段时间它没有盾');
    }
  }

  private tell(bit: number, text: string): void {
    if (this.told & (1 << bit)) return;
    this.told |= 1 << bit;
    this.ctx.ui?.toast?.(text, '#ffd27a');
  }

  // ───────────── 行为 ─────────────

  protected override ai(dt: number): void {
    const rate = this.attackRate;
    this.kickCd -= dt * rate;
    this.buzzCd -= dt * rate;
    this.rideCd -= dt;
    if (this.ball && !this.ball.alive) this.ball = null;
    const ball = this.ball, pl = this.ctx.player.position;
    if (!this.enraged && this.hp / this.maxHp < RAGE_AT) this.enrage();
    this.tickBuzz(dt);
    const dxp = pl.x - this.position.x, dzp = pl.z - this.position.z, dp = Math.hypot(dxp, dzp) || 1e-3;
    const away = Math.atan2(-dxp, -dzp);
    this.glowTarget[0] = (this.enraged ? 0.5 : 0.2) + 0.08 * Math.sin(this.age * 2.4);
    switch (this.state) {
      case 'push': {
        if (!ball) {
          // 还没有丸（出场走的是跃下 / 生成被挡了）：现滚一个
          this.setState('reform');
          break;
        }
        if (ball.mode !== 'held') { ball.form = 1; ball.hold(); }
        this.placeBall(ball);
        const lag = ball.lag, free = clamp01(1 - (lag - LAG_SOFT) / (LAG_HARD - LAG_SOFT));
        const rear = -(dxp * Math.sin(this.facing) + dzp * Math.cos(this.facing)) / dp;
        // 丸顶在墙 / 货车 / 矮墙上（推不动）：记下墙面朝向，下面贴着墙横着挪
        const wall = ball.blocked ? ball.wallNormal : null;
        // 卡住 = 两秒里丸大半时间顶着墙、身子净挪不到 1.2 米（沿墙滑走了的不算；在台子和木箱的夹角里来回抖的算）
        if (!Number.isFinite(this.progRef.x)) this.progRef.copy(this.position);
        this.progT += dt;
        if (wall) this.progWall += dt;
        if (this.progT >= 2) {
          const moved = Math.hypot(this.position.x - this.progRef.x, this.position.z - this.progRef.z);
          this.stuck = this.progWall > 1.1 && moved < 1.2 ? 2 : 0;
          this.progT = 0;
          this.progWall = 0;
          this.progRef.copy(this.position);
        }
        if (this.buzzT < 0) {
          if (this.enraged && !wall && this.rideCd <= 0 && lag < LAG_SOFT && dp > 6 && this.rideLaneClear(ball, pl.x, pl.z) && this.requestAttack('heavy', MOUNT_TIME + 2)) { this.beginMount(); break; }
          const range = dp >= KICK_RANGE[0] && dp <= KICK_RANGE[1];
          // 丸前面几米就是墙的不蹬（蹬出去当场弹回来，白丢了盾）
          if (this.kickCd <= 0 && range && rear > 0.7 && this.sees && lag < LAG_SOFT * 1.5 && this.kickLaneClear(ball) && this.requestAttack('heavy', 3)) { this.beginKick(); break; }
        }
        // 墙角里横挪也挪不动：换一边，先往那边退几步
        this.strafeLock -= dt;
        if (this.stuck > 1.5 && this.sidestep <= 0 && wall) {
          this.progRef.copy(this.position);
          this.progT = 0;
          this.progWall = 0;
          this.sidestep = 1.2;
          this.stuck = 0;
          this.slideSign = -this.slideSign;
          this.strafeLock = 4;
          // 往新的那一边沿墙退，带一点离墙
          this.sideDir.set(-wall.z * this.slideSign + wall.x * 0.5, 0, wall.x * this.slideSign + wall.z * 0.5).normalize();
        }
        if (this.sidestep > 0) {
          this.sidestep -= dt;
          this.moveWithBall(ball, this.sideDir.x * this.speed, this.sideDir.z * this.speed);
          break;
        }
        const want = this.pushHeading(ball, pl, dt, this.heading);
        this.steerT -= dt;
        if (this.steerT <= 0) {
          this.steerT = 0.12;
          this.steerOk = this.steerBall(ball, want, this.steer);
        }
        const h = this.steerOk ? this.steer : want;
        // 屁股对着要去的方向（绕障碍的时候不一定正对着人）
        const back = -(h.x * Math.sin(this.facing) + h.z * Math.cos(this.facing));
        // 丸得往身子这一侧滚（和现在的推向差 70° 以上）：原地硬拧丸会卡在墙边甩不过来，先绕着丸走到对面去
        this.circleCd -= dt;
        if (this.steerOk && back < 0.35 && this.circleCd <= 0 && this.buzzT < 0) {
          this.circleDir.copy(h);
          this.circleSign = 0;
          this.circleT = 0;
          this.circleRef.copy(this.position);
          this.setState('circle');
          break;
        }
        this.turnTo(Math.atan2(-h.x, -h.z), PUSH_TURN * (wall ? 0.5 : 0.35 + 0.65 * free), dt);
        let mx = h.x, mz = h.z, k = free;
        if (wall && !this.steerOk) {
          // 顶着墙、四下也试不出放得下丸的方向：沿墙走。往哪边先看几何（朝人的方向在墙面上偏哪边），夹角里卡住换过边以后照换过的那边走一阵
          const vn = mx * wall.x + mz * wall.z;
          if (vn < 0) {
            const tx = -wall.z, tz = wall.x, side = mx * tx + mz * tz;
            if (this.strafeLock <= 0 && Math.abs(side) > 0.05) this.slideSign = side > 0 ? 1 : -1;
            mx = tx * this.slideSign;
            mz = tz * this.slideSign;
          }
          k = 0.8;
        }
        // 屁股对准了才推；丸快碰到人就不再往前拱（让丸去碾，别整只穿过去）
        const stop = this.reach() + BALL_R * 0.4;
        let vx = 0, vz = 0;
        if (back > 0.55 && dp > stop && this.buzzT < 0) {
          const sp = this.speed * back * k * (this.enraged ? 1.25 : 1);
          vx = mx * sp;
          vz = mz * sp;
        }
        this.moveWithBall(ball, vx, vz);
        break;
      }
      case 'circle': {
        // 丸原地放着，六条腿横着绕它走，走到「屁股朝着要推的方向」那一边；一边被挡住换另一边，5 秒还没绕到也回去接着推
        if (!ball) { this.stopMoving(); this.setState('reform'); break; }
        ball.follow(ball.position.x, ball.position.z);
        const R = this.reach() + 0.1;
        const th = Math.atan2(this.position.x - ball.position.x, this.position.z - ball.position.z);
        const goal = Math.atan2(-this.circleDir.x, -this.circleDir.z);
        let d = wrapAngle(goal - th);
        if (this.circleSign === 0) this.circleSign = d >= 0 ? 1 : -1;
        // 被挡住了就换另一边绕（走远的那一圈）
        this.circleT += dt;
        if (this.circleT >= 0.5) {
          if (Math.hypot(this.position.x - this.circleRef.x, this.position.z - this.circleRef.z) < 0.2 && Math.abs(d) > 0.3) this.circleSign = -this.circleSign;
          this.circleT = 0;
          this.circleRef.copy(this.position);
        }
        if (Math.sign(d) !== this.circleSign && Math.abs(d) > 0.2) d = d + this.circleSign * Math.PI * 2;
        const na = th + Math.sign(d) * Math.min(Math.abs(d), ((this.speed * 1.3) / R) * dt * 3);
        const tx = ball.position.x + Math.sin(na) * R, tz = ball.position.z + Math.cos(na) * R;
        const gx = tx - this.position.x, gz = tz - this.position.z;
        if (Math.hypot(gx, gz) > 0.05) this.setMove(gx, gz, Math.min(this.speed * 1.3, Math.hypot(gx, gz) * 6));
        else this.stopMoving();
        this.turnTo(th, 4.5, dt);
        if ((Math.abs(d) < 0.2 && Math.abs(wrapAngle(th - this.facing)) < 0.35) || this.stateTime > 5) {
          this.stopMoving();
          ball.hold();
          this.circleCd = 1.5;
          this.steerT = 0;
          this.setState('push');
        }
        break;
      }
      case 'kickWindup': {
        if (!ball) { this.stopMoving(); this.hideLanes(); this.releaseAttack(); this.setState('reform'); break; }
        this.placeBall(ball);
        this.moveWithBall(ball, 0, 0);
        const t = clamp01(this.stateTime / this.windTime);
        // 前六成半还跟着人转，之后方向定死（给人往旁边闪的时间）
        if (t < KICK_TRACK) {
          this.turnTo(away, KICK_TURN, dt);
          this.aimKick(ball);
        }
        ball.heat = t;
        this.glowTarget[0] = 0.4 + 0.6 * t;
        for (const l of [this.lane1, this.lane2]) if (l) { l.fill = t; l.opacity = 0.3 + 0.5 * t; }
        if (this.stateTime >= this.windTime) this.kick(ball);
        break;
      }
      case 'kick':
        this.stopMoving();
        if (this.stateTime >= KICK_RECOVER) {
          this.releaseAttack();
          this.kickCd = this.ctx.rng.range(KICK_COOLDOWN[0], KICK_COOLDOWN[1]) * (this.enraged ? 0.8 : 1);
          this.setState('fetch');
          this.tell(0, '丸离了身，铁甲将军得跑去捡——趁现在打它背上的日斑');
        }
        break;
      case 'fetch': {
        if (!ball) { this.setState('reform'); break; }
        ball.heat = Math.max(0, ball.heat - dt * 2);
        const bd = Math.hypot(ball.position.x - this.position.x, ball.position.z - this.position.z);
        const slow = ball.mode === 'rest' || ball.speedXZ < 5;
        if (bd < this.reach() + FETCH_REACH && slow) { ball.settle(); this.setState('grab'); break; }
        if (this.stateTime > FETCH_MAX) { ball.expire(); this.ball = null; this.reformTime = 1.2; this.setState('reform'); break; }
        this.navigate(ball.position, this.speed * FETCH_MULT * (this.enraged ? 1.15 : 1), this.reach() * 0.9);
        this.faceMovement(6, dt);
        break;
      }
      case 'grab': {
        if (!ball) { this.stopMoving(); this.setState('reform'); break; }
        const ready = this.attachTo(ball, dt, 6);
        if ((ready && this.stateTime >= GRAB_TIME) || this.stateTime > 3) {
          this.stopMoving();
          ball.hold();
          this.stuck = 0;
          this.kickCd = Math.max(this.kickCd, 1.2);
          this.setState('push');
        }
        break;
      }
      case 'reform': {
        if (!ball) {
          this.stopMoving();
          this.turnTo(away, 0.8, dt);
          if (this.stateTime > 0.5 && !this.makeBall(0.08, true)) this.stateTime = -1.5;
          break;
        }
        // 第一次（出场没赶上）滚得快；被打爆之后的那一个要滚足 6 秒
        const total = this.reformTime;
        ball.form = Math.max(ball.form, clamp01(0.08 + 0.92 * ((this.stateTime - 0.5) / total)));
        this.attachTo(ball, dt, 2.5);
        if (Math.random() < dt * 14) {
          const a = Math.random() * Math.PI * 2, rr = BALL_R * ball.form + 0.5;
          this.ctx.fx.burst(_p.set(ball.position.x + Math.cos(a) * rr, ball.position.y + 0.15, ball.position.z + Math.sin(a) * rr), C.sand, 3, 2.4, 0.6, 0.26, -2);
        }
        if (ball.form >= 1) {
          this.stopMoving();
          ball.hold();
          this.setState('push');
          this.ctx.audio.play('enemy_alert', { position: this.position, volume: 0.9, pitch: 0.8 });
        }
        break;
      }
      case 'flipped':
        this.stopMoving();
        if (this.stateTime >= FLIP_TIME) {
          this.weakToSun();
          this.setState('getup');
        }
        break;
      case 'getup':
        this.stopMoving();
        if (this.stateTime >= GETUP_TIME) this.setState(ball ? 'fetch' : 'reform');
        break;
      case 'mount':
        this.stopMoving();
        if (!ball) { this.fallOff(); break; }
        ball.drive(0, 0);
        ball.heat = Math.min(1, ball.heat + dt);
        this.turnTo(Math.atan2(dxp, dzp), 4, dt);
        if (this.seatK >= 0.995) {
          this.rideYaw = this.facing;
          this.rideSpeed = 0;
          this.scorchAcc = 0;
          this.setState('ride');
        }
        break;
      case 'ride': {
        this.stopMoving();
        if (!ball) { this.fallOff(); break; }
        if (ball.mode !== 'ridden' || ball.bump > RIDE_CRASH) { this.crash(ball); break; }
        ball.bump = 0;
        ball.heat = 1;
        this.glowTarget[0] = 1;
        // 追人：转弯慢，侧闪躲得开；离得近了更难拐
        const bx = pl.x - ball.position.x, bz = pl.z - ball.position.z;
        const dy = wrapAngle(Math.atan2(bx, bz) - this.rideYaw);
        // 刚碾过人收不住，直冲一段
        if (!ball.justCrushed) this.rideYaw += THREE.MathUtils.clamp(dy, -RIDE_TURN * dt, RIDE_TURN * dt);
        this.rideSpeed = Math.min(RIDE_SPEED, this.rideSpeed + RIDE_ACCEL * dt);
        ball.drive(Math.sin(this.rideYaw) * this.rideSpeed, Math.cos(this.rideYaw) * this.rideSpeed);
        this.facing = this.rideYaw;
        this.layScorch(ball, dt);
        if (this.stateTime > RIDE_MAX) this.beginDismount(ball, bx, bz);
        break;
      }
      case 'dismount':
        this.stopMoving();
        if (!ball) { this.fallOff(); break; }
        this.turnTo(Math.atan2(this.seatGround.x - ball.position.x, this.seatGround.z - ball.position.z), 6, dt);
        if (this.seatK <= 0.005) {
          this.releaseAttack();
          this.rideCd = this.ctx.rng.range(RIDE_COOLDOWN[0], RIDE_COOLDOWN[1]);
          ball.heat = 0;
          ball.hold();
          this.setState('push');
        }
        break;
      default:
        // 玩家倒下又起来（idle）之类：丸还在就去捡，不在就重新滚
        this.setState(ball ? 'fetch' : 'reform');
    }
  }

  private turnTo(yaw: number, rate: number, dt: number): void {
    this.facing += THREE.MathUtils.clamp(wrapAngle(yaw - this.facing), -rate * dt, rate * dt);
  }

  private groundAt(x: number, z: number, near: number): number {
    const g = this.ctx.world.groundHeight(x, z, near + 1.5);
    return Number.isFinite(g) && Math.abs(g - near) < 3 ? g : near;
  }

  private quake(strength: number, range: number, dur = 0.3): void {
    const k = clamp01(1 - this.distToPlayerXZ() / range);
    if (k > 0) this.ctx.fx.shake(strength * k, dur);
  }

  private hideLanes(): void {
    this.lane1?.release();
    this.lane1 = null;
    this.lane2?.release();
    this.lane2 = null;
  }

  private enrage(): void {
    this.enraged = true;
    this.rideCd = 1.5;
    this.getBodyCenter(_p);
    this.ctx.audio.play('boss_roar', { position: _p, volume: 0.9, pitch: 0.8 });
    this.ctx.fx.burst(_p, C.sun, 30, 7, 1.0, 0.12 * this.sizeScale, -2);
    this.ctx.fx.ring(_q.copy(this.position).setY(this.position.y + 0.1), 7, C.ember, 0.7);
    this.quake(0.5, 30, 0.5);
  }

  // ── 蹬丸 ──

  private beginKick(): void {
    this.windTime = this.windupFrac(KICK_WINDUP, 0.6);
    this.setState('kickWindup');
    this.hideLanes();
    this.lane1 = GroundDecal.acquire(this.ctx.stageGroup, C.warn);
    this.lane2 = GroundDecal.acquire(this.ctx.stageGroup, C.warn);
    if (this.ball) this.aimKick(this.ball);
    this.ctx.audio.play('telegraph', { position: this.position, volume: 0.9, pitch: 0.55 });
    this.ctx.audio.play('enemy_charge', { position: this.position, volume: 0.8, pitch: 0.6 });
  }

  /** 丸的去向 = 从身体指向丸；预警画两段：出脚到第一堵墙、第一次反弹之后 */
  private aimKick(ball: SunBall): void {
    const dir = this.kickDir.set(-Math.sin(this.facing), 0, -Math.cos(this.facing));
    const from = ball.position, half = BALL_R * 0.85;
    const d1 = wallAhead(this.ctx, from, dir.x, dir.z, KICK_LANE[0], _n);
    this.lane1?.rect(from.x, from.y, from.z, Math.atan2(dir.x, dir.z), d1, half);
    if (!this.lane2) return;
    if (_n.lengthSq() < 0.5) { this.lane2.rect(from.x, from.y - 50, from.z, 0, 0.1, 0.1); return; }
    // 丸心停在离墙一个半径的地方，从那里沿反射方向再走一段
    const stop = Math.max(0, d1 - half);
    const hx = from.x + dir.x * stop, hz = from.z + dir.z * stop;
    const vn = dir.x * _n.x + dir.z * _n.z;
    const rx = dir.x - 2 * vn * _n.x, rz = dir.z - 2 * vn * _n.z;
    _q.set(hx, this.groundAt(hx, hz, from.y), hz);
    const d2 = wallAhead(this.ctx, _q, rx, rz, KICK_LANE[1], _t);
    this.lane2.rect(hx, _q.y, hz, Math.atan2(rx, rz), d2, half);
  }

  private kick(ball: SunBall): void {
    const ctx = this.ctx, dir = this.kickDir;
    this.setState('kick');
    this.hideLanes();
    ball.launch(dir.x * KICK_SPEED, dir.z * KICK_SPEED);
    this.localPoint(0, 0.6, -1.5, _p);
    ctx.fx.burst(_p, C.sand, 30, 8, 0.9, 0.3 * this.sizeScale, 8);
    ctx.fx.burst(_p, C.sunHot, 10, 6, 0.5, 0.12, -1);
    ctx.fx.ring(_q.copy(this.position).setY(this.position.y + 0.1), 4.5, C.sand, 0.4);
    ctx.audio.play('skill_throw', { position: _p, volume: 1, pitch: 0.55 });
    ctx.audio.play('boss_slam', { position: _p, volume: 0.9, pitch: 0.9 });
    this.quake(0.6, 26, 0.3);
    // 后坐：自己往前（头的方向）蹭一步
    this.velocity.x += Math.sin(this.facing) * 3;
    this.velocity.z += Math.cos(this.facing) * 3;
  }

  // ── 振翅（叠在别的状态上，不换状态） ──

  private tickBuzz(dt: number): void {
    const st = this.state;
    const can = st === 'push' || st === 'circle' || st === 'reform' || st === 'fetch' || st === 'grab' || st === 'getup';
    if (this.buzzT < 0) {
      if (can && this.buzzCd <= 0 && this.sees && this.distToPlayerXZ() < BUZZ_RANGE && Math.abs(this.ctx.player.position.y - this.position.y) < 2.2) {
        this.buzzT = 0;
        this.buzzed = false;
        this.buzzCd = this.ctx.rng.range(BUZZ_COOLDOWN[0], BUZZ_COOLDOWN[1]);
        this.ctx.audio.play('telegraph', { position: this.position, volume: 0.8, pitch: 1.5 });
      }
      return;
    }
    if (!can) { this.buzzT = -1; return; }
    this.buzzT += dt;
    if (!this.buzzed && this.buzzT >= BUZZ_TELL) { this.buzzed = true; this.buzz(); }
    if (this.buzzT >= BUZZ_TIME) this.buzzT = -1;
  }

  private buzz(): void {
    const ctx = this.ctx, pl = ctx.player, k = this.sizeScale;
    const c = this.getBodyCenter(_p);
    ctx.fx.ring(_q.copy(this.position).setY(this.position.y + 0.1), BUZZ_RADIUS, C.sand, 0.4);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + Math.random() * 0.4;
      ctx.fx.burst(_t.set(c.x + Math.cos(a) * 1.8, this.position.y + 0.3, c.z + Math.sin(a) * 1.8), C.sand, 6, 7, 0.7, 0.3 * k, 3);
    }
    ctx.audio.play('dash', { position: c, volume: 1, pitch: 0.45 });
    ctx.audio.play('enemy_melee', { position: c, volume: 0.9, pitch: 1.4 });
    this.quake(0.35, 16, 0.25);
    const dx = pl.position.x - this.position.x, dz = pl.position.z - this.position.z, d = Math.hypot(dx, dz) || 1e-3;
    if (!pl.alive || this.taunted || d > BUZZ_RADIUS + pl.radius || Math.abs(pl.position.y - this.position.y) > 2.6) return;
    ctx.combat.damagePlayer(this.def.damage * this.damageMult * BUZZ_DAMAGE, 'none', this, c);
    pl.applyImpulse(_v.set((dx / d) * 12, 4.5, (dz / d) * 12));
  }

  // ── 翻倒 ──

  private flip(): void {
    this.hideLanes();
    this.releaseAttack();
    this.buzzT = -1;
    this.sidestep = 0;
    this.seatRate = 1 / 0.45;
    this.setState('flipped');
    this.weakToBelly();
    this.hurtKick = 1.1;
    this.getBodyCenter(_p);
    this.ctx.audio.play('enemy_alert', { position: _p, volume: 1, pitch: 0.55 });
    this.ctx.audio.play('land', { position: _p, volume: 1, pitch: 0.6 });
    this.tell(2, '铁甲将军四脚朝天了——打它的肚皮');
  }

  // ── 骑丸 ──

  private beginMount(): void {
    this.setState('mount');
    this.seatGround.copy(this.position);
    this.seatRate = 1 / MOUNT_TIME;
    this.ball?.drive(0, 0);
    this.ctx.audio.play('boss_roar', { position: this.position, volume: 0.9, pitch: 1.1 });
    this.tell(3, '铁甲将军爬上了日丸——它转弯慢，引它撞墙');
  }

  /** 在丸旁边找一块站得下的地（先试给的方向，再往两边找） */
  private landing(ball: SunBall, dx: number, dz: number, out: THREE.Vector3): THREE.Vector3 {
    const world = this.ctx.world as unknown as WorldLike;
    const base = Math.atan2(dx, dz), d = this.reach() + 0.15;
    for (const off of [0, 0.9, -0.9, 1.8, -1.8, Math.PI]) {
      const a = base + off, x = ball.position.x + Math.sin(a) * d, z = ball.position.z + Math.cos(a) * d;
      const g = this.ctx.world.groundHeight(x, z, ball.position.y + 1.5);
      if (!Number.isFinite(g) || Math.abs(g - ball.position.y) > 2) continue;
      if (world.overlapsBody?.(x, g + 0.4, z, this.radius * 0.85, this.height)) continue;
      return out.set(x, g, z);
    }
    return out.copy(this.seatGround);
  }

  private beginDismount(ball: SunBall, toPlayerX: number, toPlayerZ: number): void {
    // 跳到丸背着人的那一侧：落地就是推丸的站位
    this.landing(ball, -toPlayerX, -toPlayerZ, this.seatGround);
    this.seatRate = 1 / DISMOUNT_TIME;
    ball.settle();
    this.setState('dismount');
  }

  /** 骑着撞了墙：从丸上栽下来，四脚朝天 */
  private crash(ball: SunBall): void {
    const n = ball.bumpNormal;
    this.landing(ball, n.x || -Math.sin(this.rideYaw), n.z || -Math.cos(this.rideYaw), this.seatGround);
    ball.bump = 0;
    ball.heat = 0;
    this.rideCd = this.ctx.rng.range(RIDE_COOLDOWN[0], RIDE_COOLDOWN[1]);
    this.quake(0.8, 30, 0.4);
    this.flip();
  }

  /** 丸没了 / 被打断：直接掉下来 */
  private fallOff(): void {
    this.rideCd = this.ctx.rng.range(RIDE_COOLDOWN[0], RIDE_COOLDOWN[1]);
    if (this.ball) {
      this.landing(this.ball, -Math.sin(this.rideYaw), -Math.cos(this.rideYaw), this.seatGround);
      this.ball.heat = 0;
      this.ball.settle();
    } else {
      this.seatGround.set(this.position.x, this.groundAt(this.position.x, this.position.z, this.position.y - BALL_R * 2), this.position.z);
    }
    this.flip();
  }

  /** 丸过处留一道灼地 */
  private layScorch(ball: SunBall, dt: number): void {
    this.scorchAcc += ball.speedXZ * dt;
    if (this.scorchAcc < SCORCH_STEP) return;
    this.scorchAcc = 0;
    const list = this.scorch;
    if (list.length >= SCORCH_MAX) list.shift()?.decal.release();
    const decal = GroundDecal.acquire(this.ctx.stageGroup, C.scorch);
    decal.pattern = 1;
    decal.circle(ball.position.x, ball.position.y, ball.position.z, SCORCH_RADIUS);
    list.push({ decal, x: ball.position.x, y: ball.position.y, z: ball.position.z, t: 0 });
    this.stopScorch ??= this.ctx.tasks.add((step) => this.tickScorch(step));
  }

  private tickScorch(dt: number): boolean {
    const list = this.scorch, fade = this.alive ? 1 : 4;
    this.scorchTick -= dt;
    const tick = this.scorchTick <= 0;
    if (tick) this.scorchTick = SCORCH_TICK;
    let hit = false;
    for (let i = list.length - 1; i >= 0; i--) {
      const s = list[i];
      s.t += dt * fade;
      s.decal.time = s.t;
      s.decal.opacity = 0.75 * clamp01(s.t / 0.25) * clamp01((SCORCH_LIFE - s.t) / 0.8);
      if (s.t >= SCORCH_LIFE) { s.decal.release(); list.splice(i, 1); continue; }
      if (tick && !hit && this.alive && s.t > 0.3) hit = zonePlayer(this.ctx, _p.set(s.x, s.y, s.z), SCORCH_RADIUS, this.def.damage * this.damageMult * SCORCH_DAMAGE, 'fire', this, 1.4);
    }
    if (list.length) return false;
    this.stopScorch = null;
    return true;
  }

  private clearScorch(): void {
    for (const s of this.scorch) s.decal.release();
    this.scorch.length = 0;
    this.stopScorch?.();
    this.stopScorch = null;
  }

  // ───────────── 打断 / 死亡 ─────────────

  protected override onHurt(r: DamageResult): void {
    super.onHurt(r);
    if (!this.alive || r.killed) return;
    if (!this.enraged && this.hp / this.maxHp < RAGE_AT) this.enrage();
  }

  protected override cancelAttack(): void {
    this.hideLanes();
    this.buzzT = -1;
    const st = this.state;
    if (st === 'kickWindup' || st === 'kick') {
      if (this.ball) this.ball.heat = 0;
      this.setState('push');
    } else if (st === 'mount' || st === 'ride' || st === 'dismount') this.fallOff();
  }

  protected override onDeath(r: DamageResult): void {
    super.onDeath(r);
    this.hideLanes();
    this.weakToSun();
    if (this.wings) this.wings.visible = false;
    if (attackDirector.purging) { this.clearScorch(); return; }
    // 甲壳崩开：金边和青蓝的甲片四散，日斑的光漏尽
    const ctx = this.ctx, k = this.sizeScale, c = this.getBodyCenter(new THREE.Vector3());
    ctx.fx.burst(c, C.sunHot, 30, 9, 0.8, 0.14 * k, -1);
    for (const col of [C.shell, C.gold, C.shellDark, C.green]) ctx.fx.burst(c, col, 14, 8, 1.2, 0.16 * k, 18);
    ctx.fx.burst(c, C.sand, 30, 5, 1.2, 0.36 * k, 4);
    ctx.fx.ring(_q.copy(this.position).setY(this.position.y + 0.1), 6 * k, C.sand, 0.7);
    ctx.audio.play('explosion', { position: c, volume: 0.8, pitch: 0.6 });
    this.quake(0.7, 32, 0.45);
  }

  protected override onDispose(): void {
    super.onDispose();
    this.hideLanes();
    this.clearScorch();
    // 清场 / 换关：丸跟着收（不炸）
    if (this.ball?.alive) this.ball.expire();
    this.ball = null;
  }

  // ───────────── 姿态 ─────────────

  protected override pose(dt: number): void {
    const st = this.state, ball = this.sunBall;
    const k = (rate: number): number => 1 - Math.exp(-rate * dt);
    // 上下丸：身体的位置在「地上那一头」和「丸顶」之间走一条弧线（丸在动，丸顶每帧现取）
    const up = st === 'mount' || st === 'ride';
    if (up || this.seatK > 0) {
      if (ball) this.seatTop.set(ball.position.x + ball.velocity.x * dt, ball.position.y + BALL_R * 2 - RIDE_SINK, ball.position.z + ball.velocity.z * dt);
      this.seatK = clamp01(this.seatK + (up ? 1 : -1) * this.seatRate * dt);
      if (this.seatK > 0) {
        const e = smooth(this.seatK);
        this.position.lerpVectors(this.seatGround, this.seatTop, e);
        this.position.y += Math.sin(this.seatK * Math.PI) * 0.9;
        this.velocity.set(0, 0, 0);
      } else this.position.copy(this.seatGround);
    }
    const held = !!ball && (st === 'push' || st === 'kickWindup' || st === 'grab' || st === 'reform');
    this.pPush = mix(this.pPush, held ? 1 : 0, k(7));
    this.pWind = mix(this.pWind, st === 'kickWindup' ? smooth(this.stateTime / this.windTime) : 0, k(14));
    this.pKick = mix(this.pKick, st === 'kick' && this.stateTime < 0.22 ? 1 : 0, k(st === 'kick' ? 34 : 9));
    this.pFlip = mix(this.pFlip, st === 'flipped' ? 1 : 0, k(st === 'flipped' ? 9 : 6));
    this.pRide = mix(this.pRide, up ? smooth(this.seatK) : 0, k(8));
    this.pKnead = mix(this.pKnead, st === 'reform' && ball ? 1 : 0, k(6));
    const buzzing = this.buzzT >= 0 ? (this.buzzT < BUZZ_TELL ? 0.6 * (this.buzzT / BUZZ_TELL) : 1 - (this.buzzT - BUZZ_TELL) / (BUZZ_TIME - BUZZ_TELL)) : 0;
    this.pBuzz = mix(this.pBuzz, buzzing, k(22));
    if (dt > 0) this.yawRate = mix(this.yawRate, wrapAngle(this.facing - this.lastFacing) / dt, k(12));
    this.lastFacing = this.facing;
    this.poseWings();
    if (this.nativeBody) this.poseNative(this.nativeBody, dt, ball);
    else this.poseBlockout();
    this.poseBellyGlow(dt);
  }

  /**
   * 腹板辉光：翻倒的这几秒里腹板脉动着发光，快爬起来时先暗下去。美术模型上是腹板那层发光壳（creature_rigs 的 glow_shell.Belly）；
   * 白模兜底时用一团贴着腹板的软光精灵（腹板朝外 = 髋 → 腹板骨的方向，翻过来就朝天），每帧从骨骼的世界位置换回模型空间。
   */
  private poseBellyGlow(dt: number): void {
    const on = this.alive && this.state === 'flipped' ? smooth(this.pFlip) * clamp01((FLIP_TIME - this.stateTime) / 0.4) : 0;
    this.bellyLevel = mix(this.bellyLevel, on, 1 - Math.exp(-10 * dt));
    const pulse = 0.5 + 0.5 * Math.sin(this.age * 7);
    const n = this.nativeBody, shell = n?.glowShells?.Belly ?? null;
    if (shell) shell.opacity = this.bellyLevel * (0.55 + 0.4 * pulse);
    const g = this.bellyGlow;
    if (!g) return;
    g.visible = !shell && this.bellyLevel > 0.02;
    if (!g.visible) return;
    const belly = (n && this.bellyBone) || this.bellyPart;
    const hips = (n && n.pose.bone('hips')) || this.body;
    belly.updateWorldMatrix(true, false);
    belly.getWorldPosition(_p);
    hips.getWorldPosition(_q);
    _v.subVectors(_p, _q);
    if (_v.lengthSq() < 1e-6) _v.set(0, 1, 0);
    _p.addScaledVector(_v.normalize(), 0.16 * this.sizeScale);
    this.model.worldToLocal(_p);
    g.position.copy(_p);
    this.model.getWorldScale(_sc);
    g.scale.setScalar(((1.2 + 0.18 * pulse) * this.sizeScale) / Math.max(1e-3, _sc.x));
    (g.material as THREE.SpriteMaterial).opacity = this.bellyLevel * (0.5 + 0.4 * pulse);
  }

  private poseWings(): void {
    const w = this.wings, b = this.pBuzz;
    if (!w || !this.wingMat) return;
    w.visible = b > 0.02 && this.pFlip < 0.3;
    if (!w.visible) return;
    this.wingMat.opacity = 0.9 * clamp01(b * 1.4);
    const flutter = Math.sin(this.age * 95) * 0.22;
    for (const [i, pivot] of w.children.entries()) {
      const s = i === 0 ? 1 : -1;
      // 从顺着背往后收着，张到朝外侧偏后、往上翘出甲壳，上下急抖（往外张得多，不扫到身后的丸）
      pivot.rotation.set(0, s * mix(1.45, 0.45, b), s * (0.38 * b + flutter));
      pivot.scale.setScalar(0.6 + 0.5 * b);
    }
  }

  private poseBlockout(): void {
    const amp = Math.min(1, Math.hypot(this.velocity.x, this.velocity.z) / Math.max(0.5, this.def.speed)), ph = this.walkPhase;
    this.body.rotation.set(0.26 * this.pPush + 0.2 * this.pWind - 0.3 * this.pKick - this.hurtKick * 0.08, 0, Math.PI * smooth(this.pFlip));
    this.body.position.y = 0.8 + 0.05 * Math.abs(Math.sin(ph)) * amp + 0.5 * Math.sin(Math.PI * clamp01(this.pFlip));
    this.headPart.rotation.x = 0.3 * this.pWind - 0.2 * this.pPush;
    for (const [i, leg] of this.legParts.entries()) {
      const tri = (i + (i >> 1)) % 2 ? 0 : Math.PI;
      leg.rotation.x = Math.sin(ph + tri) * 0.4 * amp + Math.sin(this.age * (9 + i)) * 0.5 * this.pFlip;
      leg.visible = this.pFlip < 0.5;
    }
  }

  /** 世界坐标 → 模型空间（两骨 IK 的目标点用） */
  private toModel(w: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const s = this.sizeScale, sn = Math.sin(this.facing), cs = Math.cos(this.facing);
    const dx = w.x - this.position.x, dz = w.z - this.position.z;
    return out.set((dx * cs - dz * sn) / s, (w.y - this.position.y) / s, (dx * sn + dz * cs) / s);
  }

  /**
   * 美术骨骼动画（creature_rigs/SK_Elite_Scarab.json）。模型空间：X = 生物左侧，Y = 上，Z = 前；绕 +X 正转 = 前倾（低头）。
   * 身体是一整块硬壳（hips 带着走），头绕脖子那颗球点头，六条腿各两骨 IK（脚踝的目标点在模型空间里，身子怎么倾脚都钉在地上）。
   * - 步态：三角步（前左 + 中右 + 后左一组，另外三条一组），步频跟着速度走；倒着走、横着挪、原地转身都是同一套——
   *   每只脚触地时按「身体相对地面的速度 + 转身」反着划，所以脚不打滑。
   * - 推丸：身子前倾（屁股抬到丸的腰线）、头反向抬平，两条后足蹬在丸面上交替踩；前、中足照常走。
   * - 蹬丸：前倾压得更深、后足在丸面上收拢 → 后足猛地蹬直，身子往前一挫。
   * - 去捡丸：身子放平，六条腿快步跑，头略低。
   * - 翻倒：整个身子绕前后轴滚 180°（壳顶着地），六条腿朝天乱蹬，身子左右晃。
   * - 骑丸：趴低抱住丸顶，六只脚踩在丸面上倒着划（丸在脚下滚）。
   * - 振翅：身子一沉一抖，背上的日斑亮；膜翅是另外两片（poseWings）。
   * 幅度都压在 ROM 审查过的范围里（art/pipeline/registry.toml 的 [assets.SK_Elite_Scarab.rom]）。
   */
  private poseNative(n: NativeBody, dt: number, ball: SunBall | null): void {
    const P = n.pose, s = this.sizeScale;
    P.reset();
    const flip = smooth(this.pFlip), upright = 1 - flip, ride = this.pRide, push = this.pPush * upright * (1 - ride);
    const wind = this.pWind, kick = this.pKick, buzz = this.pBuzz, knead = this.pKnead;
    const sn = Math.sin(this.facing), cs = Math.cos(this.facing);
    // 身体相对地面的速度（模型空间，米 / 秒）；骑丸时是丸面在脚下往后走
    let vx = (this.velocity.x * cs - this.velocity.z * sn) / s, vz = (this.velocity.x * sn + this.velocity.z * cs) / s;
    if (ride > 0.5 && ball) { vx = 0; vz = ball.speedXZ / s; }
    const yaw = THREE.MathUtils.clamp(this.yawRate, -3, 3) * (1 - ride);
    const measure = Math.hypot(vx, vz) + Math.abs(yaw) * 1.1 + 0.9 * knead;
    const moving = clamp01(measure / 0.35);
    const freq = measure > 0.06 ? THREE.MathUtils.clamp((measure * GAIT_DUTY) / GAIT_STRIDE, GAIT_FREQ[0], GAIT_FREQ[1]) : 0;
    this.gait = (this.gait + freq * dt) % 1;
    const ph = this.gait * Math.PI * 2;
    const stance = freq > 0 ? GAIT_DUTY / freq : 0;
    const idle = Math.sin(this.age * 1.6);
    // 髋：前倾 / 起伏 / 翻身
    const pitch = 0.24 * push + 0.16 * wind * push - 0.2 * kick + 0.05 * buzz - this.hurtKick * 0.06 * upright + 0.01 * idle;
    const lift = 0.07 * push + 0.03 * moving * Math.sin(ph * 2) * upright - 0.07 * wind - 0.05 * buzz * (1 + Math.sin(this.age * 60)) + 0.02 * ride;
    P.translate('hips', 0, lift + 0.55 * Math.sin(Math.PI * clamp01(this.pFlip)) * (this.state === 'flipped' ? 1 : 0.4), 0.16 * kick);
    P.rotate('hips', AX, pitch * upright);
    P.rotate('hips', AZ, Math.PI * flip + (Math.sin(ph) * 0.03 * moving + 0.07 * Math.sin(this.age * 4.3) * flip));
    P.rotate('hips', AY, -Math.sin(ph) * 0.035 * moving * upright);
    // 头：推丸时抬平看路，蹬丸前压低，翻倒时缩着
    P.rotate('head', AX, -0.2 * push + 0.26 * wind - 0.18 * kick + 0.12 * (1 - push) * moving * upright + 0.2 * flip + 0.03 * idle + 0.1 * ride);
    // 六条腿
    const flail = flip;
    for (const [i, leg] of LEGS.entries()) {
      const b1 = `leg_${leg.id}_1`, b2 = `leg_${leg.id}_2`, b3 = `foot_${leg.id}`;
      const left = leg.id[1] === 'L' ? 1 : -1, hind = leg.id[0] === 'H';
      if (flail > 0.5) {
        // 四脚朝天：各蹬各的
        const w = (flail - 0.5) * 2, f = 7 + i * 1.3, a = this.age * f + i * 1.9;
        P.rotate(b1, AX, Math.sin(a) * 0.42 * w);
        P.rotate(b1, AZ, left * (0.18 + 0.2 * Math.sin(a * 0.7 + 1)) * w);
        P.rotate(b2, AX, Math.cos(a * 1.3) * 0.4 * w);
        continue;
      }
      const rest = P.restPosition(b3);
      if (!rest) continue;
      const tgt = _legT[i];
      // 触地的脚相对身体的速度：反着身体的速度，再加转身（绕 +Y 转 ω：点 (x, z) 在身体里看是 ω·(−z, x) 的反向）
      const fx = -vx + yaw * rest.z, fz = -vz - yaw * rest.x;
      let sx = fx * stance, sz = fz * stance;
      const sl = Math.hypot(sx, sz);
      if (sl > GAIT_STRIDE) { sx *= GAIT_STRIDE / sl; sz *= GAIT_STRIDE / sl; }
      const u = (this.gait + leg.group * 0.5) % 1;
      if (moving > 0.4 && this.legU[i] > GAIT_DUTY && u < GAIT_DUTY && upright > 0.9 && ride < 0.5) this.footfall(b3);
      this.legU[i] = u;
      let along: number, dy = 0;
      if (u < GAIT_DUTY) along = u / GAIT_DUTY - 0.5;
      else {
        const t = (u - GAIT_DUTY) / (1 - GAIT_DUTY);
        along = 0.5 - t * t * (3 - 2 * t);
        dy = Math.sin(t * Math.PI) * GAIT_LIFT * moving;
      }
      tgt.set(rest.x + sx * along, rest.y + dy, rest.z + sz * along);
      let footWeight = 1;
      if (ball && ride > 0.02) {
        // 抱着丸顶：每只脚落在丸面上（从丸心朝这只脚的方向出去一个半径）
        ball.center(_p);
        _v.set(rest.x * 0.85 * s, BALL_R * 0.92, rest.z * 0.85 * s);
        _t.set(_p.x + (_v.x * cs + _v.z * sn), 0, _p.z + (-_v.x * sn + _v.z * cs));
        _v.set(_t.x - _p.x, _v.y, _t.z - _p.z).normalize().multiplyScalar(BALL_R + 0.1);
        this.toModel(_t.set(_p.x + _v.x, _p.y + _v.y, _p.z + _v.z), _q);
        _q.x += sx * along * 0.6;
        _q.z += sz * along * 0.6;
        _q.y += dy;
        tgt.lerp(_q, ride);
        footWeight = 1 - ride;
      } else if (ball && hind && push > 0.02) {
        // 后足蹬在丸面上：丸心朝身体这一侧、略偏上偏外的一点，两只脚交替踩；蹬丸前收拢，出脚那一下蹬直
        ball.center(_p);
        const tread = Math.sin(ph + (left > 0 ? 0 : Math.PI)) * (0.14 * moving + 0.2 * knead);
        const r = BALL_R * ball.form + 0.08;
        _v.set(left * (0.42 - 0.12 * wind), 0.16 + tread - 0.14 * wind + 0.2 * kick, 0.9).normalize().multiplyScalar(r);
        _t.set(_p.x + (_v.x * cs + _v.z * sn), _p.y + _v.y, _p.z + (-_v.x * sn + _v.z * cs));
        this.toModel(_t, _q);
        tgt.lerp(_q, push);
        footWeight = 1 - push;
      }
      // 蹬丸：前、中足往前撑住
      if (!hind && wind > 0.02) tgt.z += 0.12 * wind;
      P.twoBoneIK(b1, b2, b3, tgt, footWeight);
    }
    // 日斑：招式发光通道 + 振翅 / 暴怒
    const heat = clamp01(Math.max(this.glowLevel[0], buzz, this.enraged ? 0.45 : 0)) * (0.85 + 0.15 * Math.sin(this.age * 6));
    const sun = n.glowShells?.Sun ?? (n.glowShells?.Belly ? null : n.glowShell);
    if (sun) sun.opacity = heat;
  }

  private footfall(bone: string): void {
    const b = this.nativeBody?.pose.bone(bone);
    if (!b || this.distToPlayerXZ() > 30) return;
    b.getWorldPosition(_p);
    _p.y = this.position.y + 0.05;
    this.ctx.fx.burst(_p, C.sand, 2, 1.6, 0.4, 0.16 * this.sizeScale, 5);
    if (bone.endsWith('FL') || bone.endsWith('FR')) this.ctx.audio.play('footstep', { position: _p, volume: 0.4, pitch: 0.7 });
  }
}
