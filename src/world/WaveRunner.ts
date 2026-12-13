/**
 * Role-aware arrivals with a complete ground warning at the final safe station.
 * Failed selections wait; they never become a centre/nearest-point spawn.
 *
 * 场景文档（level.json，原 Unity 场景）的据点（{@link SpawnRegion.site}）照 Unity EncounterSite.StartWave / Tick + SpawnStations.Pick 走：
 *   · 开波：条目 lane ≥ 0 代替轮换、holdBack 留一只晚 2.5 s 走侧翼、同一条目第 k 只晚 k × stagger（EncounterSite.cs:398-422）；
 *   · 选点（SpawnStations.Pick / Score / Safe，见 pickSitePoint）：按出场方式筛站位（ModeFor / Accepts）、每个站位外 spread 处一圈 6 个散开点
 *     （各自打分、比中心低 0.3）、冲锋型单独的距离带和方向权重（ProfileOf(role, charger)）、理想方向的偏角按文档是否镜像反转、
 *     打散 / 辅助贴前排读场地级 6 s 的 recent 列表、候选吸附到导航网格（2.5 m，高台 1.5 m 且不掉到台下）、每次最多算 10 条路、
 *     不查场地半径、不把场地中心当候选（一个站位都没有才用）、兜底在场地高度上沿理想方向 / 整圆随机（rand(0.25, 1) × arenaRadius）；
 *     出生距离带：条目自己的优先，卡住 2 s 放宽、6 s 接受走不到底（含不连通）的路（QueryFor / Reachable）；
 *   · 全场在场上限（含本场地正在预警的，maxAlive）；
 *   · 出场：按站位的 entry / dropFrom / gate 定生成点和入场动作（ResolvePresent / Spawn），预告时长按出场方式（SpawnModes.cueTime；跃下 0.05 s、不画圈）。
 * 选点时机照网页：开波就预选一批（Unity 到 warnAt 才选）。白盒手写的场地（没有 site）和首领照旧。
 * 这一轮没做：埋伏预生成 / 休眠 / 苏醒（埋伏站位上的照现身出生）、增援门开门（带 gateDoor 的站位在门外集结点出生，见 resolvePresent）、
 * 各方式专属的预告声光（统一画地面出生圈）、出生朝向（SpawnOptions 没有朝向）、跳过显形溶解。
 */
import * as THREE from 'three';
import type { AnchorRole, ArenaInfo, ArenaSpawnAnchor, EnemyPlacement, GameContext, IEnemy, WaveEntry, WavePlan } from '../core/types';
import { getEnemyDef } from '../enemies/Registry';
import { LAVA_SWIMMERS, acceptsMode, cueTime, enterSiteSpawn, spawnModeFor, spawnModeOf, spawnReachPath } from './SpawnModes';
import type { SpawnMode } from './SpawnModes';
import type { FightSite } from './WhiteboxEncounters';

/**
 * 算进遭遇的活怪数：游荡的怪（SpawnOptions.ambient，4-1 满图巡游的穷奇）不算——它活着不该挡住开打、清场、下一波和买东西。
 * 测试桩没有 list 时退回 aliveCount
 */
function fightAlive(enemies: { readonly list?: readonly { alive: boolean; ambient?: boolean }[]; aliveCount?(): number } | undefined): number {
  const list = enemies?.list;
  if (!list) return enemies?.aliveCount?.() ?? 0;
  let n = 0;
  for (const e of list) if (e.alive && !e.ambient) n++;
  return n;
}

const WARN_LEAD = .8;
export const BOSS_LEAD = 1;
const MIN_SPAWN_DIST = 10;
const MAX_ALIVE = 10;
const WARN_COLOR = 0xff4a3a, ELITE_COLOR = 0xffc233, BOSS_COLOR = 0xc0182e;
const PROFILE: Record<EnemyPlacement, { min: number; max: number; angle: number }> = {
  assault: { min: 10, max: 16, angle: 0 }, flank: { min: 10, max: 19, angle: Math.PI / 2 },
  ranged: { min: 12, max: 21, angle: .45 }, precision: { min: 18, max: 30, angle: .55 },
  artillery: { min: 18, max: 27, angle: .2 }, support: { min: 13, max: 21, angle: .15 },
};
/** 站位角色的默认到场延迟（Unity SpawnStations.DefaultArrival，SpawnStations.cs:58-66；测试对照 Unity 冻结规格） */
export const DEFAULT_ARRIVAL: Readonly<Record<EnemyPlacement, number>> = { assault: 0, ranged: .2, support: .6, flank: .85, precision: .9, artillery: 1.2 };
/** Unity EncounterSite 常量（EncounterSite.cs:167）：留作侧翼的那只晚到的秒数；选不到点 / 超在场上限后多久再试 */
const HOLD_BACK_DELAY = 2.5, RETRY_DELAY = .25;
/** Unity EncounterSite.QueryFor（EncounterSite.cs:573-588）：卡住 2 s 后距离带放宽到 min(6, 下限) – max(48, 上限)，卡住 6 s 后接受走不到底的路 */
const WIDEN_AFTER = 2, WIDE_MIN = 6, WIDE_MAX = 48, PARTIAL_AFTER = 6;
/** 可达性检查的终点：玩家 6 m 内最近的导航点（Unity SpawnStations.Reachable：NavMesh.SamplePosition(player, 6)） */
const REACH_GOAL_SNAP = 6;
/** 场地编排缺省（Unity EncounterSpec.cs:163-167）：在场上限 10、距离带 10–36、同条目相邻两只间隔 0.18 s */
const SITE_MAX_ALIVE = 10, SITE_MIN_DIST = 10, SITE_MAX_DIST = 36, SITE_STAGGER = .18;
/** 散开半径不超过它就只用站位本身（Unity SpawnStations.Pick：spread <= 0.05 不散） */
const MIN_SPREAD = .05;
/** 一圈散开点的个数与相对站位中心的扣分（Unity SpawnStations.Pick：6 个、从朝玩家方向转开 30° 起每 60° 一个、−0.3） */
const SPREAD_RING = 6, SPREAD_PENALTY = .3;
/** 高台站位的散点不能落到台下（Unity SpawnStations.Safe：吸附后高差 ≤ 1.2 m） */
const ELEVATED_DROP = 1.2;
/** 候选点吸附导航网格的半径（Unity SpawnStations.Safe：NavMesh.SamplePosition(p, elevated ? 1.5 : 2.5)），吸附前距离带先放宽 2.5 m 粗筛 */
const SNAP_GROUND = 2.5, SNAP_ELEVATED = 1.5, COARSE_BAND = 2.5;
/** 冲锋型不管角色一律用的距离带 / 偏角（Unity SpawnStations.ProfileOf(role, charger)：16–26 m、0），方向分权重 ×2.4（Score） */
const CHARGER_PROFILE = { min: 16, max: 26, angle: 0 } as const;
const DIRECTION_WEIGHT = 1.2, CHARGER_DIRECTION_WEIGHT = 2.4;
/** 离场地中心 0.5 m 以内的点不算方向分（Unity SpawnStations.Score：off.sqrMagnitude > 0.25） */
const DIRECTION_MIN_OFFSET_SQ = .25;
/** 场地级 recent 列表（Unity EncounterSite.recent）：保留 6 s；2.5 s 内用过的点 0.75 m 内 −1.5，4 s 内的同伴 4 m 内按距离扣 */
const RECENT_TTL = 6, RECENT_USED_AGE = 2.5, RECENT_USED_DIST = .75, RECENT_CROWD_AGE = 4, RECENT_CROWD_DIST = 4;
/** 每次选点最多算几条路（Unity SpawnStations.MaxPathsPerPick：大地形上一条路不便宜，没选到 0.25 s 后再来） */
const SITE_PATH_BUDGET = 10;
/** 兜底随机找点（Unity SpawnStations.Pick）：共 24 次，前 14 次沿理想方向 ±0.65 rad、半径 rand(0.25, 1) × arenaRadius，后面在整圆里 */
const FALLBACK_TRIES = 24, FALLBACK_AIMED = 14, FALLBACK_SWING = .65, FALLBACK_MIN_RADIUS = .25;
/** 据点跃下的预告（Unity EncounterSite.Warn：Drop 只给 0.05 s、没有地面圈，露头 0.6 s 算在 SpawnEntrance 里） */
const DROP_LEAD = .05;
/** 飞临没给入场点：从站位往场地外侧 22 m、高 14 m 处飞来（Unity EncounterSite.ResolvePresent，EncounterSite.cs:632-642） */
const FLY_OUT = 22, FLY_UP = 14;
/** 熔岩爬出没摆冒出点：在站位 8 m 内找熔岩，冒出点再往熔岩里推 2.5 m（Unity EncounterSite.ResolvePresent，EncounterSite.cs:624-628） */
const LAVA_SEARCH = 8, LAVA_PUSH = 2.5;

