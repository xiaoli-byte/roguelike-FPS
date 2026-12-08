import { BANNER_COLORS } from '../banners';
import type { V2 } from '../whitebox/types';
import type { RedoFx } from './fx';

/**
 * 第一章重做版每张图的特效（fx.ts 摆、挂）。坐标都是白盒 / 场景坐标（x 向东、z 向南）。
 * 原则（level-art.md「特效」、composition.md 8.2–8.3）：环境特效低对比、慢、个头大、数量少，不进交战区、不抢敌人；
 * 每张图的特效服务那张图的氛围一句话——1-1 狼烟逆光直上、1-2 扬沙逆光、1-3 沙瀑从墙头倾进城、1-4 刀刃脊上吹沙、1-A 金叶和香烟。
 */

/** 1-2 雅丹岛的脊：isle(xa, xb, z, …) 的头尾（地形图章里的岛，从头到尾就是一道脊） */
const ISLES_1_2: [number, number, number][] = [
  [98, 128, 114], [138, 176, 114], [184, 203, 114], [214, 246, 113], [238, 292, 112], [136, 180, 148], [190, 222, 152],
  [96, 200, 206], [150, 206, 205], [46, 90, 196], [196, 226, 229], [280, 314, 210], [258, 308, 132],
];

export const REDO_FX: Record<string, RedoFx> = {
  '1-1': {
    // 地面散布（照概念图近景）：砾石滩上一丛丛枯草和碎石、古道两道车辙 + 压暗的砾石路肩
    ground: {
      grassScale: 1.35,
      grass: { gravel: 0.096, sand: 0.032, mud: 0.08, dune: 0.0096, earth: 0.032 },
      pebbles: { gravel: 0.32, sand: 0.05, mud: 0.14, earth: 0.08, road: 0.03 },
      shoulder: { width: 3, grass: 0.18, pebbles: 0.55 },
      // 戈壁上一簇簇骆驼刺，路边多一些（概念图「出生第一眼」「① 进场」近景）
      shrubs: [{ asset: 'SM_Tripo_DesertCamelthorn', density: { gravel: 0.004, sand: 0.002, mud: 0.003 }, shoulder: 0.012, scale: [0.7, 1.25] }],
    },
    // 北边沙丘带、东边两段沙丘：脊上的沙朝西南吹进盆地
    ridges: { reach: 1.4, opacity: 0.8 },
    smoke: [
      // 烽燧狼烟：塔顶（25 m）起，70 m 高，到半空被东北风吹弯；风正对着出生点吹，偏 30° 让弯从出生门框里读得出
      { origin: [277.5, 28.4, 119.5], height: 80, veer: 30, width: 5.5, opacity: 1 },
      // 戍卒残营的火盆：一缕细烟（2026-11-29 营地挪到烽燧东坡脚，火盆在 (348, 140)，烟起点照旧比地面高 4.5 m）
      { origin: [348, 4.4, 140], height: 16, width: 0.9, opacity: 0.55, rise: 1.4, count: 24 },
    ],
    // 东边天际压着的沙暴墙（概念图「出生第一眼」右侧天边那一道褐黄尘墙；④ 营地的周期沙暴就从那边来）
    // 2026-11-29 自查：概念图每个机位右侧天际都是一道显眼的橙褐翻滚沙暴，游戏里只剩一层淡雾 → 加高、少雾化、受光面更暖
    storm: { azimuth: [28, 80], distance: 520, height: 150, lit: [0.88, 0.6, 0.38], shade: [0.46, 0.31, 0.21], haze: 0.1, opacity: 1 },
    // 狼烟是黑烟（烧狼粪 / 湿柴）：浅灰的烟逆着发亮的晨天整个化掉，压成深褐灰才立得住
    smokeOptions: { low: [0.3, 0.26, 0.23], high: [0.56, 0.52, 0.49] },
    // 尘卷风：南边戈壁、东北角，远远地游
    devils: [
      { path: [[236, 284], [290, 278], [340, 284], [300, 288]], height: 26 },
      { path: [[300, 58], [342, 68], [372, 60]], height: 22, phase: 0.55 },
    ],
    // 贴地流沙：戈壁上几块开阔地（交战区自动避开）
    drift: [{ center: [205, 205], size: [80, 30] }, { center: [125, 222], size: [60, 26] }, { center: [250, 168], size: [56, 24] }, { center: [370, 130], size: [50, 24] }],
    banners: [
      // 照概念图「出生第一眼」：木门框门楣北端伸出的旗杆上挂一条破幡（在北柱外侧，不挡门洞里的烽燧和狼烟）
      { kind: 'hang', at: [42, 6.3, 159.9], length: 3.6, width: 1.05, yaw: -90 },
      // 烽燧台东北角的令旗、营地两面
      { kind: 'pole', at: [300.5, 112.5], height: 6.5, length: 3.2, width: 0.8 },
      { kind: 'pole', at: [319.5, 201], height: 5.5, length: 2.8, width: 0.75, color: BANNER_COLORS.ochre },
      { kind: 'pole', at: [349, 226.5], height: 6, length: 3, width: 0.8 },
    ],
  },
  '1-2': {
    // 地面散布（照概念图近景）：砾石滩上一丛丛枯草和碎石、古道两道车辙 + 压暗的砾石路肩
    ground: {
      grassScale: 1.35,
      grass: { gravel: 0.096, sand: 0.04, mud: 0.064, road: 0.0096 },
      pebbles: { gravel: 0.3, sand: 0.1, mud: 0.12, earth: 0.06, road: 0.06 },
      shoulder: { width: 2.5, grass: 0.15, pebbles: 0.4 },
    },
    ridges: false,
    // 起风的上午：每座雅丹岛的脊上都在起沙，逆光看是一缕缕发亮的沙带
    extraRidges: ISLES_1_2.map(([a, b, z]) => ({ points: [[a + 3, z], [(a + b) / 2, z], [b - 3, z]] as V2[], reach: 26, size: 8, opacity: 1 })),
    // 逆光扬沙：向阳偏置拉高，沙带比背后的岩壁亮一档（0.8 时近处一团发白像蒸汽，压到 0.6）
    ridgeOptions: { lit: 0.6 },
    devils: [{ path: [[150, 60], [200, 48], [250, 60]], height: 24 }, { path: [[120, 250], [180, 262], [240, 255]], height: 22, phase: 0.5 }],
    banners: [
      // 塔尖广场：环台南面两根幡杆夹着上环台的坡道
      { kind: 'pole', at: [233.5, 176], height: 8, length: 4, width: 0.95 },
      { kind: 'pole', at: [262.5, 176], height: 8, length: 4, width: 0.95, color: BANNER_COLORS.ochre },
      // 白模回补（2026-11-28）照概念图补的：河口墩台旁城墙头的双燕尾长幡（出生）、东北崖顶烽燧上的旗（出生 / ① / ②）、
      // ③ 塔前旗墩、③ 西南小岛坡脚的小旗、④ 拱左外崖顶的旗
      { kind: 'pole', at: [63, 11.7, 131.5], height: 5.5, length: 3.4, width: 0.85, swallowtail: true },
      { kind: 'pole', at: [296, 53.4, 50], height: 5, length: 3, width: 0.8 },
      { kind: 'pole', at: [257.6, 3.9, 156.5], height: 5, length: 3, width: 0.8 },
      { kind: 'pole', at: [210, 222], height: 6, length: 2.4, width: 0.65, swallowtail: true },
      { kind: 'pole', at: [333, 24, 100], height: 7, length: 3.2, width: 0.8, color: BANNER_COLORS.ochre },
    ],
  },
  '1-3': {
    // 地面散布（照概念图近景）：砾石滩上一丛丛枯草和碎石、古道两道车辙 + 压暗的砾石路肩
    ground: {
      grassScale: 1.35,
      grass: { sand: 0.0352, dune: 0.0128, gravel: 0.056, earth: 0.016, stone: 0.0192 },
      pebbles: { sand: 0.03, gravel: 0.24, earth: 0.06, road: 0.05, mud: 0.06, stone: 0.08 },
      shoulder: { width: 1.8, grass: 0.06, pebbles: 0.3 },
    },
    // 城外的远丘（脊高 8–13 m）也吹；出生丘顶一带不吹（第一眼要看清城）
    ridges: { reach: 1.2, opacity: 0.7, skip: [{ at: [106, 78], r: 70 }] },
    // 沙瀑：北墙西段、西墙北段，沙丘漫过墙头的地方往城里倾泻
    falls: [
      { top: [168.2, 8.3, 92.6], out: [0.36, 0.93], width: 2.4, flow: 0.8, opacity: 0.55 },
      { top: [180, 8.3, 89.4], out: [0.25, 0.97], width: 1.8, flow: 0.6 },
      { top: [192, 8.3, 87.6], out: [0.18, 0.98], width: 1.4, flow: 0.45 },
      { top: [98, 8.3, 149.6], out: [0.86, 0.52], width: 2, flow: 0.7 },
      { top: [93, 8.3, 158], out: [0.95, 0.3], width: 1.4, flow: 0.5 },
      // 塔后塌坑北壁的三股沙瀑（概念图「出口」：坑壁上沙从坑沿倾下来，落在坑底堆成沙锥）
      { top: [277.4, 0.1, 239.8], out: [0.34, 0.94], width: 3.6, flow: 0.9, opacity: 0.85, bottom: -9.5 },
      { top: [283.3, 0.1, 238.6], out: [0.03, 1.00], width: 5, flow: 1, opacity: 0.9, bottom: -9.5 },
      { top: [290.6, 0.1, 239.8], out: [-0.34, 0.94], width: 3, flow: 0.8, opacity: 0.8, bottom: -9.5 },
    ],
    drift: [{ center: [160, 140], size: [50, 22] }, { center: [255, 116], size: [44, 16] }],
    devils: [{ path: [[40, 300], [60, 250], [30, 220]], height: 24 }],
    banners: [
      // 两座残门楼顶上的旗、长街北排店铺二层挂的幡、寺院门楼两侧的幡
      { kind: 'pole', at: [112, 120], height: 5, length: 2.6, width: 0.75 },
      { kind: 'pole', at: [140, 100], height: 5, length: 2.6, width: 0.75, color: BANNER_COLORS.ochre },
      { kind: 'hang', at: [218, 6.8, 107.4], length: 3, width: 0.75, yaw: 0 },
      { kind: 'hang', at: [250, 6.8, 107.4], length: 3, width: 0.75, yaw: 0, color: BANNER_COLORS.indigo },
      { kind: 'hang', at: [243.2, 5.2, 203.9], length: 3.4, width: 0.85, yaw: -90 },
      { kind: 'hang', at: [243.2, 5.2, 213.1], length: 3.4, width: 0.85, yaw: -90 },
      // 白模回补（2026-11-28）照概念图逐机位补的：坐像殿檐柱间两条红底金莲大幡（出生 / ④）、东残门楼背后的大旗（①）、
      // 南排店铺西山墙出挑横杆上的幡（②）、北墙 / 东墙墙头的小旗（② / ③）、集市东南巷口的旗杆（③）、塌坑北墙头的大小旗（出口）
      { kind: 'hang', at: [204.1, 15, 175.5], length: 6.5, width: 1.2, yaw: 0 },
      { kind: 'hang', at: [215.5, 15, 175.5], length: 6.5, width: 1.2, yaw: 0 },
      { kind: 'pole', at: [163, 111], height: 14, length: 5, width: 1.3 },
      { kind: 'hang', at: [199.4, 7.5, 127.5], length: 3.5, width: 0.85, yaw: 90 },
      { kind: 'pole', at: [208, 8.3, 79], height: 4.5, length: 2.2, width: 0.65 },
      { kind: 'pole', at: [276, 183], height: 11, length: 4.2, width: 1.05, color: BANNER_COLORS.ochre },
      { kind: 'pole', at: [337.5, 8.3, 154], height: 5.5, length: 2.4, width: 0.7 },
      { kind: 'pole', at: [286, 228.9], height: 10, length: 4, width: 1.05 },
      { kind: 'pole', at: [274.5, 228.9], height: 7.5, length: 3, width: 0.85, color: BANNER_COLORS.ochre },
    ],
    // 坐像殿里漏进来的光里浮着的尘
    motes: [{ center: [210, 7, 168], size: [14, 10, 14], count: 160 }],
  },
  '1-4': {
    // 地面散布（照概念图近景）：砾石滩上一丛丛枯草和碎石、古道两道车辙 + 压暗的砾石路肩
    ground: {
      grassScale: 1.35,
      grass: { sand: 0.0096, mud: 0.08, gravel: 0.08 },
      pebbles: { sand: 0.015, mud: 0.08, gravel: 0.26, stone: 0.02 },
      shoulder: { width: 2, grass: 0.1, pebbles: 0.3 },
      // 月牙泉岸边一圈芦苇丛（概念图泉心机位）
      reeds: { density: 0.55, scale: 3.4 },
    },
    // 鸣沙山：四面刀刃脊上一直在吹沙（这张图的招牌）；出生观景台一带不吹
    // 2026-11-28：天提亮以后，大团的扬沙衬在亮天上读成褐色的烟；概念图里沙脊上只是一缕淡淡的亮沙 → 个头、浓度降下来
    // 2026-11-29 自查：（当时太阳 322°、出生机位太阳在背后）扬沙是背光的一面，0.5 浓度 / 0.85 个头时左右天边仍是几团灰褐色的脏烟 → 再减到一缕
    ridges: { reach: 1, opacity: 0.28, size: 0.55, minHeight: 15, skip: [{ at: [95, 80], r: 34 }] },
    // 烈日下沙色对沙色：向阳偏置拉满、沙带拉长一点，脊顶上那一溜才读得出来
    ridgeOptions: { lit: 1.5, stretch: 4 },
    banners: [
      // 月泉阁二层北面挂下来的三条幡（概念图首领进场看泉心）
      { kind: 'hang', at: [154.4, 5.3, 150.1], length: 3.6, width: 0.9, yaw: 0 },
      { kind: 'hang', at: [160, 5.3, 150.1], length: 3.6, width: 0.9, yaw: 0, color: BANNER_COLORS.ochre },
      { kind: 'hang', at: [165.6, 5.3, 150.1], length: 3.6, width: 0.9, yaw: 0 },
      // 白模回补（2026-11-28）照概念图补的：东脊望楼台角两面燕尾幡（出生 / 首领进场左上）、西岸残墩旁两根方幡（出口长廊尽头看得见）
      { kind: 'pole', at: [275.5, 38.9, 89], height: 6, length: 3, width: 0.75, swallowtail: true },
      { kind: 'pole', at: [282.5, 38.9, 89], height: 6, length: 3, width: 0.75, swallowtail: true },
      { kind: 'pole', at: [100.5, 148.5], height: 9.5, length: 4.2, width: 1.05 },
      { kind: 'pole', at: [104.6, 163.5], height: 9.5, length: 4.2, width: 1.05, color: BANNER_COLORS.ochre },
    ],
    leaves: 0xa9b54a,
    motes: [{ center: [160, 2.6, 157], size: [16, 4, 10], count: 120 }],
    // 2026-12-09 氛围打磨（概念图出生、泉心两个机位天上都有一小群鸟）：月泉阁后面、碗沿外的高空一群，离泉心 100 m 外，不进交战视线
    birds: [{ center: [250, 105, 215], radius: 55, count: 7 }],
    // 碗沿内坡上两股尘卷风，慢慢游（从出生台和泉心都看得见），离首领场远
    devils: [{ path: [[268, 60]], wander: 18, height: 26 }, { path: [[48, 250]], wander: 16, height: 22, phase: 0.5 }],
    // 碗底沙地顺风淡淡的流沙；首领场（泉心一圈）不画
    drift: [{ center: [160, 150], size: [270, 240], opacity: 0.2 }],
    driftOptions: { avoid: [{ x: 160, z: 132, r: 34 }], margin: 14 },
  },
  '1-A': {
    // 地面散布（照概念图近景）：砾石滩上一丛丛枯草和碎石、古道两道车辙 + 压暗的砾石路肩
    ground: {
      grassScale: 1.35,
      grass: { gravel: 0.128, mud: 0.096, sand: 0.048, stone: 0.016 },
      pebbles: { gravel: 0.4, mud: 0.16, sand: 0.05, stone: 0.03, road: 0.03 },
      shoulder: { width: 2.5, grass: 0.2, pebbles: 0.5 },
    },
    ridges: { minHeight: 4 },
    // 崖顶的沙从崖沿上一股股往窟檐层上漏
    falls: [
      { top: [169.5, 18.1, 106.3], out: [0.18, 0.98], width: 1.4, flow: 0.45, opacity: 0.45 },
      { top: [249, 18.1, 103.8], out: [-0.16, 0.99], width: 1.2, flow: 0.4, opacity: 0.45 },
      { top: [280.7, 18.1, 113.3], out: [-0.38, 0.92], width: 1.6, flow: 0.55, opacity: 0.5 },
    ],
    // 香烟：大佛窟前的大香炉、塔院香炉
    smoke: [
      { origin: [215, 3.4, 151], height: 14, width: 0.7, opacity: 0.5, rise: 1.2, count: 24 },
      { origin: [192, 21.4, 61.4], height: 12, width: 0.6, opacity: 0.45, rise: 1.2, count: 20 },
    ],
    smokeOptions: { low: [0.86, 0.84, 0.8], high: [0.95, 0.94, 0.92] },
    devils: [{ path: [[40, 262], [100, 272], [140, 252]], height: 22 }, { path: [[330, 262], [380, 276], [400, 250]], height: 24, phase: 0.6 }],
    drift: [{ center: [150, 228], size: [60, 24] }, { center: [305, 232], size: [52, 22] }],
    banners: [
      // 九层楼前广场两根大幡杆、塔院寺塔前两根
      { kind: 'pole', at: [200, 127], height: 10, length: 5, width: 1.1 },
      { kind: 'pole', at: [230, 127], height: 10, length: 5, width: 1.1 },
      { kind: 'pole', at: [181, 63], height: 7, length: 3.4, width: 0.85, color: BANNER_COLORS.ochre },
      { kind: 'pole', at: [203, 63], height: 7, length: 3.4, width: 0.85, color: BANNER_COLORS.ochre },
      // 白模回补（2026-11-28）照概念图补的：① 驼队旗（出生、① 都画了）、③ 上游河床残营的旗、② 崖顶白塔两侧的旗
      { kind: 'pole', at: [234, 207], height: 5, length: 2.4, width: 0.7, swallowtail: true },
      { kind: 'pole', at: [115, 229], height: 4, length: 2, width: 0.6, swallowtail: true },
      { kind: 'pole', at: [238, 98], height: 5, length: 2.2, width: 0.65, swallowtail: true },
      { kind: 'pole', at: [252, 99], height: 5, length: 2.2, width: 0.65, swallowtail: true },
      // ③ 窟檐门廊檐下三条红底金莲大幡（概念图 1-A_s3）：柱间、挂在阑额下（柱顶 14 m），布面朝崖外（门廊朝向 22.2°）
      { kind: 'hang', at: [136.6, 13.6, 122.15], length: 4.6, width: 1.1, yaw: 22.2 },
      { kind: 'hang', at: [143.9, 13.6, 119.15], length: 4.6, width: 1.1, yaw: 22.2 },
      { kind: 'hang', at: [147.5, 13.6, 117.7], length: 4.2, width: 1, yaw: 22.2, color: BANNER_COLORS.ochre },
    ],
    leaves: 0xd9a531,
    motes: [{ center: [215, 14, 104.5], size: [9, 12, 5], count: 140 }],
  },
};
