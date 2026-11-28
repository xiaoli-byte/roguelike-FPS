import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import * as THREE from 'three';
import { levelDocument, levelManifest } from './level-catalog.mjs';

const threeUrl = new URL('../node_modules/three/build/three.module.js', import.meta.url).href;
const source = await readFile(new URL('../src/world/UnityNavMesh.ts', import.meta.url), 'utf8');
const url = `data:text/javascript;base64,${Buffer.from(stripTypeScriptTypes(source.replaceAll("'three'", `'${threeUrl}'`), { mode: 'transform' })).toString('base64')}`;
const { UnityNavMesh, NAV_AREA, NAV_WALKER_AREAS, NAV_ALL_AREAS, NAV_AREA_COST, NAV_LINK_SNAP } = await import(url);
const context = { rng: { next: () => 0.5 } };

function mesh(vertices, indices) {
  return new UnityNavMesh(context, { navigation: { vertices, indices, areas: indices.map(() => 0) } });
}

/** 单位方格拼的网格：cells = [{ x, z, y?, area? }]，每格两个三角形，同高的格子共用顶点（共边相连） */
function cellMesh(cells, navLinks) {
  const vertices = [], indices = [], areas = [], index = new Map();
  const vertex = (x, y, z) => {
    const key = `${x}:${y}:${z}`;
    if (!index.has(key)) { index.set(key, vertices.length); vertices.push([x, y, z]); }
    return index.get(key);
  };
  for (const { x, z, y = 0, area = 0 } of cells) {
    const a = vertex(x, y, z), b = vertex(x + 1, y, z), c = vertex(x + 1, y, z + 1), d = vertex(x, y, z + 1);
    indices.push(a, b, c, a, c, d);
    areas.push(area, area);
  }
  return new UnityNavMesh(context, { navigation: { vertices, indices, areas }, ...(navLinks ? { navLinks } : {}) });
}

const near = (point, expected, tolerance = 1e-6) => point.distanceTo(new THREE.Vector3(...expected)) <= tolerance;
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);

/** 两块不相连的方格（A 在 y=0，B 在 y=2）+ 一条 A→B 的连接 */
function islands(link = {}) {
  return cellMesh([{ x: 0, z: 0 }, { x: 3, z: 0, y: 2 }], [{
    start: [0.9, 0, 0.5], end: [3.1, 2, 0.5], width: 3, bidirectional: false, area: NAV_AREA.Climb, costModifier: -1, scenePath: 'Test/Link', ...link,
  }]);
}

/** 沿路径每 0.25 m 采样（跳过连接段），返回采样点 */
function samples(from, path, links = []) {
  const points = [];
  let previous = from;
  path.forEach((point, i) => {
    if (!(i > 0 && links[i - 1])) {
      const steps = Math.max(1, Math.ceil(previous.distanceTo(point) / 0.25));
      for (let k = 1; k <= steps; k++) points.push(previous.clone().lerp(point, k / steps));
    }
    previous = point;
  });
  return points;
}

test('UnityNavMesh follows shared triangle edges and returns a direct funnel path', () => {
  const navigation = mesh([[0, 0, 0], [2, 0, 0], [2, 0, 1], [0, 0, 1], [1, 0, 0]], [0, 4, 3, 4, 2, 3, 4, 1, 2]);
  const path = [];
  assert.equal(navigation.findPath(new THREE.Vector3(0.25, 0, 0.25), new THREE.Vector3(1.75, 0, 0.75), path), true);
  assert.ok(path.length <= 2);
  assert.ok(path.at(-1).distanceTo(new THREE.Vector3(1.75, 0, 0.75)) < 1e-6);
});

test('UnityNavMesh welds coincident Unity vertices before finding shared edges', () => {
  const navigation = mesh([[0, 0, 0], [1, 0, 0], [0, 0, 1], [1, 0, 0], [1, 0, 1], [0, 0, 1]], [0, 1, 2, 3, 4, 5]);
  const path = [];
  assert.equal(navigation.findPath(new THREE.Vector3(0.2, 0, 0.2), new THREE.Vector3(0.8, 0, 0.8), path), true);
  assert.ok(path.length > 0);
});

