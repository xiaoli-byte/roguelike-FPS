import * as THREE from 'three';
import { groundUnityTriangles, overlapUnityTriangles, rayUnityTriangles, sphereUnityTriangles, type UnityTriangleMesh } from './UnityTriangles';
import { sampleUnityHeight } from './UnityHeightSampling';

/**
 * 静态碰撞世界：AABB、Unity 旋转包围盒（OBB）与三角网格 + XZ 平面均匀网格加速。
 * 玩家 / 敌人都用「脚底中心 + 半宽 + 高度」的 AABB 做运动碰撞；
 * 射线（子弹、视线）与 AABB / OBB 做 slab 求交，与 Unity 三角网格做精确求交。
 */
export interface StaticBox {
  minX: number; minY: number; minZ: number;
  maxX: number; maxY: number; maxZ: number;
  /** 'floor' | 'wall' | 'cover' | 'platform' | 'pillar' | 'prop' ... */
  tag: string;
  /** 为 true 时不阻挡射线与投射物（例如只阻挡移动的空气墙） */
  noRaycast?: boolean;
  /** 查询去重用 */
  _stamp: number;
  obb?: {
    center: THREE.Vector3;
    halfSize: THREE.Vector3;
    rotation: THREE.Matrix3;
    inverse: THREE.Matrix3;
    normal: THREE.Vector3;
    depth: number;
  };
  triangles?: UnityTriangleMesh;
  onHit?: (damage?: number) => void;
}

export interface Heightfield {
  origin: THREE.Vector3;
  scale: THREE.Vector3;
  resolution: number;
  heights: Float32Array;
}

export interface MoveResult {
  onGround: boolean;
  hitWall: boolean;
  hitCeiling: boolean;
  stepped: boolean;
  /** 最后一次着地的地面高度 */
  groundY: number;
  /** 本次移动中撞到的墙的法线（水平），未撞墙为 0 向量 */
  wallNormal: THREE.Vector3;
}

export interface WorldRayHit {
  distance: number;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  box: StaticBox;
}

export interface RayWindowBounds {
  minX: number; minY: number; minZ: number;
  maxX: number; maxY: number; maxZ: number;
}

/** Local visual geometry may replace a box's ray interval, never its movement volume. */
export interface WorldRayWindow {
  readonly bounds: RayWindowBounds;
  readonly replaceTag: string;
  readonly ready: boolean;
  raycast(origin: THREE.Vector3, direction: THREE.Vector3, near: number, far: number, out: WorldRayHit): boolean;
}

interface RayWindowInterval { window: WorldRayWindow; enter: number; exit: number; exitAxis: number; exitSign: number }

const EPS = 1e-4;
const CELL = 4;
/**
 * 高度场地形的坡度上限（Unity PlayerFactory：CharacterController.slopeLimit = 45；导航网格也按它烘）：陡过 45° 的地形走不上去、
 * 落上去站不住（往下滑）。迁到网页时只剩「迈 0.45 m 台阶」——一帧只走十几厘米，0.45 m 的台阶等于七十多度的坡，
 * 人能顺着房间的崖壁走上去、跳上去，翻过崖顶绕开结界（2026-12-12 用户：「我还能能够直接爬上垂直的墙壁，这也是不对的」）
 */
export const TERRAIN_SLOPE_LIMIT = 45;
const SLOPE_TAN = Math.tan((TERRAIN_SLOPE_LIMIT * Math.PI) / 180);
/** 地形上不看坡度、直接抬上去的小坎（腾空时擦过的地坎、高度场插值的毛刺） */
const TERRAIN_LIP = 0.02;
/**
 * 量坡度的半跨度（米）：只量脚下这一点（高度场是一格两个三角面的折面，量的就是脚下那个面）。
 * 量宽了站在崖脚的平地上也会量到旁边的崖壁，被当成站在陡坡上——原地抖、跳不起来
 */
const SLOPE_SPAN = 0.05;
const _grad = new THREE.Vector2();

function cellKey(ix: number, iz: number): number {
  return (ix + 32768) * 65536 + (iz + 32768);
}

const _satAxes = Array.from({ length: 15 }, () => new THREE.Vector3());
const _satU = new THREE.Vector3(), _satV = new THREE.Vector3(), _satW = new THREE.Vector3();
const _satDelta = new THREE.Vector3(), _satAxis = new THREE.Vector3();
const _obbOrigin = new THREE.Vector3(), _obbDirection = new THREE.Vector3();

