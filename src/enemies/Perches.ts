/**
 * 栖点（照 Unity PerchPoint.cs）：关卡标记查询 + 三青鸟 / 毕方共用的认领表。
 *
 * - 标记：关卡数据里的栖点（level.json 顶层 perches → StageDirector 填进 ctx.stage.arena.perches），是落脚面上的脚底点；
 *   radius 只是编辑器示意（Unity 算法不读），朝向也不用。
 * - 查询 findPerchMarker：只做 Unity PerchPoint.Find 的「标记优先」那一段（Marker 分支）——
 *   距离带（离 around 的水平距离）、高度带（比 around 高多少）、不是现在站的地方、没被别人认领、从落脚点 + 眼高看得见目标，
 *   按 Score − MarkerBonus 打分取最小，分更好的才查 pathOk（滑翔弧线）。射线兜底 / 地面兜底由两个 AI 各自原有的扫描代码做。
 * - 认领：claimPerch / releasePerch / isPerchClaimed，照 PerchPoint.Claim / Release / IsClaimed / Prune。
 *   全场一份（按 GameContext 分开），三青鸟和毕方共用；同一认领者同时只占一处；死掉 / 移除的认领者自动失效。
 */
import * as THREE from 'three';
import type { ArenaPerch, GameContext } from '../core/types';

/** 别人认领的点水平多近以内不选（米；Unity PerchPoint.ClaimRadius） */
export const PERCH_CLAIM_RADIUS = 2.5;
/** 认领判定的高差上限：高差超过它不算占用（Unity PerchPoint.IsClaimed 的 |d.y| > 3） */
export const PERCH_CLAIM_RISE = 3;
/** 标记比兜底搜到的点优先：打分减这么多（Unity PerchPoint.MarkerBonus） */
export const PERCH_MARKER_BONUS = 6;

/** 落脚点的来源（Unity PerchKind）：marker = 关卡标记，high / low = 兜底搜到的高处 / 矮处，ground = 地面 */
export type PerchKind = 'none' | 'marker' | 'high' | 'low' | 'ground';

/** 认领者（敌人）：死掉（alive = false）或移除（removed）后认领自动失效（Unity PerchPoint.Prune） */
export interface PerchOwner {
  readonly alive: boolean;
  readonly removed: boolean;
}

/** 查询只用到上下文的这几样：关卡的栖点、视线检测、随机数 */
export type PerchContext = Pick<GameContext, 'stage' | 'world' | 'rng'>;

/** 标记查询（Unity PerchQuery 里标记分支用到的字段；缺省同 PerchQuery 构造函数） */
export interface PerchMarkerQuery {
  /** 圆心：当前目标（玩家）的脚底 */
  around: THREE.Vector3;
  /** 视线终点：玩家眼睛 */
  targetEye: THREE.Vector3;
  /** 自己的位置（打分里「离自己」那一项；毕方 = 现在的落脚点） */
  from: THREE.Vector3;
  /** 离 around 的水平距离带 */
  minRange: number;
  maxRange: number;
  /** 打分的理想距离（缺省 = 距离带中点） */
  preferRange?: number;
  /** 比 around 高多少的高度带 */
  minRise: number;
  maxRise: number;
  /** rise ≥ 它算高处（打分不加 20；缺省 = minRise） */
  highRise?: number;
  /** 落脚后从「落脚点 + eyeHeight」看 targetEye（缺省 1.2） */
  eyeHeight?: number;
  /** 认领者：跳过别人认领的点，自己的不算 */
  owner: PerchOwner | null;
  /** 现在站着的点：不再选它 2 m 内（高差 0.5 m 内）的标记；没有 = 不排除 */
  current?: THREE.Vector3 | null;
  /** 额外的通行判定（Unity PathOk：needPath 时滑翔弧线不被挡）；分更好才查 */
  pathOk?: (at: THREE.Vector3) => boolean;
}

/** 查询结果（Unity PerchSpot） */
export interface PerchPick {
  /** 落脚点（脚底） */
  readonly position: THREE.Vector3;
  kind: PerchKind;
  /** 选中的标记；没找到为 null */
  marker: ArenaPerch | null;
  /** position.y − around.y */
  rise: number;
  /** rise ≥ highRise */
  high: boolean;
  /** 胜出的得分（已减 MarkerBonus；越小越好） */
  score: number;
}

export function newPerchPick(): PerchPick {
  return { position: new THREE.Vector3(), kind: 'none', marker: null, rise: 0, high: false, score: Infinity };
}

/** 关卡里的栖点标记（没有 = 老图 / 白盒 / 程序图） */
export function perchMarkers(ctx: PerchContext): readonly ArenaPerch[] {
  return ctx.stage.arena?.perches ?? [];
}

const _eye = new THREE.Vector3();

/**
 * 从关卡标记里挑一个落脚点（Unity PerchPoint.Find 的 useMarkers 段 + InBand / Usable / Score / PathOk）。
 * 找到返回 true 并写进 out（kind = 'marker'）；没有标记或都不合格返回 false（out 复位成 kind = 'none'）。
 */
