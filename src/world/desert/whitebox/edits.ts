import type { V2, WbBlock, WhiteboxSpec } from './types';

/**
 * 地图编辑器（map-editor.html）的改动档：手写的白盒（maps/<图>.ts）不动，编辑器的改动单独存在 edits/<图>.ts，
 * 白盒登记表（index.ts）取图时叠上去——编译器、探针、检视页、游戏拿到的都是叠好的那份。
 *
 * 改动以「组」为单位（一件东西 = 一组体块）：
 *   有 name 的体块按 name 成组（一座楼的墙身 + 悬空的屋顶 + 屋脊）；没 name 的新做件（needs）按 needs + 位置成组（白杨的干 + 树冠）；
 *   其余一块一组。组键 = 「名字@中心 x,z」（中心 = 组里各体块 at 的平均，取一位小数），手写白盒里那件挪了位置，键就对不上了，
 *   改动会被跳过并列进 orphans（编辑器里提示）。
 * 变换绕组的原中心：先转 rot 度（俯视逆时针，同 THREE rotation.y）、等比缩放 scale，再平移 (dx, dz)。叠几次编辑仍是这一种形式。
 * 缩放只给全用相对高度（h）的组：用绝对高度（top / clear）的组（楼、悬空屋顶）缩放不了，编辑器里会锁住。
 */
export interface GroupEdit {
  dx: number;
  dz: number;
  /** 度，俯视逆时针 */
  rot: number;
  scale: number;
}

export interface AddedGroup {
  /** 新加的组自己的键（add:…），编辑它就直接改这里的体块 */
  key: string;
  blocks: WbBlock[];
}

export interface MapEdits {
  version: 1;
  /** 原件的变换（组键 → 变换） */
  moved: Record<string, GroupEdit>;
  /** 删掉的原件（组键） */
  removed: string[];
  /** 编辑器里新加的件 */
  added: AddedGroup[];
}

export const EMPTY_EDITS: MapEdits = { version: 1, moved: {}, removed: [], added: [] };

export interface EditGroup {
  key: string;
  /** 显示用的名字 */
  label: string;
  /** 在体块数组里的下标 */
  indices: number[];
  center: V2;
  /** asset：有现成资产（编辑器里能实时看到挪动）；piece：新做的程序化件（存盘重载后才重建）；collider：只有碰撞 */
  kind: 'asset' | 'piece' | 'collider';
  /** 全用相对高度 h：能缩放 */
  scalable: boolean;
}

const r1 = (v: number): number => Math.round(v * 10) / 10;
const needName = (b: WbBlock): string => (b.needs ?? '').split('：')[0];

/** 把体块分成编辑组（顺序 = 第一块出现的顺序） */
export function editGroups(blocks: readonly WbBlock[]): EditGroup[] {
  const byKey = new Map<string, number[]>();
  blocks.forEach((b, i) => {
    const raw = b.name ? `n:${b.name}|${b.asset ?? ''}` : b.needs ? `p:${b.needs}|${b.at[0]},${b.at[1]}` : `#${i}`;
    const list = byKey.get(raw) ?? [];
    list.push(i);
    byKey.set(raw, list);
  });
  const seen = new Map<string, number>();
  const out: EditGroup[] = [];
  for (const indices of byKey.values()) {
    const parts = indices.map(i => blocks[i]);
    const cx = parts.reduce((s, b) => s + b.at[0], 0) / parts.length, cz = parts.reduce((s, b) => s + b.at[1], 0) / parts.length;
    const first = parts[0];
    const label = first.name ?? (first.asset ? first.asset.replace(/^SM_(Tripo_|Prop_|Env_)?/, '').replace(/^Desert/, '') : first.needs ? needName(first) : '体块');
    let key = `${label}@${r1(cx)},${r1(cz)}`;
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    if (n) key += `#${n + 1}`;
    out.push({
      key, label, indices, center: [cx, cz],
      kind: first.asset ? 'asset' : first.needs ? 'piece' : 'collider',
      scalable: parts.every(b => b.top === undefined && b.clear === undefined),
    });
  }
  return out;
}

