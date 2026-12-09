// 地形网格按可玩范围疏密（src/world/UnityTerrainMesh.ts 的 terrainAxisSamples）：
// 范围内外扩 24 m 照高度场原样，再往外 60 m 内 1 m 一点、更远 2 m 一点，贴高度场边 3 m 照原样（外圈地形环压在底下遮缝），首尾必留。
// 2026-12-09 发布检查：1-4 地形顶点 105 万 → 46 万、1-1 → 72 万，同页交替实测每帧省 5–14 ms，截图对照一致。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

const text = readFileSync(new URL('../src/world/UnityTerrainMesh.ts', import.meta.url), 'utf8');
const src = stripTypeScriptTypes(text, { mode: 'transform' })
  .replace(/^import .*$/gm, '')
  .replace(/export function createUnityTerrainMesh[\s\S]*$/, '');
const { terrainAxisSamples } = await import(`data:text/javascript;base64,${Buffer.from(src).toString('base64')}`);

// 1-4 的 x 轴：1025 个点、0.5 m 一格、从 -120 起；可玩范围 63–244
const xs = terrainAxisSamples(1025, -120, 0.5, 63, 244);
const world = (i) => -120 + i * 0.5;

test('首尾必留、序号递增', () => {
  assert.equal(xs[0], 0);
  assert.equal(xs[xs.length - 1], 1024);
  for (let k = 1; k < xs.length; k++) assert.ok(xs[k] > xs[k - 1]);
});

test('可玩范围外扩 24 m 以内每个采样点都留（草、石子、摆件按真实高度摆，不能削）', () => {
  const kept = new Set(xs);
  for (let i = 0; i < 1025; i++) if (world(i) >= 63 - 24 && world(i) <= 244 + 24) assert.ok(kept.has(i), `x = ${world(i)}`);
});

test('外围放稀：中带 1 m、远处 2 m；贴边 3 m 照原样；相邻两点最多隔 2 m', () => {
  for (let k = 1; k < xs.length; k++) {
    const gap = world(xs[k]) - world(xs[k - 1]);
    assert.ok(gap <= 2 + 1e-9, `间隔 ${gap} m`);
  }
  const near = xs.filter(i => world(i) > 244 + 24 + 5 && world(i) < 244 + 24 + 55);
  assert.ok(near.length > 0 && near.every((i, k) => k === 0 || world(i) - world(near[k - 1]) === 1), '中带 1 m 一点');
  const far = xs.filter(i => world(i) < 63 - 24 - 60 - 5 && world(i) > -120 + 5);
  assert.ok(far.length > 0 && far.every((i, k) => k === 0 || world(i) - world(far[k - 1]) === 2), '远处 2 m 一点');
  for (let i = 0; i <= 6; i++) assert.ok(xs.includes(i) && xs.includes(1024 - i), '贴边 3 m 照原样');
  assert.ok(xs.length < 700, `留了 ${xs.length} 个（原 1025）`);
});

test('范围盖满整个高度场时一个不少（别的关不受影响）', () => {
  assert.equal(terrainAxisSamples(257, 0, 1, -100, 400).length, 257);
});
