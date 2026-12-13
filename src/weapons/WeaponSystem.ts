/**
 * 武器系统：两个武器槽、开火状态机（半自动 / 全自动 / 点射 / 光束 / 预热机炮 / 蓄力）、换弹（整匣 / 逐发）、
 * 开镜、散布、后坐、切枪、元素轮转，以及随机生成、描述、强化、掉落模型与第一人称模型。
 *
 * 其他模块只通过 IWeaponSystem 接口访问。开镜是唯一写 ctx.cameraFx.fovKick 的地方。
 *
 * M8（照 Unity WeaponController / WeaponStateMachine / FireModes，常数在 weapons/FireControl.ts）：扳机闩（按住只算一次）、
 * 冲刺禁射（点射暂停、机炮转速保持、蓄力不受影响）、换弹 / 切枪 / 冲刺时不开镜且开镜线性 7/s、跑动 / 滞空散布手调、进镜零散布、
 * 镜头后坐 × 0.3、开枪的镜头反馈走 CameraRig.fireKick、光束走共用冷却、喷火器改火焰锥（weapons/FlameCone.ts）、满蓄虹光（weapons/RailgunBeam.ts）。
 *
 * 碎刃（docs/demon-blade-v2.md）不走开火状态机：当前武器是碎刃时整帧交给 DemonBlade 控制器
 * （左键斩、右键千刃出窍、R 碎刃屏障、V 杀气爆发 / 人刀合一），右键不开镜、R 不换弹。切走 / 死亡 / 换关时收刀。
 *
 * 网页原创枪（连珠雷铳 / 回雪环刃）的机制在 weapons/arsenal/：不新增开火模式，开火节奏照 semi / auto 走，
 * 只在 shoot() 的分派链里把「这一发怎么打出去」交给 Arsenal（照火焰锥的做法），另有每帧推进、第一人称状态几个钩子
 * （清单见 arsenal/Arsenal.ts 文件头）。本文件新 import 的模块必须能在 node 里无 DOM 顶层加载，测试还会按模块名给它们打桩。
 */
import { PalaceSkills } from './PalaceSkills';
import * as THREE from 'three';
import type {
  BladeHudState, Element, GameContext, IWeaponSystem, Rarity, WeaponDescription, WeaponInstance, WeaponSkillState,
} from '../core/types';
import { clamp, clamp01, damp, lerp } from '../core/math';
import { rollAffixes } from './Affixes';
import { AffixEffects, type WeaponRuntime } from './AffixEffects';
import { describeWeapon } from './Describe';
import { Ballistics, makeBeamHit, NO_SHOT, shotColor, type ShotMods } from './Firing';
import {
  aimAllowed, aimStep, bloomDelay, canShoot, chargeMult, chargeStrength, fireInterval, spreadAngle, switchPose, TriggerState, WEAPON_FEEL, WEAPON_TIMING,
} from './FireControl';
import { FlameCone, flameConeHandles } from './FlameCone';
import { RailgunBeams } from './RailgunBeam';
import { createViewmodelState, Viewmodel } from './Viewmodel';
import { getWeaponDef, hasWeaponDef, MAX_LEVEL, WEAPON_DEFS, WEAPON_IDS, type FireMode, type ProjectileParams, type WeaponDef } from './WeaponDefs';
import { DemonBlade } from './demonBlade/DemonBlade';
import { buildWorldModel } from './WeaponModels';
import { resolveWeapon, type ResolvedWeapon } from './WeaponStats';
import { Arsenal } from './arsenal/Arsenal';

/** 切枪总时长（收枪 + 掏枪），期间不能开火 */
const SWITCH_TIME = WEAPON_TIMING.SwitchTime;
/** 开局过场里最多等手上的枪模多少秒（preloadModels）：正常几百毫秒就到，这是网络卡住时的兜底 */
const MODEL_WAIT_MAX = 6;
/** 打空后自动换弹的延迟 */
const AUTO_RELOAD_DELAY = WEAPON_TIMING.AutoReloadDelay;
/**
 * 逐发装填结束（装满或被开火打断）后的上膛时间，期间不能开火。
 * 没有它的话「装一发打一发」几乎不花额外时间（装一发 ≈ 射击间隔），霰弹枪等于无限弹匣，持续秒伤从约 85 涨到 140。
 */
const SHELL_RACK_TIME = WEAPON_TIMING.ShellRack;
const SLOW_SOURCE = 'weapon:moveSlow';
const HELD_SOURCE = 'weapon:held';
const RANDOM_ELEMENTS: readonly Element[] = ['fire', 'shock', 'corrode'];
/** 精良及以上获得随机元素的概率 */
const RANDOM_ELEMENT_CHANCE = 0.35;
const RARITIES: readonly Rarity[] = [0, 1, 2, 3, 4];
/** 各章稀有度权重：第一章以普通/精良为主，第三章常见史诗 */
const CHAPTER_RARITY: readonly (readonly number[])[] = [
  [58, 32, 8, 2, 0.4],
  [28, 36, 24, 9, 3],
  [10, 26, 32, 22, 10],
];

/** 持碎刃时 currentSpread 的目标值（准星张开，提示近战） */
const MELEE_HUD_SPREAD = WEAPON_FEEL.MeleeHudSpread;

let nextUid = 1;

/** 把外部传入的稀有度规整到 0..4 的整数（容错：越界 / NaN） */
function toRarity(r: number): Rarity {
  return (Number.isFinite(r) ? clamp(Math.round(r), 0, 4) : 0) as Rarity;
}

export class WeaponSystem implements IWeaponSystem {
  slots: (WeaponInstance | null)[] = [null, null];
  activeSlot = 0;

  private readonly vm: Viewmodel;
  private readonly ballistics: Ballistics;
  private readonly effects: AffixEffects;
  private readonly runtimes = new WeakMap<WeaponInstance, WeaponRuntime>();
  /** describe() 结果缓存：交互提示每帧都会拉取，避免每帧重建字符串与数组 */
  private readonly descCache = new WeakMap<WeaponInstance, { R: ResolvedWeapon; version: number; level: number; rarity: number; affixes: number; element: Element; desc: WeaponDescription }>();
  private readonly beamHit = makeBeamHit();
  private readonly vmState = createViewmodelState();
  /** 蓄力射击的修饰（复用，避免每发分配） */
  private readonly chargeShot: ShotMods = { mult: 1, pierceBonus: 0, full: false, strength: 1 };
  private readonly rand = (): number => this.ctx.rng.next();

  // 换弹
  private reloading = false;
  private reloadElapsed = 0;
  private reloadTotal = 1;
  private shellMode = false;
  private shellTimer = 0;
  private shellsInserted = 0;
  private shellsNeeded = 1;
  /** 这次换弹是弹匣打空之后起的（回雪环刃：这种换弹途中接回环刃就中断，见 refund；弹匣里还有弹时手动按的不打断） */
  private reloadFromEmpty = false;
  /** 这次整匣换弹的弹匣已经入位（第一人称动画事件加过弹，或到时加上；Unity WeaponStateMachine.loadCommitted） */
  private loadCommitted = false;
  /**
   * 这一匣是第一人称动画事件（commitLoad）加的：弹匣入位时已经咔哒过，收尾只给一声轻的。
   * 到时才加的（原作枪模 smg / revolver / railgun、没有左手的枪）收尾照旧放 reload_end——Unity 原作枪由 GunfireOriginalAnimation 播原作换弹音，
   * 网页不迁那一层（GunfireOriginal* 不迁），不分开记的话这三把换完弹只剩一声很轻的 weapon_switch
   */
  private loadedByEvent = false;
  // 开火
  private cooldown = 0;
  /** 扳机：开火缓冲 + 「按住只算一次」的闩（Unity TriggerState） */
  private readonly trigger = new TriggerState();
  private burstLeft = 0;
  private burstTimer = 0;
  private volleyLeft = 0;
  private volleyTimer = 0;
  private volleyCrit = false;
  private volleyMult = 1;
  private spin = 0;
  private spinning = false;
  private minigunFiring = false;
  private slowApplied = false;
  private beamOn = false;
  private beamSfx = 0;
  // 蓄力（贯虹灵炮）
  private charge = 0;
  private charging = false;
  private chargeFull = false;
  private autoReload = 0;
  private dryTimer = 0;
  /** 所有武器弹药全空的持续时间（应急补给用） */
  private starvedTime = 0;
  private lastShotTime = -99;
  private consecutive = 0;
  // 切枪
  private switchTimer = 0;
  private holster: WeaponInstance | null = null;
  // 瞄准 / 散布
  private aimT = 0;
  private bloom = 0;
  private spreadNow = 0.02;
  private hudSpread = 0.02;
  // 齐射
  /** 本轮实际弹体数 */
  private volleyCount = 0;
  /** 碎刃 v2 控制器（刃群 / 特效常驻，冷却与杀意不论当前武器逐帧推进） */
  private readonly palaceSkills = new PalaceSkills();
  private readonly blade: DemonBlade;
  /** 喷火器的火焰锥（Unity FlameCone） */
  private readonly flame: FlameCone;
  /** 满蓄一击的虹光（Unity RailgunBeam） */
  private readonly rail: RailgunBeams;
  /** 网页原创枪的机制（连跳 / 回旋；weapons/arsenal/） */
  private readonly arsenal: Arsenal;

