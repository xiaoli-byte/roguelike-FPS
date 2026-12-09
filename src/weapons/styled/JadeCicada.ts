/**
 * 玉蝉冲锋枪（蜂鸣冲锋枪 smg，2026-12-09）：狐的初始武器。原来用的是《枪火重生》安装包里提取的枪模（不可再分发），
 * 换成这把程序化建的原创枪模。设计照 docs/art/weapon-structures.md 第 3 节「蜂鸣冲锋枪 = 玉蝉」、
 * 概念图 docs/art/concepts/weapon-structures/蜂鸣冲锋枪-玉蝉.jpg，系列归「神兽」（整件武器就是那只神兽：甲片层层叠压、金边包棱）。
 *
 * 是什么：一只前臂长的青玉蝉。蝉首就是枪口（嘴里连射玉针），一对琥珀大复眼 + 头顶三颗单眼；宽大的前胸背板、
 * 背上金色的 X 形隆起、五节层层叠压的腹节（节缝镶金）；两对琥珀翅膜、金色翅脉，平时屋脊状收在背上。
 * 怎么拿：右手握蝉腹下的铜握把（前面一道铜护圈），左手托住蝉的两只前足抱着的一截铜枝（前握）。
 * 弹匣：蝉尾接着一管琥珀蜜胶囊（玻璃囊、铜箍、铜肋），囊里的蜜就是弹药——打一发少一截，从靠镜头那头先空，看一眼就知道余弹。
 * 会动的：开火时两对翅抬起振成虚影（嗡鸣）；换弹 = 拧下空囊甩掉、塞进新囊拧紧，蜜沿着腹节的金缝一节节往前灌、复眼亮起、翅膀一振；
 * 空仓 = 囊是空的、复眼暗着慢慢呼吸、翅膀微垂；拔枪 = 蝉醒过来：复眼亮起、翅膀一张一振。
 *
 * 坐标：原点 = 右手握把顶端，枪口朝 −Z，背朝 +Y，单位米（缩放前）。
 */
import * as THREE from 'three';
import type { Element, Rarity } from '../../core/types';
import type { GunModel } from '../WeaponModels';
import { Sculpt, cbox, gem, hull, loft, nloft, pivot, place, ring, slab, sweep, type V3 } from './facets';
import {
  DrawClock, backOut, blankStyled, clamp01, paintModel, pulse, ramp, rampIn, registerStyled, urlNumbers, wobble,
  type Paint, type StyledAnim,
} from './styledKit';

/** 颜料（sRGB）：青玉 6、铜金 3、琥珀发光 1（金只用在包边、眉、X 纹，铜做暗部，别让整把发黄） */
const PALETTE: Record<string, Paint> = {
  jade: { color: 0x23876b },
  jadeLight: { color: 0x3fa982 },
  jadeDark: { color: 0x165846 },
  gold: { color: 0xd9a23a },
  bronze: { color: 0x7a4822 },
  bronzeDark: { color: 0x452914 },
  dark: { color: 0x1c120d },
  /** 复眼、单眼、囊尾的琥珀灯：动画按 base × 亮度调 */
  eye: { color: 0xff7a1a, glow: 0.95 },
  /** 腹节的节缝（band0 = 最靠头的那道，band4 = 最靠尾）：平时是暗金，灌蜜时从尾到头一道道亮 */
  ...Object.fromEntries([0, 1, 2, 3, 4].map((i) => [`band${i}`, { color: 0xb98630, emissive: 0xffa020, glow: 0.0001 }])),
  /** 翅脉：暗铜金（亮金在泛光下会糊成一片黄） */
  vein: { color: 0x9c6418, emissive: 0xff8a20, glow: 0.1 },
  /** 翅膜：半透明琥珀 */
  wing: { color: 0xf08a24, emissive: 0xff7a10, glow: 0.22, opacity: 0.34 },
  /** 开火时翅膀振出来的虚影（动画调透明度） */
  ghost: { color: 0xffb04a, emissive: 0xff9a20, glow: 0.45, opacity: 0.0 },
  /** 蜜囊的玻璃：近乎无色（琥珀色全靠里面的蜜，蜜少了一眼就看得出空的那截） */
  glass: { color: 0xdfeee6, opacity: 0.24 },
  /** 囊里的蜜：不受光的亮琥珀，吃泛光 */
  honey: { color: 0xff9612, glow: 1.6, basic: true },
};
/** 琥珀色的轮廓亮边 */
const CICADA_RIM: readonly [number, number, number] = [1, 0.82, 0.5];

/** 结构尺寸（模板和动画、测试共用） */
export const CICADA_LAYOUT = {
  muzzle: [0, 0.04, -0.388] as V3,
  /** 前握的铜枝：横着（沿 x），中心高 y、前后 z，半径 r，半长 half */
  twig: { y: 0.0, z: -0.236, r: 0.0105, half: 0.042 },
  /** 蜜囊：插座在腹尾 (0, y, z)，囊长 len、半径 r；蜜芯从 honeyZ 起、最长 honeyLen */
  capsule: { y: 0.058, z: 0.052, len: 0.1, r: 0.024, honeyZ: 0.012, honeyLen: 0.07 },
} as const;

/**
 * 翅膀：根部位置（右边那只，左边镜像）、长轴方向 U（往后、往外、顺着腹部往下斜）、横向 V（从前缘指向后缘：朝中线、朝上）、
 * 翅长、翅宽。前翅立成屋脊：前缘贴着腹侧，后缘在背中线上合拢、比背高出三四厘米
 */
