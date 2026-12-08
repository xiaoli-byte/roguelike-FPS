// 生产构建剔除不可再分发资产（scripts/stripNonRedistributable.ts）：在一份假的 dist 上跑，看该删的删了、该留的留着；
// 再拿真清单核一遍——发布路径里所有不可再分发的条目都会被剔掉（和 tests/asset-licenses.test.mjs 的 third-party-game 一类同一个判定）。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { NOT_REDISTRIBUTABLE, stripDist } from '../scripts/stripNonRedistributable.ts';

test('stripDist removes non-redistributable assets and keeps the rest', () => {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'strip-'));
  const write = (rel, text = 'x') => { fs.mkdirSync(path.dirname(path.join(dist, rel)), { recursive: true }); fs.writeFileSync(path.join(dist, rel), text); };
  write('assets/gunfire-original/Gunfire_1002.glb');
  write('assets/gunfire-original/manifest.json', '{}');
  write('assets/weapons/SK_Weapon_Gunfire1002.glb');
  write('assets/weapons/SK_Weapon_Gunfire1002@hi.glb');
  write('assets/props/SM_Prop_DesertGildedUrn.glb');
  write('assets/manifest.json', JSON.stringify({ assets: {
    SK_Weapon_Gunfire1002: { license: 'Gunfire Reborn installed-game asset; local prototype use only, no redistribution rights implied', url: 'assets/weapons/SK_Weapon_Gunfire1002.glb', hiUrl: 'assets/weapons/SK_Weapon_Gunfire1002@hi.glb' },
    SM_Prop_DesertGildedUrn: { license: 'project-original procedural model', url: 'assets/props/SM_Prop_DesertGildedUrn.glb' },
  } }));
  const report = stripDist(dist);
  assert.deepEqual(report.entries, ['SK_Weapon_Gunfire1002']);
  assert.ok(!fs.existsSync(path.join(dist, 'assets/gunfire-original')));
  assert.ok(!fs.existsSync(path.join(dist, 'assets/weapons/SK_Weapon_Gunfire1002.glb')));
  assert.ok(!fs.existsSync(path.join(dist, 'assets/weapons/SK_Weapon_Gunfire1002@hi.glb')));
  assert.ok(fs.existsSync(path.join(dist, 'assets/props/SM_Prop_DesertGildedUrn.glb')));
  const manifest = JSON.parse(fs.readFileSync(path.join(dist, 'assets/manifest.json'), 'utf8'));
  assert.deepEqual(Object.keys(manifest.assets), ['SM_Prop_DesertGildedUrn']);
  fs.rmSync(dist, { recursive: true, force: true });
});

test('every non-redistributable entry in the real manifest is caught by the build filter', () => {
  const manifest = JSON.parse(fs.readFileSync(new URL('../public/assets/manifest.json', import.meta.url), 'utf8'));
  const flagged = Object.entries(manifest.assets).filter(([, e]) => /installed-game asset|no redistribution/i.test(e.license ?? '')).map(([id]) => id);
  for (const id of flagged) assert.match(manifest.assets[id].license, NOT_REDISTRIBUTABLE, `${id}：许可写法变了，构建时会漏剔`);
});
