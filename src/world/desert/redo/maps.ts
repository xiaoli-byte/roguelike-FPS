import type { TerrainOp, V2 } from '../whitebox/types';
import type { AtmosphereProfile } from '../../Atmosphere';
import type { CloudSkyProfile } from '../../CloudSky';
import type { VolumeOverrides } from '../../../render/UrpVolume';
import type { DesertLayoutTuning, DesertLight } from '../spec';
import type { FarLook, FarRowSpec, FarVeil } from '../farLayer';

/**
 * 第一章重做：每张图编进游戏时、白盒以外要补的东西（白盒只管可玩区的版面）。
 * 图外一圈的地形怎么续、远景地标、白杨的叶色、沙暴从哪边来……都是构图概念图（docs/art/concepts/ch1-routes/views/）里定下来的。
 */
export interface FarLandmark {
  name: string;
  /** public/assets/props/<asset>.glb */
  asset: string;
  at: V2;
  /** 整体缩放 */
  scale: number;
  /** 俯视逆时针（度）；资产正面朝 +Z */
  yaw: number;
  /** 往地里埋多少米 */
  sink?: number;
  /** 脚下垫一座沙丘（半径、高）：远景地标坐在丘顶上 */
  mound?: { r: number; h: number };
}

export interface RedoMapConfig {
  /** 图外一圈（MARGIN 米）的地形：从图边的高度起，每 100 m 抬多少米、沙丘起伏多大 */
  margin: { rise: number; dunes: number };
  /** 远景地面的高度（缺省 = 图边一圈高度的中位数） */
  farBase?: number;
  /** 白杨叶色 */
  poplar?: 'green' | 'gold';
  /** 看得见走不到的远景地标（摆在图外，不进碰撞和导航） */
  far?: FarLandmark[];
  /**
   * 中景地形环（2026-11-30，「场景感觉很单薄」）：高度场外面（图外 120 m 以外）再往外 reach 米（缺省 480）的一圈真实地形——台地、沙山、雅丹，
   * 看得见走不到，不进碰撞和导航。以前这一圈是一张平的沙地，可玩区和 850 m 外的远景剪影之间什么都没有，地平线只有薄薄一条。
   * 用白盒同一套地形图章写（世界坐标，x / z 可以是负的或超出图幅）；高度从远景地面算起；材质缺省沙丘，台地写 rock。
   * 离高度场边 40 m 内、离外沿 80 m 内的高度会被收回到远景地面（接缝），大形摆在这两条线之间
   */
  outer?: { reach?: number; ops: TerrainOp[] };
  /** 周期沙暴：从哪个据点（白盒点位 id）、从哪边刮来（网页 XZ） */
  storm?: { site: string; from: V2; radius: number };
  /** 流沙（白盒里画成泥色圆斑的位置、半径） */
  quicksand?: { at: V2; r: number }[];
  /**
   * 石板铺地（矩形 [x0, z0, x1, z1]，网页 XZ；tile = 一张贴图盖多少米，缺省 4）：四层地形没有铺地层（土路层就是土路贴图），
   * 庭院 / 长廊底下另铺一张贴地面片（public/assets/desert/terrain/paving.webp）
   */
  paving?: { rect: [number, number, number, number]; tile?: number }[];
  /**
   * 这张图地形四层贴图的调色倍率 [饱和度, 明度]，乘在 runtime.ts 全章的 LAYER_TONE 上（不给 = 1）。
   * 验收清单第 10 条（配色）：某张图的地面比概念图艳 / 亮时在这儿单独压，不动别的图
   */
  layerTone?: Partial<Record<'sand' | 'gravel' | 'earth' | 'rock', [number, number]>>;
  /** 这张图自己的四层颜色倍率 [r, g, b]（乘在全章 LAYER_TINT 上），能挪色相 */
  layerTint?: Partial<Record<'sand' | 'gravel' | 'earth' | 'rock', [number, number, number]>>;
  /** 光影雾（level-art.md 第二步）：每张图一句话的氛围目标定光、天、雾、调色 */
  look?: RedoLook;
}

/**
 * 一张图的光影雾。太阳的方位 / 仰角取白盒（spec.sun，影子是构图的一部分），这里只给颜色和强度；
 * 其余照 DesertMapArt（src/world/desert/spec.ts）的字段：空气透视、云天、逆光光柱、逆光轮廓、调色（叠在 play.ts 的旧场景调色上）、雾带摆位。
 */
