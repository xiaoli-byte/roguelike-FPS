import type { DressConfig } from '../dress';

// 1-A 千佛崖（竖向分层 · 午后斜阳）：主线的节拍和装点的疏密——
//   渡口台（出生，门架框景，留白）→ 过河（放：100 m 平河床有意保留，金色的崖隔着河床整面铺开——河床里只放矮的：槽岸的卵石簇、沙洲上的红柳包、浅沙条；
//   高的枯胡杨都在视线两侧，上游残营旁和 ① 以东的汊口）→ ① 河洲驼队（场地中心留白，洲尾背风处红柳包、南槽岸卧石、驼骨）→
//   北岸甬道口（收：两侧各一簇卧石把口子再夹一下）→ ② 广场 → 栈梯 → 窟檐层 → ③（都在石铺 / 木栈上，不放；从窟檐上往下看的西阶地和上游河床要有东西：
//   崖脚落石成串、岸边红柳包、汊口枯树）→ 碎石坡顶（放，全图最好的一拍：坡顶到塔院门 quiet 留白，两侧 20 m 外才有矮石，残墩 / 孤丘退到 40 m 外的中景）→
//   ④ 塔院（高潮，院里不动；院墙外东西各一处残墙）→ 香道 → 出口（路北：卧石、红柳包、残墩一路退到东北角的孤丘；路南是崖沿的女墙和塔刹，不动）。
// 这张图的河床（渠，绝对高度）和崖顶（18 m 多边形）都盖过 swells / 小起伏，所以大起伏不走 swells：崖顶的两道缓丘、河心的小沙洲是 maps/1-A.ts 里追加的图章；
// 贴着佛龛崖壁脚下的落石串也在 maps/1-A.ts 里手摆（装点按圆避让长条的崖壁件，贴不到崖脚）。小起伏只落在崖脚阶地和南岸（±0.3 m，不动坡道脚）。
export const DRESSING: DressConfig = {
  seed: 1105,
  tails: 1,
  hummock: { amp: 0.6, scale: 14 },
  // 浅沙条：河床的泥地 / 砾石地、崖顶的砾石台地上顺风拖几道沙（河床里读成辫流之间的沙垄）
  streaks: { count: 22, len: [16, 34], h: [0.3, 0.6] },
  // 留白：碎石坡顶 → 塔院西南豁口（上到崖顶豁然开朗、直对寺塔的那一段，高潮战前的安静路段）
  quiet: [{ at: [120, 103], r: 20 }, { at: [138, 95], r: 18 }, { at: [156, 88], r: 16 }],
  groves: [
    // ── 渡口两侧、南岸（出生点左右和背后；正北望崖的视线上只有槽岸一簇矮卵石）──
    { kind: 'boulders', at: [178, 227], r: 6, count: 1, scale: 0.85 },
    { kind: 'boulders', at: [204, 239], r: 7, count: 1 },
    { kind: 'bones', at: [216, 246], r: 8, count: 1 },
    { kind: 'boulders', at: [217, 269], r: 6, count: 1 },
    { kind: 'nebkha', at: [108, 250], r: 12, count: 2 },
    // ── 上游河床（出生点左手的中景；窟檐层 / ③ 上朝西看的左下角）──
    // 南北两股河槽之间的汊口：卵石簇；残营旁、汊流岸边两处枯胡杨（曾经有水的地方）；上游南岸边红柳包
    { kind: 'boulders', at: [138, 204], r: 11, count: 2 },
    { kind: 'deadwood', at: [100, 216], r: 11, count: 2 },
    { kind: 'deadwood', at: [96, 194], r: 9, count: 1 },
    { kind: 'nebkha', at: [78, 232], r: 13, count: 2 },
    { kind: 'bones', at: [130, 190], r: 8, count: 1, cache: '河滩驼骨旁的褡裢' },
    // ── 过河：河心小沙洲上的红柳包，主线两侧的矮件 ──
    { kind: 'nebkha', at: [193, 195], r: 7, count: 1, scale: 0.8 },
    { kind: 'nebkha', at: [213, 203], r: 7, count: 1, scale: 0.8 },
    { kind: 'boulders', at: [227, 233], r: 8, count: 1 },
    // ── ① 河洲外沿：洲尾（背风）红柳包、南槽岸卧石、洲北的驼骨；以东汊口的枯胡杨 ──
    { kind: 'nebkha', at: [287, 204], r: 10, count: 2 },
    { kind: 'boulders', at: [268, 223], r: 8, count: 1 },
    { kind: 'bones', at: [277, 185], r: 7, count: 1 },
    { kind: 'deadwood', at: [306, 224], r: 10, count: 1 },
    { kind: 'deadwood', at: [334, 204], r: 9, count: 1 },
    // ── ① → ② 北岸甬道口两侧：各一簇卧石，把口子再夹一下 ──
    { kind: 'boulders', at: [252, 173], r: 8, count: 1 },
    { kind: 'boulders', at: [215, 179], r: 8, count: 1 },
    // ── 东崖脚阶地（东线、① 朝东北看的中景）：下寺回廊外一处残墙（寺僧住过的地方）、落石、岸边红柳包；崖脚贴壁的落石串在 maps/1-A.ts ──
    { kind: 'ruins', at: [272, 162], r: 8, count: 1 },
    { kind: 'boulders', at: [268, 138], r: 8, count: 1 },
    { kind: 'boulders', at: [348, 185], r: 8, count: 1 },
    { kind: 'nebkha', at: [300, 174], r: 11, count: 2 },
    // ── 西崖脚阶地（西线、窟檐层往下看）：落石再往外滚出去一簇，岸边红柳包 ──
    { kind: 'boulders', at: [133, 162], r: 7, count: 1 },
    { kind: 'boulders', at: [88, 178], r: 7, count: 1 },
    { kind: 'nebkha', at: [120, 174], r: 11, count: 2 },
    // ── 崖顶西台地（③ → ④）：坡顶左手接着塌石再一簇矮石；残墩、红柳包退在路北 25 m 外的缓丘上，孤丘压在后崖脚下；院墙西外一处残墙 ──
    { kind: 'boulders', at: [103, 87], r: 8, count: 1, scale: 0.9 },
    { kind: 'ruins', at: [146, 56], r: 7, count: 1, cache: '崖顶残墙下的经匣' },
    { kind: 'stubs', at: [112, 58], r: 17, count: 3, scale: 0.8 },
    { kind: 'nebkha', at: [134, 72], r: 8, count: 2, scale: 0.9 },
    { kind: 'buttes', at: [100, 40], r: 7, count: 1, scale: 0.85 },
    // ── 崖顶东台地（④ → 出口，路北）：院墙东外一处残墙，卧石、残墩、红柳包，东北角一座孤丘（出口机位的左中景）；祭坛背后一簇卧石 ──
    { kind: 'ruins', at: [238, 60], r: 8, count: 1 },
    { kind: 'boulders', at: [246, 73], r: 7, count: 1 },
    { kind: 'stubs', at: [272, 54], r: 15, count: 2 },
    { kind: 'nebkha', at: [298, 68], r: 9, count: 2 },
    { kind: 'buttes', at: [318, 54], r: 7, count: 1, scale: 0.8 },
    { kind: 'boulders', at: [324, 99], r: 7, count: 1 },
    // ── 河床东西两头（可玩区外）：各一座孤丘收住上下游 ──
    { kind: 'buttes', at: [22, 272], r: 8, count: 1, scale: 0.9 },
    { kind: 'buttes', at: [400, 262], r: 8, count: 1 },
  ],
};