test('UnityNavMesh preserves baked surface height and projects off-mesh targets', () => {
  const navigation = mesh([[0, 0, 0], [1, 1, 0], [1, 1, 1], [0, 0, 1]], [0, 1, 2, 0, 2, 3]);
  const nearest = new THREE.Vector3();
  assert.equal(navigation.nearestWalkable(new THREE.Vector3(0.5, 4, 0.5), nearest), true);
  assert.ok(Math.abs(nearest.y - 0.5) < 1e-6);
  const path = [];
  assert.equal(navigation.findPath(new THREE.Vector3(0.25, 0.25, 0.25), new THREE.Vector3(4, 0, 4), path), true);
  assert.ok(path.at(-1).x <= 1 && path.at(-1).z <= 1);
});

test('UnityNavMesh reports disconnected paths without directing agents through empty space', () => {
  const navigation = mesh([[0, 0, 0], [1, 0, 0], [0, 0, 1], [3, 0, 0], [4, 0, 0], [3, 0, 1]], [0, 1, 2, 3, 4, 5]);
  const path = [];
  assert.equal(navigation.findPath(new THREE.Vector3(0.2, 0, 0.2), new THREE.Vector3(3.2, 0, 0.2), path), false);
  assert.ok(path.at(-1).x <= 1);
});

test('UnityNavMesh area cost table follows the Unity NavMeshAreas asset', () => {
  assert.equal(NAV_AREA_COST.length, 32);
  assert.equal(NAV_AREA_COST[NAV_AREA.Walkable], 1);
  assert.equal(NAV_AREA_COST[NAV_AREA.Jump], 2);
  assert.equal(NAV_AREA_COST[NAV_AREA.Lava], 50);
  assert.equal(NAV_AREA_COST[NAV_AREA.Climb], 1);
  assert.equal(NAV_AREA_COST.filter(cost => cost === 1).length, 30);
  assert.equal(NAV_ALL_AREAS & (1 << NAV_AREA.Climb), 1 << NAV_AREA.Climb);
  assert.equal(NAV_WALKER_AREAS & (1 << NAV_AREA.Climb), 0);
  assert.equal(NAV_LINK_SNAP, 1);
});

test('UnityNavMesh without navigation links marks no link segments and keeps the plain path', () => {
  const navigation = cellMesh([{ x: 0, z: 0 }, { x: 1, z: 0 }, { x: 1, z: 1 }]);
  assert.equal(navigation.links.length, 0);
  const plain = [], marked = [], links = [];
  assert.equal(navigation.findPath(v3(0.2, 0, 0.2), v3(1.8, 0, 1.8), plain), true);
  assert.equal(navigation.findPath(v3(0.2, 0, 0.2), v3(1.8, 0, 1.8), marked, { links }), true);
  assert.equal(links.length, marked.length);
  assert.ok(links.every(link => link === null));
  assert.deepEqual(marked.map(point => point.toArray()), plain.map(point => point.toArray()));
});

test('UnityNavMesh crosses a navigation link between disconnected pieces and passes both link ends', () => {
  const navigation = islands();
  assert.equal(navigation.links.length, 1);
  const path = [], links = [];
  assert.equal(navigation.findPath(v3(0.2, 0, 0.5), v3(3.8, 2, 0.5), path, { links }), true);
  assert.equal(links.length, path.length);
  const at = links.findIndex(Boolean);
  assert.ok(at >= 0, 'path is marked as using the link');
  assert.ok(near(path[at], [0.9, 0, 0.5]), `link start ${path[at].toArray()}`);
  assert.ok(near(path[at + 1], [3.1, 2, 0.5]), `link end ${path[at + 1].toArray()}`);
  assert.ok(near(path.at(-1), [3.8, 2, 0.5]));
  assert.equal(links[at].kind, 'climb');
  assert.equal(links[at].reverse, false);
  assert.equal(links[at].area, NAV_AREA.Climb);
  assert.equal(links[at].scenePath, 'Test/Link');
  assert.equal(links.filter(Boolean).length, 1);
  // 不要连接标记时照样找得到
  const bare = [];
  assert.equal(navigation.findPath(v3(0.2, 0, 0.5), v3(3.8, 2, 0.5), bare), true);
  assert.equal(bare.length, path.length);
});

