/**
 * 连珠雷铳的电弧连跳（网页原创；参数在 WeaponDef.chain）。
 *
 * 设计：每发命中敌人后，电弧依次跳向 chain.range 米内最近的、这一发还没打过的敌人，最多 chain.hops 跳，第 n 跳伤害 = 主弹 × keep^n；
 * 相邻两跳错开 chain.delay 秒依次亮起（自己的定时队列，update 里走），跳点炸一小团电火花，最后一跳收尾一个小电环。
 * 跳弹的伤害请求：procDepth 1 + tags ['chain']（同雷弧发射器的弹射，Firing.beamTick：雷殛照常叠层，但不再触发词条效果、不再弹射）。
 *
 * 细则：
 *   · 一发一串：主弹带穿透、一发打中好几个时，只起一串电弧——伤害模板取第一个命中的那一击，起跳点挪到最后一个被打中的敌人身上，
 *     主弹打过的都算「这一发已经打过」，电弧不会跳回去；
 *   · 下一跳的目标到点才找（不是开枪时排好）：排队的 45 ms 里目标死了、走远了都无所谓，从上一个目标此刻的身体中心接着往外找；
 *     上一个目标死了就从它倒下的位置找；被墙挡住视线的不跳，换下一个近的；
 *   · 找不到下一个就断：这一跳之后已经没有可跳的目标（或跳满了）时，当场收尾（电环当场亮，收尾音晚 EndZapDelay 秒、
 *     躲开密集音的最小间隔）；一跳都没跳成不收尾；
 *   · 已经打出去的电弧不跟着手上的枪走：切枪、换弹、无限弹药都不影响；暂停时 update 不跑（dt = 0 也不走），换关 clear() 全丢；
 *   · 重入：命中回调只排队、不结算；结算在 update 里逐串进行，每次伤害之后都按世代号确认这一串还是自己的
 *     （伤害事件里万一同步换关 / 又开了一枪，不踩正在走的那一串）。
 * 约束与写法见 ./shared.ts 文件头；特效入口 fxExtras(ctx)?.chainMuzzle / chainHop / chainEnd（实现在 src/fx/guns/ArcChainFx.ts）。
 * 音效不新增 SfxId：枪声是定义里的 shot_pistol（音高 ×1.3，金属余振像音叉的一声「叮」），这里再叠 shock_zap——开火一声低的，
 * 之后每一跳音高升一级（AudioRules.DENSE 给 shock_zap 限了 0.07 秒的最小间隔，45 ms 一跳时自然隔一跳响一声：滋、滋、滋，一串往上走）；
 * 收尾音同一个 id、再高一级，排在最后一跳之后 EndZapDelay 秒（update 里走；只留最近的一声，暂停不走、换关丢掉）。
 */
import * as THREE from 'three';
import type { DamageRequest, DamageResult, Element, GameContext, IEnemy } from '../../core/types';
import { ELEMENT_COLORS } from '../../core/types';
import { fxExtras } from '../../fx/extras';
import type { ChainParams, WeaponDef } from '../WeaponDefs';
import type { ArsenalHost, ArsenalShot } from './shared';

export const ARC_CHAIN = {
  /** 同时在跳的电弧串数上限（一发一串、一串最多活 hops × delay 秒，正常只有一两串；满了丢掉最旧的那一串剩下的跳） */
  MaxChains: 12,
  /** 找下一跳时目标要有视线（被墙挡住的不跳） */
  NeedLine: true,
  /** 最近的那个被墙挡住时，再往后试几个次近的 */
  LineTries: 3,
  /** 开火叠的那一声电响（shock_zap）的音量 / 音高 */
  FireZapVolume: 0.5,
  FireZapPitch: 0.82,
  /** 每一跳的电响：音量逐跳 × HopZapFade，音高第 n 跳 = HopZapPitch × HopZapStep^(n − 1)（一串往上走） */
  HopZapVolume: 0.55,
  HopZapFade: 0.9,
  HopZapPitch: 1,
  HopZapStep: 1.12,
  /** 收尾那一声比最后一跳再高这么多 */
  EndZapStep: 1.25,
  /**
   * 收尾那一声比最后一跳晚这么久（秒）才响：shock_zap 是密集音（AudioRules.DENSE 最小间隔 0.07 秒，Sfx 元数据另有 0.05 秒节流），
   * 和最后一跳的电响同一刻播一定被吞——错开到间隔之外，听着是一串「滋」之后拖出的一个尾音
   */
  EndZapDelay: 0.08,
} as const;

/** 这把枪的开火由连跳接管（命中扫描 + 有 chain 参数） */
export function arcChainHandles(def: WeaponDef | null | undefined): boolean {
  return !!def && !!def.chain && def.chain.hops > 0 && !def.projectile && def.mode !== 'beam';
}

