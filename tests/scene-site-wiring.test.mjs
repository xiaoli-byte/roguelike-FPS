// 场景据点的场地级数据从关卡文档一路带到运行时（2026-11-29，接 49eeb36a 补进 level.json 的数据）：
//   · UnitySceneAdapter.fightsFor：站位新字段 → AdventureSpawnAnchor、条目 → WaveEntry（-1 原样保留）、fight.site（Unity EncounterSpec 缺省）、
//     场地中心候选点带高度；升精英（Unity EncounterSpec.Promote）+ 小队词缀（SquadAffixes.Resolve）；
//   · LevelLayout：走法过滤栖点 / 导航连接、换编制整份替换场地级字段、这一关的具名随机流；
//   · StageDirector：局部 arena 带站位新字段、刷怪区域带 site、集结时间、arena.perches、清场宝箱（LootDirector.OnSiteCleared）与路遇提示。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import * as THREE from 'three';

const threeUrl = new URL('../node_modules/three/build/three.module.js', import.meta.url).href;
const data = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
// 第一章关底三选一（src/world/desert/ch1Boss.ts）：测试里一律按旱魃
const ch1BossStub = data(`export const CH1_BOSS_MAP = '1-4'; export const CH1_BOSS_SLOT = 'boss_hanba'; export const CH1_BOSS_POOL = ['boss_hanba']; export const CH1_BOSS_NAMES = { boss_hanba: '旱魃' }; export function ch1BossFor() { return 'boss_hanba'; } export function resolveStageBoss(m, b) { return b; } export function stageTitleFor(m, t) { return t; }`);
async function ts(path, imports = {}) {
  let source = await readFile(new URL(path, import.meta.url), 'utf8');
  for (const [key, value] of Object.entries({ three: threeUrl, ...imports })) source = source.replaceAll(`'${key}'`, `'${value}'`);
  return data(stripTypeScriptTypes(source, { mode: 'transform' }));
}
const levelDoc = async id => JSON.parse(await readFile(new URL(`../public/assets/levels/${id}/level.json`, import.meta.url), 'utf8'));

// 敌人定义表（测试用）：首领 / 精英级 / 冲锋型各一种，其余普通；没登记的按 globalThis.__defaultDef 兜底（StageDirector 那几条用）
const DEFS = {
  grunt: { id: 'grunt', hp: 100 },
  brute: { id: 'brute', hp: 300, armor: 50, shield: 50 },
  tomb_beast: { id: 'tomb_beast', hp: 200, charger: true },
  qiongqi: { id: 'qiongqi', hp: 900, rank: 'elite' },
  boss_x: { id: 'boss_x', hp: 9000, isBoss: true },
  wisp: { id: 'wisp', hp: 0, affixExclusions: ['volatile'] },
};
globalThis.__siteDefs = DEFS;
const defOf = id => DEFS[id];

const encountersUrl = await ts('../src/world/WhiteboxEncounters.ts');
const economyUrl = await ts('../src/progression/Economy.ts');
const rewardScaleUrl = await ts('../src/progression/RewardScale.ts', { './Economy': economyUrl });
// 出场方式模块（stations 那一路从 CombatDirector 拆出来的 SpawnModes；拆之前没有这个文件就不映射）
const spawnModesUrl = await ts('../src/world/SpawnModes.ts').catch(() => null);
const combatDirectorUrl = await ts('../src/world/CombatDirector.ts', {
  '../enemies/Registry': data('export function getEnemyDef(id){return globalThis.__siteDefs?.[id] ?? globalThis.__defaultDef?.(id);}'),
  '../progression/RewardScale': rewardScaleUrl,
  ...(spawnModesUrl ? { './SpawnModes': spawnModesUrl } : {}),
});
const runRngUrl = await ts('../src/progression/RunRng.ts');
const stagePlanUrl = await ts('../src/progression/StagePlan.ts', { '../world/UnityStages': await ts('../src/world/UnityStages.ts'), '../world/desert/ch1Boss': ch1BossStub });
const runRouteUrl = await ts('../src/progression/RunRoute.ts', { './RunRng': runRngUrl, './StagePlan': stagePlanUrl });
const runPlanUrl = await ts('../src/progression/RunPlan.ts', { './RunRng': runRngUrl, './RunRoute': runRouteUrl, './StagePlan': stagePlanUrl, '../world/desert/ch1Boss': ch1BossStub });
const levelLayoutUrl = await ts('../src/world/LevelLayout.ts', { '../progression/RunRng': runRngUrl, '../progression/RunPlan': runPlanUrl });
const levelObjectivesUrl = await ts('../src/world/objectives/LevelObjectives.ts', {
  '../../progression/Economy': economyUrl, './SpiritAltar': await ts('../src/world/objectives/SpiritAltar.ts'),
  './data': await ts('../src/world/objectives/data.ts'),
});
const adapterUrl = await ts('../src/world/UnitySceneAdapter.ts', {
  './WhiteboxEncounters': encountersUrl, '../core/math': await ts('../src/core/math.ts'), './desert/ch1Boss': ch1BossStub,
  './CombatDirector': combatDirectorUrl, '../progression/Economy': economyUrl, './objectives/LevelObjectives': levelObjectivesUrl,
});
// 导航打桩：记下 StageDirector 交过来的场景文档
const navUrl = data('export class UnityNavigation{ setUnityDocument(doc){ this.document = doc; } }');
// 刷怪器打桩：只记下 StageDirector 交过来的参数（局部 arena、编制、第一波时间、刷怪区域）
const waveRunnerUrl = data(`export function isBossId(id) { return id.startsWith('boss_'); }
export class WaveRunner {
  constructor(ctx, arena, waves, firstAt, bossPoint, onWaveStart, region) {
    Object.assign(this, { arena, waves, firstAt, region, onWaveStart, current: -1, done: false, lastActivity: 0, waitingForSpace: false });
    (globalThis.__runners ??= []).push(this);
  }
  update() {} cancel() {}
}`);
const directorUrl = await ts('../src/world/StageDirector.ts', {
  '../player/skills/trades': await ts('../src/player/skills/trades.ts'),
  './CombatDirector': combatDirectorUrl,
  './LevelLayout': levelLayoutUrl,
  './objectives/LevelObjectives': levelObjectivesUrl,
  './ChallengeEntrance': data('export class ChallengeEntrance{constructor(){}update(){}dispose(){}}'),
  './LevelCollision': data('export function addCollision(){}'),
  './UnityNavigation': navUrl,
  './Portal': data('export class Portal{update(){}dispose(){}}'),
  './Themes': data('export function themeDef(id){return {id,name:id};}'),
  './WaveRunner': waveRunnerUrl,
  './WhiteboxEncounters': encountersUrl,
  './UnitySceneAdapter': adapterUrl,
  './UnitySceneView': data(`import * as THREE from '${threeUrl}'; export class UnitySceneView {group=new THREE.Group();update(){}dispose(){this.group.removeFromParent();}}`),
  './unityAtmosphereDressing': data(`import * as THREE from '${threeUrl}'; export class UnityAtmosphereDressing {group=new THREE.Group();update(){}dispose(){this.group.removeFromParent();}}`),
  './desert': data(`export const desertArt = () => null; export const patchDesertDocument = doc => doc; export const prepareDesertArt = async () => {}; export const desertDocument = () => null;`),
  './desert/rooms/active': data(`export const roomChallengeActive = () => false;`),
  './UnityLevelLibrary': data(`import {readFile} from 'node:fs/promises'; export const UnityLevelLibrary={scene:async id=>JSON.parse(await readFile(process.cwd()+'/public/assets/levels/'+id+'/level.json','utf8'))}; export function unityHeights(){return new Float32Array();} export function unityPoint(v){return {x:v[0],y:v[1],z:v[2]};} export async function prepareUnityScene(){}`),
});
const { unityFights, promoteSite, resolveSquadAffixes } = await import(adapterUrl);
const { applyLevelLayout, chooseLevelLayout } = await import(levelLayoutUrl);
const { RunRng } = await import(runRngUrl);
const { CombatDirector } = await import(combatDirectorUrl);
const { StageDirector } = await import(directorUrl);
const { UnityNavigation } = await import(navUrl);

