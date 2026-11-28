import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import * as THREE from 'three';

const dataModule = source => 'data:text/javascript;base64,' + Buffer.from(source).toString('base64');
const threeUrl = new URL('../node_modules/three/build/three.module.js', import.meta.url).href;
async function tsModule(path, imports = {}) {
  let source = stripTypeScriptTypes(await readFile(new URL(path, import.meta.url), 'utf8'), { mode: 'transform' });
  for (const [key, value] of Object.entries({ three: threeUrl, ...imports })) source = source.replaceAll("'" + key + "'", "'" + value + "'");
  return dataModule(source);
}
const { Rng } = await import(await tsModule('../src/core/Rng.ts'));
const { buildWaves, buildEncounterWaves, placementForEnemy } = await import(await tsModule('../src/enemies/Waves.ts', {
  './bosses': dataModule("export function bossIdForChapter(ch) { return ['boss_colossus','boss_matriarch','boss_warlord'][ch]; }"),
}));
const bodyDefs = Object.fromEntries(await Promise.all([
  ...['Grunt', 'Archer', 'Bomber', 'Brute', 'Wisp', 'Shaman', 'Mortar', 'Marksman'].map(name => [name.toLowerCase(), name]),
  ['jerboa_blade', 'JerboaBlade'],
].map(async ([id, name]) => {
  const source = await readFile(new URL('../src/enemies/types/' + name + '.ts', import.meta.url), 'utf8');
  const scale = Number(source.match(/^\s*scale:\s*([\d.]+)/m)?.[1] ?? 1);
  return [id, { radius: Number(source.match(/radius:\s*([\d.]+)/)[1]) * scale, height: Number(source.match(/height:\s*([\d.]+)/)[1]) * scale,
    ...(/groundOnly:\s*true/.test(source) ? { groundOnly: true } : {}) }];
})));
const { CollisionWorld } = await import(await tsModule('../src/world/Collision.ts', { './UnityTriangles': await tsModule('../src/world/UnityTriangles.ts'), './UnityHeightSampling': await tsModule('../src/world/UnityHeightSampling.ts') }));
const navUrl = await tsModule('../src/world/NavGrid.ts', { '../core/math': await tsModule('../src/core/math.ts') });
const { NavGrid } = await import(navUrl);
const stageDesignUrl = await tsModule('../src/world/StageDesign.ts');
const adventureUrl = await tsModule('../src/world/AdventureGen.ts', { './NavGrid': navUrl, './StageDesign': stageDesignUrl });
const { generateLevel } = await import(await tsModule('../src/world/LevelGen.ts', {
  './LevelCheck': await tsModule('../src/world/LevelCheck.ts', { './NavGrid': navUrl }),
  './Themes': await tsModule('../src/world/Themes.ts'), './AdventureGen': adventureUrl, './StageDesign': stageDesignUrl,
}));
// 据点出场方式要的额外定义：会飞的火鸦、余烬起身的炭童、熔岩里游的火鼍、近战成群的火鼠（holdBack 只对 role === 'melee'）
const extraDefs = {
  fire_crow: { radius: .5, height: 1.2, flying: true, placement: 'ranged' },
  tantong: { radius: .5, height: 1.4, groundOnly: true },
  tuo: { radius: 1.2, height: 1.6, groundOnly: true },
  fire_rat: { radius: .4, height: 1, role: 'melee', placement: 'assault' },
  // 冲锋型（Unity charger：据点里不管角色一律 16–26 m、方向分 ×2.4）
  tomb_beast: { radius: .9, height: 1.6, charger: true, placement: 'assault' },
};
const spawnModesUrl = await tsModule('../src/world/SpawnModes.ts');
const { WaveRunner, DEFAULT_ARRIVAL, resolveArrivalDelay } = await import(await tsModule('../src/world/WaveRunner.ts', {
  '../enemies/Registry': dataModule('const bodies = ' + JSON.stringify({ ...bodyDefs, ...extraDefs }) + "; export function getEnemyDef(id) { return { ...bodies[id], isBoss: id.startsWith('boss_') }; }"),
  './SpawnModes': spawnModesUrl,
}));
const { cueTime, spawnModeFor, acceptsMode } = await import(spawnModesUrl);
const themes = ['desert', 'frost', 'inferno'];
const stage = (chapter, index, type = 'combat') => ({ chapter, index, type, theme: themes[chapter], reward: 'coins' });
const total = plans => plans.reduce((n, w) => n + w.entries.reduce((n, e) => n + e.count, 0), 0);
const countId = (plans, id) => plans.flatMap(w => w.entries).filter(e => e.enemyId === id).reduce((n, e) => n + e.count, 0);
const normalIds = new Set(['grunt', 'archer', 'bomber', 'brute', 'wisp', 'shaman', 'mortar', 'marksman', 'jerboa_blade']);
const placements = new Set(['assault', 'flank', 'ranged', 'precision', 'artillery', 'support']);

test('12 stage formations vary by chapter/index and stay within the whole-route population budget', () => {
  const chapterSignatures = [];
  for (let chapter = 0; chapter < 3; chapter++) {
    const signatures = new Set();
    for (let index = 0; index < 4; index++) for (let seed = 1; seed <= 40; seed++) {
      const ctx = { rng: new Rng(seed) }, node = stage(chapter, index);
      const main = buildWaves(ctx, node);
      const approach0 = buildEncounterWaves(ctx, node, 'approach', 0);
      const approach1 = buildEncounterWaves(ctx, node, 'approach', 1);
      const cache = buildEncounterWaves(ctx, node, 'cache', 0);
      const oneRoute = total(main) + total(approach0) + total(cache);
      const allRoutes = oneRoute + total(approach1);
      assert.ok(oneRoute >= 18 && allRoutes <= 30, chapter + '/' + index + ': ' + oneRoute + '..' + allRoutes);
      for (const wave of [...main, ...approach0, ...approach1, ...cache]) {
        assert.ok(total([wave]) >= 3 && total([wave]) <= 7);
        assert.ok(wave.label && wave.hint);
        for (const e of wave.entries) {
          assert.ok(normalIds.has(e.enemyId)); assert.ok(placements.has(e.placement));
          assert.ok(e.count > 0 && Number.isInteger(e.count)); assert.ok(e.arrivalDelay >= 0);
        }
      }
      if (seed === 1) signatures.add(JSON.stringify(main.map(w => w.entries.map(e => [e.enemyId, e.count, e.placement]))));
    }
    assert.equal(signatures.size, 4, 'every non-boss stage needs a different tactical formation');
    chapterSignatures.push([...signatures].join('|'));
  }
  assert.equal(new Set(chapterSignatures).size, 3);
});

test('weapon roles are introduced deliberately; elite promotions preserve population and source plans', () => {
  assert.deepEqual([...normalIds].map(id => [id, placementForEnemy(id)]), [
    ['grunt', 'assault'], ['archer', 'ranged'], ['bomber', 'flank'], ['brute', 'assault'],
    ['wisp', 'ranged'], ['shaman', 'support'], ['mortar', 'artillery'], ['marksman', 'precision'],
    ['jerboa_blade', 'flank'],
  ]);
  for (let index = 0; index < 4; index++) {
    const node = stage(0, index), ctx = { rng: new Rng(10) };
    const plans = [...buildWaves(ctx, node), ...buildEncounterWaves(ctx, node, 'approach', 0), ...buildEncounterWaves(ctx, node, 'approach', 1)];
    if (index < 2) assert.equal(countId(plans, 'brute'), 0);
    if (index < 3) assert.equal(countId(plans, 'mortar'), 0);
    assert.equal(countId(plans, 'shaman'), 0); assert.equal(countId(plans, 'marksman'), 0);
  }
  assert.ok(countId(buildWaves({ rng: new Rng(1) }, stage(0, 3)), 'mortar') > 0);
  assert.ok(countId(buildWaves({ rng: new Rng(1) }, stage(1, 0)), 'shaman') > 0);
  assert.equal(countId(buildWaves({ rng: new Rng(1) }, stage(1, 0)), 'marksman'), 0);
  assert.ok(countId(buildWaves({ rng: new Rng(1) }, stage(1, 1)), 'marksman') > 0);
  for (let chapter = 0; chapter < 3; chapter++) for (let index = 0; index < 4; index++) {
    const normal = buildWaves({ rng: new Rng(33) }, stage(chapter, index));
    const elite = buildWaves({ rng: new Rng(33) }, stage(chapter, index, 'elite'));
    assert.equal(elite.length, 2); assert.ok(total(elite) <= total(normal));
    assert.equal(elite.flatMap(w => w.entries).filter(e => e.elite).reduce((n, e) => n + e.count, 0), chapter === 2 ? 3 : 2);
    assert.deepEqual(buildWaves({ rng: new Rng(33) }, stage(chapter, index)), normal, 'elite assembly must not mutate shared formation data');
  }
  for (const type of ['shop', 'treasure']) {
    assert.deepEqual(buildWaves({ rng: new Rng(1) }, stage(0, 0, type)), []);
    assert.deepEqual(buildEncounterWaves({ rng: new Rng(1) }, stage(0, 0, type), 'cache', 0), []);
  }
  for (let chapter = 0; chapter < 3; chapter++) assert.equal(total(buildWaves({ rng: new Rng(1) }, stage(chapter, 4, 'boss'))), 1);
});

