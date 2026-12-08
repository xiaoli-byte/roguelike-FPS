import * as THREE from 'three';
import { createStylizedLit } from '../../UnityStylizedLit';
import type { ResolvedBlock } from '../whitebox/terrain';
import { hash01, type Kit, type MatKey, type RGB } from './timber';
import type { BuiltPiece, PieceBox, PieceContext, V2, V3 } from './types';

/**
 * 白模回补的新件（敌楼、瓦顶女儿墙、望楼、望楼栈梯、栈道栏杆、窟檐门廊）共用的摆放工具：
 *   - 体块 → 碰撞盒：和编译器（redo/compile.ts 的 blockCollider）一模一样——底 = 体块占地内最低地面 − 0.3、顶 = 体块顶，
 *     圆柱按 2r 的方盒、不转；探针 / 导航按白模算，件的碰撞必须和它一致（玩法不变）。
 *   - 本地坐标系建件：一件按自己的轴（本地 x 沿长边、z 朝外、y 上）用 Kit 建好，再按 Frame（落点、转角、底高）摆到世界；
 *     同名件好几处（敌楼 ×5、女儿墙 ×5 个屋面）各建一份，最后同材质合成一个网格（一种件 2–4 次绘制）。
 *   - 土坯墙材质：浅黄土坯（对着 Tripo 件 SM_Tripo_DesertAdobeWall 的贴图取色，平均约 (185, 143, 92)）+ 一张很淡的土坯砖缝贴图，
 *     和 timber.ts 的风格化材质同一条路子。Kit 的 plaster 桶建出来以后换成这份材质。
 */

const DEG = Math.PI / 180;
const r3 = (v: number): number => Math.round(v * 1000) / 1000;

/** 件的本地坐标系：本地原点落在 at（世界 x, z）、高 y；rot = 俯视逆时针度数（= rotation.y） */
export interface Frame {
  at: V2;
  rot: number;
  y: number;
}

export function frameMatrix(f: Frame): THREE.Matrix4 {
  return new THREE.Matrix4().makeRotationY(f.rot * DEG).setPosition(f.at[0], f.y, f.at[1]);
}

/** 本地 (lx, lz) → 世界 (x, z) */
export function toWorld(f: Pick<Frame, 'at' | 'rot'>, lx: number, lz: number): V2 {
  const c = Math.cos(f.rot * DEG), s = Math.sin(f.rot * DEG);
  return [f.at[0] + lx * c + lz * s, f.at[1] - lx * s + lz * c];
}

/** 世界 (x, z) → 本地 (lx, lz) */
export function toLocal(f: Pick<Frame, 'at' | 'rot'>, x: number, z: number): V2 {
  const c = Math.cos(f.rot * DEG), s = Math.sin(f.rot * DEG), dx = x - f.at[0], dz = z - f.at[1];
  return [dx * c - dz * s, dx * s + dz * c];
}

/** 本地坐标系里用的建件环境：ground 换成本地坐标、本地高度 */
export function localCtx(ctx: PieceContext, f: Frame): PieceContext {
  return {
    ...ctx,
    ground: (lx, lz) => {
      const [x, z] = toWorld(f, lx, lz);
      return ctx.ground(x, z) - f.y;
    },
  };
}

// ───────────── 体块 → 碰撞 ─────────────

/** 白模体块的碰撞盒（同 compile.blockCollider：实心体块底 = 占地内最低地面 − 0.3） */
export function blockBox(b: ResolvedBlock, name: string): PieceBox {
  const bottom = b.canopy ? b.y0 : b.y0 + 0.3, top = b.y1;
  const size: V3 = b.kind === 'cyl' ? [b.size[0] * 2, top - bottom, b.size[0] * 2] : [b.size[0], top - bottom, b.size[1]];
  const yaw = b.kind === 'cyl' ? 0 : b.rot ?? 0;
  const box: PieceBox = { center: [r3(b.at[0]), r3((bottom + top) / 2), r3(b.at[1])], size: [r3(size[0]), r3(size[1]), r3(size[2])], name };
  if (yaw) box.rotation = [0, Math.sin((yaw * DEG) / 2), 0, Math.cos((yaw * DEG) / 2)];
  return box;
}

/** 一个件的全部实心（不带 canopy）体块的碰撞盒 */
export function solidBoxes(blocks: ResolvedBlock[], name: string): PieceBox[] {
  return blocks.filter(b => !b.canopy).map(b => blockBox(b, name));
}

/** 同名体块分组（同一个 name = 同一处件），保持白模里的先后 */
export function groupByName(blocks: ResolvedBlock[]): ResolvedBlock[][] {
  const map = new Map<string, ResolvedBlock[]>();
  blocks.forEach((b, k) => {
    const key = b.name ?? `#${k}`;
    const list = map.get(key) ?? [];
    list.push(b);
    map.set(key, list);
  });
  return [...map.values()];
}

// ───────────── 合网格 ─────────────