  constructor(readonly ctx: GameContext) {
    this.vm = new Viewmodel(ctx);
    this.vm.onCommitLoad = () => this.commitLoad();
    this.ballistics = new Ballistics(ctx, this.vm, this.rand);
    this.flame = new FlameCone(ctx, out => this.vm.getMuzzleWorld(out), this.rand);
    this.rail = new RailgunBeams(() => ctx.scene ?? null);
    this.ballistics.fullChargeFx = (from, to, width) => this.rail.spawn(from, to, width);
    this.arsenal = new Arsenal(ctx, {
      muzzle: (out) => this.vm.getMuzzleWorld(out),
      rand: this.rand,
      hitscan: (shot, mods, onHit) => {
        // 命中回调只在这一发里有效（结算里万一抛错也要复位）
        const b = this.ballistics;
        b.onEnemyHit = onHit ?? null;
        try {
          b.hitscan(shot.inst, shot.R, shot.spread, this.pelletCone(shot.R.def, shot.R), shot.forceCrit, shot.mult, mods ?? NO_SHOT);
        } finally {
          b.onEnemyHit = null;
        }
      },
      projectile: (shot, extra) => this.ballistics.projectile(shot.inst, shot.R, shot.spread, shot.forceCrit, shot.mult, 0, 0, false, extra ?? null),
      resolve: (inst) => this.resolve(inst),
      held: (uid) => this.findByUid(uid),
      active: () => this.active,
      refund: (inst, rounds) => this.refund(inst, rounds),
      kick: (back, rot) => this.vm.kick(back, rot),
    });
    this.effects = new AffixEffects(ctx, {
      find: (uid) => this.findByUid(uid),
      resolve: (inst) => this.resolve(inst),
      runtime: (inst) => this.runtime(inst),
      refill: (inst, n) => this.refill(inst, n),
    });
    this.blade = new DemonBlade(ctx, {
      resolve: (inst) => this.resolve(inst),
      countShot: (inst) => ++this.runtime(inst).shots,
      view: () => this.vm.bladeView(),
    });
  }

  // ───────────── IWeaponSystem：只读状态 ─────────────

  get active(): WeaponInstance | null {
    return this.slots[this.activeSlot] ?? null;
  }

  get isReloading(): boolean {
    return this.reloading;
  }

  get reloadProgress(): number {
    if (!this.reloading) return 0;
    if (this.shellMode) {
      const inst = this.active;
      if (!inst) return 0;
      const R = this.resolve(inst);
      const step = this.shellsInserted === 0 ? R.reloadStart + R.shellTime : R.shellTime;
      const partial = 1 - clamp01(this.shellTimer / Math.max(0.01, step));
      return clamp01((this.shellsInserted + partial) / Math.max(1, this.shellsNeeded));
    }
    return clamp01(this.reloadElapsed / this.reloadTotal);
  }

  get currentSpread(): number {
    return this.hudSpread;
  }

  /** 蓄力进度 0..1（未在蓄力时为 0，准星蓄力环读取） */
  get chargeProgress(): number {
    return this.charging ? this.charge : 0;
  }

  /** 当前武器的武器技能状态（复用对象；当前武器没有武器技能时为 null） */
  get weaponSkill(): WeaponSkillState | null {
    const inst = this.active;
    if (!inst) return null;
    return getWeaponDef(inst.defId).blade ? this.blade.skillState() : this.palaceSkills.state(this.ctx, inst.defId);
  }

  /** 当前武器是碎刃时的 HUD 状态 */
  get bladeHud(): BladeHudState | null {
    const inst = this.active;
    return inst && getWeaponDef(inst.defId).blade ? this.blade.hud : null;
  }

  magCapacity(inst: WeaponInstance): number {
    return this.resolve(inst).magCap;
  }

  reserveCapacity(inst: WeaponInstance): number {
    return this.resolve(inst).reserveCap;
  }

  allDefIds(): string[] {
    return [...WEAPON_IDS];
  }

  // ───────────── 生命周期 ─────────────

  init(): void {
    this.vm.init();
    this.blade.init();
    // 武器伤害修饰器（猎首 / 乘隙 / 化合 / 轮回 / 鼎沸）在这里注册一次：Combat.clear()（换关）不会移除修饰器（types.ts 已写明）
    this.effects.init();
    const ev = this.ctx.events;
    ev.on('player:died', () => {
      this.stopActions();
      this.blade.stow();
      this.aimT = 0;
      this.ctx.cameraFx.fovKick = 0;
    });
    // 暂停 / 弹窗 / 过场期间不跑 update：离开 playing 时作废进行中的蓄力，
    // 否则恢复后（按键已被 releaseAll 松开）第一帧会把存下的蓄力当作「松手」自动发射
    ev.on('game:stateChanged', ({ to }) => {
      if (to !== 'playing') {
        this.resetCharge();
        this.arsenal.pause();
      }
    });
  }

  /**
   * 换关 / 开局 / 回菜单（Game.clearStage 调用）：停止一切进行中的动作，清掉开镜、机炮减速与待执行的触发效果。
   * 进行中的换弹直接完成（换关有淡入淡出，玩家不必在新关卡开头重按 R），不发事件。
   */
  clear(): void {
    if (this.reloading) {
      const inst = this.active;
      if (inst) {
        const cap = this.magCapacity(inst);
        const need = Math.max(0, cap - inst.mag);
        const take = Math.min(need, Math.max(0, inst.reserve));
        inst.mag += take;
        inst.reserve -= take;
        // 元素轮转：与 finishReload 一致，换弹完成从第一种元素重新开始
        this.runtime(inst).cycleIndex = 0;
      }
      this.reloading = false;
      this.shellMode = false;
    }
    this.stopActions();
    // 换关：碎刃碎片瞬间归刀、人刀合一结束；武器技能冷却保留
    this.blade.stow();
    this.aimT = 0;
    this.bloom = 0;
    this.cooldown = 0;
    this.starvedTime = 0;
    this.dryTimer = 0;
    this.ctx.cameraFx.fovKick = 0;
    this.effects.clear();
    this.rail.clear();
    this.arsenal.clear();
    this.trigger.reset();
    this.vm.clearTransient();
  }

  resetForRun(startingWeaponId: string): void {
    this.clear();
    this.blade.resetForRun();
    this.palaceSkills.reset();
    this.vm.resetModels();
    const inst = this.roll({ defId: hasWeaponDef(startingWeaponId) ? startingWeaponId : 'smg', rarity: 0 });
    this.slots = [inst, null];
    this.activeSlot = 0;
    this.holster = null;
    this.switchTimer = SWITCH_TIME;
    this.lastShotTime = -99;
    this.applyHeldMods();
    this.vm.setWeapon(inst);
    this.ctx.events.emit('weapon:switched', { weapon: inst, slot: 0 });
  }