/** regional：true = 旧的路线遭遇区域（带 anchors）；对象 = 在缺省区域上覆盖（场景据点传 site，见 scene()） */
function fixture(entries, anchors, regional = false) {
  let time = 0;
  const warnings = [], spawns = [], enemies = [], bursts = [];
  const ctx = {
    rng: new Rng(94), run: { difficulty: 1 },
    player: { position: new THREE.Vector3(), yaw: 0 },
    world: { segmentBlocked() { return false; } },
    nav: { isWalkable() { return true; }, randomWalkable() { return false; },
      findPath(_from, to, out) { out.push(to.clone()); return true; }, nearestWalkable(p, out) { out.copy(p); return true; } },
    fx: { groundWarning(pos, _radius, duration) {
      const warning = { time, pos: pos.clone(), duration, cancelled: false }; warnings.push(warning);
      return () => { warning.cancelled = true; };
    }, shake() {}, burst(pos, color) { bursts.push({ time, pos: pos.clone(), color }); } }, audio: { play() {} },
    enemies: { list: enemies, aliveCount() { return enemies.filter(e => e.alive).length; },
      // at = 生成点；入场动作（StandardEnemy.beginEntrance）记在 entrance 上，并把敌人挪到起点
      spawn(id, options) {
        const e = { id, alive: true, position: options.position.clone(), at: options.position.clone(), time, entrance: null,
          beginEntrance(kind, from, to) { this.entrance = { kind, from: from.clone(), to: to.clone() }; this.position.copy(from); return true; } };
        enemies.push(e); spawns.push(e); return e;
      } },
  };
  const arena = { minX: -60, minZ: -60, maxX: 60, maxZ: 60, floorY: 0, center: new THREE.Vector3(),
    spawnPoints: [], spawnAnchors: anchors };
  const region = regional === true ? { center: new THREE.Vector3(), minRadius: 10, maxRadius: 35, minPlayerDistance: 10, anchors }
    : regional ? { center: new THREE.Vector3(), minRadius: 10, maxRadius: 35, minPlayerDistance: 10, ...regional } : undefined;
  const runner = new WaveRunner(ctx, arena, [{ entries }], 0, new THREE.Vector3(0, 0, -30), () => {}, region);
  const tick = t => { time = t; runner.update(t); };
  const advance = (from, to) => { for (let t = from; t <= to + 1e-7; t += .1) tick(t); };
  return { ctx, arena, runner, tick, advance, warnings, spawns, enemies, bursts };
}
const anchor = (role, lane, x, z) => ({ role, lane, position: new THREE.Vector3(x, 0, z) });
/** 场景文档据点的场地编排（WhiteboxFight.site，缺省同 Unity EncounterSpec：在场 10、距离带 10–36、间隔 0.18） */
const SITE = { source: 'scene', y: 0, gather: .4, promote: 0, squadAffix: '', maxAlive: 10, minPlayerDistance: 10, maxPlayerDistance: 36,
  stagger: .18, armRadius: 0, reward: '', chestOffset: { x: 0, y: 0, z: 0 }, roadside: false };
/**
 * 场景据点：照 StageDirector 的接法——站位在局部 arena.spawnAnchors，区域是 whiteboxSpawnRegion 的形状 + site；
 * Unity 图是开放地形（openTerrain），高台不走甲板检查。
 * 场景据点的场地半径（region.maxRadius = arenaRadius）只给兜底随机找点用（Unity SpawnStations.Pick 兜底：rand(0.25, 1) × arenaRadius）；
 * 缺省 0 = 兜底只会落在场地中心（夹具里就是玩家脚下），各用例只测站位，测兜底的用例自己给半径
 */
function scene(entries, anchors, site = {}, region = {}) {
  const f = fixture(entries, anchors, { minRadius: 0, maxRadius: 0, contains: () => true, site: { ...SITE, ...site }, ...region });
  f.arena.openTerrain = true;
  return f;
}
/** 场景站位（ArenaSpawnAnchor）：mode 是 Unity SpawnMode 整数（0 现身 1 埋伏 2 余烬 3 熔岩 4 飞临 5 跃下 6 增援门） */
const station = (x, z, extra = {}) => ({ role: 'auto', lane: 0, position: new THREE.Vector3(x, 0, z), ...extra });
const near = (a, b, message) => assert.ok(a.distanceTo(b) < 1e-8, `${message ?? ''} ${a.toArray()} != ${b.toArray()}`);

test('高台与 Auto 锚点照 Unity SpawnStations.AnchorBonus：俯射角色上高台 +3、正面 −1.5，Auto 不加不减，只站地面的敌人不上高台', () => {
  const high = (role, lane, x, z) => ({ ...anchor(role, lane, x, z), elevated: true });
  const pick = (entry, anchors) => { const f = fixture([{ count: 1, ...entry }], anchors, true); f.advance(0, 2); return f.spawns[0].position; };
  // 远程（lane 0）的理想方向在 −π + 0.45：地面锚点在理想距离 16.5 m，高台远 10 m（距离分 −1.3），+3 后高台胜出
  const dir = -Math.PI + .45, at = r => [Math.sin(dir) * r, Math.cos(dir) * r];
  const ground = anchor('auto', 0, ...at(16.5)), deck = high('auto', 0, ...at(26.5));
  assert.ok(pick({ enemyId: 'archer', placement: 'ranged' }, [ground, deck]).distanceTo(deck.position) < 1e-8, '远程上高台');
  assert.ok(pick({ enemyId: 'archer', placement: 'ranged' }, [ground, { ...deck, elevated: false }]).distanceTo(ground.position) < 1e-8, '不是高台就按距离');
  assert.ok(pick({ enemyId: 'jerboa_blade', placement: 'ranged' }, [ground, deck]).distanceTo(ground.position) < 1e-8, '只站地面（groundOnly）的跳过高台');
  // 正面（理想方向 −π、理想距离 13 m）：高台在理想距离、地面远 7 m（距离分 −0.91）；高台 −1.5 后地面胜出
  const front = anchor('auto', 0, 0, -20), frontDeck = high('auto', 0, 0, -13);
  assert.ok(pick({ enemyId: 'grunt', placement: 'assault' }, [front, frontDeck]).distanceTo(front.position) < 1e-8, '正面不爱上高台');
  assert.ok(pick({ enemyId: 'grunt', placement: 'assault' }, [front, { ...frontDeck, elevated: false }]).distanceTo(frontDeck.position) < 1e-8);
  // Auto 锚点不加不减：角色不对的锚点 −3 会让给 Auto 锚点
  const wrong = anchor('flank', 0, 0, -13), auto = anchor('auto', 0, 0, -16);
  assert.ok(pick({ enemyId: 'grunt', placement: 'assault' }, [wrong, auto]).distanceTo(auto.position) < 1e-8, '角色不对 −3，Auto 0');
});

test('authored role/lane stations and arrival delays survive queued scheduling', () => {
  const anchors = [anchor('assault', 0, 0, -12), anchor('flank', 1, 14, 0), anchor('ranged', 0, -8, -15),
    anchor('precision', 0, -18, -18), anchor('artillery', 0, 10, -22), anchor('support', 0, 0, -18)];
  const roles = { grunt: 'assault', bomber: 'flank', archer: 'ranged', marksman: 'precision', mortar: 'artillery', shaman: 'support' };
  const entries = Object.entries(roles).map(([enemyId, placement]) => ({ enemyId, count: 1, placement, arrivalDelay: placement === 'precision' ? 2 : 0 }));
  const f = fixture(entries, anchors, true); f.tick(0);
  const precision = f.runner.pending.find(p => p.id === 'marksman');
  assert.equal(precision.placement, 'precision'); assert.equal(precision.arrivalDelay, 2); assert.ok(precision.warnAt >= 2);
  f.advance(.1, 7);
  assert.equal(f.spawns.length, 6);
  for (const spawn of f.spawns) {
    const expected = anchors.find(a => a.role === roles[spawn.id]);
    assert.ok(spawn.position.distanceTo(expected.position) < 1e-8, spawn.id + ' must retain its weapon station');
    const warning = f.warnings.filter(w => w.pos.distanceTo(spawn.position) < 1e-8).at(-1);
    assert.ok(spawn.time - warning.time >= .8 - 1e-7);
  }
  assert.ok(f.spawns.find(s => s.id === 'marksman').time >= 2.8);
});

