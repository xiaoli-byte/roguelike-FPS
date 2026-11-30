import type { V2, WbBlock, WhiteboxSpec } from '../types';

/**
 * 1-1 古道穿越戈壁 · 白盒（版面见 docs/art/concepts/ch1-routes/1-1_route_concept.jpg）。
 * 整片能走的戈壁盆地：西边两座石丘夹着驿站，汉长城自北向南横贯（主缺口 / 北豁口 / 南端绕河床三处能过），
 * 干河床从东北斜向西南（下沉的侧翼路），雅丹石阵在北、烽燧台地在全场最高处、驼队营地在东南沙洼，出口在东边两座沙丘的豁口。
 * 风从东北吹向西南：雅丹头朝东北、沙丘落沙面朝西南。
 *
 * 2026-11-28 白模回补（照 docs/art/concepts/ch1-routes/views/1-1_<机位>.jpg 逐机位放大对照）：深红褐的汉长城旧件换成浅黄夯土墙新件、
 * 细圆的旧烽燧换成方形夯土烽燧 + 台沿夯土墙、出生门内外的摊棚 / 残车挪到概念图的位置、① 的卧石换成土坯矮墙 / 残墩、
 * ② 东沿补营帐摊棚、③ 台脚补戍堡营房、④ 中间一道彩绘土坯矮墙、出口背后补一道远处的残墙；河床边立着的改成活白杨。
 */
const WIND_ROT = 215; // 雅丹长轴：头（迎风）在东北，尾拖向西南

// ───────────── 体块帮手 ─────────────
const r2 = (n: number): number => Math.round(n * 100) / 100;
let seq = 0;

/**
 * 白模回补用到的新件（Tripo 2026-11-28 发布，尺寸取 public/assets/manifest.json 的 bounds；assets.ts 重新生成前先写数字）。
 * 宽 × 高 × 深（m，正面朝 +Z）。
 */
const ADOBE_WALL = 'SM_Tripo_DesertAdobeWall'; //       浅黄夯土墙直段 4.5 × 2.9 × 1.83，两端平切可连排（墙头没有垛口）
const ADOBE_END = 'SM_Tripo_DesertAdobeWallEnd'; //     夯土墙断口 6.7 × 3.5 × 2.56：−X 头是整墙，+X 头台阶状塌下去露砖
const KEEP = 'SM_Tripo_DesertBeaconKeep'; //            方形夯土烽燧 10.42 × 16 × 8.68：收分、垛口、顶上两筐积薪，+Z 面画飞天
const LOW_WALL = 'SM_Tripo_DesertAdobeLowWall'; //      彩绘土坯矮墙 3.92 × 1.15 × 1.31（朱红波纹带，半身掩体）
const BASTION = 'SM_Tripo_DesertAdobeBastion'; //       夯土墩台 / 城墙角楼 10.76 × 13 × 7.7（垛口、壁画）
const RUIN_BLOCK = 'SM_Tripo_DesertAdobeRuinBlock'; //  土坯残墩 3.0 × 2.5 × 2.05（全身掩体；还没发布，尺寸照回补说明）

/**
 * 夯土墙一道（一个体块，件沿长向连排）：axis = 走向（'z' 南北 / 'x' 东西），露出 h 米；
 * sink = 往地里（台面里）埋多少（半埋成 1.1 m 的半身矮墙），top = 墙顶的绝对高度（台沿上的墙用）。厚度按件的比例 1.83 × 缩放。
 */
