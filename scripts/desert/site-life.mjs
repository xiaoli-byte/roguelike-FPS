// 地编验收清单第 9 条（docs/art/level-art.md「基调与原型」）：第一章每个据点场地里有几样「生活痕迹」件。
//   node scripts/desert/site-life.mjs [图...]
// 数的是白盒体块上挂的资产（残车、货堆、货摊、火盆、拒马、陶罐、柴堆、帐篷、驼骨、香炉、石碑……），加特效里的幡和烟（房间链按拼出来的房间摆，同运行时），
// 范围 = 出生 / 各据点 / 出口的场地半径。不含程序化新件自带的东西和地面散布。少于 3 样的据点标「不足」（首领场的进场点除外）。
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const emitWarning = process.emitWarning;
process.emitWarning = function (warning, ...rest) {
  const type = typeof rest[0] === 'string' ? rest[0] : rest[0]?.type;
  if (type === 'ExperimentalWarning') return;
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

const { WHITEBOXES } = await import('../../src/world/desert/whitebox/index.ts');
const { REDO_FX } = await import('../../src/world/desert/redo/fxMaps.ts');
const { roomsFx } = await import('../../src/world/desert/rooms/config.ts');
const { mapFx } = await import('../../src/world/desert/redo/compactConfig.ts');
const { compactMapper } = await import('../../src/world/desert/whitebox/index.ts');

/** 资产名里带这些词的算生活痕迹（有人在这儿过日子、做买卖、守边、礼佛留下的东西） */
const LIFE = {
  CaravanWreck: '残车', GoodsPile: '货堆', MarketStall: '货摊', Brazier: '火盆', Barricade: '拒马', Urns: '陶罐', BrushwoodPile: '柴堆',
  CaravanTent: '帐篷', CamelSkeleton: '驼骨', IncenseBurner: '香炉', Stele: '石碑', Reliquary: '舍利函', TreasureHoard: '藏宝', WellPavilion: '井亭', FerryBoat: '渡船',
};
const lifeOf = b => {
  for (const k in LIFE) if ((b.asset ?? '').includes(k)) return LIFE[k];
  return null;
};
const list = m => [...m].sort((a, b) => b[1] - a[1]).map(([k, v]) => (v > 1 ? `${k}×${v}` : k)).join('、') || '无';

const ids = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(WHITEBOXES);
for (const id of ids) {
  const wb = WHITEBOXES[id];
  // 悬空体块（屋檐、屋顶）不算
  const blocks = (wb.blocks ?? []).filter(b => !b.canopy);
  const fx = (wb.rooms ? roomsFx(REDO_FX[id], wb.rooms) : mapFx(REDO_FX[id], compactMapper(id))) ?? {};
  console.log(`\n${id} ${wb.name}`);
  for (const p of [{ ...wb.spawn, r: 22 }, ...(wb.strongholds ?? []), { ...wb.exit, r: 22 }]) {
    const R = p.r ?? 28;
    const within = (x, z) => Math.hypot(x - p.at[0], z - p.at[1]) <= R;
    const life = new Map();
    for (const b of blocks) if (within(b.at[0], b.at[1])) { const l = lifeOf(b); if (l) life.set(l, (life.get(l) ?? 0) + 1); }
    const banners = (fx.banners ?? []).filter(b => within(b.at[0], b.at[b.at.length - 1])).length;
    const smoke = (fx.smoke ?? []).filter(s => within(s.origin[0], s.origin[2])).length;
    if (banners) life.set('幡', banners);
    if (smoke) life.set('烟', smoke);
    // 首领场的进场点不摆东西（场地中心要干净），不算不足
    const site = /^\d|^B/.test(String(p.id)) && !/进场|首领/.test(p.name ?? '');
    console.log(`  ${String(p.id).padEnd(2)} ${p.name}（半径 ${R}）：${life.size} 样${site && life.size < 3 ? '【不足】' : ''}  ${list(life)}`);
  }
}
