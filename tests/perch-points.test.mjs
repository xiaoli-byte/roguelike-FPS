import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import * as THREE from 'three';

// 栖点标记（Unity PerchPoint）：src/enemies/Perches.ts 的标记查询 + 共用认领表，三青鸟 / 毕方接上以后的行为，
// 以及 level.json 里的栖点数据。算法照 Unity PerchPoint.Find 的标记段（InBand / Usable / Score − MarkerBonus / PathOk）
// 和 Claim / Release / IsClaimed / Prune；对照的 Unity 测试：附近有标记时必须选标记、第二只的落点离第一只 ≥ ClaimRadius、
// 飞鸟起飞 / 销毁后认领数归零。

const threeUrl = new URL('../node_modules/three/build/three.module.js', import.meta.url).href;
const dataModule = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
async function tsModule(path, imports = {}) {
  let source = await readFile(new URL(path, import.meta.url), 'utf8');
  for (const [key, value] of Object.entries({ three: threeUrl, ...imports })) source = source.replaceAll(`'${key}'`, `'${value}'`);
  return dataModule(stripTypeScriptTypes(source, { mode: 'transform' }));
}

// 同一个 data URL = 同一个模块实例：测试、三青鸟、毕方读写的是同一份认领表
const perchesUrl = await tsModule('../src/enemies/Perches.ts');
const P = await import(perchesUrl);
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// ───────────── 标记查询（假世界：只有视线和随机数） ─────────────

/** blocked(a, b) 返回 true 表示挡视线；rng 固定取中点（Score 的 0..2 随机项 = 1） */
function fakeCtx(perches, blocked = () => false) {
  return {
    stage: { arena: perches === undefined ? null : { perches: perches.map(p => ({ radius: 0.6, ...p })) } },
    world: { segmentBlocked: (a, b) => blocked(a, b) },
    rng: { range: (a, b) => (a + b) / 2 },
  };
}
const owner = () => ({ alive: true, removed: false });
/** 三青鸟的查询参数（Unity QingniaoAI.TryPerch：PerchAroundTarget(6, 22, 1.4, 7)，preferRange 13） */
function qingniaoQuery(around, self, extra = {}) {
  return {
    around, targetEye: V(around.x, around.y + 1.6, around.z), from: self.position ?? V(0, 10, 0),
    minRange: 6, maxRange: 22, preferRange: 13, minRise: 1.4, maxRise: 7, eyeHeight: 1.2, owner: self, ...extra,
  };
}

test('标记查询：只选离玩家脚底水平 6–22 m 的标记，同在带内的取离理想距离 13 m 最近的', () => {
  const ctx = fakeCtx([
    { name: 'near', position: V(3, 3, 0) },     // 3 m：太近
    { name: 'far', position: V(30, 3, 0) },     // 30 m：太远
    { name: 'ok18', position: V(0, 3, 18) },    // 18 m：离 13 差 5
    { name: 'ok12', position: V(0, 3, -12) },   // 12 m：离 13 差 1 → 胜出
  ]);
  const pick = P.newPerchPick();
  const bird = { ...owner(), position: V(0, 10, 0) };
  assert.equal(P.findPerchMarker(ctx, qingniaoQuery(V(0, 0, 0), bird), pick), true);
  assert.equal(pick.kind, 'marker');
  assert.equal(pick.marker.name, 'ok12');
  assert.deepEqual(pick.position.toArray(), [0, 3, -12]);
  assert.ok(Math.abs(pick.rise - 3) < 1e-9);
  assert.equal(pick.high, true, '三青鸟 highRise = minRise：带内的都算高处');
  // 只剩带外的：找不到
  const none = fakeCtx([{ name: 'near', position: V(3, 3, 0) }, { name: 'far', position: V(30, 3, 0) }]);
  assert.equal(P.findPerchMarker(none, qingniaoQuery(V(0, 0, 0), bird), pick), false);
  assert.equal(pick.kind, 'none');
  assert.equal(pick.marker, null);
});

test('标记查询：高度带的参考是玩家脚底（around.y），不是 0 / floorY', () => {
  const perches = [
    { name: 'low', position: V(0, 10.5, 12) },  // 比脚底高 0.5：不够
    { name: 'mid', position: V(0, 13, 12) },    // 高 3：在 1.4–7 里
    { name: 'tall', position: V(12, 19, 0) },   // 高 9：太高
  ];
  const pick = P.newPerchPick();
  const bird = { ...owner(), position: V(0, 20, 0) };
  // 玩家站在 10 m 高的台上
  assert.equal(P.findPerchMarker(fakeCtx(perches), qingniaoQuery(V(0, 10, 0), bird), pick), true);
  assert.equal(pick.marker.name, 'mid');
  // 同样的标记、玩家站在 0 m：三个都比脚底高 7 m 以上，一个都不选
  assert.equal(P.findPerchMarker(fakeCtx(perches), qingniaoQuery(V(0, 0, 0), bird), pick), false);
});

