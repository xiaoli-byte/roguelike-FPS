// 实机回归用。按主蒙皮骨骼分区，检查双手、主道具与头饰、脸、耳、躯干、腰饰及大腿之间真正的三角面交叉。
// 不检查跨分区的接缝，也不把中心距离当作表面距离。只在测试进程中建树。
import { Box3, Ray, Triangle, Vector3 } from 'three';

export function partition(faces) {
  const box = new Box3();
  if (faces.length <= 8) {
    return {
      box, faces,
      update() {
        box.makeEmpty();
        for (const f of faces) box.expandByPoint(f.a).expandByPoint(f.b).expandByPoint(f.c);
      },
    };
  }
  for (const f of faces) box.expandByPoint(f.a).expandByPoint(f.b).expandByPoint(f.c);
  const extent = box.getSize(new Vector3());
  const axis = extent.x >= Math.max(extent.y, extent.z) ? 'x' : extent.y > extent.z ? 'y' : 'z';
  const sum = f => f.a[axis] + f.b[axis] + f.c[axis];
  faces.sort((a, b) => sum(a) - sum(b));
  const mid = faces.length >> 1;
  const left = partition(faces.slice(0, mid)), right = partition(faces.slice(mid));
  return {
    box, left, right,
    update() {
      left.update();
      right.update();
      box.copy(left.box).union(right.box);
    },
  };
}

// 把实物道具上的不透明表面一次性变换到挂点坐标，每帧复用三角形和包围盒树。
function propRegion(prop, includeFading = false) {
  const points = [], faces = [];
  prop.updateWorldMatrix(true, true);
  const inverse = prop.matrixWorld.clone().invert();
  prop.traverseVisible(mesh => {
    if (!mesh.isMesh || (!includeFading && mesh.material.transparent)) return;
    const { attributes, index } = mesh.geometry;
    const local = inverse.clone().multiply(mesh.matrixWorld);
    const start = points.length;
    for (let i = 0; i < attributes.position.count; i++) {
      const rest = new Vector3().fromBufferAttribute(attributes.position, i).applyMatrix4(local);
      points.push({ rest, p: rest.clone() });
    }
    const at = n => points[start + (index?.getX(n) ?? n)].p;
    for (let i = 0; i < (index?.count ?? attributes.position.count); i += 3) {
      faces.push(new Triangle(at(i), at(i + 1), at(i + 2)));
    }
  });
  if (!faces.length) throw new Error('道具没有可检查的表面 ' + prop.name);
  const tree = partition(faces);
  return () => {
    for (const { rest, p } of points) p.copy(rest).applyMatrix4(prop.matrixWorld);
    tree.update();
    return tree;
  };
}

export function makeSurfaceCheck(skin, prop, root) {
  const items = ['firecracker', 'plumb-loop', 'plumb-bob'].map(name => root.getObjectByName(name)).filter(Boolean);
  // 有些动作道具初始不可见，到第一次显示时再构建表面，保留会淡入的金属环和吊线。
  const accessoryTrees = new Map();
  const gear = propRegion(prop);
  const { index, attributes } = skin.geometry;
  const bones = skin.skeleton.bones.map(b => b.name.replace(/^mixamorig[:_]?/, ''));
  const xyz = Array.from({ length: attributes.position.count }, () => new Vector3());
  function region(pattern) {
    const vertices = new Set(), faces = [];
    for (let i = 0; i < xyz.length; i++) {
      if (pattern.test(bones[attributes.skinIndex.getX(i)])) vertices.add(i);
    }
    for (let i = 0; i < (index?.count ?? xyz.length); i += 3) {
      const a = index?.getX(i) ?? i, b = index?.getX(i + 1) ?? i + 1, c = index?.getX(i + 2) ?? i + 2;
      if (vertices.has(a) && vertices.has(b) && vertices.has(c)) faces.push(new Triangle(xyz[a], xyz[b], xyz[c]));
    }
    if (!faces.length) throw new Error('找不到蒙皮分区 ' + pattern);
    const updateVertices = () => {
      for (const i of vertices) skin.getVertexPosition(i, xyz[i]).applyMatrix4(skin.matrixWorld);
    };
    updateVertices();
    const tree = partition(faces);
    return () => { updateVertices(); tree.update(); return tree; };
  }
  const hands = region(/^(Left|Right)Hand/), head = region(/^Head$|^ear_/i);
  const body = region(/^(Spine|Hips|(Left|Right)UpLeg)/);
  const probe = makeTriangleProbe();
  let gap = 0, hits = 0;
  const compare = (a, b) => { ({ hits, gap } = probe(a, b, gap)); };
  return () => {
    // 只在 15 毫米内量指尖到头部网格的间隙，其他距离均作为无接触。
    gap = .015;
    hits = 0;
    const palms = hands();
    const upper = head(), lower = body();
    compare(palms, upper);
    const face = { hits, gap: gap < .015 ? gap : null };
    // 允许叉腰时手背贴近衣料。只记录穿过表面的帧，双手的蒙皮只算一次。
    hits = 0;
    gap = 0;
    compare(palms, lower);
    const bodyHits = hits;
    let propHead = 0, propBody = 0;
    if (prop.parent?.visible && prop.visible) {
      const solid = gear();
      hits = 0;
      compare(solid, upper);
      propHead = hits;
      hits = 0;
      compare(solid, lower);
      propBody = hits;
    }
    const extra = [];
    for (const item of items) {
      if (!item.visible) continue;
      if (!accessoryTrees.has(item)) accessoryTrees.set(item, propRegion(item, true));
      const object = accessoryTrees.get(item)();
      for (const [label, part] of [['手', palms], ['头', upper], ['身体', lower]]) {
        hits = 0;
        compare(object, part);
        if (hits) extra.push([item.name, label, hits]);
      }
    }
    return { ...face, bodyHits, propHead, propBody, extra };
  };
}

