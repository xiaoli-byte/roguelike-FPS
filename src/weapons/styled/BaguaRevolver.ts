/**
 * 八卦转轮铳（赤铜左轮 revolver，2026-12-09）：隼的初始武器。原来用的是《枪火重生》安装包里提取的枪模（不可再分发），
 * 换成这把程序化建的原创枪模。设计照 docs/art/weapon-structures.md 第 3 节「赤铜左轮 = 赤铜八卦转轮铳」，
 * 系列归「奇幻」（法器：赤铜铸件、八卦卦爻镶青玉灵光、太极、狻猊）。
 *
 * 是什么：一把赤铜铸的转轮手铳，弹巢是一面比枪身还宽的八角八卦盘，架在枪管上方——盘背朝着持枪人：中心一枚太极，外圈八个卦位，
 * 每个卦位的三道爻镶着青玉，装着灵弹时发青光。弹匣八发 = 八卦：最底下那一卦对着枪管，打一发盘转一卦、打过的那一卦熄掉。
 * 枪口是一只狻猊（龙生九子里好烟火的那个）：鬃毛一圈金卷，张着嘴，青光眼；握把缠深色绳，尾端卷成一条龙尾。
 * 怎么拿：右手握后倾的握把，左手托在右拳下（双手持枪）。
 * 换弹（「换盘」）：八卦盘连着摆臂往左甩出来（像真左轮的出膛）→ 左手托住旧盘一摘、甩掉 → 取一面新盘挂上摆臂 → 一甩腕合上，
 * 八卦一卦卦亮起来、盘自己转一圈落定。空仓 = 八卦全暗、太极暗着慢慢呼吸、狻猊眼暗；拔枪 = 八卦依次点亮、盘转半圈、扳起击锤。
 *
 * 坐标：原点 = 右手握把顶端，枪口朝 −Z，背朝 +Y，单位米（缩放前）。
 */
import * as THREE from 'three';
import type { Element, Rarity } from '../../core/types';
import type { GunModel } from '../WeaponModels';
import { Sculpt, cbox, gem, hull, loft, nloft, pivot, place, slab, sweep, type V3 } from './facets';
import {
  DrawClock, backOut, blankStyled, clamp01, paintModel, pulse, ramp, rampIn, registerStyled, urlNumbers, wobble,
  type Paint, type StyledAnim,
} from './styledKit';

/** 先天八卦，从顶上顺时针（持枪人看过去）：乾 巽 坎 艮 坤 震 离 兑；每卦三爻从里到外（初爻在内），1 = 阳爻（一整道）、0 = 阴爻（断开） */
export const BAGUA_TRIGRAMS: readonly (readonly [number, number, number])[] = [
  [1, 1, 1], [0, 1, 1], [0, 1, 0], [0, 0, 1], [0, 0, 0], [1, 0, 0], [1, 0, 1], [1, 1, 0],
];

/** 颜料（sRGB）：赤铜 6、玄铁 + 深绳 3、青玉灵光 1 */
const PALETTE: Record<string, Paint> = {
  copper: { color: 0xb4522c },
  copperDark: { color: 0x7c3220 },
  gold: { color: 0xd9a845 },
  iron: { color: 0x2e2624 },
  wrap: { color: 0x4a1f17 },
  wrapLight: { color: 0x6e2e1e },
  jadeWhite: { color: 0xeee4cc },
  ink: { color: 0x1c1817 },
  dark: { color: 0x120d0b },
  /** 狻猊的眼睛：青光 */
  eye: { color: 0x49f0d6, glow: 1.3 },
  /** 八个卦位的爻（gua0 = 乾，顺时针）：动画按亮 / 灭调 */
  ...Object.fromEntries(BAGUA_TRIGRAMS.map((_, i) => [`gua${i}`, { color: 0x52ecd4, emissive: 0x2ee6cc, glow: 1.5 }])),
};
/** 熄掉的卦的底色（暗青灰） */
const GUA_OFF = new THREE.Color(0x16201f);
/** 赤铜的暖色轮廓亮边 */
const BAGUA_RIM: readonly [number, number, number] = [1, 0.78, 0.5];

/** 结构尺寸（模板和动画、测试共用） */
export const BAGUA_LAYOUT = {
  /**
   * 枪管轴线高度；八卦盘中心、外接圆半径、厚度。盘架在枪管上方（盘心比枪管高 0.036 = 卦位半径）：最底下那一卦对着枪管，
   * 机匣只挡住盘的最下面，太极和上半圈的卦从后上方整个露出来（第一版盘心和枪管同高，机匣正好挡住太极和对着枪管的那一卦）
   */
  boreY: 0.05,
  disk: { y: 0.086, z: -0.08, r: 0.054, depth: 0.032 },
  /** 摆臂的铰轴（平行于 z，在枪管左上、盘的前面）：换弹时盘绕它往左甩出来 */
  hinge: [-0.014, 0.056, -0.08] as V3,
  muzzle: [0, 0.05, -0.268] as V3,
} as const;

