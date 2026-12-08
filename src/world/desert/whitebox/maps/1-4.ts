import { WB_ASSETS } from '../assets';
import type { V2, WbBlock, WhiteboxSpec } from '../types';

/**
 * 1-4 鸣沙山月牙泉 · 旱魃（首领场）· 白盒（版面见 docs/art/concepts/ch1-routes/1-4_route_concept.jpg）。
 * 露天沙洼：一圈刀刃脊大沙山围住约 140 × 130 m 的盆底，盆底一弯月牙泉（凸面朝北），
 * 南岸月牙怀里是月泉阁、长廊、门楼、庭院和白杨林，庭院背后是一道 17 m 的夯土崖；北岸两座新月丘、一段残祠、枯木；东、西两岸各一片土坯废墟，东脊上一座望楼。
 * 出生在西北垭口的观景台（+16 m），之字木栈道下到北岸进场。
 * 母题是「日晒与荫蔽」：开战时太阳在东北偏东（方位 50°、仰角 30°），影子朝西南偏西倒——遮荫物的位置和高度是玩法度量
 *   （旱魃的日晒机制按场景主光实时算影子，跟着太阳走）。
 *   2026-11-29 用户拍板从 322° 挪到 50°：322° 时出生台、泉心两个机位太阳正在背后，四面沙山全是正面受光，读不出「一面亮一面暗」；
 *   概念图出生台太阳挂在左上角、泉心逆光。现在出生 / 泉心是左侧来光，出口长廊太阳在背后、廊前庭院受光。
 *   2026-12-09（用户：「你自己迭代，需要达到能够上线发布的标准」）：开战前的太阳再往同一个方向转到 95°、压到 30°——50° 时太阳在出生机位左边 90° 外、没进画面，
 *   沙山正面全受光发平（同机位对概念图明度跨度 51 / 67）；95° 时太阳在左前方，出生、泉心都是半逆光。
 *   但场地的荫蔽是按 50° 摆的（射线实测泉心 48 m 内可走地面、仰角 30°：50° 时 30.6% 在影里，95° 时 17.7%，60°–110° 都在 18–23%），
 *   所以旱魃登场时把太阳从 95° 拉回 50°（HanbaDef.fightAzimuth，HanbaSunDriver.driveTo 带方位）：开战前看概念图的光，打的时候荫蔽照原设计。H1–H6 按 50° 复核过都在影里。
 * 风（吹向东南偏南）：北、西两面沙山的落沙面朝里（陡），东、南两面是迎风面朝里（坡脚陡、往上放缓）；新月丘的落沙面朝泉。
 * 能走的只有盆底：一圈沙山内坡都走不上去（2026-11-28 以前东、南两面的迎风坡从东北角、西南角绕得上去，可走面积 24745 → 16500 m²）。
 *
 * 体块照已有资产的实际尺寸摆（assets.ts；asset = 换正式件时用哪件，sink = 埋进地里几米，needs = 现有资产里没有的件）。
 * 月泉阁是新做的程序化木构件（src/world/desert/pieces/）：用户 2026-11-25「和概念图不一样的两处你也要补齐」——照概念图，
 *   环线从阁的底层敞厅（只有柱子，开间净宽 5.2–5.8 m）穿过，再沿东侧一条两面敞开的长廊（柱距 7 m）走到东头门楼出去。
 *   现成的月牙阁件（开间 1.8–2.8 m、台基 1.1 m）和回廊件（进深 3.4 m、后墙实心）都过不了主线，这里不再用。
 *   二层台 5.9 m（前半露天是俯射位、后半有顶）；长廊北侧一道 27° 木梯上二层台。
 * 地形做的件：观景台木平台 + 之字木栈道沿用旧场景的程序化木梯件；泉床贴 SM_Decal_DesertCrackedBed（龟裂泉床，泉干了才露）；
 *   芦苇是散布件（旧场景用程序灌丛占位，这里只涂了一圈岸色）。
 */
const WIND: V2 = [0.616, 0.788];      // 吹向东南偏南（2026-11-29 以前也是日光在地面上的走向：太阳方位 322°；太阳挪到 50° 后风向不变，沙山形状照旧）
const ACROSS: V2 = [0.788, -0.616];   // 垂直于风，指向东北偏东
const r1 = (v: number): number => Math.round(v * 10) / 10;

/** 月牙：北缘（外弧）和南缘（内弧）两段圆弧，凸面朝北；apexZ = 凸顶中线，width = 凸顶处宽，两尖在 (cx ± tipHalf, tipZ) */
function crescent(cx: number, apexZ: number, tipZ: number, tipHalf: number, width: number, n = 16): V2[] {
  const arc = (edgeZ: number): { c: number; r: number; a: number } => {
    const c = (tipHalf * tipHalf + tipZ * tipZ - edgeZ * edgeZ) / (2 * (tipZ - edgeZ));
    return { c, r: c - edgeZ, a: Math.atan2(tipHalf, c - tipZ) };
  };
  const outer = arc(apexZ - width / 2), inner = arc(apexZ + width / 2), pts: V2[] = [];
  for (let k = 0; k <= n; k++) {
    const t = -outer.a + 2 * outer.a * k / n;
    pts.push([r1(cx + outer.r * Math.sin(t)), r1(outer.c - outer.r * Math.cos(t))]);
  }
  for (let k = 1; k < n; k++) {
    const t = inner.a - 2 * inner.a * k / n;
    pts.push([r1(cx + inner.r * Math.sin(t)), r1(inner.c - inner.r * Math.cos(t))]);
  }
  return pts;
}

/** 从 at 顺风挪 d 米（负数 = 逆风） */
const lee = (at: V2, d: number): V2 => [r1(at[0] + WIND[0] * d), r1(at[1] + WIND[1] * d)];
/**
 * 新月丘 = 一座圆丘（迎风背，余弦剖面，最陡 h·π / 2r）在下风侧被一个圆咬掉一口：咬口的边就是弧形的落沙面（slip 米内从脊落到地），
 * 两角顺风收低。r = 圆丘半径，bite = 咬口圆的半径（圆心在丘心下风 r 米处）。
 */
