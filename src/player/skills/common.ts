/**
 * 英雄技能共用工具：伤害请求构造、出手点 / 投掷速度、冲击波、眩晕、持续效果会话、地面裂纹贴花。
 * 只依赖 core/types 的接口与冻结基础设施。
 */
import * as THREE from 'three';
import type { DamageRequest, Element, GameContext, IEnemy, SkillDef } from '../../core/types';
import { clamp, clamp01 } from '../../core/math';

/**
 * 本模块内部使用的技能定义扩展：reset 用于开新局 / 换英雄时立即终止持续效果并撤销全部修饰。
 * 仍然满足 SkillDef 契约，外部系统无需感知。
 */
export interface HeroSkillDef extends SkillDef {
  reset?(ctx: GameContext): void;
}

/** 技能配色 */
export const SKILL_COLORS = {
  fire: 0xff6a1f,
  fireCore: 0xffd27a,
  ember: 0xff9a3c,
  shock: 0x6fd8ff,
  shockCore: 0xe8fbff,
  earth: 0xc9a36b,
  gold: 0xffc861,
  dust: 0x9c8466,
} as const;

const _up = new THREE.Vector3(0, 1, 0);
const _aim = new THREE.Vector3();
const _right = new THREE.Vector3();
const _body = new THREE.Vector3();
const _ep = new THREE.Vector3();
const _wave = new THREE.Vector3();
const _imp = new THREE.Vector3();
const _queryOut: IEnemy[] = [];

/** 技能伤害请求（source = skill，Combat 会乘 skillDamagePct） */
export function skillHit(base: number, element: Element, elementChance = 0): DamageRequest {
  return { base, element, source: 'skill', elementChance, procDepth: 0 };
}

/** PlayerController 在 IPlayer 之外提供的技能用接口（按可选调用，保持对契约的松耦合） */
interface PlayerSkillHooks {
  cancelDash(): void;
}

/** 结束玩家当前的冲刺（冲刺会每帧覆盖速度，位移类技能需要先打断它） */
export function cancelDash(ctx: GameContext): void {
  (ctx.player as unknown as Partial<PlayerSkillHooks>).cancelDash?.();
}

/** 爆心 center 能否波及敌人：身体中心或头部任一点与 center 之间无静态遮挡（与 Combat.explode 的判定一致） */
export function exposedTo(ctx: GameContext, e: IEnemy, center: THREE.Vector3): boolean {
  e.getBodyCenter(_ep);
  if (!ctx.world.segmentBlocked(center, _ep)) return true;
  e.getHeadCenter(_ep);
  return !ctx.world.segmentBlocked(center, _ep);
}

/** 范围类技能的半径倍率（爆炸范围属性） */
export function radiusScale(ctx: GameContext): number {
  return ctx.player.stats.mult('explosionRadiusPct');
}

/** 手边出手点相对眼睛的偏移（Unity SkillFx.SafeHandOrigin）：右 0.24 × side、下 0.2（视线的上方向）、前 0.45 */
export const HAND_ORIGIN = { Right: 0.24, Down: 0.2, Forward: 0.45, RadiusMin: 0.02, RadiusMax: 0.3, Skin: 0.02 } as const;

const _handUp = new THREE.Vector3();
const _handDir = new THREE.Vector3();
const _handHit = { distance: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(), box: null as never };

/**
 * 第一人称「手部」出手点（Unity SkillFx.SafeHandOrigin）：眼前略偏右下（side = 1 右手 / −1 左手）。
 * 从眼睛往那个点扫，半路碰到墙就停在墙前——贴墙出手时半径 radius 的投射物不会生在墙里。
 * Unity 用球扫（SphereCast）；网页的碰撞没有球扫，用射线多探出一个半径代替（正对着墙时等价，擦边时略保守）
 */
