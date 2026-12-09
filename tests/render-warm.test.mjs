// 首领现身 / 走到新地方第一眼卡顿的两道预热（2026-12-09 发布检查，1-4 实测）：
//  - src/enemies/SpawnWarm.ts：刷怪时着色器后台编、贴图排队分帧传；首领每次做，普通敌人每种只做第一只
//  - src/render/warmDraw.ts：进关黑幕里视锥剔除全关、照游戏的渲染路径画一帧，画完原样还原
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { importTs } from './hanba-load.mjs';

const { SpawnWarm } = await importTs('../src/enemies/SpawnWarm.ts');
const { warmDraw } = await importTs('../src/render/warmDraw.ts');

function fakeRenderer() {
  const r = { compiled: [], uploaded: [] };
  r.compileAsync = (obj) => { r.compiled.push(obj); return Promise.resolve(obj); };
  r.initTexture = (t) => { r.uploaded.push(t); };
  return r;
}

function enemy(id, isBoss, textures) {
  const root = new THREE.Group();
  for (const t of textures) root.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map: t })));
  return { root, isBoss, def: { id } };
}

test('SpawnWarm：首领每次都预编，普通敌人每种只做第一只；贴图去重排队、按帧传完', () => {
  const r = fakeRenderer(), scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera();
  const w = new SpawnWarm(() => r, () => cam, () => scene);
  const shared = new THREE.Texture(), own = new THREE.Texture();
  w.add(enemy('grunt', false, [shared]));
  w.add(enemy('grunt', false, [shared]));
  w.add(enemy('boss_x', true, [shared, own]));
  w.add(enemy('boss_x', true, [own]));
  assert.equal(r.compiled.length, 3, '普通敌人第二只不再预编，首领两只都编');
  assert.equal(w.pendingTextures, 2, '同一张贴图只排一次');
  w.update(1000);
  assert.deepEqual(r.uploaded, [shared, own]);
  assert.equal(w.pendingTextures, 0);
});

test('SpawnWarm：着色器材质 uniforms 里的贴图也排；没有渲染器时不报错', () => {
  const r = fakeRenderer(), scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera();
  const w = new SpawnWarm(() => r, () => cam, () => scene);
  const t = new THREE.Texture();
  const root = new THREE.Group();
  root.add(new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.ShaderMaterial({ uniforms: { uTex: { value: t }, uK: { value: 1 } } })));
  w.add({ root, isBoss: true, def: { id: 'b' } });
  assert.equal(w.pendingTextures, 1);
  const none = new SpawnWarm(() => null, () => null, () => null);
  assert.doesNotThrow(() => { none.add({ root, isBoss: true, def: { id: 'b' } }); none.update(); });
  w.clear();
  assert.equal(w.pendingTextures, 0, '换关：没传完的不传了');
});

test('warmDraw：画的那一下视锥剔除全关，画完原样还原（本来就不剔的不动）', () => {
  const scene = new THREE.Scene();
  const a = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  const b = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
  b.frustumCulled = false;
  scene.add(a, b);
  let during = null;
  const r = warmDraw({ scene, draw: () => { during = [a.frustumCulled, b.frustumCulled]; } });
  assert.deepEqual(during, [false, false]);
  assert.deepEqual([a.frustumCulled, b.frustumCulled], [true, false]);
  assert.ok(r.unculled >= 1);
  // draw 抛错也要还原
  assert.throws(() => warmDraw({ scene, draw: () => { throw new Error('x'); } }));
  assert.equal(a.frustumCulled, true);
});

test('接线：刷怪时预热、进关黑幕里预画（首领用自己的类造一只，画完收回）', () => {
  const em = readFileSync(new URL('../src/enemies/EnemyManager.ts', import.meta.url), 'utf8');
  assert.match(em, /this\.warm\.add\(e\)/);
  assert.match(em, /this\.warm\.update\(\)/);
  assert.match(em, /prewarmInstances\(ids: readonly string\[\], at: THREE\.Vector3\)/);
  const game = readFileSync(new URL('../src/core/Game.ts', import.meta.url), 'utf8');
  assert.match(game, /ctx\.events\.emit\('stage:loaded'[^\n]*\n[^\n]*\n\s*this\.warmStage\(\);/, 'stage:loaded 之后预画（后处理先切好渲染状态）');
  assert.match(game, /undo\?\.\(\);/, '预热的首领实例画完要收回');
});