function barchan(at: V2, r: number, h: number, bite: number, slip: number): WhiteboxSpec['terrain'] {
  return [
    { op: 'mound', at, r: [r, r], h, shape: 'dome', mat: 'dune' },
    { op: 'disc', at: lee(at, r), r: bite, h: 0, edge: slip, mode: 'min', mat: 'sand' },
  ];
}

const NEED_POPLAR = '白杨：通直灰白树干 + 柱状树冠（树冠要有碰撞、能挡日晒射线），高 12.5–14.5 m（林子西南头三棵矮的 8–9 m）；旧场景是程序占位（树干 + 五团叶团），原计划件名 SM_Tripo_DesertPoplar';
const DEADWOOD = 'SM_Tripo_DesertDeadPoplar';
const NEED_HALL = '月泉阁：两层木构楼阁（底层只有柱子的大开间敞厅，环线从柱间穿过；二层台 5.9 m）+ 东侧两面敞开的长廊 + 东头门楼 + 上二层的木梯（程序化木构件）';

/**
 * 月泉阁（新做的程序化木构件，坐标和 pieces/ 里的件一一对应）：
 *   敞厅 x 151–169、z 150.5–164.2，柱 r 0.3 在 x {151.5, 157.3, 162.7, 168.5} × z {151, 156.7, 163.7}，二层台面 5.9（底 5.5），上层歇山顶 9–13.2 m；
 *   长廊 x 169–196，两排柱 z 156.7 / 163.7（r 0.25，柱距 4.5 m），两坡顶 3.6–6 m；东门楼 x 196–203，四墩 + 南北两面墙，门洞净宽 7.6 m。
 * 环线沿 z ≈ 160.2 穿过敞厅中跨（两排柱之间净宽 6.4 m）和长廊（6.5 m）、门楼（7.6 m）。
 */
const HALL_XS = [151.5, 157.3, 162.7, 168.5], HALL_ZS = [151, 156.7, 163.7];
const GALLERY_XS = [173.5, 178, 182.5, 187, 191.5];
const hallPart = (b: Omit<WbBlock, 'name' | 'needs'>): WbBlock => ({ ...b, name: '月泉阁', needs: NEED_HALL });
/**
 * 白杨：细高的干（挡路）+ 悬空的柱状树冠（只投影，不挡路）。
 * 2026-11-28 白模回补：构图概念图 spawn 里白杨林的树梢比白模高 1–2 m（sB 里阁西第一排和白模差不多），每棵加高 1.5 m。
 */
const poplar = (x: number, z: number, tall = 12): WbBlock[] => [
  { kind: 'cyl', at: [x, z], size: [0.45, 0.45], top: tall + 0.5, mat: 'plant', needs: NEED_POPLAR },
  { kind: 'cyl', at: [x, z], size: [1.7, 1.7], top: tall + 1.5, clear: 3.2, canopy: true, mat: 'plant', needs: NEED_POPLAR },
];
/**
 * 东脊上的望楼 + 之字栈梯（2026-11-28 白模回补）：构图概念图 spawn 左上、sB 左边的沙脊上都有一座插着两面幡的木望楼，一道栈梯之字形下到坡脚；
 * 两个机位反投影交会在东脊 (279, 92) 一带（推出去的新脊线上，地面 30.7 m）。都在软边界外 / 走不上去的迎风坡上，不进玩法：
 * 望楼立柱实心（在软边界外），平台和栈梯只画不挡路（canopy），栈梯每跑三块踏板贴着坡面（离坡面 0.15–0.55 m，坡面实测高度写死在这儿）。
 */
const NEED_WATCH = '望楼：沙脊上的木构望楼——四根立柱 + 斜撑、7 m 高的木平台（8 × 7 m）带栏杆，台角两根幡杆；装饰件，在软边界外';
const NEED_WATCH_STAIR = '望楼栈梯：从望楼沿沙山迎风坡之字形下到坡脚的木栈梯，四跑、宽 2.2 m、每跑水平 12–14 m（踏步 + 扶手，立在短木桩上）；装饰件，最下一跑塌断悬空（离坡面 2 m），玩家上不去';
const WATCH_AT: V2 = [279, 92], WATCH_G = 30.7;
const WATCH_STAIR: [number, number, number, number, number, number][] = [
  // x, z, 长, rot, 底, 顶
  [271.58, 94.5, 4.62, -152.4, 30.09, 30.49], [267.75, 96.5, 4.62, -152.4, 29.06, 29.46], [263.92, 98.5, 4.62, -152.4, 27.61, 28.01],
  [260.08, 98.42, 4.7, 150.5, 25.98, 26.38], [256.25, 96.25, 4.7, 150.5, 24.3, 24.7], [252.42, 94.08, 4.7, 150.5, 22.46, 22.86],
  [248.75, 94.08, 4.42, -148.2, 20.24, 20.64], [245.25, 96.25, 4.42, -148.2, 17.46, 17.86], [241.75, 98.42, 4.42, -148.2, 14.4, 14.8],
  [238.25, 100.42, 4.25, -152.4, 10.95, 11.35], [234.75, 102.25, 4.25, -152.4, 7.22, 7.62], [231.25, 104.08, 4.25, -152.4, 3.2, 3.6],
];
const watchtower = (): WbBlock[] => [
  ...[-1, 1].flatMap(i => [-1, 1].map((k): WbBlock => ({ name: '望楼', needs: NEED_WATCH, kind: 'cyl', at: [WATCH_AT[0] + i * 3.5, WATCH_AT[1] + k * 3], size: [0.3, 0.3], top: WATCH_G + 7, mat: 'timber' }))),
  { name: '望楼', needs: NEED_WATCH, kind: 'box', at: WATCH_AT, size: [8, 7], top: WATCH_G + 8.2, clear: WATCH_G + 7, canopy: true, mat: 'timber', landmark: '望楼' },
  ...WATCH_STAIR.map(([x, z, l, rot, y0, y1]): WbBlock => ({ name: '望楼栈梯', needs: NEED_WATCH_STAIR, kind: 'box', at: [x, z], size: [l, 2.2], top: y1, clear: y0, rot, canopy: true, mat: 'timber' })),
];
/**
 * 之字栈道头一跑南沿的栏杆（构图概念图 spawn 左下角贴脸的木柱 + 麻绳）：柱距 2.5 m 的木柱（实心）+ 柱间悬空的扶手。
 * 栈道面：x ≤ 105.5 是 16 m 平台，往东每米降 0.444 m（STAIR 头一跑）。
 */