test('标记查询：毕方参数下比玩家高 3.2 m 以上才算高处，矮处 +20 分输给高处；矮处也能选', () => {
  const bifangQuery = (self, extra = {}) => ({
    around: V(0, 0, 0), targetEye: V(0, 1.6, 0), from: self.position, minRange: 12, maxRange: 28, preferRange: 20,
    minRise: 1.6, maxRise: 14, highRise: 3.2, eyeHeight: 1.68, owner: self, current: self.position, ...extra,
  });
  const self = { ...owner(), position: V(0, 0, -15) };
  const pick = P.newPerchPick();
  // 矮处正好在 20 m、高处在 26 m（多 6 m × 0.6 = 3.6 分，远小于 20）
  const ctx = fakeCtx([{ name: 'low', position: V(0, 2, -20) }, { name: 'high', position: V(0, 5, -26) }]);
  assert.equal(P.findPerchMarker(ctx, bifangQuery(self), pick), true);
  assert.equal(pick.marker.name, 'high');
  assert.equal(pick.high, true);
  // 只有矮处：选它，但标成矮处（毕方会把它当「不在高处」，过会儿再找高处）
  const lowOnly = fakeCtx([{ name: 'low', position: V(0, 2, -20) }, { name: 'flat', position: V(0, 1, -20) }]);
  assert.equal(P.findPerchMarker(lowOnly, bifangQuery(self), pick), true);
  assert.equal(pick.marker.name, 'low', '比玩家高 1 m 的不在 1.6–14 的带里');
  assert.equal(pick.high, false);
  // current：现在站着的地方（2 m 内、高差 0.5 内）不再选
  const standing = { ...owner(), position: V(0.5, 5, -26) };
  assert.equal(P.findPerchMarker(ctx, bifangQuery(standing), pick), true);
  assert.equal(pick.marker.name, 'low', '已经站在 high 上：换到别处');
  // pathOk（滑翔弧线）不通的跳过
  assert.equal(P.findPerchMarker(ctx, bifangQuery(self, { pathOk: at => at.y < 4 }), pick), true);
  assert.equal(pick.marker.name, 'low');
  assert.equal(P.findPerchMarker(ctx, bifangQuery(self, { pathOk: () => false }), pick), false);
});

test('标记查询：从落脚点 + 眼高看不见玩家眼睛的标记不选', () => {
  const perches = [{ name: 'hidden', position: V(0, 3, -13) }, { name: 'open', position: V(0, 3, 16) }];
  const eyes = [];
  // 只挡从 hidden 出发的视线
  const ctx = fakeCtx(perches, (a, b) => { eyes.push([a.clone(), b.clone()]); return a.z < 0; });
  const pick = P.newPerchPick();
  const bird = { ...owner(), position: V(0, 10, 0) };
  assert.equal(P.findPerchMarker(ctx, qingniaoQuery(V(0, 0, 0), bird), pick), true);
  assert.equal(pick.marker.name, 'open', 'hidden 离 13 m 更近，但看不见玩家');
  const fromHidden = eyes.find(([a]) => a.z < 0);
  assert.deepEqual(fromHidden[0].toArray(), [0, 3 + 1.2, -13], '视线起点 = 落脚点 + eyeHeight');
  assert.deepEqual(fromHidden[1].toArray(), [0, 1.6, 0], '视线终点 = 玩家眼睛');
  assert.equal(P.findPerchMarker(fakeCtx(perches, () => true), qingniaoQuery(V(0, 0, 0), bird), pick), false);
});

test('没有标记：arena 为空 / 没有 perches / 空数组都返回 false，不碰视线和随机数', () => {
  const pick = P.newPerchPick();
  const bird = { ...owner(), position: V(0, 10, 0) };
  const strict = (perches) => {
    const ctx = fakeCtx(perches, () => { throw new Error('不该查视线'); });
    ctx.rng.range = () => { throw new Error('不该取随机数'); };
    return ctx;
  };
  assert.equal(P.findPerchMarker(strict(undefined), qingniaoQuery(V(0, 0, 0), bird), pick), false);
  const noField = strict([]);
  noField.stage.arena = { floorY: 0 };
  assert.equal(P.findPerchMarker(noField, qingniaoQuery(V(0, 0, 0), bird), pick), false);
  assert.equal(P.findPerchMarker(strict([]), qingniaoQuery(V(0, 0, 0), bird), pick), false);
  assert.equal(pick.kind, 'none');
  assert.deepEqual(P.perchMarkers(strict(undefined)), []);
});

