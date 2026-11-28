import * as THREE from 'three';
import type { ArenaInfo, GameContext, INavGrid } from '../core/types';
import type { UnityNavLink, UnitySceneDocument } from './UnityLevelLibrary';

/**
 * 导航区域编号：照 Unity ProjectSettings/NavMeshAreas.asset 的 areas 顺序（0 Walkable、1 Not Walkable、2 Jump、3 Lava，
 * 4–31 没起名）；29 号是 PackCoordinator.ClimbArea（攀爬连接用）。导出的 navigation.areas 每个三角形一个编号，导航连接也带编号。
 */
export const NAV_AREA = { Walkable: 0, NotWalkable: 1, Jump: 2, Lava: 3, Climb: 29 } as const;

/** 区域代价表：照 NavMeshAreas.asset 的 areas[].cost——Jump 2、Lava 50，其余 32 个槽都是 1（29 号也是 1） */
export const NAV_AREA_COST: readonly number[] = Object.freeze(
  Array.from({ length: 32 }, (_, area) => (area === NAV_AREA.Jump ? 2 : area === NAV_AREA.Lava ? 50 : 1)),
);

/** 全部区域（Unity NavMesh.AllAreas）。寻路默认用它：不排除任何区域，熔岩只是贵 */
export const NAV_ALL_AREAS = -1;

/** 不会爬的单位的区域掩码：去掉 29 号（照 PackCoordinator.OnEnemyAdded 的 agent.areaMask &= ~(1 << ClimbArea)） */
export const NAV_WALKER_AREAS = ~(1 << NAV_AREA.Climb);

/** 导航连接端点吸附到网格的最大距离（米）：超过就丢弃这条连接 */
export const NAV_LINK_SNAP = 1.0;

/**
 * 路径里的一段导航连接（Unity OffMeshLinkData）：findPath 传 query.links 时，路点 out[i] 是连接起点就在 links[i] 放这个，
 * 下一个路点 out[i + 1] 就是连接终点。对象是导航网格共用的，只读。
 */
export interface NavPathLink {
  /** document.navLinks 里的下标 */
  readonly index: number;
  readonly scenePath?: string;
  /** 这一段的起点 / 终点（吸附到网格面上的连接端点；反向走双向连接时起终点对调） */
  readonly start: THREE.Vector3;
  readonly end: THREE.Vector3;
  /** 连接的区域编号（3 = Lava，29 = 攀爬） */
  readonly area: number;
  readonly width: number;
  /** 反向走的双向连接 */
  readonly reverse: boolean;
  /** 落差分类：升高 > 0.7 m 攀爬（照 XingxingAI.HandleLink 的 ClimbMin 0.7），降低 > 0.7 m 跳下，其余平跳（Unity 里后两种都走 hop） */
  readonly kind: 'climb' | 'drop' | 'gap';
}

/** 接上的导航连接（给检视 / 测试看） */
export interface NavLinkInfo {
  readonly index: number;
  readonly scenePath?: string;
  /** 吸附到网格面上的端点 */
  readonly start: THREE.Vector3;
  readonly end: THREE.Vector3;
  readonly startTriangle: number;
  readonly endTriangle: number;
  /** 端点吸附挪动的距离（米） */
  readonly startSnap: number;
  readonly endSnap: number;
  readonly length: number;
  readonly area: number;
  readonly width: number;
  readonly bidirectional: boolean;
  /** 每米代价：costModifier ≥ 0 用它，否则用区域代价 */
  readonly costPerMeter: number;
}

/** 被丢弃的导航连接（端点离网格太远） */
export interface NavDroppedLink {
  readonly index: number;
  readonly scenePath?: string;
  readonly startDistance: number;
  readonly endDistance: number;
}

/** findPath 的可选查询参数（Unity NavMeshQueryFilter + 输出的连接标记） */
export interface NavPathQuery {
  /** 允许经过的区域位掩码（三角形和连接都查）；缺省 = NAV_ALL_AREAS。起点 / 终点吸附不看掩码 */
  areaMask?: number;
  /** 换一份区域代价表（例如火麒麟把熔岩改成 1，照 QilinBrain 的 SetAreaCost(LavaArea, 1)）；缺省 = NAV_AREA_COST */
  areaCost?: readonly number[];
  /**
   * 走不走导航连接；缺省 true。false = 只走网格共边：给还不会沿连接移动的单位用（这一轮的敌人 / 宠物，见 UnityNavigation 的 WALKER_QUERY）——
   * 它们只会沿路点直线走，3-1 跳石连接中段 14 m 底下是熔岩、没有网格，算进路里就是直线走进熔岩
   */
  useLinks?: boolean;
  /** 传进来就和 out 等长地填：out[i] 是某条连接的起点时 links[i] = 那条连接，否则 null */
  links?: (NavPathLink | null)[];
}