// ───────────── 手写的场景文档片段 ─────────────

const entry = (enemy, count, extra = {}) => ({ enemy, count, elite: false, affix: '', role: 0, arrivalDelay: -1, lane: -1, holdBack: false, via: 0, ...extra });
const wave = (entries, extra = {}) => ({ label: '', hint: '', triggerRemaining: 0, delay: 1, entries, ...extra });
function site(extra = {}) {
  return {
    title: '甲', position: [10, 3.5, -20], triggerRadius: 20, entryDepth: 2, requireSight: true, autoTrigger: true, arenaRadius: 18,
    requires: [], anchors: [{ position: [12, 4, -18], lane: 0, role: 3 }], optional: false, roadside: false, reward: 'scroll',
    chestOffset: [0, 0, -8], difficulty: 0, waves: [wave([entry('grunt', 3)])], ...extra,
  };
}
const totals = plans => plans.reduce((n, w) => n + w.entries.reduce((m, e) => m + e.count, 0), 0);
const elites = plans => plans.flatMap(w => w.entries.filter(e => e.elite));

test('fightsFor：老文档（没有新字段）按 Unity 缺省给 site；场地中心候选点带高度；-1 到场延迟原样保留；首领场没有 site', () => {
  const doc = { encounters: [site()], bosses: [{ id: 'boss_x', position: [0, 1, 0], center: [0, 1, 0], floorY: 1, radius: 20, reward: [0, 1, 0], stronghold: false }] };
  for (const options of [{}, { live: true }]) {
    const [fight, boss] = unityFights(doc, options);
    assert.deepEqual(fight.site, {
      source: 'scene', y: 3.5, gather: .4, promote: 0, squadAffix: '', maxAlive: 10, minPlayerDistance: 10, maxPlayerDistance: 36,
      stagger: .18, armRadius: 0, reward: 'scroll', chestOffset: { x: 0, y: 0, z: -8 }, roadside: false, mirrored: true,
      triggerRadius: 20, requireSight: true, autoTrigger: true,
    }, '手写 / level.json 文档（没有 scene = Unity 导出）的坐标是镜像来的');
    assert.deepEqual(fight.points, [{ x: 10, z: -20, y: 3.5 }], '场地中心候选点带上场地的真实高度');
    assert.deepEqual(fight.anchors, [{ x: 12, y: 4, z: -18, lane: 0, role: 'ranged' }], '没有新字段的站位：和以前一样只有位置 / lane / 角色');
    assert.equal(fight.plans[0].entries[0].arrivalDelay, -1, '-1 交给 WaveRunner 按站位角色取默认');
    assert.equal(boss.site, undefined, '首领场不是 Unity EncounterSite');
  }
  const noDelay = unityFights({ encounters: [site({ waves: [wave([{ ...entry('grunt', 1), arrivalDelay: undefined }])] })], bosses: [] })[0];
  assert.equal(noDelay.plans[0].entries[0].arrivalDelay, -1, '没写到场延迟 = Unity 缺省 -1');
});

test('fightsFor：站位 / 条目 / 场地级的新字段都带到 WhiteboxFight（数组 → P2 / P3，坏值按缺省）', () => {
  const doc = { bosses: [], encounters: [site({
    gather: 1.5, promote: 0, squadAffix: null, maxAlive: 8, minPlayerDistance: 6, maxPlayerDistance: 4, stagger: .3, armRadius: 70, roadside: true, reward: '',
    anchors: [
      { position: [1, 2, 3], lane: 1, role: 2, elevated: true, spread: 3.5, mode: 5, facing: [0, 0, -2], dropFrom: [1, 9, 3], gateDoor: { scenePath: 'World/Gate', type: 'MovingPlatform' } },
      { position: [4, 5, 6], lane: 0, role: 0, elevated: false, spread: -1, mode: 9, facing: [0, 1, 0], entry: [4, 20, 26], gate: [4, 5, 9], dropFrom: [1, NaN, 3] },
    ],
    waves: [wave([
      entry('grunt', 3, { lane: 2, holdBack: true, via: 3, minPlayerDistance: -2, maxPlayerDistance: 60 }),
      entry('wisp', 1, { arrivalDelay: .5, minPlayerDistance: 4, maxPlayerDistance: 0, via: 8 }),
    ])],
  })] };
  const [fight] = unityFights(doc);
  assert.deepEqual(fight.anchors, [
    { x: 1, y: 2, z: 3, lane: 1, role: 'flank', elevated: true, spread: 3.5, mode: 5, facing: { x: 0, z: -1 }, dropFrom: { x: 1, y: 9, z: 3 }, gateDoor: 'World/Gate' },
    { x: 4, y: 5, z: 6, lane: 0, role: 'auto', spread: 0, entry: { x: 4, y: 20, z: 26 }, gate: { x: 4, y: 5, z: 9 } },
  ], '散开半径夹到 ≥ 0；越界的出场方式、竖直朝向、坏坐标都丢掉');
  const [a, b] = fight.plans[0].entries;
  assert.deepEqual([a.lane, a.holdBack, a.via, a.minPlayerDistance, a.maxPlayerDistance, a.arrivalDelay], [2, true, 3, 0, 60, -1], '条目距离带：min 夹到 ≥ 0');
  assert.deepEqual([b.via, b.minPlayerDistance, b.maxPlayerDistance, b.arrivalDelay], [undefined, undefined, undefined, .5], 'max ≤ 0 = 没写自己的距离带；via 越界不写');
  assert.deepEqual(fight.site, {
    source: 'scene', y: 3.5, gather: 1.5, promote: 0, squadAffix: '', maxAlive: 8, minPlayerDistance: 6, maxPlayerDistance: 6,
    stagger: .3, armRadius: 70, reward: '', chestOffset: { x: 0, y: 0, z: -8 }, roadside: true, mirrored: true,
    triggerRadius: 20, requireSight: true, autoTrigger: true,
  }, '空词缀（YAML null）当 ""；距离带 max ≥ min');
  assert.equal(unityFights({ ...doc, scene: 'Redo/1-1' })[0].site.mirrored, false, '第一章重做版（desert/redo 编的网页原生坐标）不镜像');
  assert.equal(unityFights({ ...doc, scene: 'plateau:4-1' })[0].site.mirrored, true, '高原 4-1 的玩法数据是 Unity 导出的');
});

