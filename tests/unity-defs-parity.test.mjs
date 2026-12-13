import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import {
  EXCEPTIONS, ENEMY_FIELDS, HERO_FIELDS, REMOVED_WEAPONS, WEAPON_FIELDS, WEB_ONLY, compare, loadBaseline, loadWeb, splitWebWeapons, staleExceptions,
  unityKeptWeaponIds, webOnlyIds,
} from '../scripts/web/defs-parity.mjs';
import { importTs } from './hanba-load.mjs';

// M2：Unity 冻结的定义表（tests/fixtures/gameplay-defs.json，2026-11-26 起作基线）↔ 网页 TS 定义表逐字段对照。
// 字段映射、单位与缺省约定在 scripts/web/defs-parity.mjs（WEAPON_FIELDS / ENEMY_FIELDS / HERO_FIELDS），
// 有意保留的差异登记在它的 EXCEPTIONS（每条带原因）。`node scripts/web/defs-parity.mjs` 打印同一份报告。
const unity = await loadBaseline();
const web = await loadWeb();
const result = compare(unity, web);
const show = (rows) => rows.map((d) => `${d.table}/${d.id}.${d.key ?? '*'}：Unity ${JSON.stringify(d.unity)} ≠ 网页 ${JSON.stringify(d.web)}`).join('\n');

test('every Unity hero, enemy and weapon has a web definition', () => {
  assert.equal(unity.schema, 2);
  const missing = result.missing.filter((m) => !m.reason);
  assert.deepEqual(missing, [], `网页表里缺：${missing.map((m) => `${m.table}/${m.id}`).join(', ')}`);
  // 武器表顺序同 Unity（[Defs(order)] = TS WEAPON_DEFS 下标 × 10），掉落 / 商店按这个顺序列。
  // 网页原创枪（WEB_ONLY）不在 Unity 表里：去掉它们之后，顺序与 Unity 表里还留着的那些完全一致
  // （2026-11-30 用户只留 11 把，删掉的登记在 REMOVED_WEAPONS，对照脚本按整行例外放行）
  const { shared } = splitWebWeapons(unity, web);
  assert.deepEqual(shared, unityKeptWeaponIds(unity));
  assert.deepEqual(shared, ['revolver', 'smg', 'beam', 'swarm', 'flamer', 'trinity', 'demon_blade']);
  const webIds = new Set(web.weapons.WEAPON_DEFS.map((w) => w.id));
  for (const [id] of REMOVED_WEAPONS) assert.ok(!webIds.has(id), `${id} 登记为已删除，网页武器表里却还有`);
  assert.equal(REMOVED_WEAPONS.length + shared.length, unity.weapons.length, 'Unity 的 18 把 = 留下的 + 登记删除的');
});

test('web-only weapons: exactly the WEB_ONLY list, appended after the Unity rows, each with a reason', () => {
  for (const e of WEB_ONLY) assert.ok(typeof e.reason === 'string' && e.reason.length >= 10, `${e.table}/${e.id} 缺原因`);
  assert.equal(new Set(WEB_ONLY.map((e) => `${e.table}/${e.id}`)).size, WEB_ONLY.length, 'WEB_ONLY 里有重复');
  const unityIds = new Set(unity.weapons.map((w) => w.id));
  const only = webOnlyIds('weapons');
  for (const id of only) assert.ok(!unityIds.has(id), `${id} 在 Unity 表里也有：从 WEB_ONLY 删掉，改走逐字段对照`);
  // 网页多出来的 id 正好是登记的那几把（多一把没登记、少一把没删登记都红），顺序也一样
  const { extra } = splitWebWeapons(unity, web);
  assert.deepEqual(extra, only, '网页武器表里 Unity 没有的 id 要和 WEB_ONLY 一一对应');
  // 只往表尾加：Unity 表里留下来的那几把占住前面的下标（掉落 / 图鉴 / 商店的排列不变）
  const ids = web.weapons.WEAPON_DEFS.map((w) => w.id);
  const kept = unityKeptWeaponIds(unity);
  assert.deepEqual(ids.slice(0, kept.length), kept, '网页专有的武器只能排在 Unity 那些之后');
  assert.deepEqual(ids.slice(kept.length), only);
  assert.equal(new Set(ids).size, ids.length, '武器 id 不重复');
  // 目前只有武器表有网页专有行；别的表要加时先把对应的断言补上
  assert.deepEqual([...new Set(WEB_ONLY.map((e) => e.table))], ['weapons']);
});