function overlapObb(box: StaticBox, minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number): boolean {
  const obb = box.obb!;
  obb.rotation.extractBasis(_satU, _satV, _satW);
  const cx = (minX + maxX) * 0.5, cy = (minY + maxY) * 0.5, cz = (minZ + maxZ) * 0.5;
  const hx = (maxX - minX) * 0.5, hy = (maxY - minY) * 0.5, hz = (maxZ - minZ) * 0.5;
  _satDelta.set(cx - obb.center.x, cy - obb.center.y, cz - obb.center.z);
  _satAxes[0].set(1, 0, 0); _satAxes[1].set(0, 1, 0); _satAxes[2].set(0, 0, 1);
  _satAxes[3].copy(_satU); _satAxes[4].copy(_satV); _satAxes[5].copy(_satW);
  const worlds = [_satAxes[0], _satAxes[1], _satAxes[2]], locals = [_satU, _satV, _satW];
  let index = 6;
  for (const a of worlds) for (const b of locals) _satAxes[index++].crossVectors(a, b);
  let depth = Infinity;
  _satAxis.set(0, 0, 0);
  for (const axis of _satAxes) {
    const lengthSq = axis.lengthSq();
    if (lengthSq < 1e-10) continue;
    axis.multiplyScalar(1 / Math.sqrt(lengthSq));
    const projection = _satDelta.dot(axis);
    const ra = hx * Math.abs(axis.x) + hy * Math.abs(axis.y) + hz * Math.abs(axis.z);
    const rb = obb.halfSize.x * Math.abs(axis.dot(_satU)) + obb.halfSize.y * Math.abs(axis.dot(_satV)) + obb.halfSize.z * Math.abs(axis.dot(_satW));
    const overlap = ra + rb - Math.abs(projection);
    if (overlap <= EPS) return false;
    if (overlap < depth) {
      depth = overlap;
      _satAxis.copy(axis).multiplyScalar(projection < 0 ? -1 : 1);
    }
  }
  obb.depth = depth;
  obb.normal.copy(_satAxis);
  return true;
}

function rayObb(box: StaticBox, origin: THREE.Vector3, direction: THREE.Vector3, maxDist: number, outNormal: THREE.Vector3): number {
  const obb = box.obb!;
  _obbOrigin.copy(origin).sub(obb.center).applyMatrix3(obb.inverse);
  _obbDirection.copy(direction).applyMatrix3(obb.inverse);
  let enter = 0, exit = maxDist, axis = -1, sign = 0;
  for (let i = 0; i < 3; i++) {
    const o = _obbOrigin.getComponent(i), d = _obbDirection.getComponent(i), half = obb.halfSize.getComponent(i);
    if (Math.abs(d) < 1e-9) {
      if (o < -half || o > half) return Infinity;
      continue;
    }
    let a = (-half - o) / d, b = (half - o) / d;
    let face = d > 0 ? -1 : 1;
    if (a > b) { const swap = a; a = b; b = swap; face = -face; }
    if (a > enter) { enter = a; axis = i; sign = face; }
    exit = Math.min(exit, b);
    if (enter > exit) return Infinity;
  }
  if (axis < 0) outNormal.copy(direction).multiplyScalar(-1);
  else outNormal.set(axis === 0 ? sign : 0, axis === 1 ? sign : 0, axis === 2 ? sign : 0).applyMatrix3(obb.rotation).normalize();
  return enter;
}

export class CollisionWorld {
  readonly boxes: StaticBox[] = [];
  readonly heightfields: Heightfield[] = [];
  /** 每次增删自增，NavGrid 等可据此判断是否需要重建 */
  version = 0;

  private grid = new Map<number, StaticBox[]>();
  private stamp = 1;
  private scratch: StaticBox[] = [];
  private readonly rayWindows = new Set<RayWindowInterval>();
  private readonly activeRayWindows: RayWindowInterval[] = [];
  private readonly windowNormal = new THREE.Vector3();
  private readonly windowHit: WorldRayHit = { distance: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(), box: null as unknown as StaticBox };

  get activeRayWindowCount(): number {
    let count = 0;
    for (const entry of this.rayWindows) if (entry.window.ready) count++;
    return count;
  }

  // ───────────── 构建 ─────────────