test('升精英（Unity EncounterSpec.Promote）：倒数第一 / 第二波轮流、往前绕一圈；埋伏 / 精英级 / 首领 / 名册里没有的不升；总数不变', () => {
  const pick0 = { weighted: (list, weight) => { pick0.seen.push(list.map(e => [e.enemyId, weight(e)])); return list[0]; }, seen: [] };
  const plans = [
    { entries: [{ enemyId: 'grunt', count: 2, holdBack: true, lane: 1, placement: 'assault' }] },
    { entries: [{ enemyId: 'grunt', count: 1 }, { enemyId: 'brute', count: 1 }] },
    { entries: [{ enemyId: 'tomb_beast', count: 2, via: 1 }, { enemyId: 'qiongqi', count: 1 }, { enemyId: 'boss_x', count: 1 }, { enemyId: 'nobody', count: 2 }] },
  ];
  const before = totals(plans);
  assert.equal(promoteSite(plans, 3, defOf, pick0), 3);
  assert.equal(totals(plans), before, '升格不加怪');
  // k = 0：最后一波没有候选（埋伏 / 精英级 / 首领 / 查不到）→ 往前一波；k = 1：倒数第二波 → 已升过 grunt，优先没升过的 brute；k = 2：又从最后一波往前绕
  assert.deepEqual(pick0.seen.map(pool => pool.map(([id]) => id)), [['grunt', 'brute'], ['brute'], ['grunt']]);
  assert.deepEqual(pick0.seen[0].map(([, w]) => w), [100, 400], '权重 = max(1, 生命 + 护甲 + 护盾)');
  assert.deepEqual(plans[1].entries.map(e => [e.enemyId, e.count, !!e.elite]), [['grunt', 1, true], ['brute', 1, true]], '只数 ≤ 0 的条目删掉，追加一只精英副本');
  const promoted = plans[0].entries.find(e => e.elite);
  assert.deepEqual([promoted.count, promoted.holdBack, promoted.lane, promoted.placement], [1, false, 1, 'assault'], '副本：一只、不留作侧翼，其余照原条目');
  assert.equal(plans[0].entries.find(e => !e.elite).count, 1);
  assert.equal(elites([plans[2]]).length, 0, '最后一波一只都没升');

  const charger = [{ entries: [{ enemyId: 'tomb_beast', count: 2 }, { enemyId: 'wisp', count: 2 }] }];
  const weights = [];
  promoteSite(charger, 1, defOf, { weighted: (list, weight) => { weights.push(...list.map(weight)); return list[1]; } });
  assert.deepEqual(weights, [300, 1], '冲锋型 ×1.5；耐久 0 按 1');
  assert.equal(charger[0].entries.find(e => e.elite).enemyId, 'wisp', '按随机流选中的那一条');

  const none = [{ entries: [{ enemyId: 'boss_x', count: 1 }, { enemyId: 'grunt', count: 1, elite: true }] }];
  assert.equal(promoteSite(none, 2, defOf, pick0), 0, '找不到候选就停，返回实际升的只数');
  const noRng = [{ entries: [{ enemyId: 'brute', count: 2 }, { enemyId: 'grunt', count: 3 }] }];
  promoteSite(noRng, 1, defOf, null);
  assert.equal(elites(noRng)[0].enemyId, 'brute', '没有随机流 = 候选里的第一个（Unity rng == null）');
});

test('小队词缀（Unity SquadAffixes.Resolve）：条目写的 → 场地的 → 留空交给 EnemyManager 随机；排除表里的跳下一级；首领 / 普通单位不带', () => {
  const plans = [{ entries: [
    { enemyId: 'grunt', count: 1, elite: true, affix: 'swift' },
    { enemyId: 'grunt', count: 1, elite: true },
    { enemyId: 'wisp', count: 1, elite: true, affix: 'volatile' },
    { enemyId: 'boss_x', count: 1, elite: true, affix: 'swift' },
    { enemyId: 'grunt', count: 2, affix: 'shielded' },
  ] }];
  resolveSquadAffixes(plans, 'frenzied', defOf);
  assert.deepEqual(plans[0].entries.map(e => e.affix), ['swift', 'frenzied', 'frenzied', undefined, 'shielded']);
  const excluded = [{ entries: [{ enemyId: 'wisp', count: 1, elite: true }] }];
  resolveSquadAffixes(excluded, 'volatile', defOf);
  assert.equal(excluded[0].entries[0].affix, undefined, '场地词缀在排除表里 → 随机');
});

test('fightsFor 开打那一份：加量之后升精英（随机流 "encounter:" + 场地名，可复现）+ 小队词缀；建图那一份（没有敌人定义）不升', () => {
  const doc = { bosses: [], encounters: [site({ title: '岩拱门', promote: 1, squadAffix: 'volatile',
    waves: [wave([entry('grunt', 4)]), wave([entry('brute', 2), entry('grunt', 2, { via: 1 })])] })] };
  const names = [];
  const stream = name => { names.push(name); return RunRng.stream(7, `1-2/${name}`); };
  const [plain] = unityFights(doc);
  assert.equal(elites(plain.plans).length, 0, '建图那一份不升');
  const [live] = unityFights(doc, { live: true, defOf, stream });
  const [again] = unityFights(doc, { live: true, defOf, stream });
  assert.deepEqual(names, ['encounter:岩拱门', 'encounter:岩拱门']);
  assert.deepEqual(live.plans, again.plans, '同一局同一关同一场地：升哪只是定的');
  assert.equal(totals(live.plans), 6 + 3 + 3, '先加量（4 → 6、2 → 3）再升格，总数不变');
  const [elite] = elites(live.plans);
  assert.equal(elites(live.plans).length, 1);
  assert.equal(elite.enemyId, 'brute', '第一只先去最后一波；埋伏条目（via 1）不升');
  assert.equal(elite.affix, 'volatile', '升出来的精英吃场地词缀');
});

test('真数据：1-2 岩拱门 / 河口三叉的升精英跟着走法走（reverse 换编制整份替换场地级字段）', async () => {
  const doc = await levelDoc('1-2');
  const allNormal = id => ({ id, hp: 100 });
  const stream = name => RunRng.stream(11, `1-2/${name}`);
  const fights = (d) => Object.fromEntries(unityFights(d, { defOf: allNormal, stream }).map(f => [f.id, f]));
  const main = fights(applyLevelLayout(doc, 0).document);
  assert.equal(main['岩拱门'].site.promote, 1);
  assert.deepEqual(elites(main['岩拱门'].plans).map(e => e.affix), ['volatile']);
  const reverse = applyLevelLayout(doc, doc.layout.variants.findIndex(v => v.id === 'reverse'));
  const rev = fights(reverse.document);
  assert.deepEqual([rev['岩拱门'].site.promote, rev['岩拱门'].site.squadAffix], [0, '']);
  assert.equal(elites(rev['岩拱门'].plans).length, 0, '反着走时岩拱门不升');
  assert.deepEqual(elites(rev['河口三叉'].plans).map(e => e.affix), ['volatile'], '精英挪到河口三叉');
});