test('认领互斥：两只不会选同一个点；第二只的落点离第一只 ≥ ClaimRadius；自己的认领不挡自己', () => {
  const ctx = fakeCtx([
    { name: 'A', position: V(0, 3, -13) },
    { name: 'A2', position: V(1.5, 3, -13) },   // 离 A 1.5 m：A 被认领后也不能选
    { name: 'B', position: V(10, 3, 9) },
  ]);
  const a = { ...owner(), position: V(0, 10, 0) }, b = { ...owner(), position: V(0, 10, 0) };
  const pa = P.newPerchPick(), pb = P.newPerchPick();
  assert.equal(P.findPerchMarker(ctx, qingniaoQuery(V(0, 0, 0), a), pa), true);
  assert.equal(pa.marker.name, 'A');
  P.claimPerch(ctx, a, pa.position, pa.marker);
  assert.equal(P.perchClaimCount(ctx), 1);
  assert.equal(P.perchClaimedBy(ctx, pa.marker), a);
  assert.equal(P.findPerchMarker(ctx, qingniaoQuery(V(0, 0, 0), b), pb), true);
  assert.equal(pb.marker.name, 'B');
  assert.ok(Math.hypot(pb.position.x - pa.position.x, pb.position.z - pa.position.z) >= P.PERCH_CLAIM_RADIUS);
  P.claimPerch(ctx, b, pb.position, pb.marker);
  // 认领者自己再查：自己的认领不算占用
  assert.equal(P.findPerchMarker(ctx, qingniaoQuery(V(0, 0, 0), a), pa), true);
  assert.equal(pa.marker.name, 'A');
  assert.equal(P.isPerchClaimed(ctx, V(0.5, 3, -13), a), false);
  assert.equal(P.isPerchClaimed(ctx, V(0.5, 3, -13), b), true);
  // 第三只：都被占了
  const c = { ...owner(), position: V(0, 10, 0) };
  assert.equal(P.findPerchMarker(ctx, qingniaoQuery(V(0, 0, 0), c), P.newPerchPick()), false);
  // 同一认领者同时只占一处：a 改认领别处，A 空出来
  P.claimPerch(ctx, a, V(-10, 3, 9));
  assert.equal(P.perchClaimCount(ctx), 2);
  assert.equal(P.isPerchClaimed(ctx, V(0, 3, -13), c), false);
});

test('认领判定：水平 2.5 m 内、高差 3 m 内才算占用；死掉 / 移除 / 放弃后失效；不同的局互不影响', () => {
  const ctx = fakeCtx([]);
  const a = owner(), b = owner();
  P.claimPerch(ctx, a, V(0, 5, 0));
  assert.equal(P.isPerchClaimed(ctx, V(2.4, 5, 0), b), true, '2.4 m');
  assert.equal(P.isPerchClaimed(ctx, V(2.6, 5, 0), b), false, '2.6 m');
  assert.equal(P.isPerchClaimed(ctx, V(0, 7.9, 0), b), true, '高差 2.9 m');
  assert.equal(P.isPerchClaimed(ctx, V(0, 8.1, 0), b), false, '高差 3.1 m：柱顶和柱脚各落一只');
  assert.equal(P.isPerchClaimed(ctx, V(0, 5, 0), b, 1), true, 'radius 可调');
  assert.equal(P.isPerchClaimed(fakeCtx([]), V(0, 5, 0), b), false, '另一局（另一个 ctx）的认领表是空的');
  a.alive = false;
  assert.equal(P.isPerchClaimed(ctx, V(0, 5, 0), b), false, '认领者死了');
  assert.equal(P.perchClaimCount(ctx), 0);
  const c = owner();
  P.claimPerch(ctx, c, V(0, 5, 0));
  c.removed = true;
  assert.equal(P.perchClaimCount(ctx), 0, '认领者被移除');
  const d = owner();
  P.claimPerch(ctx, d, V(0, 5, 0));
  P.releasePerch(ctx, d);
  assert.equal(P.perchClaimCount(ctx), 0, '放弃认领');
  P.releasePerch(fakeCtx([]), d);  // 没有认领表的局：不报错
});