const adobeWall = (at: V2, len: number, h: number, axis: 'x' | 'z', o: { sink?: number; top?: number } = {}): WbBlock => {
  const d = r2(1.83 * (h + (o.sink ?? 0)) / 2.9);
  return {
    kind: 'box', at, size: axis === 'x' ? [len, d] : [d, len], ...(o.top !== undefined ? { top: o.top } : { h }),
    mat: 'earth', asset: ADOBE_WALL, ...(o.sink ? { sink: o.sink } : {}),
  };
};
/** 夯土墙断口：高 h，broken = 塌下去露砖的那头朝哪（件的 +X 头） */
const wallEnd = (at: V2, h: number, broken: 'n' | 's' | 'e' | 'w'): WbBlock => {
  const s = h / 3.5;
  return { kind: 'box', at, size: [r2(6.7 * s), r2(2.56 * s)], h, rot: { e: 0, n: 90, w: 180, s: -90 }[broken], mat: 'earth', asset: ADOBE_END };
};
/** 彩绘土坯矮墙：半身 1.1 m；len 给长了按 3.92 m 一段连排（一个体块） */
const lowWall = (at: V2, rot: number, len = 3.92): WbBlock => ({ kind: 'box', at, size: [len, 1.31], h: 1.1, rot, mat: 'earth', asset: LOW_WALL, sink: 0.05 });
/** 土坯残墩：全身，露出 h（≥ 2.2） */
const ruinBlock = (at: V2, rot: number, h = 2.5): WbBlock => ({ kind: 'box', at, size: [r2(3 * h / 2.5), r2(2.05 * h / 2.5)], h, rot, mat: 'earth', asset: RUIN_BLOCK });
/** 货摊 MarketStall（3.7 × 3.6 × 2.2）× s：柜台实心（半身）+ 篷布悬空（只画不挡路）；rot 的 +Z = 摊面朝向 */
const stall = (at: V2, rot: number, s = 1): WbBlock[] => {
  const name = `货摊${++seq}`, asset = 'SM_Tripo_DesertMarketStall';
  return [
    { name, asset, kind: 'box', at, size: [r2(3.7 * s), r2(1.4 * s)], h: 1.05, rot, mat: 'timber' },
    { name, asset, kind: 'box', at, size: [r2(3.7 * s), r2(2.2 * s)], h: r2(3.6 * s), rot, canopy: true, mat: 'roof' },
  ];
};
/** 驼队残车 CaravanWreck（3.79 × 1.82 × 4.03）：埋 0.75 m 是半身 */
const wreck = (at: V2, rot: number): WbBlock => ({ kind: 'box', at, size: [3.79, 4.03], h: 1.07, rot, mat: 'timber', asset: 'SM_Tripo_DesertCaravanWreck', sink: 0.75 });
/** 货堆 GoodsPile（1.68 × 1.6 × 1.28）：埋 0.5 m 是半身 */
const goods = (at: V2, rot: number): WbBlock => ({ kind: 'box', at, size: [1.7, 1.3], h: 1.1, rot, mat: 'timber', asset: 'SM_Tripo_DesertGoodsPile', sink: 0.5 });
/** 拒马 Barricade（4.77 × 1.2 × 1.18）：半身 */
const barricade = (at: V2, rot: number): WbBlock => ({ kind: 'box', at, size: [4.77, 1.18], h: 1.1, rot, mat: 'timber', asset: 'SM_Tripo_DesertBarricade', sink: 0.1 });
/** 火盆（概念图里是 1.3–1.5 m 的三脚火盆，件按高度等比缩放） */
const brazier = (at: V2, h = 1.4): WbBlock => ({ kind: 'cyl', at, size: [0.35, 0.35], h, mat: 'stone', asset: 'SM_Tripo_DesertBrazier' });
/**
 * 白杨（程序化的树，同 1-4）：细干实心（挡路）+ 柱状树冠悬空。构图概念图 ① 进场：干河床两岸立着的是成株的绿白杨（不是枯木），5–10 m，树冠瘦高。
 * base = 树脚下的地面高度（河床里 −1.4 ~ −1.6）。
 */
const NEED_POPLAR = '白杨：通直灰白树干 + 瘦高柱状树冠，黄绿叶，高 5–10 m（程序化的树，同 1-4）';
const poplar = (x: number, z: number, tall: number, base = 0): WbBlock[] => [
  { kind: 'cyl', at: [x, z], size: [0.3, 0.3], top: r2(base + tall - 1), mat: 'plant', needs: NEED_POPLAR },
  { kind: 'cyl', at: [x, z], size: [r2(Math.max(0.8, tall * 0.11)), r2(Math.max(0.8, tall * 0.11))], top: r2(base + tall), clear: r2(base + tall * 0.25), canopy: true, mat: 'plant', needs: NEED_POPLAR },
];
/** 歇山顶殿 BuriedRoofHall（6.48 × 5.5 × 3.7）× s 当营房：墙身实心 + 瓦顶悬空（同名同件） */
const hall = (at: V2, s: number, rot: number): WbBlock[] => {
  const name = `营房${++seq}`, asset = 'SM_Tripo_DesertBuriedRoofHall', size: V2 = [r2(6.48 * s), r2(3.7 * s)], h = r2(5.5 * s);
  return [
    { name, asset, kind: 'box', at, size, h: r2(h - 0.6), rot, mat: 'earth' },
    { name, asset, kind: 'box', at, size, h, rot, canopy: true, mat: 'roof' },
  ];
};

/**
 * ③ 烽燧台（x 267–303、z 110–146、台面 9 m）的台沿夯土女墙：AdobeWall 埋进台面 1.8 m、只露 1.1 m（半身：守台时能往台下打援军），
 * 墙脚往台里收 0.25 m（整段踩在 9 m 台面上，件不会被台沿斜坡拉长）。
 * 概念图「③ 进场」按现在的机位（站在 9 m 坡道顶段上）反算，左右两道台沿墙顶都只比台面高 1.1–1.3 m——是女墙，不是整墙。
 * 西坡道口留 z 130.5–141.5，东坡道口留 z 132 以南；南沿 x 293 以东不砌（东南角俯看 ④ 的视线）。
 */
const PARAPET_TOP = 9 + 1.1;
const W_IN = 267.25 + 0.915, N_IN = 110.25 + 0.915, S_IN = 145.75 - 0.915, E_IN = 302.75 - 0.915;
const parapet = (at: V2, len: number, axis: 'x' | 'z'): WbBlock => adobeWall(at, len, 1.1, axis, { top: PARAPET_TOP, sink: 1.8 });
const platformWalls = (): WbBlock[] => [
  parapet([W_IN, 120.38], 20.25, 'z'),
  parapet([W_IN, 143.63], 4.25, 'z'),
  parapet([281.04, S_IN], 23.92, 'x'),
  parapet([285.92, N_IN], 33.67, 'x'),
  parapet([E_IN, 122.04], 19.92, 'z'),
];

/** 出口背后（x 416，可玩区外）的一道远处残墙：概念图「出口」祭坛后面横着一线断续的低矮夯土残墙和残墩（墙露 1.2 m、墩 2 m） */
const farWall = (): WbBlock[] => [
  ruinBlock([416, 163.5], 90, 2),
  adobeWall([416.3, 171], 11, 1.2, 'z', { sink: 1.1 }),
  wallEnd([416.3, 178.3], 1.6, 's'),
  adobeWall([416.3, 189], 9, 1, 'z', { sink: 1.3 }),
  adobeWall([416.3, 205], 12, 1.2, 'z', { sink: 1.1 }),
  ruinBlock([416, 213.6], 90, 2.2),
  adobeWall([416.3, 222], 10, 1.1, 'z', { sink: 1.2 }),
  ruinBlock([416, 231], 90, 1.9),
];

