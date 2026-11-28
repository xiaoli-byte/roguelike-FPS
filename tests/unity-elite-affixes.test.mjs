// M13 对照：Unity EditMode 的 EliteAffixTests.cs（登记 / 随机 / 数值）与 EncounterTests.cs 里网页有对应实现的那几条
// （站位角色的默认到场延迟、锚点加分、精英体型 ×1.25）→ node --test。
// 精英词缀：src/enemies/Affixes.ts、EliteTornado.ts ↔ Enemies/Affixes/EliteAffix_*.cs、EliteTornado.cs；模型 / 危险物 / 名额打桩，只比登记表和数。
// 站位：src/enemies/Waves.ts、src/world/WaveRunner.ts ↔ Encounters/SpawnStations.cs（网页的私有常量读源码，Unity 那边是冻结的规格）。
// Unity 一侧是 Unity 版删除前从 C# 冻结的规格：tests/fixtures/spec/elite-affixes.json、cs-consts.json。
// 只写测试，不改实现。
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { spec, tsGraph } from './unity-parity-kit.mjs';

const graph = await tsGraph({
  'enemies/Models.ts': 'export const Geo = {};\nexport const newAdditive = () => ({});\nexport const part = () => ({});\n',
  'enemies/Hazards.ts': 'export const blastPlayer = () => {};\n',
  'enemies/AttackTokens.ts': 'export const attackDirector = {};\n',
  'enemies/fx/SlashArc.ts': 'export const spawnSlashArc = () => {};\n',
  'enemies/bosses/Visuals.ts': 'export class GroundDecal {}\n',
});
after(() => graph.dispose());
const A = await graph.load('enemies/Affixes.ts');
const { TORNADO } = await graph.load('enemies/EliteTornado.ts');
const { Rng } = await graph.load('core/Rng.ts');
// WaveRunner（锚点加分）：敌人登记表打桩，单独一张图
const runnerGraph = await tsGraph({ 'enemies/Registry.ts': 'export function getEnemyDef() { return undefined; }\n' });
after(() => runnerGraph.dispose());
const W = await runnerGraph.load('world/WaveRunner.ts');
// 遭遇规格 v2（精英升格 / 小队词缀）：同一张图里的 UnitySceneAdapter；要在登记测试之前载完（after 会删临时目录）
const S = await runnerGraph.load('world/UnitySceneAdapter.ts');
const { RunRng } = await runnerGraph.load('progression/RunRng.ts');
const ts = file => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
const SPEC = spec('elite-affixes');
const K = spec('cs-consts');
/** EliteAffix_<Id>.cs 的常量 */
const affixConsts = id => K[SPEC.affixes[id].src];
const num = s => Number(String(s).replace(/[fF]$/, ''));

test('登记了四种词缀：id、名字、颜色、顺序同 Unity（RegistryHasTheFourThreeJsAffixes）', () => {
  assert.deepEqual([...A.AFFIX_IDS], SPEC.ids);
  assert.deepEqual(A.AFFIX_IDS.map(id => A.AFFIX_NAMES[id]), SPEC.names);
  for (const id of A.AFFIX_IDS) {
    const u = SPEC.affixes[id];
    assert.equal(u.id, id);
    assert.equal(u.name, A.AFFIX_NAMES[id], `${id} 名字`);
    assert.equal(u.color, A.AFFIX_COLORS[id], `${id} 颜色`);
    assert.equal(u.testColor, A.AFFIX_COLORS[id], `${id} 颜色（EliteAffixTests）`);
    assert.equal(A.isAffixId(id), true);
  }
  assert.equal(A.isAffixId('bogus'), false);
  assert.equal(A.isAffixId(null), false);
});

test('随机：没被排除的均匀，排除表里的不给，全被排除不给词缀（RollIsUniformOverTheAffixesNotExcluded）', () => {
  const rng = new Rng(7), counts = {};
  for (let i = 0; i < 3000; i++) { const id = A.rollAffix(rng, ['volatile']); counts[id] = (counts[id] ?? 0) + 1; }
  assert.equal(counts.volatile, undefined, '排除表里的不随机给');
  assert.equal(Object.keys(counts).length, 3);
  for (const [id, n] of Object.entries(counts)) assert.ok(n >= 850 && n <= 1150, `${id} 均匀（约 1000）：${n}`);
  assert.equal(A.rollAffix(rng, ['swift', 'shielded', 'volatile', 'frenzied']), null, '全被排除：不给词缀');
  const all = {};
  for (let i = 0; i < 4000; i++) { const id = A.rollAffix(rng); all[id] = (all[id] ?? 0) + 1; }
  for (const id of A.AFFIX_IDS) assert.ok(all[id] >= 850 && all[id] <= 1150, `${id}：${all[id]}`);
});