/** 一卦三爻：卦位在角度 a（从 +x 逆时针）；爻贴在盘背上（盘的局部坐标，盘背在 +z） */
function addTrigram(sc: Sculpt, node: THREE.Object3D, mat: string, a: number, lines: readonly number[], faceZ: number): void {
  const radii = [0.025, 0.034, 0.0435], lens = [0.0145, 0.0195, 0.0245];
  lines.forEach((yang, i) => {
    const r = radii[i], len = lens[i], gap = 0.0042;
    const cx = Math.cos(a) * r, cy = Math.sin(a) * r, rot = a - Math.PI / 2;
    const bars = yang ? [[0, len]] : [[-(len + gap) / 4, (len - gap) / 2], [(len + gap) / 4, (len - gap) / 2]];
    for (const [off, l] of bars) {
      const g = place(cbox(l, 0.0052, 0.004, 0.0012), [0, 0, 0]);
      g.translate(off, 0, 0);
      g.rotateZ(rot);
      g.translate(cx, cy, faceZ + 0.0012);
      sc.add(node, mat, g);
    }
  });
}

/** 太极（阴阳鱼）：在 xy 平面里，半径 R，白在右、黑在左；返回 [白, 黑, 白点, 黑点] 的形状 */
function taiji(R: number): THREE.Shape[] {
  const white = new THREE.Shape();
  white.moveTo(0, R);
  white.absarc(0, 0, R, Math.PI / 2, -Math.PI / 2, true);
  white.absarc(0, -R / 2, R / 2, -Math.PI / 2, Math.PI / 2, false);
  white.absarc(0, R / 2, R / 2, (3 * Math.PI) / 2, Math.PI / 2, true);
  const black = new THREE.Shape();
  black.moveTo(0, R);
  black.absarc(0, 0, R, Math.PI / 2, (3 * Math.PI) / 2, false);
  black.absarc(0, -R / 2, R / 2, -Math.PI / 2, Math.PI / 2, false);
  black.absarc(0, R / 2, R / 2, (3 * Math.PI) / 2, Math.PI / 2, true);
  const dot = (y: number): THREE.Shape => { const s = new THREE.Shape(); s.absarc(0, y, R / 6, 0, Math.PI * 2, false); return s; };
  return [white, black, dot(-R / 2), dot(R / 2)];
}

