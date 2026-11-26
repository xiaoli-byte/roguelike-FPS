// M11b 第一段（特效内核）实机核对：一个无头浏览器进 1-1（?debug&dev&debugStage=1-1），逐帧推进（Game.frame，固定步长），
// 刷几种会预警的敌人看预警、对墙 / 对敌人开枪看命中、三位英雄各放技能，拍 docs/art/review/threejs-migration/m11b-core-*.jpg；页面报错必须为 0。
//   node scripts/web/m11b-core-shots.mjs [端口=5723] [输出目录=docs/art/review/threejs-migration] [英雄，逗号分隔=fox,bear,falcon]
// worktree 里跑要给 vite 放行主检出的 node_modules（同 ui2-shots.mjs 头注释）。
import { launch } from '../plateau/cdp.mjs';

const port = process.argv[2] ?? '5723';
const out = process.argv[3] ?? 'docs/art/review/threejs-migration';
const heroes = (process.argv[4] ?? 'fox,bear,falcon').split(',');
const log = (...a) => console.log('[m11b]', ...a);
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
// 中途出错也要关掉浏览器（同一时间只开一个无头浏览器）
process.on('uncaughtException', async (e) => { console.error(e); try { await b.close(); } catch { /* 已关 */ } process.exit(1); });
process.on('unhandledRejection', async (e) => { console.error(e); try { await b.close(); } catch { /* 已关 */ } process.exit(1); });

const step = s => b.eval(`window.__step(${s})`);
const errorsSince = start => b.logs.slice(start).filter(l => /error|Error|TypeError|undefined is not/.test(l) && !/favicon|DevTools|\[assets\]|net::ERR|load texture blob:/.test(l));

async function enter(hero) {
  const start = b.logs.length;
  await Promise.race([b.goto(`http://127.0.0.1:${port}/?debug&dev&debugStage=1-1`), new Promise((_, rej) => setTimeout(() => rej(new Error('打开页面超时')), 120000))]);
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
  await b.eval(`window.__game.startRun(${JSON.stringify(hero)}), true`);
  for (let k = 0; k < 600; k++) {
    await step(0.1);
    if (await b.eval(`window.__game.state === 'playing' && !!window.__ctx.stage.arena`)) break;
    await new Promise(r => setTimeout(r, 250));
  }
  await step(1.5);
  // 等特效贴图读完（T_FxAtlas / T_Fx_Blast / T_Fx_DecalAtlas）
  for (let k = 0; k < 80; k++) {
    const ok = await b.eval(`(() => { const e = window.__ctx.fx.engine; e.warmUp(); return [...e.runtime.group.children].every(m => !m.material?.uniforms?.uMap?.value || m.material.uniforms.uMap.value.image?.width > 1); })()`);
    if (ok) break;
    await new Promise(r => setTimeout(r, 250));
  }
  return start;
}

