/**
 * 关卡导演：读这张图的场景文档 → 搭建 → 导航 → 放置玩家 → 按关卡类型布置（据点遭遇 / Boss / 宝箱 / 商店），
 * 清关结算与出口传送门，最终胜利判定，以及防卡关（出界敌人拉回、残敌传送到玩家附近）。
 * 每一关都要有场景文档（UnitySceneDocument）；没有的图直接报错——手写白盒 / 程序化地图的兜底 2026-12-11 已拆。
 * 跨系统只通过 ctx 接口交互。
 */
import * as THREE from 'three';
import type { AdventureInfo, ArenaInfo, ArenaPerch, ArenaSpawnAnchor, GameContext, IEnemy, ILoot, IStageDirector, RewardType, StageNode, ThemeDef, WavePlan } from '../core/types';
import type { AdventureSpawnAnchor, LevelLayout, P3 } from './LevelTypes';
import { addCollision } from './LevelCollision';
import { UnityNavigation } from './UnityNavigation';
import { Portal } from './Portal';
import { sitePrize } from '../player/skills/trades';
import { themeDef } from './Themes';
import { WaveRunner, isBossId, type SiteLava } from './WaveRunner';
import { ChallengeEntrance } from './ChallengeEntrance';
import { whiteboxSpawnRegion, type WhiteboxFight } from './WhiteboxEncounters';
import type { WhiteboxMetadata, WhiteboxPlan } from './WhiteboxTypes';
import { unityFightRewardFactor, unityFights, unityLayout } from './UnitySceneAdapter';
import { CombatDirector } from './CombatDirector';
import { LevelObjectives, loadLevelObjectives, objectiveDriven } from './objectives/LevelObjectives';
import { chooseLevelLayout } from './LevelLayout';
import { UnitySceneView } from './UnitySceneView';
import { UnityAtmosphereDressing } from './unityAtmosphereDressing';
import { desertArt, desertDocument, patchDesertDocument, prepareDesertArt } from './desert';
import { roomChallengeActive } from './desert/rooms/active';
import { UnityLevelLibrary, prepareUnityScene, unityHeights, unityPoint, type UnitySceneDocument } from './UnityLevelLibrary';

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

const PORTAL_DELAY_CLEAR = 1.4;
const PORTAL_DELAY_FREE = 0.8;
const VICTORY_DELAY = 4;
/** 首领倒下后：1.2 秒时残余爪牙溃散，2.6 秒（死亡演出的最终爆炸前后）才结算清关 */
const BOSS_CLEANUP_DELAY = 1.2;
const BOSS_CLEAR_HOLD = 2.6;
const STUCK_CHECK = 0.5;
/** 最后 <= 2 只敌人这么久没有任何进展（击杀 / 刷怪）就把它们传送到玩家附近 */
const STRAGGLER_TIME = 30;
const CLEAR_ESSENCE = 10;
/** Reveal an available authored chest while crossing its room, well before interaction range. */
const AUTHORED_CHEST_VISIBILITY = 18;

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _path: THREE.Vector3[] = [];
/** 召唤物（狐巫的冰壁这类不掉灵石、不给魂晶的）：不算残敌、不被传送 */
const summoned = (e: IEnemy): boolean => e.def.essence === 0 && Array.isArray(e.def.coins) && e.def.coins[1] === 0;

function insidePlanRoom(plan: WhiteboxPlan, roomId: string, position: { x: number; z: number }): boolean {
  const room = plan.rooms.find(r => r.id === roomId);
  if (!room) return false;
  const x = position.x + plan.bounds[0] / 2, z = position.z + plan.bounds[1] / 2;
  let inside = false;
  for (let i = 0, j = room.polygon.length - 1; i < room.polygon.length; j = i++) {
    const a = room.polygon[i], b = room.polygon[j];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const cross = (x - a[0]) * dz - (z - a[1]) * dx;
    if (Math.abs(cross) < 1e-7 && x >= Math.min(a[0], b[0]) && x <= Math.max(a[0], b[0])
      && z >= Math.min(a[1], b[1]) && z <= Math.max(a[1], b[1])) return true;
    if ((a[1] > z) !== (b[1] > z) && x < dx * (z - a[1]) / dz + a[0]) inside = !inside;
  }
  return inside;
}

/** 清场宝箱的档位（Unity LootDirector.TierOf → Chest.Tier） */
type ChestTier = 'normal' | 'elite' | 'boss';
/** 清场宝箱先吸到导航面的最远距离（Unity LootDirector.OnSiteCleared：NavMesh.SamplePosition(p, 4)） */
const CHEST_NAV_SNAP = 4;
/** 清场宝箱投地的射线（Unity Chest.Spawn：从 p + 4 往下打 12 m） */
const CHEST_RAY_UP = 4, CHEST_RAY_LENGTH = 12;

/**
 * 站位（场景文档的 AdventureSpawnAnchor）→ 运行时站位（ArenaSpawnAnchor）：散开半径、出场方式、朝向、入场点 / 起跳点 / 门后出生点、门
 * 有就原样带上（P3 → Vector3，朝向 P2 → 水平 Vector3）；没有这些字段的站位（首领锚点、老文档），出来的对象只有位置 / 角色 / 进场方向。y = 站位高度（各调用点自己定缺省）
 */
function arenaAnchor(p: AdventureSpawnAnchor, y: number): ArenaSpawnAnchor {
  const v3 = (q: P3): THREE.Vector3 => new THREE.Vector3(q.x, q.y, q.z);
  const out: ArenaSpawnAnchor = { position: new THREE.Vector3(p.x, y, p.z), role: p.role, lane: p.lane, elevated: p.elevated };
  if (p.spread !== undefined) out.spread = p.spread;
  if (p.mode !== undefined) out.mode = p.mode;
  if (p.facing) out.facing = new THREE.Vector3(p.facing.x, 0, p.facing.z);
  if (p.entry) out.entry = v3(p.entry);
  if (p.dropFrom) out.dropFrom = v3(p.dropFrom);
  if (p.gate) out.gate = v3(p.gate);
  if (p.gateDoor) out.gateDoor = p.gateDoor;
  return out;
}

/**
 * 清场宝箱的奖励串（Unity EconomyConfig.ApplyTier 套档位，再换成网页宝箱认得的写法——同藏宝点的 UnitySceneAdapter.cacheReward）：
 *   '' / 'none' → 不落箱（路遇的 reward 都是 ''）；
 *   不带参数的 'weapon' → 按档位写保底：精英 1，首领第一章 3、之后 4（EconomyConfig.WeaponMin；chapter 从 0 数）；带参数的武器 / 灵兽原样；
 *   秘卷 / 治疗 / 强化按种类，网页没有的退成灵石。
 * 网页 LootSystem.grant 还不认 'scroll:min=N' / 'coins:tier=…'：秘卷保底、灵石加成仍按关卡类型算（rewardRules / Loot 那一路的事）
 */
function siteChestReward(reward: string, tier: ChestTier, chapter: number): RewardType | null {
  const r = reward.trim();
  if (!r || r === 'none') return null;
  const key = r.split(':')[0];
  if (key === 'weapon') {
    if (r !== 'weapon') return r as `weapon:${string}`;
    const min = tier === 'boss' ? (chapter >= 1 ? 4 : 3) : tier === 'elite' ? 1 : 0;
    return min > 0 ? `weapon:min=${min}` : 'weapon';
  }
  if (key === 'pet') return r === 'pet' ? 'pet' : r as `pet:${string}`;
  return key === 'scroll' || key === 'heal' || key === 'upgrade' ? key : 'coins';
}

function toArena(L: LevelLayout, theme: ThemeDef): ArenaInfo {
  const v = (p: { x: number; z: number }): THREE.Vector3 => new THREE.Vector3(p.x, L.floorY, p.z);
  return {
    minX: L.minX, minZ: L.minZ, maxX: L.maxX, maxZ: L.maxZ,
    floorY: L.floorY,
    playerSpawn: v(L.playerSpawn),
    playerYaw: L.playerYaw,
    spawnPoints: L.spawnPoints.map(v),
    spawnAnchors: L.adventure?.spawnAnchors?.map(p => arenaAnchor(p, L.floorY)),
    rewardPoint: v(L.rewardPoint),
    portalPoints: L.portalPoints.map(v),
    shopPoint: v(L.shopPoint),
    center: v(L.center),
    theme,
    openTerrain: !!L.unityHeightfield,
  };
}

