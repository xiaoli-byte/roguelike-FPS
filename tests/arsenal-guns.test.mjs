// 网页原创枪（连珠雷铳 arcchain / 回雪环刃 glaive / 爆竹钉铳 firecracker / 逐日机铳 sunchaser）。
// Unity 没有这四把，没有 C# 可对：这里直接验网页自己的约定——定义表、名称 / 持握 / 枪模 / 弹体外观的登记、机制模块的纯函数、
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

const GUNS = ['arcchain', 'glaive', 'firecracker', 'sunchaser'];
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
    hitscan: (shot, mods, onHit, tracerScale) => calls.push({ kind: 'hitscan', shot: { ...shot }, mods: mods ? { ...mods } : null, onHit: onHit ?? null, tracerScale: tracerScale ?? 1 }),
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

test('四把原创枪在武器表尾，id / 类别 / 开火模式照设计，字段合法', () => {
  const ids = W.WEAPON_DEFS.map(d => d.id);
  assert.deepEqual(ids.slice(-4), GUNS, '排在表尾，顺序固定');
  assert.deepEqual(webOnlyIds('weapons'), GUNS, 'scripts/web/defs-parity.mjs 的 WEB_ONLY 登记了同样的四把');
  assert.equal(WEB_ONLY.length, GUNS.length);
  const want = {
    arcchain: ['连珠雷铳', '雷铳', 'rifle', 'semi', 'shock', false],
    glaive: ['回雪环刃', '环刃', 'launcher', 'semi', 'none', true],
    firecracker: ['爆竹钉铳', '钉铳', 'smg', 'auto', 'fire', true],
    sunchaser: ['逐日机铳', '机铳', 'rifle', 'auto', 'none', false],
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
  const c = def('firecracker');
  assert.deepEqual([c.cracker.fuse, c.cracker.radius, c.cracker.stack, c.cracker.stackMult, c.cracker.cap], [0.9, 2.2, 5, 1.5, 48]);
  assert.deepEqual([c.projectile.visual, c.projectile.explosionRadius], ['cracker', 0], '弹体本身不爆炸（碰到就炸的话钉不住）');
  const r = def('sunchaser').ramp;
  assert.deepEqual([r.time, r.maxRate, r.coolDelay, r.overdrive.pierce, r.overdrive.damageMult], [2.2, 1.9, 0.5, 1, 1.15]);
  assert.ok(r.coolRate > r.reloadCoolRate && r.reloadCoolRate > 0, '换弹只慢慢掉，停火才快速回落');
  // Unity 的 18 把不带这些字段
  for (const d of W.WEAPON_DEFS.slice(0, -4)) {
    assert.deepEqual([d.chain, d.ramp, d.cracker, d.sfxPitch], [null, null, null, 1], d.id);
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
  for (const v of ['glaive', 'cracker']) {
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

test('程序化枪模：四把都建得出来，枪口 / 左手握点 / 弹匣 / 专属部件与动画回调齐全', async () => {
  const parts = { arcchain: ['arc'], glaive: ['blade'], firecracker: ['belt'], sunchaser: ['finL', 'finR', 'glow'] };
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
      { sinceShot: 99, reloading: false, heat: 0, overdrive: false, bladeOut: false, sinceCatch: 99, ammoFrac: 1 },
      { sinceShot: 0.01, reloading: false, heat: 0.6, overdrive: false, bladeOut: true, sinceCatch: 0.02, ammoFrac: 0.3 },
      { sinceShot: 0.3, reloading: true, heat: 1, overdrive: true, bladeOut: true, sinceCatch: 99, ammoFrac: 0 },
      { sinceShot: 1, reloading: false },
    ]) m.anim(s, 1 / 60, 3.2);
    let after = 0;
    m.root.traverse(() => after++);
    assert.equal(after, count, `${id}：动画里不增删节点`);
  }
  // 占位动画的可见效果：环刃掷出后隐去、散热片过载时张开、弹链随余弹变短
  const glaive = await gunModel('glaive');
  glaive.anim({ sinceShot: 0, bladeOut: true }, 1 / 60, 0);
  assert.equal(glaive.parts.blade.visible, false);
  glaive.anim({ sinceShot: 1, bladeOut: false }, 1 / 60, 0);
  assert.equal(glaive.parts.blade.visible, true);
  const sun = await gunModel('sunchaser');
  sun.anim({ sinceShot: 0, heat: 0, overdrive: false }, 1 / 60, 0);
  const closed = Math.abs(sun.parts.finR.rotation.z);
  // 散热片是弹簧带着掀开的：给它几帧（细节的用例在文件末尾逐日机铳那一节）
  for (let i = 0; i < 20; i++) sun.anim({ sinceShot: 1, heat: 1, overdrive: true }, 1 / 60, i / 60);
  assert.ok(Math.abs(sun.parts.finR.rotation.z) > closed + 0.3 && sun.parts.finL.rotation.z === -sun.parts.finR.rotation.z, '散热片左右对称张开');
});

test('秒伤口径：裸单体持续秒伤（含换弹，和 Unity 的 18 把同一个公式）落在 63–86，描述里的秒伤 = WeaponDefs.mechanismDps（不含换弹的理论值）', async () => {
  const D = await load('weapons/Describe.ts');
  const { rampRateMult } = await load('weapons/arsenal/SunRamp.ts');
  const dps = id => resolve(gun(id)).dps;
  const inBand = (v, what) => assert.ok(v >= 63 - 1e-6 && v <= 86 + 0.05, `${what} = ${v.toFixed(2)}，要在 63–86`);
  /** 持续秒伤（docs/arsenal-expansion.md 第 6 节）：每发伤害 × 弹匣 ÷ (弹匣 ÷ 每秒发数 + 换弹) */
  const sustained = (d, perShot = d.damage) => (perShot * d.mag) / (d.mag / d.fireRate + d.reloadTime);
  // 这个带是从现有的枪来的：同一公式下蚀蛊灯约 63（带底）、雷弧约 66、左轮约 78；新枪用不含换弹的数去比会系统性偏弱
  near(sustained(def('lantern')), 62.9, '蚀蛊灯', 0.05);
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
  // 爆竹钉铳：盯着一个打（每枚都算连环倍率）在带内，卡面显示的也是它；零散命中（不连环）单体吃亏、但不至于掉到一半以下
  const c = def('firecracker');
  const loose = c.damage + c.cracker.damage, chained = c.damage + c.cracker.damage * c.cracker.stackMult;
  near(dps('firecracker'), chained * c.fireRate, 'firecracker');
  inBand(sustained(c, chained), '爆竹钉铳连环爆');
  assert.ok(sustained(c, loose) >= 50 && sustained(c, loose) < sustained(c, chained), `爆竹钉铳零散命中 ${sustained(c, loose).toFixed(1)}`);
  // 一匣打完之前叠不满的话「盯着一个打」就不成立：射速 × 引线 ≥ 叠层数
  assert.ok(c.fireRate * c.cracker.fuse >= c.cracker.stack, '持续射击能在第一枚炸之前叠满');
  // 逐日机铳：显示满热过载；从冷枪按住打空一匣再换弹（最吃亏的一轮）在带内，连着打下一匣（换弹只掉一部分热度）更高、也在带内
  const s = def('sunchaser');
  near(dps('sunchaser'), s.damage * s.fireRate * s.ramp.maxRate * s.ramp.overdrive.damageMult, 'sunchaser', 1e-6);
  let heat = 0;
  const dt = 1 / 600;
  /** 按住打空一匣再换弹：返回这一轮的持续秒伤 */
  const cycle = () => {
    let t = 0, shots = 0, dealt = 0, cd = 0;
    while (shots < s.mag) {
      t += dt;
      heat = Math.min(1, heat + dt / s.ramp.time);
      cd -= dt;
      if (cd <= 0) { cd += 1 / (s.fireRate * rampRateMult(s.ramp, heat)); shots++; dealt += s.damage * (heat >= 1 ? s.ramp.overdrive.damageMult : 1); }
    }
    heat = Math.max(0, heat - s.ramp.reloadCoolRate * s.reloadTime);
    return dealt / (t + s.reloadTime);
  };
  const first = cycle(), next = cycle();
  inBand(first, '逐日机铳从冷枪打空一匣（含换弹）');
  inBand(next, '逐日机铳连着打的下一匣（含换弹）');
  assert.ok(next > first, '换弹不清热度：下一匣起步更热');
  assert.ok(s.damage * s.fireRate < 63, '冷枪明显弱于其他枪（要烧起来才值）');
  // mechanismDps 对 Unity 的 18 把是恒等
  for (const d of W.WEAPON_DEFS.slice(0, -4)) assert.equal(W.mechanismDps(d, 123.4, 1.6, 7), 123.4, d.id);
  // 描述：每把都把机制写给玩家看
  const stat = (id, label) => { const inst = gun(id); return D.describeWeapon(inst, resolve(inst)).stats.find(x => x.label === label)?.value ?? null; };
  assert.equal(stat('arcchain', '连跳'), '4 次，每跳 ×0.7（12 米内）');
  assert.equal(stat('arcchain', '秒伤'), '约 99');
  assert.equal(stat('glaive', '伤害'), '28 ×2（去 / 回）');
  assert.equal(stat('glaive', '穿透'), '全部');
  assert.equal(stat('glaive', '回旋'), '飞出 24 米折返，接住返还 1 发');
  assert.equal(stat('firecracker', '伤害'), '5 + 爆炸 8');
  assert.equal(stat('firecracker', '爆炸范围'), '2.2 米');
  assert.equal(stat('firecracker', '引线'), '0.9 秒；叠 5 枚连环爆 ×1.5');
  assert.equal(stat('sunchaser', '射速'), '7.0 → 13.3 发/秒');
  assert.equal(stat('sunchaser', '秒伤'), '约 50 → 110（过载）');
  assert.equal(stat('sunchaser', '穿透'), '0（过载 +1）');
  assert.equal(stat('sunchaser', '过载'), '2.2 秒升满；伤害 ×1.15');
  // 品质放大爆炸伤害（爆炸 = 定义 × 本武器伤害倍率）
  const epic = gun('firecracker', { rarity: 3 });
  assert.equal(D.describeWeapon(epic, resolve(epic)).stats.find(x => x.label === '伤害').value, '8 + 爆炸 13');
  // Unity 的枪没有这些行
  const smg = gun('smg');
  for (const label of ['连跳', '回旋', '引线', '过载']) assert.equal(D.describeWeapon(smg, resolve(smg)).stats.find(x => x.label === label), undefined, label);
});

test('词条准入与归一化：回雪环刃不出弹匣 / 换弹 / 备弹 / 回填类词条和「终焉」「无尽」；回旋 / 升温计入每秒命中数', async () => {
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
  // 另外三把照常靠弹匣过日子
  for (const id of ['arcchain', 'firecracker', 'sunchaser']) {
    for (const k of ['mag', 'reload', 'reserve', 'killRefill']) assert.ok(pool(id).includes(k), `${id} 可抽 ${k}`);
    assert.ok(legends(id).includes('lg_last') && legends(id).includes('lg_endless'), `${id} 可抽终焉 / 无尽`);
  }
  assert.ok(pool('arcchain').includes('rxnRefill') && pool('firecracker').includes('rxnRefill'));
  // 真抽：传说品质抽上千把，一条废词条都不出
  const banned = new Set([...dead, 'lg_last', 'lg_endless']);
  const rng = new Rng(11);
  for (let i = 0; i < 1200; i++) for (const a of A.rollAffixes(def('glaive'), 4, ['none', 'fire', 'shock', 'corrode'][i % 4], rng)) assert.ok(!banned.has(a.id), `抽到了 ${a.id}`);

  // 每秒命中数的口径同 mechanismDps：回旋去 + 回各中一次 ×2，升温按满热射速；Unity 的 18 把原样
  near(W.mechanismHitRate(def('glaive'), 1.5), 3);
  near(W.mechanismHitRate(def('sunchaser'), 7), 7 * def('sunchaser').ramp.maxRate);
  for (const id of ['arcchain', 'firecracker']) assert.equal(W.mechanismHitRate(def(id), 4.2), 4.2, `${id}：跳弹 / 引线爆炸是衍生伤害，不触发命中类词条`);
  for (const d of W.WEAPON_DEFS.slice(0, -4)) assert.equal(W.mechanismHitRate(d, 12.3), 12.3, d.id);
  // 「万象」：每目标每元素约 1.6 次 / 秒——环刃 53%（不再顶到 75% 的上限、一掷挂齐三种），逐日机铳按满热 13.3 发 / 秒算
  const prism = id => A.LEGENDARIES.find(l => l.id === 'lg_prism').value(def(id));
  near(prism('glaive'), 1.6 / 3);
  near(prism('sunchaser'), 1.6 / 13.3);
  near(prism('arcchain'), 1.6 / 3.2);
  near(prism('firecracker'), 1.6 / 6);
  // 副元素（原始值 × 稀有度 × 3.5 ÷ 每秒命中数，取整到 1%）：环刃、逐日机铳都按修正后的每秒命中数
  const subRange = { glaive: 3, sunchaser: 13.3, arcchain: 3.2, firecracker: 6 };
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

test('判定函数：四把各归一个模块，Unity 的 18 把一把都不归；火焰锥不会误截新枪', async () => {
  const A = await load('weapons/arsenal/ArcChain.ts');
  const G = await load('weapons/arsenal/GlaiveReturn.ts');
  const F = await load('weapons/arsenal/Firecracker.ts');
  const S = await load('weapons/arsenal/SunRamp.ts');
  const { flameConeHandles } = await load('weapons/FlameCone.ts');
  const { Arsenal } = await load('weapons/arsenal/Arsenal.ts');
  const arsenal = new Arsenal({}, fakeHost());
  const owner = d => [A.arcChainHandles(d), G.glaiveHandles(d), F.firecrackerHandles(d), S.sunRampHandles(d)];
  assert.deepEqual(owner(def('arcchain')), [true, false, false, false]);
  assert.deepEqual(owner(def('glaive')), [false, true, false, false]);
  assert.deepEqual(owner(def('firecracker')), [false, false, true, false]);
  assert.deepEqual(owner(def('sunchaser')), [false, false, false, true]);
  for (const d of W.WEAPON_DEFS) {
    const mine = GUNS.includes(d.id);
    assert.equal(arsenal.handles(d), mine, d.id);
    assert.equal(owner(d).filter(Boolean).length, mine ? 1 : 0, d.id);
    if (mine) assert.equal(flameConeHandles(d), false, `${d.id} 不该被火焰锥截走`);
  }
  for (const f of [A.arcChainHandles, G.glaiveHandles, F.firecrackerHandles, S.sunRampHandles]) {
    assert.equal(f(null), false);
    assert.equal(f(undefined), false);
  }
  assert.equal(arsenal.handles(null), false);
});

test('纯函数：连跳衰减 / 延迟、架上环刃、爆竹伤害 / 引线、升温曲线', async () => {
  const A = await load('weapons/arsenal/ArcChain.ts');
  const G = await load('weapons/arsenal/GlaiveReturn.ts');
  const F = await load('weapons/arsenal/Firecracker.ts');
  const S = await load('weapons/arsenal/SunRamp.ts');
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
  // 爆竹钉铳：爆炸伤害随本武器伤害倍率；连环 ×1.5；引线越短越急；第 5 枚触发连环
  const cr = def('firecracker').cracker;
  near(F.crackerBlast(cr, 1, false), 8);
  near(F.crackerBlast(cr, 1.6, true), 8 * 1.6 * 1.5);
  near(F.fuseUrgency(0.9, 0.9), 0);
  near(F.fuseUrgency(0, 0.9), 1);
  assert.ok(F.fuseUrgency(0.3, 0.9) > F.fuseUrgency(0.6, 0.9));
  assert.deepEqual([3, 4, 5].map(n => F.reachesStack(cr, n)), [false, true, true]);
  // 逐日机铳：射速倍率 1 → 1.9；按住 2.2 秒烧满；停火 0.5 秒后快速回落；换弹只慢慢掉
  const ramp = def('sunchaser').ramp;
  near(S.rampRateMult(ramp, 0), 1);
  near(S.rampRateMult(ramp, 0.5), 1.45);
  near(S.rampRateMult(ramp, 7), 1.9, '热度钳在 1');
  let heat = 0;
  for (let i = 0; i < 132; i++) heat = S.rampStep(ramp, heat, 1 / 60, true, 0, false);
  near(heat, 1, '按住 2.2 秒烧满', 1e-6);
  assert.equal(S.rampStep(ramp, 1, 1 / 60, false, 0.3, false), 1, '停火不到 0.5 秒：不掉');
  near(S.rampStep(ramp, 1, 0.1, false, 0.6, false), 1 - 0.1 * ramp.coolRate, '停火超过 0.5 秒：快速回落');
  near(S.rampStep(ramp, 1, 0.1, false, 0.1, true), 1 - 0.1 * ramp.reloadCoolRate, '换弹：只慢慢掉');
  assert.equal(S.rampStep(ramp, 0.02, 1, false, 9, false), 0, '不会掉到负数');
  assert.equal(S.rampStep(ramp, 0.4, 0, true, 0, false), 0.4, 'dt = 0（暂停）不变');
});

test('Arsenal 分派：每把枪的一发交给自己的模块，弹道走宿主（ArsenalHost）', async () => {
  const { Arsenal, HEAT_LABEL } = await load('weapons/arsenal/Arsenal.ts');
  let active = null;
  const host = fakeHost({ active: () => active });
  // 逐日机铳过载那一发要出日芒、叠一声脆响，所以这份公用的也带上 audio / fx / player（sunCtx 在文件末尾逐日机铳那一节）
  const arsenal = new Arsenal(sunCtx().ctx, host);
  const last = () => host.calls.at(-1);

  // 不归它管的枪：什么都不做
  assert.equal(arsenal.emit(shotOf(gun('rifle'))), false);
  assert.equal(host.calls.length, 0);

  // 连珠雷铳：普通命中扫描 + 命中回调。开火要出声、出枪口电火，所以单独给它一份带 audio / fx / player 的 ctx（arcCtx 在文件末尾连珠雷铳那一节）；
  // 命中回调只排队、不结算（连跳本身的用例也在那一节）
  {
    const arcHost = fakeHost();
    const stub = arcCtx();
    const own = new Arsenal(stub.ctx, arcHost);
    assert.equal(own.emit(shotOf(gun('arcchain'))), true);
    const call = arcHost.calls.at(-1);
    assert.deepEqual([call.kind, call.mods, call.tracerScale, typeof call.onHit], ['hitscan', null, 1, 'function']);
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

  // 爆竹钉铳：普通投射物 + 黏附回调。出膛要出声、出枪口火星，钉住 / 炸开要出特效和结算，所以也单独给它一份带 audio / fx / player / combat 的 ctx
  // （crackerCtx 在文件末尾爆竹钉铳那一节，引线 / 连环 / 就地炸的用例也在那一节）；黏附回调只入队、不结算
  {
    const cHost = fakeHost();
    const stub = crackerCtx();
    const own = new Arsenal(stub.ctx, cHost);
    assert.equal(own.emit(shotOf(gun('firecracker'))), true);
    const call = cHost.calls.at(-1);
    assert.deepEqual([call.kind, typeof call.extra.onStick], ['projectile', 'function']);
    assert.doesNotThrow(() => call.extra.onStick(new THREE.Vector3(0, 1, -5), fakeEnemy(0, 0, -5), new THREE.Vector3(0, 0, -1), null));
    assert.doesNotThrow(() => call.extra.onStick(new THREE.Vector3(0, 1, -9), null, new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 0, 1)));
    assert.deepEqual([own.cracker.stuck, stub.explosions.length], [2, 0]);
    own.update(1, null);
    assert.deepEqual([own.cracker.stuck, stub.explosions.length], [0, 2], '手上不是这把枪（frame = null）也照样到时炸');
    call.extra.onStick(new THREE.Vector3(0, 1, -9), null, new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 0, 1));
    own.clear();
    own.update(2, null);
    assert.deepEqual([own.cracker.stuck, stub.explosions.length], [0, 2], '换关：挂着的全部作废，不炸');
  }

  // 逐日机铳：冷枪是普通命中扫描；过载时 +1 穿透、×1.15 伤害、曳光加粗
  const sun = gun('sunchaser');
  const d = def('sunchaser');
  arsenal.sun.heat = 0;
  assert.equal(arsenal.emit(shotOf(sun, { mult: 2 })), true);
  assert.deepEqual([last().kind, last().mods, last().tracerScale, last().shot.mult], ['hitscan', null, 1, 2]);
  assert.deepEqual([arsenal.rateMult(d), arsenal.pitchMult(d), arsenal.gauge(d), arsenal.gaugeLabel(d)], [1, 1, 0, HEAT_LABEL]);
  arsenal.sun.heat = 1;
  arsenal.emit(shotOf(sun, { mult: 2 }));
  assert.equal(last().mods.pierceBonus, 1);
  near(last().shot.mult, 2 * 1.15);
  assert.equal(last().tracerScale, d.ramp.overdrive.tracerMult);
  // 过载的曳光加粗但不进「重枪」那一档（曳光 ≥ 0.027 特效每发都掀地上的尘：过载一秒十三发，脚前会攒成尘雾）
  assert.ok(d.ramp.overdrive.tracerMult > 1.3 && d.tracerWidth * d.ramp.overdrive.tracerMult < 0.027 && d.tracerWidth >= 0.016);
  near(arsenal.rateMult(d), 1.9);
  assert.ok(arsenal.pitchMult(d) > 1);
  assert.equal(arsenal.gauge(d), 1);
  // 别的枪没有计量、不变速
  for (const id of ['rifle', 'arcchain', 'glaive', 'firecracker']) assert.deepEqual([arsenal.rateMult(def(id)), arsenal.pitchMult(def(id)), arsenal.gauge(def(id)), arsenal.gaugeLabel(def(id))], [1, 1, 0, undefined], id);

  // 第一人称状态
  const s = {};
  arsenal.writeView(s, d, gun('sunchaser', { mag: 35 }), 70);
  assert.deepEqual(s, { ammoFrac: 0.5, heat: 1, overdrive: true, bladeOut: false, sinceCatch: 99 });
  arsenal.glaive.sinceThrow = 0;
  arsenal.writeView(s, def('glaive'), gun('glaive', { mag: 3 }), 4);
  assert.deepEqual([s.ammoFrac, s.heat, s.overdrive, s.bladeOut], [0.75, 0, false, true], '刚掷出：架上空着');
  arsenal.update(0.5, null);
  arsenal.writeView(s, def('glaive'), gun('glaive', { mag: 3 }), 4);
  assert.equal(s.bladeOut, false, '下一枚转上来了');
  arsenal.writeView(s, def('glaive'), gun('glaive', { mag: 0 }), 4);
  assert.equal(s.bladeOut, true, '弹匣空：架上一直空着');
  arsenal.writeView(s, def('rifle'), gun('rifle', { mag: 30 }), 30);
  assert.deepEqual(s, { ammoFrac: 1, heat: 0, overdrive: false, bladeOut: false, sinceCatch: 99 });

  // 切枪清热度；换关全清
  arsenal.stop();
  assert.equal(arsenal.sun.heat, 0);
  arsenal.sun.heat = 0.7;
  assert.doesNotThrow(() => { arsenal.pause(); arsenal.update(1 / 60, null); arsenal.clear(); });
  assert.equal(arsenal.sun.heat, 0);
  assert.equal(arsenal.glaive.sinceThrow, 99);
});

// ───────────── 接线：WeaponSystem / ProjectileSystem ─────────────

test('WeaponSystem 的钩子都在：分派链、射速倍率、三个出口、收尾、HUD 计量、第一人称状态', () => {
  const ws = src('weapons/WeaponSystem.ts');
  assert.match(ws, /import \{ Arsenal \} from '\.\/arsenal\/Arsenal';/);
  // 分派链：火焰锥之后、齐射 / 投射物 / 命中扫描之前
  assert.match(ws, /this\.flame\.emit\([^)]*\);\s*\} else if \(this\.arsenal\.handles\(def\)\) \{[\s\S]{0,200}this\.arsenal\.emit\(\{ inst, R, element: el, spread: this\.spreadNow, mult, forceCrit, consumed \}\);\s*\} else if \(volley\) \{/);
  assert.match(ws, /const gap = fireInterval\(rate \* this\.arsenal\.rateMult\(R\.def\)\);/, '全自动的间隔吃升温倍率');
  assert.equal([...ws.matchAll(/this\.arsenal\.update\(dt, /g)].length, 3, 'update 的三个出口（常规 / 碎刃 / 空手）都要推进，漏一个特效就冻在半空');
  assert.match(ws, /this\.arsenal\.update\(dt, frame\);/);
  assert.equal([...ws.matchAll(/this\.arsenal\.update\(dt, null\);/g)].length, 2);
  assert.match(ws, /private stopActions\(\): void \{[\s\S]*?this\.arsenal\.stop\(\);[\s\S]*?\n  \}/);
  assert.match(ws, /this\.rail\.clear\(\);\s*this\.arsenal\.clear\(\);/);
  assert.match(ws, /if \(to !== 'playing'\) \{\s*this\.resetCharge\(\);\s*this\.arsenal\.pause\(\);/);
  assert.match(ws, /get chargeProgress\(\): number \{\s*if \(this\.charging\) return this\.charge;[\s\S]{0,120}this\.arsenal\.gauge\(/);
  assert.match(ws, /this\.arsenal\.writeView\(s, getWeaponDef\(shown\.defId\), shown, this\.resolve\(shown\)\.magCap\);/);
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
  for (const f of ['Arsenal', 'ArcChain', 'GlaiveReturn', 'Firecracker', 'SunRamp', 'shared']) {
    const runtime = [...src(`weapons/arsenal/${f}.ts`).matchAll(/^import (?!type )[^\n]*from '([^']+)'/gm)].map(m => m[1]);
    for (const spec of runtime) assert.match(spec, /^(three|\.\.\/\.\.\/core\/(types|math)|\.\.\/\.\.\/fx\/extras|\.\/\w+)$/, `arsenal/${f}.ts 运行时 import '${spec}'`);
  }
});

test('拿在手上真的能开火：四把枪各打一轮，弹药 / 事件 / 枪声 / 弹道都对，不崩', async () => {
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
    assert.equal(h.ws.gaugeLabel, undefined);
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
  // 爆竹钉铳：全自动，直击弹带黏附回调，弹体本身不爆炸
  {
    const h = await weaponRig();
    const w = h.equip('firecracker');
    h.hold(1);
    const n = h.fired();
    assert.ok(n >= 6 && n <= 7, `一秒 6 发左右，实际 ${n}`);
    assert.equal(h.spawned.length, n);
    assert.equal(w.mag, def('firecracker').mag - n);
    const p = h.spawned[0];
    assert.deepEqual([p.visual, p.explosionRadius, p.pierceAll, p.returnAfter, p.element], ['cracker', undefined, undefined, undefined, 'fire']);
    assert.deepEqual([p.damage.base, p.damage.element, p.damage.weaponUid], [5, 'fire', w.uid]);
    assert.equal(typeof p.onStick, 'function');
    assert.equal(p.color, T.ELEMENT_COLORS.fire);
  }
  // 逐日机铳：全自动命中扫描；热度给 HUD 当计量、给第一人称当状态；过载时更快、更疼、多穿一个
  {
    const h = await weaponRig();
    const a = fakeEnemy(0, 0, -8), b = fakeEnemy(0, 0, -12);
    h.enemies.push(a, b);
    const w = h.equip('sunchaser');
    h.hold(0.5);
    const cold = h.fired();
    assert.ok(cold >= 3, `按住半秒至少 3 发，实际 ${cold}`);
    assert.equal(w.mag, def('sunchaser').mag - cold);
    assert.equal(h.spawned.length, 0);
    assert.ok(a.hits.length >= cold && a.hits[0].base > 0);
    // 过载（直接把热度写满：升温本身由 SunRamp.update 管）
    h.idle(2);
    const before = h.fired(), hitsB = b.hits.length;
    h.ws.arsenal.sun.heat = 1;
    h.keys.add('fire'); h.pressed.add('fire');
    h.frame();
    h.ws.arsenal.sun.heat = 1;
    assert.equal(h.ws.chargeProgress, 1, '热度满 = 计量满（准星环转金）');
    assert.equal(h.ws.gaugeLabel, '热度');
    assert.deepEqual([h.vm.state.heat, h.vm.state.overdrive], [1, true]);
    for (let i = 0; i < 59; i++) { h.ws.arsenal.sun.heat = 1; h.frame(); }
    h.keys.delete('fire');
    const hot = h.fired() - before;
    assert.ok(hot >= 12 && hot <= 14, `过载一秒 13 发左右（7 × 1.9），实际 ${hot}`);
    assert.ok(b.hits.length - hitsB >= hot, '过载每发多穿透一个：后排也中');
    const od = a.hits.at(-1);
    near(od.base, def('sunchaser').damage * 1.15, '过载伤害 ×1.15', 1e-6);
    // 换一把别的枪：计量归零
    h.equip('rifle');
    assert.equal(h.ws.chargeProgress, 0);
    assert.equal(h.ws.gaugeLabel, undefined);
  }
});

test('调试开局武器：?debug&weapon=<id>[:品质][,<id2>[:品质]] 的解析与装填', async () => {
  const { parseDebugWeapons } = await load('weapons/arsenal/DebugLoadout.ts');
  assert.deepEqual(parseDebugWeapons(null), []);
  assert.deepEqual(parseDebugWeapons(''), []);
  assert.deepEqual(parseDebugWeapons('arcchain'), [{ defId: 'arcchain', rarity: 0 }]);
  assert.deepEqual(parseDebugWeapons('glaive:4,sunchaser:2'), [{ defId: 'glaive', rarity: 4 }, { defId: 'sunchaser', rarity: 2 }]);
  assert.deepEqual(parseDebugWeapons(' firecracker : 3 '.replace(/ : /, ':')), [{ defId: 'firecracker', rarity: 3 }]);
  assert.deepEqual(parseDebugWeapons('arcchain:9,glaive:x,sunchaser:-1'), [{ defId: 'arcchain', rarity: 0 }, { defId: 'glaive', rarity: 0 }], '品质不合法按 0；最多两把');
  const unknown = [];
  assert.deepEqual(parseDebugWeapons('nope,,rifle:1,also_nope', unknown), [{ defId: 'rifle', rarity: 1 }]);
  assert.deepEqual(unknown, ['nope', 'also_nope']);
  // 只在 ?debug 下读这个参数
  const game = src('core/Game.ts');
  const debug = game.slice(game.indexOf('private installDebug('));
  assert.match(debug, /parseDebugWeapons\(new URLSearchParams\(location\.search\)\.get\('weapon'\)/);
  assert.equal([...game.matchAll(/parseDebugWeapons\(/g)].length, 1, '只有 installDebug 里读（?debug 才装）');
  assert.match(game, /if \(this\.debug\) this\.installDebug\(\);/);
  // 装进武器槽
  const h = await weaponRig();
  h.equip('rifle');
  h.ws.debugLoadout([{ defId: 'sunchaser', rarity: 3 }, { defId: 'glaive', rarity: 0 }]);
  assert.deepEqual(h.ws.slots.map(w => [w.defId, w.rarity]), [['sunchaser', 3], ['glaive', 0]]);
  assert.equal(h.ws.active.defId, 'sunchaser');
  assert.equal(h.ws.slots[0].mag, h.ws.magCapacity(h.ws.slots[0]), '弹匣装满');
  assert.ok(h.events.some(([k, p]) => k === 'weapon:switched' && p.weapon === h.ws.slots[0] && p.slot === 0));
  h.ws.debugLoadout([{ defId: 'arcchain', rarity: 2 }]);
  assert.deepEqual(h.ws.slots.map(w => w?.defId ?? null), ['arcchain', null]);
  const before = h.ws.slots[0];
  h.ws.debugLoadout([{ defId: 'no_such_gun', rarity: 1 }]);
  assert.equal(h.ws.slots[0], before, '一把都认不得：不动');
});

test('ProjectileSystem 的新接口：穿透全部、黏附回调（敌人 / 墙）、回旋字段进弹体', async () => {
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
  // 黏附：碰到敌人——直击伤害先结算，再回调（point / dir 是副本），弹体销毁，不穿透
  {
    const r = await projectileRig();
    const a = fakeEnemy(0, 0, -5), b = fakeEnemy(0, 0, -9);
    r.enemies.push(a, b);
    const stuck = [];
    r.fire({ onStick: (point, enemy, dir, normal) => stuck.push({ point, enemy, dir, normal, hitsThen: r.hits.length }) });
    r.step(0.5);
    assert.equal(stuck.length, 1);
    assert.deepEqual([stuck[0].enemy, stuck[0].normal, stuck[0].hitsThen], [a, null, 1]);
    near(stuck[0].point.z, -5, '钉在命中点', 1e-6);
    near(stuck[0].dir.z, -1, '飞行方向');
    assert.equal(r.hits.length, 1, '后面那个没被打到');
    assert.equal(r.proj.count, 0);
  }
  // 黏附：钉在墙上——有法线，没有敌人；到期不回调
  {
    const r = await projectileRig({ wallZ: -6 });
    const stuck = [];
    r.fire({ onStick: (point, enemy, dir, normal) => stuck.push({ point, enemy, dir, normal }) });
    r.step(0.5);
    assert.equal(stuck.length, 1);
    assert.equal(stuck[0].enemy, null);
    assert.deepEqual(stuck[0].normal.toArray(), [0, 0, 1]);
    near(stuck[0].point.z, -6, '钉在墙面上', 1e-6);
    assert.equal(r.proj.count, 0);
    const far = await projectileRig();
    const none = [];
    far.fire({ lifetime: 0.2, onStick: () => none.push(1) });
    far.step(0.5);
    assert.deepEqual([none.length, far.proj.count], [0, 0], '飞到寿命尽了：不回调');
  }
  // 敌方弹体不认这些
  {
    const r = await projectileRig();
    const stuck = [];
    r.proj.spawn({ owner: 'enemy', position: new THREE.Vector3(0, 1.4, -20), velocity: new THREE.Vector3(0, 0, 30), radius: 0.1, lifetime: 2, enemyDamage: 5, color: 0xff0000,
      pierceAll: true, returnAfter: 5, onStick: () => stuck.push(1), onCatch: () => stuck.push(2), onTurn: () => stuck.push(3) });
    r.ctx.combat.damagePlayer = () => 5;
    r.step(1.5);
    assert.equal(stuck.length, 0);
  }
  // 回旋的字段和回调已经进了弹体（折返 / 飞回 / 接住的飞行逻辑在 Projectiles.step 里，回雪环刃那一路实现后在这里补用例）
  const p = src('combat/Projectiles.ts');
  for (const k of ['pierceAll', 'returnAfter', 'returnSpeedMult', 'catchRadius', 'returning', 'travelled', 'onTurn', 'onCatch', 'onStick']) {
    assert.match(p, new RegExp(`\\n  ${k}: `), `Projectile.${k}`);
    assert.match(p, new RegExp(`p\\.${k} = `), `spawn 里重置 p.${k}（对象池复用，漏了会带着上一发的状态）`);
  }
  for (const k of ['onTurn', 'onCatch', 'onStick']) assert.match(p, new RegExp(`p\\.${k} = null;`), `kill 里清掉 ${k}`);
  // Firing 把定义里的参数透传给弹体，机制模块的回调经 extra 并进去
  const firing = src('weapons/Firing.ts');
  assert.match(firing, /pierceAll: p\.pierceAll \? true : undefined,\s*returnAfter: p\.returnAfter > 0 \? p\.returnAfter : undefined,/);
  assert.match(firing, /if \(extra\) Object\.assign\(spec, extra\);\s*ctx\.projectiles\.spawn\(spec\);/);
  assert.match(firing, /const res = ctx\.combat\.damageEnemy\(enemy, req\);\s*this\.onEnemyHit\?\.\(enemy, req, res\);/);
});

test('特效入口：IFxExtras 的四组可选方法都由 FxSystem 转发到 src/fx/guns/，fxLab 各留一个动作', () => {
  const extras = src('fx/extras.ts');
  const fx = src('fx/Fx.ts');
  const lab = src('dev/fxLab.ts');
  const groups = {
    ArcChainFx: ['arcFx', ['chainMuzzle', 'chainHop', 'chainEnd'], 'arcchain', 'arcChainLab'],
    GlaiveFx: ['glaiveFx', ['glaiveWake', 'glaiveHit', 'glaiveTurn', 'glaiveCatch'], 'glaive', 'glaiveLab'],
    FirecrackerFx: ['crackerFx', ['crackerShot', 'crackerStick', 'crackerNail', 'crackerFuse', 'crackerPop'], 'firecracker', 'firecrackerLab'],
    SunchaserFx: ['sunFx', ['sunHeat', 'sunOverdrive', 'sunHit', 'sunVent'], 'sunchaser', 'sunchaserLab'],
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
  // IFx（全游戏契约，几十个测试手写桩）没有加新的必选方法
  const ifx = src('core/types.ts').match(/export interface IFx extends System \{([\s\S]*?)\n\}/)[1];
  assert.deepEqual([...ifx.matchAll(/^  (\w+)\(/gm)].map(m => m[1]),
    ['impact', 'enemyHit', 'tracer', 'explosion', 'damageNumber', 'burst', 'ring', 'groundWarning', 'beam', 'lightning', 'shake', 'spawnEffect', 'deathEffect']);
  // 没有新增 SfxId 之外的事：这四把枪不许引用提取资产
  for (const f of ['weapons/arsenal/Arsenal.ts', 'weapons/arsenal/ArcChain.ts', 'weapons/arsenal/GlaiveReturn.ts', 'weapons/arsenal/Firecracker.ts', 'weapons/arsenal/SunRamp.ts',
    'fx/guns/ArcChainFx.ts', 'fx/guns/GlaiveFx.ts', 'fx/guns/FirecrackerFx.ts', 'fx/guns/SunchaserFx.ts']) {
    assert.doesNotMatch(src(f), /gunfire-original|OriginalWeaponLibrary|SK_Weapon_Gunfire/, f);
  }
});

// ───────────── 各把枪的机制用例 ─────────────
// 做完自己那把枪后，把用例加在自己那一节的「起」「止」两行之间；别动别的小节和这些标记行（四路并行改这个文件，靠它们分开）。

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
    h.equip('rifle');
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
    s.state.hand = gun('rifle');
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
  const a = gun('glaive'), b = gun('glaive'), rifle = gun('rifle');
  for (const w of [a, b]) host.heldMap.set(w.uid, w);
  assert.deepEqual([g.airborne(a.uid), arsenal.awaiting(a, def('glaive'))], [0, false]);
  arsenal.emit(shotOf(a));
  const first = host.calls.at(-1).extra;
  arsenal.update(0.3, null);
  arsenal.emit(shotOf(a));
  arsenal.emit(shotOf(b));
  assert.deepEqual([g.airborne(a.uid), g.airborne(b.uid), g.airborne(rifle.uid)], [2, 1, 0]);
  assert.deepEqual([arsenal.awaiting(a, def('glaive')), arsenal.awaiting(b, def('glaive')), arsenal.awaiting(rifle, def('rifle'))], [true, true, false]);
  assert.equal(arsenal.awaiting(a, def('rifle')), false, '按定义判：别的枪不等');
  // 接住一枚：销掉这把枪最早掷的那一条
  first.onCatch(new THREE.Vector3());
  assert.deepEqual([g.airborne(a.uid), g.airborne(b.uid)], [1, 1]);
  // 暂停不走；到时作废（没接住的——回程超时、玩家倒下被回收——不会一直挡着自动换弹）
  arsenal.update(0, null);
  arsenal.update(G.glaiveOutLife(p) - 0.01, null);
  assert.deepEqual([g.airborne(a.uid), g.airborne(b.uid)], [1, 1]);
  arsenal.update(0.02, null);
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

// ══ 爆竹钉铳（firecracker）· 起 ══

/**
 * 爆竹钉铳用的最小 ctx：记账的 audio / fx（向量参数存副本：玩法侧传的是复用的临时量）、准星朝 −Z 的玩家（眼睛在 (0, 1.6, 0)）、
 * 只记账的 combat.explode（o.onExplode 可以在结算途中插一脚：换关、杀敌、再钉一枚…）。
 * o.bareFx = true：特效系统是不认识 IFxExtras 的桩（fxExtras(ctx) 返回 null）
 */
function crackerCtx(o = {}) {
  const explosions = [], audio = [], fxCalls = [], shakes = [];
  const copy = a => (a?.isVector3 ? a.clone() : a);
  const rec = name => (...args) => { fxCalls.push([name, args.map(copy)]); };
  const fx = o.bareFx
    ? { shake: (k, t) => shakes.push([k, t]) }
    : {
      seal() {}, flameBurst() {}, shake: (k, t) => shakes.push([k, t]),
      crackerShot: rec('crackerShot'), crackerStick: rec('crackerStick'), crackerNail: rec('crackerNail'), crackerFuse: rec('crackerFuse'), crackerPop: rec('crackerPop'),
    };
  const ctx = {
    fx, audio: { play: (id, opts) => audio.push([id, opts ? { ...opts, position: copy(opts.position) } : {}]) },
    player: { eye: new THREE.Vector3(0, 1.6, 0), getAimDirection: out => out.set(0, 0, -1) },
    combat: {
      explode: (center, radius, req, opts) => {
        const e = { center: center.clone(), radius, req, opts };
        explosions.push(e);
        return o.onExplode?.(e) ?? 0;
      },
    },
  };
  return { ctx, explosions, audio, fxCalls, shakes, fxOf: name => fxCalls.filter(call => call[0] === name).map(call => call[1]) };
}

/**
 * 真的 Firecracker + crackerCtx + 记账的宿主。nail(enemy, { point, dir, normal, shot }) 打一发并让它钉住
 * （enemy = null 钉在墙上：缺省钉在 z = −6 的墙面、法线朝 +Z；钉在敌人身上缺省在胸口朝着玩家的那一面）；run(秒) 按 1/60 秒推进
 */
async function crackerRig(o = {}) {
  const F = await load('weapons/arsenal/Firecracker.ts');
  const stub = crackerCtx(o);
  const host = fakeHost();
  const cracker = new F.Firecracker(stub.ctx, host);
  const inst = gun('firecracker', o.inst);
  const nail = (enemy, s = {}) => {
    cracker.emit(shotOf(inst, s.shot));
    const { onStick } = host.calls.at(-1).extra;
    const point = s.point ?? (enemy ? enemy.position.clone().add(new THREE.Vector3(0, 1, 0.5)) : new THREE.Vector3(0, 1, -6));
    onStick(point.clone(), enemy, (s.dir ?? new THREE.Vector3(0, 0, -1)).clone().normalize(), enemy ? null : (s.normal ?? new THREE.Vector3(0, 0, 1)).clone());
  };
  const run = (seconds, dt = 1 / 60) => { for (let i = 0, n = Math.round(seconds / dt); i < n; i++) cracker.update(dt); };
  return { F, cracker, host, inst, nail, run, ...stub };
}

test('爆竹钉铳·纯函数：引线火星间隔、连环错开、上限、脆响音高、屏震、颜色、朝向角、爆心收进胶囊（含边界）', async () => {
  const F = await load('weapons/arsenal/Firecracker.ts');
  const cr = def('firecracker').cracker;
  const K = F.FIRECRACKER;
  // 引线火星：越急越密；越界 / 非法值按最急算
  near(F.fuseTickGap(0), K.FuseTick);
  near(F.fuseTickGap(1), K.FuseTickMin);
  assert.ok(F.fuseTickGap(0.5) < F.fuseTickGap(0.2) && F.fuseTickGap(0.5) > F.fuseTickGap(0.9));
  assert.deepEqual([F.fuseTickGap(-3), F.fuseTickGap(7), F.fuseTickGap(NaN)], [K.FuseTick, K.FuseTickMin, K.FuseTickMin]);
  // 引线急迫程度的边界：引线长度不合法时当成「马上炸」
  assert.deepEqual([F.fuseUrgency(0.5, 0), F.fuseUrgency(0.5, NaN), F.fuseUrgency(5, 0.9), F.fuseUrgency(-1, 0.9)], [1, 1, 0, 1]);
  // 连环：第一枚立刻，之后每枚错开 60 ms；叠层数不合法时一枚就算叠满
  assert.deepEqual([0, 1, 4].map(i => F.chainFuse(cr, i)), [0, 0.06, 0.24]);
  assert.deepEqual([F.chainFuse(cr, -2), F.chainFuse({ ...cr, stagger: -1 }, 3)], [0, 0]);
  assert.deepEqual([F.reachesStack({ ...cr, stack: 0 }, 0), F.reachesStack({ ...cr, stack: 1 }, 0), F.reachesStack(cr, 0)], [true, true, false]);
  // 场上的上限：照定义，钳在 1..硬上限
  assert.deepEqual([F.crackerCap(cr), F.crackerCap({ ...cr, cap: 0 }), F.crackerCap({ ...cr, cap: 1e9 }), F.crackerCap({ ...cr, cap: NaN }), F.crackerCap({ ...cr, cap: 7.9 })],
    [48, 1, K.HardCap, K.HardCap, 7]);
  // 脆响：零散的固定音高；连环一枚比一枚高，再多也不超过音频的音高上限 3
  assert.equal(F.popPitch(false, 3), K.PopPitch);
  assert.equal(F.popPitch(true, 0), K.PopPitch);
  const pitches = [0, 1, 2, 3, 4].map(i => F.popPitch(true, i));
  for (let i = 1; i < pitches.length; i++) assert.ok(pitches[i] > pitches[i - 1]);
  assert.ok(F.popPitch(true, 999) < 3 && F.popPitch(true, 999) === F.popPitch(true, 8));
  assert.equal(F.popPitch(true, NaN), K.PopPitch);
  // 屏震：贴脸最强、连环更强、按距离衰减到 0；全都很轻（一秒六枚也不糊屏）
  near(F.popShake(0, false), K.Shake);
  near(F.popShake(0, true), K.ShakeChain);
  assert.ok(F.popShake(8, false) < F.popShake(2, false) && F.popShake(8, false) > 0);
  assert.deepEqual([F.popShake(K.ShakeRange, true), F.popShake(99, true), F.popShake(NaN, true)], [0, 0, 0]);
  assert.ok(K.ShakeChain <= 0.1, '连环爆贴脸的屏震也只比开一枪重一点');
  // 颜色：火属性用元素色，物理用定义里的弹体色
  assert.deepEqual([F.crackerColor('fire', 0x123456), F.crackerColor('none', 0x123456), F.crackerColor('none', undefined)], [T.ELEMENT_COLORS.fire, 0x123456, K.Paper]);
  // 朝向角：绕 Y 转多少就是多少（过了 90° 也对——欧拉角的 y 分量在这儿会折回来）；turnY 和 three 的绕 Y 旋转同向
  const Y = new THREE.Vector3(0, 1, 0);
  for (const a of [0, 0.4, 1.5, 2.9, -2.2]) near(F.yawOf(new THREE.Quaternion().setFromAxisAngle(Y, a)), a, `yaw ${a}`, 1e-9);
  const turned = F.turnY(new THREE.Vector3(), new THREE.Vector3(0.3, 1, 0.5), 1.1);
  const want = new THREE.Vector3(0.3, 1, 0.5).applyAxisAngle(Y, 1.1);
  assert.ok(turned.distanceTo(want) < 1e-9);
  const self = new THREE.Vector3(0, 2, 1);
  assert.equal(F.turnY(self, self, Math.PI / 2), self, '可以原地转');
  assert.ok(self.distanceTo(new THREE.Vector3(1, 2, 0)) < 1e-9);
  // 爆心：在胶囊里面的不动；在外面的（头顶、身侧远处）拉回到表面，离轴线正好一个半径
  const foot = new THREE.Vector3(2, 0, -8);
  const inside = F.blastCenter(new THREE.Vector3(), new THREE.Vector3(2.3, 1, -8), foot, 0.5, 1.8);
  assert.deepEqual(inside.toArray(), [2.3, 1, -8]);
  const side = F.blastCenter(new THREE.Vector3(), new THREE.Vector3(3.5, 1, -8), foot, 0.5, 1.8);
  assert.ok(side.distanceTo(new THREE.Vector3(2.5, 1, -8)) < 1e-9);
  const top = F.blastCenter(new THREE.Vector3(), new THREE.Vector3(2, 2.4, -8), foot, 0.5, 1.8);
  assert.ok(top.distanceTo(new THREE.Vector3(2, 1.8, -8)) < 1e-9, '头顶上方：拉到胶囊顶');
  const flat = F.blastCenter(new THREE.Vector3(), new THREE.Vector3(2, 0.2, -7), foot, 0.6, 0.4);
  assert.ok(Number.isFinite(flat.x + flat.y + flat.z) && Math.hypot(flat.x - 2, flat.y - 0.2, flat.z + 8) <= 0.6 + 1e-9, '又矮又胖的（身高小于两个半径）也不出怪数');
  const zero = F.blastCenter(new THREE.Vector3(), new THREE.Vector3(5, 1, 5), foot, NaN, NaN);
  assert.ok(Number.isFinite(zero.x + zero.y + zero.z), '半径 / 身高不合法：收到脚底，不出 NaN');
});

test('爆竹钉铳·钉在敌人身上：跟着走，引线 0.9 秒后炸一次，爆炸是带 weaponUid 的衍生武器伤害', async (t) => {
  // 引线火星的间隔带一点随机抖动（纯视觉，Math.random）：这里钉死成中间值，数火星的次数才稳
  const random = Math.random;
  Math.random = () => 0.5;
  t.after(() => { Math.random = random; });
  const r = await crackerRig();
  const foe = fakeEnemy(0, 0, -8);
  r.nail(foe);
  assert.deepEqual([r.cracker.stuck, r.cracker.countOn(foe), r.explosions.length], [1, 1, 0], '钉住的那一刻只入队，不结算');
  assert.deepEqual([r.fxOf('crackerShot').length, r.fxOf('crackerStick').length, r.fxOf('crackerNail').length], [1, 1, 1]);
  assert.deepEqual(r.fxOf('crackerNail')[0].slice(2), [T.ELEMENT_COLORS.fire, 0, 0], '网格当场出现：火属性色、急迫程度 0、槽号 0');
  assert.ok(r.audio.some(([id, o]) => id === 'burn_tick' && !o.position), '出膛叠一声引线的「嘶」');
  // 跟着敌人走：钉入点 = 敌人位置 + 当初的偏移；钉尾朝着来的方向
  foe.position.set(2, 0, -8);
  r.run(0.3);
  const shown = r.fxOf('crackerNail').at(-1);
  assert.ok(shown[0].distanceTo(new THREE.Vector3(2, 1, -7.5)) < 1e-9);
  assert.ok(shown[1].distanceTo(new THREE.Vector3(0, 0, 1)) < 1e-12);
  near(shown[3], 0.3 / 0.9, '急迫程度随引线走', 0.02);
  // 引线火星：从钉尾冒，越接近爆炸越密
  const early = r.fxOf('crackerFuse').length;
  assert.ok(early >= 2 && early <= 5, `前 0.3 秒 2–5 次火星，实际 ${early}`);
  assert.ok(r.fxOf('crackerFuse')[0][0].distanceTo(new THREE.Vector3(2, 1, -7.5 + r.F.FIRECRACKER.TailLen)) < 1e-9, '火星在钉尾（跟着敌人走）');
  r.run(0.55);
  assert.equal(r.explosions.length, 0, '0.85 秒：还没到');
  const late = r.fxOf('crackerFuse').length - early;
  assert.ok(late / 0.55 > early / 0.3 * 1.3, `后半段火星更密：${early} / 0.3 秒 → ${late} / 0.55 秒`);
  assert.ok(r.audio.filter(([id, o]) => id === 'burn_tick' && o.position).length >= 5, '挂着的引线嘶嘶响（带位置）');
  const hiss = r.audio.filter(([id, o]) => id === 'burn_tick' && o.position).map(([, o]) => o.pitch);
  assert.ok(hiss.at(-1) > hiss[0], '越接近爆炸音高越高');
  r.run(0.1);
  assert.deepEqual([r.explosions.length, r.cracker.stuck, r.cracker.popped, r.cracker.countOn(foe)], [1, 0, 1, 0]);
  const e = r.explosions[0];
  const c = def('firecracker');
  assert.ok(e.center.distanceTo(new THREE.Vector3(2, 1, -7.5)) < 1e-9, '爆心在钉入点（就在胶囊表面上，挂着它的那一个吃满）');
  near(e.radius, 2.2);
  assert.deepEqual(e.req, { base: 8, element: 'fire', source: 'weapon', elementChance: c.elementChance, critMult: c.critMult, weaponUid: r.inst.uid, knockback: r.F.FIRECRACKER.Knockback, procDepth: 1, tags: ['fuse'] });
  assert.deepEqual(e.opts, { color: T.ELEMENT_COLORS.fire, noFx: true }, '通用爆炸的火球 / 焦痕 / 震屏不要：样子由 crackerPop 出');
  // 炸开的特效在纸筒中段（朝玩家那一边），带着槽号好把网格收掉；一声带位置的脆响
  const pop = r.fxOf('crackerPop');
  assert.equal(pop.length, 1);
  assert.ok(pop[0][0].distanceTo(new THREE.Vector3(2, 1, -7.5 + r.F.FIRECRACKER.CenterAlong)) < 1e-9);
  assert.deepEqual(pop[0].slice(1), [T.ELEMENT_COLORS.fire, 2.2, false, 0]);
  const bang = r.audio.filter(([id]) => id === 'explosion');
  assert.equal(bang.length, 1);
  assert.deepEqual([bang[0][1].volume, bang[0][1].pitch], [r.F.FIRECRACKER.PopVolume, r.F.FIRECRACKER.PopPitch]);
  assert.ok(bang[0][1].position.distanceTo(pop[0][0]) < 1e-9);
  // 7 米多外的一枚：屏震很轻
  assert.ok(r.shakes.length <= 1 && (r.shakes[0]?.[0] ?? 0) < 0.03);
  // 炸完再推进：不会再炸、不再刷新网格
  const nails = r.fxOf('crackerNail').length;
  r.run(1);
  assert.deepEqual([r.explosions.length, r.fxOf('crackerNail').length], [1, nails]);
});

test('爆竹钉铳·连环：同一名敌人身上叠到 5 枚立刻依次引爆（错开 60 ms、每枚 ×1.5、按钉上的先后），之后重新数', async () => {
  const r = await crackerRig();
  const foe = fakeEnemy(0, 0, -8), other = fakeEnemy(3, 0, -8);
  // 照射速一秒六发钉上去；中间夹一枚钉在别人身上的，不算数
  for (let i = 0; i < 4; i++) { r.nail(foe); r.run(1 / 6); }
  r.nail(other);
  assert.deepEqual([r.cracker.chains, r.cracker.countOn(foe, false), r.cracker.countOn(other), r.explosions.length], [0, 4, 1, 0]);
  r.nail(foe);
  assert.deepEqual([r.cracker.chains, r.cracker.countOn(foe, true), r.cracker.countOn(foe, false), r.cracker.countOn(other, true)], [1, 5, 0, 0], '第 5 枚钉上的那一刻全排进连环');
  assert.equal(r.explosions.length, 0, '钉住的回调里不结算');
  // 逐帧走：五枚各在自己那一帧炸，间隔 3–4 帧（60 ms）
  const frames = [];
  for (let f = 1; f <= 20; f++) {
    const before = r.explosions.length;
    r.cracker.update(1 / 60);
    for (let k = before; k < r.explosions.length; k++) frames.push(f);
  }
  assert.deepEqual(frames, [1, 4, 8, 11, 15], '第一枚下一帧就炸，之后每 60 ms 一枚');
  const mine = r.explosions.filter(e => e.center.x < 1);
  assert.equal(mine.length, 5);
  for (const e of mine) {
    near(e.req.base, 8 * 1.5, '连环每枚 ×1.5');
    assert.deepEqual([e.req.procDepth, e.req.source, e.req.weaponUid], [1, 'weapon', r.inst.uid]);
    near(e.req.knockback, r.F.FIRECRACKER.Knockback * r.F.FIRECRACKER.ChainKnockback);
  }
  const pops = r.fxOf('crackerPop');
  assert.deepEqual(pops.map(p => [p[3], p[4]]), [[true, 0], [true, 1], [true, 2], [true, 3], [true, 5]], '按钉上的先后炸（槽 4 是别人身上那一枚）');
  const bangs = r.audio.filter(([id]) => id === 'explosion').map(([, o]) => o);
  for (let i = 1; i < bangs.length; i++) assert.ok(bangs[i].pitch > bangs[i - 1].pitch, '连环的脆响一枚比一枚高');
  assert.equal(bangs[0].volume, r.F.FIRECRACKER.ChainVolume);
  // 别人身上那一枚不受影响：照自己的引线、不带连环倍率
  assert.deepEqual([r.cracker.stuck, r.cracker.countOn(other)], [1, 1]);
  r.run(0.7);
  const lone = r.explosions.at(-1);
  assert.deepEqual([r.explosions.length, lone.req.base, r.fxOf('crackerPop').at(-1)[3]], [6, 8, false]);
  // 之后从 1 重新数；槽被复用时连环标记 / 伤害都重置
  r.nail(foe);
  assert.deepEqual([r.cracker.countOn(foe, false), r.cracker.countOn(foe, true), r.cracker.chains], [1, 0, 1]);
  r.run(1);
  assert.deepEqual([r.explosions.length, r.explosions.at(-1).req.base, r.fxOf('crackerPop').at(-1)[3]], [7, 8, false]);
  // 一口气钉 10 枚：两串
  for (let i = 0; i < 10; i++) r.nail(foe);
  assert.deepEqual([r.cracker.chains, r.cracker.countOn(foe, true)], [3, 10]);
  r.run(0.5);
  assert.deepEqual([r.explosions.length, r.cracker.stuck], [17, 0]);
});

test('爆竹钉铳·钉在墙 / 地上：到时也炸，爆心离得开墙面；一帧最多炸 6 枚；场上超过上限让最旧的提前炸', async () => {
  const r = await crackerRig();
  // 斜着打在墙上：钉尾朝来的方向再往法线掰一半
  r.nail(null, { point: new THREE.Vector3(1, 1, -6), dir: new THREE.Vector3(0, -0.6, -0.8) });
  // 几乎贴着墙面擦过去
  r.nail(null, { point: new THREE.Vector3(-3, 1, -6), dir: new THREE.Vector3(1, 0, -0.02) });
  // 打在地上
  r.nail(null, { point: new THREE.Vector3(0, 0, -4), dir: new THREE.Vector3(0, -0.5, -0.87), normal: new THREE.Vector3(0, 1, 0) });
  assert.equal(r.cracker.stuck, 3);
  for (const [, out] of r.fxOf('crackerNail')) near(out.length(), 1, '钉尾朝向是单位向量', 1e-9);
  r.run(0.85);
  assert.equal(r.explosions.length, 0);
  r.run(0.1);
  assert.equal(r.explosions.length, 3);
  const [a, b, c] = r.explosions;
  assert.ok(a.center.z >= -6 + 0.08 && b.center.z >= -6 + 0.08, `爆心离墙面至少 8 厘米（${a.center.z + 6} / ${b.center.z + 6}）`);
  assert.ok(c.center.y >= 0.08, '钉在地上的爆心在地面以上');
  for (const e of r.explosions) assert.deepEqual([e.req.base, e.radius, e.opts.noFx], [8, 2.2, true]);

  // 一帧里到时的太多：最多炸 6 枚，剩下的顺延
  const many = await crackerRig();
  for (let i = 0; i < 8; i++) many.nail(null, { point: new THREE.Vector3(i, 1, -6) });
  many.run(0.85);
  many.cracker.update(0.2);
  assert.deepEqual([many.explosions.length, many.cracker.stuck], [many.F.FIRECRACKER.MaxPopsPerFrame, 2]);
  many.cracker.update(1 / 60);
  assert.deepEqual([many.explosions.length, many.cracker.stuck], [8, 0]);

  // 上限 48：第 49 枚钉上时最旧的那一枚提前炸（照常结算，不是作废）
  const cap = await crackerRig();
  const limit = def('firecracker').cracker.cap;
  for (let i = 0; i < limit; i++) cap.nail(null, { point: new THREE.Vector3(i * 0.1, 1, -6) });
  cap.cracker.update(1 / 60);
  assert.deepEqual([cap.cracker.stuck, cap.explosions.length], [limit, 0]);
  cap.nail(null, { point: new THREE.Vector3(9, 1, -6) });
  assert.equal(cap.cracker.stuck, limit + 1);
  cap.cracker.update(1 / 60);
  assert.deepEqual([cap.cracker.stuck, cap.explosions.length], [limit, 1]);
  assert.equal(cap.fxOf('crackerPop')[0][4], 0, '炸的是最早钉上的那一枚');
  near(cap.explosions[0].center.x, 0);
});

test('爆竹钉铳·敌人先倒下：身上的钉子就地依次炸；直击打死的那一枚下一帧炸；连环途中倒下照炸不误', async () => {
  // 三枚挂着、还没叠满：敌人倒下后留在原地，依次错开 60 ms 炸（不带连环倍率）
  {
    const r = await crackerRig();
    const foe = fakeEnemy(0, 0, -8);
    for (let i = 0; i < 3; i++) r.nail(foe, { point: new THREE.Vector3(0.1 * i, 1, -7.5) });
    r.run(0.2);
    foe.position.set(4, 0, -8);
    r.cracker.update(1 / 60);
    foe.alive = false;
    foe.position.set(40, 0, 40); // 尸体之后被挪走也不管
    const frames = [];
    for (let f = 1; f <= 12; f++) {
      const before = r.explosions.length;
      r.cracker.update(1 / 60);
      for (let k = before; k < r.explosions.length; k++) frames.push(f);
    }
    assert.deepEqual(frames, [1, 4, 8], '倒下的那一帧起依次炸');
    assert.deepEqual(r.explosions.map(e => e.req.base), [8, 8, 8]);
    for (const [i, e] of r.explosions.entries()) assert.ok(e.center.distanceTo(new THREE.Vector3(4 + 0.1 * i, 1, -7.5 + r.F.FIRECRACKER.CenterAlong)) < 1e-9, '留在倒下前最后跟到的位置');
    assert.deepEqual([r.cracker.stuck, r.cracker.countOn(foe)], [0, 0]);
  }
  // 直击已经把敌人打死：这一枚留在命中点，下一帧就炸；不会往死人身上叠层
  {
    const r = await crackerRig();
    const dead = fakeEnemy(0, 0, -8, { alive: false });
    for (let i = 0; i < 5; i++) r.nail(dead);
    assert.deepEqual([r.cracker.stuck, r.cracker.countOn(dead), r.cracker.chains], [5, 0, 0]);
    r.cracker.update(1 / 60);
    assert.deepEqual([r.explosions.length, r.cracker.stuck], [5, 0]);
    assert.deepEqual(r.explosions.map(e => e.req.base), [8, 8, 8, 8, 8]);
  }
  // 连环的第二枚把敌人炸死：剩下三枚留在原地照原来的时间炸，连环倍率保留
  {
    let foe = null;
    const r = await crackerRig({ onExplode: () => { if (r.explosions.length === 2) foe.alive = false; return 1; } });
    foe = fakeEnemy(0, 0, -8);
    for (let i = 0; i < 5; i++) r.nail(foe);
    r.run(0.4);
    assert.deepEqual([r.explosions.length, r.cracker.stuck], [5, 0]);
    for (const e of r.explosions) near(e.req.base, 12);
  }
});

test('爆竹钉铳·边界：暂停不走、换关作废、结算途中换关 / 再钉 / 重入都不重复不崩、敌人转身钉子跟着转', async () => {
  // 暂停（dt = 0 / 负数 / NaN）：引线不走、不刷特效
  {
    const r = await crackerRig();
    r.nail(null);
    const calls = r.fxCalls.length;
    for (const dt of [0, -1, NaN]) for (let i = 0; i < 200; i++) r.cracker.update(dt);
    assert.deepEqual([r.cracker.stuck, r.explosions.length, r.fxCalls.length], [1, 0, calls]);
    // 换关：作废，不炸；之后还能照常用
    r.cracker.clear();
    r.run(2);
    assert.deepEqual([r.cracker.stuck, r.explosions.length], [0, 0]);
    r.nail(null);
    r.run(1);
    assert.equal(r.explosions.length, 1);
  }
  // 结算途中换关（伤害事件里 clear）：这一帧到此为止，剩下的不炸
  {
    const r = await crackerRig({ onExplode: () => r.cracker.clear() });
    for (let i = 0; i < 4; i++) r.nail(null, { point: new THREE.Vector3(i, 1, -6) });
    assert.doesNotThrow(() => r.run(1.2));
    assert.deepEqual([r.explosions.length, r.cracker.stuck], [1, 0]);
  }
  // 结算途中同步又钉上一枚、又重入 update：新钉的照自己的引线走，重入的 update 不结算
  {
    let again = 0;
    const r = await crackerRig({
      onExplode: () => {
        if (again++ === 0) {
          r.nail(null, { point: new THREE.Vector3(5, 1, -6) });
          r.cracker.update(5);
        }
      },
    });
    r.nail(null);
    r.nail(null, { point: new THREE.Vector3(2, 1, -6) });
    r.run(0.95);
    assert.deepEqual([r.explosions.length, r.cracker.stuck], [2, 1], '原来的两枚各炸一次；途中钉上的那一枚还挂着');
    r.run(0.95);
    assert.deepEqual([r.explosions.length, r.cracker.stuck], [3, 0]);
    near(r.explosions[2].center.x, 5);
  }
  // 敌人转身：钉入点和钉尾绕着它转过去
  {
    const r = await crackerRig();
    const foe = fakeEnemy(1, 0, -8, { root: { quaternion: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.3) } });
    r.nail(foe);
    foe.root.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.3 + Math.PI / 2);
    foe.position.set(1, 0.5, -9);
    r.cracker.update(1 / 60);
    const [pos, out] = r.fxOf('crackerNail').at(-1);
    assert.ok(pos.distanceTo(new THREE.Vector3(1.5, 1.5, -9)) < 1e-9, `转了 90°：原来在身前半米，现在在身侧（${pos.toArray()}）`);
    assert.ok(out.distanceTo(new THREE.Vector3(1, 0, 0)) < 1e-9);
  }
  // 特效系统是不认识这些入口的桩：退回通用爆炸（combat.explode 自己出特效和声音），这里不另外出声
  {
    const r = await crackerRig({ bareFx: true });
    r.nail(fakeEnemy(0, 0, -8));
    assert.doesNotThrow(() => r.run(1));
    assert.equal(r.explosions.length, 1);
    assert.equal(r.explosions[0].opts.noFx, false);
    assert.equal(r.audio.filter(([id]) => id === 'explosion').length, 0);
  }
});

test('爆竹钉铳·倍率：品质 / 这一发的倍率 / 必暴 / 爆炸范围加成都进爆炸请求；钉在头顶的爆心收进胶囊', async () => {
  const stats = new Stats();
  stats.add('explosionRadiusPct', 0.5, 'test');
  const r = await crackerRig({ inst: { rarity: 3 } });
  const R = resolve(r.inst, stats);
  assert.ok(R.damageMult > 1.3 && R.blastMult > 1.2, `史诗品质 ×${R.damageMult}、爆炸范围 ×${R.blastMult}`);
  const foe = fakeEnemy(0, 0, -8);
  r.nail(foe, { point: new THREE.Vector3(0, 2.3, -8), shot: { R, mult: 2, forceCrit: true } });
  r.run(1);
  const e = r.explosions[0];
  near(e.req.base, 8 * R.damageMult * 2);
  near(e.radius, 2.2 * R.blastMult);
  assert.equal(e.req.forceCrit, true);
  assert.ok(e.center.distanceTo(new THREE.Vector3(0, 1.8, -8)) < 1e-9, '钉在头顶上方：爆心拉回胶囊顶，挂着它的那一个吃满');
  near(r.fxOf('crackerPop')[0][2], 2.2 * R.blastMult, '特效的大小跟着实际半径');
  // 不带必暴的：请求里没有这个字段
  r.nail(foe);
  r.run(1);
  assert.equal('forceCrit' in r.explosions[1].req, false);
  // 混着钉：先钉上的四枚是普通品质，第五枚是史诗——连环时各按各的倍率 ×1.5
  const mix = await crackerRig();
  const epic = gun('firecracker', { rarity: 3 });
  for (let i = 0; i < 4; i++) mix.nail(foe);
  mix.nail(foe, { shot: { inst: epic, R: resolve(epic) } });
  mix.run(0.4);
  assert.deepEqual(mix.explosions.map(x => +x.req.base.toFixed(6)), [12, 12, 12, 12, +(8 * resolve(epic).damageMult * 1.5).toFixed(6)]);
  assert.deepEqual(mix.explosions.map(x => x.req.weaponUid), [mix.inst.uid, mix.inst.uid, mix.inst.uid, mix.inst.uid, epic.uid]);
});

test('爆竹钉铳·接线：真的弹体钉住（敌人 / 墙）→ 引线 → 炸；拿在手上打、切了枪也照炸、换关作废', async () => {
  // 真的 ProjectileSystem：直击伤害先结算，再交给黏附队列
  {
    const p = await projectileRig();
    const foe = fakeEnemy(0, 0, -6);
    p.enemies.push(foe);
    const r = await crackerRig();
    r.cracker.emit(shotOf(r.inst));
    const d = def('firecracker').projectile;
    p.fire({ speed: d.speed, radius: d.radius, visual: d.visual, scale: d.scale, ...r.host.calls.at(-1).extra });
    p.step(0.3);
    assert.deepEqual([p.hits.length, p.proj.count, r.cracker.stuck, r.cracker.countOn(foe), r.explosions.length], [1, 0, 1, 1, 0]);
    r.run(1);
    assert.equal(r.explosions.length, 1);
    assert.ok(Math.abs(r.explosions[0].center.z + 6) <= 0.5 + 1e-6 && Math.abs(r.explosions[0].center.y - 1.3) < 0.2, '爆心在它身上');
  }
  {
    const p = await projectileRig({ wallZ: -6 });
    const r = await crackerRig();
    r.cracker.emit(shotOf(r.inst));
    p.fire({ speed: 70, radius: 0.07, visual: 'cracker', ...r.host.calls.at(-1).extra });
    p.step(0.3);
    assert.deepEqual([p.proj.count, r.cracker.stuck], [0, 1]);
    r.run(1);
    assert.ok(r.explosions[0].center.z >= -6 + 0.08);
  }
  // 真的 WeaponSystem：按住打一秒，前五枚钉在同一个敌人身上 → 连环；爆炸走 ctx.combat.explode
  {
    const h = await weaponRig();
    const w = h.equip('firecracker');
    h.hold(1);
    assert.ok(h.spawned.length >= 6);
    assert.ok(h.audio.some(([id]) => id === 'burn_tick'), '出膛叠的「嘶」');
    assert.ok(h.fxCalls.some(c => c[0] === 'crackerShot'), '枪口火星');
    const foe = fakeEnemy(0, 0, -8);
    const stickOn = (i, enemy) => h.spawned[i].onStick(new THREE.Vector3(0, 1, -7.5), enemy, new THREE.Vector3(0, 0, -1), enemy ? null : new THREE.Vector3(0, 0, 1));
    for (let i = 0; i < 5; i++) stickOn(i, foe);
    assert.equal(h.ws.arsenal.cracker.stuck, 5);
    assert.equal(h.explosions.length, 0);
    h.idle(0.4);
    assert.equal(h.explosions.length, 5);
    for (const e of h.explosions) {
      near(e.req.base, 12);
      assert.deepEqual([e.req.source, e.req.weaponUid, e.req.procDepth, e.req.element, e.opts.noFx], ['weapon', w.uid, 1, 'fire', true]);
      near(e.radius, 2.2);
    }
    assert.equal(h.fxCalls.filter(c => c[0] === 'crackerPop').length, 5);
    // 钉出去以后切到别的枪：照炸，还是算在那把爆竹钉铳头上
    stickOn(5, null);
    h.equip('rifle');
    h.idle(0.5);
    assert.equal(h.explosions.length, 6);
    assert.deepEqual([h.explosions[5].req.weaponUid, h.explosions[5].req.base], [w.uid, 8]);
    // 换关（WeaponSystem.clear）：挂着的作废
    h.equip('firecracker');
    h.hold(0.3);
    h.spawned.at(-1).onStick(new THREE.Vector3(0, 1, -7.5), null, new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 0, 1));
    assert.equal(h.ws.arsenal.cracker.stuck, 1);
    h.ws.clear();
    assert.equal(h.ws.arsenal.cracker.stuck, 0);
    h.idle(1.2);
    assert.equal(h.explosions.length, 6);
  }
});

test('爆竹钉铳·特效：挂着的爆竹钉是池化的实例网格（不刷新就收掉、炸开当场收），炸开出红纸屑和金火星，逐帧限流', async () => {
  const X = await load('fx/guns/FirecrackerFx.ts');
  // 引线火头：越急闪得越快
  near(X.fuseBlinkHz(0), 3);
  near(X.fuseBlinkHz(1), 16);
  assert.ok(X.fuseBlinkHz(0.5) > X.fuseBlinkHz(0.2));
  assert.deepEqual([X.fuseBlinkHz(-1), X.fuseBlinkHz(9), X.fuseBlinkHz(NaN)], [3, 16, 16]);
  const made = { glow: 0, smoke: 0, sparks: 0, sphere: 0, ring: 0, hole: 0, light: 0 };
  let now = 0;
  const root = new THREE.Group();
  const kit = {
    glow: { spawn() { made.glow++; } }, smoke: { spawn() { made.smoke++; } }, sparks: { spawn() { made.sparks++; } },
    trails: {}, ground: { ring() { made.ring++; }, hole() { made.hole++; } }, flashes: { sphere() { made.sphere++; } }, root,
    count: n => n, now: () => now, light() { made.light++; }, groundBelow: () => 0,
  };
  const fx = new X.FirecrackerFx(kit);
  const tick = (dt = 1 / 60) => { now += dt; fx.update(dt); };
  // 构造时一次建好：两个实例网格挂在 fx 根节点下，平时不画
  assert.equal(root.children.length, 2);
  const [body, ember] = root.children;
  assert.ok(body.isInstancedMesh && ember.isInstancedMesh && body.count === ember.count && body.count >= def('firecracker').cracker.cap, '实例数盖得住场上的上限');
  assert.ok(ember.instanceColor, '实例色在第一次编译之前就有');
  assert.deepEqual([body.visible, ember.visible, fx.nails], [false, false, 0]);
  const scaleOf = (mesh, i) => { const m = new THREE.Matrix4(); mesh.getMatrixAt(i, m); return new THREE.Vector3().setFromMatrixScale(m).x; };
  const posOf = (mesh, i) => { const m = new THREE.Matrix4(); mesh.getMatrixAt(i, m); return new THREE.Vector3().setFromMatrixPosition(m); };
  // 每帧刷新：留在场上，跟着给的位置走
  const pos = new THREE.Vector3(1, 1, -5), out = new THREE.Vector3(0, 0, 2);
  for (let i = 0; i < 10; i++) { pos.x += 0.1; fx.crackerNail(pos, out, 0xff6a1f, i / 10, 3); tick(); }
  assert.deepEqual([fx.nails, body.visible, ember.visible], [1, true, true]);
  assert.ok(posOf(body, 3).distanceTo(pos) < 1e-6 && scaleOf(body, 3) > 0.9);
  const tip = posOf(ember, 3);
  assert.ok(tip.z > pos.z + 0.2 && Math.abs(tip.x - pos.x) < 1e-6, '火头在钉尾外面（沿钉尾朝向）');
  assert.equal(scaleOf(body, 2), 0, '别的实例缩成零');
  // 火头沿引线往筒尾烧：越急离筒尾越近
  fx.crackerNail(pos, out, 0xff6a1f, 0, 4);
  fx.crackerNail(pos, out, 0xff6a1f, 1, 5);
  for (let i = 0; i < 6; i++) { fx.crackerNail(pos, out, 0xff6a1f, 0, 4); fx.crackerNail(pos, out, 0xff6a1f, 1, 5); tick(); }
  assert.ok(posOf(ember, 4).z > posOf(ember, 5).z + 0.04);
  // 暂停（dt = 0）不收；没人刷新超过 0.12 秒就收掉
  fx.crackerNail(pos, out, 0xff6a1f, 0.5, 3);
  for (let i = 0; i < 100; i++) fx.update(0);
  assert.equal(fx.nails, 3);
  for (let i = 0; i < 12; i++) tick();
  assert.deepEqual([fx.nails, body.visible, scaleOf(body, 3)], [0, false, 0]);
  // 非法输入 / 池外的槽号：不画、不崩
  for (const bad of [-1, 64, 1e9, NaN]) fx.crackerNail(pos, out, 0xff6a1f, 0.5, bad);
  fx.crackerNail(pos, new THREE.Vector3(), 0xff6a1f, 0.5, 1);
  fx.crackerNail(pos, new THREE.Vector3(NaN, 0, 0), 0xff6a1f, 0.5, 1);
  assert.equal(fx.nails, 0);
  // 炸开：带槽号的当场收掉网格；红纸屑走普通混合的池、金火星走拉丝火花；贴地的有地环和焦痕
  fx.crackerNail(pos, out, 0xff6a1f, 1, 7);
  tick();
  Object.keys(made).forEach(k => { made[k] = 0; });
  fx.crackerPop(new THREE.Vector3(1, 0.5, -5), 0xff6a1f, 2.2, false, 7);
  assert.deepEqual([fx.nails, scaleOf(body, 7), body.visible], [0, 0, false]);
  assert.ok(made.smoke >= 8 && made.sparks >= 8 && made.sphere === 1 && made.ring === 1 && made.hole === 1 && made.light === 1, JSON.stringify(made));
  const single = { ...made };
  // 高处炸的不贴地
  fx.crackerPop(new THREE.Vector3(1, 3, -5), 0xff6a1f, 2.2, true);
  assert.deepEqual([made.ring, made.hole], [1, 1]);
  assert.ok(made.sparks - single.sparks > single.sparks, '连环爆的一枚金火星更多');
  // 同一帧第 7 枚起只留一闪
  for (let i = 0; i < 4; i++) fx.crackerPop(new THREE.Vector3(i, 3, -5), 0xff6a1f, 2.2, true);
  const full = made.smoke;
  fx.crackerPop(new THREE.Vector3(9, 3, -5), 0xff6a1f, 2.2, true);
  assert.equal(made.smoke, full);
  assert.equal(made.sphere, 7);
  tick();
  fx.crackerPop(new THREE.Vector3(9, 3, -5), 0xff6a1f, NaN, false);
  assert.ok(made.smoke > full, '下一帧又放得出来；半径不合法按缺省');
  // 引线火星 / 出膛 / 钉住：各有逐帧上限
  Object.keys(made).forEach(k => { made[k] = 0; });
  tick();
  for (let i = 0; i < 30; i++) fx.crackerFuse(pos, 0xff6a1f, 1);
  assert.ok(made.sparks <= 8 * 3 && made.sparks >= 8, `引线火星一帧最多 8 处，实际 ${made.sparks} 颗`);
  made.sparks = 0;
  for (let i = 0; i < 9; i++) { fx.crackerShot(pos, new THREE.Vector3(0, 0, -1), 0xff6a1f); fx.crackerStick(pos, new THREE.Vector3(0, 0, 1), 0xff6a1f); }
  assert.equal(made.sparks, 2 * 3 + 4 * 4);
  // 换关：全部收掉
  fx.crackerNail(pos, out, 0xff6a1f, 0.2, 0);
  fx.crackerNail(pos, out, 0xff6a1f, 0.2, 63);
  tick();
  assert.equal(fx.nails, 2);
  fx.clear();
  assert.deepEqual([fx.nails, body.visible, scaleOf(body, 63)], [0, false, 0]);
});

test('爆竹钉铳·枪模与弹体：鞭炮链随余弹变短、每发窜一下、送弹口迸火星；准星顶在视线上、没有东西挡着；常量两边对得上', async () => {
  const m = await gunModel('firecracker');
  const d = def('firecracker');
  for (const name of ['belt', 'chain', 'flare', 'tassel']) assert.ok(m.parts[name]?.isObject3D, `parts.${name}`);
  assert.equal(m.mag, m.parts.belt, '换弹时整挂摘下');
  const rounds = m.parts.chain.children.filter(c => c.isGroup);
  assert.equal(rounds.length, 10);
  const shown = () => rounds.filter(g => g.visible).length;
  const state = o => ({ sinceShot: 99, reloading: false, reloadP: 0, ammoFrac: 1, ...o });
  // 静止样子（掉落 / 图鉴）：整挂都在，火星藏着
  assert.deepEqual([shown(), m.parts.flare.visible], [10, false]);
  // 余弹：从下往上少下去（最上面那枚最后没）
  for (const [frac, want] of [[1, 10], [0.5, 5], [1 / 30, 1], [0, 0], [7, 10], [-1, 0]]) {
    m.anim(state({ ammoFrac: frac }), 1 / 60, 1);
    assert.equal(shown(), want, `余弹 ${frac}`);
    assert.deepEqual(rounds.map(g => g.visible), rounds.map((_, i) => i < want));
  }
  // 换弹：前半程是旧的那挂（空的），后半程新的一挂是满的
  m.anim(state({ ammoFrac: 0, reloading: true, reloadP: 0.3 }), 1 / 60, 1);
  assert.equal(shown(), 0);
  m.anim(state({ ammoFrac: 0, reloading: true, reloadP: 0.7 }), 1 / 60, 1);
  assert.equal(shown(), 10);
  // 开火：整串往上窜一下、甩起来，送弹口迸火星；60 ms 后火星灭，甩动慢慢停
  m.anim(state({ sinceShot: 99 }), 1 / 60, 2);
  m.anim(state({ sinceShot: 0.005 }), 1 / 60, 2);
  assert.equal(m.parts.flare.visible, true);
  assert.ok(m.parts.chain.position.y > 0, '往上窜');
  const swing = Math.abs(m.parts.chain.rotation.x);
  m.anim(state({ sinceShot: 0.02 }), 1 / 60, 2);
  assert.ok(Math.abs(m.parts.chain.rotation.x) > swing, '甩起来');
  for (let i = 0; i < 240; i++) m.anim(state({ sinceShot: 0.1 + i / 60 }), 1 / 60, 2);
  assert.equal(m.parts.flare.visible, false);
  assert.ok(Math.abs(m.parts.chain.rotation.x) < 0.06 && m.parts.chain.position.y === 0, '停下来了');
  // 打空了：没有火星
  m.anim(state({ sinceShot: 99, ammoFrac: 0 }), 1 / 60, 2);
  m.anim(state({ sinceShot: 0.005, ammoFrac: 0 }), 1 / 60, 2);
  assert.equal(m.parts.flare.visible, false);
  // 掉帧 / 暂停的 dt：不出怪数
  for (const dt of [0, 5, NaN]) m.anim(state({ sinceShot: 0.005 }), dt, 2);
  m.anim(state(), 1 / 60, 2);
  assert.ok(Number.isFinite(m.parts.chain.rotation.x + m.parts.tassel.rotation.x));
  // 瞄具：准星顶 = −aimOffset.y；开镜视线（x = 0、这个高度）以上没有任何部件挡着
  const fresh = await gunModel('firecracker');
  fresh.root.updateMatrixWorld(true);
  const sightY = -d.aimOffset[1];
  let frontTop = 0, blocker = null;
  fresh.root.traverse(o => {
    if (!o.isMesh) return;
    const box = new THREE.Box3().setFromObject(o);
    if (box.min.x > 0.002 || box.max.x < -0.002) return;
    if (box.max.y > sightY + 1e-4) blocker = o;
    if (box.max.z < -0.3) frontTop = Math.max(frontTop, box.max.y);
  });
  assert.equal(blocker, null, '视线上方没有东西');
  near(frontTop, sightY, '准星顶正好在视线上', 1e-4);
  // 弹体外观：放大到和钉在目标上的那枚一样大；钉尾长度两边照抄的常量对得上
  assert.deepEqual([d.projectile.visual, d.projectile.scale, d.projectile.explosionRadius], ['cracker', 1.3, 0]);
  const F = await load('weapons/arsenal/Firecracker.ts');
  const fxSrc = src('fx/guns/FirecrackerFx.ts');
  assert.equal(Number(fxSrc.match(/const NAIL_TAIL = ([\d.]+);/)[1]), F.FIRECRACKER.TailLen, 'FirecrackerFx 的 NAIL_TAIL 要等于 FIRECRACKER.TailLen');
  assert.ok(F.FIRECRACKER.CenterAlong < F.FIRECRACKER.TailLen && F.FIRECRACKER.CenterAlong * 0.5 >= 0.08, '钉尾至少一半朝外：爆心离墙面 ≥ 8 厘米');
  const PV = await load('combat/ProjectileVisuals.ts');
  const view = new PV.ProjectileView('cracker');
  view.setup(T.ELEMENT_COLORS.fire, false, PV.viewSize('cracker', d.projectile.radius, d.projectile.scale));
  const dir = new THREE.Vector3(0, 0, -1);
  for (let i = 0; i < 5; i++) view.animate(dir, i / 60, d.projectile.lifetime, 1 / 60, 1);
  view.root.updateMatrixWorld(true);
  const size = new THREE.Box3();
  view.root.traverse(o => { if (o.isMesh && !o.material.transparent) size.expandByObject(o); });
  const len = size.max.z - size.min.z;
  assert.ok(len > 0.2 && len < 0.36, `实心部分（纸筒 + 钉尖 + 引线）长 ${len.toFixed(3)} 米`);
  assert.ok(size.min.z < -0.1, '钉尖朝飞行方向（−Z）');
  // 元素色只染火星 / 火尾：纸筒一直是红的（共享的受光材质）
  const paper = [];
  view.root.traverse(o => { if (o.isMesh && o.material.isMeshStandardMaterial) paper.push(o.material.color.getHex()); });
  assert.ok(paper.includes(0xd4261c));
});

test('爆竹钉铳·击杀类词条认引线爆炸：请求带 tags [fuse]，击杀回填与「涅槃」照认；命中类效果（回盾 / 副元素）仍按深度 1 挡住', async () => {
  const F = await load('weapons/arsenal/Firecracker.ts');
  const { AffixEffects } = await load('weapons/AffixEffects.ts');
  const { EventBus } = await load('core/EventBus.ts');
  assert.equal(F.FIRECRACKER.FuseTag, 'fuse');
  assert.match(src('weapons/AffixEffects.ts'), /const FUSE_TAG = 'fuse';/, '两边的标签是同一个字（各写一份）');
  const env = { refills: [], shields: [], triggers: [], applied: [] };
  const stats = new Stats();
  const events = new EventBus();
  const weapons = [], runtimes = new Map();
  const ctx = {
    events, time: { now: 0 }, rng: { next: () => 0 },
    player: { alive: true, stats, addShield: n => { env.shields.push(n); return n; } },
    enemies: { nearest: () => null },
    fx: new Proxy({}, { get: () => () => {} }),
    combat: {
      addOutgoingModifier: () => () => {}, explode() {}, damageEnemy() {}, detonate() {},
      applyStatus: (_e, status) => env.applied.push(status),
      triggerReaction: (_e, id, base, opts) => { env.triggers.push({ id, base, opts: { ...opts } }); return true; },
    },
  };
  const fx = new AffixEffects(ctx, {
    find: id => weapons.find(w => w.uid === id) ?? null,
    resolve: inst => resolve(inst, stats),
    runtime: inst => { if (!runtimes.has(inst)) runtimes.set(inst, { shots: 0, frenzy: 0, frenzyTime: -99, lastHeadBlast: -99, readyAt: 0, cycleIndex: 0, rxnHasteUntil: -99 }); return runtimes.get(inst); },
    refill: (inst, rounds) => env.refills.push({ inst, rounds }),
  });
  fx.init();
  // 掷骰恒中（rng 0）：命中类效果要是没被挡住，一定会触发
  const w = gun('firecracker', { rarity: 4, affixes: [{ id: 'killRefill', value: 0.2 }, { id: 'hitShield', value: 0.05 }, { id: 'subShock', value: 0.75 }, { id: 'lg_nirvana', value: 0.25 }] });
  weapons.push(w);
  const foe = (o = {}) => ({ alive: true, maxHp: 400, hp: 400, isBoss: false, isElite: false, statuses: new Map(), position: new THREE.Vector3(),
    getBodyCenter(out) { return out.copy(this.position).setY(1); }, getHeadCenter(out) { return out.copy(this.position).setY(1.8); }, ...o });
  /** Combat.explode 给每个挨炸的敌人的请求：原请求 + 'explosion' 标签 */
  const blast = tags => ({ base: 8, element: 'fire', source: 'weapon', weaponUid: w.uid, procDepth: 1, tags, headshot: false, point: new THREE.Vector3(0, 1, 0) });
  const fuse = () => blast([F.FIRECRACKER.FuseTag, 'explosion']);
  const damaged = (e, request, killed) => events.emit('enemy:damaged', { enemy: e, result: { request, dealt: 8, isCrit: false, killed, statusApplied: null } });
  const killed = (e, request) => events.emit('enemy:killed', { enemy: e, result: { request, dealt: 8, isCrit: false, killed: true, statusApplied: null } });

  // 击杀回填：引线爆炸打死的照回（原来只有 4 点直击打死的那三成才回）；别的衍生击杀（没有标签）照旧不回
  killed(foe(), fuse());
  assert.deepEqual(env.refills.map(r => [r.inst, r.rounds]), [[w, Math.round(def('firecracker').mag * 0.2)]]);
  killed(foe(), blast(['explosion']));
  killed(foe(), blast(undefined));
  assert.equal(env.refills.length, 1, '没有引线标签的衍生击杀不回填');
  killed(foe(), { ...fuse(), procDepth: 0 });
  assert.equal(env.refills.length, 2, '直击击杀照旧');

  // 涅槃：引线爆炸打死身负两种状态的敌人，照样在尸身引发反应；没打死 / 只有一种状态 / 没有标签都不引发
  const corpse = foe();
  corpse.statuses.set('burn', {});
  corpse.statuses.set('shock', {});
  damaged(corpse, fuse(), false);
  damaged(foe({ statuses: new Map([['burn', {}]]) }), fuse(), true);
  damaged(corpse, blast(['explosion']), true);
  fx.flush();
  assert.equal(env.triggers.length, 0);
  damaged(corpse, fuse(), true);
  fx.flush();
  assert.equal(env.triggers.length, 1);
  near(env.triggers[0].base, 400 * 0.25);
  assert.equal(env.triggers[0].opts.weaponUid, w.uid);

  // 命中类效果仍然不认衍生伤害（不然和直击重复触发）：回盾、副元素都没动
  assert.deepEqual([env.shields.length, env.applied.length], [0, 0]);
  // 对照：同一把枪的直击（深度 0）会触发
  damaged(foe(), { ...fuse(), procDepth: 0, tags: undefined }, false);
  fx.flush();
  assert.deepEqual([env.shields.length, env.applied], [1, ['shock']]);
});

// ══ 爆竹钉铳（firecracker）· 止 ══

// ══ 逐日机铳（sunchaser）· 起 ══

/**
 * 逐日机铳机制用的假 ctx：fx 认得出是「带 extras 的」（有 seal / flameBurst），记下 sunHeat / sunOverdrive / sunHit / sunVent 与屏震；
 * audio 记下每一声。Vector3 参数存副本（玩法侧传的是复用的临时量）
 */
function sunCtx(o = {}) {
  const fxCalls = [], audio = [], shakes = [];
  const copy = a => (a && a.isVector3 ? a.clone() : a);
  const rec = name => (...args) => { fxCalls.push([name, args.map(copy)]); };
  const fx = { seal() {}, flameBurst() {}, shake: (i, t) => shakes.push([i, t]), sunHeat: rec('sunHeat'), sunOverdrive: rec('sunOverdrive'), sunHit: rec('sunHit'), sunVent: rec('sunVent') };
  const ctx = {
    fx, audio: { play: (id, opts) => audio.push([id, { ...opts }]) },
    player: { getAimDirection: out => out.set(0, 0, -1) }, time: { now: 0 }, run: { flags: {} },
    ...o,
  };
  return { ctx, fxCalls, audio, shakes, count: name => fxCalls.filter(c => c[0] === name).length, sounds: id => audio.filter(a => a[0] === id) };
}

/**
 * 真的 SunRamp + 桩宿主。step(dt, { firing, reloading, away, sinceShot }) 推进一帧（firing = 这一帧在开火，距上一发归零；
 * away = 手上不是这把枪，传 null）；run(秒, 状态) 按 60 帧 / 秒推进
 */
async function sunRig(o = {}) {
  const S = await load('weapons/arsenal/SunRamp.ts');
  const stub = sunCtx(o.ctx);
  const host = fakeHost();
  const sun = new S.SunRamp(stub.ctx, host);
  const inst = gun('sunchaser', o.inst);
  const R = resolve(inst);
  let sinceShot = 99;
  const step = (dt, f = {}) => {
    if (f.firing) sinceShot = 0;
    else if (dt > 0) sinceShot += dt;
    sun.update(dt, f.away ? null : { inst, R, firing: !!f.firing, reloading: !!f.reloading, sinceShot: f.sinceShot ?? sinceShot });
  };
  const run = (seconds, f) => { for (let i = 0, n = Math.round(seconds * 60); i < n; i++) step(1 / 60, f); };
  return { S, sun, host, inst, R, ...stub, step, run, ramp: def('sunchaser').ramp, d: def('sunchaser') };
}

test('逐日机铳·纯函数：烧满要打多少发、日芒颜色、喷汽强度、升温一步的先后与边界、火星间隔', async () => {
  const S = await load('weapons/arsenal/SunRamp.ts');
  const X = await load('fx/guns/SunchaserFx.ts');
  const { isDustColor } = await load('fx/shared.ts');
  const d = def('sunchaser'), ramp = d.ramp;
  // 从冷枪按住到过载：平均射速 × 升温时间；和逐发模拟差不到一发。七十发的弹匣大半打在过载里
  near(S.rampShotsToFull(ramp, d.fireRate), 7 * 2.2 * 1.45, '解析式', 1e-9);
  let heat = 0, cd = 0, shots = 0;
  for (let t = 0; heat < 1; t += 1 / 6000) {
    heat = Math.min(1, heat + (1 / 6000) / ramp.time);
    cd -= 1 / 6000;
    if (cd <= 0) { cd += 1 / (d.fireRate * S.rampRateMult(ramp, heat)); shots++; }
  }
  assert.ok(Math.abs(shots - S.rampShotsToFull(ramp, d.fireRate)) <= 1, `逐发模拟 ${shots} 发`);
  assert.ok(S.rampShotsToFull(ramp, d.fireRate) < d.mag / 2, '一匣有一半以上打在过载里');
  assert.deepEqual([S.rampShotsToFull(ramp, 0), S.rampShotsToFull(ramp, NaN), S.rampShotsToFull({ ...ramp, time: 0 }, 7)], [0, 0, 0]);
  // 日芒 / 金星的颜色：物理亮金（不是会被判成尘土的暗暖色），带元素用元素色
  assert.equal(S.sunColor('none'), S.SUN_RAMP.Gold);
  assert.equal(S.sunColor('fire'), T.ELEMENT_COLORS.fire);
  assert.equal(S.sunColor('shock'), T.ELEMENT_COLORS.shock);
  assert.equal(isDustColor(S.SUN_RAMP.Gold), false);
  // 喷汽强度：不够热不喷；刚够格一小口，过载掉下来喷满；越热越大
  assert.deepEqual([S.ventPower(0), S.ventPower(S.SUN_RAMP.VentHeat - 0.01), S.ventPower(NaN)], [0, 0, 0]);
  near(S.ventPower(S.SUN_RAMP.VentHeat), 0.4);
  near(S.ventPower(1), 1);
  near(S.ventPower(7), 1, '钳在 1');
  assert.ok(S.ventPower(0.9) > S.ventPower(0.6));
  // 升温一步的先后：开火 > 换弹 > 停火延迟；非法的 dt 不动；升温时间太短有下限（不会一帧烧满到溢出）
  near(S.rampStep(ramp, 0.5, 0.1, true, 9, true), 0.5 + 0.1 / ramp.time, '开火压过换弹');
  near(S.rampStep(ramp, 0.5, 0.1, false, 9, true), 0.5 - 0.1 * ramp.reloadCoolRate, '换弹中不走快速回落（哪怕早过了停火延迟）');
  near(S.rampStep(ramp, 0.5, 0.1, false, ramp.coolDelay, false), 0.5 - 0.1 * ramp.coolRate, '正好到延迟：开始回落');
  assert.equal(S.rampStep(ramp, 0.5, 0.1, false, ramp.coolDelay - 1e-6, false), 0.5);
  for (const bad of [NaN, -1, 0]) assert.equal(S.rampStep(ramp, 0.5, bad, true, 0, false), 0.5, `dt = ${bad}`);
  assert.deepEqual([S.rampStep(ramp, 9, 0, false, 0, false), S.rampStep(ramp, -3, 0, false, 0, false)], [1, 0], '越界的热度钳回 0..1');
  near(S.rampStep({ ...ramp, time: 0 }, 0, 0.01, true, 0, false), 0.2, '升温时间下限 0.05 秒');
  // 散热片的火星：不到 0.3 不冒，越热越密，过载最密
  assert.deepEqual([X.heatEmberGap(0), X.heatEmberGap(0.29), X.heatEmberGap(NaN), X.heatEmberGap(-1)], [Infinity, Infinity, Infinity, Infinity]);
  near(X.heatEmberGap(0.3), 0.2);
  near(X.heatEmberGap(1), 0.04);
  near(X.heatEmberGap(5), 0.04);
  assert.ok(X.heatEmberGap(0.5) > X.heatEmberGap(0.8) && X.heatEmberGap(0.999) > X.heatEmberGap(1));
  assert.equal(Number(src('fx/guns/SunchaserFx.ts').match(/const EMBER_HEAT = ([\d.]+);/)[1]), S.SUN_RAMP.EmberHeat, 'SunchaserFx 的 EMBER_HEAT 要等于 SUN_RAMP.EmberHeat');
});

test('逐日机铳·升温：按住 2.2 秒烧满，进过载的那一下只响一次（咔 + 一口火 + 枪模轻震 + 大日芒），射速 / 音高 / 火星跟着热度走', async () => {
  const r = await sunRig();
  const { S, sun, d, ramp } = r;
  assert.deepEqual([sun.heat, sun.overdrive, sun.blazing, sun.firing], [0, false, false, false]);
  // 微温：还不冒火星
  r.run(0.5, { firing: true });
  near(sun.heat, 0.5 / ramp.time, '半秒', 1e-9);
  assert.equal(r.count('sunHeat'), 0, `热度 ${sun.heat.toFixed(2)} < ${S.SUN_RAMP.EmberHeat}`);
  near(sun.rateMult(d), 1 + 0.9 * sun.heat);
  near(sun.pitchMult(d), 1 + (S.SUN_RAMP.HotPitch - 1) * sun.heat);
  // 差一帧烧满：还没过载
  r.run(2.2 - 0.5 - 1 / 60, { firing: true });
  assert.ok(sun.heat < 1 && sun.heat > 0.98);
  assert.deepEqual([sun.overdrive, sun.ignitions, r.sounds('skill_fire').length, r.shakes.length, r.host.calls.length], [false, 0, 0, 0, 0]);
  const embers = r.count('sunHeat');
  assert.ok(embers > 60, '热度过了 0.3：每帧都报给特效（限流在特效那边）');
  near(r.fxCalls.findLast(c => c[0] === 'sunHeat')[1][2], sun.heat, '报的是当前热度');
  // 烧满的这一帧
  r.step(1 / 60, { firing: true });
  r.step(1 / 60, { firing: true });
  assert.deepEqual([sun.heat, sun.overdrive, sun.blazing, sun.ignitions], [1, true, true, 1]);
  assert.deepEqual(r.sounds('skill_fire').map(a => a[1].pitch), [S.SUN_RAMP.IgnitePitch]);
  assert.deepEqual(r.sounds('reload_end').map(a => a[1].pitch), [S.SUN_RAMP.SnapPitch]);
  assert.deepEqual(r.shakes, [[S.SUN_RAMP.IgniteShake, S.SUN_RAMP.IgniteShakeTime]]);
  assert.deepEqual(r.host.calls.filter(c => c.kind === 'kick').map(c => [c.back, c.rot]), [[S.SUN_RAMP.IgniteKickBack, S.SUN_RAMP.IgniteKickRot]]);
  const flare = r.fxCalls.filter(c => c[0] === 'sunOverdrive');
  assert.equal(flare.length, 1);
  assert.deepEqual([flare[0][1][2], flare[0][1][3]], [S.SUN_RAMP.Gold, true], '物理：亮金的大日芒（ignite）');
  assert.ok(flare[0][1][0].distanceTo(new THREE.Vector3(0.2, 1.5, -0.6)) < 1e-9 && flare[0][1][1].z === -1, '从枪口、沿射向');
  // 接着按住：一直是过载，不再重复点火；射速 / 音高到顶
  r.run(1.5, { firing: true });
  assert.deepEqual([sun.heat, sun.ignitions, r.sounds('skill_fire').length, r.count('sunVent')], [1, 1, 1, 0]);
  near(sun.rateMult(d), ramp.maxRate);
  near(sun.pitchMult(d), S.SUN_RAMP.HotPitch);
  // 带元素的那把：日芒用元素色
  const fire = await sunRig({ inst: { element: 'fire' } });
  fire.run(2.3, { firing: true });
  assert.equal(fire.fxCalls.find(c => c[0] === 'sunOverdrive')[1][2], T.ELEMENT_COLORS.fire);
});

test('逐日机铳·回落：停火 0.5 秒内不掉，之后每秒 2.5；开始回落的那一下喷一口汽（只一口、越热越大、半热着点射不连喷）', async () => {
  const r = await sunRig();
  const { S, sun, ramp } = r;
  r.run(2.5, { firing: true });
  assert.equal(sun.heat, 1);
  // 松手：不到 0.5 秒热度不动（过载还在、只是没在开火），散热片的火星照冒
  const before = r.count('sunHeat');
  r.run(0.45, {});
  assert.deepEqual([sun.heat, sun.overdrive, sun.blazing, sun.vents, r.count('sunVent')], [1, true, false, 0, 0]);
  assert.equal(r.count('sunHeat') - before, 27, '停火的这段也每帧报热度');
  // 过了 0.5 秒：开始掉的那一帧喷汽——嘶 + 咔嗒，强度按回落前的热度（过载 = 满）
  r.run(0.1, {});
  assert.ok(sun.heat < 1 && sun.heat > 0.8);
  assert.deepEqual([sun.vents, r.count('sunVent'), sun.overdrive], [1, 1, false]);
  const vent = r.fxCalls.find(c => c[0] === 'sunVent');
  assert.equal(vent[1][2], 1, '报的是回落前的热度');
  near(r.sounds('dash')[0][1].volume, S.SUN_RAMP.HissVolume);
  assert.deepEqual([r.sounds('dash')[0][1].pitch, r.sounds('dry_fire')[0][1].pitch], [S.SUN_RAMP.HissPitch, S.SUN_RAMP.ClackPitch]);
  // 一路掉到 0：每秒 2.5，只喷那一口；凉下来就不冒火星了
  const at = sun.heat;
  r.run(0.1, {});
  near(sun.heat, at - 0.1 * ramp.coolRate, '回落速度', 1e-9);
  r.run(1, {});
  assert.deepEqual([sun.heat, sun.vents], [0, 1]);
  const quiet = r.count('sunHeat');
  r.run(0.5, {});
  assert.equal(r.count('sunHeat'), quiet);
  // 只烧到微温（不到 0.45）就松手：不喷
  r.run(0.8, { firing: true });
  assert.ok(sun.heat < S.SUN_RAMP.VentHeat && sun.heat > 0.3);
  r.run(1.5, {});
  assert.deepEqual([sun.heat, sun.vents], [0, 1]);
  // 烧到六成松手：喷一小口（嘶声比过载那口轻）
  r.run(0.6 * ramp.time, { firing: true });
  r.run(0.6, {});
  assert.equal(sun.vents, 2);
  assert.ok(r.sounds('dash')[1][1].volume < r.sounds('dash')[0][1].volume * 0.8);
  near(r.fxCalls.findLast(c => c[0] === 'sunVent')[1][2], 0.6, '回落前的热度', 0.02);
  // 刚喷过又点了一下：0.8 秒内不再喷第二口（只是合上）
  r.step(1 / 60, { firing: true });
  r.run(0.55, {});
  assert.equal(sun.vents, 2, '刚喷过');
  r.run(2, {});
  // 隔够了再来：照喷
  r.run(1.5, { firing: true });
  r.run(0.6, {});
  assert.equal(sun.vents, 3);
});

test('逐日机铳·换弹 / 暂停 / 不在手上 / 切枪：换弹只慢慢掉、换完接着烧；暂停原样留着；不在手上照掉但不出声；stop 清零', async () => {
  const r = await sunRig();
  const { S, sun, ramp, d } = r;
  r.run(2.5, { firing: true });
  // 换弹（2.6 秒）：一开始就算回落（喷一口汽、过载结束），但只按每秒 0.25 掉
  r.step(1 / 60, { reloading: true });
  assert.deepEqual([sun.overdrive, sun.vents, sun.firing], [false, 1, false]);
  r.run(d.reloadTime - 1 / 60, { reloading: true });
  near(sun.heat, 1 - d.reloadTime * ramp.reloadCoolRate, '换完弹还剩的底火', 1e-9);
  assert.ok(sun.heat > 0.3, '底火还够散热片冒火星');
  assert.equal(sun.vents, 1);
  // 换完接着打：从底火烧回过载比冷枪快得多，再点一次火
  const left = (1 - sun.heat) * ramp.time;
  r.run(left - 2 / 60, { firing: true });
  assert.equal(sun.ignitions, 1);
  r.run(4 / 60, { firing: true });
  assert.deepEqual([sun.heat, sun.ignitions], [1, 2]);
  assert.ok(left < ramp.time * 0.7);
  // 暂停 / 弹窗：update 不跑；万一跑了 dt = 0 / 非法值也不动、不出声
  const fx0 = r.fxCalls.length, au0 = r.audio.length;
  for (const bad of [0, -1, NaN]) { r.step(bad, {}); r.step(bad, { firing: true }); r.step(bad, { away: true }); }
  assert.deepEqual([sun.heat, r.fxCalls.length, r.audio.length], [1, fx0, au0]);
  // 手上不是它（碎刃 / 空手 / 别的枪，frame = null）：照掉、不喷汽、不出声、不算在开火
  r.step(0.1, { away: true });
  near(sun.heat, 1 - 0.1 * S.SUN_RAMP.AwayCoolRate);
  assert.deepEqual([sun.firing, sun.blazing, sun.vents, r.fxCalls.length, r.audio.length], [false, false, 1, fx0, au0]);
  r.run(1, { away: true });
  assert.equal(sun.heat, 0);
  // 再拿回来接着烧：不在手上的那段把「该喷汽」也作废了，不会一回来就喷
  r.run(1.5, { firing: true });
  r.step(0.05, { away: true });
  r.run(1, {});
  assert.equal(sun.vents, 1);
  // 切枪 / 死亡 / 换关：清零，不出声
  r.run(2.5, { firing: true });
  const fx1 = r.fxCalls.length, au1 = r.audio.length;
  sun.stop();
  assert.deepEqual([sun.heat, sun.overdrive, sun.firing, sun.blazing, r.fxCalls.length, r.audio.length], [0, false, false, false, fx1, au1]);
  r.run(1, {});
  assert.deepEqual([sun.heat, sun.vents], [0, 1], '清零之后不补喷');
  // 别的枪的帧（Arsenal 只把自己的帧传进来；万一传错了：定义里没有 ramp 就当不在手上）
  sun.heat = 0.5;
  sun.update(0.1, { inst: gun('rifle'), R: resolve(gun('rifle')), firing: true, reloading: false, sinceShot: 0 });
  near(sun.heat, 0.5 - 0.1 * S.SUN_RAMP.AwayCoolRate);
});

test('逐日机铳·过载的一发：穿透 +1 / 伤害 ×1.15 / 粗曳光，枪口日芒、叠一声脆响、打中迸金星；冷枪什么都不加；结算里重入不乱', async () => {
  const r = await sunRig();
  const { S, sun, d } = r;
  const w = r.inst;
  // 冷枪 / 没到过载：原样交给弹道，不出特效、不叠声
  sun.emit(shotOf(w, { mult: 2 }));
  sun.heat = 0.99;
  sun.emit(shotOf(w, { mult: 2 }));
  assert.deepEqual(r.host.calls.map(c => [c.kind, c.mods, c.onHit, c.tracerScale, c.shot.mult]), [['hitscan', null, null, 1, 2], ['hitscan', null, null, 1, 2]]);
  assert.deepEqual([r.fxCalls.length, r.audio.length], [0, 0]);
  // 过载
  sun.heat = 1;
  sun.emit(shotOf(w, { mult: 2, forceCrit: true, spread: 0.01 }));
  const call = r.host.calls.at(-1);
  assert.deepEqual([call.mods.pierceBonus, call.mods.full, call.mods.strength, call.tracerScale, call.shot.forceCrit, call.shot.spread], [d.ramp.overdrive.pierce, false, 1, d.ramp.overdrive.tracerMult, true, 0.01]);
  near(call.shot.mult, 2 * d.ramp.overdrive.damageMult);
  assert.equal(call.shot.inst, w);
  const burst = r.fxCalls.at(-1);
  assert.deepEqual([burst[0], burst[1][2], burst[1][3]], ['sunOverdrive', S.SUN_RAMP.Gold, false]);
  assert.deepEqual(r.sounds('shot_smg').map(a => [a[1].volume, a[1].pitch > 1.4]), [[S.SUN_RAMP.CrackVolume, true]]);
  // 命中回调：只出金星，不结算；没结算（null）/ 打在免疫上 / 缺落点的不出
  const point = new THREE.Vector3(0, 1, -8), dir = new THREE.Vector3(0, 0, -1);
  const foe = fakeEnemy(0, 0, -8);
  call.onHit(foe, { base: 7, point, direction: dir }, { dealt: 7, killed: true });
  call.onHit(foe, { base: 7, point, direction: dir }, null);
  call.onHit(foe, { base: 7, point, direction: dir }, { dealt: 0, immune: true });
  call.onHit(foe, { base: 7 }, { dealt: 7 });
  const hits = r.fxCalls.filter(c => c[0] === 'sunHit');
  assert.equal(hits.length, 1, '打死的那一下也迸（敌人倒不倒下都不影响）');
  assert.ok(hits[0][1][0].equals(point) && hits[0][1][1].equals(dir) && hits[0][1][2] === S.SUN_RAMP.Gold);
  assert.equal(foe.hits.length, 0, '机制模块自己不结算伤害');
  // 带元素的一发：日芒 / 金星用元素色
  sun.emit(shotOf(w, { element: 'corrode' }));
  r.host.calls.at(-1).onHit(foe, { base: 7, point, direction: dir }, { dealt: 7 });
  assert.equal(r.fxCalls.findLast(c => c[0] === 'sunOverdrive')[1][2], T.ELEMENT_COLORS.corrode);
  assert.equal(r.fxCalls.findLast(c => c[0] === 'sunHit')[1][2], T.ELEMENT_COLORS.corrode);

  // 重入：结算里同步又开了一枪——里层换一份新的修饰，外层那份不被踩；结算抛错也要把重入标记放回去
  const stub = sunCtx();
  const seen = [];
  let nest = 1, boom = false;
  const host = {
    ...fakeHost(),
    hitscan(shot, mods) {
      seen.push({ shot, mods, mult: shot.mult, pierce: mods.pierceBonus });
      if (boom) throw new Error('结算炸了');
      if (nest-- > 0) {
        own.emit(shotOf(w, { mult: 5 }));
        seen.push({ after: true, mult: shot.mult, pierce: mods.pierceBonus });
      }
    },
  };
  const own = new S.SunRamp(stub.ctx, host);
  own.heat = 1;
  own.emit(shotOf(w, { mult: 2 }));
  assert.equal(seen.length, 3);
  assert.notEqual(seen[0].shot, seen[1].shot);
  assert.notEqual(seen[0].mods, seen[1].mods);
  near(seen[0].mult, 2 * 1.15);
  near(seen[1].mult, 5 * 1.15);
  near(seen[2].mult, 2 * 1.15, '里层那一发没有改到外层的');
  assert.equal(seen[2].pierce, 1);
  boom = true;
  assert.throws(() => own.emit(shotOf(w)), /结算炸了/);
  boom = false;
  own.emit(shotOf(w));
  assert.equal(seen.at(-1).shot, seen[0].shot, '抛错之后不算在重入里：又用回复用的那份');
});

test('逐日机铳·实装：真的 WeaponSystem 里按住越打越快、2.2 秒进过载多穿一个；松手回落、换弹留底火、打空 / 切枪 / 无限弹药 / 换关各有各的对法', async () => {
  const S = await load('weapons/arsenal/SunRamp.ts');
  const h = await weaponRig();
  const d = def('sunchaser');
  const a = fakeEnemy(0, 0, -8), b = fakeEnemy(0, 0, -12);
  h.enemies.push(a, b);
  const w = h.equip('sunchaser');
  const sun = h.ws.arsenal.sun;
  const names = n => h.fxCalls.filter(c => c[0] === n);
  // 按住：第一秒比冷枪射速多不了几发，烧满时一共约 22 发
  h.keys.add('fire'); h.pressed.add('fire');
  h.idle(1);
  const first = h.fired();
  assert.ok(first >= 8 && first <= 9, `第一秒 ${first} 发（冷枪 7 发 / 秒，边打边热）`);
  assert.equal(b.hits.length, 0, '没过载：不穿透');
  near(h.ws.chargeProgress, 1 / d.ramp.time, '热度给 HUD', 0.02);
  assert.deepEqual([h.vm.state.overdrive, !!h.vm.state.firing], [false, false]);
  h.idle(d.ramp.time - 1 + 2 / 60);
  assert.deepEqual([sun.heat, h.ws.chargeProgress, h.ws.gaugeLabel, sun.ignitions], [1, 1, '热度', 1]);
  const toFull = h.fired();
  assert.ok(Math.abs(toFull - S.rampShotsToFull(d.ramp, d.fireRate)) <= 2, `烧满时打了 ${toFull} 发`);
  assert.equal(names('sunOverdrive').filter(c => c[1][3] === true).length, 1, '进过载的大日芒只一次');
  assert.equal(h.audio.filter(x => x[0] === 'skill_fire').length, 1);
  assert.equal(h.vm.kicks.length, 1, '进过载的枪模轻震');
  // 过载的一秒：13 发左右，每发穿到后排、×1.15，枪声更高、叠脆响，枪口日芒、命中金星
  const burstsBefore = names('sunOverdrive').length, hitsB = b.hits.length, sparks = names('sunHit').length;
  h.idle(1);
  const hot = h.fired() - toFull;
  assert.ok(hot >= 12 && hot <= 14, `过载一秒 ${hot} 发`);
  assert.equal(b.hits.length - hitsB, hot, '每发都穿到后排');
  near(a.hits.at(-1).base, d.damage * d.ramp.overdrive.damageMult, '前排吃 ×1.15', 1e-9);
  near(b.hits.at(-1).base, d.damage * d.ramp.overdrive.damageMult * 0.85, '后排再吃穿透衰减', 1e-9);
  assert.deepEqual([a.hits.at(-1).source, a.hits.at(-1).weaponUid, a.hits.at(-1).procDepth], ['weapon', w.uid, 0]);
  assert.equal(names('sunOverdrive').length - burstsBefore, hot);
  assert.equal(names('sunHit').length - sparks, hot * 2);
  assert.equal(h.audio.filter(x => x[0] === 'shot_smg').length, names('sunOverdrive').filter(c => c[1][3] === false).length);
  const shots = h.audio.filter(x => x[0] === d.sfx);
  assert.ok(shots[0][1].pitch < d.sfxPitch * 1.07 && shots.at(-1)[1].pitch > d.sfxPitch * S.SUN_RAMP.HotPitch * 0.93, '枪声随热度升调');
  assert.deepEqual([h.vm.state.heat, h.vm.state.overdrive, h.vm.state.firing], [1, true, true], '过载连射：第一人称算持续开火');
  assert.equal(w.mag, d.mag - h.fired());
  // 松手：0.4 秒还是满的，再过一会儿开始掉、喷一口汽；一秒后凉透
  h.keys.delete('fire');
  h.idle(0.4);
  assert.deepEqual([h.ws.chargeProgress, h.vm.state.firing, names('sunVent').length], [1, false, 0]);
  h.idle(0.3);
  assert.ok(sun.heat < 1 && sun.heat > 0.2);
  assert.equal(names('sunVent').length, 1);
  h.idle(0.6);
  assert.deepEqual([sun.heat, h.ws.chargeProgress, names('sunVent').length], [0, 0, 1]);
  // 换弹：不清热度，只慢慢掉（2.6 秒掉 0.65）；换完接着打用不了多久又过载
  h.keys.add('fire'); h.pressed.add('fire');
  h.idle(d.ramp.time + 0.1);
  h.keys.delete('fire');
  assert.equal(sun.heat, 1);
  h.pressed.add('reload');
  h.frame();
  assert.equal(h.ws.isReloading, true);
  h.idle(1);
  near(sun.heat, 1 - (1 + 1 / 60) * d.ramp.reloadCoolRate, '换弹一秒', 0.01);
  h.idle(d.reloadTime - 1 + 0.05);
  assert.deepEqual([h.ws.isReloading, w.mag], [false, d.mag]);
  near(sun.heat, 1 - d.reloadTime * d.ramp.reloadCoolRate, '换完弹的底火', 0.01);
  // 刚换完不会立刻掉：停火延迟从换弹结束重新算（给 0.5 秒接着打），过了才快速回落
  h.idle(0.35);
  near(sun.heat, 1 - d.reloadTime * d.ramp.reloadCoolRate, '换完 0.4 秒内底火还在', 0.01);
  h.idle(0.3);
  assert.ok(sun.heat < 0.2, '一直不打：照样回落');
  // 打空又没有备弹：扳机还按着也不算开火，0.5 秒后照样回落
  sun.heat = 1;
  w.mag = 3;
  w.reserve = 0;
  const firedBefore = h.fired();
  h.keys.add('fire'); h.pressed.add('fire');
  h.idle(1.5);
  assert.equal(h.fired() - firedBefore, 3);
  assert.deepEqual([w.mag, h.ws.isReloading], [0, false]);
  assert.ok(sun.heat < 0.2, '打空了扳机按着也会凉');
  h.keys.delete('fire');
  // 无限弹药（猎隼的技能之类）：不耗弹、不换弹，过载能一直撑着
  w.mag = 5;
  w.reserve = d.reserve;
  h.ctx.run.flags.infiniteAmmo = 1;
  h.keys.add('fire'); h.pressed.add('fire');
  h.idle(d.ramp.time + 1.5);
  assert.deepEqual([w.mag, sun.heat, h.ws.isReloading], [5, 1, false]);
  h.ctx.run.flags.infiniteAmmo = 0;
  h.keys.delete('fire');
  h.frame();
  // 暂停 / 弹窗（离开 playing）：热度照留
  h.ws.arsenal.pause();
  assert.equal(sun.heat, 1);
  // 切枪：清零，计量跟着没了；切回来是冷枪
  const fxBefore = h.fxCalls.length;
  h.ws.slots = [w, gun('rifle')];
  h.pressed.add('weapon2');
  h.frame();
  assert.deepEqual([h.ws.active.defId, sun.heat, h.ws.chargeProgress, h.ws.gaugeLabel], ['rifle', 0, 0, undefined]);
  h.idle(1);
  assert.equal(h.fxCalls.slice(fxBefore).filter(c => String(c[0]).startsWith('sun')).length, 0, '切走不喷汽、不冒火星');
  h.pressed.add('weapon1');
  h.frame();
  h.idle(0.6);
  assert.deepEqual([h.ws.active.defId, h.ws.chargeProgress, h.vm.state.heat], ['sunchaser', 0, 0]);
  // 换关：清零
  sun.heat = 0.8;
  h.ws.clear();
  assert.deepEqual([sun.heat, sun.firing], [0, false]);
});

test('逐日机铳·特效：火星按热度限流（越热越密、低画质更稀）、日芒是垂直于射向的一圈、进过载更大、命中 / 喷汽逐帧有上限，没有池化网格', async () => {
  const X = await load('fx/guns/SunchaserFx.ts');
  const made = { glow: 0, smoke: 0, sparks: 0, sphere: 0, light: 0 };
  const sparkVel = [];
  let now = 0, quality = 1, bad = 0;
  const finite = args => { if (!args.every(v => typeof v !== 'number' || Number.isFinite(v))) bad++; };
  const root = new THREE.Group();
  const kit = {
    glow: { spawn(style, ...a) { finite(a); made.glow++; } }, smoke: { spawn(style, ...a) { finite(a); made.smoke++; } },
    sparks: { spawn(...a) { finite(a); made.sparks++; sparkVel.push(new THREE.Vector3(a[3], a[4], a[5])); } },
    trails: {}, ground: {}, flashes: { sphere() { made.sphere++; } }, root,
    count: n => Math.max(1, Math.round(n * quality)), now: () => now, light() { made.light++; }, groundBelow: () => 0,
  };
  const fx = new X.SunchaserFx(kit);
  const reset = () => { Object.keys(made).forEach(k => { made[k] = 0; }); sparkVel.length = 0; };
  const tick = (dt = 1 / 60) => { now += dt; fx.update(dt); };
  const pos = new THREE.Vector3(0.2, 1.5, -0.6), aim = new THREE.Vector3(0, 0, -1);
  assert.equal(root.children.length, 0, '只用现成的粒子 / 火花 / 闪光球池，不挂自己的网格');
  /** 照游戏里那样每帧报一次热度，报一秒，数冒了几颗火星 */
  const emberRate = heat => { reset(); for (let i = 0; i < 60; i++) { fx.sunHeat(pos, aim, heat); tick(); } return made.glow; };
  assert.equal(emberRate(0.2), 0, '不到 0.3 不冒');
  const warm = emberRate(0.5), hotter = emberRate(0.9);
  assert.ok(warm >= 5 && warm <= 8 && hotter > warm, `半热每秒 ${warm} 颗、九成 ${hotter} 颗`);
  assert.equal(made.sparks, 0, '没过载：只有飘的火星，没有往外窜的细丝');
  const od = emberRate(1);
  assert.ok(od >= 18 && od <= 26 && od > hotter, `过载每秒 ${od} 颗`);
  assert.equal(made.sparks, od, '过载：每颗带一道细丝');
  assert.ok(made.smoke >= od / 2 - 1 && made.smoke <= od / 2 + 1, '隔一颗带一缕热气');
  // 同一时刻连着报：只冒一颗；每帧最多两处
  tick(1);
  reset();
  for (let i = 0; i < 9; i++) fx.sunHeat(pos, aim, 1);
  assert.equal(made.glow, 1);
  // 低画质：更稀
  quality = 0.45;
  const low = emberRate(1);
  assert.ok(low < od * 0.7 && low > 0, `低画质过载每秒 ${low} 颗`);
  quality = 1;
  // 日芒：一圈垂直于射向的光丝（径向速度远大于沿射向的），外加一颗星芒；一帧最多两圈
  tick();
  reset();
  fx.sunOverdrive(pos, aim, 0xffc23a, false);
  assert.deepEqual([made.sparks, made.glow, made.sphere, made.light], [7, 1, 0, 0]);
  for (const v of sparkVel) assert.ok(Math.hypot(v.x, v.y) > Math.abs(v.z) * 3, '光丝在垂直于射向的平面里甩出去');
  const sum = sparkVel.reduce((s, v) => s.add(v), new THREE.Vector3());
  assert.ok(Math.hypot(sum.x, sum.y) < sparkVel.reduce((s, v) => s + v.length(), 0) * 0.45, '四面都有（不偏向一边）');
  const reach = Math.max(...sparkVel.map(v => v.length())) * 0.065;
  assert.ok(reach < 0.35, `平时的日芒飞不出 ${reach.toFixed(2)} 米（镜头前，不糊屏）`);
  fx.sunOverdrive(pos, aim, 0xffc23a, false);
  fx.sunOverdrive(pos, aim, 0xffc23a, false);
  assert.equal(made.sparks, 14, '第三圈被限流');
  // 进过载的那一下：不占名额，更大的一圈 + 小闪光球 + 星芒 + 借灯
  fx.sunOverdrive(pos, aim, 0xffc23a, true);
  assert.deepEqual([made.sparks, made.sphere, made.light], [14 + 16, 1, 1]);
  assert.ok(made.glow >= 2 + 1 + 4);
  // 命中金星：往射手这一侧迸；一帧最多四处
  tick();
  reset();
  for (let i = 0; i < 7; i++) fx.sunHit(new THREE.Vector3(0, 1, -8), aim, 0xffc23a);
  assert.deepEqual([made.sparks, made.glow], [4 * 3, 4]);
  for (const v of sparkVel) assert.ok(v.z > 0, '朝弹道的反方向（回头迸）');
  // 喷汽：两侧各一口，越热越多；一帧一口
  tick();
  reset();
  fx.sunVent(pos, aim, 1);
  assert.deepEqual([made.smoke, made.sparks, made.glow], [10, 4, 4]);
  assert.ok(sparkVel.some(v => v.x > 3) && sparkVel.some(v => v.x < -3), '白丝往两边喷');
  fx.sunVent(pos, aim, 1);
  assert.equal(made.smoke, 10);
  tick();
  reset();
  fx.sunVent(pos, aim, 0.45);
  assert.deepEqual([made.smoke, made.glow], [6, 2], '半热：小一口');
  // 朝天 / 朝地打也算得出方向；非法的方向 / 热度：不出、不崩、不出怪数
  tick();
  reset();
  for (const d of [new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -1, 0)]) { fx.sunOverdrive(pos, d, 0xffc23a, true); fx.sunHeat(pos, d, 1); tick(); fx.sunVent(pos, d, 1); tick(); }
  assert.ok(made.sparks > 30 && made.smoke >= 20);
  reset();
  for (const d of [new THREE.Vector3(), new THREE.Vector3(NaN, 0, 0), null]) {
    fx.sunHeat(pos, d, 1); fx.sunOverdrive(pos, d, 0xffc23a, false); fx.sunOverdrive(pos, d, 0xffc23a, true); fx.sunVent(pos, d, 1);
  }
  fx.sunHeat(pos, aim, NaN);
  assert.deepEqual(made, { glow: 0, smoke: 0, sparks: 0, sphere: 0, light: 0 });
  fx.sunHit(pos, new THREE.Vector3(), 0xffc23a);
  fx.sunVent(pos, aim, NaN);
  assert.ok(made.sparks > 0 && made.smoke > 0, '命中方向不合法就往上迸；喷汽的热度不合法按最小的一口');
  assert.equal(bad, 0, '没有 NaN / Infinity 进粒子池');
  // 换关：限流计时复位（特效时间回拨也不会卡住不冒）
  fx.clear();
  now = 0;
  reset();
  fx.sunHeat(pos, aim, 1);
  assert.equal(made.glow, 1);
});

test('逐日机铳·枪模：热套从暗红烧到亮金、日轮瞄具按热度一道道点亮、散热片过载弹开 / 回落合上、三管轮流后坐、过载才有枪口日芒；瞄具在准线上', async () => {
  const M = await modelGraph.load('weapons/WeaponModels.ts');
  const m = await gunModel('sunchaser');
  const d = def('sunchaser');
  for (const name of ['finL', 'finR', 'glow', 'sight', 'burst', 'key']) assert.ok(m.parts[name]?.isObject3D, `parts.${name}`);
  assert.equal(m.parts.sight.name, 'sight', '美术接管枪身后仍保留程序化（PROCEDURAL_PARTS）');
  // 独享材质：热套 / 格栅 / 日芒，各模型各一份（随第一人称模型释放）
  const other = await gunModel('sunchaser');
  assert.equal(m.ownedMats.length, 3);
  for (let i = 0; i < 3; i++) assert.ok(m.ownedMats[i].isMeshBasicMaterial && m.ownedMats[i] !== other.ownedMats[i]);
  const [heatMat, ventMat, rayMat] = m.ownedMats;
  const tubes = m.parts.glow.children;
  assert.equal(tubes.length, 3, '三根枪管各一个子组');
  for (const t of tubes) assert.ok(t.children.some(c => c.material === heatMat), '每根都套着热套');
  const lum = c => c.r + c.g + c.b;
  // 热度 → 颜色：越热越亮，满热是亮金；越界 / 非法值钳住
  const col = h => M.sunHeatColor(h, new THREE.Color());
  let prev = -1;
  for (let i = 0; i <= 20; i++) { const l = lum(col(i / 20)); assert.ok(l > prev, `热度 ${i / 20}`); prev = l; }
  assert.equal(col(1).getHex(), 0xffc23a);
  assert.equal(col(0.35).getHex(), 0x9a1f0c);
  assert.deepEqual([col(9).getHex(), col(-1).getHex(), col(NaN).getHex()], [0xffc23a, col(0).getHex(), col(0).getHex()]);
  const state = o => ({ sinceShot: 99, reloading: false, heat: 0, overdrive: false, aimT: 0, ammoFrac: 1, ...o });
  const run = (o, frames = 60) => { for (let i = 0; i < frames; i++) m.anim(state(o), 1 / 60, 1 + i / 60); };
  const rays = m.parts.sight.children.filter(c => c.isMesh && c.material.color?.getHex() === 0xffd76a);
  assert.equal(rays.length, 8, '日轮一圈八道日芒');
  const litN = () => rays.filter(x => x.visible).length;
  const fin = () => m.parts.finR.rotation.z;
  // 静止样子（掉落 / 图鉴，没人调 anim）：冷枪——散热片合着、日芒都藏着
  assert.deepEqual([fin(), m.parts.finL.rotation.z, litN(), m.parts.burst.visible], [0, 0, 0, false]);
  assert.ok(m.parts.burst.scale.x < 0.01, '枪口日芒平时缩成一点（不撑大包围盒）');
  // 冷枪
  run({});
  const cold = lum(heatMat.color);
  assert.deepEqual([litN(), fin()], [0, 0]);
  // 半热：点亮四道，散热片只是微张，热套暗红偏橙
  run({ heat: 0.5 });
  assert.equal(litN(), 4);
  assert.deepEqual(rays.map(x => x.visible), rays.map((_, i) => i < 4), '按顺序一道道亮');
  assert.ok(fin() > 0.08 && fin() < 0.25, `半热微张 ${fin().toFixed(3)}`);
  assert.ok(lum(heatMat.color) > cold * 3 && lum(ventMat.color) < lum(heatMat.color));
  run({ heat: 0.99 });
  assert.equal(litN(), 7);
  const warm = fin(), hot = lum(heatMat.color);
  // 过载：全亮；散热片弹开（欠阻尼：先冲过头再回来），左右对称；热套更亮
  let peak = 0;
  for (let i = 0; i < 90; i++) { m.anim(state({ heat: 1, overdrive: true }), 1 / 60, 3 + i / 60); peak = Math.max(peak, fin()); }
  assert.equal(litN(), 8);
  assert.ok(Math.abs(fin() - 1.85) < 0.03 && peak > 1.9 && fin() > warm + 1.4, `全开 ${fin().toFixed(3)}，过冲到 ${peak.toFixed(3)}`);
  assert.equal(m.parts.finL.rotation.z, -fin());
  assert.ok(lum(heatMat.color) > hot);
  // 回落：合上（不会合过头穿进机匣）
  let low = 9;
  for (let i = 0; i < 120; i++) { m.anim(state({ heat: 0 }), 1 / 60, 5 + i / 60); low = Math.min(low, fin()); }
  assert.ok(fin() < 0.01 && low >= 0, `合上 ${fin().toFixed(4)}，最低 ${low}`);
  assert.equal(litN(), 0);
  // 开火：三根枪管轮流后坐（左 → 中 → 右 → 左），弹鼓的转盘每发转一格
  const kick = () => tubes.map(t => t.position.z > 0.004);
  /** 开一枪：距上一发的秒数掉回接近 0 的那一帧 */
  const shoot = o => m.anim(state({ sinceShot: 0.002, ...o }), 1 / 60, 8);
  /** 之后的 n 帧（距上一发越来越久，不算开火） */
  const settle = (o, n = 20) => { for (let k = 0; k < n; k++) m.anim(state({ sinceShot: 0.01 + k / 60, ...o }), 1 / 60, 8); };
  assert.deepEqual(kick(), [false, false, false]);
  const key0 = m.parts.key.rotation.x;
  const order = [];
  for (let i = 0; i < 4; i++) {
    shoot({});
    order.push(kick().indexOf(true));
    assert.equal(kick().filter(Boolean).length, 1, '一发只缩一根');
    settle({});
  }
  assert.deepEqual(order, [0, 1, 2, 0]);
  assert.deepEqual(kick(), [false, false, false], '缩回去了');
  assert.ok(m.parts.key.rotation.x > key0 + 2, '转盘转了四格');
  // 枪口日芒：没过载不亮；过载的那一发亮 55 ms、每发转一个角度；开镜时缩小
  shoot({ heat: 0.9 });
  assert.equal(m.parts.burst.visible, false);
  settle({ heat: 0.9 }, 6);
  shoot({ heat: 1, overdrive: true });
  assert.equal(m.parts.burst.visible, true);
  const size = m.parts.burst.scale.x, roll = m.parts.burst.rotation.z;
  assert.ok(size > 0.5 && rayMat.opacity > 0.9);
  settle({ heat: 1, overdrive: true }, 6);
  assert.equal(m.parts.burst.visible, false, '55 ms 就灭');
  shoot({ heat: 1, overdrive: true, aimT: 1 });
  assert.ok(Math.abs(m.parts.burst.scale.x - size * 0.5) < 1e-6, '开镜缩一半');
  assert.notEqual(m.parts.burst.rotation.z, roll);
  m.anim(state({ sinceShot: 0.04, heat: 1, overdrive: true }), 1 / 60, 8);
  assert.ok(m.parts.burst.visible && rayMat.opacity < 0.6 && m.parts.burst.scale.x > size, '一边变大一边淡掉');
  m.anim(state({ sinceShot: 0.07, heat: 1, overdrive: true }), 1 / 60, 8);
  assert.deepEqual([m.parts.burst.visible, m.parts.burst.scale.x < 0.01], [false, true]);
  // 掉帧 / 暂停 / 缺字段的状态：不出怪数
  for (const dt of [0, 5, NaN, -1]) m.anim(state({ heat: 1, overdrive: true, sinceShot: 0.01 }), dt, 9);
  m.anim({ sinceShot: NaN, reloading: false }, 1 / 60, 9);
  m.anim(state({ heat: NaN }), 1 / 60, 9);
  assert.ok(Number.isFinite(fin() + tubes[0].position.z + m.parts.key.rotation.x + lum(heatMat.color) + m.parts.burst.scale.x));
  // 瞄具：觇环 / 准星环的环心 = −aimOffset.y；视线（x = 0、这个高度，从照门到枪口）上除了这两个环没有任何部件——散热片全开时也一样
  const sightY = -d.aimOffset[1];
  const rings = [];
  const blockers = g => {
    g.root.updateMatrixWorld(true);
    const out = [];
    g.root.traverse(o => {
      if (!o.isMesh) return;
      if (o.geometry.type === 'TorusGeometry') { if (g === fresh) rings.push(o); return; }
      const box = new THREE.Box3().setFromObject(o);
      if (box.min.x < 0.004 && box.max.x > -0.004 && box.min.y < sightY + 0.004 && box.max.y > sightY - 0.004) out.push(o);
    });
    return out;
  };
  const fresh = await gunModel('sunchaser');
  assert.equal(blockers(fresh).length, 0, '冷枪：视线上没有东西');
  assert.equal(rings.length, 2);
  for (const ring of rings) { near(ring.position.y, sightY, '环心高度'); assert.equal(ring.position.x, 0); }
  assert.ok(Math.min(...rings.map(x => x.position.z)) < -0.4 && Math.max(...rings.map(x => x.position.z)) > 0, '一前一后');
  for (let i = 0; i < 90; i++) fresh.anim(state({ heat: 1, overdrive: true }), 1 / 60, i / 60);
  assert.equal(blockers(fresh).length, 0, '散热片全开：还是没有东西挡着');
  const wing = new THREE.Box3().setFromObject(fresh.parts.finR);
  assert.ok(wing.max.y < sightY && wing.min.x > 0.03, '掀开的散热片在视线下方、偏在一侧');
  // 弹鼓在握把前、护木后，换弹握点（WeaponHandling 的 load）就在鼓身上
  const H = await load('weapons/WeaponHandling.ts');
  const drum = new THREE.Box3().setFromObject(fresh.mag);
  const loadAt = new THREE.Vector3(...H.WEAPON_HANDLING.sunchaser.load);
  assert.ok(drum.clone().expandByScalar(0.02).containsPoint(loadAt), '换弹时左手抓的是弹鼓');
});

test('逐日机铳·枪口日芒的着色器预热：刚拿上手以全透明画出来、真的画过一帧才藏；常驻材质各模型共用、不随模型释放；双面加法材质一遍画完', async () => {
  const m = await gunModel('sunchaser'), other = await gunModel('sunchaser');
  const rayMat = m.ownedMats[2];
  const burst = m.parts.burst;
  const keeper = burst.children.find(c => c.isMesh && c.material !== rayMat);
  const keeper2 = other.parts.burst.children.find(c => c.isMesh && c.material !== other.ownedMats[2]);
  assert.ok(keeper && keeper2 && keeper.material === keeper2.material, '常驻材质是模块级的一份');
  assert.ok(!m.ownedMats.includes(keeper.material), '不放进 ownedMats：模型释放了它还在，着色器程序一直有人引用');
  assert.deepEqual([keeper.frustumCulled, keeper.material.opacity], [false, 0], '不参与视锥剔除（枪口在画面外也画得到）、永远全透明');
  // 和日芒同一档着色器变体：参数一样；加法 + 不写深度的双面材质一遍画完（three 默认背面、正面各画一遍）
  for (const k of ['transparent', 'blending', 'depthWrite', 'toneMapped', 'side', 'forceSinglePass', 'fog', 'vertexColors']) assert.equal(keeper.material[k], rayMat[k], k);
  assert.deepEqual([rayMat.forceSinglePass, rayMat.side, rayMat.transparent, rayMat.depthWrite, rayMat.blending], [true, THREE.DoubleSide, true, false, THREE.AdditiveBlending]);
  for (const file of ['fx/guns/GlaiveFx.ts', 'fx/guns/ArcChainFx.ts']) assert.match(src(file), /side: THREE\.DoubleSide, forceSinglePass: true/, `${file} 的池化弧光 / 电环同样一遍画完`);
  // 静止样子（掉落 / 图鉴，没人调 anim）：藏着
  assert.equal(burst.visible, false);
  const rest = { sinceShot: 99, reloading: false, heat: 0, overdrive: false, aimT: 0, ammoFrac: 1 };
  // 拿上手的头几帧：日芒以全透明、缩成一点的样子留在画面里，等渲染器真的画到它（着色器在拿枪的这一下编好，不等到第一次过载）
  m.anim(rest, 1 / 60, 0);
  assert.deepEqual([burst.visible, rayMat.opacity, burst.scale.x < 0.01], [true, 0, true]);
  m.anim(rest, 1 / 60, 0.02);
  assert.equal(burst.visible, true, '还没画到：接着等');
  keeper.onBeforeRender();
  m.anim(rest, 1 / 60, 0.04);
  assert.equal(burst.visible, false, '画过一帧就藏回去');
  // 没有渲染器来画（测试 / 图鉴里转着看）：到数就不再等
  for (let i = 0; i < 40; i++) other.anim(rest, 1 / 60, i / 60);
  assert.equal(other.parts.burst.visible, false);
  // 预热期间过载开火：日芒照常亮
  const hot = await gunModel('sunchaser');
  hot.anim({ ...rest, sinceShot: 0.002, heat: 1, overdrive: true }, 1 / 60, 0);
  assert.ok(hot.parts.burst.visible && hot.ownedMats[2].opacity > 0.9 && hot.parts.burst.scale.x > 0.5);
  // 特效的换关预编译每关都做（藏着等用的池化网格——爆竹钉的纸筒等——靠它；只按雾类型判断会漏掉灯数变了的关）
  assert.doesNotMatch(src('fx/Fx.ts'), /compiledFog/);
});

// ══ 逐日机铳（sunchaser）· 止 ══