const NEED_RAIL = '栈道栏杆：之字木栈道两侧的木柱（0.3 m 方柱、柱距 2.5 m）+ 两道麻绳 / 木扶手，高 1.1 m（「之字木栈道」程序化件的一部分）';
const railing = (): WbBlock[] => {
  const deck = (x: number): number => (x <= 105.5 ? 16 : 16 - (x - 105.5) * 5.33 / 12), xs = [97.5, 100, 102.5, 105, 107.5, 110];
  // 97.5 一根（2026-11-28）：出生第一眼左下角贴脸的方木柱 + 麻绳落在 x 97.6–100 那一段。
  // 去掉 95 那根（2026-11-29 自查）：它在出生点右后方 1.3 m（画面外），95 → 97.5 那段扶手从画面右下角斜穿到画面中间，挡住月牙泉；概念图栏杆只在左下角
  return [
    ...xs.map((x): WbBlock => ({ name: '栈道栏杆', needs: NEED_RAIL, kind: 'cyl', at: [x, 82.75], size: [0.16, 0.16], top: r2(deck(x) + 1.2), mat: 'timber' })),
    ...xs.slice(1).map((x, i): WbBlock => {
      const m = (x + xs[i]) / 2, y = deck(m);
      return { name: '栈道栏杆', needs: NEED_RAIL, kind: 'box', at: [m, 82.75], size: [2.5, 0.1], top: r2(y + 1.05), clear: r2(y + 0.95), canopy: true, mat: 'timber' };
    }),
  ];
};
/** 掩体矮墙埋到只露 1.1 m（半身） */
const lowWall = (x: number, z: number, alongZ = false): WbBlock =>
  ({ kind: 'box', at: [x, z], size: alongZ ? [0.99, 4.91] : [4.91, 0.99], h: 1.1, mat: 'earth', asset: 'SM_Tripo_DesertCoverWall', sink: 1.5 });
const brazier = (x: number, z: number): WbBlock => ({ kind: 'cyl', at: [x, z], size: [0.65, 0.65], h: 2.4, mat: 'stone', asset: 'SM_Tripo_DesertBrazier' });
const tamarisk = (x: number, z: number, h = 2.5): WbBlock => ({ kind: 'cyl', at: [x, z], size: [0.95, 0.95], h, mat: 'plant', asset: 'SM_Env_DesertTamarisk' });
/** 胡杨枯木（Tripo 件按高度等比缩放；圆柱只挡树干） */
const deadwood = (x: number, z: number, h: number, rot: number): WbBlock => ({ kind: 'cyl', at: [x, z], size: [0.5, 0.5], h, rot, mat: 'plant', asset: DEADWOOD });

// ───────────── 2026-11-28 白模回补：照构图概念图（spawn / sB / exit 三个机位）补的件 ─────────────
const r2 = (v: number): number => Math.round(v * 100) / 100;
/** 体块自己的 (dx, dz) 转到世界坐标（rot 俯视逆时针，和 WbBlock.rot 一致） */
const off = (at: V2, rot: number, dx: number, dz: number): V2 => {
  const a = rot * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return [r2(at[0] + dx * c + dz * s), r2(at[1] - dx * s + dz * c)];
};
/** 浅黄夯土新件（概念图里的废墟都是浅黄土坯，不再用深红褐的旧件）：夯土墙直段 ×1.21 回到 3.5 m 高、断口、土坯残墩、彩绘矮墙（尺寸都取 assets.ts） */
const ADOBE_WALL = 'SM_Tripo_DesertAdobeWall', ADOBE_END = 'SM_Tripo_DesertAdobeWallEnd', RUIN_BLOCK = 'SM_Tripo_DesertAdobeRuinBlock', LOW_WALL = 'SM_Tripo_DesertAdobeLowWall';
const [AW_W, AW_H, AW_D] = WB_ASSETS[ADOBE_WALL].size, [AE_W, AE_H, AE_D] = WB_ASSETS[ADOBE_END].size, [LW_W, , LW_D] = WB_ASSETS[LOW_WALL].size;
const [RB_W, RB_H, RB_D] = WB_ASSETS[RUIN_BLOCK].size;
const adobeWall = (at: V2, rot: number, s = 1.21): WbBlock => ({ kind: 'box', at, size: [r2(AW_W * s), r2(AW_D * s)], h: r2(AW_H * s), rot, mat: 'earth', asset: ADOBE_WALL });
/** 夯土墙断口：一头整墙（3.5 m，全身）、另一头台阶状塌下去；rot 0 = 整墙一头在西 */
const adobeEnd = (at: V2, rot: number, s = 1): WbBlock => ({ kind: 'box', at, size: [r2(AE_W * s), r2(AE_D * s)], h: r2(AE_H * s), rot, mat: 'earth', asset: ADOBE_END });
/** 土坯残墩（2.81 × 2.5 × 1.94）按高度 h 等比缩放：全身掩体（h ≥ 2.2）；摆在平地上（坡上会被压进坡里、拉高变形） */
const ruinBlock = (at: V2, rot: number, h = RB_H): WbBlock => ({ kind: 'box', at, size: [r2(RB_W * h / RB_H), r2(RB_D * h / RB_H)], h, rot, mat: 'earth', asset: RUIN_BLOCK });
/** 彩绘土坯矮墙：半身掩体，露 1.1 m */
const adobeLow = (at: V2, rot: number): WbBlock => ({ kind: 'box', at, size: [LW_W, LW_D], h: 1.1, rot, mat: 'earth', asset: LOW_WALL, sink: 0.05 });
/**
 * 驿站残门 PosthouseGate（8.96 × 4.87 × 3.58，两墩一高一矮 + 斜搭断梁）× s：两座门墩实心，断梁悬空。
 * 构图概念图 sB：东岸残墙废墟旁一座土坯门洞（从进场处看正面朝它）。
 */