const WINGS = {
  fore: { root: [0.022, 0.097, -0.192] as V3, u: [0.16, -0.16, 1] as V3, v: [-0.62, 0.78, 0] as V3, len: 0.27, width: 0.085 },
  hind: { root: [0.028, 0.09, -0.18] as V3, u: [0.28, -0.2, 1] as V3, v: [-0.72, 0.62, 0] as V3, len: 0.18, width: 0.062 },
};

/** 翅膀外缘（单位翅：x = 横向，前缘 0 → 后缘 1；y = 沿翅长 0 → 1）：根部窄、后段最宽、梢圆 */
const WING_OUTLINE: [number, number][] = [
  [0.05, 0], [-0.03, 0.12], [-0.07, 0.36], [-0.07, 0.62], [-0.02, 0.84], [0.14, 0.97], [0.4, 1.0],
  [0.66, 0.95], [0.88, 0.84], [1.0, 0.66], [0.94, 0.44], [0.7, 0.24], [0.38, 0.1], [0.16, 0.03],
];
/** 外缘上「翅梢」那一段（下标）：翅室的亚缘脉沿这段往里缩一圈，脉和外缘之间是一排端室 */
const APICAL = [3, 4, 5, 6, 7, 8, 9];

/** 一只翅膀（翅根在原点，翅长沿 +z，横向沿 +x，厚度沿 y）：翅膜 + 翅脉（前缘粗脉、外缘、三根纵脉、亚缘脉和一排端室） */
function addWing(sc: Sculpt, node: THREE.Object3D, len: number, width: number, hind: boolean): void {
  const P = (x: number, t: number): V3 => [x * width, 0, t * len];
  const shape = new THREE.Shape();
  WING_OUTLINE.forEach(([x, y], i) => (i === 0 ? shape.moveTo(x * width, y * len) : shape.lineTo(x * width, y * len)));
  shape.closePath();
  sc.add(node, 'wing', place(slab(shape, 0.0024, 0.0008, 2), [0, 0, 0], [Math.PI / 2, 0, 0]));
  const r = hind ? 0.75 : 1;
  const outline = WING_OUTLINE.map(([x, y]) => P(x, y));
  // 前缘粗脉：根 → 梢
  sc.add(node, 'vein', sweep(outline.slice(0, 7), (t) => (0.0042 - 0.0018 * t) * r, 4, 28));
  // 外缘：梢 → 后缘 → 根
  sc.add(node, 'vein', sweep([...outline.slice(6), outline[0]], () => 0.0019 * r, 4, 34));
  // 亚缘脉：翅梢那一段往翅心缩一圈；它和外缘之间的短横脉围出一排端室
  const cx = 0.42, cy = 0.62;
  const inner = APICAL.map((i) => { const [x, y] = WING_OUTLINE[i]; return P(x + (cx - x) * 0.3, y + (cy - y) * 0.3); });
  sc.add(node, 'vein', sweep(inner, () => 0.0016 * r, 4, 26));
  for (let k = hind ? 1 : 0; k < APICAL.length; k += hind ? 2 : 1) sc.add(node, 'vein', sweep([inner[k], outline[APICAL[k]]], () => 0.0013 * r, 4, 2, false));
  // 三根纵脉：从翅根散开，接到亚缘脉上
  for (const [a, b] of [[0.1, 1], [0.32, 3], [0.62, 5]] as [number, number][]) {
    if (hind && b === 3) continue;
    const end = inner[b];
    sc.add(node, 'vein', sweep([P(a * 0.4, 0.03), P(a, 0.3), [end[0], 0, end[2]]], () => 0.0014 * r, 4, 14));
  }
  // 翅根的铜关节
  sc.add(node, 'bronze', place(gem(0.007 * r), [0.004, 0, 0.004], [0, 0, 0], [1.2, 0.8, 1.6]));
}

/** 翅根的静止朝向：局部 z → U，局部 x → V（正交化），局部 y → U × V */
function restQuat(u: V3, v: V3): THREE.Quaternion {
  const U = new THREE.Vector3(...u).normalize();
  const V = new THREE.Vector3(...v);
  V.addScaledVector(U, -V.dot(U)).normalize();
  const N = new THREE.Vector3().crossVectors(U, V);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V, N, U));
}
const mirrorV = (a: V3): V3 => [-a[0], a[1], a[2]];

