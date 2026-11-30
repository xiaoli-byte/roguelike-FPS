// 白盒的字符俯视图（北在上）：找空地、定装点位置用。
//   node scripts/desert/whitebox-ascii.mjs <图> [每格米数=8] [raw]      raw = 手写白盒（不叠地景装点和编辑器改动）
// 材质小写（s 沙 d 沙丘 g 砾石 r 路 m 泥 R 岩 e 夯土 t 石地 w 水 T 木 / 瓦 p 植被），大写 = 地面高于 3 m；# 体块，H 露出 4 m 以上的体块，^ 陡坡；
// 可玩区外：% 岩，· 平地。S 出生 E 出口 数字 据点 G 驻守 N 入场 C 藏宝
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const emitWarning = process.emitWarning;
process.emitWarning = function (warning, ...rest) {
  if ((typeof rest[0] === 'string' ? rest[0] : rest[0]?.type) === 'ExperimentalWarning') return;
  return emitWarning.call(this, warning, ...rest);
};
registerHooks({
  resolve(specifier, context, next) {
    if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
      const file = fileURLToPath(new URL(specifier, context.parentURL));
      if (!/\.[cm]?[jt]s$/i.test(file)) for (const candidate of [`${file}.ts`, `${file}/index.ts`]) if (existsSync(candidate)) return { url: pathToFileURL(candidate).href, shortCircuit: true };
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url.startsWith('file:') && url.endsWith('.ts')) return { format: 'module', source: stripTypeScriptTypes(readFileSync(fileURLToPath(url), 'utf8'), { mode: 'transform' }), shortCircuit: true };
    return next(url, context);
  },
});

const { WHITEBOXES, buildTerrain } = await import('../../src/world/desert/whitebox/index.ts');
const { pointInPolygon } = await import('../../src/world/desert/whitebox/terrain.ts');
const id = process.argv[2], cell = Number(process.argv[3] ?? 8), raw = process.argv[4] === 'raw';
const spec = raw ? (await import(`../../src/world/desert/whitebox/maps/${id}.ts`))[`WB_${id.replace('-', '_')}`] : WHITEBOXES[id];
const t = buildTerrain(spec, 1);
const [W, D] = spec.size;
const M = { sand: 's', dune: 'd', gravel: 'g', road: 'r', mud: 'm', rock: 'R', earth: 'e', timber: 'T', roof: 'T', stone: 't', water: 'w', plant: 'p' };
const marks = new Map();
const put = (p, ch) => marks.set(`${Math.floor(p[0] / cell)},${Math.floor(p[1] / cell)}`, ch);
put(spec.spawn.at, 'S'); put(spec.exit.at, 'E');
spec.strongholds.forEach(s => put(s.at, s.id));
spec.guards.forEach((s, k) => put(s.at, 'G'));
spec.entries.forEach(s => put(s.at, 'N'));
spec.caches.forEach(s => put(s.at, 'C'));
console.log(`${id} ${spec.name} ${W}×${D}，每格 ${cell} m；x 刻度每 5 格`);
let head = '     ';
for (let i = 0; i < W / cell; i++) head += i % 5 === 0 ? String(i * cell).padEnd(5) : '';
console.log(head);
for (let j = 0; j < D / cell; j++) {
  let line = String(j * cell).padStart(4) + ' ';
  for (let i = 0; i < W / cell; i++) {
    const x = (i + 0.5) * cell, z = (j + 0.5) * cell;
    const mk = marks.get(`${i},${j}`);
    if (mk) { line += mk; continue; }
    let block = 0, hi = 0, steep = 0, n = 0;
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
      const px = i * cell + (a + 0.5) * cell / 3, pz = j * cell + (b + 0.5) * cell / 3;
      const g = t.groundAt(px, pz), w = t.walkAt(px, pz);
      if (w > g + 0.4) block++;
      if (w > g + 4) hi++;
      const sl = Math.hypot(t.groundAt(px + 1.5, pz) - g, t.groundAt(px, pz + 1.5) - g) / 1.5;
      if (sl > 0.7) steep++;
      n++;
    }
    const inPlay = !spec.play || pointInPolygon(x, z, spec.play);
    const g = t.groundAt(x, z);
    let ch = hi >= 2 ? 'H' : block >= 2 ? '#' : steep >= 4 ? '^' : M[t.matAt(x, z)] ?? '?';
    if (!inPlay && ch !== 'H' && ch !== '#' && ch !== '^') ch = ch === 'R' ? 'r' === 'x' ? '' : '%' : '·';
    if (ch.match(/[sdgmet]/) && g > 3) ch = ch.toUpperCase();
    line += ch;
  }
  console.log(line);
}
console.log('routes:', spec.routes.map(r => `${r.id}(${r.kind}): ${r.via.map(v => typeof v === 'string' ? v : `[${v}]`).join('→')}`).join('\n        '));
console.log('大写 = 地面高于 3 m；% = 可玩区外的岩；· = 可玩区外的平地');