  addBox(minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number, tag = 'wall', noRaycast = false): StaticBox {
    const b: StaticBox = {
      minX: Math.min(minX, maxX), minY: Math.min(minY, maxY), minZ: Math.min(minZ, maxZ),
      maxX: Math.max(minX, maxX), maxY: Math.max(minY, maxY), maxZ: Math.max(minZ, maxZ),
      tag, noRaycast, _stamp: 0,
    };
    this.boxes.push(b);
    this.insert(b);
    this.version++;
    return b;
  }

  /** 以中心 + 尺寸添加（cy 为盒子几何中心的高度） */
  addCentered(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, tag = 'wall', noRaycast = false): StaticBox {
    return this.addBox(cx - sx / 2, cy - sy / 2, cz - sz / 2, cx + sx / 2, cy + sy / 2, cz + sz / 2, tag, noRaycast);
  }

  /** 以底面中心 + 尺寸添加（y 为底面高度） */
  addFromBottom(cx: number, y: number, cz: number, sx: number, sy: number, sz: number, tag = 'wall', noRaycast = false): StaticBox {
    return this.addBox(cx - sx / 2, y, cz - sz / 2, cx + sx / 2, y + sy, cz + sz / 2, tag, noRaycast);
  }

  addObb(center: THREE.Vector3, size: THREE.Vector3, rotation: THREE.Quaternion, tag = 'wall', noRaycast = false): StaticBox {
    const matrix = new THREE.Matrix4().compose(center, rotation, new THREE.Vector3(1, 1, 1));
    const basis = new THREE.Matrix3().setFromMatrix4(matrix);
    const inverse = basis.clone().invert();
    const e = basis.elements, half = size.clone().multiplyScalar(0.5);
    const ex = Math.abs(e[0]) * half.x + Math.abs(e[3]) * half.y + Math.abs(e[6]) * half.z;
    const ey = Math.abs(e[1]) * half.x + Math.abs(e[4]) * half.y + Math.abs(e[7]) * half.z;
    const ez = Math.abs(e[2]) * half.x + Math.abs(e[5]) * half.y + Math.abs(e[8]) * half.z;
    const box = this.addBox(center.x - ex, center.y - ey, center.z - ez, center.x + ex, center.y + ey, center.z + ez, tag, noRaycast);
    box.obb = { center: center.clone(), halfSize: half, rotation: basis, inverse, normal: new THREE.Vector3(), depth: 0 };
    return box;
  }

