import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import * as THREE from 'three';
import { levelManifest } from './level-catalog.mjs';

const threeUrl = new URL('../node_modules/three/build/three.module.js', import.meta.url).href;
const data = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
// 第一章关底三选一（src/world/desert/ch1Boss.ts）：测试里一律按旱魃
const ch1BossStub = data(`export const CH1_BOSS_MAP = '1-4'; export const CH1_BOSS_SLOT = 'boss_hanba'; export const CH1_BOSS_POOL = ['boss_hanba']; export const CH1_BOSS_NAMES = { boss_hanba: '旱魃' }; export function ch1BossFor() { return 'boss_hanba'; } export function resolveStageBoss(m, b) { return b; } export function stageTitleFor(m, t) { return t; }`);
async function ts(path, imports = {}) {
  let source = await readFile(new URL(path, import.meta.url), 'utf8');
  for (const [key, value] of Object.entries({ three: threeUrl, ...imports })) source = source.replaceAll(`'${key}'`, `'${value}'`);
  return data(stripTypeScriptTypes(source, { mode: 'transform' }));
}
const rngUrl = await ts('../src/core/Rng.ts');
const encountersUrl = await ts('../src/world/WhiteboxEncounters.ts');
// 局流程 / 导演的真模块（敌人定义表留空：怪物表为空，导演不刷怪，只验证能随场景建起来）
const economyUrl = await ts('../src/progression/Economy.ts');
const rewardScaleUrl = await ts('../src/progression/RewardScale.ts', { './Economy': economyUrl });
const combatDirectorUrl = await ts('../src/world/CombatDirector.ts', {
  '../enemies/Registry': data('export function getEnemyDef(){return undefined;}'), '../progression/RewardScale': rewardScaleUrl,
  './SpawnModes': await ts('../src/world/SpawnModes.ts'),
});
const runRngUrl = await ts('../src/progression/RunRng.ts');
const stagePlanUrl = await ts('../src/progression/StagePlan.ts', { '../world/UnityStages': await ts('../src/world/UnityStages.ts'), '../world/desert/ch1Boss': ch1BossStub });
const runRouteUrl = await ts('../src/progression/RunRoute.ts', { './RunRng': runRngUrl, './StagePlan': stagePlanUrl });
const runPlanUrl = await ts('../src/progression/RunPlan.ts', { './RunRng': runRngUrl, './RunRoute': runRouteUrl, './StagePlan': stagePlanUrl, '../world/desert/ch1Boss': ch1BossStub });
const levelLayoutUrl = await ts('../src/world/LevelLayout.ts', { '../progression/RunRng': runRngUrl, '../progression/RunPlan': runPlanUrl });
// 关卡目标（灵火坛 / 据点首领，M6 三领主）：真模块 + 真表（src/world/objectives/data.ts）→ 4-1 / 4-3 走灵火坛目标，其余关照旧终点战清关
const levelObjectivesUrl = await ts('../src/world/objectives/LevelObjectives.ts', {
  '../../progression/Economy': economyUrl, './SpiritAltar': await ts('../src/world/objectives/SpiritAltar.ts'),
  './data': await ts('../src/world/objectives/data.ts'),
});
// 关卡库打桩：按图号读 public/assets/levels 里的场景文档（导出成变量：「没有场景文档」那一条要换掉 scene）
const libraryUrl = data(`import {readFile} from 'node:fs/promises'; export const UnityLevelLibrary={scene:async id=>JSON.parse(await readFile(process.cwd()+'/public/assets/levels/'+id+'/level.json','utf8'))}; export function unityHeights(){return new Float32Array();} export function unityPoint(v){return {x:v[0],y:v[1],z:v[2]};} export async function prepareUnityScene(){}`);
const directorUrl = await ts('../src/world/StageDirector.ts', {
  '../player/skills/trades': await ts('../src/player/skills/trades.ts'),
  './CombatDirector': combatDirectorUrl,
  './LevelLayout': levelLayoutUrl,
  './objectives/LevelObjectives': levelObjectivesUrl,
  './ChallengeEntrance': data('export class ChallengeEntrance{constructor(){}update(){}dispose(){}}'),
  './LevelCollision': data('export function addCollision(){}'),
  './UnityNavigation': data('export class UnityNavigation{}'),
  './Portal': data('export class Portal{update(){}dispose(){}}'),
  './Themes': data('export function themeDef(id){return {id,name:id};}'),
  './WaveRunner': data('export class WaveRunner{} export function isBossId(){return true;}'),
  './WhiteboxEncounters': encountersUrl,
  './UnitySceneData': data('export const UNITY_SCENE_DATA={};'),
  './UnitySceneAdapter': await ts('../src/world/UnitySceneAdapter.ts', {
    './WhiteboxEncounters': encountersUrl, '../core/math': await ts('../src/core/math.ts'), './desert/ch1Boss': ch1BossStub,
    './CombatDirector': combatDirectorUrl, '../progression/Economy': economyUrl, './objectives/LevelObjectives': levelObjectivesUrl,
  }),
  './UnitySceneView': data(`import * as THREE from '${threeUrl}'; export class UnitySceneView {group=new THREE.Group();update(){}dispose(){this.group.removeFromParent();}}`),
  './unityAtmosphereDressing': data(`import * as THREE from '${threeUrl}'; export class UnityAtmosphereDressing {group=new THREE.Group();update(){}dispose(){this.group.removeFromParent();}}`),
  // 第一章美术重建层（src/world/desert/）：测试里不改文档
  './desert': data(`export const desertArt = () => null; export const patchDesertDocument = doc => doc; export const prepareDesertArt = async () => {}; export const desertDocument = () => null;`),
  './desert/rooms/active': data(`export const roomChallengeActive = () => false;`),
  './UnityLevelLibrary': libraryUrl,
});
const { StageDirector } = await import(directorUrl);
const { UnityLevelLibrary } = await import(libraryUrl);
const { Rng } = await import(rngUrl);
const manifest = await levelManifest();

