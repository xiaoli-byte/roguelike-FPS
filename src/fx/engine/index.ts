/**
 * 特效内核（M11b 第一段，Unity Fx 的网页版）：预设 JSON + 粒子运行时、闪光灯池、地面预警、贴花、冲击环光墙。
 *
 *   const fx = fxEngine(ctx);                                   // 没有（测试桩）时为 null，调用方用 ?. 跳过
 *   fx?.play('ShieldShatter', pos, null, fx.color('Fx.ShieldColor'), radius);   // 按预设播（Unity Fx.Play）
 *   fx?.telegraph.sector(center, yawDeg, halfDeg, range, seconds, DANGER);      // 预警（Unity Telegraph.*）
 *   fx?.decals.scorch(point, normal, 2.4);                                      // 贴花（Unity FxDecals.*）
 *   fx?.lights.flash(pos, color, 4, 6, 0.2);                                    // 闪光灯（Unity FxLightPool.Flash）
 *   fx?.burst(pos, color, 12, 4, 0.5, 0.12, 0);                                 // 参数化爆发（Unity Fx.Burst）
 * 颜色一律 sRGB 的 FxRgba（fromHex(0xff8a3a) / unityColor('Fx.ExplosionColor')）。返回的 FxHandle 可以取消 / 挪位置。
 * ctx.fx（IFx）的旧方法是这里的适配层（src/fx/Fx.ts）。
 */
import * as THREE from 'three';
import type { GameContext } from '../../core/types';
import { ChargeRims } from './chargeRim';
import { FxDecals } from './decals';
import { FLAME_HOT, FLAME_MID, FLAME_TIP, FlameTongues } from './flame';
import { FrostBurst } from './frostBurst';
import { FxHandle } from './handle';
import { MuzzleFlashes, type MuzzleRequest } from './muzzle';
import { ShellCasings } from './shells';
import { FxLightPool } from './lights';
import { FxLines, type TracerKind, tracerKindOfColor } from './lines';
import {
  type BlastTheme, type DamageLayer, type FxRgba, type SurfaceKind, BAND_MAX_RADIUS, BAND_MIN_RADIUS, blastThemeOf, explosionId, fromHex, getPreset,
  impactId, unityColor, unityColors,
} from './presets';
import { type FxHost, FxRuntime } from './runtime';
import { Telegraph, TelegraphPalette } from './telegraph';

export { FxHandle } from './handle';
export { fromHex, rgba, unityColor, elementColor, layerColor, shotColor, toHex, type FxRgba } from './presets';
export { TelegraphPalette, type TelegraphHandle, type TelegraphSpec, telegraphContains } from './telegraph';
export { type TracerKind, tracerKindOf, tracerKindOfColor } from './lines';
export { type MuzzleRequest, muzzleColorOf } from './muzzle';
export { muzzleRequestFor, shellFor, unityElement, type ShotWeapon, type ShotFxRequest } from './shot';
export { CHARGE_ARC_COLOR } from './chargeRim';

/** Fx.Shot：暴击星芒的去重窗口 / 上限 */
export const CRIT_WINDOW = 0.22, CRIT_FLARE_CAP = 2;

const _p = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _toCam = new THREE.Vector3();
const _right = new THREE.Vector3();
const _lat = new THREE.Vector3();

export class FxEngine {
  readonly group = new THREE.Group();
  readonly runtime: FxRuntime;
  readonly lights: FxLightPool;
  readonly telegraph: Telegraph;
  readonly decals: FxDecals;
  /** 线状特效（Unity FxLines + Lightning）：曳光、光束、闪电 */
  readonly lines: FxLines;
  /** 第一人称枪口火焰（Unity MuzzleFlashes，画进枪模场景） */
  readonly muzzle: MuzzleFlashes;
  /** 抛壳（Unity ShellCasings） */
  readonly shells: ShellCasings;
  /** 一次性火舌组（Unity FlameTongues：地火 / 火柱） */
  readonly flames: FlameTongues;
  /** 冰爆的冰晶（Unity FrostBurst） */
  readonly frost: FrostBurst;
  /** 带电的紫红轮廓光（Unity ChargeState 的 Crackle） */
  readonly chargeRim: ChargeRims;
  private readonly critTimes = new Float32Array(8).fill(-10);
  private critHead = 0;
  private lastCritAccent = -10;
  private critSide = 1;
  readonly stats = { critFlares: 0, critCapped: 0, weakHits: 0 };

