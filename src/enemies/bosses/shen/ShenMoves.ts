/**
 * 蜃的五招：合壳震、蜃珠光、蜃泡、海市、幻影（数值 ShenPlans.ts）。
 * 壳的开合由招式给目标（Shen.openTarget）：出招时张开（蜃珠露出来 = 窗口），收招结束合上。
 */
import * as THREE from 'three';
import type { BossMoveSpec } from '../framework/BossDef';
import type { BeamMesh } from '../Visuals';
import { LordBrain } from '../lords/LordBrain';
import { LordMove } from '../lords/LordMove';
import type { MirageLayout } from '../ShenMirage';
import type { Shen } from './Shen';
import { ShenBeamPlan, ShenBubblePlan, ShenCityPlan, ShenClapPlan, ShenIllusionPlan, ShenPalette } from './ShenPlans';

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3();
const DEG = Math.PI / 180;
const smooth = LordBrain.smooth;

abstract class ShenMove extends LordMove {
  constructor(spec: BossMoveSpec, protected readonly shen: Shen) {
    super(spec, shen);
  }

  /** 没有动画片段：壳的开合、蜃珠都是代码摆的 */
  protected override get clip(): string | null {
    return null;
  }

  protected openTo(v: number, rate = 4): void {
    this.shen.openTarget = v;
    this.shen.openRate = rate;
  }

  protected override onEnd(cancelled: boolean): void {
    this.openTo(0, 3);
    this.shen.pearlGlow = 0;
    this.shen.pearlLift = 0;
    this.shen.beaming = false;
    this.shenEnd(cancelled);
  }

  protected shenEnd(_cancelled: boolean): void {}

  protected ground(p: THREE.Vector3): THREE.Vector3 {
    p.y = this.lord.groundAt(p);
    return p;
  }
}

/** 合壳震：壳缝里白光一亮，「啪」地合上，一圈冲击波贴地推出去（跳过）；合上以后又张开半拍——窗口 */
export class ShenClap extends ShenMove {
  slammed = false;

  protected override prepare(): void {
    this.slammed = false;
    this.openTo(1.25, 3);
    this.shen.pearlGlow = 0.7;
  }

  protected override telegraph(): void {
    const p = this.ground(_a.copy(this.lord.position));
    this.track(this.hz.annulusWarning(p.x, p.y + 0.05, p.z, 5.2, 7.5, this.windupTime, ShenPalette.Warn));
    this.warned++;
  }

  protected override onWindup(dt: number): void {
    this.turnToward(this.yawToPlayer, 30, dt);
  }

  protected override onActiveBegin(): void {
    this.openTo(0, 24);
    this.markRelease();
  }

  protected override onActive(_dt: number): void {
    if (!this.slammed && this.shen.open < 0.12) this.slam();
  }

  protected override onRecoverBegin(): void {
    if (!this.slammed) this.slam();
    this.openTo(1.0, 3);
    this.shen.pearlGlow = 0.4;
  }

  private slam(): void {
    this.slammed = true;
    const p = this.ground(_a.copy(this.lord.position));
    this.hz.wave({
      x: p.x, y: p.y, z: p.z, speed: ShenClapPlan.Speed, maxRadius: ShenClapPlan.Range, damage: this.dmg(ShenClapPlan.WebDamage),
      color: ShenPalette.Salt, startRadius: 4.5, width: ShenClapPlan.Width, height: 0.9, knockback: 8, dust: ShenPalette.Salt,
    });
    this.lord.quake(0.45, 0.4, 40);
    this.sfx('boss_slam', 1, 0.7);
    for (let k = 0; k < 10; k++) {
      const a = k / 10 * Math.PI * 2;
      this.ctx.fx.burst(_b.set(p.x + Math.sin(a) * 5, p.y + 0.3, p.z + Math.cos(a) * 5), ShenPalette.Salt, 5, 4, 0.8, 0.25, 6);
    }
  }
}

/**
 * 蜃珠光：壳张大、蜃珠升起蓄光（地上亮一扇），然后一道光从珠里射出、横扫 100°。墙、盐柱、残垣挡得住，海市的假楼挡不住。
 * 光按人此刻的远近压低（打在人胸口的高度上）——跳没用，只能躲到真掩体后面
 */
