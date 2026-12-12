// 第一章房间链（src/world/desert/rooms/）：按种子把房间模块拼成一关。
// 锁住：每个种子拼出来的图都走得通（主线通、净宽 ≥ 4 m、入场点都走得到、地窟连得上）、每间战斗房两头都有结界、
// 精英房前面是补给站、遭遇一间一场按顺序开、编得出能玩的场景文档；登记表里这几张图一律是房间链（手写大图 2026-12-11 删了）。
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
const { ROOM_ELITE_POOLS } = await import('../src/world/desert/rooms/elites.ts');
const { roomsMapImage } = await import('../src/world/desert/rooms/mapImage.ts');
const { setRoomsSeed, stageSeed, beginRoomChallenge, roomChallengeActive } = await import('../src/world/desert/rooms/active.ts');
const { CRACK_KINDS, CRACKS_PER_STAGE, crackKinds } = await import('../src/world/desert/rooms/types.ts');
const { compileWhitebox } = await import('../src/world/desert/redo/compile.ts');
const { ROOM_PLAY } = await import('../src/world/desert/redo/play.ts');
const { ENEMY_DEFS } = await import('../src/enemies/defs.ts').catch(() => ({ ENEMY_DEFS: null }));

const SEEDS = [1, 7, 20261201, 58375422, 0xdecaf, 99991];
const ROSTER = new Set(['jerboa_blade', 'scorpion_archer', 'fire_rat', 'mirage_toad', 'sand_wraith', 'tomb_beast', 'apsara', 'scarab_general', 'band_camel', 'nine_deer', 'yong', 'feiyi']);
// 天生精英（定义上 rank: 'elite'）：波次条目不用再标 elite
const BORN_ELITE = new Set(['scarab_general', 'band_camel', 'nine_deer', 'yong', 'feiyi']);