/** 建模板（几何体常驻、实例之间共享；材质是占位的，实例化时按 userData.mat 换成独享的） */
export function makeBagua(): THREE.Group {
  const root = new THREE.Group();
  root.name = 'bagua';
  const sc = new Sculpt();
  const L = BAGUA_LAYOUT, D = L.disk;

  // ── 机匣：赤铜铸件，矮而厚（只挡住八卦盘最底下对着枪管的那一卦）；盘前下方一道底梁连着扳机护圈；照门；左右各一朵金祥云 ──
  sc.add(root, 'copper', loft([
    { z: -0.062, w: 0.036, h: 0.058, c: 0.009, y: 0.04 },
    { z: -0.02, w: 0.038, h: 0.066, c: 0.011, y: 0.038 },
    { z: 0.026, w: 0.034, h: 0.06, c: 0.011, y: 0.042 },
    { z: 0.046, w: 0.026, h: 0.036, c: 0.009, y: 0.052 },
  ]));
  sc.add(root, 'copperDark', loft([
    { z: -0.104, w: 0.024, h: 0.012, c: 0.004, y: 0.012 },
    { z: -0.056, w: 0.03, h: 0.014, c: 0.005, y: 0.014 },
  ]));
  sc.addPair(root, 'copperDark', place(cbox(0.006, 0.01, 0.008, 0.0015), [0.0065, 0.074, 0.03]));
  for (const sx of [-1, 1]) {
    const x = sx * 0.0195;
    sc.add(root, 'gold', sweep([[x, 0.024, 0.026], [x, 0.036, 0.014], [x, 0.05, 0.02], [x, 0.048, 0.032], [x, 0.038, 0.032], [x, 0.036, 0.024]], () => 0.0026, 4, 20));
    sc.add(root, 'gold', sweep([[x, 0.02, -0.006], [x, 0.032, -0.02], [x, 0.046, -0.014], [x, 0.042, -0.003]], () => 0.0022, 4, 14));
    for (const [y, z] of [[0.02, -0.048], [0.058, -0.048], [0.06, 0.02]] as [number, number][]) sc.add(root, 'gold', place(gem(0.0032), [x, y, z]));
  }

  // ── 击锤：机匣后上方一只金祥云卷（开火时砸下去、再扳起来）──
  const hammer = pivot(root, 'hammer', [0, 0.058, 0.04]);
  sc.add(hammer, 'copperDark', place(cbox(0.012, 0.022, 0.014, 0.003), [0, 0.008, 0.002]));
  sc.add(hammer, 'gold', sweep([[0, 0.012, 0.004], [0, 0.026, 0.008], [0, 0.034, 0.02], [0, 0.028, 0.03], [0, 0.019, 0.026], [0, 0.02, 0.018]], (t) => 0.0058 - 0.0026 * t, 5, 18));

  // ── 枪管：八棱赤铜管，两道金箍；管下一道铜肋接到底梁 ──
  sc.add(root, 'copper', nloft(8, [{ z: -0.098, r: 0.0145, y: L.boreY }, { z: -0.205, r: 0.0135, y: L.boreY }]));
  for (const z of [-0.12, -0.172]) sc.add(root, 'gold', nloft(8, [{ z: z - 0.004, r: 0.0158, y: L.boreY }, { z: z + 0.004, r: 0.0158, y: L.boreY }]));
  sc.add(root, 'copperDark', loft([
    { z: -0.098, w: 0.016, h: 0.024, c: 0.004, y: 0.028 },
    { z: -0.15, w: 0.012, h: 0.012, c: 0.003, y: 0.036 },
  ]));

  // ── 狻猊：一圈金鬃（从后面看是围着枪管的一圈金卷）、赤铜头、上下颌张开（枪口在嘴里）、獠牙、青光眼、金眉、一对后掠的角 ──
  const by = L.boreY;
  for (let i = 0; i < 9; i++) {
    const a = Math.PI * (-0.18 + (i / 8) * 1.36); // 顶上和两侧，底下留空
    const c = Math.cos(a), s = Math.sin(a), tx = -s, ty = c;
    const P = (r: number, w: number, z: number): V3 => [c * r + tx * w, by + s * r + ty * w, z];
    sc.add(root, 'gold', hull([
      P(0.015, -0.006, -0.198), P(0.015, 0.006, -0.198), P(0.015, -0.005, -0.21), P(0.015, 0.005, -0.21),
      P(0.03, -0.006, -0.196), P(0.03, 0.006, -0.196), P(0.031, 0, -0.206),
      P(0.041, 0.002, -0.184),
    ]));
  }
  sc.add(root, 'copper', loft([
    { z: -0.198, w: 0.046, h: 0.044, c: 0.012, y: by + 0.003 },
    { z: -0.226, w: 0.044, h: 0.042, c: 0.012, y: by + 0.005 },
    { z: -0.246, w: 0.036, h: 0.032, c: 0.01, y: by + 0.008 },
  ]));
  sc.add(root, 'copper', loft([
    { z: -0.24, w: 0.034, h: 0.016, c: 0.005, y: by + 0.014 },
    { z: -0.266, w: 0.028, h: 0.013, c: 0.004, y: by + 0.012 },
  ]));
  sc.add(root, 'gold', place(gem(0.0062), [0, by + 0.021, -0.262], [0, 0, 0], [1.2, 0.8, 1]));
  sc.add(root, 'copperDark', loft([
    { z: -0.236, w: 0.03, h: 0.012, c: 0.004, y: by - 0.013 },
    { z: -0.26, w: 0.024, h: 0.009, c: 0.003, y: by - 0.016 },
  ]));
  sc.add(root, 'dark', nloft(8, [{ z: -0.247, r: 0.0085, y: by }, { z: -0.262, r: 0.0085, y: by }]));
  sc.addPair(root, 'jadeWhite', hull([[0.008, by + 0.008, -0.26], [0.013, by + 0.008, -0.26], [0.0105, by + 0.008, -0.254], [0.0105, by - 0.002, -0.258]]));
  sc.addPair(root, 'eye', place(gem(0.0058), [0.016, by + 0.016, -0.232], [0, 0, 0], [1, 0.8, 1.2]));
  sc.addPair(root, 'gold', sweep([[0.007, by + 0.025, -0.24], [0.016, by + 0.024, -0.232], [0.024, by + 0.018, -0.222]], (t) => 0.0035 - 0.0012 * t, 4, 10));
  sc.addPair(root, 'copperDark', sweep([[0.012, by + 0.024, -0.214], [0.017, by + 0.034, -0.2], [0.02, by + 0.037, -0.186]], (t) => 0.0045 * (1 - 0.7 * t), 5, 10));
  sc.add(root, 'gold', sweep([[0, by - 0.02, -0.246], [0, by - 0.03, -0.24], [0, by - 0.032, -0.23], [0, by - 0.026, -0.228]], (t) => 0.0034 - 0.0014 * t, 4, 10));

  // ── 握把：后倾，缠深色绳（五道凸起的绳箍），后背一条赤铜，底下铜帽、尾端卷成龙尾 ──
  const gs = (y: number): { zf: number; zb: number; hw: number } => {
    const t = clamp01((0.016 - y) / 0.13);
    return { zf: -0.022 + 0.03 * t, zb: 0.026 + 0.032 * t, hw: 0.0155 + 0.0016 * Math.sin(t * Math.PI) };
  };
  const ring = (y: number, grow: number): V3[] => {
    const { zf, zb, hw } = gs(y), c = 0.006, h = hw + grow;
    const out: V3[] = [];
    for (const sx of [-1, 1]) out.push([sx * h, y, zf - grow + c], [sx * (h - c), y, zf - grow], [sx * h, y, zb + grow - c], [sx * (h - c), y, zb + grow]);
    return out;
  };
  sc.add(root, 'wrap', hull([...ring(0.016, 0), ...ring(-0.05, 0), ...ring(-0.112, 0)]));
  for (let i = 0; i < 5; i++) {
    const y = -0.006 - i * 0.022;
    sc.add(root, 'wrapLight', hull([...ring(y - 0.0035, 0.0016), ...ring(y + 0.0035, 0.0016)]));
  }
  sc.add(root, 'copper', sweep([[0, 0.02, 0.028], [0, -0.05, 0.045], [0, -0.112, 0.06]], () => 0.0058, 5, 12));
  sc.add(root, 'copper', hull([...ring(-0.112, 0.002), ...ring(-0.122, 0.001)]));
  sc.add(root, 'copper', sweep([[0, -0.12, 0.04], [0, -0.132, 0.03], [0, -0.14, 0.012], [0, -0.135, -0.004], [0, -0.124, -0.006], [0, -0.119, 0.004], [0, -0.124, 0.012]], (t) => 0.0105 * (1 - 0.72 * t), 6, 36));
  for (const [y, z, a] of [[-0.137, 0.034, 0.6], [-0.145, 0.016, 1.4], [-0.14, -0.004, 2.3]] as [number, number, number][]) {
    sc.add(root, 'gold', place(hull([[-0.002, 0, -0.004], [0.002, 0, -0.004], [-0.002, 0, 0.004], [0.002, 0, 0.004], [0, -0.009, 0.001]]), [0, y, z], [a, 0, 0]));
  }

  // ── 扳机护圈、金扳机 ──
  sc.add(root, 'copper', sweep([[0, 0.01, -0.1], [0, -0.03, -0.097], [0, -0.047, -0.068], [0, -0.047, -0.032], [0, -0.034, -0.01]], () => 0.0042, 6, 22));
  sc.add(root, 'gold', sweep([[0, 0.014, -0.036], [0, -0.004, -0.045], [0, -0.022, -0.041]], (t) => 0.0038 - 0.0012 * t, 5, 10));

  // ── 八卦盘：挂在摆臂上（摆臂绕左下方的铰轴转），盘自己绕盘心转（每发一卦）──
  const crane = pivot(root, 'crane', L.hinge);
  const disk = pivot(crane, 'disk', [-L.hinge[0], D.y - L.hinge[1], D.z - L.hinge[2]]);
  // 摆臂：盘前面一根铜臂，从铰轴连到盘心的轴上
  sc.add(crane, 'copperDark', sweep([[0, 0, -0.022], [0.006, 0.03, -0.022], [-L.hinge[0], D.y - L.hinge[1], -0.022]], () => 0.0042, 5, 10));
  sc.add(crane, 'copperDark', nloft(8, [{ z: -0.026, r: 0.0058 }, { z: 0.02, r: 0.0058 }]));
  const half = D.depth / 2, R = D.r;
  // 盘身：玄铁八角盘（平边朝上），侧面一圈赤铜带
  sc.add(disk, 'iron', nloft(8, [{ z: -half, r: R - 0.004 }, { z: -half + 0.004, r: R }, { z: half - 0.004, r: R }, { z: half, r: R - 0.004 }], Math.PI / 8));
  sc.add(disk, 'copper', nloft(8, [{ z: -half + 0.008, r: R + 0.0015 }, { z: half - 0.008, r: R + 0.0015 }], Math.PI / 8));
  // 盘背：八个顶角各一颗金钉、卦与卦之间一道金辐、太极外一圈金环
  for (let j = 0; j < 8; j++) {
    const a = Math.PI / 8 + (j * Math.PI) / 4;
    sc.add(disk, 'gold', place(gem(0.0036), [Math.cos(a) * (R - 0.006), Math.sin(a) * (R - 0.006), half - 0.0005]));
    const g = cbox(0.026, 0.0024, 0.0028, 0.0008);
    g.translate(0.035, 0, 0);
    g.rotateZ(a);
    g.translate(0, 0, half + 0.0008);
    sc.add(disk, 'gold', g);
  }
  sc.add(disk, 'gold', place(nloft(16, [{ z: -0.0015, r: 0.0205 }, { z: 0.0015, r: 0.0205 }]), [0, 0, half + 0.0004]));
  // 太极（白在右、黑在左），轴心一颗金钉
  const [w, b, wd, bd] = taiji(0.0175);
  sc.add(disk, 'jadeWhite', place(slab(w, 0.0024, 0.0006, 8), [0, 0, half + 0.0022]));
  sc.add(disk, 'ink', place(slab(b, 0.0024, 0.0006, 8), [0, 0, half + 0.0022]));
  sc.add(disk, 'ink', place(slab(bd, 0.0016, 0.0004, 6), [0, 0, half + 0.0036]));
  sc.add(disk, 'jadeWhite', place(slab(wd, 0.0016, 0.0004, 6), [0, 0, half + 0.0036]));
  // 八卦：乾在顶上，顺时针
  BAGUA_TRIGRAMS.forEach((lines, k) => addTrigram(sc, disk, `gua${k}`, Math.PI / 2 - (k * Math.PI) / 4, lines, half));
  // 盘面（前）：一圈金环
  sc.add(disk, 'gold', place(nloft(8, [{ z: -0.0015, r: 0.03 }, { z: 0.0015, r: 0.03 }], Math.PI / 8), [0, 0, -half - 0.0004]));

  // 换弹时左手跟着走的空节点（Viewmodel 把它当弹匣）
  pivot(root, 'reload_hand', [0, 0, 0]);
  pivot(root, 'muzzle', L.muzzle);
  sc.build(() => PLACEHOLDER);
  return root;
}

