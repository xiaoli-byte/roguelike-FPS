/** 四象 · 白虎。雕塑坐标以千分之一模型单位计，+Z 朝玩家。 */
import * as THREE from 'three';
import type { GunModel } from '../WeaponModels';
import { Sculpt, cbox, gem, hull, loft, mirrorX, nloft, pivot, place, ring, slab, sweep, type V3 } from './facets';
import { blankStyled, DrawClock, paintModel, pulse, ramp, registerStyled, wobble, type Paint, type StyledAnim } from './styledKit';

const palette: Record<string, Paint> = {
  ivory: { color: 0xe3ded5 }, snow: { color: 0xfff2de }, shade: { color: 0xaaa8ae },
  ink: { color: 0x20202d }, night: { color: 0x36394c }, dark: { color: 0x24151d },
  gold: { color: 0xeba849 }, edge: { color: 0xffd580 }, bronze: { color: 0x97501f },
  cord: { color: 0xc6202b }, knot: { color: 0x820e24 },
  eye: { color: 0xff9b0e, glow: 1.5 }, vein: { color: 0xff9a14, glow: 0.85 },
  swirl: { color: 0xef7915, glow: 0.42 }, sun: { color: 0xffc840, glow: 1.5 },
};
const template = new THREE.MeshBasicMaterial();
const halfPi = Math.PI / 2;
const xyz = (x: number, y: number, z: number): V3 => [x / 1000, y / 1000, z / 1000];

function carving(points: number[][], d: number, bevel = 0): THREE.BufferGeometry {
  return slab(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))), d, bevel);
}

/** 在侧面按 (z,y) 画纹样，沿 x 方向起浮雕。 */
function plate(x: number, depth: number, outline: number[][], bevel = 0): THREE.BufferGeometry {
  return carving(outline.map(([z, y]) => [-z, y]), depth, bevel).rotateY(halfPi).translate(x, 0, 0);
}

