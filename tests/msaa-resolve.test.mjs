// 多重采样场景目标的解析（src/render/msaaResolve.ts）：深度不解析；世界画完、接着还要画枪模时，世界那一遍末尾的颜色解析跳过。
// 2026-12-09 发布检查：Intel 核显 1536×1152 高档 4×，第一章每帧显卡 14.6 → 12.0 ms、第四章高原 15.8 → 13.5 ms，画面逐像素不变。
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';

const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
const js = stripTypeScriptTypes(src('render/msaaResolve.ts'), { mode: 'transform' });
const { colorOnlyResolve, renderWithoutResolve } = await import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`);

const READ_FRAMEBUFFER_BINDING = 0x8caa;

/** 假的 WebGL2：方法在原型上（同浏览器），记下每次拷贝时绑着的读帧缓冲 */
function fakeGl() {
  class Gl {
    constructor() { this.read = null; this.blits = []; this.READ_FRAMEBUFFER_BINDING = READ_FRAMEBUFFER_BINDING; }
    getParameter(p) { return p === READ_FRAMEBUFFER_BINDING ? this.read : null; }
    blitFramebuffer(...args) { this.blits.push({ from: this.read, args }); }
  }
  return new Gl();
}

function fakeRenderer(gl, props) {
  return { getContext: () => gl, properties: { get: (t) => props.get(t) ?? {} } };
}

test('只解析颜色', () => {
  const target = { resolveDepthBuffer: true };
  colorOnlyResolve(target);
  assert.equal(target.resolveDepthBuffer, false);
});

test('画的过程中跳过这张目标的解析，别的目标照常；画完还原', () => {
  const gl = fakeGl();
  const hdr = { samples: 4 }, other = { samples: 4 };
  const msHdr = { id: 'hdr-ms' }, msOther = { id: 'other-ms' };
  const renderer = fakeRenderer(gl, new Map([[hdr, { __webglMultisampledFramebuffer: msHdr }], [other, { __webglMultisampledFramebuffer: msOther }]]));
  renderWithoutResolve(renderer, hdr, () => {
    gl.read = msOther; gl.blitFramebuffer(0, 0, 4, 4, 0, 0, 4, 4, 0x4000, 0x2600); // 中途别的多重采样目标的解析
    gl.read = msHdr; gl.blitFramebuffer(0, 0, 8, 8, 0, 0, 8, 8, 0x4000, 0x2600); // three 在 render() 末尾对 hdr 的解析
  });
  assert.deepEqual(gl.blits.map(b => b.from), [msOther]);
  assert.equal(Object.prototype.hasOwnProperty.call(gl, 'blitFramebuffer'), false, '画完换回原型上的方法');
  gl.read = msHdr; gl.blitFramebuffer(0, 0, 8, 8, 0, 0, 8, 8, 0x4000, 0x2600);
  assert.equal(gl.blits.length, 2, '画完以后 hdr 的解析照常');
});

test('画的时候抛错也还原', () => {
  const gl = fakeGl();
  const hdr = { samples: 4 };
  const renderer = fakeRenderer(gl, new Map([[hdr, { __webglMultisampledFramebuffer: {} }]]));
  assert.throws(() => renderWithoutResolve(renderer, hdr, () => { throw new Error('boom'); }), /boom/);
  assert.equal(Object.prototype.hasOwnProperty.call(gl, 'blitFramebuffer'), false);
});

test('还没有多重采样帧缓冲（第一次画）或者不是多重采样的：照常画、照常解析', () => {
  for (const [target, props] of [[{ samples: 4 }, {}], [{ samples: 0 }, { __webglMultisampledFramebuffer: {} }]]) {
    const gl = fakeGl();
    const renderer = fakeRenderer(gl, new Map([[target, props]]));
    let drew = false;
    renderWithoutResolve(renderer, target, () => {
      drew = true;
      assert.equal(Object.prototype.hasOwnProperty.call(gl, 'blitFramebuffer'), false, '不接管');
      gl.read = props.__webglMultisampledFramebuffer ?? null; gl.blitFramebuffer();
    });
    assert.ok(drew);
    assert.equal(gl.blits.length, 1);
  }
});

test('后处理：hdr 只解析颜色；只在接着画枪模时跳过世界那一遍的解析；alpha 用遮罩清屏', () => {
  const post = src('render/PostStack.ts');
  assert.match(post, /colorOnlyResolve\(hdr\);/);
  assert.match(post, /if \(viewmodel\) renderWithoutResolve\(r, hdr, \(\) => r\.render\(ctx\.scene, camera\)\);\s*else r\.render\(ctx\.scene, camera\);/);
  assert.match(post, /gl\.colorMask\(false, false, false, true\);[\s\S]*?r\.clear\(true, true, false\);[\s\S]*?gl\.colorMask\(true, true, true, true\);\s*r\.state\.buffers\.color\.setMask\(true\);/);
  assert.doesNotMatch(post, /alphaClear/);
  const film = src('render/FilmPost.ts');
  assert.match(film, /colorOnlyResolve\(this\.hdr\);/);
  assert.match(film, /if \(view\) \{\s*renderWithoutResolve\(r, hdr, \(\) => r\.render\(scene, camera\)\);/);
});