export function handOrigin(ctx: GameContext, out: THREE.Vector3, side = 1, radius = 0.2): THREE.Vector3 {
  const p = ctx.player;
  p.getAimDirection(_aim);
  _right.crossVectors(_aim, _up);
  if (_right.lengthSq() < 1e-6) _right.set(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
  _right.normalize();
  _handUp.crossVectors(_right, _aim).normalize();
  out.copy(p.eye).addScaledVector(_right, HAND_ORIGIN.Right * side).addScaledVector(_handUp, -HAND_ORIGIN.Down).addScaledVector(_aim, HAND_ORIGIN.Forward);
  _handDir.subVectors(out, p.eye);
  const len = _handDir.length();
  if (len < 1e-4) return out.copy(p.eye);
  _handDir.multiplyScalar(1 / len);
  const r = clamp(radius, HAND_ORIGIN.RadiusMin, HAND_ORIGIN.RadiusMax);
  const hit = ctx.world.raycast(p.eye, _handDir, len + r, _handHit as never);
  if (hit) out.copy(p.eye).addScaledVector(_handDir, Math.max(0, hit.distance - r - HAND_ORIGIN.Skin));
  return out;
}

/** 投掷速度：沿准星方向 speed，额外上抛 lift，并继承部分玩家水平速度 */
export function throwVelocity(ctx: GameContext, speed: number, lift: number, out: THREE.Vector3): THREE.Vector3 {
  const p = ctx.player;
  p.getAimDirection(out).multiplyScalar(speed);
  out.y += lift;
  out.x += p.velocity.x * 0.35;
  out.z += p.velocity.z * 0.35;
  return out;
}

/**
 * 眩晕：本模块不直接写 enemy.stunTime，统一交给 Combat.applyStatus 施加。
 * 时长缩放全部由 Combat 的状态系统决定，与 BossBase 的规则一致：精英缩短；首领取 min(0.35 秒, ×0.35) 并进入免疫期；
 * 敌人此刻 stunImmune（Boss 出招 / 登场 / 阶段转换等）或 untargetable 时 Combat 直接忽略。
 * 这里先按契约自查一次 stunImmune / untargetable，免得白调一次（也不依赖 Combat 的实现细节）。
 */
export function stunEnemy(ctx: GameContext, e: IEnemy, seconds: number): void {
  if (!e.alive || !(seconds > 0)) return;
  if (e.stunImmune === true || e.untargetable === true) return;
  ctx.combat.applyStatus(e, 'stun', 0, seconds);
}

/** 找到地面：point 正下方最高的地面高度（找不到时退回竞技场地面） */
export function groundYBelow(ctx: GameContext, point: THREE.Vector3): number {
  const gy = ctx.world.groundHeight(point.x, point.z, point.y + 0.35, 0.05);
  if (gy > -Infinity) return gy;
  return ctx.stage.arena?.floorY ?? 0;
}

export interface ShockwaveOptions {
  /** 最终半径（已乘范围倍率） */
  radius: number;
  /** 基础伤害（source=skill），0 = 只击退不伤害 */
  base: number;
  element?: Element;
  elementChance?: number;
  /** 水平击退速度（m/s，中心处） */
  knockback: number;
  /** 上抛速度（m/s，中心处） */
  lift: number;
  /** 眩晕秒数 */
  stun?: number;
  /** 伤害边缘衰减（缺省 0.45） */
  falloff?: number;
  color: number;
  secondaryColor?: number;
  /** 地面裂纹贴花 */
  crack?: boolean;
  /** 将命中与产生它的招式关联，避免把破盾反震算作蒸汽。 */
  tags?: string[];
}

/**
 * 以脚底点 center 为圆心释放冲击波：范围伤害 + 向外击退 + 可选眩晕 + 地面冲击环特效。
 *
 * 不走 combat.explode：冲击波是「砸地」而不是爆炸——explode 会给每一击加 'explosion' 标签（吃爆炸伤害加成），
 * 击退规则也由它决定。这里逐个敌人调用 combat.damageEnemy（source 'skill'、knockback 0），
 * 距离衰减与遮挡判定与 explode 相同（爆心到敌人竖直胶囊表面；身体中心与头部都被墙挡住则完全不受影响），
 * 击退 / 上抛 / 眩晕只施加一次。返回被伤害命中的敌人数量。
 */
export function shockwave(ctx: GameContext, center: THREE.Vector3, o: ShockwaveOptions): number {
  if (!(o.radius > 0) || !Number.isFinite(o.radius)) return 0;
  // 先拷出圆心：伤害结算会同步派发事件，调用方传进来的临时向量可能在监听者里被改写
  const ox = center.x, oy = center.y, oz = center.z;
  if (!Number.isFinite(ox + oy + oz)) return 0;
  const R = o.radius;
  const falloff = clamp01(o.falloff ?? 0.45);
  const element = o.element ?? 'none';
  const cy = oy + 0.9;
  _wave.set(ox, cy, oz);
  _queryOut.length = 0;
  // 拷贝一份：伤害事件的监听者可能嵌套查询敌人
  const targets = ctx.enemies.queryRadius(_wave, R, _queryOut).slice();
  _queryOut.length = 0;

  let hits = 0;
  for (let i = 0; i < targets.length; i++) {
    const e = targets[i];
    _wave.set(ox, cy, oz);
    // 不可选中的敌人（queryRadius 按契约已跳过，这里兜底）：伤害 Combat 会忽略，但击退 / 眩晕是直接写敌人的，同样跳过
    if (!e.alive || e.untargetable === true || !exposedTo(ctx, e, _wave)) continue;
    let dx = e.position.x - ox;
    let dz = e.position.z - oz;
    let h = Math.hypot(dx, dz);
    if (h < 1e-3) {
      const a = Math.random() * Math.PI * 2;
      dx = Math.cos(a);
      dz = Math.sin(a);
    } else {
      dx /= h;
      dz /= h;
    }
    // 爆心到敌人竖直胶囊（轴线）的最近距离，减去半径 = 到体表的距离（高大的敌人在脚边挨砸也吃满）
    const py = e.position.y;
    const lo = py + Math.min(e.radius, e.height * 0.5);
    const hi = Math.max(lo, py + e.height - e.radius);
    const dy = clamp(cy, lo, hi) - cy;
    const surf = Math.max(0, Math.sqrt(h * h + dy * dy) - e.radius);
    const t = clamp01(surf / R);

    if (o.base > 0) {
      const req = skillHit(o.base * (1 - (1 - falloff) * t), element, o.elementChance ?? 0);
      req.knockback = 0;
      if (o.tags) req.tags = o.tags;
      req.point = e.getHeadCenter(new THREE.Vector3());
      req.point.y += 0.2;
      req.direction = new THREE.Vector3(dx, 0.35, dz).normalize();
      const r = ctx.combat.damageEnemy(e, req);
      if (r && !r.immune) hits++;
    }
    if (!e.alive) continue;
    const k = 1 - 0.5 * t;
    // 同 Unity SkillFx：先记水平击退，再上抛——launchUp 把还没推完的水平击退一起带上天（地面敌人，StandardEnemy）；
    // 没有 launchUp 的（首领、第四章适配层）照旧把上抛并进击退冲量
    const launch = (e as { launchUp?: (v: number) => boolean }).launchUp;
    _imp.set(dx * o.knockback * k, launch ? 0 : o.lift * k, dz * o.knockback * k);
    e.knockback(_imp);
    if (launch && o.lift > 0) launch.call(e, o.lift * k);
    if (o.stun) stunEnemy(ctx, e, o.stun);
  }

  // 特效
  const secondary = o.secondaryColor ?? o.color;
  _wave.set(ox, oy + 0.08, oz);
  ctx.fx.ring(_wave, R, o.color, 0.45);
  ctx.fx.ring(_wave, R * 0.55, secondary, 0.3);
  _wave.y = oy + 0.3;
  ctx.fx.burst(_wave, SKILL_COLORS.dust, 28, R * 1.1, 0.7, 0.14, 14);
  ctx.fx.burst(_wave, secondary, 14, R * 1.4, 0.4, 0.06, 6);
  if (o.crack) {
    _wave.set(ox, oy, oz);
    spawnGroundCrack(ctx, _wave, R * 0.8, secondary, 1.6);
  }
  return hits;
}

/**
 * 半径内按距离由近到远取最多 max 个活着的敌人（需要视线时检查静态遮挡），结果写入 out。
 */
export function nearestEnemies(ctx: GameContext, center: THREE.Vector3, radius: number, max: number, out: IEnemy[], needLos = false): IEnemy[] {
  out.length = 0;
  _queryOut.length = 0;
  const list = ctx.enemies.queryRadius(center, radius, _queryOut);
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!e.alive) continue;
    if (needLos) {
      e.getBodyCenter(_body);
      if (ctx.world.segmentBlocked(center, _body)) continue;
    }
    out.push(e);
  }
  _queryOut.length = 0;
  // 部分选择排序：只排出最近的 max 个
  const n = out.length;
  const k = Math.min(max, n);
  for (let i = 0; i < k; i++) {
    let best = i;
    let bd = out[i].position.distanceToSquared(center);
    for (let j = i + 1; j < n; j++) {
      const d = out[j].position.distanceToSquared(center);
      if (d < bd) {
        bd = d;
        best = j;
      }
    }
    if (best !== i) {
      const tmp = out[i];
      out[i] = out[best];
      out[best] = tmp;
    }
  }
  out.length = k;
  return out;
}

