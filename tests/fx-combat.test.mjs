// M11b 第二段 · 战斗与武器特效（docs/threejs-migration.md 4.9）：枪口火焰（MuzzleFlashes）、抛壳（ShellCasings）、火舌（FlameTongues + SF_FxFlame）、
// 冰爆冰晶（FrostBurst + SF_FxCrystal）、投射物外观（ProjectileVisuals / ProjectileView 的新配方）、带电轮廓光（ChargeState.Crackle）、开枪的特效请求。
// 观感由 scripts/web/m11b-combat-shots.mjs 实机截图验收。
// 不读 unity/：期望值照 Unity C# 抄成常量，旁边注明出自哪个文件哪一行（unity/ 以后整个删掉）。
import assert from 'node:assert/strict';
import test from 'node:test';
import { importTs } from './hanba-load.mjs';

const P = await importTs('../src/fx/engine/presets.ts');
const MZ = await importTs('../src/fx/engine/muzzle.ts');
const SH = await importTs('../src/fx/engine/shells.ts');
const SHOT = await importTs('../src/fx/engine/shot.ts');
const FL = await importTs('../src/fx/engine/flame.ts');
const FB = await importTs('../src/fx/engine/frostBurst.ts');
const CR = await importTs('../src/fx/engine/chargeRim.ts');
const R = await importTs('../src/fx/engine/runtime.ts');
const Q = await importTs('../src/core/QualityTiers.ts');
const PV = await importTs('../src/combat/ProjectileVisuals.ts');
const W = await importTs('../src/weapons/WeaponDefs.ts');
const THREE = await import('three');