  constructor(readonly host: FxHost, surfaceY: (x: number, z: number, refY: number) => number) {
    this.group.name = 'fx.engine';
    this.runtime = new FxRuntime(host);
    this.lights = new FxLightPool(host.quality().fxLights);
    this.telegraph = new Telegraph({ surfaceY, levelId: () => host.levelId() });
    this.decals = new FxDecals(this.runtime, () => host.quality().decalCap, surfaceY);
    this.lines = new FxLines(this.runtime, this.lights, host);
    this.muzzle = new MuzzleFlashes(this.runtime, this.lights, {
      camera: () => host.camera(), viewCamera: () => host.viewCamera?.() ?? null, viewScene: () => host.viewScene?.() ?? null,
    });
    this.shells = new ShellCasings({
      camera: () => host.camera(),
      groundY: (x, y, z, maxDrop) => host.groundY(x, y, z, maxDrop),
      styleCapScale: () => this.runtime.budget.styleCapScale,
      playerVelocity: out => host.playerVelocity?.(out) ?? out,
      clink: (at, volume, pitch) => host.sound?.('pickup_coin', at, volume, pitch),
      now: () => this.runtime.now,
    });
    this.flames = new FlameTongues({ groundY: (x, y, z, maxDrop) => host.groundY(x, y, z, maxDrop), density: () => this.runtime.density });
    this.frost = new FrostBurst(this.runtime, this.decals.light);
    this.chargeRim = new ChargeRims();
    this.runtime.links = {
      lights: this.lights,
      ring: (c, r, col, d, band) => this.ring(c, r, col, d, band),
      decal: (kind, point, normal, size, heat, life) => this.decals.sprite(kind, point, normal, size, heat, life, kind === 'Splat' ? 2 : 0, 0, kind === 'Scorch' ? 0.8 : 1.5),
    };
    this.group.add(this.runtime.group, this.lights.group, this.telegraph.group, this.decals.group, this.lines.group, this.shells.group, this.flames.group, this.frost.group);
  }

  /** Unity 的颜色常量（Fx.ImpactColor、FrostPalette.Ice…） */
  color(name: string): FxRgba {
    return unityColor(name);
  }

  get now(): number {
    return this.runtime.now;
  }

  // ───────────── 按预设播放（Fx.Play） ─────────────

  play(id: string, pos: THREE.Vector3, normal?: THREE.Vector3 | null, color?: FxRgba | null, scale = 1): FxHandle {
    const p = getPreset(id);
    if (!p) {
      console.warn(`[Fx] 没有特效预设「${id}」`);
      return FxHandle.NONE;
    }
    return this.runtime.play(p, pos, normal ?? _up, color ?? p.defaultColor, scale);
  }

  // ───────────── 组合特效 ─────────────

  /** Fx.Impact / ImpactHit：按地表选弹着点预设；hole = 打弹孔（size ≤ 1.6 时） */
  impact(point: THREE.Vector3, normal: THREE.Vector3 | null, color: FxRgba, size = 1, surface: SurfaceKind = 'Stone', hole = true): FxHandle {
    const h = this.play(impactId(surface), point, normal, color, size);
    if (hole && normal && size <= 1.6) this.decals.hole(point, normal, 0.28 * Math.min(1.6, Math.max(0.3, size)) + 0.12, surface, surface === 'Metal' ? 1 : 0.8);
    return h;
  }

  /** Fx.EnemyHitOn：按受击层选命中预设，弱点另加一下，暴击走 CritHit */
  enemyHit(point: THREE.Vector3, color: FxRgba, crit: boolean, layer: DamageLayer = 'Health', weak = false, scale = 1, center?: THREE.Vector3, radius = 0.35): FxHandle {
    const h = layer === 'Shield' ? this.play('EnemyHitShield', point, _up, color, scale * (crit ? 0.8 : 1))
      : layer === 'Armor' ? this.play('EnemyHitArmor', point, _up, color, scale * (crit ? 0.8 : 1))
        : this.play('EnemyHit', point, _up, color, scale);
    if (weak) {
      this.stats.weakHits++;
      this.play('EnemyHitWeak', point, this.toCamera(point, _toCam), color, scale);
    }
    if (crit) this.critHit(point, color, scale, center, radius);
    return h;
  }

  private toCamera(point: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const cam = this.host.camera();
    if (!cam) return out.set(0, 1, 0);
    cam.getWorldPosition(out).sub(point);
    return out.lengthSq() > 1e-8 ? out.normalize() : out.set(0, 1, 0);
  }

