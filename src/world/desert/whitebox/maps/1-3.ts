import type { V2, WbBlock, WhiteboxSpec } from '../types';

/**
 * 1-3 沉沙古城 · 白盒（版面见 docs/art/concepts/ch1-routes/1-3_route_concept.jpg）。
 * 一座不规则圆角的夯土城，西北三分之一被巨型横沙丘压住：沙从两座残门楼之间灌进城（① 灌沙城门），
 * 西坊被埋到屋檐（屋顶沙台 +4 m），北墙西头和西墙北头被沙漫过（从沙上直接走上墙头 +8 m）。
 * 三层并行：墙头 +8（北墙 → 东墙，三条马道下沙台、一条马道下集市）/ 屋顶沙台 +4（北排店铺背后、西坊埋屋）/ 街面 0。
 * 长街自西向东再折向东南进下沉的集市井台（−2 m），穿门楼进寺院前庭，绕过寺塔到塔后塌坑，沿坑壁坡道下到 −10 m 的暗渠口。
 * 风从西北来：沙丘在西北，落沙朝东南（朝城里）。
 *
 * 体块按已发布的沙漠件摆（assets.ts）：尺寸 = 资产包围盒 × 整体缩放，asset 字段写换哪件；
 * 一件资产拆成几块的（门墩 + 门楣、回廊后墙 + 楼板）用同一个 name。
 */
const WALL_TOP = 8;
const ROOF = 4;

/** 城墙中线（三段：西北残门东侧 → 北墙 → 东墙豁口北；豁口南 → 南门东；南门西 → 西墙 → 西北残门西侧） */
const WALL_NE: V2[] = [[140, 100], [176, 86], [214, 79], [250, 77], [288, 83], [322, 102], [334, 142], [338, 184], [338, 197]];
const WALL_SE: V2[] = [[338, 215], [334, 258], [318, 294], [270, 305], [222, 309], [184, 309]];
const WALL_SW: V2[] = [[170, 309], [130, 303], [102, 284], [90, 242], [84, 200], [88, 160], [112, 120]];
const flat = (pts: V2[], h: number): number[] => pts.map(() => h);

/** 圆弧上的点：角度 0 = 东、90 = 南（z 向南） */
const arc = (c: V2, r: number, a0: number, a1: number, n: number): V2[] =>
  Array.from({ length: n + 1 }, (_, i): V2 => {
    const a = (a0 + (a1 - a0) * i / n) * Math.PI / 180;
    return [Math.round((c[0] + Math.cos(a) * r) * 10) / 10, Math.round((c[1] + Math.sin(a) * r) * 10) / 10];
  });

/** 塌坑：坑口西南的平台（头 20° 是平的）→ 贴坑壁顺着南、东两面绕下去（140°，约 37 m 降 10 m ≈ 15°，9 m 宽） */
const PIT: V2 = [284, 258];
const PIT_ARC = arc(PIT, 15, 150, -10, 8);
const PIT_RAMP: V2[] = [[258, 268], ...PIT_ARC];
const PIT_RAMP_H = [0, ...PIT_ARC.map((_, i) => -10 * Math.max(0, i - 1) / (PIT_ARC.length - 2))];

// ───────────── 已有资产 → 体块 ─────────────
let seq = 0;
const uid = (p: string): string => `${p}${++seq}`;
/** 体块自己的 (dx, dz) 转到世界坐标（rot 俯视逆时针，和 WbBlock.rot 一致） */
const off = (at: V2, rot: number, dx: number, dz: number): V2 => {
  const a = rot * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return [Math.round((at[0] + dx * c + dz * s) * 100) / 100, Math.round((at[1] - dx * s + dz * c) * 100) / 100];
};
/** 沿长向连排 n 件：每件一个体块（换件时一对一） */
const row = (b: WbBlock, n: number): WbBlock[] =>
  Array.from({ length: n }, (_, i) => ({ ...b, at: off(b.at, b.rot ?? 0, (i - (n - 1) / 2) * b.size[0], 0) }));

/**
 * 二层土坯店铺楼 AdobeShop（Tripo 2026-11-28 发布，6.87 × 8 × 4.35，正面朝 +Z：底层敞开店面 + 布篷，上层木构檐廊，灰瓦顶）× s，n 座沿街连排。
 * 2026-11-28 白模回补：照构图概念图 ② 把深红褐的旧 ShopHouse 全换成它，并补上瓦顶出檐、屋脊、布篷的轮廓。
 * at = 这一排实心墙身的中心（和旧体块同一位置，巷口不动），rot 的 +Z 朝街（南排要转 180°）；每座一组同名体块：
 *   墙身实心（进深 3.35 s，到檐口 6.3 s）+ 出檐的瓦顶（悬空，罩住整件占地，往街上挑出 1 s）+ 屋脊 + 店面前的布篷（悬空，底高 2.8 s，底下能走）。
 */
const SHOP = 'SM_Tripo_DesertAdobeShop';
// mirror：北排（店面朝南）朝街西头的是资产 −X 素山墙，概念图 ② 左手那面画着飞天（壁画只在 +X 山墙）→ 镜像件（2026-11-28）
const shops = (at: V2, n: number, s: number, rot = 0, mirror = false): WbBlock[] => {
  const W = 6.87 * s, D = 4.35 * s, body = 3.35 * s, lip = D - body;
  return Array.from({ length: n }, (_, i) => {
    const dx = (i - (n - 1) / 2) * W, name = uid('店铺');
    const part = (dz: number, b: Pick<WbBlock, 'size' | 'top' | 'mat'> & Partial<WbBlock>): WbBlock => ({ name, asset: SHOP, kind: 'box', at: off(at, rot, dx, dz), rot, ...(mirror ? { mirror } : {}), ...b });
    return [
      part(0, { size: [W, body], top: 6.3 * s, mat: 'earth' }),
      part(lip / 2, { size: [W, D], top: 7 * s, clear: 6.3 * s, canopy: true, mat: 'roof' }),
      part(0, { size: [W, 1.5 * s], top: 8 * s, clear: 7 * s, canopy: true, mat: 'roof' }),
      part(body / 2 + lip / 2, { size: [W * 0.86, lip], top: 3.1 * s, clear: 2.8 * s, canopy: true, mat: 'plant' }),
    ];
  }).flat();
};
/**
 * 山墙朝街的一对店铺（2026-11-28 游戏内复核 ③：原来店面朝街，镜头里是阴影中的深色木构檐廊，亮度只有 0.08–0.12；
 * 构图概念图 ③ 这里是左右两面高大的抹灰山墙——左边飞天壁画、右边素墙）。店铺转 90°：山墙（资产 ±X 面）贴着原来店面的那条线朝街，
 * 店面檐廊朝侧巷 / 长街折角，街宽不变。飞天壁画实测在资产 +X 山墙上（游戏内 ② 复核：南排 rot 190.6 的西山墙 = +X 有壁画，北排 rot 10.6 的西山墙 = −X 是素墙）。
 * C = 原来那排（2 座 × s=1，沿街 ±6.87 m、店面在街侧 1.675 m）的中心；rot 34.7 的局部 +Z = 沿街朝东南，±X = 垂直街。东南那座的山墙外沿收在原来那排东南头往回 1 m。
 * 两侧都是两座 rot 214.7（店面朝西北）：东侧（③ 左手，side −1，街在 −X）露 +X 壁画山墙，西侧（③ 右手，side +1，街在 +X）露 −X 素山墙，正好是概念图的左壁画、右素墙。
 * 两座之间留 2.2 m 侧巷（西北那座的檐角离坊门横梁还有 0.4 m）：东南那座（③ 画面里那段墙）的店面檐廊朝侧巷，西北那座的朝长街折角；侧巷临街一头用一段夯土院墙 AdobeWall
 * （4.5 × 2.9 × 1.83 × 1.75 = 7.88 × 5.08 × 3.2，墙面比山墙退 0.3 m，两头插进店铺里）封住，街上看是连成一片的山墙 + 高院墙，深色檐廊（二层到 5 m 左右）藏在小院里。
 */
const gableShops = (C: V2, side: 1 | -1, s: number): WbBlock[] => {
  const W = 6.87 * s, body = 3.35 * s, lip = s, dx = side * (1.675 - W / 2), se = 6.87 - lip - body / 2, nw = se - body - lip - 2.2;
  const wall: V2 = [4.5 * 1.75, 1.83 * 1.75], wallAt = off(C, 34.7, side * (1.675 - 0.3 - wall[1] / 2), (se - body / 2 + nw + body / 2) / 2);
  return [
    ...shops(off(C, 34.7, dx, se), 1, s, 214.7), ...shops(off(C, 34.7, dx, nw), 1, s, 214.7),
    { name: uid('侧巷院墙'), asset: 'SM_Tripo_DesertAdobeWall', kind: 'box', at: wallAt, size: wall, h: 2.9 * 1.75, rot: side < 0 ? -55.3 : 124.7, mat: 'earth' },
  ];
};
/**
 * 平顶土坯房 BuriedRoofFlat（3.56 × 3.6 × 3.87，放大 1.8 倍：屋面 3.6 m、屋顶小间 6.5 m）。
 * roof 给了 = 埋到屋檐，屋面在这个高度（比沙面高一脚，走得上去；小间是屋顶上的全身掩体）；不给 = 立在街面上。
 */