test('coarse time steps and rushing into a warning always retain the full visible lead', () => {
  const coarse = fixture([{ enemyId: 'mortar', count: 1, placement: 'artillery', arrivalDelay: 1.2 }], [anchor('artillery', 0, 0, -22)]);
  coarse.tick(0); coarse.tick(5);
  assert.equal(coarse.warnings.length, 1); assert.ok(coarse.warnings[0].duration >= .8 - 1e-10);
  assert.equal(coarse.spawns.length, 0); coarse.tick(5.79); assert.equal(coarse.spawns.length, 0);
  coarse.tick(5.81); assert.equal(coarse.spawns.length, 1);
  for (const regional of [false, true]) {
    const f = fixture([{ enemyId: 'grunt', count: 1 }], [anchor('assault', 0, 0, -12), anchor('assault', 1, 0, 15)], regional);
    f.tick(0); f.ctx.player.position.copy(f.warnings[0].pos); f.tick(.81); f.tick(.82);
    assert.equal(f.spawns.length, 0); assert.equal(f.warnings.length, 2); assert.ok(f.warnings[0].cancelled);
    f.tick(1.6); assert.equal(f.spawns.length, 0); f.tick(1.63); assert.equal(f.spawns.length, 1);
    assert.ok(f.spawns[0].position.distanceTo(f.ctx.player.position) >= 10);
  }
});

test('walkable but disconnected/partial-path stations wait without centre or nearest-point fallback', () => {
  const f = fixture([{ enemyId: 'grunt', count: 1 }], [anchor('assault', 0, 0, -16)], true);
  f.ctx.nav.findPath = (_from, to, out) => { out.push(to.clone().add(new THREE.Vector3(3, 0, 0))); return true; };
  f.advance(0, 2); assert.equal(f.spawns.length, 0); assert.equal(f.warnings.length, 0); assert.equal(f.runner.done, false);
  f.ctx.nav.findPath = (_from, to, out) => { out.push(to.clone()); return true; };
  f.tick(2.3); assert.equal(f.warnings.length, 1); assert.equal(f.spawns.length, 0);
  f.tick(3.11); assert.equal(f.spawns.length, 1); assert.equal(f.runner.done, true);
  const blocked = fixture([{ enemyId: 'grunt', count: 1 }], [anchor('assault', 0, 0, -5)], true);
  blocked.advance(0, 2); assert.equal(blocked.spawns.length, 0); assert.equal(blocked.warnings.length, 0);
  blocked.runner.cancel(); blocked.tick(8); assert.equal(blocked.runner.done, true);
});

test('role-scored legacy points remain compatible and the scheduler never exceeds ten live units', () => {
  const f = fixture([{ enemyId: 'grunt', count: 12 }], []);
  f.arena.spawnPoints = Array.from({ length: 16 }, (_, i) => new THREE.Vector3(Math.sin(i * Math.PI / 8) * 20, 0, Math.cos(i * Math.PI / 8) * 20));
  f.advance(0, 8); assert.equal(f.spawns.length, 10); assert.equal(f.ctx.enemies.aliveCount(), 10); assert.equal(f.runner.done, false);
  assert.equal(f.runner.waitingForSpace, false, 'the live population limit is not a blocked station');
  f.enemies.slice(0, 3).forEach(e => { e.alive = false; });
  f.advance(8.1, 12); assert.equal(f.spawns.length, 12); assert.ok(f.ctx.enemies.aliveCount() <= 10); assert.equal(f.runner.done, true);
  for (const spawn of f.spawns) assert.ok(spawn.position.length() >= 10);
});

test('waitingForSpace distinguishes failed placement from scheduled arrivals and complete ground warnings', () => {
  const f = fixture([{ enemyId: 'grunt', count: 1, arrivalDelay: 2 }], [anchor('assault', 0, 0, -5)]);
  f.tick(0); assert.equal(f.runner.waitingForSpace, false);
  f.tick(1); assert.equal(f.runner.waitingForSpace, false, 'the authored delay has not elapsed');
  f.tick(2); assert.equal(f.runner.waitingForSpace, true); assert.equal(f.warnings.length, 0);
  f.ctx.player.position.set(20, 0, 0); f.tick(2.3);
  assert.equal(f.runner.waitingForSpace, false, 'a valid warning is ordinary arrival progress');
  assert.equal(f.warnings.length, 1); assert.equal(f.spawns.length, 0);
  f.tick(3.11); assert.equal(f.spawns.length, 1); assert.equal(f.runner.waitingForSpace, false);
  const blocked = fixture([{ enemyId: 'grunt', count: 1 }], []);
  blocked.tick(0); assert.equal(blocked.runner.waitingForSpace, true);
  blocked.runner.cancel(); assert.equal(blocked.runner.waitingForSpace, false);
});

test('all eight enemy bodies use actual dimensions and elite scale to reject narrow stations', () => {
  for (const [id, def] of Object.entries(bodyDefs)) for (const elite of [false, true]) {
    const f = fixture([{ enemyId: id, count: 1, elite }], [anchor(placementForEnemy(id), 0, 0, -18)]);
    const world = f.ctx.world = new CollisionWorld();
    world.addBox(-60, -1, -60, 60, 0, 60, 'floor');
    // A body can stand on the floor; a solid slab above its head is harmless.
    world.addBox(-2, 4, -20, 2, 5, -16, 'lintel');
    const wall = world.addBox(def.radius * (elite ? 1.25 : 1) + .14, 0, -19, 2, 3.5, -17, 'wall');
    f.advance(0, 1); assert.equal(f.warnings.length, 0, id + '/' + elite); assert.equal(f.spawns.length, 0);
    world.remove(wall); f.tick(1.3); assert.equal(f.warnings.length, 1, id + '/' + elite);
    f.tick(2.11); assert.equal(f.spawns.length, 1, id + '/' + elite);
  }
  for (const ceiling of [false, true]) for (const elite of [false, true]) {
    const f = fixture([{ enemyId: 'brute', count: 1, elite }], [anchor('assault', 0, 0, -18)]);
    const world = f.ctx.world = new CollisionWorld();
    if (ceiling) world.addBox(-2, 2.65, -20, 2, 4, -16, 'ceiling');
    else world.addBox(.88, 0, -19, 2, 4, -17, 'wall');
    f.advance(0, 2);
    assert.equal(f.spawns.length, elite ? 0 : 1, 'normal shield fits, elite shield does not: ceiling=' + ceiling);
  }
});

test('random fallback and final arrival recheck static body clearance and restart the full warning', () => {
  const f = fixture([{ enemyId: 'mortar', count: 1, elite: true }], []);
  const world = f.ctx.world = new CollisionWorld();
  const station = new THREE.Vector3(0, 0, -22), alternative = new THREE.Vector3(18, 0, -22);
  const wall = world.addBox(.7, 0, -23, 2, 3, -21, 'wall');
  f.ctx.nav.randomWalkable = (_target, _min, _max, out) => { out.copy(station); return true; };
  f.advance(0, 1); assert.equal(f.warnings.length, 0); assert.equal(f.spawns.length, 0);
  world.remove(wall); f.tick(1.3); assert.equal(f.warnings.length, 1);
  world.addBox(.7, 0, -23, 2, 3, -21, 'wall');
  f.ctx.nav.randomWalkable = (_target, _min, _max, out) => { out.copy(alternative); return true; };
  f.tick(2.11); assert.equal(f.spawns.length, 0); assert.ok(f.warnings[0].cancelled);
  f.tick(2.12); assert.equal(f.warnings.length, 2); assert.equal(f.spawns.length, 0);
  f.tick(2.91); assert.equal(f.spawns.length, 0); f.tick(2.93); assert.equal(f.spawns.length, 1);
  assert.ok(f.spawns[0].position.distanceTo(alternative) < 1e-8);
});

// ───────────── 场景文档据点（Unity EncounterSite.StartWave / Tick + SpawnStations.Pick）：region.site 存在才走 ─────────────