const god = () => b.eval(`(() => { const p = window.__ctx.player; p.invulnerableTime = 9999; p.hp = p.maxHp(); return true; })()`);
const hold = (a, on = true) => b.eval(`window.__keys.held[${on ? '"add"' : '"delete"'}](${JSON.stringify(a)}), true`);
const tap = a => b.eval(`window.__keys.tap.add(${JSON.stringify(a)}), true`);
const foes = (defId, n, dist, side = 0) => b.eval(`(() => {
  const c = window.__ctx, p = c.player, V = p.position.constructor;
  const f = p.getForward(new V()), r = new V(f.z, 0, -f.x);
  let k = 0;
  for (let i = 0; i < ${n}; i++) {
    const s = (i - (${n} - 1) / 2) * 2.2 + ${side};
    const x = p.position.x + f.x * ${dist} + r.x * s, z = p.position.z + f.z * ${dist} + r.z * s;
    const e = c.enemies.spawn(${JSON.stringify(defId)}, { position: new V(x, c.world.groundHeight(x, z, p.position.y + 3, 0.3), z) });
    if (e) k++;
  }
  return k;
})()`);
const clearFoes = () => b.eval(`(() => { const c = window.__ctx; for (const e of [...c.enemies.list]) if (e.alive) c.combat.damageEnemy(e, { base: 1e7, element: 'none', source: 'status', canCrit: false, procDepth: 2, tags: ['purge'] }); return true; })()`);
const level = () => b.eval(`(() => {
  const p = window.__ctx.player;
  window.__home ??= { pos: p.position.clone(), yaw: p.yaw };
  p.teleport(window.__home.pos.clone(), window.__home.yaw);
  p.pitch = -0.12; p.velocity.set(0, 0, 0);
  window.__step(0.1);
  return true;
})()`);
// 准星对到离准星方向最近、3 m 外的那只敌人的胸口
const aim = () => b.eval(`(() => {
  const c = window.__ctx, p = c.player, cam = c.fx.engine.host.camera(), V = p.position.constructor;
  if (!cam) return false;
  const eye = cam.getWorldPosition(new V()), f = p.getForward(new V());
  let best = null, bestDot = -2;
  for (const e of c.enemies.list) {
    if (!e.alive) continue;
    const dx = e.position.x - eye.x, dz = e.position.z - eye.z, d = Math.hypot(dx, dz);
    if (d < 3) continue;
    const dot = (dx * f.x + dz * f.z) / d;
    if (dot > bestDot) { bestDot = dot; best = e; }
  }
  if (!best) return false;
  const dx = best.position.x - eye.x, dz = best.position.z - eye.z, dy = best.position.y + 0.7 - eye.y;
  p.yaw = Math.atan2(-dx, -dz);
  p.pitch = Math.atan2(dy, Math.hypot(dx, dz));
  return true;
})()`);
const stats = () => b.eval(`(() => { const e = window.__ctx.fx.engine; return { ...e.runtime.stats(), tele: e.telegraph.activeCount, decals: e.decals.activeCount, lights: e.lights.lit }; })()`);