test('LevelLayout：栖点 / 导航连接按走法过滤（老文档不加键），换编制整份替换场地级字段，局里有这一关的具名随机流', async () => {
  const perch = (scenePath, extra = {}) => ({ position: [0, 5, 0], radius: .6, scenePath, ...extra });
  const link = scenePath => ({ start: [0, 0, 0], end: [0, 3, 2], width: 2, bidirectional: false, area: 29, costModifier: 1, scenePath });
  const doc = {
    id: 'x', spawn: { position: [0, 0, 0], forward: [0, 0, 1] }, renderers: [], colliders: [], platforms: [], water: [], activators: [],
    exits: [], caches: [], camps: [], bosses: [],
    encounters: [site({ title: 'A', gather: 1.5, promote: 1, squadAffix: 'frenzied', minPlayerDistance: 8, maxPlayerDistance: 30, stagger: .2, maxAlive: 9, armRadius: 50 })],
    perches: [perch('Markers/P1'), perch('Layout/North/P2'), perch('Layout/South/P3', { inactive: true })],
    navLinks: [link('World/Link'), link('Layout/South/Drop')],
    layout: { variants: [
      { id: 'main', title: '', weight: 1, spawn: null, exit: null, only: ['Layout/North'], hide: [], requires: [], sites: [] },
      { id: 'reverse', title: '', weight: 1, spawn: null, exit: null, only: ['Layout/South'], hide: ['Markers/P1'], requires: [],
        sites: [{ site: 'A', spec: { waves: [wave([entry('brute', 1)])], gather: .6, squadAffix: 'swift' }, reward: null }] },
    ] },
  };
  const main = applyLevelLayout(doc, 0).document;
  assert.deepEqual(main.perches.map(p => p.scenePath), ['Markers/P1', 'Layout/North/P2']);
  assert.deepEqual(main.navLinks.map(l => l.scenePath), ['World/Link']);
  assert.equal(main.encounters[0].gather, 1.5, '不换编制的走法保留场地级字段');
  const rev = applyLevelLayout(doc, 1).document;
  assert.deepEqual(rev.perches.map(p => p.scenePath), ['Layout/South/P3'], '场景里自身停用的（inactive）留给运行时跳过');
  assert.deepEqual(rev.navLinks.map(l => l.scenePath), ['World/Link', 'Layout/South/Drop']);
  const a = rev.encounters[0];
  assert.deepEqual([a.waves[0].entries[0].enemy, a.gather, a.squadAffix], ['brute', .6, 'swift']);
  for (const key of ['promote', 'minPlayerDistance', 'maxPlayerDistance', 'stagger', 'maxAlive']) assert.ok(!(key in a), `覆盖没写的 ${key} 回到缺省，不沿用基础版`);
  assert.equal(a.armRadius, 50, 'armRadius 是 EncounterSite 的字段，不在 spec 里');
  assert.equal(unityFights(rev)[0].site.promote, 0);
  assert.equal(doc.encounters[0].promote, 1, '原文档不动');

  const old = { ...doc, perches: undefined, navLinks: undefined };
  delete old.perches; delete old.navLinks;
  const applied = applyLevelLayout(old, 0).document;
  assert.ok(!('perches' in applied) && !('navLinks' in applied), '老文档没有这两段就不加键');

  const run = { seed: 42, stage: { chapter: 0, index: 1, type: 'combat', reward: 'scroll', theme: 'desert' } };
  const chosen = chooseLevelLayout(doc, run, 'main');
  const expected = RunRng.stream(42, '1-2/encounter:A');
  assert.deepEqual([chosen.stream('encounter:A').nextDouble(), chosen.stream('encounter:A').nextDouble()], [expected.nextDouble(), RunRng.stream(42, '1-2/encounter:A').nextDouble()],
    '键同 Unity RunState.Stream：「关卡代码/流名」，每次现算');
  assert.equal(chooseLevelLayout(doc, null, 'main').stream, undefined, '没有局就没有流');
  assert.equal(typeof chooseLevelLayout({ ...old, layout: null }, run).stream, 'function', '没有布局变体的图也有');
});

// ───────────── StageDirector ─────────────

function context(overrides = {}) {
  const handlers = new Map();
  const record = { toasts: [], banners: [], chests: [], sounds: [], vacuums: [] };
  // 导航是 UnityNavigation（打桩）的实例：StageDirector 会把走法过滤后的场景文档交给它
  const nav = Object.assign(new UnityNavigation(), {
    build() {}, nearestWalkable(p, out) { out.copy(p); return false; },
    findPath(_from, to, out) { out.push(to.clone()); return true; },
    isWalkable() { return true; }, randomWalkable(center, _min, _max, out) { out.copy(center); return true; },
  });
  const ctx = {
    record,
    rng: { next: () => .5, int: a => a, pick: list => list[0], weighted: list => list[0] },
    run: { seed: 5, difficulty: 1, stagesCleared: 0, essence: 0, chapter: 1, stage: { chapter: 1, index: 0, type: 'combat', reward: 'scroll', theme: 'frost', map: '2-1' } },
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), stageGroup: new THREE.Group(), game: { state: 'playing', endRun() {} },
    player: { alive: true, position: new THREE.Vector3(), yaw: 0, radius: .4, height: 1.8, invulnerableTime: 0,
      teleport(p, yaw) { this.position.copy(p); this.yaw = yaw; }, heal() {}, maxHp: () => 100 },
    world: { clear() {}, segmentBlocked() { return false; }, addHeightfield() {}, groundHeight() { return -Infinity; } },
    nav,
    interact: { add() { return () => {}; } },
    loot: { spawnChest(pos, reward) { record.chests.push({ pos: pos.clone(), reward }); }, spawnShop() { return () => {}; }, vacuum(d) { record.vacuums.push(d); } },
    ui: { toast(text, color) { record.toasts.push([text, color]); }, setBoss() {}, banner(title, sub, d) { record.banners.push([title, sub, d]); } },
    audio: { play(id) { record.sounds.push(id); } }, fx: { ring() {}, shake() {}, groundWarning() {} },
    events: { on(name, fn) { if (!handlers.has(name)) handlers.set(name, []); handlers.get(name).push(fn); },
      emit(name, payload) { for (const fn of handlers.get(name) ?? []) fn(payload); } },
    enemies: { list: [], aliveCount() { return 0; }, spawn() {}, killAll() {} },
    runPlan: { nextOptions: () => [], isFinalStage: () => false, rewardLabel: r => r, stageLabel: () => '2-1' },
    ...overrides,
  };
  return ctx;
}

/** 手搭一场场景据点（只给 siteChest / onSiteCleared / 提示用到的字段） */
function sceneFight(siteExtra = {}, extra = {}) {
  return {
    id: '冰柱林', label: '冰柱林', room: '冰柱林', final: false, optional: false, position: { x: 10, z: -20 }, facing: { x: 10, z: -19 },
    anchors: [], points: [], radius: 18, contains: () => true, entryDepth: 2, requires: [],
    plans: [{ entries: [{ enemyId: 'grunt', count: 3 }], label: '冰柱林', hint: '' }],
    site: { source: 'scene', y: 3, gather: .4, promote: 0, squadAffix: '', maxAlive: 10, minPlayerDistance: 10, maxPlayerDistance: 36, stagger: .18,
      armRadius: 0, reward: 'weapon', chestOffset: { x: -6, y: 0, z: -2 }, roadside: false, ...siteExtra },
    ...extra,
  };
}

test('清场宝箱（Unity LootDirector.OnSiteCleared）：场地位置 + 偏移，4 m 内吸到导航面，再从上方 4 m 往下 12 m 投地', () => {
  const ctx = context();
  const director = new StageDirector(ctx);
  director.stage = { chapter: 1, index: 0, type: 'combat' };
  // 导航面在 2 m 外：吸过去（x / y / z 都换）；地面在吸附点下方 1 m
  ctx.nav.nearestWalkable = (p, out) => { out.set(p.x + 1, p.y - 1, p.z + Math.sqrt(2)); return true; };
  ctx.world.groundHeight = (_x, _z, fromY) => fromY - 5;
  let chest = director.siteChest(sceneFight());
  assert.deepEqual(chest.position.toArray().map(v => +v.toFixed(4)), [5, 1, +(-22 + Math.sqrt(2)).toFixed(4)]);
  // 导航面在 5 m 外：不吸；地面低于射线够得着的范围（p.y − 8）：高度不动
  ctx.nav.nearestWalkable = (p, out) => { out.set(p.x + 5, p.y, p.z); return true; };
  ctx.world.groundHeight = (_x, _z, fromY) => fromY - 13;
  chest = director.siteChest(sceneFight());
  assert.deepEqual(chest.position.toArray(), [4, 3, -22]);
  // 没有导航网格：原点，投到地面
  ctx.nav.nearestWalkable = () => false;
  ctx.world.groundHeight = () => 1.25;
  assert.deepEqual(director.siteChest(sceneFight()).position.toArray(), [4, 1.25, -22]);
});

