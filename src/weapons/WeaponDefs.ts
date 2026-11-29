/**
 * 22 把武器的静态定义与稀有度常量（Unity 冻结的 18 把 + 网页原创 4 把：连珠雷铳 / 回雪环刃 / 爆竹钉铳 / 逐日机铳，排在表尾）。
 *
 * 数值基准（DESIGN 第 4、7 节）：普通稀有度、无加成时身体持续 DPS 约 60–90（含换弹；近战允许到约 105）。
 * 原 11 把武器无头实测（120 秒、8 米大木桩、完美压枪、备弹充足；括号内为不含 5% 基础暴击）：
 * 左轮 88（82）、冲锋枪 95（91）、步枪 95（90）、点射 93（86）、霰弹 95（90，含边装边打）、弩 88（82）、
 * 光束 77（74，单跳伤害 7→8 后；旁边有第二名敌人吃电弧时约 105）、机炮 94（90）、蜂群 89（82）、榴弹 111（火焰对生命 ×1.25，另有灼烧 DOT）；
 * 狙击 120（107），作为必须开镜、射速最慢的精准武器有意略高。
 * 所有角度为弧度「半角」；射速为「每秒发数」（burst 为每秒轮数，beam 为每秒跳数，charge 为松手后冷却 1 / fireRate）。
 * 碎刃（docs/demon-blade-v2.md）：玩法参数在 blade；根字段描述「千刃出窍」的结算（damage / fireRate），供描述与词条换算。
 *
 * M2（docs/threejs-migration.md）：数值以 Unity 冻结的 WeaponLibrary 为准（public/assets/unity-gameplay/defs.json），
 * tests/unity-defs-parity.test.mjs 逐字段对照；改这里的数要么同步 Unity 的值，要么在 scripts/web/defs-parity.mjs 的例外表里写明原因。
 * 上面的 DPS 实测是 D11 散布收紧与 I3 赤蛟霰铳降伤之前的数。
 *
 * 网页原创枪（表尾「网页原创」一节，Unity 没有，scripts/web/defs-parity.mjs 的 WEB_ONLY 登记）：机制参数在 chain / ramp / cracker 与
 * projectile.returnAfter…，结算在 src/weapons/arsenal/。数值口径和上面 18 把同一个：裸单体「持续」秒伤（含换弹，
 * 伤害 × 弹匣 ÷ (弹匣 ÷ 每秒发数 + 换弹)，docs/arsenal-expansion.md 第 6 节）压在 63–86，清群能力靠机制——
 * 连珠雷铳 66（只算主目标）、回雪环刃 84（去 + 回各中一次，接住不用换弹）、爆竹钉铳 73（盯着一个打、每枚都连环）、
 * 逐日机铳 67（从冷枪打空一匣再换弹；连着打第二匣起约 70）。武器卡上的「秒伤」是不含换弹的理论值（{@link mechanismDps}，同其余各把）。
 * 本文件被多份测试当成单个 data: URL 模块加载：不能新增运行时 import，也不能写 enum / 命名空间这类要转换的语法。
 */
import type { Element, ProjectileVisual, SfxId } from '../core/types';

/** 开火模式（碎刃不走开火状态机，由 DemonBlade 控制器处理，mode 只用于描述） */
export type FireMode = 'semi' | 'auto' | 'burst' | 'beam' | 'spinup' | 'charge';
export type WeaponKind = 'pistol' | 'smg' | 'rifle' | 'shotgun' | 'sniper' | 'launcher' | 'crossbow' | 'beam' | 'heavy' | 'blade';
/** 第一人称换弹动画风格（碎刃不换弹） */
export type ReloadStyle = 'mag' | 'cylinder' | 'shell' | 'tube' | 'cell' | 'box';

export interface ProjectileParams {
  speed: number;
  /** m/s²，正值向下 */
  gravity: number;
  radius: number;
  /** 0 = 不爆炸 */
  explosionRadius: number;
  lifetime: number;
  visual: ProjectileVisual;
  scale: number;
  /** 追踪转向速率（弧度/秒） */
  homing: number;
  /** 每次扣扳机发射的弹体数（蜂群 5） */
  count: number;
  /** 多发弹体的发射间隔（秒） */
  stagger: number;
  /** 多发弹体的扇形散开半角 */
  fan: number;
  /**
   * 固定扇形（碎刃）：true 时一轮 count 发弹体按水平偏航角均匀分布在 [−fan, +fan]（3 发 = −fan / 0 / +fan），
   * 不做随机锥形与上抬；false（缺省）为蜂群式随机散开
   */
  fanFixed: boolean;
  explodeOnExpire: boolean;
  /** 无元素时弹体颜色 */
  color: number;
  /** 撞墙反弹次数 */
  bounces: number;
  /**
   * 反弹用完后贴地滚动到 lifetime 耗尽再炸（青冥雷蛊）；false = 下一次触地就炸。
   * Unity ProjectileSpec.rollAfter（M8 接入：Firing 传给 ProjectileSpec.rollAfter，Projectiles 滚动）
   */
  rollAfter: boolean;
  /** 穿透所有敌人、不受 pierce 限制（回雪环刃）；Firing 透传 ProjectileSpec.pierceAll */
  pierceAll: boolean;
  /** 回旋：飞出这么多米或撞墙后折返飞回玩家（回雪环刃）；0 = 不折返。Firing 透传 ProjectileSpec.returnAfter */
  returnAfter: number;
  /** 回程速度倍率 */
  returnSpeedMult: number;
}

/** 连珠雷铳的电弧连跳（src/weapons/arsenal/ArcChain.ts） */
export interface ChainParams {
  /** 最多跳几次（不含主目标） */
  hops: number;
  /** 每一跳找下一个目标的距离（米，从上一个目标的身体中心量） */
  range: number;
  /** 每跳伤害保留比例（第 n 跳 = 主弹伤害 × keep^n） */
  keep: number;
  /** 相邻两跳错开的秒数（依次亮起） */
  delay: number;
}

/** 逐日机铳的升温（src/weapons/arsenal/SunRamp.ts）：按住开火热度 0 → 1，射速倍率 1 → maxRate，热度满 = 过载 */
export interface RampParams {
  /** 持续开火从 0 烧到 1 的秒数 */
  time: number;
  /** 满热时的射速倍率 */
  maxRate: number;
  /** 停火多久后开始回落（秒） */
  coolDelay: number;
  /** 回落速度（热度 / 秒） */
  coolRate: number;
  /** 换弹中的回落速度（热度 / 秒；换弹不清零，只慢慢掉） */
  reloadCoolRate: number;
  /** 过载（热度满）：每发额外穿透、伤害倍率、曳光宽度倍率 */
  overdrive: { pierce: number; damageMult: number; tracerMult: number };
}

/** 爆竹钉铳的黏附引线（src/weapons/arsenal/Firecracker.ts）。直击伤害是根字段 damage；爆炸伤害 = damage × 本武器伤害倍率 */
export interface CrackerParams {
  /** 引线秒数：钉上后这么久炸开 */
  fuse: number;
  /** 爆炸半径（米；再乘玩家爆炸范围加成） */
  radius: number;
  /** 每枚爆炸的基础伤害 */
  damage: number;
  /** 同一名敌人身上叠到这么多枚立刻连环引爆 */
  stack: number;
  /** 连环引爆时每枚的伤害倍率 */
  stackMult: number;
  /** 连环引爆相邻两枚错开的秒数 */
  stagger: number;
  /** 场上最多同时挂着的钉数（超了让最旧的提前炸） */
  cap: number;
}

/** 散布五项：锥角为半角弧度，恢复 = 停火后每秒收回的弧度（Unity SpreadParams） */
export interface SpreadParams {
  hip: number;
  aim: number;
  perShot: number;
  max: number;
  recovery: number;
}

/** Unity D11：有效散布 = TS 原值 × 0.4（锥角四项；恢复速度不缩）。收紧到约 40% 是为了「射得爽」 */
export const SPREAD_SCALE = 0.4;