/** 一块体块按组变换（绕 center 转 rot、缩 scale，再平移） */
export function transformBlock(b: WbBlock, center: V2, e: GroupEdit): WbBlock {
  const th = (e.rot * Math.PI) / 180, c = Math.cos(th), s = Math.sin(th), k = e.scale;
  const ux = b.at[0] - center[0], uz = b.at[1] - center[1];
  const at: V2 = [r3(center[0] + e.dx + k * (c * ux + s * uz)), r3(center[1] + e.dz + k * (-s * ux + c * uz))];
  const out: WbBlock = { ...b, at };
  if (e.rot) out.rot = r3(((b.rot ?? 0) + e.rot + 540) % 360 - 180);
  if (k !== 1) {
    out.size = [r3(b.size[0] * k), r3(b.size[1] * k)];
    if (b.h !== undefined) out.h = r3(b.h * k);
    if (b.sink !== undefined) out.sink = r3(b.sink * k);
  }
  return out;
}

const r3 = (v: number): number => Math.round(v * 1000) / 1000;

export interface AppliedEdits {
  spec: WhiteboxSpec;
  /** 原件下标 → 叠好后的下标（删掉的是 −1）；新加的件排在最后 */
  indexMap: number[];
  /** 新加的组在叠好后的体块数组里的下标 */
  addedIndices: Map<string, number[]>;
  /** 对不上原件的改动（组键） */
  orphans: string[];
}

/** 把改动叠到手写白盒上 */
export function applyEditsDetailed(spec: WhiteboxSpec, edits: MapEdits | undefined): AppliedEdits {
  const e = edits ?? EMPTY_EDITS;
  const groups = editGroups(spec.blocks);
  const byKey = new Map(groups.map(g => [g.key, g]));
  const orphans = [...Object.keys(e.moved), ...e.removed].filter(k => !byKey.has(k));
  const removed = new Set<number>();
  for (const k of e.removed) for (const i of byKey.get(k)?.indices ?? []) removed.add(i);
  const blocks: WbBlock[] = spec.blocks.map(b => b);
  for (const [k, m] of Object.entries(e.moved)) {
    const g = byKey.get(k);
    if (!g) continue;
    const edit = g.scalable ? m : { ...m, scale: 1 };
    for (const i of g.indices) blocks[i] = transformBlock(spec.blocks[i], g.center, edit);
  }
  const out: WbBlock[] = [];
  const indexMap = blocks.map((b, i) => {
    if (removed.has(i)) return -1;
    out.push(b);
    return out.length - 1;
  });
  const addedIndices = new Map<string, number[]>();
  for (const a of e.added) {
    const list: number[] = [];
    for (const b of a.blocks) { list.push(out.length); out.push(b); }
    addedIndices.set(a.key, list);
  }
  const untouched = !Object.keys(e.moved).length && !e.removed.length && !e.added.length;
  return { spec: untouched ? spec : { ...spec, blocks: out }, indexMap, addedIndices, orphans };
}

export function applyEdits(spec: WhiteboxSpec, edits: MapEdits | undefined): WhiteboxSpec {
  return applyEditsDetailed(spec, edits).spec;
}

/** 两次变换叠起来（都绕组的原中心；第二次的转轴是第一次挪过去的中心，展开后仍是这一种形式） */
export function composeEdits(a: GroupEdit, b: GroupEdit): GroupEdit {
  return { dx: r3(a.dx + b.dx), dz: r3(a.dz + b.dz), rot: r3(((a.rot + b.rot + 540) % 360) - 180), scale: r3(a.scale * b.scale) };
}

export const IDENTITY_EDIT: GroupEdit = { dx: 0, dz: 0, rot: 0, scale: 1 };

export function isIdentity(e: GroupEdit): boolean {
  return Math.abs(e.dx) < 1e-3 && Math.abs(e.dz) < 1e-3 && Math.abs(e.rot) < 1e-3 && Math.abs(e.scale - 1) < 1e-4;
}