test('火药类敌人的排除表里有「爆裂」（GunpowderEnemiesNeverRollVolatileThroughTheSquadSource）', () => {
  for (const file of ['enemies/types/Bomber.ts', 'enemies/types/FireCrow.ts', 'enemies/types/Firecracker.ts'])
    assert.match(ts(file), /affixExclusions: \['volatile'\]/, file);
});

test('四种词缀的数同 Unity：迅捷 ×1.5 / ×1.5，坚盾 60% 护盾、脱战 4 s 后每秒回 22%，爆裂 4.5 m / 1 s / 26，狂暴 40% 以下 伤害 ×1.2 攻速 ×1.6 移速 ×1.35', () => {
  const src = ts('enemies/Affixes.ts');
  // EliteAffix_*.cs 的 BuffMods Mods = new(damage, rate, speed, taken)
  const { rate: swiftRate, speed: swiftSpeed } = SPEC.affixes.swift.mods;
  const swift = src.slice(src.indexOf('class SwiftAffix'), src.indexOf('class ShieldedAffix'));
  assert.equal(num(swift.match(/e\.speedMult \*= ([\d.]+);/)[1]), swiftSpeed);
  assert.equal(num(swift.match(/e\.attackRate \*= ([\d.]+);/)[1]), swiftRate);

  const sh = affixConsts('shielded');
  const shielded = src.slice(src.indexOf('class ShieldedAffix'), src.indexOf('class VolatileAffix'));
  assert.equal(num(shielded.match(/Math\.round\(e\.maxHp \* ([\d.]+)\)/)[1]), sh.ShieldFrac);
  assert.equal(num(shielded.match(/now - e\.lastHurtTime > ([\d.]+)/)[1]), sh.RegenDelay);
  assert.equal(num(shielded.match(/e\.shield \+ e\.maxShield \* ([\d.]+) \* dt/)[1]), sh.RegenRate);

  const vo = affixConsts('volatile');
  assert.deepEqual(['VOLATILE_RADIUS', 'VOLATILE_FUSE', 'VOLATILE_DAMAGE'].map(k => num(src.match(new RegExp(`const ${k} = ([\\d.]+);`))[1])), [vo.Radius, vo.Fuse, vo.BaseDamage]);

  const fr = affixConsts('frenzied');
  const { damage: frDamage, rate: frRate, speed: frSpeed } = SPEC.affixes.frenzied.mods;
  const frenzied = src.slice(src.indexOf('class FrenziedAffix'));
  assert.equal(num(frenzied.match(/e\.hp <= e\.maxHp \* ([\d.]+)/)[1]), fr.Threshold);
  assert.equal(num(frenzied.match(/e\.speedMult \*= ([\d.]+);/)[1]), frSpeed);
  assert.equal(num(frenzied.match(/e\.attackRate \*= ([\d.]+);/)[1]), frRate);
  assert.equal(num(frenzied.match(/e\.damageMult \*= ([\d.]+);/)[1]), frDamage);
});

test('迅捷的前行龙卷：前摇 / 射程 / 速度 / 半径 / 高度 / 伤害 / 冷却 / 出手距离带同 Unity', () => {
  const c = K['Enemies/Affixes/EliteTornado.cs'];
  assert.deepEqual(
    [TORNADO.windup, TORNADO.range, TORNADO.speed, TORNADO.radius, TORNADO.height, TORNADO.baseDamage, TORNADO.cooldownMin, TORNADO.cooldownMax],
    [c.Windup, c.Range, c.Speed, c.Radius, c.Height, c.BaseDamage, c.CooldownMin, c.CooldownMax]);
  // EliteAffix_Swift.cs：tornadoCooldown = Random.Range(4.5f, 6.5f)；distance < 4f || distance > 24f || |offset.y| > 4f 不出手
  assert.deepEqual([TORNADO.firstMin, TORNADO.firstMax], SPEC.swift.firstCooldown, '第一次龙卷前的冷却');
  assert.deepEqual([TORNADO.minDistance, TORNADO.maxDistance, TORNADO.maxRise], SPEC.swift.band, '出手距离带与高差上限');
});

// ───────────── 站位（EncounterTests.RolesArrivalAndAnchorBonus / BodySizeScalesWithEliteAndArt 里网页有的部分）─────────────