function defaultPlacement(id: string): EnemyPlacement {
  if (id === 'bomber') return 'flank';
  if (id === 'marksman') return 'precision';
  if (id === 'mortar') return 'artillery';
  if (id === 'shaman') return 'support';
  return id === 'archer' || id === 'wisp' ? 'ranged' : 'assault';
}
/** 条目的到场延迟：< 0 = 按站位角色默认（Unity WaveEntry.arrivalDelay = -1 → SpawnStations.DefaultArrival）；没写 / 非数 = 0（网页旧编制的语义不变） */
export function resolveArrivalDelay(delay: number | undefined, placement: EnemyPlacement): number {
  if (delay === undefined || !Number.isFinite(delay)) return 0;
  return delay < 0 ? DEFAULT_ARRIVAL[placement] : delay;
}
/** 条目自己的出生距离带（Unity WaveEntry.OwnDistance / Distance，EncounterSpec.cs:36-52）：max > 0 才算写了；没写返回 0 / 0 = 用场地的 */
function ownBand(e: WaveEntry): { min: number; max: number } {
  const max = e.maxPlayerDistance ?? 0;
  if (!Number.isFinite(max) || max <= 0) return { min: 0, max: 0 };
  const min = Math.max(0, Number.isFinite(e.minPlayerDistance) ? e.minPlayerDistance! : 0);
  return { min, max: Math.max(max, min, .01) };
}
const finiteOr = (value: number | undefined, fallback: number): number => value !== undefined && Number.isFinite(value) ? value : fallback;
/** 适合高台站位的俯射角色（Unity SpawnStations.RaisedRole）：远程 / 狙击 / 炮手 */
export function raisedRole(role: EnemyPlacement): boolean {
  return role === 'ranged' || role === 'precision' || role === 'artillery';
}
/**
 * 锚点加分（Unity SpawnStations.AnchorBonus）：锚点角色对 +8、不对 −3（Auto 锚点不加不减）；同 lane +2；
 * 高台锚点对俯射角色 +3、其它角色 −1.5
 */
export function anchorBonus(anchorRole: AnchorRole, anchorLane: number, elevated: boolean, role: EnemyPlacement, lane: number): number {
  let s = 0;
  if (anchorRole !== 'auto') s += anchorRole === role ? 8 : -3;
  if (anchorLane === lane) s += 2;
  if (elevated) s += raisedRole(role) ? 3 : -1.5;
  return s;
}
export function isBossId(id: string): boolean {
  const def = getEnemyDef(id);
  return def ? def.isBoss === true : id.startsWith('boss_');
}
interface PendingSpawn {
  warnAt: number; at: number; warned: boolean; id: string; elite: boolean;
  /** 冲到远程预警圈时只补选一次，避免追着预警跑导致波次不结束。 */
  repositioned?: boolean;
  affix: string | undefined; boss: boolean; pos: THREE.Vector3 | null;
  placement: EnemyPlacement; lane: number; arrivalDelay: number; spaceBlocked: boolean; cancelWarning?: () => void;
  /** 条目要的出场方式（WaveEntry.via；白盒场地恒为现身） */
  mode: SpawnMode;
  /** 条目自己的出生距离带（max > 0 才算写了，否则用场地的） */
  minDist: number; maxDist: number;
  /** 第一次选不到点的时刻，-1 = 没卡住（Unity Pending.blockedSince：卡久了放宽距离带）；选上后不清，复检沿用同样的放宽 */
  blockedSince: number;
  /** 选中的站位（兜底随机点 / 场地中心为 null）和它是不是高台 */
  anchor: ArenaSpawnAnchor | null; elevated: boolean;
  /** 实际出场方式与起点（Unity Pending.present / aux）：熔岩冒出点、飞临入场点、跃下起跳点、增援门门后出生点；现身为 null */
  present: SpawnMode; aux: THREE.Vector3 | null;
}
interface Selected { pos: THREE.Vector3; placement: EnemyPlacement; backline?: boolean }
/** 场景据点最近选过的点（Unity SpawnStations.Recent：每次 Choose 成功记一笔，跨波、跨重选都算，6 s 后删） */
interface Recent extends Selected { time: number }
interface Station { point: THREE.Vector3; anchor: ArenaSpawnAnchor | null; elevated: boolean }
interface SiteCandidate { point: THREE.Vector3; anchor: ArenaSpawnAnchor | null; elevated: boolean; score: number }
type Profile = { readonly min: number; readonly max: number; readonly angle: number };
type Mob = Pick<PendingSpawn, 'id' | 'elite' | 'affix' | 'placement' | 'arrivalDelay' | 'boss' | 'mode' | 'minDist' | 'maxDist'> & {
  /** 场景据点开波时按条目顺序定好的 lane 和相对开波的出场时刻（白盒场地没有：照旧在排序后轮换、全波累计随机间隔） */
  lane?: number; delay?: number;
};
export type WaveStartHandler = (index: number, total: number, hasBoss: boolean) => void;
export interface SpawnRegion {
  center: THREE.Vector3; minRadius: number; maxRadius: number; minPlayerDistance: number;
  /** A route encounter may supply its own stations instead of the altar's. */
  anchors?: ArenaInfo['spawnAnchors'];
  /** Authored rooms may be concave; a radius alone can cross a separating wall. */
  contains?: (point: THREE.Vector3, halfWidth: number) => boolean;
  /** 场景文档据点的场地级编排（WhiteboxFight.site）：有它就走 Unity 的站位 / 出场规则（见文件头），白盒场地没有 */
  site?: SpawnSite;
  /** 熔岩查询（熔岩爬出用；StageDirector 从场景视图的机关系统 MechanismSystem.lava 接）：没接时没摆冒出点的熔岩站位按现身、起跳高度按冒出点自己的 */
  lava?: SiteLava;
}
/**
 * 据点选点用的场地参数：WhiteboxFight.site（FightSite）+ 坐标来源。UnitySceneAdapter 建 site 时写 mirrored；
 * 手搭的 site（测试、白盒）没有 = 不镜像
 */