export class StageDirector implements IStageDirector {
  stage: StageNode | null = null;
  arena: ArenaInfo | null = null;
  cleared = false;
  waveIndex = 0;
  /** HUD 用的波次数；没有遭遇在打、纯 Boss 战为 0。 */
  waveCount = 0;
  private adventureState: AdventureInfo | null = null;
  /** 探索状态只暴露给 HUD；支路奖励记录随关卡卸载，不会因来回走动重刷。 */
  get atCheckpoint(): boolean {
    return !!this.unityDocument?.prologue?.sand && this.ctx.run.flags['palace.rested'] === 1;
  }
  canCheckpoint(): boolean {
    return this.atCheckpoint && this.ctx.player.alive && !this.activeWhiteboxFight && !roomChallengeActive() && this.ctx.game.state !== 'modal';
  }
  get exploration(): AdventureInfo | null { return this.adventureState; }
  get whitebox(): WhiteboxMetadata | null { return this.layout?.whitebox ?? null; }

  private layout: LevelLayout | null = null;
  private view: UnitySceneView | null = null;
  /**
   * 场景据点的熔岩查询（熔岩爬出：没摆冒出点时找 8 m 内的熔岩、上岸起跳按熔岩面高，Unity LavaField.NearestLava / TrySurfaceHeight）。
   * 每次调用时现取场景视图的机关系统（MechanismSystem.lava）；没有机关系统时找不到熔岩、熔岩面高为 NaN
   */
  private readonly siteLava: SiteLava = {
    nearestLava: (from, maxDist) => this.view?.mechanisms?.lava.nearestLava(from, maxDist) ?? null,
    surfaceHeight: p => this.view?.mechanisms?.lava.surfaceHeight(p) ?? NaN,
  };
  /** 这张 Unity 场景按图摆的雾带 / 水面雾 / 落叶 / 鸟（docs/art/composition.md 8.5「按图摆位」） */
  private dressing: UnityAtmosphereDressing | null = null;
  private unityDocument: UnitySceneDocument | null = null;
  /** 战斗导演（游荡怪群；每张 Unity 图一个，正式的局才真正刷） */
  private director: CombatDirector | null = null;
  /** 关卡目标（灵火坛 N 选 M / 据点首领，objectives.json；4-1 / 4-3）：完成后清关开出口；其余关卡为 null */
  private objective: LevelObjectives | null = null;
  /** 关卡目标（调试 / 测试读） */
  get levelObjective(): LevelObjectives | null { return this.objective; }
  /** 地图机关挡着的据点 / 首领场（M7：3-3 风闸没拉开前的第二次进殿、关卡目标完成前的领主战）；机关系统挂上，卸载时撤掉 */
  fightGate: ((id: string) => boolean) | null = null;
  private waves: WaveRunner | null = null;
  private encounterWaves: WaveRunner | null = null;
  private activeEncounterId: string | null = null;
  private nextEncounterAt = 0;
  private whiteboxFights: WhiteboxFight[] = [];
  private activeWhiteboxFight: WhiteboxFight | null = null;
  private readonly encounterEye = new THREE.Vector3();
  private readonly encounterTarget = new THREE.Vector3();
  private portals: Portal[] = [];
  private challengeEntrances: ChallengeEntrance[] = [];
  private investigatedRooms = new Set<string>();
  private sideRooms = new Set<string>();
  /** Loot may already be cleared by Game; each shop disposer is idempotent. */
  private shopDisposers: (() => void)[] = [];
  private exits: StageNode[] | null = null;
  private bosses: IEnemy[] = [];
  private readonly bossPoint = new THREE.Vector3();
  private t = 0;
  private portalAt = -1;
  private victoryAt = -1;
  private victoryDone = false;
  private cleanupAt = -1;
  /** 首领倒下后的清关结算最早时间 */
  private clearHoldUntil = -1;
  /** 宝藏 / 商店关：载入后第一帧再结算（保证 'stage:loaded' 先于 'stage:cleared'） */
  private freePending = false;
  private stuckTimer = 0;
  private lastProgress = 0;
  /** 离开导航面的敌人从什么时候开始离开的（navGuard） */
  private readonly offNavSince = new WeakMap<IEnemy, number>();

  constructor(readonly ctx: GameContext) {}

  init(): void {
    const ev = this.ctx.events;
    ev.on('enemy:spawned', ({ enemy }) => this.onEnemySpawned(enemy));
    ev.on('enemy:killed', ({ enemy }) => this.onEnemyKilled(enemy));
  }

  // ───────────── 载入 / 卸载 ─────────────

  load(stage: StageNode): Promise<void> {
    // 每局路线洗牌后槽位「1-1」可能用别的图（stage.map）
    const mapId = stage.map ?? `${stage.chapter + 1}-${stage.index + 1}`;
    // 第一章重做版：场景文档由白盒编出来（不读 Unity 导出的场景文件）
    const redo = desertDocument(mapId, this.ctx.run?.seed);
    if (redo) return redo.then(document => this.loadResolved(stage, mapId, document));
    const pending = UnityLevelLibrary.scene(mapId, this.ctx.run?.flags?.prologueStep) as UnitySceneDocument | Promise<UnitySceneDocument | null> | null;
    if (pending && typeof (pending as Promise<UnitySceneDocument | null>).then === 'function') {
      return Promise.resolve(pending).then(document => this.loadResolved(stage, mapId, document));
    }
    return this.loadResolved(stage, mapId, pending as UnitySceneDocument | null);
  }

  private async loadResolved(stage: StageNode, mapId: string, document: UnitySceneDocument | null): Promise<void> {
    // 没有场景文档的图进不去：抛出去，Game.loadStage 接住后提示「关卡载入失败」并回主菜单
    if (!document) throw new Error(`这张图没有场景文档：${mapId}（场景清单里没有它；手写白盒 / 程序化地图的兜底已经拆掉）`);
    await this.loadWith(stage, document);
  }

