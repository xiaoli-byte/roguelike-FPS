import * as THREE from 'three';
import { buildTerrain, type ResolvedBlock } from '../whitebox/terrain';
import type { WhiteboxSpec } from '../whitebox/types';
import { WB_1_2 } from '../whitebox/maps/1-2';
import { WB_1_3 } from '../whitebox/maps/1-3';
import { WB_1_4 } from '../whitebox/maps/1-4';
import { WB_1_A } from '../whitebox/maps/1-A';
import { REDO_BUILDERS as ADOBE } from './adobeRoofs';
import { REDO_BUILDERS as CAVE } from './caveEaves';
import { triangleCount } from './placement';
import { buildTimberStair, railSkipFor, stairFromWhitebox } from './timberStairs';
import type { BuiltPiece, PieceBox, PieceContext } from './types';
import { REDO_BUILDERS as WATCH } from './watchtower';

/**
 * 白模回补新件的自检（tests/desert-timber.test.mjs 一起跑）：
 *   - 碰撞盒和白模实心体块一模一样（个数、中心、尺寸、朝向，误差 1 mm；同 redo/compile.ts 的 blockCollider：底 = 占地最低地面 − 0.3）——
 *     探针、导航都按白模算，件的碰撞必须和它一致；悬空（canopy）的屋顶 / 出檐 / 扶手 / 女儿墙 / 栈梯不给碰撞。
 *   - 面数预算（敌楼一处 ≤ 3k、望楼 + 栈梯 ≤ 6k、门廊 ≤ 5k、女儿墙一个屋面 ≤ 1.8k）、每件绘制次数 ≤ 4。
 *   - 之字木栈道的勾栏让位给栈道栏杆后，碰撞和不让位时完全一样。
 */

export interface CheckResult {
  name: string;
  ok: boolean;
  detail: string;
}

const need = (b: { needs?: string }): string => (b.needs ?? '').split('：')[0];
const DEG = Math.PI / 180;

/** 照编译器的写法算白模体块的碰撞（独立实现，不用件里的 blockBox） */
function expectedBoxes(blocks: ResolvedBlock[]): { center: number[]; size: number[]; yaw: number }[] {
  return blocks.filter(b => !b.canopy).map(b => {
    const bottom = b.y0 + 0.6 - 0.3, top = b.y1;
    const size = b.kind === 'cyl' ? [b.size[0] * 2, top - bottom, b.size[0] * 2] : [b.size[0], top - bottom, b.size[1]];
    return { center: [b.at[0], (bottom + top) / 2, b.at[1]], size, yaw: b.kind === 'cyl' ? 0 : b.rot ?? 0 };
  });
}

function boxYaw(b: PieceBox): number {
  if (!b.rotation) return 0;
  return (new THREE.Euler().setFromQuaternion(new THREE.Quaternion(...b.rotation), 'YXZ').y) / DEG;
}

/** 两组盒子一一对上（顺序不限） */
function sameBoxes(got: PieceBox[], want: ReturnType<typeof expectedBoxes>): string | null {
  if (got.length !== want.length) return `个数 ${got.length}，白模 ${want.length}`;
  const used = new Set<number>();
  const sameYaw = (a: number, b: number): boolean => {
    const d = (((a - b) % 180) + 180) % 180;
    return d < 0.01 || d > 179.99;
  };
  for (const w of want) {
    const k = got.findIndex((g, i) => !used.has(i)
      && g.center.every((v, j) => Math.abs(v - w.center[j]) < 1e-3) && g.size.every((v, j) => Math.abs(v - w.size[j]) < 1e-3)
      && sameYaw(boxYaw(g), w.yaw));
    if (k < 0) return `白模体块 (${w.center.map(v => v.toFixed(2)).join(', ')}) ${w.size.map(v => v.toFixed(2)).join('×')} 转 ${w.yaw}° 没有对上的碰撞盒`;
    used.add(k);
  }
  return null;
}

function meshCount(p: BuiltPiece): number {
  let n = 0;
  p.object.traverse(o => { if ((o as THREE.Mesh).isMesh) n++; });
  return n;
}