export type SpawnSite = FightSite & {
  /**
   * 文档坐标是 Unity 场景 x 取反来的（level.json、高原 4-1 的 play.json）。Unity SpawnStations.Desired 用 AngleAxis(+θ·sign) 转，
   * heading 增大；x 取反后 heading 反号，所以要反着转（axis − θ·sign）才偏到 Unity 的那一侧（spawn-stations-and-modes.md §2.7）。
   * 网页原生编的文档（第一章重做版 desert/redo）照网页一直以来的 +θ
   */
  mirrored?: boolean;
};
/** 据点刷怪要的熔岩查询（world/mechanisms/Lava.ts 的 LavaField 结构上满足） */
export interface SiteLava {
  /** Unity LavaField.NearestLava：from 起 maxDist 内最近的熔岩点；没有返回 null */
  nearestLava(from: THREE.Vector3, maxDist: number): { lava: { x: number; y: number; z: number } } | null;
  /** Unity LavaField.TrySurfaceHeight：p 的 XZ 上方熔岩面的高度；不在熔岩里返回 NaN */
  surfaceHeight(p: { x: number; y: number; z: number }): number;
}
export class WaveRunner {
  readonly waves: readonly WavePlan[];
  current = -1;
  lastActivity = 0;
  private next = 0;
  private nextAt: number;
  private pending: PendingSpawn[] = [];
  private used = new Map<string, number>();
  /** 场景据点最近选过的点（Unity EncounterSite.recent；白盒场地用开波那一批的 selected + used） */
  private recent: Recent[] = [];
  /** 这次场景据点选点还能算几条路（Unity SpawnStations.pathBudget）；不在选点里（预警 / 出生前复检）不限 */
  private reachBudget = Infinity;
  private readonly path: THREE.Vector3[] = [];
  private readonly eye = new THREE.Vector3();
  private readonly target = new THREE.Vector3();
  private readonly goal = new THREE.Vector3();

  constructor(
    private readonly ctx: GameContext, private readonly arena: ArenaInfo, waves: WavePlan[],
    firstAt: number, private readonly bossPoint: THREE.Vector3, private readonly onWaveStart: WaveStartHandler,
    private readonly spawnRegion?: SpawnRegion,
  ) { this.waves = waves; this.nextAt = firstAt; }