const flatHouse = (at: V2, rot = 0, roof?: number): WbBlock[] => {
  const name = uid('平顶屋'), asset = 'SM_Tripo_DesertBuriedRoofFlat', hut = off(at, rot, -1.5, -1.7);
  return roof === undefined
    ? [{ name, asset, kind: 'box', at, size: [6.4, 7], h: 3.6, rot, mat: 'mud' }, { name, asset, kind: 'box', at: hut, size: [3, 3.2], h: 6.48, rot, mat: 'mud' }]
    : [{ name, asset, kind: 'box', at, size: [6.4, 7], top: roof, rot, mat: 'earth', sink: 3.3 }, { name, asset, kind: 'box', at: hut, size: [3, 3.2], top: roof + 2.88, rot, mat: 'mud', sink: 3.3 }];
};
/** 带瓦顶的房子：墙身实心 + 顶上一层瓦顶（悬空的薄板，同名同件，占地不变——白模里读得出哪些是灰瓦顶、哪些是平顶土坯房） */
const roofed = (name: string, asset: string, at: V2, size: V2, h: number, rot: number, sink: number): WbBlock[] => sink
  // 半埋在沙里的：露出来的就是屋顶，整块实心（怪站在上面往下跳，行走面不能动）
  ? [{ name, asset, kind: 'box', at, size, h, rot, mat: 'roof', sink }]
  : [
    { name, asset, kind: 'box', at, size, h: h - 0.6, rot, mat: 'mud' },
    { name, asset, kind: 'box', at, size, h, rot, canopy: true, mat: 'roof' },
  ];
/** 两坡顶民居 BuriedRoofHouse（4.76 × 4.5 × 3.16）× s，往沙里埋 sink 米 */
const gable = (at: V2, rot = 0, s = 1.6, sink = 0): WbBlock[] =>
  roofed(uid('民居'), 'SM_Tripo_DesertBuriedRoofHouse', at, [4.76 * s, 3.16 * s], 4.5 * s - sink, rot, sink);
/** 歇山顶殿堂 BuriedRoofHall（6.48 × 5.5 × 3.7）× s，往沙里埋 sink 米 */
const hall = (at: V2, rot = 0, s = 1.5, sink = 0): WbBlock[] =>
  roofed(uid('殿'), 'SM_Tripo_DesertBuriedRoofHall', at, [6.48 * s, 3.7 * s], 5.5 * s - sink, rot, sink);
/**
 * 夯土墩台 / 城墙角楼 AdobeBastion（Tripo 2026-11-28 发布，10.76 × 13 × 7.7，正面朝 +Z：垛口、飞天壁画）× s，顶在 top（绝对高度）。
 * 2026-11-28 白模回补：照构图概念图把深红褐的旧角楼 CornerTower 全换成浅黄夯土墩台（宽扁、带垛口），占地按新件的比例重定。
 * sink = 被墙芯 / 沙埋住的高度；crenel = 顶上画出垛口（实心小块，同名同件——出生第一眼 / ① 进场贴脸看的三座）。
 */
const BASTION = 'SM_Tripo_DesertAdobeBastion';
const bastion = (name: string, at: V2, s: number, rot: number, top: number, sink = 0, crenel = false): WbBlock[] => {
  const W = 10.76 * s, D = 7.7 * s;
  const part = (b: Pick<WbBlock, 'at' | 'size' | 'top'>): WbBlock => ({ name, asset: BASTION, kind: 'box', rot, mat: 'earth', ...b, ...(sink ? { sink } : {}) });
  if (!crenel) return [part({ at, size: [W, D], top })];
  return [
    part({ at, size: [W, D], top: top - 1 }),
    ...[-0.5, -1 / 6, 1 / 6, 0.5].flatMap(k => [-1, 1].map(side => part({ at: off(at, rot, k * (W - 1.5), side * (D / 2 - 0.4)), size: [1.5, 0.8], top }))),
  ];
};
/**
 * 敌楼（要新做的件）：墩台 / 马面顶上的一座歇山灰瓦小楼。墙身实心（立在墩台顶上），瓦顶出檐悬空。
 * base = 墩台顶的高度；rot 和墩台一致。
 */
// 2026-11-28 游戏内复核：概念图（s2 左上、s3 左侧墙上）的敌楼是楼身比宽还高的紧凑小楼，原来 5.2 × 3.6、墙高 2.6 m 建出来矮宽 → 收窄加高
const NEED_WATCH = '敌楼：城墙墩台 / 马面顶上的歇山灰瓦小楼（土坯墙身 + 朱柱檐廊 + 灰瓦顶，四面出檐），占地 4.2 × 3.6 m、出檐后 5.6 × 4.8 m，高 6.2 m';
const watchHouse = (at: V2, rot: number, base: number): WbBlock[] => {
  const name = uid('敌楼');
  return [
    { name, needs: NEED_WATCH, kind: 'box', at, size: [4.2, 3.6], top: base + 4.4, rot, mat: 'earth' },
    { name, needs: NEED_WATCH, kind: 'box', at, size: [5.6, 4.8], top: base + 5.3, clear: base + 4.4, rot, canopy: true, mat: 'roof' },
    { name, needs: NEED_WATCH, kind: 'box', at, size: [3.6, 1.4], top: base + 6.2, clear: base + 5.3, rot, canopy: true, mat: 'roof' },
  ];
};
/** 城门 / 门楼 Gateway（13.52 × 11 × 4.01）× s：两座门墩实心，门洞上方悬空 */
const gateway = (name: string, at: V2, s: number, rot: number): WbBlock[] => {
  const asset = 'SM_Tripo_DesertGateway', W = 13.52 * s, D = 4.01 * s, H = 11 * s, pier = 3 * s;
  return [
    { name, asset, kind: 'box', at: off(at, rot, -(W - pier) / 2, 0), size: [pier, D], top: H, rot, mat: 'earth' },
    { name, asset, kind: 'box', at: off(at, rot, (W - pier) / 2, 0), size: [pier, D], top: H, rot, mat: 'earth' },
    { name, asset, kind: 'box', at, size: [W, D], top: H, clear: H * 0.55, rot, canopy: true, mat: 'roof', landmark: name },
  ];
};
/**
 * 二层回廊一跨 Cloister（6.17 × 7.5 × 2.85，放大 1.2 倍 = 7.4 × 9 × 3.42），沿长向连排：后墙实心，廊下能走。
 * rot 0 = 敞开的一面朝南，90 = 朝东，−90 = 朝西
 */
const cloister = (at: V2, rot: number): WbBlock[] => {
  const name = uid('回廊'), asset = 'SM_Tripo_DesertCloister', L = 7.4, D = 3.42, H = 9;
  return [
    { name, asset, kind: 'box', at: off(at, rot, 0, -(D / 2 - 0.4)), size: [L, 0.8], top: H, rot, mat: 'earth' },
    { name, asset, kind: 'cyl', at: off(at, rot, -L / 2, D / 2 - 0.3), size: [0.3, 0.3], top: H, mat: 'timber' },
    { name, asset, kind: 'cyl', at: off(at, rot, L / 2, D / 2 - 0.3), size: [0.3, 0.3], top: H, mat: 'timber' },
    { name, asset, kind: 'box', at, size: [L, D], top: 3.9, clear: 3.6, rot, canopy: true, mat: 'timber' },
    { name, asset, kind: 'box', at, size: [L, D + 0.6], top: H, clear: H - 0.5, rot, canopy: true, mat: 'roof' },
  ];
};
/**
 * 回廊转角的二层楼阁：月牙阁 CrescentPavilion（8.53 × 11 × 7.63）× 1.1 = 9.38 × 12.1 × 8.39，正面朝南。
 * 构图概念图 ④：西回廊北头接着一座高出廊顶约 3 m 的二层歇山楼（二层平座栏杆）。一层敞廊（四角柱 + 后墙实心，廊下接着西回廊能走），二层平座、楼身、歇山顶悬空。
 */
