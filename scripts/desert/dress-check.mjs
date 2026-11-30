// 地景装点（src/world/desert/whitebox/dress.ts）前后对比（压缩过的图顺带报压缩前后的图幅）：每张图加了多少图章 / 体块，探针报告（各条路线的长度、最窄、最陡、问题数、可走面积）有没有变坏。
//   node scripts/desert/dress-check.mjs [图...]      FULL=1 打印装点后的完整探针报告；LIST=1 列出装点加的每个体块 / 图章的位置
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

const { WHITEBOXES, COMPACT_WHITEBOXES, compactDropped, buildTerrain, probeWhitebox, formatReport } = await import('../../src/world/desert/whitebox/index.ts');
const maps = {
  '1-1': (await import('../../src/world/desert/whitebox/maps/1-1.ts')).WB_1_1,
  '1-2': (await import('../../src/world/desert/whitebox/maps/1-2.ts')).WB_1_2,
  '1-3': (await import('../../src/world/desert/whitebox/maps/1-3.ts')).WB_1_3,
  '1-4': (await import('../../src/world/desert/whitebox/maps/1-4.ts')).WB_1_4,
  '1-A': (await import('../../src/world/desert/whitebox/maps/1-A.ts')).WB_1_A,
};
const only = process.argv.slice(2);
for (const id of Object.keys(maps)) {
  if (only.length && !only.includes(id)) continue;
  // 「前」= 压缩过、还没装点的白盒（whitebox/compact.ts；没配压缩的图就是手写白盒）
  const hand = COMPACT_WHITEBOXES[id], dressed = WHITEBOXES[id];
  const t0 = performance.now();
  const before = probeWhitebox(buildTerrain(hand)), after = probeWhitebox(buildTerrain(dressed));
  const kinds = {};
  for (const o of dressed.terrain.slice()) if (!hand.terrain.includes(o)) kinds[o.op] = (kinds[o.op] ?? 0) + 1;
  const newBlocks = dressed.blocks.length - hand.blocks.length;
  const assets = {};
  for (const b of dressed.blocks.slice(hand.blocks.length)) assets[(b.asset ?? b.needs ?? '?').replace(/^SM_(Tripo_|Env_|Prop_)?Desert/, '')] = (assets[(b.asset ?? b.needs ?? '?').replace(/^SM_(Tripo_|Env_|Prop_)?Desert/, '')] ?? 0) + 1;
  console.log(`\n## ${id}  新图章 ${JSON.stringify(kinds)}  新体块 ${newBlocks} ${JSON.stringify(assets)}  (${Math.round(performance.now() - t0)} ms)`);
  const sum = r => r.routes.map(x => `${x.id}:${x.ok === false ? '✗' : ''}${Math.round(x.length ?? 0)}m 窄${(x.minWidth ?? 0).toFixed(1)} 陡${Math.round(x.maxSlope ?? 0)}°`).join('  ');
  console.log('  前  ' + sum(before));
  console.log('  后  ' + sum(after));
  const issues = r => r.failures;
  console.log(`  问题 前 ${issues(before)} 后 ${issues(after)}`);
  if (process.env.LIST) {
    for (const o of dressed.terrain) if (!hand.terrain.includes(o) && o.op !== 'noise') console.log(`   ${o.op} ${o.at} r ${o.r} h ${o.h}${o.mat ? ' ' + o.mat : ''}`);
    for (const b of dressed.blocks.slice(hand.blocks.length)) console.log(`   ${(b.asset ?? '').replace(/^SM_(Tripo_|Env_|Prop_)?Desert/, '')} ${b.at} h ${b.h}`);
  }
  if (maps[id].size[0] !== hand.size[0]) console.log(`  压缩：${maps[id].size.join('×')} → ${hand.size.join('×')}，体块 ${maps[id].blocks.length} → ${hand.blocks.length}，删掉 ${compactDropped(id).length} 件${process.env.LIST ? '：' + compactDropped(id).join('；') : ''}`);
  if (process.env.FULL) console.log(formatReport(after));
  else { for (const rt of after.routes) for (const p of rt.problems) console.log("   !", rt.id, p); for (const row of after.rows) if (row.ok === false) console.log("   !", JSON.stringify(row)); console.log("  可走面积", Math.round(before.walkArea), "→", Math.round(after.walkArea)); }
}
