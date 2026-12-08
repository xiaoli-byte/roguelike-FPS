import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const root = new URL('../', import.meta.url);
const manifest = JSON.parse(await readFile(new URL('public/assets/gunfire-original/manifest.json', root), 'utf8'));
// Unity 删除前冻结的原作武器规格（.art.json 的武器绑定与 LOD0 三角形数、Weapon_*.cs 的 prefab、Motion 文档的 sha256）
const GUNFIRE = JSON.parse(await readFile(new URL('tests/fixtures/spec/gunfire.json', root), 'utf8'));
// 1008（贯虹灵炮）2026-11-30 随武器一起删了
const expected = { '1002': 'smg', '1202': 'revolver' };

function document(bytes) {
  const length = bytes.readUInt32LE(12);
  return JSON.parse(bytes.subarray(20, 20 + length).toString('utf8'));
}

function floats(bytes, gltf, index) {
  const accessor = gltf.accessors[index];
  assert.equal(accessor.componentType, 5126);
  const view = gltf.bufferViews[accessor.bufferView];
  const start = 28 + bytes.readUInt32LE(12) + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const width = { SCALAR: 1, VEC3: 3, VEC4: 4, MAT4: 16 }[accessor.type];
  return Array.from({ length: accessor.count * width }, (_, i) => bytes.readFloatLE(start + i * 4));
}

