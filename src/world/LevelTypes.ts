/**
 * 关卡布局的数据类型（UnitySceneAdapter.unityLayout 从场景文档编出来，StageDirector / LevelCollision 消费）。
 */
import type { AnchorRole, RewardType, StageType, ThemeId } from '../core/types';
import type { WhiteboxMetadata } from './WhiteboxTypes';

export interface P2 { x: number; z: number }

/** Optional discoveries are independent of the chapter's clear reward. */
export interface AdventureSite extends P2 { id: string; label: string; reward: RewardType }
export interface AdventureZone extends P2 { id: string; label: string; radius: number }
export interface AdventurePath { points: P2[]; width: number }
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
}

export interface LayoutBox {
  minX: number; minY: number; minZ: number;
  maxX: number; maxY: number; maxZ: number;
  /** 碰撞标签 */
  tag: string;
  noRaycast: boolean;
  obb?: { center: [number, number, number]; size: [number, number, number]; rotation: [number, number, number, number] };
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
  playerSpawn: P2;
  playerYaw: number;
  spawnPoints: P2[];
  rewardPoint: P2;
  portalPoints: P2[];
  shopPoint: P2;
  /** Boss 登场点（非 Boss 关 = 中心） */
  bossPoint: P2;
  center: P2;
  /** 行旅图 / 探索数据（遭遇、藏宝点、路线）：unityLayout 建完布局后补上 */
  adventure?: AdventureLayout;
  /** 这张图的平面数据（从场景文档编出来的平面图 + 可走范围） */
  whitebox?: WhiteboxMetadata;
  unityHeightfield?: boolean;
}