function context() {
  const handlers = new Map();
  return {
    rng: new Rng(1234), run: { seed: 1, difficulty: 1, stagesCleared: 0, essence: 0 },
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), stageGroup: new THREE.Group(), game: { state: 'playing', endRun() {} },
    player: { alive: true, position: new THREE.Vector3(), yaw: 0, radius: .4, height: 1.8,
      teleport(p, yaw) { this.position.copy(p); this.yaw = yaw; }, heal() {} },
    world: { clear() {}, segmentBlocked() { return false; }, addHeightfield() {} },
    nav: { build() {}, nearestWalkable(p, out) { out.copy(p); return false; },
      findPath(_from, to, out) { out.push(to.clone()); return true; },
      isWalkable() { return true; }, randomWalkable(center, _min, _max, out) { out.copy(center); return true; } },
    interact: { add() { return () => {}; } }, loot: { spawnChest() {}, spawnShop() {} },
    ui: { toast() {}, setBoss() {}, banner() {} }, audio: { play() {} }, fx: { ring() {}, shake() {}, groundWarning() {} },
    events: { on(name, fn) { if (!handlers.has(name)) handlers.set(name, []); handlers.get(name).push(fn); },
      emit(name, payload) { for (const fn of handlers.get(name) ?? []) fn(payload); } },
    enemies: { list: [], aliveCount() { return 0; }, spawn() {}, killAll() {} },
    runPlan: { nextOptions: () => [], isFinalStage: () => false, rewardLabel: r => r, stageLabel: () => '1-1' },
  };
}

for (const stage of manifest.stages.filter(stage => stage.available)) test(`${stage.id}: Unity scene initializes in StageDirector`, async () => {
  const ctx = context();
  const director = new StageDirector(ctx);
  await director.load({ chapter: stage.chapter - 1, index: stage.index, type: stage.kind, reward: stage.reward, theme: 'desert', map: stage.id });
  assert.ok(director.arena);
  assert.ok(director.whitebox);
  // 藏宝点的奖励串（Unity RewardRegistry）：带参数的武器奖励原样交给 LootSystem.grant（weapon:min=1 不再退成金币），强化照旧是强化，
  // 灵兽封印（M9 灵宠）原样，网页没有的退成灵石
  const doc = JSON.parse(await readFile(new URL(`../public/assets/levels/${stage.id}/level.json`, import.meta.url), 'utf8'));
  const want = doc.caches.map(c => (c.reward.startsWith('weapon') || c.reward.split(':')[0] === 'pet' ? c.reward : ['scroll', 'heal', 'upgrade'].includes(c.reward.split(':')[0]) ? c.reward.split(':')[0] : 'coins'));
  assert.deepEqual(director.whitebox.plan.rewards.map(r => r.reward), want, `${stage.id}：藏宝点奖励`);
  // 关卡目标（src/world/objectives/data.ts）：4-1 / 4-3 走灵火坛 N 选 M、没有终点战（清关交给目标），4-1 的三领主是据点战；其余关照旧终点战清关
  const objective = director.levelObjective;
  const finals = director.whiteboxFights.filter(f => f.final).map(f => f.id);
  if (stage.id === '4-1' || stage.id === '4-3') {
    assert.ok(objective, `${stage.id}：走关卡目标`);
    assert.equal(objective.needed, 3, `${stage.id}：点亮 3 座`);
    assert.equal(objective.altars.length, stage.id === '4-1' ? 6 : 5, `${stage.id}：灵火坛座数`);
    assert.equal(objective.describe(), `点亮灵火 0/3（共 ${objective.altars.length} 处，任选）`);
    assert.deepEqual(finals, [], `${stage.id}：没有终点战`);
  } else {
    assert.equal(objective, null, `${stage.id}：不走关卡目标`);
    assert.ok(finals.length > 0, `${stage.id}：终点战清关`);
  }
  if (stage.id === '4-1') {
    const lords = director.whiteboxFights.filter(f => f.id.startsWith('boss:')).map(f => f.label);
    assert.equal(lords.length, 3, '4-1：三个据点领主');
  }
  director.unload();
});

// 2026-12-11：手写白盒 / 程序化地图的兜底拆掉了。每一关都要有场景文档；没有的图 load 直接报错（Game.loadStage 接住后回主菜单），不搭半截关卡
test('没有场景文档的图：load 明确报错，什么都不搭', async () => {
  const ctx = context();
  const director = new StageDirector(ctx);
  const scene = UnityLevelLibrary.scene;
  try {
    // 场景清单里没有这张图（UnityLevelLibrary.scene 给 null）
    UnityLevelLibrary.scene = async () => null;
    await assert.rejects(director.load({ chapter: 8, index: 0, type: 'combat', reward: 'scroll', theme: 'desert', map: '9-A' }), /这张图没有场景文档：9-A/);
    // 没写 map 的按「章-关」找；同步给 null 的清单一样报错
    UnityLevelLibrary.scene = () => null;
    await assert.rejects(director.load({ chapter: 8, index: 1, type: 'boss', reward: 'weapon', theme: 'desert' }), /这张图没有场景文档：9-2/);
  } finally {
    UnityLevelLibrary.scene = scene;
  }
  assert.equal(director.stage, null);
  assert.equal(director.arena, null);
  assert.equal(director.whitebox, null);
  assert.equal(ctx.scene.children.length, 0, '没有往场景里加东西');
});