for (const [weapon, target] of Object.entries(expected)) test(`Unity ${weapon} ships native arms, skin and generic clips to Three.js`, async () => {
  const entry = manifest.assets[weapon];
  assert.ok(entry);
  assert.equal(entry.target, target);
  const bytes = await readFile(new URL(`public/${entry.url}`, root));
  assert.equal(entry.bytes, bytes.length);
  assert.equal(entry.sha256, createHash('sha256').update(bytes).digest('hex'));
  const gltf = document(bytes);
  const names = gltf.meshes.map(mesh => mesh.name);
  assert.ok(names.includes('hero_fpp_101_A_R'), 'right native arm');
  assert.ok(names.includes('hero_fpp_101_A_L'), 'left native arm');
  assert.equal(gltf.skins.length, gltf.meshes.length);
  assert.ok(gltf.skins.every(skin => skin.joints.length > 0 && gltf.accessors[skin.inverseBindMatrices].count === skin.joints.length));
  for (const mesh of gltf.meshes) for (const primitive of mesh.primitives) {
    const weights = floats(bytes, gltf, primitive.attributes.WEIGHTS_0);
    assert.ok(weights.every(weight => Number.isFinite(weight) && weight >= 0), `${mesh.name}: valid weights`);
    for (let i = 0; i < weights.length; i += 4) {
      const sum = weights[i] + weights[i + 1] + weights[i + 2] + weights[i + 3];
      assert.ok(Math.abs(sum - 1) < 1e-5, `${mesh.name}: normalized weights`);
    }
  }
  for (const role of ['Right', 'Left']) {
    for (const action of ['Pose', 'Fire']) {
      const clip = gltf.animations.find(animation => animation.name === `${role}_${action}`);
      assert.ok(clip, `${role}_${action}`);
      assert.ok(clip.channels.length > 100);
    }
  }
  const reload = gltf.animations.find(animation => animation.name === 'Right_Reload');
  assert.ok(reload?.channels.length > 100);
  assert.ok(Math.max(...reload.samplers.map(sampler => gltf.accessors[sampler.input].max?.[0] ?? 0)) > 1);
  assert.ok(!gltf.animations.some(animation => animation.name === 'Left_Reload'));
  const viewmodel = await readFile(new URL('src/weapons/Viewmodel.ts', root), 'utf8');
  assert.match(viewmodel, /new OriginalWeaponView\(synced/);
  assert.match(viewmodel, /new OriginalRecoil\(synced\.motion\)/);
  assert.match(viewmodel, /upgradeWhenSynced/);
  const library = await readFile(new URL('src/assets/OriginalWeaponLibrary.ts', root), 'utf8');
  assert.match(library, /loadedAssets\.set\(defId, loaded\)/);
});

// 第一人称手臂（2026-12-08）：GLB 里蒙皮的 joints 顺序、右臂网格都不可靠，OriginalWeaponView 改成按左臂网格自己的骨骼顺序（ARM_BONES）
// 把它绑到持枪绑定（<枪>_Right）的两侧手臂骨上。这里逐根核对那个顺序：绑定姿势里父子骨骼的相对位置 = 骨骼的本地位置
for (const weapon of Object.keys(expected)) test(`Unity ${weapon} first-person arms are rebuilt on the gun rig from the left-arm mesh in its own bone order`, async () => {
  const source = await readFile(new URL('src/weapons/OriginalWeaponView.ts', root), 'utf8');
  const order = [...source.match(/export const ARM_BONES = \[([^\]]+)\]/)[1].matchAll(/'([^']+)'/g)].map(match => match[1]);
  assert.equal(order.length, 17);
  const bytes = await readFile(new URL(`public/${manifest.assets[weapon].url}`, root));
  const gltf = document(bytes);
  const parent = new Map();
  gltf.nodes.forEach((node, index) => (node.children ?? []).forEach(child => parent.set(child, index)));
  const under = (index, top) => { for (let at = index; at !== undefined; at = parent.get(at)) if (at === top) return true; return false; };
  const armNode = gltf.nodes.find(node => node.mesh !== undefined && gltf.meshes[node.mesh].name === 'hero_fpp_101_A_L');
  const skin = gltf.skins[armNode.skin];
  assert.equal(skin.joints.length, order.length);
  // 逆绑定矩阵（列主序）求逆：都是刚体变换，逆 = [Rᵀ | −Rᵀt]；骨骼 i 在网格空间的位置 = −Rᵀt
  const inverse = floats(bytes, gltf, skin.inverseBindMatrices);
  const local = (i, point) => {
    const m = inverse.slice(i * 16, i * 16 + 16);
    return [0, 1, 2].map(row => m[row] * point[0] + m[4 + row] * point[1] + m[8 + row] * point[2] + m[12 + row]);
  };
  const position = (i) => {
    const m = inverse.slice(i * 16, i * 16 + 16);
    return [0, 1, 2].map(col => -(m[col * 4] * m[12] + m[col * 4 + 1] * m[13] + m[col * 4 + 2] * m[14]));
  };
  // 骨骼名 → 节点（两套绑定的骨架同名同尺寸，取持枪那一套）
  const rig = gltf.nodes.findIndex(node => node.name === `${weapon}_Right`);
  const byName = new Map();
  gltf.nodes.forEach((node, index) => { if (under(index, rig) && !byName.has(node.name)) byName.set(node.name, index); });
  let checked = 0;
  order.forEach((name, i) => {
    for (const side of ['L', 'R']) assert.ok(byName.has(side === 'L' ? name : name.replace('Bip001 L', 'Bip001 R')), `${weapon}_Right has ${side} ${name}`);
    const node = byName.get(name);
    const up = order.indexOf(gltf.nodes[parent.get(node)].name);
    if (up < 0) return;
    // 子骨骼的绑定位置换到父骨骼的局部空间，应当等于子骨骼的本地位置
    const offset = local(up, position(i));
    const expectedOffset = gltf.nodes[node].translation;
    for (let axis = 0; axis < 3; axis++) assert.ok(Math.abs(offset[axis] - expectedOffset[axis]) < 2e-3, `${name}: bind offset ${offset} vs local ${expectedOffset}`);
    checked++;
  });
  assert.equal(checked, 14);
  assert.ok(byName.has('Bip001 L Forearm') && byName.has('Bip001 R Forearm'));
  // 视图只用持枪那一套绑定、不镜像
  assert.match(source, /scale\.setScalar\(ORIGINAL_SCALE\)/);
  assert.match(source, /left\?\.removeFromParent\(\)/);
  assert.doesNotMatch(source, /Left_|'Left'/);
});

test('the Unity motion documents still shipped are mirrored (sha256 of the parsed JSON matches the frozen spec)', async () => {
  const { createHash } = await import('node:crypto');
  // Unity 冻结的是 16 份；绑在被删武器上的 1001 / 1008 / 1106 / 1301 四份 2026-11-30 删了
  const removed = ['1001', '1008', '1106', '1301'];
  const weapons = ['1002', '1003', '1004', '1005', '1006', '1009', '1010', '1013', '1014', '1101', '1102', '1202'];
  assert.deepEqual(Object.keys(GUNFIRE.motion).sort(), [...weapons, ...removed].sort());
  for (const weapon of weapons) {
    const web = await readFile(new URL(`public/assets/gunfire-original/motion/${weapon}.json`, root), 'utf8');
    assert.equal(createHash('sha256').update(JSON.stringify(JSON.parse(web))).digest('hex'), GUNFIRE.motion[weapon], weapon);
  }
});
