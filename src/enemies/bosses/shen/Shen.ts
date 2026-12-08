/**
 * 蜃的行为（定义 ShenDef.ts，招式 ShenMoves.ts，登场 ShenIntro.ts，海市 ../ShenMirage.ts）：
 *   · 不走：伏在干涸的月牙泉（盐湖）湖心，慢慢转身朝人（位置一直钉死）。
 *   · 壳：open（0 = 合上，1 = 建模时的半开 24°，1.5 = 张大）由招式给目标、每帧追过去；上壳绕铰链轴（shell_top 骨头的头，沿模型 X）整块转。
 *     壳合着刀枪不入（打在壳上迸盐屑、不掉血）；张到 exposedAt 以上蜃珠露出来——蜃珠是弱点（爆头），打壳只吃三成五。破防条只在张着时填。
 *   · 海市：壳顶一座小城（挂在上壳骨头上，跟着开合），壳缝里一直冒蜃气；「海市」招浮起的假楼、「幻影」招的假蚌由这里养着、到点散掉。
 *     幻影 = 克隆的蚌（同一套骨骼网格，材质半透明、不投影子），跟真的一起开合、一起吐泡；子弹从它身上穿过去。
 *   · 盐湖：泉水进关时就是干的（world/UnityWater 按 ch1Boss 抽到的首领处理），这里再保一次；倒下以后泉水复涌（「盐湖里又有了水」）。
 *   · 盐柱：湖心外围 17–21 m 立五根（../SaltPillars，和烛龙同一套），挡人、挡子弹、挡珠光——空旷盐湖上躲珠光的掩体；
 *     在幻影的落点圈（≤ 15 m）外面，不挡幻影换位。泉水复涌时盐柱化进水里。
 */
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { DamageRequest, DamageResult, EnemyDef, GameContext, SpawnOptions } from '../../../core/types';
import { raySphereEnter } from '../../../combat/HitZone';
import type { BossPhaseDef } from '../framework/BossDef';
import type { BossMove } from '../framework/BossMove';
import { stageHooks } from '../framework/StageHooks';
import type { BossIntroScript } from '../intro/BossIntroScript';
import { LordBrain } from '../lords/LordBrain';
import { MirageCity, MirageVapour, type MirageLayout } from '../ShenMirage';
import { SaltPillars } from '../SaltPillars';
import { ShenDef } from './ShenDef';
import { shenIntro } from './ShenIntro';
import { createShenMove } from './ShenMoves';
import { ShenPalette } from './ShenPlans';

export const SHEN_DEF: EnemyDef = {
  id: ShenDef.Id, name: '蜃', hp: ShenDef.TierHp / ShenDef.Difficulty, speed: 0, radius: 4.2, height: 4.5, damage: 15,
  coins: [60, 100], essence: 60, isBoss: true, headY: 3.2, headRadius: 1.0, knockbackResist: 1, color: ShenPalette.Mirage,
};

// ───────────── 模型尺寸（模型空间，米，未乘 modelScale；X = 左、Y = 上、Z = 前，art/pipeline/blender/bl_proc_shen.py） ─────────────
/** 建模时上壳张开的角度 */
const OPEN0 = 24 * Math.PI / 180;
/** 铰链轴（上壳绕它转）、蜃珠中心与半径 */
const HINGE = new THREE.Vector3(0, 1.391, -2.085);
const PEARL_R = 0.7;
/** 两扇壳的命中椭球（合上时的样子；上壳的那个挂在上壳骨头上跟着转） */
const LO_C = new THREE.Vector3(0, 0.62, 0.1), LO_R = new THREE.Vector3(3.05, 0.68, 2.45);
const UP_C = new THREE.Vector3(0, 1.95, 0.25), UP_R = new THREE.Vector3(3.05, 0.62, 2.45);
/** 壳顶的海市（合上时的位置）、壳缝前沿（冒蜃气的地方） */
const CROWN_AT = new THREE.Vector3(0, 2.95, -0.55);
const SEAM_AT = new THREE.Vector3(0, 1.45, 2.55);

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _n3 = new THREE.Matrix3();
const _q = new THREE.Quaternion();
const smooth = LordBrain.smooth;

