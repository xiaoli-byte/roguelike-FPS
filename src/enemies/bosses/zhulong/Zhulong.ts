/**
 * 烛龙的行为（定义 ZhulongDef.ts，招式 ZhulongMoves.ts，登场 ZhulongIntro.ts，身子和场地件 ZhulongBody.ts）：
 *   · 不走：头颈模型（SK_Boss_Zhulong）接在程序化身子的顶端（金箍对金箍），绕自己竖着的轴转向人——最多偏离「朝外」100°（再转就转进石柱里）。
 *   · 昼夜：睁眼是白昼（太阳推高、更亮；站在太阳底下 1.2 s 起每 0.5 s 烫一下——躲进石柱、盐柱、它身子的影子），
 *     闭眼是黑夜（天压暗到一成；身上的金箍亮起来；从盐里叫出沙魇，身上带着光）。太阳经旱魃那套 HanbaSunDriver（StageHooks.sun）推。
 *   · 命中：白天两只眼是弱点（爆头），打脸 × 1；黑夜里闭着眼，打脸 × 0.4，打在发光的金箍上算爆头；打身子（金箍以外）× 0.25。
 *   · 倒下：闭眼、天光回到原样，头垂下来，整条身子连石柱往盐里沉；泉眼复涌。
 */
import * as THREE from 'three';
import type { DamageRequest, DamageResult, EnemyDef, GameContext, IEnemy, SpawnOptions } from '../../../core/types';
import { rayCapsuleEnter, raySphereEnter } from '../../../combat/HitZone';
import { postScene } from '../../../render/PostScene';
import type { VolumeLayer } from '../../../render/UrpVolume';
import { setSaltLakeGlow } from '../../../world/desert/saltLake';
import type { BossPhaseDef } from '../framework/BossDef';
import type { BossMove } from '../framework/BossMove';
import { stageHooks } from '../framework/StageHooks';
import { purgeEnemies } from '../framework/Summons';
import { ENV_FLOOR, HanbaSunDriver } from '../HanbaSun';
import type { BossIntroScript } from '../intro/BossIntroScript';
import { LordBrain } from '../lords/LordBrain';
import { ZhulongBody } from './ZhulongBody';
import { ZhulongDef } from './ZhulongDef';
import { ZhulongNightSky } from './ZhulongNight';
import { zhulongIntro } from './ZhulongIntro';
import { createZhulongMove } from './ZhulongMoves';
import { ZhulongCycle, ZhulongPalette } from './ZhulongPlans';

export const ZHULONG_DEF: EnemyDef = {
  id: ZhulongDef.Id, name: '烛龙', hp: ZhulongDef.TierHp / ZhulongDef.Difficulty, speed: 0, radius: 2.5, height: 6, damage: 15,
  coins: [60, 100], essence: 60, isBoss: true, headY: 6, headRadius: 1.6, knockbackResist: 1, color: ZhulongPalette.Sun,
};

// 头颈模型空间（米，未乘 modelScale；X = 左、Y = 上、Z = 前；gen_zhulong_rig.py 的 Blender 坐标换过来）
const EYES: readonly [number, number, number][] = [[0.28, 4.09, 1.12], [-0.28, 4.09, 1.12]];
const EYE_R = 0.24;
const HEAD_C: readonly [number, number, number] = [0, 4.0, 0.2];
const HEAD_R = 1.15;
const MOUTH: readonly [number, number, number] = [0, 3.5, 1.3];
const NECK_A: readonly [number, number, number] = [0, 0.4, 0];
const NECK_B: readonly [number, number, number] = [0, 3.2, 0];
const NECK_R = 0.95;

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion();
const smooth = LordBrain.smooth;
const DEG = Math.PI / 180;

export type ZhulongLight = 'day' | 'dusk' | 'night' | 'dawn';

interface PoseBone {
  bone: THREE.Object3D;
  bind: THREE.Quaternion;
  /** 模型 X（点头）、模型 Y（扭头）在骨头父空间里的方向 */
  ax: THREE.Vector3;
  ay: THREE.Vector3;
}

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

