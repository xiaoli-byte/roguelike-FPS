/**
 * 烛龙的四招：吹气为冬、呼气为夏、尾扫、烛照（数值 ZhulongPlans.ts）。
 * 头颈的俯仰由招式写 Zhulong.breathe / lookUp / glare，朝向经 Zhulong.faceClamped（最多偏离朝外 100°）。
 */
import * as THREE from 'three';
import type { BossMoveSpec } from '../framework/BossDef';
import type { BeamMesh } from '../Visuals';
import { chillPlayer } from '../../fx/FrostPackFx';
import { LordBrain } from '../lords/LordBrain';
import { LordMove } from '../lords/LordMove';
import type { Zhulong } from './Zhulong';
import { ZhulongFrostPlan, ZhulongGlarePlan, ZhulongHeatPlan, ZhulongPalette, ZhulongSweepPlan } from './ZhulongPlans';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const DEG = Math.PI / 180;
const smooth = LordBrain.smooth;

abstract class ZhulongMove extends LordMove {
  constructor(spec: BossMoveSpec, protected readonly zl: Zhulong) {
    super(spec, zl);
  }

  /** 没有动画片段：头颈是代码摆的 */
  protected override get clip(): string | null {
    return null;
  }

  protected override onEnd(cancelled: boolean): void {
    this.zl.breathe = 0;
    this.zl.lookUp = 0;
    this.zl.glare = 0;
    this.zlEnd(cancelled);
  }

  protected zlEnd(_cancelled: boolean): void {}

  /** 头下方的地面点（扇形预警的原点）。烛龙盘在泉床里，比人站的地面低：预警贴片抬到「泉床、人脚下」里高的那个，免得埋进地里 */
  protected base(out: THREE.Vector3): THREE.Vector3 {
    this.zl.mouthPoint(out);
    return out.setY(this.warnY(out));
  }

  protected warnY(p: THREE.Vector3): number {
    const g = this.lord.groundAt(p);
    const pl = this.ctx.player;
    return pl.alive && pl.onGround ? Math.max(g, pl.position.y) : Math.max(g, this.lord.groundAt(pl.position));
  }
}

// ───────────── 吐息（冬 / 夏共用） ─────────────

let flowTex: THREE.DataTexture | null = null;
/** 气流贴图：可平铺的值噪声（几层叠起来），沿锥体往外流，让吐息像一股翻滚的气而不是一道光 */
function breathFlow(): THREE.DataTexture {
  if (flowTex) return flowTex;
  const n = 128, d = new Uint8Array(n * n * 4);
  const lattice = (s: number): Float32Array => {
    const g = new Float32Array(s * s);
    let seed = s * 7919;
    for (let i = 0; i < g.length; i++) { seed = (seed * 16807) % 2147483647; g[i] = seed / 2147483647; }
    return g;
  };
  const octaves = [4, 8, 16, 32].map(s => ({ s, g: lattice(s) }));
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    let v = 0, w = 0, amp = 1;
    for (const { s, g } of octaves) {
      const fx = x / n * s, fy = y / n * s, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
      const at = (i: number, j: number): number => g[((j % s) * s) + (i % s)];
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx, b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
      v += (a + (b - a) * sy) * amp;
      w += amp;
      amp *= 0.55;
    }
    const k = Math.max(0, Math.min(1, (v / w - 0.32) * 2.2));
    const i = (y * n + x) * 4;
    d[i] = d[i + 1] = d[i + 2] = Math.round(k * k * 255);
    d[i + 3] = 255;
  }
  flowTex = new THREE.DataTexture(d, n, n);
  flowTex.wrapS = flowTex.wrapT = THREE.RepeatWrapping;
  flowTex.magFilter = flowTex.minFilter = THREE.LinearFilter;
  flowTex.needsUpdate = true;
  return flowTex;
}

