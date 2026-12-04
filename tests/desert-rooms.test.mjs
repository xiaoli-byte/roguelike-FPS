// 第一章房间链（src/world/desert/rooms/）：按种子把房间模块拼成一关。
// 锁住：每个种子拼出来的图都走得通（主线通、净宽 ≥ 4 m、入场点都走得到、地窟连得上）、每间战斗房两头都有结界、
// 精英房前面是补给站、遭遇一间一场按顺序开、编得出能玩的场景文档；node 里默认还是手写大图（脚本和别的测试看的是它们）。
import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

registerHooks({
  resolve(specifier, context, next) {
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
      const file = fileURLToPath(new URL(specifier, context.parentURL));
      if (!/\.[cm]?[jt]s$/i.test(file)) for (const candidate of [`${file}.ts`, `${file}/index.ts`]) if (existsSync(candidate)) return { url: pathToFileURL(candidate).href, shortCircuit: true };
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.startsWith('file:') && url.endsWith('.ts')) return { format: 'module', source: stripTypeScriptTypes(readFileSync(fileURLToPath(url), 'utf8'), { mode: 'transform' }), shortCircuit: true };
    return next(url, context);
  },
});

const { WHITEBOXES, buildTerrain, probeWhitebox, WB_METRICS } = await import('../src/world/desert/whitebox/index.ts');
const { RECIPES, generateStage } = await import('../src/world/desert/rooms/generate.ts');
const { dressWhitebox } = await import('../src/world/desert/whitebox/dress.ts');
const { buildStage } = await import('../src/world/desert/rooms/build.ts');
const { roomPlay, vaultPlan } = await import('../src/world/desert/rooms/play.ts');
const { roomsEnabled, setRoomsSeed, stageSeed } = await import('../src/world/desert/rooms/active.ts');
const { compileWhitebox } = await import('../src/world/desert/redo/compile.ts');
const { PLAY } = await import('../src/world/desert/redo/play.ts');
const { ENEMY_DEFS } = await import('../src/enemies/defs.ts').catch(() => ({ ENEMY_DEFS: null }));

const SEEDS = [1, 7, 20261201, 58375422, 0xdecaf, 99991];
const ROSTER = new Set(['jerboa_blade', 'scorpion_archer', 'fire_rat', 'mirage_toad', 'sand_wraith', 'tomb_beast', 'apsara', 'fuyue']);
// 天生精英（定义上 rank: 'elite'）：波次条目不用再标 elite
const BORN_ELITE = new Set(['fuyue']);

test('node 里默认是手写大图：登记表里的图不带房间表', () => {
  assert.equal(roomsEnabled(), false);
  for (const [id, spec] of Object.entries(WHITEBOXES)) assert.equal(spec.rooms, undefined, `${id} 不该是房间链`);
});

