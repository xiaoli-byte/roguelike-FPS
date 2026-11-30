import { WB_ASSETS } from '../assets';
import type { TerrainOp, V2, WbBlock, WbMat, WhiteboxSpec } from '../types';

/**
 * 1-A 千佛崖 · 白盒（版面见 docs/art/concepts/ch1-routes/1-A_route_concept.jpg，定稿 raw/1-A_v3.png）。
 * 河湾外侧一道朝南的月牙形赭色长崖，母题是竖向分层，三层都能走能打：崖脚 0 m / 窟檐层 +8 m / 崖顶 +18 m。
 * 整张图是一场从河床到崖顶的攀登，据点按登高顺序编号：① 河洲驼队 → ② 大佛窟前 → ③ 西崖窟檐 → ④ 崖顶塔院。
 * 九层楼只是地标（两翼和大佛是实心的，只有脚下的敞厅能进）；上下层只走四条看得见的路：
 *   ① 楼左侧贴崖的木栈梯（两跑一平台，崖脚 → 窟檐层）  ② 西端崩塌碎石坡（窟檐层 → 崖顶）
 *   ③ 沙堆坡（河滩 → 窟檐层，宽、缓）                    ④ 东端之字石阶（崖脚 → 窟檐层东头 → 崖顶）
 * 月牙两角一直伸到河边，把崖脚阶地收住；河床上下游、崖顶北侧台地靠 play 软边界。
 * 竖向：河床 −0.6（河槽 −1.1）/ 沙洲 +0.8 / 崖脚 0 / 渡口台 +1.6 / 窟檐层 +8 / 崖顶 +18 / 九层楼顶 +35 / 寺塔顶 +42.6。
 *
 * 坡道的折线：每个拐角前后各留一段和半宽一样长的平段（同高），不然拐角内侧两段的高度对不上，会裂出一道迈不过去的坎。
 * 体块尽量对上已有资产（assets.ts）：尺寸直接取资产包围盒 × 缩放，换件时一对一；现有资产里没有的只有九层楼、木栈梯、白杨三样。
 *
 * 白模回补（2026-11-28，照玩家视角构图概念图 views/1-A_*.jpg 逐机位放大核对）：
 *   崖面：光板的旧崖壁段换成佛龛崖壁段，下崖（崖脚 → 窟檐层）和上崖（窟檐层 → 崖顶）各贴一排；崖体的坡边收到 0.6 m（直立）。
 *   崖顶：崖沿一座小白塔 + 一道女墙（彩绘矮墙连排）、西角崖顶一座小白塔、成簇的金叶白杨（都退在崖沿后面，不占香道）。
 *   塔院：寺塔换成圆形夯土塔，院墙换成浅黄夯土墙 + 断口；广场 / 塔院 / 渡口台的半身矮墙换成彩绘矮墙；③ 平台外沿的垛墙换成土坯矮墙。
 *   ① 驼队：朝来路的沙洲西坡上加小帐篷、半埋残车和拒马（原来的件都在洲顶后面，从河槽里看被洲沿挡住），右手近处一棵白杨；出口：路两侧土坯残墩一大一小、路北一排白杨。
 *   ③ 平台：贴崖一座单层窟檐门廊（要新做的件）、一近一远两通碑；朝西看的河对岸一排白杨、河床里一处残营。④ 北墙外两棵白杨。
 *   概念图里挪了位的远景（① / ③ /「出口」把九层楼画进了画面——实际在机位侧后方，④ /「出口」远处多画了一道带窟檐的高崖）保持原位，不照摆。
 */