/** 上颚和眉骨是一整块面具，受力时向上掀。两侧颊甲各自向后张开。 */
function tigerMask(sc: Sculpt, head: THREE.Group): void {
  const mask = pivot(head, 'mask', xyz(0, 0, 0));
  const add = (m: string, g: THREE.BufferGeometry) => sc.add(mask, m, g);
  const pair = (m: string, g: THREE.BufferGeometry) => sc.addPair(mask, m, g);
  add('ink', loft([
    { z: -78, w: 185, h: 90, y: 95, c: 18 }, { z: -14, w: 298, h: 115, y: 96, c: 39 },
    { z: 98, w: 263, h: 101, y: 94, c: 37 },
  ]));
  add('ivory', loft([
    { z: -102, w: 60, h: 32, y: 101, c: 9 }, { z: -37, w: 164, h: 64, y: 133, c: 18 },
    { z: 45, w: 180, h: 45, y: 146, c: 16 }, { z: 117, w: 108, h: 28, y: 136, c: 11 },
  ]));
  // 额上的王纹贴着额骨的两个斜面折回到头顶。
  for (const [z, w] of [[-86, 26], [-65, 39], [-42, 55]]) {
    const y = 117 + (z + 102) * 0.74;
    add('ink', hull([[0, y - 7, z - 10], [-w, y + 10, z + 8], [w, y + 10, z + 8], [0, y + 11, z + 7], [0, y - 7, z]]));
  }
  add('ink', place(cbox(13, 8, 101, 2), [0, 144, -68], [-0.64, 0, 0]));
  pair('ink', hull([[20, 92, -108], [70, 132, -91], [146, 121, -8], [150, 68, -21], [104, 59, -78], [53, 65, -111], [120, 93, -68]]));
  pair('eye', hull([[40, 84, -110], [91, 99, -97], [145, 115, -50], [164, 109, 5], [159, 87, -19], [111, 76, -81], [67, 75, -111], [122, 93, -75]]));
  pair('ivory', hull([[16, 88, -110], [52, 137, -92], [84, 160, -34], [137, 155, 12], [169, 122, -15],
    [150, 110, -56], [92, 108, -100], [38, 86, -116], [99, 134, -81], [98, 100, 52]]));
  pair('snow', hull([[48, 120, -107], [90, 148, -67], [149, 141, -41], [95, 129, -91], [70, 120, -94]]));
  pair('ivory', hull([[53, 68, -106], [105, 67, -88], [146, 88, -45], [171, 87, 4], [159, 44, 0], [105, 22, -76], [76, 44, -97]]));
  // 鼻镜、短吻、胡须点。剑齿从嘴角向内收，留出中央风眼。
  pair('snow', nloft(8, [
    { x: 37, y: 58, z: -133, r: 34, sy: 0.61 }, { x: 48, y: 60, z: -114, r: 48, sy: 0.64 },
    { x: 61, y: 59, z: -73, r: 54, sy: 0.57 },
  ]));
  add('ink', hull([[-30, 87, -135], [30, 87, -135], [0, 58, -143], [0, 63, -120], [-24, 98, -118], [24, 98, -118], [0, 97, -140]]));
  add('night', hull([[-25, 88, -138], [25, 88, -138], [0, 91, -144], [0, 98, -140], [0, 96, -115]]));
  for (const [x, y, z] of [[37, 61, -133], [56, 65, -133], [51, 53, -133]]) pair('dark', place(gem(4.9), [x, y, z]));
  pair('gold', place(cbox(44, 23, 48, 7), [79, 38, -98]));
  pair('snow', sweep([[77, 45, -98], [89, 9, -126], [94, -33, -132], [85, -84, -130]],
    t => 22 * (1 - t ** 1.65) + 0.55, 7, 7));
  pair('edge', sweep([[81, 34, -123], [92, 4, -145], [91, -42, -145]], t => 4.5 * (1 - t) + 0.4, 4, 4));
  for (const side of [-1, 1]) {
    const ear = pivot(mask, 'ear' + side, xyz(side * 95, 151, 20));
    const shape = [[-42, 0], [-29, 32], [4, 60], [34, 37], [43, 6], [24, -10], [-27, -11]];
    for (const [mat, d, z, s] of [['gold', 43, 0, 1], ['bronze', 12, -20, 0.72], ['ivory', 9, -24, 0.52],
      ['bronze', 11, 20, 0.69], ['ink', 8, 24, 0.53]] as const) {
      sc.add(ear, mat, place(carving(shape, d, d * 0.19), [0, (1 - s) * 22, z], [0, 0, 0], [side * s, s, 1]));
    }
    ear.rotation.y = -side * 0.28;
    const fan = pivot(mask, 'mane' + side, xyz(side * 118, 25, -29));
    const cheek = (m: string, g: THREE.BufferGeometry) => sc.add(fan, m, side > 0 ? g : mirrorX(g));
    // 白色颊甲分三层。每一层侧面和正面共用一道切入轮廓的墨斑。
    cheek('ink', hull([[-14, 11, -47], [14, 33, -26], [53, 43, 64], [32, 42, 139], [43, -13, 73],
      [14, -62, 30], [-12, -77, -23], [-30, -43, 57]]));
    cheek('ivory', hull([[-30, 24, -63], [10, 35, -47], [58, 60, 49], [30, 79, 139], [49, 43, 88],
      [55, 17, 14], [37, -21, -51], [2, -17, -68], [-14, 0, 45]]));
    cheek('ivory', hull([[-10, -14, -56], [39, -23, -35], [61, 7, 55], [47, 26, 147], [51, -15, 93],
      [34, -52, 34], [1, -82, -36], [-15, -50, -40]]));
    cheek('ivory', hull([[-9, -65, -34], [34, -55, 38], [42, -27, 121], [17, -85, 78], [-10, -102, -7], [-26, -69, 20]]));
    cheek('ink', hull([[-6, -14, -62], [38, -15, -46], [59, 26, 36], [45, 43, 100], [54, 15, 66], [41, -28, -30], [21, -27, -48]]));
    cheek('ink', hull([[10, -67, -21], [39, -43, 20], [55, -11, 95], [40, -42, 59], [23, -67, 12]]));
    cheek('snow', hull([[9, 36, -46], [35, 49, 1], [58, 58, 35], [28, 45, -24]]));
  }
}

