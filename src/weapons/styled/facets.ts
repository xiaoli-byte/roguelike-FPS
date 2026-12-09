/**
 * 程序化建新画风枪模用的块面工具（2026-12-09，玉蝉冲锋枪、八卦转轮铳）。
 *
 * 画风是《枪火重生》式的低多边形大块面：每一块都是有棱有角的凸多面体（倒角的箱、按截面放样的块、n 边形的管），
 * 法线一律按面算（非索引几何、面法线），卡通光照下一面一个色阶。凹的形状拿几块凸的拼。
 * 建的时候按「挂在哪个节点 × 用哪种材质」收集，最后同一组合并成一个网格（少画几次，描边外壳也少几个）。
 */
import * as THREE from 'three';
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type V3 = readonly [number, number, number];
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

/**
 * 只留位置、拆成非索引三角形、按面算法线：一面一个色阶。
 * 顺带把绕向摆正（按有向体积判断，负的整体翻过来）：描边的外壳按绕向算法线往外推，绕反了外壳会缩进去、描边没了
 */
export function facet(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(out.attributes)) if (k !== 'position') out.deleteAttribute(k);
  const p = out.getAttribute('position') as THREE.BufferAttribute;
  let vol = 0;
  for (let i = 0; i + 2 < p.count; i += 3) {
    const ax = p.getX(i), ay = p.getY(i), az = p.getZ(i);
    const bx = p.getX(i + 1), by = p.getY(i + 1), bz = p.getZ(i + 1);
    const cx = p.getX(i + 2), cy = p.getY(i + 2), cz = p.getZ(i + 2);
    vol += ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
  }
  if (vol < 0) {
    for (let i = 0; i + 2 < p.count; i += 3) {
      const x = p.getX(i + 1), y = p.getY(i + 1), z = p.getZ(i + 1);
      p.setXYZ(i + 1, p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2));
      p.setXYZ(i + 2, x, y, z);
    }
  }
  out.computeVertexNormals();
  return out;
}

/** 一堆点的凸包 */
export function hull(points: readonly V3[]): THREE.BufferGeometry {
  return facet(new ConvexGeometry(points.map((p) => new THREE.Vector3(p[0], p[1], p[2]))));
}

/** 截面：在 z 处、中心 (x, y)、宽 w 高 h、四角切掉 c 的八边形（c = 0 时是矩形） */
export interface Section { z: number; w: number; h: number; c?: number; x?: number; y?: number }

function sectionPoints(s: Section, out: V3[]): void {
  const hw = s.w / 2, hh = s.h / 2, c = Math.min(s.c ?? 0, hw * 0.95, hh * 0.95), x = s.x ?? 0, y = s.y ?? 0;
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      if (c > 1e-6) {
        out.push([x + sx * (hw - c), y + sy * hh, s.z], [x + sx * hw, y + sy * (hh - c), s.z]);
      } else out.push([x + sx * hw, y + sy * hh, s.z]);
    }
  }
}

/** 按截面放样（取凸包）：沿 z 的块——枪身、头、腹节都这么建 */
export function loft(sections: readonly Section[]): THREE.BufferGeometry {
  const pts: V3[] = [];
  for (const s of sections) sectionPoints(s, pts);
  return hull(pts);
}

/** 倒角的箱（中心在原点） */
export function cbox(w: number, h: number, d: number, c = Math.min(w, h, d) * 0.18): THREE.BufferGeometry {
  return loft([
    { z: -d / 2, w: w - 2 * c, h: h - 2 * c, c },
    { z: -d / 2 + c, w, h, c },
    { z: d / 2 - c, w, h, c },
    { z: d / 2, w: w - 2 * c, h: h - 2 * c, c },
  ]);
}

/** n 边形截面的放样（沿 z；r 是外接圆半径，sx / sy 压扁，rot 是多边形转角）：管、囊、轴、桶 */
export function nloft(n: number, rings: readonly { z: number; r: number; x?: number; y?: number; sx?: number; sy?: number }[], rot = Math.PI / n): THREE.BufferGeometry {
  const pts: V3[] = [];
  for (const g of rings) {
    for (let i = 0; i < n; i++) {
      const a = rot + (i / n) * Math.PI * 2;
      pts.push([(g.x ?? 0) + Math.cos(a) * g.r * (g.sx ?? 1), (g.y ?? 0) + Math.sin(a) * g.r * (g.sy ?? 1), g.z]);
    }
  }
  return hull(pts);
}

/**
 * 绕 z 轴转出来的环 / 盘（不是凸的也行）：profile 是 [半径, z] 的折线，按 n 段转一圈；closed = 首尾连起来（截面闭合的环）。
 * 用来做套箍、带孔的盘、碗口
 */
export function ring(n: number, profile: readonly [number, number][], closed = true, rot = Math.PI / n): THREE.BufferGeometry {
  const pts = profile.map(([r, z]) => new THREE.Vector2(r, z));
  if (closed) pts.push(pts[0].clone());
  const g = new THREE.LatheGeometry(pts, n, rot, Math.PI * 2);
  // Lathe 绕 y 轴转、截面的第二个分量是 y：转到绕 z（截面第二个分量变成 z）
  g.rotateX(Math.PI / 2);
  return facet(g);
}

/**
 * 沿折线扫出来的 n 边形管（逐段的截面跟着切线转），radius(t) 给 0–1 处的半径（做尖、做收）。两头封口。
 * 用来做龙尾、蝉腿、翅脉、扳机护圈
 */