  private async loadWith(stage: StageNode, unityDocument: UnitySceneDocument): Promise<void> {
    if (this.stage || this.view) this.unload();
    const ctx = this.ctx;
    this.stage = stage;

    // 图内布局变体（LevelLayout）：这一局怎么走这张图——在搭场景之前把别的走法的出生点 / 出口 / 物体滤掉
    const layout = chooseLevelLayout(unityDocument, ctx.run);
    unityDocument = layout.document;
    // 第一章美术重建层（src/world/desert/）：光照 / 雾 / 天空、地形外圈、场景件、据点锚点在搭场景之前改好
    await prepareDesertArt(unityDocument.id);
    unityDocument = patchDesertDocument(unityDocument, desertArt(unityDocument.id));
    this.unityDocument = unityDocument;
    await prepareUnityScene(unityDocument);
    const objectives = unityDocument.prologue ? null : await loadLevelObjectives(unityDocument.id);
    const L = unityLayout(unityDocument, stage, objectives);
    // 房间链（第一章 1-1 / 1-2 / 1-3 / 1-A）是一间房打一场的封闭关卡：怪只从房间的波次来，不刷游荡怪群
    // （2026-12-12 用户：「这个位置一直在给我刷怪，无限的刷怪」——开放大图那套每 10–22 s 一群在房间链里没有尽头）
    const closedRooms = !!desertArt(unityDocument.id)?.rooms;
    this.director = new CombatDirector(ctx, unityDocument, stage, {
      // 房间链的地窟 / 天井挑战也算交战中：不刷游荡怪
      siteActive: () => this.activeWhiteboxFight !== null || roomChallengeActive(), completed: () => this.cleared,
      roaming: () => !closedRooms && !unityDocument.prologue,
    }, layout.allEncounters);
    // 开打用的编制（加量、升精英、小队词缀）。升精英要敌人定义（Unity EnemyRoster.Get）：借战斗导演手里那份查询（缺省 enemies/Registry.getEnemyDef），
    // StageDirector 不另引敌人登记表（测试按模块名打桩；桩里的 CombatDirector 没有 defOf 就不升精英）；随机流按 Unity "encounter:" + 场地名，由 LevelLayout 给这一关的具名流
    this.whiteboxFights = unityFights(unityDocument, { live: CombatDirector.live(ctx.run), objectives, defOf: this.director.defOf, stream: layout.stream });
    if (L.adventure && unityDocument.map) L.adventure.mapImage = { url: unityDocument.map.url, area: unityDocument.map.area };
    this.layout = L;
    const arena = toArena(L, themeDef(stage.theme));
    if (unityDocument.prologue) arena.theme = { ...arena.theme, name: unityDocument.title };
    arena.killY = Math.min(-60, (unityDocument.navigation?.vertices ?? []).reduce((m, v) => Math.min(m, v[1]), Infinity) - 40);
    // 栖点（Unity PerchPoint）：走法过滤后的文档里、场景里没停用的那些；三青鸟 / 毕方经 ctx.stage.arena.perches 读。据点的局部 arena 是展开出来的，自动带上
    const perches: ArenaPerch[] = (unityDocument.perches ?? []).filter(p => !p.inactive && p.position.every(Number.isFinite))
      .map(p => ({ position: new THREE.Vector3(p.position[0], p.position[1], p.position[2]), radius: p.radius }));
    if (perches.length > 0) arena.perches = perches;
    this.arena = arena;
    this.bossPoint.set(L.bossPoint.x, L.floorY, L.bossPoint.z);

    addCollision(ctx.world, L);
    for (const field of unityDocument.heightfields) ctx.world.addHeightfield({
      origin: unityPoint(field.origin), scale: unityPoint(field.scale), resolution: field.resolution, heights: unityHeights(field),
    });
    try {
      this.view = new UnitySceneView(ctx, unityDocument);
      ctx.scene.add(this.view.group);
      if (this.view.ready) await this.view.ready;
      // 氛围摆位是锦上添花：出了错只是这张图没有雾，不能挡住进关
      try {
        if (!unityDocument.prologue) {
          this.dressing = new UnityAtmosphereDressing(unityDocument, desertArt(unityDocument.id)?.layout);
          this.view.group.add(this.dressing.group);
        }
      } catch (err) {
        console.warn('[StageDirector] 氛围摆位没建起来', err);
        this.dressing = null;
      }
    } catch (err) {
      this.view?.dispose();
      this.view = null;
      throw err;
    }
    // 交给导航的是走法过滤（LevelLayout：别的走法的导航连接已滤掉）+ 美术层改写之后的那份文档；UnityNavMesh 自己跳过场景里停用的连接
    if (ctx.nav instanceof UnityNavigation) ctx.nav.setUnityDocument(unityDocument);
    ctx.nav.build(arena);
    ctx.player.teleport(arena.playerSpawn.clone(), arena.playerYaw);
    if (unityDocument.prologue) ctx.player.pitch = unityDocument.prologue.step === 0 ? .07 : 0;

    switch (stage.type) {
      case 'combat':
      case 'elite':
        this.setupAdventure(L, arena);
        if (unityDocument.prologue && unityDocument.camps.length && !this.atCheckpoint) {
          const camp = unityDocument.camps[0];
          this.retainShop(ctx.loot.spawnShop(new THREE.Vector3(...camp.position), camp.yaw));
        }
        break;
      case 'boss':
        this.setupAdventure(L, arena);
        this.setupBossSupply(L, arena);
        break;
      case 'treasure':
        this.setupAdventure(L, arena);
        ctx.loot.spawnChest(arena.rewardPoint.clone(), stage.reward === 'none' ? 'coins' : stage.reward);
        this.markFreeStage();
        break;
      case 'shop': {
        this.setupAdventure(L, arena);
        const sp = arena.shopPoint;
        const yaw = Math.atan2(arena.playerSpawn.x - sp.x, arena.playerSpawn.z - sp.z);
        this.retainShop(ctx.loot.spawnShop(sp.clone(), yaw));
        if (stage.reward !== 'none') ctx.loot.spawnChest(arena.rewardPoint.clone(), stage.reward);
        this.markFreeStage();
        break;
      }
    }
    if (objectives && objectiveDriven(objectives)) {
      this.objective = new LevelObjectives(ctx, objectives, this.view?.group ?? ctx.stageGroup, {
        siteCleared: (title) => this.adventureState?.encounters?.find(e => e.id === title)?.phase === 'cleared',
        stageCode: unityDocument.id,
      });
    }
  }

  unload(): void {
    const ctx = this.ctx;
    this.waves?.cancel();
    this.encounterWaves?.cancel(); this.encounterWaves = null;
    this.director?.dispose(); this.director = null;
    this.objective?.dispose(); this.objective = null;
    this.activeEncounterId = null; this.nextEncounterAt = 0;
    this.whiteboxFights = [];
    this.activeWhiteboxFight = null;
    this.adventureState = null;
    this.challengeEntrances.forEach(entrance => entrance.dispose());
    this.challengeEntrances.length = 0;
    this.investigatedRooms.clear(); this.sideRooms.clear();
    this.shopDisposers.forEach(dispose => dispose());
    this.shopDisposers.length = 0;
    for (const p of this.portals) p.dispose();
    this.portals.length = 0;
    // 先于场景视图释放：视图卸载时会解绑空气透视
    this.dressing?.dispose();
    this.dressing = null;
    if (this.view) {
      this.view.dispose();
      this.view = null;
    }
    ctx.world.clear();
    if (ctx.nav instanceof UnityNavigation) ctx.nav.setUnityDocument(null);
    ctx.scene.fog = null;
    if (this.bosses.length > 0) ctx.ui.setBoss(null);
    this.stage = null;
    this.arena = null;
    this.layout = null;
    this.unityDocument = null;
    this.waves = null;
    this.exits = null;
    this.bosses = [];
    this.cleared = false;
    this.waveIndex = 0;
    this.waveCount = 0;
    this.t = 0;
    this.portalAt = -1;
    this.victoryAt = -1;
    this.victoryDone = false;
    this.cleanupAt = -1;
    this.clearHoldUntil = -1;
    this.freePending = false;
    this.stuckTimer = 0;
    this.lastProgress = 0;
  }

  private retainShop(dispose: (() => void) | void): void {
    // Older inspection fixtures implement spawnShop as a void-returning recorder.
    if (typeof dispose === 'function') this.shopDisposers.push(dispose);
  }

  private setupBossSupply(L: LevelLayout, arena: ArenaInfo): void {
    const plan = L.whitebox?.plan, preparation = plan?.preparation;
    if (!plan || !preparation) return;
    const center = new THREE.Vector3(preparation.at[0] - plan.bounds[0] / 2, arena.floorY,
      preparation.at[1] - plan.bounds[1] / 2);
    const yaw = Math.atan2(preparation.facing[0] - preparation.at[0], preparation.facing[1] - preparation.at[1]);
    this.retainShop(this.ctx.loot.spawnShop(center, yaw));
    if (this.adventureState) this.adventureState.preparation = {
      room: preparation.room, label: preparation.label, position: center.clone(),
    };
    this.ctx.ui.toast(`${preparation.label} · 可购买武器、秘卷、强化与战备补给；进入主战区才会迎战首领`, '#a9dec7');
  }

  private setupAdventure(L: LevelLayout, arena: ArenaInfo): void {
    const adventure = L.adventure;
    if (!adventure) return;
    const v = (p: { x: number; z: number }): THREE.Vector3 => new THREE.Vector3(p.x, L.floorY, p.z);
    this.adventureState = {
      phase: 'explore', objective: v(adventure.objective),
      ...(L.whitebox ? { automaticEncounters: true, objectiveLabel: this.whiteboxFights.find(f => f.final)?.label ?? '终点',
        floorRects: L.whitebox.floorRects } : {}),
      title: adventure.title, routeHint: adventure.routeHint,
      mapImage: adventure.mapImage,
      encounters: (adventure.encounters ?? []).map(e => ({
        id: e.id, label: e.label, kind: e.kind, position: v(e), radius: e.arenaRadius, triggerRadius: e.triggerRadius,
        phase: 'undiscovered', siteId: e.siteId,
        optional: this.whiteboxFights.find(f => f.id === e.id)?.optional,
      })),
      sites: adventure.sites.map(s => ({ id: s.id, label: s.label, position: v(s), visited: false })),
      zones: adventure.zones.map(z => ({ id: z.id, label: z.label, position: v(z), radius: z.radius })),
      paths: adventure.paths.map(p => ({ width: p.width, points: p.points.map(v) })),
    };
    if (L.whitebox) this.setupChallengeEntrances(L, arena, this.view?.group ?? this.ctx.stageGroup);
    if(this.unityDocument?.prologue?.sand&&this.atCheckpoint&&this.view?.prologue){
      // 井边快照已结过首领及全关奖励。只恢复出口，不重新触发清场逻辑。
      const next=this.ctx.runPlan.nextOptions(this.ctx.run)[0];
      if(next){
        this.cleared=true;
        this.adventureState.phase='cleared';
        for(const site of this.adventureState.encounters??[])site.phase='cleared';
        this.view.prologue.enterPass(next,true);
        return;
      }
    }
    if (adventure.routeHint) this.ctx.ui.toast(adventure.routeHint, '#ffda82');
  }

