import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import * as THREE from 'three';
import { createHash } from 'node:crypto';

async function tsModule(path, imports = {}) {
  let source = await readFile(new URL(path, import.meta.url), 'utf8');
  for (const [key, value] of Object.entries(imports)) source = source.replaceAll(`'${key}'`, `'${value}'`);
  source = source.replaceAll("'three'", `'${new URL('../node_modules/three/build/three.module.js', import.meta.url).href}'`);
  return `data:text/javascript;base64,${Buffer.from(stripTypeScriptTypes(source)).toString('base64')}`;
}
const { WEAPON_HANDLING, sampleLoadingHand, makeHandling } = await import(await tsModule('../src/weapons/WeaponHandling.ts'));
// 2026-11-30 用户只留 11 把武器，逐发装填的两把（碎岩霰弹 = 泵动喂弹、赤蛟霰铳 = 折开喂弹）都删了。逐发装填的手型代码还在
// （留给后面的新枪），这里用它们原来的握点合成两份持握档接着测
const SHELL_PROFILES = {
  pump: makeHandling({ right: [0, 0.006, 0.02], rightPitch: -0.12, leftRoll: 0, load: [-0.018, -0.03, -0.08], finish: [0, -0.002, -0.3] }, 'shell', 'shell', { pumpStroke: 0.075, weight: 1.15 }),
  breech: makeHandling({ right: [0, 0.006, 0.02], rightPitch: -0.1, leftRoll: -0.12, load: [0, 0.045, -0.04], finish: [0, -0.02, -0.16] }, 'breech', 'shell'),
};
const { WEAPON_DEFS } = await import(await tsModule('../src/weapons/WeaponDefs.ts'));
const mathUrl = await tsModule('../src/core/math.ts');
const { buildHumanoid, reachWeaponGrip } = await import(await tsModule('../src/enemies/Models.ts', { '../core/math': mathUrl }));
const { addReloadBreech } = await import(await tsModule('../src/weapons/ReloadBreech.ts'));
const { fitScenePropScale } = await import(await tsModule('../src/world/ScenePropFit.ts'));

test('generated prop scaling stays inside collision boxes under rotation and oversized layout scaling', () => {
  const bounds = { min: [-0.6, 0, -0.4], max: [0.5, 2.2, 0.5] };
  assert.equal(fitScenePropScale(bounds, 0, 2), 2, 'noncolliding decoration should retain requested size');
  for (const yaw of [0, Math.PI / 4, Math.PI / 2, Math.PI * 1.3]) for (const size of [0.7, 1, 1.8]) {
    const scale = fitScenePropScale(bounds, yaw, size, [0.9, 1.1]);
    for (const x of [bounds.min[0], bounds.max[0]]) for (const z of [bounds.min[2], bounds.max[2]]) {
      const px = (x * Math.cos(yaw) + z * Math.sin(yaw)) * scale;
      const pz = (-x * Math.sin(yaw) + z * Math.cos(yaw)) * scale;
      const half = 0.9 * Math.min(1.25, size) / 2;
      assert.ok(Math.max(Math.abs(px), Math.abs(pz)) <= half + 1e-8);
    }
    assert.ok(bounds.max[1] * scale <= 1.1 * size + 1e-8);
  }
});

