// npm run test:ui [-- <已运行的 Vite 端口> [截图目录]]
// 仅使用本机开发服和临时浏览器配置。可通过 CHROME 指定 Chrome 可执行文件。
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { createServer } from 'vite';
import { launch } from '../plateau/cdp.mjs';
import { reviewMotions } from './hero-motion-review.mjs';

if (process.platform === 'win32' && !process.env.CHROME) {
  const paths = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA];
  const exe = paths.filter(Boolean).map(base => join(base, 'Google/Chrome/Application/chrome.exe')).find(p => existsSync(p));
  if (exe) process.env.CHROME = exe;
}

const [port, outDir] = process.argv.slice(2).filter(a => !a.startsWith('--'));
const shots = outDir || 'tests/.cache/ui-review';
const server = port ? null : await createServer({ server: { host: '127.0.0.1', port: 5736, hmr: false, watch: null }, logLevel: 'error' });
let b;
const evaluate = (fn, ...args) => b.eval('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')');
const until = (expr, ms = 12000) => b.waitFor(expr, ms);
const top = (id) => until('window.__ctx.ui.root.router.top?.id === ' + JSON.stringify(id));
const shot = async (name, delay = 420) => {
  await wait(delay);
  await b.shot(join(shots, name + '.jpg'), 94);
};
const viewport = async (width, height) => {
  await b.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await until('(() => { const r = document.querySelector(".sf-menu").getBoundingClientRect(); ' +
    'return Math.abs(r.width - innerWidth) < 1.01 && Math.abs(r.height - innerHeight) < 1.01; })()');
};
const buttons = { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, Enter: 13, Escape: 27, Tab: 9 };
async function press(code) {
  const key = code.replace('Key', '').replace('Digit', '');
  const vk = buttons[code] || key.charCodeAt(0);
  const event = { key: key.length === 1 ? key.toLowerCase() : key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk };
  await b.send('Input.dispatchKeyEvent', { type: 'keyDown', ...event });
  await b.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
  await wait(100);
}
const mouse = (type, point, clickCount = 1) => b.send('Input.dispatchMouseEvent', {
  type, ...point, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount,
});
async function center(selector) {
  const p = await evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2;
    return el.contains(document.elementFromPoint(x, y)) ? { x, y } : null;
  }, selector);
  assert.ok(p, '目标不可点击 ' + selector);
  return p;
}
async function click(selector, count = 1) {
  const p = await center(selector);
  await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...p });
  for (let i = 1; i <= count; i++) {
    await mouse('mousePressed', p, i);
    await mouse('mouseReleased', p, i);
  }
  await wait(120);
}
async function checkScreen(name, allowScroll = false) {
  const errors = await evaluate((scrollable) => {
    const t = window.__ctx.ui.root.router.top;
    const problems = [];
    for (const e of t.root.querySelectorAll('button, .sf-text, .sf-scrollview, .sf-panel__foot')) {
      if (!e.clientWidth || !e.clientHeight) continue;
      const box = e.getBoundingClientRect();
      if (box.left < -1 || box.right > innerWidth + 1) problems.push([e.className, 'horizontal']);
      if (!e.closest('.sf-scrollview') && (box.top < -1 || box.bottom > innerHeight + 1)) problems.push([e.className, 'vertical']);
      if (!scrollable && e.classList.contains('sf-scrollview') && e.scrollHeight > e.clientHeight + 1) {
        problems.push([e.className, e.scrollHeight - e.clientHeight]);
      }
    }
    return problems;
  }, allowScroll);
  assert.deepEqual(errors, [], name);
}