export interface RedoLook {
  light: Omit<DesertLight, 'sun'> & { sun: { color: [number, number, number]; intensity: number; shadowStrength?: number } };
  atmosphere?: Partial<AtmosphereProfile>;
  clouds?: Partial<CloudSkyProfile>;
  shafts?: { strength?: number; threshold?: number } | false;
  rimBack?: number;
  grade?: VolumeOverrides;
  layout?: DesertLayoutTuning;
  /** 地形暗部的色调（sRGB + 1，风格化地形的 shadowTint；缺省沙漠章的 [0.7, 0.64, 0.82]）：越低越深、越偏蓝紫越冷 */
  terrainShadow?: [number, number, number, number];
  /** 远景剪影环（farLayer.ts）：3–5 排沙丘 / 台地 / 雅丹一层层退进雾里；veils = 某个方向天际压着沙暴 / 浮尘 */
  far?: { rows: FarRowSpec[]; veils?: FarVeil[]; look?: Partial<FarLook> };
}

/**
 * 中景台地（outer 用）：沙裙（风积沙漫到崖脚）+ 一级低台 + 盖岩平顶，三个图章。r = 平顶的半轴 [沿 rot, 垂直]，h = 顶高（远景地面以上）。
 * 4 m 一格的网格上陡壁至少要占两格：flat 0.8 时崖带宽 = r × 0.2，r 的短轴别小于 26 m
 */
export const mesa = (at: V2, r: V2, h: number, rot = 0, bench = 0.5): TerrainOp[] => [
  { op: 'mound', at, r: [r[0] * 1.5, r[1] * 1.7], h: h * 0.28, rot, mat: 'dune' },
  { op: 'mound', at, r: [r[0] * 1.14, r[1] * 1.2], h: h * bench, rot, shape: 'mesa', flat: 0.86, mat: 'rock' },
  { op: 'mound', at, r, h, rot, shape: 'mesa', flat: 0.8, mat: 'rock' },
];
/** 中景沙山（outer 用）：一道大沙丘脊，落沙面在折线前进方向的 side 侧 */
export const sandRidge = (pts: V2[], h: number[], stoss: number, side: 1 | -1 = 1): TerrainOp => ({ op: 'ridge', pts, h, stoss, side, mat: 'dune' });