let coneGeo: THREE.ConeGeometry | null = null;
/** 尖在原点、沿 +Y 张开、长 1、底半径 1 的开口锥 */
function breathCone(): THREE.ConeGeometry {
  if (coneGeo) return coneGeo;
  coneGeo = new THREE.ConeGeometry(1, 1, 28, 6, true);
  coneGeo.translate(0, -0.5, 0);
  coneGeo.rotateX(Math.PI);
  // 顶点色：靠嘴的一头亮、远端淡下去（加色混合下当透明度用）
  const pos = coneGeo.getAttribute('position');
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const k = Math.max(0, 1 - y) ** 1.3 * Math.min(1, y * 6 + 0.2);
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = k;
  }
  coneGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return coneGeo;
}

/**
 * 吐息：仰头一吸（windup，脖子往后），然后朝人吹出一扇（active，慢慢追着人转）。
 * 打人：人在嘴的水平射程以内、偏离吹的方向不超过半角、嘴到人胸口不被墙柱挡住 → 每 Tick 一下。
 */
abstract class ZhulongBreath extends ZhulongMove {
  protected yaw = 0;
  protected tickAcc = 0;
  private cone: THREE.Mesh | null = null;
  private inner: THREE.Mesh | null = null;
  private zones = 0;
  hitsDealt = 0;

  protected abstract get half(): number;
  protected abstract get range(): number;
  protected abstract get color(): number;
  protected abstract get core(): number;
  protected abstract hit(from: THREE.Vector3, dir: THREE.Vector3): void;
  protected abstract leave(p: THREE.Vector3): void;

  protected override prepare(): void {
    this.yaw = this.zl.clampYaw(this.yawToPlayer);
    this.tickAcc = 0;
    this.zones = 0;
    this.hitsDealt = 0;
  }

  protected override telegraph(): void {
    this.warnSector(this.base(_a), this.yaw, this.half + 3, this.range, this.windupTime + 0.3);
  }

  protected override onWindup(dt: number): void {
    const k = Math.min(1, this.stageT / Math.max(0.1, this.windupTime));
    this.zl.breathe = -smooth(k / 0.8);
    this.zl.lookUp = 0.12 * smooth(k);
    this.zl.faceClamped(70, dt, this.yaw);
    // 吸气：嘴前的气往嘴里收
    if (this.chance(dt * 22)) {
      const m = this.zl.mouthPoint(_a);
      const f = LordBrain.dir(this.lord.facingDeg, _b);
      _c.copy(m).addScaledVector(f, this.rng(2, 5)).add(_d.set(this.rng(-1.5, 1.5), this.rng(-1.5, 1), this.rng(-1.5, 1.5)));
      this.ctx.fx.burst(_c, this.color, 1, -4, 0.45, 0.25, 0);
    }
  }

  protected override onActiveBegin(): void {
    this.markRelease();
    this.zl.breathe = 1;
    this.zl.lookUp = 0;
    const blend = THREE.AdditiveBlending;
    const mk = (c: number, o: number): THREE.Mesh => {
      const map = breathFlow().clone();
      map.needsUpdate = true;
      map.repeat.set(3, 1.6);
      const m = new THREE.Mesh(breathCone(), new THREE.MeshBasicMaterial({ color: c, map, vertexColors: true, transparent: true, opacity: o, depthWrite: false, blending: blend, side: THREE.DoubleSide, toneMapped: false }));
      m.frustumCulled = false;
      m.renderOrder = 5;
      this.ctx.stageGroup.add(m);
      return m;
    };
    this.cone = mk(this.color, 0);
    this.inner = mk(this.id === 'frost' ? this.core : ZhulongPalette.HeatMid, 0);
    this.sfx(this.id === 'frost' ? 'shield_recharge' : 'skill_fire', 1, this.id === 'frost' ? 0.5 : 0.6);
    this.lord.quake(0.15, this.active, 30);
  }

