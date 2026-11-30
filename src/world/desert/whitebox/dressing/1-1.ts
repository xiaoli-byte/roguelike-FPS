import type { DressConfig } from '../dress';

// 1-1 古道穿越戈壁（开阔 · 破晓）：出生驿站（密）→ 关口门道（收，留白）→ ① 砾石滩（放，中心留白、外沿石和红柳包）→
// 夹道 → ② 雅丹石阵（残墩一路铺过去，先矮后高）→ 河源（枯树、红柳包）→ 上烽燧（留白，最高最空）→ 沙沟（留白）→ ④ 营地（密）→ 出口。
// 南戈壁（侧翼 B）原来 200 × 90 m 一片空：一处残墙、几座残墩、卧石、驼骨
export const DRESSING: DressConfig = {
  seed: 1101,
  tails: 1,
  hummock: { amp: 0.8, scale: 15 },
  // 大起伏（都离干河床、烽燧台和两条坡道 40 m 以上）：南戈壁两道缓丘、东北角一道、① 北面一道、出口北一道；出生驿站南边一片浅洼
  swells: [
    { at: [262, 236], r: [46, 30], h: 2.6, rot: 20 },
    { at: [192, 280], r: [34, 20], h: 1.8, rot: -10 },
    { at: [268, 186], r: [30, 19], h: 2 },
    { at: [336, 92], r: [36, 26], h: 2.4, rot: 30 },
    { at: [118, 110], r: [26, 18], h: 1.7, rot: 40 },
    { at: [374, 148], r: [22, 17], h: 1.8 },
    { at: [58, 218], r: [30, 22], h: -1.4, rot: 15 },
  ],
  streaks: { count: 16 },
  quiet: [{ at: [84, 165], r: 15 }, { at: [328, 162], r: 13 }, { at: [287, 130], r: 30 }, { at: [254, 136], r: 14 }],
  groves: [
    // 出生驿站
    { kind: 'ruins', at: [44, 124], r: 12, count: 1, cache: '驿站残墙 · 灶台下的陶罐' },
    { kind: 'deadwood', at: [24, 198], r: 10, count: 1 },
    { kind: 'nebkha', at: [62, 204], r: 16, count: 2 },
    { kind: 'nebkha', at: [60, 120], r: 12, count: 1, scale: 0.8 },
    // ① 砾石滩外沿
    { kind: 'boulders', at: [142, 198], r: 11, count: 1 },
    { kind: 'nebkha', at: [112, 208], r: 14, count: 2 },
    { kind: 'boulders', at: [104, 128], r: 9, count: 1, scale: 0.85 },
    { kind: 'deadwood', at: [166, 194], r: 8, count: 1 },
    // ① → ② 雅丹残墩一路铺过去
    { kind: 'stubs', at: [124, 104], r: 20, count: 3, scale: 0.8 },
    { kind: 'stubs', at: [166, 60], r: 16, count: 2 },
    { kind: 'boulders', at: [172, 130], r: 9, count: 1 },
    { kind: 'stubs', at: [216, 92], r: 12, count: 1, scale: 1.2 },
    // 河源、北沙丘脚
    { kind: 'deadwood', at: [230, 88], r: 10, count: 1 },
    { kind: 'nebkha', at: [258, 82], r: 13, count: 2 },
    { kind: 'nebkha', at: [150, 56], r: 14, count: 2 },
    { kind: 'nebkha', at: [314, 66], r: 16, count: 2, scale: 1.2 },
    { kind: 'boulders', at: [336, 104], r: 12, count: 1 },
    // 南戈壁
    { kind: 'ruins', at: [150, 248], r: 12, count: 1, cache: '南戈壁残墙 · 戍卒的钱袋' },
    { kind: 'stubs', at: [252, 234], r: 22, count: 3 },
    { kind: 'boulders', at: [178, 272], r: 12, count: 2 },
    { kind: 'nebkha', at: [270, 270], r: 14, count: 2 },
    { kind: 'bones', at: [236, 212], r: 9, count: 1 },
    { kind: 'deadwood', at: [118, 238], r: 9, count: 1 },
    { kind: 'boulders', at: [262, 190], r: 10, count: 1 },
    // 中景的大体量：南冲沟沿两座、出生驿站西南一座、东北角一座雅丹孤丘（都在主线看过去的中景，离据点 40 m 以上）
    { kind: 'buttes', at: [300, 274], r: 12, count: 1 },
    { kind: 'buttes', at: [228, 280], r: 10, count: 1, scale: 0.8 },
    { kind: 'buttes', at: [50, 240], r: 10, count: 1, scale: 0.9 },
    { kind: 'buttes', at: [332, 82], r: 10, count: 1, scale: 0.8 },
    // ④ 营地外沿、出口
    { kind: 'nebkha', at: [294, 192], r: 9, count: 1 },
    { kind: 'boulders', at: [368, 184], r: 9, count: 1 },
    { kind: 'nebkha', at: [384, 168], r: 9, count: 1 },
    { kind: 'bones', at: [372, 226], r: 8, count: 1 },
  ],
};
