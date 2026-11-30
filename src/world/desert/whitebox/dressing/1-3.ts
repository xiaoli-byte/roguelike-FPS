import type { DressConfig } from '../dress';

// 1-3 沉沙古城（全章最「收」的一张 · 午后高日）。主线的节拍和装点的疏密：
//   出生丘顶（放，第一眼看全城和寺塔）——正前方 20 m 留白，东西只放两侧：左手（东）北墙漫沙处外头塌下来的一段墙，右手（西）两个红柳包；
//   丘顶 → ① 灌沙城门（收）——主线两侧 9–13 m 各一副驼骨（驼队是在城门外倒下的）、西残门楼外脚一段残墙；门道里（据点场地）不放；
//   ① → 长街西口（沙扇，下坡）——沙扇南脚的空地一簇：残墙、红柳包、驼骨（s1 机位越过据点望过去的中景）；
//   ② 三路长街（收，108 m）——路面只靠沙尾（店铺背风墙根积沙），不摆件；
//   ③ 集市井台——场地干净；西边的空院一段残墙 + 一棵枯胡杨（井边曾经有水），去寺前坊巷时从右手划过；
//   寺前坊巷 → 门楼（高潮前 40 m 留白，quiet）→ ④ 寺院前庭（高潮，整院留白）；
//   ④ → 绕寺塔 → 坑口（放）——南大道南边原来一片空沙地：塌屋的残墙、红柳包、驼骨，坑沿西南一簇枯胡杨（底下是暗渠）；
//   东坊东墙豁口里一段塌墙、空院里一个红柳包；西坊沙台（屋顶线）上两个红柳包。
// 城外（可玩区外，墙头线和斜俯瞰看得见）：干壕里、壕沿上是枯胡杨（壕里曾经有水），背风的沙地边缘是成片的红柳包，南门外大道边一处残墙。
// 巨砾、雅丹不合「沙埋的城」，不用；大沙丘是 max 图章，swells 垫在它底下会被吃掉，所以这张图不用 swells——丘上的起伏靠大号红柳包（风积沙图章）
export const DRESSING: DressConfig = {
  seed: 1103,
  tails: 1,
  // 小起伏、沙条只落在城外的砾石滩上（城里被铺平、丘上被大沙丘盖过）
  hummock: { amp: 0.7, scale: 14 },
  streaks: { count: 12 },
  quiet: [
    // 出生点正前方：第一眼看全城和寺塔的视线
    { at: [114, 91], r: 10 },
    // 寺前坊巷 → 门楼：高潮战前的安静路段；④ 寺院前庭整院；③ 集市井台连台沿
    { at: [256, 198], r: 16 },
    { at: [212, 208], r: 38 },
    { at: [289, 152], r: 22 },
    // 塌坑：坑底、坑壁、坡道都不落沙条
    { at: [284, 258], r: 23 },
  ],
  groves: [
    // ── 出生丘顶两侧（第一眼的近景框，都比视线低）──
    { kind: 'ruins', at: [131, 84], r: 3.5, count: 1 },
    { kind: 'nebkha', at: [99, 100], r: 6, count: 2, scale: 1.1 },
    { kind: 'nebkha', at: [138, 76], r: 5, count: 1, scale: 1.2 },
    // ── 丘顶 → ① 城门：主线两侧的驼骨、西残门楼外脚的残墙 ──
    { kind: 'bones', at: [128, 95], r: 2.5, count: 1 },
    { kind: 'bones', at: [108, 107], r: 3, count: 1 },
    { kind: 'ruins', at: [98, 110], r: 3.5, count: 1, cache: '城外残墙下的陶瓮' },
    // ── 沙扇南脚（① → 长街西口的右手、s1 的中景）──
    { kind: 'ruins', at: [145, 147], r: 3, count: 1 },
    { kind: 'nebkha', at: [168, 166], r: 5, count: 2 },
    { kind: 'bones', at: [154, 137], r: 3, count: 1 },
    { kind: 'nebkha', at: [146, 176], r: 5, count: 1, scale: 0.9 },
    // ── ③ 集市西边的空院 ──
    { kind: 'ruins', at: [259, 165], r: 2.5, count: 1 },
    { kind: 'deadwood', at: [270, 163], r: 2.5, count: 1 },
    // ── 东坊：东墙豁口里的塌墙、空院 ──
    { kind: 'ruins', at: [325, 215], r: 4, count: 1, cache: '东墙根的地窖' },
    { kind: 'nebkha', at: [321, 188], r: 4, count: 1, scale: 0.9 },
    // ── ④ → 坑口：南大道南边的空沙地 ──
    { kind: 'ruins', at: [228, 281], r: 4, count: 1 },
    { kind: 'deadwood', at: [266, 284], r: 4, count: 1 },
    { kind: 'nebkha', at: [240, 291], r: 4, count: 1 },
    { kind: 'bones', at: [248, 278], r: 3, count: 1 },
    { kind: 'nebkha', at: [268, 293], r: 3, count: 1, scale: 0.85 },
    // ── 补给营西、西南坊、西坊沙台 ──
    { kind: 'nebkha', at: [150, 241], r: 5, count: 1 },
    { kind: 'nebkha', at: [163, 273], r: 3.5, count: 1, scale: 0.9 },
    { kind: 'nebkha', at: [101, 190], r: 4, count: 1 },
    { kind: 'nebkha', at: [103, 241], r: 5, count: 1 },
    // ── 丘顶背后（北坡、西坡）：大号红柳包成片，一副驼骨 ──
    { kind: 'nebkha', at: [152, 56], r: 16, count: 3, scale: 1.4 },
    { kind: 'nebkha', at: [76, 84], r: 13, count: 2, scale: 1.3 },
    { kind: 'bones', at: [86, 60], r: 6, count: 1 },
    // ── 城外西：沙丘西南坡的红柳包（出生第一眼的右缘）、干壕头的枯胡杨 ──
    { kind: 'nebkha', at: [58, 162], r: 22, count: 3, scale: 1.4 },
    { kind: 'deadwood', at: [64, 216], r: 9, count: 2 },
    // ── 城外北：背风的砾石滩边缘成片红柳包、一处残墙 ──
    { kind: 'nebkha', at: [250, 54], r: 28, count: 4, scale: 1.3 },
    { kind: 'ruins', at: [302, 60], r: 8, count: 1 },
    // ── 城外东、南：干壕里和壕沿的枯胡杨、红柳包，南门外大道边的残墙 ──
    { kind: 'deadwood', at: [358, 150], r: 10, count: 2 },
    { kind: 'deadwood', at: [359, 232], r: 9, count: 1 },
    { kind: 'nebkha', at: [374, 190], r: 20, count: 3, scale: 1.3 },
    { kind: 'ruins', at: [197, 322], r: 5, count: 1 },
    { kind: 'deadwood', at: [150, 326], r: 10, count: 2 },
    { kind: 'deadwood', at: [252, 328], r: 8, count: 1 },
    { kind: 'nebkha', at: [280, 336], r: 22, count: 3, scale: 1.2 },
  ],
};