  protected override onActive(dt: number): void {
    // 慢慢追着人转（25°/s）
    // 追人的速度（度 / 秒）：横着跑跑得出这口气（自动对战测过：25°/s 时 20 m 外一口气横扫十几米、1.4 s 里出不去，9 秒打死人）
    this.yaw = LordBrain.moveTowardsAngle(this.yaw, this.zl.clampYaw(this.yawToPlayer), ZhulongFrostPlan.Track * dt);
    this.zl.faceClamped(90, dt, this.yaw);
    const k = this.stageT / Math.max(0.1, this.active);
    const grow = smooth(k / 0.25), fade = 1 - smooth((k - 0.85) / 0.15);
    const from = this.zl.mouthPoint(_a);
    // 吹的方向：水平按 yaw，往下压到人脚边（远近按人此刻的水平距离，夹在 8..range）
    const pl = this.ctx.player.position;
    const dh = Math.max(8, Math.min(this.range * 0.9, Math.hypot(pl.x - from.x, pl.z - from.z)));
    const yr = this.yaw * DEG;
    // 地面从人这一层往下找（从嘴的高度往下找会落在盐柱、石柱顶上——地上的霜 / 火就浮在半空）
    const gx = from.x + Math.sin(yr) * dh, gz = from.z + Math.cos(yr) * dh;
    const g0 = this.ctx.world.groundHeight(gx, gz, pl.y + 2.5, 0);
    const gy = Number.isFinite(g0) && g0 > pl.y - 8 ? g0 : pl.y;
    const dir = _b.set(Math.sin(yr) * dh, gy + 0.6 - from.y, Math.cos(yr) * dh).normalize();
    const len = this.range * grow;
    const r = Math.tan(this.half * DEG) * len * 0.75;
    for (const [m, o, rs, flow] of [[this.cone, 0.55, 1, 1.6], [this.inner, 0.5, 0.5, 2.6]] as const) {
      if (!m) continue;
      m.position.copy(from);
      m.quaternion.setFromUnitVectors(UP, dir);
      m.scale.set(Math.max(0.01, r * rs), Math.max(0.01, len), Math.max(0.01, r * rs));
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.opacity = o * fade * (0.85 + 0.15 * Math.sin(this.t * 30));
      // 气流往外流、绕着轴慢慢转
      if (mat.map) { mat.map.offset.y -= dt * flow; mat.map.offset.x += dt * 0.15 * flow; }
    }
    // 粒子：沿锥体往外冲
    const n = Math.floor(dt * 140) + (this.chance((dt * 140) % 1) ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const u = this.rng(0.1, 1) * len;
      const a = this.rng(0, Math.PI * 2), rr = Math.sqrt(this.rng(0, 1)) * Math.tan(this.half * DEG) * u * 0.7;
      _c.copy(dir).multiplyScalar(u).add(from);
      _d.set(Math.cos(a), 0, Math.sin(a)).cross(dir).normalize().multiplyScalar(rr);
      _c.add(_d);
      this.ctx.fx.burst(_c, this.chance(0.2) ? this.core : this.color, 1, 2.5, this.rng(0.35, 0.7), this.rng(0.35, 0.9), this.id === 'frost' ? 1.5 : -2.5);
    }
    // 地上留一片（霜 / 火）：active 一半和末尾各一片，落在锥的中轴打到地上的地方
    if ((this.zones === 0 && k > 0.45) || (this.zones === 1 && k > 0.9)) {
      this.zones++;
      this.leave(_c.set(from.x + Math.sin(yr) * dh, gy, from.z + Math.cos(yr) * dh));
    }
    this.tickAcc += dt;
    if (this.tickAcc >= ZhulongFrostPlan.Tick && grow > 0.5 && fade > 0.2) {
      this.tickAcc = 0;
      if (this.inBreath(from)) this.hit(from, dir);
    }
  }

  /** 人在不在这口气里（水平射程 + 半角 + 视线不被墙柱挡） */
  private inBreath(from: THREE.Vector3): boolean {
    const p = this.ctx.player;
    if (!p.alive) return false;
    const dx = p.position.x - from.x, dz = p.position.z - from.z;
    const d = Math.hypot(dx, dz);
    if (d > this.range + p.radius) return false;
    const ang = Math.abs(LordBrain.deltaAngle(this.yaw, Math.atan2(dx, dz) / DEG));
    if (ang > this.half + Math.atan2(p.radius, Math.max(1, d)) / DEG) return false;
    const chest = _d.copy(p.position).setY(p.position.y + 1);
    return !this.ctx.world.segmentBlocked(from, chest);
  }

  protected override onRecoverBegin(): void {
    this.zl.breathe = 0.3;
    this.drop();
  }