test('double-barrel animation partitions existing art without losing triangles or modifying shared geometry', () => {
  const root = new THREE.Group();
  const body = new THREE.LOD(); body.name = 'SK_Weapon_MagmaShot_j_r'; root.add(body);
  const source = new THREE.BoxGeometry(0.06, 0.06, 0.30); source.translate(0, 0.04, -0.13);
  const originalIndexCount = source.index.count;
  body.addLevel(new THREE.Mesh(source), 0);
  body.addLevel(new THREE.Mesh(source), 6);
  const owned = [], hinge = addReloadBreech(root, owned);
  assert.equal(source.index.count, originalIndexCount);
  assert.equal(owned.length, 4);
  const barrels = hinge.children.find(o => o.isLOD);
  assert.deepEqual(barrels.levels.map(l => l.distance), [0, 6]);
  for (let i = 0; i < 2; i++) {
    const front = barrels.levels[i].object.geometry, fixed = body.levels[i].object.geometry;
    assert.equal(front.attributes.position.count + fixed.attributes.position.count, originalIndexCount);
    assert.ok(front.attributes.uv && fixed.attributes.uv);
    assert.ok(front.attributes.position.array.every(Number.isFinite));
  }
  hinge.rotation.x = -0.48;
  root.updateMatrixWorld(true);
  const before = new THREE.Vector3(0, 0.04, -0.30), after = hinge.localToWorld(new THREE.Vector3(0, 0.036, -0.265));
  assert.ok(after.y < before.y, 'barrels should open downward');
  owned.forEach(g => g.dispose()); source.dispose();
});

test('all weapons have handling profiles and finite, continuous loading paths', () => {
  // 持握表与武器表一一对应：新枪漏登记持握、删了枪没删持握都红。2026-11-30 起是用户留下的 11 把；
  // 2026-12-01 又删掉爆竹钉铳、逐日机铳两把网页原创枪，现为 9 把
  assert.deepEqual(Object.keys(WEAPON_HANDLING).sort(), WEAPON_DEFS.map(d => d.id).sort());
  assert.deepEqual(WEAPON_DEFS.map(d => d.id), ['revolver', 'smg', 'beam', 'swarm', 'flamer', 'trinity', 'demon_blade', 'arcchain', 'glaive']);
  for (const def of WEAPON_DEFS) {
    const profile = WEAPON_HANDLING[def.id];
    assert.ok(profile, def.id);
    const support = profile.support ?? [0, 0, -0.25];
    const out = { x: 0, y: 0, z: 0, roll: 0, pitch: 0 };
    let previous;
    for (let i = 0; i <= 100; i++) {
      sampleLoadingHand(profile, i / 100, support, profile.load, out);
      assert.ok(Object.values(out).every(Number.isFinite), def.id);
      if (previous) assert.ok(Math.hypot(out.x - previous.x, out.y - previous.y, out.z - previous.z) < 0.06, `${def.id}: hand teleported`);
      previous = { ...out };
    }
    if (!['shell', 'breech'].includes(profile.action)) {
      assert.deepEqual([out.x, out.y, out.z], support, `${def.id}: did not return to grip`);
    } else assert.ok(Math.hypot(out.x - profile.load[0], out.y - profile.load[1], out.z - profile.load[2]) < 1e-8, `${def.id}: shell not at loading port on insertion frame`);
  }
});

test('detached magazines, cells and drums carry the hand with the actual moving part', () => {
  for (const id of ['smg', 'beam', 'swarm', 'flamer', 'arcchain', 'glaive']) {
    const contact = [-0.08, -0.15, -0.06];
    const out = {};
    sampleLoadingHand(WEAPON_HANDLING[id], 0.5, [0, 0, -0.25], contact, out);
    assert.deepEqual([out.x, out.y, out.z], contact, id);
  }
});

test('each kept weapon loads its own way (no two-handed gun shares a generic magazine swap by accident)', () => {
  const action = id => WEAPON_HANDLING[id].action;
  assert.deepEqual(['flamer', 'arcchain', 'glaive'].map(action), ['cellBottom', 'cellTop', 'boltClip']);
  // 逐发装填的两种（泵动喂弹 / 折开喂弹）现在没有武器在用，手型仍然是两套
  assert.deepEqual([SHELL_PROFILES.pump.action, SHELL_PROFILES.breech.action], ['shell', 'breech']);
  assert.notDeepEqual(SHELL_PROFILES.pump.load, SHELL_PROFILES.breech.load);
  for (const id of Object.keys(WEAPON_HANDLING)) assert.ok(!['shell', 'breech'].includes(action(id)), `${id}：留下的武器里没有逐发装填的`);
});