/** 射线进入椭球（挂在 anchor 上，局部半径 r）的距离；不中 −1。方向只乘逆矩阵的线性部分（不归一化）：t 仍是世界里的米数 */
function rayEllipsoid(o: THREE.Vector3, d: THREE.Vector3, anchor: THREE.Object3D, r: THREE.Vector3, maxDist: number): number {
  anchor.updateWorldMatrix(true, false);
  _m.copy(anchor.matrixWorld).invert();
  const lo = _a.copy(o).applyMatrix4(_m).divide(r);
  const ld = _b.copy(d).applyMatrix3(_n3.setFromMatrix4(_m)).divide(r);
  const a = ld.dot(ld), b = 2 * lo.dot(ld), c = lo.dot(lo) - 1;
  const disc = b * b - 4 * a * c;
  if (disc < 0 || a < 1e-12) return -1;
  if (c < 0) return 0;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 && t <= maxDist ? t : -1;
}

interface FakeBuilding {
  city: MirageCity;
  vapour: MirageVapour;
  age: number;
  life: number;
}

/** 一只幻影：克隆的蚌 + 它自己的海市 */
export interface ShenIllusion {
  root: THREE.Group;
  top: THREE.Object3D | null;
  topBind: THREE.Quaternion;
  glow: THREE.MeshBasicMaterial | null;
  mats: THREE.Material[];
  crown: MirageCity;
  /** 显出来多少（0..1）；dying = 正在散 */
  vis: number;
  dying: boolean;
}

export class Shen extends LordBrain {
  readonly sdef: ShenDef;
  /** 壳张多开（0 合上 / 1 半开 / 1.5 张大）与目标、追的快慢 */
  open = 0;
  openTarget = 0;
  openRate = 4;
  /** 蜃珠升起多少（米，模型空间）、亮度 0..1（招式写） */
  pearlLift = 0;
  pearlGlow = 0;
  /** 珠光在扫（招式写：亮度拉满） */
  beaming = false;
  /** 海市的假楼还在的时候珠光权重翻倍 */
  readonly fakes: FakeBuilding[] = [];
  readonly illusions: ShenIllusion[] = [];
  /** 幻影出来以后真身挨了多少伤害 */
  illusionTaken = 0;
  closedHits = 0;

  private host: THREE.Object3D | null = null;
  private topBone: THREE.Object3D | null = null;
  private pearlBone: THREE.Object3D | null = null;
  private readonly topBind = new THREE.Quaternion();
  private readonly pearlBind = new THREE.Vector3();
  private readonly hingeAxis = new THREE.Vector3(1, 0, 0);
  private readonly upAxis = new THREE.Vector3(0, 1, 0);
  private glowMat: THREE.MeshBasicMaterial | null = null;
  private loShape: THREE.Object3D | null = null;
  private upShape: THREE.Object3D | null = null;
  private crown: MirageCity | null = null;
  private seamVapour: MirageVapour | null = null;
  private readonly anchorPos = new THREE.Vector3();
  private sparkAt = 0;
  private deathY0 = 0;
  private refilled = false;
  private salt: SaltPillars | null = null;

  constructor(ctx: GameContext, opts: SpawnOptions) {
    const def = new ShenDef();
    super(ctx, SHEN_DEF, def, opts);
    this.sdef = def;
    this.anchorPos.copy(opts.position);
    installShenArmour(ctx);
  }

  protected override createMove(id: string): BossMove | null {
    const spec = this.bdef.move(id);
    return spec ? createShenMove(this, spec) : null;
  }

  protected override introScript(): BossIntroScript | null {
    return shenIntro;
  }

  get exposed(): boolean {
    return this.open > this.sdef.exposedAt;
  }

  get modelScale(): number {
    return this.sdef.modelScale;
  }

  // ───────────── 模型 ─────────────

