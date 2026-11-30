// 网页原创枪（连珠雷铳 arcchain / 回雪环刃 glaive）。2026-12-01 用户删掉了另外两把（爆竹钉铳 firecracker、逐日机铳 sunchaser），
// 它们的用例小节和四把共用用例里的相应部分一起删了；武器表只剩哪 9 把由下面第一条用例和 tests/handling.test.mjs 钉住。
// Unity 没有这两把，没有 C# 可对：这里直接验网页自己的约定——定义表、名称 / 持握 / 枪模 / 弹体外观的登记、机制模块的纯函数、
// 与 WeaponSystem / ProjectileSystem 的接线。各把枪的机制做完后把自己的用例加在本文件末尾对应的小节里（每节互不相干，免得合并打架）。
//
// 加载 TS 的帮助函数（都在本文件顶部，往下加用例直接用）：
//   load('weapons/arsenal/ArcChain.ts')   按真实的 import 图加载 src/ 下的模块（去类型后写进临时目录；Viewmodel / WeaponModels / DemonBlade 是桩）
//   fakeHost()                            ArsenalHost 的桩：记下 hitscan / projectile / refund / kick 的调用
//   fakeEnemy(x, y, z)                    最小的假敌人（alive / position / getBodyCenter…）
//   weaponRig()                           真的 WeaponSystem + 假的 ctx：tap() 点一下扳机、hold(秒) 按住、idle(秒) 空转；看 spawned / hits / fx / audio / events
//   projectileRig()                       真的 ProjectileSystem + 假的 ctx：沿 −Z 排几个敌人、可选一面墙
//   gunModel(id, element)                 真的 WeaponModels.buildGunModel（美术库是桩，只出程序化枪模）
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { tsGraph } from './unity-parity-kit.mjs';
import { WEB_ONLY, webOnlyIds } from '../scripts/web/defs-parity.mjs';

// ───────────── 帮助函数 ─────────────

const VIEWMODEL_STUB = `export function createViewmodelState() { return { blade: null }; }
export class Viewmodel {
  constructor() { this.onCommitLoad = null; this.kicks = []; this.shots = 0; this.state = null; globalThis.__arsenalVm = this; }
  init() {} setWeapon() {} prune() {} update(dt, s) { this.state = s; } clearTransient() {} resetModels() {} setVisible() {} bladeView() { return null; }
  getMuzzleWorld(o) { return o.set(0.2, 1.5, -0.6); } onShot() { this.shots++; } dryKick() {} shellInserted() {} rack() {}
  kick(back, rot) { this.kicks.push([back, rot]); }
}`;
const graph = await tsGraph({
  'weapons/Viewmodel.ts': VIEWMODEL_STUB,
  'weapons/WeaponModels.ts': 'export const buildWorldModel = () => null;\n',
  'weapons/demonBlade/DemonBlade.ts': 'export class DemonBlade { constructor() { this.active = false; this.pose = {}; } init() {} tick() {} stow() {} resetForRun() {} }\n',
});
/** 枪模单独一张图：真的 WeaponModels.ts，美术库 / 刚体部件 / 碎刃刀模是桩 */
const modelGraph = await tsGraph({
  'assets/AssetLibrary.ts': 'export const AssetLibrary = { findBound: () => null, request: () => false, ensureBound: async () => {} };\n',
  'assets/RigidParts.ts': 'export function attachRigidParts() { return null; }\n',
  'weapons/demonBlade/BladeModel.ts': 'export function buildDemonBlade() { throw new Error("枪模测试不建碎刃"); }\n',
});
after(() => Promise.all([graph.dispose(), modelGraph.dispose()]));

