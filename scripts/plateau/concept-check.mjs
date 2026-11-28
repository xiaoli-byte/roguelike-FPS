// 4-4 对概念图：用画概念图的那台相机（farMatte.ts 的 MATTE：出生点眼睛、朝向 −15°、仰 3°、竖直视角 50°）出图，
// 和概念图并排（概念图 | 网页 | 只程序着色 | 投影范围染品红）。要先开着开发服务器。
//   node scripts/plateau/concept-check.mjs [端口 5199] [输出目录]
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './cdp.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const port = process.argv[2] ?? '5199';
const out = process.argv[3] ?? join(tmpdir(), 'roguelike-lookdev', 'concept-4-4');
mkdirSync(out, { recursive: true });
const b = await launch({ width: 1280, height: 720 });
try {
  await b.goto(`http://localhost:${port}/plateau-lab.html?map=4-4`);
  await b.waitFor('window.haizi !== undefined && window.haizi.lookdev', 240000);
  await b.eval(`new Promise(r => setTimeout(r, 1500))`);
  await b.eval(`(() => { const btn = document.getElementById('btn-inspect'); if (btn) btn.click();
    document.getElementById('panel')?.classList.add('collapsed');
    for (const id of ['hud', 'map', 'hint', 'cross']) { const e = document.getElementById(id); if (e) e.style.display = 'none'; }
    window.haizi.film.flags.grain = false; return 1; })()`);
  const pose = `(() => { const H = window.haizi; H.goTo({ id: 'concept', name: '概念图机位', pos: [-18, 3.5, 67.6], look: [7.85, 8.73, -28.86], walk: false });
    H.camera.fov = 50; H.camera.updateProjectionMatrix(); H.simulate(1, 1 / 30, false); H.camera.fov = 50; H.camera.updateProjectionMatrix(); H.render(); return 1; })()`;
  const snap = async (name, pre) => {
    await b.eval(pose);
    await b.eval(`(() => { const P = window.haizi.arena.paint; ${pre}; return 1; })()`);
    const url = await b.eval('window.haizi.lookdev.snapshot(10)');
    const f = join(out, name); writeFileSync(f, Buffer.from(url.split(',')[1], 'base64')); return f;
  };
  const web = await snap('web.jpg', 'P.gain = 1; P.debug = false');
  const proc = await snap('procedural.jpg', 'P.gain = 0; P.debug = false');
  const mask = await snap('paint-mask.jpg', 'P.gain = 1; P.debug = true');
  await b.eval('window.haizi.arena.paint.debug = false, 1');
  const concept = join(HERE, '../../docs/art/concepts/ch4-631/4-4_haizi_scene_v5.jpg');
  const sheet = join(out, 'concept-vs-web.jpg');
  execFileSync('python', ['-c', `
import sys
from PIL import Image
ims=[Image.open(p).convert('RGB').resize((1280,720)) for p in sys.argv[2:]]
W=Image.new('RGB',(2560,1440))
for i,im in enumerate(ims): W.paste(im,((i%2)*1280,(i//2)*720))
W.save(sys.argv[1],quality=90)
`, sheet, concept, web, proc, mask], { stdio: 'inherit' });
  console.log('[concept-check]', sheet);
} finally { await b.close(); }