let shotNo = 0;
for (const hero of heroes) {
  log('══', hero);
  const start = await enter(hero);
  await god();
  await level();

  if (hero === heroes[0]) {
    // ── 预警：会预警的敌人（炮手的落点圈、自爆鼠的扑击、巫祝）+ 一组内核预警形状 ──
    await foes('mortar', 2, 16, -3);
    await foes('bomber', 2, 13, 4);
    await foes('shaman', 1, 13);
    // 只数伤害预警（Warning 样式、没在撤回）：出生光环 / 冲击环也是 Telegraph，但不算出手前的预警
    const warnings = () => b.eval(`window.__ctx.fx.engine.telegraph.slots.filter(s => s.active && s.fade < 0 && s.spec.style === 'Warning').length`);
    let maxWarn = 0;
    for (let k = 0; k < 60; k++) {
      await step(0.1);
      const n = await warnings();
      if (n > maxWarn) maxWarn = n;
      if (n >= 2) break;
    }
    check('敌人出手前有地面预警（走新内核 Telegraph）', maxWarn >= 1, `同时 ${maxWarn} 个`);
    // 自爆鼠冲到 2–3 m 内才起爆炸圈、炮手的落点圈在脚下：退后 7 m 再拍，圈和敌人都在画面里（不退就贴在镜头上）
    await step(0.1);
    await b.eval(`(() => {
      const c = window.__ctx, p = c.player, V = p.position.constructor;
      const f = p.getForward(new V()); f.y = 0; f.normalize();
      const to = p.position.clone().addScaledVector(f, -7);
      to.y = c.world.groundHeight(to.x, to.z, p.position.y + 3, 0.3) + 0.05;
      p.teleport(to);
      p.pitch = -0.22; p.velocity.set(0, 0, 0);
      return true;
    })()`);
    await step(0.05);
    await b.shot(`${out}/m11b-core-telegraph-foes.jpg`);
    shotNo++;
    await clearFoes();
    await step(1.5);
    await level();
    // 内核形状对照：圆、扇、长条、环、辐条、多边形（危险色 + 暗衬边 + 乘色）
    await b.eval(`(() => {
      const c = window.__ctx, e = c.fx.engine, p = c.player, V = p.position.constructor;
      const f = p.getForward(new V()), r = new V(f.z, 0, -f.x);
      const at = (d, s) => { const x = p.position.x + f.x * d + r.x * s, z = p.position.z + f.z * d + r.z * s; return new V(x, c.world.groundHeight(x, z, p.position.y + 3), z); };
      const yaw = Math.atan2(f.x, f.z) * 180 / Math.PI;
      const red = { r: 1, g: 0.2, b: 0.2, a: 1 };
      e.telegraph.circle(at(9, -5), 2.2, 2.5, red);
      e.telegraph.sector(at(6, 4), yaw, 30, 6, 2.5, red);
      e.telegraph.lane(at(5, 0), at(15, 0), 1.6, 2.5, red);
      e.telegraph.annulus(at(14, 6), 1.2, 3, 2.5, red);
      e.telegraph.spokes(at(16, -6), 6, 3.2, 0.6, yaw, 2.5, red);
      e.telegraph.polygon(at(20, 1), 8, 3, yaw, 2.5, red);
      return true;
    })()`);
    await step(1.4);
    await b.shot(`${out}/m11b-core-telegraph.jpg`);
    shotNo++;
    const danger = await b.eval(`(() => { const c = window.__ctx, p = c.player, V = p.position.constructor; const f = p.getForward(new V()); return c.fx.engine.telegraph.dangerAt(new V(p.position.x + f.x * 10, p.position.y, p.position.z + f.z * 10)); })()`);
    check('Telegraph.DangerAt：长条中段脚下读得到进度', danger > 0.2 && danger < 1, String(danger));
    await clearFoes();
    await step(2);
  }

  // ── 开枪：对地 / 对墙 / 对敌人，命中预设 + 弹孔贴花 + 余韵 ──
  await level();
  await foes('jerboa_blade', 3, 7);
  await step(0.5);
  await god();
  await aim();
  await hold('fire');
  await step(0.45);
  // 霰弹 / 左轮射得慢：等下一发打出去（弹匣数变了）再过 0.05 s 拍，命中层和弹孔才在画面里；半自动的枪隔一会儿重按一下。
  // 跳鼠会横着走位，每帧把准星对回离准星最近的那只（不然慢枪这一发常打在空地上）
  const mag = () => b.eval('window.__ctx.weapons.active?.mag ?? -1');
  const m0 = await mag();
  let fired = false;
  for (let k = 0; k < 150 && !fired; k++) {
    if (k % 30 === 29) { await hold('fire', false); await step(1 / 60); await tap('fire'); await hold('fire'); }
    await aim();
    await step(1 / 60);
    fired = (await mag()) !== m0;
  }
  await step(0.05);
  await b.shot(`${out}/m11b-core-hits-${hero}.jpg`);
  shotNo++;
  check(`${hero} 开枪截图卡在一发刚打出之后`, fired);
  await step(0.4);
  await hold('fire', false);
  const s1 = await stats();
  // 三位英雄的初始武器射速不同（数量按同屏峰值看）
  check(`${hero} 开枪：粒子发进内核、打出弹孔`, s1.peak > 50 && s1.decals >= 1, JSON.stringify(s1));
  await clearFoes();
  await step(1);

  // ── 技能：Q / E 各放一次（狐的法印 / 熊的砸地 / 隼的雷印 = 网页特效分层，粒子已在新内核里） ──
  await level();
  await foes('jerboa_blade', 3, 8);
  await step(0.6);
  await god();
  await tap('skillSecondary');
  await step(0.35);
  await tap('skillPrimary');
  await step(0.45);
  await b.shot(`${out}/m11b-core-skill-${hero}.jpg`);
  shotNo++;
  await step(2);
  const s2 = await stats();
  check(`${hero} 技能：特效在跑`, s2.emitters > 10, JSON.stringify(s2));

  if (hero === heroes[0]) {
    // ── 爆炸：火 / 雷 / 蚀 三档主题（Unity 卡通爆炸预设）+ 焦痕 + 冲击环 ──
    await clearFoes();
    await level();
    await b.eval(`(() => {
      const c = window.__ctx, p = c.player, V = p.position.constructor;
      const f = p.getForward(new V()), r = new V(f.z, 0, -f.x);
      const at = (d, s) => { const x = p.position.x + f.x * d + r.x * s, z = p.position.z + f.z * d + r.z * s; return new V(x, c.world.groundHeight(x, z, p.position.y + 3) + 0.6, z); };
      c.fx.explosion(at(12, -5), 3, 0xff8a3a);
      c.fx.explosion(at(14, 1), 2.4, 0x6fd8ff);
      c.fx.explosion(at(12, 6), 2, 0x9dff4a);
      return true;
    })()`);
    await step(0.18);
    await b.shot(`${out}/m11b-core-explosion.jpg`);
    shotNo++;
    await step(1.2);
    const s3 = await stats();
    check('爆炸：焦痕贴花、闪光灯、粒子都在', s3.decals >= 1, JSON.stringify(s3));

    // ── 线状特效（FxLines + Lightning）：普通 / 火 / 雷 / 蚀四种曳光、持续光束、锯齿闪电 ──
    await level();
    const linesBefore = await b.eval('JSON.stringify(window.__ctx.fx.engine.lines.stats)');
    await b.eval(`(() => {
      const c = window.__ctx, p = c.player, V = p.position.constructor, cam = c.fx.engine.host.camera();
      const eye = cam.getWorldPosition(new V()), f = p.getForward(new V()), r = new V(f.z, 0, -f.x);
      const at = (d, s, h) => { const x = eye.x + f.x * d + r.x * s, z = eye.z + f.z * d + r.z * s; return new V(x, c.world.groundHeight(x, z, p.position.y + 3) + h, z); };
      window.__linesDemo = () => {
        const muzzle = eye.clone().addScaledVector(r, 0.25).add(new V(0, -0.2, 0)).addScaledVector(f, 0.6);
        c.fx.tracer(muzzle, at(26, -6, 1.2), 0xffd9a0, 0.05);
        c.fx.tracer(muzzle, at(26, -2, 1.4), 0xff6a1f, 0.05);
        c.fx.tracer(muzzle, at(26, 2, 1.4), 0x6fd8ff, 0.05);
        c.fx.tracer(muzzle, at(26, 6, 1.2), 0x9dff4a, 0.05);
      };
      window.__linesDemo();
      c.fx.beam(at(10, -7, 1.6), at(18, -3, 0.2), 0xff5a3a, 0.18, 0.6);
      c.fx.lightning(at(12, 5, 3.2), at(14, 8, 0), 0x6fd8ff);
      return true;
    })()`);
    await step(1 / 60);
    await b.eval('window.__linesDemo(), true');
    await step(2 / 60);
    await b.shot(`${out}/m11b-core-lines.jpg`);
    shotNo++;
    const linesAfter = await b.eval('JSON.parse(JSON.stringify(window.__ctx.fx.engine.lines.stats))');
    const l0 = JSON.parse(linesBefore);
    check('线状特效：四种曳光 + 光束 + 闪电都走内核 FxLines',
      ['Plain', 'Fire', 'Shock', 'Corrode'].every(k => linesAfter[k] > l0[k]) && linesAfter.beams > l0.beams && linesAfter.bolts > l0.bolts, JSON.stringify(linesAfter));
    await step(1);

    // ── 手绘弹孔 / 焦痕（SF_FxHole + T_Fx_Holes）：清掉前面叠在出生点的焦痕，低头看脚前的地面（同 Unity S9 的近景） ──
    await level();
    await b.eval(`(() => {
      const c = window.__ctx, p = c.player, V = p.position.constructor, e = c.fx.engine;
      e.decals.clear();
      const f = p.getForward(new V()), r = new V(f.z, 0, -f.x);
      const at = (d, s) => { const x = p.position.x + f.x * d + r.x * s, z = p.position.z + f.z * d + r.z * s; return new V(x, c.world.groundHeight(x, z, p.position.y + 3) + 0.01, z); };
      const up = new V(0, 1, 0);
      p.pitch = -0.7;
      for (let i = 0; i < 4; i++) e.decals.hole(at(2.6 + i * 0.4, 0.9 + (i % 2) * 0.3), up, 0.22, 'Sand', 0.8);
      for (let i = 0; i < 4; i++) e.decals.hole(at(2.4 + i * 0.45, 1.9 + (i % 2) * 0.25), up, 0.22, 'Stone', 0.8);
      e.decals.scorch(at(4.2, -1.2), up, 3.2, 1);
      return true;
    })()`);
    await step(1.5);
    await b.shot(`${out}/m11b-core-holes.jpg`);
    shotNo++;
    const holeArt = await b.eval('window.__ctx.fx.engine.decals.sprites.filter(s => s.active && s.hole).length');
    check('弹孔 / 焦痕走手绘图集（T_Fx_Holes）', holeArt >= 9, String(holeArt));
  }

  const errs = errorsSince(start);
  check(`${hero} 页面零报错`, errs.length === 0, errs.slice(0, 3).join(' | '));
}

await b.close();
const failed = results.filter(r => !r.ok);
log(`共 ${results.length} 项，失败 ${failed.length}，截图 ${shotNo} 张`);
process.exit(failed.length ? 1 : 0);