/** 模板网格上的占位材质（实例化时换掉） */
const PLACEHOLDER = new THREE.MeshBasicMaterial({ color: 0xff00ff });

// ───────────────────────────── 第一人称：摆位、动画 ─────────────────────────────

/**
 * 第一人称里的大小与摆位（叠在 WeaponDefs.viewOffset 上；含义同 StyledWeapons 的 ZHUQUE_VIEW）。
 * 八卦盘背朝着镜头：枪口偏向准星，往左翻一点把左侧的祥云和狻猊的侧脸露出来。
 * 网址 ?bgview=scale,x,y,z,yaw,pitch,roll、?bgaim=x,y,z,yaw,pitch,roll 可以临时覆盖（调参页 gun-tune.html?gun=revolver）
 */
export const BAGUA_VIEW = { scale: 1.08, shift: [-0.04, 0.075, 0.05] as [number, number, number], yaw: 0.05, pitch: -0.02, roll: -0.14 };
/**
 * 开镜（shift 叠在腰射上，转角过渡到这里的值）。武器定义里的开镜位置是把程序化左轮的照门抬到屏幕正中，照搬过来八卦盘正好糊在准星上
 * （量出来离准星 0.7% 屏高）：这里把枪管压到准星右下、八卦盘整个让到右下（开镜至少留 6%）
 */