/** 虎口是有纵深的风穴，内侧的旋纹与衔珠共用转轴。 */
function throat(sc: Sculpt, head: THREE.Group): void {
  sc.add(head, 'ink', nloft(12, [{ z: 17, r: 144 }, { z: 92, r: 163 }, { z: 147, r: 143 }]));
  sc.add(head, 'dark', ring(16, [[74, 20], [95, -57], [111, -54], [128, 22]]).translate(0, -29, 0));
  sc.add(head, 'dark', nloft(16, [{ z: 12, r: 83 }, { z: 27, r: 99 }]).translate(0, -29, 0));
  const pearl = pivot(head, 'pearl', xyz(0, -28, -58));
  sc.add(pearl, 'sun', gem(24));
  for (let i = 0; i < 3; i++) {
    sc.add(pearl, 'swirl', carving([[-66, 0], [-50, 42], [-9, 66], [32, 55], [-3, 56], [-34, 38], [-48, 12]], 5, 1)
      .rotateZ(i * Math.PI * 2 / 3).translate(0, 0, 23));
  }
  // 下颌只包下半圈，张嘴时与两边獠牙错开。
  const jaw = pivot(head, 'jaw', xyz(0, -26, 90));
  sc.addPair(jaw, 'gold', sweep([[105, 25, -127], [111, -22, -151], [94, -66, -169], [56, -101, -181], [0, -109, -184]],
    t => 13 + 6 * t, 6, 6));
  sc.add(jaw, 'bronze', loft([{ z: -190, y: -108, w: 105, h: 33, c: 10 }, { z: -134, y: -105, w: 167, h: 46, c: 14 }, { z: -9, y: -65, w: 203, h: 57, c: 10 }]));
  sc.add(jaw, 'gold', loft([{ z: -209, y: -106, w: 86, h: 24, c: 6 }, { z: -195, y: -109, w: 113, h: 43, c: 10 }, { z: -150, y: -115, w: 127, h: 28, c: 6 }]));
  sc.addPair(jaw, 'edge', hull([[41, -108, -209], [53, -66, -202], [72, -86, -185], [48, -121, -192], [40, -90, -174]]));
  sc.addPair(jaw, 'ivory', hull([[58, -114, -158], [118, -70, -129], [120, -36, -28], [78, -87, 10], [63, -120, -67]]));
}