test('站位角色的默认到场延迟同 Unity SpawnStations.DefaultArrival：前排 0、远程 0.2、辅助 0.6、侧袭 0.85、狙击 0.9、炮手 1.2', () => {
  const web = Object.fromEntries([...ts('enemies/Waves.ts').match(/const ARRIVAL[^=]*= \{([^}]+)\}/)[1].matchAll(/(\w+): ([\d.]+)/g)].map(m => [m[1], Number(m[2])]));
  assert.deepEqual(web, { assault: 0, ...SPEC.stations.defaultArrival });
  const order = ['assault', 'ranged', 'support', 'flank', 'precision', 'artillery'].map(r => web[r]);
  assert.deepEqual(order, [...order].sort((a, b) => a - b), '前排先到、远程稍晚、侧袭与狙击再晚、炮手最后');
  // 据点（WaveRunner）的同一张表：条目 arrivalDelay < 0（Unity -1）按解析后的站位角色取默认，没写按 0
  assert.deepEqual({ ...W.DEFAULT_ARRIVAL }, web, 'WaveRunner.DEFAULT_ARRIVAL 与 Waves.ts 的 ARRIVAL 同表');
  assert.deepEqual({ ...W.DEFAULT_ARRIVAL }, { assault: 0, ...SPEC.stations.defaultArrival }, 'WaveRunner.DEFAULT_ARRIVAL 同 Unity');
  for (const role of Object.keys(web)) {
    assert.equal(W.resolveArrivalDelay(-1, role), web[role], `${role}：-1 = 角色默认`);
    assert.equal(W.resolveArrivalDelay(undefined, role), 0, `${role}：没写 = 0`);
    assert.equal(W.resolveArrivalDelay(2, role), 2, `${role}：写了照用`);
  }
});

test('锚点加分（角色对 +8 / 不对 −3、同 lane +2、高台对俯射 +3 / 其它 −1.5、Auto 不加不减）与精英体型 ×1.25 同 Unity', () => {
  const runner = ts('world/WaveRunner.ts');
  // SpawnStations.cs：角色对 / 不对、同 lane、高台对俯射 / 其它
  const web = runner.match(/if \(anchorRole !== 'auto'\) s \+= anchorRole === role \? (\d+) : (-\d+);\s*if \(anchorLane === lane\) s \+= (\d+);\s*if \(elevated\) s \+= raisedRole\(role\) \? (\d+) : (-[\d.]+);/);
  assert.deepEqual(web.slice(1).map(Number), SPEC.stations.anchorBonus);
  assert.equal(SPEC.stations.eliteBodyScale, Number(runner.match(/\(enemy\.elite \? ([\d.]+) : 1\)/)[1]));
  // 俯射角色（RaisedRole）：远程 / 狙击 / 炮手
  assert.deepEqual(['assault', 'flank', 'ranged', 'precision', 'artillery', 'support'].filter(W.raisedRole), SPEC.stations.raisedRoles);
  // EncounterTests.RolesArrivalAndAnchorBonus 的四条
  assert.equal(W.anchorBonus('ranged', 1, true, 'ranged', 1), 8 + 2 + 3, '角色 + lane + 远程上高台');
  assert.equal(W.anchorBonus('flank', 0, false, 'ranged', 1), -3, '角色不对');
  assert.equal(W.anchorBonus('auto', 1, false, 'ranged', 1), 2, 'Auto 站位不加不减');
  assert.equal(W.anchorBonus('assault', 0, true, 'assault', 1), 8 - 1.5, '正面不爱上高台');
  // 只站地面的敌人跳过高台锚点（Unity SpawnStations 同样）
  assert.match(runner, /if \(a\.elevated && groundOnly\) continue;/);
});

test('场景文档的站位角色按 Unity StationRole 读（0 = Auto，1–6 = 正面 / 侧袭 / 远程 / 狙击 / 炮手 / 辅助），条目的 Auto 按敌人定义的站位', () => {
  const role = SPEC.stations.roles;
  assert.deepEqual(role, ['auto', 'assault', 'flank', 'ranged', 'precision', 'artillery', 'support']);
  const adapter = ts('world/UnitySceneAdapter.ts');
  assert.deepEqual(JSON.parse(adapter.match(/const ROLES = (\[[^\]]+\]) as const;/)[1].replaceAll("'", '"')), role, '网页的角色表按枚举顺序，0 是 auto');
  assert.match(adapter, /return r === 'auto' \? undefined : r;/, '条目的 Auto 不写死角色');
  // WaveRunner.startWave：每条目查一次定义，站位 = 条目写的 ?? 定义的 placementRole ?? 按 id 的旧表（Unity SpawnStations.Resolve）
  assert.match(ts('world/WaveRunner.ts'), /const def = getEnemyDef\(e\.enemyId\);[\s\S]{0,200}?const placement: EnemyPlacement = e\.placement \?\? def\?\.placement \?\? defaultPlacement\(e\.enemyId\)/);
});

