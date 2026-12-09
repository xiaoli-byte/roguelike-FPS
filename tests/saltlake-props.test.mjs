// 盐湖首领场的正式模型（2026-12-09 发布检查：烛龙的湖心石柱、蜃 / 烛龙共用的盐柱原来是代码里的纯色占位，近看像白盒）：
// Blender 程序化（art/pipeline/blender/bl_proc_saltlake.py）发布到 public/assets/props，游戏读到就换上、占位藏起来，碰撞不变。
import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const manifest = JSON.parse(read('public/assets/manifest.json')).assets;

test('两个模型发布了：GLB 在、清单里有', () => {
  for (const id of ['SM_Prop_ZhulongPillar', 'SM_Prop_SaltLakePillar']) {
    assert.ok(existsSync(new URL(`../public/assets/props/${id}.glb`, import.meta.url)), `${id}.glb`);
    assert.ok(manifest[id], `清单里有 ${id}`);
  }
});

test('盐柱：按每根的高宽缩放、读到以后藏占位；销毁以后回来的读取不再挂', () => {
  const src = read('src/enemies/bosses/SaltPillars.ts');
  assert.match(src, /loadStylizedProp\(MODEL_ID\)/);
  assert.match(src, /m\.scale\.set\(s\.w \/ MODEL_R, s\.h \/ MODEL_H, s\.w \/ MODEL_R\)/);
  assert.match(src, /for \(const o of this\.placeholders\) o\.visible = false;/);
  assert.match(src, /if \(!tpl \|\| this\.dead\) return;/);
});

test('湖心石柱：挂在原来那根柱子的组里（倒下一起沉），占位藏起来', () => {
  const src = read('src/enemies/bosses/zhulong/ZhulongBody.ts');
  assert.match(src, /loadStylizedProp\('SM_Prop_ZhulongPillar'\)/);
  assert.match(src, /for \(const ch of col\.children\) ch\.visible = false;/);
  assert.match(src, /col\.add\(m\);/);
});

test('配方的柱身尺寸和占位一致（烛龙绕柱盘身按这个半径算）', () => {
  const py = read('art/pipeline/blender/bl_proc_saltlake.py');
  assert.match(py, /return 2\.484 \+ \(2\.116 - 2\.484\) \* z \/ 12\.0/);
  const body = read('src/enemies/bosses/zhulong/ZhulongBody.ts');
  assert.match(body, /const pillarR = 2\.3;/);
  assert.match(body, /CylinderGeometry\(pillarR \* 0\.92, pillarR \* 1\.08, H, 8\)/);
});