  protected override onRecover(dt: number): void {
    this.zl.breathe *= Math.exp(-3 * dt);
  }

  private drop(): void {
    for (const m of [this.cone, this.inner]) {
      if (!m) continue;
      m.removeFromParent();
      (m.material as THREE.MeshBasicMaterial).map?.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.cone = this.inner = null;
  }

  protected override zlEnd(): void {
    this.drop();
  }
}

/** 吹气为冬：一扇寒气，冻住的人走不快；地上结霜 */
export class ZhulongFrost extends ZhulongBreath {
  override weightNow(): number {
    return this.weight * (this.zl.isDay ? 0.8 : 1.6);
  }
  protected get half(): number { return ZhulongFrostPlan.Half; }
  protected get range(): number { return ZhulongFrostPlan.Range; }
  protected get color(): number { return ZhulongPalette.Frost; }
  protected get core(): number { return ZhulongPalette.FrostCore; }

  protected hit(from: THREE.Vector3, dir: THREE.Vector3): void {
    const d = this.hurtPlayer(this.dmg(ZhulongFrostPlan.WebDamage), 'none', from, _c.copy(dir).setY(0).normalize().multiplyScalar(1.2));
    if (d > 0) this.hitsDealt++;
    chillPlayer(this.ctx, ZhulongFrostPlan.SlowSeconds, ZhulongFrostPlan.Slow);
  }

  protected leave(p: THREE.Vector3): void {
    this.hz.zone({ x: p.x, y: p.y, z: p.z, radius: 2.4, duration: 3.5, arm: 0.4, damage: this.dmg(1.2), interval: 0.5, color: ZhulongPalette.Frost, embers: ZhulongPalette.FrostCore });
  }
}

/** 呼气为夏：一口热风，烫人；地上烧两片 */
export class ZhulongHeat extends ZhulongBreath {
  override weightNow(): number {
    return this.weight * (this.zl.isDay ? 1.6 : 0.8);
  }
  protected get half(): number { return ZhulongHeatPlan.Half; }
  protected get range(): number { return ZhulongHeatPlan.Range; }
  protected get color(): number { return ZhulongPalette.Heat; }
  protected get core(): number { return ZhulongPalette.HeatCore; }

  protected hit(from: THREE.Vector3, dir: THREE.Vector3): void {
    if (this.hurtPlayer(this.dmg(ZhulongHeatPlan.WebDamage), 'fire', from, _c.copy(dir).setY(0).normalize().multiplyScalar(2)) > 0) this.hitsDealt++;
  }

  protected leave(p: THREE.Vector3): void {
    this.hz.zone({ x: p.x, y: p.y, z: p.z, radius: 2.4, duration: 4, arm: 0.4, damage: this.dmg(1.8), interval: 0.5, color: ZhulongPalette.Heat, element: 'fire', embers: ZhulongPalette.HeatCore });
  }
}

// ───────────── 尾扫 ─────────────

/**
 * 尾扫：盘在盐地上的尾巴先往后一收、抬起来（windup，地上一扇预警），然后贴地扫过 110°（尾梢细，跳得过）。
 * 只在人够得着的时候出（离石柱 16 m 以内、在尾巴扫得到的那一侧）。
 */
export class ZhulongSweep extends ZhulongMove {
  private sign = 1;
  private hitOnce = false;
  private a0 = 0;

  /** 尾巴扫得到人：返回方向（+1 / −1），够不着 0 */
  private reach(): number {
    const body = this.zl.body;
    if (!body) return 0;
    const c = this.zl.bossCenter, p = this.ctx.player.position;
    const d = Math.hypot(p.x - c.x, p.z - c.z);
    if (d > 17 || d < 3) return 0;
    const tail = this.tailYaw();
    const rel = LordBrain.deltaAngle(tail, Math.atan2(p.x - c.x, p.z - c.z) / DEG);
    const sw = ZhulongSweepPlan.Swing / DEG;
    if (Math.abs(rel) > sw + 5) return 0;
    return rel >= 0 ? 1 : -1;
  }

  /** 尾梢此刻的方位（度，绕石柱） */
  private tailYaw(): number {
    const body = this.zl.body!;
    const c = this.zl.bossCenter;
    return Math.atan2(body.pts[0] - c.x, body.pts[2] - c.z) / DEG;
  }