function rig(shoulderX, shoulderY, upperArm, foreArm) {
  const root = new THREE.Group();
  root.position.set(5, 1, -9);
  root.rotation.y = 1.1;
  root.scale.setScalar(1.25);
  return buildHumanoid(root, { hipY: 0.9, hipX: 0.15, thigh: 0.45, legW: 0.14, legColor: 0xffffff,
    torsoW: 0.5, torsoH: 0.6, torsoD: 0.3, torsoColor: 0xffffff,
    shoulderX, shoulderY, upperArm, foreArm, armW: 0.12, armColor: 0xffffff, neckY: 0.65 });
}

function gripDistance(r, side, weapon, point) {
  reachWeaponGrip(r, side, weapon, ...point);
  const actual = new THREE.Vector3();
  (side > 0 ? r.handL : r.handR).getWorldPosition(actual);
  const expected = new THREE.Vector3(...point).applyMatrix4(weapon.matrixWorld);
  return actual.distanceTo(expected) / 1.25;
}

test('musket hands remain on trigger and fore-end during aiming and recoil', () => {
  const r = rig(0.27, 0.52, 0.30, 0.28);
  const gun = new THREE.Group(); r.torso.add(gun);
  for (const pitch of [-0.8, -0.4, 0, 0.4, 0.8]) {
    gun.position.set(-0.12, 0.46, 0.18);
    gun.rotation.set(-pitch - 0.08, 0, 0);
    assert.ok(gripDistance(r, -1, gun, [0, -0.085, 0.025]) < 0.025, `right: ${pitch}`);
    assert.ok(gripDistance(r, 1, gun, [0, -0.055, 0.22]) < 0.035, `left: ${pitch}`);
  }
});

test('staff raising and shield bashing keep wrists within reach', () => {
  const r = rig(0.29, 0.52, 0.28, 0.27);
  const staff = new THREE.Group(); r.torso.add(staff);
  for (const [lift, tilt] of [[0, 0.08], [0.3, 0.3], [0.45, 0]]) {
    staff.position.set(-0.36, 0.05 + lift, 0.14);
    staff.rotation.x = tilt;
    assert.ok(gripDistance(r, -1, staff, [0, 0.42, 0]) < 0.025);
  }
  const brute = rig(0.58, 0.64, 0.38, 0.36);
  const shield = new THREE.Group(); brute.torso.add(shield);
  for (const [x, z] of [[0.3, 0.44], [0.05, 0.62], [0.1, 0.66]]) {
    shield.position.set(x, 0.3, z);
    assert.ok(gripDistance(brute, 1, shield, [0.04, 0.08, -0.13]) < 0.025);
  }
});

