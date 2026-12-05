/**
 * 九色鹿（nine_deer，第一章精英）：从敦煌 257 窟《鹿王本生》里走出来的鹿王。设计稿 docs/ch1-elites-bosses.md 第 3 节。
 * 救过溺水的人，被那人出卖，从此不信人。优雅、冷淡，不恋战。天生精英（rank: 'elite'）：鹿角尖约 2.6 米高。
 *
 * - 跃：一跃十几米（越过人、落到人身后；够不着就往人那边跳近）。起跳那一刻原地留下一张「壁画影」——把它当时的姿势克隆一份、压成一块薄墙皮立在那儿，
 *   地上同时亮起它刚才的路线；两秒后影子照着这条线贴地冲一遍（撞到人重伤击退），冲完碎成颜料屑。场上最多 1 张，九色褪掉三分之一多一张（最多 3 张）。
 *   认真身：影子是扁的——侧着看是一幅画，正着看只有一条线，而且没有落地的影子。
 * - 角撞：低头、鹿角发亮（先亮一条冲锋线），直线冲撞；撞墙一个趔趄。
 * - 回眸：连跃两三次以后停下来，背过身回头看你（壁画上那个姿势），1.6 秒——输出窗口：受到的伤害 × 1.5，头的判定变大。
 * - 九色：身上的色斑随血量从尾巴往头一块块褪成白底（血条画在身上；着色器里按绑定姿势的前后位置褪），鹿角不褪。
 * - 平时：离人十来米小跑兜圈子，不贴身。死了：身子压扁回到壁画里，碎成九色颜料屑。
 * 弱点：头（回眸时更大）。
 *
 * 状态机：trot → crouch → leap → land → trot；trot → aim → charge → (stagger) → trot；连跃以后 land → look → crouch（跳开）
 */
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { DamageResult, GameContext, SpawnOptions } from '../../core/types';
import { clamp01 } from '../../core/math';
import type { ScaledEnemyDef } from '../EnemyBase';
import { StandardEnemy } from '../StandardEnemy';
import type { NativeBody } from '../../assets/NativeRig';
import { attackDirector } from '../AttackTokens';
import { HazardSet } from '../bosses/Hazards';
import { Geo, flat, joint, part } from '../Models';
import { rayCapsuleEnter, raySphereEnter, WEAKPOINT_WINDOW } from '../../combat/HitZone';

export const NINE_DEER_DEF: ScaledEnemyDef = {
  id: 'nine_deer',
  name: '九色鹿',
  // 天生精英：血、甲 × 2.6、体型 × 1.25、伤害 × 1.25 是基类按 rank 加的；这里写的是加之前的数
  hp: 760,
  armor: 70,
  speed: 5.2,
  radius: 0.6,
  height: 1.7,
  damage: 26,
  coins: [18, 26],
  essence: 6,
  headY: 1.84,
  headRadius: 0.2,
  knockbackResist: 1,
  color: 0xf0e2c4,
  scale: 0.9,
  rank: 'elite',
  affixExclusions: ['swift', 'shielded', 'volatile', 'frenzied'],
  weakBone: 'head',
  role: 'heavy',
  placement: 'flank',
  groundOnly: true,
};

/** 壁画上的九种颜料（褪色、碎屑用） */
const PIGMENTS = [0xc0402c, 0x4f8a5a, 0x34528e, 0xd8a038, 0x8a5a34, 0xe8d8b4, 0xb85a8a, 0x5aa0a8, 0xf2ead8];
const C = { hide: 0xf0e2c4, gold: 0xf2c860, goldHot: 0xfff2c8, lane: 0xf0c060, mural: 0xf4e2bc, dust: 0xe0c8a0 };

// 平时
const KEEP_RANGE = [9, 15] as const;
// 跃
const LEAP_COOLDOWN = [2.6, 3.6] as const;
const CROUCH_TIME = 0.38;
const LEAP_TIME = 0.78;
const LEAP_HEIGHT = 2.6;
const LEAP_PAST = 4.5;
const LEAP_MIN = 7;
const LEAP_MAX = 17;
const LAND_TIME = 0.35;
const LAND_RADIUS = 1.6;
const LAND_DAMAGE = 0.6;
// 壁画影
const SHADOW_DELAY = 2.0;
const SHADOW_SPEED = 17;
const SHADOW_RADIUS = 1.1;
const SHADOW_DAMAGE = 0.75;
const SHADOW_THIN = 0.045;
// 角撞
const CHARGE_RANGE = [6, 24] as const;
const AIM_TIME = 0.6;
const CHARGE_SPEED = 14;
const CHARGE_MAX = 1.2;
const CHARGE_COOLDOWN = [5, 7] as const;
const CHARGE_DAMAGE = 0.9;
const STAGGER_TIME = 0.7;
// 回眸
const LOOK_AFTER = [2, 3] as const;
const LOOK_TIME = 1.6;
const LOOK_TAKEN = 1.5;
const LOOK_HEAD = 1.5;

// 步态：小跑是对角步（左前 + 右后一组）
const GAIT_DUTY = 0.5;
const GAIT_STRIDE = 0.55;
const GAIT_LIFT = 0.16;
const GAIT_FREQ = [0.8, 3.0] as const;
const LEGS = [
  { id: 'FL', group: 0, front: true },
  { id: 'FR', group: 0.5, front: true },
  { id: 'HL', group: 0.5, front: false },
  { id: 'HR', group: 0, front: false },
] as const;