// ───────────── level.json 里的栖点数据 ─────────────

const levelsDir = new URL('../public/assets/levels/', import.meta.url);
async function level(id) {
  return JSON.parse(await readFile(new URL(`${id}/level.json`, levelsDir), 'utf8'));
}
const inBounds = (p, b) => p.every((v, i) => v >= b.min[i] && v <= b.max[i]);

test('3-1 栖点：18 个标记都在 bounds 内，radius 是示意半径（0.6–2 m），名字都是 PerchPoint_*', async () => {
  const doc = await level('3-1');
  const perches = doc.perches;
  assert.equal(perches.length, 18, 'Unity L3_1_Causeway 的 18 个 PerchPoint（Map31Suite 要求至少 8 个）');
  for (const p of perches) {
    assert.equal(p.position.length, 3);
    assert.ok(p.position.every(Number.isFinite), `${p.scenePath} 坐标有限`);
    assert.ok(inBounds(p.position, doc.bounds), `${p.scenePath} ${p.position} 在 bounds 内`);
    assert.ok(p.radius >= 0.6 && p.radius <= 2, `${p.scenePath} radius ${p.radius}`);
    assert.match(p.scenePath, /^Markers\/PerchPoint_/);
    assert.notEqual(p.inactive, true);
  }
  // 名字唯一
  assert.equal(new Set(perches.map(p => p.scenePath)).size, perches.length);
  // 抽查：渡口、城门楼、之字道（网页坐标 = Unity (-x, y, z)）
  const at = name => perches.find(p => p.scenePath === `Markers/PerchPoint_${name}`).position;
  assert.deepEqual(at('Ferry').map(v => +v.toFixed(2)), [27, 6.7, -23]);
  assert.deepEqual(at('Gatehouse').map(v => +v.toFixed(2)), [14, 9.97, -17]);
  assert.deepEqual(at('Zig').map(v => +v.toFixed(2)), [53, 20.14, -74]);
  // 3-1 的 Perch Cap 碰撞盒：标记落在盖子顶面 +0.02 处
  const cap = doc.colliders.find(c => c.name === 'Perch Cap · BarbicanE');
  assert.ok(Math.abs(at('BarbicanE')[1] - cap.max[1] - 0.02) < 0.01, '标记在盖子顶面上');
});

test('全部关卡的栖点：坐标有限、在 bounds 内、radius > 0', async () => {
  const counts = {};
  for (const id of await readdir(levelsDir)) {
    const file = new URL(`${id}/level.json`, levelsDir);
    if (!existsSync(file)) continue;
    const doc = await level(id);
    if (!doc.perches) continue;
    counts[id] = doc.perches.length;
    for (const p of doc.perches) {
      assert.ok(p.position.length === 3 && p.position.every(Number.isFinite), `${id} ${p.scenePath} 坐标有限`);
      assert.ok(inBounds(p.position, doc.bounds), `${id} ${p.scenePath} 在 bounds 内`);
      assert.ok(p.radius > 0, `${id} ${p.scenePath} radius > 0`);
    }
  }
  // 挂了组件的标记（Unity 场景里带 PerchPoint 组件的）
  for (const [id, n] of Object.entries({ '2-1': 11, '3-1': 18, '3-2': 5, '3-4': 10, '3-A': 10 })) assert.equal(counts[id], n, `${id} 栖点数`);
  // 只有名字、没挂组件的（Unity PerchPoint.EnsureAdopted 运行时按名字前缀补组件，radius 取缺省 0.6）：2-2 / 2-3 / 2-A / 3-3 共 27 个
  for (const [id, n] of Object.entries({ '2-2': 10, '2-3': 4, '2-A': 4, '3-3': 9 })) assert.equal(counts[id], n, `${id} 栖点数（按名字补的）`);
  assert.equal(Object.values(counts).reduce((s, n) => s + n, 0), 81, '全部 81 个（TestArena 的 3 个没有网页图）');
});

