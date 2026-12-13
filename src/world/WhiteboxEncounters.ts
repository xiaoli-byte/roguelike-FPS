/**
 * 一场遭遇的运行时数据（场景据点 / 首领场：WhiteboxFight）、行旅图（AdventureLayout）和刷怪区域。
 * UnitySceneAdapter 从场景文档编出来，StageDirector / WaveRunner 消费。名字里的 Whitebox 是手写白盒年代留下的（那套地图 2026-12-11 已拆）。
 */
import * as THREE from 'three';
import type { WavePlan } from '../core/types';
import type { AdventureLayout, AdventureSpawnAnchor, LevelLayout, P2 } from './LevelTypes';
import type { WhiteboxPlan } from './WhiteboxTypes';
import type { SpawnRegion } from './WaveRunner';

export interface WhiteboxFight {
  id: string; label: string; room: string; final: boolean; optional: boolean; position: P2; facing: P2;
  anchors: AdventureSpawnAnchor[]; points: P2[]; radius: number; plans: WavePlan[];
  contains: (point: P2, halfWidth?: number) => boolean;
  /**
   * How far inside the room (metres, on every side) the player must be before the fight starts, so it opens
   * in the room among its cover instead of on the threshold where every melee enemy funnels into the door.
   */
  entryDepth: number;
  requires: string[];
  /** 开打不看视线（触发区是一间封闭房间的多边形，UnityEncounter.area）：站进去就开打 */
  sightless?: boolean;
  /** 场地级编排（场景文档的据点才有；首领场没有，全按旧规则） */
  site?: FightSite;
}

/** Unity 据点的场地级参数（UnityEncounterSpecFields + 清场奖励 / 路遇身份），缺省按 Unity EncounterSpec */
export interface FightSite {
  /** 明确编排了双线进场的房间。按编制的方向选口，只有不安全时换口。 */
  authoredLanes?: boolean;
  /** 大型地面敌人的净空区（世界坐标）。null 表示该室不接纳，未提供则沿用原关卡的选点。 */
  largeGround?: { x:number; z:number; w:number; d:number } | null;
  /** 来自关卡场景文档（level.json，原 Unity 场景）：站位选点不查场地半径、不把场地中心当候选（Unity SpawnStations.Safe 不查） */
  source: 'scene';
  /** 场地中心高度（场景文档的 position[1]） */
  y: number;
  gather: number;
  promote: number;
  squadAffix: string;
  maxAlive: number;
  minPlayerDistance: number;
  maxPlayerDistance: number;
  stagger: number;
  armRadius: number;
  /** 清场奖励（Unity EncounterSite.reward 语法：'scroll' / 'weapon:min=1' …；'' = 没有）与宝箱偏移（世界方向，米） */
  reward: string;
  chestOffset: { x: number; y: number; z: number };
  roadside: boolean;
  /**
   * 触发（Unity EncounterSite.ShouldTrigger / SeesSite）：triggerRadius 用来算「走得够深就不看视线」（半径一半以内）；
   * requireSight = false 的不看视线；autoTrigger = 走近自动开打。可选（optional）又自动触发的是路遇、兽群，
   * 照 Unity 走近就打；不自动的（藏宝点守军）才藏在隐秘入口后面、调查了才开
   */
  triggerRadius: number;
  requireSight: boolean;
  autoTrigger: boolean;
}

/** 平面图坐标（米，x 向右、y 向南，原点在左上）→ 世界坐标（场地居中） */
function whiteboxPoint(plan: WhiteboxPlan, at: readonly number[]): P2 {
  return { x: at[0] - plan.bounds[0] / 2, z: at[1] - plan.bounds[1] / 2 };
}

export function buildWhiteboxAdventure(L: LevelLayout, fights: WhiteboxFight[]): AdventureLayout {
  const plan = L.whitebox!.plan;
  const final = fights.find(f => f.final);
  const objective = final?.position ?? whiteboxPoint(plan, plan.exit.at);
  return { designId: plan.id, title: plan.title, routeHint: '沿主路推进；留意隐秘入口，可自行决定是否调查。',
    objective, paths: plan.passages.map(p => ({ width: p.width, points: p.points.map(point => whiteboxPoint(plan, point)) })),
    zones: plan.rooms.map(r => ({ id: r.id, label: r.label, ...whiteboxPoint(plan, r.labelAt), radius: 8 })),
    sites: plan.rewards.map((r, i) => ({ id: `whitebox-cache-${i}`, label: r.label, ...whiteboxPoint(plan, r.at), reward: r.reward ?? (i % 2 ? 'scroll' : 'coins') })),
    encounters: fights.filter((f, i) => fights.findIndex(other => other.id === f.id) === i).map(f => ({ id: f.id, label: f.label,
      kind: plan.rewards.some(r => r.room === f.room) && !f.final ? 'cache' : 'approach',
      ...f.position, triggerRadius: f.radius, arenaRadius: f.radius, anchors: f.anchors,
      siteId: plan.rewards.findIndex(r => r.room === f.room) >= 0 ? `whitebox-cache-${plan.rewards.findIndex(r => r.room === f.room)}` : undefined,
    })), spawnAnchors: final?.anchors ?? [],
  };
}

export function whiteboxSpawnRegion(fight: WhiteboxFight, floorY: number): SpawnRegion {
  return { center: new THREE.Vector3(fight.position.x, floorY, fight.position.z), minRadius: 0,
    maxRadius: fight.radius, minPlayerDistance: 10, contains: (point, halfWidth) => fight.contains(point, halfWidth) };
}