const AX = new THREE.Vector3(1, 0, 0);
const AY = new THREE.Vector3(0, 1, 0);
const AZ = new THREE.Vector3(0, 0, 1);
const _p = new THREE.Vector3();
const _q = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _h = new THREE.Vector3();
const _s = new THREE.Vector3();
const _legT = LEGS.map(() => new THREE.Vector3());

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const smooth = (t: number): number => { const x = clamp01(t); return x * x * (3 - 2 * x); };
const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

let dotTex: THREE.DataTexture | null = null;
function softDot(): THREE.DataTexture {
  if (dotTex) return dotTex;
  const n = 64, d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const r = Math.hypot(x - n / 2 + 0.5, y - n / 2 + 0.5) / (n / 2);
    const i = (y * n + x) * 4;
    d[i] = d[i + 1] = d[i + 2] = 255;
    d[i + 3] = Math.round(Math.max(0, 1 - r) ** 2 * 255);
  }
  dotTex = new THREE.DataTexture(d, n, n);
  dotTex.needsUpdate = true;
  return dotTex;
}

/** 回眸的破绽：受到的伤害 × LOOK_TAKEN。状态系统每帧把 damageTakenMult 重写成状态倍率，所以走战斗的伤害修饰器（同眩晕易伤，每个场景装一次） */
const lookInstalled = new WeakSet<object>();
function installLookTaken(ctx: GameContext): void {
  if (lookInstalled.has(ctx)) return;
  lookInstalled.add(ctx);
  ctx.combat.addOutgoingModifier((enemy) => (enemy instanceof NineDeer && enemy.exposed ? LOOK_TAKEN : 1));
}

interface MuralShadow {
  holder: THREE.Group;
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number;
  hit: boolean;
  cancelLane: () => void;
}

export class NineDeer extends StandardEnemy {
  private readonly hazards: HazardSet;
  private leapCd = 1.6;
  private chargeCd = 3;
  private leapsSinceLook = 0;
  private lookAfter: number;
  private readonly leapFrom = new THREE.Vector3();
  private readonly leapTo = new THREE.Vector3();
  private leapShadowMade = false;
  private landed = false;
  private readonly chargeDir = new THREE.Vector3();
  private chargeHit = false;
  private laneCancel: (() => void) | null = null;
  private readonly shadows: MuralShadow[] = [];
  private shadowMat: THREE.MeshBasicMaterial | null = null;
  private restHeadRadius = 0;
  private looking = false;
  // 九色褪色：着色器统一变量（0 = 九色俱全，1 = 全褪成白底）
  private readonly fadeU = { value: 0 };
  private antlerGlow: THREE.Sprite | null = null;
  private headBone: THREE.Object3D | null = null;
  // 姿态参数（平滑后）
  private pCrouch = 0;
  private pAir = 0;
  private pLand = 0;
  private pAim = 0;
  private pCharge = 0;
  private pLook = 0;
  private pStagger = 0;
  private gait = 0;
  private lastFacing = 0;
  private yawRate = 0;
  private readonly legU = [0, 0, 0, 0];
  // 白模
  private bodyPart!: THREE.Object3D;
  private neckPart!: THREE.Object3D;
  private headPart!: THREE.Object3D;
  private readonly legParts: THREE.Object3D[] = [];

  constructor(ctx: GameContext, opts: SpawnOptions) {
    super(ctx, NINE_DEER_DEF, opts);
    this.state = 'trot';
    this.accel = 18;
    this.hazards = new HazardSet(ctx, this);
    installLookTaken(ctx);
    this.lookAfter = ctx.rng.int(LOOK_AFTER[0], LOOK_AFTER[1]);
    const pl = ctx.player?.position;
    if (pl) this.facing = Math.atan2(pl.x - this.position.x, pl.z - this.position.z);
    this.lastFacing = this.facing;
  }

  /** 鹿王：挨打不后仰（它的「受击」是回眸那一下的破绽） */
  override get superArmor(): boolean {
    return true;
  }

  /** 回眸中（背过身回头看你）：伤害加成、头的判定变大 */
  get exposed(): boolean {
    return this.looking && this.alive;
  }

  /** 在空中：不撞人、不被推 */
  get airborne(): boolean {
    return this.state === 'leap';
  }

  // ───────────── 模型（白模兜底：美术没载到时的样子） ─────────────

  protected override buildModel(): THREE.Object3D {
    const root = new THREE.Group();
    const hide = flat(C.hide), red = flat(PIGMENTS[0]), green = flat(PIGMENTS[1]), gold = flat(C.gold, { rough: 0.5 });
    this.bodyPart = joint(root, 0, 1.15, 0);
    part(this.bodyPart, Geo.box(0.62, 0.5, 1.25), hide, 0, 0, 0);
    part(this.bodyPart, Geo.box(0.64, 0.3, 0.4), red, 0, 0.05, 0.25);
    part(this.bodyPart, Geo.box(0.64, 0.25, 0.35), green, 0, 0.08, -0.3);
    this.neckPart = joint(this.bodyPart, 0, 0.15, 0.42);
    part(this.neckPart, Geo.box(0.2, 0.6, 0.22, 'bottom'), hide, 0, 0, 0).rotation.x = 0.25;
    this.headPart = joint(this.neckPart, 0, 0.58, 0.12);
    part(this.headPart, Geo.box(0.2, 0.2, 0.42), hide, 0, 0.02, 0.15);
    for (const s of [1, -1]) part(this.headPart, Geo.box(0.06, 0.4, 0.06, 'bottom'), gold, s * 0.12, 0.1, -0.05).rotation.z = -s * 0.5;
    for (const [x, z] of [[0.21, 0.34], [-0.21, 0.34], [0.21, -0.48], [-0.21, -0.48]] as const) {
      const j = joint(root, x, 1.0, z);
      part(j, Geo.box(0.1, 1.0, 0.12, 'top'), hide, 0, 0, 0);
      this.legParts.push(j);
    }
    this.setHeadAnchor(this.headPart, 0, 0.02, 0.12);
    return root;
  }