  override weightNow(): number {
    return this.reach() !== 0 ? this.weight * 1.4 : 0;
  }

  protected override prepare(): void {
    this.sign = this.reach() || 1;
    this.hitOnce = false;
    this.a0 = this.tailYaw();
  }

  protected override telegraph(): void {
    const c = this.zl.bossCenter;
    const sw = ZhulongSweepPlan.Swing / DEG;
    const wy = this.warnY(_a.copy(c));
    this.warnSector(_a.set(c.x, wy, c.z), this.a0 + this.sign * sw / 2, sw / 2 + 8, 17, this.windupTime + 0.15);
    this.sfx('enemy_charge', 0.9, 0.5);
  }

  protected override onWindup(_dt: number): void {
    const body = this.zl.body;
    if (!body) return;
    const k = Math.min(1, this.stageT / Math.max(0.1, this.windupTime));
    body.tailSwing = -this.sign * 0.35 * smooth(k);
    body.tailLift = 1.6 * smooth(k);
    if (this.chance(_dt * 12)) this.ctx.fx.burst(_a.set(body.pts[0], body.pts[1], body.pts[2]), ZhulongPalette.Salt, 4, 3, 0.6, 0.25, 4);
  }

  protected override onActiveBegin(): void {
    this.markRelease();
    this.sfx('boss_slam', 0.8, 0.6);
  }

  protected override onActive(dt: number): void {
    const body = this.zl.body;
    if (!body) return;
    const k = smooth(this.stageT / Math.max(0.1, this.active * 0.75));
    body.tailSwing = this.sign * (-0.35 + (ZhulongSweepPlan.Swing + 0.35) * k);
    body.tailLift = 1.6 * (1 - smooth(this.stageT / 0.25)) + 0.15;
    // 尾梢扬起盐尘
    if (this.chance(dt * 40)) {
      const i = Math.floor(this.rng(0, 30)) * 3;
      this.ctx.fx.burst(_a.set(body.pts[i], body.pts[i + 1] - 0.3, body.pts[i + 2]), ZhulongPalette.Salt, 3, 4, 0.7, 0.3, 3);
    }
    if (this.hitOnce || k > 0.98) return;
    const p = this.ctx.player;
    if (!p.alive) return;
    const near = body.tailNear(p.position);
    // 跳过：脚底高过尾巴顶就扫不着
    if (near.d < near.r + p.radius + 0.3 && p.position.y < near.top - 0.1) {
      this.hitOnce = true;
      const c = this.zl.bossCenter;
      const a = Math.atan2(p.position.x - c.x, p.position.z - c.z) + this.sign * Math.PI / 2;
      const push = _b.set(Math.sin(a) * 9, 5, Math.cos(a) * 9);
      this.hurtPlayer(this.dmg(ZhulongSweepPlan.WebDamage), 'none', _a.set(c.x, p.position.y + 0.5, c.z), push);
      this.lord.quake(0.3, 0.3, 30);
    }
  }

  protected override onRecoverBegin(): void {
    this.a0 = this.zl.body?.tailSwing ?? 0;
  }

  protected override onRecover(_dt: number): void {
    const body = this.zl.body;
    if (!body) return;
    const k = smooth(this.stageT / Math.max(0.1, this.recover));
    body.tailSwing = this.a0 * (1 - k);
    body.tailLift = 0.15 * (1 - k);
  }

  protected override zlEnd(): void {
    const body = this.zl.body;
    if (!body) return;
    body.tailSwing = 0;
    body.tailLift = 0;
  }
}

// ───────────── 烛照 ─────────────

/** 烛照（二阶段起，只在白昼）：两眼亮到发白，一道日光从眼里射出、横扫 90°；墙、石柱、盐柱挡得住 */
export class ZhulongGlare extends ZhulongMove {
  private yaw0 = 0;
  private sign = 1;
  private beam: BeamMesh | null = null;
  private tickAcc = 0;

  override weightNow(): number {
    return this.zl.isDay && this.zl.light === 'day' ? this.weight : 0;
  }