test('按名字补的栖点（PerchPoint.EnsureAdopted）：名字是 PerchPoint_*、radius 0.6、落在台面上（抽查 PerchPoint.md 4.1 的坐标）', async () => {
  const at = async (id, name) => (await level(id)).perches.find(p => p.scenePath === `Markers/PerchPoint_${name}`);
  for (const id of ['2-2', '2-3', '2-A', '3-3']) {
    const doc = await level(id);
    assert.ok(doc.perches.every(p => /^Markers\/PerchPoint_/.test(p.scenePath) && p.radius === 0.6 && !p.inactive), `${id} 全是激活的 PerchPoint_*、radius 0.6`);
    assert.equal(new Set(doc.perches.map(p => p.scenePath)).size, doc.perches.length, `${id} scenePath 唯一`);
  }
  const near = (p, q) => p.every((v, i) => Math.abs(v - q[i]) < 0.01);
  assert.ok(near((await at('2-2', '5')).position, [33, 28.252, 293]));
  assert.ok(near((await at('2-3', 'Altar_N')).position, [116.8, 11.083, 12.2]));
  assert.ok(near((await at('2-A', 'Mound_S')).position, [4.276, 9.932, -44.534]));
  assert.ok(near((await at('3-3', 'B1')).position, [-111, -2.195, 61]));
});

// ───────────── 三青鸟 / 毕方接上标记以后（生产代码无头运行，白模） ─────────────

const mathUrl = await tsModule('../src/core/math.ts');
const typesUrl = await tsModule('../src/core/types.ts');
const modelsUrl = await tsModule('../src/enemies/Models.ts', { '../core/math': mathUrl });
const hazardsUrl = await tsModule('../src/enemies/Hazards.ts', { '../core/math': mathUrl });
const tokensUrl = await tsModule('../src/enemies/AttackTokens.ts');
const affixesUrl = await tsModule('../src/enemies/Affixes.ts', { './AttackTokens': tokensUrl, './EliteTornado': await tsModule('../src/enemies/EliteTornado.ts'), './fx/SlashArc': await tsModule('../src/enemies/fx/SlashArc.ts'), './bosses/Visuals': await tsModule('../src/enemies/bosses/Visuals.ts'), './Models': modelsUrl, './Hazards': hazardsUrl });
const enemyBaseUrl = await tsModule('../src/enemies/EnemyBase.ts', { '../core/types': typesUrl, '../core/math': mathUrl });
const standardUrl = await tsModule('../src/enemies/StandardEnemy.ts', {
  './HitReaction': await tsModule('../src/enemies/HitReaction.ts'), './SpawnEntrance': await tsModule('../src/enemies/SpawnEntrance.ts'),
  '../core/math': mathUrl, './EnemyBase': enemyBaseUrl, './AttackTokens': tokensUrl, './Affixes': affixesUrl,
  './Levels': await tsModule('../src/enemies/Levels.ts'), './Models': modelsUrl,
  '../assets/EnemyArt': dataModule('export function attachEnemyArt() { return { body: null, native: null, parts: [] }; }'),
});
const visualsUrl = await tsModule('../src/enemies/bosses/Visuals.ts');
const frostRangedUrl = await tsModule('../src/enemies/fx/FrostRangedFx.ts', { '../../core/math': mathUrl, '../bosses/Visuals': visualsUrl });
const enemyImports = {
  '../../core/math': mathUrl, '../StandardEnemy': standardUrl, '../AttackTokens': tokensUrl, '../Hazards': hazardsUrl, '../Models': modelsUrl,
  '../fx/FrostSkirmishFx': await tsModule('../src/enemies/fx/FrostSkirmishFx.ts', { '../../core/math': mathUrl, '../bosses/Visuals': visualsUrl }),
  '../fx/FrostRangedFx': frostRangedUrl,
  '../frost/PackMotion': await tsModule('../src/enemies/frost/PackMotion.ts', { '../../core/math': mathUrl }),
  '../fx/InfernoRangedFx': await tsModule('../src/enemies/fx/InfernoRangedFx.ts', {
    '../../core/math': mathUrl, '../bosses/Visuals': visualsUrl, './FlameFx': await tsModule('../src/enemies/fx/FlameFx.ts', { '../bosses/Visuals': visualsUrl }),
    './FrostRangedFx': frostRangedUrl, '../inferno/FireFeed': await tsModule('../src/enemies/inferno/FireFeed.ts'),
  }),
  '../Perches': perchesUrl,
};
const { Bifang } = await import(await tsModule('../src/enemies/types/Bifang.ts', enemyImports));
const { Qingniao } = await import(await tsModule('../src/enemies/types/Qingniao.ts', enemyImports));
const { attackDirector } = await import(tokensUrl);
const { Stats } = await import(await tsModule('../src/core/Stats.ts'));
const { CollisionWorld } = await import(await tsModule('../src/world/Collision.ts', { './UnityTriangles': await tsModule('../src/world/UnityTriangles.ts'), './UnityHeightSampling': await tsModule('../src/world/UnityHeightSampling.ts') }));
const { NavGrid } = await import(await tsModule('../src/world/NavGrid.ts', { '../core/math': mathUrl }));
const { TaskRunner } = await import(await tsModule('../src/core/Tasks.ts'));