export class Zhulong extends LordBrain {
  readonly zdef: ZhulongDef;
  body: ZhulongBody | null = null;
  /** 眼睛睁开多少（0..1）、昼夜 */
  eyes = 0;
  light: ZhulongLight = 'night';
  lightT = 0;
  /** 招式写：往后吸气（−1）/ 往前吹（+1） */
  breathe = 0;
  /** 招式写：抬头（仰起，弧度） */
  lookUp = 0;
  /** 招式写：眼睛亮到发白（烛照） */
  glare = 0;
  exposedFor = 0;
  burnTicks = 0;
  readonly wraiths: IEnemy[] = [];
  private burnAcc = 0;
  private host: THREE.Object3D | null = null;
  private readonly pose: Record<string, PoseBone | null> = {};
  private glowMat: THREE.MeshBasicMaterial | null = null;
  private readonly anchors: Record<string, THREE.Object3D> = {};
  private readonly center0 = new THREE.Vector3();
  private readonly sprites: THREE.Sprite[] = [];
  private nightSky: ZhulongNightSky | null = null;
  /** 黑夜的后处理层（PostStack 的 Volume 栈）：压曝光、偏冷、降饱和；权重跟着太阳的亮度走 */
  private readonly nightLayer: VolumeLayer = {
    priority: 60, weight: 0,
    overrides: { ColorAdjustments: { postExposure: ZhulongCycle.NightExposure, saturation: -30, colorFilter: [0.72, 0.82, 1.12, 1] } },
  };
  private removeNightLayer: (() => void) | null = null;
  private sparkAt = 0;
  private deathY0 = 0;
  private dawnOnce = false;
  private refilled = false;

  constructor(ctx: GameContext, opts: SpawnOptions) {
    const def = new ZhulongDef();
    super(ctx, ZHULONG_DEF, def, opts);
    this.zdef = def;
    this.center0.copy(opts.position);
    installZhulongArmour(ctx);
  }

  protected override createMove(id: string): BossMove | null {
    const spec = this.bdef.move(id);
    return spec ? createZhulongMove(this, spec) : null;
  }

  protected override introScript(): BossIntroScript | null {
    return zhulongIntro;
  }

  get sun(): HanbaSunDriver | null {
    return HanbaSunDriver.find(this.ctx);
  }

  get isDay(): boolean {
    return this.light === 'day' || this.light === 'dawn';
  }

  get modelScale(): number {
    return this.zdef.modelScale;
  }

  // ───────────── 模型 ─────────────