// Generic surface queries, in the coordinate system of the supplied trees.
export function makeTriangleProbe() {
  // At a continuous skin seam, two adjacent triangles share a welded vertex.
  // Probe all other triangle pairs, including non-adjacent self-intersections.
  const touches = (point, triangle) => point.distanceToSquared(triangle.a) < 1e-7 ||
    point.distanceToSquared(triangle.b) < 1e-7 || point.distanceToSquared(triangle.c) < 1e-7;
  let sharedSeam = false;
  const ray = new Ray(), p = new Vector3(), boxA = new Box3(), boxB = new Box3();
  function pierces(a, b, face) {
    ray.origin.copy(a);
    ray.direction.subVectors(b, a);
    const length = ray.direction.length();
    if (length < 1e-8) return false;
    ray.direction.divideScalar(length);
    return !!ray.intersectTriangle(face.a, face.b, face.c, false, p) && p.distanceTo(a) <= length;
  }
  const crosses = (a, b) => pierces(a.a, a.b, b) || pierces(a.b, a.c, b) || pierces(a.c, a.a, b);
  let gap, hits, first;
  // The nearest pair can lie inside two edges (e.g. a curved fingertip at a
  // plate rim). A one-sided vertex query misses that case. Endpoints and
  // parallel segments are covered by the two vertex-to-triangle projections.
  const edgeA = new Vector3(), edgeB = new Vector3(), offset = new Vector3();
  function interior(a, b, c, d) {
    edgeA.subVectors(b, a);
    edgeB.subVectors(d, c);
    offset.subVectors(a, c);
    const aa = edgeA.lengthSq(), ab = edgeA.dot(edgeB), bb = edgeB.lengthSq();
    const det = aa * bb - ab * ab;
    if (det <= aa * bb * 1e-12) return;
    const av = offset.dot(edgeA), bv = offset.dot(edgeB);
    const t = (ab * bv - bb * av) / det, u = (aa * bv - ab * av) / det;
    if (t <= 0 || t >= 1 || u <= 0 || u >= 1) return;
    gap = Math.min(gap, offset.addScaledVector(edgeA, t).addScaledVector(edgeB, -u).length());
  }
  function project(u, v) {
    for (const vertex of [u.a, u.b, u.c]) {
      v.closestPointToPoint(vertex, p);
      // Lathed caps may have a zero-area face at the pole.
      const dist = vertex.distanceTo(p);
      if (Number.isFinite(dist)) gap = Math.min(gap, dist);
    }
  }
  function compare(a, b) {
    if (!boxA.copy(a.box).expandByScalar(gap).intersectsBox(b.box)) return;
    if (!a.faces) { compare(a.left, b); compare(a.right, b); return; }
    if (!b.faces) { compare(a, b.left); compare(a, b.right); return; }
    for (const u of a.faces) {
      boxA.makeEmpty().expandByPoint(u.a).expandByPoint(u.b).expandByPoint(u.c).expandByScalar(gap);
      for (const v of b.faces) {
        boxB.makeEmpty().expandByPoint(v.a).expandByPoint(v.b).expandByPoint(v.c);
        if (!boxA.intersectsBox(boxB)) continue;
        if (sharedSeam && (touches(u.a, v) || touches(u.b, v) || touches(u.c, v))) continue;
        if (crosses(u, v) || crosses(v, u)) {
          if (hits === 0) first = p.toArray().map(v => +v.toFixed(2));
          hits++;
          gap = 0;
        }
        if (!gap) continue;
        project(u, v);
        project(v, u);
        interior(u.a, u.b, v.a, v.b);
        interior(u.a, u.b, v.b, v.c);
        interior(u.a, u.b, v.c, v.a);
        interior(u.b, u.c, v.a, v.b);
        interior(u.b, u.c, v.b, v.c);
        interior(u.b, u.c, v.c, v.a);
        interior(u.c, u.a, v.a, v.b);
        interior(u.c, u.a, v.b, v.c);
        interior(u.c, u.a, v.c, v.a);
      }
    }
  }
  return (a, b, near = 0, sameSkin = false) => {
    sharedSeam = sameSkin;
    gap = near;
    hits = 0;
    first = null;
    compare(a, b);
    return { hits, gap, first };
  };
}
