import * as THREE from 'three';

/**
 * 只修正展示实例。自动蒙皮把几个独立的小配件分给了就近的手臂或指骨。
 * 在绑定空间按骨骼位置和权重查找，适用于不同精度的网格，避免依赖固定顶点编号。
 */
export function fitAccessories(id: string, mesh: THREE.SkinnedMesh): THREE.BufferGeometry | null {
  const { skeleton, bindMatrix, geometry } = mesh;
  const names = skeleton.bones.map(b => b.name.replace(/^mixamorig[:_]?/, ''));
  const head = names.indexOf('Head'), hips = names.indexOf('Hips');
  if (head < 0 || hips < 0) return null;
  const origin = (j: number) => new THREE.Vector3().setFromMatrixPosition(skeleton.boneInverses[j].clone().invert());
  const crown = origin(head), belt = origin(hips);
  const units = (crown.y - belt.y) / (id === 'falcon' ? .475 : .602);
  if (units <= 0) return null;
  const inv = bindMatrix.clone().invert();
  const point = new THREE.Vector3();
  const { position, skinIndex, skinWeight } = geometry.attributes;
  // 鞋底和脚尖一同贴地。原蒙皮把部分靴底分给小腿，屈膝时脚踝不动，鞋底仍会翘起。
  // 从鞋底到踝关节逐渐还原原有的混合权重，保留靴筒的弯折。
  let floor = geometry.boundingBox?.clone().applyMatrix4(bindMatrix).min.y ?? Infinity;
  if (!Number.isFinite(floor)) {
    for (let i = 0; i < position.count; i++) {
      floor = Math.min(floor, point.fromBufferAttribute(position, i).applyMatrix4(bindMatrix).y);
    }
  }
  const ankle = names.map(n => {
    if (!/Foot|Toe/.test(n)) return 0;
    const joint = names.indexOf(n.startsWith('Left') ? 'LeftFoot' : 'RightFoot');
    return joint >= 0 ? origin(joint).y - floor : 0;
  });
  const forearms = names.map(n => n.includes('Hand') ? names.indexOf(n.startsWith('Left') ? 'LeftForeArm' : 'RightForeArm') : -1);
  const hand = names.map(n => /Hand|ForeArm/.test(n));
  const waist = names.map(n => /^(Hips|Spine|LeftUpLeg|RightUpLeg)/.test(n));
  let copy: THREE.BufferGeometry | null = null;
  const weights = [0, 0, 0, 0];
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i).applyMatrix4(bindMatrix);
    const main = skinIndex.getX(i);
    if (ankle[main] > 0 && point.y - floor < ankle[main]) {
      const k = THREE.MathUtils.smoothstep((point.y - floor) / ankle[main], .28, 1);
      copy ??= geometry.clone();
      for (let j = 0; j < 4; j++) {
        const w = skinWeight.getComponent(i, j);
        copy.attributes.skinWeight.setComponent(i, j, w * k + (j ? 0 : 1 - k));
      }
      continue;
    }
    if (id === 'fox') continue;
    if (id === 'falcon') {
      const x = (point.x - crown.x) / units;
      const y = (point.y - crown.y) / units;
      const z = (point.z - crown.z) / units;
      // 飞膜连着袖口和后腿。把飞膜上误绑到小指与掌骨的权重交还前臂，指尖本身不受影响。
      if (Math.abs(x) < .489 && z < -.027 && y < -.29) {
        for (let j = 0; j < 4; j++) {
          const arm = forearms[skinIndex.getComponent(i, j)];
          if (arm < 0 || !skinWeight.getComponent(i, j)) continue;
          copy ??= geometry.clone();
          copy.attributes.skinIndex.setComponent(i, j, arm);
        }
      }
      const strap = Math.abs(x) > .21 && y > -.117 && y < .075 && z > -.15 && z < .14;
      const face = y > -.066 && y < .16 && z > .11;
      if (strap || face) {
        // 右边两块帽扣和带尾在原网格里就留有空隙，先接回原来的皮带，再跟随头部转动。
        copy ??= geometry.clone();
        if (strap && x < -.205 && z > .012 && y < -.04 && names[main] === 'RightArm') {
          point.x += .010 * units;
          point.y += .058 * units;
          point.z -= .027 * units;
          point.applyMatrix4(inv);
          copy.attributes.position.setXYZ(i, point.x, point.y, point.z);
        }
        copy.attributes.skinIndex.setXYZW(i, head, 0, 0, 0);
        copy.attributes.skinWeight.setXYZW(i, 1, 0, 0, 0);
        continue;
      }
    }
    // 腰包、挂绳和金属件只剔除错误的手指和前臂权重，保留原有腰胯形变。
    // 鼯后侧的飞膜下缘需要同时跟随四肢，不能剔除它的权重。
    if (!waist[main] || point.y > belt.y + .071 * units || point.y < belt.y - .36 * units ||
        Math.abs(point.x - belt.x) > .326 * units || (id === 'falcon' && point.z < belt.z + .016 * units)) continue;
    let total = 0, changed = false;
    for (let j = 0; j < 4; j++) {
      const w = skinWeight.getComponent(i, j);
      const drop = w > 0 && hand[skinIndex.getComponent(i, j)];
      changed ||= drop;
      weights[j] = drop ? 0 : w;
      total += weights[j];
    }
    if (changed && total > 0) {
      copy ??= geometry.clone();
      copy.attributes.skinWeight.setXYZW(i, weights[0] / total, weights[1] / total, weights[2] / total, weights[3] / total);
    }
  }
  if (id === 'bear') {
    copy ??= geometry.clone();
    fitPangolinFingers(mesh, names, copy);
  }
  if (copy) {
    copy.computeBoundingBox();
    copy.computeBoundingSphere();
    mesh.geometry = copy;
  }
  return copy;
}

