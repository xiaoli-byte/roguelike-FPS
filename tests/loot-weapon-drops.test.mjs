// 宝箱不出枪、枪从怪身上掉、掉的枪随本局进度变好（2026-12-12 用户：「你给每个关卡的宝箱开出来的武器都是固定的了，这和肉鸽完全不符，
// 每个关卡开出来的宝箱应该是密卷，然后从怪物身上有几率掉落枪械，枪械数值和词条随着游戏进程越来越丰富」）。
// 规则在 src/progression/loot/rewardRules.ts（chestReward / weaponDropChance / runProgress / weaponProgressBonus），接线在 Loot.ts。
import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { readFileSync } from 'node:fs';
import { tsGraph } from './unity-parity-kit.mjs';

const graph = await tsGraph();
after(() => graph.dispose());
const R = await graph.load('progression/loot/rewardRules.ts');
const A = await graph.load('weapons/Affixes.ts');
const W = await graph.load('weapons/WeaponDefs.ts');
const { Rng } = await graph.load('core/Rng.ts');

test('宝箱不出枪：写着武器的奖励串一律折成秘卷，保底照武器那一档', () => {
  assert.equal(R.chestReward('weapon', 'combat', 0), 'scroll');
  assert.equal(R.chestReward('weapon:beam', 'combat', 0), 'scroll', '从前写死的「指定武器、普通品质」');
  assert.equal(R.chestReward('weapon:swarm:1', 'combat', 0), 'scroll:min=1');
  assert.equal(R.chestReward('weapon:min=1', 'combat', 0), 'scroll:min=1');
  assert.equal(R.chestReward('weapon', 'elite', 0), 'scroll:min=1');
  assert.equal(R.chestReward('weapon', 'boss', 0), 'scroll:min=3', '第一章首领');
  assert.equal(R.chestReward('weapon', 'boss', 1), 'scroll:min=4', '第二章起首领');
  for (const r of ['scroll', 'coins', 'pet', 'pet:rarity=2', 'upgrade', 'heal', 'scroll:min=2']) assert.equal(R.chestReward(r, 'combat', 0), r, `${r} 原样`);
  assert.equal(R.rewardKey('scroll:min=2'), 'scroll');
  assert.equal(R.scrollMinRarity('scroll:min=2'), 2);
  assert.equal(R.scrollMinRarity('scroll'), undefined);
});

test('掉枪几率：普通怪小、精英大，久不出枪越来越容易出；据点加量的怪按倍率摊薄', () => {
  assert.equal(R.weaponDropChance(false, 0), R.WEAPON_DROP.normal);
  assert.equal(R.weaponDropChance(true, 0), R.WEAPON_DROP.elite);
  assert.ok(R.weaponDropChance(false, 30) > R.weaponDropChance(false, 0) * 5, '保底在涨');
  assert.ok(Math.abs(R.weaponDropChance(false, 10, 0.5) - (R.WEAPON_DROP.normal + R.WEAPON_DROP.pity * 10) * 0.5) < 1e-9);
  assert.ok(R.weaponDropChance(false, 1e6) <= 1);
  // 一关大约杀 60–90 只普通怪：按保底几率模拟，平均一关能掉 1–3 把（上限 3）
  const rng = new Rng(7);
  let total = 0;
  for (let run = 0; run < 400; run++) {
    let since = 0, got = 0;
    for (let k = 0; k < 75 && got < R.WEAPON_DROP.perStage; k++) {
      if (rng.chance(R.weaponDropChance(k % 15 === 14, since))) { got++; since = 0; } else since++;
    }
    total += got;
  }
  const avg = total / 400;
  assert.ok(avg >= 1.2 && avg <= 3, `平均一关 ${avg.toFixed(2)} 把`);
});

test('进度：1-1 = 0，往后按章折算；第一章不加料，第二章起多词条、词条更大、出厂带强化', () => {
  assert.equal(R.runProgress({ chapter: 0, difficulty: 1 }), 0);
  assert.ok(Math.abs(R.runProgress({ chapter: 0, difficulty: 1.48 }) - 0.6) < 1e-9, '1-4');
  assert.equal(R.runProgress({ chapter: 1, difficulty: 1.8 }), 1, '2-1');
  assert.equal(R.runProgress({ chapter: 2 }), 2, '没有难度时退回章号');
  const b0 = R.weaponProgressBonus(0.6), b1 = R.weaponProgressBonus(1), b2 = R.weaponProgressBonus(2.4), b3 = R.weaponProgressBonus(3.2);
  assert.deepEqual([b0.extraAffixes, b0.level], [0, 0]);
  assert.deepEqual([b1.extraAffixes, b1.level], [1, 1]);
  assert.deepEqual([b2.extraAffixes, b2.level], [2, 2]);
  assert.deepEqual([b3.extraAffixes, b3.level], [3, 3]);
  assert.ok(b0.affixScale < b1.affixScale && b1.affixScale < b2.affixScale && b2.affixScale < b3.affixScale);
});

test('词条随进度变多、变大（同一把枪同一品质、同一个种子）', () => {
  const def = W.getWeaponDef('smg');
  const plain = A.rollAffixes(def, 2, 'none', new Rng(11));
  const rich = A.rollAffixes(def, 2, 'none', new Rng(11), R.weaponProgressBonus(2));
  const innate = def.innate.length;
  assert.equal(plain.length - innate, A.AFFIX_COUNT[2]);
  assert.equal(rich.length - innate, A.AFFIX_COUNT[2] + 2);
  // 第一条抽到的是同一条（同种子），数值放大了
  const p = plain[innate], q = rich[innate];
  assert.equal(p.id, q.id);
  assert.ok(q.value >= p.value, `${p.id}：${p.value} → ${q.value}`);
  // 普通品质在第三章也有词条了
  assert.ok(A.rollAffixes(def, 0, 'none', new Rng(3), R.weaponProgressBonus(2)).length - innate >= 1);
});

test('接线：宝箱经 chestReward、杀怪按几率掉枪且首领必掉、商店的枪也随进度、房间清场宝箱是秘卷', () => {
  const loot = readFileSync(new URL('../src/progression/Loot.ts', import.meta.url), 'utf8');
  assert.match(loot, /this\.chests\.spawn\(pos, chestReward\(/);
  assert.match(loot, /weaponDropChance\(enemy\.isElite, this\.killsSinceWeapon, factor\)/);
  assert.match(loot, /dropKillWeapon\(pos, weaponRewardMinRarity\('boss'/);
  const shop = readFileSync(new URL('../src/progression/loot/Shop.ts', import.meta.url), 'utf8');
  assert.match(shop, /weapons\.roll\(\{ chapter, progress, bonus \}\)/);
  const rooms = readFileSync(new URL('../src/world/desert/rooms/play.ts', import.meta.url), 'utf8');
  assert.match(rooms, /reward: elite \? 'scroll:min=1' : 'scroll'/);
  assert.doesNotMatch(readFileSync(new URL('../src/world/desert/rooms/generate.ts', import.meta.url), 'utf8'), /reward: '/, '配方里不再写死奖励');
});