const DT = 1 / 60;

/** 40 m 见方的平地 + 额外碰撞盒 [minX, minY, minZ, maxX, maxY, maxZ, tag]；perches = 关卡栖点（ArenaPerch：Vector3 + radius） */
function arena({ boxes = [], perches, player = V(0, 0, 0) } = {}) {
  attackDirector.reset();
  const world = new CollisionWorld();
  world.addBox(-40, -0.5, -40, 40, 0, 40, 'floor');
  for (const b of boxes) world.addBox(...b);
  const scene = new THREE.Scene();
  const stageGroup = new THREE.Group();
  scene.add(stageGroup);
  const ctx = {
    rng: { range: (a, b) => (a + b) / 2, sign: () => 1, int: a => a, chance: () => false, next: () => 0.5 },
    world, scene, stageGroup, tasks: new TaskRunner(), time: { now: 0, dt: DT, frame: 0, timeScale: 1 },
    stage: {
      arena: { minX: -40, minZ: -40, maxX: 40, maxZ: 40, floorY: 0, center: V(0, 0, 0), perches: perches?.map(p => ({ radius: 0.6, ...p })) },
      stage: { theme: 'frost' },
    },
    run: { chapter: 3, flags: {} }, settings: { quality: 'high' }, renderer: null,
    audio: { play() {} },
    combat: { damagePlayer: d => d, explode() {} },
    projectiles: { spawn() {} },
    enemies: { list: [], queryRadius: () => [], spawn: () => null, raycast: () => null },
    fx: { burst() {}, ring() {}, shake() {}, explosion() {}, impact() {}, spawnEffect() {}, deathEffect() {}, groundWarning: () => () => {} },
  };
  ctx.player = {
    position: player.clone(), velocity: V(0, 0, 0), eye: V(player.x, player.y + 1.6, player.z), radius: 0.35, height: 1.8,
    alive: true, onGround: true, isDashing: false, isLunging: false, invulnerableTime: 0, aim: V(0, 0, -1), stats: null,
    applyImpulse() {}, getAimDirection(out) { return out.copy(this.aim); },
  };
  ctx.player.stats = new Stats(ctx);
  ctx.nav = new NavGrid(ctx);
  ctx.nav.build(ctx.stage.arena, 0.5);
  return ctx;
}
function spawn(Type, ctx, at) {
  const e = new Type(ctx, { position: at.clone() });
  e.init();
  ctx.enemies.list.push(e);
  return e;
}
function run(ctx, seconds, until) {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    ctx.time.now += DT;
    ctx.time.frame++;
    for (const e of ctx.enemies.list) if (!e.removed) e.update(DT);
    ctx.tasks.update(DT);
    if (until && until()) return true;
  }
  return false;
}
const killResult = () => ({
  request: { base: 999, element: 'none', source: 'weapon' }, dealt: 999, isCrit: false, killed: true, layer: 'health',
  shieldBroken: false, armorBroken: false, element: 'none', statusApplied: null,
});
const near = (a, b, eps = 0.05) => Math.hypot(a.x - b.x, a.z - b.z) < eps && Math.abs(a.y - b.y) < eps;

test('毕方：平地上没有碰撞盒，只有一个栖点标记——滑翔落到标记上、算高处、认领它；断腿摔下时放掉', () => {
  const marker = { name: 'PerchPoint_Pillar', position: V(0, 6, -20) };
  const ctx = arena({ perches: [marker] });
  const e = spawn(Bifang, ctx, V(6, 0, -10));
  e.cooldown = 99;
  let glided = false;
  assert.ok(run(ctx, 5, () => { if (e.state === 'glide') glided = true; return glided && e.state === 'perch'; }), `落到标记上（${e.state}）`);
  assert.ok(near(e.position, marker.position), `站在标记上（${e.position.toArray().map(v => v.toFixed(2))}）`);
  assert.equal(e.perchHigh, true, '比玩家高 6 m：高处（不会马上又想换栖）');
  assert.equal(P.perchClaimedBy(ctx, ctx.stage.arena.perches[0]), e);
  // 站稳以后不乱换（高处、距离 20 m、看得见）
  run(ctx, 1);
  assert.equal(e.state, 'perch');
  assert.ok(near(e.position, marker.position));
  // 腿累计 25%：摔下来，柱顶让出来
  e.legDamage = e.maxHp;
  run(ctx, DT);
  assert.ok(e.state === 'fall' || e.state === 'downed', e.state);
  assert.equal(P.perchClaimCount(ctx), 0, '断腿就放掉认领（Unity BifangAI.LegBroken）');
});