/** 建模板（几何体常驻、实例之间共享；材质是占位的，实例化时按 userData.mat 换成独享的） */
export function makeCicada(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'cicada';
  const sc = new Sculpt();
  const L = CICADA_LAYOUT;

  // ── 头：又宽又钝的玉头壳，复眼长在两个外角上；眉骨是两道往中间压下来的金棱（凶相）；
  //    前脸鼓起的唇基带三道横纹，嘴里是铜枪口；头顶三颗单眼；一对短触角 ──
  sc.add(root, 'jade', loft([
    { z: -0.364, w: 0.062, h: 0.036, c: 0.012, y: 0.05 },
    { z: -0.346, w: 0.098, h: 0.054, c: 0.018, y: 0.056 },
    { z: -0.314, w: 0.11, h: 0.062, c: 0.02, y: 0.06 },
    { z: -0.293, w: 0.102, h: 0.06, c: 0.02, y: 0.062 },
  ]));
  sc.add(root, 'jadeLight', loft([
    { z: -0.346, w: 0.038, h: 0.01, c: 0.004, y: 0.085 },
    { z: -0.3, w: 0.054, h: 0.012, c: 0.005, y: 0.091 },
  ]));
  sc.add(root, 'jadeDark', loft([
    { z: -0.38, w: 0.034, h: 0.03, c: 0.01, y: 0.042 },
    { z: -0.362, w: 0.046, h: 0.042, c: 0.013, y: 0.047 },
    { z: -0.335, w: 0.042, h: 0.034, c: 0.012, y: 0.05 },
  ]));
  for (const [y, z] of [[0.059, -0.364], [0.05, -0.371], [0.041, -0.376]] as [number, number][]) {
    sc.add(root, 'jadeLight', place(cbox(0.04, 0.0042, 0.012, 0.0014), [0, y, z], [0.5, 0, 0]));
  }
  sc.add(root, 'bronze', place(ring(8, [[0.0075, -0.007], [0.0125, -0.007], [0.0125, 0.006], [0.0075, 0.006]]), [0, L.muzzle[1], -0.38]));
  sc.add(root, 'dark', place(nloft(8, [{ z: -0.004, r: 0.0078 }, { z: 0.005, r: 0.0078 }]), [0, L.muzzle[1], -0.38]));
  sc.addPair(root, 'eye', place(gem(0.025, 1), [0.06, 0.066, -0.322], [0, 0, 0], [0.85, 0.95, 1.08]));
  sc.addPair(root, 'gold', place(ring(10, [[0.018, -0.004], [0.025, -0.004], [0.025, 0.004], [0.018, 0.004]]), [0.049, 0.066, -0.322], [0, Math.PI / 2, 0]));
  sc.addPair(root, 'gold', sweep([[0.018, 0.08, -0.35], [0.04, 0.09, -0.34], [0.064, 0.091, -0.322], [0.074, 0.084, -0.304]], (t) => 0.0052 - 0.0022 * t, 4, 16));
  sc.add(root, 'eye', place(gem(0.0056), [0, 0.096, -0.31]));
  sc.addPair(root, 'eye', place(gem(0.0048), [0.012, 0.094, -0.298]));
  sc.addPair(root, 'bronze', sweep([[0.03, 0.074, -0.352], [0.042, 0.082, -0.368], [0.05, 0.083, -0.383]], (t) => 0.0034 * (1 - 0.55 * t), 4, 8));
  // 头和前胸之间一道金箍
  sc.add(root, 'gold', loft([
    { z: -0.296, w: 0.104, h: 0.064, c: 0.022, y: 0.062 },
    { z: -0.288, w: 0.102, h: 0.062, c: 0.022, y: 0.062 },
  ]));

  // ── 前胸背板：宽大的甲盾，顶上左右两片隆起的甲片、中间一道沟，后缘一圈金边 ──
  sc.add(root, 'jade', loft([
    { z: -0.29, w: 0.1, h: 0.07, c: 0.022, y: 0.062 },
    { z: -0.25, w: 0.118, h: 0.084, c: 0.027, y: 0.064 },
    { z: -0.212, w: 0.124, h: 0.088, c: 0.029, y: 0.064 },
    { z: -0.2, w: 0.116, h: 0.082, c: 0.027, y: 0.064 },
  ]));
  sc.addPair(root, 'jadeLight', loft([
    { z: -0.282, w: 0.03, h: 0.012, c: 0.005, x: 0.022, y: 0.1 },
    { z: -0.248, w: 0.04, h: 0.015, c: 0.006, x: 0.027, y: 0.106 },
    { z: -0.216, w: 0.036, h: 0.013, c: 0.005, x: 0.027, y: 0.107 },
  ]));
  sc.add(root, 'jadeDark', place(cbox(0.007, 0.006, 0.07, 0.002), [0, 0.108, -0.249]));
  sc.add(root, 'gold', loft([
    { z: -0.208, w: 0.13, h: 0.094, c: 0.031, y: 0.064 },
    { z: -0.198, w: 0.126, h: 0.09, c: 0.03, y: 0.064 },
  ]));

  // ── 中胸：深色玉，背上一个金色的 X 形隆起（两对翅根夹着它）──
  sc.add(root, 'jadeDark', loft([
    { z: -0.202, w: 0.104, h: 0.078, c: 0.025, y: 0.062 },
    { z: -0.168, w: 0.102, h: 0.08, c: 0.025, y: 0.062 },
    { z: -0.138, w: 0.094, h: 0.074, c: 0.023, y: 0.06 },
  ]));
  for (const a of [0.62, -0.62]) sc.add(root, 'gold', place(cbox(0.036, 0.006, 0.009, 0.002), [0, 0.1, -0.158], [0, a, 0]));

  // ── 腹：五节，每节后缘外翻一点、下一节从里面接出来（层层叠压），节缝是暗金箍（灌蜜时亮）──
  const segs = 5, z0 = -0.144, z1 = L.capsule.z;
  const W = (t: number): number => 0.098 - 0.042 * t * t;
  const H = (t: number): number => 0.08 - 0.03 * t * t;
  const Y = (t: number): number => 0.06 - 0.003 * t;
  for (let i = 0; i < segs; i++) {
    const ta = i / segs, tb = (i + 1) / segs;
    const za = z0 + (z1 - z0) * ta, zb = z0 + (z1 - z0) * tb;
    sc.add(root, i % 2 === 0 ? 'jade' : 'jadeDark', loft([
      { z: za - 0.004, w: W(ta) * 0.9, h: H(ta) * 0.9, c: W(ta) * 0.24, y: Y(ta) },
      { z: za + 0.01, w: W(ta) * 0.97, h: H(ta) * 0.97, c: W(ta) * 0.25, y: Y(ta) },
      { z: zb - 0.004, w: W(tb) * 1.04, h: H(tb) * 1.04, c: W(tb) * 0.26, y: Y(tb) },
    ]));
    sc.add(root, `band${segs - 1 - i}`, loft([
      { z: zb - 0.0055, w: W(tb) * 1.065, h: H(tb) * 1.065, c: W(tb) * 0.27, y: Y(tb) },
      { z: zb - 0.0015, w: W(tb) * 1.055, h: H(tb) * 1.055, c: W(tb) * 0.27, y: Y(tb) },
    ]));
  }
  // 腹尾的铜插座（蜜囊插在这里），上下两只卡爪
  const cy = L.capsule.y, cz = L.capsule.z;
  sc.add(root, 'bronze', place(ring(8, [[0.022, -0.004], [0.033, -0.004], [0.034, 0.008], [0.026, 0.01]]), [0, cy, cz]));
  for (const s of [1, -1]) sc.add(root, 'gold', place(cbox(0.012, 0.008, 0.022, 0.003), [0, cy + s * 0.031, cz + 0.008], [s * 0.25, 0, 0]));

  // ── 握把：腹下的铜座 + 后倾的深铜握把（后背一条金）、握把底的铜箍；前面一道铜护圈、金扳机 ──
  sc.add(root, 'bronze', loft([
    { z: -0.05, w: 0.036, h: 0.02, c: 0.006, y: 0.03 },
    { z: 0.04, w: 0.036, h: 0.02, c: 0.006, y: 0.028 },
  ]));
  const grip: V3[] = [];
  const gsec = (y: number, zf: number, zb: number, hw: number): void => {
    const c = 0.006;
    for (const sx of [-1, 1]) grip.push([sx * hw, y, zf + c], [sx * (hw - c), y, zf], [sx * hw, y, zb - c], [sx * (hw - c), y, zb]);
  };
  gsec(0.024, -0.024, 0.024, 0.0155);
  gsec(-0.04, -0.016, 0.036, 0.0168);
  gsec(-0.104, 0.004, 0.05, 0.0158);
  sc.add(root, 'bronzeDark', hull(grip));
  sc.add(root, 'gold', sweep([[0, 0.02, 0.027], [0, -0.04, 0.039], [0, -0.1, 0.052]], () => 0.0055, 5, 10));
  sc.add(root, 'bronze', place(cbox(0.036, 0.012, 0.052, 0.004), [0, -0.108, 0.028], [-0.32, 0, 0]));
  sc.add(root, 'bronze', sweep([[0, 0.024, -0.093], [0, -0.008, -0.096], [0, -0.036, -0.074], [0, -0.05, -0.036], [0, -0.054, -0.012]], () => 0.0046, 6, 22));
  sc.add(root, 'gold', sweep([[0, 0.02, -0.036], [0, 0.004, -0.043], [0, -0.011, -0.039]], (t) => 0.0038 - 0.0012 * t, 5, 8));

  // ── 前足抱着的铜枝（左手托这里）；中足、后足收在腹侧 ──
  const T = L.twig;
  sc.add(root, 'bronze', place(nloft(6, [{ z: -T.half, r: T.r * 0.92 }, { z: -T.half * 0.3, r: T.r }, { z: T.half * 0.4, r: T.r * 1.04 }, { z: T.half, r: T.r * 0.95 }]), [0, T.y, T.z], [0, Math.PI / 2, 0]));
  sc.addPair(root, 'gold', place(nloft(6, [{ z: -0.004, r: T.r * 1.22 }, { z: 0.004, r: T.r * 1.22 }]), [T.half - 0.003, T.y, T.z], [0, Math.PI / 2, 0]));
  sc.addPair(root, 'jadeDark', sweep([[0.02, 0.03, -0.27], [0.044, 0.028, -0.284], [0.046, 0.012, -0.26], [0.032, T.y + T.r + 0.002, T.z]], (t) => 0.0058 - 0.0024 * t, 5, 18));
  sc.addPair(root, 'jadeDark', sweep([[0.03, 0.03, -0.17], [0.056, 0.022, -0.146], [0.052, 0.022, -0.11]], (t) => 0.005 - 0.002 * t, 5, 12));
  sc.addPair(root, 'jadeDark', sweep([[0.032, 0.03, -0.124], [0.058, 0.026, -0.094], [0.052, 0.03, -0.066]], (t) => 0.005 - 0.002 * t, 5, 12));

  // ── 翅膀：两对，每只一个翅根节点（左右各自朝向；左边那只的朝向是右边的镜像，翅膀本身上下对称，几何体不用另做）──
  for (const [kind, w] of Object.entries(WINGS) as [keyof typeof WINGS, typeof WINGS.fore][]) {
    for (const side of ['r', 'l'] as const) {
      const node = pivot(root, `wing_${kind}_${side}`, side === 'r' ? w.root : mirrorV(w.root));
      node.quaternion.copy(restQuat(side === 'r' ? w.u : mirrorV(w.u), side === 'r' ? w.v : mirrorV(w.v)));
      addWing(sc, node, w.len, w.width, kind === 'hind');
    }
  }

  // ── 蜜囊（弹匣）：铜前盖、玻璃囊、四根铜肋、中间一道金箍、铜后盖 + 囊尾的琥珀灯；里面的蜜芯按余弹量伸缩 ──
  const C = L.capsule;
  const cap = pivot(root, 'capsule', [0, C.y, C.z]);
  sc.add(cap, 'bronze', nloft(8, [{ z: 0, r: 0.027 }, { z: 0.012, r: 0.029 }]));
  sc.add(cap, 'glass', nloft(8, [{ z: 0.01, r: C.r }, { z: 0.086, r: C.r }]));
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    sc.add(cap, 'bronze', place(cbox(0.0055, 0.0055, 0.076, 0.0015), [Math.cos(a) * (C.r + 0.0008), Math.sin(a) * (C.r + 0.0008), 0.048], [0, 0, a]));
  }
  sc.add(cap, 'gold', ring(8, [[C.r - 0.001, 0.043], [C.r + 0.004, 0.043], [C.r + 0.004, 0.052], [C.r - 0.001, 0.052]]));
  sc.add(cap, 'bronze', nloft(8, [{ z: 0.083, r: 0.029 }, { z: 0.094, r: 0.027 }, { z: 0.1, r: 0.019 }]));
  sc.add(cap, 'eye', place(gem(0.011), [0, 0, 0.1], [0, 0, 0], [1, 1, 0.55]));
  const honey = pivot(cap, 'honey', [0, 0, C.honeyZ]);
  sc.add(honey, 'honey', nloft(8, [{ z: 0, r: C.r - 0.004 }, { z: 1, r: C.r - 0.004 }]));
  honey.scale.z = C.honeyLen;

  // 枪口
  pivot(root, 'muzzle', L.muzzle);
  sc.build(() => PLACEHOLDER);
  // 翅脉不描边（ViewmodelStyle.wantsOutline）：细脉描上 3 像素的黑线，整片翅膀会变成一张黑网
  root.traverse((o) => { if (o.userData.mat === 'vein') o.userData.noOutline = true; });
  return root;
}