test('高台站位的数据：关卡文档的 encounters[].anchors 带 elevated（Unity SpawnAnchor.elevated，共 77 个），WaveRunner.anchorBonus 按它加减分', () => {
  const levels = new URL('../public/assets/levels/', import.meta.url);
  const ids = readdirSync(levels).filter(id => existsSync(new URL(`${id}/level.json`, levels)));
  const perLevel = {};
  let anchors = 0;
  for (const id of ids) {
    const doc = JSON.parse(readFileSync(new URL(`${id}/level.json`, levels), 'utf8'));
    let n = 0;
    for (const site of doc.encounters ?? []) for (const a of site.anchors ?? []) {
      anchors++;
      if (a.elevated !== undefined) assert.equal(typeof a.elevated, 'boolean', `${id}「${site.title}」的 elevated 是布尔`);
      if (a.elevated === true) n++;
    }
    if (n > 0) perLevel[id] = n;
  }
  assert.equal(anchors, 773, '站位总数同 Unity 场景（unity-final 的 SpawnAnchor 773 个）');
  assert.equal(Object.values(perLevel).reduce((s, n) => s + n, 0), 77, `高台站位 77 个：${JSON.stringify(perLevel)}`);
  // 冰原（第二章）高台最多（2-A 冰碛垄 15 个），3-4 熔流闸口一个都没有
  assert.equal(perLevel['2-A'], 15);
  assert.equal(perLevel['3-4'], undefined);
  // 高台对俯射角色 +3、其它 −1.5（同一站位、同角色同 lane）
  assert.equal(W.anchorBonus('auto', 0, true, 'artillery', 0) - W.anchorBonus('auto', 0, false, 'artillery', 0), 3);
  assert.equal(W.anchorBonus('auto', 0, true, 'flank', 0) - W.anchorBonus('auto', 0, false, 'flank', 0), -1.5);
});

// ───────────── 遭遇规格 v2：精英升格 + 小队词缀（EncounterTests 的 Promotion* / Affix*）─────────────
// 网页实现在 UnitySceneAdapter.promoteSite / resolveSquadAffixes（场景据点开打那遍调用，接线用例在 tests/scene-site-wiring.test.mjs）。
// 敌人定义取 Unity 冻结的定义表（tests/fixtures/gameplay-defs.json），随机数用网页 RunRng（同 Unity RunRng 序列）。
const UNITY_DEFS = new Map(JSON.parse(readFileSync(new URL('./fixtures/gameplay-defs.json', import.meta.url), 'utf8')).enemies
  .map(e => [e.id, { id: e.id, hp: e.hp, armor: e.armor, shield: e.shield, charger: e.charger, rank: String(e.rank).toLowerCase(), isBoss: e.rank === 'Boss', affixExclusions: e.affixExclusions }]));
const unityDef = id => UNITY_DEFS.get(id);
/** EncounterSpec.E / Wave / Of 的网页写法 */
const E = (enemyId, count, arrivalDelay) => ({ enemyId, count, ...(arrivalDelay !== undefined ? { arrivalDelay } : {}) });
const wave = (label, ...entries) => ({ label, entries });
const twoWaves = () => [wave('一', E('jerboa_blade', 3), E('scorpion_archer', 1, .5)), wave('二', E('tomb_beast', 1), E('jerboa_blade', 2))];
const total = plans => plans.reduce((s, w) => s + w.entries.reduce((t, e) => t + e.count, 0), 0);
const elites = plans => plans.reduce((s, w) => s + w.entries.filter(e => e.elite).reduce((t, e) => t + e.count, 0), 0);