test('UnityNavMesh one-way links cannot be walked backwards; bidirectional links can', () => {
  const oneWay = islands();
  const back = [];
  assert.equal(oneWay.findPath(v3(3.8, 2, 0.5), v3(0.2, 0, 0.5), back), false);
  assert.ok(back.at(-1).x >= 3, 'failed path stays on the start island');

  const twoWay = islands({ bidirectional: true });
  const path = [], links = [];
  assert.equal(twoWay.findPath(v3(3.8, 2, 0.5), v3(0.2, 0, 0.5), path, { links }), true);
  const at = links.findIndex(Boolean);
  assert.ok(near(path[at], [3.1, 2, 0.5]));
  assert.ok(near(path[at + 1], [0.9, 0, 0.5]));
  assert.equal(links[at].reverse, true);
  assert.equal(links[at].kind, 'drop');
});

test('UnityNavMesh skips links outside the area mask and inactive links', () => {
  const climb = islands();
  assert.equal(climb.findPath(v3(0.2, 0, 0.5), v3(3.8, 2, 0.5), [], { areaMask: NAV_WALKER_AREAS }), false);
  assert.equal(climb.findPath(v3(0.2, 0, 0.5), v3(3.8, 2, 0.5), [], { areaMask: NAV_ALL_AREAS }), true);
  const walk = islands({ area: NAV_AREA.Walkable });
  assert.equal(walk.findPath(v3(0.2, 0, 0.5), v3(3.8, 2, 0.5), [], { areaMask: NAV_WALKER_AREAS }), true);
  const inactive = islands({ inactive: true });
  assert.equal(inactive.links.length, 0);
  assert.equal(inactive.droppedLinks.length, 0);
  assert.equal(inactive.findPath(v3(0.2, 0, 0.5), v3(3.8, 2, 0.5), []), false);
});

test('UnityNavMesh drops links whose endpoints are more than 1 m off the mesh and warns once', t => {
  const warn = t.mock.method(console, 'warn', () => {});
  const navigation = cellMesh([{ x: 0, z: 0 }, { x: 3, z: 0, y: 2 }], [
    { start: [-2, 0, 0.5], end: [3.1, 2, 0.5], width: 3, bidirectional: false, area: 0, costModifier: -1, scenePath: 'Far/Start' },
    { start: [0.9, 0, 0.5], end: [3.5, 4, 0.5], width: 3, bidirectional: false, area: 0, costModifier: -1, scenePath: 'Far/End' },
  ]);
  assert.equal(navigation.links.length, 0);
  assert.equal(navigation.droppedLinks.length, 2);
  assert.ok(Math.abs(navigation.droppedLinks[0].startDistance - 2) < 1e-6);
  assert.ok(Math.abs(navigation.droppedLinks[1].endDistance - 2) < 1e-6);
  assert.equal(warn.mock.callCount(), 1);
  assert.match(String(warn.mock.calls[0].arguments[0]), /Far\/Start.*Far\/End/);
  assert.equal(navigation.findPath(v3(0.2, 0, 0.5), v3(3.8, 2, 0.5), []), false);

  // 0.9 m 以内的端点吸附到最近的网格面上，路径经过吸附后的点
  const snapped = cellMesh([{ x: 0, z: 0 }, { x: 3, z: 0, y: 2 }], [
    { start: [-0.9, 0, 0.5], end: [3.2, 2.6, 0.5], width: 3, bidirectional: false, area: 0, costModifier: -1 },
  ]);
  assert.equal(warn.mock.callCount(), 1);
  assert.equal(snapped.links.length, 1);
  assert.ok(near(snapped.links[0].start, [0, 0, 0.5]));
  assert.ok(near(snapped.links[0].end, [3.2, 2, 0.5]));
  const path = [], links = [];
  assert.equal(snapped.findPath(v3(0.5, 0, 0.5), v3(3.8, 2, 0.5), path, { links }), true);
  const at = links.findIndex(Boolean);
  assert.ok(near(path[at], [0, 0, 0.5]) && near(path[at + 1], [3.2, 2, 0.5]));
});

