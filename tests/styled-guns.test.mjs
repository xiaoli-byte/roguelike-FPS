// 新画风枪模（weapons/styled）上的表现：特斯拉连弧铳枪身的电弧、换弹分镜里手和电容的因果，月轮法器「凝月」的节拍，
// 回雪环刃的弹体换成月轮模型（2026-12-02）。枪模本身是 GLB，这里不读：只验不依赖模型文件的那部分——
// 电弧的几何、放电的状态机、分镜的纯函数、分镜时间点和持握表 / 武器定义对不对得上。
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import * as THREE from 'three';
import { tsGraph } from './unity-parity-kit.mjs';

const graph = await tsGraph();
after(() => graph.dispose());
const load = relative => graph.load(relative);
const near = (a, b, msg, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${msg ?? ''} ${a} ≠ ${b}`);

const AB = await load('weapons/styled/ArcBolts.ts');
const TA = await load('weapons/styled/TeslaArc.ts');
const SW = await load('weapons/styled/StyledWeapons.ts');
const H = await load('weapons/WeaponHandling.ts');
const W = await load('weapons/WeaponDefs.ts');
const PV = await load('combat/ProjectileVisuals.ts');

const DT = 1 / 60;
const coreOf = root => { let m = null; root.traverse(o => { if (o.name === 'fx:arcCore') m = o; }); return m; };
const allFinite = mesh => {
  const p = mesh.geometry.attributes.position.array, n = (mesh.geometry.drawRange.count / 12) * 24;
  for (let i = 0; i < n; i++) if (!Number.isFinite(p[i])) return false;
  return true;
};

test('折线电弧：按段出几何，同一个随机种折出同一条，超出上限不越界，材质和几何体登记给枪模一起释放', () => {
  const owned = [], cleanup = [];
  const b = new AB.ArcBolts(8, owned, cleanup);
  assert.equal(owned.length, 2, '亮芯 + 暗边两份材质');
  assert.equal(cleanup.length, 2);
  const core = coreOf(b.root);
  assert.ok(core && core.material.transparent && !core.material.toneMapped, '亮芯不走色调映射');
  const from = new THREE.Vector3(0, 0, 0), to = new THREE.Vector3(0, 0.1, -0.2);
  const draw = seed => { b.begin(); AB.seedRandom(seed); b.bolt(from, to, 3, 0.01, 0.006, 0.002); b.end(); return Array.from(core.geometry.attributes.position.array.slice(0, 72)); };
  const a1 = draw(7);
  assert.equal(b.count, 3);
  assert.equal(core.geometry.drawRange.count, 36, '每段两片十字交叉的带 = 12 个索引');
  assert.equal(core.visible, true);
  assert.deepEqual(draw(7), a1, '同一个种：同一条（一拍里每帧不乱跳）');
  assert.notDeepEqual(draw(8), a1, '换一个种：重新折');
  // 端点不偏：第一段从起点出发，最后一段落在终点（十字带的四个顶点围着端点）
  const p = core.geometry.attributes.position;
  near((p.getX(0) + p.getX(1)) / 2, from.x, '起点 x');
  near((p.getY(22) + p.getY(23)) / 2, to.y, '终点 y', 1e-5);
  b.begin();
  for (let i = 0; i < 5; i++) b.bolt(from, to, 3, 0.01, 0.006, 0.002);
  b.end();
  assert.equal(b.count, 8, '最多 8 段');
  b.begin(); b.end();
  assert.equal(core.visible, false, '没有电弧时不画');
});

test('特斯拉的放电：有电时缝里爬天梯，开火那 85 毫秒换成一道主弧（天梯全灭），之后回到天梯；没电什么都不画', () => {
  const owned = [], cleanup = [];
  const model = new THREE.Group(), muzzle = new THREE.Object3D();
  muzzle.position.set(0, 0.095, -0.583);
  model.add(muzzle);
  const arc = new TA.TeslaArc(model, muzzle, [-0.055, -0.168, -0.283], owned, cleanup);
  const core = coreOf(model);
  arc.update(DT, false, 0);
  assert.equal(arc.segments, 0, '没电：不画');
  arc.update(DT, true, 0);
  const ladder = arc.segments;
  assert.ok(ladder > 0 && ladder <= TA.TESLA_ARC.rungs * 3, `天梯 ${ladder} 段`);
  // 天梯的每一道都搭在上下两根导轨之间、在缝的范围里
  const S = TA.TESLA_LAYOUT.slot, pos = core.geometry.attributes.position;
  for (let i = 0; i < ladder * 8; i++) {
    assert.ok(pos.getZ(i) <= S.root + 0.02 && pos.getZ(i) >= S.tip - 0.02, `天梯在缝的前后范围里（z ${pos.getZ(i)}）`);
    assert.ok(pos.getY(i) > S.wide[0] - 0.02 && pos.getY(i) < S.wide[1] + 0.02, `天梯在上下轨之间（y ${pos.getY(i)}）`);
  }
  arc.fire(2);
  arc.update(DT, true, 1);
  const fire = arc.segments;
  assert.ok(fire >= 10, `开火的主弧 ${fire} 段（不是第一人称时没有相机，不岔叉火）`);
  assert.ok(allFinite(core));
  // 主弧走枪的左侧（−X）：第一人称里玩家看到的是左侧面，走中线会被电容和线圈挡住
  let left = 0;
  for (let i = 0; i < fire * 8; i++) if (pos.getX(i) < 0) left++;
  assert.ok(left > fire * 8 * 0.85, '主弧在左侧');
  let frames = 1;
  while (arc.segments === fire && frames < 20) { arc.update(DT, true, 1); frames++; }
  near(frames * DT, TA.TESLA_ARC.fireTime, '主弧亮的时长', DT * 1.5);
  assert.ok(arc.segments <= TA.TESLA_ARC.rungs * 3, '放完电回到天梯（从根上重新起，一开始道数少）');
  // 没电时开火的那道照画（最后一发打完弹匣就空了），但之后没有天梯
  arc.fire(0);
  arc.update(DT, false, 1);
  assert.ok(arc.segments >= 10);
  for (let i = 0; i < 8; i++) arc.update(DT, false, 0);
  assert.equal(arc.segments, 0);
  // 上电、落座的火花：各加一批，都是有限值，过了时长就没了
  arc.surge();
  arc.spark(0, 0.178, -0.055);
  arc.update(DT, false, 0);
  assert.ok(arc.segments >= 10 + 4, `上电 + 火花 ${arc.segments} 段`);
  assert.ok(allFinite(core));
  for (let i = 0; i < 30; i++) arc.update(DT, false, 0);
  assert.equal(arc.segments, 0);
});

test('特斯拉换弹分镜：电容先泄压弹起，左手的拳头落到哪只、哪只才下去；拳底一路贴着电容顶，捶到底枪身一沉；最后手回到支架', () => {
  const R = SW.TESLA_RELOAD, cellTop = TA.TESLA_LAYOUT.cellTop;
  const cells = [-0.055, -0.168, -0.283].map(z => { const obj = new THREE.Object3D(); obj.position.set(0.0006, 0.178, z); return { obj, y: 0.178 }; });
  const grip = new THREE.Vector3(0, -0.14, -0.378);
  const pose = { lift: [0, 0, 0], jolt: 0 }, hand = new THREE.Vector3();
  SW.teslaReloadPose(-1, pose);
  assert.deepEqual([...pose.lift, pose.jolt], [0, 0, 0, 0], '没在换弹：都在座上');
  // 泄压的顺序：最前面那只（下标 2，最先打空）先弹，依次往后
  SW.teslaReloadPose(R.pop[0] + 0.01, pose);
  assert.ok(pose.lift[2] > 0 && pose.lift[1] === 0 && pose.lift[0] === 0);
  SW.teslaReloadPose(R.slam[0] - R.strike - R.windup, pose);
  for (const l of pose.lift) near(l, R.lift, '捶之前三只都弹到位', 1e-3);
  for (let i = 0; i < 3; i++) {
    const hitAt = R.slam[i];
    // 蓄势：拳头在这只电容正上方、比悬停再高
    SW.teslaHandPath(hitAt - R.strike - 1e-6, cells, cellTop, grip, hand);
    near(hand.z, cells[i].obj.position.z, `第 ${i} 拳对着第 ${i} 只`);
    near(hand.y, cellTop + R.lift + R.palm + R.hover + R.raise, '蓄势抬到顶', 1e-3);
    // 砸下的后一段：拳底一直贴着电容顶（手带着电容一起下去，不是电容自己先掉）
    for (const u of [R.contact, 0.6, 0.8, 0.95, 1]) {
      const p = hitAt - R.strike * (1 - u);
      SW.teslaReloadPose(p, pose);
      SW.teslaHandPath(p - 1e-9, cells, cellTop, grip, hand);
      near(hand.y - R.palm, cellTop + Math.max(0, pose.lift[i]), `第 ${i} 拳 u=${u}：拳底贴着电容顶`, 2e-4);
    }
    // 还没轮到的电容原样弹着
    for (let j = i + 1; j < 3; j++) near(pose.lift[j], R.lift, `第 ${j} 只还弹着`, 1e-3);
    // 捶到底：枪身一沉到顶，电容陷下去一点
    SW.teslaReloadPose(hitAt, pose);
    near(pose.jolt, 1, '捶到底枪身一沉');
    near(pose.lift[i], -R.sink, '陷下去一点');
  }
  assert.ok(R.slam[2] < R.back[0] && R.back[1] <= R.powerAt, '捶完才回支架，上电前手已经回去');
  SW.teslaHandPath(R.back[1], cells, cellTop, grip, hand);
  assert.ok(hand.distanceTo(grip) < 1e-6, '手回到支架');
  SW.teslaHandPath((R.back[0] + R.back[1]) / 2, cells, cellTop, grip, hand);
  assert.ok(hand.x < Math.min(grip.x, cells[2].obj.position.x) - R.swing * 0.9, '从枪的左侧绕回去，不从枪身里穿');
  SW.teslaReloadPose(0.97, pose);
  assert.ok(pose.jolt < 0.01 && pose.lift.every(l => Math.abs(l) < 1e-4), '收尾时都落稳了');
});

test('分镜时间点和持握表 / 武器定义对得上', () => {
  // 上电 = 加弹那一下；Viewmodel 0–reachEnd 把左手送上枪背，第一拳的蓄势在那之后
  const a = H.WEAPON_HANDLING.arcchain, R = SW.TESLA_RELOAD;
  assert.equal(R.powerAt, a.loadAt);
  assert.ok(R.slam[0] - R.strike - R.windup >= a.reachEnd, '手伸到位了才开始蓄势');
  assert.ok(R.pop.every((t, i) => i === 0 || t > R.pop[i - 1]) && R.pop[2] + R.popTime <= R.slam[0] - R.strike, '三只先全弹起来，再开始捶');
  // 月轮法器：弹匣几发就收拢几圈光环，凝成的那一下紧挨着加弹
  const g = H.WEAPON_HANDLING.glaive, M = SW.MOON_RELOAD;
  assert.equal(M.pulses.length, W.getWeaponDef('glaive').mag, '一发一圈');
  assert.ok(M.pulses.at(-1) + M.pulseTime <= M.formAt && M.formAt <= g.loadAt && g.loadAt - M.formAt < 0.05);
  assert.ok(M.raise[1] <= M.gather[0] + 1e-9 && M.formAt < M.lower[0], '举起 → 聚雪 → 凝成 → 落回');
  // 单手：不给左手握点（第一人称就不建左臂）
  assert.equal(g.support, undefined);
  // 开镜摆位抵掉了武器定义里往屏幕正中抬的那段位移：开镜时枪仍在准星右下
  for (const [id, view, aim] of [['arcchain', SW.TESLA_VIEW, SW.TESLA_AIM], ['glaive', SW.MOON_VIEW, SW.MOON_AIM]]) {
    const d = W.getWeaponDef(id);
    const x = d.aimOffset[0] * 0.76 + view.shift[0] + aim.shift[0], y = d.aimOffset[1] * 0.76 + view.shift[1] + aim.shift[1];
    assert.ok(x > 0.03 && y < -0.1, `${id} 开镜时握把顶端在准星右下（${x.toFixed(3)}, ${y.toFixed(3)}）`);
  }
});

test('回雪环刃的弹体：月轮模型交过来之前是程序化月牙，交过来之后换成模型（已经建好的外观下一帧换上）', () => {
  const dir = new THREE.Vector3(0, 0, -1);
  const before = new PV.ProjectileView('glaive');
  before.setup(0xe8f4ff, false, 0.34);
  before.animate(dir, 0.05, 2, DT, 1);
  const meshes = v => { const out = []; v.root.traverse(o => { if (o.isMesh) out.push(o); }); return out; };
  const n0 = meshes(before).length;
  const geo = new THREE.TorusGeometry(1, 0.1, 4, 12).rotateX(Math.PI / 2);
  const map = new THREE.Texture(), glow = new THREE.Texture();
  PV.setGlaiveModel(geo, map, glow);
  before.animate(dir, 0.07, 2, DT, 1);
  const mine = meshes(before).filter(m => m.geometry === geo);
  assert.equal(mine.length, 2, '月轮本体 + 发光带');
  assert.equal(meshes(before).length, n0 + 2);
  assert.ok(mine.some(m => m.material.map === map) && mine.some(m => m.material.map === glow && m.material.blending === THREE.AdditiveBlending));
  assert.ok(meshes(before).filter(m => !m.visible).length >= 2, '两枚程序化月牙藏起来');
  const moon = mine.find(m => m.material.map === map);
  assert.ok(moon.scale.y < 1 && moon.scale.x === 1, '沿环轴压扁，转起来像一片刃');
  const y0 = moon.parent.rotation.y;
  before.animate(dir, 0.09, 2, DT, 1);
  assert.notEqual(moon.parent.rotation.y, y0, '跟着转轮自转');
  // 之后新建的外观一开始就是模型
  const fresh = new PV.ProjectileView('glaive');
  assert.equal(meshes(fresh).filter(m => m.geometry === geo).length, 2);
  // 没有发光遮罩时只换本体
  PV.setGlaiveModel(geo, map, null);
  assert.equal(meshes(new PV.ProjectileView('glaive')).filter(m => m.geometry === geo).length, 1);
});

// 放在最后：这一条会把这几把枪记成「读取失败」，同一份模块里之后就不再读了
test('预读新画风枪模：读不到（node 里没有网页地址）也兑现，记成失败后不再反复重读，调用方照常用程序化枪模', async () => {
  const warn = console.warn;
  const warned = [];
  console.warn = (...a) => { warned.push(String(a[0])); };
  try {
    assert.equal(SW.hasStyledModel('arcchain'), true);
    assert.equal(SW.hasStyledModel('beam'), false);
    assert.equal(SW.styledPending('beam'), null, '没有新画风模型的枪：不用等');
    await SW.preloadStyledModels(['arcchain', 'beam']); // 读取失败、没有模型的 id 都不让它拒绝
    assert.equal(warned.filter(w => w.includes('arcchain')).length, 1);
    // 失败之后：不再有要等的、不再发请求——第一人称压着枪等的那条才不会卡住
    assert.equal(SW.styledPending('arcchain'), null);
    assert.equal(SW.styledGunModel('arcchain', 0, 'shock'), null, '没有模型：调用方退回程序化枪模');
    await SW.preloadStyledModels(['arcchain']);
    assert.equal(warned.filter(w => w.includes('arcchain')).length, 1, '没有重读');
    // 不传 id = 全部
    await SW.preloadStyledModels();
    for (const id of ['flamer', 'arcchain', 'glaive', 'smg', 'revolver']) assert.equal(SW.styledPending(id), null, id);
  } finally {
    console.warn = warn;
  }
});

test('特斯拉的两只手按整枪缩放对位：右手指尖露在握把左侧面外，左手托在支架下横杆底下；手的尺寸不跟着枪缩放', () => {
  const H = SW.TESLA_HANDS, L = TA.TESLA_LAYOUT;
  /** 和 buildTesla 里同一套算法（枪模要读 GLB，这里只验公式和现在的参数） */
  const right = s => [L.grip.left * s - H.fingers - H.fingerTip, H.drop, L.grip.z * s + H.palmZ];
  const left = s => [L.bracket.bottom * s + H.rest, L.bracket.front * s + H.ahead];
  for (const s of [0.61, 0.8, 0.95]) {
    // 右手：攥着的手指伸到的地方（手臂节点 x + fingerTip）正好在握把左侧面外 fingers 米
    near(right(s)[0] + H.fingerTip, L.grip.left * s - H.fingers, `缩放 ${s}：指尖露出握把左侧面`);
    assert.ok(right(s)[0] < 0, '手往枪的左侧挪（玩家看到的那一侧）');
    // 左手：手臂节点在横杆底面上方 rest（横杆落进掌心），在横杆前端后面 ahead
    near(left(s)[0] - L.bracket.bottom * s, H.rest, `缩放 ${s}：横杆落进掌心`);
    near(left(s)[1] - L.bracket.front * s, H.ahead);
  }
  // 现在的缩放（用户 2026-12-04 调的）下的落点：调参页里对着枪模看过的那一组
  const s = SW.TESLA_VIEW.scale;
  const r = right(s), l = left(s);
  near(r[0], -0.035, '右手 x', 1e-3); near(r[1], -0.012, '右手 y', 1e-3); near(r[2], 0.004, '右手 z', 1e-3);
  near(l[0], -0.058, '左手 y', 1e-3); near(l[1], -0.262, '左手 z', 1e-3);
  // 换弹时拳头的尺寸是真实的米：换到枪模坐标要除以缩放，枪缩小了拳头不跟着缩
  const cells = [-0.055, -0.168, -0.283].map(z => { const obj = new THREE.Object3D(); obj.position.set(0, 0.178, z); return { obj, y: 0.178 }; });
  const R = SW.TESLA_RELOAD, a = new THREE.Vector3(), b = new THREE.Vector3(), grip = new THREE.Vector3(0, -0.1, -0.4);
  SW.teslaHandPath(R.slam[0], cells, L.cellTop, grip, a, 1);
  SW.teslaHandPath(R.slam[0], cells, L.cellTop, grip, b, 1 / 0.5);
  near(a.y - L.cellTop, R.palm, '捶到底：拳心在电容顶上方一个拳底的距离');
  near(b.y - L.cellTop, R.palm / 0.5, '枪缩到一半：同样的拳头在枪模坐标里大一倍');
});