const cornerPavilion = (at: V2): WbBlock[] => {
  const name = '转角楼阁', asset = 'SM_Tripo_DesertCrescentPavilion', s = 1.1, W = 8.53 * s, D = 7.63 * s, H = 11 * s;
  return [
    { name, asset, kind: 'box', at: [at[0], at[1] - D / 2 + 0.4], size: [W, 0.8], top: 8.6, mat: 'earth' },
    ...[-1, 1].flatMap(i => [-1, 1].map((k): WbBlock => ({ name, asset, kind: 'cyl', at: [at[0] + i * (W / 2 - 0.6), at[1] + k * (D / 2 - 0.6)], size: [0.4, 0.4], top: 4.6, mat: 'timber' }))),
    { name, asset, kind: 'box', at, size: [W, D], top: 5, clear: 4.6, canopy: true, mat: 'timber' },
    { name, asset, kind: 'box', at, size: [W - 2, D - 2], top: 8.6, clear: 5, canopy: true, mat: 'earth' },
    { name, asset, kind: 'box', at, size: [W, D], top: 10.4, clear: 8.6, canopy: true, mat: 'roof' },
    { name, asset, kind: 'box', at, size: [W * 0.55, 1.6], top: H, clear: 10.4, canopy: true, mat: 'roof' },
  ];
};
/** 院墙 PosthouseWall（4.87 × 3.2 × 0.99）× s，n 段连排成一道（一个体块） */
const yardWall = (at: V2, n: number, s: number, rot = 0): WbBlock =>
  ({ kind: 'box', at, size: [4.87 * s * n, 0.99 * s], h: 3.2 * s, rot, mat: 'earth', asset: 'SM_Tripo_DesertPosthouseWall' });
/** 墙头垛墙 BeaconParapet（1.89 × 1.1 × 0.38），n 件连排成一道（一个体块） */
const parapet = (at: V2, n: number, rot: number): WbBlock =>
  ({ kind: 'box', at, size: [1.89 * n, 0.4], top: WALL_TOP + 1.1, rot, mat: 'earth', asset: 'SM_Tripo_DesertBeaconParapet' });
/** 货摊 MarketStall（3.7 × 3.6 × 2.2）：柜台实心（半身掩体）+ 篷布悬空 */
const stall = (at: V2, rot = 0): WbBlock[] => {
  const name = uid('货摊'), asset = 'SM_Tripo_DesertMarketStall';
  return [
    { name, asset, kind: 'box', at, size: [3.7, 1.4], h: 1.05, rot, mat: 'timber' },
    { name, asset, kind: 'box', at, size: [3.7, 2.2], h: 3.6, rot, canopy: true, mat: 'plant' },
  ];
};
/** 拒马 Barricade（4.77 × 1.2 × 1.18）：半身 */
// 日常小件（2026-11-29，pieces/dailyLife.ts；验收清单第 9 条）：晾布绳、梯子、石磨、灯笼、桌凳、苇席——杆、绳、布、席不挡人，石磨和桌子是矮障碍
const NEED_LINE = '晾布绳：两根叉杆拉一道麻绳，晾着几块褪色的布', NEED_LADDER = '梯子：斜靠在墙 / 屋檐上的木梯', NEED_MILL = '石磨：土坯墩上的两扇磨盘和推杆';
const NEED_LANTERN = '灯笼：木杆挑出横臂吊一只纸灯笼', NEED_TABLE = '桌凳：矮桌、两条长凳、茶壶和碗', NEED_MAT = '苇席：铺在地上晒枣和粮的席子';
const barricade = (at: V2, rot = 0): WbBlock => ({ kind: 'box', at, size: [4.77, 1.18], h: 1.1, rot, mat: 'timber', asset: 'SM_Tripo_DesertBarricade', sink: 0.1 });
/** 货堆 GoodsPile（1.68 × 1.6 × 1.28）：半埋 0.5 m 是半身；放大 1.5 倍是全身 */
const goods = (at: V2, rot = 0, full = false): WbBlock => full
  ? { kind: 'box', at, size: [2.52, 1.92], h: 2.4, rot, mat: 'timber', asset: 'SM_Tripo_DesertGoodsPile' }
  : { kind: 'box', at, size: [1.68, 1.28], h: 1.1, rot, mat: 'timber', asset: 'SM_Tripo_DesertGoodsPile', sink: 0.5 };
/** 掩体矮墙 CoverWall（4.91 × 2.6 × 0.99）：埋 1.55 m 是半身；整段立着是全身 */
const coverWall = (at: V2, rot = 0, full = false): WbBlock => full
  ? { kind: 'box', at, size: [4.91, 0.99], h: 2.6, rot, mat: 'earth', asset: 'SM_Tripo_DesertCoverWall' }
  : { kind: 'box', at, size: [4.91, 0.99], h: 1.05, rot, mat: 'earth', asset: 'SM_Tripo_DesertCoverWall', sink: 1.55 };
/** 彩绘土坯矮墙 AdobeLowWall（Tripo 2026-11-28 发布，3.92 × 1.15 × 1.31，朱红波纹带）：半身掩体，n 段连排 */
const lowWall = (at: V2, rot = 0, n = 1): WbBlock[] =>
  row({ kind: 'box', at, size: [3.92, 1.31], h: 1.1, rot, mat: 'earth', asset: 'SM_Tripo_DesertAdobeLowWall', sink: 0.05 }, n);
/**
 * 带垛口的院墙：城墙段 Rampart（7.97 × 9 × 2.85）缩到 0.5 倍（3.99 × 4.5 × 1.43），n 段连排成一道（城里地面是平的 0 m）；
 * 垛口画成墙顶上的小块（同名同件）。构图概念图「出口」：塌坑北沿上是一道带垛口的墙。
 */
const crenelWall = (at: V2, n: number, rot = 0): WbBlock[] => {
  const name = uid('院墙'), asset = 'SM_Tripo_DesertRampart', L = 3.985;
  return [
    { name, asset, kind: 'box', at, size: [L * n, 1.43], top: 3.7, rot, mat: 'earth' },
    ...Array.from({ length: n }, (_, i): WbBlock => ({ name, asset, kind: 'box', at: off(at, rot, (i - (n - 1) / 2) * L, 0), size: [2, 1.43], top: 4.5, rot, mat: 'earth' })),
  ];
};
/** 倒伏石柱 ColumnRuin（4.24 × 1.56 × 3.36）：埋 0.5 m，半身 */
const columnRuin = (at: V2, rot = 0): WbBlock => ({ kind: 'box', at, size: [4.24, 3.36], h: 1.06, rot, mat: 'stone', asset: 'SM_Tripo_DesertColumnRuin', sink: 0.5 });
/** 驼队残车 CaravanWreck（3.79 × 1.82 × 4.03）：埋 0.75 m 是半身；放大 1.3 倍是全身 */
const wreck = (at: V2, rot = 0, full = false): WbBlock => full
  ? { kind: 'box', at, size: [4.93, 5.24], h: 2.37, rot, mat: 'timber', asset: 'SM_Tripo_DesertCaravanWreck' }
  : { kind: 'box', at, size: [3.79, 4.03], h: 1.07, rot, mat: 'timber', asset: 'SM_Tripo_DesertCaravanWreck', sink: 0.75 };
/** 砂岩巨砾 Sandstone（3.38 × 2.88 × 2.54）：整块全身；埋 1.78 m 是半身 */
/** 半身掩体：风蚀卧石（Tripo 2026-11-27）长 / 块交替——卧石 A 3.6 × 1.0 × 1.6（低长流线形）、卧石 B 2.2 × 1.2 × 1.8（蘑菇形，埋 0.1 m 露 1.1 m）；原来是砂岩巨砾埋掉 1.8 m 只露个顶 */
let lowRockSeq = 0;
const lowRock = (at: V2, rot = 0): WbBlock => (lowRockSeq++ % 2 === 0
  ? { kind: 'box', at, size: [3.65, 1.9], h: 1.0, rot, mat: 'rock', asset: 'SM_Tripo_DesertLowRockA' }
  : { kind: 'box', at, size: [1.8, 1.6], h: 1.1, rot, mat: 'rock', asset: 'SM_Tripo_DesertLowRockB', sink: 0.1 });
const boulder = (at: V2, rot = 0, full = false): WbBlock => full
  ? { kind: 'box', at, size: [3.38, 2.54], h: 2.88, rot, mat: 'rock', asset: 'SM_Env_DesertSandstone' }
  : lowRock(at, rot);