  private setupChallengeEntrances(L: LevelLayout, arena: ArenaInfo, parent: THREE.Object3D): void {
    const plan = L.whitebox!.plan;
    if (this.stage?.type !== 'combat' && this.stage?.type !== 'elite') return;
    const mainRooms = new Set(plan.mainRoute.flatMap(id => {
      const passage = plan.passages.find(p => p.id === id)!;
      return [passage.from, passage.to];
    }));
    // 可选又自动触发的场景据点（路遇、兽群）照 Unity 走近就打，不藏在隐秘入口后面
    const rooms = new Set([
      ...this.whiteboxFights.filter(f => f.optional && !f.site?.autoTrigger).map(f => f.room),
      ...plan.rewards.filter(r => !mainRooms.has(r.room)).map(r => r.room),
    ]);
    for (const room of rooms) {
      const fight = this.whiteboxFights.find(f => f.optional && f.room === room);
      const passage = plan.passages.find(p => (p.from === room && mainRooms.has(p.to)) || (p.to === room && mainRooms.has(p.from)))
        ?? plan.passages.find(p => p.from === room || p.to === room);
      const at = passage ? (passage.from === room ? passage.points[0] : passage.points.at(-1)!)
        : plan.rooms.find(r => r.id === room)!.labelAt;
      const position = new THREE.Vector3(at[0] - plan.bounds[0] / 2, arena.floorY, at[1] - plan.bounds[1] / 2);
      const safe = new THREE.Vector3();
      if (!this.ctx.nav.nearestWalkable(position, safe)) safe.copy(position);
      this.sideRooms.add(room);
      this.challengeEntrances.push(new ChallengeEntrance(this.ctx, room, safe, parent,
        () => !this.encounterWaves && this.adventureState?.phase !== 'battle' && fightAlive(this.ctx.enemies) === 0
          && this.t >= this.nextEncounterAt && (!fight || fight.requires.every(id =>
            this.adventureState?.encounters?.find(e => e.id === id)?.phase === 'cleared')),
        () => {
          this.investigatedRooms.add(room);
          const info = this.adventureState?.encounters?.find(e => e.id === fight?.id);
          if (info) info.discovered = true;
          this.ctx.ui.toast(fight ? '支路挑战已开启 · 进入房间迎战守卫' : '入口已查明 · 深入房间探索', '#b591f2');
        },
        () => {
          const info = this.adventureState?.encounters?.find(e => e.id === fight?.id);
          if (info) info.discovered = true;
          this.ctx.ui.toast('发现隐秘入口 · 按 F 调查，或继续沿主路前进', '#b591f2');
        }));
    }
  }

  /** 遭遇的触发、推进与肃清：一次只打一场；没开的支路不会往别的战斗里加怪。终点战打完即清关，没有另外的祭坛波次。 */
  private updateWhiteboxEncounters(): void {
    const state = this.adventureState, arena = this.arena, ctx = this.ctx;
    if (!state || !arena || !ctx.player.alive || ctx.game.state !== 'playing') return;
    if (this.encounterWaves) {
      this.encounterWaves.update(this.t);
      if (this.encounterWaves.current >= 0) this.waveIndex = this.encounterWaves.current;
      if (this.encounterWaves.done && !this.view?.prologue?.trials?.pending && this.t - this.encounterWaves.lastActivity > .4 && fightAlive(ctx.enemies) === 0) {
        const info = state.encounters?.find(e => e.id === this.activeEncounterId);
        const fight = this.activeWhiteboxFight;
        if (info) {
          info.phase = 'cleared';
          sitePrize(ctx,this.stage);
          // 场景文档的据点：照 Unity 肃清（提示 + 吸取掉落 + 清场宝箱）。
          // 据点首领（4-1 三领主）的结算横幅「X · 平息」由关卡目标在倒下 6.3 s 后打：这里不另报「守卫已清除」
          if (fight?.site && fight.id === info.id) this.onSiteCleared(fight, true);
          else if (!info.id.startsWith('boss:')) ctx.ui.toast(`${info.label} · 守卫已清除`, '#a9dec7');
        }
        this.encounterWaves = null; this.activeEncounterId = null; this.activeWhiteboxFight = null;
        this.waveIndex = 0; this.waveCount = 0; this.nextEncounterAt = this.t + 1.5;
      }
      return;
    }
    if ((state.phase !== 'explore' && state.phase !== 'cleared') || this.t < this.nextEncounterAt || fightAlive(ctx.enemies) > 0) return;
    const player = ctx.player.position;
    // 不按关卡 floorY 筛高度：开放图的高低起伏大，同 Unity EncounterSite 只看水平距离，
    // 首领场的高度由它自己的 contains 判断（UnitySceneAdapter：首领场地面 ±6 m）
    const plan = this.layout?.whitebox?.plan;
    if (this.stage?.type === 'boss' && plan?.preparation
      && insidePlanRoom(plan, plan.preparation.room, player)) return;
    const candidate = this.whiteboxFights.find(fight => {
      // 可选的：白盒的支路房、场景据点里不自动触发的（藏宝点守军）要先在隐秘入口调查；可选又自动触发的场景据点（路遇、兽群）照 Unity 走近就打
      if (fight.optional && !fight.site?.autoTrigger && !this.investigatedRooms.has(fight.room)) return false;
      if (state.phase === 'cleared' && fight.final) return false;
      if (state.encounters?.find(e => e.id === fight.id)?.phase !== 'undiscovered') return false;
      if (fight.requires.some(id => state.encounters?.find(e => e.id === id)?.phase !== 'cleared')) return false;
      if (this.fightGate?.(fight.id)) return false;
      // A prepared boss starts across the main-room threshold, never from the shopping approach.
      if (this.stage?.type === 'boss' && plan?.preparation && !fight.contains(player)) return false;
      // Enter the actual room or its visible approach, never the same-radius room behind a wall.
      // Inside means some metres past the threshold (entryDepth), so the fight opens among the room's cover.
      const atApproach = Math.hypot(player.x - fight.facing.x, player.z - fight.facing.z) <= 3;
      if (!fight.contains(player, fight.entryDepth) && !atApproach) return false;
      // Unity 首领场同 Unity BossEncounter.PlayerInArena：场地范围 + 首领场地面 ±6 m（UnitySceneAdapter 的 contains）就开打，不看视线——
      // 2-4 的首领锚点在冰窟对岸、冰沿一圈 2.2 m 的冰窟边缘段挡着，出生营地又低于环台 8 m；3-3 的魔将出生在 10 m 高的火神殿高台上。
      // 只对首领场（boss:），普通遭遇照旧看视线
      if (fight.id.startsWith('boss:')) return true;
      // 封闭房间（触发区是多边形）：站进去就开打，不看视线
      if (fight.sightless) return true;
      // 场景据点照 Unity EncounterSite.ShouldTrigger / SeesSite：不要求视线的、或走到触发半径一半以内的直接开打；
      // 否则眼睛（离地 1.6 m）看得到场地中心或任一站位（各自离地 1.2 m，用场景文档里的真实高度）。原来瞄的是
      // 关卡 floorY + 1.2：起伏的开放图上那一点常埋在地下 10 多米，视线永远被地形挡住、遭遇开不了（2026-12-10，4-1 七处兽群）
      if (fight.site) {
        const s = fight.site;
        if (!s.requireSight || Math.hypot(player.x - fight.position.x, player.z - fight.position.z) <= s.triggerRadius * 0.5) return true;
        this.encounterEye.copy(player); this.encounterEye.y += 1.6;
        this.encounterTarget.set(fight.position.x, s.y + 1.2, fight.position.z);
        if (!ctx.world.segmentBlocked(this.encounterEye, this.encounterTarget)) return true;
        return fight.anchors.some(a => {
          this.encounterTarget.set(a.x, (a.y ?? s.y) + 1.2, a.z);
          return !ctx.world.segmentBlocked(this.encounterEye, this.encounterTarget);
        });
      }
      this.encounterEye.copy(player); this.encounterEye.y += 1.2;
      this.encounterTarget.set(fight.facing.x, arena.floorY + 1.2, fight.facing.z);
      return !ctx.world.segmentBlocked(this.encounterEye, this.encounterTarget);
    });
    if (!candidate) return;
    const info = state.encounters!.find(e => e.id === candidate.id)!;
    // A shared encounter may be approached through a different room (the inn's north warehouse).
    info.position.set(candidate.position.x, arena.floorY, candidate.position.z);
    const anchors = candidate.anchors.map(p => arenaAnchor(p, p.y ?? arena.floorY));
    const local: ArenaInfo = { ...arena, center: info.position.clone(), spawnAnchors: anchors,
      spawnPoints: candidate.points.map(p => new THREE.Vector3(p.x, (p as { y?: number }).y ?? arena.floorY, p.z)) };
    info.phase = 'active'; this.activeEncounterId = candidate.id; this.activeWhiteboxFight = candidate; this.lastProgress = this.t;
    const plans = candidate.plans;
    const boss = plans.some(w => w.entries.some(e => isBossId(e.enemyId)));
    this.waveIndex = 0; this.waveCount = boss ? 0 : plans.length;
    // 场景文档的据点带上场地级参数（WaveRunner 读距离带 / 在场上限 / 出场间隔，站位选点不查场地半径）和熔岩查询（熔岩爬出站位找冒出点）；白盒场地的区域原样
    const baseRegion = whiteboxSpawnRegion(candidate, arena.floorY);
    const region = candidate.site && baseRegion ? { ...baseRegion, site: candidate.site, lava: this.siteLava } : baseRegion;
    // 开战到第一波：场景据点按 Unity EncounterSpec.gather（EncounterSite.Activate：nextWaveAt = now + max(0, gather)），白盒 / 首领场照旧 0.4 s
    const runner = new WaveRunner(ctx, local, plans, this.t + (candidate.site ? candidate.site.gather : .4),
      new THREE.Vector3(candidate.position.x, arena.floorY, candidate.position.z),
      (i, n, hasBoss) => this.onWaveStart(i, n, hasBoss), region);
    if (candidate.final) { state.phase = 'battle'; this.waves = runner; }
    else this.encounterWaves = runner;
    // 场景文档的据点照 Unity EncounterSite.Activate 报开战（路遇只一行小提示）；
    // Unity 首领场的 label 是首领 id（boss_kunpeng…），首领刷出时另有名字横幅 / 登场演出的名字卡：这里不再压一条
    if (candidate.site) this.announceSiteStart(candidate, plans);
    else if (!(candidate.final || candidate.id.startsWith('boss:'))) ctx.ui.banner(candidate.label, candidate.final ? '清除终点守卫后开启出口' : '当前房间遭遇 · 清场后可继续选路', 2.5);
  }