export const REDO_MAPS: Record<string, RedoMapConfig> = {
  '1-1': {
    margin: { rise: 5, dunes: 6 },
    // 中景（2026-11-30）：概念图每个机位的地平线上都压着几座长长的平顶台地（北、东北、东南），游戏里可玩区外面是一张平沙地。
    // 北：沙丘带后面再起一道沙垄 + 两座长台地；东北角一座；远景坐佛（283, −47）背后那一片（x 380–520、z −150…−300）留空，佛的剪影衬着天；
    // 东：太阳（方位 102°）两侧各一座逆光的孤台，中间留给朝阳和沙暴墙；南：冲沟对岸两片低台地；西：出生点背后的石山接着往外起
    outer: {
      ops: [
        { op: 'noise', amp: 16, scale: 120, seed: 31 },
        sandRidge([[-140, -196], [40, -176], [210, -192], [360, -172]], [12, 24, 16, 22], 64),
        ...mesa([30, -262], [130, 40], 70, 6),
        ...mesa([250, -330], [100, 46], 96, -5),
        ...mesa([640, -262], [110, 44], 80, 14),
        // 出生 / ① 望烽燧的视线延长线在 x 690 处落在 z 20–40：孤台收在它北边，烽燧和狼烟衬着亮天
        ...mesa([690, -76], [40, 62], 84, 8),
        ...mesa([650, 356], [34, 60], 54, -6),
        sandRidge([[610, 486], [470, 512], [300, 496], [120, 520], [-60, 500]], [10, 20, 14, 22, 12], 70),
        ...mesa([110, 596], [140, 44], 60, -4),
        ...mesa([420, 640], [110, 48], 78, 5),
        ...mesa([-262, 60], [50, 96], 76, 4),
        ...mesa([-280, 330], [58, 84], 58, -8),
      ],
    },
    far: [
      // 用户 2026-11-25 看旧 1-1：「这个佛像远景做的很不错」。照旧场景的构图：出生点左前方约 40°（北偏东），
      // 旧的是 244 m 外放大 2.2 倍；这里推到图外 330 m，放大 3 倍保持同样的视角大小，面朝古道
      { name: '远景坐佛', asset: 'SM_Tripo_DesertSeatedColossus', at: [283, -47], scale: 3, yaw: -50, sink: 2, mound: { r: 70, h: 10 } },
    ],
    storm: { site: '4', from: [1, 0], radius: 30 },
    // 配色复量（2026-11-29）：② 左手整面红砂岩崖被低角度的暖光再染一遍，全章岩层压到 0.6 以后这里仍有三分之一画面在点缀档——这张图的岩再压一档
    layerTone: { rock: [0.7, 1] },
    // 亮度 0.9 → 1、往橙挪一点（2026-11-29 自查）：② 矮丘让开主线后崖退到中景，量下来彩度已对上（0.32 / 概念图 0.34），
    // 但偏暗偏品红（亮度 0.26 / 0.34，色相 11 / 16）——彩度不动，只提亮、挪色相
    layerTint: { rock: [1, 1.06, 0.97] },
    // 破晓后一小时，迎着朝阳向东赶路：长影朝玩家倒过来，烽燧逆光成剪影，天在太阳那一侧最亮、发金，东边天际压着沙暴
    look: {
      light: {
        // 日光收一点橙（概念图里天和太阳是金的，地面还是灰褐）
        sun: { color: [1, 0.84, 0.6], intensity: 1.65, shadowStrength: 0.9 },
        // 高保真对照概念图「出生第一眼」（2026-11-27）：逆光的门框、营地在概念图里还看得出朱红和木色——背光面的环境光抬高；
        // 天顶是干净的蓝、地平线发金、低空一团团暖白的积云；空气比之前通透
        // 放大对比（2026-11-27）：逆光的木门框贴图本色 (151, 90, 68)，概念图里背光面还有 (94, 45, 33)，游戏里只剩三分之一——环境光（地面反光）再抬
        // 冷暖分离（2026-11-29，docs/art/stylized-level-art.md 2.3 / 七.1）：五张图环境光的地平线色红 × 0.9、蓝 × 1.2，地面反光红 × 0.82、蓝 × 1.25，
        // 天色略偏蓝——影子从暖灰挪向冷灰（量表影子 b* 11.7、冷暖分离 8.2，目标 ≤ 8 / ≥ 15）；强度不动（背光面别回到发黑）
        // 主光往金挪（1-1 / 1-2 / 1-3 / 1-4 的主光原来近白，亮处不够暖：只冷影子时冷暖分离反而 8.2 → 7.7）；1-A 原本就是金色
        ambient: { sky: [0.48, 0.6, 0.85], equator: [0.72, 0.63, 0.55], ground: [0.46, 0.4, 0.35], intensity: 2.1 },
        // 雾终点 520 → 700（2026-11-30）：中景台地离镜头 300–450 m，520 时七成化进雾里、只剩一道淡影；概念图的中景台地明暗分得清
        fog: { color: [0.9, 0.74, 0.56], start: 80, end: 700 },
        // 放大对比（2026-11-28）：五张图游戏里的天都比概念图暗 0.15–0.25（亮度），天提亮
        // 量色（2026-11-28）：天顶左概念图是蓝 (154, 170, 198)、彩度 0.28，游戏是灰紫 (169, 163, 167)、彩度 0.03；太阳旁概念图是饱和暖金（彩度 0.5–0.95），游戏发白 → 天顶加深加蓝、日晕加强偏金
        // 天顶加蓝反而更紫（色调映射把饱和的蓝往紫推，再叠上偏暖的白平衡）→ 往青里挪、曝光收一点
        sky: { top: [0.24, 0.56, 0.82], horizon: [1, 0.8, 0.56], bottom: [0.62, 0.48, 0.34], sun: [1, 0.78, 0.45], sharpness: 2.2, horizonGlow: 1, sunSize: 0.0012, sunHalo: 0.9, exposure: 1.3 },
      },
      atmosphere: { mistDensity: 0.0024, mistScaleHeight: 16, sunScatter: 0.55, airSkyBlend: 0.4, cloudShadow: 0.5 },
      // 概念图里是一团团暖白的积云（不是细丝）
      // 云量 0.1 → 0.2（2026-11-30）：天占画面上半，只有零星几朵时上半张图是空的；概念图是一片片被朝阳照亮的积云
      clouds: { low: 0.95, mid: 0.05, high: 0.08, height: 260, sunGlow: 0, white: 1, shade: 1.02, lit: 1.5, ember: [0.1, 0.05, 0], puff: 0.6, crisp: 0.15, bulk: 0.6, cover: 0.2, reach: 3.2, round: 1, lobe: 0.6, flat: 0.6 },
      shafts: { strength: 0.32 },
      rimBack: 1.3,
      // 远景：近排低沙丘，二排台地（太阳底下钉一座逆光方山），三排更高更淡的台地；东边天际压一道沙暴纱幕
      far: {
        rows: [
          // 2026-11-30 三排都加高（原来 18–36 / 40–85 / 75–140 m，在 850–1900 m 外只有 1–4°，地平线上薄薄一条）：最高一排到 6–7°
          { distance: 1100, height: [30, 60], kind: 'dunes', density: 0.5, aerial: 0.1 },
          { distance: 1450, height: [70, 135], kind: { mesas: 3, yardangs: 1 }, density: 0.45, aerial: 0.18, pins: [{ azimuth: 78, kind: 'mesas', height: 160, width: 1.4 }] },
          { distance: 2100, height: [130, 240], kind: 'mesas', density: 0.35, aerial: 0.3 },
        ],
        veils: [{ azimuth: 95, width: 40, amount: 0.55 }],
      },
      // 暗部抬一点、偏暖：逆光的门框 / 车 / 烽燧在概念图里是看得出颜色的暖褐，不是死黑的剪影
      grade: {
        // 调色回到接近原场景的偏冷（原值色温 −9.5、饱和度 −11）：做光影那一步改成了 +8 / +10，砾石贴图本色 (115, 93, 78) 进游戏被染成 (179, 112, 51)
        ColorAdjustments: { postExposure: -0.88, saturation: 0, contrast: 26 }, WhiteBalance: { temperature: -2, tint: 0 },
        // 高光偏暖（2026-11-29 自查）：概念图整张是晨光金调、太阳周围橙金，游戏里太阳和亮天是白的
        ShadowsMidtonesHighlights: { active: true, shadows: [0.97, 0.99, 1.08, 0.14], midtones: [1, 1, 1, 0], highlights: [1.08, 1, 0.84, 0], shadowsStart: 0, shadowsEnd: 0.16, highlightsStart: 0.6, highlightsEnd: 1 },
      },
    },
  },
  '1-2': {
    margin: { rise: 6, dunes: 7 }, quicksand: [{ at: [148, 97], r: 5 }, { at: [162, 96], r: 5.5 }, { at: [181, 100], r: 5 }],
    // 中景（2026-11-30）：迷城在图边戛然而止，外面是一张平沙毯。概念图里近处的雅丹岛后面是一层层退进暖雾的大台地——
    // 四面起一圈顺风（东西向）的大雅丹台地，越往外越高；正东出口方向（z 100–190）留一道天缝
    outer: {
      ops: [
        { op: 'noise', amp: 12, scale: 100, seed: 37 },
        ...mesa([40, -236], [120, 38], 50, 0),
        ...mesa([300, -262], [140, 44], 72, 4),
        ...mesa([620, -190], [96, 40], 60, -8),
        ...mesa([650, 30], [70, 34], 48, 6),
        ...mesa([690, 262], [100, 42], 76, -4),
        ...mesa([540, 520], [110, 40], 56, 5),
        ...mesa([140, 536], [130, 42], 60, -3),
        ...mesa([350, 596], [100, 40], 78, 3),
        ...mesa([-250, 30], [70, 36], 54, 5),
        ...mesa([-268, 262], [84, 40], 66, -6),
      ],
    },
    // 沙层压彩度、压亮度（2026-11-29 实测）：出生沙扇亮度 0.72 / 彩度 0.86、② 屋脊之海沙盆 0.65 / 0.60，概念图 0.55 / 0.54、0.49 / 0.35——
    // 太阳在前进方向右前方，朝东落下去的沙坡正对日光，亮成一片艳桃色
    layerTone: { sand: [0.62, 0.82], rock: [1, 0.86] },
    // 岩层压亮度、往红挪一点（2026-11-29 第二轮）：① 雅丹岛 L / S / 色相 0.55 / 0.33 / 22，概念图 0.46 / 0.29 / 19——一条条奶白相间的条纹面包
    layerTint: { rock: [1, 0.95, 0.93] },
    // 起风的上午，太阳在前进方向右前方：扬沙贴着河道往前流、逆光发亮，岩墙一面暖橙一面冷影，塔尖和岩拱是沙雾里的剪影
    look: {
      light: {
        sun: { color: [1, 0.83, 0.58], intensity: 1.72, shadowStrength: 0.8 },
        // 游戏内复核（2026-11-28）：白模回补换上的河口墩台、残墩在逆光里黑成剪影，概念图里背光面还透着浅黄夯土 → 环境光（沙地反光）抬高、偏暖
        ambient: { sky: [0.54, 0.6, 0.81], equator: [0.72, 0.66, 0.62], ground: [0.51, 0.47, 0.43], intensity: 1.8 },
        // 雾终点 320 → 430（2026-11-30）：中景台地离河道 250–380 m，320 时全化在雾里；起风的沙雾留在近处的低雾带（mistDensity）
        fog: { color: [0.88, 0.72, 0.54], start: 50, end: 430 },
        // 放大对比（2026-11-28）：概念图迎着太阳是一片暖奶油色的天（地平线 (234, 196, 167)），游戏里是淡紫灰 (179, 168, 172)、满天斑块云——
        // 天顶提亮往暖白里收，地平线和日晕加强
        sky: { top: [0.72, 0.74, 0.82], horizon: [1, 0.86, 0.7], bottom: [0.66, 0.52, 0.38], sun: [1, 0.9, 0.72], sharpness: 1.7, horizonGlow: 1.1, sunSize: 0.0012, sunHalo: 0.95, exposure: 1.32 },
      },
      atmosphere: { mistDensity: 0.003, mistScaleHeight: 22, sunScatter: 0.6, airDensity: 0.0006, airSkyBlend: 0.3 },
      // 概念图：左上是淡蓝天里一团团白积云，不是满天灰的薄云（云底系数 0.82 × 空气色把整片天压成了阴天）
      clouds: { low: 0.85, mid: 0.08, high: 0.16, height: 280, sunGlow: 0, white: 1, shade: 1.2, lit: 1.6, puff: 0.7, crisp: 0.15, bulk: 0.45, cover: 0.22, reach: 3, round: 1, lobe: 0.6, flat: 0.5 },
      shafts: { strength: 0.38 },
      rimBack: 1.2,
      // 远景：近排雅丹舰群，二排雅丹 + 台地，三排台地；太阳那一侧（右前方）压一层浮尘
      // 放大对比（2026-11-28）：概念图出生点望出去，近处雅丹岛后面是一层层退进暖雾的大台地；原来的高度全被近岛挡住——三排都加高
      far: {
        rows: [
          { distance: 850, height: [36, 64], kind: 'yardangs', density: 0.7, aerial: 0.12 },
          { distance: 1300, height: [70, 125], kind: { mesas: 2, yardangs: 2 }, density: 0.55, aerial: 0.22 },
          { distance: 2000, height: [110, 190], kind: 'mesas', density: 0.4, aerial: 0.34 },
        ],
        veils: [{ azimuth: 68, width: 55, amount: 0.4 }],
      },
      grade: { ColorAdjustments: { postExposure: -0.64, saturation: -6, contrast: 28 }, WhiteBalance: { temperature: 4, tint: 5 } },
    },
  },
  '1-3': {
    margin: { rise: 5, dunes: 8 },
    // 中景（2026-11-30）：城泡在沙海里——西北（上风向）压过来两道大沙山，落沙面朝城；南、东是赭红的台地（概念图 ① 右手一整面红崖）。
    // 出生丘顶望寺塔的视线延长线（380–450, 460–540）留空，塔尖衬着天
    outer: {
      ops: [
        { op: 'noise', amp: 14, scale: 110, seed: 41 },
        sandRidge([[-300, 360], [-210, 130], [-70, -60], [110, -210]], [26, 48, 40, 28], 96),
        sandRidge([[-80, -250], [130, -300], [350, -262], [540, -200]], [22, 38, 30, 24], 84),
        ...mesa([90, 566], [130, 44], 74, 4),
        ...mesa([-230, 520], [80, 40], 56, -10),
        ...mesa([650, 250], [44, 100], 92, 10),
        ...mesa([600, 540], [90, 42], 64, -20),
        ...mesa([660, -70], [84, 40], 60, 12),
      ],
    },
    // 配色复量（2026-11-29）：出生丘顶 / ① 的前景沙坡比概念图亮一大截（明度 68–71，概念图 53–54）——沙压暗一档
    layerTone: { sand: [0.92, 0.88] },
    // 午后高日：街巷里是又深又冷的影，沙瀑从墙头倾进城里发亮；寺塔始终立在天际线上
    look: {
      light: {
        sun: { color: [1, 0.85, 0.62], intensity: 1.9, shadowStrength: 1 },
        // 游戏内复核（2026-11-28）：① 的残门楼、② 的店铺楼朝镜头的立面是擦光 / 背光，环境光 0.8 下发黑成深褐；概念图里背光的立面
        // 还看得清浅黄夯土和壁画 → 环境光（天光 + 沙地反光）抬高、偏暖
        ambient: { sky: [0.5, 0.6, 0.85], equator: [0.67, 0.64, 0.62], ground: [0.48, 0.44, 0.41], intensity: 1.8 },
        fog: { color: [0.86, 0.78, 0.66], start: 80, end: 680 },
        // 放大对比（2026-11-28）：概念图是饱和的蓝天（天顶 (119, 166, 222)、地平线 (160, 198, 239)），游戏里暗而灰（亮度低 0.15–0.25、彩度只有一半）
        sky: { top: [0.3, 0.54, 0.92], horizon: [0.8, 0.88, 0.96], bottom: [0.6, 0.5, 0.4], sun: [1, 0.95, 0.82], sharpness: 2.6, horizonGlow: 0.5, sunSize: 0.0011, sunHalo: 0.5, exposure: 1.5 },
      },
      // 云影加重（缺省 0.38）：概念图出生第一眼的前景横着一大块云影，游戏里沙坡是一整片平光
      atmosphere: { mistDensity: 0.0022, mistScaleHeight: 20, sunScatter: 0.3, airSkyBlend: 0.6, cloudShadow: 0.6 },
      clouds: { low: 0.95, mid: 0.2, high: 0.3, height: 360, sunGlow: 0, white: 1, shade: 1.02, lit: 1.55, puff: 1, crisp: 0.35, bulk: 1, cover: 0.3, reach: 2.8, round: 1, lobe: 1, flat: 1 },
      rimBack: 0.4,
      // 远景：城泡在沙海里——近排、二排都是沙丘，最远一排台地
      far: {
        rows: [
          // 2026-11-30 三排加高（原来 22–44 / 40–85 / 80–150 m）
          { distance: 1080, height: [36, 70], kind: 'dunes', density: 0.7, aerial: 0.12 },
          { distance: 1500, height: [70, 140], kind: 'dunes', density: 0.55, aerial: 0.22 },
          { distance: 2200, height: [140, 250], kind: 'mesas', density: 0.3, aerial: 0.34 },
        ],
      },
      // 沙偏黄（色相 33°，概念图 26°）：色调往品红挪
      grade: { ColorAdjustments: { postExposure: -0.6, saturation: -2, contrast: 32 }, WhiteBalance: { temperature: -4, tint: 4 } },
    },
  },
  '1-4': {
    // 白杨：概念图 1-4 出生 / 首领进场里是偏橄榄的黄绿叶（2026-11-28 羽状叶片树冠做好后对照：'gold' 是饱和的金黄，'green' 那一档暖黄绿更接近）
    margin: { rise: 10, dunes: 10 }, poplar: 'green',
    // 中景（2026-11-30）：鸣沙山是一圈比碗沿高得多的大沙山。四面各一道 70–120 m 的大沙山脊，落沙面都朝碗里，从出生观景台望出去越过碗沿一层层压上来
    outer: {
      ops: [
        { op: 'noise', amp: 18, scale: 130, seed: 43 },
        sandRidge([[-230, -250], [30, -290], [290, -270], [540, -230]], [60, 104, 84, 70], 150),
        sandRidge([[610, -150], [668, 110], [610, 400]], [70, 116, 84], 140),
        sandRidge([[520, 560], [230, 610], [-80, 566]], [60, 96, 72], 140),
        sandRidge([[-270, 450], [-330, 170], [-250, -110]], [70, 108, 64], 140),
      ],
    },
    // 沙层压彩度、压亮度（2026-11-29 实测出生台）：碗底亮度 0.75 / 彩度 0.72、右手沙山 0.77 / 0.65，概念图 0.59 / 0.32、0.60 / 0.41——
    // 整个碗一片艳桃色，沙山和碗底分不开（同 1-2）
    layerTone: { sand: [0.6, 0.82] },
    // 月泉阁 · 长廊 · 门楼 · 庭院的平铺地（白模 poly 150–204 × 149.5–191，往里收 1 m 留在平地上）：概念图 exit 长廊下是灰褐大石板
    paving: [{ rect: [151, 150.5, 203, 190], tile: 4 }],
    // 烈日下的露天沙洼：四面刀刃脊的沙山一面亮一面暗，月牙泉是全画面唯一的冷色，影子就是掩体
    look: {
      light: {
        // 2026-12-09 氛围打磨：太阳强一点（颜色不往金挪：暗部抬升乘主光色，挪金了影子跟着变暖，泉心影子 b* 9.7 → 10.9）。
        // 方位 / 仰角不动——荫蔽点 H1–H6 是按它摆的玩法度量
        sun: { color: [1, 0.88, 0.68], intensity: 2.25, shadowStrength: 1 },
        // 放大对比（2026-11-28）：出口长廊檐下概念图还看得出朱红梁枋 (86, 40, 21)、铺地一半在日光里，游戏里檐下 (22, 11, 9) 近乎全黑；
        // 沙山背阳坡概念图是透着暖的淡紫褐 → 环境光（天光 + 沙地反光）抬高
        // 2026-12-09：2.2 把影子抬平了（泉心机位明度跨度 50.6，概念图 66.7），降一档；檐下不能回到全黑（复核出口长廊）
        ambient: { sky: [0.54, 0.64, 0.89], equator: [0.7, 0.66, 0.62], ground: [0.49, 0.46, 0.43], intensity: 1.85 },
        fog: { color: [0.94, 0.86, 0.72], start: 90, end: 600 },
        // 天：概念图天顶中间是干净的淡蓝 (189, 206, 234)、两侧和地平线近白 (236, 235, 240)，游戏里整片灰蓝 (130, 145, 174)
        sky: { top: [0.54, 0.71, 0.96], horizon: [1, 0.97, 0.93], bottom: [0.76, 0.64, 0.5], sun: [1, 0.97, 0.88], sharpness: 2.4, horizonGlow: 0.85, sunSize: 0.0012, sunHalo: 0.75, exposure: 1.55 },
      },
      // 迎着太阳那侧的雾发亮发暖（概念图地平线一层亮的暖霾）：sunScatter 0.25 → 0.45
      atmosphere: { mistDensity: 0.002, mistScaleHeight: 26, sunScatter: 0.45, airSkyBlend: 0.5 },
      // 概念图：蓝天上几团白积云（云底不再压成灰）
      // 2026-11-29 自查：出生机位左右天边几团灰紫的糊团（关掉扬沙还在 = 远处的低云，团底压平成云底色、贴着地平线）；
      // 概念图天边是一层亮的薄霾 + 远方台地，云只在上半边天 → 低云只画到 1.8 格、团底不压那么灰、云底提亮
      clouds: { low: 0.95, mid: 0.08, high: 0.15, height: 360, sunGlow: 0, white: 1, shade: 1.3, lit: 1.6, puff: 1, crisp: 0.35, bulk: 1, cover: 0.3, reach: 1.8, round: 1, lobe: 1, flat: 0.4 },
      shafts: false,
      rimBack: 0.3,
      // 沙山一面亮一面暗：背阳坡压深、偏冷（太阳也从 46° 压到 34°，和旱魃一阶段推到的 30° 接得上）
      // 背阳坡压深但不发紫（长廊铺地在阴影里一度显成紫灰）
      // 2026-12-09：再压深、偏冷一点（影子 b* 9.7 → 目标 ≤ 8）
      terrainShadow: [0.4, 0.52, 1, 1],
      // 远景：沙山外面一层层更远、更高的沙海（鸣沙山的大沙山相对高 100–250 m），最远一排台地。
      // 构成复核（2026-11-26）：50–180 m 时全被 30–44 m 的近环挡住，出生台上只看得见一道碗沿；现在从出生台望出去，远沙山一层层高出近环 1–5°
      far: {
        rows: [
          // 游戏内复核（2026-11-28）：140–290 m 时三排全被近环沙山 + 图外那圈地形挡住（出生台望出去环外只有天）；临时拉到 400–600 m 才露出来——
          // 照概念图一层层退远的沙山 + 地平线上的台地重定
          { distance: 950, height: [300, 400], kind: 'dunes', density: 0.85, aerial: 0.12 },
          { distance: 1500, height: [380, 500], kind: 'dunes', density: 0.65, aerial: 0.24 },
          // 2026-11-29 自查：台地为主时最远一排在出生台上看是两块平顶方块，很假 → 沙山为主、少量台地，空气透视加重
          { distance: 2300, height: [420, 560], kind: { dunes: 3, mesas: 1 }, density: 0.6, aerial: 0.5 },
        ],
        // 游戏内复核（2026-11-28）：出生观景台比碗底高得多，「相机升高往雾里推」把三排远景洗成一片白；概念图出生第一眼是一层层清楚的沙山 + 地平线上的台地
        look: { heightHaze: 0.1 },
      },
      grade: { ColorAdjustments: { postExposure: -0.66, saturation: -6, contrast: 30 }, WhiteBalance: { temperature: 1, tint: 4 } },
    },
  },
  '1-A': {
    margin: { rise: 4, dunes: 5 }, poplar: 'gold',
    // 中景（2026-11-30）：千佛崖只有 18 m 高，背后要有一级级更高的崖才撑得起「崖」。北：两级长台地（一级 70 m、后面一级 110 m）；
    // 东西：崖线顺着河往两头接出去的孤台；南：对岸沙垄后面一片低台地
    outer: {
      ops: [
        { op: 'noise', amp: 12, scale: 110, seed: 47 },
        ...mesa([230, -246], [300, 40], 72, 0),
        ...mesa([130, -356], [210, 46], 112, 3),
        ...mesa([650, 80], [44, 84], 58, 6),
        ...mesa([690, 330], [50, 70], 40, -8),
        ...mesa([-256, 60], [50, 96], 64, -4),
        ...mesa([-280, 330], [56, 70], 44, 6),
        sandRidge([[620, 500], [420, 520], [200, 500], [-40, 524]], [10, 18, 14, 16], 70),
        ...mesa([210, 610], [210, 44], 46, 2),
      ],
    },
    // 配色复量（2026-11-29）：河滩 / 窟前的地面被暖斜阳染成橙褐（平均彩度 24，概念图 16：灰褐砾石地衬着金崖）——砾石、土路再去饱和
    layerTone: { gravel: [0.7, 0.95], earth: [0.75, 0.95], rock: [1.1, 1.15] },
    // 岩层往金赭挪、提亮（2026-11-29 自查）：近处崖面游戏 L 0.39 / S 0.53 / 色相 22，概念图 0.57 / 0.44 / 28——千佛崖是被斜阳照亮的金赭砂岩，
    // 不是赭红；上一轮只加彩度（不挪色相）近处更红、条纹更硬，退回了。这次绿通道 × 1.12 挪色相、亮度 × 1.15
    layerTint: { rock: [1, 1.12, 1] },
    // 午后斜阳从西南照过来，把千佛崖照成一面金壁；崖脚的河床还在冷影里，寺塔的塔尖是全场最亮的一点
    look: {
      light: {
        // 2026-11-29 自查：概念图的千佛崖是被斜阳照亮的一面金壁，游戏里远处崖面发灰发粉 → 日光加强、更暖，低雾减薄
        sun: { color: [1, 0.78, 0.5], intensity: 2.05, shadowStrength: 0.95 },
        // 游戏内复核（2026-11-28）：背光的土坯殿、崖面阴影里黑成剪影，概念图背光面还透着暖色 → 环境光抬高、偏暖（同 1-2 / 1-3 / 1-4）
        ambient: { sky: [0.5, 0.58, 0.83], equator: [0.68, 0.64, 0.62], ground: [0.48, 0.44, 0.41], intensity: 1.8 },
        fog: { color: [0.86, 0.72, 0.58], start: 80, end: 680 },
        // 放大对比（2026-11-28）：五张图游戏里的天都比概念图暗 0.15–0.25（亮度），天提亮
        // 天顶往青里挪（2026-11-29 自查）：出调色（饱和 −8、色调 +3）后天是灰紫（色相 266、彩度 0.06），概念图 ① ② 的天是干净的蔚蓝（色相 220、彩度 0.35–0.45）
        sky: { top: [0.26, 0.56, 0.9], horizon: [0.96, 0.84, 0.7], bottom: [0.6, 0.48, 0.36], sun: [1, 0.86, 0.6], sharpness: 2.2, horizonGlow: 0.75, sunSize: 0.0012, sunHalo: 0.6, exposure: 1.45 },
      },
      atmosphere: { mistDensity: 0.0025, mistScaleHeight: 10, sunScatter: 0.5, airSkyBlend: 0.4 },
      // 2026-11-29 自查：① ② 机位仰头看，头顶是几大片灰白的、皱纸一样的扁云（鼓包噪声 + 团底灰紫占了大半）；概念图是一团团中小的积云，顶上被斜阳染成暖金、底是淡灰
      // → 团小一些（云量 0.28 → 0.2）、鼓包减弱、团底不压那么灰、亮面提亮
      clouds: { low: 0.95, mid: 0.2, high: 0.35, height: 360, sunGlow: 0, white: 1, shade: 1.2, lit: 1.6, puff: 1, crisp: 0.25, bulk: 1, cover: 0.2, reach: 3, round: 1, lobe: 0.7, flat: 0.5 },
      shafts: { strength: 0.28 },
      rimBack: 1,
      // 远景：崖顶后面（北）一层层更高的台地，崖才显得高；南边对岸低沙垄
      far: {
        rows: [
          // 构成复核（2026-11-26）：崖只有 18 m，出生点看过去是一条矮带——北边两排台地抬高，从河滩上看越过崖顶 + 后崖一层层露出来
          { distance: 1080, height: [100, 160], kind: 'mesas', density: 0.6, sectors: [[110, 250]], outside: 0.3, aerial: 0.14 },
          { distance: 1500, height: [150, 230], kind: 'mesas', density: 0.5, sectors: [[95, 265]], outside: 0.35, aerial: 0.24 },
          { distance: 2200, height: [160, 260], kind: { mesas: 3, dunes: 1 }, density: 0.35, aerial: 0.32 },
        ],
      },
      grade: { ColorAdjustments: { postExposure: -0.72, saturation: -8, contrast: 30 }, WhiteBalance: { temperature: -3, tint: 3 } },
    },
  },
};