  protected override onLordModel(): void {
    this.beginDash();
    this.drive(this.anchorPos);
    // 泉水：盐湖（进关时已经干了，这里再保一次）
    if ((stageHooks.water?.springLevel() ?? 0) > 0.01) stageHooks.water?.springTo(0, 0.01, null);
    const host = this.model.children[0] ?? null;
    this.host = host;
    if (host) host.scale.setScalar(this.sdef.modelScale);
    this.root.updateMatrixWorld(true);
    this.topBone = this.bones.get('shell_top') ?? null;
    this.pearlBone = this.bones.get('pearl') ?? null;
    if (this.topBone) this.topBind.copy(this.topBone.quaternion);
    if (this.pearlBone) this.pearlBind.copy(this.pearlBone.position);
    // 绕模型 X（铰链轴）、沿模型 Y（蜃珠升起）在骨头父空间里的方向
    if (host && this.topBone?.parent) {
      _m.copy(this.topBone.parent.matrixWorld).invert();
      this.hingeAxis.set(1, 0, 0).transformDirection(host.matrixWorld).transformDirection(_m).normalize();
    }
    if (host && this.pearlBone?.parent) {
      _m.copy(this.pearlBone.parent.matrixWorld).invert();
      this.upAxis.set(0, 1, 0).transformDirection(host.matrixWorld).transformDirection(_m).normalize();
    }
    this.model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && /GlowShell/i.test(o.name) && !this.glowMat) this.glowMat = mesh.material as THREE.MeshBasicMaterial;
    });
    // 命中椭球：下壳挂在模型上，上壳挂在上壳骨头上（按建模时张开 24° 的姿势放，之后跟着骨头转）
    if (host) {
      const lo = new THREE.Object3D();
      lo.position.copy(LO_C);
      host.add(lo);
      this.loShape = lo;
      const up = new THREE.Object3D();
      this.openFrame(UP_C, up);
      host.add(up);
      if (this.topBone) this.topBone.attach(up);
      this.upShape = up;
      // 壳顶的海市：挂在上壳上，合上时正好立直
      const crown = new MirageCity('crown', { seed: 2.3, intensity: 0.9 });
      this.openFrame(CROWN_AT, crown.root);
      crown.root.scale.setScalar(0.72);
      host.add(crown.root);
      if (this.topBone) this.topBone.attach(crown.root);
      this.crown = crown;
      const vap = new MirageVapour({ count: 70, radius: 2.4, size: 1.6, speed: 0.7, dir: new THREE.Vector3(0, 0, 1), lift: 0.32, seed: 5, intensity: 0.75 });
      vap.points.position.copy(SEAM_AT);
      host.add(vap.points);
      this.seamVapour = vap;
    }
    this.buildSalt();
    this.model.visible = true;
  }

  /** 湖心外围的五根盐柱：朝人进场那一侧两根（离得近、先躲得到）、两侧各一根、背后一根 */
  private buildSalt(): void {
    if (this.salt) return;
    const c = this.anchorPos, pl = this.ctx.player.position;
    const out = Math.atan2(pl.x - c.x, pl.z - c.z);
    const ground = (x: number, z: number): number => {
      const g = this.ctx.world.groundHeight(x, z, c.y + 6, 0);
      return Number.isFinite(g) && g < c.y + 4 ? g : c.y;
    };
    const layout: [number, number, number, number][] = [[-0.42, 17.5, 7.4, 1.7], [0.48, 19, 6.6, 1.5], [-1.65, 20, 8.2, 1.9], [1.7, 18, 7, 1.6], [Math.PI + 0.25, 21, 8.6, 2]];
    const specs = layout.map(([da, r, h, w]) => ({ x: c.x + Math.sin(out + da) * r, z: c.z + Math.cos(out + da) * r, h, w, rot: out + da }));
    this.salt = new SaltPillars(this.ctx, specs, ground, 'shen_salt');
  }

  /** 合上时的模型空间点 p → 建模姿势（上壳张开 24°）里的位置和朝向，写到 obj 上 */
  private openFrame(p: THREE.Vector3, obj: THREE.Object3D): void {
    _q.setFromAxisAngle(_a.set(1, 0, 0), -OPEN0);
    obj.position.copy(p).sub(HINGE).applyQuaternion(_q).add(HINGE);
    obj.quaternion.copy(_q);
  }

  /** 换位置（幻影招：蜃气遮着的时候真身换到别的格子上） */
  relocate(p: THREE.Vector3): void {
    this.anchorPos.copy(p);
    this.drive(p);
  }

  /** 世界坐标的蜃珠中心 */
  pearlCenter(out: THREE.Vector3): THREE.Vector3 {
    if (this.pearlBone) return this.pearlBone.getWorldPosition(out);
    return out.set(this.position.x, this.position.y + 2.4, this.position.z);
  }

  /** 世界坐标的壳缝前沿（吐泡、冒蜃气的地方） */
  seamPoint(out: THREE.Vector3): THREE.Vector3 {
    if (!this.host) return out.set(this.position.x, this.position.y + 2, this.position.z);
    return this.host.localToWorld(out.copy(SEAM_AT));
  }

  override getBodyCenter(out: THREE.Vector3): THREE.Vector3 {
    return this.exposed ? this.pearlCenter(out) : out.set(this.position.x, this.position.y + 1.6 * this.sdef.modelScale, this.position.z);
  }

  override getHeadCenter(out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.position.x, this.position.y + 3.6 * this.sdef.modelScale, this.position.z);
  }

  /** 命中：两扇壳各一个椭球；壳张开时蜃珠一颗球（爆头），比壳先到（或在壳后面 0.8 m 以内）就算打中珠 */
  override raycastHit(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, out: { distance: number; headshot: boolean }): boolean {
    if (!this.alive || this.untargetable) return false;
    if (!this.loShape || !this.upShape) return super.raycastHit(origin, dir, maxDist, out);
    let tb = -1;
    for (const [shape, r] of [[this.loShape, LO_R], [this.upShape, UP_R]] as const) {
      const t = rayEllipsoid(origin, dir, shape, r, maxDist);
      if (t >= 0 && (tb < 0 || t < tb)) tb = t;
    }
    let th = -1;
    if (this.exposed) th = raySphereEnter(origin, dir, this.pearlCenter(_c), PEARL_R * this.sdef.modelScale * 1.05, maxDist);
    if (th >= 0 && (tb < 0 || th <= tb + 0.8)) { out.distance = th; out.headshot = true; return true; }
    if (tb < 0) return false;
    out.distance = tb;
    out.headshot = false;
    return true;
  }

  /** 这一下的倍率：壳合着打不动（迸盐屑）；张着时打珠 × 1、打壳 × 0.35 */
  armourFactor(req: DamageRequest): number {
    if (req.headshot) return 1;
    const p = req.point;
    if (this.exposed) {
      if (p && p.distanceTo(this.pearlCenter(_c)) < PEARL_R * this.sdef.modelScale * 1.6) return 1;
      return req.source === 'status' ? 0.5 : this.sdef.shellTaken;
    }
    if (req.source === 'status') return 0.15;
    const now = this.ctx.time.now;
    if (p && now - this.sparkAt > 0.08) {
      this.sparkAt = now;
      this.ctx.fx.burst(p, Math.random() < 0.5 ? ShenPalette.Salt : ShenPalette.Shell, 5, 4, 0.35, 0.08, 9);
      this.ctx.audio.play('hit_armor', { position: p, volume: 0.35, pitch: 0.7 });
    }
    this.closedHits++;
    if (this.introDone) this.tell('shen_closed', '壳合着打不动——等它张壳，打里面的蜃珠', ShenPalette.Pearl, 25, 3);
    return 0;
  }

  // ───────────── 每帧 ─────────────

  /** 间隙：不走，慢慢转过来朝人；壳合着 */
  protected override idleMove(dt: number): void {
    this.facePlayerDeg(this.sdef.turnRate, dt);
    if (!this.currentMove) this.openTarget = 0;
  }

  override update(dt: number): void {
    super.update(dt);
    if (this.removed) return;
    if (this.alive) this.drive(this.anchorPos.setY(this.position.y));
    // 破防：壳被撑开
    if (this.alive && this.breakBar?.broken) {
      this.openTarget = 1.6;
      this.openRate = 6;
    }
    const k = 1 - Math.exp(-this.openRate * dt);
    this.open += (this.openTarget - this.open) * k;
    this.poseShell(dt);
    this.tickMirage(dt);
  }

  private poseShell(dt: number): void {
    if (this.topBone) {
      _q.setFromAxisAngle(this.hingeAxis, (1 - this.open) * OPEN0);
      this.topBone.quaternion.copy(this.topBind).premultiply(_q);
    }
    if (this.pearlBone) {
      const bob = 0.04 * Math.sin(this.age * 2.1);
      this.pearlBone.position.copy(this.pearlBind).addScaledVector(this.upAxis, this.pearlLift + bob);
      this.pearlBone.rotateOnAxis(this.upAxis, dt * 0.6);
    }
    const want = this.alive ? Math.max(this.beaming ? 1 : 0, this.pearlGlow, this.exposed ? 0.45 : 0.1) : 0;
    const pulse = 0.85 + 0.15 * Math.sin(this.age * 5);
    if (this.glowMat) this.glowMat.opacity = want * pulse;
    for (const ill of this.illusions) {
      if (ill.top) {
        _q.setFromAxisAngle(this.hingeAxis, (1 - this.open) * OPEN0);
        ill.top.quaternion.copy(ill.topBind).premultiply(_q);
      }
      if (ill.glow) ill.glow.opacity = want * pulse * 0.55 * Math.max(0, ill.vis);
    }
  }

  private tickMirage(dt: number): void {
    const cam = this.ctx.camera as THREE.PerspectiveCamera;
    const h = this.ctx.renderer?.domElement?.height ?? 720;
    const strong = this.phase >= 1 ? 1 : 0.8;
    if (this.crown) {
      this.crown.update(dt);
      this.crown.setOpacity(this.alive ? strong * (0.75 + 0.25 * Math.sin(this.age * 0.9)) : Math.max(0, 1 - this.deathTime / 2.5));
    }
    if (this.seamVapour) {
      this.seamVapour.update(dt, cam, h);
      this.seamVapour.setEmit(this.alive ? 0.45 + 0.55 * Math.max(this.pearlGlow, this.exposed ? 0.6 : 0) : Math.max(0, 1 - this.deathTime / 2));
    }
    for (let i = this.fakes.length - 1; i >= 0; i--) {
      const f = this.fakes[i];
      f.age += dt;
      const fade = Math.min(smooth(f.age / 1.2), 1 - smooth((f.age - f.life + 1.5) / 1.5));
      f.city.setOpacity(this.alive ? fade : Math.min(fade, 1 - this.deathTime));
      f.city.root.position.y = f.city.root.userData.y0 - 1.5 * (1 - smooth(f.age / 1.2));
      f.city.update(dt);
      f.vapour.update(dt, cam, h);
      f.vapour.setEmit(f.age < 2 ? 1 : 0.35 * fade);
      if (f.age >= f.life || (!this.alive && this.deathTime > 1)) {
        f.city.dispose();
        f.vapour.dispose();
        this.fakes.splice(i, 1);
      }
    }
    for (let i = this.illusions.length - 1; i >= 0; i--) {
      const ill = this.illusions[i];
      ill.crown.update(dt);
      if (!this.alive) ill.dying = true;
      ill.vis = ill.dying ? ill.vis - dt * 1.5 : Math.min(1, ill.vis + dt * 1.25);
      const vis = Math.max(0, ill.vis);
      for (const m of ill.mats) (m as THREE.MeshStandardMaterial).opacity = 0.92 * vis;
      ill.crown.setOpacity(0.8 * vis);
      ill.root.visible = vis > 0.01;
      if (ill.dying && ill.vis <= 0) {
        this.disposeIllusion(ill);
        this.illusions.splice(i, 1);
      }
    }
  }

  // ───────────── 海市：假楼、幻影 ─────────────

  /** 浮起一座假楼（at = 地面上的点，yaw = 朝向） */
  raiseFake(at: THREE.Vector3, layout: MirageLayout, yaw: number, life: number): void {
    const city = new MirageCity(layout, { seed: Math.random() * 10, intensity: 0.95 });
    city.root.position.copy(at);
    city.root.userData.y0 = at.y;
    city.root.rotation.y = yaw;
    city.root.scale.setScalar(layout === 'pagoda' ? 1.1 : 1.25);
    city.setOpacity(0);
    this.ctx.stageGroup.add(city.root);
    const vapour = new MirageVapour({ count: 36, radius: 3, size: 2.2, speed: 0.25, lift: 0.2, seed: Math.floor(Math.random() * 99), intensity: 0.7 });
    vapour.points.position.copy(at).setY(at.y + 0.2);
    this.ctx.stageGroup.add(vapour.points);
    this.fakes.push({ city, vapour, age: 0, life });
  }

  /** 散掉所有假楼（转阶段、倒下） */
  clearFakes(): void {
    for (const f of this.fakes) f.life = Math.min(f.life, f.age + 1.5);
  }

  /** 一只幻影：克隆真身的骨骼网格（材质半透明、不投影），放在 at、朝 yaw */
  spawnIllusion(at: THREE.Vector3, yaw: number): ShenIllusion | null {
    const host = this.host;
    if (!host) return null;
    const root = new THREE.Group();
    const copy = cloneSkinned(host) as THREE.Object3D;
    copy.position.set(0, 0, 0);
    copy.quaternion.identity();
    copy.scale.copy(host.scale);
    // 去掉挂在真身上的海市、蜃气、命中锚点（克隆把子节点都带过来了）
    const strip: THREE.Object3D[] = [];
    copy.traverse((o) => {
      if ((o as THREE.Points).isPoints || ((o as THREE.Mesh).isMesh && ((o as THREE.Mesh).material as THREE.Material).blending === THREE.CustomBlending)) strip.push(o);
    });
    for (const o of strip) o.removeFromParent();
    const mats: THREE.Material[] = [];
    let glow: THREE.MeshBasicMaterial | null = null;
    let top: THREE.Object3D | null = null;
    copy.traverse((o) => {
      if (o.name === 'shell_top' && !top) top = o;
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      const src = mesh.material as THREE.Material;
      const m = src.clone();
      if (/GlowShell/i.test(o.name)) glow = m as THREE.MeshBasicMaterial;
      else {
        m.transparent = true;
        (m as THREE.MeshStandardMaterial).opacity = 0;
        m.depthWrite = true;
        mats.push(m);
      }
      mesh.material = m;
    });
    root.add(copy);
    root.position.copy(at);
    root.rotation.y = yaw;
    this.ctx.stageGroup.add(root);
    const crown = new MirageCity('crown', { seed: Math.random() * 10, intensity: 0.8 });
    this.openFrame(CROWN_AT, crown.root);
    crown.root.scale.setScalar(0.72);
    copy.add(crown.root);
    const topObj = top as THREE.Object3D | null;
    if (topObj) topObj.attach(crown.root);
    const ill: ShenIllusion = { root, top: topObj, topBind: topObj ? topObj.quaternion.clone() : new THREE.Quaternion(), glow, mats, crown, vis: 0, dying: false };
    this.illusions.push(ill);
    return ill;
  }

  /** 幻影散掉（一团蜃气） */
  dispelIllusions(): void {
    for (const ill of this.illusions) {
      if (ill.dying) continue;
      ill.dying = true;
      this.ctx.fx.burst(_a.copy(ill.root.position).setY(ill.root.position.y + 2), ShenPalette.Vapour, 26, 5, 1.1, 0.4, -0.5);
    }
    if (this.illusions.length) this.playSfx('shield_break', 0.7, 0.6);
  }

  private disposeIllusion(ill: ShenIllusion): void {
    ill.crown.dispose();
    ill.root.removeFromParent();
    for (const m of ill.mats) m.dispose();
    ill.glow?.dispose();
  }

  /** 吐泡的源头：真身 + 还在的幻影（幻影的壳缝前沿） */
  bubbleSources(out: THREE.Vector3[]): THREE.Vector3[] {
    out.length = 0;
    out.push(this.seamPoint(new THREE.Vector3()));
    for (const ill of this.illusions) {
      if (ill.dying || ill.vis < 0.5) continue;
      const p = new THREE.Vector3().copy(SEAM_AT).multiplyScalar(this.sdef.modelScale).applyAxisAngle(_a.set(0, 1, 0), ill.root.rotation.y).add(ill.root.position);
      out.push(p);
    }
    return out;
  }

  override onDamaged(result: DamageResult): void {
    super.onDamaged(result);
    if (!this.alive || !(result.dealt > 0) || this.illusions.length === 0) return;
    this.illusionTaken += result.dealt;
    if (this.illusionTaken >= this.maxHp * 0.1) {
      this.dispelIllusions();
      this.tell('shen_real', '打中真身了——幻影散了', ShenPalette.Pearl, 20, 2.4);
    }
  }

  // ───────────── 登场 / 阶段 / 破防 ─────────────

  protected override introTick(t: number, _dt: number): void {
    const sec = t * Math.max(0.01, this.bdef.intro.seconds);
    // 合着伏着 → 2.4 s 张开、蜃珠亮
    this.openTarget = sec < 2.3 ? 0 : 1.1;
    this.openRate = 3;
    this.pearlGlow = sec < 2.3 ? 0.2 : 0.8;
    if (this.crown) this.crown.setOpacity(smooth((sec - 1.0) / 1.6));
  }

  protected override onIntroEnd(): void {
    this.openTarget = 0;
    this.pearlGlow = 0;
    this.tell('shen_tip', '壳合着打不动——它张壳出招的时候打里面的蜃珠；珠光只有真掩体挡得住', ShenPalette.Pearl, 60, 4);
  }

  protected override onLordPhase(_phase: number): void {
    this.clearFakes();
    this.dispelIllusions();
    this.openTarget = 1.3;
    this.openRate = 2.5;
    this.pearlGlow = 1;
  }

  protected override transitionTick(t: number, dt: number): void {
    this.facePlayerDeg(this.sdef.turnRate * 2, dt);
    if (this.ctx.rng.next() < dt * 6) this.ctx.fx.burst(this.seamPoint(_a), ShenPalette.Vapour, 8, 3, 1.2, 0.5, -0.4);
    if (t > 0.8) this.pearlGlow = 0.6 + 0.4 * Math.sin(t * 8);
  }

  protected override onLordTransitionEnd(_p: BossPhaseDef): void {
    this.pearlGlow = 0;
    this.openTarget = 0;
    if (this.phase === 1) this.tell('shen_mirage', '海市蜃楼——幻影没有影子，子弹打不着它；打真身的蜃珠', ShenPalette.Mirage, 60, 4);
    if (this.phase === 2) this.tell('shen_haze', '蜃气弥天——它出招更密了', ShenPalette.Mirage, 60, 3);
  }

  protected override onLordBreak(_count: number): void {
    this.ctx.fx.burst(this.pearlCenter(_a), ShenPalette.PearlHot, 20, 6, 0.7, 0.2, 1);
    this.tell('shen_break', '壳被撑开了！打蜃珠', ShenPalette.Pearl, 4, 2.5);
  }

  // ───────────── 倒下 ─────────────

  protected override onLordDefeated(_result: DamageResult): void {
    this.deathY0 = this.position.y;
    this.openTarget = 1.6;
    this.openRate = 2;
    this.pearlGlow = 0;
    this.clearFakes();
    this.dispelIllusions();
    this.refilled = false;
    this.salt?.removeColliders();
  }

  /** 海市散：壳张到最大、珠暗下去、海市化掉；2 s 起整只往盐里沉 1.5 m；1.5 s 起泉水复涌 */
  override deathTick(t: number, dt: number): void {
    this.position.y = this.deathY0 - 1.5 * smooth((t - 2) / 3.5);
    this.velocity.set(0, 0, 0);
    if (!this.refilled && t > 1.5) {
      this.refilled = true;
      stageHooks.water?.springTo(1, 5, null);
    }
    // 泉水漫上来，盐柱一点点化进水里
    if (this.salt) {
      this.salt.sink = 9.5 * smooth((t - 2) / 5);
      this.salt.update();
    }
    if (t < 3 && this.ctx.rng.next() < dt * 10) this.ctx.fx.burst(this.seamPoint(_a), ShenPalette.Vapour, 6, 3, 1.4, 0.5, -0.3);
    if (t > 5.6 && this.model.visible) this.model.visible = false;
  }

  protected override onLordReleased(): void {
    for (const f of this.fakes) {
      f.city.dispose();
      f.vapour.dispose();
    }
    this.fakes.length = 0;
    for (const ill of this.illusions) this.disposeIllusion(ill);
    this.illusions.length = 0;
    this.crown?.dispose();
    this.crown = null;
    this.seamVapour?.dispose();
    this.seamVapour = null;
    this.salt?.dispose();
    this.salt = null;
  }
}

/** 壳合着打不动、打壳只吃三成五：全局伤害修正，只对蜃生效（每个 ctx 装一次） */
const armourInstalled = new WeakSet<object>();
function installShenArmour(ctx: GameContext): void {
  if (armourInstalled.has(ctx)) return;
  armourInstalled.add(ctx);
  ctx.combat.addOutgoingModifier((enemy, req) => (enemy instanceof Shen ? enemy.armourFactor(req) : 1));
}