const POST_GATE = 'SM_Tripo_DesertPosthouseGate';
const postGate = (at: V2, rot: number, s = 1): WbBlock[] => {
  const [w, h, d] = WB_ASSETS[POST_GATE].size, W = w * s, D = d * s, pier = 2.2 * s;
  const name = '东岸残门', part = (b: Pick<WbBlock, 'at' | 'size' | 'top' | 'h' | 'clear' | 'canopy' | 'mat'>): WbBlock => ({ name, asset: POST_GATE, kind: 'box', rot, ...b });
  return [
    part({ at: off(at, rot, -(W - pier) / 2, 0), size: [r2(pier), r2(D)], h: r2(h * s), mat: 'earth' }),
    part({ at: off(at, rot, (W - pier) / 2, 0), size: [r2(pier), r2(D)], h: r2(h * s * 0.72), mat: 'earth' }),
    part({ at, size: [r2(W), r2(D * 0.6)], top: r2(h * s * 0.88), clear: r2(h * s * 0.72), canopy: true, mat: 'timber' }),
  ];
};

const SPRING: V2 = [160, 132];        // 月牙凸顶的中线 = 泉心（首领）
const BARCHAN_W: V2 = [141, 97.5];    // 西新月丘丘心（脊高约 7 m）
const BARCHAN_E: V2 = [187, 99];      // 东新月丘丘心（脊高约 5.6 m）
const ENTRY: V2 = [122, 112];         // 进场点 ①
/** 之字木栈道的中线和各顶点高度：观景台（16 m）→ 三跑 → 北岸 */
const STAIR: V2[] = [[95, 80], [105.5, 80], [117.5, 80], [120, 80], [120, 87.5], [117.5, 87.5], [105.5, 87.5], [103, 87.5], [103, 95], [105.5, 95], [117.5, 95], [120, 95]];
const STAIR_H = [16, 16, 10.67, 10.67, 10.67, 10.67, 5.33, 5.33, 5.33, 5.33, 0, 0];
/** 绕泉风筝环线（顺时针，从 ① 出发回到 ①）：北岸 → 东岸 → 回廊檐下 → 阁背檐下 → 白杨夹道 → 西岸 */
const LOOP: V2[] = [[138, 119], [160, 119.5], [182, 119], [199.5, 123], [209.5, 134.5], [210.5, 148], [207, 155], [204.5, 160.2],
  [196, 160.2], [184, 160.2], [170, 160.2], [160, 160.2], [150, 160.5], [138, 161], [126, 158.5], [116.5, 151.5], [112.5, 140], [113.5, 126]];