  /**
   * 场景据点开战（Unity EncounterSite.Activate，EncounterSite.cs:367-371）：当场播 wave_start、报 encounter:started（战鼓等秘卷听它；
   * 首领战不报，同 onWaveStart 的老规矩）——不等集结（gather）后的第一波，onWaveStart 第一波也就不再播 / 不再报。
   * 提示：路遇只弹一行「路遇 · 名字」、不弹横幅；普通据点弹横幅「名字」，副标题按第一波：只有一波写提示，多波写「共 N 波 · 提示」（没有提示就只写「共 N 波」）
   */
  private announceSiteStart(fight: WhiteboxFight, plans: readonly WavePlan[]): void {
    const ctx = this.ctx, ui = ctx.ui;
    if (fight.site?.roadside) ui.toast(`路遇 · ${fight.label}`, '#ffc773');
    else {
      const hint = plans[0]?.hint || undefined;
      ui.banner(fight.label, plans.length > 1 ? `共 ${plans.length} 波${hint ? ` · ${hint}` : ''}` : hint, 2);
    }
    ctx.audio.play('wave_start');
    if (!plans.some(w => w.entries.some(e => isBossId(e.enemyId)))) ctx.events.emit('encounter:started', { id: fight.id, waves: plans.length });
  }

  /**
   * 场景据点肃清（Unity EncounterSite.Clear 的提示 + LootDirector.OnSiteCleared）：
   * 路遇只弹一行「名字 · 肃清」、普通据点弹「区域肃清」横幅，都播 stage_clear（announce = false：终点战的清关横幅已经报过）；
   * 然后场上掉落 0.8 s 后吸向玩家（每个场地都吸，在看有没有奖励之前），有奖励就落清场宝箱
   */
  private onSiteCleared(fight: WhiteboxFight, announce: boolean): void {
    const site = fight.site;
    if (!site) return;
    const ctx = this.ctx;
    if (announce) {
      if (site.roadside) ctx.ui.toast(`${fight.label} · 肃清`, '#ffd98c');
      else ctx.ui.banner('区域肃清', undefined, 2.5);
      ctx.audio.play('stage_clear');
    }
    // LootSystem.vacuum 不在 ILoot 接口上（同 PetBehaviours 的写法）
    (ctx.loot as ILoot & { vacuum?: (delay: number) => void }).vacuum?.(.8);
    const chest = this.siteChest(fight);
    if (!chest) return;
    ctx.loot.spawnChest(chest.position, chest.reward);
    ctx.ui.toast('宝箱出现了', '#ffda82');
  }

  /**
   * 清场宝箱（Unity LootDirector.OnSiteCleared + TierOf + Chest.Spawn）；没有奖励返回 null。
   *   位置：场地位置 + chestOffset（世界方向），4 m 内有导航面就吸过去（x / y / z 都换），再从上方 4 m 往下 12 m 投到地面（只改高度）；
   *   档位：首领关 = 首领档；场地编制里有精英、或写了升精英（promote > 0，EncounterSpec.ToSquads 会补精英记录）= 精英档；其余普通档
   */
  private siteChest(fight: WhiteboxFight): { position: THREE.Vector3; reward: RewardType; tier: ChestTier } | null {
    const site = fight.site;
    if (!site) return null;
    const tier: ChestTier = this.stage?.type === 'boss' ? 'boss'
      : site.promote > 0 || fight.plans.some(w => w.entries.some(e => e.elite)) ? 'elite' : 'normal';
    const reward = siteChestReward(site.reward, tier, Math.max(0, this.stage?.chapter ?? 0));
    if (!reward) return null;
    const ctx = this.ctx;
    const p = new THREE.Vector3(fight.position.x + site.chestOffset.x, site.y + site.chestOffset.y, fight.position.z + site.chestOffset.z);
    const snap = new THREE.Vector3();
    if (ctx.nav.nearestWalkable(p, snap) && snap.distanceTo(p) <= CHEST_NAV_SNAP) p.copy(snap);
    const ground = ctx.world.groundHeight(p.x, p.z, p.y + CHEST_RAY_UP);
    if (ground > -Infinity && ground >= p.y + CHEST_RAY_UP - CHEST_RAY_LENGTH) p.y = ground;
    return { position: p, reward, tier };
  }