/** 第 hop 跳（1 起）的伤害倍率 = keep^hop；hop ≤ 0（主弹）为 1 */
export function chainHopMult(chain: ChainParams, hop: number): number {
  return hop <= 0 ? 1 : Math.pow(chain.keep, Math.floor(hop));
}

/** 第 hop 跳（1 起）相对主弹命中的延迟（秒） */
export function chainHopDelay(chain: ChainParams, hop: number): number {
  return Math.max(0, Math.floor(hop)) * Math.max(0, chain.delay);
}

/** 一发打在 n 名敌人身上（主目标 + 连跳）的总伤害倍率：1 + keep + keep² + …（最多 1 + hops 项） */
export function chainTotalMult(chain: ChainParams, targets: number): number {
  let sum = 0;
  const n = Math.min(Math.max(0, Math.floor(targets)), 1 + chain.hops);
  for (let i = 0; i < n; i++) sum += chainHopMult(chain, i);
  return sum;
}

/** 主弹命中后过了 elapsed 秒，应该已经亮起几跳（0..hops）；delay ≤ 0 时一次全亮 */
export function chainHopsDue(chain: ChainParams, elapsed: number): number {
  const hops = Math.max(0, Math.floor(chain.hops));
  if (!(elapsed >= 0)) return 0;
  if (!(chain.delay > 0)) return hops;
  // 1e-6：帧时间累加的浮点误差不该让一跳晚一帧
  return Math.min(hops, Math.floor(elapsed / chain.delay + 1e-6));
}

/** 第 hop 跳（1 起）那一声电响的音高倍率：一跳比一跳高 */
export function chainZapPitch(hop: number): number {
  return ARC_CHAIN.HopZapPitch * Math.pow(ARC_CHAIN.HopZapStep, Math.max(0, Math.floor(hop) - 1));
}

/** 电弧的颜色：本发元素色（物理弹按雷的青白） */
export function chainColor(element: Element): number {
  return ELEMENT_COLORS[element === 'none' ? 'shock' : element];
}

/** 一串电弧：主弹命中时建，之后每到点跳一下 */
interface Chain {
  live: boolean;
  /** 世代号：槽位每次被新的一串占用时换新 */
  stamp: number;
  /** 建这一串时的 update 序号：在结算途中建的（重入）当帧不推进 */
  bornTick: number;
  params: ChainParams;
  /** 伤害模板（抄主弹那一击） */
  weaponUid: number;
  base: number;
  element: Element;
  elementChance: number;
  critMult: number;
  critChance: number;
  forceCrit: boolean;
  knockback: number;
  color: number;
  /** 上一个节点的位置（下一跳的起点） */
  from: THREE.Vector3;
  /** 上一个目标：还活着就跟着它的身体中心走 */
  last: IEnemy | null;
  /** 这一发已经打过的（主弹命中的 + 跳过的） */
  hit: Set<IEnemy>;
  /** 距主弹命中的秒数 */
  age: number;
  /** 已经跳了几下 */
  done: number;
}

const _to = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _probe = new THREE.Vector3();
const _muzzle = new THREE.Vector3();
const _aim = new THREE.Vector3();

export class ArcChain {
  private readonly chains: Chain[] = [];
  private stamp = 0;
  private tick = 0;
  private updating = false;
  /** 正在打的这一发（emit 里的命中扫描还没返回）已经起的那一串 */
  private shotChain: Chain | null = null;
  private shotStamp = 0;
  private inShot = false;
  private readonly blocked: IEnemy[] = [];
  /** 排着的收尾音：还有几秒响（< 0 = 没有）、音高。只留最近的一声——两串电弧的收尾挨不到一起（一发一串，射速 3.2 发 / 秒） */
  private endZapIn = -1;
  private endZapPitch = 1;
  /** 累计：跳了几下 / 收了几次尾（调试 / 测试读） */
  hopsFired = 0;
  endsFired = 0;

  constructor(
    private readonly ctx: GameContext,
    private readonly host: ArsenalHost,
  ) {}

  /** 排着队还没亮的跳数上限（每串按「还剩几跳」算；到点找不到目标的会提前断。调试 / 测试读） */
  get pending(): number {
    let n = 0;
    for (const c of this.chains) if (c.live) n += Math.max(0, c.params.hops - c.done);
    return n;
  }

  /** 正在跳的电弧串数 */
  get active(): number {
    let n = 0;
    for (const c of this.chains) if (c.live) n++;
    return n;
  }