test('楼台三位原角色保留各自身份，鼯和磐的描述匹配新技能', () => {
  const actual = ['fox', 'falcon', 'bear'].map(id => {
    const { name, title, color, description } = web.heroes[id];
    const { role, tip, tags } = web.meta[id];
    return [name, title, color, role, [...tags], description, tip];
  });
  assert.deepEqual(actual, [
    ['燎', '爆竹游侠', 0xff6a1f, '火焰爆发', ['灼烧', '范围', '爆发'],
      '丝路上最爱显摆的小熊猫游侠，斜挎一排爆竹手雷，腰挂一盏火折子灯，玩火从不怕烫。冲锋枪一路压制，燃爆雷炸开成群的敌人，再甩尾放出追踪火灵收割——火烧得越旺，燎的枪口就越致命。',
      '先用燃爆雷点燃敌群，再借余烬被动收割'],
    ['鼯', '雷鼓机关师', 0x6fd8ff, '雷电机动', ['雷殛', '聚敌', '滞空'],
      '墨家机关坊里最毛手毛脚的鼯鼠学徒，护腕线圈总在冒火花。鼯把雷鼓的引线缠上了梭子，再从屋檐一跃而下。师父还没来得及骂，整条巷子的机关就都亮了。',
      '在窄路拉起红线，再把敌人拽回线上。'],
    ['磐', '工匠武僧', 0xc9a36b, '近战坦克', ['护盾', '回复', '反震'],
      '修了一辈子山门石阶的穿山甲武僧，慢吞吞、推不动，一身鳞甲就是最好的盾。磐还管着寺里的斋堂。下山那天，他把蒸笼绑在行囊上，说路上要是碰见赶夜路的，起码有口热的。',
      '吃下热包子积蓄火候，揭锅盖时追加震荡。'],
  ]);
});

for (const [table, fields] of [['weapons', WEAPON_FIELDS], ['enemies', ENEMY_FIELDS], ['heroes', HERO_FIELDS]]) {
  test(`${table}: every mapped field equals Unity (${fields.length} columns)`, () => {
    const open = result.diffs.filter((d) => d.table === table && !d.reason);
    assert.equal(open.length, 0, `未登记的差异：\n${show(open)}`);
  });
}

test('__balance() 改用网页定义（registryBalanceData）后，平衡报告和用基线算的逐字相同', async () => {
  const B = await importTs('../src/progression/BalanceModel.ts');
  const Bosses = await importTs('../src/progression/BalanceBosses.ts');
  B.setBalanceData(unity);
  const want = Bosses.fullBalanceReport();
  // 网页侧：types/*.ts 与第四章表里的 *_DEF（游戏启动时登记进 Registry 的同一批对象）；首领没载入 = 奖励按缺省（基线里九个首领都是缺省值）
  const fromWeb = B.balanceDataFromDefs(Object.values(web.enemies));
  const ids = new Set(fromWeb.enemies.map((e) => e.id));
  assert.deepEqual(unity.enemies.filter((e) => !ids.has(e.id)).map((e) => e.id), [], '基线名册的敌人网页都有（网页多出来的旧怪编制里不用）');
  assert.ok(unity.bosses.every((b) => b.rewards.coins.join() === '60,100' && b.rewards.essence === 60), '基线首领奖励都是缺省值');
  B.setBalanceData(fromWeb);
  assert.equal(Bosses.fullBalanceReport(), want);
  B.setBalanceData(null);
});

test('exception list is minimal: every entry is still a real difference and has a reason', () => {
  for (const e of EXCEPTIONS) assert.ok(typeof e.reason === 'string' && e.reason.length >= 10, `${e.table}/${e.id}.${e.key} 缺原因`);
  assert.deepEqual(staleExceptions(result).map((e) => `${e.table}/${e.id}.${e.key}`), [], '两边已一致的例外要从 EXCEPTIONS 删掉');
});

test('effective spread follows Unity: spreadTuned verbatim, otherwise TS × 0.4 (recovery unscaled)', () => {
  const byId = Object.fromEntries(web.weapons.WEAPON_DEFS.map((w) => [w.id, w]));
  const tuned = unity.weapons.filter((u) => u.spreadTuned).map((u) => u.id).sort();
  assert.deepEqual(tuned, ['beam', 'launcher', 'revolver', 'shotgun', 'smg', 'stormpod']);
  const removed = new Set(REMOVED_WEAPONS.map(([id]) => id));
  // 整把重新设计、例外表里登记了 spreadTs 的枪（例如 2026-11-29 改成火球铳的朱雀吐息）：规则照样查，基准换成网页自己的 spreadTs / spreadTuned
  const redesigned = new Set(EXCEPTIONS.filter((e) => e.table === 'weapons' && e.key === 'spreadTs').map((e) => e.id));
  for (const u of unity.weapons) {
    if (removed.has(u.id)) continue;
    const w = byId[u.id];
    const base = redesigned.has(u.id) ? { spreadTs: w.spreadTs, spreadTuned: w.spreadTuned } : u;
    const t = base.spreadTuned;
    assert.ok(Math.abs(w.spreadHip - (t ? t.hip : base.spreadTs.hip * 0.4)) < 1e-6, `${u.id} hip`);
    assert.ok(Math.abs(w.spreadMax - (t ? t.max : base.spreadTs.max * 0.4)) < 1e-6, `${u.id} max`);
    assert.ok(Math.abs(w.spreadRecovery - (t ? t.recovery : base.spreadTs.recovery)) < 1e-9, `${u.id} recovery`);
  }
  // 运行时读的是有效值（WeaponSystem.updateSpread / fire 同 Unity WeaponController）
  assert.equal(byId.smg.spreadAim, 0.005);
});

