import type * as THREE from 'three';
import type { ArenaInfo, GameContext } from '../core/types';
import { NavGrid } from './NavGrid';
import { NAV_AREA, NAV_WALKER_AREAS, UnityNavMesh } from './UnityNavMesh';
import type { NavPathQuery } from './UnityNavMesh';
import type { UnitySceneDocument } from './UnityLevelLibrary';

/**
 * 游戏里（ctx.nav）不传查询时的寻路 = 敌人代理：
 *   · 区域掩码 NAV_WALKER_AREAS：去掉攀爬区 29（照 Unity PackCoordinator.OnEnemyAdded，只有雪狌狌留着 29），2-1 冰台、3-2 吊臂这类攀爬连接不算路；
 *   · 不走任何导航连接（useLinks: false）：这一轮敌人 / 宠物还不会沿连接移动（攀爬、跳下、滑过），只会沿路点直线走。
 *     Unity 里普通敌人的掩码含熔岩、会以代价约 889 滑过 3-1 的跳石连接（区域 3）；网页的敌人走不过去——连接中段约 14 m 底下是熔岩、没有网格，
 *     直线走下堤道就掉进熔岩、被拉回岸上再重算同一条路。所以敌人寻路不经连接，3-1 横穿地图要经过烘焙的熔岩三角形（代价 50），
 *     彻底解决要等 tile 接缝修好或连接移动做好（spec 的未决问题也建议敌人不走跳石）。
 * 查询显式传进来时照传进来的（没写掩码补敌人代理的掩码，useLinks 缺省走连接）：刷怪点的可达性检查照 Unity LavaField.WalkerFilter
 * 显式传 NAV_ALL_AREAS（WaveRunner / CombatDirector 经 SpawnModes.spawnReachPath），连接照走（3-2 吊臂「台上跳下」只在那个方向算数）
 */
const WALKER_QUERY: NavPathQuery = Object.freeze({ areaMask: NAV_WALKER_AREAS, useLinks: false });
/** 熔岩区域的掩码（crossesLava） */
const LAVA_MASK = 1 << NAV_AREA.Lava;

export class UnityNavigation extends NavGrid {
  private unity: UnityNavMesh | null = null;

  constructor(ctx: GameContext) {
    super(ctx);
  }

  setUnityDocument(document: UnitySceneDocument | null): void {
    this.unity = document?.navigation ? new UnityNavMesh(this.ctx, document) : null;
  }

  override build(arena: ArenaInfo, cellSize?: number): void {
    if (!this.unity) super.build(arena, cellSize);
  }

  override isWalkable(x: number, z: number): boolean {
    return this.unity ? this.unity.isWalkable(x, z) : super.isWalkable(x, z);
  }

  override nearestWalkable(point: THREE.Vector3, out: THREE.Vector3): boolean {
    return this.unity ? this.unity.nearestWalkable(point, out) : super.nearestWalkable(point, out);
  }

  override randomWalkable(center: THREE.Vector3, minR: number, maxR: number, out: THREE.Vector3): boolean {
    return this.unity ? this.unity.randomWalkable(center, minR, maxR, out) : super.randomWalkable(center, minR, maxR, out);
  }

  /**
   * query（可选）：区域掩码 / 代价表 / 连接标记，交给 UnityNavMesh（见 NavPathQuery）；没写区域掩码按敌人代理的 NAV_WALKER_AREAS（见 WALKER_QUERY）。
   * 白盒网格没有区域和连接：忽略掩码和代价表，links 填成和 out 等长的 null。
   */
  override findPath(from: THREE.Vector3, to: THREE.Vector3, out: THREE.Vector3[], query?: NavPathQuery): boolean {
    if (this.unity) {
      return this.unity.findPath(from, to, out, query === undefined ? WALKER_QUERY : query.areaMask === undefined ? { ...query, areaMask: NAV_WALKER_AREAS } : query);
    }
    const found = super.findPath(from, to, out);
    if (query?.links) {
      query.links.length = 0;
      for (let i = 0; i < out.length; i++) query.links.push(null);
    }
    return found;
  }

  override platformAt(point: THREE.Vector3): boolean {
    return this.unity ? false : super.platformAt(point);
  }

  /**
   * 直线会不会踩进熔岩（EnemyBase.directPathClear、马面拖拽用）。NavGrid 的版本只认白盒熔岩（setLava），场景文档的关卡永远是 false，
   * 敌人隔着熔岩湖直线追玩家就走进熔岩、熔岩代价也用不上；有场景导航网格时改查网格上的熔岩区域（UnityNavMesh.segmentTouchesArea，
   * spec navmesh-links-area-costs.md §4.3-5），Unity 的敌人一直走 NavMeshAgent 寻路，熔岩代价每一步都起作用
   */
  override crossesLava(a: THREE.Vector3, b: THREE.Vector3, lateral = 0.5): boolean {
    return this.unity ? this.unity.segmentTouchesArea(a, b, lateral, LAVA_MASK) : super.crossesLava(a, b, lateral);
  }
}