// 现行发布契约（art/README.md，2026-10-25 起）：每个资产只有一级 LOD（<资产ID>_LOD0），不减面，面数只记录、不是闸门。
// 原来查「两级 LOD」和各级面数预算（2500 / 900）；现在查只发布了 LOD0，面数只要求非空。
// prop 档后来多了一件程序化的 SM_Prop_InfernoChainLink（Blender 配方，不是 Hunyuan）：贴图 / 体积 / 落地照查，来源按清单登记的工具分开断言。
// 2026-12-08 起又多了三件程序化件（bl_proc_vault.py：坎儿井竖井口、挑战房的鎏金瓮和长明灯；先用 Hunyuan3D-Omni 出过，投影叠影弃用）。
// 以后再有 Omni 出形的件（清单 generator.mode = "omni"）登记进 omni。
test('scene prop exports have textured geometry, a single LOD and bounded download cost', async () => {
  const manifest = JSON.parse(await readFile(new URL('../public/assets/manifest.json', import.meta.url), 'utf8'));
  const entries = Object.entries(manifest.assets).filter(([, a]) => a.bind.source === 'scene' && a.class === 'prop');
  const hunyuan = ['SM_Prop_DesertReliquary', 'SM_Prop_DesertUrns', 'SM_Prop_FrostShrine', 'SM_Prop_FrostPrayerCairn', 'SM_Prop_InfernoCrucible', 'SM_Prop_InfernoChainObelisk'];
  assert.deepEqual(entries.filter(([, a]) => !a.generator).map(([id]) => id).sort(), [...hunyuan].sort(), 'the six Hunyuan props');
  const omni = [];
  const procedural = ['SM_Prop_InfernoChainLink', 'SM_Prop_DesertKarezShaft', 'SM_Prop_DesertGildedUrn', 'SM_Prop_DesertTombLamp'];
  assert.deepEqual(entries.filter(([, a]) => a.generator).map(([id, a]) => [id, a.generator.mode]).sort(),
    [...procedural.map(id => [id, 'procedural']), ...omni.map(id => [id, 'omni'])].sort());
  for (const [id, entry] of entries) {
    assert.deepEqual(entry.lodDistance, [0], id);
    const file = await readFile(new URL(`../public/${entry.url}`, import.meta.url));
    assert.ok(file.byteLength < 600 * 1024, id);
    assert.equal(createHash('sha256').update(file).digest('hex'), entry.sha256, id);
    assert.equal(file.readUInt32LE(0), 0x46546c67, id);
    assert.equal(file.readUInt32LE(4), 2, id);
    assert.equal(file.readUInt32LE(8), file.byteLength, id);
    const gltf = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString());
    assert.equal(gltf.meshes.length, 1, id);
    assert.deepEqual(gltf.nodes.filter(n => /_LOD\d+$/.test(n.name ?? '')).map(n => n.name), [`${id}_LOD0`], `${id}: only LOD0 is published`);
    const provenance = JSON.parse(await readFile(new URL(`../art/source/props/${id}/asset.json`, import.meta.url), 'utf8'));
    const generated = provenance.stages.highpoly.versions.find(v => v.version === entry.version.highpoly);
    assert.match(generated.tool, hunyuan.includes(id) ? /Hunyuan3D 2.1/ : omni.includes(id) ? /Hunyuan3D-Omni/ : /Blender/, id);
    assert.ok(gltf.materials[0].pbrMetallicRoughness.baseColorTexture, `${id}: missing base color`);
    assert.ok(gltf.materials[0].normalTexture, `${id}: missing baked normal`);
    assert.ok(gltf.materials[0].occlusionTexture, `${id}: missing baked occlusion`);
    for (const i of [0]) {
      const node = gltf.nodes.find(n => n.name === `${id}_LOD${i}`);
      assert.ok(node, id);
      const mesh = gltf.meshes[node.mesh], primitive = mesh.primitives[0];
      const positions = gltf.accessors[primitive.attributes.POSITION];
      assert.ok([...positions.min, ...positions.max].every(Number.isFinite), id);
      assert.ok(primitive.attributes.TEXCOORD_0 !== undefined, `${id}: missing UVs`);
      assert.ok(gltf.accessors[primitive.indices].count / 3 > 0, `${id}: empty mesh`);
      assert.ok(positions.min[1] > -0.02, `${id}: prop sinks below floor`);
    }
  }
});

test('consecutive shells continue from the loading port instead of snapping back to the fore-grip', () => {
  for (const id of ['pump', 'breech']) {
    const profile = SHELL_PROFILES[id], support = [0, 0, -0.25], out = { x: 0, y: 0, z: 0, roll: 0, pitch: 0 };
    sampleLoadingHand(profile, 1, support, profile.load, out, true);
    const end = { ...out };
    sampleLoadingHand(profile, 0, support, profile.load, out, false);
    assert.ok(Math.hypot(out.x - end.x, out.y - end.y, out.z - end.z) < 1e-9, `${id}: next shell starts where the last one ended`);
    assert.ok(Math.abs(out.roll - end.roll) < 1e-9 && Math.abs(out.pitch - end.pitch) < 1e-9, `${id}: wrist keeps loading orientation`);
    let previous = { ...out };
    for (let i = 1; i <= 100; i++) {
      sampleLoadingHand(profile, i / 100, support, profile.load, out, false);
      assert.ok(Math.hypot(out.x - previous.x, out.y - previous.y, out.z - previous.z) < 0.06, `${id}: later shell teleported`);
      previous = { ...out };
    }
  }
});