  private discoverSites(): void {
    const state = this.adventureState, adventure = this.layout?.adventure, player = this.ctx.player;
    if (!state || !adventure || !player.alive || this.ctx.game.state !== 'playing') return;
    const plan = this.layout?.whitebox?.plan;
    for (const site of state.sites) {
      if (site.visited || Math.abs(player.position.y - site.position.y) > 3
        || Math.hypot(player.position.x - site.position.x, player.position.z - site.position.z) > AUTHORED_CHEST_VISIBILITY) continue;
      const authoredReward = plan?.rewards[Number(site.id.replace('whitebox-cache-', ''))];
      if (authoredReward && this.sideRooms.has(authoredReward.room) && !this.investigatedRooms.has(authoredReward.room)) continue;
      if (authoredReward && !insidePlanRoom(plan!, authoredReward.room, player.position)) continue;
      // Quiet branches (shop/treasure) reuse a combat floor plan but build no fights;
      // a guard that never exists must not lock its cache forever.
      if (authoredReward?.requires !== undefined && this.whiteboxFights.length > 0) {
        if (authoredReward.requires.some(id => state.encounters?.find(e => e.id === id)?.phase !== 'cleared')) continue;
      } else {
        const guard = authoredReward ? state.encounters?.find(e => this.whiteboxFights.some(f => f.id === e.id && f.room === authoredReward.room))
          : state.encounters?.find(e => e.siteId === site.id);
        if (guard && guard.phase !== 'cleared') continue;
      }
      this.encounterEye.copy(player.position); this.encounterEye.y += 1.2;
      this.encounterTarget.copy(site.position); this.encounterTarget.y += .6;
      if (this.ctx.world.segmentBlocked(this.encounterEye, this.encounterTarget)) continue;
      // 先登记再产生掉落，交互/奖励回调即使在同帧再次更新，也不能重复发现。
      site.visited = true;
      const source = adventure.sites.find(s => s.id === site.id);
      const reward = authoredReward?.reward ?? source?.reward;
      if (reward && reward !== 'none') this.ctx.loot.spawnChest(site.position.clone(), reward);
      this.ctx.ui.toast(`发现 ${site.label} · 支路物资已出现`, '#ffda82');
    }
  }

  /** 宝藏 / 商店：无敌人，视为已通过（清关结算推迟到第一帧） */
  private markFreeStage(): void {
    this.cleared = true;
    this.freePending = true;
    if (this.layout?.whitebox && this.adventureState) this.adventureState.phase = 'cleared';
  }

  // ───────────── 每帧 ─────────────

  update(dt: number): void {
    if (!this.stage || !this.arena) return;
    const ctx = this.ctx;
    this.t += dt;
    const t = this.t;
    this.view?.update(dt, t);
    for (const entrance of this.challengeEntrances) entrance.update(dt, t);
    this.updateWhiteboxEncounters();
    this.director?.update(dt);
    if (this.objective) {
      this.objective.update(dt);
      // 关卡目标完成（灵火 N / M）：没有遭遇在打时清关开出口（Unity LevelObjective.Completed → ExitPortal）
      if (this.objective.complete && !this.cleared && !this.encounterWaves && !this.waves) this.onCleared();
    }
    this.discoverSites();
    for (const p of this.portals) p.update(dt, t);

    if (this.freePending) {
      this.freePending = false;
      this.settleClear(this.stage);
      this.portalAt = t + PORTAL_DELAY_FREE;
    }
    if (this.waves && !this.cleared) {
      this.waves.update(t);
      if (this.waves.current >= 0) this.waveIndex = this.waves.current;
      if (this.waves.done && !this.view?.prologue?.trials?.pending && t - this.waves.lastActivity > 0.4 && t >= this.clearHoldUntil && fightAlive(ctx.enemies) === 0) this.onCleared();
    }
    if (this.layout?.whitebox && this.adventureState) {
      this.adventureState.spawnBlocked = (this.encounterWaves ?? this.waves)?.waitingForSpace ?? false;
    }
    if (this.cleanupAt >= 0 && t >= this.cleanupAt) {
      this.cleanupAt = -1;
      if (ctx.enemies.aliveCount() > 0) ctx.enemies.killAll();
    }
    if (this.portalAt >= 0 && t >= this.portalAt) {
      this.portalAt = -1;
      this.openExits();
    }
    if (this.victoryAt >= 0 && !this.victoryDone && t >= this.victoryAt) {
      this.victoryDone = true;
      this.victoryAt = -1;
      if (ctx.game.state === 'playing') ctx.game.endRun(true);
    }
    this.stuckTimer -= dt;
    if (this.stuckTimer <= 0) {
      this.stuckTimer = STUCK_CHECK;
      this.antiStuck();
    }
  }

  // ───────────── 波次 / Boss ─────────────

  private onWaveStart(index: number, total: number, hasBoss: boolean): void {
    const ctx = this.ctx;
    this.waveIndex = index;
    this.lastProgress = this.t;
    ctx.events.emit('wave:started', { index, total });
    const runner = this.encounterWaves ?? this.waves;
    // 场景据点的开战音效 / 事件在开战那一刻就报过了（announceSiteStart）：第一波不再播、不再报（Unity StartWave 只在 index > 0 时播 wave_start）
    const siteOpening = index === 0 && !!this.activeWhiteboxFight?.site;
    // 据点开战（Unity EncounterSite.Activate → EncounterStarted，战鼓等秘卷听它）：一场只报一次；首领战（Unity BossEncounter）不报
    if (index === 0 && !siteOpening && !runner?.waves.some(w => w.entries.some(e => isBossId(e.enemyId)))) {
      ctx.events.emit('encounter:started', { id: this.activeEncounterId, waves: total });
    }
    if (!siteOpening) ctx.audio.play('wave_start');
    if (!hasBoss) {
      const plan = runner?.waves[index];
      if (this.activeWhiteboxFight?.site) {
        // 场景据点（Unity EncounterSite.StartWave）：第一波不另报（开战提示已经说了，路遇只那一行）；之后每波一条横幅「第 i / n 波 · 标题」，副标题是这一波的提示
        if (index > 0 && total > 1) ctx.ui.banner(`第 ${index + 1} / ${total} 波${plan?.label ? ` · ${plan.label}` : ''}`, plan?.hint || undefined, 2.2);
      } else ctx.ui.toast(plan?.label ? `${plan.label} · 第 ${index + 1} / ${total} 波`
        : total > 1 && index === total - 1 ? `第 ${index + 1} / ${total} 波 · 最后一波` : `第 ${index + 1} / ${total} 波`);
    }
  }

  /** 天生精英登场：「精英 · 这间房」横幅、顶部血条（死了血条自己收起）、低吼、震屏 */
  private presentElite(e: IEnemy): void {
    const ctx = this.ctx;
    const where = this.activeWhiteboxFight?.label;
    ctx.ui.banner(e.displayName || e.def.name, where ? `精英 · ${where}` : '精英', 2.8);
    ctx.ui.setBoss(e);
    ctx.audio.play('boss_roar', { position: e.position, volume: 0.55, pitch: 1.25 });
    ctx.fx.shake(0.35, 0.4);
  }

  private onEnemySpawned(e: IEnemy): void {
    if (!this.stage) return;
    // 召唤物（狐巫隔几秒召一面冰壁）的出现 / 消失不算战斗有进展：原来算，残敌「30 s 没进展」永远等不到（2026-12-10，2-1 冰柱林）
    if (!summoned(e)) this.lastProgress = this.t;
    // 据点加量摊薄 / 驻守点减半（Unity EncounterSite.RewardFactor）
    CombatDirector.applySiteReward(e, unityFightRewardFactor(this.activeWhiteboxFight));
    if (!e.isBoss) {
      // 天生精英（第一章的肥遗、颙、九色鹿、铁甲将军、载乐驼：定义里 rank = 'elite'）登场：名号横幅 + 顶部血条 + 一声吼 + 震一下——
      // 精英战是一关的高潮，和首领战一样要有个「它来了」的时刻（首领在场时不抢首领的血条）
      if (e.def.rank === 'elite' && this.bosses.length === 0) this.presentElite(e);
      return;
    }
    if (this.bosses.includes(e)) return;
    this.bosses.push(e);
    // 名号横幅与血条由关卡导演负责（Boss 登场结束时只补一条弱点提示）；吼叫与震屏由 Boss 自己的登场演出负责
    const ctx = this.ctx;
    // 有登场演出的首领（旱魃）由演出自己打电影式名字卡
    if (!(e as { introDirected?: boolean }).introDirected) ctx.ui.banner(e.displayName, this.arena ? `首领 · ${this.arena.theme.name}` : '首领', 3);
    ctx.ui.setBoss(e);
  }