/** 模板网格上的占位材质（实例化时换掉） */
const PLACEHOLDER = new THREE.MeshBasicMaterial({ color: 0xff00ff });


// ───────────────────────────── 第一人称：摆位、动画 ─────────────────────────────

/**
 * 第一人称里的大小与摆位（叠在 WeaponDefs.viewOffset 上；含义同 StyledWeapons 的 ZHUQUE_VIEW）。
 * 蝉背、翅膀和尾上的蜜囊朝着镜头：枪口偏向准星，往左翻一点把左侧的复眼和翅膀露出来。
 * 网址 ?cdview=scale,x,y,z,yaw,pitch,roll、?cdaim=x,y,z,yaw,pitch,roll 可以临时覆盖（调参页 gun-tune.html?gun=smg）
 */
export const CICADA_VIEW = { scale: 0.92, shift: [-0.01, 0.035, 0.07] as [number, number, number], yaw: 0.02, pitch: -0.05, roll: -0.24 };
/** 开镜（shift 叠在腰射上，转角过渡到这里的值）：先抵掉武器定义里把瞄具抬到屏幕正中的那段，摆到准星右下 */
export const CICADA_AIM = { shift: [0.1, -0.08, -0.03] as [number, number, number], yaw: 0.03, pitch: -0.03, roll: -0.14 };
/** 左手托铜枝：手臂节点比铜枝底面高 rest、比铜枝中心靠后 back（米，缩放前） */
export const CICADA_HANDS = { rest: 0.024, back: 0.006, x: -0.004 } as const;
/**
 * 翅膀：spread = 开火时往外张的角度、lift = 抬起（后缘离开背）的角度、buzz = 振动的幅度、ghost = 虚影的透明度；
 * open / close = 张开 / 收拢的快慢（每秒趋近率）；droop = 空仓时垂下的角度
 */