test('毕方：两只同时找落脚点，不落同一个标记（第二只离第一只 ≥ 2.5 m）；死了认领数归零', () => {
  const ctx = arena({ perches: [
    { name: 'A', position: V(0, 6, -20) }, { name: 'A2', position: V(1.5, 6, -20) }, { name: 'B', position: V(-14, 6, -14) },
  ] });
  const a = spawn(Bifang, ctx, V(6, 0, -10)), b = spawn(Bifang, ctx, V(5, 0, -11));
  a.cooldown = b.cooldown = 99;
  assert.ok(run(ctx, 6, () => a.state === 'perch' && b.state === 'perch' && a.perchHigh && b.perchHigh), `${a.state} / ${b.state}`);
  const d = Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z);
  assert.ok(d >= P.PERCH_CLAIM_RADIUS, `两只相距 ${d.toFixed(2)} m`);
  // 先起飞的那只挑 A / A2（A2 离它更近一点），另一只只能去 B：A 和 A2 相距 1.5 m，被认领一个另一个也不能选
  const names = [a, b].map(e => ctx.stage.arena.perches.find(m => near(e.position, m.position))?.name).sort();
  assert.ok(['A', 'A2'].includes(names[0]) && names[1] === 'B', names.join(' / '));
  assert.equal(P.perchClaimCount(ctx), 2);
  a.onKilled(killResult());
  b.onKilled(killResult());
  assert.equal(P.perchClaimCount(ctx), 0);
});

test('三青鸟：飞满 12 秒后落到栖点标记上（标记下面没有碰撞盒也照落），认领它；起飞就放掉', () => {
  const marker = { name: 'PerchPoint_Ledge', position: V(10, 4, 9) };
  const ctx = arena({ perches: [marker] });
  const e = spawn(Qingniao, ctx, V(-10, 0, -10));
  run(ctx, 1);
  e.flyTime = 99;
  e.cooldown = 99;
  assert.ok(run(ctx, 9, () => e.state === 'toPerch'), `开始降落（${e.state}）`);
  assert.equal(P.perchClaimedBy(ctx, ctx.stage.arena.perches[0]), e, '一开始降落就认领（Unity BeginLanding）');
  assert.ok(run(ctx, 9, () => e.state === 'perched'), `落下（${e.state}）`);
  assert.ok(near(e.position, marker.position, 0.4), `站在标记上（${e.position.toArray().map(v => v.toFixed(2))}）`);
  assert.equal(P.perchClaimCount(ctx), 1);
  assert.ok(run(ctx, 4, () => e.state === 'takeoff'));
  assert.equal(P.perchClaimCount(ctx), 0, '起飞放掉认领（Unity FlyingEnemyAI.TakeOff）');
});

test('三青鸟占着的标记，毕方不来抢（两种鸟共用一份认领表）', () => {
  const m = { name: 'M', position: V(0, 5, -20) };
  const ctx = arena({ perches: [m] });
  const q = spawn(Qingniao, ctx, V(-6, 0, -12));
  run(ctx, 1);
  q.flyTime = 99;
  q.cooldown = 99;
  assert.ok(run(ctx, 6, () => q.state === 'toPerch'), q.state);
  assert.equal(P.perchClaimedBy(ctx, ctx.stage.arena.perches[0]), q);
  // 再放一个次一点的标记，毕方出生
  ctx.stage.arena.perches.push({ name: 'N', radius: 0.6, position: V(16, 5, -12) });
  const b = spawn(Bifang, ctx, V(0, 0, -14));
  b.cooldown = 99;
  assert.ok(run(ctx, 2, () => b.state === 'takeoff' || b.state === 'glide'), b.state);
  assert.ok(q.state === 'toPerch' || q.state === 'perched', `三青鸟还在降落 / 歇脚（${q.state}）`);
  assert.equal(P.perchClaimedBy(ctx, ctx.stage.arena.perches[1]), b, '毕方去了 N');
  assert.equal(P.perchClaimedBy(ctx, ctx.stage.arena.perches[0]), q, 'M 还是三青鸟的');
  q.onKilled(killResult());
  b.onKilled(killResult());
});