/** 崖面线（18 m 崖顶的南沿），自西向东；第 i 段 = FACE[i] → FACE[i + 1] */
const FACE: V2[] = [[-10, 224], [40, 200], [66, 170], [88, 148], [114, 126], [158, 108], [196, 101], [234, 101], [264, 106], [292, 117.5], [316, 135.5], [342, 161], [372, 190], [430, 218]];
const r1 = (v: number): number => Math.round(v * 10) / 10;
const r2 = (v: number): number => Math.round(v * 100) / 100;
/** 第 i 段的走向（单位向量） */
const dir = (i: number): V2 => {
  const a = FACE[i], b = FACE[i + 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
};
/** 崖面第 i 段上的点：t = 从这一段西端沿崖面走多少米，out = 离崖面多远（正 = 朝外 / 朝河，负 = 进崖体） */
const onFace = (i: number, t: number, out = 0): V2 => {
  const a = FACE[i], d = dir(i);
  return [r1(a[0] + d[0] * t - d[1] * out), r1(a[1] + d[1] * t + d[0] * out)];
};
/** 顺着第 i 段崖面摆的体块该转多少度 */
const faceRot = (i: number): number => {
  const d = dir(i);
  return r1(Math.atan2(-d[1], d[0]) * 180 / Math.PI);
};
/** 崖面线第 from…to 个顶点整体往外推 out 米（窟檐层的中线） */
const offsetFace = (from: number, to: number, out: number): V2[] => {
  const pts: V2[] = [];
  for (let i = from; i <= to; i++) {
    const p = dir(Math.max(from, i - 1)), q = dir(Math.min(to - 1, i));
    const n0: V2 = [-p[1], p[0]], n1: V2 = [-q[1], q[0]];
    let bx = n0[0] + n1[0], bz = n0[1] + n1[1];
    const l = Math.hypot(bx, bz);
    bx /= l;
    bz /= l;
    const k = out / (bx * n0[0] + bz * n0[1]);
    pts.push([r1(FACE[i][0] + bx * k), r1(FACE[i][1] + bz * k)]);
  }
  return pts;
};

/** 窟檐层：进深 12 m（崖面外 0…12），中线离崖面 5 m、半宽 7（往崖体里多压 2 m 不留缝） */
const GALLERY_DEPTH = 12;
/** 窟檐层中线：从西头藏经洞（第 3 个顶点）到东头之字石阶的中段平台 */
const GALLERY: V2[] = [...offsetFace(3, 9, 5), onFace(9, 4.5, 5)];
/** ① 木栈梯（第 5 段崖面外）：下跑朝西升到 4 m 平台，折回来上跑朝东升到 8 m，末段平着贴在窟檐层和九层楼前廊边上 */
const STAIR: V2[] = [onFace(5, 32, 24.6), onFace(5, 18.5, 24.6), onFace(5, 14, 24.6), onFace(5, 14, 15.6), onFace(5, 18.5, 15.6), onFace(5, 28.5, 15.6), onFace(5, 35, 15.6)];
const STAIR_H = [0, 4, 4, 4, 4, 8, 8];
/** 栈梯脚（下跑起步前 2 m）、两跑之间的平台中心、上跑顶上的平段中心 */
const STAIR_FOOT = onFace(5, 34, 24.6), STAIR_LANDING = onFace(5, 14, 20.1), STAIR_HEAD = onFace(5, 31.5, 15.6);
/** ② 碎石坡（第 3 段）：从窟檐层里沿进崖体朝西北升到 12.2 m 的歇脚台，折向东北上崖顶 */
const RUBBLE_TURN = onFace(3, 22, -14), RUBBLE_TOP: V2 = [113, 107];
const RUBBLE: V2[] = [onFace(3, 22, 3), onFace(3, 22, -9.5), RUBBLE_TURN,
  [r1(RUBBLE_TURN[0] + (RUBBLE_TOP[0] - RUBBLE_TURN[0]) * 0.19), r1(RUBBLE_TURN[1] + (RUBBLE_TOP[1] - RUBBLE_TURN[1]) * 0.19)], RUBBLE_TOP];
const RUBBLE_H = [8, 12.2, 12.2, 12.2, 18];
/** ③ 沙堆坡：河滩 → 窟檐层（③ 平台东侧的墙角） */
const DRIFT: V2[] = [[151, 160], [158.2, 126.4], [156.9, 119]];
/**
 * ④ 之字石阶（第 9 段）：引阶朝崖走到 4 m → 贴崖朝西升到 8 m（窟檐层东头）→ 凿进崖体的两折 13 m、18 m 上崖顶。
 * 相邻两折中线隔 6 m（= 2 × 半宽），只在折返的平台处同高相通。
 */
const ZIG: V2[] = [
  onFace(9, 23.5, 18), onFace(9, 23.5, 6.5), onFace(9, 23.5, 3), onFace(9, 20, 3), onFace(9, 10, 3), onFace(9, 6.5, 3),
  onFace(9, 6.5, -3), onFace(9, 10, -3), onFace(9, 20, -3), onFace(9, 23.5, -3),
  onFace(9, 23.5, -9), onFace(9, 20, -9), onFace(9, 10, -9), onFace(9, 6.5, -9), onFace(9, 6.5, -13),
];
const ZIG_H = [0, 4, 4, 4, 8, 8, 8, 8, 13, 13, 13, 13, 18, 18, 18];

// ───────────── 已有资产 ─────────────
const PLATFORM = 'SM_Tripo_DesertPlatformBlock', CLOISTER = 'SM_Tripo_DesertCloister', ARCH = 'SM_Tripo_DesertRockArch';
const POSTWALL = 'SM_Tripo_DesertPosthouseWall', PARAPET = 'SM_Tripo_DesertBeaconParapet', GATEWAY = 'SM_Tripo_DesertGateway';
const FINIAL = 'SM_Tripo_DesertFinial', STUPA = 'SM_Tripo_DesertStupaBuried', SHRINE = 'SM_Tripo_DesertPortalShrine';
const BUDDHA = 'SM_Tripo_DesertSeatedColossus', STELE = 'SM_Prop_DesertStele', BURNER = 'SM_Prop_DesertIncenseBurner', BRAZIER = 'SM_Tripo_DesertBrazier';
const COLUMN_RUIN = 'SM_Tripo_DesertColumnRuin', RUIN = 'SM_Env_DesertRuin', BOULDER = 'SM_Env_DesertSandstone';
const ROCK_A = 'SM_Tripo_DesertLowRockA', ROCK_B = 'SM_Tripo_DesertLowRockB';
const WRECK = 'SM_Tripo_DesertCaravanWreck', GOODS = 'SM_Tripo_DesertGoodsPile', BARRICADE = 'SM_Tripo_DesertBarricade', STALL = 'SM_Tripo_DesertMarketStall';
const HOARD = 'SM_Tripo_DesertTreasureHoard', RELIQUARY = 'SM_Prop_DesertReliquary';
const TENT = 'SM_Tripo_DesertCaravanTent', WHITE_STUPA = 'SM_Tripo_DesertWhiteStupa';
// ───────────── 第二批新件（佛龛崖壁、圆形夯土塔、夯土墙直段 / 断口、彩绘矮墙已进 assets.ts；土坯残墩还没发布，包围盒 [宽, 高, 深] 照任务说明写在这儿，正面朝 +Z）─────────────
const NICHES = 'SM_Tripo_DesertCliffNiches', ADOBE_PAGODA = 'SM_Tripo_DesertAdobePagoda', ADOBE_WALL = 'SM_Tripo_DesertAdobeWall', ADOBE_END = 'SM_Tripo_DesertAdobeWallEnd';
const RUIN_BLOCK = 'SM_Tripo_DesertAdobeRuinBlock', LOW_WALL = 'SM_Tripo_DesertAdobeLowWall';
const NEW_SIZE: Record<string, [number, number, number]> = { [RUIN_BLOCK]: [3, 2.5, 2.05] };
const sizeOf = (asset: string): [number, number, number] => NEW_SIZE[asset] ?? WB_ASSETS[asset].size;
// ───────────── 现有资产里没有、要新做的 ─────────────
const NEED_PAVILION = '九层楼：贴崖的九层木构楼阁立面（底层是只有柱子的敞厅，正中通高佛龛，龛里坐已有的敦煌坐像）；宽 28 × 深 14 × 高 35 m，敞厅向前再出 12 m';
const NEED_STAIR = '贴崖木栈梯：立在木柱上的外挂楼梯，两跑一平台、带栏杆；每跑宽 8 m、升 4 m、水平 10–14 m';
const NEED_POPLAR = '白杨：金叶高树，8–11 m，南岸成林（散布件）';

interface PieceOpt { s?: number; n?: number; rot?: number; sink?: number; mat?: WbMat; name?: string; landmark?: string }
/**
 * 一件已有资产：体块 = 资产包围盒 × 缩放 s；n = 沿长向连排几件；sink = 半埋几米（露出地面的高度 = 资产高 × s − sink）。
 * 资产正面朝 +Z、长向沿 X，rot 是俯视逆时针。
 */
const piece = (asset: string, at: V2, o: PieceOpt = {}): WbBlock => {
  const [w, h, d] = sizeOf(asset), s = o.s ?? 1;
  const b: WbBlock = { kind: 'box', at, size: [r2(w * s * (o.n ?? 1)), r2(d * s)], h: r2(h * s - (o.sink ?? 0)), mat: o.mat ?? 'stone', asset };
  if (o.rot) b.rot = o.rot;
  if (o.sink) b.sink = o.sink;
  if (o.name) b.name = o.name;
  if (o.landmark) b.landmark = o.landmark;
  return b;
};

/**
 * 回廊（寺院回廊 · 二层，一跨 6.17 × 7.5 × 2.85，前敞后实）沿第 i 段崖面连排 n 跨：从 t0 起，背贴 inner，立在 base 高度上。
 * 每跨 = 一块悬空的二层楼板和屋顶（人从底层柱廊下走得过去）+ 檐柱；同名的体块算同一件。
 */
const cloister = (tag: string, i: number, t0: number, n: number, base: number, inner: number): WbBlock[] => {
  const [w, h, d] = WB_ASSETS[CLOISTER].size, rot = faceRot(i), out: WbBlock[] = [];
  const post = (k: number, name: string): WbBlock => ({ name, kind: 'cyl', at: onFace(i, t0 + w * k, inner + d - 0.3), size: [0.3, 0.3], top: base + h, mat: 'timber', asset: CLOISTER });
  for (let k = 0; k < n; k++) {
    const name = `${tag} ${k + 1}`;
    out.push({ name, kind: 'box', at: onFace(i, t0 + w * (k + 0.5), inner + d / 2), size: [w, d], top: base + h, clear: base + 3, rot, canopy: true, mat: 'roof', asset: CLOISTER }, post(k, name));
    if (k === n - 1) out.push(post(n, name));
  }
  return out;
};

/**
 * 窟檐层上的洞口：一座岩拱（15.68 × 13 × 6.61 缩到 10 m 高，顶和崖顶齐平）背靠崖面，两条拱脚实心、拱顶悬空，拱下是进深 4.5 m 的龛。
 * 藏经洞是封着的洞门，东头那处是怪出来的洞口（西边原来还有一处，照概念图 ③ 换成了佛龛崖）。
 */
const caveMouth = (name: string, i: number, t: number): WbBlock[] => {
  const [w, h, d] = WB_ASSETS[ARCH].size, s = 10 / h, foot = w * s * 0.27, rot = faceRot(i);
  const pier = (side: 1 | -1): WbBlock => ({ name, kind: 'box', at: onFace(i, t + side * (w * s - foot) / 2, 2), size: [r2(foot), r2(d * s)], top: 18, rot, mat: 'rock', asset: ARCH });
  return [pier(-1), pier(1), { name, kind: 'box', at: onFace(i, t, 2), size: [r2(w * s), r2(d * s)], top: 18, clear: 14.5, rot, canopy: true, mat: 'rock', asset: ARCH }];
};

/**
 * 佛龛崖壁段（11.49 × 8.63 × 3.87，正面三个拱形佛龛）沿第 i 段崖面贴一排：从 t0 贴到 t1（编译时按长度自动连排几件）。
 * 这件是一张只有正面的壳：底沿和顶檐往前挑（本地 z 到 +1.9），中间一带壁面和三个佛龛都缩在后面（z −1.0 … −1.6，离背面只有 0.3–0.9 m）。
 * 所以件的背面必须贴着地形的崖面、不能插进崖体——第一版体块跨在崖面线上，中间那带整个埋进了地形，游戏里只露出顶檐几块黑影（2026-11-28 进游戏复核）。
 *   low 下崖：崖脚 → 窟檐层 8 m（件 × 0.93，进深 × 1.1）。体块的背贴着 foot = 这段崖壁的脚离崖面线多远（窟檐层外沿 12、③ 平台外沿 20、
 *       没有窟檐层的月牙两角 0.6 = 地形崖面的外沿），整个立在崖脚上往外伸 4.3 m；顶和窟檐层齐平，窟檐层的行走面接着往外延，不留缝。
 *   up  上崖：窟檐层 8 m → 崖顶 18 m（件 × 1.16，进深 × 1.4）。体块从崖面线里 3 m（NICHE_BACK）伸到外 2.4 m（NICHE_OUT），
 *       地形在体块里挖一道到窟檐层高度的槽（nicheSlot）——崖面退到件的背面上，龛里的佛像露得出来；体块顶和崖顶齐平，崖顶的行走面不断。
 */
const NICHE_OUT = 2.4, NICHE_BACK = -3, NICHE_LOW_DEPTH = r2(WB_ASSETS[NICHES].size[2] * 1.1);
const niches = (i: number, t0: number, t1: number, tier: 'low' | 'up', foot = GALLERY_DEPTH): WbBlock => {
  const up = tier === 'up', lo = up ? NICHE_BACK : foot, hi = up ? NICHE_OUT : foot + NICHE_LOW_DEPTH;
  return { name: `佛龛崖壁 ${up ? '上' : '下'} ${i}-${Math.round(t0)}`, kind: 'box', at: onFace(i, (t0 + t1) / 2, (lo + hi) / 2), size: [r2(t1 - t0), r2(hi - lo)], top: up ? 18 : 8, rot: faceRot(i), mat: 'rock', asset: NICHES };
};
/** 上崖佛龛段背后的地形槽：崖体挖到窟檐层高度（8 m），槽背比体块背面靠外 5 cm、两头各缩进 0.5 m（件的两头压进崖体，不露槽口） */
const nicheSlot = (i: number, t0: number, t1: number): TerrainOp => ({
  op: 'poly', pts: [onFace(i, t0 + 0.5, NICHE_BACK + 0.05), onFace(i, t1 - 0.5, NICHE_BACK + 0.05), onFace(i, t1 - 0.5, 0.8), onFace(i, t0 + 0.5, 0.8)], h: 8, edge: 0, mode: 'min',
});
/**
 * 上崖贴佛龛的几段：[崖面段, t0, t1]。第 4 段从西头贴到东头（原来西头 t 2–14 是一座岩拱洞口，照概念图 ③ 换成佛龛崖），第 5 段栈梯后、第 7 段九层楼以东。
 * 第 3 段不贴：西头是藏经洞（藏宝点的洞门），中间是碎石坡（主线上崖顶的路）；第 6 段是九层楼，第 8 段是东头洞口和窟檐回廊。
 */
const UP_NICHES: [number, number, number][] = [[4, 0.6, 46.5], [5, 0.3, 38.3], [7, 0.3, 30.1]];

/**
 * ③ 平台贴崖的窟檐门廊（要新做的件，照概念图 ③：朱柱灰瓦、檐下挂幡，柱间是窟门）：沿第 i 段崖面从 t0 到 t1，
 * 灰瓦顶从上崖的佛龛崖壁挑出 4.6 m、悬空在 14 → 16.5 m（只画不挡路），一排 5 根 6 m 的檐柱立在窟檐层上，柱间人走得过去。
 * 西头让开崖沿跃下点（N1 落在第 4 段 t = 17）。
 */
const NEED_PORTICO = '窟檐门廊：贴崖的单层木构窟檐（朱红檐柱一排 5 根、柱高 6 m，灰瓦单檐顶从佛龛崖壁挑出 4.2 m，檐下挂幡，柱后是佛龛和窟门）；长 17.5 × 进深 4.2 × 高 8.5 m，立在窟檐层 +8 m 上';
const portico = (i: number, t0: number, t1: number): WbBlock[] => {
  const name = '窟檐门廊', posts: WbBlock[] = [];
  for (let k = 0; k <= 4; k++) posts.push({ name, kind: 'cyl', at: onFace(i, r1(t0 + 0.9 + (t1 - t0 - 1.8) * k / 4), NICHE_OUT + 2.6), size: [0.35, 0.35], h: 6, mat: 'timber', needs: NEED_PORTICO });
  return [{ name, kind: 'box', at: onFace(i, (t0 + t1) / 2, NICHE_OUT + 2.1), size: [r2(t1 - t0), 4.2], top: 16.5, clear: 14, rot: faceRot(i), canopy: true, mat: 'roof', needs: NEED_PORTICO }, ...posts];
};

/** 彩绘土坯矮墙（3.92 × 1.15 × 1.31，半身掩体）：连排 n 件、放大 s 倍，底埋一点让露出地面的高度正好 1.1 m */
const lowWall = (at: V2, o: { n?: number; s?: number; rot?: number } = {}): WbBlock => piece(LOW_WALL, at, { ...o, sink: r2(sizeOf(LOW_WALL)[1] * (o.s ?? 1) - 1.1), mat: 'earth' });

/** 白杨：细高的干（挡路）+ 悬空的柱状树冠（只画不挡路）。base = 树脚的地面高度（河滩 0、崖顶 18） */
const poplar = (x: number, z: number, h = 10, base = 0, needs = NEED_POPLAR): WbBlock[] => [
  { kind: 'cyl', at: [x, z], size: [0.45, 0.45], h: h - 1, mat: 'plant', needs },
  { kind: 'cyl', at: [x, z], size: [r1(h * 0.15), r1(h * 0.15)], h, clear: base + 3, canopy: true, mat: 'plant', needs },
];
/** 疏朗形白杨（pieces/flora.ts form 'open'：干斜、枝长而平、冠顶最宽、透天）：概念图「出口」左手最近那棵 */
const NEED_POPLAR_OPEN = '白杨：疏朗：金叶，干斜、枝平、冠顶最宽，透得见天';
/** 一片白杨：[x, z, 高] 一棵 */
const poplars = (base: number, trees: [number, number, number?][]): WbBlock[] => trees.flatMap(([x, z, h]) => poplar(x, z, h ?? 10, base));
/** 九层楼的零件（同一件新资产） */
const pavilion = (b: Omit<WbBlock, 'name' | 'needs'>): WbBlock => ({ ...b, name: '九层楼', needs: NEED_PAVILION });

/** 塔院：围墙里沿 x 164…220、z 44…82；塔基台 3 × 3 块台基块 */
const PLAT_D = WB_ASSETS[PLATFORM].size[2], PLAT_TOP = 2.4, PLAT_SINK = r2(WB_ASSETS[PLATFORM].size[1] - PLAT_TOP);
const PAGODA_AT: V2 = [192, 54], PAGODA_TOP = r2(18 + PLAT_TOP + sizeOf(ADOBE_PAGODA)[1]);
/** 山门（城门缩到 0.8 倍）：两侧门墩实心、门楼悬空，门洞约 3.6 m */
const GATE_S = 0.8, [GATE_W, GATE_H, GATE_D] = WB_ASSETS[GATEWAY].size, GATE_FOOT = GATE_W * GATE_S / 3;
/** 院墙：夯土墙段 × 1.04（4.68 × 3.02 m），东西墙各 4 段从北墙里沿排到 z 63.4，接一件断口（× 0.88，5.9 m 长）朝南塌下去 */
const WALL_S = 1.04, END_S = 0.88, END_L = r2(sizeOf(ADOBE_END)[0] * END_S), END_Z = r2(54 + sizeOf(ADOBE_WALL)[0] * WALL_S * 2 + END_L / 2);
/** 渡口门架（旧门件）：两根柱 + 门楣，框住对岸的崖 */
const TIMBER_GATE = 'SM_Tripo_DesertTimberGate';

export const WB_1_A: WhiteboxSpec = {
  id: '1-A',
  name: '千佛崖',
  motif: '竖向分层',
  mood: '午后斜阳从西南照过来，把千佛崖照成一面金壁；崖脚的河床还在冷影里，寺塔的塔尖是全场最亮的一点。',
  size: [420, 320],
  // 游戏内复核（2026-11-28）：236°（西南）时西段崖面（朝东南）是擦光、③ 机位迎着太阳，整面佛龛崖黑成一片；概念图是「一面金壁」——
  // 挪到 165°：② 大佛窟正面受光，③ 太阳在左前方照亮右手的崖壁
  sun: { azimuth: 165, elevation: 33 },
  wind: [0.94, 0.34],
  terrain: [
    // 平地是砾石 / 压实的土（照构图概念图的近景：灰褐砾石地 + 枯草碎石；亮黄的沙只在沙丘、沙台上，2026-11-27 地面散布那一步改）
    { op: 'base', h: 0, mat: 'gravel' },
    { op: 'noise', amp: 0.6, scale: 48, seed: 21, keep: [{ at: [215, 138], r: 30 }, { at: [250, 200], r: 28 }, { at: [165, 252], r: 16 }] },
    // 南岸尽头的沙垄（缓面朝北 = 朝图里，白杨林长在它脚下）
    { op: 'ridge', pts: [[-10, 314], [100, 310], [210, 315], [320, 310], [430, 314]], h: [5, 6, 4.5, 6, 5], stoss: 20, side: 1, mat: 'dune' },
    // 宕泉河：宽阔的干河床（−0.6 m）绕着崖脚向北鼓出去，里面两股河槽（−1.1 m）加两条辫流
    { op: 'channel', pts: [[-10, 268], [40, 245], [90, 223], [150, 201], [205, 193], [262, 198], [310, 211], [345, 226], [380, 244], [430, 268]], half: 32, h: -0.6, bank: 8, mat: 'mud' },
    { op: 'channel', pts: [[-10, 251], [40, 228], [90, 206], [150, 185], [205, 176], [250, 177], [300, 192], [345, 212], [380, 230], [430, 252]], half: 7, h: -1.1, bank: 4, mat: 'gravel' },
    { op: 'channel', pts: [[-10, 285], [40, 262], [90, 240], [150, 218], [205, 211], [250, 220], [300, 229], [345, 240], [380, 258], [430, 284]], half: 7, h: -1.1, bank: 4, mat: 'gravel' },
    { op: 'channel', pts: [[90, 206], [120, 207], [150, 218]], half: 5, h: -1, bank: 3, mat: 'gravel' },
    { op: 'channel', pts: [[300, 229], [322, 217], [345, 212]], half: 5, h: -1, bank: 3, mat: 'gravel' },
    // ① 河心沙洲（+0.8 m，四面缓坡上得去）
    { op: 'mound', at: [250, 200], r: [28, 14], h: 1.4, base: -0.6, rot: -5, shape: 'mesa', flat: 0.6, mat: 'sand' },
    // 地景装点（2026-12-01，「场景单薄」）：① 上游再一座河心小沙洲（顶 +0.3 m，比 ① 的洲矮一半，四面缓坡），夹在南北两股河槽之间——
    // 出生点望过去 100 m 的平河床中间多一层浅色的洲（洲上的红柳包由 dressing/1-A.ts 放）；不在主线和西线上
    { op: 'mound', at: [190, 195], r: [22, 7.5], h: 0.9, base: -0.6, rot: 8, shape: 'mesa', flat: 0.45, mat: 'sand' },
    // ② 大佛窟前的广场（平，石铺）
    { op: 'disc', at: [215, 139], r: 20, h: 0, edge: 8, mode: 'set', mat: 'stone' },
    // ③ 沙堆坡：一堆靠在崖脚墙角里的沙（圆丘）+ 顶上踩实的一条脊，坡顶和窟檐层齐平。排在窟檐层和崖体前面：只抬不压，沙色不会染到窟檐层和崖顶上
    { op: 'mound', at: [157.3, 122.5], r: [38, 18], h: 7.7, rot: 78, mat: 'dune' },
    { op: 'ramp', pts: DRIFT, hs: [0, 8, 8], half: 5, edge: 4, mode: 'max', mat: 'dune' },
    // 窟檐层（+8 m）：贴着崖面的一条岩台 / 栈道，外沿直壁（下崖壁贴佛龛崖壁段，见体块里的 niches）；③ 那段加宽成一块平台，九层楼脚下鼓出一圈前廊
    { op: 'ramp', pts: GALLERY, hs: GALLERY.map(() => 8), half: 7, edge: 0, mode: 'max', mat: 'timber' },
    { op: 'poly', pts: [onFace(4, 2, -2), onFace(4, 34, -2), onFace(4, 34, 20), onFace(4, 2, 20)], h: 8, edge: 0, mode: 'max', mat: 'timber' },
    { op: 'poly', pts: [[194, 103], [236, 103], [236, 120], [194, 120]], h: 8, edge: 0, mode: 'max', mat: 'timber' },
    // 崖体（+18 m）：月牙形，崖面直立（坡边 0.6 m = 一格多一点）；崖顶是平的砾石台地，北边远处两道矮台地收天际线。
    // 上崖壁（窟檐层以上 10 m）贴佛龛崖壁段放大 1.16 倍（体块里的 niches up）
    { op: 'poly', pts: [...FACE, [430, -10], [-10, -10]], h: 18, edge: 0.6, mode: 'max', mat: 'rock' },
    { op: 'paint', mat: 'gravel', closed: true, pts: [...FACE.map((p): V2 => [p[0], p[1] - 4.5]), [430, -10], [-10, -10]] },
    // 上崖贴佛龛的几段：崖体挖一道到窟檐层高度的槽，崖面退到佛龛崖壁段的背面（件只有正面，插进崖体就被地形埋掉）；槽上是体块顶，崖顶照样能走
    ...UP_NICHES.map(([i, t0, t1]) => nicheSlot(i, t0, t1)),
    // 后崖（构成复核 2026-11-26：只有 18 m 一层崖时，河滩上看是一条矮带）：崖顶台地北边再起一层近乎直立的岩崖，东西各一段到 56–58 m，
    // 中间（塔院正后方）留低到 27 m——寺塔塔尖（42.6 m）衬着天，两段后崖在左右夹住它。崖 18 m → 后崖 56 m，雾里一层比一层淡。
    // 必须整个放在图内（z ≥ 0）：编译时图外的高度场是沿图边续出去的，图外的图章不算（第一次放在 z < 0 的两道沙脊就被丢掉了）
    // 椭圆台地 → 矩形台地（2026-11-28 游戏内复核）：长椭圆的两头是一道圆弧，河滩上正对着看成圆穹顶、水平岩层条纹顺着弧面弯（像西瓜），
    // 平顶比例提到 0.88 也一样；概念图的后崖是崖顶平直、崖面直立。改成沿东西的长条台地（ramp 当台地用：崖面边缘 3 m 过渡），外段顶高不变（56 / 58 m），
    // 靠塔院的内端分两级收低到 30 m（矩形台地的直立端面贴在塔院边上成了一块 38 m 的大红板）
    { op: 'ramp', pts: [[10, 10], [150, 10], [178, 10], [196, 10]], hs: [56, 56, 44, 30], half: 10, edge: 3, mode: 'max', mat: 'rock' },
    { op: 'ramp', pts: [[234, 9.5], [252, 9.5], [282, 9.5], [420, 9.5]], hs: [30, 44, 58, 58], half: 9.5, edge: 3, mode: 'max', mat: 'rock' },
    { op: 'mound', at: [214, -6], r: [40, 11], h: 9, base: 18, shape: 'mesa', mat: 'rock' },
    // 月牙两角的崖顶各再起一级台地（+16 m，到 34 m，四壁陡、上不去，都在软边界外）：照概念图 ③ / ④ /「出口」——朝西、朝东看过去，远处还有一层更高的崖，
    // 不是一马平川的崖顶。比后崖（56 m）和寺塔塔尖（42.6 m）都低
    { op: 'mound', at: [34, 152], r: [30, 36], h: 16, base: 18, shape: 'mesa', flat: 0.7, mat: 'rock' },
    { op: 'mound', at: [384, 100], r: [34, 62], h: 16, base: 18, shape: 'mesa', flat: 0.7, mat: 'rock' },
    // 地景装点（2026-12-01）：崖顶台地原来是一张 18 m 的平桌面（崖体是绝对高度，装点模块的大起伏 / 小起伏都被它盖掉），③ → ④ → 出口 200 m 两侧一马平川。
    // 香道北侧东西各起一道缓丘（+1.8 m / 80 m，'add'，比眼高低，不挡开阔度）：地面自己分出前后，丘上的残墩 / 孤丘（dressing/1-A.ts）站在坡上。
    // 都离香道 18 m 以上，不碰塔院、崖沿、两条上崖的坡道和已有的树
    { op: 'mound', at: [116, 58], r: [40, 24], h: 1.8, rot: 25, mode: 'add' },
    { op: 'mound', at: [280, 58], r: [40, 22], h: 1.8, rot: -12, mode: 'add' },
    // ① 木栈梯：每跑宽 8 m，下跑 17°、上跑 22°，西头一个 4 m 高的平台
    { op: 'ramp', pts: STAIR, hs: STAIR_H, half: 4, edge: 0, mode: 'max', mat: 'timber', piece: '贴崖木栈梯' },
    // ② 崩塌碎石坡：在崖体上豁开一道口子，8 → 12.2 → 18 m（17–19°），两侧是塌下来的碎石斜面
    // 豁口两壁收到 1.5 m（原来 4 m 宽的碎石斜面在 ③ 里读成一片缓坡，2026-11-28 照概念图改成近乎直立的崖口）
    { op: 'ramp', pts: RUBBLE, hs: RUBBLE_H, half: 4, edge: 1.5, mode: 'set', mat: 'stone' },
    // ④ 之字石阶：0 → 4 → 8（窟檐层东头）→ 13 → 18 m，下两折 19–22°、上两折 27°
    { op: 'ramp', pts: ZIG, hs: ZIG_H, half: 3, edge: 0, mode: 'set', mat: 'stone' },
    // S 渡口残台（+1.6 m 的石台，台基块拼）+ 朝东北下河床的石阶
    { op: 'poly', pts: [[153, 242], [177, 242], [177, 262], [153, 262]], h: 1.6, edge: 0.8, mode: 'max', mat: 'stone', asset: PLATFORM },
    { op: 'ramp', pts: [[175.5, 249], [191, 230]], hs: [1.6, -0.4], half: 4, edge: 1.5, mode: 'set', mat: 'stone' },
    // 铺地：塔院、崖顶香道（碎石坡顶 → 塔院西南角的豁口；东南角的豁口 → 沿崖沿白塔 → 出口）、河滩上的车辙
    { op: 'paint', mat: 'stone', closed: true, pts: [[164, 44], [220, 44], [220, 82], [164, 82]] },
    { op: 'paint', mat: 'road', half: 3, pts: [RUBBLE_TOP, [140, 94], [170, 78], [192, 70], [214, 78], [236, 88], [262, 94], [284, 100], [305, 102]] },
    { op: 'paint', mat: 'road', half: 3, pts: [[191, 230], [208, 224], [236, 206]] },
  ],
  blocks: [
    // 九层楼：贯通三层的高木构立面，只是地标。两翼实心、正中佛龛里坐大佛（已有的敦煌坐像 × 0.85，坐在窟檐层高度），上面几层收分的楼阁是悬空的
    pavilion({ kind: 'box', at: [205.4, 101], size: [9.2, 14], top: 25, mat: 'timber' }),
    pavilion({ kind: 'box', at: [224.6, 101], size: [9.2, 14], top: 25, mat: 'timber' }),
    { name: '大佛', kind: 'box', at: [215, 103.2], size: [r2(WB_ASSETS[BUDDHA].size[0] * 0.85), r2(WB_ASSETS[BUDDHA].size[2] * 0.85)], top: 8 + WB_ASSETS[BUDDHA].size[1] * 0.85, mat: 'stone', asset: BUDDHA },
    pavilion({ kind: 'box', at: [215, 101], size: [28, 14], top: 29, clear: 25, canopy: true, mat: 'timber' }),
    pavilion({ kind: 'box', at: [215, 100.5], size: [22, 11], top: 32, clear: 29, canopy: true, mat: 'timber' }),
    pavilion({ kind: 'box', at: [215, 100], size: [14, 8], top: 35, clear: 32, canopy: true, mat: 'roof', landmark: '九层楼' }),
    // 底层敞厅（九层楼的一部分）：只有柱子和悬空的屋顶，人从柱间穿过去
    pavilion({ kind: 'box', at: [215, 126], size: [30, 12], top: 6.8, clear: 6, canopy: true, mat: 'roof' }),
    ...[203, 211, 219, 227].flatMap((x): WbBlock[] => [122, 130].map((z): WbBlock => pavilion({ kind: 'cyl', at: [x, z], size: [0.6, 0.6], h: 6, mat: 'timber' }))),
    // 前廊（窟檐层）外沿的垛墙：俯射广场的远程位
    piece(PARAPET, [205, 119.6], { n: 4, mat: 'timber' }),
    piece(PARAPET, [225, 119.6], { n: 4, mat: 'timber' }),
    // ② 广场：龟趺碑、香炉、火盆（全身），彩绘矮墙、倒伏石柱（半身），中间留跑道
    piece(STELE, [203, 146]),
    piece(STELE, [227, 146]),
    piece(BURNER, [215, 151], { s: 1.3 }),
    piece(BRAZIER, [199, 135]),
    piece(BRAZIER, [231, 135]),
    lowWall([199, 155], { s: 1.2 }),
    lowWall([231, 155], { s: 1.2 }),
    // 空间节奏（2026-11-29，docs/art/rhythm）：广场南沿立一道驿站院墙（3.2 m，全身），中间留 10 m 的门口，门口外顺着来路接一段 10 m 长的甬道
    // （两侧院墙夹着，净宽约 10 m）——河洲过来的路一直 70–80 m 开阔，进广场反而更窄（0.7×）；现在走过甬道收一下，迎面正对九层楼（门口就是取景框）
    // 院墙换成浅黄夯土墙直段 ×1.1（2026-11-29 美术：驿站残墙件的贴图是一块块褐 / 奶白的剥落灰泥，② 机位读成迷彩，和第一章新做的夯土件不是一个画风；
    // 高 3.2 m、长度照旧，厚 0.99 → 2 m，门口和甬道各窄约 1 m）
    piece(ADOBE_WALL, [205.4, 157.5], { s: 1.1, n: 6, mat: 'earth' }),
    piece(ADOBE_WALL, [237.3, 157.5], { s: 1.1, n: 3, mat: 'earth' }),
    piece(ADOBE_WALL, [232.3, 162.4], { s: 1.1, n: 2, rot: -60, mat: 'earth' }),
    piece(ADOBE_WALL, [222.4, 167.9], { s: 1.1, n: 2, rot: -60, mat: 'earth' }),
    piece(COLUMN_RUIN, [195, 143], { s: 0.7, rot: 70 }),
    piece(COLUMN_RUIN, [237, 141], { s: 0.7, rot: -60 }),
    // 窟檐：贴崖的二层回廊连排（跃下点、洞口那几段留空；背靠上崖的佛龛崖壁）；③ 平台那段是一座单层窟檐门廊（照概念图 ③，原来是两跨二层回廊）；崖脚广场东侧还有一排下寺回廊
    ...portico(4, 19.5, 37),
    ...cloister('窟檐回廊 · 栈梯后', 5, 3, 4, 8, NICHE_OUT),
    ...cloister('窟檐回廊 · 东', 7, 4, 4, 8, NICHE_OUT),
    ...cloister('窟檐回廊 · 东头甲', 8, 2, 1, 8, 1),
    ...cloister('窟檐回廊 · 东头乙', 8, 21.5, 1, 8, 1),
    ...cloister('下寺回廊', 7, 6, 3, 0, GALLERY_DEPTH + 0.1),
    // 崖面贴佛龛崖壁段（概念图里整面崖都是佛龛、窟门）。下崖：西角、藏经洞段、③ 平台正面、东段、东角（栈梯 / 沙堆 / 九层楼前廊 / 下寺回廊 / 之字石阶那几段不贴）；
    // 上崖：③ 洞口以东、栈梯后、九层楼以东三段（藏经洞和碎石坡那段、东头洞口那段被岩拱和回廊占满，不贴）
    // ③ 平台正面那段东头收到 t 28：体块外沿伸到 24.3 m，再往东会压进沙堆坡（西线）的坡道
    niches(2, 5, 30, 'low', 0.6),
    niches(3, 0.6, 32, 'low'),
    niches(4, 2.3, 28, 'low', 20),
    niches(8, 1.4, 28.7, 'low'),
    niches(10, 2, 34, 'low', 0.6),
    ...UP_NICHES.map(([i, t0, t1]) => niches(i, t0, t1, 'up')),
    // 洞口：藏经洞（窟檐层最西头，封着）、西 / 东两个怪出来的洞口
    ...caveMouth('藏经洞', 3, 6.5),
    ...caveMouth('洞口 · 东', 8, 15),
    piece(RELIQUARY, onFace(3, 6.5, 1.7), { rot: faceRot(3) }),
    // ③ 西崖窟檐平台：外沿三段土坯矮墙（半身；照概念图 ③，原来是木垛墙）、两通碑和香炉（全身）、货堆（半身）；贴崖一侧留 8 m 跑道。
    // 照概念图 ③：进场时路左手一近一远两通碑（近的在平台东头），香炉挪到平台西半
    lowWall(onFace(4, 8, 19), { n: 2, rot: faceRot(4) }),
    lowWall(onFace(4, 19, 19), { n: 2, rot: faceRot(4) }),
    lowWall(onFace(4, 29.5, 19), { n: 2, rot: faceRot(4) }),
    piece(STELE, onFace(4, 32.5, 14), { rot: faceRot(4) }),
    piece(STELE, onFace(4, 26, 14.5), { rot: faceRot(4) }),
    piece(BURNER, onFace(4, 11, 14.5), { s: 1.3, rot: faceRot(4) }),
    piece(GOODS, onFace(4, 18.5, 15.5), { s: 0.7, n: 2, rot: faceRot(4), mat: 'timber' }),
    piece(GOODS, onFace(4, 4.5, 15.5), { s: 0.7, n: 2, rot: faceRot(4) + 90, mat: 'timber' }),
    // 东段窟檐：洞口旁的货堆
    piece(GOODS, onFace(8, 24.5, 10), { s: 0.7, n: 2, rot: faceRot(8), mat: 'timber' }),
    // ① 木栈梯平台角上的望柱（木栈梯是要新做的件，走的面是上面那条坡道）
    { name: '木栈梯', kind: 'cyl', at: onFace(5, 11.4, 27.2), size: [0.3, 0.3], h: 2.4, mat: 'timber', needs: NEED_STAIR },
    // 碎石坡两侧的塌石（砂岩巨砾，在豁口两边的崖顶平地上，不占坡道；原来压在斜面上，换件时被竖着拉长两倍多）
    piece(BOULDER, [112, 122.5], { rot: 30, mat: 'rock' }),
    piece(BOULDER, [86, 127], { rot: -20, mat: 'rock' }),
    piece(BOULDER, [99.5, 103], { rot: 15, mat: 'rock' }),
    // ④ 崖顶塔院：浅黄夯土墙连排的院墙（3 m，照概念图 ④）。北墙和东西墙的北段还在，西南、东南两个墙角整段塌了（各 18 m 宽的豁口，主线从这儿进出），
    // 塌口都收在断口件上（断口件假定 −X 一头是整墙、朝 +X 塌下去：东西墙朝南塌，山门两侧朝外塌）；朝南一座山门、两侧各剩一段断墙，北墙下两间残屋
    // 墙段放大 1.04 倍（3 m 高），北墙 12 段正好 56 m；断口缩到 0.88 倍和墙一样高
    piece(ADOBE_WALL, [192, 44], { n: 12, s: WALL_S, mat: 'earth' }),
    piece(ADOBE_WALL, [164, 54], { n: 4, s: WALL_S, rot: 90, mat: 'earth' }),
    piece(ADOBE_END, [164, END_Z], { s: END_S, rot: -90, mat: 'earth' }),
    piece(ADOBE_WALL, [220, 54], { n: 4, s: WALL_S, rot: 90, mat: 'earth' }),
    piece(ADOBE_END, [220, END_Z], { s: END_S, rot: -90, mat: 'earth' }),
    piece(ADOBE_END, [r2(192 - GATE_W * GATE_S / 2 - END_L / 2), 82], { s: END_S, rot: 180, mat: 'earth' }),
    piece(ADOBE_END, [r2(192 + GATE_W * GATE_S / 2 + END_L / 2), 82], { s: END_S, mat: 'earth' }),
    ...[-1, 1].map((side): WbBlock => ({ name: '山门', kind: 'box', at: [192 + side * (GATE_W * GATE_S - GATE_FOOT) / 2, 82], size: [r2(GATE_FOOT), r2(GATE_D * GATE_S)], h: r2(GATE_H * GATE_S), mat: 'earth', asset: GATEWAY })),
    { name: '山门', kind: 'box', at: [192, 82], size: [r2(GATE_W * GATE_S), r2(GATE_D * GATE_S)], top: 18 + r2(GATE_H * GATE_S), clear: 23, canopy: true, mat: 'roof', asset: GATEWAY },
    piece(RUIN, [176, 46.5], { mat: 'earth' }),
    piece(RUIN, [208, 46.5], { mat: 'earth' }),
    // 塔基台（+2.4 m）：台基块 3 × 3（每排 3 块连排，下面埋 0.46 m）
    ...[-1, 0, 1].map((row): WbBlock => piece(PLATFORM, [PAGODA_AT[0], PAGODA_AT[1] + row * PLAT_D], { n: 3, sink: PLAT_SINK })),
    // 寺塔（照概念图 ④ 换成圆形夯土塔：浅黄塔身、三层灰瓦檐；22 m，立在塔基台上，塔尖 +42.6 m）：塔身实心（圆柱，半径 3.3 m），三层出檐悬空。sink 是负的 = 垫高 2.4 m（站在台上，不是埋进地里）
    { name: '寺塔', kind: 'cyl', at: PAGODA_AT, size: [3.3, 3.3], top: PAGODA_TOP, sink: -PLAT_TOP, mat: 'earth', landmark: '寺塔', asset: ADOBE_PAGODA },
    { name: '寺塔', kind: 'box', at: PAGODA_AT, size: [sizeOf(ADOBE_PAGODA)[0], sizeOf(ADOBE_PAGODA)[2]], top: 24.6, clear: 23.6, canopy: true, mat: 'roof', asset: ADOBE_PAGODA },
    { name: '寺塔', kind: 'box', at: PAGODA_AT, size: [8.8, 8.8], top: 30.6, clear: 29.8, canopy: true, mat: 'roof', asset: ADOBE_PAGODA },
    { name: '寺塔', kind: 'box', at: PAGODA_AT, size: [7.8, 7.8], top: 36.6, clear: 35.8, canopy: true, mat: 'roof', asset: ADOBE_PAGODA },
    // ④ 右手的土坯殿（2026-11-28 游戏内复核：构图概念图 ④ 右边是一座带灰瓦顶、山墙画着壁画的土坯殿，游戏里那个方位露出的是远处一层层深色木檐）：
    // 塔院南墙外、山门西边的崖顶上，转 180° 让画飞天的 +X 山墙朝 ④ 机位
    { name: '塔院土坯殿', kind: 'box', at: [175.5, 88.5], size: [8.59, 5.44], h: 10, rot: 180, mat: 'earth', asset: 'SM_Tripo_DesertAdobeShop' },
    // 塔院里的掩体：香炉、火盆（全身），彩绘矮墙、倒伏石柱（半身），碑；两个豁口之间（西南 → ④ → 东南）留 10 m 跑道
    piece(BURNER, [192, 61.4], { s: 1.3 }),
    piece(BRAZIER, [182, 61]),
    piece(BRAZIER, [202, 61]),
    lowWall([176, 66], { s: 1.2 }),
    lowWall([208, 66], { s: 1.2 }),
    piece(COLUMN_RUIN, [192, 77.5], { s: 0.7, rot: 20 }),
    piece(STELE, [172, 53]),
    piece(STELE, [212, 53]),
    // 崖沿（从河床看是崖顶天际线上的一排剪影；香道走在它们北侧）：九层楼东边一座小白塔（覆钵塔 × 0.5，9.5 m，照概念图 ②）、两座塔刹、
    // 出口路南一座大土坯残墩（残墩 × 1.8，4.5 m，照概念图「出口」右侧）；崖沿后 1.4 m 一道彩绘矮墙当女墙（1.1 m，半身）；西头碎石坡顶的半埋佛塔
    // 白塔、塔刹、女墙都退在上崖佛龛槽（崖面线里 3 m）后面
    piece(WHITE_STUPA, [244.5, 96], { s: 0.5 }),
    piece(FINIAL, [259.5, 100.2]), piece(FINIAL, [271, 104.4]),
    piece(RUIN_BLOCK, [283, 109.5], { s: 1.8, rot: -30, mat: 'earth' }),
    lowWall(onFace(7, 15.5, -3.8), { n: 6, rot: faceRot(7) }),
    lowWall(onFace(8, 15, -1.4), { n: 6, rot: faceRot(8) }),
    piece(STUPA, [128, 106], { s: 0.6 }),
    // 西角崖顶的小白塔（照概念图 ③：窟檐层朝西看，远处崖顶一座塔；在藏经洞上方，给藏宝点指路。软边界外，只是看的）
    piece(WHITE_STUPA, [75, 151], { s: 0.5 }),
    // （东台地上原有一座 15 m 白塔：出生第一眼 / ① / 出口三张概念图里那个位置都没有塔——出生 / ① 是远处的台地，出口是崖面——去掉了）
    // 出口路北一座小土坯残墩（和路南那座一小一大夹着香道）
    piece(RUIN_BLOCK, [296, 93.5], { rot: 15, mat: 'earth' }),
    // 出口祭坛（传送门缩到 0.8 倍，门面朝西 = 朝来路）
    piece(SHRINE, [312, 101], { s: 0.8, rot: 90, landmark: '出口祭坛' }),
    // ① 河洲驼队：残车（放大到全身）、帐篷（全身；照概念图「出生第一眼」驼队东头是一顶帐篷）、货摊、货堆半埋和拒马（半身）
    piece(WRECK, [239, 194.5], { s: 1.25, rot: 20, mat: 'timber' }),
    piece(TENT, [259.5, 204], { rot: -30, mat: 'dune' }),
    piece(STALL, [253, 189.5], { rot: 10, mat: 'roof' }),
    piece(GOODS, [247, 208.5], { n: 2, sink: 0.5, rot: 10, mat: 'timber' }),
    piece(GOODS, [258, 195], { n: 2, sink: 0.5, rot: -75, mat: 'timber' }),
    piece(BARRICADE, [232, 199.5], { s: 0.9, rot: -70, mat: 'timber' }),
    piece(BARRICADE, [266.5, 196], { s: 0.9, rot: 25, mat: 'timber' }),
    // 照概念图 ①：朝来路的沙洲西坡上也有驼队的东西（洲顶上的件从河槽里看被洲沿挡掉下半截）——路北一顶小帐篷（× 0.8，2.24 m 全身）和一辆半埋的残车（露 1.1 m，半身），
    // 路南两架拒马；都让开主线 7 m 以上。帐篷、残车都压在崖脚窟檐的下沿以下，不挡后面的崖（第一版残车摆在 7 m 外，把半屏的崖都挡了）
    piece(TENT, [231.9, 188.2], { s: 0.8, rot: 25, mat: 'dune' }),
    piece(WRECK, [230.6, 198.3], { rot: 30, sink: 0.72, mat: 'timber' }),
    piece(BARRICADE, [233, 210.3], { s: 0.9, rot: -38, mat: 'timber' }),
    piece(BARRICADE, [237.2, 213.4], { s: 0.9, rot: -38, mat: 'timber' }),
    // S 渡口残台：驿站残墙（全身）、彩绘矮墙（半身）、门架（框住对岸的崖）
    piece(POSTWALL, [155, 252], { n: 2, rot: 90, mat: 'earth' }),
    lowWall([165, 261], { n: 3, s: 1.2 }),
    // 渡船（Tripo，2026-11-29；4.73 × 1.45 × 2.19 → ×1.35 = 6.39 × 1.96 × 2.96，回到登记的 6.4 m 长；埋 0.8 m 露 1.16 m 是半身掩体）：河干了，船搁在渡口
    // 正北的南河槽中间（−1.1 m，全河床最低的地方）、被沙埋了半截。位置取在出生点穿过门架望出去的视线上（船身横对着渡口）：
    // z 226（河槽岸边）时被 +1.6 m 的台沿挡得只剩缆桩尖，往北挪 10 m 才整条露出来。离下河床的石阶 24 m，不挡主线
    { name: '渡船', kind: 'box', at: [170.5, 216], size: [6.39, 2.96], h: 1.16, rot: 8, mat: 'timber', asset: 'SM_Tripo_DesertFerryBoat', sink: 0.8 },
    // 日常小件（2026-11-29，pieces/dailyLife.ts；验收清单第 9 条）：渡口台西墙根一张茶桌、门架西侧一只灯笼；驼队北边河滩上一道晾布绳、帐篷前一张晒粮的席
    { needs: '桌凳：矮桌、两条长凳、茶壶和碗', kind: 'box', at: [157.6, 247], size: [1.5, 1.9], h: 0.75, rot: 90, mat: 'timber' },
    { needs: '灯笼：木杆挑出横臂吊一只纸灯笼', kind: 'cyl', at: [161.8, 244.4], size: [0.15, 0.15], h: 2.7, rot: 0, mat: 'timber' },
    { needs: '晾布绳：两根叉杆拉一道麻绳，晾着几块褪色的布', kind: 'box', at: [262, 188.5], size: [4.4, 0.4], h: 2.4, rot: 10, mat: 'timber' },
    { needs: '苇席：铺在地上晒枣和粮的席子', kind: 'box', at: [255.5, 207.5], size: [1.9, 1.25], h: 0.1, rot: -15, mat: 'plant' },
    // 渡口门架：照概念图「出生第一眼」换成和 1-1 同一件褪色朱红木门框（Tripo，2026-11-27；9.4 × 6.8 × 2.8，正面朝南对着出生点，旗杆在西端）
    ...[-1, 1].map((side): WbBlock => ({ name: '渡口门架', kind: 'box', at: [168 + side * 3.95, 243.5], size: [1.5, 1.5], h: 6, mat: 'timber', asset: TIMBER_GATE })),
    { name: '渡口门架', kind: 'box', at: [168, 243.5], size: [9.4, 2.8], top: 1.6 + 6.8, clear: 1.6 + 5, canopy: true, mat: 'timber', asset: TIMBER_GATE },
    // 河滩遗骸（藏宝）：宝藏堆
    piece(HOARD, [241.5, 267.5], { rot: 20, mat: 'timber' }),
    // 崖脚阶地的落石（整块全身 / 半埋半身）
    piece(BOULDER, [112, 160], { rot: 20, mat: 'rock' }),
    piece(BOULDER, [100, 168], { rot: -10, sink: 1.8, mat: 'rock' }),
    piece(BOULDER, [282, 153], { rot: 35, mat: 'rock' }),
    // 地景装点（2026-12-01）：崖脚的落石成串——装点模块按圆避让长条的佛龛崖壁件，贴不到崖脚，这几簇手摆：
    // 东崖脚（之字石阶以东）两簇、③ 平台墙脚一簇、西段崖脚一簇、西角崖脚一簇。都离崖壁件 2 m 以上，离东线 / 西线 / 沙堆坡 10 m 以上，在各据点场地半径外
    piece(BOULDER, onFace(10, 13, 10), { rot: 25, mat: 'rock' }),
    piece(BOULDER, onFace(10, 18.5, 12.5), { rot: -40, sink: 1.5, mat: 'rock' }),
    piece(ROCK_A, onFace(10, 9.5, 12), { rot: 60, mat: 'rock' }),
    piece(ROCK_B, onFace(10, 16, 7.5), { rot: 10, mat: 'rock' }),
    piece(BOULDER, onFace(10, 29, 9), { s: 0.85, rot: -15, sink: 0.6, mat: 'rock' }),
    piece(ROCK_A, onFace(10, 33, 11), { rot: -50, mat: 'rock' }),
    piece(BOULDER, onFace(4, 9, 29), { rot: 50, mat: 'rock' }),
    piece(BOULDER, onFace(4, 15.5, 31.5), { rot: -20, sink: 1.6, mat: 'rock' }),
    piece(ROCK_B, onFace(4, 5, 28), { rot: 75, mat: 'rock' }),
    piece(BOULDER, onFace(3, 22, 21), { s: 0.9, rot: 10, sink: 0.5, mat: 'rock' }),
    piece(ROCK_A, onFace(3, 27, 23), { rot: 35, mat: 'rock' }),
    piece(BOULDER, onFace(2, 12, 9.5), { rot: -30, mat: 'rock' }),
    piece(ROCK_B, onFace(2, 17, 8), { rot: 20, mat: 'rock' }),
    piece(BOULDER, onFace(2, 22, 12), { s: 1.1, rot: 40, sink: 1.7, mat: 'rock' }),
    // 南岸白杨林（成簇，出生点到地标的视线上不种）
    ...poplars(0, [[140, 256], [133, 266, 11], [144, 272], [128, 278, 9], [150, 282, 11], [136, 288], [120, 262, 9],
      [190, 268, 11], [198, 280], [210, 266, 9], [184, 286], [216, 288, 11],
      [268, 256], [280, 268, 11], [292, 254, 9], [304, 266], [286, 284, 11], [318, 258], [322, 280, 9]]),
    // 河滩南岸靠水的一小簇；进场 ① 时右手近处一棵（照概念图 ①：画面右边一棵高过半屏的金叶白杨，立在南股河槽里，离主线 13 m）
    ...poplars(0, [[275, 236, 11], [281, 240, 9], [268, 241], [244.7, 222.2, 11]]),
    // 上游南岸一排（照概念图 ③：窟檐上朝西看，河对岸一排金叶白杨）
    ...poplars(0, [[62, 262, 10], [72, 258, 11], [84, 262, 9], [95, 259, 11], [106, 263, 10]]),
    // 上游河床里一处残营（照概念图 ③：窟檐上朝西看，左下河滩上两顶帐篷 + 一辆残车；离西线 40 m，只是看的）
    piece(TENT, [118.5, 227], { rot: 20, mat: 'dune' }),
    piece(TENT, [109, 232], { rot: -15, mat: 'dune' }),
    piece(WRECK, [127, 223.5], { s: 1.25, rot: 40, mat: 'timber' }),
    // 崖顶塔院外的树；西南豁口外三棵（照概念图 ④：进场时左手近处的大白杨）
    // 北墙外两棵（照概念图 ④：进场时塔左边墙头后面露出两棵金叶白杨）
    ...poplars(18, [[156, 52, 8], [228, 50, 8], [142, 74, 7], [164.7, 76.9, 11], [160.5, 74.5], [158, 68, 8], [180, 39.5, 11], [186.5, 40.5, 10]]),
    // 崖顶沿崖的白杨（照概念图：出生第一眼 / ② 看过去崖顶天际线上一簇簇金叶；都退在崖沿后面 6 m 以上，离香道 4.5 m 以上）：
    // 碎石坡西、半埋佛塔旁、③ 上方、九层楼东、塔刹之间、西角白塔旁、东角
    ...poplars(18, [[88, 115], [92.5, 109.5, 11], [85, 121, 9], [95, 107, 9], [121, 111, 9], [135.5, 104, 8], [152, 103.5, 9], [156.5, 100], [148, 106.5, 8],
      [236, 95.5, 9], [253, 97, 8], [256.5, 97.5], [265.5, 100.5, 9], [84, 141, 9], [80, 146.5], [68, 157, 9], [321, 121, 9], [325.5, 118, 8], [350, 152], [356, 157, 9]]),
    // 出口路北一排（照概念图「出口」：左手一排白杨，近大远小，往北斜着退开——画面中间留给远处的崖）
    // 最近那棵照概念图是疏朗形（斜干、平枝、冠顶宽、透天），其余照旧柱状
    ...poplar(279.5, 90.8, 11, 18, NEED_POPLAR_OPEN),
    ...poplars(18, [[283.5, 89.2], [291.5, 86, 9], [298.5, 82.2], [305.5, 80.5, 9]]),
  ],
  play: [[82, 28], [334, 28], [338, 120], [348, 152], [362, 186], [384, 232], [384, 268], [370, 300], [56, 300], [30, 262], [28, 236], [46, 204], [70, 172], [80, 140]],
  // 出生点退到渡口台后半：门架在前面 12 m，正好把九层楼和寺塔框在两根柱子中间
  spawn: { id: 'S', name: '出生 · 对岸渡口台', at: [165, 256], yaw: 14 },
  strongholds: [
    { id: '1', name: '河洲驼队', at: [250, 200], r: 24, note: '2 波 13 只（驼队残兵 → 河床伏兵）；残车、拒马、货堆' },
    { id: '2', name: '大佛窟前', at: [215, 140], r: 22, note: '3 波 15 只；九层楼脚下的广场，前廊垛墙后有远程位' },
    { id: '3', name: '西崖窟檐', at: onFace(4, 18, 9), r: 20, note: '3 波 14 只；8 m 高的平台，崖顶有怪跃下、飞天飞临' },
    { id: '4', name: '崖顶塔院', at: [192, 70], r: 20, note: '3 波 16 只含 2 精英（千佛护法）；寺塔 + 塔基台远程位' },
  ],
  guards: [
    { id: 'G1', name: '河床伏兵', at: [208, 224], note: '跳鼠 ×2 + 火浣鼠，朝渡口来路' },
    { id: 'G2', name: '栈梯平台', at: STAIR_LANDING, note: '跳鼠 ×2 + 蝎卫，守两跑之间的平台' },
    { id: 'G3', name: '崖沿白塔', at: [262, 94], note: '蝎卫 ×2 + 跳鼠，守香道' },
    { id: 'G4', name: '遗骸守军', at: [230, 258], note: '5 只，调查遗骸时惊动（守藏宝）' },
    // 2026-12-01 补内容：③ 上到崖顶到 ④ 塔院原来 135 m 没有仗；玩法数据里没用上的「崖顶伏兵」放在崖顶香道的前半段（离 ④ 还有六七十米，高潮前的安静路段留着）
    { id: 'G5', name: '崖顶伏兵', at: [128, 88], note: '崖顶香道前半段：刚上崖顶、往塔院去的路上' },
  ],
  entries: [
    { id: 'N1', name: '崖沿跃下 · 落到西崖窟檐', at: onFace(4, 17, 5.5), mode: 'jump', from: onFace(4, 17, -2.5) },
    { id: 'N2', name: '宕泉河上游', at: [46, 240], mode: 'walk' },
    { id: 'N3', name: '白杨林后', at: [148, 296], mode: 'walk' },
    { id: 'N4', name: '窟檐西头 · 佛龛崖下', at: onFace(4, 8, 3.4), mode: 'walk' },
    { id: 'N5', name: '窟檐洞口（东）', at: onFace(8, 15, 2.6), mode: 'walk' },
    { id: 'N6', name: '寺塔上空飞临', at: [170, 36], mode: 'fly' },
    { id: 'N7', name: '窟檐跃下 · 落到崖脚', at: onFace(7, 14, GALLERY_DEPTH + 4.6), mode: 'jump', from: onFace(7, 14, GALLERY_DEPTH - 1.5) },
  ],
  caches: [
    { id: 'C1', name: '藏经洞', at: onFace(3, 6.5, 3.4), r: 10, note: '窟檐层最西头的洞门前，无守军，秘卷' },
    { id: 'C2', name: '河滩遗骸', at: [238, 266], r: 14, note: '南岸白杨林边，有守军，武器（保底精良）' },
  ],
  exit: { id: 'E', name: '出口祭坛', at: [305, 102] },
  routes: [
    {
      id: 'main', name: '登崖主线', kind: 'main',
      via: ['S', 'G1', '1', '2', STAIR_FOOT, 'G2', STAIR_HEAD, '3', RUBBLE[0], RUBBLE_TURN, RUBBLE_TOP, '4', 'G3', 'E'],
      note: '渡口 → 河洲 → 大佛窟前 → 木栈梯 → 窟檐层向西 → 西崖窟檐 → 碎石坡 → 崖顶塔院 → 沿崖沿白塔 → 出口',
    },
    { id: 'A', name: '东线：① → 之字石阶直上崖顶', kind: 'alt', via: ['1', ZIG[0], ZIG[2], ZIG[6], ZIG[10], ZIG[14], 'E'] },
    { id: 'B', name: '西线：河床 → 沙堆坡 → 窟檐层 → ③', kind: 'alt', via: ['S', [160, 196], DRIFT[0], DRIFT[1], '3'] },
    { id: 'C', name: '窟檐线：栈梯顶向东 → 九层楼前廊 → 东段窟檐 → 之字石阶上段', kind: 'alt', via: ['G2', STAIR_HEAD, [215, 114], onFace(7, 14, 8), ZIG[5], ZIG[10], 'E'] },
  ],
  sights: [
    { from: 'S', to: '九层楼', why: '出生第一眼看见九层楼' },
    { from: 'S', to: '寺塔', why: '出生第一眼看见崖顶寺塔' },
    { from: '1', to: '九层楼', why: '① 河洲看得见九层楼（下一处在它脚下）' },
    { from: '3', to: '九层楼', why: '③ 窟檐上回头看得见九层楼' },
    { from: RUBBLE_TOP, to: '寺塔', why: '碎石坡一上崖顶就看见寺塔' },
    { from: [232, 90], to: '出口祭坛', why: '出塔院东南豁口、绕过九层楼背后，就看得见出口祭坛' },
  ],
  views: [
    { name: 'concept', title: '概念图机位（自南向北斜俯瞰）', eye: [212, 150, 420], look: [212, 0, 150], fov: 36 },
  ],
};