test('清场宝箱的档位（Unity TierOf + ApplyTier）：首领关 / 精英（编制里有精英或写了升精英）/ 普通；奖励串换成网页宝箱认得的写法', () => {
  const ctx = context();
  const director = new StageDirector(ctx);
  director.stage = { chapter: 1, index: 0, type: 'combat' };
  const chest = (siteExtra, extra) => director.siteChest(sceneFight(siteExtra, extra));
  assert.deepEqual([chest({}).tier, chest({}).reward], ['normal', 'weapon']);
  assert.deepEqual([chest({ promote: 1 }).tier, chest({ promote: 1 }).reward], ['elite', 'weapon:min=1'], '写了升精英就算精英档（EncounterSpec.ToSquads 补精英记录）');
  assert.equal(chest({}, { plans: [{ entries: [{ enemyId: 'brute', count: 1, elite: true }] }] }).tier, 'elite', '编制里有精英');
  director.stage = { chapter: 1, index: 3, type: 'boss' };
  assert.deepEqual([chest({}).tier, chest({}).reward], ['boss', 'weapon:min=4'], '首领关：第二章起保底传说');
  director.stage = { chapter: 0, index: 3, type: 'boss' };
  assert.equal(chest({}).reward, 'weapon:min=3', '首领关：第一章保底史诗');
  director.stage = { chapter: 0, index: 0, type: 'combat' };
  assert.equal(chest({ reward: '' }), null, '没有奖励（路遇）不落箱');
  assert.equal(chest({ reward: 'none' }), null);
  assert.equal(chest({ reward: 'weapon:min=2', promote: 1 }).reward, 'weapon:min=2', '关卡写死的武器参数原样');
  assert.equal(chest({ reward: 'pet:rarity=2' }).reward, 'pet:rarity=2');
  assert.equal(chest({ reward: 'scroll:min=1' }).reward, 'scroll', '秘卷按种类（网页 grant 还不认参数）');
  assert.equal(chest({ reward: 'upgrade' }).reward, 'upgrade');
  assert.equal(chest({ reward: 'mystery' }).reward, 'coins', '网页没有的退成灵石');
});

test('据点提示（Unity EncounterSite.Activate / StartWave / Clear）：路遇只一行小提示、肃清不弹横幅；普通据点横幅 + 清场宝箱', () => {
  const ctx = context();
  const director = new StageDirector(ctx);
  director.stage = { chapter: 1, index: 0, type: 'combat' };
  const road = sceneFight({ roadside: true, reward: '' }, { id: '驼铃', label: '驼铃' });
  director.announceSiteStart(road, road.plans);
  director.onSiteCleared(road, true);
  assert.deepEqual(ctx.record.toasts, [['路遇 · 驼铃', '#ffc773'], ['驼铃 · 肃清', '#ffd98c']]);
  assert.deepEqual(ctx.record.banners, [], '路遇不弹横幅');
  assert.deepEqual(ctx.record.chests, [], '路遇不落宝箱');
  assert.deepEqual(ctx.record.vacuums, [.8], '每个场地肃清都吸掉落（在看奖励之前）');
  assert.deepEqual(ctx.record.sounds, ['wave_start', 'stage_clear'], '开战当场播 wave_start（Unity EncounterSite.Activate），不等集结后的第一波');

  ctx.record.toasts.length = 0;
  const one = sceneFight({}, { plans: [{ entries: [], hint: '先打弩手' }] });
  director.announceSiteStart(one, one.plans);
  const two = sceneFight();
  const plans = [{ entries: [], hint: '小心冲锋' }, { entries: [], label: '增援', hint: '侧翼来人' }];
  director.announceSiteStart(two, plans);
  director.announceSiteStart(two, [{ entries: [] }, { entries: [] }]);
  assert.deepEqual(ctx.record.banners, [['冰柱林', '先打弩手', 2], ['冰柱林', '共 2 波 · 小心冲锋', 2], ['冰柱林', '共 2 波', 2]]);

  // 波次：第一波不另报，之后横幅「第 i / n 波 · 标题」
  ctx.record.banners.length = 0;
  director.activeWhiteboxFight = two;
  director.encounterWaves = { waves: plans };
  ctx.record.sounds.length = 0;
  const started = [];
  ctx.events.on('encounter:started', e => started.push(e));
  director.announceSiteStart(two, plans);
  assert.deepEqual(started, [{ id: '冰柱林', waves: 2 }], '开战当场报 encounter:started（战鼓的 8 s 增益从这一刻算）');
  assert.deepEqual(ctx.record.sounds, ['wave_start']);
  ctx.record.banners.length = 0;
  director.onWaveStart(0, 2, false);
  assert.deepEqual([started.length, ctx.record.sounds.length], [1, 1], '第一波不再报事件、不再播 wave_start');
  director.onWaveStart(1, 2, false);
  assert.deepEqual(ctx.record.sounds, ['wave_start', 'wave_start'], '之后每波照播（Unity StartWave index > 0）');
  assert.deepEqual(ctx.record.banners, [['第 2 / 2 波 · 增援', '侧翼来人', 2.2]]);
  assert.deepEqual(ctx.record.toasts, [], '场景据点不再弹「X · 第 i / n 波」');

  ctx.record.banners.length = 0;
  director.onSiteCleared(sceneFight({ promote: 1 }), true);
  assert.deepEqual(ctx.record.banners, [['区域肃清', undefined, 2.5]]);
  assert.deepEqual(ctx.record.chests.map(c => [c.reward, c.pos.toArray()]), [['weapon:min=1', [4, 3, -22]]]);
  assert.deepEqual(ctx.record.toasts.at(-1), ['宝箱出现了', '#ffda82']);
  ctx.record.banners.length = 0;
  director.onSiteCleared(sceneFight(), false);
  assert.deepEqual(ctx.record.banners, [], '终点战：清关横幅已经报过');
  assert.equal(ctx.record.chests.length, 2, '终点战也落自己的宝箱');

  // 白盒场地（没有 site）照旧每波一条 toast
  director.activeWhiteboxFight = { ...two, site: undefined };
  ctx.record.sounds.length = 0;
  director.onWaveStart(0, 2, false);
  assert.equal(ctx.record.toasts.at(-1)[0], '第 1 / 2 波');
  assert.deepEqual([started.length, ctx.record.sounds], [2, ['wave_start']], '白盒场地照旧在第一波报开战、播 wave_start');
});

