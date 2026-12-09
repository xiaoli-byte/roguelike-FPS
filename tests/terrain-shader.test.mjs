// 风格化地形的陡坡三平面（src/world/UnityStylizedLit.ts，SFL_STEEP_TRIPLANAR）：平地、缓坡只采顶面那一张。
// 2026-12-09 发布检查：1-4 的地形铺满大半个画面，原来一个像素要采二十多次贴图（四层 + 扰动 + 岩层第二尺度 + 宏观色斑，各三面），
// 核显上地形一项占一帧的四成；权重各减 2% 再归一、权重 0 的面不采以后，同机位交替实测每帧省约 10 ms（约 16%），画面对照一致。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../src/world/UnityStylizedLit.ts', import.meta.url), 'utf8');

test('三平面取样：权重 0 的面不采，导数在分支外算好（分支里隐式导数没有定义）', () => {
  const tri = src.slice(src.indexOf('vec4 sflTri('), src.indexOf('vec4 sflTriWarp('));
  assert.match(tri, /dFdx\( ax \)/, '导数在分支外');
  for (const a of ['x', 'y', 'z']) assert.match(tri, new RegExp(`if \\( tw\\.${a} > 0\\.0 \\) c \\+= textureGrad\\(`), `${a} 面按权重跳过`);
  assert.ok(!/texture2D\(/.test(tri), '分支里不能用隐式导数的 texture2D');
});

test('陡坡三平面的各层都用减过 2% 的权重：缓坡只剩顶面', () => {
  const albedo = src.slice(src.indexOf('vec2 sflPx = sflP.zy'));
  assert.match(albedo, /vec3 sflTs = max\( sflTw - 0\.02, 0\.0 \);/);
  for (const call of ['sflTri( uSflLayer0', 'sflTri( uSflLayer1', 'sflTri( uSflLayer2', 'sflTriWarp( uSflLayer3', 'sflTriRot( uSflLayer3', 'sflTri( uSflMacro']) {
    const at = albedo.indexOf(call);
    assert.ok(at >= 0, call);
    assert.match(albedo.slice(at, albedo.indexOf(';', at)), /sflTs \)(\.r)?$/, `${call} 用 sflTs`);
  }
});