// ───────────────────────────── 持续效果会话 ─────────────────────────────

/**
 * 持续型技能的生命周期：记录所有撤销函数（修饰、监听、flags），结束时逆序执行。
 * 兜底：换关（stage:loaded）、开新局、结算、回主菜单时自动结束（不触发「自然结束」效果）。
 */
export class EffectSession {
  active = false;
  private disposers: (() => void)[] = [];

  /** onEnd：无论自然结束还是兜底结束都会调用，用于复位技能内部状态 */
  constructor(private readonly onEnd?: () => void) {}

  begin(ctx: GameContext): void {
    this.end();
    this.active = true;
    const stop = () => this.end();
    this.track(ctx.events.on('stage:loaded', stop));
    this.track(ctx.events.on('run:started', stop));
    this.track(ctx.events.on('run:ended', stop));
    this.track(ctx.events.on('game:stateChanged', (e) => {
      if (e.to === 'menu') stop();
    }));
  }

  track(dispose: () => void): void {
    this.disposers.push(dispose);
  }

  end(): void {
    if (!this.active) return;
    this.active = false;
    const list = this.disposers;
    this.disposers = [];
    for (let i = list.length - 1; i >= 0; i--) {
      try {
        list[i]();
      } catch (err) {
        console.error('[Skill] dispose threw', err);
      }
    }
    this.onEnd?.();
  }
}