test('真图 2-1：arena.perches、走法后的文档交给导航、开战时局部 arena 带站位新字段、刷怪区域带 site、按集结时间开第一波、升精英走战斗导演的敌人定义', async () => {
  CombatDirector.force = false; // 不加量：只数和文档对得上
  globalThis.__defaultDef = id => id.startsWith('boss_') ? { id, hp: 9000, isBoss: true } : { id, hp: 100 };
  globalThis.__runners = [];
  try {
    const ctx = context();
    const director = new StageDirector(ctx);
    await director.load({ chapter: 1, index: 0, type: 'combat', reward: 'scroll', theme: 'frost', map: '2-1' });
    const doc = director.unityDocument;
    assert.equal(ctx.nav.document, doc, '交给导航的是走法过滤后的那份文档');
    assert.equal(doc.navLinks.length, (await levelDoc('2-1')).navLinks.length);
    const perches = doc.perches.filter(p => !p.inactive);
    assert.equal(director.arena.perches.length, perches.length);
    assert.ok(director.arena.perches.length > 0);
    assert.ok(director.arena.perches[0].position instanceof THREE.Vector3);
    assert.deepEqual(director.arena.perches[0].position.toArray(), perches[0].position);

    // 升精英：冰柱林（promote 1 + frenzied）多一只精英、带场地词缀；总数不变
    const ice = director.whiteboxFights.find(f => f.id === '冰柱林');
    const source = doc.encounters.find(s => s.title === '冰柱林');
    assert.equal(ice.site.promote, 1);
    const sourceElites = source.waves.flatMap(w => w.entries.filter(e => e.elite)).length;
    assert.equal(elites(ice.plans).length, sourceElites + 1);
    assert.ok(elites(ice.plans).every(e => e.affix === 'frenzied' || source.waves.some(w => w.entries.some(s => s.elite && s.affix === e.affix))));
    assert.equal(totals(ice.plans), source.waves.reduce((n, w) => n + w.entries.reduce((m, e) => m + e.count, 0), 0));

    // 开战：站到第一个能开的据点中心
    const fight = director.whiteboxFights.find(f => f.site && !f.optional && !f.final && f.requires.length === 0);
    ctx.player.position.set(fight.position.x, fight.site.y, fight.position.z);
    director.updateWhiteboxEncounters();
    const active = director.activeWhiteboxFight;
    assert.ok(active?.site, '开了一场场景据点');
    const runner = globalThis.__runners.at(-1);
    assert.equal(runner.firstAt, active.site.gather, '第一波 = 开战 + 集结秒数');
    assert.equal(runner.region.site, active.site, '刷怪区域带上场地级参数');
    assert.equal(runner.arena.spawnPoints[0].y, active.site.y, '场地中心候选点的高度');
    const anchorSource = doc.encounters.find(s => s.title === active.id).anchors;
    assert.equal(runner.arena.spawnAnchors.length, anchorSource.length);
    for (const [i, a] of runner.arena.spawnAnchors.entries()) {
      const s = anchorSource[i];
      assert.deepEqual(a.position.toArray(), s.position);
      assert.equal(a.spread, s.spread);
      assert.equal(a.mode, s.mode);
      assert.ok(a.facing instanceof THREE.Vector3 && Math.abs(a.facing.x - s.facing[0]) < 1e-6 && a.facing.y === 0);
      for (const key of ['entry', 'dropFrom', 'gate']) {
        if (s[key]) assert.deepEqual(a[key].toArray(), s[key], key);
        else assert.equal(a[key], undefined, key);
      }
    }
    assert.equal(runner.arena.perches, director.arena.perches, '局部 arena 展开时带上栖点');
    const start = active.site.roadside ? ctx.record.toasts.at(-1)[0] : ctx.record.banners.at(-1)[0];
    assert.ok(start.includes(active.label), '开战提示');

    // 肃清：清场宝箱落在场地位置 + 偏移附近
    runner.done = true; runner.lastActivity = -10;
    director.t = 1;
    const chestsBefore = ctx.record.chests.length;
    director.updateWhiteboxEncounters();
    assert.equal(director.activeWhiteboxFight, null);
    if (active.site.reward) {
      const placed = ctx.record.chests.at(-1);
      assert.equal(ctx.record.chests.length, chestsBefore + 1);
      assert.deepEqual([placed.pos.x, placed.pos.z], [active.position.x + active.site.chestOffset.x, active.position.z + active.site.chestOffset.z]);
    } else assert.equal(ctx.record.chests.length, chestsBefore);
    director.unload();
  } finally {
    CombatDirector.force = null;
    globalThis.__defaultDef = undefined;
  }
});

// 2026-12-10：Unity 导出图（第二到第四章）一半的遭遇是「可选」——Unity 里只是「不算进关卡目标」，路遇、兽群走近照样自动开打；
// 网页原来把它们统统藏在白盒支路的隐秘入口后面（要找到入口按 F 调查才开），4-1、4-3 一场兽群都打不起来。
// 视线也照 Unity SeesSite 瞄场地的真实高度：原来瞄关卡 floorY + 1.2，起伏的开放图上那一点埋在地下，永远看不见
test('真图 2-1：可选又自动触发的据点走近就打、不建隐秘入口；不自动触发的（藏宝点守军）照旧要调查；视线瞄场地的真实高度', async () => {
  CombatDirector.force = false;
  globalThis.__defaultDef = id => id.startsWith('boss_') ? { id, hp: 9000, isBoss: true } : { id, hp: 100 };
  globalThis.__runners = [];
  try {
    const ctx = context();
    const director = new StageDirector(ctx);
    await director.load({ chapter: 1, index: 0, type: 'combat', reward: 'scroll', theme: 'frost', map: '2-1' });
    const auto = director.whiteboxFights.find(f => f.site && f.optional && f.site.autoTrigger && f.requires.length === 0);
    const guarded = director.whiteboxFights.find(f => f.site && f.optional && !f.site.autoTrigger);
    assert.ok(auto && guarded, '2-1 有可选自动的路遇、也有不自动的藏宝点守军');
    // 建了隐秘入口的房（sideRooms）
    const entranceRooms = director.sideRooms;
    assert.equal(director.challengeEntrances.length, entranceRooms.size);
    assert.equal(entranceRooms.has(auto.room), false, '路遇不建隐秘入口');
    assert.equal(entranceRooms.has(guarded.room), true, '藏宝点守军照旧有隐秘入口');
    const phase = f => director.exploration.encounters.find(e => e.id === f.id).phase;

    // 藏宝点守军：没调查，站在场地中心也不开
    ctx.player.position.set(guarded.position.x, guarded.site.y, guarded.position.z);
    director.updateWhiteboxEncounters();
    assert.equal(phase(guarded), 'undiscovered');

    // 路遇：站在触发半径一半以外、还在场地里，看得见场地中心（真实高度 + 1.2）就开；视线瞄的是 site.y + 1.2，不是 floorY
    const targets = [];
    ctx.world.segmentBlocked = (from, to) => { targets.push(to.y); return Math.abs(to.y - (auto.site.y + 1.2)) > 1e-6; };
    const r = auto.site.triggerRadius * 0.5 + 1;
    ctx.player.position.set(auto.position.x + r, auto.site.y, auto.position.z);
    assert.ok(auto.contains(ctx.player.position, auto.entryDepth), '这一点还在场地里');
    director.updateWhiteboxEncounters();
    assert.equal(phase(auto), 'active', '不用调查就开打');
    assert.ok(Math.abs(targets[0] - (auto.site.y + 1.2)) < 1e-6, `视线瞄 ${targets[0]}，该是 ${auto.site.y + 1.2}`);
    director.unload();
  } finally {
    CombatDirector.force = null;
    globalThis.__defaultDef = undefined;
  }
});