export interface Placed {
  kit: Kit;
  /** 缺省：Kit 里写的就是世界坐标 */
  frame?: Frame;
  /** 换材质（桶名 → 材质）：土坯 Kit 的 plaster 桶换成土坯材质 */
  swap?: Partial<Record<MatKey, THREE.Material>>;
}

/** 几个 Kit（各自的本地坐标系）同材质合成一个网格；碰撞另给（世界坐标） */
export function mergePlaced(name: string, parts: Placed[], colliders: PieceBox[]): BuiltPiece {
  const lists = new Map<THREE.Material, { geoms: THREE.BufferGeometry[]; key: string }>();
  for (const p of parts) {
    const built = p.kit.build();
    const m = p.frame ? frameMatrix(p.frame) : null;
    for (const child of [...built.object.children]) {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) continue;
      const key = mesh.name.slice(mesh.name.lastIndexOf('_') + 1) as MatKey;
      const mat = p.swap?.[key] ?? (mesh.material as THREE.Material);
      const g = mesh.geometry;
      if (m) g.applyMatrix4(m);
      const entry = lists.get(mat) ?? { geoms: [], key };
      entry.geoms.push(g);
      lists.set(mat, entry);
    }
  }
  const group = new THREE.Group();
  group.name = name;
  const geoms: THREE.BufferGeometry[] = [];
  let triangles = 0;
  for (const [mat, { geoms: list, key }] of lists) {
    const g = concatGeometries(list);
    for (const x of list) x.dispose();
    geoms.push(g);
    triangles += (g.index?.count ?? 0) / 3;
    const mesh = new THREE.Mesh(g, mat);
    mesh.name = `${name}_${key}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  group.userData.triangles = triangles;
  return {
    object: group,
    colliders,
    dispose() {
      for (const g of geoms) g.dispose();
    },
  };
}

/** 同属性（position / normal / color / uv + index）的几何拼成一个 */
function concatGeometries(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const names = ['position', 'normal', 'color', 'uv'] as const;
  const out = new THREE.BufferGeometry();
  let verts = 0, idx = 0;
  for (const g of list) {
    verts += g.getAttribute('position').count;
    idx += g.index?.count ?? 0;
  }
  for (const n of names) {
    const size = n === 'uv' ? 2 : 3;
    const arr = new Float32Array(verts * size);
    let o = 0;
    for (const g of list) {
      const a = g.getAttribute(n) as THREE.BufferAttribute;
      arr.set(a.array as Float32Array, o);
      o += a.count * size;
    }
    out.setAttribute(n, new THREE.BufferAttribute(arr, size));
  }
  const index = verts > 65535 ? new Uint32Array(idx) : new Uint16Array(idx);
  let o = 0, base = 0;
  for (const g of list) {
    const ix = g.index!;
    for (let k = 0; k < ix.count; k++) index[o + k] = ix.getX(k) + base;
    o += ix.count;
    base += g.getAttribute('position').count;
  }
  out.setIndex(new THREE.BufferAttribute(index, 1));
  out.computeBoundingSphere();
  out.computeBoundingBox();
  return out;
}

/** 件的三角形数（mergePlaced 记在 userData 里） */
export function triangleCount(p: BuiltPiece): number {
  let n = 0;
  p.object.traverse(o => {
    const m = o as THREE.Mesh;
    if (m.isMesh) n += (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3;
  });
  return n;
}

// ───────────── 土坯墙材质 ─────────────

/** 浅黄土坯（sRGB）：贴图平均亮度约 0.93，顶点色 = 目标色 / 0.93（目标 = Tripo 土坯墙贴图的平均 (185, 143, 92)） */
export const ADOBE = {
  wall: [0.78, 0.6, 0.39],
  /** 背阴 / 下碱（略深、偏红） */
  low: [0.7, 0.52, 0.34],
  /** 墙头抹的泥（略亮） */
  cap: [0.82, 0.66, 0.46],
} satisfies Record<string, RGB>;

const fract = (v: number): number => v - Math.floor(v);
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const sstep = (a: number, b: number, v: number): number => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** 周期值噪声（period 格一循环，贴图四方连续） */
function pnoise(u: number, v: number, period: number, seed: number): number {
  const x = u * period, y = v * period, ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const h = (i: number, j: number): number => hash01(((i % period) + period) % period * 131 + ((((j % period) + period) % period) * 7919) + seed * 104729);
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  return (h(ix, iy) * (1 - sx) + h(ix + 1, iy) * sx) * (1 - sy) + (h(ix, iy + 1) * (1 - sx) + h(ix + 1, iy + 1) * sx) * sy;
}

/**
 * 土坯墙（一张 = 2 m，同 Kit 的 plaster 桶 UV）：每层 0.25 m、砖长 0.5 m 隔层错半块，砖缝很淡；
 * 大块的抹泥面（低频噪声）把砖缝盖掉一半，抹泥面略亮。不做斑点（用户否过斑驳的贴图）。
 */
function adobeLum(u: number, v: number, px: number): number {
  const rows = 8, r = Math.floor(v * rows), fv = fract(v * rows);
  const bu = u * 4 + (r % 2) * 0.5, c = Math.floor(bu), fu = fract(bu);
  const w = px * rows * 1.2;
  const joint = Math.min(sstep(0, 0.05 + w, fv), sstep(0, 0.05 + w, 1 - fv), sstep(0, 0.025 + w * 0.5, fu), sstep(0, 0.025 + w * 0.5, 1 - fu));
  const tone = 0.95 + 0.05 * hash01(r * 37 + (((c % 4) + 4) % 4) * 11 + 5);
  const plaster = sstep(0.42, 0.58, pnoise(u, v, 4, 3) * 0.7 + pnoise(u, v, 8, 9) * 0.3);
  const brick = (0.86 + 0.14 * joint) * tone;
  const smear = 0.99 + 0.02 * pnoise(u, v, 16, 21);
  return (brick * (1 - plaster) + 1.0 * smear * plaster) * 0.95;
}

let ADOBE_SRC: THREE.MeshStandardMaterial | null = null;
/** 土坯墙的风格化材质（全部件共用一份）：顶点色 × 土坯贴图 */
export function adobeMaterial(environment?: PieceContext['environment']): THREE.MeshStandardMaterial {
  if (!ADOBE_SRC) {
    const size = 512, data = new Uint8Array(size * size * 4), px = 1 / size;
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const l = Math.round(clamp01(adobeLum((x + 0.5) * px, (y + 0.5) * px, px)) * 255), k = (y * size + x) * 4;
      data[k] = data[k + 1] = data[k + 2] = l;
      data[k + 3] = 255;
    }
    const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    ADOBE_SRC = new THREE.MeshStandardMaterial({ map: t });
    ADOBE_SRC.name = 'PT_Adobe';
    ADOBE_SRC.userData = { unityShader: 'Spiritfire/StylizedLit', unityFloats: { _Metallic: 0, _Roughness: 1, _Cull: 2 }, unityColors: { _BaseColor: [1, 1, 1, 1] } };
  }
  const m = createStylizedLit(ADOBE_SRC, environment);
  if (!m.vertexColors) {
    m.vertexColors = true;
    m.needsUpdate = true;
  }
  return m;
}

// ───────────── 小件 ─────────────

/** 圆木 / 麻绳这类细长件：a→b 一根 seg 边的管子（两头不封口），顶点色 col；写进 Kit 的 mat 桶 */
export function tube(kit: Kit, pts: V3[], r: number, col: readonly number[], mat: MatKey = 'paint', seg = 4): void {
  const bk = kit.bucket(mat);
  const rings: number[][] = [];
  const t = new THREE.Vector3(), nA = new THREE.Vector3(), nB = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    t.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    nA.copy(Math.abs(t.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : up).cross(t).normalize();
    nB.copy(t).cross(nA).normalize();
    const ring: number[] = [];
    for (let j = 0; j <= seg; j++) {
      const ang = (j / seg) * Math.PI * 2;
      n.copy(nA).multiplyScalar(Math.cos(ang)).addScaledVector(nB, Math.sin(ang));
      p.set(pts[i][0], pts[i][1], pts[i][2]).addScaledVector(n, r);
      ring.push(bk.vert(p.x, p.y, p.z, n.x, n.y, n.z, col, j / seg, i));
    }
    rings.push(ring);
  }
  for (let i = 0; i < rings.length - 1; i++) for (let j = 0; j < seg; j++) bk.quad(rings[i][j], rings[i][j + 1], rings[i + 1][j + 1], rings[i + 1][j]);
}

/**
 * 坐标写死的大件（月泉阁、九层楼、坐像殿：照手写白盒原坐标一根柱一根柱写的）跟着地图压缩挪位置：
 * whitebox/compact.ts 把白盒体块挪了，这几座楼还在原地（2026-12-09 查出 1-4 月泉阁离泉水多出去二三十米，和压缩后的地形、铺地、木梯坡道对不上）。
 * 按地标体块（landmark）压缩后的中心和原坐标的差整体平移，模型和碰撞一起挪；楼本身不缩放（柱距、开间是玩法度量）。
 * 没压缩（体块还在原坐标）或请求里没有地标体块时原样返回
 */
export function shiftToAnchor(built: BuiltPiece, blocks: readonly ResolvedBlock[] | undefined, landmark: string, raw: V2): BuiltPiece {
  const anchor = blocks?.find(b => b.landmark === landmark);
  if (!anchor) return built;
  const dx = anchor.at[0] - raw[0], dz = anchor.at[1] - raw[1];
  if (Math.abs(dx) < 1e-3 && Math.abs(dz) < 1e-3) return built;
  built.object.position.x += dx;
  built.object.position.z += dz;
  built.object.updateMatrixWorld(true);
  for (const c of built.colliders) { c.center = [c.center[0] + dx, c.center[1], c.center[2] + dz]; }
  return built;
}