  protected override afterInit(): void {
    const n = this.nativeBody;
    this.headBone = n?.pose.bone('head') ?? null;
    if (this.headBone) this.setHeadAnchor(this.headBone, 0, 0.14, 0);
    this.restHeadRadius = this.headRadius;
    if (n) this.installFade(n);
    // 角撞前摇时鹿角上那团金光
    const glow = new THREE.Sprite(this.ownMaterial(new THREE.SpriteMaterial({
      map: softDot(), color: C.gold, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    })));
    glow.visible = false;
    glow.renderOrder = 4;
    this.model.add(glow);
    this.antlerGlow = glow;
    this.hazards.prewarm();
  }

  /**
   * 九色褪色：在美术材质的着色器里，把饱和的颜色（色斑）往米白的底色拉。褪色线按绑定姿势里的前后位置（模型 +Z = 前）从尾巴推到鼻尖，
   * 线的那一圈带一道金边；鹿角（高过 1.9 米）不褪。uFade 每帧按血量平滑。
   */
  private installFade(n: NativeBody): void {
    const fade = this.fadeU;
    const seen = new Set<THREE.Material>();
    n.model.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (!mesh.isMesh) return;
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        const sm = m as THREE.MeshStandardMaterial;
        if (seen.has(sm) || !sm.map || sm.blending === THREE.AdditiveBlending) continue;
        seen.add(sm);
        if (!this.shadowMat) {
          // 壁画影：同一张贴图、不受光（平涂），往米白里提亮、半透明——像从墙上揭下来的一块画
          this.shadowMat = this.ownMaterial(new THREE.MeshBasicMaterial({ map: sm.map, transparent: true, opacity: 0.68, side: THREE.DoubleSide, depthWrite: false }));
          this.shadowMat.color.setRGB(1.18, 1.1, 0.98);
        }
        sm.onBeforeCompile = (sh) => {
          sh.uniforms.uDeerFade = fade;
          sh.vertexShader = sh.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vDeerRest;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDeerRest = position;');
          sh.fragmentShader = sh.fragmentShader
            .replace('#include <common>', '#include <common>\nuniform float uDeerFade;\nvarying vec3 vDeerRest;')
            .replace('#include <map_fragment>', `#include <map_fragment>
{
  // 贴图颜色在这里是线性空间。色斑 = 离米白底色（线性 0.87, 0.77, 0.57）远的颜色；很暗的蹄子、眼睛不褪；鹿角（高过 1.9 米）不褪
  float hiC = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));
  float sat = smoothstep(0.1, 0.25, distance(diffuseColor.rgb, vec3(0.87, 0.77, 0.57))) * smoothstep(0.06, 0.13, hiC) * (1.0 - step(1.9, vDeerRest.y));
  float line = mix(-0.85, 0.9, uDeerFade);
  float faded = (1.0 - smoothstep(line - 0.05, line + 0.05, vDeerRest.z)) * step(0.001, uDeerFade);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.81, 0.63), faded * sat);
  float edge = clamp(1.0 - abs(vDeerRest.z - line) / 0.035, 0.0, 1.0) * step(0.001, uDeerFade) * step(uDeerFade, 0.999);
  diffuseColor.rgb += vec3(0.9, 0.7, 0.3) * edge * sat * 0.8;
}`);
        };
        sm.customProgramCacheKey = () => 'nine-deer-fade';
        sm.needsUpdate = true;
      }
    });
  }

  /** 命中：沿身子的横胶囊、脖子、四条腿；头（暴击，回眸时更大） */
  override raycastHit(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, out: { distance: number; headshot: boolean }): boolean {
    if (!this.alive) return false;
    if (this.age < this.spawnDuration) return super.raycastHit(origin, dir, maxDist, out);
    const s = this.sizeScale;
    let tb = -1;
    const take = (t: number): void => { if (t >= 0 && (tb < 0 || t < tb)) tb = t; };
    const lift = this.visualLift / s;
    take(rayCapsuleEnter(origin, dir, this.localPoint(0, 1.17 + lift, 0.45, _a), this.localPoint(0, 1.2 + lift, -0.52, _b), 0.3 * s, maxDist));
    take(rayCapsuleEnter(origin, dir, this.localPoint(0, 1.3 + lift, 0.35, _a), this.localPoint(0, 1.72 + lift, 0.42, _b), 0.13 * s, maxDist));
    for (const [x, z] of [[0.22, 0.34], [-0.22, 0.34], [0.22, -0.5], [-0.22, -0.5]] as const) {
      take(rayCapsuleEnter(origin, dir, this.localPoint(x, 0.95 + lift, z, _a), this.localPoint(x * 1.2, 0.08 + lift, z * 1.1, _b), 0.08 * s, maxDist));
    }
    this.getHeadCenter(_h);
    const th = raySphereEnter(origin, dir, _h, this.headRadius, maxDist);
    if (th >= 0 && (tb < 0 || th <= tb)) { out.distance = th; out.headshot = true; return true; }
    if (tb < 0) return false;
    out.distance = tb;
    out.headshot = th >= 0 && th < tb + WEAKPOINT_WINDOW;
    return true;
  }

  override update(dt: number): void {
    super.update(dt);
    this.hazards.update(dt);
    this.tickShadows(dt);
    if (!this.alive) return;
    // 九色：按血量平滑地褪
    const want = clamp01(1 - this.hp / Math.max(1, this.maxHp));
    this.fadeU.value = mix(this.fadeU.value, want, 1 - Math.exp(-4 * dt));
  }

  /** 场上最多几张壁画影：1 张起，九色每褪三分之一多一张 */
  private get shadowCap(): number {
    return Math.min(3, 1 + Math.floor(clamp01(1 - this.hp / Math.max(1, this.maxHp)) * 3));
  }

  // ───────────── 行为 ─────────────

  protected override ai(dt: number): void {
    const rate = this.attackRate;
    this.leapCd -= dt * rate;
    this.chargeCd -= dt * rate;
    const d = this.distToPlayerXZ();
    switch (this.state) {
      case 'trot': {
        if (this.leapCd <= 0 && this.requestAttack('heavy', 1.4) && this.beginCrouch()) break;
        if (this.chargeCd <= 0 && d >= CHARGE_RANGE[0] && d <= CHARGE_RANGE[1] && this.sees && this.requestAttack('melee', 2)) { this.beginAim(); break; }
        // 不恋战：十来米外小跑兜圈子
        if (d > KEEP_RANGE[1] || !this.sees) this.approachPlayer(this.speed, KEEP_RANGE[1] - 1);
        else this.keepRange(KEEP_RANGE[0], KEEP_RANGE[1], this.speed * 0.75, 0.9);
        this.faceMovement(5, dt);
        if (d < KEEP_RANGE[1] && Math.hypot(this.velocity.x, this.velocity.z) < 1) this.facePlayer(4, dt);
        break;
      }
      case 'crouch':
        this.stopMoving();
        this.faceTowards(this.leapTo, 8, dt);
        if (this.stateTime >= CROUCH_TIME) this.takeOff();
        break;
      case 'leap': {
        this.stopMoving();
        // 起跳一瞬（腿刚离地、姿势舒展开）把壁画影拓下来
        if (!this.leapShadowMade && this.stateTime >= 0.1) { this.leapShadowMade = true; this.leaveShadow(); }
        if (this.stateTime >= LEAP_TIME) this.touchDown();
        break;
      }
      case 'land':
        this.stopMoving();
        this.facePlayer(3, dt);
        if (this.stateTime >= LAND_TIME) {
          this.releaseAttack();
          if (this.leapsSinceLook >= this.lookAfter) this.beginLook();
          else this.setState('trot');
        }
        break;
      case 'look': {
        // 背过身、回头看你
        this.stopMoving();
        const pl = this.ctx.player.position;
        const away = Math.atan2(this.position.x - pl.x, this.position.z - pl.z);
        this.facing += wrapAngle(away + 0.5 - this.facing) * Math.min(1, dt * 4);
        if (this.stateTime >= LOOK_TIME) this.endLook();
        break;
      }
      case 'aim':
        this.stopMoving();
        this.facePlayer(4, dt);
        if (this.stateTime >= AIM_TIME) this.beginCharge();
        break;
      case 'charge': {
        this.desiredX = this.velocity.x = this.chargeDir.x * CHARGE_SPEED;
        this.desiredZ = this.velocity.z = this.chargeDir.z * CHARGE_SPEED;
        this.facing = Math.atan2(this.chargeDir.x, this.chargeDir.z);
        if (!this.chargeHit && d < 1.7 * this.sizeScale) {
          this.chargeHit = true;
          this.hazards.blast(this.position.x, this.position.y, this.position.z, 1.9 * this.sizeScale, NINE_DEER_DEF.damage * CHARGE_DAMAGE, { knockback: 11, knockUp: 4.5, maxHeight: 2.2 });
          this.ctx.audio.play('enemy_melee', { position: this.position, volume: 1, pitch: 1.2 });
        }
        if (Math.random() < dt * 18) { this.localPoint((Math.random() - 0.5) * 0.6, 0.05, -0.4, _p); this.ctx.fx.burst(_p, C.dust, 2, 2.5, 0.4, 0.18 * this.sizeScale, 5); }
        if (this.moveResult.hitWall && this.stateTime > 0.12) { this.stumble(); break; }
        if (this.stateTime >= CHARGE_MAX) this.endCharge();
        break;
      }
      case 'stagger':
        this.stopMoving();
        if (this.stateTime >= STAGGER_TIME) { this.releaseAttack(); this.setState('trot'); }
        break;
      default:
        this.setState('trot');
    }
  }

  /** 挑一个落点：越过人、落到人身后（够不着就往人那边跳近；人太近就从旁边跳开）。路上不能有比跃高还高的墙（结界、高墙），落点要站得住 */
  private pickLanding(out: THREE.Vector3): boolean {
    const pl = this.ctx.player.position, p = this.position;
    const dx = pl.x - p.x, dz = pl.z - p.z, d = Math.hypot(dx, dz) || 1;
    const fx = dx / d, fz = dz / d;
    const tries: [number, number][] = [];
    if (d < 5) for (const side of [1, -1]) tries.push([pl.x - fz * side * 9 + fx * 2, pl.z + fx * side * 9 + fz * 2]);
    const reach = Math.min(LEAP_MAX, d + LEAP_PAST);
    for (const off of [0, 0.35, -0.35, 0.7, -0.7]) {
      const a = Math.atan2(fx, fz) + off;
      tries.push([p.x + Math.sin(a) * reach, p.z + Math.cos(a) * reach]);
    }
    for (const [x, z] of tries) {
      _q.set(x, p.y, z);
      if (!this.ctx.nav.nearestWalkable(_q, out)) continue;
      const gy = this.ctx.world.groundHeight(out.x, out.z, p.y + 3);
      if (!Number.isFinite(gy) || Math.abs(gy - p.y) > 2.2) continue;
      out.y = gy;
      const len = Math.hypot(out.x - p.x, out.z - p.z);
      if (len < LEAP_MIN || len > LEAP_MAX + 1) continue;
      // 弧顶高度上的那条线不能被挡（跃得过矮墙、货摊，跃不过高墙和结界）
      _a.set(p.x, p.y + LEAP_HEIGHT * 0.9, p.z);
      _b.set(out.x, out.y + LEAP_HEIGHT * 0.9, out.z);
      if (this.ctx.world.segmentBlocked(_a, _b)) continue;
      _a.set(out.x, out.y + 0.6, out.z);
      _b.set(out.x, out.y + 2.2, out.z);
      if (this.ctx.world.segmentBlocked(_a, _b)) continue;
      return true;
    }
    return false;
  }

  private beginCrouch(): boolean {
    if (!this.pickLanding(this.leapTo)) { this.releaseAttack(); this.leapCd = 0.8; return false; }
    this.leapFrom.copy(this.position);
    this.leapShadowMade = false;
    this.setState('crouch');
    return true;
  }

  private takeOff(): void {
    this.leapFrom.copy(this.position);
    this.landed = false;
    this.setState('leap');
    this.ctx.audio.play('jump', { position: this.position, volume: 0.9, pitch: 0.75 });
    this.ctx.fx.burst(_p.copy(this.position).setY(this.position.y + 0.1), C.dust, 10, 3.5, 0.6, 0.25 * this.sizeScale, 6);
  }

  private touchDown(): void {
    this.position.copy(this.leapTo);
    this.visualLift = 0;
    this.velocity.set(0, 0, 0);
    this.leapsSinceLook++;
    this.leapCd = this.ctx.rng.range(LEAP_COOLDOWN[0], LEAP_COOLDOWN[1]) * (1 - 0.25 * clamp01(1 - this.hp / this.maxHp));
    this.setState('land');
    // 落地：蹄下一小圈，正落在人头上的一下
    this.hazards.blast(this.position.x, this.position.y, this.position.z, LAND_RADIUS * this.sizeScale, NINE_DEER_DEF.damage * LAND_DAMAGE, { knockback: 6, knockUp: 3, maxHeight: 1.4 });
    this.ctx.fx.burst(_p.copy(this.position).setY(this.position.y + 0.1), C.dust, 16, 4, 0.7, 0.3 * this.sizeScale, 6);
    this.ctx.fx.ring(_q.copy(this.position).setY(this.position.y + 0.06), 2.2 * this.sizeScale, C.dust, 0.35);
    this.ctx.audio.play('land', { position: this.position, volume: 0.9, pitch: 0.8 });
  }

  /** 壁画影：把它这一刻的姿势克隆一份、沿身体左右方向压扁成一块薄墙皮，立在起跳点；地上亮出刚才的路线，两秒后照着冲一遍 */
  private leaveShadow(): void {
    const n = this.nativeBody;
    while (this.shadows.length >= this.shadowCap) this.burstShadow(this.shadows.shift()!);
    const holder = new THREE.Group();
    const s = this.sizeScale, yaw = Math.atan2(this.leapTo.x - this.leapFrom.x, this.leapTo.z - this.leapFrom.z);
    holder.position.set(this.leapFrom.x, this.leapFrom.y + 0.25 * s, this.leapFrom.z);
    holder.rotation.y = yaw;
    holder.scale.set(SHADOW_THIN * s, s, s);
    if (n && this.shadowMat) {
      const copy = cloneSkinned(n.model);
      copy.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.material = this.shadowMat!;
        m.castShadow = false;
        m.receiveShadow = false;
        m.frustumCulled = false;
      });
      copy.position.set(0, 0, 0);
      copy.rotation.set(0, 0, 0);
      copy.scale.setScalar(1);
      holder.add(copy);
    } else {
      // 白模兜底：一块画着鹿的薄板
      const m = new THREE.Mesh(Geo.box(1, 1.7, 1.3), this.shadowMat ?? this.ownMaterial(new THREE.MeshBasicMaterial({ color: C.mural, transparent: true, opacity: 0.8 })));
      m.position.y = 1.0;
      holder.add(m);
    }
    this.ctx.stageGroup.add(holder);
    const from = this.leapFrom.clone(), to = this.leapTo.clone();
    const cancelLane = this.hazards.lineWarning(from.x, from.y, from.z, yaw, from.distanceTo(to), SHADOW_RADIUS * 0.9, SHADOW_DELAY, C.lane, 0, 'hazard');
    this.shadows.push({ holder, from, to, t: 0, hit: false, cancelLane });
    for (let i = 0; i < 3; i++) this.ctx.fx.burst(_p.set(from.x, from.y + 1.2 * s, from.z), PIGMENTS[(i * 3 + this.shadows.length) % PIGMENTS.length], 6, 2.5, 0.6, 0.08 * s, 2);
    this.ctx.audio.play('skill_buff', { position: from, volume: 0.55, pitch: 1.25 });
  }

  /** 影子：先立着（微微颤），到点贴地沿路线冲，撞到人一下；冲到头碎成颜料屑 */
  private tickShadows(dt: number): void {
    const s = this.sizeScale;
    for (let i = this.shadows.length - 1; i >= 0; i--) {
      const sh = this.shadows[i];
      sh.t += dt;
      const h = sh.holder;
      if (sh.t < SHADOW_DELAY) {
        // 立着：像墙皮一样轻轻起伏，快冲的时候抖得厉害
        const k = sh.t / SHADOW_DELAY;
        h.position.y = sh.from.y + 0.25 * s + Math.sin(sh.t * 3) * 0.04 + (k > 0.8 ? Math.sin(sh.t * 60) * 0.03 : 0);
        continue;
      }
      const len = sh.from.distanceTo(sh.to), u = Math.min(1, ((sh.t - SHADOW_DELAY) * SHADOW_SPEED) / Math.max(0.1, len));
      h.position.lerpVectors(sh.from, sh.to, u);
      h.position.y += 0.15 * s;
      if (sh.t - dt < SHADOW_DELAY) this.ctx.audio.play('enemy_charge', { position: h.position, volume: 0.7, pitch: 1.5 });
      if (Math.random() < dt * 30) this.ctx.fx.burst(_p.copy(h.position).setY(h.position.y + 0.9 * s), PIGMENTS[Math.floor(Math.random() * PIGMENTS.length)], 2, 1.5, 0.4, 0.07 * s, 1);
      if (!sh.hit && this.alive) {
        const pl = this.ctx.player.position;
        if (Math.hypot(pl.x - h.position.x, pl.z - h.position.z) < SHADOW_RADIUS * s && pl.y - h.position.y < 1.8 && pl.y - h.position.y > -1) {
          sh.hit = true;
          this.hazards.blast(h.position.x, h.position.y, h.position.z, SHADOW_RADIUS * s * 1.3, NINE_DEER_DEF.damage * SHADOW_DAMAGE, { knockback: 9, knockUp: 4, maxHeight: 2 });
        }
      }
      if (u >= 1) { this.burstShadow(sh); this.shadows.splice(i, 1); }
    }
  }

  private burstShadow(sh: MuralShadow): void {
    sh.cancelLane();
    const s = this.sizeScale;
    sh.holder.getWorldPosition(_p);
    _p.y += 1.0 * s;
    for (let i = 0; i < 4; i++) this.ctx.fx.burst(_p, PIGMENTS[(i * 2 + 1) % PIGMENTS.length], 8, 3.5, 0.7, 0.09 * s, 6);
    sh.holder.removeFromParent();
  }

  private clearShadows(): void {
    for (const sh of this.shadows) { sh.cancelLane(); sh.holder.removeFromParent(); }
    this.shadows.length = 0;
  }

  private beginLook(): void {
    this.leapsSinceLook = 0;
    this.lookAfter = this.ctx.rng.int(LOOK_AFTER[0], LOOK_AFTER[1]);
    this.looking = true;
    this.headRadius = this.restHeadRadius * LOOK_HEAD;
    this.setState('look');
    this.ctx.audio.play('pipa_bless', { position: this.position, volume: 0.45, pitch: 1.4 });
  }

  private endLook(): void {
    if (this.looking) {
      this.looking = false;
      this.headRadius = this.restHeadRadius;
    }
    // 回过神来立刻跳开
    this.leapCd = 0;
    this.setState('trot');
  }

  private beginAim(): void {
    this.chargeCd = this.ctx.rng.range(CHARGE_COOLDOWN[0], CHARGE_COOLDOWN[1]);
    const pl = this.ctx.player.position;
    this.chargeDir.set(pl.x - this.position.x, 0, pl.z - this.position.z).normalize();
    this.laneCancel = this.hazards.lineWarning(this.position.x, this.position.y, this.position.z, Math.atan2(this.chargeDir.x, this.chargeDir.z), CHARGE_SPEED * CHARGE_MAX, 1.0 * this.sizeScale, AIM_TIME, C.gold);
    this.setState('aim');
    this.ctx.audio.play('telegraph', { position: this.position, volume: 0.6 });
  }

  private beginCharge(): void {
    this.chargeHit = false;
    this.accel = 70;
    this.setState('charge');
    this.ctx.audio.play('enemy_charge', { position: this.position, volume: 0.9, pitch: 1.1 });
  }

  private endCharge(): void {
    this.accel = 18;
    this.laneCancel?.();
    this.laneCancel = null;
    this.releaseAttack();
    this.setState('trot');
  }

  private stumble(): void {
    this.accel = 18;
    this.velocity.set(0, this.velocity.y, 0);
    this.laneCancel?.();
    this.laneCancel = null;
    this.localPoint(0, 1.7, 0.6, _p);
    this.ctx.fx.burst(_p, C.dust, 18, 4, 0.7, 0.3 * this.sizeScale, 6);
    this.ctx.audio.play('boss_slam', { position: _p, volume: 0.7, pitch: 1.2 });
    this.setState('stagger');
  }

  // ───────────── 打断 / 死亡 ─────────────

  protected override cancelAttack(): void {
    const st = this.state;
    if (st === 'aim' || st === 'charge') { this.laneCancel?.(); this.laneCancel = null; this.accel = 18; this.setState('trot'); }
  }

  protected override onDeath(r: DamageResult): void {
    this.looking = false;
    super.onDeath(r);
    this.laneCancel?.();
    this.hazards.clear();
    if (attackDirector.purging) { this.clearShadows(); return; }
    // 场上的壁画影一起碎掉
    for (const sh of this.shadows) this.burstShadow(sh);
    this.shadows.length = 0;
    const c = this.getBodyCenter(new THREE.Vector3()), k = this.sizeScale;
    for (const col of PIGMENTS) this.ctx.fx.burst(c, col, 9, 5, 1.1, 0.1 * k, 3);
    this.ctx.audio.play('pipa_bless', { position: c, volume: 0.8, pitch: 0.75 });
  }

  /** 死：身子沿左右方向压扁、回到壁画里，最后一片片剥落 */
  protected override animateDeath(t: number): void {
    const s = this.sizeScale;
    this.model.scale.set(Math.max(0.01, s * (1 - smooth(t * 1.4) * (1 - SHADOW_THIN))), s, s);
    this.model.position.y = 0;
    if (t > 0.7) this.model.scale.y = s * Math.max(0.01, 1 - (t - 0.7) / 0.3);
    if (t > 0.6 && Math.random() < 0.5) {
      this.getBodyCenter(_p);
      this.ctx.fx.burst(_p, PIGMENTS[Math.floor(Math.random() * PIGMENTS.length)], 3, 2, 0.6, 0.08 * s, 2);
    }
  }

  protected override onDispose(): void {
    super.onDispose();
    this.laneCancel?.();
    this.hazards.clear();
    this.clearShadows();
  }

  // ───────────── 姿态 ─────────────

  protected override pose(dt: number): void {
    const st = this.state;
    const k = (rate: number): number => 1 - Math.exp(-rate * dt);
    // 跃：身体沿一条抛物线从起跳点飞到落点（不走碰撞——跃得过矮墙），逻辑位置跟着走
    if (st === 'leap') {
      const u = clamp01(this.stateTime / LEAP_TIME);
      this.position.lerpVectors(this.leapFrom, this.leapTo, u);
      const arc = Math.sin(Math.PI * u) * LEAP_HEIGHT * this.sizeScale;
      this.position.y += arc;
      this.velocity.set(0, 0, 0);
      this.visualLift = arc;
    }
    this.pCrouch = mix(this.pCrouch, st === 'crouch' ? smooth(this.stateTime / CROUCH_TIME) : st === 'land' ? Math.max(0, 1 - this.stateTime / LAND_TIME) * 0.6 : 0, k(st === 'crouch' ? 14 : 8));
    this.pAir = mix(this.pAir, st === 'leap' ? 1 : 0, k(st === 'leap' ? 16 : 10));
    this.pLand = mix(this.pLand, st === 'land' ? 1 : 0, k(12));
    this.pAim = mix(this.pAim, st === 'aim' ? smooth(this.stateTime / AIM_TIME) : 0, k(12));
    this.pCharge = mix(this.pCharge, st === 'charge' ? 1 : 0, k(10));
    this.pLook = mix(this.pLook, st === 'look' ? 1 : 0, k(st === 'look' ? 5 : 7));
    this.pStagger = mix(this.pStagger, st === 'stagger' ? 1 : 0, k(st === 'stagger' ? 12 : 5));
    if (dt > 0) this.yawRate = mix(this.yawRate, wrapAngle(this.facing - this.lastFacing) / dt, k(10));
    this.lastFacing = this.facing;
    if (this.nativeBody) this.poseNative(this.nativeBody, dt);
    else this.poseBlockout();
    this.poseAntlerGlow(dt);
  }

  private poseBlockout(): void {
    const amp = Math.min(1, Math.hypot(this.velocity.x, this.velocity.z) / Math.max(0.5, this.def.speed)), ph = this.walkPhase;
    this.bodyPart.position.y = 1.15 - 0.2 * this.pCrouch;
    this.bodyPart.rotation.x = -0.15 * this.pAir;
    this.neckPart.rotation.set(0.3 * (this.pAim + this.pCharge), 0.9 * this.pLook, 0);
    for (const [i, leg] of this.legParts.entries()) {
      const front = i < 2;
      leg.rotation.x = Math.sin(ph + (i === 0 || i === 3 ? 0 : Math.PI)) * 0.5 * amp + (front ? -0.7 : 0.6) * this.pAir;
    }
  }

  /**
   * 美术骨骼动画（creature_rigs/SK_Elite_NineDeer.json）。模型空间：X = 鹿的左侧，Y = 上，Z = 前；绕 +X 正转 = 前倾（低头）。
   * - 小跑：对角步（左前 + 右后一组），头稳着、身子轻轻起伏；脚按身体相对地面的速度 + 转身反着划，不打滑。
   * - 起跳：后腿蹲、前腿收、头一低 → 腾空前腿往前收起、后腿往后蹬直、头抬起 → 落地一蹲。
   * - 角撞：低头、鹿角朝前（前摇时角上一团金光）；趔趄：头一甩、身子一晃。
   * - 回眸：身子背过去，脖子和头转回来看你（壁画上那个姿势）。尾巴：受惊（起跳、角撞）往上一翘。
   * 幅度压在 ROM 审查过的范围里（registry.toml 的 [assets.SK_Elite_NineDeer.rom]）。
   */
  private poseNative(n: NativeBody, dt: number): void {
    const P = n.pose, s = this.sizeScale;
    P.reset();
    const sn = Math.sin(this.facing), cs = Math.cos(this.facing);
    const vx = (this.velocity.x * cs - this.velocity.z * sn) / s, vz = (this.velocity.x * sn + this.velocity.z * cs) / s;
    const yaw = THREE.MathUtils.clamp(this.yawRate, -3, 3);
    const air = this.pAir, crouch = this.pCrouch, look = this.pLook, aim = this.pAim, charge = this.pCharge, stagger = this.pStagger;
    const measure = (Math.hypot(vx, vz) + Math.abs(yaw) * 0.6) * (1 - air);
    const moving = clamp01(measure / 0.3);
    const freq = measure > 0.05 ? THREE.MathUtils.clamp((measure * GAIT_DUTY) / GAIT_STRIDE, GAIT_FREQ[0], GAIT_FREQ[1]) : 0;
    this.gait = (this.gait + freq * dt) % 1;
    const ph = this.gait * Math.PI * 2;
    const stance = freq > 0 ? GAIT_DUTY / freq : 0;
    // 身子：小跑起伏；蹲、腾空的前后倾；趔趄一晃；回眸身子微微侧
    P.translate('hips', 0, 0.03 * moving * Math.abs(Math.sin(ph * 2)) - 0.16 * crouch, 0);
    P.rotate('hips', AX, 0.12 * crouch - 0.15 * air + 0.06 * charge + 0.08 * Math.sin(this.age * 12) * stagger);
    P.rotate('hips', AZ, 0.12 * Math.sin(this.age * 8) * stagger + 0.05 * look);
    // 脖子和头：起跳前低头、腾空抬头；角撞低头角朝前；回眸转头看身后；平时轻轻点
    const nod = 0.03 * Math.sin(ph * 2) * moving + 0.02 * Math.sin(this.age * 1.4);
    P.rotate('neck_1', AX, 0.15 * crouch - 0.15 * air + 0.25 * Math.max(aim, charge) + nod);
    P.rotate('neck_2', AX, 0.22 * Math.max(aim, charge) + 0.05 * crouch);
    P.rotate('head', AX, 0.18 * Math.max(aim, charge) - 0.06 * air + 0.12 * Math.sin(this.age * 9) * stagger);
    // 回眸：转向人的那一侧（人在左后方就往左转）
    const pl = this.ctx.player.position;
    const rel = wrapAngle(Math.atan2(pl.x - this.position.x, pl.z - this.position.z) - this.facing);
    const side = rel >= 0 ? 1 : -1;
    P.rotate('neck_1', AY, side * 0.35 * look);
    P.rotate('neck_2', AY, side * 0.4 * look);
    P.rotate('head', AY, side * 0.35 * look);
    P.rotate('neck_1', AZ, side * 0.04 * look);
    P.rotate('head', AZ, -side * 0.08 * look);
    // 尾巴：受惊一翘
    P.rotate('tail_1', AX, -0.4 * Math.max(air, crouch, charge * 0.6));
    // 腿：对角步两骨 IK；起跳蹲、腾空收腿
    for (const [i, leg] of LEGS.entries()) {
      const b1 = `leg_${leg.id}_1`, b2 = `leg_${leg.id}_2`, b3 = `foot_${leg.id}`;
      if (air > 0.05) {
        // 腾空：前腿往前收起、后腿往后蹬直（按 ROM 的 leap 姿势），和地上的步子按 air 混
        const w = air;
        if (leg.front) { P.rotate(b1, AX, -0.7 * w); P.rotate(b2, AX, 1.2 * w); }
        else { P.rotate(b1, AX, 0.6 * w); P.rotate(b2, AX, -0.2 * w); }
        if (w > 0.6) continue;
      }
      const rest = P.restPosition(b3);
      if (!rest) continue;
      const tgt = _legT[i];
      const fx = -vx + yaw * rest.z, fz = -vz - yaw * rest.x;
      let sx = fx * stance, sz = fz * stance;
      const sl = Math.hypot(sx, sz);
      if (sl > GAIT_STRIDE) { sx *= GAIT_STRIDE / sl; sz *= GAIT_STRIDE / sl; }
      const u = (this.gait + leg.group) % 1;
      if (moving > 0.4 && this.legU[i] > GAIT_DUTY && u < GAIT_DUTY) this.footfall(b3);
      this.legU[i] = u;
      let along: number, dy = 0;
      if (u < GAIT_DUTY) along = u / GAIT_DUTY - 0.5;
      else {
        const t = (u - GAIT_DUTY) / (1 - GAIT_DUTY);
        along = 0.5 - t * t * (3 - 2 * t);
        dy = Math.sin(t * Math.PI) * GAIT_LIFT * moving;
      }
      tgt.set(rest.x + sx * along, rest.y + dy, rest.z + sz * along);
      // 蹲：蹄子钉在地上（身子往下压，膝盖自己弯）
      P.twoBoneIK(b1, b2, b3, tgt, 1);
    }
  }

  /** 角撞前摇 / 冲锋时鹿角上一团金光 */
  private poseAntlerGlow(dt: number): void {
    const g = this.antlerGlow;
    if (!g) return;
    const on = this.alive ? Math.max(this.pAim, this.pCharge * 0.8) : 0;
    (g.material as THREE.SpriteMaterial).opacity = mix((g.material as THREE.SpriteMaterial).opacity, on * (0.75 + 0.25 * Math.sin(this.age * 20)), 1 - Math.exp(-14 * dt));
    g.visible = (g.material as THREE.SpriteMaterial).opacity > 0.02;
    if (!g.visible) return;
    const anchor = this.headBone ?? this.headPart;
    anchor.updateWorldMatrix(true, false);
    anchor.localToWorld(_p.set(0, 0.1, 0));
    _p.y += 0.28 * this.sizeScale;
    this.model.worldToLocal(_p);
    g.position.copy(_p);
    this.model.getWorldScale(_s);
    g.scale.setScalar((1.6 * this.sizeScale) / Math.max(1e-3, _s.x));
  }

  private footfall(bone: string): void {
    const b = this.nativeBody?.pose.bone(bone);
    if (!b || this.distToPlayerXZ() > 26) return;
    b.getWorldPosition(_p);
    _p.y = this.position.y + 0.05;
    this.ctx.fx.burst(_p, C.dust, 2, 1.4, 0.35, 0.12 * this.sizeScale, 5);
    if (bone === 'foot_FL') this.ctx.audio.play('footstep', { position: _p, volume: 0.35, pitch: 1.3 });
  }
}
