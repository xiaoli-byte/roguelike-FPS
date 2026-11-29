// M11b 第二段（战斗与武器特效）实机核对：一个无头浏览器进 1-1（?debug&dev&debugStage=1-1，亮沙地——最考验特效的明暗），逐帧推进（Game.frame，固定步长），
// 逐把武器开火看第一人称枪口火焰（挂在枪模枪口挂点上）、抛壳、蛊灯；再看弹着点四种地表、受击三层 + 破盾 / 破甲、元素反应、冰爆冰晶、火舌（地火 / 火柱 / 火药爆）、
// 带电的紫红轮廓光，拍 docs/art/review/threejs-migration/m11b-combat-*.jpg；页面报错必须为 0。
//   node scripts/web/m11b-combat-shots.mjs [端口=5723] [输出目录=docs/art/review/threejs-migration]
// worktree 里跑要给 vite 放行主检出的 node_modules（同 ui2-shots.mjs 头注释）。
import { launch } from '../plateau/cdp.mjs';

const port = process.argv[2] ?? '5723';
const out = process.argv[3] ?? 'docs/art/review/threejs-migration';
const only = process.argv[4] ? new Set(process.argv[4].split(',')) : null;
const want = name => !only || only.has(name);
const log = (...a) => console.log('[m11b-combat]', ...a);
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  log(ok ? '✔' : '✖', name, detail);
};

let b = null;
for (let k = 0; k < 4 && !b; k++) {
  try { b = await launch({ width: 1280, height: 720 }); } catch { log('Chromium 没起来，重试', k + 1); }
}
if (!b) throw new Error('Chromium 起不来');
process.on('uncaughtException', async (e) => { console.error(e); try { await b.close(); } catch { /* 已关 */ } process.exit(1); });
process.on('unhandledRejection', async (e) => { console.error(e); try { await b.close(); } catch { /* 已关 */ } process.exit(1); });

const step = s => b.eval(`window.__step(${s})`);
const errorsSince = start => b.logs.slice(start).filter(l => /error|Error|TypeError|undefined is not/.test(l) && !/favicon|DevTools|\[assets\]|net::ERR|load texture blob:/.test(l));

const start = b.logs.length;
await Promise.race([b.goto(`http://127.0.0.1:${port}/?debug&dev&debugStage=1-1`), new Promise((_, rej) => setTimeout(() => rej(new Error('打开页面超时')), 180000))]);
await b.waitFor('window.__game && window.__ctx', 300000);
for (let k = 0; k < 1200 && !b.logs.slice(start).some(l => l.includes('[assets] 已加载')); k++) await new Promise(r => setTimeout(r, 250));
await b.eval(`(() => {
  const g = window.__game, c = window.__ctx;
  window.requestAnimationFrame = () => 0;
  window.__step = (seconds, dt = 1 / 60) => {
    let t = window.__simT ?? performance.now();
    const n = Math.max(1, Math.round(seconds / dt));
    for (let i = 0; i < n; i++) { t += dt * 1000; g.lastFrame = t - dt * 1000; g.frame(t); }
    window.__simT = t;
  };
  const held = new Set(), tap = new Set();
  const down = c.input.down.bind(c.input), pressed = c.input.pressed.bind(c.input);
  c.input.enabled = true;
  c.input.down = a => held.has(a) || tap.has(a) || down(a);
  c.input.pressed = a => { if (tap.has(a)) { tap.delete(a); return true; } return pressed(a); };
  window.__keys = { held, tap };
  return true;
})()`);
await b.eval(`window.__game.startRun("fox"), true`);
for (let k = 0; k < 600; k++) {
  await step(0.1);
  if (await b.eval(`window.__game.state === 'playing' && !!window.__ctx.stage.arena`)) break;
  await new Promise(r => setTimeout(r, 250));
}
await step(1.5);
for (let k = 0; k < 80; k++) {
  const ok = await b.eval(`(() => { const e = window.__ctx.fx.engine; e.warmUp(); return [...e.runtime.group.children].every(m => !m.material?.uniforms?.uMap?.value || m.material.uniforms.uMap.value.image?.width > 1); })()`);
  if (ok) break;
  await new Promise(r => setTimeout(r, 250));
}
// 枪口火焰的形状集也要读完
for (let k = 0; k < 40; k++) {
  const ok = await b.eval(`(() => { const t = window.__ctx.fx.engine.muzzle.baseMat?.uniforms?.uMap?.value; return !!t && t.image?.width > 1; })()`);
  if (ok) break;
  await new Promise(r => setTimeout(r, 250));
}

