import { BANNER_COLORS } from '../banners';
import type { RedoFx } from './fx';

/**
 * 第一章重做版每张图的特效（fx.ts 摆、挂）。坐标都是白盒 / 场景坐标（x 向东、z 向南）。
 * 原则（level-art.md「特效」、composition.md 8.2–8.3）：环境特效低对比、慢、个头大、数量少，不进交战区、不抢敌人；
 * 每张图的特效服务那张图的氛围一句话（房间链的图见 rooms/generate.ts 配方的 look.mood，1-4 见它的手写白盒）。
 * 房间链的四张图（1-1 / 1-2 / 1-3 / 1-A）只留地面散布、烟的参数、沙暴和旗的风：摆在哪由 rooms/config.ts 的 roomsFx 按拼出来的房间另算；
 * 从前照手写大图坐标摆的狼烟、尘卷、沙瀑、旗、金叶 2026-12-11 随手写大图删了（tag open-world-final）。首领关 1-4 照原样。
 */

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
    // 东边天际压着的沙暴墙（概念图「出生第一眼」右侧天边那一道褐黄尘墙；④ 营地的周期沙暴就从那边来）
    // 2026-11-29 自查：概念图每个机位右侧天际都是一道显眼的橙褐翻滚沙暴，游戏里只剩一层淡雾 → 加高、少雾化、受光面更暖
    storm: { azimuth: [28, 80], distance: 520, height: 150, lit: [0.88, 0.6, 0.38], shade: [0.46, 0.31, 0.21], haze: 0.1, opacity: 1 },
    // 狼烟是黑烟（烧狼粪 / 湿柴）：浅灰的烟逆着发亮的晨天整个化掉，压成深褐灰才立得住
    smokeOptions: { low: [0.3, 0.26, 0.23], high: [0.56, 0.52, 0.49] },
  },
  '1-2': {
    // 地面散布（照概念图近景）：砾石滩上一丛丛枯草和碎石、古道两道车辙 + 压暗的砾石路肩
    ground: {
      grassScale: 1.35,
      grass: { gravel: 0.096, sand: 0.04, mud: 0.064, road: 0.0096 },
      pebbles: { gravel: 0.3, sand: 0.1, mud: 0.12, earth: 0.06, road: 0.06 },
      shoulder: { width: 2.5, grass: 0.15, pebbles: 0.4 },
    },
  },
  '1-3': {
    // 地面散布（照概念图近景）：砾石滩上一丛丛枯草和碎石、古道两道车辙 + 压暗的砾石路肩
    ground: {
      grassScale: 1.35,
      grass: { sand: 0.0352, dune: 0.0128, gravel: 0.056, earth: 0.016, stone: 0.0192 },
      pebbles: { sand: 0.03, gravel: 0.24, earth: 0.06, road: 0.05, mud: 0.06, stone: 0.08 },
      shoulder: { width: 1.8, grass: 0.06, pebbles: 0.3 },
    },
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
    smokeOptions: { low: [0.86, 0.84, 0.8], high: [0.95, 0.94, 0.92] },
  },
};