export interface RecoilParams {
  /** 每发上跳（弧度） */
  pitch: number;
  /** 每发水平随机抖动（弧度） */
  yaw: number;
  /** 水平固定偏移（弧度，连射时形成拖拽） */
  bias: number;
  /** 连射时每发后坐增量系数（最多累计 12 发） */
  climb: number;
}

/**
 * 碎刃 v2 的一段斩击（docs/demon-blade-v2.md 第 3 节）。时间为未计攻速的秒数，WeaponSystem 按「射速」倍率缩短。
 * 判定只在判定帧（开始挥砍后 windup 秒）结算一次：扇形 + 高度 + 视线，范围内所有敌人各命中一次。
 */
export interface BladeSlash {
  /** 基础伤害（× 本武器伤害倍率；不含玩家 damagePct，Combat 会乘） */
  damage: number;
  windup: number;
  duration: number;
  /** 水平距离（米，按敌人胶囊表面计）与水平半角（弧度） */
  range: number;
  halfAngle: number;
  /** 击退（米/秒） */
  knockback: number;
  /** 命中屏震强度 */
  shake: number;
  /** 伸刃：碎片沿刀线展开后的刀身长度倍率（1 = 不伸） */
  stretch: number;
}

/** 碎刃 v2 的全部玩法参数（docs/demon-blade-v2.md）。伤害均为基础值，× 本武器伤害倍率 */
export interface DemonBladeParams {
  combo: BladeSlash[];
  /** 一段结束后空闲超过此秒数，连段重置 */
  comboReset: number;
  /** 判定高度：脚底以下 / 头顶以上的延伸（米） */
  reachBelow: number;
  reachAbove: number;
  /** 刃气（右键与 R 共用）：上限、回复延迟、每秒回复、每次斩击命中回复 */
  qi: { max: number; regenDelay: number; regen: number; perSlashHit: number };
  /** 千刃出窍：射程、刃群判定半径、结算间隔、每次结算伤害、目标上限、刃气每秒消耗、刃群中心追随速度、元素附着系数（× 武器元素几率） */
  swarm: { range: number; radius: number; tick: number; damage: number; maxTargets: number; drain: number; follow: number; elementScale: number };
  /** 碎刃屏障：盾心距眼睛、半径、刃气每秒消耗、每挡一发额外消耗、受伤减免、移速惩罚 */
  shield: { distance: number; radius: number; drain: number; perBlock: number; reduction: number; moveSlow: number };
  /** 杀气爆发：射程、聚合时长、半径、伤害、击退、冷却 */
  burst: { range: number; gather: number; radius: number; damage: number; knockback: number; cooldown: number };
  /** 杀意：上限与各项获得量，脱战衰减 */
  intent: { max: number; slashHit: number; swarmHit: number; kill: number; block: number; decayDelay: number; decay: number };
  /** 人刀合一：时长、强化爆发倍率与半径、斩波射程 / 伤害比例、刃群半径倍率、移速加成、刀身常态伸长 */
  union: { duration: number; burstMult: number; burstRadius: number; waveRange: number; waveFrac: number; swarmRadiusMult: number; moveSpeed: number; stretch: number };
  /** 噬灵鬼眼：击杀回复（最大生命比例：普通 / 精英 / Boss）与睁眼时长 */
  eye: { heal: number; healElite: number; healBoss: number; open: number };
}

export interface WeaponDef {
  id: string;
  name: string;
  /** 类别中文名 */
  category: string;
  kind: WeaponKind;
  mode: FireMode;
  /** 单发 / 单弹丸 / 单跳基础伤害 */
  damage: number;
  pellets: number;
  fireRate: number;
  burstCount: number;
  /** 点射内部间隔（秒） */
  burstInterval: number;
  mag: number;
  reserve: number;
  /** 整匣换弹时间；逐发装填武器为估算的满匣时间（仅显示） */
  reloadTime: number;
  /** 逐发装填：每发耗时（0 = 整匣换弹） */
  shellTime: number;
  /** 逐发装填：开始前的准备时间 */
  reloadStart: number;
  reloadStyle: ReloadStyle;
  /** 散布原值（TS 设计值；Unity spreadTs 照抄）。运行时不直接读，读下面的有效值 */
  spreadTs: SpreadParams;
  /** 有效散布 = 原值 × spreadScale（锥角四项；恢复不缩），缺省 SPREAD_SCALE */
  spreadScale: number;
  /** 手调覆盖（D11 之前逐项按手感调过的 6 把，比例并不统一）：有值时原样生效；新武器留空 */
  spreadTuned: SpreadParams | null;
  /**
   * 有效散布（def() 按 Unity WeaponDef.spreadHip… 属性算好：spreadTuned ?? spreadTs × spreadScale）：
   * 腰射 / 开镜基础锥角、每发增量、累积上限（半角弧度）
   */
  spreadHip: number;
  spreadAim: number;
  spreadPerShot: number;
  spreadMax: number;
  /** 停火后散布恢复速度（弧度/秒；= spreadTuned?.recovery ?? spreadTs.recovery） */
  spreadRecovery: number;
  /** 霰弹弹丸锥角（半角） */
  pelletCone: number;
  recoil: RecoilParams;
  critMult: number;
  range: number;
  /** 距离衰减：[开始, 结束, 最低倍率]；null = 无衰减 */
  falloff: [number, number, number] | null;
  projectile: ProjectileParams | null;
  /** 默认元素 */
  element: Element;
  /** 带元素时的单次命中附着概率 */
  elementChance: number;
  pierce: number;
  /** 开镜 fovKick（负数 = 放大） */
  aimFov: number;
  /** 开镜过渡速度（damp lambda） */
  aimSpeed: number;
  sfx: SfxId;
  sfxVolume: number;
  /** 枪声音高倍率（缺省 1）：新枪复用现有枪声时用它和音量拉开区别，不新增 SfxId */
  sfxPitch: number;
  /** 击退冲量（米/秒，每弹丸） */
  knockback: number;
  /** 机炮预热秒数 */
  spinup: number;
  /** 开火时移速惩罚 */
  moveSlow: number;
  /** 光束：电弧弹射伤害比例与距离 */
  chainFraction: number;
  chainRange: number;
  tracerWidth: number;
  impactSize: number;
  /** 第一人称后坐：后移距离、上抬角度 */
  kick: { back: number; rot: number };
  /** 每发屏震强度 */
  shake: number;
  /** 枪口火焰尺寸 */
  flash: number;
  /**
   * 第一人称腰射 / 开镜位置（相机空间，按建模尺寸给出）。
   * Viewmodel 会把枪模整体缩放 VM_SCALE、开镜位置同乘该系数（画面不变），腰射位置再整体右下偏移。
   */
  viewOffset: [number, number, number];
  aimOffset: [number, number, number];
  /** 腰射时枪模绕竖轴的偏转（弧度，+ = 枪口往左摆向准心，露出枪身左侧；开镜时归零）；缺省 0 */
  viewYaw?: number;
  /** 掉落模型缩放 */
  worldScale: number;
  description: string;
  /** 固有特性（显示在描述里） */
  notes: string[];
  /** 固有词条：rollAffixes 生成实例时原样放到 affixes 最前面，不占词条名额、不随稀有度放大、同 id 不会再被抽到 */
  innate: { id: string; value: number }[];
  /** 元素轮转（新机制 A）；null = 不轮转 */
  cycle: Element[] | null;
  /** 蓄力（新机制 B）：满蓄所需秒数（0 = 非蓄力武器） */
  chargeTime: number;
  /** 蓄力：未蓄满时的最低伤害倍率 */
  chargeMinMult: number;
  /** 蓄力：满蓄额外穿透数 */
  chargeFullPierce: number;
  /** 蓄力：满蓄命中是否引爆敌人身上的元素状态 */
  chargeDetonate: boolean;
  /** roll() 不指定 defId 时的抽取权重 */
  dropWeight: number;
  /** 碎刃 v2（docs/demon-blade-v2.md）；null = 普通武器。有值时根字段描述「千刃出窍」的结算频率（fireRate = 每秒结算次数） */
  blade: DemonBladeParams | null;
  /** 连珠雷铳：命中敌人后电弧连跳；null = 不连跳 */
  chain: ChainParams | null;
  /** 逐日机铳：按住越打越快、热度满进入过载；null = 没有 */
  ramp: RampParams | null;
  /** 爆竹钉铳：弹体钉在目标上、引线到时爆炸；null = 没有 */
  cracker: CrackerParams | null;
}