  protected override onLordModel(): void {
    this.beginDash();
    if ((stageHooks.water?.springLevel() ?? 0) > 0.01) stageHooks.water?.springTo(0, 0.01, null);
    const s = this.zdef.modelScale;
    const host = this.model.children[0] ?? null;
    this.host = host;
    if (host) host.scale.setScalar(s);
    // 身子：盘在出生点（湖心）的石柱上；头颈朝人进来的那一侧
    const c = this.center0.clone();
    const g = this.ctx.world.groundHeight(c.x, c.z, c.y + 4, 0);
    if (Number.isFinite(g)) c.y = g;
    const pl = this.ctx.player.position;
    const out = Math.atan2(pl.x - c.x, pl.z - c.z);
    this.body = new ZhulongBody(this.ctx, c, 0.95 * s, out);
    this.nightSky = new ZhulongNightSky(this.ctx.camera, this.ctx.scene);
    const sun = this.sun;
    if (sun) sun.envFloor = ZhulongCycle.NightEnv;
    this.removeNightLayer = postScene.addLayer(this.nightLayer);
    this.drive(this.body.top);
    this.facingDeg = this.body.outwardYaw / DEG;
    this.bossCenter.set(c.x, c.y, c.z);
    this.root.updateMatrixWorld(true);
    for (const name of ['neck_1', 'neck_2', 'head']) {
      const b = this.bones.get(name);
      if (!b || !b.parent || !host) { this.pose[name] = null; continue; }
      _m.copy(b.parent.matrixWorld).invert();
      const ax = new THREE.Vector3(1, 0, 0).transformDirection(host.matrixWorld).transformDirection(_m).normalize();
      const ay = new THREE.Vector3(0, 1, 0).transformDirection(host.matrixWorld).transformDirection(_m).normalize();
      this.pose[name] = { bone: b, bind: b.quaternion.clone(), ax, ay };
    }
    this.model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && /GlowShell/i.test(o.name) && !this.glowMat) this.glowMat = mesh.material as THREE.MeshBasicMaterial;
    });
    // 锚点：眼睛、头心、嘴挂在头骨头上，脖子两端挂在模型 / neck_2 上（先按模型空间放好，再 attach 到骨头上保持世界位置）
    const headBone = this.bones.get('head') ?? host;
    const mk = (name: string, p: readonly [number, number, number], parent: THREE.Object3D | null): void => {
      if (!host || !parent) return;
      const o = new THREE.Object3D();
      o.position.set(p[0], p[1], p[2]);
      host.add(o);
      o.updateMatrixWorld(true);
      if (parent !== host) parent.attach(o);
      this.anchors[name] = o;
    };
    mk('eyeL', EYES[0], headBone);
    mk('eyeR', EYES[1], headBone);
    mk('head', HEAD_C, headBone);
    mk('mouth', MOUTH, headBone);
    mk('neckA', NECK_A, host);
    mk('neckB', NECK_B, this.bones.get('neck_2') ?? host);
    this.light = 'night';
    this.eyes = 0;
    this.model.visible = true;
  }

  anchorPos(name: string, out: THREE.Vector3): THREE.Vector3 {
    const o = this.anchors[name];
    if (!o) return out.copy(this.position).setY(this.position.y + 6);
    return o.getWorldPosition(out);
  }

  mouthPoint(out: THREE.Vector3): THREE.Vector3 {
    return this.anchorPos('mouth', out);
  }

  eyeCenter(out: THREE.Vector3): THREE.Vector3 {
    this.anchorPos('eyeL', out);
    return out.add(this.anchorPos('eyeR', _d)).multiplyScalar(0.5);
  }

  override getHeadCenter(out: THREE.Vector3): THREE.Vector3 {
    return this.anchorPos('head', out);
  }

  override getBodyCenter(out: THREE.Vector3): THREE.Vector3 {
    return this.anchorPos('head', out);
  }

  // ───────────── 命中 / 倍率 ─────────────

  /** 命中：身子一串胶囊、脖子一根胶囊、头一颗球；白天两只眼（爆头）；黑夜里打在发光的金箍上也算爆头 */
  override raycastHit(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, out: { distance: number; headshot: boolean }): boolean {
    if (!this.alive || this.untargetable || !this.body) return false;
    const s = this.zdef.modelScale;
    let tb = -1, band = false;
    const bh = this.body.raycast(origin, dir, maxDist);
    if (bh) {
      tb = bh.t;
      if (!this.isDay && this.body.onBand(bh.ring, _a.copy(origin).addScaledVector(dir, bh.t))) band = true;
    }
    const tn = rayCapsuleEnter(origin, dir, this.anchorPos('neckA', _a), this.anchorPos('neckB', _b), NECK_R * s, maxDist);
    if (tn >= 0 && (tb < 0 || tn < tb)) { tb = tn; band = false; }
    const th = raySphereEnter(origin, dir, this.anchorPos('head', _a), HEAD_R * s, maxDist);
    if (th >= 0 && (tb < 0 || th < tb)) { tb = th; band = false; }
    let te = -1;
    if (this.eyes > 0.5) {
      for (const e of ['eyeL', 'eyeR']) {
        const t = raySphereEnter(origin, dir, this.anchorPos(e, _a), EYE_R * s * 1.3, maxDist);
        if (t >= 0 && (te < 0 || t < te)) te = t;
      }
    }
    if (te >= 0 && (tb < 0 || te <= tb + 0.6)) { out.distance = te; out.headshot = true; return true; }
    if (tb < 0) return false;
    out.distance = tb;
    out.headshot = band;
    return true;
  }

  armourFactor(req: DamageRequest): number {
    if (req.headshot) return 1;
    const p = req.point;
    const s = this.zdef.modelScale;
    if (p && p.distanceTo(this.anchorPos('head', _c)) < HEAD_R * s + 0.6) return this.isDay ? 1 : this.zdef.nightFace;
    if (req.source === 'status') return 0.5;
    const now = this.ctx.time.now;
    if (p && now - this.sparkAt > 0.09) {
      this.sparkAt = now;
      this.ctx.fx.burst(p, Math.random() < 0.5 ? ZhulongPalette.Fin : ZhulongPalette.Band, 4, 3.5, 0.3, 0.08, 9);
    }
    if (this.introDone) this.tell('zhulong_body', this.isDay ? '身子鳞厚——白天打它的眼睛' : '黑夜里打它身上发光的金箍', ZhulongPalette.Eye, 30, 3);
    return this.zdef.bodyTaken;
  }

  // ───────────── 每帧 ─────────────

  /** 间隙：转头对着人（最多偏离朝外 100°） */
  protected override idleMove(dt: number): void {
    this.faceClamped(this.zdef.turnRate, dt);
  }

  /** 朝向夹在「朝外 ± maxTurn」以内 */
  clampYaw(yawDeg: number): number {
    if (!this.body) return yawDeg;
    const out = this.body.outwardYaw / DEG;
    const rel = LordBrain.deltaAngle(out, yawDeg);
    return out + Math.max(-this.zdef.maxTurn, Math.min(this.zdef.maxTurn, rel));
  }

  faceClamped(degPerSec: number, dt: number, yawDeg?: number): void {
    const pl = this.ctx.player.position;
    const want = yawDeg ?? Math.atan2(pl.x - this.position.x, pl.z - this.position.z) / DEG;
    this.facingDeg = LordBrain.moveTowardsAngle(this.facingDeg, this.clampYaw(want), degPerSec * dt);
  }

  override update(dt: number): void {
    super.update(dt);
    if (this.removed || !this.body) return;
    if (this.alive) {
      this.drive(_d.copy(this.body.top));
      this.facingDeg = this.clampYaw(this.facingDeg);
    }
    this.body.update(dt);
    if (this.alive && this.introDone) {
      this.tickCycle(dt);
      this.tickBurn(dt);
    }
    if (this.alive) this.pushPlayerOut();
    this.tickWraithLights();
    this.poseHead();
    // 夜空跟着太阳的亮度走（压到 NightDim 时最深；倒下时 restore 把天光推回去，夜空一起褪）
    const dim = this.sun?.dim ?? 1;
    const night = Math.max(0, Math.min(1, (1 - dim) / (1 - ZhulongCycle.NightDim)));
    this.nightSky?.set(night);
    this.nightLayer.weight = night;
    // 金箍的自发光按压掉的曝光补回去一些（黑夜里只看得见发光的东西）
    if (this.body) this.body.glowBoost = Math.pow(2, -ZhulongCycle.NightExposure * night * 0.8);
  }

  // ───────────── 昼夜 ─────────────

  private tickCycle(dt: number): void {
    const ph = Math.min(2, this.phase);
    this.lightT += dt;
    if (!this.transitioning) {
      switch (this.light) {
        case 'day': if (this.lightT >= ZhulongCycle.Day[ph] && !this.currentMove) this.toNight(); break;
        case 'dusk': if (this.lightT >= ZhulongCycle.Turn) { this.light = 'night'; this.lightT = 0; this.summonWraiths(); } break;
        case 'night': if (this.lightT >= ZhulongCycle.Night[ph] && !this.currentMove) this.toDay(); break;
        case 'dawn': if (this.lightT >= ZhulongCycle.Turn) { this.light = 'day'; this.lightT = 0; } break;
      }
    }
    const wantEyes = this.isDay ? 1 : 0;
    this.eyes += (wantEyes - this.eyes) * (1 - Math.exp(-3 * dt));
    if (this.body) this.body.glow += ((this.isDay ? 0 : 1) - this.body.glow) * (1 - Math.exp(-2.5 * dt));
    setSaltLakeGlow(this.isDay ? 1 : 0.05);
  }

  toNight(): void {
    this.light = 'dusk';
    this.lightT = 0;
    this.sun?.setDim(ZhulongCycle.NightDim, ZhulongCycle.Turn);
    this.playSfx('boss_roar', 0.5, 0.45);
    this.tell('zhulong_night', '烛龙闭眼——天黑了：打它身上发光的金箍，小心沙魇', ZhulongPalette.Night, 40, 3.5);
  }

  toDay(): void {
    this.light = 'dawn';
    this.lightT = 0;
    const sun = this.sun;
    sun?.setDim(ZhulongCycle.DayBright, ZhulongCycle.Turn);
    sun?.driveTo(ZhulongCycle.DayElevation, ZhulongCycle.Turn);
    this.playSfx('skill_buff', 0.8, 0.6);
    this.tell('zhulong_day', '烛龙睁眼——白昼：日光灼人，躲进石柱的影子里；打它的眼睛', ZhulongPalette.Sun, 40, 3.5);
  }

  /** 站在太阳底下（朝太阳的那条线没被墙、柱子、它的身子和头挡住） */
  playerExposed(): boolean {
    const sun = this.sun;
    if (!sun || !this.body) return false;
    const toSun = sun.toSun(_a);
    const chest = _b.copy(this.ctx.player.position).setY(this.ctx.player.position.y + 1.0);
    _c.copy(chest).addScaledVector(toSun, 0.3);
    if (this.ctx.world.raycast(_c, toSun, 220)) return false;
    if (this.body.blocks(chest, toSun, 90)) return false;
    const s = this.zdef.modelScale;
    if (raySphereEnter(chest, toSun, this.anchorPos('head', _d), HEAD_R * s, 90) >= 0) return false;
    if (rayCapsuleEnter(chest, toSun, this.anchorPos('neckA', _c), this.anchorPos('neckB', _d), NECK_R * s, 90) >= 0) return false;
    return true;
  }

  private tickBurn(dt: number): void {
    if (this.light !== 'day') { this.exposedFor = 0; this.burnAcc = 0; return; }
    this.burnAcc += dt;
    if (this.burnAcc < ZhulongCycle.BurnTick) return;
    this.burnAcc = 0;
    if (!this.ctx.player.alive) return;
    if (!this.playerExposed()) { this.exposedFor = 0; return; }
    this.exposedFor += ZhulongCycle.BurnTick;
    if (this.exposedFor < ZhulongCycle.BurnGrace) {
      this.tell('zhulong_burn', '日光灼人——躲进石柱、盐柱或者它身子的影子里', ZhulongPalette.Sun, 25, 3);
      return;
    }
    const k = Math.min(2, 1 + (this.exposedFor - ZhulongCycle.BurnGrace) * 0.15);
    const from = _d.copy(this.ctx.player.position).addScaledVector(this.sun!.toSun(_a), 6);
    const base = this.moveDamage(ZhulongCycle.BurnDamage * k / Math.max(1, this.bdef.damage));
    if (this.hazards.hurt(base, 'fire', from) > 0) this.burnTicks++;
  }

  /** 黑夜：从盐里叫出沙魇（身上带着一团光——天黑以后只看得见发光的东西） */
  private summonWraiths(): void {
    for (let i = this.wraiths.length - 1; i >= 0; i--) if (!this.wraiths[i].alive) this.wraiths.splice(i, 1);
    const n = ZhulongCycle.Wraiths[Math.min(2, this.phase)];
    const pl = this.ctx.player.position;
    let made = 0;
    for (let k = 0; k < n * 3 && made < n && this.wraiths.length < this.bdef.summonCap; k++) {
      const a = this.ctx.rng.range(0, Math.PI * 2), r = this.ctx.rng.range(7, 11);
      const x = pl.x + Math.sin(a) * r, z = pl.z + Math.cos(a) * r;
      const g = this.ctx.world.groundHeight(x, z, pl.y + 4, 0);
      if (!Number.isFinite(g) || Math.abs(g - pl.y) > 3) continue;
      if (this.body && this.body.tailNear(_a.set(x, g, z)).d < 3) continue;
      if (Math.hypot(x - this.bossCenter.x, z - this.bossCenter.z) < 6) continue;
      const e = this.ctx.enemies.spawn('sand_wraith', { position: new THREE.Vector3(x, g, z), level: this.level });
      if (!e) continue;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDot(), color: ZhulongPalette.Band, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
      sp.scale.setScalar(2.6);
      sp.userData.owner = e;
      this.ctx.stageGroup.add(sp);
      this.sprites.push(sp);
      this.wraiths.push(e);
      made++;
      this.ctx.fx.burst(_a.set(x, g + 0.4, z), ZhulongPalette.Band, 12, 3, 0.8, 0.2, 4);
    }
  }

  /** 沙魇身上的光跟着它走，死了就灭 */
  private tickWraithLights(): void {
    for (let i = this.sprites.length - 1; i >= 0; i--) {
      const sp = this.sprites[i];
      const e = sp.userData.owner as IEnemy;
      if (!e.alive) {
        sp.removeFromParent();
        sp.material.dispose();
        this.sprites.splice(i, 1);
        continue;
      }
      sp.position.copy(e.position).setY(e.position.y + 1.2);
      sp.material.opacity = 0.55 + 0.45 * (this.body?.glow ?? 1);
    }
  }

  /** 身子挡路：人贴上去被推开（扫掠移动，不穿墙） */
  private pushPlayerOut(): void {
    const p = this.ctx.player;
    if (!p.alive || !this.body) return;
    const depth = this.body.pushOut(p.position, p.radius, p.height, _a);
    if (depth <= 0.001) return;
    _a.y = 0;
    const len = _a.length();
    if (len < 1e-4) return;
    if (len > depth) _a.multiplyScalar(depth / len);
    this.ctx.world.moveBody(p.position, p.radius, p.height, _a, p.onGround, 0.45);
    const nx = _a.x / _a.length(), nz = _a.z / _a.length();
    const v = p.velocity, into = v.x * nx + v.z * nz;
    if (into < 0) { v.x -= nx * into; v.z -= nz * into; }
  }

  // ───────────── 姿态 ─────────────

  private poseHead(): void {
    const pl = this.ctx.player.position;
    const head = this.anchorPos('head', _a);
    const d = Math.max(3, Math.hypot(pl.x - head.x, pl.z - head.z));
    // 低头看人（人在脚下就低得多），往后吸气 / 往前吹，仰头
    const look = this.alive ? Math.max(-0.2, Math.min(0.45, Math.atan2(head.y - (pl.y + 1.5), d))) : 0;
    const lean = 0.18 * this.breathe;
    const sway = 0.05 * Math.sin(this.age * 0.9);
    const set = (name: string, pitch: number, yaw: number): void => {
      const b = this.pose[name];
      if (!b) return;
      _q.setFromAxisAngle(b.ax, pitch);
      b.bone.quaternion.copy(b.bind).premultiply(_q);
      _q.setFromAxisAngle(b.ay, yaw);
      b.bone.quaternion.premultiply(_q);
    };
    const dead = this.alive ? 0 : smooth((this.deathTime - 0.3) / 1.6);
    set('neck_1', lean * 0.6 - this.lookUp * 0.3 + 0.25 * dead, sway * 0.5);
    set('neck_2', look * 0.35 + lean * 0.8 - this.lookUp * 0.4 + 0.3 * dead, sway);
    set('head', look * 0.65 + lean - this.lookUp * 0.6 + 0.35 * dead, 0);
    const pulse = 0.85 + 0.15 * Math.sin(this.age * 6);
    if (this.glowMat) this.glowMat.opacity = Math.min(1, Math.max(0, this.eyes) * pulse + this.glare * 0.5);
  }

  // ───────────── 登场 / 阶段 ─────────────

  protected override introTick(t: number, _dt: number): void {
    const sec = t * Math.max(0.01, this.bdef.intro.seconds);
    // 开演时天是黑的、它闭着眼，身上金箍亮着；2.2 s 睁眼——天亮
    if (!this.dawnOnce && sec >= 2.2) {
      this.dawnOnce = true;
      this.sun?.setDim(ZhulongCycle.DayBright, 1.2);
      this.sun?.driveTo(ZhulongCycle.DayElevation, 1.2);
      this.shake(0.35, 0.5);
      this.playSfx('boss_roar', 0.7, 0.5);
    } else if (!this.dawnOnce) {
      this.sun?.setDim(ZhulongCycle.NightDim, 0.4);
    }
    this.eyes = this.dawnOnce ? Math.min(1, this.eyes + 0.05) : 0;
    this.lookUp = sec < 2.2 ? 0.25 * smooth(sec / 1.5) : 0.25 * (1 - smooth((sec - 2.2) / 0.8));
    if (this.body) this.body.glow = this.dawnOnce ? Math.max(0, this.body.glow - 0.03) : 1;
    setSaltLakeGlow(this.dawnOnce ? 1 : 0.05);
  }

  protected override onIntroEnd(): void {
    this.light = 'day';
    this.lightT = 0;
    this.lookUp = 0;
    this.eyes = 1;
    if (this.body) this.body.glow = 0;
    this.tell('zhulong_tip', '烛龙睁眼是白昼：躲进石柱的影子、打它的眼睛；闭眼是黑夜：打它身上发光的金箍', ZhulongPalette.Sun, 60, 4.5);
  }

  protected override onLordPhase(_phase: number): void {
    this.lookUp = 0.3;
    if (!this.isDay) this.toDay();
  }

  protected override transitionTick(_t: number, dt: number): void {
    this.faceClamped(60, dt);
    this.glare = 0.6 + 0.4 * Math.sin(this.age * 10);
  }

  protected override onLordTransitionEnd(_p: BossPhaseDef): void {
    this.lookUp = 0;
    this.glare = 0;
    if (this.phase === 1) this.tell('zhulong_glare', '晦明——白昼里它的两眼会射出日光，掩体挡得住', ZhulongPalette.Sun, 60, 3.5);
    if (this.phase === 2) this.tell('zhulong_nine', '烛九阴——昼夜换得更快了', ZhulongPalette.Sun, 60, 3);
  }

  // ───────────── 倒下 ─────────────

  protected override onLordDefeated(_result: DamageResult): void {
    this.deathY0 = this.position.y;
    this.refilled = false;
    this.glare = 0;
    this.breathe = 0;
    this.sun?.restore(3);
    setSaltLakeGlow(1);
    this.body?.removeColliders();
    purgeEnemies(this.wraiths);
    this.wraiths.length = 0;
  }

  /** 长瞑：闭眼、头垂下（poseHead 按 deathTime 摆）；1.5 s 起整条连石柱往盐里沉 */
  override deathTick(t: number, dt: number): void {
    // 天光照常，泉眼复涌（同蜃：进关时泉水是干的）
    if (!this.refilled && t > 2.5) {
      this.refilled = true;
      stageHooks.water?.springTo(1, 6, null);
    }
    this.eyes = Math.max(0, this.eyes - dt * 2);
    if (this.body) {
      this.body.glow = Math.max(0, this.body.glow - dt);
      this.body.sink = 9 * smooth((t - 1.5) / 4.5);
      this.position.y = this.deathY0 - this.body.sink;
      if (t > 1.5 && t < 6 && this.ctx.rng.next() < dt * 14) {
        const c = this.bossCenter;
        this.ctx.fx.burst(_a.set(c.x + this.ctx.rng.range(-6, 6), c.y + 0.3, c.z + this.ctx.rng.range(-6, 6)), ZhulongPalette.Salt, 6, 3, 1, 0.4, 3);
      }
    }
    this.velocity.set(0, 0, 0);
    if (t > 6 && this.model.visible) this.model.visible = false;
  }

  protected override onLordReleased(): void {
    this.sun?.restore(1);
    const sun = this.sun;
    if (sun) sun.envFloor = ENV_FLOOR;
    this.removeNightLayer?.();
    this.removeNightLayer = null;
    setSaltLakeGlow(1);
    purgeEnemies(this.wraiths);
    this.wraiths.length = 0;
    for (const sp of this.sprites) { sp.removeFromParent(); sp.material.dispose(); }
    this.sprites.length = 0;
    this.body?.dispose();
    this.body = null;
    this.nightSky?.dispose();
    this.nightSky = null;
  }
}

/** 打身子只吃两成五、黑夜里打脸四成：全局伤害修正，只对烛龙生效（每个 ctx 装一次） */
const armourInstalled = new WeakSet<object>();
function installZhulongArmour(ctx: GameContext): void {
  if (armourInstalled.has(ctx)) return;
  armourInstalled.add(ctx);
  ctx.combat.addOutgoingModifier((enemy, req) => (enemy instanceof Zhulong ? enemy.armourFactor(req) : 1));
}