test('三青鸟（没有标记的关卡）：柱顶高度按玩家脚底算——玩家站在 5 m 高台上，8 m 高的柱顶（比玩家高 3 m）照样能落', () => {
  // 高台 20×20、顶面 5；柱子顶面 8，离玩家约 17 m（比 floorY 高 8 m：按旧算法超出 1.4–7 的带）
  const ctx = arena({ boxes: [[-10, 0, -10, 10, 5, 10, 'plateau'], [14, 0, 9, 16, 8, 11, 'pillar']], player: V(0, 5, 0) });
  assert.equal(ctx.stage.arena.perches, undefined);
  const e = spawn(Qingniao, ctx, V(-5, 5, -5));
  run(ctx, 1);
  e.flyTime = 99;
  e.cooldown = 99;
  assert.ok(run(ctx, 12, () => e.state === 'perched'), `落下（${e.state}）`);
  assert.ok(Math.abs(e.position.y - 8) < 0.15, `站在柱顶（y ${e.position.y.toFixed(2)}）`);
  assert.ok(e.position.x > 13.9 && e.position.x < 16.1 && e.position.z > 8.9 && e.position.z < 11.1, '在柱顶上');
  assert.equal(P.perchClaimCount(ctx), 1, '柱顶也认领');
  e.onKilled(killResult());
  assert.equal(P.perchClaimCount(ctx), 0, '死了放掉');
});

test('毕方：标记和兜底搜到的高处同台比分（Unity PerchPoint.Find：标记段之后照跑 SearchHigh）——带内只有矮标记时落到高柱顶，不在矮标记之间来回跳', () => {
  // 两个矮标记（比玩家高 2.5 m < 3.2 m：矮处 +20，减 MarkerBonus 6 还是 +14）+ 一根不是标记的高柱（顶面 6 m：高处 +0）
  const low = [{ name: 'L1', position: V(0, 2.5, -20) }, { name: 'L2', position: V(-14, 2.5, -14) }];
  const ctx = arena({ perches: low, boxes: [[12, 0, -17, 14, 6, -15, 'pillar']] });
  const e = spawn(Bifang, ctx, V(6, 0, -10));
  e.cooldown = 99;
  let glides = 0, last = e.state;
  run(ctx, 12, () => {
    e.cooldown = 99;
    if (e.state !== last && e.state === 'glide') glides++;
    last = e.state;
    return false;
  });
  assert.equal(e.state, 'perch');
  assert.equal(e.perchHigh, true, '落在高处');
  assert.ok(Math.abs(e.position.y - 6) < 0.1 && e.position.x > 11.9 && e.position.x < 14.1 && e.position.z > -17.1 && e.position.z < -14.9,
    `站在柱顶（${e.position.toArray().map(v => v.toFixed(2))}）`);
  assert.equal(glides, 1, `只飞了一次（${glides}）`);
  assert.equal(P.perchClaimCount(ctx), 1);
  for (const m of ctx.stage.arena.perches) assert.equal(P.perchClaimedBy(ctx, m), null, '认领的是柱顶，不是标记');
  e.onKilled(killResult());
});

test('三青鸟：标记分不够好时让给贴着自己的柱顶（带边缘、离鸟很远的标记减了 6 分也输），认领柱顶而不是标记', () => {
  // 玩家在原点；标记在西边 21.5 m（离理想 13 m 差 8.5）、离鸟约 30 m；柱顶在东边 12.35 m、离鸟几米
  const marker = { name: 'Far', position: V(-21.5, 4, 0) };
  const ctx = arena({ perches: [marker], boxes: [[12, 0, -1, 14, 4, 1, 'pillar']] });
  const e = spawn(Qingniao, ctx, V(8, 0, 2));
  run(ctx, 1);
  e.flyTime = 99;
  e.cooldown = 99;
  assert.ok(run(ctx, 9, () => e.state === 'toPerch'), `开始降落（${e.state}）`);
  assert.equal(P.perchClaimedBy(ctx, ctx.stage.arena.perches[0]), null, '没认领标记');
  assert.equal(P.perchClaimCount(ctx), 1, '认领了柱顶');
  assert.ok(run(ctx, 9, () => e.state === 'perched'), `落下（${e.state}）`);
  assert.ok(Math.abs(e.position.y - 4) < 0.15 && e.position.x > 11.9 && e.position.x < 14.1, `站在柱顶（${e.position.toArray().map(v => v.toFixed(2))}）`);
  e.onKilled(killResult());
});