export const BAGUA_AIM = { shift: [0.11, -0.108, -0.02] as [number, number, number], yaw: 0.03, pitch: 0.02, roll: -0.08 };
/**
 * 两只手（手臂节点的位置，枪模坐标、缩放前）。英雄的手臂是攥拳的静态网格，拳头只包住握把上面两三厘米、再往下就拐向右后方；
 * 照握把顶端摆，拳头正好藏在矮机匣底下、从上往下看只剩一根光握把。所以右手往下挪、往左挪一点，手指露在握把左侧面（同特斯拉连弧铳）。
 * 左手托在右拳下面
 */
export const BAGUA_HANDS = { right: [-0.01, -0.046, 0.012] as [number, number, number], left: [-0.032, -0.098, 0.05] as [number, number, number] } as const;
/**
 * 开火：盘转一卦（turn 秒到位、带一点过冲），击锤砸下（hammerDown 秒）再扳起（hammerUp 秒）；cocked = 击锤扳起时后仰的角度
 */
export const BAGUA_FIRE = { turn: 0.075, hammerDown: 0.03, hammerUp: 0.16, cocked: 0.5 } as const;
/**
 * 换弹分镜「换盘」（总长 WeaponDefs.reloadTime 1.6 秒，进度 0–1）：
 *   0–0.12     起势：枪往左翻（持握表的换弹姿态）；左手离开右拳伸到盘的左下方；旧盘上还亮着的卦暗下去
 *   0.10–0.20  甩出：摆臂带着盘绕左下的铰轴往左甩出去（swing，带过冲），盘空转
 *   0.20–0.28  摘下：左手托着旧盘往前一摘（pluck）
 *   0.28–0.40  甩掉：旧盘往左下甩出画面（toss），边飞边翻
 *   0.40–0.55  左手在画面下面取新盘
 *   0.55–0.68  新盘从下面送上来，挂上摆臂（from）
 *   0.68–0.73  按到位（backOut）
 *   0.73–0.78  一甩腕合上（摆臂回位，backOut）；0.78 加弹（WeaponHandling 的 loadAt）
 *   0.78–0.92  点卦：八卦从乾起顺时针一卦卦亮起（light 一卦），盘自己转一整圈落定（spin），狻猊眼一亮
 * 位移是枪模坐标（缩放前，米），角度是弧度
 */
export const BAGUA_RELOAD = {
  dim: [0.04, 0.12] as [number, number],
  out: [0.1, 0.2] as [number, number], swing: 1.65,
  pluck: [0.2, 0.28] as [number, number], pluckBy: [-0.02, -0.006, -0.03] as [number, number, number],
  toss: [-0.12, -0.36, 0.05] as [number, number, number], tumble: 1.4, roll: 2.2,
  from: [-0.08, -0.3, 0.06] as [number, number, number],
  seat: [0.68, 0.73] as [number, number], close: [0.73, 0.78] as [number, number],
  lightAt: 0.79, light: 0.016, spin: [0.79, 0.93] as [number, number],
  /** 左手托盘的点：相对盘心（模型坐标、缩放前） */
  grab: [-0.024, -0.014, 0.01] as [number, number, number],
} as const;
/** 空仓：八卦全暗，太极 / 狻猊眼压到 dim、慢慢呼吸（breathe、breatheHz），rate = 暗下去的快慢 */
export const BAGUA_EMPTY = { dim: 0.12, breathe: 0.45, breatheHz: 0.7, rate: 6 } as const;
/**
 * 拔枪分镜「点卦」（秒，从开始抬起算；切枪时长全武器通用，不动）：
 *   0–light[0]  睡着：八卦暗、击锤落着
 *   light       八卦从乾起一卦卦亮（只亮有弹的），盘跟着转半圈（spin）
 *   cockAt      扳起击锤（咔）
 * 收枪是反着来的：跟着下沉暗下去。中途开火，cut 秒内让出去
 */