test('条目 arrivalDelay < 0 按解析后的站位角色取默认（Unity SpawnStations.DefaultArrival），没写仍按 0', async () => {
  const waves = await readFile(new URL('../src/enemies/Waves.ts', import.meta.url), 'utf8');
  const arrival = Object.fromEntries([...waves.match(/const ARRIVAL[^=]*= \{([^}]+)\}/)[1].matchAll(/(\w+): ([\d.]+)/g)].map(m => [m[1], Number(m[2])]));
  const frozen = JSON.parse(await readFile(new URL('./fixtures/spec/elite-affixes.json', import.meta.url), 'utf8')).stations.defaultArrival;
  assert.deepEqual({ ...DEFAULT_ARRIVAL }, arrival, '同 enemies/Waves.ts 的 ARRIVAL');
  assert.deepEqual({ ...DEFAULT_ARRIVAL }, { assault: 0, ...frozen }, '同 Unity 冻结规格');
  assert.equal(resolveArrivalDelay(-1, 'support'), .6); assert.equal(resolveArrivalDelay(undefined, 'support'), 0);
  assert.equal(resolveArrivalDelay(NaN, 'artillery'), 0); assert.equal(resolveArrivalDelay(1.5, 'artillery'), 1.5);
  for (const make of [entries => fixture(entries, [anchor('assault', 0, 0, -14)]), entries => scene(entries, [station(0, -14)])]) {
    const f = make([{ enemyId: 'mortar', count: 1, placement: 'artillery', arrivalDelay: -1 }, { enemyId: 'grunt', count: 1, arrivalDelay: -1 },
      { enemyId: 'archer', count: 1, arrivalDelay: -1 }, { enemyId: 'bomber', count: 1, placement: 'precision', arrivalDelay: -1 },
      { enemyId: 'shaman', count: 1 }]);
    f.tick(0);
    const delay = id => f.runner.pending.find(p => p.id === id).arrivalDelay;
    assert.equal(delay('mortar'), 1.2, '炮手'); assert.equal(delay('grunt'), 0, '前排');
    assert.equal(delay('archer'), .2, '条目 Auto：按敌人定义 / id 表落到远程');
    assert.equal(delay('bomber'), .9, '条目写了角色就按条目的');
    assert.equal(delay('shaman'), 0, '没写 = 0（网页旧编制）');
    assert.ok(f.runner.pending.find(p => p.id === 'mortar').warnAt >= 1.2);
  }
});

test('场景据点开波：条目 lane ≥ 0 代替轮换、holdBack 留最后一只晚 2.5 s 走侧翼、同条目第 k 只晚 k × stagger；白盒场地照旧', () => {
  const anchors = [station(0, -14, { lane: 0 }), station(10, -12, { lane: 1 }), station(-10, -12, { lane: 2 })];
  const f = scene([
    { enemyId: 'fire_rat', count: 3, holdBack: true, arrivalDelay: 0 },
    { enemyId: 'grunt', count: 2, lane: 2, arrivalDelay: 0 },
    { enemyId: 'archer', count: 3, holdBack: true, arrivalDelay: 0 },
  ], anchors, { stagger: .5 });
  f.tick(0);
  const of = id => f.runner.pending.filter(p => p.id === id).sort((a, b) => a.warnAt - b.warnAt);
  const rats = of('fire_rat');
  // Unity EncounterSite.StartWave：hold = holdBack && !elite && count ≥ 3 && def.role == Melee；late 那只 role = Flank、+2.5 s
  assert.deepEqual(rats.map(p => p.placement), ['assault', 'assault', 'flank']);
  assert.deepEqual(rats.map(p => +p.warnAt.toFixed(6)), [0, .5, 3.5], '第 k 只 +k × stagger，留下的那只再 +2.5');
  assert.deepEqual(rats.map(p => p.lane), [0, 0, 1], '主 lane 按波次轮换，侧翼走相邻的');
  assert.deepEqual(of('grunt').map(p => p.lane), [2, 2], '条目 lane ≥ 0 照用');
  assert.deepEqual(of('grunt').map(p => p.warnAt), [0, .5], '每个条目的 k 从 0 数');
  assert.deepEqual(of('archer').map(p => p.placement), ['ranged', 'ranged', 'ranged'], '不是近战（def.role ≠ melee）不留');
  assert.deepEqual(of('archer').map(p => +p.warnAt.toFixed(6)), [0, .5, 1]);
  // 精英 / 不满 3 只不留；缺省 stagger 0.18
  const g = scene([{ enemyId: 'fire_rat', count: 3, holdBack: true, elite: true }, { enemyId: 'fire_rat', count: 2, holdBack: true }], anchors);
  g.tick(0);
  assert.ok(g.runner.pending.every(p => p.placement === 'assault'));
  assert.deepEqual(g.runner.pending.filter(p => !p.elite).map(p => +p.warnAt.toFixed(6)).sort(), [0, .18]);
  // 白盒场地：不读条目 lane / holdBack，条目之间照旧累计 0.1–0.3 s 的随机间隔
  const w = fixture([{ enemyId: 'fire_rat', count: 3, holdBack: true }, { enemyId: 'grunt', count: 1, lane: 2 }], anchors, true);
  w.tick(0);
  assert.ok(w.runner.pending.every(p => p.placement === 'assault' && p.lane === 0));
  const times = w.runner.pending.map(p => p.warnAt).sort((a, b) => a - b);
  for (let i = 1; i < times.length; i++) assert.ok(times[i] - times[i - 1] >= .1 - 1e-9 && times[i] - times[i - 1] <= .3 + 1e-9);
});

test('场景据点的出生距离带：条目自己的优先，否则场地的；卡住 2 s 放宽到 6–48，6 s 接受走不到底的路（Unity EncounterSite.QueryFor）', () => {
  // 场地带 10–20：30 m 的站位先不选；卡住超过 2 s 放宽后才选上
  const far = station(0, -30);
  const f = scene([{ enemyId: 'grunt', count: 1 }], [far], { minPlayerDistance: 10, maxPlayerDistance: 20 });
  f.advance(0, 2); assert.equal(f.warnings.length, 0); assert.equal(f.runner.waitingForSpace, true);
  f.advance(2.1, 2.5); assert.equal(f.warnings.length, 1); assert.equal(f.runner.waitingForSpace, false);
  f.advance(2.6, 4); assert.equal(f.spawns.length, 1); near(f.spawns[0].at, far.position);
  assert.equal(f.warnings.length, 1, '放宽后选上的点，预警结束复检沿用同样的放宽，不反复换点重新预警');
  // 条目自己的带（3-4 熔流闸口的熔岩爬出 0–60）：5 m 的站位场地带和网页旧下限 10 m 都不许，条目带许
  const close = station(0, -5);
  const own = scene([{ enemyId: 'grunt', count: 1, minPlayerDistance: 0, maxPlayerDistance: 60 }], [close]);
  own.advance(0, 1); assert.equal(own.spawns.length, 1); near(own.spawns[0].at, close.position);
  const siteBand = scene([{ enemyId: 'grunt', count: 1 }], [close]);
  siteBand.advance(0, 1.9); assert.equal(siteBand.spawns.length, 0, '场地带 10–36');
  // 条目带上限也算：40 m 的站位在条目带 2–30 外（下限给 2：夹具的兜底只会落在玩家脚下的场地中心，带下限 0 会收下它）
  const capped = scene([{ enemyId: 'grunt', count: 1, minPlayerDistance: 2, maxPlayerDistance: 30 }], [station(0, -40)]);
  capped.advance(0, 1.9); assert.equal(capped.warnings.length, 0);
  // 路走不到底：场景据点卡住 6 s 后接受，白盒场地一直等。
  // 两种走不到底：路的终点差 3 m（Unity PathPartial）；不连通——UnityNavMesh 直接返回 false、只给起点（Unity 这时 CalculatePath 仍为 true、状态 Partial）
  const partial = (_from, to, out) => { out.push(to.clone().add(new THREE.Vector3(3, 0, 0))); return true; };
  const island = (from, _to, out) => { out.push(from.clone()); return false; };
  for (const findPath of [partial, island]) for (const sceneSite of [true, false]) {
    const g = sceneSite ? scene([{ enemyId: 'grunt', count: 1 }], [station(0, -16)]) : fixture([{ enemyId: 'grunt', count: 1 }], [anchor('assault', 0, 0, -16)], true);
    g.ctx.nav.findPath = findPath;
    g.advance(0, 5.8); assert.equal(g.warnings.length, 0);
    g.advance(5.9, 8); assert.equal(g.spawns.length, sceneSite ? 1 : 0, `${findPath === island ? '不连通' : '终点差 3 m'}：${sceneSite ? '场景据点 partialOk' : '白盒场地不接受'}`);
  }
});