  addMesh(positions: Float32Array, indices: Uint32Array, tag = 'wall', noRaycast = false): StaticBox {
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < positions.length; i += 3) {
      minX = Math.min(minX, positions[i]); maxX = Math.max(maxX, positions[i]);
      minY = Math.min(minY, positions[i + 1]); maxY = Math.max(maxY, positions[i + 1]);
      minZ = Math.min(minZ, positions[i + 2]); maxZ = Math.max(maxZ, positions[i + 2]);
    }
    if (!Number.isFinite(minX + minY + minZ) || indices.length < 3) throw new Error('Invalid Unity collision mesh');
    const box = this.addBox(minX, minY, minZ, maxX, maxY, maxZ, tag, noRaycast);
    box.triangles = { positions, indices, normal: new THREE.Vector3(), depth: 0 };
    return box;
  }

  addHeightfield(field: Heightfield): void {
    this.heightfields.push(field);
    this.version++;
  }

  private terrainHeight(x: number, z: number, field: Heightfield): number {
    return sampleUnityHeight(field, x, z);
  }

  private highestTerrain(x: number, z: number): number {
    let height = -Infinity;
    for (const field of this.heightfields) height = Math.max(height, this.terrainHeight(x, z, field));
    return height;
  }

  /**
   * 脚下这一小片地形的坡度（梯度的模 = tan 坡角），out = 往上坡的梯度。没有高度场、或采样落到高度场外返回 0（不算陡）
   */
  terrainSlope(x: number, z: number, out: THREE.Vector2 = _grad): number {
    const e = SLOPE_SPAN;
    const xp = this.highestTerrain(x + e, z), xn = this.highestTerrain(x - e, z);
    const zp = this.highestTerrain(x, z + e), zn = this.highestTerrain(x, z - e);
    if (!Number.isFinite(xp + xn + zp + zn)) { out.set(0, 0); return 0; }
    out.set((xp - xn) / (2 * e), (zp - zn) / (2 * e));
    return out.length();
  }

  remove(b: StaticBox): void {
    const i = this.boxes.indexOf(b);
    if (i < 0) return;
    this.boxes.splice(i, 1);
    this.rebuildGrid();
    this.version++;
  }

  clear(): void {
    this.boxes.length = 0;
    this.heightfields.length = 0;
    this.grid.clear();
    this.rayWindows.clear(); this.activeRayWindows.length = 0;
    this.version++;
  }

  /** Registration does not change boxes or the navigation version. Cleanup is identity-based. */
  addRayWindow(window: WorldRayWindow): () => void {
    const b = window.bounds;
    if (![b.minX, b.minY, b.minZ, b.maxX, b.maxY, b.maxZ].every(Number.isFinite)
      || b.minX >= b.maxX || b.minY >= b.maxY || b.minZ >= b.maxZ) throw new Error('Invalid ray window bounds');
    const entry = { window, enter: 0, exit: 0, exitAxis: -1, exitSign: 0 };
    this.rayWindows.add(entry);
    return () => { this.rayWindows.delete(entry); };
  }

  private collectRayWindows(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number): void {
    const active = this.activeRayWindows; active.length = 0;
    for (const entry of this.rayWindows) {
      if (!entry.window.ready) continue;
      const b = entry.window.bounds;
      let enter = 0, exit = maxDist, exitAxis = -1, exitSign = 0, miss = false;
      for (let axis = 0; axis < 3; axis++) {
        const o = origin.getComponent(axis), d = dir.getComponent(axis);
        const min = axis === 0 ? b.minX : axis === 1 ? b.minY : b.minZ;
        const max = axis === 0 ? b.maxX : axis === 1 ? b.maxY : b.maxZ;
        if (Math.abs(d) < 1e-9) { if (o < min || o > max) { miss = true; break; } continue; }
        let a = (min - o) / d, z = (max - o) / d;
        if (a > z) { const swap = a; a = z; z = swap; }
        enter = Math.max(enter, a);
        if (z < exit) { exit = z; exitAxis = axis; exitSign = d > 0 ? 1 : -1; }
        if (enter > exit) { miss = true; break; }
      }
      if (miss || exit - enter < 1e-7) continue;
      entry.enter = enter; entry.exit = exit; entry.exitAxis = exitAxis; entry.exitSign = exitSign;
      active.push(entry);
    }
    active.sort((a, b) => a.enter - b.enter);
  }

  private insert(b: StaticBox): void {
    const x0 = Math.floor(b.minX / CELL), x1 = Math.floor(b.maxX / CELL);
    const z0 = Math.floor(b.minZ / CELL), z1 = Math.floor(b.maxZ / CELL);
    for (let ix = x0; ix <= x1; ix++) {
      for (let iz = z0; iz <= z1; iz++) {
        const k = cellKey(ix, iz);
        let arr = this.grid.get(k);
        if (!arr) this.grid.set(k, (arr = []));
        arr.push(b);
      }
    }
  }

  private rebuildGrid(): void {
    this.grid.clear();
    for (const b of this.boxes) this.insert(b);
  }

  /** 查询与 XZ 矩形相交的候选盒（结果写入 out，已去重） */
  query(minX: number, minZ: number, maxX: number, maxZ: number, out: StaticBox[] = []): StaticBox[] {
    out.length = 0;
    const s = ++this.stamp;
    const x0 = Math.floor(minX / CELL), x1 = Math.floor(maxX / CELL);
    const z0 = Math.floor(minZ / CELL), z1 = Math.floor(maxZ / CELL);
    // 超大查询直接返回全部
    if ((x1 - x0 + 1) * (z1 - z0 + 1) > 400) {
      for (const b of this.boxes) out.push(b);
      return out;
    }
    for (let ix = x0; ix <= x1; ix++) {
      for (let iz = z0; iz <= z1; iz++) {
        const arr = this.grid.get(cellKey(ix, iz));
        if (!arr) continue;
        for (const b of arr) {
          if (b._stamp === s) continue;
          b._stamp = s;
          out.push(b);
        }
      }
    }
    return out;
  }

  // ───────────── 重叠 ─────────────

  /** AABB 是否与任意静态盒重叠 */
  overlaps(minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number): StaticBox | null {
    const list = this.query(minX, minZ, maxX, maxZ, this.scratch);
    for (const b of list) {
      if (b.triangles) {
        if (minX < b.maxX - EPS && maxX > b.minX + EPS && minY < b.maxY - EPS && maxY > b.minY + EPS && minZ < b.maxZ - EPS && maxZ > b.minZ + EPS
          && overlapUnityTriangles(b, minX, minY, minZ, maxX, maxY, maxZ)) return b;
        continue;
      }
      if (b.obb) {
        if (overlapObb(b, minX, minY, minZ, maxX, maxY, maxZ)) return b;
        continue;
      }
      if (minX < b.maxX - EPS && maxX > b.minX + EPS &&
          minY < b.maxY - EPS && maxY > b.minY + EPS &&
          minZ < b.maxZ - EPS && maxZ > b.minZ + EPS) return b;
    }
    return null;
  }

  /** 以脚底中心的实体包围盒测试重叠 */
  overlapsBody(x: number, y: number, z: number, halfW: number, height: number): StaticBox | null {
    const box = this.overlaps(x - halfW, y, z - halfW, x + halfW, y + height, z + halfW);
    if (box) return box;
    const ground = this.highestTerrain(x, z);
    if (ground > y + EPS) return {
      minX: x - halfW, maxX: x + halfW, minY: -Infinity, maxY: ground,
      minZ: z - halfW, maxZ: z + halfW, tag: 'floor', _stamp: 0,
    };
    return null;
  }

  /** 球是否与静态几何重叠（投射物用） */
  sphereOverlaps(c: THREE.Vector3, r: number): boolean {
    const list = this.query(c.x - r, c.z - r, c.x + r, c.z + r, this.scratch);
    for (const b of list) {
      if (b.noRaycast) continue;
      if (b.triangles) {
        if (sphereUnityTriangles(b, c, r)) return true;
        continue;
      }
      if (b.obb) {
        const obb = b.obb;
        _obbOrigin.copy(c).sub(obb.center).applyMatrix3(obb.inverse);
        _obbOrigin.x = THREE.MathUtils.clamp(_obbOrigin.x, -obb.halfSize.x, obb.halfSize.x);
        _obbOrigin.y = THREE.MathUtils.clamp(_obbOrigin.y, -obb.halfSize.y, obb.halfSize.y);
        _obbOrigin.z = THREE.MathUtils.clamp(_obbOrigin.z, -obb.halfSize.z, obb.halfSize.z);
        _obbDirection.copy(_obbOrigin).applyMatrix3(obb.rotation).add(obb.center);
        if (_obbDirection.distanceToSquared(c) < r * r) return true;
        continue;
      }
      const dx = Math.max(b.minX - c.x, 0, c.x - b.maxX);
      const dy = Math.max(b.minY - c.y, 0, c.y - b.maxY);
      const dz = Math.max(b.minZ - c.z, 0, c.z - b.maxZ);
      if (dx * dx + dy * dy + dz * dz < r * r) return true;
    }
    return c.y - r <= this.highestTerrain(c.x, c.z);
  }

  pointInside(p: THREE.Vector3): boolean {
    return this.overlaps(p.x - EPS * 2, p.y - EPS * 2, p.z - EPS * 2, p.x + EPS * 2, p.y + EPS * 2, p.z + EPS * 2) !== null;
  }

  /**
   * (x,z) 处、不高于 fromY 的最高地面高度；halfW>0 时按方形脚底取最高。没有地面返回 -Infinity。
   */
  groundHeight(x: number, z: number, fromY: number, halfW = 0): number {
    const list = this.query(x - halfW, z - halfW, x + halfW, z + halfW, this.scratch);
    let best = -Infinity;
    for (const b of list) {
      if (x - halfW < b.maxX && x + halfW > b.minX && z - halfW < b.maxZ && z + halfW > b.minZ) {
        if (b.triangles) {
          const height = groundUnityTriangles(b, x, z, fromY);
          if (height > best) best = height;
        } else if (b.maxY <= fromY + 0.05 && b.maxY > best) best = b.maxY;
      }
    }
    for (const dx of [-halfW, halfW]) for (const dz of [-halfW, halfW]) {
      const height = this.highestTerrain(x + dx, z + dz);
      if (height <= fromY + 0.05 && height > best) best = height;
    }
    return best;
  }

  // ───────────── 运动 ─────────────

  /**
   * 移动一个脚底中心的 AABB 实体（原地修改 pos）。轴分离求解 + 台阶自动抬升 + 下台阶贴地。
   * @param wasOnGround 上一帧是否着地（决定能否上台阶、下台阶贴地）
   */
  moveBody(
    pos: THREE.Vector3,
    halfW: number,
    height: number,
    delta: THREE.Vector3,
    wasOnGround: boolean,
    stepHeight = 0.45,
    out?: MoveResult,
  ): MoveResult {
    const r: MoveResult = out ?? { onGround: false, hitWall: false, hitCeiling: false, stepped: false, groundY: -Infinity, wallNormal: new THREE.Vector3() };
    r.onGround = false;
    r.hitWall = false;
    r.hitCeiling = false;
    r.stepped = false;
    r.wallNormal.set(0, 0, 0);

    const maxComp = Math.max(Math.abs(delta.x), Math.abs(delta.y), Math.abs(delta.z));
    const steps = Math.min(12, Math.max(1, Math.ceil(maxComp / Math.max(0.05, halfW * 0.8))));
    const sx = delta.x / steps, sy = delta.y / steps, sz = delta.z / steps;
    let grounded = wasOnGround;

    for (let i = 0; i < steps; i++) {
      if (sx !== 0) this.moveAxis(pos, halfW, height, 0, sx, grounded ? stepHeight : 0, r);
      if (sz !== 0) this.moveAxis(pos, halfW, height, 2, sz, grounded ? stepHeight : 0, r);
      if (sy !== 0) this.moveAxis(pos, halfW, height, 1, sy, 0, r);
      if (r.onGround) grounded = true;
    }

    // 下台阶 / 下坡贴地（脚下是陡过坡度上限的地形时不贴：那是在往下滑，不算站着）
    if (wasOnGround && !r.onGround && delta.y <= 0 && !r.hitCeiling) {
      const gy = this.groundHeight(pos.x, pos.z, pos.y + 0.01, halfW - EPS * 10);
      const steep = gy > -Infinity && this.highestTerrain(pos.x, pos.z) >= gy - 0.05 && this.terrainSlope(pos.x, pos.z) > SLOPE_TAN;
      if (!steep && gy > -Infinity && pos.y - gy <= stepHeight + 0.05 && pos.y - gy >= -0.01) {
        if (!this.overlapsBody(pos.x, gy + EPS, pos.z, halfW, height)) {
          pos.y = gy + EPS;
          r.onGround = true;
          r.groundY = gy;
        }
      }
    }
    if (r.wallNormal.lengthSq() > 0) r.wallNormal.normalize();
    return r;
  }

  private moveAxis(pos: THREE.Vector3, hw: number, h: number, axis: 0 | 1 | 2, d: number, stepHeight: number, r: MoveResult): void {
    const previousX = pos.x, previousY = pos.y, previousZ = pos.z;
    if (axis === 0) pos.x += d;
    else if (axis === 1) pos.y += d;
    else pos.z += d;

    for (let iter = 0; iter < 6; iter++) {
      const b = this.overlapsBody(pos.x, pos.y, pos.z, hw, h);
      if (!b) return;

      if (b.triangles) {
        if (axis === 1 && d < 0) {
          const ground = groundUnityTriangles(b, pos.x, pos.z, previousY + 0.05);
          if (ground > -Infinity) {
            pos.y = ground + EPS;
            r.onGround = true;
            r.groundY = ground;
            continue;
          }
        }
        pos.addScaledVector(b.triangles.normal, b.triangles.depth + EPS);
        if (axis === 1) {
          if (b.triangles.normal.y > 0.4) {
            r.onGround = true;
            r.groundY = pos.y;
          } else if (b.triangles.normal.y < -0.4) r.hitCeiling = true;
          else {
            r.hitWall = true;
            r.wallNormal.add(b.triangles.normal);
          }
        } else {
          r.hitWall = true;
          r.wallNormal.add(b.triangles.normal);
        }
        continue;
      }
      if (axis === 1) {
        if (d < 0) {
          pos.y = b.maxY + EPS;
          // 落在陡过坡度上限的地形上：站不住，顺着坡往下滑（竖直落多少、水平就按坡比滑多少），不算落地——
          // 不然跳起来落在崖壁上就「站稳」了，再跳一下又高一截，一路跳上崖顶
          if (b.minY === -Infinity) {
            const g = this.terrainSlope(pos.x, pos.z, _grad);
            if (g > SLOPE_TAN) {
              const run = Math.min(0.5, Math.abs(d) / g + 0.02);
              const nx = pos.x - (_grad.x / g) * run, nz = pos.z - (_grad.y / g) * run;
              if (!this.overlaps(nx - hw, pos.y, nz - hw, nx + hw, pos.y + h, nz + hw)) { pos.x = nx; pos.z = nz; }
              continue;
            }
          }
          r.onGround = true;
          r.groundY = b.maxY;
        } else {
          pos.y = b.minY - h - EPS;
          r.hitCeiling = true;
        }
        continue;
      }

      // 水平：先尝试上台阶
      const rise = b.maxY - pos.y;
      // 高度场地形：小坎直接抬上去；再高的看坡度——不陡过坡度上限才走得上去（着地时一步最多抬一个台阶高，腾空时只能擦着缓坡抬），
      // 陡的退回这一步当撞墙。不走下面「上台阶」那条：台阶只给体块（台基、台阶件）用。
      // overlapsBody 给的是以身体自己为中心的假盒子，不能照盒子边推出去（会把身体横着甩出两个半宽：腾空时擦过一道 2 厘米的地坎，
      // 3 米的日丸一下被甩出 2.5 米），所以要么抬上去、要么退回这一步
      if (b.minY === -Infinity) {
        if (rise <= TERRAIN_LIP || (this.terrainSlope(pos.x, pos.z) <= SLOPE_TAN && rise <= (stepHeight > 0 ? stepHeight : Math.abs(d) * 2 + 0.05))) {
          pos.y = b.maxY + EPS;
          if (stepHeight > 0) {
            r.stepped = true;
            r.onGround = true;
            r.groundY = b.maxY;
          }
          continue;
        }
        pos.set(previousX, previousY, previousZ);
        r.hitWall = true;
        if (axis === 0) r.wallNormal.x -= Math.sign(d);
        else r.wallNormal.z -= Math.sign(d);
        return;
      }
      if (stepHeight > 0 && rise > 0 && rise <= stepHeight) {
        const ny = b.maxY + EPS;
        if (!this.overlapsBody(pos.x, ny, pos.z, hw, h)) {
          pos.y = ny;
          r.stepped = true;
          r.onGround = true;
          r.groundY = b.maxY;
          continue;
        }
      }

      r.hitWall = true;
      if (b.obb) {
        pos.addScaledVector(b.obb.normal, b.obb.depth + EPS);
        r.wallNormal.add(b.obb.normal);
        continue;
      }
      if (axis === 0) {
        if (d > 0) { pos.x = b.minX - hw - EPS; r.wallNormal.x -= 1; }
        else { pos.x = b.maxX + hw + EPS; r.wallNormal.x += 1; }
      } else {
        if (d > 0) { pos.z = b.minZ - hw - EPS; r.wallNormal.z -= 1; }
        else { pos.z = b.maxZ + hw + EPS; r.wallNormal.z += 1; }
      }
    }
  }

  // ───────────── 射线 ─────────────

  /** 射线与静态几何求交（dir 必须归一化）。未命中返回 null。out 可复用以避免分配。 */
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, out?: WorldRayHit): WorldRayHit | null {
    const ex = origin.x + dir.x * maxDist;
    const ez = origin.z + dir.z * maxDist;
    const list = this.query(Math.min(origin.x, ex), Math.min(origin.z, ez), Math.max(origin.x, ex), Math.max(origin.z, ez), this.scratch);
    this.collectRayWindows(origin, dir, maxDist);

    let bestT = maxDist;
    let bestBox: StaticBox | null = null;
    let bestAxis = -1;
    let bestSign = 0;

    for (const b of list) {
      if (b.noRaycast) continue;
      if (b.triangles) {
        const distance = rayUnityTriangles(b, origin, dir, bestT, this.windowNormal);
        if (distance < bestT) {
          bestT = distance;
          bestBox = b;
          bestAxis = -2;
        }
        continue;
      }
      if (b.obb) {
        const distance = rayObb(b, origin, dir, bestT, this.windowNormal);
        if (distance < bestT) {
          bestT = distance;
          bestBox = b;
          bestAxis = -2;
        }
        continue;
      }
      let tmin = 0;
      let tmax = bestT;
      let axis = -1;
      let sign = 0;
      let miss = false;
      for (let a = 0; a < 3; a++) {
        const o = a === 0 ? origin.x : a === 1 ? origin.y : origin.z;
        const dd = a === 0 ? dir.x : a === 1 ? dir.y : dir.z;
        const mn = a === 0 ? b.minX : a === 1 ? b.minY : b.minZ;
        const mx = a === 0 ? b.maxX : a === 1 ? b.maxY : b.maxZ;
        if (Math.abs(dd) < 1e-9) {
          if (o < mn || o > mx) { miss = true; break; }
          continue;
        }
        const inv = 1 / dd;
        let t1 = (mn - o) * inv;
        let t2 = (mx - o) * inv;
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
        if (t1 > tmin) { tmin = t1; axis = a; sign = dd > 0 ? -1 : 1; }
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) { miss = true; break; }
      }
      if (miss) continue;
      // Subtract only overlapping ray intervals. A merged box remains solid again
      // as soon as the ray leaves the local window, including origins inside it.
      for (const cut of this.activeRayWindows) {
        if (cut.window.replaceTag !== b.tag || cut.exit < tmin - EPS || cut.enter > tmin + EPS) continue;
        tmin = Math.max(tmin, cut.exit); axis = cut.exitAxis; sign = -cut.exitSign;
        if (tmin >= tmax - EPS) { miss = true; break; }
      }
      if (miss) continue;
      if (tmin < bestT || (bestBox === null && tmin <= bestT)) {
        bestT = tmin;
        bestBox = b;
        bestAxis = axis;
        bestSign = sign;
      }
    }

    for (const cut of this.activeRayWindows) {
      if (cut.enter > bestT) continue;
      const far = Math.min(cut.exit, bestT);
      if (!cut.window.raycast(origin, dir, cut.enter, far, this.windowHit)) continue;
      const distance = this.windowHit.distance;
      if (!Number.isFinite(distance) || distance < cut.enter - EPS || distance > far + EPS) continue;
      bestT = distance; bestBox = this.windowHit.box; bestAxis = -2;
      this.windowNormal.copy(this.windowHit.normal);
    }

    if (this.heightfields.length > 0) {
      const horizontal = Math.hypot(dir.x, dir.z);
      const steps = Math.min(4096, Math.max(1, Math.ceil(maxDist * Math.max(horizontal, 0.05) * 2)));
      let previousT = 0;
      let previousGap = origin.y - this.highestTerrain(origin.x, origin.z);
      for (let i = 1; i <= steps; i++) {
        const t = maxDist * i / steps;
        if (t > bestT) break;
        const x = origin.x + dir.x * t, y = origin.y + dir.y * t, z = origin.z + dir.z * t;
        const gap = y - this.highestTerrain(x, z);
        if (gap <= 0 && previousGap >= 0) {
          let lo = previousT, hi = t;
          for (let j = 0; j < 12; j++) {
            const mid = (lo + hi) * 0.5;
            const my = origin.y + dir.y * mid;
            const mg = my - this.highestTerrain(origin.x + dir.x * mid, origin.z + dir.z * mid);
            if (mg > 0) lo = mid; else hi = mid;
          }
          bestT = hi;
          bestBox = {
            minX: x, maxX: x, minY: -Infinity, maxY: y,
            minZ: z, maxZ: z, tag: 'floor', _stamp: 0,
          };
          bestAxis = 1;
          bestSign = 1;
          break;
        }
        previousT = t;
        previousGap = gap;
      }
    }

    if (!bestBox) return null;
    const hit: WorldRayHit = out ?? { distance: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(), box: bestBox };
    hit.distance = bestT;
    hit.box = bestBox;
    hit.point.copy(origin).addScaledVector(dir, bestT);
    if (bestAxis === -2) hit.normal.copy(this.windowNormal);
    else if (bestAxis < 0) hit.normal.copy(dir).multiplyScalar(-1); // 起点在盒内
    else hit.normal.set(bestAxis === 0 ? bestSign : 0, bestAxis === 1 ? bestSign : 0, bestAxis === 2 ? bestSign : 0);
    return hit;
  }

  /** a → b 之间是否被静态几何遮挡 */
  segmentBlocked(a: THREE.Vector3, b: THREE.Vector3): boolean {
    _dir.subVectors(b, a);
    const len = _dir.length();
    if (len < 1e-6) return false;
    _dir.multiplyScalar(1 / len);
    return this.raycast(a, _dir, len - 0.01, _hit) !== null;
  }
}

const _dir = new THREE.Vector3();
const _hit: WorldRayHit = { distance: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(), box: null as unknown as StaticBox };