export const WB_1_4: WhiteboxSpec = {
  id: '1-4',
  name: '鸣沙山月牙泉 · 旱魃',
  motif: '首领场 · 开阔 + 日晒与荫蔽',
  mood: '烈日下的露天沙洼：四面刀刃脊的沙山一面亮一面暗，月牙泉是全画面唯一的冷色，影子就是掩体。',
  size: [320, 300],
  sun: { azimuth: 95, elevation: 30 },
  wind: WIND,
  terrain: [
    // 碗底是浅色沙土（概念图「出生第一眼」：泉边一圈土路，碗底不是深色砾石——改成砾石时从观景台看下去像一块柏油）
    { op: 'base', h: 0, mat: 'sand' },
    { op: 'noise', amp: 0.4, scale: 45, seed: 14, keep: [{ at: [172, 172], r: 34 }, { at: ENTRY, r: 12 }] },
    // 环形沙山 · 北、西两面：落沙面朝里（slip 24 m → 47–56°，走不上去）；西北垭口（17 m）留给观景台
    { op: 'ridge', pts: [[104, 206], [84, 180], [72, 152], [72, 122], [80, 96], [90, 74], [112, 55], [140, 46], [172, 48], [200, 57], [224, 74], [240, 100]],
      // 脊高一峰一鞍交替（构成复核 2026-11-26：原来 27–35 m 一路平顺，从里面看是一只光滑的碗）；鞍部不低于 26 m，落沙面照样 > 45°
      h: [22, 35, 27, 37, 27, 17, 31, 41, 28, 38, 26, 22], stoss: 44, slip: 24, side: 1, taper: 22, mat: 'dune' },
    // 环形沙山 · 东、南两面：迎风面朝里（坡脚 44–50°，往上才放缓）；落沙面朝外
    // 2026-11-28 白模回补：构图概念图 spawn 的沙洼比白模开阔——东面坡脚远 15–20 m、坡更长更缓（东脊上望楼的两机位交会也落在旧脊线外 20 m）。
    // 脊线整圈往外推 14 m、迎风面放宽到 54 m：坡脚往外让 10 m（碗底东、南两面宽出一圈），坡长了、坡脚从 50–58° 缓到 44–50°（仍 > 42°，走不上去）；
    // 东图边只剩 30 m，落沙面收到 26 m（在软边界外，看不见）。南段鞍部 24 → 26 m：迎风面放宽后坡脚要守住 > 42°
    { op: 'ridge', pts: [[206, 34], [249, 39.5], [276.5, 77.5], [289.5, 117.5], [289.5, 153.5], [281, 195.5], [255, 232.5], [210, 255.5], [160, 262], [112, 255.5], [69, 235], [43.5, 198], [34.5, 161]],
      // 东段一峰一鞍；南段（出生台正对的方向）压成一道 26–28 m 的长鞍：出生台眼高 17.6 m，鞍顶只高出视线 2–3°，
      // 外面一层层更高的沙海（远景排）从鞍上露出来——像概念图那样泉在碗底、碗外是沙海（构成复核 2026-11-26）。
      h: [20, 32, 30, 33, 31, 34, 30, 27, 26, 28, 33, 32, 22], stoss: 54, slip: 26, side: -1, taper: 22, mat: 'dune' },
    // 北岸两座新月丘：迎风背（西北偏北）最陡 30°，走得上去；落沙面（朝泉）60° 以上
    ...barchan(BARCHAN_W, 21, 7.2, 19, 3.6),
    ...barchan(BARCHAN_E, 17.5, 5.6, 15.8, 2.9),
    // 观景台 + 之字木栈道（三跑，每跑 12 m 降 5.33 m = 24°，拐角各留 2.5 m 平台）—— 程序化木梯件；栈道下面先垫一道跟着它折的沙埂（跑与跑之间是陡坎，不留能横穿的缓坡）
    { op: 'ramp', pts: STAIR, hs: STAIR_H, half: 3.2, edge: 3, mode: 'max', mat: 'dune' },
    { op: 'disc', at: [93, 77], r: 8.5, h: 16, edge: 0, mode: 'set', mat: 'timber' },
    { op: 'ramp', pts: STAIR, hs: STAIR_H, half: 2.5, mat: 'timber', piece: '之字木栈道' },
    // 月牙泉：芦苇岸 → 泉床挖到 −1.4 m（岸坡 5 m，蹚得下去）。水线约在挖槽外 2 m：尖到尖约 67 m、最宽约 13 m
    { op: 'paint', mat: 'plant', closed: true, pts: crescent(SPRING[0], SPRING[1], 149.6, 36.4, 17.6) },
    { op: 'poly', pts: crescent(SPRING[0], SPRING[1], 146.6, 31.6, 8.8), h: -1.4, edge: 5, mode: 'min', mat: 'mud' },
    // 月泉阁 · 长廊 · 门楼 · 庭院：一整片平铺地（敞厅地面和铺地齐平，环线直接穿过去）
    { op: 'poly', pts: [[150, 149.5], [204, 149.5], [204, 191], [150, 191]], h: 0, edge: 2, mode: 'set', mat: 'stone' },
    // 庭院南面的夯土崖（2026-11-28 白模回补，构图概念图 exit：长廊檐下往西南看，左边四分之一是一道带层理的高夯土墙 / 崖，
    // 墙脚贴着庭院南沿的矮墙、顶上沙山接着往上——同机位反投影：面在 z ≈ 196、顶 16.5–18 m、自 x 186 往西一直到 x 134 还在）。
    // 沙山坡脚被切成 17 m 的直壁（北面朝庭院，迎光），壁顶是一级沙台再接沙山；两头顺着沙山收低埋进去（西头收在白杨林背后，出生台上看不见断头）。走不上去
    // 2026-11-28 游戏内复核：17 m 时从泉心 / 出生台看，白杨和阁背后露出一整道墙（那两张概念图里是沙山）——压到 12 m，比白杨矮，出口看仍是一道高墙
    { op: 'ramp', pts: [[218, 213.5], [207, 212], [152, 212], [139, 212]], hs: [8, 12, 12, 5], half: 16.5, edge: 1.5, mode: 'max' },
    { op: 'paint', mat: 'earth', closed: true, pts: [[139, 193.6], [218, 193.6], [218, 195.8], [139, 195.8]] },
    // 上二层台的木梯：长廊北侧，自东向西 11.5 m 上 5.9 m（27°，宽 3 m），西头 1.5 m 平台接上二层台东北角（月泉阁件的一部分）
    { op: 'ramp', pts: [[182, 154], [170.5, 154], [169, 154]], hs: [0, 5.9, 5.9], half: 1.5, mat: 'timber', piece: '月泉阁' },
    // 环线的硬沙路、栈道落地到 ① 的木板路（阁、长廊、门楼底下是铺地）
    { op: 'paint', mat: 'road', half: 3, pts: [ENTRY, ...LOOP.slice(0, 8)] },
    { op: 'paint', mat: 'road', half: 3, pts: [...LOOP.slice(12), ENTRY] },
    { op: 'paint', mat: 'timber', half: 2, pts: [[120, 95], ENTRY] },
  ],
  blocks: [
    // 观景台（补给营）：货摊、货堆、碑、台沿一对火盆（梯口北侧一个、南沿一个，都让开出生点看泉和阁的视线）
    { kind: 'box', at: [88.5, 74.5], size: [3.7, 2.2], h: 3.6, rot: 30, mat: 'roof', asset: 'SM_Tripo_DesertMarketStall', landmark: '观景台' },
    { kind: 'box', at: [92.5, 71], size: [1.68, 1.28], h: 1.6, rot: 15, mat: 'timber', asset: 'SM_Tripo_DesertGoodsPile' },
    { kind: 'box', at: [88, 81.5], size: [1.68, 2.14], h: 3.8, rot: -40, mat: 'stone', asset: 'SM_Prop_DesertStele' },
    brazier(100.3, 76.3), brazier(94, 85.3),

    // 月泉阁（新做的一件，几个部分同名）：敞厅 12 根柱、二层台板（悬空）、上层歇山顶（悬空，地标）。
    // 二层台东北角那块实心块是白盒的替身：白盒只有一层行走面，用它代替「木梯上来能站在二层台上」（正式件里是楼板，底下照样能走）
    ...HALL_XS.flatMap(x => HALL_ZS.map((z): WbBlock => hallPart({ kind: 'cyl', at: [x, z], size: [0.3, 0.3], top: 5.5, mat: 'timber' }))),
    hallPart({ kind: 'box', at: [160, 157.35], size: [18, 13.7], top: 5.9, clear: 5.5, canopy: true, mat: 'timber' }),
    hallPart({ kind: 'box', at: [160, 157.35], size: [22, 17.7], top: 13.2, clear: 9, canopy: true, mat: 'roof', landmark: '月泉阁' }),
    hallPart({ kind: 'box', at: [166, 153.25], size: [6, 5.5], top: 5.9, mat: 'timber' }),
    // 长廊：两排柱 + 两坡顶（悬空，廊下是深影）；东门楼：四墩 + 南北两面墙（实心）+ 歇山顶（悬空）
    ...GALLERY_XS.flatMap(x => [156.7, 163.7].map((z): WbBlock => hallPart({ kind: 'cyl', at: [x, z], size: [0.25, 0.25], top: 3.6, mat: 'timber' }))),
    hallPart({ kind: 'box', at: [182.5, 160.2], size: [27, 8.6], top: 6, clear: 3.6, canopy: true, mat: 'roof' }),
    ...([[196.6, 156.1], [202.4, 156.1], [196.6, 164.3], [202.4, 164.3]] as V2[]).map(p => hallPart({ kind: 'box', at: p, size: [1.2, 1.2], top: 5.2, mat: 'earth' })),
    hallPart({ kind: 'box', at: [199.5, 156.1], size: [4.6, 0.6], top: 5.2, mat: 'earth' }),
    hallPart({ kind: 'box', at: [199.5, 164.3], size: [4.6, 0.6], top: 5.2, mat: 'earth' }),
    hallPart({ kind: 'box', at: [199.5, 160.2], size: [9, 11.4], top: 9, clear: 5.2, canopy: true, mat: 'roof' }),
    // 阁前临水的一对火盆
    brazier(156, 148), brazier(164, 148),

    // 庭院：出口祭坛（胜利后升起）、龟趺碑一对、香炉一对、南沿两段半身矮墙
    { kind: 'box', at: [160, 186.6], size: [7.7, 2.6], h: 8.8, mat: 'stone', asset: 'SM_Tripo_DesertPortalShrine', landmark: '出口祭坛' },
    { kind: 'box', at: [152.5, 177], size: [1.68, 2.14], h: 3.8, mat: 'stone', asset: 'SM_Prop_DesertStele' },
    { kind: 'box', at: [167.5, 177], size: [1.68, 2.14], h: 3.8, mat: 'stone', asset: 'SM_Prop_DesertStele' },
    { kind: 'box', at: [156, 172], size: [1.33, 1.16], h: 2.6, mat: 'stone', asset: 'SM_Prop_DesertIncenseBurner' },
    { kind: 'box', at: [164, 172], size: [1.33, 1.16], h: 2.6, mat: 'stone', asset: 'SM_Prop_DesertIncenseBurner' },
    lowWall(171.5, 189.6), lowWall(176.4, 189.6), lowWall(183.5, 189.6), lowWall(188.4, 189.6),

    // 白杨林（要新做的件）：阁西的夹道（两排之间净宽约 11 m，环线出了敞厅走中间）+ 西南一片 + 门楼南边三棵
    ...poplar(147.5, 155), ...poplar(142.5, 154.5, 11), ...poplar(137.5, 155), ...poplar(132.5, 154, 13), ...poplar(128, 152.5, 11),
    ...poplar(149.5, 167), ...poplar(144.5, 167.5, 13), ...poplar(139.5, 167), ...poplar(134, 166.5, 13), ...poplar(128.5, 165.5, 11),
    ...poplar(149.5, 172.5), ...poplar(144, 173.5, 13), ...poplar(138.5, 173), ...poplar(133, 172, 11),
    ...poplar(147, 178.5, 13), ...poplar(141.5, 179), ...poplar(135.5, 178, 11), ...poplar(130, 176.5),
    ...poplar(144, 184.5), ...poplar(138, 185, 13), ...poplar(132, 183, 11),
    ...poplar(202, 170.5, 13), ...poplar(205.5, 177), ...poplar(201, 183.5, 11),
    // 白杨林西南头坡脚三棵矮些的（构图概念图 spawn：林子右边接着一小簇圆冠小树）
    ...poplar(133, 200.5, 7), ...poplar(128.5, 202.5, 7.5), ...poplar(124.5, 201, 6.5),

    // 北岸残祠：西北角的残屋和院墙还立着（3.2–4.3 m，浅影），东半只剩半身矮墙；山门一座
    { kind: 'box', at: [158.4, 80.6], size: [4.82, 1.63], h: 4.31, mat: 'earth', asset: 'SM_Env_DesertRuin' },
    { kind: 'box', at: [163.3, 80.6], size: [4.87, 0.99], h: 3.2, mat: 'earth', asset: 'SM_Tripo_DesertPosthouseWall' },
    { kind: 'box', at: [156.3, 84], size: [0.99, 4.87], h: 3.2, mat: 'earth', asset: 'SM_Tripo_DesertPosthouseWall' },
    lowWall(168.2, 80.6), lowWall(170.2, 84.2, true),
    { name: '残祠山门', kind: 'box', at: [160.2, 89], size: [0.9, 0.87], h: 4.2, mat: 'timber', asset: 'SM_Env_DesertGate' },
    { name: '残祠山门', kind: 'box', at: [166, 89], size: [0.9, 0.87], h: 4.2, mat: 'timber', asset: 'SM_Env_DesertGate' },
    { name: '残祠山门', kind: 'box', at: [163.1, 89], size: [6.76, 0.87], top: 4.2, clear: 3.3, canopy: true, mat: 'timber', asset: 'SM_Env_DesertGate' },
    // 北岸枯木（和 1-1 干河床边的胡杨枯木是同一件）、东北坡脚半埋的驼队残车
    // 胡杨枯木换成 Tripo 件（2026-11-27）：圆柱只挡树干，件按高度等比缩放、各转一个方向
    deadwood(150, 79.5, 5, 20), deadwood(175, 80.5, 5.5, 140),
    // 东北岸两棵：构图概念图 spawn / sB 里是两棵大枯树（比白模高一倍），加高到 7–8 m
    deadwood(206.5, 111, 8, -70), deadwood(202, 99.5, 7, 75),
    { kind: 'box', at: [209, 104], size: [3.79, 4.03], h: 1.2, rot: 35, mat: 'timber', asset: 'SM_Tripo_DesertCaravanWreck', sink: 0.6 },

    // ── 东岸土坯废墟（2026-11-28 白模回补）：构图概念图 sB 进场处往东北看，两棵枯树之间一段残墙、旁边一座土坯门洞；spawn 里同一处是一片土坯残墙 + 后面两棵枯树。
    //    原来的东岸砂岩堆（环线外侧的掩体：一块全身 + 三块半身）照概念图换成浅黄土坯：全身 → 残墩 / 断墙，半身 → 彩绘矮墙；都在环线外 8 m 以上
    adobeWall([213.4, 104.3], -54), adobeEnd([217.6, 110.2], -54),
    ...postGate([222.5, 120.5], 60, 1.05),
    ruinBlock([219.5, 139], -20), adobeLow([218, 146], 30), adobeLow([221, 151.5], 10),
    adobeEnd([224.5, 143.5], 75, 0.9),
    deadwood(227, 140.5, 7.5, 40), deadwood(230.5, 147, 6.5, -110),

    // ── 西岸土坯残墩（原来的西岸砂岩堆）：构图概念图 spawn 右侧岸边一组土坯残墩 + 矮墙；exit 长廊尽头同一处是两座红褐墩子夹一盆火、两根幡杆
    // 高的那块（3 m）从西脊落沙坡脚上挪到平地边上
    ruinBlock([101.5, 150], 20), adobeLow([104, 156.5], -10), ruinBlock([104.6, 161], -15, 3), adobeLow([103.5, 145], 35),
    brazier(101.2, 155.8),
    // 西南坡脚一块残墩（spawn 右侧远处）
    ruinBlock([116, 189.5], 30),
    // 红柳：泉两角和东南岸（高灌木，软掩体）
    tamarisk(122.5, 151), tamarisk(121, 143.5, 2.8), tamarisk(197.5, 151), tamarisk(199, 143.5, 2.8), tamarisk(172, 148.5, 2.8),
    // 阁前临水：构图概念图 spawn / sB 里阁西南角临水立着一通石碑（原来这儿是一丛红柳），阁西白杨前一只香炉
    { kind: 'box', at: [147.3, 147.6], size: [1.68, 2.14], h: 3.8, rot: 10, mat: 'stone', asset: 'SM_Prop_DesertStele' },
    { kind: 'box', at: [152.6, 147.9], size: [1.34, 1.71], h: 3.04, rot: -5, mat: 'stone', asset: 'SM_Prop_DesertStele' },
    { kind: 'box', at: [143.5, 150.2], size: [1.33, 1.16], h: 2.6, rot: -15, mat: 'stone', asset: 'SM_Prop_DesertIncenseBurner' },
    // 泉两角两丛红柳之间各一通石碑（构图概念图 spawn：泉东、西两尖上都立着灰白石碑）
    { kind: 'box', at: [121.3, 147.4], size: [1.68, 2.14], h: 3.8, rot: -25, mat: 'stone', asset: 'SM_Prop_DesertStele' },
    { kind: 'box', at: [198.6, 147.4], size: [1.68, 2.14], h: 3.8, rot: 20, mat: 'stone', asset: 'SM_Prop_DesertStele' },

    // ── 庭院南面夯土崖的墙面（2026-11-28 游戏内复核）：地形切出来的直壁只能铺土路贴图，游戏里读成一片平的浅色墙；概念图 exit 左边
    //    是一层层水平夯层的高夯土墙 → 墙面前立三段放大 4.3 倍的夯土墙直段（19.4 × 12.5 m，夯层 + 芦苇层），正面朝北贴着崖面（这件墙脚的积沙往前伸 2.9 m，墙面在包围盒前沿后面：墙面落在 z 193.8，崖面的过渡坡伸到 z 194，再往里会被地形盖住；中心再往里编译器按占地内最低的地面取件底，会把件压扁），背后埋进崖体
    ...[149.7, 169.1, 188.5].map((x): WbBlock => ({ kind: 'box', at: [x, 195.65], size: [r2(AW_W * 4.3), r2(AW_D * 4.3)], top: 12, rot: 180, mat: 'earth', asset: ADOBE_WALL })),
    // ── 庭院南面夯土崖脚的塌土（构图概念图 exit 左边：崖脚一堆台阶状塌下来的土坯砖、两小堆碎砖，在矮墙背后）
    adobeEnd([186.4, 190.2], 180), adobeLow([175.5, 190.4], 0), adobeLow([167, 190.5], 0),

    // ── 东脊望楼 + 之字栈梯
    ...watchtower(),

    // ── 之字栈道头一跑的南侧栏杆（构图概念图 spawn 左下角：木柱 + 麻绳栏杆；属于「之字木栈道」件，白模先摆柱子 + 悬空的扶手）
    ...railing(),
  ],
  water: [{ pts: crescent(SPRING[0], SPRING[1], 148.4, 34.6, 14), level: -0.85 }],
  // 软边界：北、西两面沿脊线（落沙面朝里，走不上去）；东、南两面跟着外推 14 m 的脊线走（迎风面坡脚 > 42°，也走不上去）
  play: [[98, 214], [86, 181], [74, 152], [74, 122], [81.5, 96.5], [82.5, 82], [84, 71], [91, 66], [101, 67.5], [113, 57], [140, 48], [172, 50], [199.5, 59],
    [222.5, 75.5], [272.5, 83.5], [286.5, 118.5], [286.5, 153.5], [278, 194], [253, 230], [209, 252.5], [160, 259], [113, 252.5], [87, 239]],
  spawn: { id: 'S', name: '出生 · 观景台', at: [95.5, 81.5], yaw: 136 },
  strongholds: [
    { id: '1', name: '进场 · 北岸', at: ENTRY, r: 20, note: '木栈道落地；往前几步进圈，旱魃自泉心升起' },
  ],
  guards: [],
  entries: [
    { id: 'N1', name: '北脊滑沙 · 残祠背后', at: [164, 75.5], mode: 'walk' },
    // 东面坡脚外让了 10 m（2026-11-28），入场点跟着挪到新坡脚
    { id: 'N2', name: '东脊滑沙', at: [230, 129], mode: 'walk' },
    { id: 'N3', name: '西南脊滑沙 · 白杨林外', at: [118, 178], mode: 'walk' },
    { id: 'N4', name: '西脊滑沙 · 砂岩堆', at: [101, 138], mode: 'walk' },
  ],
  caches: [],
  exit: { id: 'E', name: '胜利后的出口 · 月泉阁庭院', at: [160, 180] },
  extras: [
    { id: 'K', kind: 'camp', name: '观景台补给营（安全区）', at: [89.5, 76.5] },
    { id: 'B', kind: 'boss', name: '旱魃 · 泉心', at: SPRING, note: '站在水里：水深约 0.55 m，蹚得到；二阶段泉水吸干，露出 −1.4 m 的泉床' },
    { id: 'M1', kind: 'summon', name: '沙魇召唤 · 北岸', at: [162, 107] },
    { id: 'M2', kind: 'summon', name: '沙魇召唤 · 西岸', at: [117, 137] },
    { id: 'M3', kind: 'summon', name: '沙魇召唤 · 东岸', at: [204, 137] },
    { id: 'M4', kind: 'summon', name: '沙魇召唤 · 东南岸', at: [190, 152] },
    { id: 'P1', kind: 'perch', name: '西新月丘顶（7 m）', at: lee(BARCHAN_W, -3) },
    { id: 'P2', kind: 'perch', name: '东新月丘顶（5.5 m）', at: lee(BARCHAN_E, -2.6) },
    { id: 'P3', kind: 'perch', name: '月泉阁二层台（+5.9 m，前半露天）', at: [166, 153.25] },
    { id: 'H1', kind: 'shade', name: '阁内敞厅前跨（深影）', at: [156, 154] },
    { id: 'H2', kind: 'shade', name: '长廊廊下（深影）', at: [184, 160.2] },
    // 太阳挪到 50° 后（影子朝西南偏西）：新月丘的落沙面朝东南、成了擦光面，背坡（≤ 28°）比日光（34°）缓也不背阴，两处丘脚影没了；
    // 换成东脊陡坡脚下一条影（内坡坡脚 > 42°，比日光陡）和东门楼南墙根（射线检查过在影里）。荫蔽点都按开战时的 50° 摆（开战前太阳在 95°，旱魃登场拉回来）
    { id: 'H3', kind: 'shade', name: '东脊坡脚影（东岸陡坡脚下一条，浅影）', at: [233, 122] },
    { id: 'H4', kind: 'shade', name: '东门楼南墙根（墙影）', at: [196.5, 166.8] },
    { id: 'H5', kind: 'shade', name: '白杨夹道（树影）', at: [141.5, 165.5] },
    { id: 'H6', kind: 'shade', name: '北岸残祠墙角（浅影）', at: [157.8, 82.3] },
  ],
  routes: [
    { id: 'loop', name: '绕泉风筝环线', kind: 'main', via: ['1', ...LOOP, '1'], note: '南段穿东门楼、走长廊廊下、从敞厅柱间穿过，再穿白杨夹道' },
    { id: 'in', name: '进场：观景台 → 之字栈道 → ① → 泉北岸', kind: 'alt', via: ['S', [120, 80], [120, 87.5], [103, 87.5], [103, 95], [120, 95], '1', [158, 122]] },
    { id: 'a', name: '① → 西新月丘顶（迎风背上去）', kind: 'alt', via: ['1', 'P1'] },
    { id: 'b', name: '北岸 → 东脊坡脚影', kind: 'alt', via: [[190, 119], 'H3'] },
    { id: 'c', name: '北岸 → 山门 → 残祠墙角', kind: 'alt', via: [[160, 119.5], 'M1', [163, 91], 'H6'] },
    { id: 'd', name: '北岸 → 东门楼南墙根', kind: 'alt', via: [[190, 119], 'H4'] },
    { id: 'e', name: '北岸 → 东新月丘顶（从西角的缓背上去）', kind: 'alt', via: [[172, 119], 'P2'] },
    { id: 'f', name: '东岸 → 长廊北侧的木梯 → 阁二层台', kind: 'alt', via: [[207, 152], [186, 154], 'P3'] },
    { id: 'g', name: '环线 → 庭院出口 → 长廊廊下', kind: 'alt', via: [[160, 167], 'E', 'H2'] },
    { id: 'h', name: '西岸 → 白杨夹道树影', kind: 'alt', via: [[116.5, 153], 'H5'] },
    { id: 'i', name: '白杨夹道 → 阁前临水 → 敞厅前跨', kind: 'alt', via: [[146, 161], [149.5, 150], 'H1'] },
    { id: 'w', name: '① → 蹚水到泉心', kind: 'alt', via: ['1', 'B'] },
  ],
  sights: [
    { from: 'S', to: '月泉阁', why: '出生第一眼（观景台）看得见月泉阁' },
    { from: 'S', to: 'B', why: '观景台俯瞰泉心' },
    { from: '1', to: 'B', why: '进场点看得见首领' },
    { from: '1', to: '月泉阁', why: '进场点隔着泉看得见月泉阁' },
    { from: 'P1', to: 'B', why: '西新月丘顶俯射泉心' },
    { from: 'P2', to: 'B', why: '东新月丘顶俯射泉心' },
    { from: 'P3', to: 'B', why: '阁二层台俯射泉心' },
  ],
  views: [
    { name: 'concept', title: '概念图机位（自南向北斜俯瞰）', eye: [160, 140, 275], look: [160, 0, 140], fov: 42 },
  ],
};