  private onEnemyKilled(e: IEnemy): void {
    if (!this.stage) return;
    if (!summoned(e)) this.lastProgress = this.t;
    if (!e.isBoss) return;
    this.bosses = this.bosses.filter((b) => b !== e && b.alive);
    const ctx = this.ctx;
    if (this.bosses.length > 0) {
      ctx.ui.setBoss(this.bosses[0]);
      return;
    }
    // 不调用 setBoss(null)：血条自己显示「已击破」并在 1.8 秒后收起
    if ((this.stage.type === 'boss' || this.unityDocument?.prologue && this.activeWhiteboxFight?.final) && !this.cleared) {
      // 首领倒下：取消剩余波次，残余爪牙随之溃散，等死亡演出接近尾声再结算
      this.waves?.cancel();
      this.cleanupAt = this.t + BOSS_CLEANUP_DELAY;
      this.clearHoldUntil = this.t + BOSS_CLEAR_HOLD;
      // 最终首领：胜利已定，不再因残留的弹幕 / 危险区判负
      if (ctx.runPlan.isFinalStage(this.stage)) this.protectPlayer(BOSS_CLEAR_HOLD + VICTORY_DELAY + 1);
    }
  }

  // ───────────── 清关 / 出口 ─────────────

  /** 清关结算：计数、魂晶、事件（战斗关清场时与宝藏 / 商店关载入后各一次） */
  private settleClear(stage: StageNode): void {
    const ctx = this.ctx;
    sitePrize(ctx,stage);
    ctx.run.stagesCleared++;
    ctx.run.essence += CLEAR_ESSENCE;
    ctx.events.emit('stage:cleared', { stage });
  }

  private onCleared(): void {
    const stage = this.stage;
    const arena = this.arena;
    if (this.cleared || !stage || !arena) return;
    const ctx = this.ctx;
    this.cleared = true;
    if (this.adventureState) {
      this.adventureState.phase = 'cleared';
      // 清关只结掉正在打的那一场；没打过的支路不算肃清——守着物资的据点要真打过才给，跳过支路不能顶替它的前置。
      for (const encounter of this.adventureState.encounters ?? []) {
        if (encounter.phase === 'active') encounter.phase = 'cleared';
      }
    }
    this.waves?.cancel();
    // 终点战本身也是场景据点（Unity 没有「终点场地」，它和别的据点一样落自己的清场宝箱）：先记下来，清关横幅之后再结算。
    // 关卡目标触发的清关这时没有在打的据点，自然跳过
    const finalSite = this.activeWhiteboxFight?.site ? this.activeWhiteboxFight : null;
    this.encounterWaves?.cancel(); this.encounterWaves = null; this.activeEncounterId = null;
    this.activeWhiteboxFight = null;
    this.bosses = [];
    this.settleClear(stage);
    ctx.audio.play('stage_clear');

    const next = ctx.runPlan.nextOptions(ctx.run);
    this.exits = next;
    if (next.length === 0) {
      this.scheduleVictory();
    } else {
      const sub = this.unityDocument?.prologue ? '将军已渡 · 过门后可在古井休整' : stage.type === 'boss'
        ? '首领伏诛 · 生命已完全恢复'
        : stage.reward !== 'none' ? `奖励：${ctx.runPlan.rewardLabel(stage.reward)}` : '前路已开';
      ctx.ui.banner('区域肃清', sub, 2.8);
      if (stage.reward !== 'none') ctx.loot.spawnChest(arena.rewardPoint.clone(), stage.reward);
      this.portalAt = this.t + PORTAL_DELAY_CLEAR;
    }
    // 横幅和 stage_clear 上面已经报过：这里只吸取掉落、落场地自己的宝箱
    if (finalSite) this.onSiteCleared(finalSite, false);
    if (stage.type === 'boss' && ctx.player.alive) ctx.player.heal(ctx.player.maxHp());
  }

  private scheduleVictory(): void {
    if (this.victoryAt >= 0 || this.victoryDone) return;
    this.ctx.ui.banner('灵火破晓', '深渊已平 · 凯旋而归', VICTORY_DELAY);
    this.protectPlayer(VICTORY_DELAY + 1);
    this.victoryAt = this.t + VICTORY_DELAY;
  }

  /** 胜负已定后的无敌（不覆盖更长的无敌，例如调试无敌） */
  private protectPlayer(seconds: number): void {
    const p = this.ctx.player;
    if (p.alive) p.invulnerableTime = Math.max(p.invulnerableTime, seconds);
  }

  /** 清关后只开启一个主线出口，可选挑战留在当前关卡。 */
  private openExits(): void {
    const arena = this.arena;
    if (!arena) return;
    const ctx = this.ctx;
    const opts = this.exits ?? ctx.runPlan.nextOptions(ctx.run);
    this.exits = null;
    if (opts.length === 0) {
      this.scheduleVictory();
      return;
    }
    const pts = arena.portalPoints;
    if (this.view?.prologue) {
      this.view.prologue.openExit(opts[0]);
      return;
    }
    const parent = this.view?.group ?? ctx.stageGroup;
    const c = arena.center;
    {
      const p = pts.length > 0 ? pts[Math.min(pts.length - 1, 1)] : c;
      // 朝向竞技场中心，吸附到 90° 以便石框碰撞盒与模型一致
      const raw = Math.atan2(c.x - p.x, c.z - p.z);
      const yaw = Math.round(raw / (Math.PI / 2)) * (Math.PI / 2);
      this.portals.push(new Portal(ctx, opts[0], p, yaw, parent));
      if (this.adventureState) this.adventureState.exit = p.clone();
    }
    ctx.ui.toast('主线出口已开启 · 可先回头探索，再前往下一关');
  }

  // ───────────── 防卡关 ─────────────

  /**
   * 每 0.5 秒：出界 / 数值异常的敌人拉回场内；最后的残敌长时间没有进展时传送到玩家附近；玩家掉出世界兜底。
   * 寻常的「顶墙」由敌人自己的卡死绕行（StandardEnemy.navigate）与 EnemyBase 的侧向直线检测处理，
   * 这里不再做瞬移式推挤（人群互相推挤时会被误判，表现为敌人原地闪现）。
   */
  /**
   * 导航面约束（Unity 导出图）：Unity 的敌人是 NavMeshAgent，离不开导航面；网页的敌人是带碰撞的刚体，会走 / 跳 / 被挤到导航面
   * 覆盖不到的地方——2026-12-10 机器人实打：2-1 冰柱林五只猩猩和狐妖一只踩一只摞到导航面上方 8–17 m、追不过来也下不来；
   * 2-2 玉京殿前两只青鸟钻进殿前台地底下 14 m 悬停。它们活着这一场就清不掉，后面的遭遇也全开不了。
   * 地面怪离最近的导航面高出 5 m 以上或低 2.5 m 以上、飞的钻到导航面以下 2.5 m，连续 4 秒（跳扑、击飞、出场跳崖这些一下子的不算）
   * 就放回那个导航点（飞的放在它上方悬停高度；那个点和玩家不连通时放到玩家附近）。只管 Unity 导出的开放地形图——第一章的房间、白盒平地照旧，
   * 肥遗这类钻沙的、首领、游荡的怪、看不见 / 打不着的（在钻地、在出场）都不管
   */
  private navGuard(): void {
    const ctx = this.ctx, a = this.arena, doc = this.unityDocument;
    if (!a?.openTerrain || !doc || (typeof doc.scene === 'string' && doc.scene.startsWith('Redo/'))) return;
    const now = this.t;
    for (const e of ctx.enemies.list) {
      if (!e.alive || e.isBoss || e.ambient || e.untargetable || !e.root.visible) continue;
      const p = e.position;
      if (!Number.isFinite(p.x + p.y + p.z) || !ctx.nav.nearestWalkable(p, _w) || Math.hypot(_w.x - p.x, _w.z - p.z) > 12) {
        this.offNavSince.delete(e);
        continue;
      }
      const dy = p.y - _w.y;
      const off = e.flying ? dy < -2.5 : dy > 5 || dy < -2.5;
      if (!off) { this.offNavSince.delete(e); continue; }
      const since = this.offNavSince.get(e);
      if (since === undefined) { this.offNavSince.set(e, now); continue; }
      if (now - since < 4) continue;
      this.offNavSince.delete(e);
      // 那个导航点和玩家不连通（它就是因为走不过去才顺着崖壁直线往上爬的——2-1 冰柱林旁那面几十米的崖壁）：放回去它马上又爬，
      // 直接放到玩家附近 10–16 m 的可走点（同残敌传送）；连通的才放回原处
      _path.length = 0;
      if (!ctx.nav.findPath(_w, ctx.player.position, _path) && ctx.nav.randomWalkable(ctx.player.position, 10, 16, _v) && this.whiteboxRecoveryPoint(e, _v)) _w.copy(_v);
      const lift = e.flying ? Math.max(2.5, (e as { hoverHeight?: number }).hoverHeight ?? 3) : 0.05;
      e.position.set(_w.x, _w.y + lift, _w.z);
      e.velocity.set(0, 0, 0);
      ctx.fx.spawnEffect(e.position, e.def.color ?? 0xff4455);
    }
  }

