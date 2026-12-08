// 第一章关底三选一（src/world/desert/ch1Boss.ts）：1-4 的首领按种子抽、同一局怎么问都是同一只；网址 ch1boss 钉死；关卡标题里的首领名跟着换。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';

const data = (source) => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const ts = async (path) => stripTypeScriptTypes(await readFile(new URL(path, import.meta.url), 'utf8'), { mode: 'transform' });
const activeUrl = data(await ts('../src/world/desert/rooms/active.ts'));
const boss = await import(data((await ts('../src/world/desert/ch1Boss.ts')).replaceAll("'./rooms/active'", `'${activeUrl}'`)));
const active = await import(activeUrl);

test('1-4 的首领按种子在池子里抽，同一局同一只；别的图、别的首领点不换', () => {
  const seen = new Set();
  for (let s = 1; s <= 40; s++) {
    active.setRoomsSeed(s);
    const a = boss.ch1BossFor();
    assert.ok(boss.CH1_BOSS_POOL.includes(a));
    assert.equal(boss.ch1BossFor(), a, '同一局问两次是同一只');
    assert.equal(boss.resolveStageBoss('1-4', 'boss_hanba'), a);
    seen.add(a);
  }
  assert.deepEqual([...seen].sort(), [...boss.CH1_BOSS_POOL].sort(), '40 个种子里池子里的每一只都抽得到');
  assert.equal(boss.resolveStageBoss('2-4', 'boss_kunpeng'), 'boss_kunpeng');
  assert.equal(boss.resolveStageBoss('1-4', 'boss_other'), 'boss_other');
});

test('网址 ch1boss 钉死一只；关卡标题里的首领名跟着换', () => {
  const prev = globalThis.location;
  try {
    globalThis.location = { search: '?ch1boss=shen' };
    assert.equal(boss.ch1BossFor(), 'boss_shen');
    assert.equal(boss.stageTitleFor('1-4', '鸣沙山月牙泉 · 旱魃'), '鸣沙山月牙泉 · 蜃');
    assert.equal(boss.stageTitleFor('1-3', '沉沙古城'), '沉沙古城');
    globalThis.location = { search: '?ch1boss=zhulong' };
    assert.equal(boss.ch1BossFor(), 'boss_zhulong');
    assert.equal(boss.stageTitleFor('1-4', '鸣沙山月牙泉 · 旱魃'), '鸣沙山月牙泉 · 烛龙');
    globalThis.location = { search: '?ch1boss=hanba' };
    assert.equal(boss.stageTitleFor('1-4', '鸣沙山月牙泉 · 旱魃'), '鸣沙山月牙泉 · 旱魃');
    globalThis.location = { search: '?ch1boss=nope' };
    assert.ok(boss.CH1_BOSS_POOL.includes(boss.ch1BossFor()), '钉的不在池子里：照常抽');
  } finally {
    globalThis.location = prev;
  }
});

test('池子里的首领都注册了、名字都有', async () => {
  const index = await readFile(new URL('../src/enemies/bosses/index.ts', import.meta.url), 'utf8');
  for (const id of boss.CH1_BOSS_POOL) {
    assert.ok(boss.CH1_BOSS_NAMES[id], `${id} 有名字`);
    const cls = id === 'boss_hanba' ? 'HANBA_DEF' : `${id.slice(5).toUpperCase()}_DEF`;
    assert.ok(index.includes(cls), `${id} 在 bosses/index.ts 注册（${cls}）`);
  }
});