test('场景据点的可达性照 Unity SpawnStations.Reachable：站位 → 玩家 6 m 内的导航点、全部导航区域；白盒场地照旧玩家 → 站位', () => {
  const calls = [];
  const record = (from, to, out, query) => { calls.push({ from: from.clone(), to: to.clone(), query }); out.push(to.clone()); return true; };
  // 玩家站在 2 m 高的箱子上：终点取他脚下的导航点；第四个参数要全部区域（UnityNavigation 不传时按敌人代理的掩码去掉攀爬区）
  const f = scene([{ enemyId: 'grunt', count: 1 }], [station(0, -16)]);
  f.ctx.player.position.set(0, 2, 0);
  f.ctx.nav.findPath = record;
  f.ctx.nav.nearestWalkable = (p, out) => { out.set(p.x, 0, p.z); return true; };
  f.advance(0, 1.2);
  assert.equal(f.spawns.length, 1);
  near(calls[0].from, new THREE.Vector3(0, 0, -16)); near(calls[0].to, new THREE.Vector3(0, 0, 0));
  assert.equal(calls[0].query?.areaMask, -1);
  // 6 m 内没有导航点：终点就是玩家
  calls.length = 0;
  const far = scene([{ enemyId: 'grunt', count: 1 }], [station(0, -16)]);
  far.ctx.player.position.set(0, 9, 0);
  far.ctx.nav.findPath = record;
  far.ctx.nav.nearestWalkable = (p, out) => { out.set(p.x, 0, p.z); return true; };
  far.advance(0, 1.2);
  near(calls[0].to, new THREE.Vector3(0, 9, 0));
  // 白盒场地：玩家 → 站位
  calls.length = 0;
  const w = fixture([{ enemyId: 'grunt', count: 1 }], [anchor('assault', 0, 0, -16)], true);
  w.ctx.nav.findPath = record;
  w.advance(0, 1.2);
  near(calls[0].from, new THREE.Vector3(0, 0, 0)); near(calls[0].to, new THREE.Vector3(0, 0, -16));
});

test('场景据点的全场在场上限 maxAlive：场上活着的 + 本场地正在预警的达到上限时，这一只 0.25 s 后再试', () => {
  const f = scene([{ enemyId: 'grunt', count: 4 }], [station(0, -14), station(8, -14), station(-8, -14), station(0, -22)], { maxAlive: 2, stagger: 0 });
  let peak = 0;
  for (let t = 0; t <= 4 + 1e-7; t += .1) {
    f.tick(t);
    peak = Math.max(peak, f.ctx.enemies.aliveCount() + f.runner.pending.filter(p => p.warned).length);
  }
  assert.equal(peak, 2); assert.equal(f.spawns.length, 2);
  assert.equal(f.runner.waitingForSpace, false, '在场上限不算选不到点');
  f.enemies.forEach(e => { e.alive = false; });
  f.advance(4.1, 6); assert.equal(f.spawns.length, 4); assert.equal(f.runner.done, true);
});

test('场景据点按出场方式筛站位、定生成点和入场动作（Unity SpawnStations.ModeFor / Accepts、EncounterSite.ResolvePresent / Spawn）', () => {
  assert.deepEqual(spawnModeFor(['appear', 'drop'], 'drop'), { want: 'drop', anyOfWant: true });
  assert.deepEqual(spawnModeFor(['appear', 'gate'], 'drop'), { want: 'appear', anyOfWant: true }, '没有这种站位：退回现身');
  assert.deepEqual(spawnModeFor(['gate'], 'appear'), { want: 'appear', anyOfWant: false }, '一个现身站位都没有：用全部');
  assert.equal(acceptsMode('gate', 'appear', false), true); assert.equal(acceptsMode('gate', 'appear', true), false);
  const one = (entry, anchors, until = 1.6) => { const f = scene([{ count: 1, ...entry }], anchors); f.advance(0, until); assert.equal(f.spawns.length, 1); return f; };
  const appear = station(14, 0);
  // 跃下：只在跃下站位里选（现身站位分更高也不选），生在落点、从起跳点跳下
  const drop = station(8, -16, { mode: 5, dropFrom: new THREE.Vector3(8, 6, -24) }), front = station(0, -14);
  let f = one({ enemyId: 'grunt', via: 5 }, [front, drop]);
  near(f.spawns[0].at, drop.position); assert.equal(f.spawns[0].entrance.kind, 'jump');
  near(f.spawns[0].entrance.from, drop.dropFrom); near(f.spawns[0].entrance.to, drop.position);
  // Unity EncounterSite.Warn：Drop 只给 0.05 s、没有地面圈（露头 0.6 s 算在入场动作里）；不用入场点导演的 0.8 s
  assert.equal(f.warnings.length, 0, '跃下不画出生圈');
  assert.ok(f.spawns[0].time <= .1 + 1e-7, `跃下 0.05 s 后就生成到墙头（${f.spawns[0].time}）`);
  // 跃下站位没给起跳点：按现身
  f = one({ enemyId: 'grunt', via: 5 }, [front, station(8, -16, { mode: 5 })]);
  near(f.spawns[0].at, new THREE.Vector3(8, 0, -16)); assert.equal(f.spawns[0].entrance, null);
  // 现身条目只用现身站位：跃下站位分更高也不选
  const dropBetter = station(0, -13, { mode: 5, dropFrom: new THREE.Vector3(0, 6, -20) });
  f = one({ enemyId: 'grunt' }, [dropBetter, appear]);
  near(f.spawns[0].at, appear.position); assert.equal(f.spawns[0].entrance, null);
  // 要特殊方式、场地里没有这种站位：退回现身站位（别的特殊站位也不用）
  const gate = station(0, -13, { mode: 6, gate: new THREE.Vector3(0, 0, -24), gateDoor: 'Architecture/宫门/Deck' });
  f = one({ enemyId: 'grunt', via: 5 }, [gate, appear]);
  near(f.spawns[0].at, appear.position);
  // 场地里一个现身站位都没有（3-4 熔流闸口）：现身条目用全部站位，出场按现身
  f = one({ enemyId: 'grunt' }, [gate]);
  near(f.spawns[0].at, gate.position, '现身条目在增援门站位上现身，不从门后出来');
  // 增援门：没有门的生在门后（出生圈也画在门后），预告 1.1 s，不做位移；没给门后点就生在站位
  const gateOpen = station(0, -13, { mode: 6, gate: new THREE.Vector3(0, 0, -24) });
  f = one({ enemyId: 'grunt', via: 6 }, [gateOpen, appear]);
  near(f.spawns[0].at, gateOpen.gate); near(f.warnings[0].pos, gateOpen.gate);
  assert.ok(Math.abs(f.warnings[0].duration - cueTime('gate')) < 1e-9); assert.ok(f.spawns[0].time >= 1.1 - 1e-7);
  assert.equal(f.spawns[0].entrance, null);
  f = one({ enemyId: 'grunt', via: 6 }, [station(0, -13, { mode: 6 }), appear]);
  near(f.spawns[0].at, new THREE.Vector3(0, 0, -13));
  // 站位带着门（gateDoor：3-1 宫门瓮城的熔铁闸）：Unity 先开门再从门后出来，网页这一轮不开门 → 在门外集结点出生，不关死在门后
  f = one({ enemyId: 'grunt', via: 6 }, [gate, appear]);
  near(f.spawns[0].at, gate.position, '门不开就不从门后出来'); near(f.warnings[0].pos, gate.position);
  assert.ok(Math.abs(f.warnings[0].duration - cueTime('gate')) < 1e-9);
  // 飞临：会飞的生在站位、从入场点飞到站位上方 2 m；不会飞的照现身（站位仍在飞临站位里选）
  const fly = station(-6, -18, { mode: 4, entry: new THREE.Vector3(-6, 12, -40) });
  f = one({ enemyId: 'fire_crow', via: 4 }, [appear, fly]);
  near(f.spawns[0].at, fly.position); assert.equal(f.spawns[0].entrance.kind, 'fly');
  near(f.spawns[0].entrance.from, fly.entry); near(f.spawns[0].entrance.to, new THREE.Vector3(-6, 2, -18));
  f = one({ enemyId: 'grunt', via: 4 }, [appear, fly]);
  near(f.spawns[0].at, fly.position); assert.equal(f.spawns[0].entrance, null);
  // 飞临站位没给入场点：从场地外侧 22 m、高 14 m 处来
  f = one({ enemyId: 'fire_crow', via: 4 }, [station(0, -16, { mode: 4 })]);
  near(f.spawns[0].entrance.from, new THREE.Vector3(0, 14, -38));
  // 余烬起身只给炭童：预告 1.0 s，起身溅火星；别的敌人在余烬站位上照现身
  const ember = station(4, -15, { mode: 2 });
  f = one({ enemyId: 'tantong', via: 2 }, [appear, ember]);
  near(f.spawns[0].at, ember.position); assert.ok(Math.abs(f.warnings[0].duration - cueTime('ember')) < 1e-9);
  assert.equal(f.bursts.length, 1); near(f.bursts[0].pos, ember.position);
  f = one({ enemyId: 'grunt', via: 2 }, [appear, ember]);
  near(f.spawns[0].at, ember.position); assert.ok(Math.abs(f.warnings[0].duration - .8) < 1e-9); assert.equal(f.bursts.length, 0);
  // 熔岩爬出：生在熔岩里的冒出点（出生圈也在那），从熔岩面上方跳上岸到站位；火鼍只在冒出点溅一团、不跳；没给冒出点按现身
  const lava = station(0, -15, { mode: 3, entry: new THREE.Vector3(0, -1, -22) });
  f = one({ enemyId: 'fire_rat', via: 3 }, [appear, lava]);
  near(f.spawns[0].at, lava.entry); near(f.warnings[0].pos, lava.entry); assert.equal(f.spawns[0].entrance.kind, 'hop');
  near(f.spawns[0].entrance.from, new THREE.Vector3(0, -.6, -22)); near(f.spawns[0].entrance.to, lava.position);
  f = one({ enemyId: 'tuo', via: 3 }, [appear, lava]);
  near(f.spawns[0].at, lava.entry); assert.equal(f.spawns[0].entrance, null); near(f.bursts[0].pos, lava.entry);
  f = one({ enemyId: 'grunt', via: 3 }, [appear, station(0, -15, { mode: 3 })]);
  near(f.spawns[0].at, new THREE.Vector3(0, 0, -15)); assert.equal(f.spawns[0].entrance, null);
  // 没给冒出点、区域接了熔岩查询（StageDirector ← MechanismSystem.lava）：站位 8 m 内最近的熔岩点，再往熔岩里推 2.5 m 当冒出点（Unity LavaField.NearestLava）；
  // 冒出点放到熔岩面上（Unity AboveLava：熔岩面 + 0.4 起跳），火鼍不抬
  const asked = [], lavaField = surface => ({
    nearestLava: (from, max) => { asked.push([from.clone(), max]); return { lava: { x: from.x, y: -1, z: from.z - 4 } }; },
    surfaceHeight: () => surface,
  });
  f = scene([{ enemyId: 'fire_rat', count: 1, via: 3 }], [appear, station(0, -15, { mode: 3 })], {}, { lava: lavaField(NaN) }); f.advance(0, 1.6);
  assert.equal(f.spawns.length, 1); near(asked[0][0], new THREE.Vector3(0, 0, -15)); assert.equal(asked[0][1], 8);
  near(f.spawns[0].at, new THREE.Vector3(0, -1, -21.5)); near(f.warnings[0].pos, new THREE.Vector3(0, -1, -21.5));
  assert.equal(f.spawns[0].entrance.kind, 'hop'); near(f.spawns[0].entrance.to, new THREE.Vector3(0, 0, -15));
  f = scene([{ enemyId: 'fire_rat', count: 1, via: 3 }], [appear, station(0, -15, { mode: 3 })], {}, { lava: lavaField(-.5) }); f.advance(0, 1.6);
  near(f.spawns[0].at, new THREE.Vector3(0, -.5, -21.5)); near(f.spawns[0].entrance.from, new THREE.Vector3(0, -.1, -21.5), '熔岩面 + 0.4 起跳');
  f = scene([{ enemyId: 'fire_rat', count: 1, via: 3 }], [appear, lava], {}, { lava: lavaField(-.5) }); f.advance(0, 1.6);
  near(f.spawns[0].at, new THREE.Vector3(0, -.5, -22), '摆了冒出点也按熔岩面起跳');
  f = scene([{ enemyId: 'tuo', count: 1, via: 3 }], [appear, lava], {}, { lava: lavaField(-.5) }); f.advance(0, 1.6);
  near(f.spawns[0].at, lava.entry, '火鼍生在冒出点本身');
  // 附近找不到熔岩：照现身
  f = scene([{ enemyId: 'fire_rat', count: 1, via: 3 }], [appear, station(0, -15, { mode: 3 })], {}, { lava: { nearestLava: () => null, surfaceHeight: () => NaN } }); f.advance(0, 1.6);
  near(f.spawns[0].at, new THREE.Vector3(0, 0, -15)); assert.equal(f.spawns[0].entrance, null);
  // 埋伏条目（这一轮不预生成）：只在埋伏站位里选，照现身出生
  const post = station(5, -15, { mode: 1, facing: new THREE.Vector3(0, 0, 1) });
  f = one({ enemyId: 'grunt', via: 1 }, [appear, post]);
  near(f.spawns[0].at, post.position); assert.equal(f.spawns[0].entrance, null); assert.ok(Math.abs(f.warnings[0].duration - .8) < 1e-9);
  // 白盒场地：不按方式筛、不做出场动作
  const w = fixture([{ enemyId: 'grunt', count: 1, via: 5 }], [dropBetter, appear], true);
  w.advance(0, 1.2); near(w.spawns[0].at, dropBetter.position); assert.equal(w.spawns[0].entrance, null);
});