/** 香炉 IncenseBurner（1.33 × 2.6 × 1.16）、火盆 Brazier（1.32 × 2.4 × 1.2）、红柳 Tamarisk（1.72 × 2.27 × 2.02，放大 1.5 倍） */
const burner = (at: V2): WbBlock => ({ kind: 'cyl', at, size: [0.65, 0.65], h: 2.6, mat: 'stone', asset: 'SM_Prop_DesertIncenseBurner' });
const brazier = (at: V2): WbBlock => ({ kind: 'cyl', at, size: [0.65, 0.65], h: 2.4, mat: 'rock', asset: 'SM_Tripo_DesertBrazier' });
const tamarisk = (at: V2): WbBlock => ({ kind: 'cyl', at, size: [1.3, 1.3], h: 3.4, mat: 'plant', asset: 'SM_Env_DesertTamarisk' });
/** 龟趺碑 Stele（1.68 × 3.8 × 2.14）：全身 */
const stele = (at: V2, rot = 0, s = 1): WbBlock => ({ kind: 'box', at, size: [1.68 * s, 2.14 * s], h: 3.8 * s, rot, mat: 'stone', asset: 'SM_Prop_DesertStele' });
/**
 * 白杨（程序化的树，同 1-4 / 1-A）：细高的干（挡路）+ 悬空的柱状树冠（只画不挡路）。2026-11-28 白模回补：构图概念图六个机位里城中都立着成簇的白杨。
 * tall = 树高，base = 树脚下的地面高度（街面 0、沙台 4）。都种在路线和视线之外（树干是实心的，探针会当成遮挡）。
 */
const NEED_POPLAR = '白杨：通直灰白树干 + 柱状树冠，黄绿叶，高 11–17 m（程序化的树，同 1-4）';
/** 丛生形白杨（pieces/flora.ts form 'clump'：矮干在 2.7 m 分三根斜主干、三道火苗）：概念图 ③ 井亭右手那棵 */
const NEED_POPLAR_CLUMP = '白杨：丛生：矮干分三根斜主干，黄绿叶';
const poplar = (x: number, z: number, tall = 13, base = 0, needs = NEED_POPLAR): WbBlock[] => [
  { kind: 'cyl', at: [x, z], size: [0.45, 0.45], top: base + tall - 1, mat: 'plant', needs },
  { kind: 'cyl', at: [x, z], size: [1.8, 1.8], top: base + tall, clear: base + 3.5, canopy: true, mat: 'plant', needs },
];

/**
 * 坐像殿（新做的程序化木构件，坐标和 pieces/ 里的件一一对应）。用户 2026-11-25「和概念图不一样的两处你也要补齐」——照概念图给坐像罩一座殿：
 * x 201.5–218、z 159–176，后墙、两山墙实心到檐口 15.5 m，正面（南）敞开、四根檐柱 r 0.45；歇山顶出檐 2 m，脊高约 21 m。
 * 东山墙收在 x 218：② 越过中坊望寺塔的视线在 z 159 处走 x ≈ 219.4，不能挡。
 */
const NEED_COLOSSUS_HALL = '坐像殿：罩住坐像的木构大殿，正面敞开（四根檐柱、幡、匾），后墙和两山实心，檐口 15.5 m、脊约 21 m（程序化木构件）';
const colossusHall = (): WbBlock[] => {
  const part = (b: Omit<WbBlock, 'name' | 'needs'>): WbBlock => ({ ...b, name: '坐像殿', needs: NEED_COLOSSUS_HALL });
  return [
    part({ kind: 'box', at: [209.75, 159.4], size: [16.5, 0.8], top: 15.5, mat: 'earth' }),
    part({ kind: 'box', at: [201.9, 167.5], size: [0.8, 17], top: 15.5, mat: 'earth' }),
    part({ kind: 'box', at: [217.6, 167.5], size: [0.8, 17], top: 15.5, mat: 'earth' }),
    ...[202, 206.2, 213.3, 217.6].map((x): WbBlock => part({ kind: 'cyl', at: [x, 175.5], size: [0.45, 0.45], top: 15.5, mat: 'timber' })),
    part({ kind: 'box', at: [209.75, 167.5], size: [20.5, 21], top: 21, clear: 15.5, canopy: true, mat: 'roof', landmark: '坐像殿' }),
  ];
};

const TIMBER_GATE = 'SM_Tripo_DesertTimberGate';
const PAGODA = 'SM_Tripo_DesertTemplePagoda', WELL = 'SM_Tripo_DesertWellPavilion', SHRINE = 'SM_Tripo_DesertPortalShrine';
/** 寺塔的层檐（悬空，只画不挡路） */
const eave = (size: number, top: number): WbBlock => ({ name: '寺塔', asset: PAGODA, kind: 'box', at: [230, 246], size: [size, size], top, clear: top - 0.5, canopy: true, mat: 'roof' });

