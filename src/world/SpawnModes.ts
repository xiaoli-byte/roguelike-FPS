import * as THREE from 'three';
import type { GameContext, IEnemy, INavGrid } from '../core/types';
import type { UnityMonsterEntry } from './UnityLevelLibrary';

/**
 * 出场方式（Unity Encounters/SpawnModes/SpawnMode.cs + SpawnCues 的预告时长 + CombatDirector.Enter / EncounterSite.Spawn 的入场动作）。
 * 游荡怪导演（CombatDirector，入场点 MonsterEntry）和据点刷怪（WaveRunner，场地站位 SpawnAnchor）共用；
 * 只依赖 three 和类型，WaveRunner 引它不会把 CombatDirector 的依赖（奖励倍率、敌人登记表）拖进来。
 *
 * 网页差异：各方式专属的预告声光（炭堆、熔岩鼓泡、门缝光、飞临叫声、埋伏苏醒「！」）还没做，
 * 调用方统一画地面出生圈、时长按 {@link cueTime}。
 */

/** 入场方式（Unity SpawnMode：0 现身 1 埋伏 2 余烬 3 熔岩爬出 4 飞临 5 跃下 6 增援门） */
export type SpawnMode = 'appear' | 'ambush' | 'ember' | 'lavaCrawl' | 'flyIn' | 'drop' | 'gate';
const SPAWN_MODES: readonly SpawnMode[] = ['appear', 'ambush', 'ember', 'lavaCrawl', 'flyIn', 'drop', 'gate'];

/** 现身的地面出生圈时长（Unity EncounterSite.WarnTime / CombatDirector 的出生圈） */
const WARN_TIME = 0.8;
/** 入场方式的预告时长（Unity SpawnCues：余烬 1.0 s、熔岩 0.8 s、增援门 1.1 s、飞临 0.8 s） */
const EMBER_TIME = 1.0, LAVA_TIME = 0.8, GATE_TIME = 1.1, FLY_TIME = 0.8;
/** 熔岩爬出的起跳点抬到熔岩面上方多少（Unity EncounterSite.AboveLava：熔岩系统只认脚底 0.3 m 内的算踩在熔岩里） */
const ABOVE_LAVA = 0.4;
/**
 * 熔岩里游的敌人（Unity：AI 实现 ILavaDweller 的只有火鼍 TuoAI；同 CombatDirector 的 LAVA_DWELLERS）：
 * 据点的熔岩爬出直接生在冒出点潜游进场，不做上岸跃起（Unity EncounterSite.IsSwimmer）
 */
export const LAVA_SWIMMERS: ReadonlySet<string> = new Set(['tuo']);

/** 可达性检查的区域掩码：全部区域（Unity LavaField.WalkerFilter = AllAreas，含攀爬 29 和熔岩；同 UnityNavMesh.NAV_ALL_AREAS） */
const REACH_QUERY = Object.freeze({ areaMask: -1 });
type FindPathWithQuery = (from: THREE.Vector3, to: THREE.Vector3, out: THREE.Vector3[], query?: { areaMask?: number }) => boolean;

/**
 * 出生点的可达性寻路（Unity SpawnStations.Reachable / CombatDirector 的入场点检查都用 WalkerFilter，即全部导航区域）：
 * UnityNavigation 不传查询时按敌人代理的掩码去掉攀爬区，这里显式要全部区域。INavGrid.findPath 只声明了三个参数，
 * 第四个查询只有 UnityNavigation 认，白盒网格 / 测试桩忽略
 */
export function spawnReachPath(nav: INavGrid, from: THREE.Vector3, to: THREE.Vector3, out: THREE.Vector3[]): boolean {
  return (nav.findPath as FindPathWithQuery).call(nav, from, to, out, REACH_QUERY);
}

/** 场景文档的 mode（枚举整数，或名字）→ SpawnMode；认不出的按现身 */
export function spawnModeOf(mode: number | string | null | undefined): SpawnMode {
  if (typeof mode === 'number') return SPAWN_MODES[mode] ?? 'appear';
  if (typeof mode === 'string') {
    const m = SPAWN_MODES.find(name => name.toLowerCase() === mode.toLowerCase());
    if (m) return m;
  }
  return 'appear';
}

/** 入场方式的预告时长（同据点：现身 0.8 s、余烬 / 熔岩 / 增援门 / 飞临按 SpawnCues） */
export function cueTime(mode: SpawnMode): number {
  switch (mode) {
    case 'ember': return EMBER_TIME;
    case 'lavaCrawl': return LAVA_TIME;
    case 'gate': return GATE_TIME;
    case 'flyIn': return FLY_TIME;
    default: return WARN_TIME;
  }
}