// ───────────────────────────── 地面裂纹贴花 ─────────────────────────────

let crackGeo: THREE.BufferGeometry | null = null;
const crackMats: THREE.MeshBasicMaterial[] = [];
let crackMatIndex = 0;

/** 程序化生成放射状裂纹（XZ 平面，半径约 1） */
function getCrackGeometry(): THREE.BufferGeometry {
  if (crackGeo) return crackGeo;
  const pos: number[] = [];
  const spikes = 13;
  for (let i = 0; i < spikes; i++) {
    const a = (i / spikes) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
    const len = 0.55 + Math.random() * 0.45;
    const w = 0.05 + Math.random() * 0.05;
    const r0 = 0.14;
    // 主裂纹
    pos.push(Math.cos(a - w) * r0, 0, Math.sin(a - w) * r0);
    pos.push(Math.cos(a) * len, 0, Math.sin(a) * len);
    pos.push(Math.cos(a + w) * r0, 0, Math.sin(a + w) * r0);
    // 分叉
    if (Math.random() < 0.6) {
      const mid = len * (0.45 + Math.random() * 0.2);
      const ba = a + (Math.random() < 0.5 ? -1 : 1) * (0.3 + Math.random() * 0.3);
      const bl = mid + len * 0.35;
      const mx = Math.cos(a) * mid, mz = Math.sin(a) * mid;
      pos.push(mx - Math.sin(a) * 0.025, 0, mz + Math.cos(a) * 0.025);
      pos.push(Math.cos(ba) * bl, 0, Math.sin(ba) * bl);
      pos.push(mx + Math.sin(a) * 0.025, 0, mz - Math.cos(a) * 0.025);
    }
  }
  // 中心凹坑
  const seg = 12;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    pos.push(0, 0, 0);
    pos.push(Math.cos(a1) * 0.2, 0, Math.sin(a1) * 0.2);
    pos.push(Math.cos(a0) * 0.2, 0, Math.sin(a0) * 0.2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeBoundingSphere();
  crackGeo = g;
  return g;
}

function nextCrackMaterial(color: number): THREE.MeshBasicMaterial {
  if (crackMats.length === 0) {
    for (let i = 0; i < 6; i++) {
      crackMats.push(new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 1,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }));
    }
  }
  const m = crackMats[crackMatIndex];
  crackMatIndex = (crackMatIndex + 1) % crackMats.length;
  m.color.setHex(color);
  m.opacity = 1;
  return m;
}

