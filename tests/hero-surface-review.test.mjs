// 先用已知相交与分离的网格验证检测器。选人页的发布资产走 npm run test:ui。
import test from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, BufferAttribute, BufferGeometry, Group, Mesh } from 'three';
import { makeSurfaceCheck } from '../scripts/web/hero-surface-review.mjs';

test('hero preview checks deformed fingers, clothing, carried and temporary props in world space', () => {
  // 两块固定表面，一根能横移的手指。分别覆盖非索引和索引几何体。
  const skin = new Mesh(new BufferGeometry());
  const points = new BufferAttribute(Float32Array.from([
    -1, -1, 0,  1, -1, 0,  0, 1, 0,
     3, -1, 0,  5, -1, 0,  4, 1, 0,
     0, -.2, -.1,  0, -.2, .1,  0, .2, .1,
  ]), 3);
  skin.geometry.setAttribute('position', points);
  skin.geometry.setAttribute('skinIndex', new BufferAttribute(Uint16Array.from([0, 0, 0, 1, 1, 1, 2, 2, 2]), 1));
  skin.skeleton = { bones: ['Head', 'RightUpLeg', 'mixamorig:LeftHandIndex3'].map(name => ({ name })) };
  const stage = new Group(), handle = new Group();
  const prop = new Mesh(new BoxGeometry(.2, .2, .2));
  const temporary = new Mesh(new BoxGeometry(.2, .2, .2));
  temporary.name = 'firecracker';
  temporary.material.transparent = true;
  temporary.visible = false;
  handle.add(prop);
  handle.position.x = 8;
  stage.add(handle, skin, temporary);
  stage.position.set(2, .1, -3);
  stage.rotation.y = .5;
  stage.updateMatrixWorld(true);
  const check = makeSurfaceCheck(skin, prop, stage);
  const first = check();
  assert.ok(first.hits > 0);
  assert.equal(first.bodyHits + first.propHead + first.propBody + first.extra.length, 0);

  for (let i = 6; i < 9; i++) points.setX(i, 4);
  handle.position.x = 0;
  stage.updateMatrixWorld(true);
  const second = check();
  assert.equal(second.hits, 0);
  assert.ok(second.bodyHits && second.propHead);
  assert.equal(second.propBody, 0);

  handle.position.x = 4;
  for (let i = 6; i < 9; i++) points.setX(i, 0);
  points.setZ(6, .005);
  temporary.visible = true;
  stage.updateMatrixWorld(true);
  const third = check();
  assert.ok(third.propBody && !third.propHead);
  assert.equal(third.hits, 0);
  assert.ok(Math.abs(third.gap - .005) < 1e-6);
  assert.deepEqual(third.extra.map(([, part]) => part), ['手', '头']);

  // 保留同一棵包围盒树，下一帧的变换和显隐必须立即生效。
  handle.visible = false;
  temporary.position.z = 2;
  stage.updateMatrixWorld(true);
  const last = check();
  assert.equal(last.hits + last.bodyHits + last.propHead + last.propBody + last.extra.length, 0);
});