/**
 * 条目实际用哪种方式的站位（Unity SpawnStations.ModeFor，SpawnStations.cs:237-255）：要的方式在场地里有站位就用它；没有就退回现身。
 * anyOfWant = 场地里有没有 want 方式的站位（现身条目在一个现身站位都没有的场地里用全部站位）
 */
export function spawnModeFor(anchorModes: Iterable<SpawnMode>, wanted: SpawnMode): { want: SpawnMode; anyOfWant: boolean } {
  let has = false, hasAppear = false;
  for (const m of anchorModes) {
    if (m === wanted) has = true;
    if (m === 'appear') hasAppear = true;
  }
  if (wanted !== 'appear' && has) return { want: wanted, anyOfWant: true };
  return { want: 'appear', anyOfWant: hasAppear };
}

/** 站位能不能给这个条目用（Unity SpawnModes.Accepts，SpawnMode.cs:64）：want / anyOfWant 来自 {@link spawnModeFor} */
export function acceptsMode(anchorMode: SpawnMode, want: SpawnMode, anyOfWant: boolean): boolean {
  return !anyOfWant || anchorMode === want;
}

/** 入场点进场后往哪走（水平，Unity MonsterEntry.Facing） */
export function entryFacing(entry: UnityMonsterEntry): THREE.Vector3 {
  const f = new THREE.Vector3(entry.forward?.[0] ?? 0, 0, entry.forward?.[2] ?? 1);
  return f.lengthSq() > 1e-4 ? f.normalize() : new THREE.Vector3(0, 0, 1);
}

/** 能做出场位移的敌人（StandardEnemy.beginEntrance，Unity SpawnEntrance） */
interface EntranceHost {
  beginEntrance?(kind: 'hop' | 'fly' | 'jump', from: THREE.Vector3, to: THREE.Vector3): boolean;
}

/**
 * 入场动作（Unity CombatDirector.Enter）：跃下从起跳点跳到落点、飞临从入场点飞进来（落点上方 2 m）；
 * 熔岩爬出 / 余烬起身在 Unity 里只有落点的声光（SpawnCues），这里给一团对应颜色的溅射
 */
export function enterSpawn(ctx: GameContext, enemy: IEnemy, mode: SpawnMode, from: THREE.Vector3, to: THREE.Vector3): void {
  const host = enemy as unknown as EntranceHost;
  switch (mode) {
    case 'drop':
      host.beginEntrance?.('jump', from, to);
      break;
    case 'flyIn':
      host.beginEntrance?.('fly', from, to.clone().setY(to.y + 2));
      break;
    case 'lavaCrawl':
      ctx.fx.burst(to, 0xff6a1f, 14, 4, 0.6, 0.14, 8);
      break;
    case 'ember':
      ctx.fx.burst(to, 0xffa040, 16, 2.5, 0.9, 0.08, -2);
      break;
    default:
      break;
  }
}

/**
 * 据点的入场动作（Unity EncounterSite.Spawn，EncounterSite.cs:659-709）：和入场点的 {@link enterSpawn} 只差熔岩爬出——
 * 据点的熔岩爬出生在熔岩里的冒出点 aux：火鼍（{@link LAVA_SWIMMERS}）只在冒出点溅一团熔岩、之后自己潜游；
 * 别的敌人从熔岩面上方（aux + 0.4 m；WaveRunner 查得到熔岩面时已把 aux 放到面上，即 Unity AboveLava）跳上岸到站位 pos（SpawnEntrance.Hop，起跳点的溅射在 beginEntrance 里）；
 * 敌人做不了位移（不是 StandardEnemy）就原地溅一团。增援门生在门后 aux、不做位移（AI 自己冲进来）；现身什么都不做
 */
export function enterSiteSpawn(ctx: GameContext, enemy: IEnemy, id: string, mode: SpawnMode, aux: THREE.Vector3, pos: THREE.Vector3): void {
  if (mode !== 'lavaCrawl') {
    if (mode === 'drop' || mode === 'flyIn' || mode === 'ember') enterSpawn(ctx, enemy, mode, aux, pos);
    return;
  }
  const host = enemy as unknown as EntranceHost;
  if (!LAVA_SWIMMERS.has(id) && host.beginEntrance?.('hop', aux.clone().setY(aux.y + ABOVE_LAVA), pos)) return;
  ctx.fx.burst(aux, 0xff6a1f, 14, 4, 0.6, 0.14, 8);
}
