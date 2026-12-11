/**
 * 雷泽雷神（leize.ts）要场地给它的东西。原来由 4-4 神山海子的开放湖景提供（2026-12-11 随开放大图一起删掉，旧实现见 tag open-world-final）；
 * 后三章重做后的 4-4 首领场（docs/level-design/scenes-v4/ch4.md「沿用现有首领设计」）照这份接口把湖面、导雷柱、碰撞、天气交进来，
 * 进关时 setLeizeArena(场地)，离开时 setLeizeArena(null)。场地的尺寸约定在 spec.ts（湖心在原点、湖面高度 LAKE.level）。
 */
import type * as THREE from 'three';
import type { KnockBack, PlayCtx } from '../plateau/play/core';
import type { CollisionWorld } from '../plateau/walker';
import type { Weather } from '../plateau/weather';

/** 首领会话：PlayCtx（打玩家、落雷、元素、演出……）再加两个小工具 */
export interface LeizeSession extends PlayCtx {
  /** 从 (x, z) 把玩家往外推的冲量 */
  knockFrom(x: number, z: number, k: number, up?: number): KnockBack;
  /** 地面和水面里高的那个（龙爪落点） */
  groundAt(x: number, z: number): number;
}

/** 湖面：水位（龙身出水线、拱起的身段都按它）、通电时的染色和发光 */
export interface LeizeLake {
  readonly level: number;
  setTint(color: THREE.ColorRepresentation, mix: number): void;
  setGlow(k: number): void;
}

/** 导雷柱：雷劈中充电，满电时打柱顶的雷晶，一道雷劈回神面 */
export interface LeizePillar {
  name: string;
  /** 柱脚（地面） */
  pos: THREE.Vector3;
  /** 柱顶雷晶的中心（引雷的导体点、劈向雷神的起点） */
  top: THREE.Vector3;
  /** 充能 0..1 */
  charge: number;
  setCharge(k: number): void;
}

/** 一处能打雷泽雷神的场地 */
export interface LeizeArena {
  /** 碰撞世界：地面高度问它；雷神把拱出水面的身段当能站人的盒子加进去 */
  world: CollisionWorld;
  lake: LeizeLake;
  pillars: LeizePillar[];
  weather: Weather;
  /** 这一点的水面高度、水深（没有水的地方水深 ≤ 0）：二阶段起湖水通电，站在浅水里挨电 */
  waterLevelAt(x: number, z: number): number;
  waterDepthAt(x: number, z: number): number;
  /** 首领倒下后场地自己的收尾（原来是点亮湖心岛的灵火） */
  onDefeated?(): void;
}

let current: LeizeArena | null = null;

export function setLeizeArena(arena: LeizeArena | null): void { current = arena; }
export function leizeArena(): LeizeArena | null { return current; }