export const CICADA_WING = { spread: 0.28, lift: 0.34, buzz: 0.2, ghost: 0.34, open: 22, close: 7, droop: 0.07, hindLag: 0.7 } as const;
/**
 * 换弹分镜「换蜜囊」（总长 WeaponDefs.reloadTime 1.7 秒，进度 0–1）：
 *   0–0.12     起势：翅膀收紧贴背；左手离开铜枝伸向蝉尾（Viewmodel 的 0–0.14）
 *   0.12–0.24  拧下：左手托住空囊一拧（twist）、往后一拔（pull）
 *   0.24–0.40  甩掉：空囊往左下甩出画面（toss），边飞边翻
 *   0.40–0.55  左手在画面下面取新囊
 *   0.55–0.70  新囊从下面送上来，停在插座后面（还拧着）
 *   0.70–0.78  塞进去、拧紧卡死（backOut）；0.78 加弹（WeaponHandling 的 loadAt）
 *   0.78–0.90  灌蜜：腹节的金缝从尾到头一节节亮起（flow），复眼亮起来；0.82 翅膀一振（flare）
 * 位移是枪模坐标（缩放前，米），角度是弧度
 */
export const CICADA_RELOAD = {
  fold: 0.08, twist: 0.8, pull: 0.034, drop: 0.006,
  toss: [-0.11, -0.4, 0.05] as [number, number, number], tumble: 1.1, roll: 1.6,
  from: [-0.05, -0.34, 0.1] as [number, number, number],
  seatAt: 0.78, flow: [0.78, 0.9] as [number, number], flare: 0.82, swing: 0.08,
} as const;
/** 空仓：复眼压到 dim、慢慢呼吸（breathe、breatheHz），翅膀微垂（CICADA_WING.droop），rate = 暗下去的快慢 */
export const CICADA_EMPTY = { dim: 0.12, breathe: 0.5, breatheHz: 0.8, rate: 6 } as const;
/**
 * 拔枪分镜「醒蝉」（秒，从开始抬起算；切枪时长全武器通用，不动）：
 *   0–wake[0]   睡着：复眼暗着、翅膀贴背
 *   wake        复眼、单眼亮起来（冲到 flash 倍再落回）
 *   buzz        翅膀一张、振一阵再收（嗡）
 * 收枪是反着来的：跟着下沉暗下去、翅膀收紧。中途开火，cut 秒内让出去
 */
