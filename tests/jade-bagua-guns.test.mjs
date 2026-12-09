// 狐、隼的初始武器换成原创的程序化枪模（2026-12-09）：蜂鸣冲锋枪 = 玉蝉（weapons/styled/JadeCicada.ts）、
// 赤铜左轮 = 八卦转轮铳（weapons/styled/BaguaRevolver.ts）。原来用的是《枪火重生》安装包里提取的枪模，不可再分发。
// 这两把是程序化建的，node 里就能建出来：验模型的结构、分镜的纯函数、余弹显示、开火转盘，以及游戏不再去读原作枪模。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test, { after } from 'node:test';
import * as THREE from 'three';
import { tsGraph } from './unity-parity-kit.mjs';

const graph = await tsGraph();
after(() => graph.dispose());
const load = relative => graph.load(relative);

const SW = await load('weapons/styled/StyledWeapons.ts');
const CD = await load('weapons/styled/JadeCicada.ts');
const BG = await load('weapons/styled/BaguaRevolver.ts');
const H = await load('weapons/WeaponHandling.ts');
const W = await load('weapons/WeaponDefs.ts');
const VS = await load('render/ViewmodelStyle.ts');

const DT = 1 / 60;
const src = p => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
/** 第一人称每帧的状态（只填动画读的那几项） */
const state = (o = {}) => ({ sinceShot: 99, reloading: false, reloadP: 0, shellMode: false, ammoFrac: 1, lowerT: 0, aimT: 0, firing: false, ...o });
/** 推 n 帧：每帧调 styledAnimate（时间从 t0 起按 1/60 秒走）；each(i) 可以改这一帧的状态 */
function run(gun, n, s, t0 = 10, each) {
  let t = t0;
  for (let i = 0; i < n; i++) { each?.(i, s); t += DT; SW.styledAnimate(gun, s, DT, t); }
  return t;
}
const meshes = root => { const out = []; root.traverse(o => { if (o.isMesh) out.push(o); }); return out; };

test('两把初始武器都有新画风枪模，程序化的当场就建好：不读文件、不用等', () => {
  for (const id of ['smg', 'revolver']) {
    assert.equal(SW.hasStyledModel(id), true, id);
    assert.equal(SW.styledPending(id), null, `${id} 不用等`);
    const gun = SW.styledGunModel(id, 0, 'none');
    assert.ok(gun, `${id} 建得出来`);
    assert.equal(gun.root.name, `gun:${id}`);
    // 枪口在握把前面（枪口朝 −Z）
    gun.root.updateMatrixWorld(true);
    const muzzle = gun.muzzle.getWorldPosition(new THREE.Vector3()).sub(gun.root.position);
    assert.ok(muzzle.z < -0.2, `${id} 枪口在前 ${muzzle.z}`);
    // 每个网格都换上了这个实例的颜料（模板的品红占位材质不能漏出来）
    for (const m of meshes(gun.root)) {
      assert.notEqual(m.material.name, '', `${id} ${m.name} 有材质名`);
      assert.ok(!(m.material.color && m.material.color.getHex() === 0xff00ff), `${id} ${m.name} 不是占位材质`);
    }
    assert.equal(gun.loadStay, true, `${id} 没有枪栓：换弹不去拉机柄`);
    assert.ok(gun.mag && gun.loadGrab && gun.leftHand, `${id} 换弹时左手有东西可托`);
    SW.disposeStyled(gun);
  }
});

test('两个实例共享几何体、各用各的材质（一把调暗不影响另一把）', () => {
  const a = SW.styledGunModel('smg', 0, 'none'), b = SW.styledGunModel('smg', 0, 'none');
  const ma = meshes(a.root), mb = meshes(b.root);
  assert.equal(ma[0].geometry, mb[0].geometry);
  assert.notEqual(ma[0].material, mb[0].material);
  SW.disposeStyled(a); SW.disposeStyled(b);
});