  /**
   * 武器槽里这几把的枪模都读到了再兑现（Game 在开局 / 续玩的过场黑屏时等）：进场第一眼就是对的枪。
   * 新画风的独立枪模读完前第一人称用的是程序化旧枪模，不等的话开局会先压着枪、读完才抬起来
   */
  preloadModels(): Promise<void> {
    // 可选调用：测试里的第一人称桩没有这个方法
    const ready = this.vm.modelsReady?.(this.slots);
    if (!ready) return Promise.resolve();
    // 最多等 MODEL_WAIT_MAX 秒：网络卡住时不让开局一直黑屏，先进场——没到的枪第一人称会压在画面下面，到了再抬起来
    return Promise.race([ready, new Promise<void>((resolve) => { setTimeout(resolve, MODEL_WAIT_MAX * 1000); })]);
  }

  give(inst: WeaponInstance): WeaponInstance | null {
    this.ctx.events.emit('weapon:acquired', { weapon: inst });
    const empty = this.slots.indexOf(null);
    if (empty >= 0) {
      this.slots[empty] = inst;
      this.switchTo(empty, true);
      return null;
    }
    this.finishVolley();
    this.stopActions();
    const old = this.slots[this.activeSlot];
    if (old) this.runtime(old).readyAt = this.ctx.time.now + Math.max(0, this.cooldown);
    this.slots[this.activeSlot] = inst;
    this.holster = null;
    this.switchTimer = SWITCH_TIME;
    this.aimT = 0;
    this.bloom = 0;
    this.cooldown = Math.max(0, this.runtime(inst).readyAt - this.ctx.time.now);
    this.applyHeldMods();
    this.vm.setWeapon(inst);
    this.vm.prune(this.slots);
    this.ctx.events.emit('weapon:switched', { weapon: inst, slot: this.activeSlot });
    return old;
  }

  addAmmoFraction(frac: number): void {
    if (!(frac > 0)) return;
    for (const w of this.slots) {
      if (!w) continue;
      const cap = this.reserveCapacity(w);
      if (w.reserve >= cap) continue;
      w.reserve = Math.min(cap, w.reserve + Math.max(1, Math.ceil(cap * frac)));
    }
  }

  /**
   * 掷一把武器。progress / bonus 给掉落和商店用（2026-12-12 用户：「枪械数值和词条随着游戏进程越来越丰富」）：
   *  - progress：本局进度（按章折算的小数，progression/loot/rewardRules.runProgress）——品质表在两章之间按它插值，关越往后好枪越多；
   *  - bonus：进度给的料（rewardRules.weaponProgressBonus）——多抽几条词条、词条数值放大、出厂就带强化等级。
   * 开局武器、指定品质的不给（照旧）
   */
  roll(opts?: {
    chapter?: number; rarity?: Rarity; minRarity?: Rarity; defId?: string;
    progress?: number; bonus?: { extraAffixes?: number; affixScale?: number; level?: number };
  }): WeaponInstance {
    const rng = this.ctx.rng;
    // 不指定 defId 时按 dropWeight 加权（新机制武器略低，减少旧内容被稀释）
    const defId = opts?.defId && hasWeaponDef(opts.defId) ? opts.defId : rng.weighted(WEAPON_DEFS, (d) => d.dropWeight).id;
    const def = getWeaponDef(defId);
    const minR = toRarity(opts?.minRarity ?? 0);
    const chapter = opts?.chapter ?? this.ctx.run.chapter;
    const where = opts?.progress !== undefined && Number.isFinite(opts.progress) ? opts.progress : Number.isFinite(chapter) ? Math.floor(chapter) : 0;
    let rarity: Rarity = opts?.rarity !== undefined ? toRarity(opts.rarity) : this.rollRarity(where, minR);
    if (rarity < minR) rarity = minR;
    let element: Element = def.element;
    if (element === 'none' && rarity >= 1 && rng.chance(RANDOM_ELEMENT_CHANCE)) element = rng.pick(RANDOM_ELEMENTS);
    const inst: WeaponInstance = {
      uid: nextUid++, defId: def.id, rarity, element, level: clamp(Math.floor(opts?.bonus?.level ?? 0), 0, MAX_LEVEL - 1), mag: 0, reserve: 0,
      affixes: rollAffixes(def, rarity, element, rng, opts?.bonus),
    };
    const R = this.resolve(inst);
    inst.mag = R.magCap;
    inst.reserve = R.reserveCap;
    return inst;
  }

  /** 返回的对象会被缓存复用（武器或玩家属性变化时重建），调用方只读不改 */
  describe(inst: WeaponInstance): WeaponDescription {
    const R = this.resolve(inst);
    const palaceArt = this.palaceSkills.describe(this.ctx, inst.defId);
    const c = this.descCache.get(inst);
    if (c && (!palaceArt || c.desc.skill === palaceArt) && c.R === R && c.version === R.kVersion && c.level === inst.level && c.rarity === inst.rarity
      && c.affixes === inst.affixes.length && c.element === inst.element) {
      return c.desc;
    }
    const desc = describeWeapon(inst, R);
    if (palaceArt) desc.skill = palaceArt;
    this.descCache.set(inst, { R, version: R.kVersion, level: inst.level, rarity: inst.rarity, affixes: inst.affixes.length, element: inst.element, desc });
    return desc;
  }

  createWorldModel(inst: WeaponInstance): THREE.Object3D {
    return buildWorldModel(inst.defId, inst.rarity, inst.element);
  }

  upgradeCost(inst: WeaponInstance): number | null {
    if (inst.level >= MAX_LEVEL) return null;
    return Math.round(50 * (inst.level + 1) * (1 + 0.3 * Math.max(0, this.ctx.run.chapter)));
  }

  upgrade(inst: WeaponInstance): void {
    if (inst.level < MAX_LEVEL) inst.level++;
  }

  setViewmodelVisible(v: boolean): void {
    this.vm.setVisible(v);
  }

  // ───────────── 每帧 ─────────────