test('登记表：有配方的图一律是房间链（带房间表、名字和太阳照配方），首领关 1-4 是手写白盒', () => {
  for (const [id, spec] of Object.entries(WHITEBOXES)) {
    assert.equal(!!spec.rooms, id in RECIPES, `${id} ${spec.rooms ? '不该' : '该'}是房间链`);
    if (spec.rooms) assert.deepEqual([spec.name, spec.sun], [RECIPES[id].look.name, RECIPES[id].look.sun]);
  }
  assert.ok(WHITEBOXES['1-4'] && !WHITEBOXES['1-4'].rooms);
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
      // 金色裂缝：一关两条，开在不同的夹道上、考的不一样，后面的挑战房都连得上主线
      assert.equal(L.cracks.length, CRACKS_PER_STAGE, `裂缝 ${L.cracks.length} 条`);
      assert.equal(new Set(L.cracks.map(c => c.kind)).size, L.cracks.length, '两条裂缝考的一样');
      assert.deepEqual(L.cracks.map(c => c.kind), crackKinds(built.seed));
      for (const c of L.cracks) {
        const room = L.rooms[c.room];
        assert.ok(report.routes.find(r => r.id === `vault-${c.id}`)?.ok, `挑战房 ${c.id}（${c.kind}）连不上主线`);
        assert.equal(room.kind, 'vault');
        assert.equal(c.roofed, c.kind !== 'chase', '只有追贡的天井是露天的');
        assert.ok(pointIn(c.enter, room.outline) && pointIn(c.chest, room.outline));
        // 挑战房不压着别的房间（轮廓的点都不在别的房间里）
        for (const o of L.rooms) if (o !== room) for (const p of room.outline) assert.ok(!pointIn(p, o.outline), `${room.name} 压着 ${o.name}`);
        if (c.kind === 'chase') {
          // 追贡：环形跑道在房间里、离墙有余量，贡鸵的出生点和逃跑的缝也在房间里
          assert.ok(c.track.length >= 10 && c.runner && c.escape);
          for (const p of [...c.track, c.runner, c.escape]) assert.ok(pointIn(p, room.outline), '跑道出了房间');
          const terrain = buildTerrain(built.dressed);
          for (const p of c.track) assert.ok(Math.abs(terrain.groundAt(p[0], p[1])) < 0.6, `跑道上有台子 / 坑：${terrain.groundAt(p[0], p[1]).toFixed(2)} m`);
          // 跑道上不摆东西：路点 2.4 m 内没有体块
          for (const p of c.track) for (const b of gen.blocks) assert.ok(b.canopy || Math.hypot(b.at[0] - p[0], b.at[1] - p[1]) > 2.4, `跑道上摆着 ${b.name ?? b.asset ?? b.kind}`);
        } else assert.ok(c.mobs.length >= 3, `地窟只有 ${c.mobs.length} 个入场点`);
      }
      assert.ok(L.cracks[0].at[0] < L.cracks[1].at[0], '裂缝没按主线的先后排');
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
    const play = roomPlay(id, gen.rooms, ROOM_PLAY[id]);
    const fights = gen.rooms.rooms.filter(r => r.title);
    assert.equal(play.encounters.length, fights.length);
    play.encounters.forEach((e, k) => {
      assert.equal(e.title, fights[k].title);
      // 清场宝箱一律是秘卷（2026-12-12 用户：「每个关卡开出来的宝箱应该是密卷」），精英房保底精良；枪从怪身上掉
      assert.equal(e.reward, fights[k].kind === 'elite' ? 'scroll:min=1' : 'scroll', `${e.title} 的清场宝箱`);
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

test('一关两条裂缝，四种挑战里按种子不重复地抽', () => {
  const seen = new Set();
  for (let s = 1; s <= 60; s++) {
    const k = crackKinds(s);
    assert.equal(k.length, CRACKS_PER_STAGE);
    assert.equal(new Set(k).size, k.length);
    for (const x of k) { assert.ok(CRACK_KINDS.includes(x)); seen.add(x); }
    assert.deepEqual(k, crackKinds(s), '同一个种子抽出来要一样');
    // 钉死第一条（调试：网址 crack=chase）
    const pinned = crackKinds(s, 'chase');
    assert.equal(pinned[0], 'chase');
    assert.equal(new Set(pinned).size, pinned.length);
  }
  assert.deepEqual([...seen].sort(), [...CRACK_KINDS].sort());
});

test('追贡：限时、只有一只贡鸵、不出小怪', () => {
  for (const [id, min] of [['1-1', 46], ['1-2', 44], ['1-A', 44], ['1-3', 42]]) {
    const p = vaultPlan(id, 7, 'chase');
    assert.equal(p.kind, 'chase');
    assert.equal(p.runner, 'tribute_ostrich');
    assert.equal(p.waves.length, 0);
    assert.ok(p.seconds >= min && p.seconds <= 60, `${id} 限时 ${p.seconds} 秒`);
    assert.ok(p.title && p.brief);
  }
  for (const k of CRACK_KINDS) assert.equal(vaultPlan('1-1', 3, k).kind, k);
});

test('全图底图按这一局的布局现画：主线上每间房都在图里、带房名，裂缝标出来，挑战房不画', () => {
  for (const id of Object.keys(RECIPES)) {
    const L = buildStage(id, 7).spec.rooms, m = roomsMapImage(L);
    assert.ok(m.url.startsWith('data:image/svg+xml'), `${id} 底图不是 SVG`);
    const [x0, x1, z0, z1] = m.area;
    for (const r of L.rooms.filter(q => q.kind !== 'vault')) {
      for (const p of r.outline) assert.ok(p[0] > x0 && p[0] < x1 && p[1] > z0 && p[1] < z1, `${id} ${r.name} 出了底图范围`);
      assert.ok(m.svg.includes(`>${r.name}<`), `${id} 底图上没有「${r.name}」`);
    }
    for (const r of L.rooms.filter(q => q.kind === 'vault')) assert.ok(!m.svg.includes(`>${r.name}<`), `${id} 挑战房不该画在主线底图上`);
    assert.equal((m.svg.match(/fill="#ffcf5a"/g) ?? []).length, L.cracks.length, `${id} 裂缝没标全`);
  }
});

test('地窟的挑战三选一，按种子定', () => {
  const kinds = new Set(), tombs = new Set();
  for (let s = 1; s <= 40; s++) {
    const p = vaultPlan('1-1', s);
    kinds.add(p.kind);
    assert.ok(p.waves.length >= 2 && p.brief && p.title);
    for (const w of p.waves) for (const x of w) assert.ok(ROSTER.has(x.enemy));
    if (p.kind === 'urns') assert.ok(p.seconds >= 30);
    if (p.kind === 'guardian') {
      // 守陵最后一波：棺台上起来一只地窟精英池里的精英（天生精英，不挂词缀）
      const bier = p.waves.at(-1).filter(x => x.bier);
      assert.equal(bier.length, 1, '守陵最后一波从棺台上起一只');
      assert.ok(ROOM_ELITE_POOLS.crypt.includes(bier[0].enemy), `棺台上的是地窟精英池里的（${bier[0].enemy}）`);
      tombs.add(bier[0].enemy);
    }
  }
  assert.deepEqual([...kinds].sort(), ['guardian', 'lamps', 'urns']);
  assert.deepEqual([...tombs].sort(), [...ROOM_ELITE_POOLS.crypt].sort(), '40 个种子里地窟精英池的每一只都抽得到');
});

test('每局的种子：同一局里每张图不一样，换一局也不一样', () => {
  setRoomsSeed(111);
  const a = stageSeed('1-1'), b = stageSeed('1-2');
  setRoomsSeed(112);
  assert.notEqual(a, b);
  assert.notEqual(a, stageSeed('1-1'));
});

if (ENEMY_DEFS) test('房间用到的怪都登记过', () => {
  for (const id of [...ROSTER, 'tribute_ostrich']) assert.ok(ENEMY_DEFS[id] ?? ENEMY_DEFS.find?.(d => d.id === id), id);
});

function pointIn(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

test('地窟 / 天井挑战进行中算交战：关卡导演据此停游荡怪；结束或离关交回，多交无害', () => {
  assert.equal(roomChallengeActive(), false);
  const a = beginRoomChallenge(), b = beginRoomChallenge();
  assert.equal(roomChallengeActive(), true);
  a(); a();
  assert.equal(roomChallengeActive(), true, '同一场交两次只算一次');
  b();
  assert.equal(roomChallengeActive(), false);
  const src = readFileSync(new URL('../src/world/StageDirector.ts', import.meta.url), 'utf8');
  assert.match(src, /siteActive: \(\) => .*roomChallengeActive\(\)/, '关卡导演的 siteActive 要读挑战状态');
});

test('房间链整张图不刷游荡怪：运行时给规格标 rooms，关卡导演据此关掉战斗导演的游荡怪群', () => {
  // 2026-12-12 用户：「这个位置一直在给我刷怪，无限的刷怪，有大问题」
  const runtime = readFileSync(new URL('../src/world/desert/redo/runtime.ts', import.meta.url), 'utf8');
  assert.match(runtime, /rooms: !!spec\.rooms/, 'redoArt 要标出房间链的图');
  const src = readFileSync(new URL('../src/world/StageDirector.ts', import.meta.url), 'utf8');
  assert.match(src, /const closedRooms = !!desertArt\(unityDocument\.id\)\?\.rooms;/);
  assert.match(src, /roaming: \(\) => !closedRooms/, '战斗导演的宿主要带 roaming');
  const director = readFileSync(new URL('../src/world/CombatDirector.ts', import.meta.url), 'utf8');
  assert.match(director, /if \(this\.host\.roaming\?\.\(\) === false\) return;/);
});