test('第一人称描边：两把都按新画风描边，玉蝉的细翅脉不描（细脉描上 3 像素的线会糊成一张黑网）', () => {
  assert.equal(VS.viewmodelStyled('smg'), true);
  assert.equal(VS.viewmodelStyled('revolver'), true);
  const gun = SW.styledGunModel('smg', 0, 'none');
  const veins = meshes(gun.root).filter(m => m.userData.mat === 'vein');
  assert.ok(veins.length >= 4, '四只翅膀都有翅脉');
  for (const v of veins) assert.equal(VS.wantsOutline(v), false);
  const body = meshes(gun.root).find(m => m.userData.mat === 'jade');
  assert.equal(VS.wantsOutline(body), true, '玉甲照常描');
  SW.disposeStyled(gun);
});

test('游戏不再去读《枪火重生》原作枪模：有新画风枪模的武器跳过原作那一路，原作库也不在读入时预读', () => {
  const vm = src('weapons/Viewmodel.ts');
  assert.match(vm, /hasStyledModel\(def\.id\) \? null : OriginalWeaponLibrary\.loaded\(def\.id\)/);
  assert.match(vm, /if \(hasStyledModel\(inst\.defId\)\) return;\s*\n\s*const pending = OriginalWeaponLibrary\.get/);
  assert.doesNotMatch(src('assets/OriginalWeaponLibrary.ts'), /^void OriginalWeaponLibrary\.preload\(\);/m);
  // 两把的原创枪模源码里不引用原作资产
  for (const f of ['weapons/styled/JadeCicada.ts', 'weapons/styled/BaguaRevolver.ts']) assert.doesNotMatch(src(f), /gunfire-original|Gunfire_?1[02]02/i, f);
});

// ───────────── 玉蝉 ─────────────

test('玉蝉换蜜囊：拧下 → 甩出 → 藏着取新的 → 送上来 → 塞进去卡死，各段首尾接得上，加弹那一下（持握表 loadAt）囊正好到位', () => {
  const R = CD.CICADA_RELOAD;
  assert.equal(H.WEAPON_HANDLING.smg.loadAt, R.seatAt, '加弹事件和塞进去卡死是同一下');
  const pose = { pos: new THREE.Vector3(), rot: new THREE.Vector3(), visible: true, fresh: false };
  CD.cicadaCapsulePose(-1, pose);
  assert.deepEqual([pose.pos.length(), pose.visible, pose.fresh], [0, true, false], '没在换弹：在插座上');
  CD.cicadaCapsulePose(0.36, pose);
  assert.ok(pose.pos.length() > 0.2 && pose.pos.y < 0, '甩出去了（往下）');
  CD.cicadaCapsulePose(0.47, pose);
  assert.equal(pose.visible, false, '画面外取新囊时藏着');
  assert.equal(pose.fresh, true, '换成新囊');
  CD.cicadaCapsulePose(R.seatAt, pose);
  assert.ok(pose.pos.length() < 1e-6, '加弹时到位');
  // 除了藏着的那一段，每帧挪动不超过 4 厘米（没有瞬移）
  const prev = new THREE.Vector3();
  CD.cicadaCapsulePose(0, pose); prev.copy(pose.pos);
  for (let p = 0.005; p <= 1; p += 0.005) {
    CD.cicadaCapsulePose(p, pose);
    if (p > 0.39 && p < 0.56) { prev.copy(pose.pos); continue; }
    assert.ok(pose.pos.distanceTo(prev) < 0.04, `p=${p.toFixed(3)} 跳了 ${pose.pos.distanceTo(prev)}`);
    prev.copy(pose.pos);
  }
});

test('玉蝉的余弹看蜜囊：满囊时蜜最长，打掉一半蜜短一半，打空了蜜没了', () => {
  const gun = SW.styledGunModel('smg', 0, 'none');
  const honey = gun.root.getObjectByName('honey');
  const L = CD.CICADA_LAYOUT.capsule.honeyLen;
  const s = state({ ammoFrac: 1 });
  run(gun, 60, s);
  assert.ok(Math.abs(honey.scale.z - L) < 1e-3, `满 ${honey.scale.z}`);
  s.ammoFrac = 0.5; run(gun, 60, s, 20);
  assert.ok(Math.abs(honey.scale.z - L / 2) < 2e-3, `一半 ${honey.scale.z}`);
  s.ammoFrac = 0; run(gun, 90, s, 30);
  assert.equal(honey.visible, false, '空了');
  SW.disposeStyled(gun);
});

