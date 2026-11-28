/**
 * 关卡布局的数据类型（LevelGen 产出，ArenaBuilder / StageDirector 消费）。
 */
import type { AnchorRole, RewardType, StageType, ThemeId } from '../core/types';
import type { WhiteboxMetadata } from './WhiteboxTypes';

export interface P2 { x: number; z: number }

/** Optional discoveries are independent of the chapter's clear reward. */
export interface AdventureSite extends P2 { id: string; label: string; reward: RewardType }
export interface AdventureZone extends P2 { id: string; label: string; radius: number }
export interface AdventurePath { points: P2[]; width: number }
/** Width/depth are world-axis footprints; yaw is a quarter turn. */
export interface AdventureRock extends P2 { width: number; depth: number; height: number; yaw: number; ridge?: string }
export interface AdventureSpawnAnchor extends P2 {
  /** 'auto' = Unity StationRole.Auto（不挑角色，选点不加不减） */
  role: AnchorRole; lane: number;
  /** World height of a raised station (a deck top); omitted for arena-floor stations. */
  y?: number;
  /** 高台站位（Unity SpawnAnchor.elevated，WaveRunner.anchorBonus） */
  elevated?: boolean;
  /** 站位周围散开的半径（米，Unity SpawnAnchor.spread）；没有 = 只用站位本身 */
  spread?: number;
  /** 这个站位给哪种出场方式（Unity SpawnMode 枚举整数，CombatDirector.spawnModeOf 转名字）；没有 = 现身 */
  mode?: number;
  /** 站位朝向（水平单位向量 x / z）：埋伏站岗、跃下落地朝向 */
  facing?: P2;
  /** 飞临入场点 / 熔岩冒出点、跃下起跳点、增援门门后出生点（世界坐标） */
  entry?: P3;
  dropFrom?: P3;
  gate?: P3;
  /** 增援门要先开的门（门物体的 scenePath） */
  gateDoor?: string;
}
export interface P3 extends P2 { y: number }
export interface AdventureEncounter extends P2 {
  id: string;
  label: string;
  kind: 'approach' | 'cache';
  triggerRadius: number;
  arenaRadius: number;
  siteId?: string;
  anchors: AdventureSpawnAnchor[];
}
export interface AdventureLayout {
  designId?: string;
  title?: string;
  routeHint?: string;
  mapImage?: { url: string; area: [number, number, number, number] };
  encounters?: AdventureEncounter[];
  spawnAnchors?: AdventureSpawnAnchor[];
  objective: P2;
  sites: AdventureSite[];
  zones: AdventureZone[];
  paths: AdventurePath[];
  rocks: AdventureRock[];
}

/** 盒子外观：ArenaBuilder 据此选择绘制方式（collider / invisible 不绘制） */
export type BoxLook =
  | 'wall' | 'tower' | 'pilaster' | 'gatePillar'
  | 'platform' | 'stair' | 'parapet' | 'post' | 'roof'
  | 'lowWall' | 'crate' | 'pillar' | 'ruin' | 'stele' | 'steleBase' | 'lintel'
  | 'galleryRoof' | 'counter'
  | 'collider' | 'invisible';

export interface LayoutBox {
  minX: number; minY: number; minZ: number;
  maxX: number; maxY: number; maxZ: number;
  look: BoxLook;
  /** 碰撞标签 */
  tag: string;
  /** 障碍物组（0 = 结构，永不移除；>0 可在连通性修复时整组移除） */
  group: number;
  noRaycast: boolean;
  /** 0..1 视觉随机值 */
  v: number;
  obb?: { center: [number, number, number]; size: [number, number, number]; rotation: [number, number, number, number] };
}

export type DecoKind =
  | 'gate' | 'door' | 'wallBanner' | 'banner'
  | 'brazier' | 'stoneLantern' | 'lanternPost' | 'lanternString' | 'stall'
  | 'cactus' | 'statue' | 'dune'
  | 'pine' | 'crystal' | 'snowdrift'
  | 'spike' | 'rock' | 'pots' | 'landmark';

/** A generated, solid landmark's local-space envelope before its scale/yaw. */
export interface DecoFootprint { width: number; depth: number; height: number }

/** Published Hunyuan building modules; local envelopes are never stretched per axis. */
export interface SceneArchitecturePlacement extends P2 {
  assetId: string;
  type: 'wall' | 'gate';
  y: number;
  yaw: number;
  s: number;
  envelope: DecoFootprint;
  /** True ground-level opening in the generated gate, before the uniform scale. */
  passage?: { width: number; height: number };
  court: 'arrival' | 'west' | 'east' | 'north' | 'shrine';
}

export interface Deco {
  kind: DecoKind;
  x: number; y: number; z: number;
  /** 模型 +Z 朝向（rotation.y） */
  yaw: number;
  s: number;
  /** 尺寸参数（半宽 / 跨度 / 高度），含义随 kind 变化 */
  w: number;
  h: number;
  v: number;
  group: number;
  /** 带点光源 */
  lit: boolean;
  /** Hunyuan 场景资产的陈设用途，便于检视与生成期验证。 */
  sceneRole?: 'focal' | 'gateway' | 'alcove' | 'corner' | 'platform';
  /** 同组物件的构图层次：主景高件、陪衬矮件、零散点景。 */
  sceneLayer?: 'principal' | 'support' | 'accent';
  /** Full rectangular collision volume for architectural art, never a walkable interior. */
  footprint?: DecoFootprint;
}

export interface RuneMark { x: number; z: number; r: number; gold: boolean }

/**
 * 高台与它的台阶（导航用）：地面网格只覆盖地面，敌人上下高台必须经过 foot ↔ head。
 * 矩形均为地面投影（旋转后仍轴对齐）。
 */
export interface RampInfo {
  /** 台面矩形与顶面高度（相对 floorY） */
  x0: number; z0: number; x1: number; z1: number;
  top: number;
  /** 台阶矩形 */
  sx0: number; sz0: number; sx1: number; sz1: number;
  /** 台阶脚下的落脚点（地面，生成期已校验可达） */
  foot: P2;
  /** 台阶顶端进入台面的点 */
  head: P2;
  group: number;
}

export interface LevelLayout {
  type: StageType;
  theme: ThemeId;
  half: number;
  minX: number; minZ: number; maxX: number; maxZ: number;
  floorY: number;
  wallThickness: number;
  wallHeight: number;
  boxes: LayoutBox[];
  decos: Deco[];
  /** 点光源位置（数量恒定为 LIGHT_COUNT，避免换关时灯光数量变化导致着色器重编译） */
  lights: { x: number; y: number; z: number }[];
  runes: RuneMark[];
  /** 高台台阶（敌人上下高台的通道） */
  ramps: RampInfo[];
  playerSpawn: P2;
  playerYaw: number;
  spawnPoints: P2[];
  rewardPoint: P2;
  portalPoints: P2[];
  shopPoint: P2;
  /** Boss 登场点（非 Boss 关 = 中心） */
  bossPoint: P2;
  center: P2;
  /** 生成期可达性校验点（台阶口等） */
  checks: (P2 & { g: number })[];
  /** Semi-open exploration region used by combat and elite stages. */
  adventure?: AdventureLayout;
  architecture?: SceneArchitecturePlacement[];
  /** Authored technical blockout, drawn and collided from the same metre-scale data. */
  whitebox?: WhiteboxMetadata;
  unityHeightfield?: boolean;
}
