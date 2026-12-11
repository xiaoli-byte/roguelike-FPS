/**
 * 雷泽雷神擂台的尺寸约定（设计见 docs/level-design/chuanzang-combat-v1.md 4.5）：圆形的湖，湖心 (0, 0)，湖面高度 0，x 东、z 南。
 * 原来的 4-4 神山海子场景已随开放大图删掉（tag open-world-final）；雷神的招式按这几个数写，新的首领场要照这个尺寸搭，或者连这里一起改。
 */
export type V2 = readonly [number, number];

/** 湖：deepR 以内是深水（走不进去）；deepR–shoreR 是浅水 / 碎石滩过渡；shoreR–shoreOuterR 是能走的湖岸，再往外是雪山坡 */
export const LAKE = {
  deepR: 46,
  shoreR: 52,
  shoreOuterR: 75,
  /** 正常水位（世界 y） */
  level: 0,
  /** 湖底最深处（湖心岛和湖岸之间的那一圈） */
  bottom: -7,
  /** 冰川湖的青绿：深处 / 近岸（概念图乙；和 4-1 的圣湖同一组颜色，同一章的湖是一种水） */
  deep: '#08637c',
  shallow: '#1fa3a6',
};

/** 湖心岛：顶面高出水面 h，上面是终局的灵火坛 */
export const ISLAND = { x: 0, z: 0, r: 9, h: 1.5 };

/**
 * 雷泽雷神的龙身沿这一圈盘在湖里，6 段身子轮流拱出水面——拱起来的身段是从湖岸到湖心岛的路（首领战里做，这里只记数据）。
 * 头和上身从湖心岛北侧的漩涡里升起。
 */
export const COIL = { r: 28, segments: 6, headAt: [0, -16] as V2 };