/** 稀有度伤害倍率 */
export const RARITY_DAMAGE: readonly number[] = [1, 1.15, 1.35, 1.6, 1.9];
/** 强化上限与每级伤害加成 */
export const MAX_LEVEL = 5;
export const LEVEL_DAMAGE = 0.12;

type DefInput = Omit<WeaponDef, 'burstCount' | 'burstInterval' | 'shellTime' | 'reloadStart' | 'pelletCone' | 'falloff' | 'projectile' | 'pierce' | 'spinup' | 'moveSlow' | 'chainFraction' | 'chainRange' | 'sfxVolume' | 'aimSpeed' | 'pellets' | 'element' | 'worldScale'
    | 'innate' | 'cycle' | 'chargeTime' | 'chargeMinMult' | 'chargeFullPierce' | 'chargeDetonate' | 'dropWeight' | 'blade'
    | 'spreadScale' | 'spreadTuned' | 'spreadHip' | 'spreadAim' | 'spreadPerShot' | 'spreadMax' | 'spreadRecovery'
    | 'sfxPitch' | 'chain' | 'ramp' | 'cracker'>
  & Partial<Pick<WeaponDef, 'burstCount' | 'burstInterval' | 'shellTime' | 'reloadStart' | 'pelletCone' | 'falloff' | 'pierce' | 'spinup' | 'moveSlow' | 'chainFraction' | 'chainRange' | 'sfxVolume' | 'aimSpeed' | 'pellets' | 'element' | 'worldScale'
    | 'innate' | 'cycle' | 'chargeTime' | 'chargeMinMult' | 'chargeFullPierce' | 'chargeDetonate' | 'dropWeight' | 'blade' | 'spreadScale' | 'spreadTuned'
    | 'sfxPitch' | 'chain' | 'ramp' | 'cracker'>>
  & { projectile?: Partial<ProjectileParams> & Pick<ProjectileParams, 'speed' | 'visual'> };

function def(d: DefInput): WeaponDef {
  const p = d.projectile;
  // 有效散布：同 Unity WeaponDef.spreadHip… 计算属性
  const raw = d.spreadTs;
  const scale = d.spreadScale ?? SPREAD_SCALE;
  const tuned = d.spreadTuned ?? null;
  return {
    spreadScale: scale,
    spreadTuned: tuned,
    spreadHip: tuned ? tuned.hip : raw.hip * scale,
    spreadAim: tuned ? tuned.aim : raw.aim * scale,
    spreadPerShot: tuned ? tuned.perShot : raw.perShot * scale,
    spreadMax: tuned ? tuned.max : raw.max * scale,
    spreadRecovery: tuned ? tuned.recovery : raw.recovery,
    burstCount: 1,
    burstInterval: 0,
    shellTime: 0,
    reloadStart: 0,
    pelletCone: 0,
    falloff: null,
    pierce: 0,
    spinup: 0,
    moveSlow: 0,
    chainFraction: 0,
    chainRange: 0,
    sfxVolume: 0.8,
    aimSpeed: 16,
    pellets: 1,
    element: 'none',
    worldScale: 1.25,
    innate: [],
    cycle: null,
    chargeTime: 0,
    chargeMinMult: 0.2,
    chargeFullPierce: 0,
    chargeDetonate: false,
    dropWeight: 1,
    blade: null,
    sfxPitch: 1,
    chain: null,
    ramp: null,
    cracker: null,
    ...d,
    projectile: p
      ? {
          gravity: 0,
          radius: 0.1,
          explosionRadius: 0,
          lifetime: 3,
          scale: 1,
          homing: 0,
          count: 1,
          stagger: 0,
          fan: 0,
          fanFixed: false,
          explodeOnExpire: false,
          color: 0xffd9a0,
          bounces: 0,
          rollAfter: false,
          pierceAll: false,
          returnAfter: 0,
          returnSpeedMult: 1,
          ...p,
        }
      : null,
  };
}