export const WB_1_1: WhiteboxSpec = {
  id: '1-1',
  name: '古道穿越戈壁',
  motif: '开阔',
  mood: '破晓后一小时，迎着朝阳向东赶路：长影朝玩家倒过来，烽燧狼烟逆光直上，东边天际压着将来的沙暴。',
  size: [420, 320],
  sun: { azimuth: 102, elevation: 19 },
  wind: [-0.82, 0.57],
  terrain: [
    { op: 'base', h: 0, mat: 'gravel' },
    { op: 'noise', amp: 1.1, scale: 55, seed: 11, keep: [{ at: [118, 165], r: 26 }, { at: [185, 84], r: 22 }, { at: [330, 215], r: 24 }, { at: [30, 165], r: 16 }] },
    // 西：两座石丘夹出驿站所在的垭口
    { op: 'mound', at: [26, 104], r: [38, 32], h: 14, mat: 'rock' },
    { op: 'mound', at: [26, 230], r: [40, 36], h: 16, mat: 'rock' },
    // 北：沙丘带（落沙面朝南 = 朝盆地）
    { op: 'ridge', pts: [[36, 42], [95, 27], [150, 35], [205, 22], [262, 30], [318, 22], [374, 38]], h: [9, 16, 13, 18, 14, 17, 12], stoss: 34, side: 1, mat: 'dune' },
    // 东：两段沙丘，中间留出口的豁口
    { op: 'ridge', pts: [[386, 50], [404, 100], [397, 162]], h: [12, 17, 9], stoss: 28, side: 1, mat: 'dune' },
    { op: 'ridge', pts: [[402, 232], [396, 268], [378, 304]], h: [9, 14, 10], stoss: 28, side: 1, mat: 'dune' },
    // 南：戈壁尽头的冲沟陡坎（往下 9 m）
    { op: 'poly', pts: [[-10, 294], [430, 294], [430, 330], [-10, 330]], h: -9, edge: 4, mode: 'min', mat: 'rock' },
    // 干河床：自东北向西南，比两岸低 1.6 m
    { op: 'channel', pts: [[252, 94], [230, 116], [207, 140], [188, 166], [172, 194], [152, 222], [130, 246], [106, 268], [86, 290], [66, 318]], half: 7, h: -1.6, bank: 3, mat: 'mud' },
    // 古道过河的浅滩（两岸放缓）
    { op: 'ramp', pts: [[168, 164], [182, 164], [194, 160], [208, 156]], hs: [0, -1.4, -1.4, 0], half: 5, edge: 4, mat: 'road' },
    // ② 雅丹石阵：矮 / 中 / 高三座鲸背丘 + 矮丘的上顶沙坡。
    // 陡壁平顶（flat 0.82，同 1-2 的雅丹岛）：构成复核（2026-11-26）时圆鼓包把岩件整个吞掉，画面上只剩光滑的沙包；
    // 陡壁上的岩层纹自己就读成层层的雅丹崖，岩件只在顶上和两头露出来
    // 矮丘 3.5 → 6.5 m（2026-11-28 游戏内复核）：② 机位左手 12 m 处就是它，概念图那道层层红岩崖顶在仰角 25° 左右（约 7 m），3.5 m 读成一座圆鼓的矮丘
    // 矮丘往西挪 14 m、往南 3 m（2026-11-29 自查）：主线（G1 → ② 的最短路）从它东侧擦过，② 机位崖面贴脸 3–4 m、占半个画面；
    // 概念图那道红岩崖在路左手十几米外，崖脚和路之间是砾石和落石。挪 7 m 时最短路跟着贴过去，要让出 G1 → ② 的直线 10 m 以上
    { op: 'mound', at: [156, 101], r: [17, 7], h: 6.5, rot: WIND_ROT, shape: 'yardang', flat: 0.82, mat: 'rock', asset: 'SM_Tripo_DesertYardangSmall' },
    // 空间节奏：① 东北出口两座顺风的小雅丹夹出一条 12 m 宽的夹道（主线 108–126 m），出夹道是 G1 倒毙驼队、再往前是 ② 雅丹石阵；
    // 原来 ① → ② 是 190 m 的平段（开阔度一直 76–120 m）
    { op: 'mound', at: [143.6, 150], r: [12, 5], h: 5.5, rot: WIND_ROT, shape: 'yardang', flat: 0.82, mat: 'rock' },
    { op: 'mound', at: [128, 134.4], r: [12, 5], h: 5.5, rot: WIND_ROT, shape: 'yardang', flat: 0.82, mat: 'rock' },
    { op: 'mound', at: [193, 68], r: [21, 8], h: 6, rot: WIND_ROT, shape: 'yardang', flat: 0.82, mat: 'rock', asset: 'SM_Tripo_DesertYardangMedium' },
    { op: 'mound', at: [214, 50], r: [25, 9.5], h: 9, rot: WIND_ROT, shape: 'yardang', flat: 0.82, mat: 'rock', asset: 'SM_Tripo_DesertYardangMedium' },
    // 上顶坡用碎石（2026-11-28 游戏内复核）：原来是沙，mode max 把矮丘大半盖成沙色，② 机位顺着它看过去整座雅丹读成沙包；概念图是红岩崖 + 崖脚碎石
    // 上顶坡跟着加长（18 m 爬 6.2 m，约 19°），仍是 ② 俯射位的上去路；坡脚往西北偏，别挤窄主线（测试要求主线最窄 ≥ 4 m）
    { op: 'ramp', pts: [[136, 114], [152, 106]], hs: [0, 6.2], half: 3, edge: 3, mode: 'max', mat: 'gravel' },
    // ③ 烽燧台地：9 m 夯土台 + 东西两条夯土坡道（2026-11-27 照概念图从 6 m 抬到 9 m，坡 18–20°）+ 台后一座岩台地：出生点望过去烽燧立在台地上
    { op: 'poly', pts: [[267, 110], [303, 110], [303, 146], [267, 146]], h: 9, edge: 1.2, mode: 'max', mat: 'earth' },
    // 西坡道的坡顶多铺 3 m 平段伸进台面：原来 28 m 爬 9 m，最后一格和台面差 0.48 m（> 0.45 m 的迈步高度），探针和怪都上不去，主线被迫绕到东坡道
    { op: 'ramp', pts: [[239, 136], [267, 136], [270, 136]], hs: [0, 9, 9], half: 4.5, edge: 2, mode: 'max', mat: 'earth' },
    // 空间节奏（2026-11-29，docs/art/rhythm）：西坡道夹在两道土坎中间（比坡面高 3 m 左右），上坡时只看得见前方一条天；
    // 爬到顶豁然看到整个台面和烽燧（全场最高最开阔）——先收后放。北坎从 x 247 起，让出 ② 下来沿 x 240 拐进坡道的路
    { op: 'ramp', pts: [[247, 126.5], [267, 126.5]], hs: [5.5, 12], half: 2, edge: 3, mode: 'max', mat: 'earth' },
    { op: 'ramp', pts: [[238, 145.5], [267, 145.5]], hs: [3.5, 12], half: 2, edge: 3, mode: 'max', mat: 'earth' },
    // 坡道前的拐角（② 下来沿 x 240 往南）两侧各一小段 3 m 土坎，打断 ② → 坡脚 135 m 的平段；只收十几米，别把整段做成走廊（开放式关卡）
    { op: 'ramp', pts: [[232.5, 117], [232.5, 131]], hs: [3, 3.2], half: 2, edge: 3, mode: 'max', mat: 'earth' },
    { op: 'ramp', pts: [[247.5, 113], [247.5, 124]], hs: [3, 5], half: 2, edge: 3, mode: 'max', mat: 'earth' },
    // 东坡道顶多铺一段平台伸出台沿（2026-12-01）：坡道是斜着接台面的，原来只有坡顶北半边和台面齐平，南半边沿台沿越往南越低（差到 1 m 多）、
    // 迈不上去——原尺寸下净宽正好卡在 4 m，地图压小以后坡变陡就只剩 2 m。平台段把整个坡宽都接平
    { op: 'ramp', pts: [[299, 136.55], [305.5, 139.7], [331, 152]], hs: [9, 9, 0], half: 4.5, edge: 2, mode: 'max', mat: 'earth' },
    // 台后的岩台地：在出生点 → 烽燧的视线延长线上、图的东沿（离烽燧 100 m），出生点望过去烽燧立在它前面；从 ③ 看它退在远处，不压台面
    { op: 'mound', at: [377, 101], r: [30, 16], h: 21, rot: 10, shape: 'mesa', flat: 0.76, mat: 'rock' },
    // ④ 驼队残骸营地：沙洼（−2.5 m），南、东有沙丘围着
    // 营地沙洼的底是砾石（概念图 ④：深色砾石地上的营地；亮黄的沙只在南边的沙丘上）
    { op: 'disc', at: [330, 215], r: 30, h: -2.5, edge: 16, mode: 'min', mat: 'gravel' },
    // 空间节奏：下了 ③ 东坡道，两座沙丘夹出一道 10 m 宽、20 m 长的沙沟（眼高处约 15 m），出沟是 G3 戍卒残营、再往前是 ④ 营地沙洼
    { op: 'mound', at: [317, 162], r: [10, 6.5], h: 6, rot: 90, mat: 'dune' },
    { op: 'mound', at: [339, 162], r: [10, 6.5], h: 6, rot: 90, mat: 'dune' },
    { op: 'ridge', pts: [[286, 250], [316, 262], [350, 258], [374, 242]], h: [3, 6, 5, 3], stoss: 16, side: 1, mat: 'dune' },
    // 南戈壁的孤岩（商队遗货藏在背风面）
    { op: 'mound', at: [204, 246], r: [17, 8], h: 6, rot: WIND_ROT, shape: 'yardang', flat: 0.82, mat: 'rock', asset: 'SM_Tripo_DesertYardangSmall' },
    // 古道
    { op: 'paint', mat: 'road', half: 3.5, pts: [[8, 165], [84, 165], [118, 165], [168, 164]] },
    { op: 'paint', mat: 'road', half: 3.5, pts: [[208, 156], [240, 138]] },
    { op: 'paint', mat: 'road', half: 3.5, pts: [[331, 152], [330, 190], [334, 215], [368, 206], [400, 196]] },
  ],
  blocks: [
    // 体块尺寸照已有资产的实际尺寸（assets.ts）：asset = 换正式件时用哪件，sink = 埋进地里几米，needs = 现有资产里没有、要新做的
    // 驿站废墟：驿站残墙连排（北 3 段；南 2 段缩到 2.6 m）、残屋、残门（旧套件的门，门洞框住长城缺口和远处的狼烟）
    { kind: 'box', at: [22, 150], size: [14.6, 1], h: 3.2, mat: 'earth', asset: 'SM_Tripo_DesertPosthouseWall' },
    { kind: 'box', at: [20, 180], size: [9.7, 1], h: 2.6, mat: 'earth', asset: 'SM_Tripo_DesertPosthouseWall' },
    { kind: 'box', at: [12, 141], size: [4.8, 1.6], h: 4.3, rot: 20, mat: 'earth', asset: 'SM_Env_DesertRuin' },
    // 驿站木门框（Tripo 件 SM_Tripo_DesertTimberGate，2026-11-27 照概念图「出生第一眼」换掉旧的黑石门框）：9.4 × 6.8 × 2.8，正面朝西对着出生点；
    // 两根褪色朱红方木柱立在石础上（础 1.5 m 宽），门洞 6.4 × 5 m，双层门楣，北端伸出旗杆（挂幡是特效）
    { name: '驿站残门', kind: 'box', at: [42, 161.05], size: [1.5, 1.5], h: 6, rot: 180, mat: 'timber', asset: 'SM_Tripo_DesertTimberGate' },
    { name: '驿站残门', kind: 'box', at: [42, 168.95], size: [1.5, 1.5], h: 6, rot: 180, mat: 'timber', asset: 'SM_Tripo_DesertTimberGate' },
    { name: '驿站残门', kind: 'box', at: [42, 165], size: [2.8, 9.4], top: 6.8, clear: 5, rot: 180, canopy: true, mat: 'timber', landmark: '驿站残门', asset: 'SM_Tripo_DesertTimberGate' },
    // 门两侧的营地（概念图「出生第一眼」放大对照，2026-11-28 挪到概念图的屏幕位置）：
    // 门北紧挨北门柱一组——左边一辆半埋的残车、草垛货堆、带篷的货摊（摊面朝西对着出生点）、门柱旁一个三脚火盆、北门柱后面一架拒马；
    // 门南只有一辆散架的车 + 陶罐（原来门南远处的两辆车、拒马在概念图里是空地）
    ...stall([46.5, 152.5], -90),
    wreck([44, 149.8], 75),
    goods([44.4, 153.2], -10),
    brazier([42.6, 157.6]),
    barricade([48, 159.2], 75),
    wreck([44.5, 178.2], -20),
    { kind: 'cyl', at: [46.4, 180.9], size: [0.45, 0.45], h: 0.84, mat: 'stone', asset: 'SM_Prop_DesertUrns' },
    { kind: 'cyl', at: [47.4, 181.6], size: [0.45, 0.45], h: 0.84, mat: 'stone', asset: 'SM_Prop_DesertUrns' },
    // 汉长城 → 浅黄夯土墙（AdobeWall 4.5 × 2.9 × 1.83 连排，按墙高整体放大、厚度跟着放大）：北段 4.5 m → 角楼墩台 → 北豁口 → 中段 4 m →
    // 主缺口 12 m（两侧夯土断口，塌下去露砖的一头朝缺口）→ 南段 3.8 m，南端埋进干河床。出生第一眼：门洞两侧望出去是连续的夯土墙，墙顶线和概念图对齐
    adobeWall([86, 70.25], 44.5, 4.5, 'z'),
    // 角楼（出生第一眼最左沿、墙后探出的垛口墩台）：夯土墩台 ×0.46（4.95 × 6 × 3.54），正面（壁画）朝西
    { kind: 'box', at: [86, 95], size: [4.95, 3.54], h: 6, rot: -90, mat: 'earth', landmark: '长城角楼', asset: BASTION },
    // 北豁口南侧的第二座墩台（同件 ×0.4 = 4.3 × 5.2 × 3.08）：出生第一眼最左沿那座「墙后探出的垛口墩台」在 z ≈ 102–107 的方位上（角楼本身出了画框）；
    // 再往北会把北豁口（侧翼 A 的必经点 (86, 104)）堵窄，收在 z 106.25 以南
    { kind: 'box', at: [84.5, 108.4], size: [4.3, 3.08], h: 5.2, rot: -90, mat: 'earth', asset: BASTION },
    adobeWall([84, 131], 40.68, 4, 'z'),
    wallEnd([84, 155.17], 4, 's'),
    wallEnd([83, 174.64], 3.8, 'n'),
    adobeWall([83, 212.64], 68.72, 3.8, 'z'),
    adobeWall([82, 250], 5.43, 1.8, 'z', { sink: 1.7 }),
    // 空间节奏：主缺口做成关口门道——缺口两侧各接一道东西向的夯土墙（14 m 长、4.5 m 高），门道净宽约 8 m；
    // 出生 → 门道是一段收（开阔度从 60 m 掉到 10 m 上下），出门道 ① 砾石滩一下子放开，迎面正对 ③ 烽燧的狼烟
    adobeWall([84, 159.6], 14, 4.5, 'x'),
    adobeWall([84, 170.4], 14, 4.5, 'x'),
    // 缺口两侧的半埋矮墙（半身掩体：夯土墙直段埋下去 1.8 m，露 1.1 m）
    adobeWall([91, 153], 4.5, 1.1, 'x', { sink: 1.8 }),
    adobeWall([93, 178], 4.5, 1.1, 'z', { sink: 1.8 }),
    // ① 黑戈壁砾石滩（概念图「① 进场」放大对照）：白模里的卧石 / 砂岩在概念图里全是夯土块——
    // 左前方一段彩绘土坯矮墙（半身）+ 搭在它西头的小篷摊（货摊 ×0.6，2.2 m 高）、残车、火盆、拒马（一组驿路残营，离 ① 中心 15–25 m）；
    // 路右一座土坯残墩、路中远处一座残墩（全身）；其余三处卧石换成土坯矮墙（半身）
    lowWall([110, 146.2], -52),
    ...stall([110, 142.9], -53, 0.6),
    wreck([107, 143.5], 0),
    brazier([110.6, 149.8]),
    barricade([113, 150.5], -50),
    ruinBlock([110, 182], 55),
    ruinBlock([140, 166], 90, 2.6),
    lowWall([132, 152], -74),
    lowWall([131, 178], 74),
    lowWall([126, 182], 67),
    // ② 雅丹石阵：倒伏石柱（残柱件埋 0.5 m）、土坯矮墙、压低的卧石
    { kind: 'box', at: [180, 90], size: [4.2, 3.4], h: 1.05, rot: 30, mat: 'stone', asset: 'SM_Tripo_DesertColumnRuin', sink: 0.5 },
    lowWall([194, 86], -47),
    { kind: 'box', at: [176, 76], size: [3.65, 1.9], h: 1.0, rot: 50, mat: 'rock', asset: 'SM_Tripo_DesertLowRockA' },
    // 矮雅丹东头崖脚的落石（2026-11-28：概念图 ② 红岩崖脚下散着崩下来的岩块；崖脚朝 ② 机位那段是上顶坡，落石只能放东头、主线左侧 4 m 以外）
    { kind: 'box', at: [161.6, 95.6], size: [3.38, 2.54], h: 1.1, rot: 35, mat: 'rock', asset: 'SM_Env_DesertSandstone', sink: 1.78 },
    { kind: 'box', at: [158.6, 96.2], size: [1.78, 1.59], h: 1.2, rot: -20, mat: 'rock', asset: 'SM_Tripo_DesertLowRockB' },
    { kind: 'box', at: [157.2, 93.4], size: [3.65, 1.89], h: 1.0, rot: 70, mat: 'rock', asset: 'SM_Tripo_DesertLowRockA' },
    // ② 东南沿的一处驿卒营帐（概念图「② 进场」右沿：带篷的货摊、旗杆、残车、远一点一个火盆）：离 ② 中心 ≥ 17 m，主线从残车西边 4 m 外过
    ...stall([187.3, 105.8], -77, 0.65),
    wreck([184.4, 105.2], 15),
    brazier([190.6, 100.2]),
    // ③ 烽燧 → 方形夯土烽燧 BeaconKeep（16 m × 1.1875 = 19 m，立在 9 m 台上，顶 28 m；占地 12.37 × 10.31），飞天壁画那面朝西（出生 / ① / 西坡道都看得见）。
    // 往西北挪 2 m：离 ③ 中心最近 8.3 m（旧烽燧 8.1 m），台中间留干净。构成复核（2026-11-26）：烽燧要 19 m 才压得住全图的方向感
    { kind: 'box', at: [275.5, 118.5], size: [12.37, 10.31], top: 28, rot: -90, mat: 'earth', landmark: '烽燧', asset: KEEP },
    ...platformWalls(),
    { kind: 'box', at: [292, 128], size: [2, 2], top: 11.2, mat: 'timber', asset: 'SM_Tripo_DesertBrushwoodPile' },
    { kind: 'box', at: [284, 138], size: [2, 2], top: 11.2, mat: 'timber', asset: 'SM_Tripo_DesertBrushwoodPile' },
    // ③ 台脚的戍堡营房（概念图「① 进场」：烽燧台西脚下一排灰瓦歇山顶营房，朱柱檐廊朝西）：歇山顶殿 ×1.3 两座连排（8.4 × 7.2 × 4.8），
    // 离台西壁 5 m、南到西坡道口北 5 m（站在西坡道上进 ③ 时它在画框外，不挡「③ 进场」的台沿墙）
    ...hall([258.5, 113.5], 1.3, -90),
    ...hall([258.5, 122.2], 1.3, -90),
    // ④ 驼队残骸营地：残车 ×2、货堆（埋 0.5 m 成半身）、货摊（柜台 + 篷）、驼骨
    { kind: 'box', at: [318, 208], size: [3.8, 4], h: 1.8, rot: 20, mat: 'timber', asset: 'SM_Tripo_DesertCaravanWreck' },
    { kind: 'box', at: [342, 223], size: [3.8, 4], h: 1.8, rot: -35, mat: 'timber', asset: 'SM_Tripo_DesertCaravanWreck' },
    { kind: 'box', at: [326, 227], size: [1.7, 1.3], h: 1.1, rot: 10, mat: 'timber', asset: 'SM_Tripo_DesertGoodsPile', sink: 0.5 },
    { kind: 'box', at: [328.2, 228.4], size: [1.7, 1.3], h: 1.1, rot: 70, mat: 'timber', asset: 'SM_Tripo_DesertGoodsPile', sink: 0.5 },
    { kind: 'box', at: [337, 203], size: [1.7, 1.3], h: 1.1, mat: 'timber', asset: 'SM_Tripo_DesertGoodsPile', sink: 0.5 },
    ...stall([347, 211], 90),
    { kind: 'box', at: [330, 234], size: [2.7, 1.8], h: 1.0, rot: 30, mat: 'stone', asset: 'SM_Tripo_DesertCamelSkeleton' },
    // ④ 进场（概念图放大对照）：营地前沿横在进场路正前方 10 m 的一道彩绘土坯矮墙（6 m，两段连排，半身；原来的拒马位置往进场方向挪 3 m），
    // 主线照概念图从它东头绕过去；矮墙西头外一辆半埋残车 + 草垛；东侧一架拒马、一辆半埋残车、一个火盆；
    // 矮墙后面（营地南沿，离中心 13 m）一座放大 1.3 倍的大篷货摊（原「货摊2」挪过来）
    lowWall([323.5, 192.8], 11, 6),
    wreck([317.5, 198.5], 60),
    goods([318.6, 195.4], 5),
    barricade([339.5, 200.8], -81),
    wreck([348.3, 205.1], -20),
    brazier([333.8, 201.9]),
    ...stall([323.5, 226.5], 175, 1.3),
    // ④ 营地南沿（构成复核 2026-11-26）：从北边进场看过去营地后面只有一道空沙丘线——补一处塌了一角的驿站院墙当背景块面（全身掩体），
    // 西南角残屋、一辆整车、红柳收边；营地中心 12 m 内不加东西（交战区留干净）
    { kind: 'box', at: [322, 243], size: [14.6, 1], h: 3.2, rot: -8, mat: 'earth', asset: 'SM_Tripo_DesertPosthouseWall' },
    { kind: 'box', at: [305.5, 233], size: [9.7, 1], h: 2.6, rot: 75, mat: 'earth', asset: 'SM_Tripo_DesertPosthouseWall' },
    { kind: 'box', at: [310, 240.5], size: [4.8, 1.6], h: 4.3, rot: -20, mat: 'earth', asset: 'SM_Env_DesertRuin' },
    { kind: 'box', at: [354, 233], size: [4.93, 5.24], h: 2.37, rot: 55, mat: 'timber', asset: 'SM_Tripo_DesertCaravanWreck' },
    { kind: 'cyl', at: [298, 213], size: [1.3, 1.3], h: 3.4, mat: 'plant', asset: 'SM_Env_DesertTamarisk' },
    { kind: 'cyl', at: [362, 244], size: [1.3, 1.3], h: 3.4, mat: 'plant', asset: 'SM_Env_DesertTamarisk' },
    { kind: 'cyl', at: [337, 247], size: [1.3, 1.3], h: 3, mat: 'plant', asset: 'SM_Env_DesertTamarisk' },
    // 驼队帐篷（Tripo 件，2026-11-27）：南沿一顶门朝北对着营地、东边一顶门朝西；全身掩体
    { name: '帐篷1', kind: 'box', at: [334, 238.5], size: [5.2, 3.8], h: 2.8, rot: 175, mat: 'timber', asset: 'SM_Tripo_DesertCaravanTent' },
    { name: '帐篷2', kind: 'box', at: [356, 214], size: [5.2, 3.8], h: 2.8, rot: -100, mat: 'timber', asset: 'SM_Tripo_DesertCaravanTent' },
    // 出口祭坛（传送门件，门面朝西对着来路）
    { kind: 'box', at: [405, 196], size: [3.3, 9.7], h: 11, mat: 'stone', landmark: '出口祭坛', asset: 'SM_Tripo_DesertPortalShrine' },
    // 驻守点的摆件：倒毙驼队（残车）、戍卒残营（拒马 + 火盆）
    { kind: 'box', at: [158, 122], size: [3.8, 4], h: 1.8, rot: 60, mat: 'timber', asset: 'SM_Tripo_DesertCaravanWreck' },
    // 戍卒残营挪到烽燧东坡道的坡脚东侧（2026-11-29 遭遇节奏）：原来在沙沟出口，离 ④ 只有 18 m，高潮战前没有喘气；
    // 现在下坡道先打这一小仗，再安静地走过沙沟，出沟看见 ④ 营地——戍卒守在烽燧坡下也更合理
    { kind: 'box', at: [340.5, 151], size: [4.8, 1.2], h: 1.2, rot: 80, mat: 'timber', asset: 'SM_Tripo_DesertBarricade' },
    { kind: 'cyl', at: [348, 140], size: [0.65, 0.65], h: 2.4, mat: 'stone', asset: 'SM_Tripo_DesertBrazier' },
    // 藏宝：戍卒窖藏（角楼背后的宝藏堆）、商队遗货（孤岩背风面的宝藏堆 + 货堆）
    { kind: 'box', at: [96, 91], size: [2.6, 1.9], h: 1.8, mat: 'timber', asset: 'SM_Tripo_DesertTreasureHoard' },
    { kind: 'box', at: [212, 257], size: [2.6, 1.9], h: 1.8, rot: 20, mat: 'timber', asset: 'SM_Tripo_DesertTreasureHoard' },
    { kind: 'box', at: [208, 259], size: [1.7, 1.3], h: 1.1, rot: -20, mat: 'timber', asset: 'SM_Tripo_DesertGoodsPile', sink: 0.5 },
    // 干河床两岸的树：枯胡杨（Tripo 件，2026-11-27；圆柱只挡树干，件按高度等比缩放）只留两棵；
    // 概念图「① 进场」里 ① 望出去河床边四处立的是成株的绿白杨（9.5 / 5 ×2 / 8.8 / 6.8 m），换成程序化白杨
    ...poplar(222, 108, 9.5, -0.2),
    { kind: 'cyl', at: [214, 146], size: [0.5, 0.5], h: 6, rot: -60, mat: 'plant', asset: 'SM_Tripo_DesertDeadPoplar' },
    ...poplar(176, 172, 6.5, -1.4),
    ...poplar(177.5, 175.5, 6, -1.6),
    ...poplar(182, 206, 8.8),
    ...poplar(140, 222, 6.8, -0.5),
    { kind: 'cyl', at: [138, 256], size: [0.5, 0.5], h: 5, rot: -20, mat: 'plant', asset: 'SM_Tripo_DesertDeadPoplar' },
    ...farWall(),
  ],
  play: [[6, 148], [46, 132], [66, 60], [96, 34], [150, 40], [205, 28], [262, 36], [318, 28], [372, 42], [394, 70], [410, 110], [406, 164],
    [412, 196], [408, 236], [400, 270], [384, 290], [350, 290], [250, 290], [150, 290], [96, 290], [72, 300], [60, 262], [52, 206], [6, 184]],
  spawn: { id: 'S', name: '出生 · 驿站残门', at: [30, 165], yaw: 90 },
  strongholds: [
    { id: '1', name: '黑戈壁砾石滩', at: [118, 165], r: 28, note: '入口战 6 只：跳鼠 ×4 + 蝎卫 ×2' },
    { id: '2', name: '雅丹石阵', at: [185, 84], r: 28, note: '2 波 8 只：蜃楼蟾 ×2、跳鼠 ×5、沙魇 ×1；矮丘可上顶俯射' },
    { id: '3', name: '烽燧台地', at: [287, 130], r: 28, note: '2 波 6 只：镇墓兽冲坡 + 邪飞天，台下援军；② ③ 先后不限' },
    { id: '4', name: '驼队残骸营地', at: [330, 215], r: 28, note: '2 波 12 只含 2 精英；周期沙暴从东边来；要先清 ② ③' },
  ],
  guards: [
    { id: 'G1', name: '倒毙驼队', at: [152, 126], note: '跳鼠 ×3 + 蝎卫' },
    { id: 'G2', name: '河源沙洲', at: [240, 104], note: '蜃楼蟾 + 跳鼠 ×3' },
    { id: 'G3', name: '戍卒残营', at: [342, 145], note: '火浣鼠 ×2 + 跳鼠 ×2 + 蝎卫（烽燧东坡脚；打完安静走过沙沟再进 ④）' },
    { id: 'G4', name: '商队遗货守军', at: [218, 262], note: '跳鼠 ×2 + 蝎卫（守藏宝）' },
    // 2026-12-01 补内容：玩法数据里还有一份没用上的小遭遇，放在干河床东岸（侧翼古道线过浅滩的地方）——走侧翼也有仗打
    { id: 'G5', name: '河床东岸 · 伏沙', at: [206, 178], note: '侧翼古道线：过了浅滩，河床东岸的沙里埋着伏兵' },
  ],
  entries: [
    { id: 'N1', name: '北沙丘背后（西）', at: [128, 56], mode: 'walk' },
    { id: 'N2', name: '北沙丘背后（东）', at: [258, 54], mode: 'walk' },
    { id: 'N3', name: '雅丹高丘跃下', at: [223, 62], mode: 'jump', from: [217, 55] },
    { id: 'N4', name: '营地东侧 · 沙暴来向', at: [372, 204], mode: 'walk' },
    { id: 'N5', name: '干河床下游', at: [104, 270], mode: 'walk' },
    { id: 'N6', name: '南冲沟沿', at: [272, 280], mode: 'walk' },
  ],
  caches: [
    { id: 'C1', name: '戍卒窖藏', at: [94, 92], r: 14, note: '长城角楼背后，无守军，金币' },
    { id: 'C2', name: '商队遗货', at: [212, 260], r: 14, note: '孤岩背风面，有守军，武器 +1' },
  ],
  exit: { id: 'E', name: '出口祭坛', at: [398, 196] },
  routes: [
    { id: 'main', name: '古道主线', kind: 'main', via: ['S', [84, 165], '1', 'G1', '2', 'G2', [240, 136], '3', [331, 152], 'G3', [328, 157], '4', 'E'] },
    { id: 'A', name: '北线：长城北豁口 → 戍卒窖藏 → ②', kind: 'alt', via: ['S', [72, 104], [86, 104], 'C1', '2'] },
    { id: 'B', name: '南线：绕长城南端下河床 → 商队遗货 → ④', kind: 'alt', via: ['1', [96, 230], [112, 262], 'C2', '4'] },
    { id: 'C', name: '古道线：浅滩 → 烽燧西坡道（先打 ③）', kind: 'alt', via: ['1', [188, 163], [240, 136], '3'] },
  ],
  sights: [
    { from: 'S', to: '烽燧', why: '出生第一眼就看见烽燧' },
    { from: '1', to: '烽燧', why: '① 看得见烽燧' },
    { from: '2', to: '烽燧', why: '② 看得见烽燧' },
    { from: [299, 140], to: '4', why: '烽燧台东南角（东坡道口）俯看 ④ 营地' },
    { from: '4', to: '出口祭坛', why: '④ 看得见出口' },
  ],
  views: [
    { name: 'concept', title: '概念图机位（自南向北斜俯瞰）', eye: [210, 205, 520], look: [210, 0, 150], fov: 36 },
  ],
};
