// 场景那一遍的 MSAA（src/render/PostStack.ts 的 msaaSamples）：中 / 低 2×，高 4×；高档画面超过约 2560×1440 降到 2×。
// 2026-12-09 发布检查：2880×1620（1920×1080 窗口、150% 缩放）的 1-4 上 4× → 2× 每帧省 12–26 ms，原尺寸裁图对照栏杆边缘分不出来。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

const text = readFileSync(new URL('../src/render/PostStack.ts', import.meta.url), 'utf8');
const pick = (re) => { const m = text.match(re); assert.ok(m, `找不到 ${re}`); return m[0]; };
const code = [pick(/export const MSAA_4X_MAX_PIXELS = [^;]+;/), pick(/export function msaaSamples\([\s\S]*?\n}/)].join('\n');
const { msaaSamples, MSAA_4X_MAX_PIXELS } = await import(`data:text/javascript;base64,${Buffer.from(stripTypeScriptTypes(code, { mode: 'transform' })).toString('base64')}`);

test('高档：1080p、1440p 照旧 4×，再大（150% 缩放的 1080p 窗口、4K）2×', () => {
  assert.equal(msaaSamples('high', 1920 * 1080), 4);
  assert.equal(msaaSamples('high', 2560 * 1440), 4);
  assert.equal(msaaSamples('high', 2880 * 1620), 2);
  assert.equal(msaaSamples('high', 3840 * 2160), 2);
  assert.equal(MSAA_4X_MAX_PIXELS, 2560 * 1440);
});

test('中 / 低档一直 2×', () => {
  for (const q of ['medium', 'low']) for (const px of [1280 * 720, 1920 * 1080, 3840 * 2160]) assert.equal(msaaSamples(q, px), 2);
});

test('后处理按画面像素数取采样数', () => {
  assert.match(text, /const samples = msaaSamples\(this\.ctx\.settings\.quality, w \* h\);/);
});