test('UnityNavMesh link cost uses costModifier when set, else the link area cost', () => {
  // 两条路：A→B 的连接（3 m 长） vs 共边绕行（约 7 m）。连接按熔岩计价（50 × 3）就绕行；costModifier = 1 就走连接
  const cells = [{ x: 0, z: 0 }, { x: 0, z: 1 }, { x: 0, z: 2 }, { x: 1, z: 2 }, { x: 2, z: 2 }, { x: 3, z: 2 }, { x: 3, z: 1 }, { x: 3, z: 0 }];
  const link = { start: [0.5, 0, 0.5], end: [3.5, 0, 0.5], width: 1, bidirectional: true, area: NAV_AREA.Lava };
  const uses = (navigation, query = {}) => {
    const links = [];
    assert.equal(navigation.findPath(v3(0.5, 0, 0.3), v3(3.5, 0, 0.3), [], { ...query, links }), true);
    return links.some(Boolean);
  };
  assert.equal(uses(cellMesh(cells, [{ ...link, costModifier: -1 }])), false);
  assert.equal(uses(cellMesh(cells, [{ ...link, costModifier: 1 }])), true);
  // 查询换代价表：熔岩改成 1（火麒麟）也走连接
  assert.equal(uses(cellMesh(cells, [{ ...link, costModifier: -1 }]), { areaCost: NAV_AREA_COST.map(() => 1) }), true);
});

test('UnityNavMesh lava cost routes around lava when there is a detour and still crosses it when there is none', () => {
  const lava = NAV_AREA.Lava;
  // 3×3 环：中间一列下面两格是熔岩，绕上面一行走约 6 m，直穿熔岩约 2 m
  const ring = cellMesh([
    { x: 0, z: 0 }, { x: 1, z: 0, area: lava }, { x: 2, z: 0 },
    { x: 0, z: 1 }, { x: 1, z: 1, area: lava }, { x: 2, z: 1 },
    { x: 0, z: 2 }, { x: 1, z: 2 }, { x: 2, z: 2 },
  ]);
  const from = v3(0.5, 0, 0.5), to = v3(2.5, 0, 0.5);
  const inLava = point => point.x > 1 + 1e-6 && point.x < 2 - 1e-6 && point.z > 1e-6 && point.z < 2 - 1e-6;
  const around = [];
  assert.equal(ring.findPath(from, to, around), true);
  assert.ok(!samples(from, around).some(inLava), 'detour avoids the lava cells');
  assert.ok(Math.max(...around.map(point => point.z)) >= 2 - 1e-6, 'detour goes over the top row');
  // 熔岩代价改成 1 就直穿
  const straight = [];
  assert.equal(ring.findPath(from, to, straight, { areaCost: NAV_AREA_COST.map(() => 1) }), true);
  assert.ok(samples(from, straight).some(inLava));

  // 只有熔岩这一条路：照样找得到，穿过熔岩
  const strip = cellMesh([{ x: 0, z: 0 }, { x: 1, z: 0, area: lava }, { x: 2, z: 0 }]);
  const through = [];
  assert.equal(strip.findPath(from, to, through), true);
  assert.ok(near(through.at(-1), [2.5, 0, 0.5]));
  assert.ok(samples(from, through).some(point => point.x > 1 && point.x < 2));
  // 掩码去掉熔岩才走不通
  assert.equal(strip.findPath(from, to, [], { areaMask: ~(1 << lava) }), false);
});

