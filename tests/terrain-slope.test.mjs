// 高度场地形的坡度上限（src/world/Collision.ts 的 TERRAIN_SLOPE_LIMIT，同 Unity CharacterController.slopeLimit = 45°）：
// 2026-12-12 用户：「我还能能够直接爬上垂直的墙壁，这也是不对的」——迁到网页时只剩「迈 0.45 m 台阶」，一帧十几厘米的步子能顺着崖壁走上去，
// 跳起来落在崖壁上还算站稳。锁住：陡壁走不上去、30° 的坡照常走、落在陡壁上不算落地且往坡下滑。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import * as THREE from 'three';

const threeUrl = new URL('../node_modules/three/build/three.module.js', import.meta.url).href;
const transform = source => Buffer.from(stripTypeScriptTypes(source.replaceAll("'three'", `'${threeUrl}'`), { mode: 'transform' })).toString('base64');
const trianglesUrl = `data:text/javascript;base64,${transform(await readFile(new URL('../src/world/UnityTriangles.ts', import.meta.url), 'utf8'))}`;
const heightUrl = `data:text/javascript;base64,${transform(await readFile(new URL('../src/world/UnityHeightSampling.ts', import.meta.url), 'utf8'))}`;
const collision = (await readFile(new URL('../src/world/Collision.ts', import.meta.url), 'utf8'))
  .replaceAll("'./UnityTriangles'", `'${trianglesUrl}'`).replaceAll("'./UnityHeightSampling'", `'${heightUrl}'`);
const { CollisionWorld, TERRAIN_SLOPE_LIMIT } = await import(`data:text/javascript;base64,${transform(collision)}`);

// 20 m 见方、半米一格：z < 10 是一道崖（x 8 → 10 m 抬 10 m，约 79°，上面是 10 m 高的台地），z ≥ 10 是一道 30° 的坡
const CELL = 0.5, N = 41;
const wall = x => (x < 8 ? 0 : x < 10 ? (x - 8) * 5 : 10);
const ramp = x => (x < 8 ? 0 : (x - 8) * Math.tan(Math.PI / 6));
function world() {
  const heights = new Float32Array(N * N);
  for (let iz = 0; iz < N; iz++) for (let ix = 0; ix < N; ix++) heights[iz * N + ix] = (iz * CELL < 10 ? wall : ramp)(ix * CELL);
  const w = new CollisionWorld();
  w.addHeightfield({ origin: new THREE.Vector3(0, 0, 0), scale: new THREE.Vector3(CELL, 1, CELL), resolution: N, heights });
  return w;
}

/** 按玩家的步子往 +x 走 steps 帧（7.8 m/s、60 帧，带一点向下的贴地位移） */
function walk(w, pos, steps) {
  let grounded = true, result = null;
  for (let i = 0; i < steps; i++) {
    result = w.moveBody(pos, 0.35, 1.8, new THREE.Vector3(0.13, -0.05, 0), grounded, 0.45);
    grounded = result.onGround;
  }
  return result;
}

test('坡度上限是 45°（同 Unity 的角色控制器）', () => {
  assert.equal(TERRAIN_SLOPE_LIMIT, 45);
});

test('迎着陡崖走：走不上去，停在崖脚', () => {
  const w = world();
  const pos = new THREE.Vector3(5, 0, 5);
  const r = walk(w, pos, 240);
  assert.ok(pos.y < 0.6, `爬到了 ${pos.y.toFixed(2)} m`);
  assert.ok(pos.x < 8.4, `走到了 x ${pos.x.toFixed(2)}`);
  assert.ok(r.hitWall, '撞墙');
});

test('30° 的坡照常走上去', () => {
  const w = world();
  const pos = new THREE.Vector3(5, 0, 15);
  walk(w, pos, 100);
  assert.ok(pos.x > 15, `只走到 x ${pos.x.toFixed(2)}`);
  assert.ok(Math.abs(pos.y - ramp(pos.x)) < 0.4, `高度 ${pos.y.toFixed(2)}，坡面 ${ramp(pos.x).toFixed(2)}`);
});

test('落在陡崖上：不算落地，往坡下滑，滑到崖脚才站住', () => {
  const w = world();
  const pos = new THREE.Vector3(9, 8, 5);
  let landedOnWall = false, r = null;
  for (let i = 0; i < 200; i++) {
    r = w.moveBody(pos, 0.35, 1.8, new THREE.Vector3(0, -0.3, 0), false, 0.45);
    if (r.onGround && pos.x > 8.3) landedOnWall = true;
    if (r.onGround && pos.x < 8.3) break;
  }
  assert.equal(landedOnWall, false, '在崖面上站住了');
  assert.ok(r.onGround && pos.x < 8.3 && pos.y < 1.5, `停在 (${pos.x.toFixed(2)}, ${pos.y.toFixed(2)})`);
});