  update(dt: number): void {
    const ctx = this.ctx;
    const player = ctx.player;
    this.effects.flush();

    const inputOk = ctx.input.enabled && player.alive;
    if (inputOk) this.handleSwitchInput();
    if (this.switchTimer > 0) this.switchTimer = Math.max(0, this.switchTimer - dt);
    if (this.dryTimer > 0) this.dryTimer -= dt;
    this.cooldown -= dt;
    // 碎刃：冷却 / 杀意 / 人刀合一计时（不论当前武器）
    this.blade.tick(dt);
    this.palaceSkills.tick(dt);

    const inst = this.active;
    if (!inst) {
      this.idle(dt);
      return;
    }
    const R = this.resolve(inst);
    const def = R.def;
    const infinite = (ctx.run.flags.infiniteAmmo ?? 0) > 0;
    const fireDown = inputOk && ctx.input.down('fire');
    const firePressed = inputOk && ctx.input.pressed('fire');
    this.trigger.update(firePressed, fireDown, dt);
    // 冲刺中（Unity motor.Dashing）：不开火、不开镜
    const dashing = player.isDashing === true;

    // 狂热层数衰减与实际射速；「疾化」：引发反应后数秒内射速提升（蓄力速度、斩击攻速随之加快）
    const rt = this.runtime(inst);
    if (rt.frenzy > 0 && ctx.time.now - rt.frenzyTime > 2) rt.frenzy = 0;
    const frenzyMult = R.legendary === 'lg_frenzy' ? 1 + rt.frenzy * R.legendaryValue : 1;
    const haste = R.rxnHaste > 0 && ctx.time.now < rt.rxnHasteUntil ? 1 + R.rxnHaste : 1;
    const rate = R.fireRate * frenzyMult * haste;
    const rateMult = R.fireRateMult * frenzyMult * haste;

    if (def.blade) {
      // 碎刃（被接管）：右键 = 千刃出窍、R = 碎刃屏障，不开镜、不换弹；开镜程度照样每秒 7 退回 0
      this.aimT = aimStep(this.aimT, false, dt);
      ctx.cameraFx.fovKick = def.aimFov * this.aimT;
      if (this.reloading) this.cancelReload(false);
      this.blade.update(dt, inst, R, {
        fireDown, firePressed,
        aimDown: inputOk && ctx.input.down('aim'), shieldDown: inputOk && ctx.input.down('reload'),
        skillPressed: inputOk && ctx.input.pressed('weaponSkill'),
        ready: this.switchTimer <= 0 && player.alive, speed: rateMult,
      });
      this.minigunFiring = false;
      this.updateSlow(false);
      this.hudSpread = damp(this.hudSpread, MELEE_HUD_SPREAD, 18, dt);
      this.updateViewmodel(dt, inst, rate, infinite);
      this.rail.update(dt, ctx.camera.position);
      this.arsenal.update(dt);
      return;
    }
    if (this.blade.active) this.blade.stow();
    if (inputOk && !dashing && !this.reloading && this.switchTimer <= 0 && ctx.input.pressed('weaponSkill')) {
      this.palaceSkills.cast(ctx, inst, R.damage);
    }
    // 开镜（Unity WeaponController）：换弹 / 切枪 / 冲刺时不开镜；开镜程度线性每秒 7，视角层 = 武器 aimFov × 开镜程度
    // （原来只有狙击换弹时退镜、按每把枪的 aimSpeed 指数逼近；镜头的 FOV 平滑在 CameraRig）
    const wantAim = aimAllowed({ aimInput: inputOk && ctx.input.down('aim'), takeover: false, reloading: this.reloading, switchTimer: this.switchTimer, dashing });
    this.aimT = aimStep(this.aimT, wantAim, dt);
    ctx.cameraFx.fovKick = def.aimFov * this.aimT;
    const mode: FireMode = def.mode;

    // 换弹。无限弹药期间（猎隼 Q 等）弹匣不消耗：进行中的换弹直接中断（不上膛），忽略 R 键与自动换弹，保证马上能开火
    if (infinite) {
      if (this.reloading) this.cancelReload(false);
    } else if (inputOk && ctx.input.pressed('reload')) {
      this.startReload(inst, R);
    }
    if (this.reloading) {
      if (this.shellMode && this.trigger.buffered && inst.mag > 0) {
        this.cancelReload();
        // 上膛后再打出这一枪：输入缓冲至少保留到上膛结束
        this.trigger.buffer = Math.max(this.trigger.buffer, this.cooldown + WEAPON_TIMING.RackBufferPad);
      } else {
        this.updateReload(dt, inst, R);
      }
    }

    // 开火
    // ready = 不在切枪、不在换弹、活着；blocked = 冲刺中（Unity FireInput）：冲刺时不开火，蓄力 / 预热不受影响
    const ready = this.switchTimer <= 0 && !this.reloading && player.alive;
    const blocked = dashing;
    const shootOk = canShoot(ready, blocked);
    const hasAmmo = infinite || inst.mag > 0;
    // 「扣了一下」：开火缓冲里，或按住但这次按压还没打出过（冷却中按住不放，冷却一好就打出这一发）
    const pulled = this.trigger.pulled(fireDown);
    this.minigunFiring = false;
    switch (mode) {
      case 'semi':
        if (pulled && shootOk && hasAmmo && this.cooldown <= 0 && this.volleyLeft === 0) {
          this.trigger.consume();
          this.shoot(inst, R, infinite);
          this.cooldown = fireInterval(rate);
        }
        break;
      case 'auto':
        this.autoFire(fireDown && shootOk, inst, R, infinite, rate);
        break;
      case 'burst':
        this.updateBurst(dt, ready, blocked, pulled, hasAmmo, inst, R, infinite, rate, rateMult);
        break;
      case 'spinup':
        this.updateMinigun(dt, fireDown && ready, blocked, hasAmmo, inst, R, infinite, rate, rateMult);
        break;
      case 'beam':
        this.updateBeam(dt, fireDown && shootOk && hasAmmo, inst, R, infinite, rate);
        break;
      case 'charge':
        this.updateCharge(dt, fireDown, inputOk, ready && hasAmmo && this.cooldown <= 0, inst, R, infinite, rate, rateMult);
        break;
    }
    if (this.volleyLeft > 0) this.updateVolley(dt, inst, R);
    if (this.cooldown < 0) this.cooldown = 0;
    this.updateSlow(this.minigunFiring);
    // 原创枪的机制每帧推进（电弧连跳、飞着的环刃的记账…）
    this.arsenal.update(dt);

    this.handleEmpty(dt, inst, R, infinite, fireDown, inputOk, mode);
    this.checkStarvation(dt, infinite);
    this.updateSpread(dt, def, R);
    this.updateViewmodel(dt, inst, rate, infinite);
    this.rail.update(dt, ctx.camera.position);
  }

  private idle(dt: number): void {
    const ctx = this.ctx;
    if (this.blade.active) this.blade.stow();
    this.aimT = aimStep(this.aimT, false, dt);
    ctx.cameraFx.fovKick = 0;
    this.rail.update(dt, ctx.camera.position);
    this.arsenal.update(dt);
    this.updateSlow(false);
    this.vm.setWeapon(null);
    this.hudSpread = damp(this.hudSpread, 0.02, 10, dt);
    this.vm.update(dt, this.vmState);
  }

  private handleSwitchInput(): void {
    const input = this.ctx.input;
    if (input.pressed('weapon1')) this.switchTo(0);
    else if (input.pressed('weapon2')) this.switchTo(1);
    else if (input.pressed('swapWeapon')) this.switchTo(1 - this.activeSlot);
    else if (input.wheel !== 0 && this.switchTimer < SWITCH_TIME * 0.5) this.switchTo(1 - this.activeSlot);
  }

  /** 切到指定槽。force = 即使是当前槽也重新掏枪（拾取到当前空槽时） */
  private switchTo(slot: number, force = false): void {
    const target = this.slots[slot];
    if (!target) return;
    if (slot === this.activeSlot && !force) return;
    const prev = this.slots[this.activeSlot];
    this.finishVolley();
    this.stopActions();
    // 射击冷却按武器记录：切走时保存，切回时恢复
    const now = this.ctx.time.now;
    if (prev && prev !== target) this.runtime(prev).readyAt = now + Math.max(0, this.cooldown);
    this.cooldown = Math.max(0, this.runtime(target).readyAt - now);
    this.bloom = 0;
    this.holster = prev && prev !== target ? prev : null;
    this.activeSlot = slot;
    this.switchTimer = SWITCH_TIME;
    this.applyHeldMods();
    this.ctx.audio.play('weapon_switch', { volume: 0.7 });
    this.ctx.events.emit('weapon:switched', { weapon: target, slot });
  }

  /** 中断换弹、点射、光束、机炮、连射计数；碎刃收刀（保留弹药） */
  private stopActions(): void {
    if (this.blade.active) this.blade.stow();
    if (this.reloading) this.cancelReload();
    this.burstLeft = 0;
    this.volleyLeft = 0;
    this.endBeam();
    this.spin = 0;
    this.spinning = false;
    this.minigunFiring = false;
    this.resetCharge();
    this.arsenal.stop();
    this.updateSlow(false);
    this.trigger.buffer = 0;
    this.autoReload = 0;
    this.consecutive = 0;
  }

  // ───────────── 开火模式 ─────────────

  /** 全自动：按住时按射速连发（同帧最多 4 发，保留冷却余量以保证高射速准确） */
  private autoFire(active: boolean, inst: WeaponInstance, R: ResolvedWeapon, infinite: boolean, rate: number): void {
    if (!active) return;
    const gap = fireInterval(rate);
    let n = 0;
    while (this.cooldown <= 0 && n < WEAPON_TIMING.MaxCatchUp && (infinite || inst.mag > 0)) {
      this.shoot(inst, R, infinite);
      this.cooldown += gap;
      n++;
    }
  }

