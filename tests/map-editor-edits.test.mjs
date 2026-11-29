// 地图编辑器的改动档（src/world/desert/whitebox/edits.ts）：分组、变换、叠加、删除、新加、对不上原件的改动。
// 编辑器存的 edits/<图>.ts 由白盒登记表叠到手写白盒上，这里不过 = 叠出来的图和编辑器里看到的不一样。
import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

registerHooks({
  resolve(specifier, context, next) {
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
      const file = fileURLToPath(new URL(specifier, context.parentURL));
      if (!/\.[cm]?[jt]s$/i.test(file)) for (const candidate of [`${file}.ts`, `${file}/index.ts`]) if (existsSync(candidate)) return { url: pathToFileURL(candidate).href, shortCircuit: true };
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.startsWith('file:') && url.endsWith('.ts')) return { format: 'module', source: stripTypeScriptTypes(readFileSync(fileURLToPath(url), 'utf8'), { mode: 'transform' }), shortCircuit: true };
    return next(url, context);
  },
});

const E = await import('../src/world/desert/whitebox/edits.ts');
const { RAW_WHITEBOXES, MAP_EDITS, WHITEBOXES } = await import('../src/world/desert/whitebox/index.ts');

const spec = (blocks) => ({ id: 't', name: 't', size: [100, 100], blocks, terrain: [] });
const near = (a, b, eps = 1e-3) => assert.ok(Math.abs(a - b) < eps, `${a} ≠ ${b}`);

test('分组：有名字的按名字、新做件按 needs + 位置、其余一块一组', () => {
  const g = E.editGroups([
    { name: '楼', kind: 'box', at: [0, 0], size: [4, 4], h: 5, mat: 'earth', asset: 'A' },
    { name: '楼', kind: 'box', at: [2, 0], size: [5, 5], top: 6, clear: 5, canopy: true, mat: 'roof', asset: 'A' },
    { kind: 'cyl', at: [10, 10], size: [0.4, 0.4], h: 9, mat: 'plant', needs: '白杨：x' },
    { kind: 'cyl', at: [10, 10], size: [1.5, 1.5], h: 10, clear: 3, canopy: true, mat: 'plant', needs: '白杨：x' },
    { kind: 'box', at: [20, 20], size: [1, 1], h: 1, mat: 'timber', asset: 'B' },
  ]);
  assert.equal(g.length, 3);
  assert.deepEqual(g[0].indices, [0, 1]);
  assert.equal(g[0].key, '楼@1,0');
  assert.equal(g[0].scalable, false, '用绝对高度的组不能缩放');
  assert.equal(g[1].kind, 'piece');
  assert.equal(g[2].kind, 'asset');
  assert.equal(g[2].key, 'B@20,20');
});

test('变换：绕组中心转、缩，再平移；和 THREE rotation.y 同向', () => {
  const b = { kind: 'box', at: [11, 0], size: [2, 1], h: 2, rot: 10, mat: 'earth' };
  const out = E.transformBlock(b, [10, 0], { dx: 5, dz: 0, rot: 90, scale: 2 });
  // (1, 0) 绕 y 转 90°（俯视逆时针，z 向南）→ (0, −1)；×2 → (0, −2)；中心 (10, 0) + 平移 (5, 0)
  near(out.at[0], 15);
  near(out.at[1], -2);
  near(out.rot, 100);
  assert.deepEqual(out.size, [4, 2]);
  near(out.h, 4);
});

test('两次变换叠起来 = 一次（第二次绕挪过去的中心）', () => {
  const b = { kind: 'box', at: [13, 4], size: [1, 1], h: 1, mat: 'earth' };
  const c = [10, 0];
  const a = { dx: 3, dz: -2, rot: 30, scale: 1.5 }, s = { dx: -1, dz: 4, rot: -75, scale: 0.8 };
  const once = E.transformBlock(E.transformBlock(b, c, a), [c[0] + a.dx, c[1] + a.dz], s);
  const both = E.transformBlock(b, c, E.composeEdits(a, s));
  near(once.at[0], both.at[0]);
  near(once.at[1], both.at[1]);
  near(once.rot, both.rot);
});

test('叠改动：挪、删、加，对不上的列进 orphans；空改动原样返回', () => {
  const raw = spec([
    { kind: 'box', at: [0, 0], size: [1, 1], h: 1, mat: 'earth', asset: 'A' },
    { kind: 'box', at: [5, 5], size: [1, 1], h: 1, mat: 'earth', asset: 'B' },
  ]);
  assert.equal(E.applyEdits(raw, E.EMPTY_EDITS), raw);
  const r = E.applyEditsDetailed(raw, {
    version: 1,
    moved: { 'A@0,0': { dx: 2, dz: 0, rot: 0, scale: 1 }, '不存在@1,1': { dx: 1, dz: 0, rot: 0, scale: 1 } },
    removed: ['B@5,5'],
    added: [{ key: 'add:x', blocks: [{ name: '编辑_C', kind: 'box', at: [9, 9], size: [1, 1], h: 1, mat: 'earth', asset: 'C' }] }],
  });
  assert.equal(r.spec.blocks.length, 2);
  assert.deepEqual(r.spec.blocks[0].at, [2, 0]);
  assert.equal(r.spec.blocks[1].asset, 'C');
  assert.deepEqual(r.indexMap, [0, -1]);
  assert.deepEqual(r.addedIndices.get('add:x'), [1]);
  assert.deepEqual(r.orphans, ['不存在@1,1']);
  assert.notEqual(raw.blocks[0].at[0], 2, '手写白盒本身不能被改');
});

test('仓库里各图的改动档都叠得上（没有对不上原件的）', () => {
  for (const id of Object.keys(RAW_WHITEBOXES)) {
    const r = E.applyEditsDetailed(RAW_WHITEBOXES[id], MAP_EDITS[id]);
    assert.deepEqual(r.orphans, [], `${id} 有改动对不上原件：${r.orphans.join('、')}`);
    assert.equal(r.spec.blocks.length, WHITEBOXES[id].blocks.length);
  }
});