export const WEAPON_DEFS: readonly WeaponDef[] = [
  def({
    id: 'revolver', name: '赤铜左轮', category: '手枪', kind: 'pistol', mode: 'semi',
    damage: 38, fireRate: 3.5, mag: 8, reserve: 64, reloadTime: 1.6, reloadStyle: 'cylinder',
    spreadTs: { hip: 0.004, aim: 0.0012, perShot: 0.014, max: 0.04, recovery: 0.16 },
    // Unity 手调散布（D11 之前逐项调过），原样生效
    spreadTuned: { hip: 0.003, aim: 0.001, perShot: 0.005, max: 0.014, recovery: 0.4 },
    recoil: { pitch: 0.022, yaw: 0.004, bias: 0, climb: 0 },
    critMult: 2.5, range: 80, falloff: [35, 80, 0.7],
    elementChance: 0.3, aimFov: -12, sfx: 'shot_pistol', sfxVolume: 1.0 /* Unity 手调（缺省 0.8） */, knockback: 1.5,
    tracerWidth: 0.03, impactSize: 0.9, kick: { back: 0.06, rot: 0.22 }, shake: 0.09, flash: 0.12,
    viewOffset: [0.2, -0.17, -0.42], aimOffset: [0, -0.089, -0.34], worldScale: 1.9,
    description: '赤铜铸就的八膛转轮手枪，弹道笔直，爆头倍率极高。',
    notes: ['弹道极准，适合点射爆头'],
  }),
  def({
    id: 'smg', name: '蜂鸣冲锋枪', category: '冲锋枪', kind: 'smg', mode: 'auto',
    damage: 11, fireRate: 13, mag: 36, reserve: 252, reloadTime: 1.7, reloadStyle: 'mag',
    spreadTs: { hip: 0.03, aim: 0.016, perShot: 0.0035, max: 0.07, recovery: 0.2 },
    spreadTuned: { hip: 0.012, aim: 0.005, perShot: 0.001, max: 0.026, recovery: 0.6 },
    recoil: { pitch: 0.0045, yaw: 0.0026, bias: 0.0002, climb: 0.015 },
    critMult: 2, range: 45, falloff: [16, 40, 0.55],
    elementChance: 0.08, aimFov: -10, sfx: 'shot_smg', sfxVolume: 0.6, knockback: 0.25,
    tracerWidth: 0.02, impactSize: 0.6, kick: { back: 0.012, rot: 0.03 }, shake: 0.035, flash: 0.12,
    viewOffset: [0.21, -0.2, -0.46], aimOffset: [0, -0.1, -0.36], worldScale: 1.45,
    description: '嗡鸣不止的轻型冲锋枪，近距离弹幕压制。',
    notes: ['高射速，远距离伤害衰减明显'],
  }),
  def({
    id: 'rifle', name: '裂风步枪', category: '步枪', kind: 'rifle', mode: 'auto',
    damage: 18, fireRate: 8, mag: 30, reserve: 210, reloadTime: 2.4, reloadStyle: 'mag',
    spreadTs: { hip: 0.016, aim: 0.004, perShot: 0.003, max: 0.045, recovery: 0.14 },
    recoil: { pitch: 0.0062, yaw: 0.0018, bias: 0.0003, climb: 0.02 },
    critMult: 2, range: 90, falloff: [40, 90, 0.75],
    elementChance: 0.12, aimFov: -16, sfx: 'shot_rifle', sfxVolume: 0.7, knockback: 0.4,
    tracerWidth: 0.024, impactSize: 0.75, kick: { back: 0.018, rot: 0.045 }, shake: 0.05, flash: 0.14,
    viewOffset: [0.22, -0.21, -0.5], aimOffset: [0, -0.1, -0.38],
    description: '可靠的制式突击步枪，中远距离表现均衡。',
    notes: ['全距离表现均衡'],
  }),
  def({
    id: 'burst', name: '三叠点射枪', category: '步枪', kind: 'rifle', mode: 'burst',
    damage: 24, fireRate: 1.6, burstCount: 3, burstInterval: 0.065, mag: 24, reserve: 168, reloadTime: 2.1, reloadStyle: 'mag',
    spreadTs: { hip: 0.012, aim: 0.003, perShot: 0.004, max: 0.035, recovery: 0.14 },
    recoil: { pitch: 0.007, yaw: 0.0014, bias: 0.0002, climb: 0.01 },
    critMult: 2.2, range: 90, falloff: [45, 90, 0.75],
    elementChance: 0.14, aimFov: -16, sfx: 'shot_rifle', sfxVolume: 0.7, knockback: 0.5,
    tracerWidth: 0.026, impactSize: 0.8, kick: { back: 0.02, rot: 0.05 }, shake: 0.06, flash: 0.14,
    viewOffset: [0.22, -0.21, -0.5], aimOffset: [0, -0.132, -0.38],
    description: '三管叠列的点射步枪，一次扣动打出三发精准弹丸。',
    notes: ['每次扣动扳机打出三连发'],
  }),
  def({
    id: 'shotgun', name: '碎岩霰弹', category: '霰弹枪', kind: 'shotgun', mode: 'semi',
    damage: 12, pellets: 9, fireRate: 1.4, mag: 6, reserve: 42, reloadTime: 3.6, shellTime: 0.48, reloadStart: 0.4, reloadStyle: 'shell',
    spreadTs: { hip: 0.008, aim: 0.004, perShot: 0.012, max: 0.03, recovery: 0.1 }, pelletCone: 0.06 /* Unity 手调（TS 原值 0.075） */,
    spreadTuned: { hip: 0.004, aim: 0.002, perShot: 0.004, max: 0.012, recovery: 0.3 },
    recoil: { pitch: 0.035, yaw: 0.006, bias: 0, climb: 0 },
    critMult: 2, range: 32, falloff: [9, 30, 0.35],
    elementChance: 0.06, aimFov: -10, sfx: 'shot_shotgun', sfxVolume: 0.9, knockback: 0.9,
    tracerWidth: 0.014, impactSize: 0.5, kick: { back: 0.085, rot: 0.22 }, shake: 0.22, flash: 0.24,
    viewOffset: [0.22, -0.22, -0.5], aimOffset: [0, -0.096, -0.4],
    description: '以碎岩为铳管衬里的泵动霰弹枪，贴脸一击足以撼山。',
    notes: ['一次射出 9 枚弹丸，近距离威力巨大', '逐发装填，装填中开火可打断'],
  }),
  def({
    id: 'sniper', name: '鹰隼狙击', category: '狙击枪', kind: 'sniper', mode: 'semi',
    damage: 160, fireRate: 0.9, mag: 5, reserve: 30, reloadTime: 3.2, reloadStyle: 'mag',
    spreadTs: { hip: 0.028, aim: 0, perShot: 0.03, max: 0.07, recovery: 0.12 },
    recoil: { pitch: 0.042, yaw: 0.005, bias: 0, climb: 0 },
    critMult: 3, range: 220, pierce: 2,
    elementChance: 0.7, aimFov: -45, aimSpeed: 11, sfx: 'shot_sniper', sfxVolume: 1, knockback: 5,
    tracerWidth: 0.06, impactSize: 1.4, kick: { back: 0.09, rot: 0.2 }, shake: 0.2, flash: 0.26,
    viewOffset: [0.22, -0.22, -0.52], aimOffset: [0, -0.12, -0.3], worldScale: 1.05,
    description: '鹰眼般的栓动狙击枪，开镜后弹无虚发。',
    notes: ['开镜后零散布', '子弹可贯穿多名敌人'],
  }),
  def({
    id: 'launcher', name: '焚城榴弹', category: '发射器', kind: 'launcher', mode: 'semi',
    damage: 110, fireRate: 1.1, mag: 4, reserve: 20, reloadTime: 2.4, reloadStyle: 'tube',
    spreadTs: { hip: 0.012, aim: 0.005, perShot: 0.012, max: 0.03, recovery: 0.1 },
    spreadTuned: { hip: 0.005, aim: 0.002, perShot: 0.005, max: 0.012, recovery: 0.3 },
    recoil: { pitch: 0.03, yaw: 0.004, bias: 0, climb: 0 },
    critMult: 1.8, range: 120, element: 'fire',
    projectile: { speed: 34, gravity: 9, radius: 0.14, explosionRadius: 4, lifetime: 3.2, visual: 'grenade', scale: 1.1, explodeOnExpire: true, color: 0xff8a3a },
    elementChance: 0.6, aimFov: -10, sfx: 'shot_launcher', sfxVolume: 0.9, knockback: 7,
    tracerWidth: 0, impactSize: 1, kick: { back: 0.07, rot: 0.14 }, shake: 0.16, flash: 0.26,
    // 骨龙重炮（2026-11-27）：原点是右侧横握把，炮身在原点左上方；开镜时整把压低偏右，顶上提把不挡准心
    viewOffset: [0.3, -0.3, -0.7], aimOffset: [0.28, -0.36, -0.66], viewYaw: 0.2, worldScale: 1.1,
    description: '骨龙颅骨铸成的榴弹重炮，开火时龙颌张开吐出燃烧榴弹，所过之处尽成火海。',
    notes: ['榴弹沿抛物线飞行，命中或落地后爆炸'],
  }),
  def({
    id: 'crossbow', name: '追魂连弩', category: '弩', kind: 'crossbow', mode: 'semi',
    damage: 55, fireRate: 2, mag: 10, reserve: 60, reloadTime: 2.1, reloadStyle: 'mag',
    spreadTs: { hip: 0.008, aim: 0.0015, perShot: 0.008, max: 0.03, recovery: 0.12 },
    recoil: { pitch: 0.012, yaw: 0.002, bias: 0, climb: 0 },
    critMult: 2.2, range: 150, pierce: 3,
    projectile: { speed: 95, gravity: 3, radius: 0.09, lifetime: 1.6, visual: 'arrow', color: 0xd8e6ff },
    elementChance: 0.3, aimFov: -18, sfx: 'shot_bow', sfxVolume: 0.8, knockback: 2,
    tracerWidth: 0, impactSize: 0.7, kick: { back: 0.03, rot: 0.06 }, shake: 0.05, flash: 0,
    viewOffset: [0.22, -0.21, -0.5], aimOffset: [0, -0.16, -0.36],
    description: '机括连发的重弩，弩箭破风而出，连穿数敌。',
    notes: ['弩箭高速飞行，可贯穿多名敌人'],
  }),
  def({
    id: 'beam', name: '雷弧发射器', category: '光束', kind: 'beam', mode: 'beam',
    damage: 8, fireRate: 10, mag: 100, reserve: 400, reloadTime: 2.2, reloadStyle: 'cell',
    spreadTs: { hip: 0.012, aim: 0.006, perShot: 0, max: 0, recovery: 1 },
    spreadTuned: { hip: 0.005, aim: 0.0025, perShot: 0, max: 0, recovery: 1 },
    recoil: { pitch: 0.0004, yaw: 0.0006, bias: 0, climb: 0 },
    critMult: 1.8, range: 25, element: 'shock', chainFraction: 0.4, chainRange: 7,
    elementChance: 0.1, aimFov: -10, sfx: 'shot_beam', sfxVolume: 0.35, knockback: 0,
    tracerWidth: 0.07, impactSize: 0.45, kick: { back: 0.003, rot: 0.004 }, shake: 0.012, flash: 0.14,
    viewOffset: [0.22, -0.22, -0.48], aimOffset: [0.05, -0.14, -0.4],
    description: '释放持续雷弧的能量武器，电流会在敌群间跳跃。',
    notes: ['按住持续放电，射程 25 米', '命中时电弧弹射至附近 1 名敌人（40% 伤害）'],
  }),
  def({
    id: 'minigun', name: '旋风机炮', category: '重武器', kind: 'heavy', mode: 'spinup',
    damage: 7.5, fireRate: 20, mag: 120, reserve: 480, reloadTime: 3.4, reloadStyle: 'box', spinup: 0.6, moveSlow: 2,
    spreadTs: { hip: 0.04, aim: 0.028, perShot: 0.0012, max: 0.065, recovery: 0.2 },
    recoil: { pitch: 0.003, yaw: 0.0022, bias: 0, climb: 0.005 },
    critMult: 1.8, range: 60, falloff: [25, 60, 0.6],
    elementChance: 0.06, aimFov: -10, sfx: 'shot_heavy', sfxVolume: 0.55, knockback: 0.3,
    tracerWidth: 0.022, impactSize: 0.6, kick: { back: 0.01, rot: 0.012 }, shake: 0.05, flash: 0.16,
    viewOffset: [0.24, -0.26, -0.56], aimOffset: [0.14, -0.22, -0.5], worldScale: 1.25,
    description: '六管旋转机炮，转起来便是一场钢铁风暴。',
    notes: ['按住预热 0.6 秒后开火', '开火时移动速度降低'],
  }),
  def({
    id: 'swarm', name: '蜂群飞弹', category: '发射器', kind: 'launcher', mode: 'semi',
    damage: 30, fireRate: 0.75, mag: 4, reserve: 20, reloadTime: 2.8, reloadStyle: 'tube',
    spreadTs: { hip: 0.02, aim: 0.01, perShot: 0.01, max: 0.03, recovery: 0.1 },
    recoil: { pitch: 0.009, yaw: 0.003, bias: 0, climb: 0 },
    critMult: 1.8, range: 150,
    projectile: { speed: 24, radius: 0.12, explosionRadius: 1.8, lifetime: 3.5, visual: 'rocket', scale: 0.6, homing: 4.5, count: 5, stagger: 0.06, fan: 0.16, explodeOnExpire: true, color: 0xffc860 },
    elementChance: 0.25, aimFov: -12, sfx: 'shot_launcher', sfxVolume: 0.5, knockback: 3,
    tracerWidth: 0, impactSize: 0.8, kick: { back: 0.035, rot: 0.06 }, shake: 0.06, flash: 0.14,
    viewOffset: [0.23, -0.24, -0.52], aimOffset: [0.1, -0.2, -0.44], worldScale: 1.5,
    description: '蜂巢式火箭匣，一次齐射五枚会自行寻敌的小型飞弹。',
    notes: ['一次齐射 5 枚追踪火箭'],
  }),

  // ───── 武器库扩充（docs/arsenal-expansion.md 第 3 节） ─────

  def({
    // 11-29 用户：「火焰改成射出火球，根据距离由小变大，火球造成大范围爆炸并附带火属性伤害」——不再走喷火锥（FlameCone 只接 visual 'flame'）；
    // 同日又改：「子弹不要用火球，而是改为飞出去的火鸟」——弹体是 Tripo 建模的火鸟（visual 'firebird'）。
    // 火鸟飞得越远越大（Projectiles 的 FIREBIRD：约 18 米长到 4 倍，碰撞半径一起长），爆炸半径从 45% 长到 explosionRadius；
    // 用户要看清火鸟：出膛翼展约 0.45 米、长到约 1.8 米；弹速试过 16 又还原回 28（飞满 1.5 秒约 42 米）；
    // 命中或飞满寿命就炸。秒伤按原来的喷火器（7.5 × 14 ≈ 105）定：42 × 2.4 ≈ 100，但变成范围伤害
    id: 'flamer', name: '朱雀吐息', category: '火球铳', kind: 'heavy', mode: 'auto',
    damage: 42, fireRate: 2.4, mag: 16, reserve: 96, reloadTime: 2.6, reloadStyle: 'cell',
    spreadTs: { hip: 0.012, aim: 0.004, perShot: 0.01, max: 0.03, recovery: 0.25 },
    recoil: { pitch: 0.022, yaw: 0.006, bias: 0, climb: 0 },
    critMult: 1.5, range: 60,
    projectile: { speed: 28, gravity: 0, radius: 0.12, explosionRadius: 4.5, lifetime: 1.5, visual: 'firebird', scale: 1.9, explodeOnExpire: true, color: 0xff7a2a },
    element: 'fire', elementChance: 0.75, aimFov: -6, sfx: 'shot_launcher', sfxVolume: 0.42, knockback: 3,
    tracerWidth: 0, impactSize: 0.9, kick: { back: 0.035, rot: 0.06 }, shake: 0.05, flash: 0.18,
    viewOffset: [0.24, -0.25, -0.54], aimOffset: [0.12, -0.2, -0.48], worldScale: 1.3,
    description: '朱雀吐出一只只火鸟，越飞越大，落处炸开一片烈焰。',
    notes: ['火鸟飞得越远越大，约 18 米长到最大；爆炸范围随之从 2 米扩到 4.5 米', '命中或飞满 1.5 秒后爆炸，附带火属性（75% 点燃）'],
  }),
  def({
    id: 'stormpod', name: '青冥雷蛊', category: '发射器', kind: 'launcher', mode: 'semi',
    damage: 95, fireRate: 1.2, mag: 5, reserve: 30, reloadTime: 2.5, reloadStyle: 'cylinder',
    spreadTs: { hip: 0.012, aim: 0.005, perShot: 0.012, max: 0.03, recovery: 0.1 },
    spreadTuned: { hip: 0.005, aim: 0.002, perShot: 0.005, max: 0.012, recovery: 0.3 },
    recoil: { pitch: 0.04, yaw: 0.008, bias: 0, climb: 0 },
    critMult: 1.6, range: 90, element: 'corrode', elementChance: 0.6,
    projectile: { speed: 30, gravity: 14, radius: 0.15, explosionRadius: 3.2, lifetime: 1.8, visual: 'orb', scale: 0.9, bounces: 2, rollAfter: true, explodeOnExpire: true, color: 0x9dff4a },
    innate: [{ id: 'subShock', value: 0.4 }],
    aimFov: -10, sfx: 'shot_launcher', sfxVolume: 0.5 /* Unity 手调（TS 0.8） */, knockback: 4,
    tracerWidth: 0, impactSize: 0.9, kick: { back: 0.06, rot: 0.12 }, shake: 0.13, flash: 0.2,
    viewOffset: [0.23, -0.24, -0.52], aimOffset: [0.08, -0.17, -0.44], worldScale: 1.4,
    description: '以青铜蛊罐封存雷蛊与蚀毒的弹跳榴弹，落地翻滚，炸开一片青雷。',
    notes: ['蛊弹撞墙反弹 2 次，触敌或 1.8 秒后爆炸', '蚀雷双属，易引发「封脉」'],
  }),
  def({
    id: 'magmashot', name: '赤蛟霰铳', category: '霰弹枪', kind: 'shotgun', mode: 'semi',
    // I3（Unity docs/balance.md 第 2 节）：每粒 11 → 10，裸秒伤回到设计的 80 左右
    damage: 10, pellets: 8, fireRate: 2.5, mag: 2, reserve: 36, reloadTime: 1.4, shellTime: 0.55, reloadStart: 0.3, reloadStyle: 'shell',
    spreadTs: { hip: 0.01, aim: 0.005, perShot: 0.015, max: 0.035, recovery: 0.12 }, pelletCone: 0.09,
    recoil: { pitch: 0.06, yaw: 0.014, bias: 0, climb: 0 },
    critMult: 2, range: 28, falloff: [8, 26, 0.35],
    element: 'fire', elementChance: 0.07,
    innate: [{ id: 'subCorrode', value: 0.06 }],
    aimFov: -8, sfx: 'shot_shotgun', sfxVolume: 1.0, knockback: 1.0,
    tracerWidth: 0.014, impactSize: 0.5, kick: { back: 0.09, rot: 0.25 }, shake: 0.24, flash: 0.28,
    viewOffset: [0.22, -0.22, -0.5], aimOffset: [0, -0.075, -0.4], worldScale: 1.3,
    description: '双管并列的赤蛟霰铳，铁砂裹着熔火与蚀液，专剥重甲。',
    notes: ['双管：连开两枪后逐发装填，装填中开火可打断', '一次射出 8 枚弹丸', '火蚀双属，易引发「熔金」'],
  }),
  def({
    id: 'trinity', name: '三才转轮', category: '手枪', kind: 'pistol', mode: 'semi',
    damage: 42, fireRate: 3.0, mag: 6, reserve: 54, reloadTime: 1.8, reloadStyle: 'cylinder',
    spreadTs: { hip: 0.005, aim: 0.0015, perShot: 0.016, max: 0.045, recovery: 0.16 },
    recoil: { pitch: 0.04, yaw: 0.009, bias: 0, climb: 0 },
    critMult: 2.4, range: 80, falloff: [35, 80, 0.7],
    element: 'fire', cycle: ['fire', 'shock', 'corrode'], elementChance: 0.45,
    aimFov: -12, sfx: 'shot_pistol', sfxVolume: 0.95, knockback: 2,
    tracerWidth: 0.035, impactSize: 1.0, kick: { back: 0.07, rot: 0.26 }, shake: 0.1, flash: 0.14,
    viewOffset: [0.2, -0.17, -0.42], aimOffset: [0, -0.09, -0.34], worldScale: 1.9, dropWeight: 0.8,
    description: '天、地、人三才分镌于转轮弹巢，火、雷、蚀依次出膛。',
    notes: ['弹巢按 灼烧 → 雷殛 → 蚀化 轮转出膛', '枪身灵纹显示下一发的元素', '每次换弹从灼烧重新开始'],
  }),
  def({
    id: 'railgun', name: '贯虹灵炮', category: '蓄能炮', kind: 'rifle', mode: 'charge',
    damage: 155, fireRate: 2, mag: 6, reserve: 36, reloadTime: 2.4, reloadStyle: 'cell',
    chargeTime: 0.9, chargeMinMult: 0.2, chargeFullPierce: 3, chargeDetonate: true,
    spreadTs: { hip: 0.01, aim: 0, perShot: 0.02, max: 0.05, recovery: 0.15 },
    recoil: { pitch: 0.05, yaw: 0.008, bias: 0, climb: 0 },
    critMult: 2.5, range: 200, pierce: 1,
    element: 'none', elementChance: 0.35,
    aimFov: -24, aimSpeed: 12, sfx: 'shot_sniper', sfxVolume: 0.9, knockback: 4,
    tracerWidth: 0.09, impactSize: 1.3, kick: { back: 0.08, rot: 0.16 }, shake: 0.18, flash: 0.2,
    viewOffset: [0.22, -0.22, -0.52], aimOffset: [0, -0.13, -0.36], worldScale: 1.1, dropWeight: 0.8,
    description: '以双轨灵纹束缚长虹的蓄能炮，一击贯穿，引万象归一。',
    notes: ['按住蓄力 0.9 秒，松开发射；蓄力越满伤害越高（20%–100%）', '满蓄：额外穿透 3 名敌人，并「引爆」命中目标身上的元素状态'],
  }),
  def({
    id: 'lantern', name: '蚀蛊灯', category: '蛊灯', kind: 'launcher', mode: 'semi',
    damage: 55, fireRate: 1.6, mag: 8, reserve: 48, reloadTime: 2.0, reloadStyle: 'cell',
    spreadTs: { hip: 0.01, aim: 0.004, perShot: 0.006, max: 0.02, recovery: 0.1 },
    recoil: { pitch: 0.012, yaw: 0.004, bias: 0, climb: 0 },
    critMult: 1.8, range: 60, pierce: 6,
    projectile: { speed: 14, gravity: -0.3, radius: 0.38, lifetime: 3.2, visual: 'orb', scale: 1.5, homing: 2.2, color: 0x9dff4a },
    element: 'corrode', elementChance: 0.6,
    innate: [{ id: 'seed', value: 0.5 }],
    aimFov: -8, sfx: 'shot_launcher', sfxVolume: 0.4, knockback: 0.6,
    tracerWidth: 0, impactSize: 0.8, kick: { back: 0.03, rot: 0.07 }, shake: 0.04, flash: 0.1,
    viewOffset: [0.24, -0.22, -0.5], aimOffset: [0.06, -0.15, -0.42], worldScale: 1.4, dropWeight: 0.8,
    description: '南疆巫祝的养蛊铜灯，灯火所照之处，瘴疠横生。',
    notes: ['发射缓缓飘行的蛊灯，自动寻敌并穿透多名敌人'],
  }),

  // ───── 碎刃 v2（docs/demon-blade-v2.md；数值见第 3–8 节） ─────

  def({
    id: 'demon_blade', name: '碎刃', category: '刀', kind: 'blade', mode: 'auto',
    // 根字段 = 千刃出窍的一次结算（每 0.1 秒 6 点，单体 60 DPS）；没有弹药与换弹（mag 1 只为不触发应急补给）
    damage: 6, fireRate: 10, mag: 1, reserve: 0, reloadTime: 0, reloadStyle: 'box',
    spreadTs: { hip: 0, aim: 0, perShot: 0, max: 0, recovery: 0 },
    recoil: { pitch: 0, yaw: 0, bias: 0, climb: 0 },
    critMult: 2.0, range: 22, pierce: 0,
    element: 'none', elementChance: 0.35,
    aimFov: 0, sfx: 'blade_swing', sfxVolume: 0.7, knockback: 0,
    tracerWidth: 0, impactSize: 0.6, kick: { back: 0, rot: 0 }, shake: 0, flash: 0,
    // 第一人称由 demonBlade/BladeView 按相机空间关键帧摆放，枢轴留在相机原点
    viewOffset: [0, 0, 0], aimOffset: [0, 0, 0], worldScale: 1.3, dropWeight: 0.6,
    blade: {
      combo: [
        { damage: 30, windup: 0.08, duration: 0.3, range: 3.2, halfAngle: 0.9599 /* 55° */, knockback: 1.5, shake: 0.2, stretch: 1 },
        { damage: 30, windup: 0.08, duration: 0.3, range: 3.2, halfAngle: 0.9599, knockback: 1.5, shake: 0.2, stretch: 1 },
        // 伸刃：碎片沿刀线展开到 2.2 倍，横扫 6 米
        { damage: 60, windup: 0.16, duration: 0.5, range: 6, halfAngle: 0.6981 /* 40° */, knockback: 5, shake: 0.45, stretch: 2.2 },
      ],
      comboReset: 0.6, reachBelow: 0.3, reachAbove: 0.6,
      qi: { max: 100, regenDelay: 0.5, regen: 50, perSlashHit: 8 },
      swarm: { range: 22, radius: 2.2, tick: 0.1, damage: 6, maxTargets: 8, drain: 20, follow: 18, elementScale: 0.35 },
      shield: { distance: 1.15, radius: 0.85, drain: 25, perBlock: 6, reduction: 0.3, moveSlow: 0.2 },
      burst: { range: 25, gather: 0.5, radius: 6, damage: 240, knockback: 8, cooldown: 15 },
      intent: { max: 100, slashHit: 4, swarmHit: 0.5, kill: 10, block: 5, decayDelay: 5, decay: 5 },
      union: { duration: 8, burstMult: 1.5, burstRadius: 8, waveRange: 12, waveFrac: 0.5, swarmRadiusMult: 1.5, moveSpeed: 0.15, stretch: 1.3 },
      eye: { heal: 0.02, healElite: 0.05, healBoss: 0.12, open: 1.2 },
    },
    description: '百余片陨铁碎刃以灵火相系，合则为刀，散则为雨，绞杀之后自行归位；刀根封着一只鬼眼，以亡者魂力为食。',
    notes: [
      '左键「斩」：三段连斩，第三段伸刃横扫 6 米；斩中回复刃气',
      '右键按住「千刃出窍」：整把刀化作刃群追着准星绞杀，无视敌人护盾；松开归刀',
      'R 按住「碎刃屏障」：碎片在身前结成圆盾，挡下敌方弹道',
      'V「杀气爆发」：碎片聚于一点后炸开；杀意满时变为「人刀合一」',
      '噬灵鬼眼：用碎刃击杀时刀根睁眼，吸取魂力回复生命',
    ],
  }),

  // ───── 网页原创（Unity 没有；scripts/web/defs-parity.mjs 的 WEB_ONLY 登记。机制在 src/weapons/arsenal/） ─────
  // 只往表尾加：Unity 冻结表的 18 把保持原顺序（tests/unity-defs-parity 对照），新枪排在它们后面

  def({
    id: 'arcchain', name: '连珠雷铳', category: '雷铳', kind: 'rifle', mode: 'semi',
    // 主弹 31 × 3.2 = 99 理论秒伤，含换弹 31 × 12 ÷ (12 ÷ 3.2 + 1.9) = 66（和雷弧 66、蚀蛊灯 63 一档：单体压在带底，差额换连跳）；
    // 连跳 4 次各 ×0.7：身边站满 5 个时一发合计 86（主 31 + 21.7 + 15.2 + 10.6 + 7.4）
    damage: 31, fireRate: 3.2, mag: 12, reserve: 96, reloadTime: 1.9, reloadStyle: 'cell',
    spreadTs: { hip: 0.006, aim: 0.002, perShot: 0.008, max: 0.03, recovery: 0.16 },
    recoil: { pitch: 0.014, yaw: 0.003, bias: 0, climb: 0 },
    critMult: 2, range: 70, falloff: [30, 70, 0.75],
    element: 'shock', elementChance: 0.25,
    chain: { hops: 4, range: 12, keep: 0.7, delay: 0.045 },
    // 枪声：左轮的脆响升 1.3 倍音高（金属余振听着像音叉的一声「叮」），电响（shock_zap）由 arsenal/ArcChain 叠——开火一声、每跳一声往上走。
    // 不用 shot_beam：玩家的 shot_beam 不带位置时走 AudioSystem 的持续嗡鸣（0.24 秒保持），半自动枪连点会连成一片、没有出膛的那一下
    aimFov: -12, sfx: 'shot_pistol', sfxVolume: 0.6, sfxPitch: 1.3, knockback: 0.6,
    // flash 只留一点芯光：枪口的分叉电火由枪模的叉火（WeaponModels.buildArcchain 的 parts.spark）和 fx 的 chainMuzzle 出
    tracerWidth: 0.022, impactSize: 0.8, kick: { back: 0.03, rot: 0.08 }, shake: 0.06, flash: 0.07,
    // aimOffset.y = −觇环 / 照门缺口的高度（枪模里是 0.13）；z 比同类长枪再往前一点：顶上卧着电容匣，贴太近会占掉准星下面一大块
    viewOffset: [0.22, -0.22, -0.5], aimOffset: [0, -0.13, -0.42], worldScale: 1.2, dropWeight: 0.8,
    description: '音叉似的双轨雷铳，一发出膛，雷光便在敌群里连珠般跳过去。',
    notes: ['命中后电弧依次跳向 12 米内最近的敌人，最多 4 跳，每跳伤害 ×0.7', '主弹与每一跳都有 25% 几率附着雷殛；跳弹不再触发词条效果', '电弧不跳被墙挡住的敌人；主弹穿透时从最后一个命中的敌人身上起跳'],
  }),
  def({
    id: 'glaive', name: '回雪环刃', category: '环刃', kind: 'launcher', mode: 'semi',
    // 去程 + 回程各中一次 = 28 × 2 × 1.5 = 84 秒伤（接住就返还、不用换弹，含不含换弹都是这个数；一枚都接不住时含换弹约 50）；
    // 穿透所有敌人，一排怪能两次全吃到
    damage: 28, fireRate: 1.5, mag: 4, reserve: 28, reloadTime: 1.8, reloadStyle: 'mag',
    spreadTs: { hip: 0.006, aim: 0.002, perShot: 0.006, max: 0.02, recovery: 0.12 },
    recoil: { pitch: 0.012, yaw: 0.003, bias: 0, climb: 0 },
    critMult: 2, range: 60,
    projectile: { speed: 38, radius: 0.34, lifetime: 4, visual: 'glaive', color: 0xe8f4ff, pierceAll: true, returnAfter: 24, returnSpeedMult: 1.25 },
    elementChance: 0.3, aimFov: -10, sfx: 'shot_bow', sfxVolume: 0.85, sfxPitch: 0.8, knockback: 1.5,
    // 枪声：弓弦一响（shot_bow 降到 0.8 倍音高，更沉）；破风、切过敌人、折返、接住的声音由 arsenal/GlaiveReturn 叠（blade_swing / blade_hit / reload_end 变调）。
    // flash 0：没有枪口焰，出手的刃风在 fx 的 glaiveThrow，弩臂弹开 / 弦抖在枪模动画里（WeaponModels.buildGlaive）
    tracerWidth: 0, impactSize: 0.7, kick: { back: 0.04, rot: 0.09 }, shake: 0.07, flash: 0,
    // aimOffset.y = −觇环 / 照门缺口的高度（枪模里是 0.12）：架上的环刃和弩臂都在视线下方
    viewOffset: [0.22, -0.21, -0.48], aimOffset: [0, -0.12, -0.36], worldScale: 1.3, dropWeight: 0.8,
    description: '臂弩架上转着一枚月牙环刃，掷出去贯穿敌阵，再像回风卷雪一样飞回手里。',
    notes: ['环刃穿透所有敌人，飞出约 24 米或撞墙后折返', '回程能再次命中（去程打过的也算）', '接住飞回的环刃返还 1 发弹药'],
  }),
  def({
    id: 'firecracker', name: '爆竹钉铳', category: '钉铳', kind: 'smg', mode: 'auto',
    // 直击 5 + 爆炸 8：盯着一个打每 5 枚连环爆（×1.5）= 17 × 6 = 102 理论秒伤，含换弹 17 × 30 ÷ (30 ÷ 6 + 2) = 73；
    // 零散命中（不连环）13 × 6 = 78，含换弹 56——散着打单体吃亏，靠 2.2 米的溅射找补
    damage: 5, fireRate: 6, mag: 30, reserve: 210, reloadTime: 2.0, reloadStyle: 'box',
    spreadTs: { hip: 0.02, aim: 0.01, perShot: 0.003, max: 0.05, recovery: 0.2 },
    recoil: { pitch: 0.005, yaw: 0.003, bias: 0, climb: 0.01 },
    critMult: 1.8, range: 60,
    // 弹体外观放大到 1.3 倍（纸筒长约 0.2 米）：和钉在目标上的那枚（fx/guns/FirecrackerFx 的池化网格）一样大；碰撞半径不变
    projectile: { speed: 70, gravity: 2, radius: 0.07, lifetime: 1.2, visual: 'cracker', scale: 1.3, color: 0xff5a3a },
    element: 'fire', elementChance: 0.1,
    cracker: { fuse: 0.9, radius: 2.2, damage: 8, stack: 5, stackMult: 1.5, stagger: 0.06, cap: 48 },
    // 枪声：冲锋枪降到 0.82 倍音高（闷一点的「嘭」）；引线点着的「嘶」、挂着的引线、炸开的脆响由 arsenal/Firecracker 叠（burn_tick / explosion 变调）
    aimFov: -10, sfx: 'shot_smg', sfxVolume: 0.5, sfxPitch: 0.82, knockback: 0.2,
    tracerWidth: 0, impactSize: 0.4, kick: { back: 0.014, rot: 0.035 }, shake: 0.035, flash: 0.11,
    // aimOffset.y = −照门缺口 / 准星顶的高度（枪模里是 0.1）：竹节铳管、顶上的火绳夹和侧挂的鞭炮链都在视线下方
    viewOffset: [0.21, -0.2, -0.46], aimOffset: [0, -0.1, -0.36], worldScale: 1.4, dropWeight: 0.8,
    description: '竹节铳管连着一串鞭炮弹链，钉出去的不是钉子，是点着了引线的年节。',
    notes: ['爆竹钉会钉在敌人身上，引线 0.9 秒后炸开（半径 2.2 米）', '同一名敌人身上叠到 5 枚立刻连环引爆，每枚伤害 ×1.5', '钉在墙上、地上的到时也会炸；敌人先倒下则就地炸开'],
  }),
  def({
    id: 'sunchaser', name: '逐日机铳', category: '机铳', kind: 'rifle', mode: 'auto',
    // 冷枪 7.2 × 7 = 50；满热 ×1.9 射速、过载 ×1.15 伤害 = 110；一匣（70 发，从冷枪打空）平均 97，算上 2.6 秒换弹 67
    // （换弹只慢慢掉热度，连着打第二匣起约 70）
    damage: 7.2, fireRate: 7, mag: 70, reserve: 350, reloadTime: 2.6, reloadStyle: 'mag',
    spreadTs: { hip: 0.022, aim: 0.01, perShot: 0.0016, max: 0.05, recovery: 0.2 },
    recoil: { pitch: 0.0032, yaw: 0.002, bias: 0.0002, climb: 0.006 },
    critMult: 1.8, range: 60, falloff: [22, 60, 0.6],
    // 曳光：冷枪 0.018，过载 ×1.45 = 0.026——加粗到点射步枪那一档就停。再粗（≥ 0.027）特效会把它当重枪：每发都掀地上的尘，
    // 过载一秒十三发、一打就是好几秒，脚前会攒成一片尘雾；过载的「亮」交给枪口日芒、命中金星和烧亮的枪管
    ramp: { time: 2.2, maxRate: 1.9, coolDelay: 0.5, coolRate: 2.5, reloadCoolRate: 0.25, overdrive: { pierce: 1, damageMult: 1.15, tracerMult: 1.45 } },
    // 枪声：机炮的短促厚实升 1.12 倍音高（三根细管，比机炮脆），再随热度升到 ×1.22；过载每发叠一声脆响、进过载 / 回落各有一声，
    // 都由 arsenal/SunRamp 叠（shot_smg / skill_fire / reload_end / dash / dry_fire 变调）
    elementChance: 0.06, aimFov: -10, sfx: 'shot_heavy', sfxVolume: 0.5, sfxPitch: 1.12, knockback: 0.25,
    tracerWidth: 0.018, impactSize: 0.55, kick: { back: 0.009, rot: 0.014 }, shake: 0.03, flash: 0.13,
    // aimOffset.y = −日轮觇环 / 准星环的环心高度（枪模里是 0.115）：枪管、掀开的散热片都在视线下方
    viewOffset: [0.23, -0.23, -0.5], aimOffset: [0, -0.115, -0.38], worldScale: 1.3, dropWeight: 0.8,
    description: '三管并列的短机铳，越打越烫、越烫越快，烧到通体金红时便是追着太阳打。',
    notes: ['按住越打越快：约 2.2 秒升到 1.9 倍射速', '热度满进入「过载」：每发穿透 +1、伤害 ×1.15', '停火 0.5 秒后热度快速回落；换弹不清热度，只慢慢掉'],
  }),
];