  protected override prepare(): void {
    const yp = this.zl.clampYaw(this.yawToPlayer);
    this.sign = this.chance(0.5) ? 1 : -1;
    this.yaw0 = yp - this.sign * ZhulongGlarePlan.Arc / 2;
    this.tickAcc = 0;
  }

  protected override telegraph(): void {
    this.warnSector(this.base(_a), this.yaw0 + this.sign * ZhulongGlarePlan.Arc / 2, ZhulongGlarePlan.Arc / 2 + 4, ZhulongGlarePlan.Range * 0.55, this.windupTime);
    this.sfx('enemy_charge', 1, 0.7);
  }

  protected override onWindup(dt: number): void {
    const k = Math.min(1, this.stageT / Math.max(0.1, this.windupTime));
    this.zl.glare = k;
    this.zl.lookUp = 0.1 * smooth(k);
    this.zl.faceClamped(60, dt, this.yaw0);
    if (this.chance(dt * 20)) {
      const e = this.zl.eyeCenter(_a);
      this.ctx.fx.burst(_b.copy(e).add(_c.set(this.rng(-2, 2), this.rng(-1, 2), this.rng(-2, 2))), ZhulongPalette.Eye, 1, -3, 0.4, 0.15, -1);
    }
  }

  protected override onActiveBegin(): void {
    this.markRelease();
    this.zl.glare = 1;
    this.zl.lookUp = 0;
    this.beam = this.hz.beam(ZhulongPalette.Sun, ZhulongPalette.EyeHot);
    this.sfx('shot_beam', 1, 0.5);
  }

  protected override onActive(dt: number): void {
    const u = smooth(this.stageT / Math.max(0.1, this.active));
    const yawDeg = this.zl.clampYaw(this.yaw0 + this.sign * ZhulongGlarePlan.Arc * u);
    const yaw = yawDeg * DEG;
    this.lord.facingDeg = yawDeg;
    const from = this.zl.eyeCenter(_a);
    const pl = this.ctx.player.position;
    const d = Math.max(5, Math.hypot(pl.x - from.x, pl.z - from.z));
    const slope = (pl.y + 1.0 - from.y) / d;
    const dir = _b.set(Math.sin(yaw), slope, Math.cos(yaw)).normalize();
    const hit = this.ctx.world.raycast(_c.copy(from).addScaledVector(dir, 0.5), dir, ZhulongGlarePlan.Range);
    const len = (hit ? hit.distance : ZhulongGlarePlan.Range) + 0.5;
    const to = _d.copy(from).addScaledVector(dir, len);
    this.beam?.set(from, to, 0.5 + 0.1 * Math.sin(this.t * 40));
    this.beam?.flicker(0.85 + 0.15 * Math.sin(this.t * 60));
    if (this.chance(dt * 30)) this.ctx.fx.burst(to, this.chance(0.5) ? ZhulongPalette.Sun : ZhulongPalette.EyeHot, 3, 4, 0.4, 0.14, 6);
    this.tickAcc += dt;
    if (this.tickAcc >= ZhulongGlarePlan.Tick && this.hz.segmentHitsPlayer(from, to, ZhulongGlarePlan.Radius)) {
      this.tickAcc = 0;
      this.hurtPlayer(this.dmg(ZhulongGlarePlan.WebDamage), 'fire', from, _c.copy(dir).setY(0).multiplyScalar(2));
    }
  }

  protected override onRecoverBegin(): void {
    this.hz.releaseBeam(this.beam);
    this.beam = null;
    this.zl.glare = 0.3;
  }

  protected override zlEnd(): void {
    this.hz.releaseBeam(this.beam);
    this.beam = null;
  }
}

export function createZhulongMove(zl: Zhulong, spec: BossMoveSpec): LordMove | null {
  switch (spec.id) {
    case ZhulongFrostPlan.id: return new ZhulongFrost(spec, zl);
    case ZhulongHeatPlan.id: return new ZhulongHeat(spec, zl);
    case ZhulongSweepPlan.id: return new ZhulongSweep(spec, zl);
    case ZhulongGlarePlan.id: return new ZhulongGlare(spec, zl);
    default: return null;
  }
}