  /**
   * 点射（Unity BurstMode）：扣一下打 burstCount 发，轮内间隔 burstInterval ÷ 射速倍率；轮与轮之间冷却 1 / 射速，从这一轮开始时算。
   * 轮中被切枪 / 换弹 / 打空打断就作废剩下的；冲刺中暂停（冲刺完接着打完这一轮）
   */
  private updateBurst(dt: number, ready: boolean, blocked: boolean, pulled: boolean, hasAmmo: boolean, inst: WeaponInstance, R: ResolvedWeapon, infinite: boolean, rate: number, rateMult: number): void {
    const def = R.def;
    if (this.burstLeft === 0 && pulled && ready && !blocked && hasAmmo && this.cooldown <= 0) {
      this.trigger.consume();
      this.burstLeft = Math.max(1, def.burstCount);
      this.burstTimer = 0;
      this.cooldown = fireInterval(rate);
    }
    if (this.burstLeft <= 0) return;
    if (!ready) {
      this.burstLeft = 0;
      return;
    }
    if (blocked) return;
    this.burstTimer -= dt;
    const step = def.burstInterval / (rateMult > 0 ? rateMult : 1);
    while (this.burstLeft > 0 && this.burstTimer <= 0) {
      if (!(infinite || inst.mag > 0)) {
        this.burstLeft = 0;
        break;
      }
      this.shoot(inst, R, infinite);
      this.burstLeft--;
      this.burstTimer += step;
    }
  }

  /** 机炮：按住预热，转满后才开火；开火期间减速。冲刺中不开火，但转速保持（不用重新预热，Unity SpinupMode） */
  private updateMinigun(dt: number, want: boolean, blocked: boolean, hasAmmo: boolean, inst: WeaponInstance, R: ResolvedWeapon, infinite: boolean, rate: number, rateMult: number): void {
    const def = R.def;
    if (want) {
      if (!this.spinning) {
        this.spinning = true;
        this.ctx.audio.play('weapon_switch', { volume: 0.5, pitch: 0.55 });
      }
      this.spin = Math.min(1, this.spin + (dt * rateMult) / Math.max(0.05, def.spinup));
    } else {
      this.spinning = false;
      this.spin = Math.max(0, this.spin - dt / WEAPON_TIMING.SpinDown);
    }
    const firing = want && !blocked && this.spin >= 1 && hasAmmo;
    this.autoFire(firing, inst, R, infinite, rate);
    this.minigunFiring = firing;
  }

  /**
   * 光束：按住持续放电，每跳伤害一次并消耗 1 点能量。节奏走共用冷却（Unity BeamMode：补发 ≤ 4），
   * 所以连点也快不过射速；刚按下时冷却已到就立即打出第一跳（原来每次重新按下都立刻补一跳）
   */
  private updateBeam(dt: number, active: boolean, inst: WeaponInstance, R: ResolvedWeapon, infinite: boolean, rate: number): void {
    if (!active) {
      this.endBeam();
      return;
    }
    if (!this.beamOn) {
      this.beamOn = true;
      this.beamSfx = 0;
    }
    this.ballistics.beamTrace(inst, R, this.beamHit);
    this.autoFire(true, inst, R, infinite, rate);
    this.beamSfx -= dt;
    if (this.beamSfx <= 0) {
      this.beamSfx = 0.16;
      this.ctx.audio.play(R.def.sfx, { volume: R.def.sfxVolume, pitch: 0.95 + Math.random() * 0.1 });
    }
  }

  /** 停止光束：清掉放电状态并提前收掉正在绘制的光束（停火 / 换弹 / 切枪 / 死亡 / 换关） */
  private endBeam(): void {
    this.beamOn = false;
    this.ballistics.stopBeam();
  }

  /** 作废进行中的蓄力（不开火） */
  private resetCharge(): void {
    this.charging = false;
    this.charge = 0;
    this.chargeFull = false;
  }

  /**
   * 蓄力：按住蓄力（射速加成同时加快蓄力），松开发射；伤害倍率 = min + (1 − min) × t²。
   * 满蓄额外穿透并引爆命中目标的元素状态。蓄力中被换弹 / 切枪 / 打空 / 暂停或弹窗（stateChanged）打断时作废，不开火。
   */
  private updateCharge(dt: number, fireDown: boolean, inputOk: boolean, can: boolean, inst: WeaponInstance, R: ResolvedWeapon, infinite: boolean, rate: number, rateMult: number): void {
    const ctx = this.ctx;
    const def = R.def;
    if (fireDown && can) {
      if (!this.charging) {
        this.charging = true;
        this.charge = 0;
        this.chargeFull = false;
        ctx.audio.play('weapon_switch', { volume: 0.4, pitch: 0.6 });
      }
      this.charge = Math.min(1, this.charge + (dt * rateMult) / Math.max(0.05, def.chargeTime));
      if (this.charge >= 1 && !this.chargeFull) {
        this.chargeFull = true;
        ctx.audio.play('telegraph', { volume: 0.35, pitch: 1.6 });
      }
    } else if (this.charging) {
      if (!fireDown && can && inputOk) {
        const t = this.charge;
        const shot = this.chargeShot;
        shot.mult = chargeMult(def.chargeMinMult, t);
        shot.pierceBonus = t >= 1 ? def.chargeFullPierce : 0;
        shot.full = t >= 1;
        shot.strength = chargeStrength(t);
        this.trigger.consume();
        this.shoot(inst, R, infinite, shot);
        this.cooldown = fireInterval(rate);
      }
      // 松手发射，或被换弹 / 切枪打断
      this.resetCharge();
    }
    // 线圈转速（第一人称）：蓄力中等于蓄力进度，松手后约 0.6 秒转停
    this.spin = this.charging ? this.charge : Math.max(0, this.spin - dt / WEAPON_TIMING.CoilDown);
  }

  /** 一轮齐射的弹体按间隔依次发射（支持固定角度或随机散布）。 */
  private updateVolley(dt: number, inst: WeaponInstance, R: ResolvedWeapon): void {
    const p = R.def.projectile;
    if (!p) {
      this.volleyLeft = 0;
      return;
    }
    this.volleyTimer -= dt;
    while (this.volleyLeft > 0 && this.volleyTimer <= 0) {
      const first = this.fireVolleyProjectile(inst, R, p);
      // 固定扇形一轮只有一次后坐 / 音效 / 第一人称后坐
      if (!p.fanFixed || first) this.feedback(inst, R, 1);
      this.volleyLeft--;
      this.volleyTimer += p.stagger;
    }
  }

  /**
   * 齐射中的一枚弹体（不减 volleyLeft）；返回是否为本轮第一枚。
   * 固定扇形：按整轮 count 的槽位间距、以准星为中心排布——第 i 枚（本轮实际 n 枚）偏航 fan × (2i − (n − 1)) / (count − 1)：
   * 3 枚 = −fan / 0 / +fan，余量只剩 2 枚时 = ±fan / 2，1 枚 = 0（准星正中始终有刃，不会从小怪两侧擦过）；
   * 第 2 枚起共享第一枚的准星落点
   */
  private fireVolleyProjectile(inst: WeaponInstance, R: ResolvedWeapon, p: ProjectileParams): boolean {
    const n = Math.max(1, this.volleyCount);
    const i = Math.max(0, n - this.volleyLeft);
    if (p.fanFixed) {
      const yaw = (p.fan * (2 * i - (n - 1))) / Math.max(1, p.count - 1);
      this.ballistics.projectile(inst, R, this.spreadNow, this.volleyCrit, this.volleyMult, 0, yaw, i > 0);
    } else {
      this.ballistics.projectile(inst, R, this.spreadNow, this.volleyCrit, this.volleyMult, p.fan);
    }
    return i === 0;
  }

  /** 切枪 / 替换前把剩余的齐射弹体立即打完（弹药已扣） */
  private finishVolley(): void {
    const inst = this.active;
    if (this.volleyLeft <= 0 || !inst) return;
    const R = this.resolve(inst);
    const p = R.def.projectile;
    while (p && this.volleyLeft > 0) {
      this.fireVolleyProjectile(inst, R, p);
      this.volleyLeft--;
    }
    this.volleyLeft = 0;
  }