test('场景据点的站位按 spread 散开（Unity SpawnStations.Pick）：站位外 spread 处一圈 6 个确定的点、各自打分比中心低 0.3；吸附导航网格，高台吸到台下不要；白盒场地不散', () => {
  const st = station(0, -16, { spread: 3 });
  /** p 在不在 st 的散开圈上：半径 spread，角度 = 朝玩家方向 a0 + 30° + k × 60° */
  const onRing = (p, a0, center = st.position, spread = 3) => {
    const dx = p.x - center.x, dz = p.z - center.z, k = (Math.atan2(dx, dz) - a0 - Math.PI / 6) / (Math.PI / 3);
    return Math.abs(Math.hypot(dx, dz) - spread) < 1e-6 && Math.abs(k - Math.round(k)) < 1e-6;
  };
  /** 只放过 ok 的点（其余用 world.overlapsBody 挡掉：身体放不下） */
  const only = (f, ok) => { f.ctx.world.overlapsBody = (x, y, z) => !ok(new THREE.Vector3(x, y, z)); };
  const isCenter = p => Math.hypot(p.x - st.position.x, p.z - st.position.z) < 1e-6;
  // 远程（理想距离 16.5 m）：站位本身离玩家 16 m，比圈上的点分高，先试中心
  let f = scene([{ enemyId: 'archer', count: 1 }], [st]);
  f.ctx.nav.randomWalkable = () => { throw new Error('散开点是确定的，不再随机取'); };
  f.advance(0, 1.2); near(f.spawns[0].at, st.position, '中心分高先试中心');
  // 中心放不下：用圈上的点；正面（理想 13 m）朝玩家那两个（±30°）离理想距离最近、分最高
  f = scene([{ enemyId: 'grunt', count: 1 }], [st]);
  only(f, p => !isCenter(p));
  f.advance(0, 1.2);
  assert.ok(onRing(f.spawns[0].at, 0), `圈上的点 ${f.spawns[0].at.toArray()}`);
  assert.ok(Math.abs(Math.abs(f.spawns[0].at.x) - 1.5) < 1e-6 && f.spawns[0].at.z > -16, '朝玩家的 ±30° 那两个');
  // 圈从「朝玩家」方向转开：玩家在站位正东，a0 = 90°
  f = scene([{ enemyId: 'grunt', count: 1 }], [st]);
  f.ctx.player.position.set(16, 0, -16);
  only(f, p => !isCenter(p));
  f.advance(0, 1.2); assert.ok(onRing(f.spawns[0].at, Math.PI / 2), `玩家在东边时的圈 ${f.spawns[0].at.toArray()}`);
  // 圈上的点离导航网格 2.6 m（> 2.5 m）：吸不上，都不要（中心也放不下 → 选不到）
  f = scene([{ enemyId: 'grunt', count: 1 }], [st]);
  only(f, p => !isCenter(p));
  f.ctx.nav.nearestWalkable = (p, out) => { out.copy(p); if (onRing(p, 0)) out.x += 2.6; return true; };
  f.advance(0, 1.2); assert.equal(f.spawns.length, 0, '吸附半径 2.5 m');
  // 高台站位：圈上的点吸到台下（高差 > 1.2 m）不要；吸在台面上（高差 0.5 m，1.5 m 内）就用吸附后的点
  const deck = station(0, -16, { spread: 3, elevated: true, position: new THREE.Vector3(0, 4, -16) });
  f = scene([{ enemyId: 'archer', count: 1 }], [deck]);
  only(f, p => !isCenter(p));
  f.ctx.nav.nearestWalkable = (p, out) => { out.set(p.x, onRing(p, 0, deck.position) ? 0 : p.y, p.z); return true; };
  f.advance(0, 1.2); assert.equal(f.spawns.length, 0, '散点吸到台下不用');
  f = scene([{ enemyId: 'archer', count: 1 }], [deck]);
  only(f, p => !isCenter(p));
  f.ctx.nav.nearestWalkable = (p, out) => { out.set(p.x, onRing(p, 0, deck.position) ? 3.5 : p.y, p.z); return true; };
  f.advance(0, 1.2); assert.equal(f.spawns.length, 1); assert.equal(f.spawns[0].at.y, 3.5, '出生点 = 吸附后的点');
  // 白盒场地不散
  const w = fixture([{ enemyId: 'grunt', count: 1 }], [{ ...anchor('assault', 0, 0, -16), spread: 3 }], true);
  w.advance(0, 1.2); near(w.spawns[0].at, new THREE.Vector3(0, 0, -16));
});

