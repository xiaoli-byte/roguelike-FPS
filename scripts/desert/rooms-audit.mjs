// 房间链的平面图审查（2026-12-01 用户：「再审查你自己做的地图，先用平面图去审查每次触发战斗的区域」）。
// 每间战斗房量「触发战斗」这件事：人走到哪儿开打、开打时身后的结界离多远、能不能绕开触发区摸到出口、
// 开打那一刻脚边有没有掩体、刷怪站位离人多远、场地里最长的无遮挡视线有多长。
//   node scripts/desert/rooms-audit.mjs [图…] [--seeds 7,58375422] [--out docs/art/rooms-audit]
// 出 <out>/<图>-<种子>.json（平面图数据），再由 scripts/desert/rooms_plan.py 画成 PNG；控制台打印逐间的指标和问题。
// 触发规则照游戏（StageDirector.updateWhiteboxEncounters + UnitySceneAdapter.fightsFor）：
//   水平距离 ≤ 场地半径 + entryDepth，并且从人眼（脚下 +1.2 m）到场地中心南 1 m 处（关卡地面 +1.2 m）的视线不被挡。
//   遭遇带触发多边形（UnityEncounter.area，房间链的房都带）时改成：人站进多边形就开打，不看视线。
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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

const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args.splice(i, 2)[1] : def; };
const seeds = opt('seeds', '7,58375422,20261201').split(',').map(Number);
const outDir = opt('out', 'docs/art/rooms-audit');
const ROOT = new URL('../../', import.meta.url);
const { buildTerrain, WhiteboxProbe } = await import(new URL('src/world/desert/whitebox/index.ts', ROOT));
const { RECIPES } = await import(new URL('src/world/desert/rooms/generate.ts', ROOT));
const { buildStage } = await import(new URL('src/world/desert/rooms/build.ts', ROOT));
const { compileWhitebox } = await import(new URL('src/world/desert/redo/compile.ts', ROOT));
const ids = args.length ? args : Object.keys(RECIPES);
mkdirSync(new URL(outDir + '/', ROOT), { recursive: true });

const EYE = 1.2;
const inPoly = (x, z, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };

let problems = 0;
for (const id of ids) for (const seed of seeds) {
  const built = buildStage(id, seed), spec = built.dressed, L = built.spec.rooms;
  const terrain = buildTerrain(spec), probe = new WhiteboxProbe(terrain), compiled = compileWhitebox(spec);
  const { nx, nz, cell } = terrain;
  const idx = (x, z) => Math.min(nz - 1, Math.max(0, Math.round(z / cell))) * nx + Math.min(nx - 1, Math.max(0, Math.round(x / cell)));
  const top = (x, z) => terrain.walkAt(x, z);
  /** 视线：从 a（含高度）到 b，每 0.35 m 采一点，脚下的顶面（地形 + 实心体块）高过视线就算挡 */
  const sees = (ax, ay, az, bx, by, bz) => {
    const d = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(d / 0.35));
    for (let k = 1; k < n; k++) { const t = k / n; if (top(ax + (bx - ax) * t, az + (bz - az) * t) > ay + (by - ay) * t) return false; }
    return true;
  };
  const walkable = i => !probe.blocked[i] && probe.clearance[i] >= 0.5;
  const fights = [];
  console.log(`\n══ ${id} 种子 ${seed}（实际 ${built.seed}，${spec.size.join(' × ')} m）`);
  for (const room of L.rooms.filter(r => r.title)) {
    const enc = compiled.doc.encounters.find(e => e.title === room.title);
    const c = [enc.position[0], enc.position[2]], R = enc.arenaRadius, T = R + enc.entryDepth, floorY = 0;
    const sealIn = L.gates.find(g => g.room === room.index && g.side === 'in'), sealOut = L.gates.find(g => g.room === room.index && g.side === 'out');
    // 这间房的格子：轮廓里的 + 两头夹道里结界以内的那一小段
    const inRoom = (x, z) => inPoly(x, z, room.outline)
      || [sealIn, sealOut].some(g => g && Math.abs(z - g.at[1]) < 5.5 && (x - g.at[0]) * g.dir[0] > 0 && Math.abs(x - g.at[0]) < 6);
    const cells = [], trigger = new Set();
    const xs = room.outline.map(p => p[0]), zs = room.outline.map(p => p[1]);
    const x0 = Math.min(...xs) - 8, x1 = Math.max(...xs) + 8, z0 = Math.min(...zs) - 3, z1 = Math.max(...zs) + 3;
    for (let z = z0; z <= z1; z += cell) for (let x = x0; x <= x1; x += cell) {
      const i = idx(x, z);
      if (!walkable(i) || !inRoom(x, z)) continue;
      cells.push(i);
      const px = (i % nx) * cell, pz = Math.floor(i / nx) * cell;
      // 带触发多边形的（房间链）：站进多边形就算；否则照老规则（圆 + 看得见场地中心）
      if (enc.area ? inPoly(px, pz, enc.area) : Math.hypot(px - c[0], pz - c[1]) <= T && sees(px, terrain.walk[i] + EYE, pz, c[0], floorY + EYE, c[1] + 1)) trigger.add(i);
    }
    const cellSet = new Set(cells);
    const pt = i => [(i % nx) * cell, Math.floor(i / nx) * cell];
    // 从入口结界里侧出发的最短步数（BFS，八向）；avoid = 不许踩的格
    const bfs = (from, avoid) => {
      const dist = new Map([[from, 0]]), q = [from];
      for (let h = 0; h < q.length; h++) {
        const i = q[h], d = dist.get(i), ix = i % nx, iz = Math.floor(i / nx);
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
          const j = (iz + dz) * nx + ix + dx;
          if (!cellSet.has(j) || dist.has(j) || avoid?.has(j)) continue;
          dist.set(j, d + Math.hypot(dx, dz) * cell);
          q.push(j);
        }
      }
      return dist;
    };
    const nearest = p => { let best = -1, bd = 1e9; for (const i of cells) { const q = pt(i), d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < bd) { bd = d; best = i; } } return best; };
    const start = nearest([sealIn.at[0] + sealIn.dir[0] * 1.5, sealIn.at[1]]), goal = nearest([sealOut.at[0] + sealOut.dir[0] * 1.5, sealOut.at[1]]);
    const all = bfs(start);
    // 第一次踩进触发区：从入口走最短路能到的最近的触发格
    let first = -1, depth = 1e9;
    for (const i of trigger) { const d = all.get(i); if (d !== undefined && d < depth) { depth = d; first = i; } }
    const bypass = bfs(start, trigger).get(goal);
    const P = first >= 0 ? pt(first) : c;
    // 触发那一刻：最近的全身 / 半身掩体、最近的刷怪站位和入场点
    const blocks = terrain.blocks.filter(b => !b.canopy && inPoly(b.at[0], b.at[1], room.outline));
    const hOf = b => b.y1 - terrain.groundAt(b.at[0], b.at[1]);
    const dTo = (list, p) => list.reduce((m, q) => Math.min(m, Math.hypot(q[0] - p[0], q[1] - p[1])), Infinity);
    const full = blocks.filter(b => hOf(b) >= 1.9), half = blocks.filter(b => hOf(b) >= 0.8 && hOf(b) < 1.9);
    const anchors = enc.anchors.map(a => ({ at: [a.position[0], a.position[2]], role: a.role, y: a.position[1] }));
    const entries = spec.entries.filter(e => e.id.startsWith(`N${room.index}-`)).map(e => e.at);
    // 最长的无遮挡视线：场地里随机取 400 对点（都在可走格上、眼高 1.2 m），量互相看得见的最远距离；> 34 m = 远程怪能一眼望穿全场
    let longest = 0, seen = 0, pairs = 0;
    let s = seed >>> 0;
    const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    for (let k = 0; k < 500; k++) {
      const a = cells[Math.floor(rnd() * cells.length)], b = cells[Math.floor(rnd() * cells.length)], pa = pt(a), pb = pt(b);
      const d = Math.hypot(pa[0] - pb[0], pa[1] - pb[1]);
      if (d < 12) continue;
      pairs++;
      if (sees(pa[0], terrain.walk[a] + EYE, pa[1], pb[0], terrain.walk[b] + EYE, pb[1])) { seen++; longest = Math.max(longest, d); }
    }
    const area = cells.length * cell * cell, trigArea = trigger.size * cell * cell;
    const outside = [...trigger].filter(i => { const q = pt(i); return !inPoly(q[0], q[1], room.outline); }).length * cell * cell;
    const m = {
      room: room.name, title: room.title, module: room.module, kind: room.kind,
      area: Math.round(area), triggerShare: +(trigArea / area).toFixed(2), triggerDepth: +depth.toFixed(1),
      sealBehind: +Math.hypot(P[0] - sealIn.at[0], P[1] - sealIn.at[1]).toFixed(1),
      bypass: bypass === undefined ? null : +bypass.toFixed(0), triggerInCorridor: Math.round(outside),
      coverFull: full.length, coverHalf: half.length, areaPerCover: Math.round(area / Math.max(1, full.length + half.length)),
      nearFull: +dTo(full.map(b => b.at), P).toFixed(1), nearCover: +dTo([...full, ...half].map(b => b.at), P).toFixed(1),
      anchors: anchors.length, nearAnchor: +dTo(anchors.map(a => a.at), P).toFixed(1), anchorsWithin8: anchors.filter(a => Math.hypot(a.at[0] - P[0], a.at[1] - P[1]) < 8).length,
      entries: entries.length, nearEntry: +dTo(entries, P).toFixed(1),
      centerOffset: +Math.hypot(c[0] - room.center[0], c[1] - room.center[1]).toFixed(1),
      openSight: +(seen / Math.max(1, pairs)).toFixed(2), longestSight: +longest.toFixed(0),
    };
    const issues = [];
    if (m.bypass !== null) issues.push(`能绕开触发区摸到出口（绕行 ${m.bypass} m）`);
    if (m.triggerDepth < 3) issues.push(`一进门 ${m.triggerDepth} m 就开打，入口结界几乎贴着背`);
    if (m.triggerDepth > 16) issues.push(`要走进去 ${m.triggerDepth} m 才开打`);
    if (m.triggerInCorridor > 4) issues.push(`夹道里有 ${m.triggerInCorridor} m² 能触发（人还在结界外）`);
    if (m.nearCover > 7) issues.push(`开打时最近的掩体在 ${m.nearCover} m 外`);
    if (m.nearFull > 12) issues.push(`开打时最近的全身掩体在 ${m.nearFull} m 外`);
    if (m.anchorsWithin8 > 0) issues.push(`${m.anchorsWithin8} 个刷怪站位离开打点不到 8 m（贴脸刷）`);
    if (m.nearEntry < 9) issues.push(`入场点离开打点只有 ${m.nearEntry} m`);
    if (m.openSight > 0.5) issues.push(`${Math.round(m.openSight * 100)}% 的远距离点对互相看得见（掩体挡不住视线）`);
    if (m.triggerShare < 0.45) issues.push(`触发区只占房间的 ${Math.round(m.triggerShare * 100)}%`);
    if (m.entries < 4) issues.push(`入场点只有 ${m.entries} 个`);
    problems += issues.length;
    console.log(`  ${room.name}「${room.title}」 ${m.area} m² · 触发区 ${Math.round(m.triggerShare * 100)}% · 进门 ${m.triggerDepth} m 开打 · 掩体 全 ${m.coverFull} 半 ${m.coverHalf}（${m.areaPerCover} m²/件）· 开打点最近掩体 ${m.nearCover} m / 全身 ${m.nearFull} m · 最近站位 ${m.nearAnchor} m · 最近入场点 ${m.nearEntry} m · 通视 ${Math.round(m.openSight * 100)}% 最长 ${m.longestSight} m${issues.length ? '' : ' · ✓'}`);
    for (const t of issues) console.log(`     ! ${t}`);
    fights.push({ ...m, center: c, radius: R, trigger: T, zone: enc.area ?? null, first: P, sealIn, sealOut, outline: room.outline, anchors, entries, issues,
      triggerCells: [...trigger].map(i => pt(i)), bbox: [x0, z0, x1, z1] });
  }
  // 平面图数据：每行一串 0/1/2——岩台地 / 走得到的地面 / 房间里走不上去的地方（体块脚下、岩墩、台子的陡坡）
  const rows = [];
  for (let iz = 0; iz < nz; iz++) { let row = ''; for (let ix = 0; ix < nx; ix++) { const i = iz * nx + ix; row += probe.reach[i] ? '1' : terrain.ground[i] < L.wall * 0.55 ? '2' : '0'; } rows.push(row); }
  const data = {
    id, seed, used: built.seed, size: spec.size, cell, rows, wall: L.wall, theme: L.theme,
    blocks: terrain.blocks.filter(b => !b.canopy).map(b => ({ at: b.at, size: b.size, rot: b.rot ?? 0, kind: b.kind, h: +(b.y1 - terrain.groundAt(b.at[0], b.at[1])).toFixed(2) })),
    rooms: L.rooms.map(r => ({ index: r.index, name: r.name, title: r.title ?? null, kind: r.kind, outline: r.outline, center: r.center })),
    gates: L.gates, crack: L.cracks[0] ?? null, cracks: L.cracks, camp: L.camp, lane: L.lane, spawn: spec.spawn.at, exit: spec.exit.at, fights,
  };
  writeFileSync(new URL(`${outDir}/${id}-${seed}.json`, ROOT), JSON.stringify(data));
}
console.log(`\n共 ${problems} 处问题`);