test('玉蝉开火：两对翅膀抬起、往外张，前翅振出虚影；停火后收回原位', () => {
  const gun = SW.styledGunModel('smg', 0, 'none');
  const wing = gun.root.getObjectByName('wing_fore_r');
  const s = state();
  run(gun, 30, s);
  const rest = wing.quaternion.clone();
  const ghosts = []; gun.root.traverse(o => { if (o.name === 'fx:wingGhost') ghosts.push(o); });
  assert.equal(ghosts.length, 4, '两只前翅各两片虚影');
  assert.ok(ghosts.every(g => !g.visible), '平时不显示虚影');
  s.firing = true; s.sinceShot = 0;
  run(gun, 10, s, 11, (i, st) => { st.sinceShot = (i % 5) * DT; });
  assert.ok(wing.quaternion.angleTo(rest) > 0.2, `翅膀动了 ${wing.quaternion.angleTo(rest)}`);
  assert.ok(ghosts.every(g => g.visible), '振翅时显示虚影');
  s.firing = false; s.sinceShot = 1;
  run(gun, 90, s, 12, (i, st) => { st.sinceShot = 1 + i * DT; });
  assert.ok(wing.quaternion.angleTo(rest) < 0.02, '收回原位');
  // 左右两只对称：右翅往 +x 张，左翅往 −x 张
  const tip = (name) => { const n = gun.root.getObjectByName(name); n.updateMatrixWorld(true); return new THREE.Vector3(0, 0, 0.25).applyMatrix4(n.matrix); };
  const r0 = tip('wing_fore_r').x, l0 = tip('wing_fore_l').x;
  assert.ok(Math.abs(r0 + l0) < 1e-6, '静止时左右对称');
  SW.disposeStyled(gun);
});

// ───────────── 八卦转轮铳 ─────────────

test('八卦：八个卦各不相同，乾在顶上、坤在底下（先天八卦顺时针：乾 巽 坎 艮 坤 震 离 兑）', () => {
  const T = BG.BAGUA_TRIGRAMS;
  assert.equal(T.length, 8);
  assert.equal(new Set(T.map(t => t.join(''))).size, 8);
  assert.deepEqual(T[0], [1, 1, 1], '乾');
  assert.deepEqual(T[4], [0, 0, 0], '坤');
  // 先天八卦里相对的两卦互为错卦（每一爻都相反）
  for (let i = 0; i < 4; i++) assert.deepEqual(T[i + 4], T[i].map(x => 1 - x), `${i} 和 ${i + 4} 相对`);
  // 盘心比枪管高一个卦位半径：最底下那一卦对着枪管
  const L = BG.BAGUA_LAYOUT;
  assert.ok(Math.abs(L.disk.y - 0.036 - L.boreY) < 1e-9);
  assert.equal(W.getWeaponDef('revolver').mag, 8, '弹匣八发 = 八卦');
});

test('八卦转轮铳换盘：摆臂甩出 → 旧盘摘下甩掉 → 新盘挂上 → 一甩腕合上，合上那一下就是加弹（持握表 loadAt）', () => {
  const R = BG.BAGUA_RELOAD;
  assert.equal(H.WEAPON_HANDLING.revolver.loadAt, R.close[1]);
  const pose = { swing: 0, pos: new THREE.Vector3(), rot: new THREE.Vector3(), visible: true, fresh: false };
  BG.baguaReloadPose(-1, pose);
  assert.equal(pose.swing, 0);
  BG.baguaReloadPose(0.05, pose);
  assert.equal(pose.swing, 0, '起势时还没甩');
  BG.baguaReloadPose(0.22, pose);
  assert.ok(pose.swing > R.swing * 0.95, `甩出去了 ${pose.swing}`);
  BG.baguaReloadPose(0.47, pose);
  assert.equal(pose.visible, false);
  assert.equal(pose.fresh, true);
  BG.baguaReloadPose(0.7, pose);
  assert.ok(pose.swing > R.swing * 0.95, '挂新盘时摆臂还开着');
  BG.baguaReloadPose(R.close[1], pose);
  assert.ok(Math.abs(pose.swing) < 1e-6 && pose.pos.length() < 1e-6, '加弹时合上、盘在位');
});

