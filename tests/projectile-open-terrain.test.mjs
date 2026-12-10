// 开放地形（Unity 导出图的高度场）上的弹体：floorY 只是参考高度（2-1 是 47.6，东岸台地地面在 11 上下）。
// 2026-12-10：原来往下打的弹体第一步就被「按竞技场地面兜底」当成钻到地下、在头顶几十米凭空炸掉；出界下限 floorY − 8 也把低处的弹体删掉。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/combat/Projectiles.ts', import.meta.url), 'utf8');

test('开放地形不用 floorY 当地面兜底；出界下限用掉落线', () => {
  assert.match(src, /if \(solid && _dir\.y < 0 && !this\.openTerrain\) \{/);
  assert.match(src, /this\.openTerrain = !!arena\?\.openTerrain;/);
  assert.match(src, /this\.lowY = this\.openTerrain \? Math\.min\(arena\?\.killY \?\? this\.floorY - 60, this\.floorY - 8\) : this\.floorY - 8;/);
  assert.match(src, /if \(pos\.y < this\.lowY \|\| pos\.y > this\.highY\) return false;/);
  assert.doesNotMatch(src, /pos\.y < this\.floorY - 8/);
});