export function findPerchMarker(ctx: PerchContext, q: PerchMarkerQuery, out: PerchPick): boolean {
  out.kind = 'none';
  out.marker = null;
  out.score = Infinity;
  out.rise = 0;
  out.high = false;
  const markers = perchMarkers(ctx);
  if (markers.length === 0) return false;
  const prefer = q.preferRange ?? (q.minRange + q.maxRange) / 2;
  const highRise = q.highRise ?? q.minRise;
  const eyeHeight = q.eyeHeight ?? 1.2;
  let best = Infinity;
  for (const m of markers) {
    const at = m.position;
    // InBand：水平距离与高差都在带内
    const rise = at.y - q.around.y;
    const d = Math.hypot(at.x - q.around.x, at.z - q.around.z);
    if (d < q.minRange || d > q.maxRange || rise < q.minRise || rise > q.maxRise) continue;
    // Usable：不是现在站的地方、没被别人认领、看得见目标（不查平整、不查净空：信任摆点）
    const c = q.current;
    if (c && Number.isFinite(c.x) && Math.abs(at.y - c.y) < 0.5 && (at.x - c.x) ** 2 + (at.z - c.z) ** 2 < 4) continue;
    if (isPerchClaimed(ctx, at, q.owner)) continue;
    _eye.set(at.x, at.y + eyeHeight, at.z);
    if (ctx.world.segmentBlocked(_eye, q.targetEye)) continue;
    // Score − MarkerBonus：高处 0 / 矮处 20 + |离目标 − 理想距离| × 0.6 + 离自己 × 0.15 + 0..2 随机
    const score = (rise >= highRise ? 0 : 20) + Math.abs(d - prefer) * 0.6
      + Math.hypot(at.x - q.from.x, at.z - q.from.z) * 0.15 + ctx.rng.range(0, 2) - PERCH_MARKER_BONUS;
    // 先比分，分更好才查弧线（省射线）
    if (score >= best || (q.pathOk && !q.pathOk(at))) continue;
    best = score;
    out.position.copy(at);
    out.kind = 'marker';
    out.marker = m;
    out.rise = rise;
    out.high = rise >= highRise;
    out.score = score;
  }
  return out.kind === 'marker';
}

// ───────────── 认领（Unity PerchPoint.Claim / Release / IsClaimed / Prune） ─────────────

interface ClaimEntry {
  owner: PerchOwner;
  at: THREE.Vector3;
  marker: ArenaPerch | null;
}

/** 认领表：按 GameContext 分开（Unity 是全局静态表；网页一局一个 ctx） */
const claimTables = new WeakMap<object, ClaimEntry[]>();

function claimsOf(ctx: object): ClaimEntry[] | undefined {
  return claimTables.get(ctx);
}

/** 删掉死掉 / 移除的认领者（Unity Prune：!owner || owner.Dead） */
function prune(list: ClaimEntry[]): void {
  for (let i = list.length - 1; i >= 0; i--) {
    const o = list[i].owner;
    if (!o.alive || o.removed) list.splice(i, 1);
  }
}

/** 认领一处落脚点（同一认领者之前的认领作废） */
export function claimPerch(ctx: object, owner: PerchOwner, at: THREE.Vector3, marker: ArenaPerch | null = null): void {
  releasePerch(ctx, owner);
  let list = claimsOf(ctx);
  if (!list) claimTables.set(ctx, (list = []));
  list.push({ owner, at: at.clone(), marker });
}

/** 放弃认领（起飞、取消降落、断腿、被搬走、死亡）；顺手清掉失效的认领 */
export function releasePerch(ctx: object, owner: PerchOwner): void {
  const list = claimsOf(ctx);
  if (!list) return;
  for (let i = list.length - 1; i >= 0; i--) {
    const o = list[i].owner;
    if (o === owner || !o.alive || o.removed) list.splice(i, 1);
  }
}

/** at 附近 radius 米内（水平；高差 3 m 内）有别人（except 以外）认领的点 */
export function isPerchClaimed(ctx: object, at: THREE.Vector3, except: PerchOwner | null, radius = PERCH_CLAIM_RADIUS): boolean {
  const list = claimsOf(ctx);
  if (!list || list.length === 0) return false;
  prune(list);
  for (const c of list) {
    if (c.owner === except) continue;
    if (Math.abs(c.at.y - at.y) > PERCH_CLAIM_RISE) continue;
    if ((c.at.x - at.x) ** 2 + (c.at.z - at.z) ** 2 < radius * radius) return true;
  }
  return false;
}

/** 当前的认领数（先清掉失效的；测试 / 调试用，同 Unity PerchPoint.ClaimCount） */
export function perchClaimCount(ctx: object): number {
  const list = claimsOf(ctx);
  if (!list) return 0;
  prune(list);
  return list.length;
}

/** 认领着这个标记的敌人（没有为 null；测试 / 调试用，同 Unity PerchPoint.ClaimedBy） */
export function perchClaimedBy(ctx: object, marker: ArenaPerch): PerchOwner | null {
  const list = claimsOf(ctx);
  if (!list) return null;
  prune(list);
  for (const c of list) if (c.marker === marker) return c.owner;
  return null;
}
