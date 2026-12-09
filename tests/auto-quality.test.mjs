// 首次运行的自动画质（src/core/AutoQuality.ts）：只判一次、只在默认「高」时动、热身后取中位数、卡顿不计、慢了一档一档往下降。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { importTs } from './hanba-load.mjs';

const { AutoQuality, AUTO_QUALITY } = await importTs('../src/core/AutoQuality.ts');

function host(o = {}) {
  const h = {
    q: o.quality ?? 'high', cap: o.cap ?? -1, isDone: o.done ?? false, lowered: [], marked: 0,
    done: () => h.isDone,
    markDone: () => { h.isDone = true; h.marked++; },
    quality: () => h.q,
    setQuality: (q) => { h.q = q; },
    frameCap: () => h.cap,
  };
  h.lowered = [];
  const api = { ...h, lowered: (from, to, ms) => h.lowered.push([from, to, Math.round(ms)]) };
  // 让 setQuality / markDone 改到同一个状态上
  api.setQuality = (q) => { h.q = q; };
  api.quality = () => h.q;
  api.done = () => h.isDone;
  api.markDone = () => { h.isDone = true; h.marked++; };
  api.state = h;
  return api;
}

/** 喂 n 帧、每帧 ms 毫秒 */
const feed = (aq, n, ms, playing = true) => { for (let i = 0; i < n; i++) aq.frame(ms, playing); };
/** 喂到判完一轮（热身 + 收满一轮；判完以后多喂的帧不影响） */
const round = (aq, ms, warm = AUTO_QUALITY.warmup) => feed(aq, Math.ceil(warm * 1000 / ms) + 1 + AUTO_QUALITY.frames, ms); // +1：热身按浮点累减，边界上可能多要一帧

test('帧率够（60 帧）：高画质不动，判完记下', () => {
  const h = host(), aq = new AutoQuality(h);
  round(aq, 16.7);
  assert.equal(h.state.q, 'high');
  assert.equal(h.state.marked, 1);
  assert.equal(aq.finished, true);
  assert.deepEqual(h.state.lowered, []);
});

test('高画质只有 30 帧：降到中；中画质跑到 40 帧就停在中', () => {
  const h = host(), aq = new AutoQuality(h);
  round(aq, 33);
  assert.equal(h.state.q, 'medium');
  assert.equal(aq.finished, false, '降完还要再量一轮');
  round(aq, 25, AUTO_QUALITY.rewarm);
  assert.equal(h.state.q, 'medium');
  assert.equal(aq.finished, true);
  assert.deepEqual(h.state.lowered, [['high', 'medium', 33]]);
});

test('中画质还是只有 25 帧：再降到低，到底就判完', () => {
  const h = host(), aq = new AutoQuality(h);
  round(aq, 40);
  round(aq, 40, AUTO_QUALITY.rewarm);
  assert.equal(h.state.q, 'low');
  assert.equal(aq.finished, true);
  assert.equal(h.state.lowered.length, 2);
});

test('玩家自己选过画质、设了低帧率上限、或者以前判过：一律不动', () => {
  for (const o of [{ quality: 'medium' }, { quality: 'low' }, { cap: 30 }, { done: true }]) {
    const h = host(o), aq = new AutoQuality(h);
    round(aq, 50);
    assert.equal(h.state.q, o.quality ?? 'high', JSON.stringify(o));
    assert.deepEqual(h.state.lowered, [], JSON.stringify(o));
  }
});

test('热身期的编译卡顿、单帧大卡顿不算；不在玩时样本作废', () => {
  const h = host(), aq = new AutoQuality(h);
  // 热身里全是 45 ms 的慢帧（进关编译），之后正常 60 帧：不该降
  feed(aq, Math.ceil(AUTO_QUALITY.warmup * 1000 / 45), 45);
  feed(aq, 30, 500); // 卡顿：不计
  feed(aq, AUTO_QUALITY.frames, 16.7);
  assert.equal(h.state.q, 'high');
  // 收样本到一半切走菜单：前面的作废，回来重新热身
  const h2 = host(), aq2 = new AutoQuality(h2);
  feed(aq2, Math.ceil(AUTO_QUALITY.warmup * 1000 / 16.7), 16.7);
  feed(aq2, AUTO_QUALITY.frames - 10, 40);
  feed(aq2, 5, 16.7, false);
  feed(aq2, Math.ceil(AUTO_QUALITY.rewarm * 1000 / 16.7) + AUTO_QUALITY.frames, 16.7);
  assert.equal(h2.state.q, 'high', '切走前那些慢帧不该和回来后的样本拼在一起');
});

test('设置存档：判过了记成 autoQuality: 1，读回来还在；没判过不写这一项', () => {
  const src = readFileSync(new URL('../src/core/GameSettings.ts', import.meta.url), 'utf8');
  assert.match(src, /autoQualityDone \? \{ version: 1, entries, autoQuality: 1 \} : \{ version: 1, entries \}/);
  assert.match(src, /this\.autoQualityDone = [^;]*autoQuality === 1/);
  const game = readFileSync(new URL('../src/core/Game.ts', import.meta.url), 'utf8');
  assert.match(game, /this\.autoQuality\?\.frame\(gapMs, this\.state === 'playing' && !document\.hidden\)/, '主循环每帧喂真实帧间隔');
});