export class ShenBeam extends ShenMove {
  private yaw0 = 0;
  private sign = 1;
  private beam: BeamMesh | null = null;
  private tickAcc = 0;

  override weightNow(): number {
    // 海市的假楼还在：更爱放珠光（假楼挡不住它）
    return this.weight * (this.shen.fakes.length > 0 ? 2.5 : 1);
  }

  protected override prepare(): void {
    const yp = this.yawToPlayer;
    this.sign = this.chance(0.5) ? 1 : -1;
    this.yaw0 = yp - this.sign * ShenBeamPlan.Arc / 2;
    this.openTo(1.5, 2.5);
  }

  protected override telegraph(): void {
    const p = this.ground(_a.copy(this.lord.position));
    this.warnSector(p, this.yaw0 + this.sign * ShenBeamPlan.Arc / 2, ShenBeamPlan.Arc / 2 + 4, ShenBeamPlan.Range * 0.6, this.windupTime);
    this.sfx('enemy_charge', 1, 0.55);
  }

  protected override onWindup(dt: number): void {
    const k = Math.min(1, this.stageT / Math.max(0.1, this.windupTime));
    this.shen.pearlLift = 0.55 * smooth(k);
    this.shen.pearlGlow = 0.3 + 0.7 * k;
    this.turnToward(this.yaw0 + this.sign * ShenBeamPlan.Arc / 2, 40, dt);
    if (this.chance(dt * 18)) {
      const c = this.shen.pearlCenter(_a);
      this.ctx.fx.burst(_b.copy(c).add(_c.set(this.rng(-3, 3), this.rng(-1, 2), this.rng(-3, 3))), ShenPalette.Beam, 1, -3, 0.4, 0.12, -1);
    }
  }

  protected override onActiveBegin(): void {
    this.markRelease();
    this.shen.beaming = true;
    this.beam = this.hz.beam(ShenPalette.Beam, ShenPalette.PearlHot);
    this.tickAcc = ShenBeamPlan.Tick;
    this.sfx('shot_beam', 1, 0.6);
  }

  protected override onActive(dt: number): void {
    const u = smooth(this.stageT / Math.max(0.1, this.active));
    const yaw = (this.yaw0 + this.sign * ShenBeamPlan.Arc * u) * DEG;
    const from = this.shen.pearlCenter(_a);
    const pl = this.ctx.player.position;
    const d = Math.max(4, Math.hypot(pl.x - from.x, pl.z - from.z));
    const slope = (pl.y + 1.0 - from.y) / d;
    const dir = _b.set(Math.sin(yaw), slope, Math.cos(yaw)).normalize();
    const hit = this.ctx.world.raycast(_c.copy(from).addScaledVector(dir, 0.5), dir, ShenBeamPlan.Range);
    const len = (hit ? hit.distance : ShenBeamPlan.Range) + 0.5;
    const to = _d.copy(from).addScaledVector(dir, len);
    this.beam?.set(from, to, 0.42 + 0.08 * Math.sin(this.t * 40));
    this.beam?.flicker(0.85 + 0.15 * Math.sin(this.t * 60));
    this.lord.facingDeg = yaw / DEG;
    if (hit && this.chance(dt * 30)) this.ctx.fx.burst(to, this.chance(0.5) ? ShenPalette.Salt : ShenPalette.Beam, 3, 4, 0.4, 0.14, 6);
    this.tickAcc += dt;
    if (this.tickAcc >= ShenBeamPlan.Tick && this.hz.segmentHitsPlayer(from, to, ShenBeamPlan.Radius)) {
      this.tickAcc = 0;
      this.hurtPlayer(this.dmg(ShenBeamPlan.WebDamage), 'fire', from, _c.copy(dir).setY(0).multiplyScalar(2));
    }
  }

  protected override onRecoverBegin(): void {
    this.hz.releaseBeam(this.beam);
    this.beam = null;
    this.shen.beaming = false;
    this.shen.pearlLift = 0.2;
    this.shen.pearlGlow = 0.5;
    this.openTo(1.2, 2);
  }

  protected override shenEnd(): void {
    this.hz.releaseBeam(this.beam);
    this.beam = null;
  }
}

/** 蜃泡：张壳吐五个蜃气泡（幻影也各吐两个），落在人脚下和四周，炸开、留一摊蜃气（站在里面掉血） */
export class ShenBubbles extends ShenMove {
  private readonly sources: THREE.Vector3[] = [];
  fired = 0;