export const WEAPON_IDS: readonly string[] = WEAPON_DEFS.map((d) => d.id);

const BY_ID = new Map<string, WeaponDef>(WEAPON_DEFS.map((d) => [d.id, d]));

/** 取武器定义；未知 id 退回步枪（容错，避免上游传错 id 直接崩溃） */
export function getWeaponDef(id: string): WeaponDef {
  return BY_ID.get(id) ?? (BY_ID.get('rifle') as WeaponDef);
}
export function hasWeaponDef(id: string): boolean {
  return BY_ID.has(id);
}

/** 命中扫描（非投射物、非光束） */
export function isHitscan(d: WeaponDef): boolean {
  return !d.projectile && d.mode !== 'beam';
}

export function isExplosive(d: WeaponDef): boolean {
  return !!d.projectile && d.projectile.explosionRadius > 0;
}

/** 每次扣扳机（或每跳）的伤害单位数：弹丸数 × 弹体数 */
export function hitsPerShot(d: WeaponDef): number {
  return d.pellets * (d.projectile ? d.projectile.count : 1);
}

/** 每秒「射击次数」（点射算每发） */
export function shotsPerSecond(d: WeaponDef, rate = d.fireRate): number {
  return rate * d.burstCount;
}

/**
 * 网页原创枪的机制对理论秒伤的修正（WeaponStats 的 dps 用；Unity 的 18 把没有这些字段，原样返回 base）：
 *   · 回旋（projectile.returnAfter > 0）：去程 + 回程各命中一次，× 2；
 *   · 黏附引线（cracker）：每发另算一次爆炸，按「盯着一个打、叠满连环爆」计：+ 爆炸伤害 × 伤害倍率 × 连环倍率 × 每秒发数；
 *   · 升温（ramp）：按满热（过载）算，× 满热射速倍率 × 过载伤害倍率（同机炮不计预热）；
 *   · 连跳（chain）：只算主目标，不加。
 * base = perShot × 每秒发数；damageMult = 本武器伤害倍率；shots = 每秒发数
 */