/** 按真实 import 图加载 src/ 下的模块（路径相对 src/） */
const load = relative => graph.load(relative);
const src = relative => readFileSync(new URL(`../src/${relative}`, import.meta.url), 'utf8');
const near = (a, b, msg, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${msg ?? ''} ${a} ≠ ${b}`);

const W = await load('weapons/WeaponDefs.ts');
const WS = await load('weapons/WeaponStats.ts');
const { Stats } = await load('core/Stats.ts');
const { Rng } = await load('core/Rng.ts');
const T = await load('core/types.ts');

const GUNS = ['arcchain', 'glaive'];
const def = id => W.getWeaponDef(id);
let uid = 9000;
/** 一把没有词条的实例（弹匣 / 备弹装满） */
const gun = (id, o = {}) => ({ uid: uid++, defId: id, rarity: 0, level: 0, element: def(id).element, mag: def(id).mag, reserve: def(id).reserve, affixes: [], ...o });
const resolve = (inst, stats = new Stats()) => WS.resolveWeapon(inst, stats);

/** ArsenalHost 的桩：calls 里按顺序记下每次调用 */
function fakeHost(o = {}) {
  const calls = [];
  const held = new Map();
  const host = {
    calls, heldMap: held,
    muzzle: out => out.set(0.2, 1.5, -0.6),
    rand: () => 0.5,
    hitscan: (shot, mods, onHit) => calls.push({ kind: 'hitscan', shot: { ...shot }, mods: mods ? { ...mods } : null, onHit: onHit ?? null }),
    projectile: (shot, extra) => calls.push({ kind: 'projectile', shot: { ...shot }, extra: extra ?? null }),
    resolve: inst => resolve(inst),
    held: id => held.get(id) ?? null,
    active: () => o.active?.() ?? null,
    refund: (inst, n) => { calls.push({ kind: 'refund', inst, n }); return n; },
    kick: (back, rot) => calls.push({ kind: 'kick', back, rot }),
  };
  return host;
}

/** 一发（ArsenalShot；consumed = 这一发扣了弹药，无限弹药 / 传说「无尽」免耗的传 false） */
const shotOf = (inst, o = {}) => ({ inst, R: resolve(inst), element: inst.element, spread: 0, mult: 1, forceCrit: false, consumed: true, ...o });

function fakeEnemy(x, y, z, o = {}) {
  return {
    alive: true, untargetable: false, isBoss: false, radius: 0.5, height: 1.8, position: new THREE.Vector3(x, y, z), def: { radius: 0.5 }, hits: [],
    getBodyCenter(out) { return out.copy(this.position).setY(this.position.y + 0.9); },
    getHeadCenter(out) { return out.copy(this.position).setY(this.position.y + 1.6); },
    ...o,
  };
}

/** 记下所有调用的 fx 桩（fxExtras(ctx) 也认它：任何方法都在） */
function fakeFx() {
  const calls = [];
  const fx = new Proxy({}, { get: (_, name) => (...args) => { calls.push([name, args]); return () => {}; } });
  return { fx, calls, names: () => calls.map(c => c[0]) };
}

/**
 * 真的 WeaponSystem（AffixEffects / Firing / FlameCone / Arsenal 都是真的），第一人称 / 世界模型 / 碎刃是桩。
 * 准星朝 −Z；enemies 里的敌人按沿 −Z 的距离被命中扫描打到（贴着轴线站才算）。
 */
async function weaponRig() {
  const { WeaponSystem } = await load('weapons/WeaponSystem.ts');
  const keys = new Set(), pressed = new Set();
  const spawned = [], hits = [], audio = [], events = [], explosions = [];
  const enemies = [];
  const { fx, calls: fxCalls } = fakeFx();
  const stats = new Stats();
  const eye = new THREE.Vector3(0, 1.6, 0);
  const ctx = {
    input: { enabled: true, down: k => keys.has(k), pressed: k => pressed.has(k), wheel: 0 },
    player: {
      alive: true, stats, velocity: new THREE.Vector3(), onGround: true, isDashing: false, eye, position: new THREE.Vector3(), height: 1.8, radius: 0.4,
      getAimDirection: out => out.set(0, 0, -1), addRecoil() {},
    },
    time: { now: 0, dt: 1 / 60, frame: 0 }, run: { flags: {}, chapter: 0 }, rng: new Rng(7),
    events: { on() {}, emit: (k, p) => events.push([k, p]) }, audio: { play: (id, o) => audio.push([id, o]) }, ui: { toast() {} },
    cameraFx: { fovKick: 0 }, fx, camera: { position: new THREE.Vector3() }, scene: null,
    tasks: { delay() {}, add() {} },
    enemies: {
      list: enemies, aliveCount: () => enemies.filter(e => e.alive).length, queryRadius: () => [],
      nearest: (p, range, exclude) => enemies.filter(e => e.alive && !(exclude && exclude.has(e)) && e.position.distanceTo(p) <= range + 1)
        .sort((a, b) => a.position.distanceTo(p) - b.position.distanceTo(p))[0] ?? null,
      raycast(origin, dir, maxDist, exclude) {
        let best = null;
        for (const e of enemies) {
          if (!e.alive || (exclude && exclude.has(e))) continue;
          const d = (e.position.z - origin.z) / (dir.z || -1e-9);
          if (d < 0 || d > maxDist || Math.abs(e.position.x - origin.x) > e.radius) continue;
          if (!best || d < best.distance) best = { enemy: e, distance: d, point: new THREE.Vector3(origin.x, origin.y, e.position.z), headshot: false };
        }
        return best;
      },
    },
    world: { raycast: () => null, segmentBlocked: () => false },
    projectiles: { spawn: spec => spawned.push(spec) },
    combat: {
      damageEnemy: (e, req) => { hits.push({ enemy: e, req }); e.hits?.push(req); return { request: req, dealt: req.base, killed: false, immune: false, isCrit: false }; },
      explode: (center, radius, req, opts) => { explosions.push({ center: center.clone(), radius, req, opts }); return 0; },
      detonate: () => null,
    },
  };
  const ws = new WeaponSystem(ctx);
  const vm = globalThis.__arsenalVm;
  let t = 0;
  const frame = () => {
    t += 1 / 60;
    ctx.time.now = t;
    ctx.time.frame++;
    ws.update(1 / 60);
    pressed.clear();
  };
  const idle = s => { for (let i = 0, n = Math.round(s * 60); i < n; i++) frame(); };
  /** 拿上一把枪（放进第一槽，等切枪时间过去） */
  const equip = (id, o) => { const inst = gun(id, o); ws.slots = [inst, null]; ws.activeSlot = 0; idle(0.6); return inst; };
  /** 点一下扳机（按下一帧再松开） */
  const tap = () => { keys.add('fire'); pressed.add('fire'); frame(); keys.delete('fire'); frame(); };
  /** 按住扳机 s 秒 */
  const hold = s => { keys.add('fire'); pressed.add('fire'); idle(s); keys.delete('fire'); frame(); };
  const fired = () => events.filter(e => e[0] === 'weapon:fired').length;
  return { ws, vm, ctx, enemies, spawned, hits, audio, events, explosions, fxCalls, frame, idle, equip, tap, hold, fired, keys, pressed };
}

/**
 * 真的 ProjectileSystem（外观也是真的）。弹体沿 −Z 飞；enemies 贴着轴线站就会被扫到；wallZ 有值时在那儿立一面朝 +Z 的墙。
 */
async function projectileRig({ wallZ = null } = {}) {
  const { ProjectileSystem } = await load('combat/Projectiles.ts');
  const enemies = [], hits = [];
  const { fx, calls: fxCalls } = fakeFx();
  const ctx = {
    scene: new THREE.Scene(), camera: new THREE.PerspectiveCamera(), renderer: { compile() {}, render() {} },
    events: { on() {}, emit() {} }, stage: { arena: null }, fx, time: { now: 0 },
    player: { alive: true, position: new THREE.Vector3(), eye: new THREE.Vector3(0, 1.6, 0), radius: 0.4, height: 1.8, isDashing: false, isLunging: false, invulnerableTime: 0 },
    audio: { play() {} },
    world: {
      segmentBlocked: () => false,
      raycast(origin, dir, maxDist, out) {
        if (wallZ === null || dir.z >= 0) return null;
        const d = (wallZ - origin.z) / dir.z;
        if (d < 0 || d > maxDist) return null;
        out.distance = d;
        out.point.copy(origin).addScaledVector(dir, d);
        out.normal.set(0, 0, 1);
        out.box = {};
        return out;
      },
    },
    enemies: {
      list: [],
      raycast(origin, dir, maxDist, exclude) {
        let best = null;
        for (const e of enemies) {
          if (!e.alive || (exclude && exclude.has(e))) continue;
          const d = (e.position.z - origin.z) / (dir.z || -1e-9);
          if (d < 0 || d > maxDist || Math.abs(e.position.x - origin.x) > e.radius) continue;
          if (!best || d < best.distance) best = { enemy: e, distance: d, point: new THREE.Vector3(origin.x, origin.y, e.position.z), headshot: false };
        }
        return best;
      },
    },
    combat: { damageEnemy: (e, req) => { hits.push({ enemy: e, req }); return { dealt: req.base, killed: false }; }, explode() { return 0; } },
  };
  const proj = new ProjectileSystem(ctx);
  proj.init();
  const step = (seconds, until) => {
    for (let i = 0, n = Math.round(seconds * 120); i < n; i++) {
      ctx.time.now += 1 / 120;
      proj.update(1 / 120);
      if (until?.()) break;
    }
  };
  /** 从眼前沿 −Z 发一枚玩家弹体 */
  const fire = (o = {}) => proj.spawn({
    owner: 'player', position: new THREE.Vector3(0, 1.4, -0.5), velocity: new THREE.Vector3(0, 0, -(o.speed ?? 40)), radius: 0.05, lifetime: 3,
    damage: { base: 10, element: 'none', source: 'weapon', procDepth: 0 }, color: 0xffffff, visual: 'bolt', ...o,
  });
  return { proj, ctx, enemies, hits, fxCalls, step, fire };
}

/** 真的程序化枪模 */
async function gunModel(id, element = def(id).element) {
  const M = await modelGraph.load('weapons/WeaponModels.ts');
  return M.buildGunModel(id, 0, element);
}

// ───────────── 定义表与登记 ─────────────

test('两把原创枪在武器表尾，id / 类别 / 开火模式照设计，字段合法', () => {
  const ids = W.WEAPON_DEFS.map(d => d.id);
  assert.deepEqual(ids, ['revolver', 'smg', 'beam', 'swarm', 'flamer', 'trinity', 'demon_blade', 'arcchain', 'glaive'], '2026-12-01 起武器表是这 9 把');
  assert.deepEqual(ids.slice(-GUNS.length), GUNS, '排在表尾，顺序固定');
  assert.deepEqual(webOnlyIds('weapons'), GUNS, 'scripts/web/defs-parity.mjs 的 WEB_ONLY 登记了同样的两把');
  assert.equal(WEB_ONLY.length, GUNS.length);
  const want = {
    arcchain: ['连珠雷铳', '雷铳', 'rifle', 'semi', 'shock', false],
    glaive: ['回雪环刃', '环刃', 'launcher', 'semi', 'none', true],
  };
  const sfxIds = new Set([...src('core/types.ts').match(/export type SfxId =([\s\S]*?);/)[1].matchAll(/'(\w+)'/g)].map(m => m[1]));
  const visuals = new Set([...src('core/types.ts').match(/export type ProjectileVisual = ([^;]+);/)[1].matchAll(/'(\w+)'/g)].map(m => m[1]));
  for (const id of GUNS) {
    assert.ok(W.hasWeaponDef(id), id);
    const d = def(id);
    const [name, category, kind, mode, element, projectile] = want[id];
    assert.deepEqual([d.name, d.category, d.kind, d.mode, d.element, !!d.projectile], [name, category, kind, mode, element, projectile], id);
    for (const k of ['damage', 'fireRate', 'mag', 'reserve', 'reloadTime', 'critMult', 'range']) assert.ok(d[k] > 0 && Number.isFinite(d[k]), `${id}.${k}`);
    assert.equal(d.dropWeight, 0.8, `${id}：新机制枪的掉落权重 0.8`);
    assert.equal(d.blade, null);
    assert.equal(d.shellTime, 0, `${id}：整匣换弹`);
    assert.ok(sfxIds.has(d.sfx), `${id}：枪声复用现有 SfxId（${d.sfx}）`);
    assert.ok(d.sfxVolume > 0 && d.sfxVolume <= 1 && d.sfxPitch > 0.5 && d.sfxPitch < 1.6, `${id} 音量 / 音高`);
    assert.ok(d.description.length >= 10 && d.notes.length >= 2, `${id}：描述与特性行`);
    for (const k of ['viewOffset', 'aimOffset']) assert.ok(d[k].length === 3 && d[k].every(Number.isFinite), `${id}.${k}`);
    assert.ok(d.viewOffset[0] > 0.1 && d.viewOffset[1] < 0 && d.viewOffset[2] < -0.3, `${id}：腰射位置在右下前方`);
    assert.ok(d.aimOffset[1] < 0 && d.aimOffset[0] === 0, `${id}：开镜时瞄具在屏幕正中`);
    assert.ok(d.spreadHip > 0 && d.spreadAim <= d.spreadHip && d.spreadMax >= d.spreadHip, `${id} 散布`);
    assert.ok(d.recoil.pitch <= 0.02, `${id}：后坐要轻（射得爽）`);
    if (d.projectile) assert.ok(visuals.has(d.projectile.visual), `${id} 弹体外观 ${d.projectile.visual}`);
  }
  // 机制参数（设计起点）
  assert.deepEqual(def('arcchain').chain, { hops: 4, range: 12, keep: 0.7, delay: 0.045 });
  const g = def('glaive').projectile;
  assert.deepEqual([g.visual, g.pierceAll, g.returnAfter, g.explosionRadius, g.count], ['glaive', true, 24, 0, 1]);
  assert.ok(g.returnSpeedMult >= 1);
  // Unity 表里留下的那几把不带这些字段
  for (const d of W.WEAPON_DEFS.slice(0, -GUNS.length)) {
    assert.deepEqual([d.chain, d.sfxPitch], [null, 1], d.id);
    if (d.projectile) assert.deepEqual([d.projectile.pierceAll, d.projectile.returnAfter, d.projectile.returnSpeedMult], [false, 0, 1], d.id);
  }
});

test('名称 / 持握表 / 枪模构建函数 / 配色 / 弹体外观都登记了', async () => {
  const labels = src('ui/labels.ts');
  const H = await load('weapons/WeaponHandling.ts');
  const models = src('weapons/WeaponModels.ts');
  const builders = Object.fromEntries([...models.matchAll(/^  (\w+): build(\w+),$/gm)].map(m => [m[1], m[2]]));
  const palettes = models.match(/const PALETTES: Record<string, Palette> = \{([\s\S]*?)\n\};/)[1];
  for (const id of GUNS) {
    const d = def(id);
    assert.match(labels, new RegExp(`${id}: \\{ name: '${d.name}', category: '${d.category}' \\}`), `labels.WEAPON_NAMES.${id}`);
    const p = H.WEAPON_HANDLING[id];
    assert.ok(p, `${id} 持握`);
    assert.equal(H.isShellAction(p.action), false);
    // 换弹姿态要和定义的换弹风格是同一套（makeHandling 的第三个参数）
    assert.deepEqual([...p.tiltRot], [...H.makeHandling({ right: [0, 0, 0], rightPitch: 0, leftRoll: 0, load: [0, 0, 0], finish: [0, 0, 0] }, p.action, d.reloadStyle).tiltRot], `${id} 换弹风格`);
    const fn = id[0].toUpperCase() + id.slice(1);
    assert.equal(builders[id], fn, `BUILDERS 里要有「  ${id}: build${fn},」（m10-handling 用正则解析这张表）`);
    assert.match(models, new RegExp(`\\nfunction build${fn}\\(b: Builder, m: GunModel\\): void \\{`), `function build${fn}`);
    assert.match(palettes, new RegExp(`\\n  ${id}: \\{ body: 0x[0-9a-f]{6}, dark: 0x[0-9a-f]{6}, accent: 0x[0-9a-f]{6}, grip: 0x[0-9a-f]{6} \\}`), `PALETTES.${id}`);
  }
  const PV = await load('combat/ProjectileVisuals.ts');
  for (const v of ['glaive']) {
    assert.ok(PV.PROJECTILE_VISUALS.includes(v), `${v} 要进 PROJECTILE_VISUALS（换关预热，不然第一发卡顿）`);
    // 造型能建、能摆、能动
    const view = new PV.ProjectileView(v);
    view.setup(0xffffff, false, 0.3);
    view.animate(new THREE.Vector3(0, 0, -1), 0.1, 2, 1 / 60, 1);
    assert.equal(view.root.visible, true);
    assert.ok(view.root.children.length > 0);
    assert.ok(PV.viewSize(v, 0.3, 1) > 0);
  }
  // 不许用提取资产：新 id 不在原作枪模表里
  const orig = src('assets/OriginalWeaponLibrary.ts');
  for (const id of GUNS) assert.ok(!new RegExp(`['"]${id}['"]`).test(orig), `${id} 不进 OriginalWeaponLibrary`);
});

test('程序化枪模：两把都建得出来，枪口 / 左手握点 / 弹匣 / 专属部件与动画回调齐全', async () => {
  const parts = { arcchain: ['arc'], glaive: ['blade'] };
  for (const id of GUNS) {
    const m = await gunModel(id);
    assert.equal(m.root.name, `gun:${id}`);
    assert.ok(m.muzzle.position.z < -0.25, `${id} 枪口在前面`);
    assert.ok(m.leftHand && m.leftHand.z < 0 && m.leftHand.z > m.muzzle.position.z, `${id} 左手握点在握把和枪口之间`);
    assert.ok(m.mag, `${id} 有换弹时动的部件`);
    for (const name of parts[id]) assert.ok(m.parts?.[name]?.isObject3D, `${id} parts.${name}`);
    assert.equal(typeof m.anim, 'function', `${id} 有专属部件动画`);
    // 枪口是整把枪最靠前的点（曳光 / 枪口焰从这儿出）
    const box = new THREE.Box3().setFromObject(m.root);
    assert.ok(m.muzzle.position.z <= box.min.z + 0.03, `${id} 枪口 z ${m.muzzle.position.z} 应在枪身最前端 ${box.min.z} 附近`);
    assert.ok(box.max.z - box.min.z > 0.3 && box.max.z - box.min.z < 1.1, `${id} 枪长合理`);
    // 动画回调：各种状态下都不抛错、不建新物体
    let count = 0;
    m.root.traverse(() => count++);
    for (const s of [
      { sinceShot: 99, reloading: false, bladeOut: false, sinceCatch: 99, ammoFrac: 1 },
      { sinceShot: 0.01, reloading: false, bladeOut: true, sinceCatch: 0.02, ammoFrac: 0.3 },
      { sinceShot: 0.3, reloading: true, bladeOut: true, sinceCatch: 99, ammoFrac: 0 },
      { sinceShot: 1, reloading: false },
    ]) m.anim(s, 1 / 60, 3.2);
    let after = 0;
    m.root.traverse(() => after++);
    assert.equal(after, count, `${id}：动画里不增删节点`);
  }
  // 占位动画的可见效果：环刃掷出后隐去
  const glaive = await gunModel('glaive');
  glaive.anim({ sinceShot: 0, bladeOut: true }, 1 / 60, 0);
  assert.equal(glaive.parts.blade.visible, false);
  glaive.anim({ sinceShot: 1, bladeOut: false }, 1 / 60, 0);
  assert.equal(glaive.parts.blade.visible, true);
});

test('秒伤口径：裸单体持续秒伤（含换弹，和 Unity 的 18 把同一个公式）落在 63–86，描述里的秒伤 = WeaponDefs.mechanismDps（不含换弹的理论值）', async () => {
  const D = await load('weapons/Describe.ts');
  const dps = id => resolve(gun(id)).dps;
  const inBand = (v, what) => assert.ok(v >= 63 - 1e-6 && v <= 86 + 0.05, `${what} = ${v.toFixed(2)}，要在 63–86`);
  /** 持续秒伤（docs/arsenal-expansion.md 第 6 节）：每发伤害 × 弹匣 ÷ (弹匣 ÷ 每秒发数 + 换弹) */
  const sustained = (d, perShot = d.damage) => (perShot * d.mag) / (d.mag / d.fireRate + d.reloadTime);
  // 这个带是从现有的枪来的：同一公式下雷弧约 66（带底附近；原来垫底的蚀蛊灯约 63，2026-11-30 已删）、左轮约 78；新枪用不含换弹的数去比会系统性偏弱
  near(sustained(def('beam')), 65.6, '雷弧', 0.05);
  near(sustained(def('revolver')), 78.2, '左轮', 0.05);
  // 连珠雷铳：只算主目标，压在带底（和雷弧 / 蚀蛊灯一档，差额换连跳）；卡面的理论秒伤不含换弹
  const a = def('arcchain');
  near(dps('arcchain'), a.damage * a.fireRate, 'arcchain');
  inBand(sustained(a), '连珠雷铳主目标');
  assert.ok(sustained(a) <= 71, '群伤引擎类单体压在 63–71');
  // 回雪环刃：去 + 回各中一次；接住就返还，正常循环不换弹，持续秒伤 = 理论秒伤
  const g = def('glaive');
  near(dps('glaive'), g.damage * 2 * g.fireRate, 'glaive');
  inBand(dps('glaive'), '回雪环刃（去 + 回，接住不换弹）');
  // mechanismDps 对 Unity 表里留下的那几把是恒等；对两把原创枪：连跳不加、回旋 ×2
  for (const d of W.WEAPON_DEFS.slice(0, -GUNS.length)) assert.equal(W.mechanismDps(d, 123.4), 123.4, d.id);
  assert.deepEqual([W.mechanismDps(a, 123.4), W.mechanismDps(g, 100)], [123.4, 200]);
  // 描述：每把都把机制写给玩家看
  const stat = (id, label) => { const inst = gun(id); return D.describeWeapon(inst, resolve(inst)).stats.find(x => x.label === label)?.value ?? null; };
  assert.equal(stat('arcchain', '连跳'), '4 次，每跳 ×0.7（12 米内）');
  assert.equal(stat('arcchain', '秒伤'), '约 99');
  assert.equal(stat('glaive', '伤害'), '28 ×2（去 / 回）');
  assert.equal(stat('glaive', '穿透'), '全部');
  assert.equal(stat('glaive', '回旋'), '飞出 24 米折返，接住返还 1 发');
  // Unity 的枪没有这些行；删掉的两把的机制行（引线 / 过载）谁都不该再有
  const smg = gun('smg');
  for (const label of ['连跳', '回旋', '引线', '过载']) assert.equal(D.describeWeapon(smg, resolve(smg)).stats.find(x => x.label === label), undefined, label);
  for (const id of GUNS) for (const label of ['引线', '过载']) assert.equal(stat(id, label), null, `${id} ${label}`);
});

test('词条准入与归一化：回雪环刃不出弹匣 / 换弹 / 备弹 / 回填类词条和「终焉」「无尽」；回旋计入每秒命中数', async () => {
  const A = await load('weapons/Affixes.ts');
  const pool = (id, e = def(id).element, picked = []) => A.AFFIXES.filter(a => a.allow(def(id), e, picked)).map(a => a.id);
  const legends = (id, e = def(id).element) => A.LEGENDARIES.filter(l => l.allow(def(id), e, [])).map(l => l.id);
  // 只有回雪环刃是「弹药自己会回来」的
  for (const d of W.WEAPON_DEFS) assert.equal(W.returnsAmmo(d), d.id === 'glaive', d.id);
  // 接住就返还、正常循环不换弹不动备弹：这些抽到就是废的，不进它的池（碎刃同理早就排除了）
  const dead = ['mag', 'reload', 'reserve', 'killRefill', 'rxnRefill'];
  for (const e of ['none', 'fire', 'shock', 'corrode']) for (const picked of [[], ['subFire']]) {
    const got = pool('glaive', e, picked);
    for (const id of dead) assert.ok(!got.includes(id), `glaive/${e}/[${picked}] 不该有 ${id}`);
  }
  // 别的照旧：数值类、投射物类、反应类（带元素时）都还在
  for (const id of ['dmg', 'rate', 'critDmg', 'critChance', 'recoil', 'projSpeed', 'hunter', 'swift', 'hitShield', 'statusHunter', 'seed', 'subFire']) assert.ok(pool('glaive', 'none').includes(id), `glaive 仍可抽 ${id}`);
  for (const id of ['rxnDmg', 'rxnHaste', 'rxnShield', 'elemChance']) assert.ok(pool('glaive', 'fire').includes(id), `带元素的 glaive 仍可抽 ${id}`);
  assert.deepEqual(legends('glaive', 'none'), ['lg_nth', 'lg_nova', 'lg_prism', 'lg_frenzy', 'lg_lunhui', 'lg_nirvana', 'lg_boil'], '「终焉」要打到最后一发、「无尽」省的弹本来就用不完');
  assert.ok(legends('glaive', 'fire').includes('lg_bond'));
  // 连珠雷铳照常靠弹匣过日子
  for (const id of ['arcchain']) {
    for (const k of ['mag', 'reload', 'reserve', 'killRefill']) assert.ok(pool(id).includes(k), `${id} 可抽 ${k}`);
    assert.ok(legends(id).includes('lg_last') && legends(id).includes('lg_endless'), `${id} 可抽终焉 / 无尽`);
  }
  assert.ok(pool('arcchain').includes('rxnRefill'));
  // 真抽：传说品质抽上千把，一条废词条都不出
  const banned = new Set([...dead, 'lg_last', 'lg_endless']);
  const rng = new Rng(11);
  for (let i = 0; i < 1200; i++) for (const a of A.rollAffixes(def('glaive'), 4, ['none', 'fire', 'shock', 'corrode'][i % 4], rng)) assert.ok(!banned.has(a.id), `抽到了 ${a.id}`);

  // 每秒命中数的口径同 mechanismDps：回旋去 + 回各中一次 ×2；Unity 表里留下的那几把原样
  near(W.mechanismHitRate(def('glaive'), 1.5), 3);
  for (const id of ['arcchain']) assert.equal(W.mechanismHitRate(def(id), 4.2), 4.2, `${id}：跳弹是衍生伤害，不触发命中类词条`);
  for (const d of W.WEAPON_DEFS.slice(0, -GUNS.length)) assert.equal(W.mechanismHitRate(d, 12.3), 12.3, d.id);
  // 「万象」：每目标每元素约 1.6 次 / 秒——环刃 53%（不再顶到 75% 的上限、一掷挂齐三种）
  const prism = id => A.LEGENDARIES.find(l => l.id === 'lg_prism').value(def(id));
  near(prism('glaive'), 1.6 / 3);
  near(prism('arcchain'), 1.6 / 3.2);
  // 副元素（原始值 × 稀有度 × 3.5 ÷ 每秒命中数，取整到 1%）：环刃按修正后的每秒命中数
  const subRange = { glaive: 3, arcchain: 3.2 };
  for (const [id, hps] of Object.entries(subRange)) {
    let seen = 0;
    for (let i = 0; i < 500; i++) for (const a of A.rollAffixes(def(id), 1, 'none', rng)) {
      if (!a.id.startsWith('sub')) continue;
      seen++;
      assert.ok(a.value >= 0.1 * 3.5 / hps - 0.0051 && a.value <= 0.18 * 3.5 / hps + 0.0051, `${id} ${a.id} = ${a.value}`);
    }
    assert.ok(seen > 15, `${id} 抽到的副元素词条 ${seen} 条`);
  }
});

// ───────────── 机制模块：判定函数、纯函数、分派 ─────────────

test('判定函数：两把各归一个模块，Unity 表里留下的一把都不归；火焰锥不会误截新枪', async () => {
  const A = await load('weapons/arsenal/ArcChain.ts');
  const G = await load('weapons/arsenal/GlaiveReturn.ts');
  const { flameConeHandles } = await load('weapons/FlameCone.ts');
  const { Arsenal } = await load('weapons/arsenal/Arsenal.ts');
  const arsenal = new Arsenal({}, fakeHost());
  const owner = d => [A.arcChainHandles(d), G.glaiveHandles(d)];
  assert.deepEqual(owner(def('arcchain')), [true, false]);
  assert.deepEqual(owner(def('glaive')), [false, true]);
  for (const d of W.WEAPON_DEFS) {
    const mine = GUNS.includes(d.id);
    assert.equal(arsenal.handles(d), mine, d.id);
    assert.equal(owner(d).filter(Boolean).length, mine ? 1 : 0, d.id);
    if (mine) assert.equal(flameConeHandles(d), false, `${d.id} 不该被火焰锥截走`);
  }
  for (const f of [A.arcChainHandles, G.glaiveHandles]) {
    assert.equal(f(null), false);
    assert.equal(f(undefined), false);
  }
  assert.equal(arsenal.handles(null), false);
});

test('纯函数：连跳衰减 / 延迟、架上环刃', async () => {
  const A = await load('weapons/arsenal/ArcChain.ts');
  const G = await load('weapons/arsenal/GlaiveReturn.ts');
  // 连珠雷铳：第 n 跳 × 0.7^n，依次错开 45 ms；打满 5 个目标一发合计 ≈ 2.77 倍
  const chain = def('arcchain').chain;
  near(A.chainHopMult(chain, 0), 1);
  near(A.chainHopMult(chain, 1), 0.7);
  near(A.chainHopMult(chain, 4), 0.7 ** 4);
  near(A.chainHopDelay(chain, 3), 0.135);
  assert.equal(A.chainHopDelay(chain, 0), 0);
  near(A.chainTotalMult(chain, 1), 1);
  near(A.chainTotalMult(chain, 5), 1 + 0.7 + 0.49 + 0.343 + 0.2401);
  near(A.chainTotalMult(chain, 99), A.chainTotalMult(chain, 5), '最多主目标 + 4 跳');
  // 回雪环刃：弹匣空了、或刚掷出的一小会儿，架上是空的
  assert.equal(G.rackEmpty(0, 99), true);
  assert.equal(G.rackEmpty(3, 0), true);
  assert.equal(G.rackEmpty(3, G.GLAIVE.RackDelay + 0.01), false);
  assert.equal(G.GLAIVE.Refund, 1);
});

test('Arsenal 分派：每把枪的一发交给自己的模块，弹道走宿主（ArsenalHost）', async () => {
  const A = await load('weapons/arsenal/Arsenal.ts');
  const { Arsenal } = A;
  const host = fakeHost();
  // 公用的这一份带上 audio / fx / player / run（glaiveCtx 在文件末尾回雪环刃那一节）
  const arsenal = new Arsenal(glaiveCtx().ctx, host);

  // 不归它管的枪：什么都不做
  assert.equal(arsenal.emit(shotOf(gun('smg'))), false);
  assert.equal(host.calls.length, 0);

  // 连珠雷铳：普通命中扫描 + 命中回调。开火要出声、出枪口电火，所以单独给它一份带 audio / fx / player 的 ctx（arcCtx 在文件末尾连珠雷铳那一节）；
  // 命中回调只排队、不结算（连跳本身的用例也在那一节）
  {
    const arcHost = fakeHost();
    const stub = arcCtx();
    const own = new Arsenal(stub.ctx, arcHost);
    assert.equal(own.emit(shotOf(gun('arcchain'))), true);
    const call = arcHost.calls.at(-1);
    assert.deepEqual([call.kind, call.mods, typeof call.onHit], ['hitscan', null, 'function']);
    assert.doesNotThrow(() => call.onHit(fakeEnemy(0, 0, -5), { base: 20, point: new THREE.Vector3(), direction: new THREE.Vector3(0, 0, -1) }, { dealt: 20, killed: false }));
    assert.deepEqual([own.arc.pending, stub.hits.length], [def('arcchain').chain.hops, 0]);
    own.clear();
    assert.equal(own.arc.pending, 0, '换关：排队的跳全丢');
  }

  // 回雪环刃：普通投射物 + 切过 / 折返 / 接住回调；接住返还 1 发、手上拿着它时枪模轻震。出手 / 折返 / 接住要出声、出特效，
  // 所以也单独给它一份带 audio / fx / player / run 的 ctx（glaiveCtx 在文件末尾回雪环刃那一节，细节的用例也在那一节）
  {
    let hand = null;
    const gHost = fakeHost({ active: () => hand });
    const own = new Arsenal(glaiveCtx().ctx, gHost);
    const glaive = gun('glaive', { mag: 2 });
    gHost.heldMap.set(glaive.uid, glaive);
    hand = glaive;
    assert.equal(own.emit(shotOf(glaive)), true);
    const call = gHost.calls.at(-1);
    assert.deepEqual([call.kind, typeof call.extra.onImpact, typeof call.extra.onTurn, typeof call.extra.onCatch], ['projectile', 'function', 'function', 'function']);
    assert.equal(own.glaive.sinceThrow, 0);
    const { onTurn, onCatch } = call.extra;
    assert.doesNotThrow(() => onTurn(new THREE.Vector3(0, 1, -24), false));
    onCatch(new THREE.Vector3(0, 1, -1));
    assert.deepEqual(gHost.calls.filter(c => c.kind === 'refund').map(c => [c.inst, c.n]), [[glaive, 1]]);
    assert.equal(gHost.calls.filter(c => c.kind === 'kick').length, 1);
    assert.deepEqual([own.glaive.catches, own.glaive.sinceCatch], [1, 0]);
    // 武器已经不在槽里（丢了 / 换了）：不退弹、不震
    gHost.heldMap.delete(glaive.uid);
    onCatch(new THREE.Vector3());
    assert.equal(gHost.calls.filter(c => c.kind === 'refund').length, 1);
    assert.equal(gHost.calls.filter(c => c.kind === 'kick').length, 1);
  }

  // 2026-12-01 随逐日机铳一起删掉的钩子（射速倍率 / 枪声音高倍率 / HUD 计量）不该还留着
  for (const k of ['rateMult', 'pitchMult', 'gauge', 'gaugeLabel', 'sun', 'cracker']) assert.equal(arsenal[k], undefined, `Arsenal.${k}`);
  assert.equal(A.HEAT_LABEL, undefined);

  // 第一人称状态：只写弹匣余量和环刃那两项
  const s = {};
  arsenal.writeView(s, def('arcchain'), gun('arcchain', { mag: 6 }), 12);
  assert.deepEqual(s, { ammoFrac: 0.5, bladeOut: false, sinceCatch: 99 });
  arsenal.glaive.sinceThrow = 0;
  arsenal.writeView(s, def('glaive'), gun('glaive', { mag: 3 }), 4);
  assert.deepEqual([s.ammoFrac, s.bladeOut], [0.75, true], '刚掷出：架上空着');
  arsenal.update(0.5);
  arsenal.writeView(s, def('glaive'), gun('glaive', { mag: 3 }), 4);
  assert.equal(s.bladeOut, false, '下一枚转上来了');
  arsenal.writeView(s, def('glaive'), gun('glaive', { mag: 0 }), 4);
  assert.equal(s.bladeOut, true, '弹匣空：架上一直空着');
  arsenal.writeView(s, def('smg'), gun('smg', { mag: 30 }), 30);
  assert.deepEqual(s, { ammoFrac: 1, bladeOut: false, sinceCatch: 99 });

  // 切枪 / 暂停不动已经打出去的；换关全清
  arsenal.glaive.sinceThrow = 0;
  assert.doesNotThrow(() => { arsenal.stop(); arsenal.pause(); arsenal.update(1 / 60); });
  near(arsenal.glaive.sinceThrow, 1 / 60, '切枪 / 暂停不清环刃的计时');
  arsenal.clear();
  assert.equal(arsenal.glaive.sinceThrow, 99);
});

// ───────────── 接线：WeaponSystem / ProjectileSystem ─────────────

test('WeaponSystem 的钩子都在：分派链、三个出口、收尾、第一人称状态；逐日机铳的射速倍率 / HUD 计量钩子已删', () => {
  const ws = src('weapons/WeaponSystem.ts');
  assert.match(ws, /import \{ Arsenal \} from '\.\/arsenal\/Arsenal';/);
  // 分派链：火焰锥之后、齐射 / 投射物 / 命中扫描之前
  assert.match(ws, /this\.flame\.emit\([^)]*\);\s*\} else if \(this\.arsenal\.handles\(def\)\) \{[\s\S]{0,200}this\.arsenal\.emit\(\{ inst, R, element: el, spread: this\.spreadNow, mult, forceCrit, consumed \}\);\s*\} else if \(volley\) \{/);
  assert.equal([...ws.matchAll(/this\.arsenal\.update\(dt\);/g)].length, 3, 'update 的三个出口（常规 / 碎刃 / 空手）都要推进，漏一个特效就冻在半空');
  assert.match(ws, /private stopActions\(\): void \{[\s\S]*?this\.arsenal\.stop\(\);[\s\S]*?\n  \}/);
  assert.match(ws, /this\.rail\.clear\(\);\s*this\.arsenal\.clear\(\);/);
  assert.match(ws, /if \(to !== 'playing'\) \{\s*this\.resetCharge\(\);\s*this\.arsenal\.pause\(\);/);
  assert.match(ws, /this\.arsenal\.writeView\(s, getWeaponDef\(shown\.defId\), shown, this\.resolve\(shown\)\.magCap\);/);
  // 2026-12-01 随逐日机铳删掉的钩子：全自动间隔不再乘升温倍率、枪声不再乘热度音高、计量条只剩蓄力、弹道不再有曳光倍率
  assert.match(ws, /const gap = fireInterval\(rate\);/);
  assert.match(ws, /get chargeProgress\(\): number \{\s*return this\.charging \? this\.charge : 0;\s*\}/);
  assert.doesNotMatch(ws, /arsenal\.(rateMult|pitchMult|gauge|gaugeLabel)\b|gaugeLabel|tracerScale|ArsenalFrame/);
  assert.doesNotMatch(src('weapons/Firing.ts'), /tracerScale/);
  assert.doesNotMatch(src('core/types.ts'), /gaugeLabel|onStick|'cracker'/);
  // 不新增开火模式 / 武器种类
  const defs = src('weapons/WeaponDefs.ts');
  assert.match(defs, /export type FireMode = 'semi' \| 'auto' \| 'burst' \| 'beam' \| 'spinup' \| 'charge';/);
  assert.match(defs, /export type WeaponKind = 'pistol' \| 'smg' \| 'rifle' \| 'shotgun' \| 'sniper' \| 'launcher' \| 'crossbow' \| 'beam' \| 'heavy' \| 'blade';/);
  // 这几个文件被测试当成单个模块加载：不能有运行时 import（import type 可以）
  for (const f of ['weapons/WeaponDefs.ts', 'weapons/WeaponHandling.ts', 'weapons/FireControl.ts']) {
    assert.deepEqual([...src(f).matchAll(/^import (?!type )[^\n]*$/gm)].map(m => m[0]), [], `${f} 不能有运行时 import`);
  }
  assert.deepEqual([...src('combat/Projectiles.ts').matchAll(/^import (?!type )[^\n]*from '([^']+)'/gm)].map(m => m[1]),
    ['three', '../core/math', './ProjectileVisuals', './Blast'], 'Projectiles.ts 的运行时 import 不能多（m8-combat / frost-pack 按名字打桩）');
  assert.deepEqual([...src('combat/ProjectileVisuals.ts').matchAll(/^import (?!type )[^\n]*from '([^']+)'/gm)].map(m => m[1]), ['three', '../core/math']);
  // 机制模块：运行时只许引 three / core / fx/extras / 本目录（WeaponSystem 的图要能在 node 里无 DOM 加载）
  for (const f of ['Arsenal', 'ArcChain', 'GlaiveReturn', 'shared']) {
    const runtime = [...src(`weapons/arsenal/${f}.ts`).matchAll(/^import (?!type )[^\n]*from '([^']+)'/gm)].map(m => m[1]);
    for (const spec of runtime) assert.match(spec, /^(three|\.\.\/\.\.\/core\/(types|math)|\.\.\/\.\.\/fx\/extras|\.\/\w+)$/, `arsenal/${f}.ts 运行时 import '${spec}'`);
  }
});

test('拿在手上真的能开火：两把枪各打一轮，弹药 / 事件 / 枪声 / 弹道都对，不崩', async () => {
  // 连珠雷铳：半自动（按住只算一次），命中扫描、雷属性；主目标吃定义的伤害（31）
  {
    const h = await weaponRig();
    const foe = fakeEnemy(0, 0, -10);
    h.enemies.push(foe);
    const w = h.equip('arcchain');
    h.hold(1);
    assert.equal(h.fired(), 1, '半自动：按住只打一发');
    for (let i = 0; i < 5; i++) { h.tap(); h.idle(0.35); }
    assert.equal(h.fired(), 6);
    assert.equal(w.mag, def('arcchain').mag - 6);
    assert.equal(h.spawned.length, 0, '不发投射物');
    const main = foe.hits.filter(r => r.procDepth === 0);
    assert.equal(main.length, 6);
    assert.deepEqual([main[0].base, main[0].element, main[0].source, main[0].weaponUid], [31, 'shock', 'weapon', w.uid]);
    near(main[0].elementChance, 0.25);
    assert.ok(h.fxCalls.some(c => c[0] === 'tracer' && c[1][2] === T.ELEMENT_COLORS.shock), '青白电光曳光（雷元素色）');
    assert.ok(h.audio.some(([id, o]) => id === def('arcchain').sfx && o.pitch > 1.1), '枪声用定义的音高倍率');
    assert.equal(h.ws.chargeProgress, 0);
    assert.equal(h.ws.gaugeLabel, undefined, 'HUD 计量的名字（原来给逐日机铳的热度条）已删');
    // 第一人称状态里没有热度 / 过载这两项了
    assert.deepEqual(['heat' in h.vm.state, 'overdrive' in h.vm.state, h.vm.state.ammoFrac], [false, false, 0.5]);
  }
  // 回雪环刃：一发一枚穿透全部、会折返的环刃；接住返还 1 发
  {
    const h = await weaponRig();
    const w = h.equip('glaive');
    h.tap();
    assert.equal(h.fired(), 1);
    assert.equal(h.spawned.length, 1);
    const p = h.spawned[0];
    assert.deepEqual([p.owner, p.visual, p.pierceAll, p.returnAfter, p.returnSpeedMult, p.explosionRadius, p.pierce], ['player', 'glaive', true, 24, 1.25, undefined, undefined]);
    assert.deepEqual([p.damage.base, p.damage.source, p.damage.weaponUid, p.damage.procDepth], [def('glaive').damage, 'weapon', w.uid, 0]);
    near(p.velocity.length(), 38);
    assert.equal(typeof p.onTurn, 'function');
    assert.equal(w.mag, 3);
    assert.equal(h.vm.state.bladeOut, true, '刚掷出：架上空着');
    h.idle(0.4);
    assert.equal(h.vm.state.bladeOut, false);
    p.onCatch(new THREE.Vector3(0, 1.4, -1));
    assert.equal(w.mag, 4, '接住返还 1 发');
    assert.equal(h.vm.kicks.length, 1, '接刃的枪模轻震');
    // 弹匣满着时接住：进备弹，不超过上限
    w.reserve = def('glaive').reserve - 1;
    p.onCatch(new THREE.Vector3());
    assert.deepEqual([w.mag, w.reserve], [4, def('glaive').reserve]);
    p.onCatch(new THREE.Vector3());
    assert.deepEqual([w.mag, w.reserve], [4, def('glaive').reserve], '都满了就不再加');
    // 射速 1.5 / 秒：一秒内连点也只出得去两枚
    for (let i = 0; i < 6; i++) { h.tap(); h.idle(0.13); }
    assert.equal(h.spawned.length, 3);
  }
  // 全自动的枪（冲锋枪）：射击间隔只按射速走（原来这里还乘逐日机铳的升温倍率，随那把枪删了），枪声音高只乘定义的倍率
  {
    const h = await weaponRig();
    h.equip('smg');
    h.hold(1);
    const n = h.fired();
    assert.ok(n >= 13 && n <= 14, `一秒 13 发（定义的射速），实际 ${n}`);
    const shots = h.audio.filter(([id]) => id === def('smg').sfx);
    assert.ok(shots.length === n && shots.every(([, o]) => o.pitch >= 0.94 && o.pitch <= 1.06), '枪声音高 0.94–1.06（sfxPitch 1，没有别的倍率）');
    assert.equal(h.ws.chargeProgress, 0);
  }
});

test('调试开局武器：?debug&weapon=<id>[:品质][,<id2>[:品质]] 的解析与装填', async () => {
  const { parseDebugWeapons } = await load('weapons/arsenal/DebugLoadout.ts');
  assert.deepEqual(parseDebugWeapons(null), []);
  assert.deepEqual(parseDebugWeapons(''), []);
  assert.deepEqual(parseDebugWeapons('arcchain'), [{ defId: 'arcchain', rarity: 0 }]);
  assert.deepEqual(parseDebugWeapons('glaive:4,flamer:2'), [{ defId: 'glaive', rarity: 4 }, { defId: 'flamer', rarity: 2 }]);
  assert.deepEqual(parseDebugWeapons(' trinity : 3 '.replace(/ : /, ':')), [{ defId: 'trinity', rarity: 3 }]);
  assert.deepEqual(parseDebugWeapons('arcchain:9,glaive:x,flamer:-1'), [{ defId: 'arcchain', rarity: 0 }, { defId: 'glaive', rarity: 0 }], '品质不合法按 0；最多两把');
  const unknown = [];
  assert.deepEqual(parseDebugWeapons('nope,,smg:1,also_nope', unknown), [{ defId: 'smg', rarity: 1 }]);
  assert.deepEqual(unknown, ['nope', 'also_nope']);
  // 2026-12-01 删掉的两把已经认不得了
  const gone = [];
  assert.deepEqual(parseDebugWeapons('firecracker:3,sunchaser', gone), []);
  assert.deepEqual(gone, ['firecracker', 'sunchaser']);
  // 只在 ?debug 下读这个参数
  const game = src('core/Game.ts');
  const debug = game.slice(game.indexOf('private installDebug('));
  assert.match(debug, /parseDebugWeapons\(new URLSearchParams\(location\.search\)\.get\('weapon'\)/);
  assert.equal([...game.matchAll(/parseDebugWeapons\(/g)].length, 1, '只有 installDebug 里读（?debug 才装）');
  assert.match(game, /if \(this\.debug\) this\.installDebug\(\);/);
  // 装进武器槽
  const h = await weaponRig();
  h.equip('smg');
  h.ws.debugLoadout([{ defId: 'flamer', rarity: 3 }, { defId: 'glaive', rarity: 0 }]);
  assert.deepEqual(h.ws.slots.map(w => [w.defId, w.rarity]), [['flamer', 3], ['glaive', 0]]);
  assert.equal(h.ws.active.defId, 'flamer');
  assert.equal(h.ws.slots[0].mag, h.ws.magCapacity(h.ws.slots[0]), '弹匣装满');
  assert.ok(h.events.some(([k, p]) => k === 'weapon:switched' && p.weapon === h.ws.slots[0] && p.slot === 0));
  h.ws.debugLoadout([{ defId: 'arcchain', rarity: 2 }]);
  assert.deepEqual(h.ws.slots.map(w => w?.defId ?? null), ['arcchain', null]);
  const before = h.ws.slots[0];
  h.ws.debugLoadout([{ defId: 'no_such_gun', rarity: 1 }]);
  assert.equal(h.ws.slots[0], before, '一把都认不得：不动');
});

test('ProjectileSystem 的新接口：穿透全部、回旋字段进弹体；黏附回调（原来给爆竹钉铳的 onStick）已删', async () => {
  // 穿透全部：一排三个都中，各一次，不消耗 pierce，弹体接着飞
  {
    const r = await projectileRig();
    r.enemies.push(fakeEnemy(0, 0, -5), fakeEnemy(0, 0, -9), fakeEnemy(0, 0, -13));
    r.fire({ pierceAll: true });
    r.step(0.5);
    assert.deepEqual(r.hits.map(h => h.enemy), r.enemies, '三个各中一次');
    assert.equal(r.proj.count, 1, '穿过去接着飞');
    // 不带 pierceAll：打到第一个就没了
    const one = await projectileRig();
    one.enemies.push(fakeEnemy(0, 0, -5), fakeEnemy(0, 0, -9));
    one.fire();
    one.step(0.5);
    assert.equal(one.hits.length, 1);
    assert.equal(one.proj.count, 0);
  }
  // 黏附回调已删：带着 onStick 的弹体就是一发普通直击弹——打中第一个敌人结算一次就没了，回调不会被调
  {
    const r = await projectileRig();
    const a = fakeEnemy(0, 0, -5), b = fakeEnemy(0, 0, -9);
    r.enemies.push(a, b);
    const stuck = [];
    r.fire({ onStick: () => stuck.push(1) });
    r.step(0.5);
    assert.deepEqual([stuck.length, r.hits.map(h => h.enemy), r.proj.count], [0, [a], 0]);
  }
  // 敌方弹体不认这些
  {
    const r = await projectileRig();
    const called = [];
    r.proj.spawn({ owner: 'enemy', position: new THREE.Vector3(0, 1.4, -20), velocity: new THREE.Vector3(0, 0, 30), radius: 0.1, lifetime: 2, enemyDamage: 5, color: 0xff0000,
      pierceAll: true, returnAfter: 5, onCatch: () => called.push(2), onTurn: () => called.push(3) });
    r.ctx.combat.damagePlayer = () => 5;
    r.step(1.5);
    assert.equal(called.length, 0);
  }
  // 回旋的字段和回调已经进了弹体（折返 / 飞回 / 接住的飞行逻辑在 Projectiles.step 里，用例在文件末尾回雪环刃那一节）
  const p = src('combat/Projectiles.ts');
  for (const k of ['pierceAll', 'returnAfter', 'returnSpeedMult', 'catchRadius', 'returning', 'travelled', 'onTurn', 'onCatch']) {
    assert.match(p, new RegExp(`\\n  ${k}: `), `Projectile.${k}`);
    assert.match(p, new RegExp(`p\\.${k} = `), `spawn 里重置 p.${k}（对象池复用，漏了会带着上一发的状态）`);
  }
  for (const k of ['onTurn', 'onCatch']) assert.match(p, new RegExp(`p\\.${k} = null;`), `kill 里清掉 ${k}`);
  assert.doesNotMatch(p, /onStick|stickCallback/);
  // Firing 把定义里的参数透传给弹体，机制模块的回调经 extra 并进去
  const firing = src('weapons/Firing.ts');
  assert.match(firing, /pierceAll: p\.pierceAll \? true : undefined,\s*returnAfter: p\.returnAfter > 0 \? p\.returnAfter : undefined,/);
  assert.match(firing, /if \(extra\) Object\.assign\(spec, extra\);\s*ctx\.projectiles\.spawn\(spec\);/);
  assert.match(firing, /const res = ctx\.combat\.damageEnemy\(enemy, req\);\s*this\.onEnemyHit\?\.\(enemy, req, res\);/);
});

test('特效入口：IFxExtras 的两组可选方法都由 FxSystem 转发到 src/fx/guns/，fxLab 各留一个动作', () => {
  const extras = src('fx/extras.ts');
  const fx = src('fx/Fx.ts');
  const lab = src('dev/fxLab.ts');
  const groups = {
    ArcChainFx: ['arcFx', ['chainMuzzle', 'chainHop', 'chainEnd'], 'arcchain', 'arcChainLab'],
    GlaiveFx: ['glaiveFx', ['glaiveWake', 'glaiveHit', 'glaiveTurn', 'glaiveCatch'], 'glaive', 'glaiveLab'],
  };
  for (const [file, [field, methods, play, demo]] of Object.entries(groups)) {
    const impl = src(`fx/guns/${file}.ts`);
    assert.match(impl, new RegExp(`export class ${file} implements GunFx \\{`));
    assert.match(impl, new RegExp(`export function ${demo}\\(lab: GunFxLab\\): void \\{`));
    assert.match(fx, new RegExp(`this\\.${field} = new ${file}\\(kit\\);`));
    for (const m of methods) {
      assert.match(extras, new RegExp(`\\n  ${m}\\?\\(`), `IFxExtras.${m} 是可选方法`);
      assert.match(fx, new RegExp(`\\n  ${m}\\([^)]*\\): void \\{\\s*if \\(finite3\\(\\w+\\)\\) this\\.${field}\\.${m}\\(`), `FxSystem.${m} 只转发`);
      assert.match(impl, new RegExp(`\\n  ${m}\\(`), `${file}.${m}`);
    }
    assert.match(lab, new RegExp(`\\n  ${play}: \\(\\) => `), `fxLab 动作 ${play}`);
    // 玩法中不许新建灯 / 材质 / 几何体（池化网格在构造函数里建，要建就写明白）
    assert.doesNotMatch(impl, /new THREE\.(PointLight|ShaderMaterial)/, `${file} 不新建点光源 / 着色器材质`);
  }
  assert.match(fx, /for \(const g of this\.gunFx\) g\.update\(d\);/);
  assert.match(fx, /for \(const g of this\.gunFx\) g\.clear\(\);/);
  // 删掉的两把枪的特效入口（cracker* / sun*）一个都不留；fxLab 的 0 / − 两个键也收了
  for (const text of [extras, fx]) assert.doesNotMatch(text, /\b(cracker[A-Z]\w*|sun(Heat|Overdrive|Hit|Vent|Fx))\b/);
  assert.doesNotMatch(lab, /Digit0|Minus|firecracker|sunchaser/);
  // 池化的弧光 / 电环是加法 + 不写深度的双面材质：一遍画完（three 默认背面、正面各画一遍）
  for (const file of ['fx/guns/GlaiveFx.ts', 'fx/guns/ArcChainFx.ts']) assert.match(src(file), /side: THREE\.DoubleSide, forceSinglePass: true/, `${file} 的池化弧光 / 电环一遍画完`);
  // 特效的换关预编译每关都做（藏着等用的池化网格——连珠雷铳的收尾电环等——靠它；只按雾类型判断会漏掉灯数变了的关）
  assert.doesNotMatch(fx, /compiledFog/);
  // IFx（全游戏契约，几十个测试手写桩）没有加新的必选方法
  const ifx = src('core/types.ts').match(/export interface IFx extends System \{([\s\S]*?)\n\}/)[1];
  assert.deepEqual([...ifx.matchAll(/^  (\w+)\(/gm)].map(m => m[1]),
    ['impact', 'enemyHit', 'tracer', 'explosion', 'damageNumber', 'burst', 'ring', 'groundWarning', 'beam', 'lightning', 'shake', 'spawnEffect', 'deathEffect']);
  // 没有新增 SfxId 之外的事：这两把枪不许引用提取资产
  for (const f of ['weapons/arsenal/Arsenal.ts', 'weapons/arsenal/ArcChain.ts', 'weapons/arsenal/GlaiveReturn.ts',
    'fx/guns/ArcChainFx.ts', 'fx/guns/GlaiveFx.ts']) {
    assert.doesNotMatch(src(f), /gunfire-original|OriginalWeaponLibrary|SK_Weapon_Gunfire/, f);
  }
});

// ───────────── 各把枪的机制用例 ─────────────
// 做完自己那把枪后，把用例加在自己那一节的「起」「止」两行之间；别动别的小节和这些标记行（几路并行改这个文件时靠它们分开）。

// ══ 连珠雷铳（arcchain）· 起 ══

/**
 * 连珠雷铳用的最小 ctx：敌人表（nearest 同 EnemyManager：身体中心到 pos 的距离减半径，不超过 maxDist 的里面最近的）、
 * 可选的墙（o.blocked(from, to)）、记账的 combat / audio / fx（fx 的向量参数存副本：玩法侧传的是复用的临时量）
 */
function arcCtx(o = {}) {
  const enemies = [], hits = [], audio = [], fxCalls = [];
  const state = { t: 0, onDamage: null };
  const c = new THREE.Vector3();
  const fx = new Proxy({}, { get: (_, name) => (...args) => { fxCalls.push([name, args.map(a => (a?.isVector3 ? a.clone() : a))]); return () => {}; } });
  const ctx = {
    fx, audio: { play: (id, opts) => audio.push([id, opts ?? {}]) },
    player: { getAimDirection: out => out.set(0, 0, -1) },
    world: { segmentBlocked: (a, b) => !!o.blocked?.(a, b) },
    enemies: {
      list: enemies,
      nearest(pos, maxDist, exclude) {
        let best = null, bestD = maxDist;
        for (const e of enemies) {
          if (!e.alive || e.untargetable || exclude?.has(e)) continue;
          const d = Math.max(0, e.getBodyCenter(c).distanceTo(pos) - e.radius);
          if (d <= bestD) { best = e; bestD = d; }
        }
        return best;
      },
    },
    combat: {
      damageEnemy(e, req) {
        hits.push({ enemy: e, req, t: state.t });
        state.onDamage?.(e, req);
        return { request: req, dealt: req.base, killed: !e.alive, immune: false, isCrit: false };
      },
    },
  };
  return { ctx, enemies, hits, audio, fxCalls, state };
}

/**
 * 连珠雷铳的小台子：真的 ArcChain + arcCtx + 假宿主。fire([主弹依次打中的敌人…]) 走一遍 emit——宿主的 hitscan 当场对每个目标回调命中
 * （伤害按穿透逐个 ×0.85，也可以写成 [敌人, 伤害]）；step(秒) 按 1/240 秒一帧推进。敌人都站在 y = 0，身体中心 y = 0.9
 */
async function arcRig(o = {}) {
  const { ArcChain } = await load('weapons/arsenal/ArcChain.ts');
  const stub = arcCtx(o);
  let mainHits = [];
  const host = {
    ...fakeHost(),
    rand: () => o.rand ?? 0.5,
    hitscan(shot, _mods, onHit) {
      for (const [e, base] of mainHits) {
        const req = { base, element: shot.element, source: 'weapon', point: e.getBodyCenter(new THREE.Vector3()), direction: new THREE.Vector3(0, 0, -1), procDepth: 0 };
        onHit(e, req, e.alive ? { dealt: base, killed: false } : null);
      }
    },
  };
  const arc = new ArcChain(stub.ctx, host);
  const inst = gun('arcchain');
  return {
    ...stub, arc, inst,
    add: (x, z, opts) => { const e = fakeEnemy(x, 0, z, opts); stub.enemies.push(e); return e; },
    fire(targets, shotOpts) {
      mainHits = targets.map((t, i) => (Array.isArray(t) ? t : [t, 20 * 0.85 ** i]));
      arc.emit(shotOf(inst, shotOpts));
    },
    step(seconds, dt = 1 / 240) {
      for (let i = 0, n = Math.round(seconds / dt); i < n; i++) { stub.state.t += dt; arc.update(dt); }
    },
    /** 挨了连跳的敌人，按先后 */
    who: () => stub.hits.map(h => h.enemy),
    fxOf: name => stub.fxCalls.filter(call => call[0] === name).map(call => call[1]),
  };
}

test('连珠雷铳·纯函数：到点该亮几跳（含边界）、电响逐跳升调、电弧颜色', async () => {
  const A = await load('weapons/arsenal/ArcChain.ts');
  const chain = def('arcchain').chain;
  assert.deepEqual([-1, 0, 0.044, 0.045, 0.0899, 0.09, 0.135, 0.18, 99].map(t => A.chainHopsDue(chain, t)), [0, 0, 0, 1, 1, 2, 3, 4, 4]);
  assert.equal(A.chainHopsDue(chain, NaN), 0);
  assert.equal(A.chainHopsDue({ ...chain, delay: 0 }, 0), 4, 'delay 0：一次全亮');
  assert.equal(A.chainHopsDue({ ...chain, hops: 0 }, 9), 0);
  // chainHopDelay 是它的反函数；帧时间一点点累加出来的 0.045 也算到点（不因为浮点误差晚一帧）
  for (let n = 1; n <= chain.hops; n++) assert.equal(A.chainHopsDue(chain, A.chainHopDelay(chain, n)), n);
  let t = 0;
  for (let i = 0; i < 27; i++) t += 1 / 600;
  assert.equal(A.chainHopsDue(chain, t), 1);
  // 电响：一跳比一跳高，收尾再高一级，都在 AudioRules.voicePitch 的上限 3 以内
  const pitches = [1, 2, 3, 4].map(n => A.chainZapPitch(n));
  near(pitches[0], A.ARC_CHAIN.HopZapPitch);
  for (let i = 1; i < 4; i++) assert.ok(pitches[i] > pitches[i - 1] * 1.05, `第 ${i + 1} 跳比上一跳高`);
  assert.ok(pitches[3] * A.ARC_CHAIN.EndZapStep < 3);
  assert.equal(A.chainZapPitch(0), A.chainZapPitch(1));
  assert.deepEqual(['shock', 'none', 'fire'].map(e => A.chainColor(e)), [T.ELEMENT_COLORS.shock, T.ELEMENT_COLORS.shock, T.ELEMENT_COLORS.fire]);
});

test('连珠雷铳：命中后每 45 ms 跳一下，依次跳向最近的没打过的敌人，最多 4 跳、每跳 ×0.7，最后一跳收尾', async () => {
  const A = await load('weapons/arsenal/ArcChain.ts');
  const chain = def('arcchain').chain;
  const r = await arcRig();
  const main = r.add(0, -10);
  const row = [3, 6, 9, 12, 15].map(x => r.add(x, -10)); // 往右一排、间隔 3 米；第 5 个轮不到
  r.fire([main]);
  assert.deepEqual([r.arc.active, r.arc.pending, r.hits.length], [1, 4, 0], '命中回调只排队、不结算');
  assert.deepEqual(r.audio.map(a => a[0]), ['shock_zap'], '开火叠一声电响（枪声本体由 WeaponSystem 播）');
  assert.deepEqual(r.fxOf('chainMuzzle').map(a => [a[1].toArray(), a[2]]), [[[0, 0, -1], T.ELEMENT_COLORS.shock]], '枪口电火沿准星方向');
  r.step(0.04);
  assert.equal(r.hits.length, 0, '不到 45 ms：还没跳');
  r.step(0.01);
  assert.deepEqual(r.who(), [row[0]], '45 ms：第一跳');
  r.step(0.3);
  assert.deepEqual(r.who(), row.slice(0, 4), '依次跳向最近的；主目标不回头打，第 5 个轮不到');
  r.hits.forEach((h, i) => {
    near(h.req.base, 20 * 0.7 ** (i + 1), `第 ${i + 1} 跳的伤害`);
    assert.deepEqual([h.req.source, h.req.weaponUid, h.req.procDepth, h.req.tags, h.req.element, h.req.headshot],
      ['weapon', r.inst.uid, 1, ['chain'], 'shock', undefined], '衍生伤害：深度 1 + chain 标签，不算爆头');
    near(h.req.elementChance, 0.25);
    near(h.t, (i + 1) * chain.delay, `第 ${i + 1} 跳的时刻`, 1 / 240 + 1e-9);
    assert.deepEqual(h.req.point.toArray(), [row[i].position.x, 0.9, -10], '落点 = 目标身体中心');
    near(h.req.direction.x, 1, '方向 = 上一个节点 → 目标');
  });
  assert.notEqual(r.hits[0].req.point, r.hits[1].req.point, '每跳各自的向量（Combat 会存）');
  near(r.hits.reduce((s, h) => s + h.req.base, 20), 20 * A.chainTotalMult(chain, 5), '主弹 + 四跳合计');
  // 特效：四道电弧依次从上一个节点连到下一个，最后一跳上收尾
  const arcs = r.fxOf('chainHop');
  assert.deepEqual(arcs.map(a => [a[0].x, a[1].x, a[2], a[3]]), [0, 1, 2, 3].map(i => [i * 3, i * 3 + 3, T.ELEMENT_COLORS.shock, i + 1]));
  assert.deepEqual(r.fxCalls.map(call => call[0]), ['chainMuzzle', 'chainHop', 'chainHop', 'chainHop', 'chainHop', 'chainEnd']);
  assert.deepEqual(r.fxOf('chainEnd')[0][0].toArray(), [12, 0.9, -10]);
  // 音效：每跳一声、一声比一声高，收尾再高
  const zaps = r.audio.map(a => a[1].pitch);
  assert.equal(zaps.length, 1 + 4 + 1);
  for (let i = 2; i < zaps.length; i++) assert.ok(zaps[i] > zaps[i - 1], '音高一路往上');
  assert.ok(zaps[0] < zaps[1], '开火那一声最低');
  assert.deepEqual([r.arc.active, r.arc.pending, r.arc.hopsFired, r.arc.endsFired], [0, 0, 4, 1]);
});

test('连珠雷铳：找不到下一个就断——孤身目标不跳也不收尾，12 米外的够不着，跳到没得跳当场收尾', async () => {
  {
    const r = await arcRig();
    r.fire([r.add(0, -10)]);
    assert.equal(r.arc.pending, 4);
    r.step(0.3);
    assert.deepEqual([r.hits.length, r.fxOf('chainHop').length, r.fxOf('chainEnd').length, r.arc.active, r.arc.pending], [0, 0, 0, 0, 0], '孤身：只有主弹');
  }
  {
    // 射程从上一个目标的身体中心量到下一个的身体表面：中心距 12.6 − 半径 0.5 = 12.1 够不着，12.4 − 0.5 = 11.9 够得着
    const r = await arcRig();
    const a = r.add(0, -10), far = r.add(12.6, -10);
    r.fire([a]);
    r.step(0.3);
    assert.equal(r.hits.length, 0);
    far.position.x = 12.4;
    r.fire([a]);
    r.step(0.3);
    assert.deepEqual(r.who(), [far]);
    assert.deepEqual([r.fxOf('chainHop').length, r.fxOf('chainEnd').length], [1, 1], '只跳成一下也收尾');
  }
  {
    // 最近优先、不回头：左边 3 米的先跳，再从它那儿跳到右边那个（隔着主目标 7 米）；之后没得跳，第二跳上当场收尾（不干等到第三跳的点）
    const r = await arcRig();
    const a = r.add(0, -10), b = r.add(4, -10), c = r.add(-3, -10);
    r.fire([a]);
    r.step(0.095);
    assert.deepEqual(r.who(), [c, b]);
    assert.deepEqual([r.arc.active, r.fxOf('chainEnd').length], [0, 1]);
    assert.deepEqual(r.fxOf('chainEnd')[0][0].toArray(), [4, 0.9, -10]);
    // 不可选中的（出生中 / 遁地）不跳
    const r2 = await arcRig();
    const m = r2.add(0, -10);
    r2.add(2, -10, { untargetable: true });
    const ok = r2.add(5, -10);
    r2.fire([m]);
    r2.step(0.3);
    assert.deepEqual(r2.who(), [ok]);
  }
});

test('连珠雷铳：排队期间目标死了 / 主目标被打死 / 跳到的被打死 / 被墙挡住，电弧都从该起跳的地方接着找', async () => {
  {
    // 排队的 45 ms 里最近的那个死了：跳给下一个近的
    const r = await arcRig();
    const a = r.add(0, -10), b = r.add(3, -10), c = r.add(6, -10);
    r.fire([a]);
    b.alive = false;
    r.step(0.3);
    assert.deepEqual(r.who(), [c]);
  }
  {
    // 主目标被这一发打死（结算返回 null / killed）：照样从它倒下的位置起跳
    const r = await arcRig();
    const a = r.add(0, -10), b = r.add(3, -10);
    a.alive = false;
    r.fire([a]);
    r.step(0.3);
    assert.deepEqual(r.who(), [b]);
    assert.deepEqual(r.fxOf('chainHop')[0][0].toArray(), [0, 0.9, -10]);
  }
  {
    // 每一跳都把目标打死：下一跳从它倒下的位置接着找，一路跳满
    const r = await arcRig();
    const a = r.add(0, -10);
    const row = [3, 6, 9, 12, 15].map(x => r.add(x, -10));
    r.state.onDamage = e => { e.alive = false; };
    r.fire([a]);
    r.step(0.3);
    assert.deepEqual(r.who(), row.slice(0, 4));
    assert.equal(r.fxOf('chainEnd').length, 1);
  }
  {
    // 上一个目标活着且在动：下一跳从它此刻的位置起（不是挨打那一刻的位置）
    const r = await arcRig();
    const a = r.add(0, -10), b = r.add(3, -10), c = r.add(20, -10);
    r.fire([a]);
    r.step(0.06);
    assert.deepEqual(r.who(), [b]);
    b.position.x = 10; // 被击退 / 自己跑过去了：这下离 c 只有 10 米
    r.step(0.06);
    assert.deepEqual(r.who(), [b]);
    assert.equal(r.arc.active, 0, '第一跳那一刻 c 还够不着，当场就收尾了——不会因为后来走近了又接上');
  }
  {
    // 墙：从主目标看最近的 b 被挡住 → 跳给看得见的 c；从 c 那儿看得见 b → 第二跳回到 b（挡住只是这一跳不选它，不算打过）
    const r = await arcRig({ blocked: (from, to) => Math.abs(from.x) < 0.01 && Math.abs(to.x - 3) < 0.01 });
    const a = r.add(0, -10), b = r.add(3, -10), c = r.add(-5, -10);
    r.fire([a]);
    r.step(0.3);
    assert.deepEqual(r.who(), [c, b]);
  }
  {
    // 最近的被挡住时再往后试 LineTries 个：前 3 个挡住、第 4 个看得见 → 跳第 4 个；前 4 个都挡住 → 不跳
    const { ARC_CHAIN } = await load('weapons/arsenal/ArcChain.ts');
    assert.equal(ARC_CHAIN.LineTries, 3);
    const run = async walled => {
      const r = await arcRig({ blocked: (_from, to) => to.x <= walled });
      const a = r.add(0, -10, { radius: 0.01 });
      a.position.x = -1;
      for (let x = 1; x <= 5; x++) r.add(x, -10);
      r.fire([a]);
      r.step(0.05);
      return r.who().map(e => e.position.x);
    };
    assert.deepEqual(await run(3), [4]);
    assert.deepEqual(await run(4), []);
    // 全被挡住：一跳也没有，也不收尾
    const r = await arcRig({ blocked: () => true });
    const a = r.add(0, -10);
    r.add(3, -10);
    r.fire([a]);
    r.step(0.3);
    assert.deepEqual([r.hits.length, r.fxOf('chainEnd').length, r.arc.active], [0, 0, 0]);
  }
});

test('连珠雷铳：一发一串——主弹穿透打中几个也只起一串、从最后一个命中的身上起跳；暴击与倍率照主弹的模板', async () => {
  {
    const r = await arcRig();
    const a = r.add(0, -10), a2 = r.add(0, -14), b = r.add(3, -14), c = r.add(-2, -10);
    r.fire([a, a2]); // 主弹穿过 a 打到 a2：20、17
    assert.deepEqual([r.arc.active, r.arc.pending], [1, 4]);
    r.step(0.3);
    // 从 a2 起跳：b（离 a2 3 米）先于 c（离 a2 4.5 米，虽然离 a 只有 2 米）；a、a2 是主弹打过的，不再挨跳
    assert.deepEqual(r.who(), [b, c]);
    assert.deepEqual(r.fxOf('chainHop')[0][0].toArray(), [0, 0.9, -14]);
    near(r.hits[0].req.base, 20 * 0.7, '伤害模板取第一个命中的那一击');
    near(r.hits[1].req.base, 20 * 0.49);
  }
  {
    // 两发（两次 emit）各起一串，互不排斥：第二发照样能跳到第一发跳过的敌人
    const r = await arcRig();
    const a = r.add(0, -10), b = r.add(3, -10);
    r.fire([a]);
    r.fire([[a, 50]]);
    assert.equal(r.arc.active, 2);
    r.step(0.3);
    assert.deepEqual(r.who(), [b, b]);
    assert.deepEqual(r.hits.map(h => h.req.base), [20 * 0.7, 50 * 0.7], '主弹这一击是多少（衰减 / 终焉 / 蓄力倍率都已乘进去）就按多少往下跳');
    assert.equal(r.hits[0].req.forceCrit, undefined);
  }
  {
    // 强制暴击（传说「第 N 发必暴」）的一发：跳弹也暴；平时每跳各掷一次暴击
    const r = await arcRig();
    const a = r.add(0, -10);
    r.add(3, -10);
    r.fire([a], { forceCrit: true });
    r.step(0.3);
    assert.equal(r.hits[0].req.forceCrit, true);
    const lucky = await arcRig({ rand: 0 });
    const R = resolve(lucky.inst);
    const m = lucky.add(0, -10);
    lucky.add(3, -10);
    lucky.fire([m], { R: { ...R, critChance: 0.3 } });
    lucky.step(0.3);
    assert.equal(lucky.hits[0].req.forceCrit, true, '掷中暴击');
    const unlucky = await arcRig({ rand: 0.9 });
    const m2 = unlucky.add(0, -10);
    unlucky.add(3, -10);
    unlucky.fire([m2], { R: { ...R, critChance: 0.3 } });
    unlucky.step(0.3);
    assert.equal(unlucky.hits[0].req.forceCrit, undefined);
  }
});

test('连珠雷铳：暂停不走、换关全丢、对象池有上限且复用时字段重置、结算里重入不乱', async () => {
  const { ARC_CHAIN } = await load('weapons/arsenal/ArcChain.ts');
  {
    // dt = 0（暂停 / 弹窗）或非法：不推进；恢复后接着走
    const r = await arcRig();
    const a = r.add(0, -10);
    r.add(3, -10);
    r.fire([a]);
    for (let i = 0; i < 200; i++) r.arc.update(0);
    r.arc.update(NaN);
    r.arc.update(-1);
    assert.equal(r.hits.length, 0);
    r.step(0.05);
    assert.equal(r.hits.length, 1);
  }
  {
    // 换关：排队的全丢，之后再推进也不结算
    const r = await arcRig();
    const a = r.add(0, -10);
    r.add(3, -10);
    r.fire([a]);
    r.arc.clear();
    assert.deepEqual([r.arc.active, r.arc.pending], [0, 0]);
    r.step(0.3);
    assert.deepEqual([r.hits.length, r.fxOf('chainHop').length], [0, 0]);
  }
  {
    // 池上限：一口气 20 发都不推进，最多留 MaxChains 串（丢最旧的），不会越积越多
    const r = await arcRig();
    const a = r.add(0, -10);
    r.add(3, -10);
    for (let i = 0; i < 20; i++) r.fire([a]);
    assert.deepEqual([r.arc.active, r.arc.pending], [ARC_CHAIN.MaxChains, ARC_CHAIN.MaxChains * 4]);
    r.step(0.3);
    assert.equal(r.hits.length, ARC_CHAIN.MaxChains);
    assert.equal(r.arc.active, 0);
  }
  {
    // 复用：上一串跳过的敌人、上一串的伤害都不带到下一串
    const r = await arcRig();
    const a = r.add(0, -10), b = r.add(3, -10);
    r.fire([[a, 20]]);
    r.step(0.3);
    r.fire([[a, 50]], { element: 'fire' });
    r.step(0.3);
    assert.deepEqual(r.who(), [b, b]);
    assert.deepEqual(r.hits.map(h => [h.req.base, h.req.element]), [[14, 'shock'], [35, 'fire']]);
    assert.deepEqual(r.fxOf('chainHop').map(x => x[3]), [1, 1], '跳数从 1 重新数');
  }
  {
    // 重入：伤害事件里同步换关（最后一个敌人倒下 → 清场）——这一跳结算完就停，不抛错、不接着跳
    const r = await arcRig();
    const a = r.add(0, -10);
    r.add(3, -10);
    r.add(6, -10);
    r.state.onDamage = () => r.arc.clear();
    r.fire([a]);
    assert.doesNotThrow(() => r.step(0.3));
    assert.deepEqual([r.hits.length, r.arc.active], [1, 0]);
  }
  {
    // 重入：伤害事件里同步又开了一枪——新的一串当帧不推进，45 ms 后才跳第一下；两串各跳各的
    const r = await arcRig();
    const a = r.add(0, -10), b = r.add(3, -10), c = r.add(6, -10), d = r.add(9, -10);
    let again = true;
    r.state.onDamage = () => {
      if (!again) return;
      again = false;
      r.fire([a]);
    };
    r.fire([a]);
    assert.doesNotThrow(() => r.step(0.4));
    const count = e => r.who().filter(x => x === e).length;
    assert.deepEqual([count(a), count(b), count(c), count(d)], [0, 2, 2, 2]);
    const onB = r.hits.filter(h => h.enemy === b).map(h => h.t);
    near(onB[1] - onB[0], 0.045, '重入那一串的第一跳也等满 45 ms', 1 / 240 + 1e-9);
    assert.equal(r.arc.active, 0);
  }
});

test('连珠雷铳·实装：真的 WeaponSystem 里开一枪，主弹 + 连跳都结算；切枪 / 空手 / 无限弹药 / 换关各有各的对法', async () => {
  const d = def('arcchain');
  const rig = async () => {
    const h = await weaponRig();
    const main = fakeEnemy(0, 0, -10), b = fakeEnemy(3, 0, -10), c = fakeEnemy(6, 0, -10);
    h.enemies.push(main, b, c); // 只有 main 贴着准星轴线，主弹打它；b、c 在旁边，只有电弧够得着
    return { h, main, b, c };
  };
  {
    const { h, main, b, c } = await rig();
    const w = h.equip('arcchain');
    h.tap();
    assert.deepEqual([main.hits.length, b.hits.length], [1, 0], '开火那两帧只有主弹');
    h.idle(0.3);
    assert.deepEqual([main.hits.length, b.hits.length, c.hits.length, w.mag], [1, 1, 1, d.mag - 1], '一发只耗一发弹');
    assert.deepEqual([main.hits[0].base, main.hits[0].procDepth, main.hits[0].tags], [d.damage, 0, undefined]);
    for (const [e, n] of [[b, 1], [c, 2]]) {
      near(e.hits[0].base, d.damage * 0.7 ** n);
      assert.deepEqual([e.hits[0].procDepth, e.hits[0].tags, e.hits[0].source, e.hits[0].weaponUid, e.hits[0].element], [1, ['chain'], 'weapon', w.uid, 'shock']);
    }
    const names = h.fxCalls.map(call => call[0]).filter(n => String(n).startsWith('chain'));
    assert.deepEqual(names, ['chainMuzzle', 'chainHop', 'chainHop', 'chainEnd']);
    // 枪声：定义的 SfxId（不走 shot_beam 的持续嗡鸣）× 音高倍率，外加电响：开火 1 + 每跳 1 + 收尾 1
    assert.notEqual(d.sfx, 'shot_beam', '玩家的 shot_beam 是持续音，半自动枪没有出膛的那一下');
    const shots = h.audio.filter(([id]) => id === d.sfx);
    assert.equal(shots.length, 1);
    assert.ok(shots[0][1].pitch >= d.sfxPitch * 0.94 && shots[0][1].pitch <= d.sfxPitch * 1.06);
    assert.equal(h.audio.filter(([id]) => id === 'shock_zap').length, 4);
    assert.equal(h.fired(), 1, '连跳不算开火（不另发 weapon:fired）');
    // 再点一发：又是一整串
    h.tap();
    h.idle(0.3);
    assert.deepEqual([main.hits.length, b.hits.length, c.hits.length], [2, 2, 2]);
  }
  {
    // 打出去之后马上换成别的枪 / 丢成空手：已经在跳的电弧照常跳完（update 的三个出口都推进）
    const { h, b, c } = await rig();
    const w = h.equip('arcchain');
    h.tap();
    h.equip('smg');
    assert.deepEqual([b.hits.length, c.hits.length, b.hits[0].weaponUid], [1, 1, w.uid]);
    h.equip('arcchain');
    h.tap();
    h.ws.slots = [null, null];
    h.idle(0.3);
    assert.deepEqual([b.hits.length, c.hits.length], [2, 2]);
  }
  {
    // 无限弹药（鹰眼·裁决）：不耗弹，电弧照跳
    const { h, b } = await rig();
    h.ctx.run.flags.infiniteAmmo = true;
    const w = h.equip('arcchain');
    h.tap();
    h.idle(0.3);
    assert.deepEqual([w.mag, b.hits.length], [d.mag, 1]);
  }
  {
    // 换关（WeaponSystem.clear → Arsenal.clear）：排队的电弧丢掉
    const { h, b } = await rig();
    h.equip('arcchain');
    h.tap();
    h.ws.arsenal.clear();
    h.idle(0.3);
    assert.equal(b.hits.length, 0);
  }
  // 源码约定：连跳的结算只在 update 里（命中回调不碰 combat），衍生伤害走 ctx.combat、带 chain 标签
  const code = src('weapons/arsenal/ArcChain.ts');
  assert.equal([...code.matchAll(/combat\.damageEnemy\(/g)].length, 1);
  assert.match(code, /procDepth: 1,\s*tags: \['chain'\],/);
  assert.match(code, /fxExtras\(ctx\)/);
  assert.doesNotMatch(code, /new THREE\.(PointLight|Mesh|\w*Material|\w*Geometry)/, '机制模块不建网格 / 材质 / 几何体');
});

test('连珠雷铳·枪模：轨间电弧开火时放空、再从轭根往叉尖爬；叉尖叉火只亮 70 ms；电荷环跟余弹；瞄具在准线上', async () => {
  const d = def('arcchain');
  const m = await gunModel('arcchain');
  const { arc, spark } = m.parts;
  const rungs = arc.children;
  const cells = m.mag.children.slice(3, 7);
  assert.equal(rungs.length, 3);
  // 刚建好（掉落 / 图鉴没人驱动）：三道电弧都亮着、均匀排开，叉火藏着而且缩成一点（不撑大包围盒、不让掉落模型偏心）
  assert.ok(rungs.every(g => g.visible));
  assert.deepEqual([spark.visible, spark.scale.x < 0.01, cells.length, cells.every(x => x.visible)], [false, true, 4, true]);
  // 瞄具：照门缺口和叉尖觇环都在 y = −aimOffset.y 的准线上，枪口在叉尖
  assert.ok(m.root.children.some(x => x.position.y === -d.aimOffset[1] && x.position.z === -0.6), '觇环');
  assert.ok(m.root.children.filter(x => x.position.y === -d.aimOffset[1] && x.position.z > 0).length >= 2, '照门两柱');
  assert.deepEqual(m.muzzle.position.toArray(), [0, 0.04, -0.62]);
  assert.deepEqual(m.mag.position.toArray(), [0, 0.085, 0], '电容匣的位置和 WeaponHandling 的装填点（load）配套，改了要一起改');

  const random = Math.random;
  Math.random = () => 0.5; // 电弧的闪烁 / 折法是随机的：这里固定成「不闪」
  try {
    const idle = { sinceShot: 99, reloading: false, reloadP: 0, ammoFrac: 1 };
    const lit = () => rungs.map(g => g.visible);
    const shown = () => cells.map(x => x.visible);
    m.anim(idle, 1 / 60, 0);
    assert.deepEqual(lit(), [true, true, true]);
    // 闲着：往叉尖（−Z）慢慢爬，爬到头从轭根重新来
    const z0 = rungs.map(g => g.position.z);
    m.anim(idle, 1 / 60, 0);
    const moved = rungs.map((g, i) => g.position.z - z0[i]);
    assert.ok(moved.filter(v => v < -1e-4 && v > -0.02).length >= 2, `往前爬：${moved}`);
    assert.ok(rungs.every(g => g.position.z <= 0.1651 && g.position.z >= -0.1651), '不爬出两根叉臂');
    // 开火那一帧：电全放出去——轨间全灭，叉火亮起（全粗）
    m.anim({ ...idle, sinceShot: 0.005, ammoFrac: 11 / 12 }, 1 / 60, 0);
    assert.deepEqual([lit(), spark.visible, spark.scale.x > 0.9], [[false, false, false], true, true]);
    m.anim({ ...idle, sinceShot: 0.05, ammoFrac: 11 / 12 }, 1 / 60, 0);
    assert.ok(spark.visible && spark.scale.x < 0.6 && spark.scale.z > 1, '变细、往前窜');
    // 70 ms 之后：叉火收掉，第一道电弧从轭根重新起，后两道还没轮到
    m.anim({ ...idle, sinceShot: 0.08, ammoFrac: 11 / 12 }, 1 / 60, 0);
    assert.deepEqual([spark.visible, spark.scale.x < 0.01, lit()], [false, true, [true, false, false]]);
    assert.ok(rungs[0].position.z > 0.12, '从轭根起');
    // 一个射击间隔（1 / 3.2 秒）之后：头一道已经爬过大半程
    for (let t = 0.08 + 1 / 60; t < 1 / d.fireRate; t += 1 / 60) m.anim({ ...idle, sinceShot: t, ammoFrac: 11 / 12 }, 1 / 60, 0);
    assert.ok(rungs[0].visible && rungs[0].position.z < -0.02, `头一道爬到 ${rungs[0].position.z}`);
    for (let t = 0.4; t < 1.2; t += 1 / 60) m.anim({ ...idle, sinceShot: t, ammoFrac: 11 / 12 }, 1 / 60, 0);
    assert.deepEqual(lit(), [true, true, true]);
    // 电荷环：按余弹从前往后熄（下标 0 最靠后）；刚打完的那一道闪一下
    assert.deepEqual(shown(), [true, true, true, true], '11 / 12 还亮着四道');
    for (const [frac, n] of [[1, 4], [0.76, 4], [0.75, 3], [0.5, 2], [1 / 12, 1], [0, 0]]) {
      m.anim({ ...idle, ammoFrac: frac }, 1 / 60, 0);
      assert.deepEqual(shown(), [0, 1, 2, 3].map(i => i < n), `余弹 ${frac}`);
    }
    m.anim({ ...idle, sinceShot: 0.05, ammoFrac: 0.75 }, 1 / 60, 0);
    assert.deepEqual(shown(), [true, true, false, false], '刚打完：最前面亮着的那道闪掉一下');
    // 打空 / 换弹中（电容匣拔了）：不起弧；新电容匣装上来（后半程）四道全亮，装好后电弧从轭根重新起
    m.anim({ ...idle, ammoFrac: 0 }, 1 / 60, 0);
    assert.deepEqual(lit(), [false, false, false]);
    m.anim({ ...idle, reloading: true, reloadP: 0.2, ammoFrac: 0 }, 1 / 60, 0);
    assert.deepEqual([lit(), shown()], [[false, false, false], [false, false, false, false]]);
    m.anim({ ...idle, reloading: true, reloadP: 0.8, ammoFrac: 0 }, 1 / 60, 0);
    assert.deepEqual([lit(), shown()], [[false, false, false], [true, true, true, true]]);
    m.anim(idle, 1 / 60, 0);
    assert.deepEqual(lit(), [true, false, false]);
  } finally {
    Math.random = random;
  }
  // 不留要单独释放的东西：掉落 / 图鉴模型也走这个函数
  assert.equal(m.ownedMats, undefined);
});

test('连珠雷铳·收尾音：不和最后一跳的电响挤在同一刻（密集音的最小间隔会吞掉它），晚 EndZapDelay 秒单独响；暂停不走、换关丢掉', async () => {
  const A = await load('weapons/arsenal/ArcChain.ts');
  const R = await load('audio/AudioRules.ts');
  const { EndZapDelay, EndZapStep, HopZapVolume } = A.ARC_CHAIN;
  assert.ok(EndZapDelay > R.DENSE.shock_zap[1], '错开的时间要大过 shock_zap 的最小间隔，不然还是被吞');
  assert.ok(EndZapDelay <= 0.12, '也别拖太久：要听着还是这一串的尾巴');
  const r = await arcRig();
  const main = r.add(0, -10);
  r.add(3, -10); // 只有一个可跳的：第一跳就是最后一跳
  r.fire([main]);
  r.audio.length = 0;
  r.step(0.05);
  assert.deepEqual([r.arc.hopsFired, r.arc.endsFired, r.fxOf('chainEnd').length], [1, 1, 1], '电环当场亮');
  assert.deepEqual(r.audio.map(a => [a[0], a[1].pitch]), [['shock_zap', A.chainZapPitch(1)]], '这一刻只有这一跳的电响');
  const hopAt = r.state.t;
  // 暂停（dt = 0）不走
  for (let i = 0; i < 50; i++) r.arc.update(0);
  r.step(EndZapDelay - 0.02);
  assert.equal(r.audio.length, 1, '还没到点');
  r.step(0.03);
  assert.equal(r.audio.length, 2, '到点响一声');
  assert.ok(r.state.t - hopAt >= R.DENSE.shock_zap[1], '离最后一跳的电响已经过了最小间隔');
  assert.deepEqual([r.audio[1][0], r.audio[1][1].volume], ['shock_zap', HopZapVolume]);
  near(r.audio[1][1].pitch, A.chainZapPitch(1) * EndZapStep, '比最后一跳再高一级');
  r.step(0.5);
  assert.equal(r.audio.length, 2, '只响一次');
  // 换关：排着的收尾音丢掉
  r.fire([main]);
  r.step(0.05);
  assert.equal(r.arc.endsFired, 2);
  const before = r.audio.length;
  r.arc.clear();
  r.step(0.5);
  assert.equal(r.audio.length, before, 'clear 之后不再响');
});

// ══ 连珠雷铳（arcchain）· 止 ══

// ══ 回雪环刃（glaive）· 起 ══

/**
 * 回雪环刃用的最小 ctx：记账的 audio / fx（fx 的向量参数存副本：玩法侧传的是复用的临时量）、准星朝 −Z 的玩家（站在原点）、
 * 局内标记（o.flags，例如 { infiniteAmmo: 1 }）
 */
function glaiveCtx(o = {}) {
  const audio = [], fxCalls = [];
  const fx = new Proxy({}, { get: (_, name) => (...args) => { fxCalls.push([name, args.map(a => (a?.isVector3 ? a.clone() : a))]); return () => {}; } });
  const ctx = {
    fx, audio: { play: (id, opts) => audio.push([id, opts ?? {}]) },
    run: { flags: { ...(o.flags ?? {}) } },
    player: { alive: true, position: new THREE.Vector3(), height: 1.8, getAimDirection: out => out.set(0, 0, -1) },
  };
  return { ctx, audio, fxCalls, fxOf: name => fxCalls.filter(call => call[0] === name).map(call => call[1]) };
}

/** 照定义掷一枚环刃进 projectileRig（沿 −Z）；回调记进 turns / catches（带当时的时刻与已结算的命中数） */
function throwGlaive(r, o = {}) {
  const p = def('glaive').projectile;
  const turns = [], catches = [];
  r.fire({
    speed: p.speed, radius: p.radius, lifetime: p.lifetime, visual: 'glaive', pierceAll: true, returnAfter: p.returnAfter, returnSpeedMult: p.returnSpeedMult,
    onTurn: (point, wall) => turns.push({ point, wall, t: r.ctx.time.now, hits: r.hits.length }),
    onCatch: point => catches.push({ point, t: r.ctx.time.now, hits: r.hits.length }),
    ...o,
  });
  return { turns, catches };
}

test('回雪环刃·纯函数：去程刹车 / 回程加速 / 飞回手里缩小、连着接的音高、颜色、来回时间（含边界）', async () => {
  const P = await load('combat/Projectiles.ts');
  const G = await load('weapons/arsenal/GlaiveReturn.ts');
  // 去程：前段全速，最后一段越接近折返点减得越狠，到头剩 0.38；越界 / 非法值不出怪数
  assert.deepEqual([0, 0.3, 0.7].map(x => P.returnOutSpeed(x)), [1, 1, 1]);
  near(P.returnOutSpeed(1), 0.38);
  near(P.returnOutSpeed(5), 0.38, '过了折返点不再往下减');
  assert.equal(P.returnOutSpeed(NaN), 1);
  const out = [0.8, 0.85, 0.9, 0.95, 1].map(x => P.returnOutSpeed(x));
  for (let i = 1; i < out.length; i++) assert.ok(out[i] < out[i - 1], '去程末段单调减速');
  assert.ok(out[0] - out[1] < out[3] - out[4], '越接近折返点减得越狠');
  // 回程：从刹车后的速度平滑加速到全速，0.16 秒到头
  near(P.returnBackSpeed(0), P.returnOutSpeed(1), '折返那一刻速度接得上');
  assert.equal(P.returnBackSpeed(-1), P.returnBackSpeed(0));
  assert.equal(P.returnBackSpeed(NaN), P.returnBackSpeed(0));
  near(P.returnBackSpeed(0.16), 1);
  assert.equal(P.returnBackSpeed(9), 1);
  const back = [0, 0.04, 0.08, 0.12, 0.16].map(t => P.returnBackSpeed(t));
  for (let i = 1; i < back.length; i++) assert.ok(back[i] > back[i - 1], '回程单调加速');
  // 快飞回手里时缩小：3 米外不缩，接住那一刻 0.45 倍
  assert.deepEqual([3, 99].map(g => P.returnShrink(g)), [1, 1]);
  near(P.returnShrink(0), 0.45);
  assert.equal(P.returnShrink(-2), P.returnShrink(0));
  near(P.returnShrink(1.5), (1 + 0.45) / 2);
  // 颜色：物理用定义里的冷白，有元素用元素色
  assert.deepEqual([G.glaiveColor('none', 0xe8f4ff), G.glaiveColor('none', undefined), G.glaiveColor('fire', 0xe8f4ff)], [0xe8f4ff, G.GLAIVE.Steel, T.ELEMENT_COLORS.fire]);
  // 连着接：窗口内接着数（边界算在内），过了窗口从 1 重新数；接刃音一枚比一枚高、升到头为止，都在 AudioRules.voicePitch 的上限 3 以内
  assert.deepEqual([G.nextCatchStreak(0, 99), G.nextCatchStreak(2, 0.5), G.nextCatchStreak(4, G.GLAIVE.CatchStreakWindow), G.nextCatchStreak(4, G.GLAIVE.CatchStreakWindow + 0.01)], [1, 3, 5, 1]);
  assert.equal(G.catchPitch(0), G.catchPitch(1));
  near(G.catchPitch(1), G.GLAIVE.CatchPitch);
  for (let n = 2; n <= G.GLAIVE.CatchStreakMax + 1; n++) assert.ok(G.catchPitch(n) > G.catchPitch(n - 1) * 1.05, `第 ${n} 枚比上一枚高`);
  assert.equal(G.catchPitch(99), G.catchPitch(G.GLAIVE.CatchStreakMax + 1));
  assert.ok(G.catchPitch(99) < 3);
  // 来回时间：24 米出去、1.25 倍速回来；射速 1.5 时四枚环刃轮得过来（一直接住就不用换弹）
  const p = def('glaive').projectile;
  near(G.glaiveRoundTrip(p), 24 / 38 + 24 / (38 * 1.25));
  assert.ok(def('glaive').fireRate * (G.glaiveRoundTrip(p) + 0.15) < def('glaive').mag, '弹匣比「同时在天上的枚数」多');
  assert.deepEqual([G.glaiveRoundTrip({ speed: 0, returnAfter: 24, returnSpeedMult: 1 }), G.glaiveRoundTrip({ speed: 38, returnAfter: 0, returnSpeedMult: 1 })], [0, 0]);
});

test('回雪环刃·弹体：飞出 24 米折返、回程再切一遍、飞回 1.6 米内被接住；一路落刃风残影', async () => {
  const r = await projectileRig();
  const row = [fakeEnemy(0, 0, -5), fakeEnemy(0, 0, -9), fakeEnemy(0, 0, -13)];
  r.enemies.push(...row);
  const { turns, catches } = throwGlaive(r);
  r.step(0.8, () => turns.length > 0);
  assert.equal(turns.length, 1);
  assert.equal(turns[0].wall, false);
  near(turns[0].point.z, -0.5 - 24, '折返点正好在 24 米处（从出手的位置量）', 1e-3);
  assert.ok(turns[0].t > 24 / 38 && turns[0].t < 24 / 38 + 0.08, `去程末段刹车只多花一点时间：${turns[0].t.toFixed(3)} 秒`);
  assert.deepEqual(r.hits.map(h => h.enemy), row, '去程：一排三个各中一次（穿透全部）');
  assert.equal(catches.length, 0);
  r.step(1.5, () => catches.length > 0);
  assert.equal(catches.length, 1);
  assert.deepEqual(r.hits.slice(3).map(h => h.enemy), [row[2], row[1], row[0]], '回程：去程打过的再各中一次，由远到近');
  assert.equal(r.hits.length, 6);
  assert.ok(catches[0].point.distanceTo(new THREE.Vector3(0, 1.8 * 0.72, 0)) <= 1.6 + 1e-6, '飞进接住半径才算');
  assert.ok(catches[0].t - turns[0].t < 24 / (38 * 1.25) + 0.12, '回程 1.25 倍速');
  assert.equal(r.proj.count, 0, '接住后弹体消失');
  // 每一击都是发射时那份请求的副本：武器伤害、深度 0；方向去程朝前、回程朝玩家
  for (const h of r.hits) assert.deepEqual([h.req.base, h.req.source, h.req.procDepth], [10, 'weapon', 0]);
  assert.ok(r.hits[0].req.direction.z < -0.99 && r.hits[5].req.direction.z > 0.99);
  assert.notEqual(r.hits[0].req.point, r.hits[5].req.point, '每击各自的向量（Combat 会存）');
  // 刃风残影：约每 0.03 秒一道，带环刃半径
  const wakes = r.fxCalls.filter(c => c[0] === 'glaiveWake');
  assert.ok(wakes.length >= 30 && wakes.length <= 50, `来回约 1.2 秒 → 40 道左右，实际 ${wakes.length}`);
  near(wakes[0][1][3], def('glaive').projectile.radius, '残影半径 = 环刃半径');

  // 对象池复用：接住之后同一个弹体对象拿去发普通子弹，不会带着「回旋」的状态
  r.hits.length = 0;
  r.enemies.length = 0;
  r.fire();
  r.step(1);
  assert.deepEqual([r.proj.count, turns.length, catches.length], [1, 1, 1], '普通子弹一直往前飞：不折返、不被接住');
});

test('回雪环刃·弹体边界：撞墙折返、回程穿墙、玩家倒下、敌人中途死亡、寿命、暂停', async () => {
  // 撞墙：在墙面前折返（wall = true），溅一下火花；墙前的敌人去程回程各中一次
  {
    const r = await projectileRig({ wallZ: -10 });
    const foe = fakeEnemy(0, 0, -5);
    r.enemies.push(foe);
    const { turns, catches } = throwGlaive(r);
    r.step(1.5, () => catches.length > 0);
    assert.deepEqual([turns.length, turns[0].wall, catches.length], [1, true, 1]);
    assert.ok(turns[0].point.z > -10 && turns[0].point.z < -9.5, `折返点贴着墙：z = ${turns[0].point.z}`);
    assert.ok(turns[0].t < 0.3, '9 米多就折返，不用飞满 24 米');
    assert.equal(r.hits.length, 2);
    assert.ok(r.fxCalls.some(c => c[0] === 'impact'), '墙上溅火花');
    assert.equal(r.proj.count, 0);
  }
  // 回程不认墙：折返后玩家绕到墙后面，环刃穿墙飞回来
  {
    const r = await projectileRig({ wallZ: -10 });
    const { turns, catches } = throwGlaive(r);
    r.step(0.5, () => turns.length > 0);
    r.ctx.player.position.set(0, 0, -20);
    r.step(1.5, () => catches.length > 0);
    assert.equal(catches.length, 1);
    assert.ok(catches[0].point.z < -18, '在墙后被接住');
  }
  // 玩家倒下：回程的环刃直接消失，不回调接住
  {
    const r = await projectileRig();
    const { turns, catches } = throwGlaive(r);
    r.step(0.8, () => turns.length > 0);
    assert.equal(r.proj.count, 1);
    r.ctx.player.alive = false;
    r.step(0.1);
    assert.deepEqual([r.proj.count, catches.length], [0, 0]);
  }
  // 敌人去程挨了一下就死了：回程不再打它
  {
    const r = await projectileRig();
    const foe = fakeEnemy(0, 0, -6);
    r.enemies.push(foe);
    const { catches } = throwGlaive(r);
    r.step(0.3);
    assert.equal(r.hits.length, 1);
    foe.alive = false;
    r.step(1.5, () => catches.length > 0);
    assert.deepEqual([r.hits.length, catches.length], [1, 1]);
  }
  // 站在折返点上的敌人：去程末尾、回程开头各中一次（折返时重新计命中）
  {
    const r = await projectileRig();
    r.enemies.push(fakeEnemy(0, 0, -24.3));
    const { catches } = throwGlaive(r);
    r.step(1.5, () => catches.length > 0);
    assert.equal(r.hits.length, 2);
  }
  // 寿命：去程里就到期的算飞丢（不折返、不接住）；折返之后另算（定义寿命只够去程也飞得回来）
  {
    const lost = await projectileRig();
    const a = throwGlaive(lost, { lifetime: 0.3 });
    lost.step(1);
    assert.deepEqual([a.turns.length, a.catches.length, lost.proj.count], [0, 0, 0]);
    const tight = await projectileRig();
    const b = throwGlaive(tight, { lifetime: 0.75 });
    tight.step(1.5, () => b.catches.length > 0);
    assert.deepEqual([b.turns.length, b.catches.length], [1, 1]);
  }
  // 暂停（dt = 0）：不动、不出怪数；接着走照样回来。接住半径可以改
  {
    const r = await projectileRig();
    const { turns, catches } = throwGlaive(r, { catchRadius: 4 });
    r.step(0.3);
    for (let i = 0; i < 5; i++) r.proj.update(0);
    assert.equal(r.proj.count, 1);
    r.step(1.5, () => catches.length > 0);
    assert.deepEqual([turns.length, catches.length], [1, 1]);
    const d = catches[0].point.distanceTo(new THREE.Vector3(0, 1.8 * 0.72, 0));
    assert.ok(d <= 4 + 1e-6 && d > 1.6, `4 米外就接住了：${d.toFixed(2)}`);
  }
  // 换关：飞着的环刃被回收，不回调
  {
    const r = await projectileRig();
    const { turns, catches } = throwGlaive(r);
    r.step(0.8, () => turns.length > 0);
    r.proj.clear();
    r.step(0.5);
    assert.deepEqual([r.proj.count, catches.length], [0, 0]);
  }
});

test('回雪环刃·机制：出手 / 切过 / 折返 / 接住的表现与退弹；无限弹药、切枪、丢枪、连着接', async () => {
  const G = await load('weapons/arsenal/GlaiveReturn.ts');
  const { GLAIVE } = G;
  const STEEL = def('glaive').projectile.color;
  const rig = (o) => {
    const state = { hand: null };
    const host = fakeHost({ active: () => state.hand });
    const stub = glaiveCtx(o);
    const g = new G.GlaiveReturn(stub.ctx, host);
    const inst = gun('glaive', { mag: 3 });
    host.heldMap.set(inst.uid, inst);
    state.hand = inst;
    /** 掷一枚，返回挂在弹体上的回调 */
    const toss = (shotOpts) => { g.emit(shotOf(inst, shotOpts)); return host.calls.at(-1).extra; };
    const count = kind => host.calls.filter(c => c.kind === kind).length;
    return { ...stub, state, host, g, inst, toss, count };
  };

  // 出手：弦响上叠一声破风，枪口甩刃风（冷白、沿准星方向）
  const r = rig();
  const cb = r.toss();
  assert.deepEqual(r.audio.map(a => a[0]), ['blade_swing']);
  assert.deepEqual(r.fxOf('glaiveThrow').map(a => [a[0].toArray(), a[1].toArray(), a[2]]), [[[0.2, 1.5, -0.6], [0, 0, -1], STEEL]]);
  assert.deepEqual([r.g.throws, r.g.sinceThrow], [1, 0]);
  // 切过敌人：去程的切痕沿出手方向；碰到的不是敌人（hitEnemy = null）不出切痕
  cb.onImpact(new THREE.Vector3(0, 1.4, -8), fakeEnemy(0, 0, -8));
  cb.onImpact(new THREE.Vector3(0, 1.4, -9), null);
  assert.deepEqual(r.fxOf('glaiveHit').map(a => [a[0].z, a[1].toArray(), a[2]]), [[-8, [0, 0, -1], STEEL]]);
  assert.deepEqual([r.audio.at(-1)[0], r.audio.at(-1)[1].position.z], ['blade_hit', -8], '切过的一声带位置');
  // 折返：薄环沿出手方向；撞墙多一声「当」
  cb.onTurn(new THREE.Vector3(0, 1.4, -24.5), false);
  assert.deepEqual(r.fxOf('glaiveTurn').map(a => [a[0].z, a[1].toArray(), a[2], a[3]]), [[-24.5, [0, 0, -1], STEEL, false]]);
  assert.deepEqual(r.audio.slice(-1).map(a => [a[0], a[1].pitch]), [['blade_swing', GLAIVE.TurnPitch]]);
  // 回程的切痕朝玩家
  cb.onImpact(new THREE.Vector3(0, 1.4, -8), fakeEnemy(0, 0, -8));
  assert.ok(r.fxOf('glaiveHit')[1][1].z > 0.99);
  // 接住（拿在手上）：退 1 发、枪模轻震、枪口一闪、清脆音
  cb.onCatch(new THREE.Vector3(0, 1.3, -1.5));
  assert.deepEqual(r.host.calls.filter(c => c.kind === 'refund').map(c => [c.inst, c.n]), [[r.inst, GLAIVE.Refund]]);
  assert.deepEqual(r.host.calls.filter(c => c.kind === 'kick').map(c => [c.back, c.rot]), [[GLAIVE.CatchKickBack, GLAIVE.CatchKickRot]]);
  assert.deepEqual(r.fxOf('glaiveCatch').map(a => [a[0].toArray(), a[1]]), [[[0.2, 1.5, -0.6], STEEL]], '一闪在枪口（架上），不在接住的那个点');
  assert.deepEqual([r.audio.at(-1)[0], r.audio.at(-1)[1].pitch, r.audio.at(-1)[1].volume], ['reload_end', G.catchPitch(1), GLAIVE.CatchVolume]);
  assert.deepEqual([r.g.catches, r.g.refunded, r.g.streak, r.g.sinceCatch], [1, 1, 1, 0]);

  // 撞墙折返
  const wall = r.toss();
  r.audio.length = 0;
  wall.onTurn(new THREE.Vector3(0, 1.4, -6), true);
  assert.deepEqual(r.audio.map(a => [a[0], a[1].pitch]), [['blade_swing', GLAIVE.TurnPitch], ['blade_hit', GLAIVE.ClangPitch]]);
  assert.equal(r.fxOf('glaiveTurn').at(-1)[3], true);
  // 连着接：窗口内第二枚的接刃音更高；隔久了从头数
  r.g.update(0.6);
  wall.onCatch(new THREE.Vector3());
  assert.deepEqual([r.g.streak, r.audio.at(-1)[1].pitch], [2, G.catchPitch(2)]);
  r.g.update(GLAIVE.CatchStreakWindow + 0.5);
  r.toss().onCatch(new THREE.Vector3());
  assert.deepEqual([r.g.streak, r.audio.at(-1)[1].pitch], [1, G.catchPitch(1)]);
  // 暂停（dt = 0）计时不走；换关复位
  r.g.update(0);
  assert.deepEqual([r.g.sinceThrow, r.g.sinceCatch], [0, 0]);
  r.g.clear();
  assert.deepEqual([r.g.sinceThrow, r.g.sinceCatch, r.g.streak], [99, 99, 0]);

  // 切了枪（还在副槽里）：照退，但没有枪模那一下；一闪在接住的位置，声音轻一点
  {
    const s = rig();
    const c = s.toss();
    s.state.hand = gun('smg');
    c.onCatch(new THREE.Vector3(0, 1.3, -1.5));
    assert.deepEqual([s.count('refund'), s.count('kick')], [1, 0]);
    assert.deepEqual(s.fxOf('glaiveCatch')[0][0].toArray(), [0, 1.3, -1.5]);
    near(s.audio.at(-1)[1].volume, GLAIVE.CatchVolume * GLAIVE.CatchAwayVolume);
  }
  // 丢了枪：不退、不震、不出声，只在接住的位置闪一下
  {
    const s = rig();
    const c = s.toss();
    s.host.heldMap.delete(s.inst.uid);
    s.audio.length = 0;
    c.onCatch(new THREE.Vector3(1, 1, 1));
    assert.deepEqual([s.count('refund'), s.count('kick'), s.audio.length, s.fxOf('glaiveCatch').length], [0, 0, 0, 1]);
  }
  // 没扣弹药掷出的那一枚（ArsenalShot.consumed = false：无限弹药期间，或传说「无尽」免耗）：接住不退（之后效果结束了也不退）；反馈照常。
  // 花了弹药掷出的，在无限弹药期间接住照退——只认出手那一刻扣没扣，不看接住时的局内标记
  {
    const s = rig({ flags: { infiniteAmmo: 1 } });
    const free = s.toss({ consumed: false });
    s.ctx.run.flags.infiniteAmmo = 0;
    const paid = s.toss();
    free.onCatch(new THREE.Vector3());
    assert.deepEqual([s.count('refund'), s.count('kick'), s.g.refunded], [0, 1, 0]);
    s.ctx.run.flags.infiniteAmmo = 2;
    paid.onCatch(new THREE.Vector3());
    assert.deepEqual([s.count('refund'), s.count('kick'), s.g.refunded, s.g.catches], [1, 2, 1, 2]);
    // 局内标记本身不算数：标记开着但这一发扣了弹（不会发生，写死口径），照退
    const odd = s.toss({ consumed: true });
    odd.onCatch(new THREE.Vector3());
    assert.equal(s.count('refund'), 2);
  }
  // 带元素的实例：刃风 / 切痕 / 折返环都是元素色
  {
    const s = rig();
    const c = s.toss({ element: 'fire' });
    c.onTurn(new THREE.Vector3(0, 1, -24), false);
    assert.deepEqual([s.fxOf('glaiveThrow')[0][2], s.fxOf('glaiveTurn')[0][2]], [T.ELEMENT_COLORS.fire, T.ELEMENT_COLORS.fire]);
  }
});

test('回雪环刃·整条链：真的 WeaponSystem 掷出、真的 ProjectileSystem 飞一个来回，弹药先扣后还', async () => {
  const h = await weaponRig();
  const w = h.equip('glaive');
  h.tap();
  assert.deepEqual([w.mag, h.spawned.length], [3, 1]);
  assert.ok(h.audio.some(([id, o]) => id === 'shot_bow' && o.pitch < 0.9) && h.audio.some(([id]) => id === 'blade_swing'), '弦响（低）+ 破风');
  // 把这一枚放进真的投射物系统里飞（玩家都站在原点、准星朝 −Z）
  const r = await projectileRig();
  const foe = fakeEnemy(0.1, 0, -12);
  r.enemies.push(foe);
  r.proj.spawn(h.spawned[0]);
  r.step(2, () => r.proj.count === 0);
  assert.equal(r.hits.length, 2, '去程回程各切一次');
  for (const hit of r.hits) assert.deepEqual([hit.req.base, hit.req.source, hit.req.weaponUid, hit.req.procDepth], [def('glaive').damage, 'weapon', w.uid, 0]);
  assert.equal(w.mag, 4, '接住返还 1 发');
  assert.equal(h.vm.kicks.length, 1);
  assert.equal(h.fxCalls.filter(c => c[0] === 'glaiveHit').length, 2);
  assert.deepEqual(['glaiveThrow', 'glaiveTurn', 'glaiveCatch'].map(n => h.fxCalls.filter(c => c[0] === n).length), [1, 1, 1]);
  h.frame();
  assert.ok(h.vm.state.sinceCatch < 0.05, '第一人称读得到「刚接住」');
  // 无限弹药：掷的时候不扣，接住也不多给
  h.idle(0.8);
  h.ctx.run.flags.infiniteAmmo = 1;
  w.reserve = 10;
  h.tap();
  assert.deepEqual([w.mag, h.spawned.length], [4, 2]);
  h.spawned[1].onCatch(new THREE.Vector3(0, 1.3, -1));
  assert.deepEqual([w.mag, w.reserve], [4, 10]);
  // 接住时正在换弹 / 弹匣已满：进备弹
  h.ctx.run.flags.infiniteAmmo = 0;
  h.idle(0.8);
  h.tap();
  w.mag = 4;
  h.spawned[2].onCatch(new THREE.Vector3(0, 1.3, -1));
  assert.deepEqual([w.mag, w.reserve], [4, 11]);
});

test('回雪环刃·枪模：弦随出手松开 / 上架拉回，备用环刃按余量少下去，接住时星芒一闪；弹体外观出手时由小长大', async () => {
  const m = await gunModel('glaive');
  const spares = () => m.parts.clip.children.filter(c => c.isGroup && c.visible).length;
  const rest = { sinceShot: 99, bladeOut: false, sinceCatch: 99, ammoFrac: 1, reloading: false };
  m.anim(rest, 1 / 60, 0);
  const drawn = m.parts.nock.position.z;
  assert.deepEqual([m.parts.blade.visible, spares(), m.parts.glint.visible], [true, 3, false], '满匣 4 枚 = 架上 1 + 匣里 3');
  // 出手：弦扣窜到轨头、架上空了；匣里还是 3 枚
  m.anim({ ...rest, sinceShot: 0, bladeOut: true, ammoFrac: 0.75 }, 1 / 60, 0.1);
  assert.ok(m.parts.nock.position.z < drawn - 0.1, `弦松开：${m.parts.nock.position.z} / 拉满 ${drawn}`);
  assert.deepEqual([m.parts.blade.visible, spares()], [false, 3]);
  // 下一枚转上来：弦拉回、环刃长出来（先小后大）、匣里少一枚
  m.anim({ ...rest, sinceShot: 0.23, ammoFrac: 0.75 }, 1 / 60, 0.33);
  assert.equal(m.parts.blade.visible, true);
  assert.ok(m.parts.blade.scale.x < 0.6, '刚上架还没长开');
  for (let i = 1; i <= 40; i++) m.anim({ ...rest, sinceShot: 0.23 + i / 60, ammoFrac: 0.75 }, 1 / 60, 0.33 + i / 60);
  near(m.parts.nock.position.z, drawn, '弦拉满', 0.004);
  near(m.parts.blade.scale.x, 1, '长到全尺寸', 1e-6);
  assert.equal(spares(), 2);
  // 接住：星芒亮、环刃鼓一下；过后星芒缩回去藏起来（不撑大包围盒）
  m.anim({ ...rest, sinceCatch: 0.05 }, 1 / 60, 2);
  assert.ok(m.parts.glint.visible && m.parts.blade.scale.x > 1.05);
  m.anim({ ...rest, sinceCatch: 0.6 }, 1 / 60, 2.5);
  assert.deepEqual([m.parts.glint.visible, m.parts.glint.scale.x], [false, 0.001]);
  // 空匣：架上、匣里都空；换弹后半程新匣是满的
  m.anim({ ...rest, bladeOut: true, ammoFrac: 0 }, 1 / 60, 3);
  assert.deepEqual([m.parts.blade.visible, spares()], [false, 0]);
  m.anim({ ...rest, bladeOut: true, ammoFrac: 0, reloading: true, reloadP: 0.7 }, 1 / 60, 3.1);
  assert.equal(spares(), 3);
  assert.equal(m.ownedMats, undefined, '不留要单独释放的东西：掉落 / 图鉴模型也走这个函数');

  // 弹体外观：刚出手时小（就在镜头前），0.09 秒长到全尺寸；月牙在转
  const PV = await load('combat/ProjectileVisuals.ts');
  const view = new PV.ProjectileView('glaive');
  view.setup(0xe8f4ff, false, 0.34);
  const dir = new THREE.Vector3(0, 0, -1);
  view.animate(dir, 0, 4, 0, 1);
  const bank = view.root.children[0], wheel = bank.children.find(c => c.isGroup);
  near(bank.scale.x, 0.3, '出手那一刻三成大小');
  const turn0 = wheel.rotation.y;
  view.animate(dir, 0.2, 4, 1 / 60, 1);
  assert.deepEqual([bank.scale.x, view.root.scale.x], [1, 0.34]);
  assert.ok(wheel.rotation.y !== turn0, '月牙在转');
  assert.ok(Math.abs(bank.rotation.x) > 0.6, '环面朝掷出的人倾过来（从身后看不是一条线）');
});

test('回雪环刃·弹药不凭空多出来：传说「无尽」免耗的那一枚接住不退（真的 WeaponSystem 把「扣没扣弹」传给机制模块）', async () => {
  const at = new THREE.Vector3(0, 1.3, -1);
  // 「无尽」每发都免耗（特性值 1 = 100%）：掷的时候不扣，接住也不给——弹匣、备弹都不动
  {
    const h = await weaponRig();
    const w = h.equip('glaive', { rarity: 4, affixes: [{ id: 'lg_endless', value: 1 }], reserve: 5 });
    for (let i = 0; i < 3; i++) { h.tap(); h.idle(0.8); }
    assert.deepEqual([h.spawned.length, w.mag, w.reserve], [3, 4, 5], '免耗：没扣');
    for (const p of h.spawned) p.onCatch(at);
    assert.deepEqual([w.mag, w.reserve], [4, 5], '没扣的不退（原来这里会变成 4 / 8，一路涨到上限）');
    assert.deepEqual([h.ws.arsenal.glaive.catches, h.ws.arsenal.glaive.refunded], [3, 0]);
    assert.equal(h.vm.kicks.length, 3, '接刃的反馈照常');
  }
  // 「无尽」没掷中的那一发（特性值 0）照常扣、照常退
  {
    const h = await weaponRig();
    const w = h.equip('glaive', { rarity: 4, affixes: [{ id: 'lg_endless', value: 0 }], reserve: 5 });
    h.tap();
    assert.equal(w.mag, 3);
    h.spawned[0].onCatch(at);
    assert.deepEqual([w.mag, w.reserve, h.ws.arsenal.glaive.refunded], [4, 5, 1]);
  }
});

test('回雪环刃·在外面的环刃：每掷一枚记一条、接住销一条、到时自己作废；Arsenal.awaiting 只认这把枪', async () => {
  const G = await load('weapons/arsenal/GlaiveReturn.ts');
  const { Arsenal } = await load('weapons/arsenal/Arsenal.ts');
  const p = def('glaive').projectile;
  // 作废时间：去程（放宽）+ 回程寿命上限，比正常的一个来回长得多，但有限
  near(G.glaiveOutLife(p), (p.returnAfter / p.speed) * G.GLAIVE.OutSlack + G.GLAIVE.ReturnLife);
  assert.ok(G.glaiveOutLife(p) > G.glaiveRoundTrip(p) * 2 && G.glaiveOutLife(p) < 6);
  assert.equal(G.glaiveOutLife({ speed: 0, returnAfter: 24 }), G.GLAIVE.ReturnLife, '非法参数不出怪数');
  assert.match(src('combat/Projectiles.ts'), new RegExp(`const RETURN_LIFE = ${G.GLAIVE.ReturnLife};`), 'ReturnLife 照抄 Projectiles 的 RETURN_LIFE');
  const host = fakeHost();
  const arsenal = new Arsenal(glaiveCtx().ctx, host);
  const g = arsenal.glaive;
  const a = gun('glaive'), b = gun('glaive'), plain = gun('smg');
  for (const w of [a, b]) host.heldMap.set(w.uid, w);
  assert.deepEqual([g.airborne(a.uid), arsenal.awaiting(a, def('glaive'))], [0, false]);
  arsenal.emit(shotOf(a));
  const first = host.calls.at(-1).extra;
  arsenal.update(0.3);
  arsenal.emit(shotOf(a));
  arsenal.emit(shotOf(b));
  assert.deepEqual([g.airborne(a.uid), g.airborne(b.uid), g.airborne(plain.uid)], [2, 1, 0]);
  assert.deepEqual([arsenal.awaiting(a, def('glaive')), arsenal.awaiting(b, def('glaive')), arsenal.awaiting(plain, def('smg'))], [true, true, false]);
  assert.equal(arsenal.awaiting(a, def('smg')), false, '按定义判：别的枪不等');
  // 接住一枚：销掉这把枪最早掷的那一条
  first.onCatch(new THREE.Vector3());
  assert.deepEqual([g.airborne(a.uid), g.airborne(b.uid)], [1, 1]);
  // 暂停不走；到时作废（没接住的——回程超时、玩家倒下被回收——不会一直挡着自动换弹）
  arsenal.update(0);
  arsenal.update(G.glaiveOutLife(p) - 0.01);
  assert.deepEqual([g.airborne(a.uid), g.airborne(b.uid)], [1, 1]);
  arsenal.update(0.02);
  assert.deepEqual([g.airborne(a.uid), g.airborne(b.uid)], [0, 0]);
  assert.equal(arsenal.awaiting(a, def('glaive')), false);
  // 作废之后才接住（不该发生，兜底）：不出错、照退
  const refunds = host.calls.filter(c => c.kind === 'refund').length;
  host.calls.filter(c => c.kind === 'projectile').at(-1).extra.onCatch(new THREE.Vector3());
  assert.deepEqual([g.airborne(b.uid), host.calls.filter(c => c.kind === 'refund').length], [0, refunds + 1]);
  // 换关：全部清掉
  arsenal.emit(shotOf(a));
  assert.equal(g.airborne(a.uid), 1);
  arsenal.clear();
  assert.equal(g.airborne(a.uid), 0);
});

test('回雪环刃·换弹不锁人：环刃全在外面时弹匣空了先等它回来、不自动换弹；打空后起的换弹接回环刃当场中断；弹匣里有弹时手动换的不打断', async () => {
  const at = new THREE.Vector3(0, 1.3, -1);
  const h = await weaponRig();
  const w = h.equip('glaive');
  const reloads = () => h.events.filter(e => e[0] === 'weapon:reloadStart').length;
  // 四枚全掷出去（射速堆高时的局面；这里的投射物系统是桩，掷出去的不会自己回来）
  for (let i = 0; i < 4; i++) { h.tap(); h.idle(0.7); }
  assert.deepEqual([w.mag, h.spawned.length, h.ws.arsenal.glaive.airborne(w.uid)], [0, 4, 4]);
  assert.ok(w.reserve > 0);
  // 弹匣空、有备弹：原来 0.25 秒后（或再按一下开火）就进 1.8 秒的整匣换弹；现在等环刃回来
  h.idle(0.4);
  h.hold(0.3);
  assert.deepEqual([h.ws.isReloading, reloads()], [false, 0], '还有环刃在外面：不自动换弹');
  // 接回一枚：马上能掷
  h.spawned[0].onCatch(at);
  assert.equal(w.mag, 1);
  h.tap();
  assert.deepEqual([h.spawned.length, w.mag, h.ws.isReloading], [5, 0, false]);
  // 手动按 R 不受影响（弹匣空着也能换）；这种打空后起的换弹途中接回环刃：当场中断，手里有刃就能掷
  h.pressed.add('reload');
  h.frame();
  assert.deepEqual([h.ws.isReloading, reloads()], [true, 1]);
  h.idle(0.3);
  h.spawned[1].onCatch(at);
  assert.deepEqual([h.ws.isReloading, w.mag], [false, 1], '不用攥着接回来的环刃干等换弹走完');
  // 上一枚掷出才过了约 0.33 秒，半自动的射击冷却（1 ÷ 1.5 ≈ 0.67 秒）还没走完：等冷却过了再掷（中断换弹本身不加冷却）
  h.idle(0.4);
  assert.deepEqual([h.ws.isReloading, w.mag], [false, 1], '冷却期间弹匣里有弹：不会又自己换起弹来');
  h.tap();
  assert.equal(h.spawned.length, 6);
  // 外面的都没回来、记录到时作废之后：照常自动换弹（不会被永久挡住）
  h.idle(7);
  assert.equal(h.ws.arsenal.glaive.airborne(w.uid), 0);
  assert.ok(reloads() >= 2 && !h.ws.isReloading && w.mag === 4, `作废后自动换弹并换完：mag ${w.mag}，换弹 ${reloads()} 次`);
  // 弹匣里还有弹时手动换弹：途中接回环刃不打断（多的进弹匣 / 备弹）
  h.tap();
  h.idle(0.7);
  h.tap();
  assert.equal(w.mag, 2);
  const n = reloads();
  h.pressed.add('reload');
  h.frame();
  assert.deepEqual([h.ws.isReloading, reloads()], [true, n + 1]);
  h.spawned.at(-1).onCatch(at);
  assert.deepEqual([h.ws.isReloading, w.mag], [true, 3]);
  h.idle(2.2);
  assert.deepEqual([h.ws.isReloading, w.mag], [false, 4]);
});

// ══ 回雪环刃（glaive）· 止 ══