  protected override prepare(): void {
    this.fired = 0;
    this.openTo(1.2, 3);
    this.shen.pearlGlow = 0.6;
  }

  protected override onWindup(dt: number): void {
    this.turnToward(this.yawToPlayer, 40, dt);
  }

  protected override onActiveBegin(): void {
    this.markRelease();
    this.shen.bubbleSources(this.sources);
    this.volley();
  }

  protected override onActive(_dt: number): void {
    if (this.stageAt(0.45)) this.volley();
  }

  protected override onRecoverBegin(): void {
    this.openTo(1.0, 2);
  }

  private volley(): void {
    const n = Math.ceil(ShenBubblePlan.Count / 2);
    for (const [i, from] of this.sources.entries()) {
      const count = i === 0 ? n : 1;
      for (let k = 0; k < count; k++) this.spit(from, i === 0 && k === 0 ? 0 : 1);
    }
    this.sfx('pipa_bloom', 0.7, 0.6);
  }

  private spit(from: THREE.Vector3, spread: number): void {
    const pl = this.ctx.player.position;
    const lead = this.lord.predict(0.8, _a).sub(pl).setY(0);
    const r = spread ? this.rng(2.5, 6) : 0, ang = this.rng(0, Math.PI * 2);
    const to = new THREE.Vector3(pl.x + lead.x + Math.sin(ang) * r, pl.y + 2, pl.z + lead.z + Math.cos(ang) * r);
    this.ground(to);
    const f = ShenBubblePlan.Flight;
    this.warnCircle(to, ShenBubblePlan.Splash, f);
    const g = 14;
    const v = to.clone().sub(from).divideScalar(f).add(new THREE.Vector3(0, 0.5 * g * f, 0));
    this.ctx.projectiles.spawn({
      owner: 'enemy', position: from.clone(), velocity: v, gravity: g, radius: 0.5, lifetime: f + 0.6,
      enemyDamage: this.dmg(ShenBubblePlan.WebDamage) * this.lord.damageMult, explosionRadius: ShenBubblePlan.Splash,
      element: 'none', color: ShenPalette.Vapour, visual: 'orb', scale: 2.4, sourceEnemy: this.lord,
      onImpact: (p) => {
        this.ctx.fx.burst(p, ShenPalette.Vapour, 16, 4, 0.9, 0.35, -0.5);
        this.hz.zone({
          x: p.x, y: p.y, z: p.z, radius: ShenBubblePlan.Pool, duration: ShenBubblePlan.PoolSeconds, arm: 0.1,
          damage: this.dmg(ShenBubblePlan.PoolDamage) * 0.5, interval: 0.5, color: ShenPalette.Mirage, embers: ShenPalette.Vapour,
        });
      },
    });
    this.fired++;
  }
}

/** 海市：壳合着，从壳缝里呼出蜃气，人四周 6–11 m 浮起四座假楼（城楼、塔、圆顶屋），14 s 后散掉 */
export class ShenCity extends ShenMove {
  raised = 0;

  protected override prepare(): void {
    this.raised = 0;
    this.openTo(0.15, 3);
    this.shen.pearlGlow = 0.3;
  }

  protected override telegraph(): void {
    this.countWarning();
    this.sfx('skill_buff', 0.8, 0.5);
  }

  protected override onWindup(dt: number): void {
    if (this.chance(dt * 14)) this.ctx.fx.burst(this.shen.seamPoint(_a), ShenPalette.Vapour, 6, 3, 1.2, 0.5, -0.4);
  }