export const BAGUA_DRAW = { length: 0.55, light: [0.06, 0.3] as [number, number], spin: 0.5, cockAt: 0.3, cut: 0.1 } as const;

{
  const v = urlNumbers('bgview', 4);
  if (v) Object.assign(BAGUA_VIEW, { scale: v[0], shift: [v[1], v[2], v[3]], yaw: v[4] ?? 0, pitch: v[5] ?? 0, roll: v[6] ?? 0 });
  const a = urlNumbers('bgaim', 4);
  if (a) Object.assign(BAGUA_AIM, { shift: [a[0], a[1], a[2]], yaw: a[3], pitch: a[4] ?? 0, roll: a[5] ?? 0 });
}

/**
 * 换弹进度 p 时：摆臂甩出的角度 swing、盘相对挂点的位移（模型坐标）/ 转角、显不显示、是不是新盘（p < 0 = 没在换弹）
 */
export function baguaReloadPose(p: number, out: { swing: number; pos: THREE.Vector3; rot: THREE.Vector3; visible: boolean; fresh: boolean }): void {
  const R = BAGUA_RELOAD;
  out.swing = 0; out.pos.set(0, 0, 0); out.rot.set(0, 0, 0); out.visible = true; out.fresh = p >= 0.4;
  if (p < 0) { out.fresh = false; return; }
  // 摆臂：甩出（带过冲）……合上（一甩腕，带过冲）
  if (p < R.close[0]) out.swing = R.swing * Math.min(1.08, backOut((p - R.out[0]) / (R.out[1] - R.out[0])) * (p >= R.out[0] ? 1 : 0));
  else out.swing = R.swing * (1 - Math.min(1, backOut((p - R.close[0]) / (R.close[1] - R.close[0]))));
  if (p < R.out[0]) out.swing = 0;
  if (p < 0.4) {
    const pk = ramp(R.pluck[0], R.pluck[1], p), t = rampIn(R.pluck[1], 0.4, p);
    out.pos.set(R.pluckBy[0] * pk + R.toss[0] * t, R.pluckBy[1] * pk + R.toss[1] * t, R.pluckBy[2] * pk + R.toss[2] * t);
    out.rot.set(R.tumble * t, 0.3 * pk, R.roll * t);
  } else if (p < 0.55) {
    const t = ramp(0.4, 0.55, p);
    out.pos.set(R.toss[0] + (R.from[0] - R.toss[0]) * t, R.toss[1] + (R.from[1] - R.toss[1]) * t, R.toss[2] + (R.from[2] - R.toss[2]) * t);
    out.visible = false;
  } else if (p < R.seat[0]) {
    const t = 1 - (1 - ramp(0.55, R.seat[0], p)) ** 2;
    out.pos.set(R.from[0] + (R.pluckBy[0] - R.from[0]) * t, R.from[1] + (R.pluckBy[1] - R.from[1]) * t, R.from[2] + (R.pluckBy[2] - R.from[2]) * t);
    out.rot.set(0.5 * (1 - t), 0.3, -0.8 * (1 - t));
  } else if (p < R.seat[1]) {
    const k = backOut((p - R.seat[0]) / (R.seat[1] - R.seat[0]));
    out.pos.set(R.pluckBy[0] * (1 - k), R.pluckBy[1] * (1 - k), R.pluckBy[2] * (1 - k));
    out.rot.set(0, 0.3 * (1 - Math.min(1, k)), 0);
  }
}