const god = () => b.eval(`(() => { const p = window.__ctx.player; p.invulnerableTime = 9999; p.hp = p.maxHp(); return true; })()`);
const hold = (a, on = true) => b.eval(`window.__keys.held[${on ? '"add"' : '"delete"'}](${JSON.stringify(a)}), true`);
const tap = a => b.eval(`window.__keys.tap.add(${JSON.stringify(a)}), true`);
const clearFoes = () => b.eval(`(() => { const c = window.__ctx; for (const e of [...c.enemies.list]) if (e.alive) c.combat.damageEnemy(e, { base: 1e7, element: 'none', source: 'status', canCrit: false, procDepth: 2, tags: ['purge'] }); return true; })()`);
const level = (pitch = -0.12, yawOff = 0) => b.eval(`(() => {
  const p = window.__ctx.player;
  window.__home ??= { pos: p.position.clone(), yaw: p.yaw };
  p.teleport(window.__home.pos.clone(), window.__home.yaw + ${yawOff});
  p.pitch = ${pitch}; p.velocity.set(0, 0, 0);
  window.__step(0.1);
  return true;
})()`);
const AT = `const c = window.__ctx, p = c.player, V = p.position.constructor, e = c.fx.engine;
  const f = p.getForward(new V()); f.y = 0; f.normalize();
  const r = new V(f.z, 0, -f.x);
  const at = (d, s, h = 0) => { const x = p.position.x + f.x * d + r.x * s, z = p.position.z + f.z * d + r.z * s; return new V(x, c.world.groundHeight(x, z, p.position.y + 3) + h, z); };`;

/** 换上一把枪（resetForRun：只动武器，弹匣加满），等换枪动作做完 */
async function arm(id) {
  await b.eval(`(() => { const w = window.__ctx.weapons; w.resetForRun(${JSON.stringify(id)}); const a = w.active; if (a) { a.mag = 999; a.reserve = 999; } return true; })()`);
  await step(1.2);
}

/** 开火直到枪口火焰真的画出来（muzzle.last.count 变了），停在那一帧拍 */
async function fireUntilFlash(maxSeconds = 2.5) {
  const count = () => b.eval('window.__ctx.fx.engine.muzzle.last.count');
  const c0 = await count();
  await hold('fire');
  let ok = false;
  for (let k = 0; k < maxSeconds * 60 && !ok; k++) {
    if (k % 40 === 39) { await hold('fire', false); await step(1 / 60); await tap('fire'); await hold('fire'); }
    await step(1 / 60);
    ok = (await count()) !== c0;
  }
  return ok;
}

let shotNo = 0;
const shot = async (name) => { await b.shot(`${out}/m11b-combat-${name}.jpg`); shotNo++; };
await god();

// ── 1. 逐把武器开火：第一人称枪口火焰（形状集面片 + 白热芯 + 火舌，挂在枪模枪口上）──
const guns = ['smg', 'rifle', 'shotgun', 'sniper', 'revolver', 'launcher', 'beam', 'flamer', 'crossbow', 'railgun', 'minigun', 'lantern'];
const onSocket = [];
for (const id of guns) {
  if (!want('muzzle') && !want(id)) continue;
  await level(-0.05);
  await arm(id);
  await god();
  if (id === 'railgun') {
    // 蓄力枪：按住蓄满再松开
    await hold('fire');
    await step(1.1);
    const c0 = await b.eval('window.__ctx.fx.engine.muzzle.last.count');
    await hold('fire', false);
    let ok = false;
    for (let k = 0; k < 30 && !ok; k++) { await step(1 / 60); ok = (await b.eval('window.__ctx.fx.engine.muzzle.last.count')) !== c0; }
    check(`${id}：开火出枪口火焰`, ok);
  } else if (id === 'flamer' || id === 'beam') {
    // 持续射击：按住 0.5 s 看整条火舌 / 光束和枪口
    await hold('fire');
    await step(0.5);
    check(`${id}：开火出枪口火焰`, await b.eval('window.__ctx.fx.engine.muzzle.activeCount > 0'));
  } else if (id === 'lantern') {
    const ok = await fireUntilFlash();
    check(`${id}：开火出枪口火焰`, ok);
    await hold('fire', false);
    // 蛊灯飘出去 0.35 s（近处收小变淡，2.6 m 外全尺寸）
    await step(0.35);
  } else {
    check(`${id}：开火出枪口火焰`, await fireUntilFlash());
  }
  const last = await b.eval('JSON.parse(JSON.stringify(window.__ctx.fx.engine.muzzle.last))');
  onSocket.push(last.onSocket);
  if (want(id) || ['smg', 'shotgun', 'sniper', 'revolver', 'launcher', 'beam', 'flamer', 'crossbow', 'lantern'].includes(id)) await shot(`muzzle-${id}`);
  await hold('fire', false);
  log(id, JSON.stringify(last));
  await step(0.4);
}
if (onSocket.length) check('枪口火焰挂在枪模的枪口挂点上（不是常数枪口）', onSocket.every(Boolean), JSON.stringify(onSocket));