  protected override onActiveBegin(): void {
    this.markRelease();
    const pl = this.ctx.player.position;
    const layouts: MirageLayout[] = ['gate', 'pagoda', 'domes', 'gate'];
    const base = this.rng(0, Math.PI * 2);
    for (let k = 0; k < ShenCityPlan.Count; k++) {
      const a = base + k * (Math.PI * 2 / ShenCityPlan.Count) + this.rng(-0.4, 0.4);
      const r = this.rng(6, 11);
      const p = this.ground(new THREE.Vector3(pl.x + Math.sin(a) * r, pl.y, pl.z + Math.cos(a) * r));
      // 不浮在蚌身上、不出场地
      if (Math.hypot(p.x - this.lord.position.x, p.z - this.lord.position.z) < 7.5) continue;
      if (Math.hypot(p.x - this.shen.bossCenter.x, p.z - this.shen.bossCenter.z) > this.shen.arenaRadius - 2) continue;
      // 假楼的正面朝人（像一堵能躲的墙）
      this.shen.raiseFake(p, layouts[k % layouts.length], Math.atan2(pl.x - p.x, pl.z - p.z), ShenCityPlan.Seconds);
      this.raised++;
    }
    this.sfx('pipa_bless', 0.8, 0.5);
    this.shen.tell('shen_city', '海市浮起来了——这些楼是假的，挡不住蜃珠光', ShenPalette.Mirage, 40, 3);
  }
}

/** 幻影（二阶段起）：蜃气一卷，场边多出两只（三阶段三只）一模一样的蚌；真的那只也可能换了位置 */
export class ShenIllusion extends ShenMove {
  spawned = 0;
  swapped = false;

  protected override prepare(): void {
    this.spawned = 0;
    this.swapped = false;
    this.shen.dispelIllusions();
    this.openTo(0, 4);
  }

  protected override telegraph(): void {
    this.countWarning();
    this.sfx('skill_buff', 0.9, 0.4);
  }

  protected override onWindup(dt: number): void {
    if (this.chance(dt * 30)) {
      const c = this.lord.position;
      const a = this.rng(0, Math.PI * 2), r = this.rng(3, 9);
      this.ctx.fx.burst(_a.set(c.x + Math.sin(a) * r, c.y + this.rng(0.5, 3), c.z + Math.cos(a) * r), ShenPalette.Vapour, 8, 3, 1.4, 0.6, -0.3);
    }
  }

  protected override onActiveBegin(): void {
    this.markRelease();
    const n = this.shen.phase >= 2 ? 3 : 2;
    const c = this.shen.bossCenter;
    const me = this.lord.position;
    const base = Math.atan2(me.x - c.x, me.z - c.z);
    const ring = Math.max(10, Math.min(15, this.shen.arenaRadius * 0.4));
    const slots: THREE.Vector3[] = [me.clone()];
    for (let k = 1; k <= n; k++) {
      const a = base + k * (Math.PI * 2 / (n + 1));
      const p = this.ground(new THREE.Vector3(c.x + Math.sin(a) * ring, me.y, c.z + Math.cos(a) * ring));
      if (Math.abs(p.y - me.y) > 1.5) continue;
      if (this.ctx.world.segmentBlocked(_a.set(c.x, me.y + 2, c.z), _b.set(p.x, me.y + 2, p.z))) continue;
      slots.push(p);
    }
    if (slots.length < 2) return;
    // 真身可能换到别的格子上（蜃气遮着看不见），原来的格子留给一只幻影
    const pick = Math.floor(this.rng(0, slots.length));
    const real = slots[pick];
    if (pick !== 0) {
      this.shen.relocate(real);
      this.swapped = true;
    }
    for (const [i, p] of slots.entries()) {
      if (i === pick) continue;
      const yaw = Math.atan2(this.ctx.player.position.x - p.x, this.ctx.player.position.z - p.z);
      if (this.shen.spawnIllusion(p, yaw)) this.spawned++;
    }
    for (const p of slots) this.ctx.fx.burst(_a.copy(p).setY(p.y + 2), ShenPalette.Vapour, 30, 5, 1.4, 0.7, -0.4);
    this.shen.illusionTaken = 0;
    this.lord.quake(0.25, 0.3, 40);
    this.sfx('boss_roar', 0.6, 0.7);
  }

  protected override onRecover(dt: number): void {
    this.turnToward(this.yawToPlayer, 60, dt);
  }
}

export function createShenMove(shen: Shen, spec: BossMoveSpec): LordMove | null {
  switch (spec.id) {
    case ShenClapPlan.id: return new ShenClap(spec, shen);
    case ShenBeamPlan.id: return new ShenBeam(spec, shen);
    case ShenBubblePlan.id: return new ShenBubbles(spec, shen);
    case ShenCityPlan.id: return new ShenCity(spec, shen);
    case ShenIllusionPlan.id: return new ShenIllusion(spec, shen);
    default: return null;
  }
}