// 真实关卡：只读 level.json（Unity 场景里手摆的 5 条 NavMeshLink 已经写进 navLinks）
const LINKED_LEVELS = {
  // 2-1：南龛 / 北龛两条攀爬的起点离网页网格 1.9 / 2.7 m（那里本来就是连续的坡），丢弃；冰台那条是真台阶
  '2-1': { connected: ['Climb · 冰台'], dropped: ['Climb · 南龛', 'Climb · 北龛'], kind: 'climb', area: NAV_AREA.Climb, bidirectional: false },
  // 3-1：跳石，熔岩区，双向
  '3-1': { connected: ['NavLink · 跳石'], dropped: [], kind: 'gap', area: NAV_AREA.Lava, bidirectional: true },
  // 3-2：吊臂下跳，单向；起点在吊臂面（y≈17.08），不是下面的 T2 地面（y=11）
  '3-2': { connected: ['Arm Drop Link'], dropped: [], kind: 'drop', area: NAV_AREA.Climb, bidirectional: false },
};
for (const [id, expected] of Object.entries(LINKED_LEVELS)) {
  test(`${id}: navigation links from the level document snap onto the baked mesh`, async t => {
    const warn = t.mock.method(console, 'warn', () => {});
    const document = await levelDocument(id);
    const navigation = new UnityNavMesh(context, document);
    assert.deepEqual(navigation.links.map(link => link.scenePath.split('/').at(-1)), expected.connected);
    assert.deepEqual(navigation.droppedLinks.map(link => link.scenePath.split('/').at(-1)), expected.dropped);
    assert.equal(warn.mock.callCount(), expected.dropped.length > 0 ? 1 : 0);
    for (const dropped of navigation.droppedLinks) assert.ok(Math.max(dropped.startDistance, dropped.endDistance) > NAV_LINK_SNAP);
    for (const link of navigation.links) {
      const source = document.navLinks[link.index];
      assert.ok(link.startSnap < 0.2 && link.endSnap < 0.2, `${link.scenePath} snapped ${link.startSnap.toFixed(2)} / ${link.endSnap.toFixed(2)} m`);
      assert.ok(link.start.distanceTo(new THREE.Vector3(...source.start)) < 0.2);
      assert.ok(link.end.distanceTo(new THREE.Vector3(...source.end)) < 0.2);
      assert.equal(link.area, expected.area);
      assert.equal(link.bidirectional, expected.bidirectional);
      // 从连接起点到终点：走连接这条近路
      const path = [], links = [];
      assert.equal(navigation.findPath(link.start, link.end, path, { links }), true);
      const at = links.findIndex(Boolean);
      assert.ok(at >= 0, `${link.scenePath}: forward path uses the link`);
      assert.equal(links[at].kind, expected.kind);
      assert.ok(path[at].distanceTo(link.start) < 1e-6 && path[at + 1].distanceTo(link.end) < 1e-6);
      // 反向：双向连接照样走连接；单向的不走（2-1 冰台 / 3-2 吊臂都另有共边路可走）
      const back = [], backLinks = [];
      assert.equal(navigation.findPath(link.end, link.start, back, { links: backLinks }), true);
      assert.equal(backLinks.some(Boolean), expected.bidirectional);
    }
  });
}

test('3-1: spawn still reaches the exit with lava priced at 50', async () => {
  const document = await levelDocument('3-1');
  const navigation = new UnityNavMesh(context, document);
  const spawn = new THREE.Vector3().fromArray(document.spawn.position);
  for (const exit of document.exits) {
    const path = [];
    assert.equal(navigation.findPath(spawn, new THREE.Vector3().fromArray(exit.position), path), true);
    assert.ok(path.length > 0);
  }
});