export const WB_1_3: WhiteboxSpec = {
  id: '1-3',
  name: '沉沙古城',
  motif: '城市 · 三层并行',
  mood: '午后高日：街巷里是又深又冷的影，沙瀑从墙头倾进城里发亮；寺塔始终立在天际线上。',
  size: [400, 360],
  // 游戏内复核（2026-11-28）：238° 时太阳在出生 / ① / ② 机位的右侧、右后方，残门楼和店铺朝镜头的立面全是擦光，和概念图镜像；
  // 概念图是左后方来光（② 影子落右前方）、④ 和出口迎着光 → 挪到 315°
  sun: { azimuth: 315, elevation: 48 },
  wind: [0.71, 0.71],
  terrain: [
    // 平地是砾石 / 压实的土（照构图概念图的近景：灰褐砾石地 + 枯草碎石；亮黄的沙只在沙丘、沙台上，2026-11-27 地面散布那一步改）
    { op: 'base', h: 0, mat: 'gravel' },
    { op: 'noise', amp: 1.4, scale: 60, seed: 13 },
    // 城外远丘：只管天际线（落沙面朝东南）
    { op: 'ridge', pts: [[226, 28], [290, 18], [352, 32]], h: [8, 13, 9], stoss: 30, side: 1, mat: 'dune' },
    { op: 'ridge', pts: [[386, 66], [393, 150], [385, 236], [391, 322]], h: [9, 13, 10, 12], stoss: 26, side: -1, mat: 'dune' },
    { op: 'ridge', pts: [[56, 348], [170, 353], [290, 347], [372, 351]], h: [8, 11, 12, 8], stoss: 22, side: 1, mat: 'dune' },
    { op: 'ridge', pts: [[30, 334], [24, 262], [34, 206]], h: [8, 12, 7], stoss: 24, side: 1, mat: 'dune' },
    // 城内铺平
    { op: 'poly', pts: [...WALL_NE, ...WALL_SE, ...WALL_SW], h: 0, edge: 8, mode: 'set', mat: 'sand' },
    // 干壕（东、南、西南三面，城墙外 20 m）
    { op: 'channel', pts: [[352, 92], [358, 142], [362, 200], [356, 262], [338, 306], [276, 326], [222, 330], [128, 324], [86, 300], [68, 246], [62, 204]], half: 4, h: -2.5, bank: 6, mat: 'gravel' },
    // 巨型横沙丘：丘顶在城外西北（出生点），东南坡穿过残门漫进城里，扇脚落在长街西口（最陡 ≈ 13°）
    { op: 'mound', at: [104, 76], r: [150, 90], rot: 45, h: 13, mat: 'dune' },
    // 西坊：沙埋到屋檐的沙台（+4），东、南两面是沙堆坡
    { op: 'poly', pts: [[88, 160], [100, 140], [120, 136], [146, 148], [152, 186], [150, 226], [130, 246], [96, 250], [90, 242], [84, 200]], h: ROOF, edge: 12, mode: 'max', mat: 'dune' },
    // 北排店铺背后的屋顶沙台（+4）：后巷被沙填平；店铺进深只有 4 m，各段店铺背后再把沙填到后墙（巷口留着走沙坡）
    { op: 'poly', pts: [[162, 91.4], [176, 86], [214, 79], [250, 77], [288, 83], [292, 85.2], [290, 100], [262, 99.5], [212, 99.6], [161, 109]], h: ROOF, edge: 1.5, mode: 'max', mat: 'dune' },
    { op: 'poly', pts: [[167.7, 107], [181.9, 104.4], [182.7, 108.8], [168.6, 111.5]], h: ROOF, edge: 1, mode: 'max', mat: 'dune' },
    { op: 'poly', pts: [[195.2, 101.9], [208.5, 99.4], [228.4, 99], [228.4, 103.5], [209.3, 103.8], [196, 106.3]], h: ROOF, edge: 1, mode: 'max', mat: 'dune' },
    { op: 'poly', pts: [[238, 99], [252.4, 99], [252.4, 103.5], [238, 103.5]], h: ROOF, edge: 1, mode: 'max', mat: 'dune' },
    { op: 'poly', pts: [[265, 99], [277, 99], [277, 104], [265, 104]], h: ROOF, edge: 1, mode: 'max', mat: 'dune' },
    // 城墙：6 m 厚的夯土墙芯，两侧直壁，顶面能走。两面贴 Rampart（7.97 × 9 × 2.85，缩到 8 m 高，约 7 m 一段连排）
    { op: 'ramp', pts: WALL_NE, hs: flat(WALL_NE, WALL_TOP), half: 3, edge: 0, mode: 'max', mat: 'earth', asset: 'SM_Tripo_DesertRampart' },
    { op: 'ramp', pts: WALL_SE, hs: flat(WALL_SE, WALL_TOP), half: 3, edge: 0, mode: 'max', mat: 'earth', asset: 'SM_Tripo_DesertRampart' },
    { op: 'ramp', pts: WALL_SW, hs: flat(WALL_SW, WALL_TOP), half: 3, edge: 0, mode: 'max', mat: 'earth', asset: 'SM_Tripo_DesertRampart' },
    // 沙丘漫过墙头的两处（北墙西头、西墙北头）：沙面高过墙顶，从沙上直接走上墙头
    { op: 'mound', at: [153, 93], r: [36, 28], rot: 20, h: 9.2 },
    { op: 'mound', at: [103, 134], r: [30, 26], rot: 59, h: 9.2 },
    { op: 'paint', mat: 'dune', at: [153, 93], r: 9 },
    { op: 'paint', mat: 'dune', at: [103, 134], r: 8 },
    // 北墙三条马道：沙台 +4 → 墙头 +8（贴着墙里皮，约 11°）
    { op: 'ramp', pts: [[203.4, 81], [204.4, 86.4], [184.6, 90]], hs: [8, 8, 4], half: 2.5, edge: 0, mode: 'max', mat: 'earth' },
    { op: 'ramp', pts: [[245, 77.3], [245.3, 82.8], [225.1, 83.9]], hs: [8, 8, 4], half: 2.5, edge: 0, mode: 'max', mat: 'earth' },
    { op: 'ramp', pts: [[286.1, 82.7], [285.2, 88.1], [265.1, 84.9]], hs: [8, 8, 4], half: 2.5, edge: 0, mode: 'max', mat: 'earth' },
    // 东墙马道：墙头 +8 → 集市东口 0（约 15°）
    { op: 'ramp', pts: [[325.6, 114], [320.3, 115.6], [328.7, 143.6]], hs: [8, 8, 0], half: 2.5, edge: 0, mode: 'max', mat: 'earth' },
    // 三处巷口沙坡：街面 0 → 沙台 +4（约 19°）
    { op: 'ramp', pts: [[190.8, 114.9], [188.5, 102.6]], hs: [0, 4], half: 3.5, edge: 2, mode: 'max', mat: 'dune' },
    { op: 'ramp', pts: [[233, 111], [233, 98.5]], hs: [0, 4], half: 3.5, edge: 2, mode: 'max', mat: 'dune' },
    { op: 'ramp', pts: [[259, 111], [259, 98.5]], hs: [0, 4], half: 3.5, edge: 2, mode: 'max', mat: 'dune' },
    // 沙台东头的沙坡：下到东北坊
    { op: 'ramp', pts: [[288, 93], [303, 104]], hs: [4, 0], half: 4, edge: 2, mode: 'max', mat: 'dune' },
    // 西坊沙台东沿的沙堆坡：下到寺院西巷（屋顶线从这里插进前庭）
    { op: 'ramp', pts: [[146, 222], [167, 222]], hs: [4, 0], half: 4, edge: 3, mode: 'max', mat: 'dune' },
    // ③ 集市井台：下沉 2 m，三面台阶（西北接长街、西南去门楼、东接马道）
    { op: 'disc', at: [292, 152], r: 15, h: -2, edge: 0.6, mode: 'min', mat: 'stone' },
    { op: 'ramp', pts: [[277, 137], [283.5, 143.5]], hs: [0, -2], half: 4.5, mat: 'stone' },
    { op: 'ramp', pts: [[282, 169.3], [285.8, 162.8]], hs: [0, -2], half: 4.5, mat: 'stone' },
    { op: 'ramp', pts: [[311, 148.4], [303.6, 149.6]], hs: [0, -2], half: 4.5, mat: 'stone' },
    // ④ 坐像的台基（1.7 m）：台基块 PlatformBlock（4.48 × 2.86 × 3.97）缩到 0.6 倍，5 × 5 拼成 13.4 × 11.9 m（连坐像往西挪了 2 m：坐像殿的东墙要让开 ② 望寺塔的视线）
    { op: 'poly', pts: [[203.3, 163], [216.7, 163], [216.7, 175], [203.3, 175]], h: 1.72, edge: 0.3, mode: 'max', mat: 'stone', asset: 'SM_Tripo_DesertPlatformBlock' },
    // 东墙豁口：塌下来的土石堆（走得过去）
    { op: 'mound', at: [338, 206], r: [9, 11], h: 2.4, mat: 'rock' },
    // 塔后塌坑（−10 m）+ 贴壁坡道
    { op: 'disc', at: PIT, r: 19, h: -10, edge: 0.8, mode: 'min', mat: 'rock' },
    // 坑底（2026-11-29 自查）：原来整个坑连底带壁都是岩，出口机位看下去坑底是一片粉色条纹岩面；
    // 概念图坑底是砾石、通往暗渠口的一道沙，北壁上几股沙瀑落下来堆成沙锥（沙瀑在 fxMaps.ts）
    { op: 'paint', mat: 'gravel', at: PIT, r: 14 },
    { op: 'paint', mat: 'sand', pts: [[279, 252], [274, 248]], half: 2.2 },
    { op: 'mound', at: [278.6, 243.2], r: [4.6, 3.6], h: 1.8, base: -10, rot: 0, mat: 'dune' },
    { op: 'mound', at: [283.4, 242.2], r: [4.6, 3.6], h: 1.8, base: -10, rot: 0, mat: 'dune' },
    { op: 'mound', at: [289.4, 243.2], r: [4.6, 3.6], h: 1.8, base: -10, rot: 0, mat: 'dune' },
    { op: 'ramp', pts: PIT_RAMP, hs: PIT_RAMP_H, half: 4.5, mat: 'earth' },
    // 铺地：长街、去门楼的巷子、寺院前庭、南门大道
    { op: 'paint', mat: 'road', half: 7.5, pts: [[166, 123.6], [212, 115], [256, 115], [268, 124], [277, 137]] },
    { op: 'paint', mat: 'road', half: 4, pts: [[282, 169.3], [262, 192], [247, 208.5]] },
    { op: 'paint', mat: 'stone', closed: true, pts: [[182, 180.5], [242.5, 180.5], [244, 232], [206, 238], [180, 232]] },
    { op: 'paint', mat: 'road', half: 3.5, pts: [[177, 312], [177, 284], [210, 268], [232, 262], [258, 268]] },
  ],
  blocks: [
    // ── 城墙：残门楼（角楼被沙和墙芯埋住 8 m）、角楼、马面、南门 ──
    // 两座残门楼：正面（壁画）朝西北，对着从丘顶冲下来的玩家；沙和墙芯埋住下半截，露出地面 5–7 m
    // 放大（2026-11-29 自查）：① 机位两座楼在 25 m 外侧对镜头、只占画面一条窄边，东楼被沙埋得只露 4 m；概念图两座楼左右夹住画面、
    // 宽面朝镜头，左手（东楼）最高 → 西楼 ×0.85 → 1.1、东楼 ×0.72 → 0.95、东楼顶 12 → 15.5 m
    ...bastion('西残门楼', [112, 120], 1.1, 216, 15.6, 2, true),
    ...bastion('东残门楼', [140, 100], 0.95, 216, 15.5, 2.4, true),
    ...bastion('西角楼（坐在墙芯上，把西墙墙头截断）', [88, 160], 0.85, 180, 15.6, 0, true),
    // 北墙两座马面（贴在墙外皮，高出墙头 5 m）：西边一座正好从长街西口越过沙台望得见（构图概念图 ② 左上的敌楼）
    ...bastion('北墙马面', [223.5, 72], 1, 183, 13),
    ...watchHouse([223.5, 72], 183, 13),
    ...bastion('北墙东马面', [269, 73.3], 1, 171, 13),
    // 东墙马面 + 敌楼：③ 进场望过去立在集市后面的墙上（构图概念图 ③ 左侧）
    ...bastion('东墙马面', [343.6, 173.9], 1, 95, 13),
    ...watchHouse([343.6, 173.9], 95, 13),
    // 三座角楼：斜着骑在城墙转角外侧，顶上各一座敌楼（东北角楼正对长街尽头，是 ② 的对景）
    ...bastion('东北角楼', [327.3, 97.8], 1, 129, 13),
    ...watchHouse([327.3, 97.8], 129, 13),
    ...bastion('东南角楼', [322.3, 299.2], 1, 40, 13),
    ...watchHouse([322.3, 299.2], 40, 13),
    ...bastion('西南角楼', [96.5, 288], 1, -54, 13),
    ...watchHouse([96.5, 288], -54, 13),
    ...gateway('南门', [177, 309], 1, 0),
    // 墙头外沿的垛墙（1.1 m，墙头线的半身掩体）
    parapet([194.6, 80.3], 19, 10.4),
    parapet([229.4, 75.9], 15, 3.2),
    parapet([270.8, 78.1], 17, -9),
    parapet([306.1, 90.6], 18, -29.2),
    parapet([330.5, 122.7], 18, -73.3),
    parapet([338.2, 162.8], 21, -84.6),
    // 东墙豁口的碎石
    boulder([341, 200], 20),
    boulder([334, 212], -15, true),

    // ── ① 灌沙城门：沙坡上的驼队残骸、塌柱、半埋塔刹（东西两簇，中间是冲下来的沙路）──
    wreck([120.5, 127], 30, true),
    goods([125.5, 123.5], -10),
    { kind: 'cyl', at: [126, 132.5], size: [1.2, 1.2], h: 2.5, mat: 'stone', asset: 'SM_Tripo_DesertFinial', sink: 3 },
    coverWall([146, 110.5], 35),
    coverWall([150, 130], 105),
    columnRuin([142, 133], -40),

    // 城门内的白杨（构图概念图「出生」「①」：东残门楼背后街口两棵、西坊沙台东坡两棵、沙台上靠西墙两棵、沙台东南三棵）
    ...poplar(163.5, 110.5, 15, 1.9), ...poplar(165, 114.5, 16, 1.3),
    ...poplar(158.5, 177, 14, 1.1), ...poplar(160, 185, 13, 1),
    ...poplar(102.5, 214.5, 13, 4), ...poplar(100.5, 208, 12, 4),
    ...poplar(146.5, 209.5, 12, 4), ...poplar(131, 251, 12, 2.4), ...poplar(134.5, 247.5, 13, 2.9),

    // ── ② 三路长街：北排店铺（背后是沙台）、南排店铺（留两处空档：正对寺塔的巷子、去集市的街口）──
    // 北排（店面朝南）。第二排是 ② 进场左手贴脸的那座（构图概念图 ② 左：山墙壁画的二层店铺，屋脊高过街面 11 m）——放大到 1.28 倍，往东挪 0.8 m 让开西边巷口沙坡
    ...shops([175.9, 111.5], 2, 1.2, 10.6, true),
    ...shops([203.2, 106.45], 2, 1.28, 10.6, true),
    ...shops([221.2, 105], 2, 1.2, 0, true),
    ...shops([245.2, 105], 2, 1.2, 0, true),
    ...shops([270.3, 105.45], 2, 0.92, 0, true),
    // 南排（店面朝北，转 180°）。第二排是 ② 进场右手那座（构图概念图 ② 右：莲花壁画山墙，屋顶上站怪）——放大到 1.06 倍
    ...shops([182.55, 130.7], 2, 1.2, 190.6),
    ...shops([206.08, 125.81], 2, 1.06, 190.6),
    ...shops([230.2, 125], 2, 1.2, 180),
    ...shops([253.3, 124.55], 2, 0.92, 180),
    // 街口东侧、西侧各一对（把长街收向集市西北台阶）：③ 进场两侧框景的高墙（构图概念图 ③ 左右两面到画面顶的山墙）——山墙朝街，左（东）边是壁画山墙，右（西）边是素山墙
    ...gableShops([280.35, 125.1], -1, 1),
    ...gableShops([264.65, 135.9], 1, 1),
    // 长街东头的坊门（TimberGate 9.16 × 6.8 × 3.02，朱红木门框，正面朝西）：长街的对景（构图概念图 ② 正中，街尽头一座门）；两柱之间净宽 6.2 m，通东北坊
    { name: '坊门', asset: TIMBER_GATE, kind: 'box', at: [281, 109.17], size: [1.5, 1.5], h: 6, rot: -90, mat: 'timber' },
    { name: '坊门', asset: TIMBER_GATE, kind: 'box', at: [281, 116.83], size: [1.5, 1.5], h: 6, rot: -90, mat: 'timber' },
    { name: '坊门', asset: TIMBER_GATE, kind: 'box', at: [281, 113], size: [9.16, 3.02], top: 6.8, clear: 5, rot: -90, canopy: true, mat: 'timber' },
    // 坊门背后的东北坊（原来只有一座房，从长街望过去街尽头是空的）：门两侧各一座瓦顶民居、墙根一座平顶屋、门左一棵白杨
    ...gable([288, 105.5], 4),
    ...gable([291.5, 121.5], -55),
    ...flatHouse([312, 107], -30),
    ...poplar(284.5, 102, 12),
    // 街面掩体：拒马、货堆、货摊、残车（靠两边摆，中间留 8 m 跑道）
    barricade([204.5, 122.5], 60),
    barricade([226, 109], -60),
    goods([222, 121], 0, true),
    goods([198, 111.5], 10, true),
    goods([231, 121.3], 20),
    wreck([239, 121.5], 15),
    ...stall([210, 108.8]),
    // 沙台上：埋到屋檐的平顶屋（屋面能走，屋顶小间是全身掩体）、矮墙（半身）
    ...flatHouse([178, 98.5], 10, ROOF + 0.3),
    ...flatHouse([199, 94], 10, ROOF + 0.3),
    ...flatHouse([241, 93.5], 0, ROOF + 0.3),
    ...flatHouse([272, 94.5], 0, ROOF + 0.3),
    coverWall([218, 93]),
    coverWall([254, 95], 90),

    // ── 中坊：长街和寺院之间的土坯房（成簇，中间留出正对寺塔的巷子 x 212–226）──
    ...hall([184, 139], 10),
    ...flatHouse([192.7, 139.5], 10),
    ...gable([203, 150], 94),
    ...flatHouse([176, 152], -5),
    ...gable([188.5, 158], 10),
    ...flatHouse([181, 168.5]),
    ...hall([236, 137], -6),
    ...flatHouse([244.2, 137.5], -6),
    ...gable([232, 150], 84),
    ...flatHouse([243, 152.5]),
    ...gable([254.5, 151], 93, 1.8),
    ...gable([241, 165.5]),
    ...flatHouse([197, 163], 6),
    ...flatHouse([231.5, 162], -4),
    // 沙扇脚下半埋的两座
    ...flatHouse([162, 144], 14),
    ...gable([155, 163], 82, 1.6, 1.8),

    // ── ③ 集市井台：井亭（Well 放大 1.8 倍，偏东南；③ 的落点留在井台中间）、货摊、拒马、货堆 ──
    // 井亭（资产放大 2.4 倍，8.2 m）：构成复核（2026-11-26）——1.8 倍时从街口望进下沉的井台只有一个小点，③ 没有中心物
    // 2026-11-28 换成朱柱灰瓦四柱井亭 WellPavilion（2.88 × 3.4 × 2.23 → 6.91 × 8.16 × 5.35）：四柱 + 石井栏实心，歇山瓦顶（出檐 + 屋脊）悬空
    ...([[-2.95, -2.2], [2.95, -2.2], [-2.95, 2.2], [2.95, 2.2]] as V2[]).map(([dx, dz]): WbBlock => ({ name: '井亭', asset: WELL, kind: 'cyl', at: [298 + dx, 157 + dz], size: [0.4, 0.4], top: 3.9, mat: 'timber' })),
    { name: '井亭', asset: WELL, kind: 'cyl', at: [298, 157], size: [1.5, 1.5], top: -0.9, mat: 'stone' },
    { name: '井亭', asset: WELL, kind: 'box', at: [298, 157], size: [6.91, 5.35], top: 5.1, clear: 3.87, canopy: true, mat: 'roof', landmark: '井亭' },
    { name: '井亭', asset: WELL, kind: 'box', at: [298, 157], size: [4.2, 2.2], top: 6.16, clear: 5.1, canopy: true, mat: 'roof' },
    barricade([280.5, 152], 90),
    // 井台里贴着台壁的摊棚（构图概念图 ③：井亭两侧一圈带布篷的摊子，篷顶正好齐眼高）：北壁两座、南壁一座（顶替原来的拒马），都在场地中心 11.7 m 之外
    ...stall([290.9, 139.4], 5),
    ...stall([297.3, 140.6], -25),
    ...stall([294.6, 164.4], 15),
    goods([294, 143.5], 15),
    goods([304, 159.5], -20),
    goods([301.5, 143.5], 20, true),
    goods([279.8, 158.5], 0, true),
    // 日常小件：井台里一盘石磨、东南壁前一道晾布绳、井亭北边一张晒粮的席；长街北排檐下一张茶桌，两排店铺的墙角各两只灯笼
    { needs: NEED_MILL, kind: 'cyl', at: [303.5, 145.5], size: [0.6, 0.6], h: 0.95, rot: 30, mat: 'stone' },
    { needs: NEED_LINE, kind: 'box', at: [300.5, 162.3], size: [4.4, 0.4], h: 2.4, rot: 39, mat: 'timber' },
    { needs: NEED_MAT, kind: 'box', at: [303.5, 150], size: [1.9, 1.25], h: 0.1, rot: 20, mat: 'plant' },
    { needs: NEED_TABLE, kind: 'box', at: [228.5, 108.9], size: [1.5, 1.9], h: 0.75, rot: 0, mat: 'timber' },
    { needs: NEED_LANTERN, kind: 'cyl', at: [213.3, 107.9], size: [0.15, 0.15], h: 2.7, rot: -90, mat: 'timber' },
    { needs: NEED_LANTERN, kind: 'cyl', at: [229.9, 107.6], size: [0.15, 0.15], h: 2.7, rot: -90, mat: 'timber' },
    { needs: NEED_LANTERN, kind: 'cyl', at: [221.4, 122.5], size: [0.15, 0.15], h: 2.7, rot: 90, mat: 'timber' },
    { needs: NEED_LANTERN, kind: 'cyl', at: [239.2, 122.5], size: [0.15, 0.15], h: 2.7, rot: 90, mat: 'timber' },
    // 井台沿上的货摊（三面台阶之间）
    ...stall([275.5, 153], 90),
    ...stall([297, 134]),
    ...stall([309, 164], 60),
    ...stall([296, 171.5]),
    ...stall([305.8, 140.4], -50),
    ...stall([309.1, 157.6], 72),
    goods([308, 139], 25, true),
    // 集市背后的白杨（③ 进场：井亭后面两棵、右手一棵高的）。右手那棵照概念图是低处三叉的丛生形
    ...poplar(287.5, 173.5, 14, 0, NEED_POPLAR_CLUMP), ...poplar(310.5, 178.5, 12), ...poplar(314.5, 175.5, 13),

    // ── 东北坊、东坊：马道脚下和去门楼的巷子两侧 ──
    ...flatHouse([305, 116], 20),
    ...gable([313.5, 130.5], 106),
    ...gable([257.5, 181], 47, 1.8),
    ...hall([281, 195], 47),
    ...flatHouse([272, 206.5], 47),
    ...gable([266, 220]),
    ...hall([306, 187], 98),
    ...flatHouse([318, 170], -12),
    ...gable([298, 214], 10),
    ...flatHouse([315, 230], 6),
    ...flatHouse([250.5, 191], 0),
    ...flatHouse([291, 182], 47),
    ...gable([318, 201], 80),
    ...gable([322, 250], 80),
    // 塌坑北墙背后一座平顶屋（构图概念图「出口」：垛口墙头上方露出一个平顶小间）
    ...flatHouse([280, 216.5]),

    // ── ④ 寺院前庭：坐像殿（北，正面敞开，殿里坐像坐在台基上）、两侧二层回廊（后墙实心，廊下能走）、门楼（东）、围墙 ──
    { name: '坐像', asset: 'SM_Tripo_DesertSeatedColossus', kind: 'box', at: [210, 169], size: [7.18, 5.86], top: 13.72, mat: 'stone', landmark: '坐像' },
    ...colossusHall(),
    ...[184.1, 191.5, 198.9, 206.3].flatMap(z => cloister([180.3, z], 90)),
    ...[183.9, 191.3, 198.7].flatMap(z => cloister([244.3, z], -90)),
    // 回廊北头各折两跨朝南，和坐像一起围住前庭北面（坐像两侧各留一条 12 m 的巷口）；西北转角那一跨换成高出廊顶的二层楼阁（构图概念图 ④ 正中偏右）
    ...cornerPavilion([183.3, 181.2]), ...cloister([189.7, 178.7], 0),
    ...cloister([234.9, 178.5], 0), ...cloister([242.3, 178.5], 0),
    ...gateway('门楼', [245.4, 208.5], 0.9, 90),
    // 寺院围墙（PosthouseWall 放大 1.4 倍，4.5 m 高）：门楼往南、再折向东隔开塌坑；东回廊往北接到民居（从集市来只能穿门楼）
    yardWall([245.4, 221.4], 2, 1.4, 90),
    ...crenelWall([268.57, 228.9], 12),
    yardWall([245.6, 173.4], 2, 1.4, 90),
    // 前庭掩体：碑 ×4、香炉、矮墙 ×2、塌柱（构图概念图 ④：门楼内左前一块贴脸的大碑、院里三块碑立在一只冒烟的大香炉两侧；碑面朝东对着门楼）
    stele([204, 196], 90),
    stele([220, 196], 90),
    burner([200.5, 203.5]),
    stele([198, 214]),
    stele([234.3, 213.6], 90, 0.75),
    // 彩绘矮墙（构图概念图 ④ 右前：门楼内一道画着飞天的矮墙，两段连排）
    ...lowWall([203, 224]),
    ...lowWall([233, 197.5], 90, 2),
    columnRuin([194, 203], 25),
    // 生活痕迹（2026-11-29 验收清单第 9 条：前庭只有碑和香炉）：殿前一对火盆、矮墙和碑脚下的供罐、门楼内一堆没搬走的供物
    brazier([207, 194.5]),
    brazier([217, 194.5]),
    { kind: 'box', at: [206.5, 225.6], size: [1.03, 0.99], h: 1.05, mat: 'earth', asset: 'SM_Prop_DesertUrns' },
    { kind: 'box', at: [196.6, 216.2], size: [1.03, 0.99], h: 1.05, mat: 'earth', asset: 'SM_Prop_DesertUrns' },
    { kind: 'box', at: [231.5, 216.8], size: [1.68, 1.28], h: 1.1, rot: 30, mat: 'timber', asset: 'SM_Tripo_DesertGoodsPile', sink: 0.5 },
    // 前庭西南角的配殿（构图概念图 ④ 正中偏左：回廊南头接着一排瓦顶殿）；屋顶线从它北边的巷口插进前庭
    ...hall([177, 231.5], 90),
    // 白杨：补给营东墙外一簇三棵（④ 进场左手越过院墙的那簇高树；原来门楼内那棵离机位太近，成了贴脸的一根大柱子）、配殿旁两棵、西回廊背后一排三棵（越过廊顶看得见，也是出生 / ① 望寺塔时塔右的那簇树）
    ...poplar(205.5, 245.2, 17), ...poplar(207.5, 250.5, 16), ...poplar(200.6, 243.6, 15), ...poplar(184, 228.5, 14), ...poplar(186.5, 233.5, 13),
    ...poplar(175, 183, 17), ...poplar(175.3, 188.5, 16), ...poplar(174.8, 194, 17), ...poplar(189.5, 173.5, 15),

    // ── 寺塔（31 m，全图地标）：下半截塔身 + 收分的上半截，层檐悬空 ──
    // 构成复核（2026-11-26）：22 m 时出生丘顶看过去只高出天际线 2°，城像一条平线；资产整体放大 1.4 倍，出生第一眼高出 4.5°
    { name: '寺塔', asset: PAGODA, kind: 'box', at: [230, 246], size: [13.9, 14.1], top: 18.2, mat: 'timber' },
    { name: '寺塔', asset: PAGODA, kind: 'box', at: [230, 246], size: [9.2, 9.4], top: 31, mat: 'timber', landmark: '寺塔' },
    eave(17.4, 6.9), eave(16.5, 12.6), eave(15.7, 18.3), eave(12.3, 23), eave(11.5, 27.3), eave(10.4, 31),
    tamarisk([247, 238]),
    // 坑沿上的两棵白杨（构图概念图「出口」：寺塔左右各一棵）
    ...poplar(252.5, 246, 11), ...poplar(240, 257, 15),

    // ── 塔院补给营：矮院墙（PosthouseWall 缩到 2.4 m）围出的小院，北、东南两处开口；商人的三座货摊 + 四只火盆 ──
    yardWall([179.5, 241], 3, 0.75),
    yardWall([197.7, 241], 3, 0.75),
    yardWall([174, 253.8], 7, 0.75, 90),
    yardWall([188.6, 266.6], 8, 0.75),
    yardWall([203.2, 248.3], 4, 0.75, 90),
    ...stall([181, 260], 20),
    ...stall([188.5, 261.5]),
    ...stall([196, 260], -20),
    brazier([179, 246.5]),
    brazier([198, 246.5]),
    brazier([177.5, 256]),
    brazier([199.5, 256]),

    // ── 塌坑：暗渠口（出口祭坛 PortalShrine 缩到 0.8 倍，立在坑底西北壁前）+ 坑口碎石 ──
    { name: '暗渠口', asset: SHRINE, kind: 'box', at: off([272, 246], 45, -2.92, 0), size: [1.9, 2.64], top: -1.2, rot: 45, mat: 'stone' },
    { name: '暗渠口', asset: SHRINE, kind: 'box', at: off([272, 246], 45, 2.92, 0), size: [1.9, 2.64], top: -1.2, rot: 45, mat: 'stone' },
    { name: '暗渠口', asset: SHRINE, kind: 'box', at: [272, 246], size: [7.74, 2.64], top: -1.2, clear: -5, rot: 45, canopy: true, mat: 'stone', landmark: '暗渠口' },
    boulder([262, 258], 20),
    boulder([296, 282], -25),
    boulder([308, 244], 15, true),

    // ── 西坊埋屋区（沙台 +4 上）：三簇埋到屋檐的平顶屋，各有一座还露着半截的殿 / 民居 ──
    ...flatHouse([108, 158], 8, ROOF + 0.3),
    ...flatHouse([123, 152], 0, ROOF + 0.3),
    ...gable([136, 163], -6, 1.4, 3.3),
    ...flatHouse([104, 178], 0, ROOF + 0.3),
    ...flatHouse([119, 181], 5, ROOF + 0.3),
    ...flatHouse([137, 187], 0, ROOF + 0.3),
    ...flatHouse([127, 168], -4, ROOF + 0.3),
    ...flatHouse([134, 176.5], 6, ROOF + 0.3),
    ...hall([105, 201], 0, 1.2, 3.6),
    ...flatHouse([126, 205], -8, ROOF + 0.3),
    ...flatHouse([140, 203], 3, ROOF + 0.3),
    ...flatHouse([110, 222], 0, ROOF + 0.3),
    ...flatHouse([121, 238], 10, ROOF + 0.3),
    ...gable([131, 231], 12, 1.4, 3.3),
    // 沙台东沿还露着半截的殿（怪从屋顶跃下寺院西巷）
    ...hall([153, 200], 90, 1.5, 3.6),
    // 埋屋藏宝：宝藏堆 + 两段矮墙
    { kind: 'box', at: [115, 227.5], size: [2.6, 1.93], h: 1.8, mat: 'timber', asset: 'SM_Tripo_DesertTreasureHoard' },
    coverWall([121, 216], 20),
    coverWall([113, 233.5], 90),
    // 墙头藏宝：经函
    { kind: 'box', at: [235.5, 76.2], size: [1.52, 0.58], h: 2.46, rot: 3, mat: 'timber', asset: 'SM_Prop_DesertReliquary' },

    // ── 西南坊、东南角：露在沙外的土坯房 ──
    ...hall([112, 264], 8),
    ...flatHouse([124.5, 274.5], 8),
    ...gable([150, 266], 85),
    ...hall([141, 290], 6),
    ...flatHouse([124, 291], 6),
    ...gable([209, 288], -10, 1.8),
    ...flatHouse([219.5, 293.5], -10),
    ...hall([252, 290], -12),
    ...gable([309, 272], 24),
    ...gable([137, 258], -10),
    ...flatHouse([161, 249]),
    ...flatHouse([163.5, 285], 4),
    ...gable([193, 289], 5),
    ...hall([283, 292], -14),
    ...flatHouse([299.5, 297], -20),
  ],
  // 可玩区：城里 + 走得到的墙头 + 城外的沙丘（西北）。别处的城墙外面够不着，南门、东墙豁口外各留一小块
  play: [[54, 56], [112, 32], [172, 42], [198, 62], [199.6, 79.2], [213.7, 76.5], [250, 74.5], [288.5, 80.5], [324.2, 100.2], [336.5, 141.5], [340.5, 184],
    [340.5, 196], [350, 198], [350, 214], [340.5, 216], [336.5, 258.3], [320, 296], [270.5, 307.5], [222, 311.5], [186, 311.5], [184, 320], [170, 320], [168, 311.5],
    [129.5, 305.5], [100, 286], [87.5, 242.5], [81.5, 200], [85.5, 159.5], [72, 150], [50, 112]],
  spawn: { id: 'S', name: '出生 · 城外丘顶', at: [106, 78], yaw: 146 },
  strongholds: [
    { id: '1', name: '灌沙城门', at: [134, 121], r: 24, note: '2 波 7 只：灌沙伏击（跳鼠 ×2 + 沙魇 + 墙头蝎卫）→ 沙坡滚火（火浣鼠 ×2 + 跳鼠）；沙坡上往下打' },
    { id: '2', name: '三路长街', at: [214, 115], r: 26, note: '2 波 9 只：街面 / 屋顶沙台 / 墙头三条线，镇墓兽沿街冲锋 + 邪飞天压街' },
    { id: '3', name: '集市井台', at: [289, 152], r: 26, note: '2 波 10 只：井台蜃影 → 集市乱战；下沉 2 m，三面台阶' },
    { id: '4', name: '寺院前庭', at: [212, 208], r: 28, note: '3 波 14 只含 2 精英（沙王卫队）；坐像 + 两侧二层回廊' },
  ],
  guards: [
    { id: 'G1', name: '长街西口', at: [178, 121], note: '跳鼠 ×3 + 沙魇（沙扇脚下）' },
    { id: 'G2', name: '街口折角', at: [264, 119], note: '蝎卫 ×2 + 跳鼠 ×2（长街折向集市处）' },
    // 遭遇节奏（2026-11-29）：原来守在门楼里（237, 208.5），离 ④ 寺院前庭只 3 m，和高潮战连成一场；挪到 ③ → 门楼半路的坊巷，
    // 打完这一小仗安静地穿过门楼，进门看见坐像和回廊再开 ④
    { id: 'G3', name: '寺前坊巷', at: [263, 188], note: '跳鼠 ×3 + 蝎卫（③ 去寺院半路的巷口）' },
    { id: 'G4', name: '埋屋守军', at: [127, 216], note: '蝎卫 + 跳鼠 ×2 + 沙魇（守埋屋藏宝，调查时惊动）' },
  ],
  entries: [
    { id: 'N1', name: '西墙漫沙处', at: [95, 129], mode: 'walk' },
    { id: 'N2', name: '北墙漫沙处', at: [150, 84], mode: 'walk' },
    { id: 'N3', name: '南门', at: [177, 303], mode: 'walk' },
    { id: 'N4', name: '东墙豁口', at: [337, 206], mode: 'walk' },
    { id: 'N5', name: '北墙墙头跃下沙台', at: [258, 88.5], mode: 'jump', from: [258, 79.6] },
    { id: 'N6', name: '西坊屋顶跃下', at: [163, 200], mode: 'jump', from: [154.5, 200] },
  ],
  caches: [
    { id: 'C1', name: '墙头藏宝', at: [238, 77.7], r: 12, note: '北墙墙头、马面旁，无守军，强化' },
    { id: 'C2', name: '埋屋藏宝', at: [118.5, 226], r: 14, note: '西坊埋屋屋顶之间，有守军，武器（保底精良）' },
  ],
  exit: { id: 'E', name: '出口 · 暗渠口', at: [276.5, 250] },
  extras: [
    { id: 'camp', kind: 'camp', name: '塔院补给营', at: [188.5, 251], r: 10, note: '商人、安全区 10 m' },
  ],
  routes: [
    { id: 'main', name: '金线：丘顶 → ① → ② → ③ → 门楼 → ④ → 绕寺塔 → 坑口坡道 → 暗渠', kind: 'main',
      via: ['S', [126, 110], '1', 'G1', '2', 'G2', [280, 140], '3', [282, 169.3], 'G3', [249, 208.5], '4', [213, 246], [232, 262], [258, 268], 'E'] },
    { id: 'A', name: '墙头线：破口上墙 → 北墙（墙头藏宝）→ 东墙马道下到集市', kind: 'alt',
      via: ['1', [154, 93.5], [190, 83.4], 'C1', [300, 89.7], [320.3, 115.6], [328.7, 144.5], [312, 148.3], '3'] },
    { id: 'B', name: '屋顶线：西坊埋屋屋顶（埋屋藏宝）→ 沙堆坡直插寺院前庭', kind: 'alt',
      via: ['1', [122, 166], [116, 192], 'C2', [146, 222], [170, 222], '4'] },
  ],
  sights: [
    { from: 'S', to: '寺塔', why: '出生第一眼看得见寺塔' },
    { from: '1', to: '寺塔', why: '① 冲下沙扇时朝着寺塔' },
    { from: '2', to: '寺塔', why: '② 南排空档的巷子正对寺塔' },
    { from: 'C1', to: '寺塔', why: '墙头线的回报：越过两排屋顶看寺塔' },
    { from: '3', to: '寺塔', why: '③ 井台里望得见寺塔（往西南去前庭）' },
    { from: '4', to: '寺塔', why: '④ 看得见寺塔' },
    { from: '4', to: '坐像', why: '④ 前庭正对坐像' },
    { from: [272, 263.5], to: 'E', why: '坑口平台（坡道起点）俯看坑底的暗渠口' },
  ],
  views: [
    { name: 'concept', title: '概念图机位（自南向北斜俯瞰）', eye: [205, 230, 470], look: [205, 0, 195], fov: 36 },
  ],
};