  /**
   * 一次射击：扣弹、传说特性判定、元素轮转、发射、反馈、事件。
   * 光束每跳、点射每发、蜂群每轮各算一次。shot 为蓄力修饰（其他模式为 NO_SHOT）。
   */
  private shoot(inst: WeaponInstance, R: ResolvedWeapon, infinite: boolean, shot: ShotMods = NO_SHOT): void {
    const ctx = this.ctx;
    const def = R.def;
    const p = def.projectile;
    const magBefore = inst.mag;
    const volleyN = p ? Math.max(1, p.count) : 1;
    let consumed = false;
    if (!infinite) {
      // 「无尽」免耗时整轮不扣
      const free = R.legendary === 'lg_endless' && this.rand() < R.legendaryValue;
      if (!free) {
        inst.mag = Math.max(0, inst.mag - 1);
        consumed = true;
      }
    }
    const rt = this.runtime(inst);
    rt.shots++;
    const nth = Math.round(R.legendaryValue);
    const forceCrit = R.legendary === 'lg_nth' && nth > 0 && rt.shots % nth === 0;
    // 「终焉」：最后一发
    const last = consumed && magBefore === 1;
    const mult = (R.legendary === 'lg_last' && last ? R.legendaryValue : 1) * shot.mult;

    // 元素轮转：本发元素取弹巢当前位置，随后推进一格（换弹归零）
    const cyc = def.cycle;
    let el: Element = inst.element;
    if (cyc && cyc.length > 0) {
      el = cyc[rt.cycleIndex % cyc.length];
      rt.cycleIndex++;
      this.ballistics.elementOverride = el;
    }

    // 任何一发打出后都要松开扳机，半自动 / 点射 / 齐射才会再响应「按住」（Unity WeaponStateMachine.Shoot）
    this.trigger.held = true;
    const volley = !!p && p.count > 1;
    if (def.mode === 'beam') {
      this.ballistics.beamTick(inst, R, this.beamHit, forceCrit, mult);
    } else if (flameConeHandles(def)) {
      // 喷火器：火焰锥一次扫描结算 + 火舌粒子，不发投射物（Unity FlameCone）
      this.flame.emit({ inst, R, element: el, spread: this.spreadNow, mult, forceCrit });
    } else if (this.arsenal.handles(def)) {
      // 网页原创枪（连珠雷铳 / 回雪环刃）：这一发怎么打出去交给机制模块（weapons/arsenal/）
      this.arsenal.emit({ inst, R, element: el, spread: this.spreadNow, mult, forceCrit, consumed });
    } else if (volley) {
      this.volleyCount = volleyN;
      this.volleyLeft = volleyN;
      this.volleyTimer = 0;
      this.volleyCrit = forceCrit;
      this.volleyMult = mult;
    } else if (p) {
      this.ballistics.projectile(inst, R, this.spreadNow, forceCrit, mult, 0);
    } else {
      this.ballistics.hitscan(inst, R, this.spreadNow, this.pelletCone(def, R), forceCrit, mult, shot);
    }

    const now = ctx.time.now;
    const gap = 1 / Math.max(0.1, R.fireRate * def.burstCount);
    this.consecutive = now - this.lastShotTime < gap * 1.6 + 0.05 ? this.consecutive + 1 : 0;
    this.lastShotTime = now;
    this.bloom = Math.min(def.spreadMax, this.bloom + def.spreadPerShot);
    if (volley) this.updateVolley(0, inst, R);
    else this.feedback(inst, R, shot.strength, el);
    this.ballistics.elementOverride = null;
    ctx.events.emit('weapon:fired', { weapon: inst });
  }

  /** 后坐、第一人称后坐与火焰、音效、屏震。el 为本发元素（枪口火焰颜色） */
  private feedback(inst: WeaponInstance, R: ResolvedWeapon, strength: number, el: Element = inst.element): void {
    const ctx = this.ctx;
    const def = R.def;
    const rc = def.recoil;
    const climb = 1 + Math.min(this.consecutive, 12) * rc.climb;
    // 开镜大幅稳定（参考枪火重生：开镜后坐约为腰射的一半）
    const k = R.recoilMult * (1 - 0.5 * this.aimT) * strength;
    const pitch = rc.pitch * climb * k * (0.85 + Math.random() * 0.3);
    const yaw = (rc.bias + (Math.random() * 2 - 1) * rc.yaw) * k;
    // 镜头的后坐整体 × 0.3（Unity RecoilScale：只轻轻上跳、完全回正）；枪模后坐在 vm.onShot 里 × ViewKickScale 0.55（× VM_SCALE 0.76 向后）
    if (pitch !== 0 || yaw !== 0) ctx.player.addRecoil(pitch * WEAPON_FEEL.RecoilScale, yaw * WEAPON_FEEL.RecoilScale);
    this.vm.onShot(def, shotColor(inst, el), strength);
    // 音高：原创枪复用现有枪声，靠定义的音高倍率拉开区别（缺省 1）
    if (def.mode !== 'beam') ctx.audio.play(def.sfx, { volume: def.sfxVolume, pitch: (0.94 + Math.random() * 0.12) * def.sfxPitch });
    // 镜头（Unity CameraFeel.FireKick）：枪的震屏（开镜减半）+ 头沿视线向后一顿（枪模后坐距离 × 0.25）
    const shakeTime = def.shake > 0.15 ? 0.16 : 0.08;
    const kick = (ctx.player as unknown as { fireKick?: (shake: number, shakeTime: number, back: number) => void }).fireKick;
    if (typeof kick === 'function') kick.call(ctx.player, def.shake * strength, shakeTime, def.kick.back * strength);
    else if (def.shake > 0) ctx.fx.shake(def.shake * strength, shakeTime);
  }

  // ───────────── 弹药 / 换弹 ─────────────

  /** 空弹：按开火自动换弹；没有备弹时空仓音效。打空后短暂延迟也会自动换弹 */
  private handleEmpty(dt: number, inst: WeaponInstance, R: ResolvedWeapon, infinite: boolean, fireDown: boolean, inputOk: boolean, _mode: FireMode): void {
    const empty = !infinite && inst.mag <= 0;
    if (!empty || this.reloading || this.switchTimer > 0) {
      this.autoReload = 0;
      return;
    }
    const def = R.def;
    const canReload = inst.reserve > 0;
    // 回雪环刃：弹匣空了但这把枪的环刃还在外面飞——等它回来（接住就有得掷），不自动换弹；手动按 R 照常
    const busy = this.burstLeft > 0 || this.volleyLeft > 0 || this.arsenal.awaiting(inst, def);
    // Unity HandleEmpty：按着扳机（或开火缓冲里）就立即换弹，哪种开火模式都一样；
    // 没有备弹时空仓音（按下，或持续开火类按住；0.3 s 一次）。点射 / 齐射没打完不换
    if (inputOk && (this.trigger.buffered || fireDown)) {
      if (canReload) {
        if (!busy) {
          this.trigger.buffer = 0;
          this.startReload(inst, R);
          return;
        }
      } else if (this.trigger.buffered || def.mode === 'auto' || def.mode === 'spinup' || def.mode === 'beam') {
        this.trigger.buffer = 0;
        if (this.dryTimer <= 0) {
          this.ctx.audio.play('dry_fire', { volume: 0.8 });
          this.vm.dryKick();
          this.dryTimer = WEAPON_TIMING.DryInterval;
        }
      }
    }
    if (canReload && !busy && this.ctx.player.alive) {
      this.autoReload += dt;
      if (this.autoReload >= AUTO_RELOAD_DELAY) this.startReload(inst, R);
    }
  }

  /**
   * 防卡关：所有武器弹匣与备弹全空持续 2.5 秒时，给当前武器补一个弹匣的备弹。
   * 只在战斗关（有活着的敌人）时触发，避免在商店里无限刷弹药。
   */
  private checkStarvation(dt: number, infinite: boolean): void {
    const ctx = this.ctx;
    const inst = this.active;
    if (infinite || !inst || !ctx.player.alive) {
      this.starvedTime = 0;
      return;
    }
    // 碎刃不耗弹，永不算空
    let allEmpty = true;
    for (const w of this.slots) {
      if (w && (w.mag > 0 || w.reserve > 0 || getWeaponDef(w.defId).blade)) {
        allEmpty = false;
        break;
      }
    }
    if (!allEmpty || ctx.enemies.aliveCount() === 0) {
      this.starvedTime = 0;
      return;
    }
    this.starvedTime += dt;
    if (this.starvedTime < WEAPON_TIMING.StarveTime) return;
    this.starvedTime = 0;
    inst.reserve = Math.min(this.reserveCapacity(inst), inst.reserve + this.magCapacity(inst));
    ctx.audio.play('pickup_ammo');
    ctx.ui.toast('应急补给：弹药 +1 匣', '#e8c46a');
  }