const manifest = await levelManifest();
for (const stage of manifest.stages.filter(stage => stage.available)) {
  test(`${stage.id}: player spawn and main encounter use the baked Unity NavMesh`, async t => {
    t.mock.method(console, 'warn', () => {});
    const document = JSON.parse(await readFile(new URL(`../public/${stage.url}`, import.meta.url), 'utf8'));
    const navigation = new UnityNavMesh(context, document);
    const spawn = new THREE.Vector3().fromArray(document.spawn.position);
    const projected = new THREE.Vector3();
    assert.equal(navigation.nearestWalkable(spawn, projected), true);
    assert.ok(projected.distanceTo(spawn) < 5, `spawn is ${projected.distanceTo(spawn).toFixed(2)}m from NavMesh`);
    const target = document.encounters.find(encounter => !encounter.optional)?.position;
    if (target) {
      const path = [], links = [];
      assert.equal(navigation.findPath(projected, new THREE.Vector3().fromArray(target), path, { links }), true);
      assert.ok(path.length > 0);
      let previous = projected;
      for (const [index, point] of path.entries()) {
        // 导航连接那一段（攀爬 / 跳下 / 跳石）本来就离开网格
        if (index > 0 && links[index - 1]) { previous = point; continue; }
        const steps = Math.max(1, Math.ceil(previous.distanceTo(point) / 2));
        for (let i = 1; i <= steps; i++) {
          const sample = previous.clone().lerp(point, i / steps);
          assert.equal(navigation.isWalkable(sample.x, sample.z), true, `${stage.id}: funnel segment leaves NavMesh`);
        }
        previous = point;
      }
    }
  });
}

test('UnityNavigation（游戏里的 ctx.nav）缺省按敌人代理的掩码去掉攀爬区；刷怪点可达性（spawnReachPath）按 WalkerFilter 走全部区域', async () => {
  // 照 Unity PackCoordinator.OnEnemyAdded（普通敌人代理的掩码去掉 29）/ LavaField.WalkerFilter（刷怪检查用 AllAreas）
  const strip = (code, map) => {
    let out = code;
    for (const [key, value] of Object.entries(map)) out = out.replaceAll(`'${key}'`, `'${value}'`);
    return `data:text/javascript;base64,${Buffer.from(stripTypeScriptTypes(out, { mode: 'transform' })).toString('base64')}`;
  };
  const gridStub = `data:text/javascript;base64,${Buffer.from('export class NavGrid { constructor(ctx) { this.ctx = ctx; } findPath() { return false; } }').toString('base64')}`;
  const { UnityNavigation } = await import(strip(await readFile(new URL('../src/world/UnityNavigation.ts', import.meta.url), 'utf8'), { './NavGrid': gridStub, './UnityNavMesh': url }));
  const { spawnReachPath } = await import(strip(await readFile(new URL('../src/world/SpawnModes.ts', import.meta.url), 'utf8'), { three: threeUrl }));
  const nav = new UnityNavigation(context);
  const cells = [{ x: 0, z: 0 }, { x: 3, z: 0, y: 2 }];
  // 两块不相连的方格 + 一条 A→B 的攀爬连接（区域 29）
  const doc = { navigation: { vertices: [], indices: [], areas: [] }, navLinks: [{ start: [0.9, 0, 0.5], end: [3.1, 2, 0.5], width: 3, bidirectional: false, area: NAV_AREA.Climb, costModifier: -1 }] };
  const index = new Map();
  for (const { x, z, y = 0 } of cells) {
    const vertex = (vx, vy, vz) => { const key = `${vx}:${vy}:${vz}`; if (!index.has(key)) { index.set(key, doc.navigation.vertices.length); doc.navigation.vertices.push([vx, vy, vz]); } return index.get(key); };
    const a = vertex(x, y, z), b = vertex(x + 1, y, z), c = vertex(x + 1, y, z + 1), d = vertex(x, y, z + 1);
    doc.navigation.indices.push(a, b, c, a, c, d); doc.navigation.areas.push(0, 0);
  }
  nav.setUnityDocument(doc);
  const from = v3(0.2, 0, 0.5), to = v3(3.8, 2, 0.5), out = [];
  assert.equal(nav.findPath(from, to, out), false, '不传查询：敌人代理的掩码，攀爬连接不算路');
  const links = [];
  assert.equal(nav.findPath(from, to, out, { links }), false, '查询没写掩码也按敌人代理的掩码');
  assert.equal(links.length, out.length, 'links 照样和 out 等长');
  assert.equal(nav.findPath(from, to, out, { areaMask: NAV_ALL_AREAS }), true, '显式全部区域就走连接');
  assert.equal(nav.findPath(from, to, out, { areaMask: NAV_WALKER_AREAS }), false);
  assert.equal(spawnReachPath(nav, from, to, out), true, '刷怪点可达性：全部区域（含攀爬）');
  assert.ok(near(out.at(-1), [3.8, 2, 0.5]), '终点在 B 块上');
  // 白盒网格（没有场景文档）：交给 NavGrid，忽略第四个参数
  nav.setUnityDocument(null);
  assert.equal(spawnReachPath(nav, from, to, out), false);
});