test('场景据点的冲锋型（Unity SpawnStations.ProfileOf(role, charger)）：不管角色一律 16–26 m、方向分 ×2.4；白盒场地照旧按角色', () => {
  // 玩家在场地中心、面朝 −Z：13 m 和 21 m 两个站位都在正前方
  const close = station(0, -13), far = station(0, -21);
  let f = scene([{ enemyId: 'grunt', count: 1 }], [close, far]); f.advance(0, 1.2);
  near(f.spawns[0].at, close.position, '正面：理想 13 m');
  f = scene([{ enemyId: 'tomb_beast', count: 1 }], [close, far]); f.advance(0, 1.2);
  near(f.spawns[0].at, far.position, '冲锋型：理想 21 m，从场地远端冲过来');
  // 方向分权重：正侧面 21 m（距离正好、方向 0）对正前方 11 m（差 10 m −1.3、方向 +1）：权重 1.2 选侧面，冲锋型 ×2.4 选正前方
  const side = station(21, 0), front = station(0, -11);
  f = scene([{ enemyId: 'tomb_beast', count: 1 }], [side, front]); f.advance(0, 1.2);
  near(f.spawns[0].at, front.position, '冲锋型方向分 ×2.4');
  const w = fixture([{ enemyId: 'tomb_beast', count: 1 }], [anchor('auto', 0, 0, -13), anchor('auto', 0, 0, -21)], true); w.advance(0, 1.2);
  near(w.spawns[0].at, new THREE.Vector3(0, 0, -13), '白盒场地按角色（正面 13 m）');
});

test('场景据点的理想方向按文档镜像反转（spawn-stations-and-modes.md §2.7）：Unity 导出的文档（site.mirrored）偏到 Unity 的那一侧，网页原生的照 +θ', () => {
  // 玩家在场地中心南 20 m（轴线朝 −Z），两个侧翼站位在场地东西两侧，离玩家一样远：只差方向
  const west = station(-12, 0), east = station(12, 0);
  const pick = mirrored => {
    const f = scene([{ enemyId: 'bomber', count: 1, placement: 'flank', lane: 0 }], [west, east], { mirrored });
    f.ctx.player.position.set(0, 0, 20); f.advance(0, 1.4); return f.spawns[0].at;
  };
  near(pick(undefined), west.position, '网页原生：axis + π/2');
  near(pick(true), east.position, 'Unity 镜像来的：axis − π/2');
});

test('场景据点的打散读场地级 6 s 的 recent（Unity EncounterSite.recent）：上一波 4 s 内刚出过怪的站位被挤开，6 s 后忘掉', () => {
  const a = station(0, -13), b = station(6, -13);
  // 夹具自己的那个 runner 不出怪（只借它的 ctx / arena / 区域和计时）
  const f = scene([], [a, b]);
  const waves = [{ entries: [{ enemyId: 'grunt', count: 1 }] }, { entries: [{ enemyId: 'grunt', count: 1 }], triggerRemaining: 1, delay: 0 },
    { entries: [{ enemyId: 'grunt', count: 1 }], triggerRemaining: 2, delay: 6.5 }];
  const runner = new WaveRunner(f.ctx, f.arena, waves, 0, new THREE.Vector3(0, 0, -30), () => {}, f.runner.spawnRegion);
  for (let t = 0; t <= 10 + 1e-7; t += .1) { f.tick(t); runner.update(t); }
  const at = f.spawns.map(e => e.at);
  assert.equal(at.length, 3);
  near(at[0], a.position, '第一波：正前方分最高');
  near(at[1], b.position, '第二波（不到 1 s 后）：a 在 recent 里（刚用过 −1.5、挤 −5.6），换 b');
  near(at[2], a.position, '第三波（6 s 后）：recent 删掉了，回到 a');
});

test('场景据点每次选点最多算 10 条路（Unity SpawnStations.MaxPathsPerPick），预警 / 出生前复检不限', () => {
  const stations = [...Array(12)].map((_, i) => station(Math.sin(i) * 15, -Math.abs(Math.cos(i)) * 15 - 2, { spread: 2 }));
  const f = scene([{ enemyId: 'grunt', count: 1 }], stations, {}, { maxRadius: 30 });
  let calls = 0;
  f.ctx.nav.findPath = (from, _to, out) => { calls++; out.push(from.clone()); return false; };
  f.tick(0);
  assert.equal(calls, 20, '开波预选一次 + 到点再选一次，每次 10 条（84 个候选、兜底 24 次都不再算）');
});

test('场景据点的兜底随机找点照 Unity：在场地高度上、沿理想方向 ±0.65 rad、半径 rand(0.25, 1) × arenaRadius；吸附超过 2.5 m（别的楼层）不要', () => {
  // 没有站位、也没有场地中心候选：直接兜底。场地中心高 5 m、半径 20 m；玩家在场地中心、面朝 −Z
  const site = { y: 5 };
  let f = scene([{ enemyId: 'grunt', count: 1 }], [], site, { maxRadius: 20 });
  f.ctx.player.position.set(0, 5, 0);
  const asked = [];
  f.ctx.nav.nearestWalkable = (p, out) => { asked.push(p.clone()); out.copy(p); return true; };
  f.advance(0, 1.2);
  assert.equal(f.spawns.length, 1);
  const at = f.spawns[0].at, r = Math.hypot(at.x, at.z), heading = Math.atan2(at.x, at.z);
  assert.equal(at.y, 5, '采样在场地自己的高度（不是关卡出生点 floorY）');
  assert.ok(r >= 10 - 1e-9 && r <= 20 + 1e-9, `半径 ${r}`);
  assert.ok(Math.abs(Math.atan2(Math.sin(heading - Math.PI), Math.cos(heading - Math.PI))) <= .65 + 1e-9, `方向 ${heading}`);
  const samples = asked.filter(p => Math.hypot(p.x, p.z) > 1e-9); // 去掉玩家脚下那次（可达性终点）
  assert.ok(samples.length > 0 && samples.every(p => p.y === 5 && Math.hypot(p.x, p.z) >= 5 - 1e-9 && Math.hypot(p.x, p.z) <= 20 + 1e-9), '采样半径 5–20 m、高度 5');
  // 吸附到 30 m 上方的另一层（3-2 的井口）：不要
  f = scene([{ enemyId: 'grunt', count: 1 }], [], site, { maxRadius: 20 });
  f.ctx.player.position.set(0, 5, 0);
  f.ctx.nav.nearestWalkable = (p, out) => { out.set(p.x, p.y + 30, p.z); return true; };
  f.advance(0, 1.2); assert.equal(f.spawns.length, 0);
});

test('场景据点不查场地半径 / 房间轮廓、不把场地中心当候选（一个站位都没有时才用）；白盒场地照旧', () => {
  const tight = { maxRadius: 12, contains: p => Math.hypot(p.x, p.z) <= 12 };
  let f = scene([{ enemyId: 'grunt', count: 1 }], [station(0, -20)], {}, tight);
  f.advance(0, 1.2); assert.equal(f.spawns.length, 1, '场地半径外的站位照样能选（Unity 有 83 个站位在 arenaRadius 外）');
  const w = fixture([{ enemyId: 'grunt', count: 1 }], [anchor('auto', 0, 0, -20)], { minRadius: 0, ...tight });
  w.advance(0, 1.2); assert.equal(w.spawns.length, 0, '白盒场地照旧挡在半径外');
  const center = new THREE.Vector3(0, 0, -15);
  f = scene([{ enemyId: 'grunt', count: 1 }], [station(0, -5)]); f.arena.spawnPoints = [center];
  f.advance(0, 1.2); assert.equal(f.spawns.length, 0, '有站位（都不安全）时不退到场地中心');
  f = scene([{ enemyId: 'grunt', count: 1 }], []); f.arena.spawnPoints = [center];
  f.advance(0, 1.2); assert.equal(f.spawns.length, 1); near(f.spawns[0].at, center, '一个站位都没有：用场地中心');
  const w2 = fixture([{ enemyId: 'grunt', count: 1 }], [anchor('auto', 0, 0, -5)], true); w2.arena.spawnPoints = [center];
  w2.advance(0, 1.2); assert.equal(w2.spawns.length, 1, '白盒场地照旧把场地中心当候选'); near(w2.spawns[0].at, center);
});