export function buildBagua(src: THREE.Group, _rarity: Rarity, _element: Element): GunModel {
  const root = new THREE.Group();
  root.name = 'gun:revolver';
  const model = src.clone(true);
  root.add(model);
  const view = BAGUA_VIEW;
  model.scale.setScalar(view.scale);
  root.position.fromArray(view.shift);
  root.rotation.order = 'YXZ';
  root.rotation.set(view.pitch, view.yaw, view.roll);
  const owned: THREE.Material[] = [];
  const mats = paintModel(model, PALETTE, owned, BAGUA_RIM);
  const gua = BAGUA_TRIGRAMS.map((_, i) => mats[`gua${i}`] as THREE.MeshToonMaterial);
  const guaBase = gua[0].emissiveIntensity, guaColor = gua[0].color.clone();
  const eye = mats.eye as THREE.MeshToonMaterial, eyeBase = eye.emissiveIntensity, eyeColor = eye.color.clone();
  const jadeWhite = mats.jadeWhite as THREE.MeshToonMaterial, whiteColor = jadeWhite.color.clone();
  const node = (n: string): THREE.Object3D => model.getObjectByName(n) ?? new THREE.Object3D();
  const m = blankStyled(root, node('muzzle'));
  const sc = view.scale;
  // 左手托在右拳下；换弹时跟着八卦盘走（手跟着的空节点当弹匣，抓握偏移为零）
  m.rightHand = new THREE.Vector3().fromArray(BAGUA_HANDS.right).multiplyScalar(sc);
  m.leftHand = new THREE.Vector3().fromArray(BAGUA_HANDS.left).multiplyScalar(sc);
  const hand = node('reload_hand');
  m.mag = hand;
  m.loadGrab = new THREE.Vector3();
  m.loadStay = true; // 合上摆臂就完了，左手不去拉机柄
  const crane = node('crane'), disk = node('disk'), hammer = node('hammer');
  const diskBase = disk.position.clone();
  const pose = { swing: 0, pos: new THREE.Vector3(), rot: new THREE.Vector3(), visible: true, fresh: false };
  const _v = new THREE.Vector3(), _w = new THREE.Vector3();
  const grab = new THREE.Vector3().fromArray(BAGUA_RELOAD.grab);
  const rest = new THREE.Vector3().fromArray(BAGUA_HANDS.left);
  const step = Math.PI / 4;

  let lastSince = 99, prevP = -1, dead = 0, shots = 0, angle = 0, from = 0, turnT = 9, hammerT = 9, prevAmmo = -1;
  const clock = new DrawClock(BAGUA_DRAW.length, BAGUA_DRAW.cut);
  const anim: StyledAnim = (s, dt, time, sfx) => {
    const R = BAGUA_RELOAD, D = BAGUA_DRAW, E = BAGUA_EMPTY, F = BAGUA_FIRE;
    const fired = s.sinceShot < lastSince;
    lastSince = s.sinceShot;
    clock.tick(s, time, fired);
    const { dT, drawK, sunk } = clock;
    const p = s.reloading && !s.shellMode ? s.reloadP : -1;
    const rp = Math.max(0, p), live = p >= 0;
    const ammo = clamp01(s.ammoFrac ?? 1);
    // 第一帧：按余弹把盘转到「下一发」那一卦
    if (prevAmmo < 0) { shots = Math.round((1 - ammo) * 8); angle = from = shots * step; }
    // 换上新盘（加弹那一下）：从乾重新数
    if (live && rp >= R.close[1] && prevP < R.close[1]) shots = 0;
    if (!live && ammo > prevAmmo + 1e-4 && prevAmmo >= 0 && prevP < 0) shots = Math.round((1 - ammo) * 8); // 别的途径加了弹（拾取、技能）
    prevAmmo = ammo;

    // ── 枪身：开镜补偿 + 合盘那一顿 + 开火时击锤 ──
    const t = clamp01(s.aimT), k = t * t * (3 - 2 * t);
    const aim = BAGUA_AIM;
    const snap = live ? pulse(R.close[0] + 0.02, R.close[1], R.close[1] + 0.08, rp) : 0;
    root.position.set(view.shift[0] + aim.shift[0] * k, view.shift[1] + aim.shift[1] * k, view.shift[2] + aim.shift[2] * k);
    root.rotation.set(view.pitch + (aim.pitch - view.pitch) * k + 0.05 * snap, view.yaw + (aim.yaw - view.yaw) * k, view.roll + (aim.roll - view.roll) * k - 0.12 * snap);

    // ── 开火：盘转一卦（带一点过冲），击锤砸下再扳起 ──
    if (fired) { from = angle; shots++; turnT = 0; hammerT = 0; }
    turnT += dt; hammerT += dt;
    const target = shots * step;
    if (turnT < F.turn) angle = from + (target - from) * backOut(turnT / F.turn);
    else angle = target;
    const cockedNow = hammerT < F.hammerDown ? 1 - hammerT / F.hammerDown : hammerT < F.hammerDown + F.hammerUp ? ramp(F.hammerDown, F.hammerDown + F.hammerUp, hammerT) : 1;
    // 拔枪：击锤落着，cockAt 扳起；收枪落下
    const drawCock = drawK > 0 ? ramp(D.cockAt - 0.05, D.cockAt, dT) * drawK + (1 - drawK) : 1;
    hammer.rotation.x = F.cocked * Math.min(cockedNow, drawCock) * (1 - sunk);

    // ── 换盘 ──
    baguaReloadPose(p, pose);
    crane.rotation.z = pose.swing;
    // 盘的位移是模型坐标里给的：换到摆臂的局部坐标（摆臂转了 swing）
    _v.copy(pose.pos).applyAxisAngle(_w.set(0, 0, 1), -pose.swing);
    disk.position.copy(diskBase).add(_v);
    // 换弹点卦：盘自己转一整圈落回乾；拔枪：转半圈
    const spinR = live ? ramp(R.spin[0], R.spin[1], rp) * Math.PI * 2 : 0;
    const spinD = drawK > 0 ? (1 - ramp(D.light[0], D.length, dT)) * Math.PI * D.spin * 2 * drawK : 0;
    disk.rotation.set(pose.rot.x, pose.rot.y, (live && rp < R.close[1] ? angle + pose.rot.z * 3 * (1 - rp) : angle) + spinR - spinD);
    if (live && rp >= R.close[1]) disk.rotation.z = spinR - Math.PI * 2; // 新盘：乾在顶上，转一圈落定
    disk.visible = pose.visible;

    // ── 左手跟着的点：平时在右拳下；换弹时托着盘（盘心 + grab），合上后顺着盘边一抹（点卦）──
    if (live) {
      crane.updateMatrix();
      _w.copy(disk.position).applyMatrix4(crane.matrix);
      if (rp < R.close[1]) hand.position.copy(_w).add(grab);
      else {
        const u = ramp(R.close[1], R.spin[1], rp);
        const a = -Math.PI * 0.75 + u * 0.9;
        hand.position.set(_w.x + Math.cos(a) * 0.052, _w.y + Math.sin(a) * 0.052 - 0.012, _w.z + 0.012);
        hand.position.lerp(rest, ramp(0.86, 0.96, rp));
      }
    }

    // ── 卦的亮灭 ──
    const dry = ammo <= 0 && !(live && rp >= R.close[1]);
    dead = dry ? dead + (1 - dead) * (1 - Math.exp(-dt * E.rate)) : 0;
    const asleep = Math.max(sunk, drawK * (1 - ramp(D.light[0], D.light[0] + 0.02, dT)));
    const litCount = Math.ceil(ammo * 8 - 1e-6);
    const shotFlash = Math.max(0, 1 - s.sinceShot / 0.1);
    gua.forEach((mat, i) => {
      // 第 i 卦离最底下（对着枪管）还差几卦：0 = 下一发（盘转 0 时坤在底下，每发逆时针转一卦、左下那一卦转到底）
      const ahead = (((i - 4 - shots) % 8) + 8) % 8;
      let on = ahead < litCount ? 1 : 0;
      if (live) {
        if (!pose.fresh) on *= 1 - ramp(R.dim[0], R.dim[1], rp);                       // 旧盘：起势时暗下去
        else on = rp >= R.lightAt + i * R.light ? 1 : 0.06;                            // 新盘：合上后从乾起一卦卦亮
      }
      if (drawK > 0 && !live) on *= ramp(D.light[0] + (i / 8) * (D.light[1] - D.light[0]), D.light[0] + ((i + 1) / 8) * (D.light[1] - D.light[0]), dT) * drawK + (1 - drawK);
      on *= 1 - 0.92 * sunk;
      // 刚点亮那一下冲亮
      const pop = live && pose.fresh ? 1.4 * pulse(R.lightAt + i * R.light, R.lightAt + i * R.light + 0.01, R.lightAt + i * R.light + 0.07, rp) : 0;
      // 正对枪管的那一卦开火时一闪
      const fire = ahead === 0 || ahead === 7 ? 0.8 * shotFlash : 0;
      mat.emissiveIntensity = guaBase * (0.01 + on + pop + fire);
      // 熄掉的卦压成暗青灰（只调暗自发光的话，底色本身是亮青，打空了看着还是亮的）
      mat.color.copy(GUA_OFF).lerp(guaColor, clamp01(on + pop));
    });

    // ── 太极、狻猊眼：空仓 / 睡着压暗慢慢呼吸，开火、点卦时一亮 ──
    const breathe = 1 + E.breathe * Math.sin(time * Math.PI * 2 * E.breatheHz);
    const ignite = live ? 1.2 * pulse(R.lightAt, R.lightAt + 0.04, R.spin[1], rp) : 0;
    let lit = 1 + (E.dim * breathe - 1) * dead;
    lit = lit * (1 - 0.85 * asleep) + ignite + 0.6 * shotFlash;
    eye.emissiveIntensity = eyeBase * Math.max(0.03, lit);
    eye.color.copy(eyeColor).multiplyScalar(0.3 + 0.7 * clamp01(lit));
    jadeWhite.color.copy(whiteColor).multiplyScalar(0.7 + 0.3 * clamp01(lit));

    // ── 声音节点 ──
    if (live) {
      if (rp >= R.out[0] + 0.02 && prevP < R.out[0] + 0.02) sfx?.('weapon_switch', 0.34, 1.15);  // 摆臂甩出
      if (rp >= 0.3 && prevP < 0.3) sfx?.('blade_throw', 0.18, 1.25);                          // 旧盘甩掉
      if (rp >= R.seat[1] && prevP < R.seat[1]) sfx?.('reload_end', 0.3, 1.25);               // 新盘按到位
      for (let i = 0; i < 8; i++) {
        const at = R.lightAt + i * R.light;
        if (rp >= at && prevP < at && i % 2 === 0) sfx?.('shock_zap', 0.07, 1.7 + i * 0.06);
      }
    }
    if (clock.crossed(D.cockAt)) sfx?.('reload_end', 0.16, 1.7);
    if (clock.crossed(D.light[0]) && ammo > 0) sfx?.('shock_zap', 0.1, 1.5);
    prevP = p;
  };
  // 换弹以外的时候手跟着的点就在左手的平时位置（Viewmodel 换弹时才读它）
  hand.position.copy(rest);
  registerStyled(root, { anim, mats: owned, cleanup: [] });
  return m;
}