// 2026-12-10：4-1 开局 3 秒刷出满图巡游的穷奇（mechanisms/Levels.ts 的 ZheduoLevel），它一活着，导演就既不开下一场、也不让正在打的清场。
// 游荡的怪（SpawnOptions.ambient）不算进遭遇的存活数；没带标记的散兵照旧挡着。
// （2026-12-11 从 whitebox-flow 迁过来：原来借手写白盒 desert-1 当场地，现在用真图 2-1 的场景据点）
test('游荡的怪（ambient）活着也照样开打、清场；没带标记的活怪照旧挡着', async () => {
  CombatDirector.force = false;
  globalThis.__defaultDef = id => id.startsWith('boss_') ? { id, hp: 9000, isBoss: true } : { id, hp: 100 };
  globalThis.__runners = [];
  try {
    const node = { chapter: 1, index: 0, type: 'combat', reward: 'scroll', theme: 'frost', map: '2-1' };
    const roamer = { id: 'roamer', alive: true, ambient: true, isBoss: false, displayName: '穷奇', position: new THREE.Vector3(9999, 0, 9999), velocity: new THREE.Vector3(), radius: 1, def: { id: 'qiongqi' } };
    const pick = director => director.whiteboxFights.find(f => f.site && !f.optional && !f.final && f.requires.length === 0);
    const phases = director => director.exploration.encounters.map(e => e.phase);

    const ctx = context();
    const director = new StageDirector(ctx);
    await director.load(node);
    const first = pick(director);
    ctx.enemies.list.push(roamer);
    ctx.player.position.set(first.position.x, first.site.y, first.position.z);
    director.updateWhiteboxEncounters();
    const active = director.activeWhiteboxFight;
    assert.ok(active, '游荡的怪在场时遭遇照样开打');
    const phase = () => director.exploration.encounters.find(e => e.id === active.id).phase;
    assert.equal(phase(), 'active');
    // 这一场的怪死光（刷怪器报完、场上只剩游荡的怪）：清场，不等游荡的怪
    const runner = globalThis.__runners.at(-1);
    runner.done = true; runner.lastActivity = -10;
    director.t = 1;
    director.updateWhiteboxEncounters();
    assert.equal(phase(), 'cleared', '遭遇的怪死光就清场，不等游荡的怪');
    assert.equal(director.activeWhiteboxFight, null);
    assert.equal(roamer.alive, true);
    director.unload();

    // 没带标记的活怪：既不开下一场……
    const ctx2 = context();
    const director2 = new StageDirector(ctx2);
    await director2.load(node);
    const first2 = pick(director2);
    const stray = { ...roamer, ambient: false, position: roamer.position.clone() };
    ctx2.enemies.list.push(stray);
    ctx2.player.position.set(first2.position.x, first2.site.y, first2.position.z);
    director2.updateWhiteboxEncounters();
    assert.equal(director2.activeWhiteboxFight, null, '没带标记的活怪还在：不开下一场');
    assert.ok(phases(director2).every(p => p === 'undiscovered'));
    // ……开着的那一场也不清：它死了才开、才清
    stray.alive = false;
    director2.updateWhiteboxEncounters();
    const active2 = director2.activeWhiteboxFight;
    assert.ok(active2, '活怪死了就开打');
    const runner2 = globalThis.__runners.at(-1);
    runner2.done = true; runner2.lastActivity = -10;
    director2.t = 1;
    stray.alive = true;
    director2.updateWhiteboxEncounters();
    assert.equal(director2.exploration.encounters.find(e => e.id === active2.id).phase, 'active', '场上还有没带标记的活怪：不清场');
    stray.alive = false;
    director2.updateWhiteboxEncounters();
    assert.equal(director2.exploration.encounters.find(e => e.id === active2.id).phase, 'cleared');
    director2.unload();
  } finally {
    CombatDirector.force = null;
    globalThis.__defaultDef = undefined;
  }
});

test('4-1 的穷奇按游荡的怪刷（EnemyManager 把 SpawnOptions.ambient 记到敌人身上）；波次推进和商店也不数它', async () => {
  const src = (path) => readFile(new URL(`../src/${path}`, import.meta.url), 'utf8');
  assert.match(await src('world/mechanisms/Levels.ts'), /this\.roamer = ctx\.enemies\.spawn\(d\.roamerId, \{[^}]*ambient: true[^}]*\}\)/);
  assert.match(await src('enemies/EnemyManager.ts'), /if \(opts\.ambient\) e\.ambient = true;/);
  for (const path of ['world/WaveRunner.ts', 'progression/loot/Shop.ts', 'world/StageDirector.ts']) {
    const text = await src(path);
    assert.match(text, /function fightAlive\(/, path);
    assert.ok(path === 'world/StageDirector.ts' ? !/aliveCount\(\) (===|>|<=|>=) /.test(text.replace('if (ctx.enemies.aliveCount() > 0) ctx.enemies.killAll();', '')) : !/aliveCount\(\) (===|>|<=|>=|\+)/.test(text), `${path} 还有直接拿 aliveCount 判断的地方`);
  }
});

// 2026-12-10：防卡关（StageDirector.antiStuck）在开放地形上按 floorY 判高低、拉回时放在 floorY——2-2 的 floorY 是 −1.9、殿前台地在 25，
// 青鸟飞到 38 m 就被当成「出界」，每 0.5 秒拽回 floorY + 2.5 = 0.6 m，埋进台地底下，那一场永远清不掉
test('防卡关：开放地形只按掉落线判高度、拉回时用导航点的真实高度；白盒平地照旧按 floorY', () => {
  const make = (open) => {
    const ctx = context();
    ctx.nav.nearestWalkable = (p, out) => { out.set(p.x, 25, p.z); return true; };
    const director = new StageDirector(ctx);
    director.arena = { minX: -100, maxX: 100, minZ: -100, maxZ: 100, floorY: -2, killY: -60, openTerrain: open || undefined,
      center: new THREE.Vector3(), playerSpawn: new THREE.Vector3(), playerYaw: 0 };
    const bird = { alive: true, flying: true, isBoss: false, def: { id: 'qingniao', color: 0 }, position: new THREE.Vector3(10, 45, 10), velocity: new THREE.Vector3() };
    const lost = { alive: true, flying: false, isBoss: false, def: { id: 'xingxing', color: 0 }, position: new THREE.Vector3(150, 30, 10), velocity: new THREE.Vector3() };
    const roamer = { alive: true, ambient: true, flying: false, isBoss: false, def: { id: 'qiongqi', color: 0 }, position: new THREE.Vector3(0, 20, 0), velocity: new THREE.Vector3() };
    ctx.enemies.list.push(bird, lost, roamer);
    director.antiStuck();
    return { bird, lost };
  };
  const open = make(true);
  assert.deepEqual(open.bird.position.toArray(), [10, 45, 10], '开放地形：飞到 45 m 的青鸟不算出界');
  assert.equal(open.lost.position.x, 99, '出了水平边界的照样拉回');
  assert.equal(open.lost.position.y, 25.05, '拉回到导航点的真实高度（不是 floorY）');
  const flat = make(false);
  assert.equal(flat.bird.position.y, -2 + 2.5, '白盒平地：高过 floorY + 40 照旧拉回 floorY');
});