interface Case { spec: WhiteboxSpec; name: string; build: (ctx: PieceContext, req: { kind: 'named'; name: string; blocks: ResolvedBlock[] }) => BuiltPiece; budget: (groups: number) => number }

const CASES: Case[] = [
  { spec: WB_1_3, name: '敌楼', build: ADOBE['敌楼'], budget: g => 3000 * g },
  { spec: WB_1_2, name: '瓦顶女儿墙', build: ADOBE['瓦顶女儿墙'], budget: g => 1800 * g },
  { spec: WB_1_4, name: '望楼', build: WATCH['望楼'], budget: () => 2600 },
  { spec: WB_1_4, name: '望楼栈梯', build: WATCH['望楼栈梯'], budget: () => 3500 },
  { spec: WB_1_4, name: '栈道栏杆', build: WATCH['栈道栏杆'], budget: () => 1500 },
  { spec: WB_1_A, name: '窟檐门廊', build: CAVE['窟檐门廊'], budget: () => 5000 },
];

export function runBackfillChecks(): CheckResult[] {
  const out: CheckResult[] = [];
  const push = (name: string, ok: boolean, detail: string): void => { out.push({ name, ok, detail }); };
  const terrains = new Map<WhiteboxSpec, ReturnType<typeof buildTerrain>>();
  const tris: Record<string, number> = {};
  for (const c of CASES) {
    let t = terrains.get(c.spec);
    if (!t) terrains.set(c.spec, (t = buildTerrain(c.spec)));
    const blocks = t.blocks.filter(b => need(b) === c.name).map(b => ({ ...b }));
    if (!blocks.length) { push(`${c.spec.id} ${c.name} 白模里有体块`, false, '没有'); continue; }
    const ctx: PieceContext = { ground: (x, z) => t!.groundAt(x, z), low: false };
    const p = c.build(ctx, { kind: 'named', name: c.name, blocks });
    const groups = new Set(blocks.map((b, k) => b.name ?? `#${k}`)).size;
    const diff = sameBoxes(p.colliders, expectedBoxes(blocks));
    push(`${c.spec.id} ${c.name} 碰撞 = 白模实心体块`, !diff, diff ?? `${p.colliders.length} 个，全对上`);
    const n = triangleCount(p);
    tris[c.name] = n;
    push(`${c.spec.id} ${c.name} 面数 ≤ ${c.budget(groups)}`, n <= c.budget(groups), `${Math.round(n)} 个三角形（${groups} 处）`);
    const m = meshCount(p);
    push(`${c.spec.id} ${c.name} 绘制 ≤ 4 次`, m <= 4 && m > 0, `${m} 个网格`);
    p.dispose();
  }
  push('望楼 + 望楼栈梯 ≤ 6000 三角形', (tris['望楼'] ?? 0) + (tris['望楼栈梯'] ?? 0) <= 6000, `${Math.round((tris['望楼'] ?? 0) + (tris['望楼栈梯'] ?? 0))}`);

  // 之字木栈道：勾栏让位给栈道栏杆后碰撞不变
  {
    const t = terrains.get(WB_1_4) ?? buildTerrain(WB_1_4);
    const ctx: PieceContext = { ground: (x, z) => t.groundAt(x, z), low: false };
    const req = stairFromWhitebox(WB_1_4, '之字木栈道');
    const skip = railSkipFor(WB_1_4, '之字木栈道');
    const a = buildTimberStair(ctx, req), b = buildTimberStair(ctx, { ...req, skipRail: skip ?? undefined });
    const key = (p: BuiltPiece): string => JSON.stringify(p.colliders.map(c => [c.name, c.center.map(v => v.toFixed(3)), c.size.map(v => v.toFixed(3))]).sort());
    push('之字木栈道 勾栏让位后碰撞不变', !!skip && key(a) === key(b), skip ? `${b.colliders.length} 个碰撞盒` : '白模里没有栈道栏杆');
    push('之字木栈道 让位段少画了勾栏', !!skip && triangleCount(b) < triangleCount(a), `${Math.round(triangleCount(a))} → ${Math.round(triangleCount(b))} 三角形`);
    a.dispose();
    b.dispose();
  }
  return out;
}