  private antiStuck(): void {
    const ctx = this.ctx;
    const a = this.arena;
    if (!a) return;
    // 开放地形（Unity 导出图的高度场）：floorY 只是参考高度，和脚下的地面能差几十米（2-1 是 47.6、东岸台地地面在 11；
    // 2-2 是 −1.9、殿前台地在 25）。高度只按掉落线判，拉回时用导航点的真实高度。原来按 floorY ± 判：2-2 的青鸟飞到 38 m
    // 就算「出界」，每 0.5 秒被拽回 floorY + 2.5 = 0.6 m——埋进殿前台地底下出不来，那一场永远清不掉（2026-12-10）
    const open = !!a.openTerrain;
    this.navGuard();
    let alive = 0;
    for (const e of ctx.enemies.list) {
      if (!e.alive) continue;
      // 游荡的怪（4-1 的穷奇）、召唤物（狐巫的冰壁这类不掉东西的）不算残敌；出界照样拉回
      if (!e.ambient && !summoned(e)) alive++;
      const p = e.position;
      const bad = !Number.isFinite(p.x + p.y + p.z)
        || p.x < a.minX - 0.5 || p.x > a.maxX + 0.5 || p.z < a.minZ - 0.5 || p.z > a.maxZ + 0.5
        || (open ? p.y < (a.killY ?? a.floorY - 25)
          : (p.y < a.floorY - 3 && !(ctx.world.groundHeight(p.x, p.z, p.y + 1) > p.y - 3)) || p.y > a.floorY + 40);
      if (!bad) continue;
      _v.set(
        Number.isFinite(p.x) ? Math.min(a.maxX - 1, Math.max(a.minX + 1, p.x)) : a.center.x,
        open && Number.isFinite(p.y) && p.y > (a.killY ?? a.floorY - 25) ? p.y : a.floorY,
        Number.isFinite(p.z) ? Math.min(a.maxZ - 1, Math.max(a.minZ + 1, p.z)) : a.center.z,
      );
      ctx.nav.nearestWalkable(_v, _v);
      // A non-finite body can never be hit or cleared: relax the keep-away rule, and if the room still
      // has no legal station, use the clamped walkable point rather than leave it at NaN.
      const corrupt = !Number.isFinite(p.x + p.y + p.z);
      if (!this.whiteboxRecoveryPoint(e, _v)) {
        if (!corrupt) continue;
        this.whiteboxRecoveryPoint(e, _v, true);
      }
      this.placeEnemy(e, _v, false);
    }

    // 残敌（照 Unity EncounterSite.Unstick）：停住了（没有排队的、也不在等下一波的倒计时）又 30 s 没进展——最后 1–2 只全部传送到玩家附近；
    // 剩得更多时只传送打不着的：导航上没有路通到玩家、或在 45 m 以外的（2026-12-10，2-1 冰柱林三只掉到低 13 m、和场地不连通的平台上，
    // 第一波剩三只、第二波要等剩一只才来，原来要求「全刷完、只剩 ≤ 2 只」，这一场就成了死局）。首领战中不算——玩家正在打首领
    const w = this.encounterWaves ?? this.waves;
    if (w && w.stalled && (!this.cleared || this.encounterWaves !== null) && alive > 0 && this.bosses.length === 0) {
      const since = this.t - Math.max(this.lastProgress, w.lastActivity);
      if (since >= STRAGGLER_TIME) {
        this.lastProgress = this.t;
        const few = alive <= 2;
        let moved = 0;
        for (const e of ctx.enemies.list) {
          if (!e.alive || e.isBoss || e.ambient || summoned(e)) continue;
          if (!few && !this.outOfReach(e)) continue;
          // 落点离玩家至少 10 m（whiteboxRecoveryPoint 的规矩）：直接在 10–16 m 里取。原来取 6–11 m，大半落空，场景据点的备选又只有
          // 场地中心一个点（玩家多半就站在那儿），残敌传送十有八九传不出去
          if (!ctx.nav.randomWalkable(ctx.player.position, 10, 16, _v)) continue;
          if (!this.whiteboxRecoveryPoint(e, _v)) continue;
          this.placeEnemy(e, _v, true);
          moved++;
        }
        if (moved > 0) ctx.ui.toast('残敌现身！');
      }
    }

    // 玩家掉出世界兜底
    const pp = ctx.player.position;
    // 低于 floorY 15 m 但脚下还有地面的不算掉出去（Unity 1-4：floorY 是台地上的出生点，月牙泉泉床低 17 m）
    if (ctx.player.alive && (!Number.isFinite(pp.x + pp.y + pp.z) || (pp.y < a.floorY - 15 && !(ctx.world.groundHeight(pp.x, pp.z, pp.y + 1) > pp.y - 3))
      || pp.x < a.minX - 3 || pp.x > a.maxX + 3 || pp.z < a.minZ - 3 || pp.z > a.maxZ + 3)) {
      ctx.player.teleport(a.playerSpawn.clone(), a.playerYaw);
    }
  }

  /** 打不着：导航上没有路从它通到玩家，或者在 45 m 以外 */
  private outOfReach(e: IEnemy): boolean {
    const player = this.ctx.player.position;
    if (e.position.distanceTo(player) > 45) return true;
    _path.length = 0;
    return !this.ctx.nav.findPath(e.position, player, _path);
  }

  /** Recovery teleports obey the same room boundary as arrivals in the blockout. */
  private whiteboxRecoveryPoint(enemy: IEnemy, preferred: THREE.Vector3, nearPlayer = false): boolean {
    const fight = this.activeWhiteboxFight;
    if (!this.layout?.whitebox || !fight) return true;
    // radius and height already carry the art scale and elite scale.
    const width = enemy.radius + .15, height = enemy.height + .1;
    const player = this.ctx.player.position;
    // 开放地形按点自己的高度查（导航点 / 场地中心候选点带着真实高度），不按 floorY
    const open = !!this.arena!.openTerrain;
    const yOf = (p: { x: number; z: number; y?: number }) => open && Number.isFinite(p.y) ? p.y! : this.arena!.floorY;
    const legal = (p: { x: number; z: number; y?: number }) => (nearPlayer || Math.hypot(p.x - player.x, p.z - player.z) >= 10)
      && fight.contains(p, width) && this.ctx.nav.isWalkable(p.x, p.z)
      && !this.ctx.world.overlapsBody(p.x, yOf(p), p.z, width, height);
    if (legal(preferred)) return true;
    const best = fight.points.filter(legal).sort((a, b) => Math.hypot(a.x - preferred.x, a.z - preferred.z)
      - Math.hypot(b.x - preferred.x, b.z - preferred.z))[0];
    if (!best) return false;
    preferred.set(best.x, yOf(best), best.z); return true;
  }

  private placeEnemy(e: IEnemy, to: THREE.Vector3, fx: boolean): void {
    // 开放地形：放在目标点（导航点）的真实高度上；白盒平地照旧放在 floorY
    const floor = this.arena?.openTerrain && Number.isFinite(to.y) ? to.y : this.arena?.floorY ?? 0;
    e.position.set(to.x, floor + (e.flying ? 2.5 : 0.05), to.z);
    e.velocity.set(0, 0, 0);
    if (fx) {
      this.ctx.fx.spawnEffect(e.position, e.def.color ?? 0xff4455);
      this.ctx.audio.play('enemy_spawn', { position: e.position, volume: 0.6 });
    }
  }
}