function simulateGenerated(L, position, arena, plans, region, firstAt) {
  const world = new CollisionWorld(), pad = L.wallThickness + 12;
  world.addBox(L.minX - pad, L.floorY - 4, L.minZ - pad, L.maxX + pad, L.floorY, L.maxZ + pad, 'floor');
  for (const b of L.boxes) world.addBox(b.minX, b.minY, b.minZ, b.maxX, b.maxY, b.maxZ, b.tag, b.noRaycast);
  let time = 0;
  const enemies = [], starts = [], warnings = [], spawns = [];
  const ctx = { world, rng: new Rng(20261004), time: { now: 0 }, run: { difficulty: 1 },
    player: { position: position.clone(), yaw: L.playerYaw },
    fx: { groundWarning(pos, _r, duration) {
      const warning = { position: pos.clone(), time, duration, end: Infinity }; warnings.push(warning);
      return () => { warning.end = time; };
    }, shake() {} }, audio: { play() {} },
    enemies: { list: enemies, aliveCount: () => enemies.filter(e => e.alive).length,
      spawn(id, options) {
        const def = bodyDefs[id], scale = options.elite ? 1.25 : 1, pos = options.position.clone();
        assert.equal(world.overlapsBody(pos.x, pos.y, pos.z, def.radius * scale + .15, def.height * scale + .1), null);
        const e = { id, alive: true, position: pos, radius: def.radius * scale, time, elite: !!options.elite,
          wave: starts.length - 1 }; enemies.push(e); spawns.push(e); return e;
      } },
  };
  ctx.nav = new NavGrid(ctx); ctx.nav.build(arena);
  ctx.nav.setRamps(L.ramps.map(r => ({ ...r, topY: L.floorY + r.top,
    foot: new THREE.Vector3(r.foot.x, L.floorY, r.foot.z), head: new THREE.Vector3(r.head.x, L.floorY + r.top, r.head.z) })));
  assert.ok(ctx.nav.isWalkable(position.x, position.z), L.adventure.designId + ': probe player must stand on the actual navigation grid at ' + position.toArray());
  assert.equal(world.overlapsBody(position.x, position.y, position.z, .4, 1.8), null, 'probe player must fit its position');
  const runner = new WaveRunner(ctx, arena, plans, firstAt, new THREE.Vector3(L.bossPoint.x, L.floorY, L.bossPoint.z),
    index => starts.push({ index, time }), region);
  for (let step = 0; step <= 400; step++) {
    time = step / 10; ctx.time.now = time;
    // Model combat completion without moving the player or bypassing queued arrivals.
    for (const e of enemies) if (time - e.time >= 2.5) e.alive = false;
    runner.update(time);
    if (runner.done) break;
  }
  const actual = spawns.length, expected = total(plans);
  const arrivals = starts.map(s => spawns.filter(e => e.wave === s.index).map(e => e.time - s.time));
  for (const e of spawns) {
    const warning = warnings.find(w => w.position.distanceTo(e.position) < 1e-8 && w.end === e.time && e.time - w.time >= .8 - 1e-7);
    assert.ok(warning && e.time - warning.time >= .8 - 1e-7, 'generated stage must retain its complete visible warning');
  }
  return { actual, expected, done: runner.done, elapsed: time, spawns,
    first: arrivals.flatMap(a => a.length ? [Math.min(...a)] : []),
    last: arrivals.flatMap(a => a.length ? [Math.max(...a)] : []),
    pending: runner.pending.map(p => ({ id: p.id, elite: p.elite, role: p.placement, pos: p.pos?.toArray() ?? null })) };
}

function altarEntrance(L, arena, desired) {
  // Choose a legal standing cell on the approach, rather than assume every
  // fractional point three metres from the objective occupies a clear nav cell.
  const world = new CollisionWorld();
  for (const b of L.boxes) world.addBox(b.minX, b.minY, b.minZ, b.maxX, b.maxY, b.maxZ, b.tag, b.noRaycast);
  const nav = new NavGrid({ world, time: { now: 0 }, rng: new Rng(20261004), enemies: { list: [] } }); nav.build(arena);
  const point = desired.clone();
  if (!nav.isWalkable(point.x, point.z)) assert.ok(nav.nearestWalkable(desired, point), 'altar approach needs a legal standing cell');
  assert.ok(point.distanceTo(desired) <= 1.5 && point.distanceTo(arena.center) <= 4.1, L.adventure.designId + ': entry probe ' + desired.toArray() + '→' + point.toArray() + ' must stay on the approach and inside altar interaction range of ' + arena.center.toArray());
  assert.equal(world.overlapsBody(point.x, point.y, point.z, .4, 1.8), null);
  return point;
}

test('seed 20261004: all generated encounter centres and altar entrances flush every real wave, including elite shields', t => {
  const failures = [], summaries = [], first = [], last = [];
  let scenarios = 0, complete = 0, eliteShields = 0;
  const v = (p, L) => new THREE.Vector3(p.x, L.floorY, p.z);
  for (let chapter = 0; chapter < 3; chapter++) for (let index = 0; index < 4; index++) {
    const node = stage(chapter, index);
    const L = generateLevel(new Rng(20261004 ^ (chapter * 7919 + index * 104729 + 17)), node, { adventure: true });
    assert.ok(L.adventure?.encounters?.length, 'the probe must test the actual semi-open layout');
    const base = { minX: L.minX, minZ: L.minZ, maxX: L.maxX, maxZ: L.maxZ, floorY: L.floorY,
      center: v(L.adventure.objective, L), spawnPoints: L.spawnPoints.map(p => v(p, L)),
      spawnAnchors: L.adventure.spawnAnchors.map(a => ({ position: v(a, L), role: a.role, lane: a.lane })) };
    let population = 0;
    const check = (label, pos, arena, plans, region, firstAt) => {
      const result = simulateGenerated(L, pos, arena, plans, region, firstAt); scenarios++;
      if (result.actual !== result.expected || !result.done) failures.push({ slot: (chapter + 1) + '-' + (index + 1), label, ...result });
      else complete++;
      first.push(...result.first); last.push(...result.last);
      eliteShields += result.spawns.filter(e => e.id === 'brute' && e.elite).length;
      return result;
    };
    for (const [ordinal, e] of L.adventure.encounters.entries()) {
      const anchors = e.anchors.map(a => ({ position: v(a, L), role: a.role, lane: a.lane }));
      const arena = { ...base, center: v(e, L), spawnPoints: anchors.map(a => a.position), spawnAnchors: anchors };
      const plans = buildEncounterWaves({ rng: new Rng(20261004) }, node, e.kind, ordinal); population += total(plans);
      check(e.id, v(e, L), arena, plans, { center: arena.center, minRadius: 0, maxRadius: e.arenaRadius, minPlayerDistance: 10 }, .4);
    }
    const approach = L.adventure.paths.find(path => path.points.at(-1).x === L.adventure.objective.x && path.points.at(-1).z === L.adventure.objective.z);
    assert.ok(approach, 'altar entrance must come from an actual route');
    const direction = v(approach.points.at(-2), L).sub(base.center).normalize();
    const entrance = altarEntrance(L, base, base.center.clone().addScaledVector(direction, 3));
    const region = { center: base.center, minRadius: 12, maxRadius: 23, minPlayerDistance: 12 };
    const plans = buildWaves({ rng: new Rng(20261004) }, node); population += total(plans);
    check('altar-entrance', entrance, base, plans, region, 2);
    // Elite branch keeps the same real geometry, and may promote the wide shield body.
    const elitePlans = buildWaves({ rng: new Rng(20261004) }, { ...node, type: 'elite' });
    check('elite-altar-entrance', entrance, base, elitePlans, region, 2);
    const shieldWave = plans.find(w => w.entries.some(e => e.enemyId === 'brute'));
    if (shieldWave) {
      const shield = shieldWave.entries.find(e => e.enemyId === 'brute');
      check('elite-shield-clearance', entrance, base,
        [{ entries: [{ ...shield, count: 1, elite: true }], triggerRemaining: 0 }], region, 2);
    }
    assert.ok(population >= 18 && population <= 30, 'real generated encounters + altar exceed the slot population budget');
    summaries.push((chapter + 1) + '-' + (index + 1) + ':' + population);
  }
  assert.equal(failures.length, 0, JSON.stringify(failures)); assert.ok(eliteShields > 0, 'wide elite bodies must actually arrive');
  t.diagnostic('Generated population ' + summaries.join(' '));
  t.diagnostic('Completed ' + complete + '/' + scenarios + ' fixed-position simulations; elite shields=' + eliteShields
    + '; wave start→first=' + Math.min(...first).toFixed(1) + '..' + Math.max(...first).toFixed(1)
    + 's; wave start→last=' + Math.min(...last).toFixed(1) + '..' + Math.max(...last).toFixed(1) + 's');
});