test('精英升格：不加怪、先落最后一波再落倒数第二波、减到 0 的条目去掉、精英不拆侧翼、模板不动（PromotionReplacesBodiesWithoutAdding）', () => {
  const template = twoWaves();
  for (let seed = 1; seed <= 40; seed++) {
    const s = structuredClone(template);
    assert.equal(S.promoteSite(s, 2, unityDef, new RunRng(seed)), 2);
    assert.equal(total(s), total(template), '升格不加怪');
    assert.equal(elites(s), 2);
    assert.equal(elites([s[1]]), 1, '第 1 只落在最后一波');
    assert.equal(elites([s[0]]), 1, '第 2 只落在倒数第二波');
    assert.ok(!s.some(w => w.entries.some(e => e.count <= 0)), '只数减到 0 的条目要去掉');
    assert.ok(!s.some(w => w.entries.some(e => e.elite && e.holdBack)), '精英不拆侧翼');
  }
  assert.equal(elites(template), 0, '模板不被改动');
});

test('精英升格：重型优先（镇墓兽远比跳鼠先升）、同一场地先升没升过的种类（PromotionPrefersHeavyAndFreshKinds）', () => {
  let beastFirst = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const s = [wave('', E('jerboa_blade', 3), E('tomb_beast', 1))];
    S.promoteSite(s, 1, unityDef, new RunRng(seed));
    if (s[0].entries.some(e => e.elite && e.enemyId === 'tomb_beast')) beastFirst++;
  }
  assert.ok(beastFirst > 170, `镇墓兽（重型、冲锋）应远比跳鼠先升：${beastFirst}/200`);
  const two = [wave('', E('jerboa_blade', 3), E('tomb_beast', 2))];
  S.promoteSite(two, 2, unityDef, new RunRng(7));
  assert.deepEqual(two[0].entries.filter(e => e.elite).map(e => e.enemyId).sort(), ['jerboa_blade', 'tomb_beast'], '同一场地先升没升过的种类');
});

test('精英升格：未登记的不升，可升的用完就停；空编制升 0 只（PromotionSkipsUnknownAndStopsWhenNothingLeft）', () => {
  const s = [wave('', E('no_such_enemy', 4), E('fire_rat', 1))];
  assert.equal(S.promoteSite(s, 3, unityDef, new RunRng(3)), 1, '未登记的不升；可升的用完就停');
  assert.equal(total(s), 5);
  assert.equal(S.promoteSite([], 2, unityDef, new RunRng(1)), 0);
  assert.equal(S.promoteSite([wave('')], 2, unityDef, new RunRng(1)), 0);
});

test('小队词缀：条目优先 → 场地小队词缀 → 留空交给出生时随机；排除表里的跳过、首领不带（AffixOrderEntryThenSquadThenRoll / AffixRespectsExclusions）', () => {
  const resolve = (affix, squad, def = unityDef('jerboa_blade'), elite = true) => {
    const plans = [wave('', { ...E(def.id, 1), elite, ...(affix ? { affix } : {}) })];
    S.resolveSquadAffixes(plans, squad, id => (id === def.id ? def : undefined));
    return plans[0].entries[0].affix;
  };
  assert.equal(resolve('swift', 'volatile'), 'swift', '条目优先');
  assert.equal(resolve('', 'volatile'), 'volatile', '其次小队词缀');
  // Unity 这一步是 Source.Roll；网页留空，由 EnemyManager.spawn 按排除表随机（同一张登记表）
  assert.equal(resolve('', ''), undefined, '最后随机：留空');
  const bomber = { id: 'test_bomber', hp: 10, affixExclusions: ['volatile'] };
  assert.equal(resolve('volatile', 'volatile', bomber), undefined, '排除表里的词缀不给，改随机');
  assert.equal(resolve('volatile', 'swift', bomber), 'swift', '条目被排除时退到小队词缀');
  assert.equal(resolve('swift', '', { id: 'test_boss', hp: 10, rank: 'boss', isBoss: true }), undefined, '首领不带词缀');
  // 普通单位不碰（出生时 EnemyManager.spawn 只给精英词缀）
  assert.equal(resolve('', 'volatile', unityDef('jerboa_blade'), false), undefined, '普通单位不吃小队词缀');
});

// ───────────── 网页还没有的（不改实现）─────────────

// BandFor 距离带（条目 → 场地，卡住放宽）已在 WaveRunner 实现，用例在 tests/encounters.test.mjs；Promote / 小队词缀见上面
// 网页差异：条目写了词缀登记里没有的 id 时，Unity 跳到小队词缀，网页留给 EnemyManager.spawn 随机（关卡数据里没有这种写法）
test.todo('遭遇规格 v2 的编排工具（Of / Wave / E 构造、Clone / Total、FromSquads / ToSquads 旧编制互转）、炼狱小队（InfernoSquadsTests）：网页没有对应实现');