function drum(sc: Sculpt, body: THREE.Group): void {
  const add = (m: string, g: THREE.BufferGeometry) => sc.add(body, m, g);
  const pair = (m: string, g: THREE.BufferGeometry) => sc.addPair(body, m, g);
  add('night', nloft(12, [{ z: -399, r: 148 }, { z: -324, r: 156 }, { z: 43, r: 151 }, { z: 88, r: 136 }]));
  // 两道箍各有深色的内衬和迎光的窄棱。
  for (const [z, r] of [[-363, 169], [-58, 166]]) {
    add('ink', ring(12, [[142, -30], [r - 6, -30], [r - 5, 30], [142, 30]]).translate(0, 0, z));
    add('gold', ring(12, [[147, -23], [r - 7, -23], [r, -16], [r, 15], [r - 8, 24], [147, 24]]).translate(0, 0, z));
    add('edge', ring(12, [[r - 1, 11], [r + 0.5, 11], [r + 0.5, 15], [r - 1, 16]]).translate(0, 0, z));
  }
  add('ivory', nloft(12, [{ z: -38, r: 156 }, { z: 24, r: 158 }, { z: 97, r: 139 }]));
  add('gold', ring(12, [[103, 83], [143, 82], [146, 98], [134, 111], [103, 111]]));
  add('ink', nloft(12, [{ z: 93, r: 114 }, { z: 120, r: 104 }]));
  add('bronze', ring(12, [[44, 117], [78, 117], [72, 128], [51, 128]]));
  add('vein', place(gem(38, 1), [0, 0, 121], [0, 0, 0], [1, 1, 0.4]));
  // 沿十二边形的相邻面画虎斑，在 24 处多切一段，贴合尾甲收窄的斜度。
  for (let i = 0; i < 6; i++) {
    const at = (k: number, z: number, under = 0): V3 => {
      const a = Math.PI / 6 * (2 * i + k + 0.5);
      const r = (z <= 24 ? 156 + 2 * (z + 38) / 62 : 158 - 19 * (z - 24) / 73) + 0.75 - under;
      return [Math.cos(a) * r, Math.sin(a) * r, z];
    };
    add('ink', hull([at(-1, -32), at(0, -19), at(0, 24), at(0, 0, 4)]));
    add('ink', hull([at(0, -19), at(0, 24), at(1, 24), at(0, 0, 4)]));
    add('ink', hull([at(0, 24), at(1, 24), at(1, 81), at(1, 47, 4)]));
  }
  // 虎肋两道金光，白色额甲折入深色鼓腹。
  pair('ink', plate(145, 18, [[-310, 35], [-185, 81], [-88, 78], [-129, 8], [-100, 4], [-174, -51], [-293, -76]], 6));
  pair('ivory', plate(156, 23, [[-310, 33], [-209, 72], [-146, 68], [-89, 93], [-117, 22], [-196, 13], [-250, -13], [-308, 0]], 8));
  pair('gold', plate(168, 5, [[-293, 16], [-207, 55], [-165, 51], [-117, 72], [-139, 36], [-202, 31]], 1));
  pair('vein', plate(171, 3, [[-285, 19], [-201, 50], [-164, 46], [-129, 64], [-148, 37], [-201, 36]]));
  pair('bronze', plate(157, 6, [[-263, -47], [-198, -11], [-165, -8], [-122, 14], [-145, -26], [-199, -31]]));
  pair('vein', plate(161, 4, [[-253, -44], [-194, -15], [-165, -12], [-132, 5], [-150, -23], [-195, -26]]));
  add('ink', loft([{ z: -329, y: 144, w: 77, h: 23, c: 9 }, { z: -116, y: 142, w: 59, h: 24, c: 10 }, { z: -80, y: 139, w: 44, h: 12, c: 5 }]));
  add('gold', hull([[-33, 153, -327], [33, 153, -327], [0, 164, -285], [0, 154, -155], [0, 148, -283]]));
  // 红绳跨过肩背，在两侧打结，金牌翻起时有独立的摆动。
  add('knot', ring(12, [[145, -320], [162, -320], [167, -306], [162, -293], [145, -293]]));
  add('cord', ring(12, [[161, -317], [168, -312], [168, -303], [161, -297]]));
  pair('cord', sweep([[117, -71, -454], [150, -55, -390], [165, -25, -311], [169, -38, -253]], () => 11, 7, 8));
  pair('gold', place(gem(23, 1), [169, -25, -307]));
  pair('gold', place(gem(15, 1), [171, -35, -266]));
  for (const side of [-1, 1]) {
    const seal = pivot(body, side < 0 ? 'seal' : 'sealBack', xyz(side * 172, -29, -307));
    const stamp = (m: string, g: THREE.BufferGeometry) => sc.add(seal, m, side > 0 ? g : mirrorX(g));
    stamp('knot', place(cbox(18, 35, 19, 5), [0, -10, 0]));
    stamp('gold', place(nloft(6, [{ z: -10, r: 42 }, { z: 6, r: 42 }, { z: 11, r: 36 }], 0), [3, -56, 0], [0, halfPi, 0]));
    stamp('dark', place(carving([[-15, -10], [-14, -4], [-6, 6], [0, 9], [6, 6], [14, -4], [15, -10], [10, -13], [0, -10], [-10, -13]], 3),
      [15, -61, 0], [0, halfPi, 0]));
    for (const k of [-1.5, -0.5, 0.5, 1.5]) stamp('dark', place(gem(6.8, 1), [15, -36 - Math.abs(k) * 5, k * 11.6], [0.3 * k, 0, 0], [0.4, 1.24, 0.72]));
    const tassel = pivot(body, 'tassel' + side, xyz(side * 169, -38, -261));
    for (const k of [0, 1]) {
      sc.add(tassel, 'knot', place(gem(13), [side * 3, -15, k * 12]));
      sc.add(tassel, 'cord', place(nloft(7, [{ z: 0, r: 7 }, { z: 29, r: 14 }, { z: 81 - 9 * k, r: 21 }, { z: 85 - 9 * k, r: 17 }]),
        [side * k * 7, -12, 12 * k], [1.01 - 0.4 * k, 0, 0]));
    }
  }
  add('ink', place(cbox(58, 136, 68, 11), [0, -201, 12], [-0.22, 0, 0]));
  for (let i = 0; i < 5; i++) add('knot', place(cbox(62, 17, 72, 6), [0, -166 - i * 18, 3 + 4 * i], [-0.22, 0, 0]));
  add('gold', place(cbox(66, 24, 77, 7), [0, -266, 27], [-0.22, 0, 0]));
  add('ink', sweep([[0, -124, -361], [0, -197, -339], [0, -204, -192], [0, -126, -159]], () => 18, 6, 6, false));
  add('cord', place(nloft(10, [{ z: -65, r: 25 }, { z: 65, r: 25 }]), [0, -201, -267]));
  for (const z of [-338, -196]) add('gold', place(cbox(53, 82, 27, 7), [0, -188, z]));
}