try {
  if (server) await server.listen();
  const url = port ? 'http://127.0.0.1:' + Number(port) + '/' : server.resolvedUrls.local[0];
  b = await launch({ width: 1600, height: 900 });
  await b.goto(url + '?debug&uishots');
  await until('window.__ctx?.ui?.root?.router?.top?.id === "main-menu"', 100000);
  await b.eval('document.fonts.ready.then(() => true)');
  const stage = '__ctx.ui.backdrop.preview';
  const idle = id => until(`((p) => p.running && p.current?.id === ${JSON.stringify(id)}
    && p.current.pivot.visible && !p.current.introPending && !p.current.broken && p.show?.motion === 1)(${stage})`, 100000);
  await idle('fox');
  await until(stage + '.portraits.size === 3', 60000);
  assert.ok(await evaluate(() => {
    const p = __ctx.ui.backdrop.preview;
    return p.ctx.renderer === __ctx.renderer && p.renderer.domElement === document.querySelector('#game-canvas') &&
      p.mode === 'home' && !!p.scenery && p.slots.size === 3 && p.slotList.every(slot => {
        let skinned = false;
        slot.rig.root.traverse(o => { if (o.isSkinnedMesh && o.skeleton.bones.length >= 23) skinned = true; });
        return skinned && slot.rig.show?.gestures.length === 3;
      });
  }), '主画布应渲染夕阳楼台和三位原版蒙皮角色');
  if (process.argv.includes('--actors')) {
    await reviewMotions(b, shots);
    await reviewBlinks(idle);
    console.log('逐帧检查通过，报告位于 ' + shots);
  } else {
    await reviewInterface(stage, idle);
    console.log('界面验收通过，截图位于 ' + shots);
  }
  assert.deepEqual(b.logs.filter(s => /^\[(error|exception)\]/.test(s)), []);
} catch (error) {
  if (b) {
    console.error(await b.eval('[window.__game?.state, window.__ctx?.ui?.root?.router?.ids, document.activeElement?.className, document.activeElement?.dataset?.name]'));
    console.error(b.logs.slice(-10));
    await b.shot(join(shots, 'failure.jpg'));
  }
  throw error;
} finally {
  await b?.close();
  await server?.close();
}

// 读取选角页 WebGL 已编译材质上的值，避免只测到离线曲线，实际角色却一直睁眼。
async function reviewBlinks(idle) {
  await click('[data-name="nav-开始游戏"]');
  await top('hero-select');
  await press('KeyF');
  for (const [i, id] of ['fox', 'falcon', 'bear'].entries()) {
    if (i) await press('Digit' + (i + 1));
    await idle(id);
    const sample = motion => evaluate(index => {
      const p = __ctx.ui.backdrop.preview;
      const face = p.current.rig.materials.find(m => m.name.startsWith('M_Hero_'));
      const lid = p.renderer.properties.get(face).uniforms.closing;
      if (index) {
        p.setZoom(.9);
        p.playMotion(index);
        p.toggleFreeze();
      }
      const before = lid.value;
      for (let n = 0; n < 100; n++) {
        p.stepMotion();
        p.tick(1 / 60);
        if (index ? lid.value === 1 : lid.value === 0) break;
      }
      return [before, lid.value, p.frozen];
    }, motion);
    // 吹灯、护腕试电、舒展筋骨。定格后等待多次正常渲染，再单步到睁眼。
    const [, closed, frozen] = await sample([3, 2, 4][i]);
    assert.ok(closed === 1 && frozen, id + ' 未能定格于闭眼');
    await shot('blink-' + id);
    assert.deepEqual(await sample(0), [1, 0, true], id + ' 定格时眼睑漂移或单步无法睁眼');
    await press('KeyC');
  }
  console.log('通过三位英雄的实机闭眼、定格和单步睁眼');
}