export function mechanismDps(d: WeaponDef, base: number, damageMult: number, shots: number): number {
  let dps = base;
  if (d.projectile && d.projectile.returnAfter > 0) dps *= 2;
  if (d.cracker) dps += d.cracker.damage * damageMult * d.cracker.stackMult * shots;
  if (d.ramp) dps *= d.ramp.maxRate * d.ramp.overdrive.damageMult;
  return dps;
}

/**
 * 网页原创枪的机制对「每秒命中数」的修正，和 {@link mechanismDps} 同一个口径（Affixes 把「命中时几率附加」类词条与传说「万象」
 * 按每秒命中数归一成每次命中几率时用；Unity 的 18 把没有这些字段，原样返回 base）：
 *   · 回旋：去程 + 回程对同一个敌人各命中一次，× 2；
 *   · 升温：按满热算，× 满热射速倍率（一匣大半时间在满热；取平均仍会偏高三成）；
 *   · 黏附引线 / 连跳：爆炸与跳弹是深度 1 的衍生伤害，不触发命中类词条，不加。
 */
export function mechanismHitRate(d: WeaponDef, base: number): number {
  let rate = base;
  if (d.projectile && d.projectile.returnAfter > 0) rate *= 2;
  if (d.ramp) rate *= d.ramp.maxRate;
  return rate;
}

/**
 * 打出去的弹药自己会回来（回雪环刃：单发、回旋，接住返还）：正常循环里弹匣够用、不换弹、不动备弹，
 * 弹匣 / 换弹 / 备弹 / 回填类词条和「终焉」「无尽」对它等于白抽，Affixes 的准入把它们排除（同碎刃的 gunOnly）。
 * 判定同 arsenal/GlaiveReturn.ts 的 glaiveHandles（那边只能 import type，各写一份）
 */
export function returnsAmmo(d: WeaponDef): boolean {
  return !!d.projectile && d.projectile.returnAfter > 0 && d.projectile.count <= 1;
}

/** 碎刃 v2（WeaponDef.blade 非 null） */
export function isBlade(d: WeaponDef): boolean {
  return d.blade !== null;
}

/** 三段连斩一轮的总时长（秒，未计攻速）；非碎刃为 0 */
export function comboCycleTime(d: WeaponDef): number {
  if (!d.blade) return 0;
  let t = 0;
  for (const s of d.blade.combo) t += s.duration;
  return t;
}
