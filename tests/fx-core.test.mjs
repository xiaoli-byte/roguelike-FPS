// M11b 第一段 · 特效内核（docs/threejs-migration.md 4.8）：照 Unity EditMode 的 FxTests / FxShotTests / FxStyleTests 改写，
// 另加预设数据、预警几何 / 节奏、预算、闪光灯池、粒子运行时、线状特效、手绘弹孔的对照。观感由 scripts/web/m11b-core-shots.mjs 实机截图验收。
// 不读 unity/：期望值照 Unity C# 抄成常量，旁边注明出自哪个文件哪一行（unity/ 以后整个删掉）。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { importTs } from './hanba-load.mjs';

const P = await importTs('../src/fx/engine/presets.ts');
const B = await importTs('../src/fx/engine/budget.ts');
const T = await importTs('../src/fx/engine/telegraph.ts');
const L = await importTs('../src/fx/engine/lights.ts');
const R = await importTs('../src/fx/engine/runtime.ts');
const TY = await importTs('../src/fx/engine/types.ts');
const Q = await importTs('../src/core/QualityTiers.ts');
const W = await importTs('../src/weapons/WeaponDefs.ts');
const THREE = await import('three');

const hex = h => P.fromHex(h);
const eqColor = (a, b, msg) => assert.ok(Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b) < 1e-6, `${msg}：${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
const lum = c => c.r * 0.3 + c.g * 0.59 + c.b * 0.11;
const get = id => P.getPreset(id);

// ───────────── FxTests ─────────────

test('FxTests.ElementColorsMatchThreeJs：元素色 / 枪火色 / 受击层色', () => {
  eqColor(P.elementColor('Fire'), hex(0xff6a1f), '火');
  eqColor(P.elementColor('Shock'), hex(0x6fd8ff), '雷');
  eqColor(P.elementColor('Corrode'), hex(0x9dff4a), '蚀');
  eqColor(P.elementColor('None'), hex(0xfff1d6), '无');
  eqColor(P.shotColor('None'), hex(0xffd9a0), '无元素枪火');
  eqColor(P.layerColor('Shield'), hex(0x7cc8ff), '护盾');
  eqColor(P.layerColor('Armor'), hex(0xffd060), '护甲');
});

test('FxTests.LayerNamesMapToSurfaces：地形层名 → 地表', () => {
  const cases = {
    TL_DesertSand: 'Sand', TL_DesertPacked: 'Sand', TL_DesertGravel: 'Stone', TL_DesertRock: 'Stone', TL_FrostIce: 'Ice', TL_FrostSnow: 'Ice',
    TL_FrostSoil: 'Sand', TL_InfernoAsh: 'Sand', TL_InfernoBasalt: 'Stone', SM_Env_DesertSandstone: 'Stone', SM_Prop_Anvil: 'Metal',
  };
  for (const [name, want] of Object.entries(cases)) assert.equal(P.surfaceOfLayer(name), want, name);
});

test('FxTests.ImpactPresetPerSurface：每种地表都有弹着点预设', () => {
  for (const k of ['Stone', 'Sand', 'Ice', 'Metal']) assert.ok(get(P.impactId(k)), `${k} 没有弹着点预设 ${P.impactId(k)}`);
});

test('FxTests.EveryLayerEmitsIntoARegisteredStyle：层发进登记过的粒子风格、包含的预设存在、贴图格不越界', () => {
  const all = P.allPresets().filter(p => !p.web);
  assert.ok(all.length >= 120, `预设 ${all.length} 条`);
  for (const p of all) {
    for (const L of p.layers) {
      const style = L.style ?? p.id;
      assert.ok(get(style)?.particle, `预设 ${p.id} 的层发进了不存在的粒子风格「${style}」`);
    }
    for (const id of p.includes ?? []) assert.ok(get(id), `预设 ${p.id} 包含了不存在的预设「${id}」`);
    if (p.particle) assert.ok(TY.FX_TEXTURE_CELL[p.particle.texture] < 4 * 8, `${p.id} 的贴图格越界`);
  }
  for (const id of ['Explosion', 'EnemyHit', 'EnemyHitCrit', 'EnemyHitShield', 'EnemyHitArmor', 'ShieldShatter', 'ArmorChip', 'Death', 'SpawnFinale', 'Abyss'])
    assert.ok(get(id), `缺预设 ${id}`);
});

test('FxTests.DecalKindsFitTheAtlas：贴花格号都在 4 × 2 图集里', () => {
  for (const [k, cell] of Object.entries(TY.FX_DECAL_CELL)) assert.ok(cell < 4 * 2, k);
  assert.equal(new Set(Object.values(TY.FX_DECAL_CELL)).size, 8);
});

test('FxTests.BudgetCutsOnlyNearTheCap：快满时才砍', () => {
  const cap = 1000;
  assert.equal(B.budgetScale(10, false, 0, cap), 10, '远低于上限时全放行');
  assert.equal(B.budgetScale(10, false, 750, cap), 10, '75% 以内全放行');
  assert.equal(B.budgetScale(10, false, 875, cap), 5, '剩一半空间砍一半');
  assert.equal(B.budgetScale(10, false, cap, cap), 0, '满了砍光');
  assert.equal(B.budgetScale(1, true, cap, cap), 1, '单颗闪光核心总是放行');
});

test('FxBudgetFollowsQualityTier：上限 / 风格倍率 / 贴花上限 / 密度跟画质档', () => {
  for (const [level, cap, k, decals, density] of [['low', 1500, 0.5, 40, 0.45], ['medium', 3000, 0.75, 80, 0.75], ['high', 5000, 1, 140, 1]]) {
    const b = new B.FxBudget(() => Q.qualityProfile(level));
    assert.deepEqual([b.particleCap, b.styleCapScale, b.decalCap, b.density], [cap, k, decals, density], level);
  }
  // 一帧里连续申请：已发的计入用量
  const b = new B.FxBudget(() => Q.QUALITY_LOW);
  b.live = 1100;
  assert.equal(b.allow(100, false, 1), 100);
  assert.equal(b.allow(200, false, 1), roundHalfEven(200 * (1500 - 1200) / 375));
  assert.ok(b.dropped > 0);
  assert.equal(b.allow(5, false, 2) > 0, true, '新的一帧重新计数');
});
const roundHalfEven = v => B.roundHalfEven(v);

// ───────────── FxShotTests ─────────────

test('FxShotTests.EveryWeaponHasAMuzzleStyle：每把枪都有枪口样式，刀没有', () => {
  for (const def of W.WEAPON_DEFS) {
    const style = P.muzzleStyleOf(def);
    if (def.kind === 'blade') assert.equal(style, 'None', `${def.id} 是刀`);
    else assert.notEqual(style, 'None', `${def.id} 没有枪口样式`);
  }
});

test('FxShotTests.MuzzleStylePerWeaponClass', () => {
  const cases = {
    shotgun: 'Shotgun', magmashot: 'Shotgun', sniper: 'Sniper', railgun: 'Railgun', smg: 'Smg', rifle: 'Rifle', revolver: 'Revolver', beam: 'Energy',
    stormpod: 'Energy', lantern: 'Energy', flamer: 'Flamer', launcher: 'Launcher', crossbow: 'Crossbow',
  };
  for (const [id, want] of Object.entries(cases)) {
    const def = W.WEAPON_DEFS.find(d => d.id === id) ?? { id };
    assert.equal(P.muzzleStyleOf(def), want, id);
  }
});

test('FxShotTests.OnlyCartridgeGunsEjectShells', () => {
  for (const def of W.WEAPON_DEFS) {
    const style = P.muzzleStyleOf(def);
    if (['Energy', 'Crossbow', 'Flamer', 'Launcher', 'Rocket', 'Railgun', 'None'].includes(style)) assert.equal(P.shellOf(def), 'None', `${def.id}（${style}）不该抛壳`);
  }
  for (const id of ['smg', 'rifle', 'burst', 'minigun', 'sniper', 'shotgun']) assert.notEqual(P.shellOf({ id }), 'None', `${id} 应该抛壳`);
});

test('FxShotTests.ViewmodelPointKeepsItsScreenPosition：枪模相机里的点换到主相机后屏幕位置不变', () => {
  const vm = { x: 0.12, y: -0.09, z: 0.6 };
  const m = P.viewmodelToMainLocal(vm, 70, 0.9);
  assert.ok(Math.abs(m.z - 0.9) < 1e-6);
  const tanV = Math.tan((P.VIEWMODEL_FOV * 0.5 * Math.PI) / 180), tanM = Math.tan((35 * Math.PI) / 180);
  assert.ok(Math.abs(m.x / (m.z * tanM) - vm.x / (vm.z * tanV)) < 1e-6);
  assert.ok(Math.abs(m.y / (m.z * tanM) - vm.y / (vm.z * tanV)) < 1e-6);
});

test('FxShotTests.ShotPresetsAreRegistered：暴击命中点不放星芒、不包含普通命中、闪光 ≤ 0.3 m', () => {
  for (const id of ['EnemyHitCrit', 'CritFlare', 'CritPip', 'CritRing', 'EnemyHitWeak', 'EnemyHit', 'EnemyHitShield', 'EnemyHitArmor']) assert.ok(get(id), `缺预设 ${id}`);
  const crit = get('EnemyHitCrit');
  assert.ok(!crit.layers.some(l => l.style === 'Flare'), 'EnemyHitCrit 不该再在命中点放星芒');
  assert.ok(!crit.includes || crit.includes.length === 0, 'EnemyHitCrit 不再包含 ×1.7 的普通命中');
  assert.ok(crit.layers.filter(l => l.style === 'Glow').every(l => l.size[1] <= 0.3), '暴击命中点的闪光不超过 0.3 m');
});

// ───────────── FxStyleTests ─────────────

test('FxStyleTests.ChapterToneKeepsSandAndShiftsFrostCoolAndInfernoPurple', () => {
  const sand = hex(0xc4a27a);
  eqColor(P.toneGround(sand, 1), sand, '第一章原样');
  eqColor(P.toneGround(sand, 5), sand, '没专门调色的章节按第一章');
  const plateau = P.toneGround(sand, 4);
  assert.ok(Math.abs(plateau.r - plateau.g) < Math.abs(sand.r - sand.g), '雪域的尘比沙寺灰');
  const frost = P.toneGround(sand, 2);
  assert.ok(frost.b > frost.r, '霜山偏冷');
  assert.ok(Math.max(frost.r, frost.g, frost.b) < 0.98, '雪雾不到纯白');
  const inferno = P.toneGround(sand, 3);
  assert.ok(lum(inferno) < lum(sand), '熔火压暗');
  assert.ok(inferno.r > inferno.g && inferno.b > inferno.g, '熔火偏紫褐');
  const rock = hex(0x6e4c34);
  assert.ok(lum(P.toneGround(rock, 2)) < lum(frost));
  assert.ok(lum(P.toneGround(rock, 3)) < lum(inferno));
});

test('FxStyleTests.ExplosionSmokeAndDebrisUseTheChapterToneAndAreNotGrey', () => {
  for (const id of ['ExplosionSmall', 'Explosion', 'ExplosionLarge']) {
    const env = get(id).layers.filter(l => ['ToonSmoke', 'ToonDust', 'Chunk'].includes(l.style));
    assert.ok(env.length > 0, `${id} 应该有烟 / 碎石`);
    for (const l of env) {
      assert.equal(l.color, 'Ground', `${id} · ${l.style}：按章节调色`);
      assert.ok(l.fixedColor.r - l.fixedColor.b > 0.12, `${id} · ${l.style}：暖色不是灰`);
    }
  }
});

test('FxStyleTests.BigFlashesAreSmallAndTinted', () => {
  for (const id of ['ExplosionSmall', 'Explosion', 'ExplosionLarge', 'RxMeltdown', 'RxThunderfire', 'RxVeinseal', 'RxCollapse', 'Abyss', 'ShieldShatter', 'ArmorChip', 'Death', 'SpawnFinale']) {
    for (const l of get(id).layers.filter(l => (l.style === 'Glow' || l.style === 'Flash') && l.count.eval(1) <= 1.5)) {
      assert.ok(l.size[1] <= 1.3, `${id}：闪光 ${l.size[1]} m 太大`);
      assert.notEqual(l.color, 'White', `${id}：闪光不用纯白`);
    }
  }
});

test('FxStyleTests.ExplosionColorsMapToTheirElement', () => {
  const C = n => P.unityColor(n);
  assert.equal(P.blastThemeOf(C('Fx.ExplosionColor')), 'Fire');
  assert.equal(P.blastThemeOf(P.elementColor('Fire')), 'Fire');
  assert.equal(P.blastThemeOf(P.elementColor('None')), 'Fire');
  assert.equal(P.blastThemeOf(hex(0xd9b27a)), 'Fire', '沙色是火（土爆）');
  assert.equal(P.blastThemeOf(hex(0xff6a1a)), 'Fire', '熔岩色是火');
  assert.equal(P.blastThemeOf(P.elementColor('Shock')), 'Shock');
  assert.equal(P.blastThemeOf(C('Fx.LightningColor')), 'Shock');
  assert.equal(P.blastThemeOf(P.elementColor('Corrode')), 'Corrode');
  assert.equal(P.blastThemeOf(P.unityColors('CombatTuning.ReactionColors')[0]), 'Gold', '焚雷的金');
  assert.equal(P.blastThemeOf(C('Fx.AbyssColor')), 'Spirit');
  assert.equal(P.blastThemeOf(hex(0x9a5cff)), 'Spirit', '碎刃的紫');
  assert.equal(P.blastThemeOf(C('FrostPalette.Ice')), 'Ice');
  assert.equal(P.blastThemeOf(C('FrostPalette.IceDeep')), 'Ice');
  assert.equal(P.blastThemeOf(hex(0xd8f6ff)), 'Ice', '淡冰蓝是冰');
});

test('FxStyleTests.ElementExplosionsHaveTheirOwnPaletteAndNoFireBits', () => {
  for (const t of ['Shock', 'Corrode', 'Gold', 'Spirit']) {
    for (const r of [1, 3, 6]) {
      const id = P.explosionId(r, t);
      const p = get(id);
      assert.ok(p, id);
      assert.ok(!p.layers.some(l => l.style === 'Cinder'), `${id}：炭渣只有火有`);
      assert.ok(!p.layers.some(l => l.style === 'Ember'), `${id}：火星换成元素自己的小件`);
      for (const l of p.layers.filter(l => ['ToonFire', 'ToonFireRise', 'ToonBurst'].includes(l.style))) eqColor(l.fixedColor, P.unityColor(`BlastPalette.Core(${t})`), `${id} · ${l.style}`);
      for (const l of p.layers.filter(l => l.style === 'ToonSmoke')) eqColor(l.fixedColor, P.unityColor(`BlastPalette.Smoke(${t})`), `${id} 烟`);
    }
  }
  assert.ok(get(P.explosionId(3, 'Shock')).layers.some(l => l.style === 'Crackle' || l.style === 'ToonCrack'), '雷爆有折线电弧');
  assert.ok(get(P.explosionId(3, 'Corrode')).layers.some(l => l.style === 'Drop'), '蚀爆有黏团');
  assert.equal(P.explosionId(3, 'Fire'), P.explosionId(3), '火沿用原来的 id');
});

test('FxStyleTests.FrostNovaIsCrystalsNotWhitePowder（预设部分；FrostBurst 冰晶网格随第二段）', () => {
  const p = get('FrostNova');
  for (const bad of ['Powder', 'FrostMist', 'Flash', 'Glow', 'StreakLight', 'Snow', 'Twinkle']) assert.ok(!p.layers.some(l => l.style === bad), `冰爆不该再有 ${bad}`);
  assert.equal(p.ring, null, '冰爆不再立白色冷环');
  assert.ok(p.layers.some(l => l.style === 'ToonRing'));
  assert.ok(p.layers.some(l => l.style === 'ToonDust'));
  for (const l of p.layers) assert.ok(l.delay + l.life[1] <= 0.65, `冰爆 · ${l.style} 拖到 ${(l.delay + l.life[1]).toFixed(2)} s`);
});

test.todo('FxStyleTests.FxShadersCompileWithoutErrors：网页着色器在浏览器里编译（实机脚本 m11b-core-shots 零报错兜底）');

// ───────────── 预设数据 / 导出器 ─────────────

test('FxScale 求值同 Unity：c + k·s^p 钳在 [min, max]，没写按 1', () => {
  const s = new P.FxScale(1, 2, 0.5, 0, 4);
  assert.equal(s.eval(4), 4 > 5 ? 4 : Math.min(4, 1 + 2 * 2));
  assert.equal(P.FxScale.UNSET.eval(123), 1);
  const imp = get('Impact');
  assert.equal(imp.layers[0].count.eval(1), 9, '反射火花 5 + 4s');
  assert.equal(imp.layers[0].speedScale.eval(4), 2, '速度按 √s');
  assert.equal(imp.scaleMin, 0.2);
  assert.equal(imp.scaleMax, 4);
});

test('Impact 预设逐字段同 Unity Presets/Impact.cs（期望值照 C# 抄成常量）', () => {
  const p = get('Impact');
  // Impact.cs 第 25 / 32 / 38 / 43 / 49 / 57 行的 style：反射火花、命中闪光、星芒、贴面闪光、尘土、碎屑
  assert.deepEqual(p.layers.map(l => l.style), ['Streak', 'Glow', 'Flare', 'Glow', 'Dust', 'Chunk']);
  // Impact.cs 第 18–19 行 ScaleMin / ScaleMax
  assert.deepEqual([p.scaleMin, p.scaleMax], [0.2, 4]);
  // Impact.cs 第 49–52 行：尘土 FxScale(0, 2, 1, 0, 4)、Cone 45°、life 0.45–0.8、Ground + 0xb4967a
  const dust = p.layers[4];
  assert.equal(dust.coneAngle, 45);
  assert.equal(dust.shape, 'Cone');
  eqColor(dust.fixedColor, hex(0xb4967a), '尘写沙寺的暖色');
  assert.equal(dust.color, 'Ground');
  assert.deepEqual(dust.life, [0.45, 0.8]);
  assert.equal(dust.count.eval(1), 2);
  assert.equal(dust.count.eval(9), 4, '钳在 max 4');
  // Impact.cs 第 59 行：碎屑 0x6e4c34
  eqColor(p.layers[5].fixedColor, hex(0x6e4c34), '碎屑');
});

test('预设数据入库（不再从 Unity 转）：124 条、抽查 Death / EnemyHitCrit 与颜色常量同 C#', () => {
  // 2026-11 从 Unity Registry<FxPreset>（Fx/Presets/*.cs 35 份）转出时共 124 条
  assert.equal(P.allPresets().length, 124);
  const death = get('Death');
  // Death.cs 第 25–74 行九层、第 19–20 行 ScaleMin / ScaleMax、第 36 行碎块 FxScale.Lin(9, 6, 50) + maxCount 50
  assert.deepEqual(death.layers.map(l => l.style), ['Glow', 'Flash', 'Chunk', 'GlowFall', 'Streak', 'ToonSmoke', 'Mote', 'ToonPop', 'ToonBurst']);
  assert.deepEqual([death.scaleMin, death.scaleMax], [0.5, 6]);
  assert.equal(death.layers[2].count.eval(1), 15);
  assert.equal(death.layers[2].count.eval(10), 50, '钳在 50');
  assert.equal(death.layers[2].maxCount, 50);
  const crit = get('EnemyHitCrit');
  // EnemyHitCrit.cs 第 26–51 行五层、第 19–20 行 0.3 / 5
  assert.deepEqual(crit.layers.map(l => l.style), ['Glow', 'Spark', 'Streak', 'Chunk', 'StreakLight']);
  assert.deepEqual([crit.scaleMin, crit.scaleMax], [0.3, 5]);
  // Fx.cs 第 21 行 ImpactColor、第 34 行 ShieldColor / ArmorColor；Fx.Shot.cs 第 200 行 CritGold
  eqColor(P.unityColor('Fx.ImpactColor'), hex(0xffc98a), 'ImpactColor');
  eqColor(P.unityColor('Fx.ShieldColor'), hex(0x7cc8ff), 'ShieldColor');
  eqColor(P.unityColor('Fx.ArmorColor'), hex(0xffd060), 'ArmorColor');
  eqColor(P.unityColor('Fx.CritGold'), hex(0xffd24a), 'CritGold');
  // 特效贴图入库在 public/assets/fx（网页只读这里）
  for (const n of ['T_FxAtlas', 'T_Fx_DecalAtlas', 'T_Fx_Blast', 'T_Fx_Glow', 'T_Fx_Line', 'T_Fx_Band', 'T_Fx_BeamFade', 'T_Fx_Muzzle', 'T_Fx_Holes', 'T_Fx_Holes_N', 'T_Fx_MuzzleSet'])
    assert.ok(existsSync(new URL(`../public/assets/fx/${n}.png`, import.meta.url)), `缺 public/assets/fx/${n}.png`);
});

test('src/fx 运行时不读 unity/ 或 unity-levels（用户 2026-11-26：不能有任何依赖 Unity 的代码）', () => {
  const dir = new URL('../src/fx/', import.meta.url);
  const files = readdirSync(dir, { recursive: true }).filter(f => /\.ts$/.test(f));
  assert.ok(files.length > 10);
  for (const f of files) {
    const src = readFileSync(new URL(f.replace(/\\/g, '/'), dir), 'utf8');
    assert.ok(!/['"`][^'"`]*(unity-levels|unity\/Assets)[^'"`]*['"`]/.test(src), `${f} 在运行时引用了 Unity 路径`);
  }
});

// ───────────── 线状特效（FxLines / Lightning） ─────────────

const LN = await importTs('../src/fx/engine/lines.ts');
const linesRig = () => {
  let frame = 1;
  const host = { camera: () => null, groundY: () => -Infinity, quality: () => Q.QUALITY_HIGH, chapter: () => 1, levelId: () => '1-1', frame: () => frame, shake: () => {} };
  const rt = new R.FxRuntime(host);
  const lights = new L.FxLightPool(4);
  return { rt, lights, lines: new LN.FxLines(rt, lights, host), next: () => frame++ };
};

test('FxLines 常量同 Unity：池 96 / 24 / 40、锯齿 8 点每 0.025 s、蚀拖尾 0.35 s、光束取消淡出 0.1 s', () => {
  // FxLines.cs 第 34 / 36 / 38–41 行；Lightning.cs 第 15 行 MaxBolts 40
  assert.deepEqual([LN.MAX_TRACERS, LN.MAX_BEAMS, LN.MAX_BOLTS], [96, 24, 40]);
  assert.deepEqual([LN.JAG_POINTS, LN.JAG_INTERVAL, LN.CORRODE_LINGER, LN.BEAM_CANCEL_FADE], [8, 0.025, 0.35, 0.1]);
});

test('FxLines.Tracer 三段寿命同 Unity（FxLines.cs 第 135–143 行）', () => {
  const base = d => Math.min(0.1, 0.06 + d * 0.0008);
  for (const d of [5, 30, 80]) {
    const b = base(d);
    const near = (a, x, m) => assert.ok(Math.abs(a - x) < 1e-9, `${m}：${a} ≠ ${x}`);
    const p = LN.tracerTiming(d, 'Plain'), f = LN.tracerTiming(d, 'Fire'), s = LN.tracerTiming(d, 'Shock'), c = LN.tracerTiming(d, 'Corrode');
    near(p.fly, b * 0.55, '弹头 55% 飞完');
    near(p.life, b, '普通');
    near(f.life, b * 1.5, '火 ×1.5');
    near(s.life, b * 1.8, '雷 ×1.8');
    near(s.headLife, b * 1.6, '雷弹头 ×1.6');
    near(c.life, Math.max(0.35, b), '蚀留 0.35 s');
  }
});

test('FxLines：弹道色认元素形状、曳光池满了挤进度最靠后的、光束同源同色每帧合并', () => {
  // Fx.TracerKindOf；网页弹道色 = 元素色（Fx.cs ElementColor：火 0xff6a1f / 雷 0x6fd8ff / 蚀 0x9dff4a）
  assert.equal(LN.tracerKindOfColor(hex(0xff6a1f)), 'Fire');
  assert.equal(LN.tracerKindOfColor(hex(0x6fd8ff)), 'Shock');
  assert.equal(LN.tracerKindOfColor(hex(0x9dff4a)), 'Corrode');
  assert.equal(LN.tracerKindOfColor(hex(0xffd9a0)), 'Plain');
  assert.equal(LN.tracerKindOf('Fire'), 'Fire');
  assert.equal(LN.tracerKindOf('None'), 'Plain');
  const { lines, next } = linesRig();
  const a = new THREE.Vector3(0, 1, 0), b = new THREE.Vector3(0, 1, 30);
  for (let i = 0; i < 120; i++) lines.tracer(a, b, hex(0xffd9a0), 0.05);
  assert.equal(lines.activeCount, 96, '曳光池上限 96');
  assert.equal(lines.tracer(a, a, hex(0xffd9a0), 0.05), lines.tracer(a, new THREE.Vector3(0, 1, 0.01), hex(0xffd9a0), 0.05), '太短的弹道不画');
  lines.clear();
  // FxLines.cs 第 401–412 行：同一发射点（0.35 m 内）、同色、上一两帧刷新过的光束合并成同一条
  const red = hex(0xff4040);
  lines.beam(a, b, red, 0.18, 0.1);
  lines.update(1 / 60);
  next();
  lines.beam(new THREE.Vector3(0.1, 1, 0), b, red, 0.18, 0.1);
  assert.equal(lines.activeCount, 1, '每帧连续调用合并');
  lines.update(1 / 60);
  next();
  lines.beam(new THREE.Vector3(2, 1, 0), b, red, 0.18, 0.1);
  assert.equal(lines.activeCount, 2, '换了发射点是另一条');
  const h = lines.beam(new THREE.Vector3(5, 1, 0), b, hex(0x40ff40), 0.18, 5);
  h.cancel();
  for (let i = 0; i < 6; i++) lines.update(0.02);
  assert.equal(lines.activeCount, 0, '取消后 0.1 s 淡完');
  // 闪电寿命 0.15–0.19 s（Lightning.cs 第 8 行）
  lines.lightning(a, b, hex(0x6fd8ff));
  lines.update(0.14);
  assert.equal(lines.activeCount, 1);
  lines.update(0.06);
  assert.equal(lines.activeCount, 0);
});

// ───────────── 手绘弹孔（FxDecals.HoleArt + SF_FxHole） ─────────────

const DC = await importTs('../src/fx/engine/decals.ts');

test('FxDecals 手绘弹孔：按地表取行、同一地表连着两发不用同一种变体、焦痕走 16–19 格、冰上没有余热', () => {
  const host = { camera: () => null, groundY: () => 0, quality: () => Q.QUALITY_HIGH, chapter: () => 1, levelId: () => '1-1', frame: () => 0, shake: () => {} };
  const rt = new R.FxRuntime(host);
  const d = new DC.FxDecals(rt, () => 140, () => 0);
  const up = new THREE.Vector3(0, 1, 0);
  const slots = () => d.sprites.filter(s => s.active).sort((x, y) => x.stamp - y.stamp);
  // FxDecals.cs 第 146–156 行：行 = 石 0 / 沙 1 / 冰 2 / 金属 3，格 = 行 × 4 + 变体；第 214–217 行 NextVariant
  let prev = -1;
  for (let i = 0; i < 40; i++) {
    d.hole(new THREE.Vector3(i, 0, 0), up, 0.2, 'Sand', 0.8);
    const s = slots().at(-1);
    assert.ok(s.hole && s.cell >= 4 && s.cell < 8, `沙地弹孔在第 1 行：${s.cell}`);
    assert.notEqual(s.cell, prev, '同一地表连着两发换变体');
    prev = s.cell;
  }
  d.hole(new THREE.Vector3(0, 0, 5), up, 0.2, 'Ice', 0.8);
  const ice = slots().at(-1);
  assert.ok(ice.cell >= 8 && ice.cell < 12);
  assert.equal(ice.heat0, 0, '冰上没有余热');
  // 第 179–180 行：焦痕 = 16 + 变体，尺寸 × 1.12，冷却 × 0.55
  d.sprite('Scorch', new THREE.Vector3(0, 0, 9), up, 1, 0.8, 16, 0, 0, 0.8);
  const sc = slots().at(-1);
  assert.ok(sc.hole && sc.cell >= 16 && sc.cell < 20, `焦痕格 ${sc.cell}`);
  assert.ok(Math.abs(sc.coolRate - 0.8 * 0.55) < 1e-9);
  assert.equal(sc.glow, 4, '焦痕的地表号 4');
  // 测试 / 没有手绘资产时退回图集格（ShadeSprite）
  d.holeArt = false;
  d.hole(new THREE.Vector3(0, 0, 12), up, 0.2, 'Stone', 0.8);
  assert.equal(slots().at(-1).hole, false);
});

test('风格的透明度曲线 / 大小随寿命同 FxSetup（关键帧插值）', () => {
  const host = { camera: () => null, groundY: () => -Infinity, quality: () => Q.QUALITY_HIGH, chapter: () => 1, levelId: () => '1-1', frame: () => 0, shake: () => {} };
  const rt = new R.FxRuntime(host);
  const flash = rt.emitter('Flash');
  assert.equal(flash.capacity, 96, 'Flash 上限 96');
  flash.emit(0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 0, -Infinity);
  rt.update(0.5);
  const geo = flash.mesh.geometry;
  const size = geo.getAttribute('iSizeRot').array[0];
  const alpha = geo.getAttribute('iColor').array[3];
  assert.ok(Math.abs(size - (1 + (3.6 - 1) * 0.5)) < 1e-5, `grow 3.6：半程 ${size}`);
  // Quadratic 关键帧 0 / 0.15 / 0.35 / 0.6 / 1：0.5 落在 0.35..0.6 之间线性插
  const k35 = (1 - 0.35) ** 2, k6 = (1 - 0.6) ** 2;
  assert.ok(Math.abs(alpha - (k35 + (k6 - k35) * ((0.5 - 0.35) / 0.25))) < 1e-5, `透明度 ${alpha}`);
  rt.update(0.6);
  assert.equal(flash.n, 0, '寿命到了收掉');
});

test('FxRuntime.Play：延迟层到点才发、取消把这一次的粒子截短到 0.08 s、低画质密度砍数量（至少 1 颗）', () => {
  let q = Q.QUALITY_HIGH;
  const host = { camera: () => null, groundY: () => 0, quality: () => q, chapter: () => 1, levelId: () => '1-1', frame: () => 0, shake: () => {} };
  const rt = new R.FxRuntime(host);
  const p = get('Explosion');
  const delayed = p.layers.filter(l => l.delay > 0);
  assert.ok(delayed.length > 0, 'Explosion 有延迟层');
  const h = rt.play(p, new THREE.Vector3(0, 1, 0), null, P.fromHex(0xff8a3a), 3);
  const before = rt.stats().live;
  rt.update(Math.max(...delayed.map(l => l.delay)) + 0.01);
  assert.ok(rt.stats().live >= before, '延迟层补发');
  h.cancel();
  rt.update(0.1);
  assert.equal(rt.stats().live, 0, '取消后 0.08 s 内收掉');
  q = Q.QUALITY_LOW;
  const rt2 = new R.FxRuntime(host);
  rt2.play(get('Impact'), new THREE.Vector3(), new THREE.Vector3(0, 1, 0), P.fromHex(0xffc98a), 0.2);
  for (const id of ['Glow', 'Flare']) assert.ok(rt2.count(id) >= 1, `低画质也至少 1 颗 ${id}`);
});

test('Fx.Burst：尘土色走烟尘粒子、快的带拉丝火花、数量够才有中心闪光', () => {
  const host = { camera: () => null, groundY: () => 0, quality: () => Q.QUALITY_HIGH, chapter: () => 1, levelId: () => '1-1', frame: () => 0, shake: () => {} };
  const rt = new R.FxRuntime(host);
  rt.burst(new THREE.Vector3(), P.fromHex(0x8c8274), 12, 6, 0.5, 0.12, 0);
  assert.equal(rt.count('Dust'), 12);
  assert.equal(rt.count('Chunk'), 4);
  rt.burst(new THREE.Vector3(), P.fromHex(0xff8a3a), 12, 6, 0.5, 0.12, 12);
  assert.equal(rt.count('GlowHeavy'), 12, '重力 > 9 → GlowHeavy');
  assert.equal(rt.count('Streak'), 4, '重力 > 9 的拉丝是 Streak');
  assert.equal(rt.count('Glow'), 1, '12 颗 ≥ 6：中心一闪');
  rt.burst(new THREE.Vector3(), P.fromHex(0xff8a3a), 3, 2, 0.5, 0.12, -2);
  assert.equal(rt.count('GlowRise'), 3);
  assert.equal(rt.count('Glow'), 1, '3 颗不加闪光');
});

// ───────────── 预警 ─────────────

const spec = o => ({ shape: 'Circle', center: { x: 0, y: 0, z: 0 }, yaw: 0, radius: 3, inner: 0, halfAngle: 0, width: 0, count: 0, ...o });

test('Telegraph.Contains：圆 / 环 / 扇 / 长条 / 辐条 / 多边形与着色器同一套几何', () => {
  const C = T.telegraphContains;
  assert.ok(C(spec({}), { x: 2.9, z: 0 }));
  assert.ok(!C(spec({}), { x: 3.1, z: 0 }));
  assert.ok(C(spec({}), { x: 3.1, z: 0 }, 0.3), '外扩 margin');
  assert.ok(!C(spec({ shape: 'Annulus', inner: 2 }), { x: 1, z: 0 }), '环内安全');
  assert.ok(C(spec({ shape: 'Annulus', inner: 2 }), { x: 2.5, z: 0 }));
  // 扇：中线朝 yaw 90°（+X），半角 30°
  assert.ok(C(spec({ shape: 'Sector', yaw: 90, halfAngle: 30 }), { x: 2, z: 0.5 }));
  assert.ok(!C(spec({ shape: 'Sector', yaw: 90, halfAngle: 30 }), { x: 0, z: 2 }));
  // 长条：从原点朝 +Z 延伸 10 m、宽 2
  assert.ok(C(spec({ shape: 'Line', radius: 10, width: 2 }), { x: 0.9, z: 9 }));
  assert.ok(!C(spec({ shape: 'Line', radius: 10, width: 2 }), { x: 1.1, z: 5 }));
  assert.ok(!C(spec({ shape: 'Line', radius: 10, width: 2 }), { x: 0, z: -0.5 }));
  // 辐条：4 条，第一条朝 +Z
  const sp = spec({ shape: 'Spokes', count: 4, radius: 5, width: 0.6, inner: 1 });
  assert.ok(C(sp, { x: 0, z: 3 }) && C(sp, { x: 3, z: 0 }) && C(sp, { x: -3, z: 0 }));
  assert.ok(!C(sp, { x: 2, z: 2 }), '辐条之间安全');
  assert.ok(!C(sp, { x: 0, z: 0.5 }), '内半径以内安全');
  // 正六边形：外接圆 3，边心距 3·cos30°
  const hexS = spec({ shape: 'Polygon', count: 6, radius: 3 });
  assert.ok(C(hexS, { x: 0, z: 3 * Math.cos(Math.PI / 6) - 0.01 }));
  assert.ok(!C(hexS, { x: 0, z: 3 * Math.cos(Math.PI / 6) + 0.05 }));
});

test('Telegraph 节奏同 Unity Step：预警线性填满、脉动变快、收尾闪 0.14 s；撤回 0.1 s 淡出；填满后撤不回', () => {
  const tg = new T.Telegraph({ surfaceY: () => 0, levelId: () => '1-1' });
  const h = tg.circle(new THREE.Vector3(), 3, 1, P.fromHex(0xff3030));
  for (let i = 0; i < 30; i++) tg.update(1 / 60);
  assert.ok(Math.abs(h.progress - 0.5) < 0.02, `半程进度 ${h.progress}`);
  assert.ok(h.pending);
  for (let i = 0; i < 31; i++) tg.update(1 / 60);
  assert.ok(!h.pending, '填满了');
  h.cancel();
  assert.ok(h.alive, '填满即视为已兑现：撤不回');
  for (let i = 0; i < 10; i++) tg.update(1 / 60);
  assert.ok(!h.alive, '收尾 0.14 s 后消失');
  const h2 = tg.circle(new THREE.Vector3(), 3, 1, P.fromHex(0xff3030));
  tg.update(0.2);
  h2.cancel();
  tg.update(0.05);
  assert.ok(h2.alive);
  tg.update(0.06);
  assert.ok(!h2.alive, '撤回 0.1 s 淡出');
  // Retime：从当前进度平滑接着走
  const h3 = tg.circle(new THREE.Vector3(), 3, 2, P.fromHex(0xff3030));
  tg.update(0.5);
  const p0 = h3.progress;
  h3.retime(0.5);
  tg.update(0.25);
  assert.ok(h3.progress > p0 && Math.abs(h3.progress - (p0 + (1 - p0) * 0.5)) < 0.02, `改时长后进度 ${h3.progress}`);
});

test('Telegraph 配色：伤害预警统一危险色（第三章品红），冲击环 / 区域用原色；DangerAt 只认危险预警', () => {
  let level = '1-2';
  const tg = new T.Telegraph({ surfaceY: () => 0, levelId: () => level });
  eqColor(T.TelegraphPalette.danger('1-2'), hex(0xff1c24), '赤红');
  eqColor(T.TelegraphPalette.danger('3-1'), hex(0xff2bd6), '火狱品红');
  const m = T.TelegraphPalette.multiplyFor(hex(0xff1c24));
  assert.ok(m.r === 1 && m.g < 0.3 && m.b < 0.3, '乘色 ≈ (1, 0.2, 0.22)');
  tg.circle(new THREE.Vector3(10, 0, 0), 3, 1, P.fromHex(0x00ff00));
  tg.ring(new THREE.Vector3(0, 0, 0), 3, 1, P.fromHex(0x00ff00));
  tg.update(0.3);
  assert.equal(tg.dangerAt(new THREE.Vector3(0, 0, 0)), -1, '冲击环不算危险');
  assert.ok(tg.dangerAt(new THREE.Vector3(10, 0, 1)) > 0.2, '危险预警读得到进度');
  level = '3-1';
  const h = tg.lane(new THREE.Vector3(0, 0, 20), new THREE.Vector3(0, 0, 30), 2, 1, P.fromHex(0x00ff00));
  assert.ok(h.alive);
});

test('Telegraph 池：上限 64，满了先挤正在淡出的', () => {
  const tg = new T.Telegraph({ surfaceY: () => Number.NaN, levelId: () => '1-1' });
  const hs = [];
  for (let i = 0; i < 64; i++) hs.push(tg.circle(new THREE.Vector3(i, 0, 0), 1, 5, P.fromHex(0xff0000)));
  hs[10].cancel();
  const extra = tg.circle(new THREE.Vector3(), 1, 5, P.fromHex(0xff0000));
  assert.ok(extra.alive);
  assert.ok(!hs[10].alive, '挤掉的是淡出中的那个');
  assert.ok(hs[0].alive, '最老的还在');
  assert.equal(tg.activeCount, 64);
});

// ───────────── 闪光灯池 ─────────────

test('FxLightPool：起亮 8% 寿命到峰值后二次衰减；满了挤最暗的；网页常驻上限 4', () => {
  const pool = new L.FxLightPool(8);
  assert.equal(pool.size, Math.min(8, L.WEB_LIGHT_CAP));
  const pos = new THREE.Vector3();
  const h = pool.flash(pos, P.fromHex(0xffffff), 4, 6, 1);
  pool.update(0.04);
  const lights = pool.group.children;
  assert.ok(Math.abs(lights[0].intensity - 4 * L.LIGHT_INTENSITY_SCALE * 0.5) < 1e-4, '0.04 s = 起亮一半');
  pool.update(0.46);
  assert.ok(Math.abs(lights[0].intensity - 4 * L.LIGHT_INTENSITY_SCALE * (0.5 * 0.5) / (0.92 * 0.92)) < 1e-3, '半程');
  for (let i = 0; i < 6; i++) pool.flash(pos, P.fromHex(0xffffff), 1 + i, 6, 1);
  assert.equal(pool.lit, pool.size);
  h.cancel();
  pool.update(0.11);
  assert.ok(!h.alive, '取消 0.1 s 熄灭');
  const low = new L.FxLightPool(Q.QUALITY_LOW.fxLights);
  assert.equal(low.size, 3, '低画质 3 盏（同 Unity）');
});