// ── 2. 抛壳：步枪连射 + 霰弹几发，低头看脚边的弹壳 ──
if (want('shells')) {
  await level(-0.05);
  await arm('rifle');
  const e0 = await b.eval('window.__ctx.fx.engine.shells.stats.ejected');
  await hold('fire');
  await step(0.9);
  await hold('fire', false);
  await arm('shotgun');
  await hold('fire');
  await step(1.2);
  await hold('fire', false);
  await b.eval(`(() => { const p = window.__ctx.player; p.pitch = -0.95; p.yaw -= 0.55; return true; })()`);
  await step(0.45);
  await shot('shells');
  const s = await b.eval('JSON.parse(JSON.stringify({ ...window.__ctx.fx.engine.shells.stats, live: window.__ctx.fx.engine.shells.liveCount }))');
  check('抛壳：步枪 / 霰弹抛出弹壳、落地有叮当', s.ejected - e0 >= 6 && s.clinks >= 1 && s.live >= 1, JSON.stringify(s));
  await step(3);
}

// ── 3. 弹着点：石 / 沙 / 冰 / 金属四种地表（预设 + 手绘弹孔） ──
if (want('impacts')) {
  await level(-0.25);
  await b.eval(`(() => { ${AT}
    e.decals.clear();
    const up = new V(0, 1, 0), col = { r: 1, g: 0.79, b: 0.54, a: 1 };
    window.__impacts = () => {
      ['Stone', 'Sand', 'Ice', 'Metal'].forEach((s, i) => {
        for (let k = 0; k < 2; k++) e.impact(at(5 + k * 0.6, -3 + i * 2, 0.02), up, col, 1.1, s, true);
      });
    };
    window.__impacts();
    return true;
  })()`);
  await step(0.05);
  await shot('impacts');
  await step(1);
}

// ── 4. 受击三层 + 破盾 / 破甲 + 暴击 / 弱点 ──
if (want('layers')) {
  await level(-0.1);
  await b.eval(`(() => { ${AT}
    const fire = (d, s, layer, crit, weak) => { const pt = at(d, s, 1.1); e.enemyHit(pt, e.color(\`Fx.LayerColor(\${layer})\`), crit, layer, weak, 1, pt.clone().add(new V(0, -0.2, 0)), 0.4); };
    window.__layers = () => { fire(6, -2.6, 'Shield', false, false); fire(6, 0, 'Armor', false, true); fire(6, 2.6, 'Health', true, true); };
    window.__layers();
    e.shieldShatter(at(9, -3.5, 1.1), 0.8);
    e.armorBreak(at(9, 3.5, 1.1), 0.8);
    return true;
  })()`);
  await step(0.06);
  await b.eval('window.__layers(), true');
  await step(0.03);
  await shot('layers');
  await step(1.2);
}

// ── 5. 元素反应（焚雷 / 熔毁 / 脉封）+ 归墟 + 三种元素爆炸 ──
if (want('reactions')) {
  await level(-0.1);
  await b.eval(`(() => { ${AT}
    e.reaction(0, at(10, -5, 1), 1);
    e.reaction(1, at(10, 0, 1), 1);
    e.reaction(2, at(10, 5, 1), 1);
    e.meltdownPool(at(10, 0, 0.02), 2.2, 4);
    e.abyss(at(15, 0, 1.2), 2);
    return true;
  })()`);
  await step(0.2);
  await shot('reactions');
  await step(1.5);
}