  private startReload(inst: WeaponInstance, R: ResolvedWeapon): boolean {
    if (this.reloading || this.switchTimer > 0 || this.volleyLeft > 0) return false;
    // 无限弹药期间不换弹（R 键 / 空仓自动换弹都走这里，统一兜底）
    if ((this.ctx.run.flags.infiniteAmmo ?? 0) > 0) return false;
    const def = R.def;
    if (def.blade || inst.mag >= R.magCap || !(inst.reserve > 0)) return false;
    this.burstLeft = 0;
    this.endBeam();
    this.autoReload = 0;
    this.reloading = true;
    this.reloadFromEmpty = inst.mag <= 0;
    this.loadCommitted = false;
    this.loadedByEvent = false;
    if (R.def.shellTime > 0) {
      this.shellMode = true;
      // 准备动作 + 第一发
      this.shellTimer = R.reloadStart + R.shellTime;
      this.shellsInserted = 0;
      this.shellsNeeded = Math.max(1, Math.min(R.magCap - inst.mag, inst.reserve));
    } else {
      this.shellMode = false;
      this.reloadElapsed = 0;
      this.reloadTotal = Math.max(WEAPON_TIMING.MinReload, R.reloadTime);
    }
    this.ctx.audio.play('reload_start', { volume: 0.8 });
    this.ctx.events.emit('weapon:reloadStart', { weapon: inst });
    return true;
  }

  private updateReload(dt: number, inst: WeaponInstance, R: ResolvedWeapon): void {
    if (this.shellMode) {
      this.shellTimer -= dt;
      let guard = 0;
      while (this.reloading && this.shellTimer <= 0 && guard++ < 4) {
        if (inst.mag < R.magCap && inst.reserve > 0) {
          inst.mag++;
          inst.reserve--;
          this.shellsInserted++;
          this.vm.shellInserted();
          this.ctx.audio.play('reload_end', { volume: 0.45, pitch: 1.3 + Math.random() * 0.1 });
        }
        if (inst.mag >= R.magCap || inst.reserve <= 0) this.finishReload(inst, true);
        else this.shellTimer += Math.max(0.05, R.shellTime);
      }
      return;
    }
    this.reloadElapsed += dt;
    if (this.reloadElapsed >= this.reloadTotal) {
      // 没有第一人称动画事件（原版枪、没有左手）时到时才加，结果一样
      if (!this.loadCommitted) this.load(inst, R);
      this.finishReload(inst, false);
    }
  }

  private load(inst: WeaponInstance, R: ResolvedWeapon): void {
    const take = Math.min(Math.max(0, R.magCap - inst.mag), Math.max(0, inst.reserve));
    inst.mag += take;
    inst.reserve -= take;
    this.loadCommitted = true;
  }

  /**
   * 加弹的动画事件（Unity WeaponStateMachine.CommitLoad，M10）：整匣换弹中弹匣入位时由第一人称左手（Viewmodel.onCommitLoad）调，
   * 弹药此刻加上（HUD 跟着跳）、咔哒一声；换弹动作照常收尾到换弹时间结束（总时长不变，秒伤不变）；之后被切枪打断也保留这一匣。
   * 逐发装填、没在换弹、已经加过时什么都不做；返回这次是否加了
   */
  commitLoad(): boolean {
    const inst = this.active;
    if (!this.reloading || this.shellMode || this.loadCommitted || !inst) return false;
    this.load(inst, this.resolve(inst));
    this.loadedByEvent = true;
    this.ctx.audio.play('reload_end', { volume: 0.85 });
    return true;
  }

  /** 这次（或刚结束的那次）整匣换弹的弹匣已经入位（动画事件加的或到时加的；Unity LoadCommitted） */
  get isLoadCommitted(): boolean {
    return this.loadCommitted;
  }

  /** 这次（或刚结束的那次）整匣换弹是不是由第一人称动画事件加的弹（决定收尾放轻声还是 reload_end） */
  get isLoadedByEvent(): boolean {
    return this.loadedByEvent;
  }

  private finishReload(inst: WeaponInstance, rack: boolean): void {
    this.reloading = false;
    this.shellMode = false;
    // 元素轮转：每次换弹从第一种元素重新开始
    this.runtime(inst).cycleIndex = 0;
    if (rack) this.rackAfterShells();
    // 弹匣入位时已经响过：收尾（拉机柄 / 拍枪管）只给一声轻的（Unity WeaponController.Notify(Reloaded)）。
    // 只认动画事件加的那一匣：到时才加的（原作枪模，Unity 那边原作动画自己放换弹音）收尾照旧咔哒一声
    // 结构上没有枪栓的枪（朱雀吐息：挂上葫芦、点火就完了）连这声轻的也不放，它的收尾是自己分镜里的那口火
    if (this.loadedByEvent) {
      if (!this.vm.quietFinish) this.ctx.audio.play('weapon_switch', { volume: 0.45, pitch: 1.25 });
    } else this.ctx.audio.play('reload_end', { volume: 0.85 });
    this.ctx.events.emit('weapon:reloaded', { weapon: inst });
  }

  /**
   * 中断换弹；逐发装填已压入的弹保留，并视为一次（部分）换弹完成。
   * rack = false 时跳过上膛动作与上膛冷却（无限弹药开始时用：弹匣不消耗，没有「装一发打一发」可以钻）。
   */
  private cancelReload(rack = true): void {
    if (!this.reloading) return;
    const inst = this.active;
    // 逐发装填压进过弹，或整匣换弹的弹匣已经入位：都算一次（部分）换弹（Unity CancelReload）
    const committed = !this.shellMode && this.loadCommitted;
    const partial = (this.shellMode && this.shellsInserted > 0) || committed;
    this.reloading = false;
    this.shellMode = false;
    if (partial && inst) {
      if (rack && !committed) this.rackAfterShells();
      this.ctx.events.emit('weapon:reloaded', { weapon: inst });
    }
  }

  /** 逐发装填后的上膛：泵动动画 + 短暂不能开火 */
  private rackAfterShells(): void {
    this.vm.rack();
    this.cooldown = Math.max(this.cooldown, SHELL_RACK_TIME);
  }

  private refill(inst: WeaponInstance, rounds: number): void {
    const cap = this.resolve(inst).magCap;
    if (inst.mag >= cap) return;
    inst.mag = Math.min(cap, inst.mag + rounds);
    this.ctx.audio.play('reload_end', { volume: 0.3, pitch: 1.6 });
  }

  /**
   * 退回弹药（原创枪的机制用：接住飞回的环刃）：先补弹匣（不超过容量），补不下的进备弹（不超过上限）；不出声（反馈由调用方给）。
   * 武器已经不在槽里（丢了 / 换了）时不退。返回实际退了几发。
   * 手上这把正在整匣换弹、而且是打空之后起的那一次：退回来弹匣里就有弹了，换弹当场中断（已经入位的那一匣保留），
   * 不让玩家攥着接回来的环刃干等换弹走完
   */
  private refund(inst: WeaponInstance, rounds: number): number {
    const n = Math.floor(rounds);
    if (!(n > 0) || this.findByUid(inst.uid) !== inst) return 0;
    const R = this.resolve(inst);
    const toMag = Math.max(0, Math.min(n, R.magCap - inst.mag));
    inst.mag += toMag;
    const toReserve = Math.max(0, Math.min(n - toMag, R.reserveCap - inst.reserve));
    inst.reserve += toReserve;
    if (this.reloading && !this.shellMode && this.reloadFromEmpty && inst === this.active && inst.mag > 0) {
      this.cancelReload(false);
      this.autoReload = 0;
    }
    return toMag + toReserve;
  }