test('weapon library constants match Unity WeaponLibrary', () => {
  // Unity 工程 Assets/Game/Scripts/Weapons/WeaponDefs.cs 第 224、227、228 行（2026-11-26 照抄冻结）：
  // RarityDamage = { 1f, 1.15f, 1.35f, 1.6f, 1.9f }、MaxUpgrade = 5、UpgradeStep = 0.12f
  assert.deepEqual([...web.weapons.RARITY_DAMAGE], [1, 1.15, 1.35, 1.6, 1.9]);
  assert.equal(web.weapons.MAX_LEVEL, 5);
  assert.equal(web.weapons.LEVEL_DAMAGE, 0.12);
  assert.equal(web.weapons.SPREAD_SCALE, 0.4);
});

test('chapter 4 roster agrees with the plateau runtime specs (FOE_SPECS)', () => {
  // 第四章的行为仍由 FOE_SPECS 驱动；名册与它的韧性 / 速度 / 体型 / 生命必须同值。
  // 穷奇名册即精英：生命 423 × 2.6 ≈ 1100、体型 1 × 1.25 = FOE_SPECS 里已经折算好的精英值。
  for (const u of unity.enemies.filter((e) => web.foeSpecs[e.id])) {
    const spec = web.foeSpecs[u.id];
    const elite = u.rank === 'Elite';
    const poise = u.poise === 'Infinity' ? Infinity : u.poise;
    assert.equal(spec.poise, poise, `${u.id} poise`);
    assert.ok(Math.abs(spec.staggerTime - u.staggerSeconds) < 1e-6, `${u.id} staggerTime`);
    assert.ok(Math.abs((spec.hitch ?? 0) - u.hitch) < 1e-6, `${u.id} hitch`);
    assert.ok(Math.abs(spec.speed - u.speed) < 1e-6, `${u.id} speed`);
    assert.ok(Math.abs(spec.scale - u.scale * (elite ? 1.25 : 1)) < 1e-6, `${u.id} scale`);
    assert.equal(spec.hp, Math.round(u.hp * (elite ? 2.6 : 1)), `${u.id} hp`);
  }
});

test('def-driven behaviour: roster elites always spawn elite, affix exclusions come from the definition', async () => {
  const manager = await readFile(new URL('../src/enemies/EnemyManager.ts', import.meta.url), 'utf8');
  assert.match(manager, /const elite = !!opts\.elite \|\| entry\.def\.rank === 'elite';/);
  // Unity EliteAffixes.Resolve：写死的词缀也要过排除表，否则从没被排除的里随机
  assert.match(manager, /const ex = entry\.def\.affixExclusions;/);
  assert.match(manager, /isAffixId\(opts\.affix\) && !ex\?\.includes\(opts\.affix\) \? opts\.affix : rollAffix\(this\.ctx\.rng, ex\)/);
  assert.equal(web.enemies.qiongqi.rank, 'elite');

  const threeUrl = new URL('../node_modules/three/build/three.module.js', import.meta.url).href;
  const dataModule = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
  const tsModule = async (path, imports = {}) => {
    let source = await readFile(new URL(path, import.meta.url), 'utf8');
    for (const [key, value] of Object.entries({ three: threeUrl, ...imports })) source = source.replaceAll(`'${key}'`, `'${value}'`);
    return dataModule(stripTypeScriptTypes(source, { mode: 'transform' }));
  };
  const mathUrl = await tsModule('../src/core/math.ts');
  const { rollAffix, AFFIX_IDS } = await import(await tsModule('../src/enemies/Affixes.ts', { './AttackTokens': await tsModule('../src/enemies/AttackTokens.ts'), './EliteTornado': await tsModule('../src/enemies/EliteTornado.ts'), './fx/SlashArc': await tsModule('../src/enemies/fx/SlashArc.ts'), './bosses/Visuals': await tsModule('../src/enemies/bosses/Visuals.ts'), 
    './Models': await tsModule('../src/enemies/Models.ts', { '../core/math': mathUrl }),
    './Hazards': await tsModule('../src/enemies/Hazards.ts', { '../core/math': mathUrl }),
  }));
  let i = 0;
  const rng = { pick: (list) => list[i++ % list.length] };
  for (const id of ['firecracker', 'fire_crow', 'aoyin', 'manman', 'liangu', 'dijiang']) {
    const exclude = web.enemies[id].affixExclusions;
    assert.ok(exclude.length > 0, id);
    for (let n = 0; n < 12; n++) assert.ok(!exclude.includes(rollAffix(rng, exclude)), id);
  }
  const seen = new Set();
  for (let n = 0; n < 8; n++) seen.add(rollAffix(rng));
  assert.deepEqual([...seen].sort(), [...AFFIX_IDS].sort());
});