export const CICADA_DRAW = { length: 0.62, wake: [0.08, 0.2] as [number, number], flash: 2.2, buzz: [0.16, 0.24, 0.5] as [number, number, number], cut: 0.1 } as const;

{
  const v = urlNumbers('cdview', 4);
  if (v) Object.assign(CICADA_VIEW, { scale: v[0], shift: [v[1], v[2], v[3]], yaw: v[4] ?? 0, pitch: v[5] ?? 0, roll: v[6] ?? 0 });
  const a = urlNumbers('cdaim', 4);
  if (a) Object.assign(CICADA_AIM, { shift: [a[0], a[1], a[2]], yaw: a[3], pitch: a[4] ?? 0, roll: a[5] ?? 0 });
}

/** 换弹进度 p 时蜜囊相对插座的位移 / 转角、显不显示、囊里的蜜是新的还是旧的（p < 0 = 没在换弹） */
export function cicadaCapsulePose(p: number, out: { pos: THREE.Vector3; rot: THREE.Vector3; visible: boolean; fresh: boolean }): void {
  const R = CICADA_RELOAD;
  out.pos.set(0, 0, 0); out.rot.set(0, 0, 0); out.visible = true; out.fresh = p >= 0.4;
  if (p < 0) { out.fresh = false; return; }
  if (p < 0.4) {
    const tw = ramp(0.12, 0.18, p), un = ramp(0.16, 0.24, p), t = rampIn(0.24, 0.4, p);
    out.pos.set(R.toss[0] * t, -R.drop * un + R.toss[1] * t, R.pull * un + R.toss[2] * t);
    out.rot.set(R.tumble * t, 0, -R.twist * tw - R.roll * t);
  } else if (p < 0.55) {
    const t = ramp(0.4, 0.55, p);
    out.pos.set(R.toss[0] + (R.from[0] - R.toss[0]) * t, R.toss[1] + (R.from[1] - R.toss[1]) * t, R.toss[2] + (R.from[2] - R.toss[2]) * t);
    out.visible = false;
  } else if (p < 0.7) {
    const t = 1 - (1 - ramp(0.55, 0.7, p)) ** 2;
    out.pos.set(R.from[0] * (1 - t), R.from[1] * (1 - t) - R.drop * t, R.from[2] * (1 - t) + R.pull * t);
    out.rot.set(0.4 * (1 - t), 0, -R.twist);
  } else if (p < R.seatAt) {
    const k = backOut((p - 0.7) / (R.seatAt - 0.7));
    out.pos.set(0, -R.drop * (1 - k), R.pull * (1 - k));
    out.rot.set(0, 0, -R.twist * (1 - Math.min(1, k)));
  } else {
    const w = wobble(R.seatAt, p, 8, 12);
    out.rot.set(0, 0, R.swing * w);
  }
}