  /**
   * 调试：把武器槽直接换成指定的武器（网址 ?debug&weapon=<id>[:品质][,<id2>[:品质]]，Game.installDebug 在开新局后调；
   * 解析在 arsenal/DebugLoadout.ts）。第一把在手上、第二把在副槽；认不得的 id 跳过，一把都没有时什么都不做
   */
  debugLoadout(specs: readonly { defId: string; rarity: number }[]): void {
    const picked = specs.filter((s) => hasWeaponDef(s.defId)).slice(0, 2);
    if (picked.length === 0) return;
    this.finishVolley();
    this.stopActions();
    const guns = picked.map((s) => this.roll({ defId: s.defId, rarity: toRarity(s.rarity) }));
    this.slots = [guns[0], guns[1] ?? null];
    this.activeSlot = 0;
    this.holster = null;
    this.switchTimer = SWITCH_TIME;
    this.cooldown = 0;
    this.bloom = 0;
    this.aimT = 0;
    this.lastShotTime = -99;
    this.applyHeldMods();
    this.vm.setWeapon(guns[0]);
    this.vm.prune(this.slots);
    for (const g of guns) this.ctx.events.emit('weapon:acquired', { weapon: g });
    this.ctx.events.emit('weapon:switched', { weapon: guns[0], slot: 0 });
  }

  // ───────────── 散布 / 属性 / 第一人称 ─────────────

  private pelletCone(def: WeaponDef, R: ResolvedWeapon): number {
    return def.pelletCone > 0 ? def.pelletCone * lerp(1, 0.72, this.aimT) * R.spreadMult : 0;
  }

  /** 连射扩大、停火恢复、移动 / 空中增大、开镜减小 */
  private updateSpread(dt: number, def: WeaponDef, R: ResolvedWeapon): void {
    const p = this.ctx.player;
    // 停火一小段时间（略长于射击间隔）后才开始恢复，保证连射时散布确实累积
    if (this.ctx.time.now - this.lastShotTime > bloomDelay(R.fireRate, def.burstCount)) this.bloom = Math.max(0, this.bloom - def.spreadRecovery * dt);
    const base = lerp(def.spreadHip, def.spreadAim, this.aimT);
    const hs = Math.hypot(p.velocity.x, p.velocity.z);
    // Unity UpdateSpread：跑动 / 滞空只轻微放大（+20% / ×1.15，原来 +60% / ×1.5）；进了镜（狙击镜）零散布
    this.spreadNow = spreadAngle(base, hs, p.onGround, this.aimT, this.bloom, R.spreadMult, this.ctx.cameraFx.fovKick);
    const hud = clamp(this.spreadNow + this.pelletCone(def, R), 0, WEAPON_FEEL.HudSpreadMax);
    this.hudSpread = damp(this.hudSpread, hud, WEAPON_FEEL.HudLambda, dt);
  }

  private updateSlow(on: boolean): void {
    if (on === this.slowApplied) return;
    const stats = this.ctx.player.stats;
    if (on) {
      const inst = this.active;
      const slow = inst ? getWeaponDef(inst.defId).moveSlow : 2;
      stats.add('moveSpeed', -slow, SLOW_SOURCE);
    } else {
      stats.removeSource(SLOW_SOURCE);
    }
    this.slowApplied = on;
  }

  /** 持握类词条（轻盈）：只对当前武器生效（切枪时整体重算） */
  private applyHeldMods(): void {
    const stats = this.ctx.player.stats;
    stats.removeSource(HELD_SOURCE);
    const inst = this.active;
    if (!inst) return;
    const R = this.resolve(inst);
    if (R.swift > 0) stats.add('moveSpeed', R.swift, HELD_SOURCE);
  }

  private updateViewmodel(dt: number, inst: WeaponInstance, rate: number, infinite: boolean): void {
    const s = this.vmState;
    let shown: WeaponInstance = inst;
    if (this.switchTimer > 0) {
      // 先收后出（Unity WeaponTiming.SwitchPose）：前 40% 旧枪下沉，后 60% 新枪抬起
      const pose = switchPose(this.switchTimer, !!this.holster);
      if (pose.holster && this.holster) shown = this.holster;
      s.lowerT = pose.lower;
    } else {
      s.lowerT = 0;
      if (this.holster) {
        this.holster = null;
        this.vm.prune(this.slots);
      }
    }
    this.vm.setWeapon(shown);
    s.aimT = this.aimT;
    s.reloading = this.reloading && shown === inst;
    if (s.reloading && this.shellMode) {
      const R = this.resolve(inst);
      const step = this.shellsInserted === 0 ? R.reloadStart + R.shellTime : R.shellTime;
      s.reloadP = 1 - clamp01(this.shellTimer / Math.max(0.01, step));
    } else s.reloadP = s.reloading ? clamp01(this.reloadElapsed / this.reloadTotal) : 0;
    s.shellMode = s.reloading && this.shellMode;
    s.firstShell = this.shellsInserted === 0;
    s.shellsInserted = this.shellsInserted;
    s.firing = this.beamOn || this.minigunFiring || this.charging;
    s.chargeFull = this.charging && this.chargeFull;
    // 机炮转管 / 蓄力武器线圈（updateCharge 中 spin 跟随蓄力进度，松手后转停）
    s.spin = this.spin;
    // 元素轮转：灵纹显示下一发元素（按当前显示的那把枪）
    const cyc = getWeaponDef(shown.defId).cycle;
    if (cyc && cyc.length > 0) {
      const idx = this.runtime(shown).cycleIndex;
      s.cycleIndex = idx;
      // 下一发（Unity TrinityCycle.Next）：换弹中显示换完的第一发，与弹巢归零一致
      const next = shown === inst && this.reloading ? 0 : idx;
      s.elementHint = cyc[((next % cyc.length) + cyc.length) % cyc.length];
    } else {
      s.cycleIndex = -1;
      s.elementHint = null;
    }
    s.scoped = this.ctx.cameraFx.fovKick < -30;
    s.sinceShot = this.ctx.time.now - this.lastShotTime;
    if (shown !== inst) s.cock = 1;
    else if (this.reloading) s.cock = clamp01((s.reloadP - 0.6) / 0.3);
    else s.cock = infinite || inst.mag > 0 ? clamp01(1 - this.cooldown * rate) : 0;
    // 原创枪的第一人称状态（架上的环刃 / 弹匣余量…；按当前显示的那把枪）
    this.arsenal.writeView(s, getWeaponDef(shown.defId), shown, this.resolve(shown).magCap);
    // 碎刃：控制器的姿态输入（切枪收放中显示的是另一把时为 null）
    s.blade = shown === inst && getWeaponDef(shown.defId).blade ? this.blade.pose : null;
    // 技能出手的覆盖姿态（player/CastPose，挂在玩家身上；没有时不叠）
    const cast = (this.ctx.player as unknown as { castPose?: { pos: { x: number; y: number; z: number }; rot: { x: number; y: number; z: number } } }).castPose;
    s.overlayPos = cast ? cast.pos : null;
    s.overlayRot = cast ? cast.rot : null;
    this.vm.update(dt, s);
  }

  // ───────────── 工具 ─────────────

  private resolve(inst: WeaponInstance): ResolvedWeapon {
    return resolveWeapon(inst, this.ctx.player.stats);
  }

  private runtime(inst: WeaponInstance): WeaponRuntime {
    let rt = this.runtimes.get(inst);
    if (!rt) {
      rt = { shots: 0, frenzy: 0, frenzyTime: -99, lastHeadBlast: -99, readyAt: -99, cycleIndex: 0, rxnHasteUntil: -99 };
      this.runtimes.set(inst, rt);
    }
    return rt;
  }

  private findByUid(uid: number): WeaponInstance | null {
    for (const w of this.slots) if (w && w.uid === uid) return w;
    return null;
  }

  /** chapter 可以带小数（本局进度）：在相邻两章的品质表之间插值；整数时就是那一章的表 */
  private rollRarity(chapter: number, minRarity: number): Rarity {
    const ch = clamp(chapter, 0, CHAPTER_RARITY.length - 1);
    const i = Math.floor(ch), j = Math.min(CHAPTER_RARITY.length - 1, i + 1), t = ch - i;
    const base = CHAPTER_RARITY[i].map((w, k) => w + (CHAPTER_RARITY[j][k] - w) * t);
    const luck = Math.max(0, this.ctx.player.stats.get('luck'));
    const r = this.ctx.rng.weighted(RARITIES, (x) => {
      if (x < minRarity) return 0;
      const w = base[x];
      return x === 0 ? w / (1 + 0.12 * luck) : w * (1 + 0.15 * luck * x);
    });
    return (r < minRarity ? minRarity : r) as Rarity;
  }
}