  /** 一发：主弹道照常命中扫描（散布 / 穿透 / 衰减 / 曳光都照常），每命中一名敌人交给 onMainHit 起跳 */
  emit(shot: ArsenalShot): void {
    // 命中回调里万一同步又开了一枪（重入）：各算各的一发
    const prevChain = this.shotChain, prevStamp = this.shotStamp, prevIn = this.inShot;
    this.shotChain = null;
    this.inShot = true;
    try {
      this.host.hitscan(shot, null, (enemy, req, res) => this.onMainHit(shot, enemy, req, res));
    } finally {
      this.shotChain = prevChain;
      this.shotStamp = prevStamp;
      this.inShot = prevIn;
    }
    this.fireFx(shot);
  }

  /** 枪口的分叉电火 + 叠在枪声上的一声电响（枪声本体由 WeaponSystem.feedback 播） */
  private fireFx(shot: ArsenalShot): void {
    const ctx = this.ctx;
    ctx.audio.play('shock_zap', { volume: ARC_CHAIN.FireZapVolume, pitch: ARC_CHAIN.FireZapPitch * (0.96 + Math.random() * 0.08) });
    const ex = fxExtras(ctx);
    if (!ex?.chainMuzzle) return;
    ctx.player.getAimDirection(_aim);
    ex.chainMuzzle(this.host.muzzle(_muzzle), _aim, chainColor(shot.element));
  }

  /**
   * 主弹命中一名敌人：起一串电弧（只排队，不在这里结算——这时还在 Ballistics 的命中循环和 Combat 的伤害结算里面）。
   * 同一发穿透后又打中一个：不另起一串，把起跳点挪到它身上。res = null（没结算）/ 免疫 / 已击杀都照样起跳：电是从它身上窜出去的。
   */
  private onMainHit(shot: ArsenalShot, enemy: IEnemy, req: DamageRequest, _res: DamageResult | null): void {
    const params = shot.R.def.chain;
    if (!params || params.hops <= 0) return;
    const cur = this.shotChain;
    if (cur && cur.live && cur.stamp === this.shotStamp) {
      cur.hit.add(enemy);
      cur.last = enemy;
      enemy.getBodyCenter(cur.from);
      return;
    }
    const c = this.take();
    c.live = true;
    c.stamp = ++this.stamp;
    c.bornTick = this.updating ? this.tick : -1;
    c.params = params;
    c.weaponUid = shot.inst.uid;
    c.base = req.base;
    c.element = shot.element;
    c.elementChance = shot.R.elementChance;
    c.critMult = shot.R.critMult;
    c.critChance = shot.R.critChance;
    c.forceCrit = shot.forceCrit;
    c.knockback = shot.R.def.knockback;
    c.color = chainColor(shot.element);
    c.hit.clear();
    c.hit.add(enemy);
    c.last = enemy;
    enemy.getBodyCenter(c.from);
    c.age = 0;
    c.done = 0;
    if (this.inShot) {
      this.shotChain = c;
      this.shotStamp = c.stamp;
    }
  }

  /** 取一个空槽；没有就新建（不超过 MaxChains），再没有就丢掉最旧那一串剩下的跳 */
  private take(): Chain {
    let oldest: Chain | null = null;
    for (const c of this.chains) {
      if (!c.live) return c;
      if (!oldest || c.stamp < oldest.stamp) oldest = c;
    }
    if (this.chains.length < ARC_CHAIN.MaxChains || !oldest) {
      const c: Chain = {
        live: false, stamp: 0, bornTick: -1, params: null as never, weaponUid: 0, base: 0, element: 'none', elementChance: 0,
        critMult: 2, critChance: 0, forceCrit: false, knockback: 0, color: 0, from: new THREE.Vector3(), last: null, hit: new Set(), age: 0, done: 0,
      };
      this.chains.push(c);
      return c;
    }
    this.release(oldest);
    return oldest;
  }

  private release(c: Chain): void {
    c.live = false;
    c.last = null;
    c.hit.clear();
  }

  /** 每帧（WeaponSystem 的三个出口都会调）：推进排队中的跳。dt ≤ 0（暂停）不走 */
  update(dt: number): void {
    if (!(dt > 0)) return;
    // 排着的收尾音到点就响（先于这一帧的跳：这一帧里才排上的不在当帧走时间）
    if (this.endZapIn >= 0) {
      this.endZapIn -= dt;
      if (this.endZapIn <= 0) {
        this.endZapIn = -1;
        this.ctx.audio.play('shock_zap', { volume: ARC_CHAIN.HopZapVolume, pitch: this.endZapPitch });
      }
    }
    const chains = this.chains;
    if (chains.length === 0) return;
    const tick = ++this.tick;
    const wasUpdating = this.updating;
    this.updating = true;
    try {
      // 按下标走：结算途中新建的串只会占空槽 / 追加在末尾，不会打乱正在走的这一轮
      for (let i = 0; i < chains.length; i++) {
        const c = chains[i];
        if (!c.live || c.bornTick === tick) continue;
        c.age += dt;
        const stamp = c.stamp;
        const due = chainHopsDue(c.params, c.age);
        // 一帧里可能补好几跳（掉帧 / delay 很小）；每跳之后都确认这一串还是自己的（伤害事件里可能已经 clear 或被挤掉）
        while (c.live && c.stamp === stamp && c.done < due) this.hop(c);
      }
    } finally {
      this.updating = wasUpdating;
    }
  }