for (const id of Object.keys(RECIPES)) {
  for (const seed of SEEDS) {
    test(`${id} 种子 ${seed}：拼出来的图走得通`, () => {
      // 进游戏的那条路：拼完跑探针，没过就换盐重拼（rooms/build.ts）
      const built = buildStage(id, seed), gen = built.spec, L = gen.rooms;
      assert.ok(built.attempts <= 3, `重拼了 ${built.attempts} 次`);
      const report = probeWhitebox(buildTerrain(built.dressed));
      const main = report.routes.find(r => r.kind === 'main');
      assert.equal(report.failures, 0, report.rows.filter(r => r.ok === false).map(r => `${r.kind} ${r.id} ${r.detail}`).join('；') + report.routes.flatMap(r => r.problems).join('；'));
      assert.ok(main.ok && main.minWidth >= WB_METRICS.mainWidth, `主线最窄 ${main.minWidth.toFixed(1)} m`);
      // 体量：一关 380–480 m（房间本身就是仗，夹道十几米）
      assert.ok(main.length > 360 && main.length < 500, `主线 ${Math.round(main.length)} m`);
      // 金色裂缝通进地窟
      assert.ok(L.crack, '没有金色裂缝');
      assert.ok(report.routes.find(r => r.id === 'vault')?.ok, '地窟连不上主线');
      assert.equal(L.rooms[L.crack.room].kind, 'vault');
      // 房间：起点 → 战斗房 … → 补给站 → 精英房 → 出口
      const chain = L.rooms.filter(r => r.kind !== 'vault').map(r => r.kind);
      assert.equal(chain[0], 'start');
      assert.equal(chain.at(-1), 'exit');
      const elite = chain.indexOf('elite');
      assert.ok(elite > 0 && chain[elite - 1] === 'supply', `精英房前面不是补给站：${chain.join('→')}`);
      assert.ok(L.camp, '补给站没有商店的位置');
      assert.ok(chain.filter(k => k === 'combat').length >= 3, '战斗房不到三间');
      // 每间战斗房两头各一道结界，结界落在房间外面的夹道里
      for (const r of L.rooms.filter(x => x.title)) {
        for (const side of ['in', 'out']) {
          const g = L.gates.find(x => x.room === r.index && x.side === side);
          assert.ok(g, `${r.name} 缺 ${side} 结界`);
          assert.ok(Math.abs(Math.hypot(g.dir[0], g.dir[1]) - 1) < 1e-6);
        }
        // 精英房比普通战斗房大一圈
        const xs = r.outline.map(p => p[0]), zs = r.outline.map(p => p[1]);
        const area = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...zs) - Math.min(...zs));
        if (r.kind === 'elite') assert.ok(area > 2600, `精英房只有 ${Math.round(area)} m²`);
        else assert.ok(area > 1100 && area < 2700, `${r.name} ${Math.round(area)} m²`);
      }
      // 触发区（平面图审查后改的）：房间轮廓切掉入口那一侧 8 m——横贯整间房（绕不过去），又不贴着门（进门六七步才开打）
      for (const r of L.rooms.filter(x => x.title)) {
        const seal = L.gates.find(g => g.room === r.index && g.side === 'in');
        assert.ok(r.trigger?.length >= 3, `${r.name} 没有触发区`);
        for (const p of r.trigger) assert.ok((p[0] - seal.at[0]) * seal.dir[0] + (p[1] - seal.at[1]) * seal.dir[1] >= 7.9, `${r.name} 的触发区贴着入口`);
        // 怪的入场点：至少三个，都离入口结界 12 m 以上（不贴着人的脸冒出来）
        const ins = gen.entries.filter(e => e.id.startsWith(`N${r.index}-`));
        assert.ok(ins.length >= 3, `${r.name} 只有 ${ins.length} 个入场点`);
        for (const e of ins) assert.ok(Math.hypot(e.at[0] - seal.at[0], e.at[1] - seal.at[1]) >= 12, `${r.name} 的入场点 ${e.id} 离入口太近`);
      }
      // 掩体：每间战斗房里的体块够多（躲得开远程、拆得开怪）
      for (const r of L.rooms.filter(x => x.title)) {
        const inside = gen.blocks.filter(b => !b.canopy && pointIn(b.at, r.outline)).length;
        assert.ok(inside >= 8, `${r.name} 只有 ${inside} 件掩体`);
      }
    });
  }

  test(`${id}：同一个种子拼出来一样，换种子不一样`, () => {
    const a = JSON.stringify(generateStage(id, 42).blocks), b = JSON.stringify(generateStage(id, 42).blocks), c = JSON.stringify(generateStage(id, 43).blocks);
    assert.equal(a, b);
    assert.notEqual(a, c);
  });

  test(`${id}：遭遇一间一场、按顺序开，编得出场景文档`, () => {
    const gen = generateStage(id, 7);
    const spec = dressWhitebox(gen, { seed: 7, tails: 1 });
    const play = roomPlay(id, gen.rooms, PLAY[id]);
    const fights = gen.rooms.rooms.filter(r => r.title);
    assert.equal(play.encounters.length, fights.length);
    play.encounters.forEach((e, k) => {
      assert.equal(e.title, fights[k].title);
      assert.deepEqual(e.requires, k ? [fights[k - 1].title] : []);
      assert.ok(e.waves.length >= 2, `${e.title} 只有 ${e.waves.length} 波`);
      for (const w of e.waves) {
        assert.ok(w.entries.length > 0 && w.hint, `${e.title} · ${w.label} 没有怪或没有提示`);
        for (const x of w.entries) assert.ok(ROSTER.has(x.enemy) && x.count > 0, `${e.title} 的怪 ${x.enemy} 不在第一章名册里`);
      }
      // 开场一波的怪够多（射得爽 = 怪要多）
      assert.ok(e.waves[0].entries.reduce((n, x) => n + x.count, 0) >= 5, `${e.title} 第一波太少`);
    });
    // 精英场最后一波有精英
    const last = play.encounters.at(-1).waves.at(-1);
    assert.ok(last.entries.some(x => x.elite || BORN_ELITE.has(x.enemy)), '精英场最后一波没有精英');
    const c = compileWhitebox(spec);
    assert.equal(c.doc.encounters.length, fights.length);
    assert.equal(c.doc.camps.length, 0, '房间链的补给站不走场景文档的补给营');
    assert.ok(c.doc.navigation.indices.length / 3 > 500);
    assert.equal(c.report.failures, 0);
    for (const e of c.doc.encounters) assert.ok(e.anchors.length >= 8, `${e.title} 站位太少`);
    for (const e of c.doc.encounters) assert.ok(e.area?.length >= 3, `${e.title} 没带触发多边形`);
    assert.ok(c.outer, '没有中景地形环');
  });
}

test('地窟的挑战三选一，按种子定', () => {
  const kinds = new Set();
  for (let s = 1; s <= 40; s++) {
    const p = vaultPlan('1-1', s);
    kinds.add(p.kind);
    assert.ok(p.waves.length >= 2 && p.brief && p.title);
    for (const w of p.waves) for (const x of w) assert.ok(ROSTER.has(x.enemy));
    if (p.kind === 'urns') assert.ok(p.seconds >= 30);
    if (p.kind === 'guardian') assert.ok(p.waves.at(-1).some(x => x.elite), '守陵最后一波要有精英');
  }
  assert.deepEqual([...kinds].sort(), ['guardian', 'lamps', 'urns']);
});

test('每局的种子：同一局里每张图不一样，换一局也不一样', () => {
  setRoomsSeed(111);
  const a = stageSeed('1-1'), b = stageSeed('1-2');
  setRoomsSeed(112);
  assert.notEqual(a, b);
  assert.notEqual(a, stageSeed('1-1'));
});

if (ENEMY_DEFS) test('房间用到的怪都登记过', () => {
  for (const id of ROSTER) assert.ok(ENEMY_DEFS[id] ?? ENEMY_DEFS.find?.(d => d.id === id), id);
});

function pointIn(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