/**
 * 磐的左爪在发布网格里把拇指排到了小指一侧，食指和拇指也共用了一片权重。
 * 双爪的造型对称。只有两侧指序确实相反时，才用右爪的绑定位置及蒙皮修复左爪。
 * 保持原本的关节朝向，移动关节时同步更新本实例的逆绑定矩阵，不改资产库模板。
 */
function fitPangolinFingers(mesh: THREE.SkinnedMesh, names: string[], fitted: THREE.BufferGeometry): void {
  const { skeleton, bindMatrix } = mesh;
  const { bones, boneInverses } = skeleton;
  const opposite = names.map(n => names.indexOf(n.replace(/^Right/, 'Left')));
  const mirror = (p: THREE.Vector3) => { p.x = -p.x; return p; };
  const origin = (n: string) => new THREE.Vector3().setFromMatrixPosition(boneInverses[names.indexOf(n)].clone().invert());
  const span = (side: string) => origin(side + 'HandIndex1').sub(origin(side + 'HandPinky1'));
  if (span('Left').dot(mirror(span('Right'))) >= 0) return;
  const fingers = names.map(n => /Hand.+\d$/.test(n));
  const sources = names.map((_, i) => i).filter(i => fingers[i] && names[i].startsWith('Right'));
  if (sources.some(i => opposite[i] < 0 || !bones.includes(bones[opposite[i]].parent as THREE.Bone))) return;
  const next = boneInverses.slice();
  for (const i of sources) {
    const j = opposite[i];
    next[j] = boneInverses[j].clone().invert().setPosition(mirror(origin(names[i]))).invert();
  }
  for (const i of sources) {
    const bone = bones[opposite[i]];
    const parent = bones.indexOf(bone.parent as THREE.Bone);
    bone.position.copy(mirror(origin(names[i]))).applyMatrix4(next[parent]);
  }
  skeleton.boneInverses = next;

  // 位置在绑定空间比较。两侧 UV 缝的点数和三角剖分不同，不能按顶点序号配对。
  const { position, skinIndex, skinWeight } = fitted.attributes;
  const right: { i: number; p: THREE.Vector3 }[] = [], left: number[] = [];
  const point = new THREE.Vector3();
  const radius = .25 * origin('RightHand').distanceTo(origin('RightHandMiddle1'));
  for (let i = 0; i < position.count; i++) {
    const label = names[skinIndex.getX(i)];
    if (/^Right(Hand|ForeArm)/.test(label)) {
      right.push({ i, p: mirror(new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(bindMatrix)) });
    } else if (/^Left(Hand|ForeArm)/.test(label)) left.push(i);
  }
  right.sort((a, b) => a.p.y - b.p.y);
  for (const i of left) {
    point.fromBufferAttribute(position, i).applyMatrix4(bindMatrix);
    let nearest = -1, distance = radius ** 2;
    for (const q of right) {
      const dy = q.p.y - point.y;
      if (dy > 0 && dy * dy > distance) break;
      if (dy * dy > distance) continue;
      const d = point.distanceToSquared(q.p);
      if (d < distance) { nearest = q.i; distance = d; }
    }
    if (nearest < 0) continue;
    let movesFinger = false;
    for (let k = 0; k < 4; k++) {
      if (fingers[skinIndex.getComponent(i, k)] || fingers[skinIndex.getComponent(nearest, k)]) movesFinger = true;
    }
    if (!movesFinger) continue;
    for (let k = 0; k < 4; k++) {
      const joint = skinIndex.getComponent(nearest, k);
      skinIndex.setComponent(i, k, opposite[joint] < 0 ? joint : opposite[joint]);
      skinWeight.setComponent(i, k, skinWeight.getComponent(nearest, k));
    }
  }
}