const near = (a, b, eps = 1e-6) => Math.abs(a - b) <= eps;
const eqColor = (a, b, msg) => assert.ok(Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b) < 1e-6, `${msg}：${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);

// ───────────── 枪口火焰（MuzzleFlashes.cs） ─────────────

test('MuzzleFlashes 常量：池 6、每套最多 5 片、默认橙、预乘 0.8、灵炮虹紫 / 弩气浪色', () => {
  // MuzzleFlashes.cs 第 24 / 28 / 31–33 行
  assert.deepEqual([MZ.MUZZLE_POOL, MZ.MAX_PARTS, MZ.PREMUL_OPACITY], [6, 5, 0.8]);
  eqColor(MZ.MUZZLE_DEFAULT_COLOR, { r: 1, g: 0.64, b: 0.28 }, '没有元素的枪的橙色');
  eqColor(MZ.MUZZLE_LOOKS.Railgun.tint, { r: 0.79, g: 0.66, b: 1 }, '灵炮');
  eqColor(SHOT.BOW_TINT, { r: 0.86, g: 0.92, b: 1 }, '弩');
  // 形状集格号（第 72–73 行）
  assert.deepEqual(MZ.MUZZLE_CELL, { Cross: 0, Spray: 1, Fireball: 2, Ring: 3, Ripple: 4, Core: 5, Star6: 6, Rune: 7, LongTongue: 8, FatTongue: 9, Fan: 10, MidTongue: 11, EnergyFlow: 12, Burst8: 13 });
});

test('MuzzleFlashes.Looks 逐项同 Unity（MuzzleFlashes.cs 第 75–151 行）', () => {
  // 每套：[寿命, 灯, 火星, 余烬, 烟, 光点, 锥角, 火星速度, 混色比例, 面片…]；面片：F = 正面、S = 侧面（长 × 宽）、h = 白热芯、e = 扩散、@ = 寿命倍率、a = 透明度
  const U = {
    Smg: [0.045, 1, 1, 0, 0, 0, 12, 18, 0, 'F Star6 1.3', 'Fh Core 0.55', 'S MidTongue 1.9x0.6', 'S MidTongue 1.7x0.5'],
    Rifle: [0.055, 1, 1, 0, 0, 0, 12, 18, 0, 'F Cross 1.5', 'Fh Core 0.6', 'S MidTongue 2.6x0.75', 'S MidTongue 2.3x0.6'],
    Minigun: [0.04, 1, 1, 0, 0, 0, 12, 18, 0, 'F Cross 1.35', 'Fh Core 0.55', 'S LongTongue 3x0.65'],
    Shotgun: [0.08, 1.3, 9, 4, 2, 0, 13, 20, 0, 'F Spray 1.9', 'Fh Core 0.75', 'S Fan 2.6x1.9', 'S Fan 2.3x1.7'],
    Sniper: [0.09, 1.3, 2, 0, 2, 0, 12, 18, 0, 'Fe Ring 1.4 @1.3', 'F Cross 1', 'Fh Core 0.6', 'S LongTongue 4.4x0.8', 'S LongTongue 4x0.7'],
    Railgun: [0.1, 1.2, 0, 0, 0, 5, 12, 18, 0.55, 'Fe Ring 1.6 @1.3', 'F Rune 1.1', 'Fh Core 0.6', 'S LongTongue 4.6x0.8', 'S EnergyFlow 3x0.9'],
    Revolver: [0.07, 1.1, 0, 3, 1, 0, 12, 18, 0, 'F Fireball 1.45', 'Fh Core 0.7', 'S FatTongue 1.8x1.3', 'S FatTongue 1.6x1.2'],
    Energy: [0.1, 0.7, 0, 0, 0, 4, 12, 18, 0, 'Fe Ripple 1.3 @1.2', 'F Rune 0.95 a0.85', 'F Core 0.45', 'S EnergyFlow 2x0.9'],
    Flamer: [0.05, 0.6, 0, 0, 0, 0, 12, 18, 0, 'F Fireball 0.8', 'Fh Core 0.45', 'S FatTongue 1.2x0.9'],
    Launcher: [0.085, 1.4, 0, 4, 4, 0, 12, 18, 0, 'F Burst8 1.5', 'F Fireball 1.1', 'Fh Core 0.7', 'S FatTongue 1.7x1.4', 'S FatTongue 1.5x1.2'],
    Rocket: [0.06, 1, 3, 0, 2, 0, 18, 12, 0, 'F Fireball 0.9', 'Fh Core 0.5', 'S LongTongue 2x0.8'],
    Crossbow: [0.09, 0, 0, 0, 0, 0, 12, 18, 0.8, 'Fe Ripple 1 a0.85', 'S EnergyFlow 1.5x0.55 a0.7'],
  };
  const cellName = Object.fromEntries(Object.entries(MZ.MUZZLE_CELL).map(([k, v]) => [v, k]));
  const fmt = p => {
    const head = (p.side ? 'S' : 'F') + (p.hot ? 'h' : '') + (p.expand ? 'e' : '');
    const size = p.side ? `${p.size}x${p.width}` : `${p.size}`;
    return [head, cellName[p.cell], size, p.life !== 1 ? `@${p.life}` : '', p.alpha !== 1 ? `a${p.alpha}` : ''].filter(Boolean).join(' ');
  };
  assert.deepEqual(Object.keys(MZ.MUZZLE_LOOKS).sort(), Object.keys(U).sort());
  for (const [style, want] of Object.entries(U)) {
    const l = MZ.MUZZLE_LOOKS[style];
    assert.deepEqual([l.life, l.light, l.sparks, l.embers, l.smoke, l.motes, l.cone, l.sparkSpeed, l.tintMix], want.slice(0, 9), style);
    assert.deepEqual(l.parts.map(fmt), want.slice(9), `${style} 的面片`);
    assert.ok(l.parts.length <= MZ.MAX_PARTS, style);
  }
});

test('MuzzleFlashes 单位 / 寿命 / 不挡准星同 Unity（第 397–398、443–465 行）', () => {
  assert.ok(near(MZ.muzzleUnit(1), 0.14));
  assert.ok(near(MZ.muzzleUnit(0.1), 0.14 * Math.sqrt(0.3)), '强度下限 0.3');
  assert.ok(near(MZ.muzzleUnit(9), 0.28), '强度上限 4');
  const rifle = MZ.MUZZLE_LOOKS.Rifle;
  assert.ok(near(MZ.muzzleLife(rifle, 0.5), 0.055 * 0.9) && near(MZ.muzzleLife(rifle, 3), 0.055 * 1.15) && near(MZ.muzzleLife(rifle, 1.75), 0.055 * 1.025));
  // 腰射枪口（枪模相机局部 (0.2, −0.13, 0.75)、60°）：r ≈ 0.55，正面片半径不超过 0.72 r 的留空
  const unit = 0.14, local = { x: 0.2, y: -0.13, z: 0.75 };
  const tanV = Math.tan(Math.PI / 6), r = Math.hypot(0.2, -0.13) / (0.75 * tanV), maxR = 0.72 * r * 0.75 * tanV;
  const fit = MZ.fitToCrosshair(rifle, unit, local, 60);
  const frontR = Math.max(...rifle.parts.filter(p => !p.side).map(p => p.size * unit * 0.5 * (p.expand ? 1.45 : 1.15)));
  assert.ok(near(fit.scale, frontR > maxR ? Math.max(0.15, maxR / frontR) : 1), JSON.stringify(fit));
  assert.equal(fit.tongue, 1, '火舌 2.6 × 0.14 = 0.36 m 短于深度 0.75');
  assert.equal(fit.aimFade, 1, 'r > 0.45 时侧面片不淡');
  // 开镜（枪口几乎在准星上）：正面片收到下限 0.15、侧面片淡到 0.4
  const aim = MZ.fitToCrosshair(MZ.MUZZLE_LOOKS.Sniper, unit, { x: 0, y: -0.02, z: 0.7 }, 60);
  assert.ok(aim.scale < 0.5 && near(aim.aimFade, 0.4), JSON.stringify(aim));
});

test('开枪的特效请求同 Unity：flash / 0.12 × (0.5 + 0.5 × 蓄力)、无元素按橙色、弩补气浪不打灯、刀不出火（WeaponController.cs 第 557–565 行、MuzzleFlashes.cs 第 275–287 行）', () => {
  const def = id => W.getWeaponDef(id);
  const smg = SHOT.muzzleRequestFor(def('smg'), 'None');
  assert.equal(smg.style, 'Smg');
  assert.ok(near(smg.strength, def('smg').flash / 0.12));
  assert.equal(smg.color, null, '无元素：Request 认出 ElementColor(None) 按暖黄画');
  assert.equal(smg.light, true);
  const fire = SHOT.muzzleRequestFor(def('rifle'), 'Fire');
  eqColor(fire.color, P.elementColor('Fire'), '有元素用元素色');
  const half = SHOT.muzzleRequestFor(def('railgun'), 'None', 0.5);
  assert.ok(near(half.strength, (def('railgun').flash / 0.12) * 0.75), '未满蓄 0.5 + 0.5 × 强度');
  const bow = SHOT.muzzleRequestFor(def('crossbow'), 'None');
  assert.deepEqual([bow.style, bow.strength, bow.light], ['Crossbow', 1, false]);
  eqColor(bow.color, SHOT.BOW_TINT, '弩的气浪色');
  assert.equal(SHOT.muzzleRequestFor(def('demon_blade'), 'None'), null, '碎刃不出枪口火焰');
  assert.equal(SHOT.muzzleRequestFor({ id: 'x', kind: 'smg', flash: 0 }, 'None'), null, 'flash 0 不出');
  assert.equal(SHOT.unityElement('shock'), 'Shock');
  assert.equal(SHOT.unityElement('none'), 'None');
  // 抛壳只有用弹壳的枪（Fx.Shot.cs 第 60–71 行）
  assert.deepEqual(['smg', 'rifle', 'burst', 'minigun', 'sniper', 'shotgun', 'revolver', 'beam', 'crossbow', 'flamer'].map(id => SHOT.shellFor(def(id))),
    ['Pistol', 'Rifle', 'Rifle', 'Rifle', 'Sniper', 'Hull', 'None', 'None', 'None', 'None']);
});

test('MuzzleFlashes：同一帧的请求合成一次（挂点优先、强度取大），过期的请求丢掉', () => {
  const host = { camera: () => null, groundY: () => -Infinity, quality: () => Q.QUALITY_HIGH, chapter: () => 1, levelId: () => '1-1', frame: () => 0, shake: () => {} };
  const rt = new R.FxRuntime(host);
  const m = new MZ.MuzzleFlashes(rt, { flash: () => {} }, { camera: () => null, viewCamera: () => null, viewScene: () => null });
  const V = THREE.Vector3;
  const sock = new THREE.Object3D();
  m.request({ style: 'Rifle', socket: null, fallback: new V(0, 1, 0), dir: new V(0, 0, -1), color: null, strength: 1, light: true }, 5);
  m.request({ style: 'Rifle', socket: sock, fallback: new V(1, 1, 0), dir: new V(0, 0, -1), color: null, strength: 2.5, light: false }, 5);
  const p = m.pending;
  assert.equal(p.socket, sock, '挂点优先');
  assert.equal(p.strength, 2.5, '强度取大');
  assert.equal(p.light, true, '灯：任一请求要就打');
  assert.equal(p.fallback.x, 1, '有挂点时 fallback 跟挂点的那次');
  m.request({ style: 'None', socket: null, fallback: new V(), dir: new V(), color: null, strength: 1, light: true }, 6);
  assert.equal(m.pending.strength, 2.5, '无样式的请求不登记');
  m.update(1 / 60, 8);
  assert.equal(m.pending, null, '隔了一帧以上的请求丢掉');
});

// ───────────── 抛壳（ShellCasings.cs） ─────────────

test('ShellCasings 常量同 Unity（ShellCasings.cs 第 22–25、80、94–97、105–112、145、188–191 行）', () => {
  assert.deepEqual([SH.SHELL_LIFE, SH.SHELL_MAX], [2.6, 48]);
  assert.deepEqual([...SH.SHELL_LENGTH], [0, 0.032 * 1.3, 0.05 * 1.3, 0.075 * 1.3, 0.062 * 1.3]);
  assert.deepEqual([...SH.SHELL_RATIO], [0, 0.28, 0.2, 0.19, 0.23]);
  assert.ok(near(SH.SHELL_GRAVITY, 1.5 * 9.81));
  assert.deepEqual([[...SH.SHELL_BOUNCE], [...SH.SHELL_DAMPEN], SH.SHELL_RADIUS_SCALE], [[0.28, 0.42], [0.25, 0.4], 0.45]);
  assert.deepEqual([SH.SHELL_SPIN_UNTIL, SH.SHELL_SHRINK_FROM], [0.21, 0.86]);
  // 同屏上限：Max(8, RoundToInt(48 × 风格倍率))；画质档低 0.5 / 中 0.75 / 高 1
  assert.deepEqual([SH.shellCap(1), SH.shellCap(0.75), SH.shellCap(0.5), SH.shellCap(0.1)], [48, 36, 24, 8]);
  assert.ok(near(SH.clinkVolume(0.9), 0.05) && near(SH.clinkVolume(5), 0.16) && near(SH.clinkVolume(2.95), 0.105));
  assert.deepEqual([SH.shellSpinK(0), SH.shellSpinK(0.105), SH.shellSpinK(0.21), SH.shellSpinK(0.5)], [1, 0.5, 0, 0]);
  assert.deepEqual([SH.shellSizeK(0.5), SH.shellSizeK(0.86), SH.shellSizeK(0.93), SH.shellSizeK(1)].map(v => Math.round(v * 1000) / 1000), [1, 1, 0.5, 0]);
  // 顶点色按线性写的取色（第 209–211、244 行）
  eqColor(SH.SHELL_COLORS.brass, P.fromHex(0xffd95e), '亮金');
  eqColor(SH.SHELL_COLORS.red, P.fromHex(0xe03a22), '霰弹壳朱红');
});

test('ShellCasings.ShellMesh：8 边、截面环（手枪弹 5 环 / 步枪弹、大口径、霰弹壳 7 环）+ 两个封口，顶点色是线性值', () => {
  const tris = k => SH.shellGeometry(k).userData.tris;
  assert.equal(tris('Pistol'), 4 * 8 * 2 + 16);
  for (const k of ['Rifle', 'Sniper', 'Hull']) assert.equal(tris(k), 6 * 8 * 2 + 16, k);
  const g = SH.shellGeometry('Hull');
  const col = g.getAttribute('color');
  const lin = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const red = [0xe0 / 255, 0x3a / 255, 0x22 / 255].map(lin);
  let found = false;
  for (let i = 0; i < col.count; i++) if (Math.abs(col.getX(i) - red[0]) + Math.abs(col.getY(i) - red[1]) + Math.abs(col.getZ(i) - red[2]) < 1e-4) found = true;
  assert.ok(found, '霰弹壳身是线性的朱红');
  // 侧面法线朝外（同 C# 的下标顺序，三右手逆时针为正面）
  const pos = g.getAttribute('position'), idx = g.getIndex();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let t = 0; t < 8; t++) {
    a.fromBufferAttribute(pos, idx.getX(t * 3)); b.fromBufferAttribute(pos, idx.getX(t * 3 + 1)); c.fromBufferAttribute(pos, idx.getX(t * 3 + 2));
    const n = b.clone().sub(a).cross(c.clone().sub(a));
    const mid = a.clone().add(b).add(c).multiplyScalar(1 / 3);
    assert.ok(n.x * mid.x + n.y * mid.y > 0, `第 ${t} 个三角形朝外`);
  }
});

test('ShellCasings：机炮隔一发抛一枚、满了丢掉、落地弹跳叮当（0.05 s 内只响一次）、寿命到了收掉', () => {
  const cam = new THREE.PerspectiveCamera(70, 1, 0.1, 100);
  cam.position.set(0, 1.6, 0);
  cam.updateMatrixWorld();
  let now = 0, cap = 0.1;
  const clinks = [];
  const s = new SH.ShellCasings({
    camera: () => cam, groundY: () => 0, styleCapScale: () => cap, playerVelocity: o => o.set(0, 0, 0), clink: (at, v, p) => clinks.push([v, p]), now: () => now,
  });
  assert.equal(s.eject('None', 'beam'), false);
  const mini = [0, 1, 2, 3].map(() => s.eject('Rifle', 'minigun'));
  assert.deepEqual(mini, [true, false, true, false], '机炮隔一发');
  for (let i = 0; i < 10; i++) s.eject('Pistol', 'smg');
  assert.equal(s.liveCount, 8, '低档上限 8');
  assert.ok(s.stats.capped > 0);
  for (let i = 0; i < 120; i++) { now += 1 / 60; s.update(1 / 60); }
  assert.ok(s.stats.clinks >= 1, '落地叮当');
  for (const [v, p] of clinks) assert.ok(v >= 0.05 && v <= 0.16 && p >= 1.9 && p <= 2.4, `音量 ${v} 音高 ${p}`);
  for (let i = 0; i < 120; i++) { now += 1 / 60; s.update(1 / 60); }
  assert.equal(s.liveCount, 0, '2.6 × 1.1 s 内全部收掉');
  cap = 1;
});

// ───────────── 火舌（FlameTongues.cs + SF_FxFlame.shader） ─────────────

test('FlameTongues 常量 / 片数 / 姿态同 Unity（FlameTongues.cs 第 119、207、238、287–310 行）', () => {
  assert.equal(FL.MAX_TONGUES, 160);
  assert.deepEqual([FL.FLAME_HOT, FL.FLAME_MID, FL.FLAME_TIP], [0xfff1c0, 0xffa030, 0xd8401a]);
  assert.equal(FL.FLAME_COVER, 0.7, 'SF_FxFlame 的半加法：a × 0.7 压暗身后');
  // Clamp(RoundToInt(count × Lerp(0.6, 1, 密度)), 1, 24)，银行家舍入
  assert.deepEqual([FL.groundCount(7, 1), FL.groundCount(7, 0.45), FL.groundCount(5, 0.75), FL.groundCount(40, 1), FL.groundCount(1, 0)], [7, 5, 4, 24, 1]);
  // 火柱：0.17 处蹿到顶，之后收矮到 0.4、变细到一半、淡出
  const h = 2;
  assert.deepEqual(FL.pillarPose(0, h).map(v => Math.round(v * 1e4) / 1e4), [1.1, 0.01, 1]);
  assert.deepEqual(FL.pillarPose(0.17, h).map(v => Math.round(v * 1e4) / 1e4), [Math.round(2 * 0.55 * (1 - 0.085) * 1e4) / 1e4, 2, Math.round((1 - 0.17 * 0.17) * 1e4) / 1e4]);
  const end = FL.pillarPose(1, h);
  assert.ok(near(end[0], 0.55) && near(end[1], 0.8) && near(end[2], 0));
  // 地火：0.2 s 淡入、最后 0.6 s 收小，亮度 0.9 × 淡出
  const g = FL.groundPose(1, 3, 0.5, 0);
  const pulse = 0.75 + 0.35 * Math.sin(9) + 0.15 * Math.sin(23);
  assert.ok(near(g[0], 0.45) && near(g[1], 0.5 * pulse * 1.4) && near(g[2], 0.5) && near(g[3], 0.9));
  assert.ok(near(FL.groundPose(2.7, 3, 0.5, 0)[3], 0.45), '剩 0.3 s 时一半');
});

test('FlameTongues：地火 / 火柱池化、上限 160 片、提前熄灭 0.3 s 收掉、到时收回', () => {
  const f = new FL.FlameTongues({ groundY: () => 0, density: () => 1 });
  const V = THREE.Vector3;
  const h = f.ground(new V(0, 0.3, 0), 2, 7, 3, 0.5);
  assert.ok(h.alive);
  assert.equal(f.activeCount, 7);
  for (const t of f.group.children) assert.ok(near(t.position.y, 0.02), '贴地（离地 0.02）');
  const p = f.pillar(new V(5, 0, 0), 1, 2);
  assert.equal(f.activeCount, 14, '火柱 7 片');
  h.cancel();
  for (let i = 0; i < 25; i++) f.update(1 / 60, i / 60);
  assert.ok(!h.alive && f.activeCount === 7, '熄灭的那组 0.3 s 后收掉');
  for (let i = 0; i < 40; i++) f.update(1 / 60, 1);
  assert.ok(!p.alive && f.activeCount === 0, '火柱 0.8 + 0.1 s 后收回');
  for (let i = 0; i < 23; i++) f.ground(new V(i, 0, 0), 1, 7, 5);
  assert.equal(f.activeCount, 22 * 7, '7 片一组：第 23 组会超过 160，不生成');
  assert.equal(f.ground(new V(), 1, 7, 5).alive, false, '满了不再生成');
  f.clear();
  assert.equal(f.activeCount, 0);
});

test('SF_FxFlame 移植：半加法混合（One, OneMinusSrcAlpha）、世界上投影到屏幕当竖直方向、三色硬边色阶', () => {
  const m = FL.createFlameTongue(0.3, 0xfff1c0, 0xffa030, 0xd8401a);
  const mat = m.material;
  assert.equal(mat.blending, THREE.CustomBlending);
  assert.deepEqual([mat.blendSrc, mat.blendDst], [THREE.OneFactor, THREE.OneMinusSrcAlphaFactor]);
  assert.ok(mat.fragmentShader.includes('a * 0.70'), '压暗身后 0.7');
  assert.ok(/uMid \* 1\.2/.test(mat.fragmentShader) && /uHot \* 1\.55/.test(mat.fragmentShader) && /uTip \* 0\.62/.test(mat.fragmentShader), '色阶系数同 SF_FxFlame');
  assert.ok(mat.vertexShader.includes('viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)'), '竖直方向 = 世界上');
  assert.equal(mat.uniforms.uTime, FL.FLAME_TIME, '全场共用时间');
  assert.equal(mat.uniforms.uSeed.value, 0.3);
});

// ───────────── 冰爆冰晶（FrostBurst.cs + SF_FxCrystal.shader） ─────────────

test('FrostBurst 块数 / 个头 / 生长 / 上限同 Unity（FrostBurst.cs 第 19–20、100–113、273 行）', () => {
  // (5 + 0.4 r) × 密度 钳 3–8、(5 + 1.5 r) × 密度 钳 2–16，Mathf.RoundToInt 是银行家舍入
  assert.deepEqual(FB.frostCounts(3, 1), { cluster: 6, shards: 10 });
  assert.deepEqual(FB.frostCounts(1, 1), { cluster: 5, shards: 6 }, '6.5 → 6');
  assert.deepEqual(FB.frostCounts(8, 1), { cluster: 8, shards: 16 });
  assert.deepEqual(FB.frostCounts(0.1, 0.45), { cluster: 3, shards: 3 }, '半径先钳到 0.6');
  assert.ok(near(FB.frostSpikeLength(3), 1.68) && near(FB.frostSpikeLength(8), 2.9) && near(FB.frostSpikeLength(0.6), 0.4));
  assert.ok(near(FB.frostSizeK(3), 1) && near(FB.frostSizeK(0.6), 0.6) && near(FB.frostSizeK(8), Math.sqrt(8 / 3)));
  assert.ok(near(FB.frostGrow(1), 1) && near(FB.frostGrow(0.5), 0.75 * 1.12) && FB.frostGrow(0.7) > 0.95);
  assert.deepEqual([FB.frostCap(1), FB.frostCap(0.75), FB.frostCap(0.5), FB.frostCap(0.05)], [64, 48, 32, 8]);
  assert.deepEqual([FB.FROST_GROW_TIME, FB.FROST_POP_AT, FB.FROST_GRAVITY], [0.08, 0.1, 18]);
  // FxToon.cs 第 99–102 行：冰的三阶 + 棱边
  assert.deepEqual(FB.CRYSTAL_COLORS, { light: [0.8, 0.92, 0.99], main: [0.36, 0.66, 0.93], dark: [0.22, 0.36, 0.58], edge: [0.15, 0.25, 0.42] });
});

test('FrostBurst.BuildCrystal：确定性哈希、三种棱数、面朝外、顶点色是重心坐标（对角线那条棱抬高）', () => {
  // FrostBurst.cs 第 290–299 行的 uint 运算，用 BigInt 另算一遍
  const hash = (i, seed) => {
    const M = 0xffffffffn;
    let h = (BigInt(i) * 374761393n + BigInt(seed) * 668265263n) & M;
    h = ((h ^ (h >> 13n)) * 1274126177n) & M;
    h ^= h >> 16n;
    return Number(h & 0xffffffn) / 16777215;
  };
  for (const [i, s] of [[0, 3], [1, 11], [5, 29], [2, 17]]) assert.ok(near(FB.crystalHash(i, s), hash(i, s), 1e-9), `${i},${s}`);
  for (const [variant, n] of [[0, 6], [1, 5], [2, 4]]) {
    const g = FB.crystalGeometry(variant);
    const pos = g.getAttribute('position'), nrm = g.getAttribute('normal'), col = g.getAttribute('color');
    assert.equal(pos.count, n * 4 * 3, `变体 ${variant}：每条棱 4 个三角形`);
    let hidden = 0;
    for (let t = 0; t < pos.count; t += 3) {
      const cx = (pos.getX(t) + pos.getX(t + 1) + pos.getX(t + 2)) / 3, cy = (pos.getY(t) + pos.getY(t + 1) + pos.getY(t + 2)) / 3, cz = (pos.getZ(t) + pos.getZ(t + 1) + pos.getZ(t + 2)) / 3;
      assert.ok(nrm.getX(t) * cx + nrm.getY(t) * cy + nrm.getZ(t) * cz > 0, '面朝外');
      let ones = 0;
      for (let k = 0; k < 3; k++) for (const c of [col.getX(t + k), col.getY(t + k), col.getZ(t + k)]) ones += c;
      if (ones > 3) hidden++;
    }
    assert.equal(hidden, n * 2, '侧面四边形的两个三角形各有一条不画的对角线');
  }
});

test('FrostBurst：一次冰爆生成「一簇 + 碎冰」、过预算与上限、0.65 s 内全部退场', () => {
  const host = { camera: () => null, groundY: () => 0, quality: () => Q.QUALITY_HIGH, chapter: () => 2, levelId: () => '2-1', frame: () => 0, shake: () => {} };
  const rt = new R.FxRuntime(host);
  const light = { dir: new THREE.Vector3(0, 1, 0), color: new THREE.Vector3(1, 1, 1) };
  const f = new FB.FrostBurst(rt, light);
  const n = f.spawn(new THREE.Vector3(0, 0.5, 0), 3);
  assert.equal(n, 16, '6 + 10');
  assert.equal(f.activeCount, 16);
  for (let i = 0; i < 5; i++) f.spawn(new THREE.Vector3(i, 0.5, 0), 8);
  assert.ok(f.activeCount <= 64, `上限 64：${f.activeCount}`);
  for (let i = 0; i < 42; i++) f.update(1 / 60);
  assert.equal(f.activeCount, 0, '0.1 + 0.52 s 内退场');
  assert.equal(f.spawn(new THREE.Vector3(), Number.NaN), 0);
});

// ───────────── 投射物外观（ProjectileVisuals.cs / ProjectileView.cs） ─────────────

test('投射物外观：Unity 的 12 种配方都在，尺寸规则 / 拖尾挂点 / 朝向同 Unity（ProjectileVisuals.cs 第 129–300 行）', () => {
  assert.deepEqual([...PV.PROJECTILE_VISUALS].sort(), ['arrow', 'bolt', 'chunk', 'feather', 'flame', 'grenade', 'lantern', 'orb', 'quill', 'rocket', 'shard', 'spear']);
  // refRadius > 0：scale × clamp(半径 / refRadius, minK, maxK)；否则 max(0.04, 半径) × scale
  const ref = { arrow: [0.1, 0.8, 1.6], rocket: [0.14, 0.6, 2], grenade: [0.12, 0.7, 2.2], feather: [0.12, 0.6, 2.5], spear: [0.14, 0.7, 1.8] };
  for (const kind of PV.PROJECTILE_VISUALS) {
    for (const r of [0.02, 0.1, 0.3, 1]) {
      const want = ref[kind] ? 1.3 * Math.min(ref[kind][2], Math.max(ref[kind][1], r / ref[kind][0])) : Math.max(0.04, r) * 1.3;
      assert.ok(near(PV.viewSize(kind, r, 1.3), want), `${kind} r=${r}`);
    }
  }
  assert.deepEqual(Object.fromEntries(PV.PROJECTILE_VISUALS.map(k => [k, PV.tailOffset(k)])),
    { orb: 0, bolt: 0, rocket: 0.42, arrow: 0.45, grenade: 0, shard: 0, flame: 0, lantern: 0, feather: 0.3, quill: 0, spear: 0.6, chunk: 0 });
  assert.deepEqual(PV.PROJECTILE_VISUALS.filter(k => !PV.orients(k)).sort(), ['chunk', 'grenade', 'lantern', 'orb'], '光球、榴弹、蛊灯、岩块不朝飞行方向');
  // ProjectileView.cs 第 365–374 行：只有蛊灯 nearFade 2.6；SmoothStep(0, 1, InverseLerp(0.5, 2.6, d))
  assert.deepEqual(PV.PROJECTILE_VISUALS.filter(k => PV.nearFadeOf(k) > 0), ['lantern']);
  assert.equal(PV.nearFadeOf('lantern'), 2.6);
  assert.deepEqual([PV.nearK(0.3, 2.6), PV.nearK(0.5, 2.6), PV.nearK(2.6, 2.6), PV.nearK(9, 2.6)], [0, 0, 1, 1]);
  assert.ok(near(PV.nearK(1.55, 2.6), 0.5));
  // 网页武器表：蚀蛊灯用 lantern 外观（Unity defs 同）
  assert.equal(W.getWeaponDef('lantern').projectile.visual, 'lantern');
});

test('ProjectileView：新配方都搭得起来；我方蛊灯离镜头近时收小、光层变淡，敌方不收', () => {
  for (const kind of PV.PROJECTILE_VISUALS) {
    const v = new PV.ProjectileView(kind);
    v.setup(0x9dff4a, false, 0.5);
    v.root.position.set(0, 0, 0);
    v.animate(new THREE.Vector3(0, 0, 1), 0.1, 1, 1 / 60, 1, new THREE.Vector3(0, 0, -5));
    assert.ok(v.root.scale.x > 0, kind);
  }
  const lamp = new PV.ProjectileView('lantern');
  lamp.setup(0x9dff4a, false, 0.57);
  const eye = new THREE.Vector3(0, 0, 0);
  lamp.root.position.set(0, 0, -0.6);
  lamp.animate(new THREE.Vector3(0, 0, -1), 0, 3.2, 0, 1, eye);
  const nearScale = lamp.root.scale.x;
  lamp.root.position.set(0, 0, -6);
  lamp.animate(new THREE.Vector3(0, 0, -1), 0.2, 3.2, 1 / 60, 1, eye);
  assert.ok(nearScale < lamp.root.scale.x * 0.6, `近处 ${nearScale} 远处 ${lamp.root.scale.x}`);
  const foe = new PV.ProjectileView('lantern');
  foe.setup(0x9dff4a, true, 0.57);
  foe.root.position.set(0, 0, -0.6);
  foe.animate(new THREE.Vector3(0, 0, -1), 0, 3.2, 0, 1, eye);
  assert.ok(near(foe.root.scale.x, 0.57), '敌方弹不收');
});

// ───────────── 带电轮廓光（Charge.cs ChargeState.Crackle） ─────────────

test('带电轮廓光常量与插值同 Unity（Charge.cs 第 185–190、354–362 行）', () => {
  eqColor(CR.CHARGE_ARC_COLOR, { r: 1, g: 0.35, b: 0.9 }, '电弧色');
  assert.deepEqual([[...CR.RIM_BASE], [...CR.RIM_PEAK], CR.RIM_STRENGTH_BASE, CR.RIM_STRENGTH_PEAK], [[1.6, 0.32, 1.55], [3.4, 1.1, 3.6], 0.9, 1.9]);
  assert.deepEqual([CR.PULSE_DECAY, [...CR.PULSE_GAP]], [14, [0.08, 0.3]]);
  const peak = CR.rimAt(1, 0.3, 2);
  assert.deepEqual(peak.color.map(v => Math.round(v * 1e6) / 1e6), [3.4, 1.1, 3.6]);
  assert.ok(near(peak.strength, 1.9));
  const t = 0.5, seed = 1.25, jitter = 0.85 + 0.15 * Math.sin(t * 47 + seed);
  const base = CR.rimAt(0, t, seed);
  assert.ok(near(base.color[0], 1.6 * jitter) && near(base.strength, 0.9 * jitter));
});

test('ChargeRims：带电时叠同骨架的轮廓壳、按脉冲刷颜色；电退了收起，模型离场就丢掉', () => {
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  scene.add(root);
  const bones = [new THREE.Bone(), new THREE.Bone(), new THREE.Bone()];
  bones[0].add(bones[1]);
  bones[1].add(bones[2]);
  root.add(bones[0]);
  const geo = new THREE.BoxGeometry(1, 1, 1);
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Array(geo.attributes.position.count * 4).fill(0), 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(new Array(geo.attributes.position.count * 4).fill(0).map((_, i) => (i % 4 === 0 ? 1 : 0)), 4));
  const body = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial());
  body.bind(new THREE.Skeleton(bones));
  root.add(body);
  const fx = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({ transparent: true }));
  root.add(fx);
  scene.updateMatrixWorld(true);
  const rims = new CR.ChargeRims();
  const fired = rims.crackle(root, 1 / 60, 1);
  assert.equal(fired, true, '第一帧就起一次脉冲');
  assert.equal(rims.rimShowing(root), true);
  const shells = [];
  root.traverse(o => { if (o.name === 'fx.chargeRim') shells.push(o); });
  assert.equal(shells.length, 1, '只给实体网格叠（透明的特效件不叠）');
  assert.ok(shells[0].isSkinnedMesh && shells[0].skeleton === body.skeleton, '同骨架');
  const out = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  assert.ok(rims.bodyArcPoints(root, out) >= 2, '贴身电弧沿骨头往上');
  rims.update(1 / 60, 1);
  assert.equal(rims.rimShowing(root), true);
  rims.update(1 / 60, 3);
  assert.equal(rims.rimShowing(root), false, '没再调 crackle：电退了收起');
  root.removeFromParent();
  rims.update(1 / 60, 4);
  let left = 0;
  root.traverse(o => { if (o.name === 'fx.chargeRim') left++; });
  assert.equal(left, 0, '模型离场就把轮廓壳拿掉');
});