interface NavTriangle {
  a: number;
  b: number;
  c: number;
  cx: number;
  cz: number;
}

interface MeshLink {
  info: NavLinkInfo;
  /** 文档里的 costModifier：≥ 0 = 每米代价就是它；< 0 = 按区域代价（跟着查询换的代价表走） */
  modifier: number;
  forward: NavPathLink;
  backward: NavPathLink | null;
}

function cross(ax: number, az: number, bx: number, bz: number, cx: number, cz: number): number {
  return (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
}

function distanceSquared(x: number, z: number, px: number, pz: number): number {
  const dx = x - px, dz = z - pz;
  return dx * dx + dz * dz;
}

/** 区域在不在掩码里（Unity 区域只有 0–31；超出范围的编号不拦） */
function areaAllowed(mask: number, area: number): boolean {
  return area < 0 || area > 31 || (mask & (1 << area)) !== 0;
}

function linkKind(start: THREE.Vector3, end: THREE.Vector3): NavPathLink['kind'] {
  const rise = end.y - start.y;
  return rise > 0.7 ? 'climb' : rise < -0.7 ? 'drop' : 'gap';
}

export class UnityNavMesh implements INavGrid {
  private readonly vertices: THREE.Vector3[];
  private readonly triangles: NavTriangle[] = [];
  private readonly edges = new Map<string, { left: number; right: number; next: number }[]>();
  private readonly g: Float64Array;
  private readonly f: Float64Array;
  private readonly parent: Int32Array;
  /** A* 里到达这个三角形走的是哪条连接：-1 = 共边；否则 = 连接编码（序号 × 2，反向走双向连接再 + 1） */
  private readonly via: Int32Array;
  private readonly stamp: Uint32Array;
  private readonly closed: Uint32Array;
  private readonly heap: Int32Array;
  private readonly heapPosition: Int32Array;
  private readonly nearestPoint = new THREE.Vector3();
  private search = 0;
  private heapSize = 0;
  /** 这次搜索的启发函数缩放：代价都 ≥ 1 时是 1；代价表或连接里有 < 1 的就按最小值缩，保证启发函数不高估 */
  private heuristicScale = 1;
  /** 每个三角形的邻居（建网时按共边一次算好，顺序同逐边查表） */
  private readonly adjacency: number[][] = [];
  /** 每个三角形的导航区域编号（navigation.areas；缺省 0） */
  private readonly area: Uint8Array;
  /** XZ 平面的分桶索引：格子 → 包围盒压到这一格的三角形（序号升序）。找所在三角形 / 最近三角形只查附近的格子 */
  private readonly bucketSize = 8;
  private readonly bucketMinX: number;
  private readonly bucketMinZ: number;
  private readonly bucketsX: number;
  private readonly bucketsZ: number;
  private readonly buckets: number[][];
  private readonly meshLinks: MeshLink[] = [];
  /** 三角形 → 从这里出发的连接编码（同 via） */
  private readonly linksFrom = new Map<number, number[]>();
  /** 指定了 costModifier（≥ 0）的连接里最小的那个；没有就是 1 */
  private linkCostFloor = 1;
  /** 接上的导航连接 */
  readonly links: NavLinkInfo[] = [];
  /** 端点离网格超过 NAV_LINK_SNAP 被丢弃的导航连接 */
  readonly droppedLinks: NavDroppedLink[] = [];

  constructor(private readonly ctx: GameContext, document: UnitySceneDocument) {
    const navigation = document.navigation;
    const welded = new Map<string, number>();
    const remap: number[] = [];
    const vertices: THREE.Vector3[] = [];
    for (const point of navigation.vertices) {
      const key = point.map(value => Math.round(value * 10000)).join(':');
      let index = welded.get(key);
      if (index === undefined) {
        index = vertices.length;
        welded.set(key, index);
        vertices.push(new THREE.Vector3(point[0], point[1], point[2]));
      }
      remap.push(index);
    }
    this.vertices = vertices;
    for (let i = 0; i < navigation.indices.length; i += 3) {
      const index = this.triangles.length;
      const a = remap[navigation.indices[i]], b = remap[navigation.indices[i + 1]], c = remap[navigation.indices[i + 2]];
      const va = this.vertices[a], vb = this.vertices[b], vc = this.vertices[c];
      this.triangles.push({ a, b, c, cx: (va.x + vb.x + vc.x) / 3, cz: (va.z + vb.z + vc.z) / 3 });
      this.addEdge(a, b, index);
      this.addEdge(b, c, index);
      this.addEdge(c, a, index);
    }
    const count = this.triangles.length;
    this.area = new Uint8Array(count);
    for (let i = 0; i < count; i++) this.area[i] = navigation.areas?.[i] ?? 0;
    for (let i = 0; i < count; i++) this.adjacency.push(this.computeNeighbours(i));
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity;
    for (const v of this.vertices) {
      minX = Math.min(minX, v.x); maxX = Math.max(maxX, v.x);
      minZ = Math.min(minZ, v.z); maxZ = Math.max(maxZ, v.z);
    }
    if (!Number.isFinite(minX)) { minX = minZ = 0; maxX = maxZ = 0; }
    this.bucketMinX = minX;
    this.bucketMinZ = minZ;
    this.bucketsX = Math.max(1, Math.ceil((maxX - minX) / this.bucketSize) + 1);
    this.bucketsZ = Math.max(1, Math.ceil((maxZ - minZ) / this.bucketSize) + 1);
    this.buckets = Array.from({ length: this.bucketsX * this.bucketsZ }, () => [] as number[]);
    for (let i = 0; i < count; i++) {
      const t = this.triangles[i], a = this.vertices[t.a], b = this.vertices[t.b], c = this.vertices[t.c];
      const e = 1e-4;
      const x0 = this.bucketX(Math.min(a.x, b.x, c.x) - e), x1 = this.bucketX(Math.max(a.x, b.x, c.x) + e);
      const z0 = this.bucketZ(Math.min(a.z, b.z, c.z) - e), z1 = this.bucketZ(Math.max(a.z, b.z, c.z) + e);
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) this.buckets[z * this.bucketsX + x].push(i);
    }
    this.g = new Float64Array(count);
    this.f = new Float64Array(count);
    this.parent = new Int32Array(count);
    this.via = new Int32Array(count);
    this.stamp = new Uint32Array(count);
    this.closed = new Uint32Array(count);
    this.heap = new Int32Array(count + 1);
    this.heapPosition = new Int32Array(count);
    // 测试和老文档构造时只传 { navigation }，没有 navLinks
    this.registerLinks(document.navLinks ?? []);
  }

  build(_arena: ArenaInfo): void {}

  isWalkable(x: number, z: number): boolean {
    return this.containing(x, 0, z, false) >= 0;
  }

  nearestWalkable(point: THREE.Vector3, out: THREE.Vector3): boolean {
    const index = this.nearestTriangle(point);
    if (index < 0) return false;
    this.closest(index, point, out);
    return true;
  }

  randomWalkable(center: THREE.Vector3, minR: number, maxR: number, out: THREE.Vector3): boolean {
    const lo = Math.max(0, Math.min(minR, maxR)), hi = Math.max(lo, Math.max(minR, maxR));
    for (let attempt = 0; attempt < 64 && this.triangles.length > 0; attempt++) {
      const angle = this.ctx.rng.next() * Math.PI * 2;
      const radius = Math.sqrt(lo * lo + this.ctx.rng.next() * (hi * hi - lo * lo));
      this.nearestPoint.set(center.x + Math.sin(angle) * radius, center.y, center.z + Math.cos(angle) * radius);
      const index = this.nearestTriangle(this.nearestPoint);
      if (index < 0) continue;
      this.closest(index, this.nearestPoint, out);
      const distance = Math.hypot(out.x - center.x, out.z - center.z);
      if (distance >= lo && distance <= hi) return true;
    }
    return this.nearestWalkable(center, out);
  }

  /**
   * 从 a 直线走到 b 会不会踩到掩码里的区域（spec navmesh-links-area-costs.md §4.3-5）：沿线段每 0.5 m 取一点（高度按两端插值），
   * 左右再各偏 lateral 米（身体宽度），用「同列、竖直差 3 m 内最贴近的三角形」查区域；网格外的点不算。
   * UnityNavigation.crossesLava 用它（mask = 1 << NAV_AREA.Lava）：熔岩没有碰撞盒，EnemyBase 的直线可达判定靠它改走寻路
   */
  segmentTouchesArea(a: THREE.Vector3, b: THREE.Vector3, lateral: number, mask: number): boolean {
    const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
    const steps = Math.max(1, Math.ceil(len / 0.5));
    const side = Math.max(0, lateral);
    const px = len > 1e-6 ? (-dz / len) * side : 0, pz = len > 1e-6 ? (dx / len) * side : 0;
    const touches = (x: number, y: number, z: number): boolean => {
      const index = this.containing(x, y, z, true);
      if (index < 0) return false;
      const area = this.area[index];
      return area <= 31 && (mask & (1 << area)) !== 0;
    };
    for (let k = 0; k <= steps; k++) {
      const t = k / steps, x = a.x + dx * t, y = a.y + (b.y - a.y) * t, z = a.z + dz * t;
      if (touches(x, y, z)) return true;
      if (side > 0 && (touches(x + px, y, z + pz) || touches(x - px, y, z - pz))) return true;
    }
    return false;
  }

  /**
   * 寻路：三角形 A* + 漏斗拉直。边代价照 Detour「走过哪个多边形按哪个多边形的区域代价计价」：
   * 共边 = 重心 XZ 距离 × 两个三角形区域代价的平均（重心连线一半在这个三角形里、一半在下一个里；正反向代价相同）；
   * 导航连接 = 连接长度 × 连接代价（costModifier ≥ 0 用它，否则用区域代价）。
   * 区域全是 0、没有导航连接的文档结果和以前完全一样。经过连接时路径必经连接两端（query.links 标出是哪一段）；query.useLinks = false 不走连接。
   */
  findPath(from: THREE.Vector3, to: THREE.Vector3, out: THREE.Vector3[], query?: NavPathQuery): boolean {
    out.length = 0;
    const marks = query?.links;
    if (marks) marks.length = 0;
    const found = this.searchPath(from, to, out, query);
    if (marks) while (marks.length < out.length) marks.push(null);
    return found;
  }

  private searchPath(from: THREE.Vector3, to: THREE.Vector3, out: THREE.Vector3[], query: NavPathQuery | undefined): boolean {
    const start = this.nearestTriangle(from);
    const finish = this.nearestTriangle(to);
    if (start < 0 || finish < 0) return false;
    this.closest(start, from, this.nearestPoint);
    const startPoint = this.nearestPoint.clone();
    const exactGoal = this.containing(to.x, to.y, to.z, true) >= 0;
    const endPoint = exactGoal ? to.clone() : this.closest(finish, to, new THREE.Vector3()).clone();
    if (start === finish) {
      out.push(endPoint);
      return true;
    }
    const route = this.findTriangles(start, finish, query?.areaMask ?? NAV_ALL_AREAS, query?.areaCost ?? NAV_AREA_COST, query?.useLinks !== false);
    if (route.length === 0) {
      this.closest(start, from, endPoint);
      out.push(endPoint);
      return false;
    }
    const marks = query?.links;
    let left: THREE.Vector3[] = [startPoint], right: THREE.Vector3[] = [startPoint];
    for (let i = 1; i < route.length; i++) {
      const code = this.via[route[i]];
      if (code >= 0) {
        // 走导航连接：漏斗在连接起点收成一点（退化 portal），先拉直到这里；再从连接终点重开一段漏斗
        const link = this.traversal(code);
        left.push(link.start); right.push(link.start);
        this.funnel(left, right, out);
        if (out.length === 0 || out[out.length - 1].distanceToSquared(link.start) > 1e-8) out.push(link.start.clone());
        if (marks) {
          while (marks.length < out.length - 1) marks.push(null);
          marks[out.length - 1] = link;
        }
        out.push(link.end.clone());
        left = [link.end]; right = [link.end];
        continue;
      }
      const previous = this.triangles[route[i - 1]], current = this.triangles[route[i]];
      const previousCenter = new THREE.Vector3(previous.cx, 0, previous.cz);
      const direction = new THREE.Vector3(current.cx - previous.cx, 0, current.cz - previous.cz);
      const common = [previous.a, previous.b, previous.c].filter(index => index === current.a || index === current.b || index === current.c);
      if (common.length !== 2) continue;
      let a = this.vertices[common[0]], b = this.vertices[common[1]];
      if (cross(previousCenter.x, previousCenter.z, a.x, a.z, previousCenter.x + direction.x, previousCenter.z + direction.z) < 0) {
        const swap = a; a = b; b = swap;
      }
      left.push(a); right.push(b);
    }
    left.push(endPoint); right.push(endPoint);
    this.funnel(left, right, out);
    if (out.length === 0 || out[out.length - 1].distanceToSquared(endPoint) > 1e-8) out.push(endPoint);
    return true;
  }

  /**
   * 登记导航连接（Unity NavMeshLink）。端点吸附照 Detour baseOffMeshLinks：找最近的多边形，把端点挪到面上最近点；
   * 离网格超过 NAV_LINK_SNAP 就丢弃整条连接（建网时汇总 console.warn 一次）。场景里停用的连接跳过。
   * 连接宽度这一版不用（按端点中心的点连接处理）。
   */
  private registerLinks(links: readonly UnityNavLink[]): void {
    const warnings: string[] = [];
    links.forEach((link, index) => {
      if (link.inactive) return;
      const start = new THREE.Vector3(), end = new THREE.Vector3();
      const head = this.snapLinkPoint(link.start, start), tail = this.snapLinkPoint(link.end, end);
      if (head.triangle < 0 || tail.triangle < 0) {
        this.droppedLinks.push({ index, scenePath: link.scenePath, startDistance: head.distance, endDistance: tail.distance });
        const parts = [head.triangle < 0 ? `起点 ${head.distance.toFixed(2)} m` : '', tail.triangle < 0 ? `终点 ${tail.distance.toFixed(2)} m` : ''];
        warnings.push(`${link.scenePath ?? `#${index}`}（${parts.filter(Boolean).join('，')}）`);
        return;
      }
      // 两端吸附到同一个三角形：对寻路没有意义
      if (head.triangle === tail.triangle) return;
      const costPerMeter = link.costModifier >= 0 ? link.costModifier : (NAV_AREA_COST[link.area] ?? 1);
      const info: NavLinkInfo = {
        index, scenePath: link.scenePath, start, end, startTriangle: head.triangle, endTriangle: tail.triangle,
        startSnap: head.distance, endSnap: tail.distance, length: start.distanceTo(end),
        area: link.area, width: link.width, bidirectional: link.bidirectional, costPerMeter,
      };
      const forward: NavPathLink = { index, scenePath: link.scenePath, start, end, area: link.area, width: link.width, reverse: false, kind: linkKind(start, end) };
      const backward: NavPathLink | null = link.bidirectional
        ? { index, scenePath: link.scenePath, start: end, end: start, area: link.area, width: link.width, reverse: true, kind: linkKind(end, start) }
        : null;
      const k = this.meshLinks.length;
      this.meshLinks.push({ info, modifier: link.costModifier, forward, backward });
      this.links.push(info);
      this.addOutgoing(head.triangle, k * 2);
      if (backward) this.addOutgoing(tail.triangle, k * 2 + 1);
      if (link.costModifier >= 0) this.linkCostFloor = Math.min(this.linkCostFloor, link.costModifier);
    });
    if (warnings.length > 0) {
      console.warn(`[UnityNavMesh] ${warnings.length} 条导航连接的端点离网格超过 ${NAV_LINK_SNAP} m，已丢弃：${warnings.join('；')}`);
    }
  }

  private addOutgoing(triangle: number, code: number): void {
    const list = this.linksFrom.get(triangle);
    if (list) list.push(code);
    else this.linksFrom.set(triangle, [code]);
  }

  /** 连接编码 → 这一段（正向 / 反向） */
  private traversal(code: number): NavPathLink {
    const link = this.meshLinks[code >> 1];
    return (code & 1) === 1 && link.backward ? link.backward : link.forward;
  }

  /** 连接端点吸附：附近 NAV_LINK_SNAP 内三维距离最近的三角形面上点；范围内没有时 triangle = -1，distance = 离最近网格多远（只给警告用） */
  private snapLinkPoint(point: readonly number[], out: THREE.Vector3): { triangle: number; distance: number } {
    const p = new THREE.Vector3(point[0], point[1], point[2]);
    const probe = new THREE.Vector3();
    const reach = NAV_LINK_SNAP;
    let best = -1, distance = Infinity;
    const seen = new Set<number>();
    for (let z = this.bucketZ(p.z - reach); z <= this.bucketZ(p.z + reach); z++) {
      for (let x = this.bucketX(p.x - reach); x <= this.bucketX(p.x + reach); x++) {
        for (const i of this.buckets[z * this.bucketsX + x]) {
          if (seen.has(i)) continue;
          seen.add(i);
          const candidate = this.closest(i, p, probe).distanceTo(p);
          if (candidate < distance) { distance = candidate; best = i; }
        }
      }
    }
    if (best >= 0 && distance <= reach) {
      this.closest(best, p, out);
      return { triangle: best, distance };
    }
    const nearest = this.nearestTriangle(p);
    const far = nearest >= 0 ? this.closest(nearest, p, probe).distanceTo(p) : Infinity;
    return { triangle: -1, distance: Math.min(distance, far) };
  }

  private addEdge(a: number, b: number, triangle: number): void {
    const low = Math.min(a, b), high = Math.max(a, b);
    const key = `${low}:${high}`;
    const list = this.edges.get(key) ?? [];
    list.push({ left: low, right: high, next: triangle });
    this.edges.set(key, list);
  }

  private bucketX(x: number): number {
    return Math.min(this.bucketsX - 1, Math.max(0, Math.floor((x - this.bucketMinX) / this.bucketSize)));
  }

  private bucketZ(z: number): number {
    return Math.min(this.bucketsZ - 1, Math.max(0, Math.floor((z - this.bucketMinZ) / this.bucketSize)));
  }

  private neighbours(index: number): number[] {
    return this.adjacency[index];
  }

  private computeNeighbours(index: number): number[] {
    const triangle = this.triangles[index];
    const result: number[] = [];
    for (const [a, b] of [[triangle.a, triangle.b], [triangle.b, triangle.c], [triangle.c, triangle.a]]) {
      const key = `${Math.min(a, b)}:${Math.max(a, b)}`;
      for (const edge of this.edges.get(key) ?? []) if (edge.next !== index && !result.includes(edge.next)) result.push(edge.next);
    }
    return result;
  }

  private containing(x: number, y: number, z: number, checkHeight: boolean): number {
    let best = -1, vertical = Infinity;
    // 只查这一点所在格子里的三角形（含这一点的三角形，包围盒一定压到这一格；桶里序号升序，平局取序号小的，同逐个扫）
    for (const i of this.buckets[this.bucketZ(z) * this.bucketsX + this.bucketX(x)]) {
      const triangle = this.triangles[i];
      const a = this.vertices[triangle.a], b = this.vertices[triangle.b], c = this.vertices[triangle.c];
      const ab = cross(a.x, a.z, b.x, b.z, x, z), bc = cross(b.x, b.z, c.x, c.z, x, z), ca = cross(c.x, c.z, a.x, a.z, x, z);
      if ((ab < -1e-5 || bc < -1e-5 || ca < -1e-5) && (ab > 1e-5 || bc > 1e-5 || ca > 1e-5)) continue;
      const determinant = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
      if (Math.abs(determinant) < 1e-8) continue;
      const u = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / determinant;
      const v = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / determinant;
      const height = u * a.y + v * b.y + (1 - u - v) * c.y;
      const difference = Math.abs(height - y);
      if (!checkHeight || difference < 3) {
        if (difference < vertical) { best = i; vertical = difference; }
      }
    }
    return best;
  }

  private nearestTriangle(point: THREE.Vector3): number {
    const containing = this.containing(point.x, point.y, point.z, true);
    if (containing >= 0) return containing;
    let best = -1, distance = Infinity;
    const consider = (i: number): void => {
      this.closest(i, point, this.nearestPoint);
      const candidate = this.nearestPoint.distanceToSquared(point);
      if (candidate < distance || (candidate === distance && i < best)) { distance = candidate; best = i; }
    };
    const inside = point.x >= this.bucketMinX && point.z >= this.bucketMinZ
      && point.x <= this.bucketMinX + this.bucketsX * this.bucketSize && point.z <= this.bucketMinZ + this.bucketsZ * this.bucketSize;
    if (!inside) {
      // 在网格范围外：逐个查（少见）
      for (let i = 0; i < this.triangles.length; i++) consider(i);
      return best;
    }
    // 从所在格子一圈圈往外查：查完第 r 圈，没查过的三角形离这一点至少 r 格；已找到的比这还近就停（结果同逐个查）
    const cx = this.bucketX(point.x), cz = this.bucketZ(point.z);
    const seen = new Set<number>();
    const rings = Math.max(this.bucketsX, this.bucketsZ);
    for (let r = 0; r <= rings; r++) {
      for (let z = cz - r; z <= cz + r; z++) {
        if (z < 0 || z >= this.bucketsZ) continue;
        for (let x = cx - r; x <= cx + r; x++) {
          if (x < 0 || x >= this.bucketsX || (Math.abs(x - cx) < r && Math.abs(z - cz) < r)) continue;
          for (const i of this.buckets[z * this.bucketsX + x]) {
            if (seen.has(i)) continue;
            seen.add(i);
            consider(i);
          }
        }
      }
      const reach = r * this.bucketSize;
      if (best >= 0 && distance < reach * reach) break;
    }
    return best;
  }

  private closest(index: number, point: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const triangle = this.triangles[index];
    const a = this.vertices[triangle.a], b = this.vertices[triangle.b], c = this.vertices[triangle.c];
    const determinant = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
    if (Math.abs(determinant) < 1e-8) return out.copy(a);
    const u = ((b.z - c.z) * (point.x - c.x) + (c.x - b.x) * (point.z - c.z)) / determinant;
    const v = ((c.z - a.z) * (point.x - c.x) + (a.x - c.x) * (point.z - c.z)) / determinant;
    const w = 1 - u - v;
    if (u >= 0 && v >= 0 && w >= 0) return out.set(point.x, u * a.y + v * b.y + w * c.y, point.z);
    let distance = Infinity;
    for (const [p, q] of [[a, b], [b, c], [c, a]]) {
      const dx = q.x - p.x, dz = q.z - p.z;
      const length = dx * dx + dz * dz;
      const t = length > 0 ? Math.max(0, Math.min(1, ((point.x - p.x) * dx + (point.z - p.z) * dz) / length)) : 0;
      const x = p.x + t * dx, z = p.z + t * dz;
      const candidate = distanceSquared(x, z, point.x, point.z);
      if (candidate < distance) {
        distance = candidate;
        out.set(x, p.y + t * (q.y - p.y), z);
      }
    }
    return out;
  }

  /**
   * 三角形 A*。共边：重心 XZ 距离 × 0.5 × (出发三角形代价 + 进入三角形代价)（spec navmesh-links-area-costs.md §4.3-2：
   * 近似 Detour「走过哪个多边形按哪个计价」，起点 / 终点三角形各算一半，A→B 和 B→A 一样贵）；
   * 连接：在出发三角形里走到连接起点（× 出发三角形代价）+ 连接长度 × 连接每米代价 + 从连接终点走到目标三角形重心（× 目标三角形代价）。
   * 区域不在掩码里的三角形 / 连接跳过；useLinks = false 时连接全跳过。
   * 不排除任何区域时，熔岩只是贵（代价 50），所以 3-1 这种两半只靠熔岩三角形相连的图仍然找得到路。
   * 每条边的代价都 ≥ 重心距离 × 最小代价，启发函数（重心距离 × heuristicScale）照样不高估。
   */
  private findTriangles(start: number, finish: number, mask: number, table: readonly number[], useLinks: boolean): number[] {
    if (++this.search === 0xffffffff) {
      this.search = 1;
      this.stamp.fill(0);
      this.closed.fill(0);
    }
    const id = this.search;
    // 启发函数 = 重心 XZ 距离；代价都 ≥ 1 时不高估。代价表 / 连接里有 < 1 的就整体按最小值缩
    let scale = Math.min(1, this.linkCostFloor);
    if (table !== NAV_AREA_COST) for (const cost of table) if (cost < scale) scale = cost;
    this.heuristicScale = Math.max(0, scale);
    const allAreas = mask === NAV_ALL_AREAS;
    this.heapSize = 0;
    this.parent[start] = -1;
    this.via[start] = -1;
    this.g[start] = 0;
    this.f[start] = this.heuristic(start, finish) * this.heuristicScale;
    this.stamp[start] = id;
    this.push(start);
    while (this.heapSize > 0) {
      const current = this.pop();
      if (current === finish) {
        const route: number[] = [];
        for (let index = finish; index >= 0; index = this.parent[index]) route.push(index);
        return route.reverse();
      }
      this.closed[current] = id;
      const a = this.triangles[current], here = table[this.area[current]] ?? 1;
      for (const next of this.neighbours(current)) {
        if (this.closed[next] === id) continue;
        const area = this.area[next];
        if (!allAreas && !areaAllowed(mask, area)) continue;
        const b = this.triangles[next];
        const score = this.g[current] + Math.hypot(a.cx - b.cx, a.cz - b.cz) * 0.5 * (here + (table[area] ?? 1));
        this.relax(current, next, score, finish, -1, id);
      }
      const outgoing = useLinks ? this.linksFrom.get(current) : undefined;
      if (!outgoing) continue;
      for (const code of outgoing) {
        const record = this.meshLinks[code >> 1], link = record.info;
        if (!allAreas && !areaAllowed(mask, link.area)) continue;
        const reverse = (code & 1) === 1;
        const next = reverse ? link.startTriangle : link.endTriangle;
        if (this.closed[next] === id) continue;
        const area = this.area[next];
        if (!allAreas && !areaAllowed(mask, area)) continue;
        const b = this.triangles[next];
        const from = reverse ? link.end : link.start, to = reverse ? link.start : link.end;
        // 连接代价照 Detour：长度 × (costModifier ≥ 0 ? costModifier : 连接区域的代价)
        const perMeter = record.modifier >= 0 ? record.modifier : (table[link.area] ?? 1);
        const score = this.g[current]
          + Math.hypot(from.x - a.cx, from.z - a.cz) * here
          + link.length * perMeter
          + Math.hypot(b.cx - to.x, b.cz - to.z) * (table[area] ?? 1);
        this.relax(current, next, score, finish, code, id);
      }
    }
    return [];
  }

  private relax(current: number, next: number, score: number, finish: number, code: number, id: number): void {
    if (this.stamp[next] === id && score >= this.g[next]) return;
    if (this.stamp[next] !== id) this.heapPosition[next] = 0;
    this.stamp[next] = id;
    this.parent[next] = current;
    this.via[next] = code;
    this.g[next] = score;
    this.f[next] = score + this.heuristic(next, finish) * this.heuristicScale;
    if (this.heapPosition[next] > 0 && this.heap[this.heapPosition[next]] === next) this.siftUp(this.heapPosition[next]);
    else this.push(next);
  }

  private heuristic(a: number, b: number): number {
    const ta = this.triangles[a], tb = this.triangles[b];
    return Math.hypot(ta.cx - tb.cx, ta.cz - tb.cz);
  }

  private push(index: number): void {
    const position = ++this.heapSize;
    this.heap[position] = index;
    this.heapPosition[index] = position;
    this.siftUp(position);
  }

  private siftUp(position: number): void {
    const index = this.heap[position];
    while (position > 1) {
      const parent = position >> 1, other = this.heap[parent];
      if (this.f[other] <= this.f[index]) break;
      this.heap[position] = other;
      this.heapPosition[other] = position;
      position = parent;
    }
    this.heap[position] = index;
    this.heapPosition[index] = position;
  }

  private pop(): number {
    const result = this.heap[1];
    this.heapPosition[result] = 0;
    const tail = this.heap[this.heapSize--];
    if (this.heapSize === 0) return result;
    let position = 1;
    while (position * 2 <= this.heapSize) {
      let child = position * 2;
      if (child < this.heapSize && this.f[this.heap[child + 1]] < this.f[this.heap[child]]) child++;
      if (this.f[tail] <= this.f[this.heap[child]]) break;
      this.heap[position] = this.heap[child];
      this.heapPosition[this.heap[position]] = position;
      position = child;
    }
    this.heap[position] = tail;
    this.heapPosition[tail] = position;
    return result;
  }

  private funnel(left: THREE.Vector3[], right: THREE.Vector3[], out: THREE.Vector3[]): void {
    let apex = left[0], portalLeft = left[0], portalRight = right[0];
    let apexIndex = 0, leftIndex = 0, rightIndex = 0;
    for (let i = 1; i < left.length; i++) {
      const nextLeft = left[i], nextRight = right[i];
      if (cross(apex.x, apex.z, portalRight.x, portalRight.z, nextRight.x, nextRight.z) <= 0) {
        if (apex.distanceToSquared(portalRight) < 1e-8 || cross(apex.x, apex.z, portalLeft.x, portalLeft.z, nextRight.x, nextRight.z) > 0) {
          portalRight = nextRight;
          rightIndex = i;
        } else {
          out.push(portalLeft.clone());
          apex = portalLeft;
          apexIndex = leftIndex;
          portalLeft = apex;
          portalRight = apex;
          leftIndex = apexIndex;
          rightIndex = apexIndex;
          i = apexIndex;
          continue;
        }
      }
      if (cross(apex.x, apex.z, portalLeft.x, portalLeft.z, nextLeft.x, nextLeft.z) >= 0) {
        if (apex.distanceToSquared(portalLeft) < 1e-8 || cross(apex.x, apex.z, portalRight.x, portalRight.z, nextLeft.x, nextLeft.z) < 0) {
          portalLeft = nextLeft;
          leftIndex = i;
        } else {
          out.push(portalRight.clone());
          apex = portalRight;
          apexIndex = rightIndex;
          portalLeft = apex;
          portalRight = apex;
          leftIndex = apexIndex;
          rightIndex = apexIndex;
          i = apexIndex;
        }
      }
    }
  }
}