// 2026-12-10：Unity 的敌人是 NavMeshAgent、离不开导航面；网页的是刚体，会摞到导航面上方（2-1 冰柱林）、钻到台地底下（2-2 玉京殿前）
test('导航面约束：Unity 开放地形图上离开导航面 4 秒的放回导航点；第一章、打不着的、一下子离地的不管', () => {
  const run = (scene, mutate = () => {}) => {
    const ctx = context();
    ctx.nav.nearestWalkable = (p, out) => { out.set(p.x + 1, 30, p.z); return true; };
    ctx.fx.spawnEffect = () => {};
    const director = new StageDirector(ctx);
    director.arena = { minX: -100, maxX: 100, minZ: -100, maxZ: 100, floorY: 0, killY: -60, openTerrain: true,
      center: new THREE.Vector3(), playerSpawn: new THREE.Vector3(), playerYaw: 0 };
    director.unityDocument = { scene };
    const mk = (id, y, flying, extra = {}) => ({ alive: true, flying, isBoss: false, def: { id, color: 0 }, root: { visible: true },
      position: new THREE.Vector3(5, y, 5), velocity: new THREE.Vector3(1, 1, 1), hoverHeight: 6, ...extra });
    const stacked = mk('xingxing', 45, false), buried = mk('qingniao', 1, true), perched = mk('qingniao', 40, true),
      hidden = mk('feiyi', 10, false, { untargetable: true }), fine = mk('xingxing', 30.5, false);
    ctx.enemies.list.push(stacked, buried, perched, hidden, fine);
    mutate(ctx, director);
    for (let t = 0; t <= 5; t += .5) { director.t = t; director.navGuard(); }
    return { stacked, buried, perched, hidden, fine };
  };
  const u = run(undefined);
  assert.deepEqual(u.stacked.position.toArray(), [6, 30.05, 5], '摞在导航面上方 15 m 的猩猩放回导航点');
  assert.deepEqual(u.buried.position.toArray(), [6, 36, 5], '钻到导航面底下的青鸟放回导航点上方悬停高度');
  assert.equal(u.perched.position.y, 40, '飞在导航面上方的不算');
  assert.equal(u.hidden.position.y, 10, '打不着的（钻沙、出场）不管');
  assert.equal(u.fine.position.y, 30.5, '贴着导航面的不动');
  const ch1 = run('Redo/1-1');
  assert.equal(ch1.stacked.position.y, 45, '第一章（网页原生的房间）不管');
  // 一下子离地（跳扑、击飞）：3.5 秒内回到导航面就不放回
  const brief = run(undefined, (ctx, director) => {
    const nav = ctx.nav.nearestWalkable;
    let calls = 0;
    ctx.nav.nearestWalkable = (p, out) => { calls++; return nav(p, out); };
    const orig = director.navGuard.bind(director);
    director.navGuard = () => { if (director.t === 3.5) for (const e of ctx.enemies.list) if (e.def.id === 'xingxing') e.position.y = 30.2; orig(); };
  });
  assert.equal(brief.stacked.position.y, 30.2, '离地不满 4 秒又落回来：不动');
});

// 2026-12-10：2-1 冰柱林三只怪掉到低 13 m、和场地不连通的平台上；第一波剩三只、第二波要等剩一只才来——原来的残敌传送要求
// 「全刷完、只剩 ≤ 2 只」，这一场成了死局。照 Unity EncounterSite.Unstick 改成「停住了（没有排队的、不在等下一波的倒计时）」；
// 剩得多时只传送打不着的（导航上没路通到玩家、或在 45 m 外）；冰壁这类召唤物不算
test('残敌传送：停住 30 s 后传送打不着的；剩 1–2 只全传；召唤物、游荡的怪不算', () => {
  const run = (enemies, opts = {}) => {
    const ctx = context();
    ctx.fx.spawnEffect = () => {};
    ctx.nav.randomWalkable = (center, _a, _b, out) => { out.set(center.x + 8, center.y, center.z); return true; };
    ctx.nav.findPath = (from) => !from.unreachable;
    const director = new StageDirector(ctx);
    director.arena = { minX: -200, maxX: 200, minZ: -200, maxZ: 200, floorY: 0, killY: -60, openTerrain: true,
      center: new THREE.Vector3(), playerSpawn: new THREE.Vector3(), playerYaw: 0 };
    director.encounterWaves = { stalled: true, lastActivity: 0, done: false };
    director.t = 40;
    ctx.enemies.list.push(...enemies);
    director.antiStuck();
    return ctx;
  };
  const mk = (id, x, extra = {}) => { const position = new THREE.Vector3(x, 0, 0); if (extra.unreachable) position.unreachable = true;
    return { alive: true, isBoss: false, flying: false, def: { id, color: 0, coins: [3, 5], essence: 1, ...(extra.def ?? {}) }, position, velocity: new THREE.Vector3(), root: { visible: true }, ...extra }; };
  // 剩三只：一只走不到、一只 60 m 外、一只够得着；冰壁（召唤物）、穷奇（游荡）不动
  const lost = mk('xingxing', 20, { unreachable: true }), far = mk('fox_witch', 60), near = mk('lantern_jelly', 15);
  const wall = mk('fox_ice_wall', 30, { unreachable: true, def: { coins: [0, 0], essence: 0 } }), roamer = mk('qiongqi', 70, { ambient: true });
  run([lost, far, near, wall, roamer]);
  assert.equal(lost.position.x, 8, '导航上走不到的传送到玩家身边');
  assert.equal(far.position.x, 8, '45 m 外的传送');
  assert.equal(near.position.x, 15, '够得着的不动');
  assert.equal(wall.position.x, 30, '冰壁（召唤物）不算残敌');
  assert.equal(roamer.position.x, 70, '游荡的怪不动');
  // 剩两只（不算冰壁）：照 Unity 全传
  const a = mk('xingxing', 15), b = mk('xingxing', 16);
  run([a, b, mk('fox_ice_wall', 30, { def: { coins: [0, 0], essence: 0 } })]);
  assert.deepEqual([a.position.x, b.position.x], [8, 8]);
});

test('召唤物（冰壁）出现 / 消失不算战斗进展：狐巫隔几秒召一面墙，残敌「30 s 没进展」原来永远等不到', () => {
  const ctx = context();
  const director = new StageDirector(ctx);
  director.stage = { chapter: 1, index: 0, type: 'combat' };
  director.t = 50; director.lastProgress = 10;
  const wall = { alive: true, isBoss: false, def: { id: 'fox_ice_wall', coins: [0, 0], essence: 0 } };
  const mob = { alive: true, isBoss: false, def: { id: 'xingxing', coins: [3, 5], essence: 1 } };
  director.onEnemySpawned(wall); director.onEnemyKilled(wall);
  assert.equal(director.lastProgress, 10);
  director.onEnemyKilled(mob);
  assert.equal(director.lastProgress, 50);
});

test('导航面约束：落回去的导航点和玩家不连通（顺崖壁往上爬的）就放到玩家附近，不放回崖底', () => {
  const ctx = context();
  ctx.fx.spawnEffect = () => {};
  ctx.nav.nearestWalkable = (p, out) => { out.set(p.x, 30, p.z); return true; };
  ctx.nav.findPath = () => false;
  ctx.nav.randomWalkable = (center, _a, _b, out) => { out.set(center.x + 12, center.y, center.z); return true; };
  ctx.player.position.set(0, 35, 0);
  const director = new StageDirector(ctx);
  director.arena = { minX: -200, maxX: 200, minZ: -200, maxZ: 200, floorY: 0, killY: -60, openTerrain: true,
    center: new THREE.Vector3(), playerSpawn: new THREE.Vector3(), playerYaw: 0 };
  director.unityDocument = {};
  const climber = { alive: true, flying: false, isBoss: false, def: { id: 'xingxing', color: 0 }, root: { visible: true },
    position: new THREE.Vector3(40, 45, 40), velocity: new THREE.Vector3() };
  ctx.enemies.list.push(climber);
  for (let t = 0; t <= 5; t += .5) { director.t = t; director.navGuard(); }
  assert.deepEqual(climber.position.toArray(), [12, 35.05, 0]);
});