  /** Fx.CritHit：命中点一团 + 轮廓外一颗金色星芒（0.22 s 内最多两颗，之后只出小金星）+ 隔一会儿的第一下加金环和一闪灯 */
  critHit(point: THREE.Vector3, color: FxRgba, scale = 1, center?: THREE.Vector3, radius = 0.35): FxHandle {
    if (!Number.isFinite(point.x + point.y + point.z)) return FxHandle.NONE;
    const now = this.runtime.now;
    const h = this.play('EnemyHitCrit', point, _up, color, scale);
    let recent = 0;
    for (const t of this.critTimes) if (now - t < CRIT_WINDOW) recent++;
    const toCam = this.toCamera(point, _toCam);
    const cam = this.host.camera();
    if (cam) _right.setFromMatrixColumn(cam.matrixWorld, 0);
    else _right.set(1, 0, 0);
    const c = center ?? point;
    _lat.copy(point).sub(c);
    _lat.addScaledVector(toCam, -_lat.dot(toCam));
    _lat.y *= 0.35;
    if (_lat.lengthSq() < 0.01) {
      this.critSide = -this.critSide;
      _lat.copy(_right).multiplyScalar(this.critSide);
    }
    _lat.normalize();
    _p.set(c.x, point.y, c.z).addScaledVector(_lat, radius + 0.22).addScaledVector(toCam, Math.min(0.6, radius * 0.6 + 0.15));
    _p.y += 0.06;
    const gold = unityColor('Fx.CritGold');
    if (recent >= CRIT_FLARE_CAP) {
      this.stats.critCapped++;
      this.play('CritPip', _p, _up, gold, 1);
      return h;
    }
    this.critTimes[this.critHead] = now;
    this.critHead = (this.critHead + 1) % this.critTimes.length;
    this.stats.critFlares++;
    this.play('CritFlare', _p, toCam, gold, scale * (recent === 0 ? 1 : 0.78));
    if (now - this.lastCritAccent > 0.6) {
      this.lastCritAccent = now;
      this.play('CritRing', _p, toCam, gold, 1);
      this.lights.flash(_p, gold, 3.5, 3.5, 0.07);
    }
    return h;
  }

  /** Fx.Explosion（ExplosionThemed）：按颜色认元素，冰分流到冰爆，雷另劈几道折线电弧 */
  explosion(center: THREE.Vector3, radius: number, color: FxRgba): FxHandle {
    const theme = blastThemeOf(color);
    if (theme === 'Ice') return this.frostNova(center, Math.min(8, Math.max(0.6, Number.isFinite(radius) ? radius : 1)), color);
    const h = this.play(explosionId(radius, theme), center, _up, color, radius);
    if (theme === 'Shock' && h.alive) this.shockArcs(center, radius, color);
    return h;
  }

  /** 冰爆（Fx.FrostNova）：预设（冰晶星芒、冰蓝粗环 + 实心底、冷白雾团、冰碴、冷光、震屏）+ 一簇低多边形冰晶长出来再崩开（FrostBurst） */
  frostNova(center: THREE.Vector3, radius: number, color: FxRgba = unityColor('FrostPalette.Ice')): FxHandle {
    const h = this.play('FrostNova', center, _up, color, radius);
    if (h.alive) this.frost.spawn(center, radius);
    return h;
  }

  // ───────────── 冰霜（Fx.Frost.cs） ─────────────

  /** 碎冰：冰块 + 冰碴 + 粉雾 + 闪粒 + 星芒（size 0.3–4） */
  frostShatter(at: THREE.Vector3, size = 1, color: FxRgba = unityColor('FrostPalette.Ice')): FxHandle {
    return this.play('FrostShatter', at, _up, color, size);
  }

  /** 霜气：几团往上飘的冷雾 + 闪粒（size 0.3–3） */
  frostVapour(at: THREE.Vector3, size: number, color: FxRgba): FxHandle {
    return this.play('FrostVapour', at, _up, color, size);
  }

  /** 星芒（一次性的「叮」：六芒冰晶星芒 + 小光核 + 闪粒；size 0.2–3） */
  frostGlint(at: THREE.Vector3, size = 1, color: FxRgba = unityColor('FrostPalette.IceHot')): FxHandle {
    return this.play('FrostGlint', at, _up, color, size);
  }

