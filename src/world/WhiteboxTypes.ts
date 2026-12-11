/**
 * 关卡「平面图」的数据类型。名字里的 Whitebox 是手写白盒年代留下的（那套十五关手写平面图 2026-12-11 已拆）：
 * 现在的平面图由 UnitySceneAdapter 从场景文档编出来（房间 = 入口 / 各据点 / 出口，通道 = 主线顺序），给行旅图、隐秘入口、藏宝点用。
 */

/** Floor-plan coordinates in metres. X points right, Y becomes world +Z. */
export type WhiteboxPoint = [number, number];

export interface WhiteboxPlan {
  id: string;
  title: string;
  bounds: WhiteboxPoint;
  rooms: { id: string; label: string; polygon: WhiteboxPoint[]; labelAt: WhiteboxPoint }[];
  passages: { id: string; from: string; to: string; points: WhiteboxPoint[]; width: number; kind: 'main' | 'optional' | 'return'; note: string }[];
  entry: { room: string; at: WhiteboxPoint };
  /** Boss arrival is a separate safe room; facing is a target point, not a direction vector. */
  preparation?: { room: string; at: WhiteboxPoint; facing: WhiteboxPoint; label: string };
  exit: { room: string; at: WhiteboxPoint };
  mainRoute: string[];
  encounters: { id: string; at: WhiteboxPoint; room: string; label: string; roster: string; timing: string; facing: WhiteboxPoint;
    /** Encounter ids that must be cleared before this one can trigger. */
    requires?: string[] }[];
  rewards: { at: WhiteboxPoint; room: string; label: string;
    /** 'weapon:<id>' / 'weapon:<id>:<品质>' / 'weapon:min=N' 是带参数的武器奖励（Unity 场景文档的奖励串，见 rewardRules.parseWeaponReward）；'pet…' 是灵兽封印 */
    reward?: 'coins' | 'scroll' | 'weapon' | 'heal' | 'upgrade' | `weapon:${string}` | 'pet' | `pet:${string}`;
    /** Empty means freely available; otherwise each authored encounter must be cleared. */
    requires?: string[] }[];
}

export interface WhiteboxRect { minX: number; minZ: number; maxX: number; maxZ: number }

/**
 * 熔岩地面的栅格掩码（世界坐标）：老白盒关卡的熔岩（world/Lava.ts 的 LavaSystem）和火麒麟 / 火鼍等敌人的熔岩查询用这个形状。
 * The floor stays at floorY and the player can walk, jump or be knocked onto it (LavaSystem hurts them and lifts
 * them back to safe ground); enemy navigation treats lava as blocked. There is no collision fence.
 */
export interface WhiteboxLava {
  minX: number;
  minZ: number;
  cols: number;
  rows: number;
  /** Cell size in metres. */
  cell: number;
  /** 1 = lava, row-major (z * cols + x). */
  mask: Uint8Array;
  /** Lava cells merged into rectangles (surface mesh, nav rasterisation). */
  rects: WhiteboxRect[];
}

/** 这张图的平面数据：平面图 + 可走范围（场景文档的包围矩形） */
export interface WhiteboxMetadata {
  title: string;
  plan: WhiteboxPlan;
  floorRects: WhiteboxRect[];
}