  get allStarted(): boolean { return this.next >= this.waves.length; }
  get done(): boolean { return this.allStarted && this.pending.length === 0; }
  /** Only failed station selection counts; scheduled arrivals and active warnings do not. */
  get waitingForSpace(): boolean { return this.pending.some(p => p.spaceBlocked); }
  /**
   * 停住了：没有排队待刷的，也不在给下一波倒计时——要么全刷完了，要么在等场上剩到 triggerRemaining 只才开下一波。
   * 后一种碰上打不着的怪（掉进别的导航岛、卡在高处）就成了死局，防卡关按它判残敌（StageDirector.antiStuck）
   */
  get stalled(): boolean { return this.pending.length === 0 && (this.done || Number.isNaN(this.nextAt)); }
  cancel(): void {
    this.next = this.waves.length;
    for (const p of this.pending) p.cancelWarning?.();
    this.pending.length = 0;
  }
  update(t: number): void {
    const ctx = this.ctx, site = this.spawnRegion?.site;
    // Unity EncounterSite.Tick:518：recent 删掉超过 6 s 的
    if (this.recent.length > 0) this.recent = this.recent.filter(r => t - r.time <= RECENT_TTL);
    if (this.next < this.waves.length) {
      if (Number.isNaN(this.nextAt) && this.pending.length === 0) {
        const w = this.waves[this.next];
        if (fightAlive(ctx.enemies) <= Math.max(0, w.triggerRemaining ?? 0)) this.nextAt = t + Math.max(0, w.delay ?? 1.2);
      }
      if (t >= this.nextAt) this.startWave(t);
    }
    // 场景据点的全场上限要数上本场地正在预警的（Unity EncounterSite.Tick:461-463）
    let warning = 0;
    if (site) for (const p of this.pending) if (p.warned) warning++;
    const cap = site ? Math.max(1, finiteOr(site.maxAlive, SITE_MAX_ALIVE)) : MAX_ALIVE;
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      if (t < p.warnAt) continue;
      if (site) {
        // Unity EncounterSite.Tick:469-473：场上活着的 + 本场地正在预警的 ≥ max(1, maxAlive) 时这一只 0.25 s 后再试；已经在预警的不撤
        if (!p.boss && !p.warned && fightAlive(ctx.enemies) + warning >= cap) { p.spaceBlocked = false; p.warnAt = t + RETRY_DELAY; p.at = p.warnAt + this.lead(p); continue; }
      } else if (!p.boss && fightAlive(ctx.enemies) >= cap) { p.spaceBlocked = false; this.defer(p, t); continue; }
      if (!p.warned) {
        if ((!p.boss || this.spawnRegion?.contains) && (!p.pos || !this.pointSafe(p.pos, p, t) || this.tooClose(p))) this.choose(p, t);
        if (!p.pos) { p.spaceBlocked = true; if (p.blockedSince < 0) p.blockedSince = t; this.defer(p, t); continue; }
        // 网页差异：选上了也不清卡住计时（Unity 这里清成 -1）。Unity 预警结束的复检回到严格的距离带，放宽后才选上的点永远过不了复检，
        // 玩家站着不动时会一直换点重新预警；这里复检沿用选点时的放宽，出生后整条 pending 就删了
        p.spaceBlocked = false;
        p.warned = true; warning++;
        // A slow frame may cross warnAt and at. Actual on-screen lead remains full (per spawn mode: SpawnModes.cueTime).
        p.at = t + this.lead(p);
        // 据点跃下没有地面圈（Unity EncounterSite.Warn：Drop 直接 0.05 s 后生成到墙头）
        if (p.present !== 'drop') {
          const cancel = ctx.fx.groundWarning(this.cuePoint(p), p.boss ? 3.4 : 1.2, p.at - t, p.boss ? BOSS_COLOR : p.elite ? ELITE_COLOR : WARN_COLOR);
          if (typeof cancel === 'function') p.cancelWarning = cancel;
        }
        if (p.boss) { ctx.audio.play('telegraph', { position: p.pos }); ctx.fx.shake(.25, 1); }
      }
      if (t < p.at) continue;
      if ((!p.boss || this.spawnRegion?.contains) && (!p.pos || !this.pointSafe(p.pos, p, t))) {
        p.cancelWarning?.(); p.cancelWarning = undefined; p.warned = false; warning--;
        this.choose(p, t);
        p.spaceBlocked = !p.pos;
        if (!p.pos && p.blockedSince < 0) p.blockedSince = t;
        p.warnAt = t + (p.pos ? 0 : RETRY_DELAY); p.at = p.warnAt + this.lead(p);
        continue;
      }
      if (!p.repositioned && p.pos && this.tooClose(p)) {
        p.repositioned = true;
        const alternative = this.pickPoint(p, t);
        const player = ctx.player.position;
        const distance = (q: THREE.Vector3) => Math.hypot(q.x - player.x, q.z - player.z);
        if (alternative && distance(alternative.point) > distance(p.pos) + 4) {
          p.cancelWarning?.(); p.cancelWarning = undefined; p.warned = false; warning--;
          this.setStation(p, alternative, t);
          p.warnAt = t;
          continue;
        }
      }
      const last = this.pending.pop();
      if (last && last !== p) this.pending[i] = last;
      p.cancelWarning?.(); warning--;
      if (p.pos) this.spawn(p, t);
    }
  }
  /**
   * 预告时长：首领 1 s；其余按实际出场方式（现身 0.8 s，余烬 / 熔岩 / 增援门 / 飞临按 SpawnCues）。
   * 据点跃下照 Unity EncounterSite.Warn 只给 0.05 s——SpawnModes.cueTime 的 0.8 s 是游荡怪导演入场点的（Unity CombatDirector.CueTime 落到 WarnTime），这里不共用
   */
  private lead(p: PendingSpawn): number {
    if (p.boss) return BOSS_LEAD;
    if (this.spawnRegion?.site?.authoredLanes) return 1.2;
    if (p.present === 'appear') return WARN_LEAD;
    return p.present === 'drop' ? DROP_LEAD : cueTime(p.present);
  }
  private defer(p: PendingSpawn, t: number): void {
    p.cancelWarning?.(); p.cancelWarning = undefined; p.warned = false;
    p.warnAt = t + RETRY_DELAY; p.at = p.warnAt + this.lead(p);
  }
  /** 出生圈画在敌人冒出来的地方：熔岩爬出在熔岩里的冒出点、增援门在门后（带门的在集结点）；飞临画在落点（专属声光还没做），跃下不画 */
  private cuePoint(p: PendingSpawn): THREE.Vector3 {
    return p.aux && (p.present === 'lavaCrawl' || p.present === 'gate') ? p.aux : p.pos!;
  }
  private spawn(p: PendingSpawn, t: number): void {
    this.lastActivity = t;
    let enemy: IEnemy | null = null;
    // 生成点（Unity EncounterSite.Spawn:663-672）：熔岩爬出生在熔岩里的冒出点、增援门生在门后；飞临 / 跃下先生在站位，再由入场动作挪到起点
    try { enemy = this.ctx.enemies.spawn(p.id, { position: this.cuePoint(p), elite: p.elite || undefined, affix: p.affix, level: this.ctx.run.difficulty }); }
    catch (err) { console.error('[WaveRunner] spawn failed', p.id, err); }
    if (!enemy || p.present === 'appear' || !p.pos) return;
    try { enterSiteSpawn(this.ctx, enemy, p.id, p.present, p.aux ?? p.pos, p.pos); }
    catch (err) { console.error('[WaveRunner] entrance failed', p.id, err); }
  }
  private stations(): readonly ArenaSpawnAnchor[] { return this.spawnRegion?.anchors ?? this.arena.spawnAnchors ?? []; }
  /** 这一只走不走场景据点的规则：有 site 的场地、首领除外（首领照旧在首领点出生，按原规则复检） */
  private siteFor(p: Pick<PendingSpawn, 'boss'>): FightSite | undefined { return p.boss ? undefined : this.spawnRegion?.site; }
  private startWave(t: number): void {
    const index = this.next++, w = this.waves[index], rng = this.ctx.rng, site = this.spawnRegion?.site;
    this.current = index; this.nextAt = NaN; this.lastActivity = t;
    const anchors = this.stations();
    // Unity EncounterSite.CollectLanes：场地全部站位的 lane 去重升序；主 lane 按波次轮换，侧翼走相邻的两条
    const lanes = [...new Set(anchors.map(a => a.lane))].sort((a, b) => a - b);
    const base = index % Math.max(1, lanes.length), selected: Selected[] = [];
    let flank = 0;
    const flankLane = (): number => lanes[(base + 1 + flank++ % 2) % Math.max(1, lanes.length)] ?? 1;
    const stagger = site ? Math.max(0, finiteOr(site.stagger, SITE_STAGGER)) : 0;
    const mobs: Mob[] = [];
    for (const e of w.entries) {
      const count = Number.isFinite(e.count) ? Math.max(0, Math.floor(e.count)) : 0;
      if (count === 0) continue;
      const def = getEnemyDef(e.enemyId);
      // 条目没写角色（Unity StationRole.Auto）按敌人定义的站位（Unity SpawnStations.Resolve → EnemyDef.placementRole），网页旧敌人按 id 表
      const placement: EnemyPlacement = e.placement ?? def?.placement ?? defaultPlacement(e.enemyId);
      const arrivalDelay = resolveArrivalDelay(e.arrivalDelay, placement), boss = isBossId(e.enemyId);
      const common = { id: e.enemyId, elite: !!e.elite, affix: e.affix, arrivalDelay, boss };
      if (!site) {
        for (let k = 0; k < count; k++) mobs.push({ ...common, placement, mode: 'appear', minDist: 0, maxDist: 0 });
        continue;
      }
      // Unity EncounterSite.StartWave（EncounterSite.cs:398-422）：近战成群（≥ 3 只、非精英、Melee）的 holdBack 条目，最后一只晚 2.5 s、走侧翼
      const hold = e.holdBack === true && !e.elite && count >= 3 && def?.role === 'melee';
      const mode = spawnModeOf(e.via), band = ownBand(e);
      for (let k = 0; k < count; k++) {
        const late = hold && k === count - 1, role: EnemyPlacement = late ? 'flank' : placement;
        const lane = e.lane !== undefined && Number.isFinite(e.lane) && e.lane >= 0 ? e.lane : role === 'flank' ? flankLane() : (lanes[base] ?? 0);
        mobs.push({ ...common, placement: role, mode, minDist: band.min, maxDist: band.max, lane,
          delay: arrivalDelay + k * stagger + (late ? HOLD_BACK_DELAY : 0) });
      }
    }
    // Shuffle ties only; tactical stations and intentional arrival delays survive.
    rng.shuffle(mobs); mobs.sort((a, b) => Number(b.boss) - Number(a.boss) || (a.delay ?? a.arrivalDelay) - (b.delay ?? b.arrivalDelay));
    let off = 0, bosses = 0;
    for (const m of mobs) {
      const lane = m.lane ?? (m.placement === 'flank' ? flankLane() : (lanes[base] ?? 0));
      const warnAt = t + off + (m.delay ?? m.arrivalDelay);
      const p: PendingSpawn = { ...m, lane, warnAt, at: warnAt, warned: false, pos: null, spaceBlocked: false,
        blockedSince: -1, anchor: null, elevated: false, present: 'appear', aux: null };
      if (m.boss) {
        p.pos = this.bossPoint.clone();
        if (bosses++ > 0) { p.pos.x += Math.sin(bosses * 2.4) * 5; p.pos.z += Math.cos(bosses * 2.4) * 5; this.ctx.nav.nearestWalkable(p.pos, p.pos); }
      } else this.choose(p, t, selected);
      if (p.pos && !m.boss) selected.push({ pos: p.pos, placement: m.placement, backline: !!getEnemyDef(m.id)?.standoff });
      p.at = warnAt + this.lead(p);
      this.pending.push(p);
      // 场景据点：同一条目的间隔已在 delay 里（k × stagger），条目之间不再加随机间隔
      off += m.boss ? BOSS_LEAD * .6 : site ? 0 : rng.range(.1, .3);
    }
    this.onWaveStart(index, this.waves.length, bosses > 0);
  }

  /**
   * 出生距离带（Unity EncounterSite.QueryFor，EncounterSite.cs:573-588）：条目自己写了就用条目的，否则用场地的；
   * 卡住超过 2 s 放宽到 min(6, 下限) – max(48, 上限)，超过 6 s 接受走不到底的路
   */
  private band(p: PendingSpawn, site: FightSite, t: number): { min: number; max: number; partialOk: boolean } {
    const stalled = p.blockedSince < 0 ? 0 : t - p.blockedSince, wide = stalled > WIDEN_AFTER;
    let min: number, max: number;
    if (p.maxDist > 0) { min = p.minDist; max = p.maxDist; }
    else {
      min = Math.max(0, finiteOr(site.minPlayerDistance, SITE_MIN_DIST));
      max = Math.max(min, finiteOr(site.maxPlayerDistance, SITE_MAX_DIST));
    }
    if (site.authoredLanes) return { min, max, partialOk: false };
    return { min: wide ? Math.min(WIDE_MIN, min) : min, max: wide ? Math.max(WIDE_MAX, max) : max, partialOk: stalled > PARTIAL_AFTER };
  }
  /** Same full safety test for initial selection, warning and actual arrival. */
  private pointSafe(point: THREE.Vector3, enemy: PendingSpawn, t: number): boolean {
    if (!Number.isFinite(point.x + point.y + point.z)) return false;
    // Raised stations stand on a stair-served deck top; everything else is on the arena floor.
    // Unity open terrain has no single floor height (1-4's spring bed sits 16 m below the spawn mesa): no deck test there,
    // the navmesh walkability + path checks below decide.
    const raised = !this.arena.openTerrain && Math.abs(point.y - this.arena.floorY) > .1;
    if (raised && !this.ctx.nav.platformAt?.(point)) return false;
    // Bodies scaled up with their art (def.scale, e.g. the 1.8x scorpion) reserve their real size, like EnemyBase.
    const def = getEnemyDef(enemy.id), scale = ((def as { scale?: number } | undefined)?.scale ?? 1) * (enemy.elite ? 1.25 : 1);
    // NavGrid's player-sized foot is narrower than shields and elite bodies.
    // Reserve the full enemy radius plus clearance, rather than its .85 movement collider.
    const bodyRadius = (def?.radius ?? .9) * scale;
    const halfW = bodyRadius + .15, height = (def?.height ?? 2.5) * scale + .1;
    const P = this.ctx.player.position, region = this.spawnRegion, site = this.siteFor(enemy);
    const distance = Math.hypot(point.x - P.x, point.z - P.z);
    let partialOk = false;
    if (site) {
      // 在导航吸附之后校验完整体型，换线、散开和等待重选也不能把大怪塞回门廊或台阶。
      const court = site.largeGround;
      if (court !== undefined && !def?.flying && (def?.charger || def?.needsCourt || bodyRadius >= 1)) {
        if (!court || Math.abs(point.y - site.y) > .12) return false;
        const turn = halfW + 1.4;
        if (Math.abs(point.x - court.x) + turn > court.w / 2 || Math.abs(point.z - court.z) + turn > court.d / 2) return false;
      }
      // 场景据点：离玩家要在出生距离带里（Unity SpawnStations.Safe；网页不吸附导航网格，直接按严格的带判）
      const band = this.band(enemy, site, t);
      if (distance < band.min || distance > band.max) return false;
      partialOk = band.partialOk;
    } else if (distance < Math.max(MIN_SPAWN_DIST, region?.minPlayerDistance ?? 0)) return false;
    const edge = Math.max(.8, halfW);
    if (point.x < this.arena.minX + edge || point.x > this.arena.maxX - edge || point.z < this.arena.minZ + edge || point.z > this.arena.maxZ - edge) return false;
    // 场景据点不查场地半径和房间轮廓：Unity SpawnStations.Safe 不查（83 个站位在 arenaRadius 外，查了永远选不到）
    if (region && !site) {
      const d = Math.hypot(point.x - region.center.x, point.z - region.center.z);
      if (d < region.minRadius || d > region.maxRadius) return false;
      if (region.contains && !region.contains(point, halfW)) return false;
    }
    // The ground grid marks decks blocked; a deck station's walkability is its platform test above.
    if (!raised && !this.ctx.nav.isWalkable(point.x, point.z)) return false;
    if (typeof this.ctx.world.overlapsBody === 'function' && this.ctx.world.overlapsBody(point.x, point.y, point.z, halfW, height)) return false;
    // The real NavGrid can return a path ending in the nearest reachable cell.
    // Merely returning true must not permit a spawn in an isolated component (unless a scene site has been stuck for 6 s: partialOk).
    if (typeof this.ctx.nav.findPath === 'function') {
      this.path.length = 0;
      if (site) {
        // 场景据点照 Unity SpawnStations.Reachable（SpawnStations.cs:343-350）：从站位往玩家寻路——单向的「台上跳下」导航连接（3-2 吊臂）只在这个方向算数；
        // 终点是玩家 6 m 内最近的导航点（NavMesh.SamplePosition(player, 6)：玩家站在箱子上 / 跳在半空），没有就用玩家本身；区域按 WalkerFilter（全部区域）
        // 选点时每算一条路扣一次预算（Unity SpawnStations.Reachable 开头 pathBudget--）
        this.reachBudget--;
        const goal = this.goal;
        if (!(typeof this.ctx.nav.nearestWalkable === 'function' && this.ctx.nav.nearestWalkable(P, goal) && goal.distanceTo(P) <= REACH_GOAL_SNAP)) goal.copy(P);
        // 卡住 6 s 后接受走不到底的路（Unity PathPartial）。Unity 终点在不连通的岛上时 CalculatePath 仍返回 true、状态 Partial；
        // 网页 UnityNavMesh 不连通直接返回 false（只给起点），所以 partialOk 时「没连通」也当 Partial 收下
        const found = spawnReachPath(this.ctx.nav, point, goal, this.path);
        if (!found) return partialOk;
        const end = this.path[this.path.length - 1] ?? point;
        if (!partialOk && Math.hypot(end.x - goal.x, end.z - goal.z) > .15) return false;
      } else {
        if (!spawnReachPath(this.ctx.nav, P, point, this.path)) return false;
        const end = this.path[this.path.length - 1] ?? P;
        if (!partialOk && Math.hypot(end.x - point.x, end.z - point.z) > .15) return false;
      }
    }
    return true;
  }
  private pointKey(p: THREE.Vector3): string { return p.x.toFixed(2) + '/' + p.z.toFixed(2); }
  private tooClose(p: PendingSpawn): boolean {
    const band = getEnemyDef(p.id)?.standoff, player = this.ctx.player.position;
    return !!(band && p.pos && Math.hypot(p.pos.x - player.x, p.pos.z - player.z) < Math.min(14, band[0] * .74));
  }

  // 尽量在能开火的远端落位。距离是偏好而非硬门槛，窄廊只有一个合法点时照常开波。
  private backlineScore(point: THREE.Vector3, p: PendingSpawn, d: number): number {
    const def = getEnemyDef(p.id), band = def?.standoff;
    if (!def || !band) return 0;
    const [near, far, reach] = band;
    const ideal = far * .85 + near * .15;
    const delta = Math.abs(ideal - d);
    let score = -delta * .39 - Math.max(0, near - d) * 2.15 - Math.max(0, d - reach + 1) * 2.4;
    if (typeof this.ctx.world.segmentBlocked === 'function') {
      const P = this.ctx.player.position;
      const scale = ((def as { scale?: number }).scale ?? 1) * (p.elite ? 1.25 : 1);
      const height = def.flying ? Math.max(3.8, def.height * scale) : def.height * scale * .75;
      // 飞行单位的锚点在地面或台面。近身能看到头顶、看不到胸口也要让位给无遮挡的后排。
      this.eye.set(point.x, point.y + height, point.z);
      this.target.set(P.x, P.y + 1.15, P.z);
      if (this.ctx.world.segmentBlocked(this.eye, this.target)) score -= p.placement === 'artillery' ? 9 : 21;
    }
    return score;
  }

  // 同波射手优先错开，两个相邻散布点仍属同一射界。只有一个落点时仍然可以开波。
  private crossfirePenalty(point: THREE.Vector3, other: THREE.Vector3, distance: number): number {
    const player = this.ctx.player.position;
    const ax = point.x - player.x, az = point.z - player.z;
    const bx = other.x - player.x, bz = other.z - player.z;
    const dot = (ax * bx + az * bz) / Math.max(1, Math.hypot(ax, az) * Math.hypot(bx, bz));
    return Math.max(0, 6 - distance) * 2.9 + Math.max(0, dot - .94) * 65;
  }

  private stationScore(point: THREE.Vector3, p: PendingSpawn, t: number, selected: readonly Selected[]): number {
    const { placement: role, lane } = p;
    const P = this.ctx.player.position, center = this.spawnRegion?.center ?? this.arena.center, profile = PROFILE[role];
    const d = Math.hypot(point.x - P.x, point.z - P.z);
    let score = -Math.abs(d - (profile.min + profile.max) / 2) * .13;
    const dx = center.x - P.x, dz = center.z - P.z;
    const axis = Math.hypot(dx, dz) > 1 ? Math.atan2(dx, dz) : Math.atan2(-Math.sin(this.ctx.player.yaw), -Math.cos(this.ctx.player.yaw));
    const desired = axis + profile.angle * (lane % 2 ? -1 : 1), angle = Math.atan2(point.x - center.x, point.z - center.z);
    score += Math.cos(angle - desired) * 1.2;
    if (t - (this.used.get(this.pointKey(point)) ?? -999) < 2.5) score -= 1.5;
    let friend = Infinity;
    for (const other of selected) {
      const distance = Math.hypot(point.x - other.pos.x, point.z - other.pos.z);
      if (distance < 4) score -= (4 - distance) * 1.4;
      if (other.backline && getEnemyDef(p.id)?.standoff) score -= this.crossfirePenalty(point, other.pos, distance);
      if (other.placement === 'assault' || other.placement === 'flank') friend = Math.min(friend, distance);
    }
    if (role === 'support' && Number.isFinite(friend)) score -= Math.max(0, friend - 8) * .3;
    if (getEnemyDef(p.id)?.standoff) return score + this.backlineScore(point, p, d);
    if ((role === 'ranged' || role === 'precision') && typeof this.ctx.world.segmentBlocked === 'function') {
      this.eye.set(point.x, point.y + 1.7, point.z); this.target.set(P.x, P.y + 1.5, P.z);
      if (this.ctx.world.segmentBlocked(this.eye, this.target)) score -= 2;
    }
    return score;
  }

  /** 场景据点的站位档（Unity SpawnStations.ProfileOf(role, charger)）：冲锋型（EnemyDef.charger）不管角色一律 16–26 m、偏角 0 */
  private siteProfile(p: Pick<PendingSpawn, 'id' | 'placement'>): { profile: Profile; charger: boolean } {
    const charger = getEnemyDef(p.id)?.charger === true;
    return { profile: charger ? CHARGER_PROFILE : PROFILE[p.placement], charger };
  }
  /**
   * 场景据点的理想方向（Unity SpawnStations.Desired，SpawnStations.cs:292-300），返回 heading（atan2(x, z)）：
   * 「玩家 → 场地中心」轴线（玩家就在中心 1 m 内取他的朝向），按角色偏角转开、奇数 lane 往另一边；
   * 镜像来的文档（SpawnSite.mirrored）反着转，才和 Unity 偏到同一侧
   */
  private siteDesired(angle: number, lane: number, site: SpawnSite): number {
    const P = this.ctx.player.position, center = this.spawnRegion?.center ?? this.arena.center;
    const dx = center.x - P.x, dz = center.z - P.z;
    const axis = Math.hypot(dx, dz) > 1 ? Math.atan2(dx, dz) : Math.atan2(-Math.sin(this.ctx.player.yaw), -Math.cos(this.ctx.player.yaw));
    return axis + (site.mirrored ? -1 : 1) * angle * (lane % 2 ? -1 : 1);
  }
  /**
   * 场景据点候选点本身的分（Unity SpawnStations.Score，SpawnStations.cs:268-289）：距离带中点、方向（离中心 0.5 m 以上才算，冲锋型 ×2.4）、
   * 场地级 recent（2.5 s 内用过的点 0.75 m 内 −1.5、4 s 内的同伴 4 m 内按距离扣、辅助离前排太远扣）、远程 / 狙击看不到玩家 −2
   */
  private siteScore(point: THREE.Vector3, p: PendingSpawn, profile: Profile, charger: boolean, desired: number, t: number): number {
    const P = this.ctx.player.position, center = this.spawnRegion?.center ?? this.arena.center, role = p.placement;
    const d = Math.hypot(point.x - P.x, point.z - P.z);
    let score = -Math.abs(d - (profile.min + profile.max) / 2) * .13;
    const ox = point.x - center.x, oz = point.z - center.z;
    if (ox * ox + oz * oz > DIRECTION_MIN_OFFSET_SQ) score += Math.cos(Math.atan2(ox, oz) - desired) * (charger ? CHARGER_DIRECTION_WEIGHT : DIRECTION_WEIGHT);
    let friend = Infinity;
    for (const r of this.recent) {
      const age = t - r.time, distance = Math.hypot(point.x - r.pos.x, point.z - r.pos.z);
      if (age < RECENT_USED_AGE && distance < RECENT_USED_DIST) score -= 1.5;
      if (r.backline && age < RECENT_CROWD_AGE && getEnemyDef(p.id)?.standoff) score -= this.crossfirePenalty(point, r.pos, distance);
      if (age < RECENT_CROWD_AGE && distance < RECENT_CROWD_DIST) score -= (RECENT_CROWD_DIST - distance) * 1.4;
      if (r.placement === 'assault' || r.placement === 'flank') friend = Math.min(friend, distance);
    }
    if (role === 'support' && Number.isFinite(friend)) score -= Math.max(0, friend - 8) * .3;
    if (getEnemyDef(p.id)?.standoff) return score + this.backlineScore(point, p, d);
    if ((role === 'ranged' || role === 'precision') && typeof this.ctx.world.segmentBlocked === 'function') {
      this.eye.set(point.x, point.y + 1.7, point.z); this.target.set(P.x, P.y + 1.5, P.z);
      if (this.ctx.world.segmentBlocked(this.eye, this.target)) score -= 2;
    }
    return score;
  }
  /**
   * 场景据点的安全检查（Unity SpawnStations.Safe，SpawnStations.cs:306-319）：吸附前距离带先放宽 2.5 m 粗筛；
   * 吸附到 2.5 m（高台 1.5 m）内最近的导航点，高台吸到台下（高差 > 1.2 m）不要；吸附后的点再过完整的 pointSafe（距离带、身体、走得到玩家）。
   * 返回实际出生点（吸附后的点），不行返回 null
   */
  private siteSafe(point: THREE.Vector3, elevated: boolean, p: PendingSpawn, site: FightSite, t: number): THREE.Vector3 | null {
    if (!Number.isFinite(point.x + point.y + point.z)) return null;
    const band = this.band(p, site, t), P = this.ctx.player.position;
    const d0 = Math.hypot(point.x - P.x, point.z - P.z);
    if (d0 < band.min - COARSE_BAND || d0 > band.max + COARSE_BAND) return null;
    const snapped = new THREE.Vector3(), nav = this.ctx.nav;
    if (typeof nav.nearestWalkable === 'function') {
      if (!nav.nearestWalkable(point, snapped) || snapped.distanceTo(point) > (elevated ? SNAP_ELEVATED : SNAP_GROUND)) return null;
    } else snapped.copy(point);
    if (elevated && Math.abs(snapped.y - point.y) > ELEVATED_DROP) return null;
    return this.pointSafe(snapped, p, t) ? snapped : null;
  }
  /** 选站位并定实际出场方式（Unity EncounterSite.Choose + ResolvePresent）；选不到时 p.pos = null。场景据点选上了记进 recent（Choose:598） */
  private choose(p: PendingSpawn, t: number, selected: readonly Selected[] = []): void {
    this.setStation(p, this.pickPoint(p, t, selected), t);
  }
  private setStation(p: PendingSpawn, station: Station | null, t: number): void {
    p.pos = station?.point ?? null; p.anchor = station?.anchor ?? null; p.elevated = station?.elevated ?? false;
    this.resolvePresent(p);
    if (station && this.siteFor(p)) this.recent.push({ pos: station.point.clone(), placement: p.placement, time: t, backline: !!getEnemyDef(p.id)?.standoff });
  }
  /**
   * 选好站位后定实际的出场方式（Unity EncounterSite.ResolvePresent，EncounterSite.cs:606-655）：站位是这种方式的才用；
   * 余烬起身只给炭童；熔岩爬出用站位的 entry，没摆就找 8 m 内的熔岩（SpawnRegion.lava），也找不到按现身；
   * 飞临只给会飞的（入场点 = entry，没给就从场地外侧 22 m、高 14 m 处来）；跃下要有 dropFrom；
   * 增援门的出生点 = gate（没给、或站位带着这一轮不开的门 gateDoor 时就是站位）
   */
  private resolvePresent(p: PendingSpawn): void {
    p.present = 'appear'; p.aux = null;
    const a = p.anchor, pos = p.pos;
    if (!this.siteFor(p) || !a || !pos || p.mode === 'appear' || p.mode === 'ambush') return;
    if (spawnModeOf(a.mode) !== p.mode) return;
    switch (p.mode) {
      case 'ember':
        if (p.id.startsWith('tantong')) p.present = 'ember';
        return;
      case 'lavaCrawl': {
        const lava = this.spawnRegion?.lava;
        let aux = a.entry ? a.entry.clone() : null;
        if (!aux) {
          // 没摆冒出点（3-1、3-A 的熔岩站位都没摆）：8 m 内最近的熔岩点，再沿站位 → 熔岩的水平方向往里推 2.5 m
          const hit = lava?.nearestLava(pos, LAVA_SEARCH);
          if (!hit) return;
          aux = new THREE.Vector3(hit.lava.x, hit.lava.y, hit.lava.z);
          const out = new THREE.Vector3(aux.x - pos.x, 0, aux.z - pos.z);
          if (out.lengthSq() > .01) aux.addScaledVector(out.normalize(), LAVA_PUSH);
        }
        // 上岸跃起从熔岩面上方起跳（Unity EncounterSite.AboveLava = 熔岩面 + 0.4，enterSiteSpawn 加那 0.4）：查得到熔岩面就把冒出点放到面上；
        // 火鼍直接生在冒出点潜游（Unity 不抬），查不到熔岩面的也按冒出点自己的高度
        const surface = lava && !LAVA_SWIMMERS.has(p.id) ? lava.surfaceHeight(aux) : NaN;
        if (Number.isFinite(surface)) aux.y = surface;
        p.aux = aux; p.present = 'lavaCrawl';
        return;
      }
      case 'flyIn': {
        if (getEnemyDef(p.id)?.flying !== true) return;
        if (a.entry) p.aux = a.entry.clone();
        else {
          const c = this.spawnRegion!.center, out = new THREE.Vector3(pos.x - c.x, 0, pos.z - c.z);
          // 站位和场地中心重合：取站位朝向的反方向（Unity −anchor.forward；没有朝向按世界 +Z）
          if (out.lengthSq() < .01) out.set(-(a.facing?.x ?? 0), 0, -(a.facing?.z ?? 1));
          if (out.lengthSq() < 1e-8) out.set(0, 0, -1);
          p.aux = pos.clone().addScaledVector(out.normalize(), FLY_OUT); p.aux.y += FLY_UP;
        }
        p.present = 'flyIn';
        return;
      }
      case 'drop':
        if (!a.dropFrom) return;
        p.aux = a.dropFrom.clone(); p.present = 'drop';
        return;
      case 'gate':
        // Unity 出这类怪前一定先开门（EncounterSite.Warn → OpenDoor(p.door)），再生在门后 aux。网页这一轮不开门（gateDoor 只记着），
        // 门又是真碰撞体（3-1 宫门瓮城的熔铁闸夹在两道宫墙中间、是唯一通道），生在门后就关死在里面、场地清不掉：
        // 带 gateDoor 的站位一律在门外集结点出生（同 Unity 没摆门后点时 aux = 站位）；没有门的照 Unity 生在门后。门缝光也没做
        p.aux = (a.gate && !a.gateDoor ? a.gate : pos).clone(); p.present = 'gate';
        return;
      default:
        return;
    }
  }
  private pickPoint(p: PendingSpawn, t: number, selected: readonly Selected[] = []): Station | null {
    const site = this.siteFor(p);
    if (site) return this.pickSitePoint(p, site, t);
    const role = p.placement, lane = p.lane;
    const anchors = this.stations();
    const candidates: { point: THREE.Vector3; anchor: ArenaSpawnAnchor | null; score: number }[] = [];
    const groundOnly = getEnemyDef(p.id)?.groundOnly === true;
    for (const a of anchors) {
      // 只站地面的敌人不占高台站位（Unity SpawnStations.Pick：elevated && GroundOnly 跳过）
      if (a.elevated && groundOnly) continue;
      candidates.push({ point: a.position, anchor: a, score: this.stationScore(a.position, p, t, selected) + anchorBonus(a.role, a.lane, a.elevated === true, role, lane) });
    }
    for (const point of this.arena.spawnPoints) candidates.push({ point, anchor: null, score: this.stationScore(point, p, t, selected) });
    // Ground stations win first, while legacy rings still have role/direction scores.
    candidates.sort((a, b) => b.score - a.score);
    for (const c of candidates) {
      if (!this.pointSafe(c.point, p, t)) continue;
      this.used.set(this.pointKey(c.point), t);
      return { point: c.point.clone(), anchor: c.anchor, elevated: c.anchor?.elevated === true };
    }
    // No legal station: seek the SAME role and angle within this local encounter.
    const region = this.spawnRegion, center = region?.center ?? this.arena.center, profile = PROFILE[role], P = this.ctx.player.position;
    const dx = center.x - P.x, dz = center.z - P.z;
    const axis = Math.hypot(dx, dz) > 1 ? Math.atan2(dx, dz) : Math.atan2(-Math.sin(this.ctx.player.yaw), -Math.cos(this.ctx.player.yaw));
    const min = Math.max(region?.minRadius ?? 10, Math.min(profile.min, region?.maxRadius ?? profile.min));
    const max = Math.max(min, Math.min(region?.maxRadius ?? profile.max, profile.max));
    const target = new THREE.Vector3(), candidate = new THREE.Vector3();
    for (let i = 0; i < 24; i++) {
      const angle = axis + profile.angle * (lane % 2 ? -1 : 1) + this.ctx.rng.range(-.65, .65);
      const radius = this.ctx.rng.range(min, max);
      target.set(center.x + Math.sin(angle) * radius, this.arena.floorY, center.z + Math.cos(angle) * radius);
      if (!this.ctx.nav.randomWalkable(target, 0, .9, candidate) || !this.pointSafe(candidate, p, t)) continue;
      this.used.set(this.pointKey(candidate), t);
      return { point: candidate.clone(), anchor: null, elevated: false };
    }
    return null;
  }

  /**
   * 场景据点选点（Unity SpawnStations.Pick，SpawnStations.cs:173-231）：
   *   ① 候选：按出场方式筛过的站位（ModeFor / Accepts；只站地面的不上高台），每个站位的分 = Score + AnchorBonus；
   *      spread > 0.05 的站位外 spread 处再加一圈 6 个点（从「朝玩家」方向转开 30° 起每 60° 一个，各自打分、比中心低 0.3）。
   *      站位一个都没有时才用场地中心（网页兜底，Unity 没有这个候选）；
   *   ② 按分从高到低过 Safe（吸附导航网格后的点就是出生点），每次选点最多算 10 条路（预算只在走到寻路那一步才扣）；
   *   ③ 都不行：在场地高度上兜底随机找——前 14 次沿理想方向 ±0.65 rad、半径 rand(0.25, 1) × arenaRadius，之后在整圆里，同样过 Safe。
   * 还不行返回 null（调用方 0.25 s 后再试，不强刷在中心）
   */
  private pickSitePoint(p: PendingSpawn, site: SpawnSite, t: number): Station | null {
    const anchors = this.stations(), P = this.ctx.player.position;
    const groundOnly = getEnemyDef(p.id)?.groundOnly === true;
    const { profile, charger } = this.siteProfile(p);
    const desired = this.siteDesired(profile.angle, p.lane, site);
    const { want, anyOfWant } = spawnModeFor(anchors.map(a => spawnModeOf(a.mode)), p.mode);
    const candidates: SiteCandidate[] = [];
    for (const a of anchors) {
      if (!acceptsMode(spawnModeOf(a.mode), want, anyOfWant)) continue;
      const elevated = a.elevated === true;
      if (elevated && groundOnly) continue;
      // 飞临、跃下等脚本入口和专用高台保留路线。其余射手在本室合法锚点内让射界优先。
      const mobile = getEnemyDef(p.id)?.standoff && p.mode === 'appear' && !(p.lane >= 5 && p.id === 'qingniao');
      const bonus = anchorBonus(a.role, a.lane, elevated, p.placement, p.lane) * (mobile ? .52 : 1)
        + (site.authoredLanes && a.lane === p.lane ? (mobile ? 1.5 : 1000) : 0), c = a.position;
      candidates.push({ point: c, anchor: a, elevated, score: this.siteScore(c, p, profile, charger, desired, t) + bonus });
      const spread = Math.max(0, finiteOr(a.spread, 0));
      if (spread <= MIN_SPREAD) continue;
      // 6 个点关于「朝玩家」方向对称（±30° / ±90° / ±150°），镜像后还是同一组点
      const tx = P.x - c.x, tz = P.z - c.z, a0 = tx * tx + tz * tz > .01 ? Math.atan2(tx, tz) : 0;
      for (let i = 0; i < SPREAD_RING; i++) {
        const angle = a0 + Math.PI / 6 + i * Math.PI / 3;
        const point = new THREE.Vector3(c.x + Math.sin(angle) * spread, c.y, c.z + Math.cos(angle) * spread);
        candidates.push({ point, anchor: a, elevated, score: this.siteScore(point, p, profile, charger, desired, t) + bonus - SPREAD_PENALTY });
      }
    }
    if (anchors.length === 0) {
      for (const point of this.arena.spawnPoints) candidates.push({ point, anchor: null, elevated: false, score: this.siteScore(point, p, profile, charger, desired, t) });
    }
    candidates.sort((a, b) => b.score - a.score);
    this.reachBudget = SITE_PATH_BUDGET;
    try {
      for (const c of candidates) {
        if (this.reachBudget <= 0) break;
        const at = this.siteSafe(c.point, c.elevated, p, site, t);
        if (at) return { point: at, anchor: c.anchor, elevated: c.elevated };
      }
      // 设计过换线的关卡不能向半径内的其他房间补怪，稍后重新检查六个口。
      if (site.authoredLanes) return null;
      // 兜底：中心 = 场地自己的位置（Unity Query.center = transform.position，含高度 site.y；不是关卡出生点高度 floorY），半径 = arenaRadius
      const region = this.spawnRegion, rng = this.ctx.rng, radius = Math.max(0, region?.maxRadius ?? 0);
      const cx = region?.center.x ?? this.arena.center.x, cz = region?.center.z ?? this.arena.center.z;
      const target = new THREE.Vector3();
      for (let i = 0; i < FALLBACK_TRIES && this.reachBudget > 0; i++) {
        let angle: number, r: number;
        if (i < FALLBACK_AIMED) { angle = desired + rng.range(-FALLBACK_SWING, FALLBACK_SWING); r = rng.range(FALLBACK_MIN_RADIUS, 1) * radius; }
        else { angle = rng.range(0, Math.PI * 2); r = Math.sqrt(rng.next()) * radius; } // Random.insideUnitCircle：圆盘里均匀
        target.set(cx + Math.sin(angle) * r, site.y, cz + Math.cos(angle) * r);
        const at = this.siteSafe(target, false, p, site, t);
        if (at) return { point: at, anchor: null, elevated: false };
      }
      return null;
    } finally {
      this.reachBudget = Infinity;
    }
  }
}