  /**
   * 冰环（雪狌狌跳砸落地、冰棘豪彘蓄刺爆开）：两道贴地冲击环（雾白大环 + 冰白小环）、圈上翻起雪雾 / 雪花 / 冰碴、中心一记星芒（FrostRingBurst）。
   * 🔶 一圈冰刺（IceSpikes）和霜斑贴花随冰系场地一起做
   */
  iceRing(ground: THREE.Vector3, radius: number): FxHandle {
    if (!Number.isFinite(ground.x + ground.y + ground.z) || !(radius > 0)) return FxHandle.NONE;
    _p.copy(ground).setY(ground.y + 0.06);
    this.ring(_p, radius, unityColor('FrostPalette.Mist'), 0.4);
    this.ring(_p, radius * 0.55, unityColor('FrostPalette.IceHot'), 0.25, false);
    return this.play('FrostRingBurst', ground, _up, unityColor('FrostPalette.Ice'), radius);
  }

  // ───────────── 火狱（Fx.Inferno.cs） ─────────────

  /** 火药爆（火团、金色火星、红纸屑、黑烟、金环、焦痕）；爆心离地不到 2.5 m 时地上再蹿一圈火柱（radius × 0.35 散布、× 0.8 高）。radius 0.6–6 m */
  gunpowder(center: THREE.Vector3, radius: number, color: FxRgba = unityColor('InfernoPalette.Fire')): FxHandle {
    const h = this.play('InfernoGunpowder', center, _up, color, radius);
    const gy = this.host.groundY(center.x, center.y + 0.5, center.z, 3.5);
    if (Number.isFinite(gy) && center.y - gy < 2.5) this.flames.pillar(_p.set(center.x, gy, center.z), radius * 0.35, radius * 0.8);
    return h;
  }

  /** 熔铜 / 熔岩飞溅（熔滴、炭渣、火星、黑烟；size 0.3–3） */
  moltenSplash(at: THREE.Vector3, size = 1, color: FxRgba = unityColor('InfernoPalette.Molten')): FxHandle {
    return this.play('InfernoMoltenSplash', at, _up, color, size);
  }

  /** 碎岩甲 / 渣墙崩碎（玄武岩块、红炭渣、熔滴、灰；size 0.3–3） */
  basalt(at: THREE.Vector3, size = 1, color: FxRgba = unityColor('InfernoPalette.Basalt')): FxHandle {
    return this.play('InfernoBasalt', at, _up, color, size);
  }

  /** 断链的崩断一瞬（铁环崩飞、断口火花、烧红的铁渣） */
  chainBreak(at: THREE.Vector3, size = 1, color: FxRgba = unityColor('InfernoPalette.Iron')): FxHandle {
    return this.play('InfernoChainBreak', at, _up, color, size);
  }

  /** 火柱（一圈火舌从 ground 猛地蹿起再收回，约 0.7 s）+ 上冲的火星 + 一盏火光；颜色缺省白热 → 橙 → 暗红 */
  flamePillar(ground: THREE.Vector3, radius: number, height: number, hot = FLAME_HOT, mid = FLAME_MID, tip = FLAME_TIP): FxHandle {
    if (!Number.isFinite(ground.x + ground.y + ground.z) || !(height > 0)) return FxHandle.NONE;
    const h = this.flames.pillar(ground, radius, height, hot, mid, tip);
    const c = fromHex(mid);
    _p.copy(ground).setY(ground.y + height * 0.5);
    this.play('Ember', _p, _up, c, Math.min(3, Math.max(0.5, height * 0.6)));
    this.flash(_p, c, 5, Math.max(4, height * 2.5), 0.25);
    return h;
  }

  /** 地上一簇跳动的火苗（余火、残焰）：count 片撒在 radius 内，duration 秒，size ≈ 火苗高（米） */
  groundFlames(center: THREE.Vector3, radius: number, count: number, duration: number, size = 0.5, hot = FLAME_HOT, mid = FLAME_MID, tip = FLAME_TIP): FxHandle {
    return this.flames.ground(center, radius, count, duration, size, hot, mid, tip);
  }

  /** 喷火的一团（祸斗 / 傩巫 / 铁牛吐火：沿喷射方向冲出去、边飞边往上卷的火舌团，FlameBurst 风格）：size = 直径 */
  flameJet(from: THREE.Vector3, dir: THREE.Vector3, speed: number, size: number, color: FxRgba, life = 0.45): void {
    if (!Number.isFinite(from.x + from.y + from.z + dir.x + dir.y + dir.z)) return;
    if (this.runtime.budget.allow(1, false, this.host.frame()) <= 0) return;
    const e = this.runtime.emitter('FlameBurst');
    if (!e) return;
    const v = _lat.copy(dir);
    if (v.lengthSq() > 1e-6) v.normalize().multiplyScalar(speed);
    else v.set(0, 0, 0);
    v.y += 0.6;
    this.runtime.emitOne(e, from, v, Math.max(0.05, size), Math.max(0.05, life), color);
  }