// ── 6. 冰爆：一簇低多边形冰晶从爆心长出来再崩开（FrostBurst）+ 预设 ──
if (want('frost')) {
  await level(-0.12);
  const before = await b.eval('window.__ctx.fx.engine.frost.stats.spawned');
  await b.eval(`(() => { ${AT}
    e.frostNova(at(7, -2.5, 0.4), 3);
    e.frostNova(at(11, 3, 0.4), 2);
    e.iceRing(at(9, 0.5, 0), 3.5);
    return true;
  })()`);
  await step(0.09);
  await shot('frost');
  const n = await b.eval('window.__ctx.fx.engine.frost.stats.spawned');
  check('冰爆：生成冰晶（爆心一簇 + 碎冰）', n - before >= 12, String(n - before));
  await step(0.25);
  await shot('frost-pop');
  await step(1);
  check('冰爆：0.65 s 内全部退场', (await b.eval('window.__ctx.fx.engine.frost.activeCount')) === 0);
}

// ── 7. 火舌：地火、火柱、火药爆（SF_FxFlame 卡通翻卷火，半加法压暗身后） ──
if (want('flames')) {
  await level(-0.12);
  await b.eval(`(() => { ${AT}
    e.groundFlames(at(6, -3, 0), 1.4, 8, 6, 0.7);
    e.flamePillar(at(9, 1.5, 0), 0.8, 2.6);
    e.gunpowder(at(12, 5, 0.8), 2.4);
    return true;
  })()`);
  await step(0.12);
  await shot('flames');
  const live = await b.eval('window.__ctx.fx.engine.flames.activeCount');
  check('火舌：地火 + 火柱都在（内核 FlameTongues）', live >= 14, String(live));
  await step(2);
}

// ── 8. 带电：紫红轮廓光脉冲 + 沿骨贴身电弧 ──
if (want('charged')) {
  await level(-0.08);
  await b.eval(`(() => { ${AT}
    window.__charged = [];
    for (const [d, s] of [[6, -1.4], [7, 1.6]]) {
      const pt = at(d, s, 0);
      const en = c.enemies.spawn('jerboa_blade', { position: pt });
      if (en) window.__charged.push(en);
    }
    return true;
  })()`);
  await step(1.5);
  await god();
  const n = await b.eval(`(() => { const c = window.__ctx; let k = 0; for (const en of window.__charged) if (en.alive && c.combat.charge.apply(en, 30)) k++; return k; })()`);
  await step(0.5);
  // 停在一次脉冲刚起的那一帧
  for (let k = 0; k < 30; k++) {
    await step(1 / 60);
    const lit = await b.eval(`(() => { const r = window.__ctx.fx.engine.chargeRim; for (const en of window.__charged) { const st = r.entries.get(en.root); if (st && st.pulse > 0.75) return true; } return false; })()`);
    if (lit) break;
  }
  await shot('charged');
  const rim = await b.eval('window.__ctx.fx.engine.chargeRim.showing');
  check('带电：紫红轮廓光亮着', n >= 1 && rim >= 1, `带电 ${n}、亮着 ${rim}`);
  await clearFoes();
  await step(1);
}

// ── 9. 投射物外观：蛊灯 / 冰羽 / 冰刺 / 骨矛 / 岩块（Unity 新增的五种配方） ──
if (want('projectiles')) {
  await level(-0.05);
  await b.eval(`(() => { ${AT}
    const kinds = [['lantern', 0x9dff4a, 0.38, 1.5, 'player'], ['feather', 0x9fe0ff, 0.12, 1, 'enemy'], ['quill', 0xbfe8ff, 0.1, 1, 'enemy'], ['spear', 0xd8f2ff, 0.14, 1, 'enemy'], ['chunk', 0xff8a3a, 0.35, 1, 'enemy']];
    kinds.forEach(([visual, color, radius, scale, owner], i) => {
      const from = at(9, -4 + i * 2, 1.6);
      c.projectiles.spawn({ owner, position: from, velocity: f.clone().multiplyScalar(-0.6).add(new V(0, 0.4, 0)), radius, lifetime: 3, color, visual, scale, enemyDamage: 0 });
    });
    return true;
  })()`);
  await step(0.4);
  await shot('projectiles');
  await step(3);
}

const errs = errorsSince(start);
check('页面零报错', errs.length === 0, errs.slice(0, 3).join(' | '));
const st = await b.eval('JSON.parse(JSON.stringify(window.__ctx.fx.engine.runtime.stats()))');
check('同屏粒子没有被预算丢弃', st.dropped === 0, JSON.stringify(st));

await b.close();
const failed = results.filter(r => !r.ok);
log(`共 ${results.length} 项，失败 ${failed.length}，截图 ${shotNo} 张`);
process.exit(failed.length ? 1 : 0);
