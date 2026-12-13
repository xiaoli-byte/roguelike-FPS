import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MeshStandardMaterial, ShaderLib } from 'three';
import { blinkAmount, bindEyelids } from '../src/ui/heroPreview/heroes/eyelids.ts';

const specs = [
  ['fox', 'RedPanda', 2.2, [2.4, 2.6, 1.8]],
  ['falcon', 'FlyingSquirrel', 2.4, [2.2, 2, 1.6]],
  ['bear', 'Pangolin', 2.6, [2.6, 3.2, 3]],
];

function cycle(duration, sample, minBlinks = 1) {
  let prev = 0, closed = 0;
  for (let i = 0; i <= Math.round(duration * 60); i++) {
    const value = sample(i / 60);
    assert.ok(value >= 0 && value <= 1);
    assert.ok(Math.abs(value-prev) < .35, '眼睑在相邻两帧间跳变');
    if (value === 1 && prev < 1) closed++;
    prev = value;
  }
  assert.ok(closed >= minBlinks);
  assert.equal(prev, 0);
}

for (const [id, suffix, intro, gestures] of specs) {
  test(id + ' · 登场、待机和所有鉴赏动作中都能平滑眨眼', () => {
    cycle(intro, t => blinkAmount(id, 0, t, null));
    cycle(14, t => blinkAmount(id, t, -1, null), 3);
    gestures.forEach((duration, index) => {
      cycle(duration, t => blinkAmount(id, t, -1, { index, u: t, w: 1 }));
    });
  });

  test(id + ' · 眼睑材质按实例隔离，暂停时保持闭合，放开后恢复原脸', () => {
    const mat = new MeshStandardMaterial({ name: 'M_Hero_' + suffix });
    const other = mat.clone();
    const update = bindEyelids(id, [mat]);
    assert.ok(update);
    assert.notEqual(mat.customProgramCacheKey(), other.customProgramCacheKey());
    assert.equal(bindEyelids(id, [new MeshStandardMaterial({ name: 'M_HeroPart_Prop' })]), undefined);
    const shader = { ...ShaderLib.standard, uniforms: {} };
    mat.onBeforeCompile(shader);
    assert.ok(shader.vertexShader.includes('transformed.z +='));
    assert.ok(shader.fragmentShader.includes('lidCover = max'));
    const blink = shader.uniforms.closing;
    assert.equal(blink.value, 0);
    for (let i = 0; i < 180 && blink.value < 1; i++) update(1 / 60, -1, null);
    assert.equal(blink.value, 1);
    update(0, -1, null);
    assert.equal(blink.value, 1);
    update(.35, -1, null);
    assert.equal(blink.value, 0);
    mat.dispose(); other.dispose();
  });
}