export function makeBaihu(): THREE.Group {
  const model = new THREE.Group(), sc = new Sculpt();
  model.name = 'Baihu';
  const body = pivot(model, 'drum', xyz(0, 118, 0));
  const head = pivot(body, 'head', xyz(0, 0, -500));
  drum(sc, body);
  throat(sc, head);
  tigerMask(sc, head);
  pivot(head, 'muzzle', xyz(0, -28, -133));
  for (const mesh of sc.build(() => template)) {
    mesh.geometry.scale(0.001, 0.001, 0.001);
    if (['eye', 'edge', 'sun', 'vein', 'swirl'].includes(mesh.userData.mat)) mesh.userData.noOutline = true;
  }
  return model;
}

/** 三道弯月状的风痕绕着虎口散开。内缘金色，外缘亮白，中央留空。 */
function windArcs(): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
  const positions: number[] = [], colors: number[] = [];
  for (let i = 0; i < 3; i++) {
    const point = (t: number, outer: boolean) => {
      const a = 2 * Math.PI * i / 3 + t * 1.63;
      const taper = Math.sin(t * Math.PI);
      const r = 0.088 + t * 0.042 + (outer ? 0.017 * taper : 0);
      positions.push(Math.cos(a) * r, Math.sin(a) * r, -0.13 * taper - 0.03 * t);
      colors.push(1, outer ? 1 : 0.45, outer ? 0.92 : 0.055);
    };
    for (let j = 0; j < 16; j++) {
      const a = j / 16, b = (j + 1) / 16;
      point(a, false); point(a, true); point(b, false);
      point(b, false); point(a, true); point(b, true);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  }));
  mesh.name = 'windArcs';
  mesh.visible = false;
  mesh.scale.setScalar(0);
  mesh.userData.noOutline = true;
  return mesh;
}