export function buildCicada(src: THREE.Group, _rarity: Rarity, _element: Element): GunModel {
  const root = new THREE.Group();
  root.name = 'gun:smg';
  const model = src.clone(true);
  root.add(model);
  const view = CICADA_VIEW;
  model.scale.setScalar(view.scale);
  root.position.fromArray(view.shift);
  root.rotation.order = 'YXZ';
  root.rotation.set(view.pitch, view.yaw, view.roll);
  const owned: THREE.Material[] = [];
  const mats = paintModel(model, PALETTE, owned, CICADA_RIM);
  const eye = mats.eye as THREE.MeshToonMaterial, ghostMat = mats.ghost as THREE.MeshToonMaterial;
  const bands = [0, 1, 2, 3, 4].map((i) => mats[`band${i}`] as THREE.MeshToonMaterial);
  const eyeColor = eye.color.clone();
  const vein = mats.vein as THREE.MeshToonMaterial, wingMat = mats.wing as THREE.MeshToonMaterial, honeyMat = mats.honey as THREE.MeshBasicMaterial;
  const eyeBase = eye.emissiveIntensity, veinBase = vein.emissiveIntensity, wingBase = wingMat.emissiveIntensity;
  const honeyColor = honeyMat.color.clone();
  const node = (n: string): THREE.Object3D => model.getObjectByName(n) ?? new THREE.Object3D();
  const L = CICADA_LAYOUT;
  const m = blankStyled(root, node('muzzle'));
  const sc = view.scale;
  // 左手托住铜枝（手臂节点在枝下 rest 米、比枝心靠后 back 米）；换弹时托着蜜囊走
  const H = CICADA_HANDS;
  m.leftHand = new THREE.Vector3(H.x, (L.twig.y - L.twig.r) * sc + H.rest, L.twig.z * sc + H.back);
  const capsule = node('capsule'), honey = node('honey');
  m.mag = capsule;
  // 托囊的点：囊中段正下方（手臂节点比囊底低一点，掌心托住囊）
  m.loadGrab = new THREE.Vector3(-0.004, -(L.capsule.r * sc) - 0.016, 0.05 * sc);
  m.loadStay = true; // 没有枪栓：塞进新囊拧紧就完了，左手不去拉机柄
  const capBase = capsule.position.clone(), capRot = capsule.rotation.clone();
  const capPose = { pos: new THREE.Vector3(), rot: new THREE.Vector3(), visible: true, fresh: false };

  // 翅膀：四个翅根的静止朝向；每只前翅配两片虚影（开火振翅时显示）
  const wings = (['fore', 'hind'] as const).flatMap((kind) => (['r', 'l'] as const).map((side) => {
    const n = node(`wing_${kind}_${side}`);
    const ghosts: THREE.Mesh[] = [];
    if (kind === 'fore') {
      const membrane = n.children.find((c) => (c as THREE.Mesh).isMesh && c.userData.mat === 'wing') as THREE.Mesh | undefined;
      if (membrane) for (let i = 0; i < 2; i++) {
        const g = new THREE.Mesh(membrane.geometry, ghostMat);
        g.name = 'fx:wingGhost';
        g.scale.copy(membrane.scale);
        g.renderOrder = 2;
        const holder = new THREE.Group();
        holder.position.copy(n.position);
        holder.add(g);
        n.parent!.add(holder);
        ghosts.push(g);
      }
    }
    return { node: n, rest: n.quaternion.clone(), side: side === 'r' ? 1 : -1, hind: kind === 'hind', ghosts };
  }));
  const _q = new THREE.Quaternion(), _qa = new THREE.Quaternion(), _qb = new THREE.Quaternion();
  const AX_Y = new THREE.Vector3(0, 1, 0), AX_Z = new THREE.Vector3(0, 0, 1);
  /** 翅膀局部转：先绕翅长（z）抬起后缘，再绕翅面法线（y）往外张 */
  // 左右两只的局部坐标互为镜像（翅面法线反向）：抬起要按左右取反号，往外张两边同号（往外 = 往局部 −x）
  const wingQuat = (w: (typeof wings)[number], lift: number, spread: number, out: THREE.Quaternion): THREE.Quaternion =>
    out.copy(w.rest).multiply(_qa.setFromAxisAngle(AX_Z, -lift * w.side)).multiply(_qb.setFromAxisAngle(AX_Y, -spread));

  let open = 0, lastSince = 99, prevP = -1, dead = 0, fill = 1, buzzSeed = 0;
  const clock = new DrawClock(CICADA_DRAW.length, CICADA_DRAW.cut);
  const anim: StyledAnim = (s, dt, time, sfx) => {
    const R = CICADA_RELOAD, D = CICADA_DRAW, E = CICADA_EMPTY, WG = CICADA_WING;
    const fired = s.sinceShot < lastSince;
    lastSince = s.sinceShot;
    clock.tick(s, time, fired);
    const { dT, drawK, sunk } = clock;
    const p = s.reloading && !s.shellMode ? s.reloadP : -1;
    const rp = Math.max(0, p), live = p >= 0;
    const ammo = clamp01(s.ammoFrac ?? 1);

    // ── 枪身：开镜补偿 + 塞囊那一顿 ──
    const t = clamp01(s.aimT), k = t * t * (3 - 2 * t);
    const aim = CICADA_AIM;
    const seat = live ? pulse(R.seatAt - 0.01, R.seatAt + 0.015, R.seatAt + 0.08, rp) : 0;
    root.position.set(view.shift[0] + aim.shift[0] * k, view.shift[1] + aim.shift[1] * k - 0.006 * seat, view.shift[2] + aim.shift[2] * k);
    root.rotation.set(view.pitch + (aim.pitch - view.pitch) * k - 0.05 * seat, view.yaw + (aim.yaw - view.yaw) * k, view.roll + (aim.roll - view.roll) * k);

    // ── 蜜囊：拧下、甩掉、取新的、塞进去拧紧（Viewmodel 先按通用弹匣偏移摆过，这里整套覆盖；左手随后按它的位置摆）──
    cicadaCapsulePose(p, capPose);
    capsule.position.copy(capBase).add(capPose.pos);
    capsule.rotation.set(capRot.x + capPose.rot.x, capRot.y + capPose.rot.y, capRot.z + capPose.rot.z);
    capsule.visible = capPose.visible;
    // 囊里的蜜：跟着余弹走（每发收一截，缓一点）；换弹时旧囊还是旧的量，新囊是满的，加弹后接回余弹
    const want = live ? (capPose.fresh ? 1 : ammo) : ammo;
    fill += (want - fill) * (1 - Math.exp(-dt * (live && capPose.fresh ? 60 : 18)));
    honey.scale.z = L.capsule.honeyLen * Math.max(0.001, fill);
    honey.visible = fill > 0.004;

    // ── 空仓：弹匣空着、新囊还没塞上 ──
    const dry = ammo <= 0 && !(live && rp >= R.seatAt);
    dead = dry ? dead + (1 - dead) * (1 - Math.exp(-dt * E.rate)) : 0;
    const asleep = Math.max(drawK * (1 - ramp(D.wake[0], D.wake[1], dT)), sunk);

    // ── 复眼、单眼、囊尾灯：空仓压暗慢慢呼吸；睡着全暗；醒来 / 灌蜜冲亮；开火时一闪 ──
    const breathe = 1 + E.breathe * Math.sin(time * Math.PI * 2 * E.breatheHz);
    const flow = live ? ramp(R.flow[0], R.flow[1], rp) : 1;
    const wakeFlash = drawK * (D.flash - 1) * pulse(D.wake[0], D.wake[1], D.length - 0.1, dT) * (ammo > 0 ? 1 : 0.2);
    const flowFlash = live ? 1.2 * pulse(R.flow[1] - 0.04, R.flow[1], R.flow[1] + 0.08, rp) : 0;
    const shotFlash = Math.max(0, 1 - s.sinceShot / 0.08) * 0.5;
    // 换弹途中（旧囊拧下后、新蜜灌到头之前）复眼跟着暗
    const starved = live ? ramp(0.12, 0.24, rp) * (1 - flow) : 0;
    let lit = 1 + (E.dim * breathe - 1) * Math.max(dead, starved);
    lit = lit * (1 - 0.9 * asleep) + wakeFlash + flowFlash + shotFlash;
    eye.emissiveIntensity = eyeBase * Math.max(0.02, lit);
    eye.color.copy(eyeColor).multiplyScalar(0.12 + 0.88 * clamp01(lit));
    honeyMat.color.copy(honeyColor).multiplyScalar(0.55 + 0.45 * clamp01(1 - asleep) + 0.5 * shotFlash);
    // 腹节金缝：灌蜜时一道亮光从尾（band4）扫到头（band0）；拔枪醒来时反过来从头扫到尾
    const sweepR = live && rp >= R.flow[0] && rp < R.flow[1] + 0.06 ? ramp(R.flow[0], R.flow[1], rp) * 1.3 - 0.15 : -1;
    const sweepD = drawK > 0 && ammo > 0 ? 1.15 - ramp(D.wake[0], D.buzz[2], dT) * 1.3 : -1;
    bands.forEach((b, i) => {
      const at = (4 - i + 0.5) / 5;
      const hitR = sweepR >= -0.5 ? Math.exp(-(((sweepR - at) / 0.13) ** 2)) : 0;
      const hitD = sweepD >= -0.5 && sweepD <= 1.2 ? Math.exp(-(((sweepD - at) / 0.13) ** 2)) * drawK : 0;
      b.emissiveIntensity = 0.0001 + 2.2 * Math.max(hitR, 0.7 * hitD);
    });
    vein.emissiveIntensity = veinBase * (1 - 0.8 * Math.max(dead, asleep)) + 0.5 * flowFlash;
    wingMat.emissiveIntensity = wingBase * (1 - 0.7 * Math.max(dead, asleep)) + 0.3 * shotFlash;

    // ── 翅膀：开火时抬起、往外张、振成虚影；换弹起势收紧、灌完蜜一振；空仓微垂；拔枪醒来一振；收枪收紧 ──
    const firing = s.firing || s.sinceShot < 0.12;
    const target = firing ? 1 : 0;
    open += (target - open) * (1 - Math.exp(-dt * (target > open ? WG.open : WG.close)));
    const flareR = live ? pulse(R.flare - 0.02, R.flare + 0.02, R.flare + 0.12, rp) : 0;
    const flareD = drawK * pulse(D.buzz[0], D.buzz[1], D.buzz[2], dT);
    const flare = Math.max(flareR, flareD);
    const buzzing = Math.max(open, flare);
    const fold = live ? R.fold * ramp(0.02, 0.12, rp) * (1 - ramp(0.76, 0.8, rp)) : 0;
    const droop = WG.droop * dead;
    // 振翅：每帧在 ±buzz 之间随机取一个位置（60 帧下画不出真实的振动，随机跳 + 两片虚影 = 糊成一片）
    buzzSeed = (buzzSeed * 9301 + 49297) % 233280;
    const jitter = (buzzSeed / 233280 - 0.5) * 2;
    const ghostA = WG.ghost * buzzing;
    for (const w of wings) {
      const lag = w.hind ? WG.hindLag : 1;
      const lift = (WG.lift * buzzing + WG.buzz * buzzing * jitter * (w.hind ? -1 : 1)) * lag - fold - droop - 0.06 * sunk;
      const spread = WG.spread * buzzing * lag;
      wingQuat(w, lift, spread, w.node.quaternion);
      w.ghosts.forEach((g, i) => {
        g.visible = ghostA > 0.02;
        if (!g.visible) return;
        const holder = g.parent!;
        const amp = (i === 0 ? 1 : -1) * WG.buzz * buzzing;
        wingQuat(w, (WG.lift * buzzing + amp) * lag, spread, _q);
        holder.quaternion.copy(_q);
      });
    }
    ghostMat.opacity = ghostA;

    // ── 声音节点 ──
    if (live) {
      if (rp >= 0.15 && prevP < 0.15) sfx?.('weapon_switch', 0.32, 1.35);   // 拧开
      if (rp >= 0.27 && prevP < 0.27) sfx?.('blade_throw', 0.2, 1.5);       // 甩掉
      if (rp >= R.flare && prevP < R.flare) sfx?.('blade_swing', 0.22, 2.1); // 翅膀一振
    }
    if (clock.crossed(D.buzz[0]) && ammo > 0) sfx?.('blade_swing', 0.16, 2.3);
    if (clock.crossed(D.wake[0])) sfx?.('reload_end', 0.1, 1.9);
    prevP = p;
  };
  registerStyled(root, { anim, mats: owned, cleanup: [] });
  return m;
}