/** 地面发光裂纹，duration 秒内淡出（挂 stageGroup，换关自动移除） */
export function spawnGroundCrack(ctx: GameContext, center: THREE.Vector3, radius: number, color: number, duration: number): void {
  const mat = nextCrackMaterial(color);
  const mesh = new THREE.Mesh(getCrackGeometry(), mat);
  mesh.position.set(center.x, groundYBelow(ctx, center) + 0.03, center.z);
  mesh.rotation.y = Math.random() * Math.PI * 2;
  mesh.scale.setScalar(radius * 0.3);
  mesh.renderOrder = 2;
  ctx.stageGroup.add(mesh);
  ctx.tasks.tween(duration, (t) => {
    const grow = 1 - Math.pow(1 - Math.min(1, t * 6), 3);
    mesh.scale.setScalar(radius * (0.3 + 0.7 * grow));
    mat.opacity = t < 0.5 ? 1 : 1 - (t - 0.5) / 0.5;
  }, () => mesh.removeFromParent());
}

// ───────────────────────────── 投掷物外观（跟随抛物线的道具模型） ─────────────────────────────

/**
 * 让一个道具模型沿投射物的同一条抛物线飞行：投射物系统每帧先按重力改速度、再移动（半隐式欧拉），这里用同样的
 * 积分，所以模型和真正结算伤害的投射物重合。投射物本身用几乎不可见的外观（见 HIDDEN_PROJECTILE），模型负责
 * 被看见（core/types 的投射物外观是冻结契约，新增造型走这条路）。
 * spin：绕自身 X 轴的翻滚速度（弧度/秒）；onFrame 每帧回调（拖尾火星等）。返回 stop()：在投射物 onImpact 里调用，
 * 模型被移除；到 lifetime 或换关清场时也会自动移除。
 */
export function flyProp(ctx: GameContext, prop: THREE.Object3D, position: THREE.Vector3, velocity: THREE.Vector3,
  gravity: number, lifetime: number, spin: number, onFrame?: (pos: THREE.Vector3, dt: number) => void): () => void {
  const pos = position.clone();
  const vel = velocity.clone();
  prop.position.copy(pos);
  ctx.stageGroup.add(prop);
  let age = 0;
  let done = false;
  const stop = (): void => {
    done = true;
    prop.removeFromParent();
  };
  ctx.tasks.add((dt) => {
    if (done || !prop.parent) return true;
    age += dt;
    if (age > lifetime) {
      stop();
      return true;
    }
    vel.y -= gravity * dt;
    pos.addScaledVector(vel, dt);
    prop.position.copy(pos);
    prop.rotateX(spin * dt);
    onFrame?.(pos, dt);
    return false;
  });
  return stop;
}

/** 被 flyProp 模型替代外观的投射物：最小的光点造型 × 极小缩放，看不见但仍正常结算命中 / 爆炸 */
export const HIDDEN_PROJECTILE = { visual: 'orb', scale: 0.001 } as const;