test('八卦转轮铳开火：每发盘转一卦（逆时针 π/4），亮着的卦数 = 余弹，正对枪管的那一卦是亮的', () => {
  const gun = SW.styledGunModel('revolver', 0, 'none');
  const disk = gun.root.getObjectByName('disk');
  const gua = i => meshes(gun.root).find(m => m.userData.mat === `gua${i}`).material;
  const s = state({ ammoFrac: 1 });
  let t = run(gun, 30, s);
  assert.ok(Math.abs(disk.rotation.z) < 1e-6, '满盘：坤在底下');
  const lit = () => [0, 1, 2, 3, 4, 5, 6, 7].filter(i => gua(i).emissiveIntensity > 0.5);
  assert.equal(lit().length, 8);
  for (let k = 1; k <= 3; k++) {
    s.sinceShot = 0; s.ammoFrac = (8 - k) / 8;
    t = run(gun, 1, s, t);
    t = run(gun, 30, s, t, (i, st) => { st.sinceShot = (i + 1) * DT; });
    assert.ok(Math.abs(disk.rotation.z - (k * Math.PI) / 4) < 1e-6, `${k} 发后转了 ${disk.rotation.z}`);
    assert.equal(lit().length, 8 - k, `${k} 发后亮 ${8 - k} 卦`);
  }
  // 正对枪管（最底下）的那一卦：盘转了 3 卦，底下是第 (4 + 3) % 8 = 7 卦（兑）
  assert.ok(lit().includes(7), '下一发那一卦亮着');
  assert.ok(!lit().includes(4) && !lit().includes(5) && !lit().includes(6), '打过的三卦熄了');
  SW.disposeStyled(gun);
});

test('八卦转轮铳：击锤平时扳着，开火砸下再扳起', () => {
  const gun = SW.styledGunModel('revolver', 0, 'none');
  const hammer = gun.root.getObjectByName('hammer');
  const s = state();
  let t = run(gun, 30, s);
  assert.ok(Math.abs(hammer.rotation.x - BG.BAGUA_FIRE.cocked) < 1e-6, '扳着');
  s.sinceShot = 0; s.ammoFrac = 7 / 8;
  t = run(gun, 2, s, t, (i, st) => { st.sinceShot = i * DT; });
  assert.ok(hammer.rotation.x < BG.BAGUA_FIRE.cocked * 0.5, `砸下 ${hammer.rotation.x}`);
  run(gun, 30, s, t, (i, st) => { st.sinceShot = (i + 2) * DT; });
  assert.ok(Math.abs(hammer.rotation.x - BG.BAGUA_FIRE.cocked) < 1e-6, '扳回去');
  SW.disposeStyled(gun);
});

test('块面工具：几何体的绕向都朝外（描边外壳按绕向往外推，绕反了描边就缩进去了）', async () => {
  const F = await load('weapons/styled/facets.ts');
  const vol = g => { const p = g.attributes.position; let v = 0; for (let i = 0; i < p.count; i += 3) { const a = new THREE.Vector3().fromBufferAttribute(p, i), b = new THREE.Vector3().fromBufferAttribute(p, i + 1), c = new THREE.Vector3().fromBufferAttribute(p, i + 2); v += a.dot(b.cross(c)); } return v / 6; };
  for (const [name, g] of [
    ['cbox', F.cbox(0.1, 0.05, 0.2)], ['nloft', F.nloft(8, [{ z: 0, r: 0.02 }, { z: 0.1, r: 0.03 }])],
    ['ring', F.ring(8, [[0.02, 0], [0.03, 0], [0.03, 0.01], [0.02, 0.01]])], ['sweep', F.sweep([[0, 0, 0], [0, 0.05, 0.02], [0, 0.1, 0]], () => 0.005, 5, 12)],
    ['mirror', F.mirrorX(F.place(F.cbox(0.02, 0.02, 0.02), [0.05, 0, 0]))],
  ]) assert.ok(vol(g) > 0, `${name} 有向体积 ${vol(g)}`);
});