test('UnityNavMesh 共边代价按两个三角形区域代价的平均（spec §4.3-2）：真图 3-1 / 3-4 正反向寻路踩进熔岩的长度一样', async () => {
  // 旧写法「重心距离 × 进入的那个三角形的代价」：起点三角形永远不计、终点三角形全额计，A→B 和 B→A 走的熔岩能差 50 m
  for (const id of ['3-1', '3-4']) {
    const document = await levelDocument(id);
    // 去掉导航连接，只看共边（3-1 的跳石连接另有用例）
    const nav = new UnityNavMesh(context, { ...document, navLinks: [] });
    const lava = 1 << NAV_AREA.Lava;
    const lavaLength = (from, path) => {
      let length = 0, previous = from;
      for (const point of path) {
        const steps = Math.max(1, Math.ceil(previous.distanceTo(point) / 0.5));
        for (let k = 1; k <= steps; k++) {
          const a = previous.clone().lerp(point, (k - 1) / steps), b = previous.clone().lerp(point, k / steps);
          if (nav.segmentTouchesArea(b, b, 0, lava)) length += a.distanceTo(b);
        }
        previous = point;
      }
      return length;
    };
    const centroid = i => {
      const t = nav.triangles[i], a = nav.vertices[t.a], b = nav.vertices[t.b], c = nav.vertices[t.c];
      return new THREE.Vector3((a.x + b.x + c.x) / 3, (a.y + b.y + c.y) / 3, (a.z + b.z + c.z) / 3);
    };
    const dry = [];
    for (let i = 0; i < nav.triangles.length; i++) if (nav.area[i] === 0) dry.push(i);
    let seed = 11, pairs = 0;
    const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    for (let k = 0; k < 400; k++) {
      const a = centroid(dry[Math.floor(rnd() * dry.length)]), b = centroid(dry[Math.floor(rnd() * dry.length)]);
      const forward = [], back = [];
      if (!nav.findPath(a, b, forward, { areaMask: NAV_WALKER_AREAS }) || !nav.findPath(b, a, back, { areaMask: NAV_WALKER_AREAS })) continue;
      pairs++;
      const lf = lavaLength(a, forward), lb = lavaLength(b, back);
      assert.ok(Math.abs(lf - lb) <= 3, `${id} ${a.toArray().map(v => v.toFixed(1))} ↔ ${b.toArray().map(v => v.toFixed(1))}：正向 ${lf.toFixed(1)} m、反向 ${lb.toFixed(1)} m 熔岩`);
    }
    assert.ok(pairs > 200, `${id}: ${pairs} 对`);
  }
});

test('UnityNavMesh.segmentTouchesArea：沿线段 0.5 m 一点、左右偏 lateral 查区域；网格外不算', () => {
  const lava = NAV_AREA.Lava, mask = 1 << lava;
  const nav = cellMesh([{ x: 0, z: 0 }, { x: 1, z: 0, area: lava }, { x: 2, z: 0 }, { x: 0, z: 1 }, { x: 1, z: 1 }, { x: 2, z: 1 }]);
  assert.equal(nav.segmentTouchesArea(v3(0.5, 0, 0.5), v3(2.5, 0, 0.5), 0, mask), true, '直穿熔岩格');
  assert.equal(nav.segmentTouchesArea(v3(0.5, 0, 1.5), v3(2.5, 0, 1.5), 0, mask), false, '旁边一排干地');
  assert.equal(nav.segmentTouchesArea(v3(0.5, 0, 1.3), v3(2.5, 0, 1.3), 0.4, mask), true, '身体宽度擦到熔岩');
  assert.equal(nav.segmentTouchesArea(v3(0.5, 0, 0.5), v3(2.5, 0, 0.5), 0, 1 << NAV_AREA.Jump), false, '掩码里没有熔岩');
  assert.equal(nav.segmentTouchesArea(v3(0.5, 0, 5), v3(2.5, 0, 5), 0, mask), false, '网格外');
  assert.equal(nav.segmentTouchesArea(v3(1.5, 0, 0.5), v3(1.5, 0, 0.5), 0, mask), true, '零长线段只查那一点');
});