export function sweep(points: readonly V3[], radius: (t: number) => number, n = 5, segments = points.length * 4, smoothPath = true): THREE.BufferGeometry {
  const curve = smoothPath
    ? new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(p[0], p[1], p[2])), false, 'centripetal')
    : new THREE.CurvePath<THREE.Vector3>();
  if (!smoothPath) {
    const cp = curve as THREE.CurvePath<THREE.Vector3>;
    for (let i = 0; i + 1 < points.length; i++) cp.add(new THREE.LineCurve3(new THREE.Vector3(...points[i]), new THREE.Vector3(...points[i + 1])));
  }
  const frames = curve.computeFrenetFrames(segments, false);
  const pos: number[] = [];
  const ringAt = (i: number): THREE.Vector3[] => {
    const t = i / segments;
    const c = curve.getPointAt(t);
    const r = radius(t);
    const out: THREE.Vector3[] = [];
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      out.push(c.clone().addScaledVector(frames.normals[i], Math.cos(a) * r).addScaledVector(frames.binormals[i], Math.sin(a) * r));
    }
    return out;
  };
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3): void => { pos.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z); };
  let prev = ringAt(0);
  const c0 = curve.getPointAt(0);
  for (let k = 0; k < n; k++) tri(c0, prev[(k + 1) % n], prev[k]);
  for (let i = 1; i <= segments; i++) {
    const cur = ringAt(i);
    for (let k = 0; k < n; k++) {
      const k1 = (k + 1) % n;
      tri(prev[k], prev[k1], cur[k1]);
      tri(prev[k], cur[k1], cur[k]);
    }
    prev = cur;
  }
  const c1 = curve.getPointAt(1);
  for (let k = 0; k < n; k++) tri(c1, prev[k], prev[(k + 1) % n]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return facet(g);
}

/** 平面图形挤出厚度（倒一道斜角），在 xy 平面里画、沿 z 挤；curveSegments 压低保持块面 */
export function slab(shape: THREE.Shape, depth: number, bevel = depth * 0.35, curveSegments = 3): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(1e-4, depth - 2 * bevel), bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1, curveSegments,
  });
  g.translate(0, 0, -(depth - 2 * bevel) / 2);
  return facet(g);
}

/** 二十面体（宝石、复眼、灯珠） */
export function gem(r: number, detail = 0): THREE.BufferGeometry {
  return facet(new THREE.IcosahedronGeometry(r, detail));
}

/** 摆位：先缩放、再按 xyz 顺序转、再平移（就地改，返回同一个几何体） */
export function place(g: THREE.BufferGeometry, pos: V3 = [0, 0, 0], rot: V3 = [0, 0, 0], scale: V3 = [1, 1, 1]): THREE.BufferGeometry {
  _m.compose(_p.set(pos[0], pos[1], pos[2]), _q.setFromEuler(_e.set(rot[0], rot[1], rot[2])), _s.set(scale[0], scale[1], scale[2]));
  g.applyMatrix4(_m);
  return g;
}

/** 左右镜像的一份（x 取反；三角形绕向翻回来，法线重算） */
export function mirrorX(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = g.clone();
  const p = out.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) p.setX(i, -p.getX(i));
  for (let i = 0; i < p.count; i += 3) {
    const x = p.getX(i + 1), y = p.getY(i + 1), z = p.getZ(i + 1);
    p.setXYZ(i + 1, p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2));
    p.setXYZ(i + 2, x, y, z);
  }
  p.needsUpdate = true;
  out.computeVertexNormals();
  return out;
}

/**
 * 收集器：geo 按「挂在哪个节点 × 材质名」归组，build 时每组合并成一个网格（名字 = 节点名:材质名）挂到节点下。
 * 镜像对称的件用 addPair：x ≥ 0 那一半建一次，另一半自动镜像
 */
export class Sculpt {
  private readonly groups = new Map<THREE.Object3D, Map<string, THREE.BufferGeometry[]>>();

  add(node: THREE.Object3D, mat: string, g: THREE.BufferGeometry): this {
    let byMat = this.groups.get(node);
    if (!byMat) this.groups.set(node, (byMat = new Map()));
    let list = byMat.get(mat);
    if (!list) byMat.set(mat, (list = []));
    list.push(g.index ? facet(g) : g);
    return this;
  }

  /** 左右一对：传进来的是右边（x > 0）那一个 */
  addPair(node: THREE.Object3D, mat: string, g: THREE.BufferGeometry): this {
    return this.add(node, mat, g).add(node, mat, mirrorX(g));
  }

  /** material(名字) 给每组的材质（模板用占位材质也行：网格上记着 userData.mat，实例化时按名字换成独享的） */
  build(material: (mat: string) => THREE.Material): THREE.Mesh[] {
    const made: THREE.Mesh[] = [];
    for (const [node, byMat] of this.groups) {
      for (const [mat, list] of byMat) {
        const material_ = material(mat);
        const merged = list.length === 1 ? list[0] : mergeGeometries(list, false);
        if (!merged) throw new Error(`Sculpt: ${node.name}:${mat} 合并失败`);
        merged.computeBoundingBox();
        merged.computeBoundingSphere();
        const mesh = new THREE.Mesh(merged, material_);
        mesh.name = `${node.name}:${mat}`;
        mesh.userData.mat = mat;
        node.add(mesh);
        made.push(mesh);
      }
    }
    this.groups.clear();
    return made;
  }
}

/** 建一个空节点挂到 parent 下（活动件的转轴 / 插座、枪口这类挂点） */
export function pivot(parent: THREE.Object3D, name: string, pos: V3 = [0, 0, 0], rot: V3 = [0, 0, 0]): THREE.Group {
  const g = new THREE.Group();
  g.name = name;
  g.position.set(pos[0], pos[1], pos[2]);
  g.rotation.set(rot[0], rot[1], rot[2]);
  parent.add(g);
  return g;
}