/** 握在手里时才有动作。两道光纹和虎眼随回气进度亮起。 */
export function buildBaihu(src: THREE.Group): GunModel {
  const root = new THREE.Group();
  root.name = 'gun:baihu';
  root.rotation.order = 'YXZ';
  const model = src.clone(true);
  root.add(model);
  const owned: THREE.Material[] = [];
  const mats = paintModel(model, palette, owned, [0.7, 0.8, 1]);
  const eye = mats.eye as THREE.MeshToonMaterial, vein = mats.vein as THREE.MeshToonMaterial;
  const node = (name: string) => model.getObjectByName(name)!;
  const gun = blankStyled(root, node('muzzle'));
  const mask = node('mask'), jaw = node('jaw'), pearl = node('pearl');
  const sides = [-1, 1].map(side => ({
    side, ear: node('ear' + side), cheek: node('mane' + side),
    tag: node(side < 0 ? 'seal' : 'sealBack'), fringe: node('tassel' + side),
  }));
  const arcs = windArcs();
  gun.muzzle.add(arcs);
  owned.push(arcs.material);
  // 复用虎口风珠的几何和材质，换弹时在掌中凝聚，移到虎符里消隐。
  const offering = pearl.clone(true);
  offering.name = 'offering';
  offering.position.set(-0.201, 0.047, -0.307);
  offering.scale.setScalar(0);
  offering.visible = false;
  model.add(offering);
  gun.mag = offering;
  gun.loadGrab = new THREE.Vector3(-0.009, -0.038, 0.01);
  gun.leftHand = new THREE.Vector3(-0.02, -0.088, -0.28);
  gun.loadStay = true;
  const clock = new DrawClock(0.66, 0.1);
  let lastShot = 0, prevP = -1;
  const anim: StyledAnim = (s, dt, time, sound) => {
    const shot = s.sinceShot, fired = shot < lastShot && shot < 0.12;
    lastShot = shot;
    clock.tick(s, time, fired);
    const { dT, drawK, sunk } = clock;
    const p = s.reloading ? s.reloadP : -1;
    const sleep = Math.max(sunk, drawK * (1 - ramp(0.11, 0.29, dT)));
    const wake = drawK * pulse(0.14, 0.32, 0.65, dT);
    const seat = pulse(0.73, 0.8, 0.98, p);
    const roar = pulse(0, 0.075, 0.42, shot);
    const flare = pulse(0.02, 0.14, 0.46, shot) + 0.15 * wobble(0.4, shot, 5, 13);
    const ready = (s.ammoFrac ?? 1) > 0 ? 1 : 0;
    const power = (1 - sleep) * (p < 0 ? ready : Math.max(ready, ramp(0.41, 0.8, p)));
    const breath = power * Math.sin(3.1 * time);
    const hip = 1 - ramp(0, 1, s.aimT);
    const reach = ramp(0.12, 0.38, p) * (1 - ramp(0.68, 0.96, p));
    root.rotation.set(0.125 * hip + 0.04 * seat - 0.12 * sleep + 0.07 * wake - 0.14 * reach,
      0.45 * hip + 0.1 * reach, -0.14 * hip - 0.27 * reach);
    root.position.y = 0.055 * reach;
    mask.rotation.x = 0.16 * roar + 0.06 * wake;
    jaw.rotation.x = -0.46 * roar - 0.1 * (wake + seat) - 0.02 * breath + 0.085 * (1 - power);
    for (const { side, ear, cheek, tag, fringe } of sides) {
      ear.rotation.x = -0.5 * roar - 0.28 * (1 - power) + 0.16 * wake + 0.03 * breath;
      cheek.rotation.y = side * (0.37 * flare + 0.11 * (wake + seat) + 0.018 * breath);
      tag.rotation.z = side * (0.16 + 0.21 * roar + 0.08 * breath + 0.3 * seat);
      tag.rotation.x = 0.18 * flare + 0.17 * wobble(0.18, shot, 3.6, 5);
      fringe.rotation.x = 0.05 * Math.sin(4 * time) + 0.34 * flare + 0.39 * wobble(0.18, shot, 3, 6) - 0.26 * reach;
    }
    pearl.scale.setScalar(power * ramp(0.09, 0.34, shot) * (1 + 0.06 * breath));
    pearl.rotation.z = time * 1.7 + 3.5 * seat;
    arcs.visible = shot >= 0 && shot < 0.25;
    if (arcs.visible) {
      const t = shot / 0.25;
      arcs.scale.setScalar(0.79 + 1.58 * Math.sqrt(t));
      arcs.position.z = -0.28 * t;
      arcs.rotation.z = -1.63 * t;
      arcs.material.opacity = pulse(0, 0.05, 0.25, shot);
    }
    // 0.78 与持握表的加弹事件同步。
    const lift = ramp(0.18, 0.46, p) * (1 - ramp(0.58, 0.78, p));
    offering.position.set(-0.201 - 0.098 * lift, 0.047 - 0.049 * lift, -0.307 + 0.055 * lift);
    offering.rotation.set(0, halfPi, 9 * p);
    offering.visible = p > 0.28 && p < 0.79;
    offering.scale.setScalar(1.55 * pulse(0.28, 0.57, 0.79, p));
    eye.emissiveIntensity = 0.02 + power * (1.45 + 0.18 * breath) + 3 * roar + wake + seat;
    eye.color.setHex(palette.eye.color).multiplyScalar(0.07 + 0.93 * power + roar);
    vein.emissiveIntensity = power * (0.69 + 0.11 * breath) + 2.5 * flare + 1.2 * (wake + seat);
    vein.color.setHex(palette.vein.color).multiplyScalar(0.12 + 0.88 * power);
    if (fired) sound?.('skill_earth', 1, 0.88);
    if (clock.crossed(0.2)) sound?.('blade_swing', 0.18, 0.82);
    if (p >= 0.34 && prevP < 0.34) sound?.('blade_swing', 0.25, 0.8);
    if (p >= 0.78 && prevP < 0.78) sound?.('skill_earth', 0.32, 1.3);
    prevP = p;
  };
  registerStyled(root, { anim, mats: owned, cleanup: [() => arcs.geometry.dispose()] });
  return gun;
}