  // ───────────── 射击（Fx.MuzzleFlash / ShellCasings） ─────────────

  /** 第一人称枪口火焰：同一帧的请求合成一次（挂点优先、显式颜色优先、强度取大） */
  muzzleFlash(r: MuzzleRequest): void {
    this.muzzle.request(r, this.host.frame());
  }

  private shockArcs(center: THREE.Vector3, radius: number, color: FxRgba): void {
    if (!(radius > 0)) return;
    const r = Math.min(8, Math.max(0.4, radius));
    const n = Math.min(5, Math.max(2, Math.round((2 + r * 0.5) * this.runtime.density)));
    const hot = { r: color.r + (1 - color.r) * 0.35, g: color.g + (1 - color.g) * 0.35, b: color.b + (1 - color.b) * 0.35, a: 1 };
    const a0 = Math.random() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const a = a0 + (i * Math.PI * 2) / n + (Math.random() - 0.5) * 0.8;
      const dir = new THREE.Vector3(Math.cos(a), -0.1 + Math.random() * 0.8, Math.sin(a)).normalize();
      const len = r * (1.1 + Math.random() * 0.35);
      this.lines.lightning(_p.copy(center).addScaledVector(dir, r * 0.15), new THREE.Vector3().copy(center).addScaledVector(dir, len), hot);
    }
  }

  /** 反应（Fx.Reaction）：0 焚雷 / 1 熔毁 / 2 脉封（归墟另有 abyss） */
  reaction(index: number, center: THREE.Vector3, scale = 1): FxHandle {
    const id = index === 1 ? 'RxMeltdown' : index === 0 ? 'RxThunderfire' : index === 2 ? 'RxVeinseal' : null;
    if (!id) return FxHandle.NONE;
    return this.play(id, center, _up, unityColors('CombatTuning.ReactionColors')[index], scale);
  }

  collapse(center: THREE.Vector3, color: FxRgba, scale = 1): FxHandle {
    return this.play('RxCollapse', center, _up, color, scale);
  }

  shieldShatter(center: THREE.Vector3, radius: number): FxHandle {
    return this.play('ShieldShatter', center, _up, unityColor('Fx.ShieldColor'), radius);
  }

  armorBreak(center: THREE.Vector3, radius: number): FxHandle {
    return this.play('ArmorChip', center, _up, unityColor('Fx.ArmorColor'), radius);
  }

  /** 击杀迸散（Fx.Death）；元素击杀再叠一层元素色（DeathElementPreset） */
  death(center: THREE.Vector3, color: FxRgba, size: number, element: 'None' | 'Fire' | 'Shock' | 'Corrode' = 'None'): FxHandle {
    const h = this.play('Death', center, _up, color, size);
    if (element !== 'None') this.play(`Death${element}`, center, _up, unityColor(`Fx.ElementColor(${element})`), size);
    return h;
  }

  /** 熔池（反应熔毁的地面）：贴花；没有贴花时退回持续区域预警 */
  meltdownPool(center: THREE.Vector3, radius: number, duration: number): FxHandle {
    const h = this.decals.pool(center, radius, duration);
    return h.alive ? h : this.telegraph.zone(center, radius, duration, { r: 1, g: 0.48, b: 0.1, a: 0.55 });
  }

  /** 归墟蓄势：原色圆形预警 + 涡旋贴花 */
  abyssWindup(ground: THREE.Vector3, radius: number, seconds: number): FxHandle {
    this.telegraph.circle(ground, radius, seconds, unityColor('Fx.AbyssColor'), 'Own');
    return this.decals.vortex(_p.copy(ground).setY(ground.y + 0.02), radius, seconds + 0.1);
  }

  abyss(center: THREE.Vector3, radius: number): FxHandle {
    return this.play('Abyss', center, _up, unityColor('Fx.AbyssColor'), radius);
  }

  /** Fx.Burst */
  burst(pos: THREE.Vector3, color: FxRgba, count = 12, speed = 4, life = 0.5, size = 0.12, gravity = 0): FxHandle {
    return this.runtime.burst(pos, color, count, speed, life, size, gravity);
  }

  /** Fx.Ring：缓出扩散的冲击环（预警系统）+ 中小型环（2–8 m）的竖直光墙 */
  ring(center: THREE.Vector3, radius: number, color: FxRgba, duration = 0.5, band = true): FxHandle {
    if (!Number.isFinite(center.x + center.y + center.z) || !(radius > 0) || !Number.isFinite(radius)) return FxHandle.NONE;
    radius = Math.min(60, radius);
    duration = Math.min(5, Number.isFinite(duration) && duration > 0 ? duration : 0.5);
    const ring = this.telegraph.ring(center, radius, duration, color);
    const extra = band && radius >= BAND_MIN_RADIUS && radius <= BAND_MAX_RADIUS
      ? this.runtime.wall(center, radius, Math.min(0.42, Math.max(0.15, radius * 0.055)), color, duration, true)
      : FxHandle.NONE;
    return this.runtime.holdJob(duration, ring, extra);
  }

  // ───────────── 线状特效（Fx.Tracer / Beam / Lightning） ─────────────

  /** 弹道曳光（width = 弹头宽度，米）；kind 缺省按颜色认元素（网页的弹道色就是元素色） */
  tracer(from: THREE.Vector3, to: THREE.Vector3, color: FxRgba, width = 0.05, kind: TracerKind = tracerKindOfColor(color)): FxHandle {
    return this.lines.tracer(from, to, color, width, kind);
  }

  /** 持续光束：每帧调用合并成同一条；句柄 Retarget / Cancel（0.1 s 淡出） */
  beam(from: THREE.Vector3, to: THREE.Vector3, color: FxRgba, width = 0.18, duration = 0.1): FxHandle {
    return this.lines.beam(from, to, color, Math.min(2, width > 0 ? width : 0.18), Math.min(10, duration > 0 ? duration : 0.1));
  }

  /** 锯齿闪电（0.07 = 标准粗细）；light = false 不点落点灯（网页分层的表面小电弧） */
  lightning(from: THREE.Vector3, to: THREE.Vector3, color: FxRgba, width = 0.07, light = true): FxHandle {
    return this.lines.lightning(from, to, color, width, light);
  }

  /** 贴着一串点（骨骼）跳的细电弧（Lightning.Chain） */
  lightningChain(points: readonly THREE.Vector3[], count: number, color: FxRgba, width = 0.04): FxHandle {
    return this.lines.lightningChain(points, count, color, width);
  }

  /** Fx.Flash：闪一盏灯 */
  flash(position: THREE.Vector3, color: FxRgba, intensity = 6, range = 6, life = 0.12, follow: THREE.Object3D | null = null): FxHandle {
    return this.lights.flash(position, color, intensity, range, life, follow);
  }

  /** 爆炸主题（测试 / 调用方判断用） */
  themeOf(color: FxRgba): BlastTheme {
    return blastThemeOf(color);
  }

  // ───────────── 推进 / 清场 ─────────────

  update(dt: number): void {
    const frame = this.host.frame();
    this.runtime.update(dt);
    this.lights.update(dt);
    this.telegraph.update(dt);
    this.decals.update(dt);
    this.lines.update(dt);
    this.muzzle.update(dt, frame);
    this.shells.update(dt);
    this.flames.update(dt, this.runtime.now);
    this.frost.update(dt);
    this.chargeRim.update(dt, frame);
  }

  /** 换关：画质档可能变了（风格上限、灯的盏数、贴花上限） */
  onStageLoaded(): void {
    this.runtime.applyQuality();
    this.lights.setCapacity(this.host.quality().fxLights);
    this.decals.trim();
  }

  clear(): void {
    this.runtime.clear();
    this.lights.clear();
    this.telegraph.clear();
    this.decals.clear();
    this.lines.clear();
    this.muzzle.clear();
    this.shells.clear();
    this.flames.clear();
    this.frost.clear();
    this.chargeRim.clear();
  }

  warmUp(): void {
    this.runtime.warmUp();
  }

  /** 当前关卡的危险色（第三章品红，其余正红） */
  dangerColor(): FxRgba {
    return TelegraphPalette.danger(this.host.levelId());
  }
}

/** 取特效内核（ctx.fx 是测试桩 / 别的实现时为 null） */
export function fxEngine(ctx: GameContext | null | undefined): FxEngine | null {
  const e = (ctx?.fx as unknown as { engine?: FxEngine } | undefined)?.engine;
  return e instanceof FxEngine ? e : null;
}

/** 0xRRGGBB → FxRgba（调用方颜色多半是 hex） */
export const hexColor = (hex: number, a = 1): FxRgba => fromHex(hex, a);