test('UnityNavigation：crossesLava 查场景网格上的熔岩区域（EnemyBase 直线可达判定）；缺省寻路不走导航连接，显式查询照走', async () => {
  const strip = (code, map) => {
    let out = code;
    for (const [key, value] of Object.entries(map)) out = out.replaceAll(`'${key}'`, `'${value}'`);
    return `data:text/javascript;base64,${Buffer.from(stripTypeScriptTypes(out, { mode: 'transform' })).toString('base64')}`;
  };
  const gridStub = `data:text/javascript;base64,${Buffer.from("export class NavGrid { constructor(ctx) { this.ctx = ctx; } findPath() { return false; } crossesLava() { return 'grid'; } }").toString('base64')}`;
  const { UnityNavigation } = await import(strip(await readFile(new URL('../src/world/UnityNavigation.ts', import.meta.url), 'utf8'), { './NavGrid': gridStub, './UnityNavMesh': url }));
  const nav = new UnityNavigation(context);
  const document = (cells, navLinks = []) => {
    const doc = { navigation: { vertices: [], indices: [], areas: [] }, navLinks }, index = new Map();
    for (const { x, z, y = 0, area = 0 } of cells) {
      const vertex = (vx, vy, vz) => { const key = `${vx}:${vy}:${vz}`; if (!index.has(key)) { index.set(key, doc.navigation.vertices.length); doc.navigation.vertices.push([vx, vy, vz]); } return index.get(key); };
      const a = vertex(x, y, z), b = vertex(x + 1, y, z), c = vertex(x + 1, y, z + 1), d = vertex(x, y, z + 1);
      doc.navigation.indices.push(a, b, c, a, c, d); doc.navigation.areas.push(area, area);
    }
    return doc;
  };
  // 熔岩：中间一格是熔岩区域（网格上有、没有碰撞盒）
  nav.setUnityDocument(document([{ x: 0, z: 0 }, { x: 1, z: 0, area: NAV_AREA.Lava }, { x: 2, z: 0 }, { x: 0, z: 1 }, { x: 1, z: 1 }, { x: 2, z: 1 }]));
  assert.equal(nav.crossesLava(v3(0.5, 0, 0.5), v3(2.5, 0, 0.5)), true);
  assert.equal(nav.crossesLava(v3(0.5, 0, 1.7), v3(2.5, 0, 1.7), 0.1), false);
  assert.equal(nav.crossesLava(v3(0.5, 0, 1.3), v3(2.5, 0, 1.3)), true, '缺省 lateral 0.5');
  // 导航连接（区域 0，不是攀爬）连着两块不相连的方格：敌人缺省寻路不走（这一轮还不会沿连接移动），显式查询 / 刷怪可达性照走
  const link = { start: [0.9, 0, 0.5], end: [3.1, 0, 0.5], width: 1, bidirectional: true, area: NAV_AREA.Walkable, costModifier: -1 };
  nav.setUnityDocument(document([{ x: 0, z: 0 }, { x: 3, z: 0 }], [link]));
  const from = v3(0.2, 0, 0.5), to = v3(3.8, 0, 0.5), out = [];
  assert.equal(nav.findPath(from, to, out), false, '不传查询 = 敌人代理：不走连接');
  assert.equal(nav.findPath(from, to, out, { areaMask: NAV_ALL_AREAS }), true, '显式查询缺省走连接');
  assert.equal(nav.findPath(from, to, out, {}), true, '没写掩码只补掩码，连接照走');
  assert.equal(nav.findPath(from, to, out, { areaMask: NAV_ALL_AREAS, useLinks: false }), false);
  // 没有场景文档：交给 NavGrid（白盒熔岩）
  nav.setUnityDocument(null);
  assert.equal(nav.crossesLava(from, to), 'grid');
});