async function reviewInterface(stage, idle) {
  await until('document.activeElement?.dataset.name === "nav-开始游戏"');
  await press('ArrowDown');
  assert.equal(await b.eval('document.activeElement.dataset.name'), 'nav-天赋', '第一次短按只能移动一项');
  await press('ArrowUp');
  assert.equal(await b.eval('document.activeElement.dataset.name'), 'nav-开始游戏');
  await shot('menu', 240);
  assert.equal(await b.eval('document.querySelector(".sf-menu__title").naturalWidth > 0'), true);
  const start = '[data-name="nav-开始游戏"]';
  await checkScreen('主菜单');
  await click(start);
  await top('hero-select');
  await until('document.activeElement?.dataset.name === "hero-tab-fox"');
  assert.equal(await b.eval('document.querySelector(".sf-menu").inert'), true);
  const chosen = id => until('document.querySelector(".sf-heroes").dataset.hero === ' + JSON.stringify(id));
  for (const [i, id] of ['fox', 'falcon', 'bear'].entries()) {
    if (i) await press('ArrowDown');
    await chosen(id);
    await idle(id);
    await until(stage + '.mode === "select"');
    await shot('hero-' + id, 260);
    assert.ok(await evaluate(() => {
      const p = __ctx.ui.root.router.top.preview;
      let meshes = 0;
      p.current.rig.root.traverseVisible(o => { if (o.isSkinnedMesh) meshes++; });
      return p === __ctx.ui.backdrop.preview && p.mode === 'select' && meshes > 0;
    }), '应显示真实的蒙皮模型 ' + id);
    await checkScreen(id);
    assert.equal(await b.eval('document.querySelectorAll(".sf-heroes__page:not([hidden])").length'), i ? 3 : 2);
    if (!i) {
      await press('KeyX');
      await press('KeyJ');
      assert.equal(await b.eval('document.querySelector(".sf-heroes").dataset.page'), '0');
      assert.ok(await b.eval('!document.querySelector(".sf-trade-window")'));
    } else {
      await click('[data-name="hero-page-2"]');
      await shot('schools-' + id, 180);
      await checkScreen('流派 ' + id);
      await click('[data-name="hero-page-0"]');
    }
    assert.equal(await b.eval('document.querySelectorAll(".sf-hero-skill__emblem svg").length'), 3);
    await press('KeyE');
    await until('!!document.querySelector(".sf-hero-weapon__art").style.backgroundImage');
    await shot('equipment-' + id);
    await checkScreen('装备 ' + id);
    await press('KeyQ');
  }
  await press('ArrowDown');
  await chosen('fox');
  await click('[data-name="hero-tab-bear"]');
  await chosen('bear');
  await press('Digit2');
  await chosen('falcon');
  await idle('falcon');
  const distance = await b.eval(stage + '.camera.position.z');
  const point = await center('.gf-menu-backdrop');
  await b.send('Input.dispatchMouseEvent', { type: 'mouseWheel', ...point, deltaX: 0, deltaY: -125 });
  await until(stage + '.zoom > .25');
  assert.ok(await b.eval(stage + '.camera.position.z') < distance * .96, '滚轮应移动透视相机');
  await press('KeyV');
  await until(stage + '.zoom > .92 && ' + stage + '.current.pivot.parent === ' + stage + '.scene');
  await shot('model', 300);
  const yaw = () => b.eval('__ctx.ui.root.router.top.preview.yaw');
  await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
  const before = await yaw();
  await mouse('mousePressed', point);
  await until('__ctx.ui.root.router.top.preview.dragId !== null');
  let end;
  for (const dx of [50, 110, 165]) {
    end = { x: point.x + dx, y: point.y + dx * .6 };
    await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...end, button: 'left', buttons: 1 });
    await wait(30);
  }
  await mouse('mouseReleased', end);
  assert.ok(Math.abs(await yaw() - before) > .05, '模型拖动没有生效');
  await until(stage + '.tilt > .05');
  await shot('model-rotated', 100);
  await click('[data-name="hero-model"]');
  await until('!' + stage + '.zoomGoal && ' + stage + '.zoom < .02');
  await press('KeyR');
  await until(stage + '.show.motion === 0');
  await until(stage + '.show.progress > .2');
  await shot('entrance', 60);
  assert.equal(await b.eval(stage + '.running'), true);
  await press('KeyF');
  await until(stage + '.showcasing');
  const showing = n => until(stage + '.show.motion === ' + n + ' && ' + stage + '.show.progress > .16', 25000);
  assert.equal(await b.eval('document.querySelectorAll(".sf-heroes__motion").length'), 5);
  await click('[data-name="hero-motion-3"]');
  await showing(3);
  await press('KeyC');
  await until(stage + '.frozen');
  const clock = () => b.eval(stage + '.current.clock');
  const frozen = await clock();
  await shot('gallery-goggles', 300);
  assert.equal(await clock(), frozen, '定格后骨架仍在播放');
  const pausedYaw = await yaw();
  const around = { x: point.x + 83, y: point.y };
  await mouse('mousePressed', point);
  await b.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...around, button: 'left', buttons: 1 });
  await mouse('mouseReleased', around);
  assert.ok(Math.abs(await yaw() - pausedYaw) > .15, '定格时仍可转动模型');
  assert.equal(await clock(), frozen, '定格旋转不能推进动作时间');
  await click('[data-name="hero-step"]');
  await until(stage + '.current.clock > ' + frozen);
  assert.ok(Math.abs((await clock()) - frozen - 1 / 60) < 1e-6, '单步前进应为一帧');
  await press('KeyT');
  assert.equal(await b.eval(stage + '.playbackRate'), .5);
  await click('[data-name="hero-speed"]');
  assert.equal(await b.eval(stage + '.playbackRate'), .25);
  await press('KeyT');
  assert.equal(await b.eval(stage + '.playbackRate'), 1);
  await click('[data-name="hero-freeze"]');
  await until('!' + stage + '.frozen');
  await until(stage + '.show.progress > .36');
  await press('KeyE');
  await showing(4);
  await press('KeyQ');
  await showing(3);
  await press('Digit1');
  await chosen('fox');
  await until(stage + '.show.progress > .12');
  assert.equal(await b.eval(stage + '.current.id'), 'fox');
  assert.equal(await b.eval(stage + '.show.gestures[0]'), '抛接爆竹');
  await press('Digit3');
  await chosen('bear');
  assert.equal(await b.eval('document.querySelector("[data-name=hero-motion-2]").textContent.includes("掌心炉火")'), true);
  // 同一帧重播、点两段手势，最后的请求应在新英雄真正亮相后执行。
  await evaluate(() => {
    for (const i of [0, 4, 2]) document.querySelector('[data-name="hero-motion-' + i + '"]').click();
  });
  await showing(2);
  await shot('gallery-ember', 160);
  await click('[data-name="hero-motion-1"]');
  await showing(1);
  await press('Digit2');
  await chosen('falcon');
  await idle('falcon');
  await press('KeyT');
  await press('KeyC');
  assert.equal(await b.eval(stage + '.frozen'), true);
  await press('Escape');
  await until('!' + stage + '.showcasing');
  assert.equal(await b.eval(stage + '.playbackRate'), 1, '退出鉴赏应恢复原速');
  assert.equal(await b.eval(stage + '.frozen'), false, '退出鉴赏应继续播放');
  await top('hero-select');
  assert.equal(await b.eval('document.activeElement.dataset.name'), 'hero-tab-falcon');
  console.log('通过动作鉴赏、定格、逐帧、变速、快速切人、落地接动作与退出鉴赏');
  await press('Escape');
  await top('main-menu');
  assert.equal(await b.eval('document.activeElement.dataset.name'), 'nav-开始游戏');
  await until(stage + '.mode === "home"');
  console.log('通过 实时主菜单、三位蒙皮英雄、装备与身世、3D 旋转、俯仰、缩放、重播及焦点恢复');

  for (const [w, h] of [[1280, 720], [1440, 900], [1920, 1080], [1920, 810], [1024, 768], [900, 900], [768, 1024], [540, 960]]) {
    await viewport(w, h);
    await checkScreen('菜单 ' + w + 'x' + h);
    await click(start);
    await top('hero-select');
    await press('Digit2');
    await idle('falcon');
    await until(stage + '.mode === "select"');
    await shot('size-' + w + 'x' + h, 340);
    await checkScreen('技能 ' + w + 'x' + h);
    assert.ok(await evaluate(() => {
      const a = document.querySelector('.sf-hero-tab:last-child').getBoundingClientRect();
      const b = document.querySelector('.sf-hero-detail__name').getBoundingClientRect();
      return a.right <= b.left || a.bottom <= b.top || a.left >= b.right || a.top >= b.bottom;
    }), '名录和角色名重叠 ' + w + 'x' + h);
    await click('[data-name="hero-page-1"]');
    await wait(350);
    await checkScreen('装备 ' + w + 'x' + h);
    await press('KeyF');
    await until(stage + '.showcasing');
    await checkScreen('鉴赏 ' + w + 'x' + h);
    if (w <= 1024 || w === 1920) await shot('gallery-' + w + 'x' + h, 90);
    await press('KeyF');
    await until('!' + stage + '.showcasing');
    await press('Escape');
    await top('main-menu');
    await wait(320);
  }
  await viewport(1600, 900);
  console.log('通过 8 种窗口比例和尺寸');

  async function openNav(label, screen) {
    await click('[data-name="nav-' + label + '"]');
    await top(screen);
    await wait(300);
  }
  async function toMenu() {
    await press('Escape');
    await top('main-menu');
    await wait(320);
  }

  await openNav('设置', 'settings');
  await shot('settings');
  await checkScreen('设置');
  const slider = '[data-name="setting-sensitivity"]';
  await click(slider);
  const value = () => evaluate(sel => +document.querySelector(sel).getAttribute('aria-valuenow'), slider);
  const sensitivity = await value();
  await press('ArrowRight');
  assert.ok(await value() > sensitivity, '滑条键盘操作');
  await press('KeyQ');
  await until('__ctx.ui.root.router.top.CurrentTab === "按键"');
  const bind = '[data-name="bind-skillPrimary"]';
  await evaluate(sel => document.querySelector(sel).scrollIntoView({block: 'center'}), bind);
  await wait(220);
  await click(bind);
  await press('KeyJ');
  assert.equal(await b.eval('__ctx.input.bindings.skillPrimary[0]'), 'KeyJ');
  await shot('keybinds');
  await toMenu();
  await openNav('操作说明', 'controls');
  assert.equal(await b.eval('[...document.querySelectorAll(".sf-controls__key")].some(k=>k.textContent==="J")'), true);
  await shot('controls');
  await checkScreen('操作说明', true);
  await toMenu();

  await b.eval('__ctx.meta.save.essence = 200');
  await openNav('天赋', 'talents');
  await click('[data-name="buy-vitality"]');
  assert.equal(await b.eval('__ctx.meta.talentLevel("vitality")'), 1);
  assert.ok(await b.eval('__ctx.meta.save.essence < 200'));
  await shot('talents');
  await checkScreen('天赋', true);
  await toMenu();

  await openNav('图鉴', 'codex');
  await press('KeyE');
  await until('__ctx.ui.root.router.top.kind === "scroll"');
  await click('[data-name="codex-next"]');
  assert.equal(await b.eval('__ctx.ui.root.router.top.page'), 1);
  await evaluate(() => {
    const book = __ctx.ui.root.router.top;
    for (const e of book.catalog().of('pet')) book.book.unlock(e.kind, e.id);
  });
  await click('[data-name="codex-tab-pet"]');
  await until('(__ctx.ui.root.router.top.catalog().of("pet").every(e => !!__ctx.ui.root.router.top.thumbs.peek(e)))', 30000);
  await click('[data-name="codex-cell-1"]');
  assert.equal(await b.eval('document.querySelector(".sf-codex__cell[aria-pressed=true]").dataset.name'), 'codex-cell-1');
  await shot('codex');
  await checkScreen('图鉴', true);
  assert.ok(await evaluate(() => {
    const foot = document.querySelector('.sf-codex .sf-panel__foot').getBoundingClientRect();
    return [...document.querySelectorAll('.sf-codex__cell')].every(el => el.getBoundingClientRect().bottom <= foot.top + 1);
  }), '图鉴最后一排被翻页区遮挡');
  await toMenu();
  console.log('通过 滑条键盘调整、改键同步、天赋购买、图鉴翻页、灵宠缩略图');

  const playing = () => until('__game.state === "playing"', 90000);
  await openNav('开始游戏', 'hero-select');
  await press('Digit2');
  await chosen('falcon');
  assert.equal(await b.eval('document.querySelector(".sf-hero-skill__key").textContent'), 'J');
  assert.equal(await b.eval('__ctx.ui.keys.code("trade")'), 'KeyB', '旧改键不能被新热键挡住');
  await click('[data-name="hero-page-2"]');
  await click('[data-name="hero-school-secondary"]');
  await click('[data-name="hero-guide"]');
  await until('document.querySelectorAll(".sf-trade-window .sf-trade__tile").length===12');
  await shot('trades-guide', 340);
  await press('Escape');
  await top('hero-select');
  await until('!document.querySelector(".sf-trade-window")');
  await click('[data-name="hero-confirm"]');
  await playing();
  assert.equal(await b.eval('__ctx.run.heroId'), 'falcon');
  assert.equal(await b.eval('__ctx.run.flags["palace.light.falcon.secondary"]'),1);
  assert.ok(await b.eval('!' + stage + '.running && !__ctx.ui.backdrop.visible'), '战斗中舞台必须停止绘制');
  await until('document.querySelector(".sf-vitals__crest")?.dataset.hero === "falcon"');
  await shot('hud', 3200);
  assert.ok(await b.eval('[...document.querySelectorAll(".sf-skill__key")].some(k=>k.textContent==="J")'));
  await evaluate(() => {
    const c = __ctx;
    for (const i of [0, 3, 3, 8, 15, 22, 31]) c.scrolls.add(c.scrolls.all[i].id);
    window.__pets.give('baize', 3);
  });
  await shot('hud-pet', 600);
  await press('Tab');
  await top('inventory');
  await shot('inventory');
  await checkScreen('行囊', true);
  await click('[data-name="build-skills"]');
  await until('document.querySelector(".sf-build-details.is-open")');
  const details=await b.eval('document.querySelector(".sf-build-details").textContent');
  assert.match(details,/J\s+牵红线/);
  assert.match(details,/连心 4 秒/);
  await shot('build-details',180);
  await checkScreen('招式详情',true);
  await press('KeyE');
  await until('__ctx.ui.root.router.top.currentTab === "灵宠"');
  await shot('pet');
  await checkScreen('灵宠', true);
  await press('KeyJ');
  await until('__ctx.ui.root.router.top.currentTab === "行囊"');
  await press('Tab');
  await playing();
  await press('KeyB');
  await top('inventory');
  await until('__ctx.ui.root.router.top.currentTab === "手艺"');
  await shot('trades',450);
  await checkScreen('手艺',true);
  const hand=()=>b.eval('[...document.querySelectorAll(".sf-trade__tile.is-choice")].map(t=>t.dataset.name)');
  assert.equal((await hand()).length,3);
  const first = await hand();
  await press('KeyR');
  await wait(430);
  const swapped = await hand();
  assert.notDeepEqual(swapped,first);
  await press('Escape');await playing();
  await press('KeyB');await top('inventory');
  await wait(420);
  assert.deepEqual(await hand(),swapped);
  await press('Digit2');await press('Enter');
  await until('__ctx.run.flags["tingyu.trade.spent"]===1');
  assert.equal(await b.eval('__ctx.run.flags['+JSON.stringify('tingyu.trade.falcon.'+swapped[1].slice(6))+']'),1);
  assert.match(await b.eval('document.querySelector(".sf-build-levels").textContent'),/Ⅰ/);
  await press('KeyB');await playing();
  await press('KeyM');
  await top('map');
  await shot('map');
  await checkScreen('地图');
  await press('KeyM');
  await playing();

  await evaluate(() => {
    const by = r => __ctx.scrolls.all.find(s => s.rarity === r);
    __ctx.ui.showScrollChoice([by(4), by(1), by(3)], s => { __ctx.scrolls.add(s.id); });
  });
  await top('scroll-choice');
  const catalog = await evaluate(() => {
    const view = __ctx.ui.root.router.top;
    const defs = __ctx.scrolls.all;
    const saved = view.args;
    const shapes = new Set();
    const bad = [];
    try {
      for (let first = 0; first < defs.length; first += 3) {
        view.onOpen({ choices: defs.slice(first, first + 3) });
        view.openedAt -= 4;
        view.tick();
        view.root.querySelectorAll('.sf-scroll').forEach((card, i) => {
          const id = defs[first + i].id;
          const svg = card.querySelector('.sf-scroll-emblem svg');
          if (!svg) return bad.push([id, '缺少图标']);
          const { x, y, width, height } = svg.getBBox();
          if (x < -1 || y < -1 || x + width > 49 || y + height > 49) bad.push([id, '图标越界']);
          if (shapes.has(svg.innerHTML)) bad.push([id, '重复图标']);
          shapes.add(svg.innerHTML);
          const paper = card.querySelector('.sf-scroll__paper');
          const rect = card.getBoundingClientRect();
          if (rect.top < 0 || rect.bottom > innerHeight || paper.scrollWidth > paper.clientWidth + 1) bad.push([id, '卡面越界']);
        });
      }
    } finally {
      view.onOpen(saved);
      view.defaultFocus?.focus();
    }
    return { bad, count: shapes.size, total: defs.length };
  });
  assert.deepEqual(catalog.bad, []);
  assert.equal(catalog.count, catalog.total);
  console.log('通过 ' + catalog.count + ' 张秘卷卡面与独立图标');
  await shot('scrolls', 1300);
  await checkScreen('秘卷');
  await press('Digit2');
  await playing();
  await wait(550);
  console.log('通过 回车出征、HUD 键位、行囊与灵宠、地图、秘卷选择');

  await press('KeyP');
  await top('pause');
  await shot('pause');
  await checkScreen('暂停', true);
  assert.equal(await b.eval('__game.canSuspend()'), true);
  await click('.sf-pause__nav .sf-btn--ghost');
  await top('main-menu');
  await shot('resume', 820);
  await openNav('开始游戏', 'hero-select');
  await click('[data-name="hero-tab-bear"]', 2);
  await top('confirm');
  await shot('confirm');
  assert.equal(await b.eval('document.activeElement.dataset.name'), 'confirm-cancel');
  await click('[data-name="confirm-cancel"]');
  await top('hero-select');
  await chosen('bear');
  await toMenu();
  await click('[data-name="nav-继续征程"]');
  await playing();
  assert.equal(await b.eval('__ctx.run.heroId'), 'falcon');
  assert.equal(await b.eval('__ctx.run.flags["palace.light.falcon.secondary"]'),1);
  assert.equal(await b.eval('__ctx.run.flags["tingyu.trade.earned"]'),1);
  await wait(900);
  await press('KeyP');
  await top('pause');
  await wait(480);
  const abandon = '.sf-pause__nav .sf-btn--danger';
  await click(abandon);
  assert.equal(await b.eval('__ctx.ui.root.router.top.Armed'), 'abandon');
  await click(abandon);
  await top('summary');
  await idle('falcon');
  assert.equal(await b.eval(stage + '.mode'), 'summary');
  await shot('summary', 1300);
  await checkScreen('结算', true);
  await click('[data-name="summary-heroes"]');
  await top('hero-select');
  await chosen('falcon');
  await toMenu();
  console.log('通过 暂离、双击选角、保护续玩档、继续征程、二次确认、结算和重新选人');

  // 再进一次燎，验证同一个界面从三页英雄切回两页时没有残留的起手和手艺。
  await openNav('开始游戏', 'hero-select');
  await press('Digit1');
  await chosen('fox');
  await idle('fox');
  await press('Enter');
  await playing();
  await until('__ctx.run.heroId === "fox" && __ctx.run.time > 1 && __ctx.player.onGround', 60000);
  assert.deepEqual(await evaluate(() => {
    const c = __ctx, h = c.player.hero;
    return [h.name, h.primary.name, h.secondary.name, h.passive.name,
      ...Object.keys(c.run.flags).filter(k => k.startsWith('tingyu.') || k.startsWith('palace.light.'))];
  }), ['燎', '尾焰火灵', '燃爆雷', '余烬']);
  await press('KeyB');
  assert.equal(await b.eval('__game.state'), 'playing');
  assert.equal(await b.eval('document.querySelector(".sf-trade-ready").textContent'), '');
  await press('KeyJ');
  await until('__ctx.player.skills.primary.charges === 0');
  await press('KeyE');
  await until('__ctx.player.skills.secondary.charges === 1');
  await shot('fox-hud', 195);
  await press('Tab');
  await top('inventory');
  assert.equal(await b.eval('document.querySelector(\'[data-name="tab-手艺"]\').getClientRects().length'), 0);
  for (const tab of ['灵宠', '行囊']) {
    await press('KeyE');
    await until('__ctx.ui.root.router.top.currentTab === ' + JSON.stringify(tab));
  }
  await shot('fox-inventory');
  await checkScreen('燎的行囊', true);
  await press('Tab');
  await playing();
  console.log('通过 燎的零阶开局、火系主副技能实际释放、手艺快捷键隔离及双页行囊');
}