  /** 跳一下：找目标 → 画电弧 → 结算；之后没得跳了就当场收尾 */
  private hop(c: Chain): void {
    const ctx = this.ctx;
    const p = c.params;
    // 起点跟着上一个目标走（它还活着的话；死了就停在它倒下的位置）
    if (c.last && c.last.alive) c.last.getBodyCenter(c.from);
    const next = this.findNext(c);
    if (!next) {
      // 到点了却没有可跳的（刚才还有、这 45 ms 里没了）：悄悄断掉
      this.release(c);
      return;
    }
    const n = ++c.done;
    next.getBodyCenter(_to);
    _dir.subVectors(_to, c.from);
    const len = _dir.length();
    if (len > 1e-5) _dir.multiplyScalar(1 / len);
    else _dir.set(0, 1, 0);
    const mult = chainHopMult(p, n);
    // 和主弹同一份伤害模板：元素几率不打折、照常掷暴击；深度 1 + 'chain'（雷殛照常叠层，但不再触发词条效果、不再弹射）
    const req: DamageRequest = {
      base: c.base * mult,
      element: c.element,
      source: 'weapon',
      elementChance: c.elementChance,
      critMult: c.critMult,
      weaponUid: c.weaponUid,
      point: _to.clone(),
      direction: _dir.clone(),
      knockback: c.knockback * mult,
      procDepth: 1,
      tags: ['chain'],
    };
    if (c.forceCrit || (c.critChance > 0 && this.host.rand() < c.critChance)) req.forceCrit = true;

    const ex = fxExtras(ctx);
    ex?.chainHop?.(c.from, _to, c.color, n);
    ctx.audio.play('shock_zap', { volume: ARC_CHAIN.HopZapVolume * Math.pow(ARC_CHAIN.HopZapFade, n - 1), pitch: chainZapPitch(n) });

    // 先把这一串的状态推到「已经跳到 next」，再结算：伤害事件里同步发生什么（换关、又开一枪）都不会让这一跳重复
    c.hit.add(next);
    c.last = next;
    c.from.copy(_to);
    this.hopsFired++;
    // 这一跳之后还有没有得跳：跳满了、或者此刻周围已经没有没打过的——当场收尾，电环和最后一道电弧一起亮
    const ended = n >= p.hops || !this.findNext(c);
    if (ended) {
      ex?.chainEnd?.(_to, c.color);
      // 收尾音不在这儿播：和上面那一声同一刻、同一个密集音，一定被吞（见 EndZapDelay）
      this.endZapIn = ARC_CHAIN.EndZapDelay;
      this.endZapPitch = chainZapPitch(n) * ARC_CHAIN.EndZapStep;
      this.endsFired++;
      this.release(c);
    }
    ctx.combat.damageEnemy(next, req);
  }

  /** 离上一个节点最近的、这一发没打过、看得见的敌人；最近的被墙挡住就再试几个次近的 */
  private findNext(c: Chain): IEnemy | null {
    const ctx = this.ctx;
    const hit = c.hit;
    const blocked = this.blocked;
    let found: IEnemy | null = null;
    for (let t = 0; t <= ARC_CHAIN.LineTries; t++) {
      const e = ctx.enemies.nearest(c.from, c.params.range, hit);
      if (!e || !e.alive) break;
      if (!ARC_CHAIN.NeedLine || !ctx.world.segmentBlocked(c.from, e.getBodyCenter(_probe))) {
        found = e;
        break;
      }
      // 暂时当它「打过了」，好让 nearest 给出下一个近的；出循环后还回去（换个位置起跳时它也许就看得见了）
      hit.add(e);
      blocked.push(e);
    }
    for (let i = 0; i < blocked.length; i++) hit.delete(blocked[i]);
    blocked.length = 0;
    return found;
  }

  /** 换关 / 回菜单：丢掉排队中的跳 */
  clear(): void {
    for (const c of this.chains) this.release(c);
    this.shotChain = null;
    this.endZapIn = -1;
  }
}
