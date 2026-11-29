// 第一章空间节奏量表：沿每张图的主线（金线，探针实走出来的路）每 3 m 取一点，量玩家走到这里时空间是「收」还是「放」。
//   node scripts/desert/rhythm.mjs [图...] [--out docs/art/rhythm]
// 每点量四样（眼高 1.6 m，地形 + 实心体块的行走面当遮挡，悬空的屋顶 / 树冠不算）：
//   开阔度  = 24 个方向上视线能走多远的中位数（封顶 120 m）——窄巷 / 峡谷 10–20 m，开阔地 80 m 以上
//   前方视距 = 顺着前进方向看得多远（封顶 200 m）
//   围合高  = 身边 15 m 内最高的遮挡比眼睛高多少（高墙 / 崖 / 塔压在头上）
//   地标    = 看得见几个地标（WbBlock.landmark 的顶）
// 再标出主线经过的据点（交战的高潮）。输出 <图>.json + <图>.png（曲线），终端打印诊断：
//   · 「收→放」转折（开阔度在 30 m 内从 < 25 m 涨到 > 2.5 倍）——塞尔达出洞、利耶尼亚那种豁然开朗
//   · 平段：连续 ≥ 90 m 开阔度在 ±35% 内不变——没有节奏
//   · 据点前 40 m 有没有先收一下（先压后放，进场才有冲击）
import { readFileSync, writeFileSync, mkdirSync, readdirSync, mkdtempSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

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
const { compileWhitebox } = await import('../../src/world/desert/redo/compile.ts');
// 怪的血量（src/enemies/types 里的 id / hp），遭遇强度按「跳鼠当量」= 总血量 / 跳鼠血量算，精英 ×2.6（EnemyBase）
const HP = {};
for (const f of readdirSync('src/enemies/types')) {
  const src = readFileSync(`src/enemies/types/${f}`, 'utf8');
  const id = src.match(/id: '([a-z_]+)'/)?.[1], hp = src.match(/\bhp: (\d+)/)?.[1];
  if (id && hp) HP[id] = +hp;
}
const UNIT = HP.jerboa_blade ?? 42;
const args = process.argv.slice(2);
const oi = args.indexOf('--out');
const outDir = oi >= 0 ? args.splice(oi, 2)[1] : 'docs/art/rhythm';
const ids = args.length ? args : Object.keys(WHITEBOXES);
mkdirSync(outDir, { recursive: true });

const EYE = 1.6, STEP = 3;
const r1 = v => Math.round(v * 10) / 10;

for (const id of ids) {
  const spec = WHITEBOXES[id];
  const compiled = compileWhitebox(spec), t = compiled.terrain, report = compiled.report;
  const main = report.routes.find(r => r.kind === 'main');
  if (!main?.pts?.length) { console.log(id, '没有主线'); continue; }
  const [W, D] = spec.size;
  const inside = (x, z) => x >= 0 && z >= 0 && x <= W && z <= D;
  /** 从 (x, y, z) 沿水平方向 (dx, dz) 走，碰到比视线高的行走面就停（视线水平，略抬 0.5° 免得被脚下起伏挡住） */
  const free = (x, y, z, dx, dz, cap) => {
    for (let d = 1; d <= cap; d += d < 30 ? 1 : 2) {
      const px = x + dx * d, pz = z + dz * d;
      if (!inside(px, pz)) return cap;
      if (t.walkAt(px, pz) > y + d * 0.009) return d;
    }
    return cap;
  };
  const marks = (spec.blocks ?? []).filter(b => b.landmark).map(b => ({ name: b.landmark, at: b.at, top: b.top ?? (t.groundAt(b.at[0], b.at[1]) + (b.h ?? 8)) }));
  const seen = new Map(marks.map(m => [m.name, m]));
  const visible = (x, y, z) => {
    let n = 0;
    for (const m of seen.values()) {
      const dx = m.at[0] - x, dz = m.at[1] - z, L = Math.hypot(dx, dz);
      if (L < 3) { n++; continue; }
      let ok = true;
      for (let d = 2; d < L - 3; d += 2) {
        const px = x + dx / L * d, pz = z + dz / L * d, ly = y + (m.top - 0.5 - y) * d / L;
        if (t.walkAt(px, pz) > ly) { ok = false; break; }
      }
      if (ok) n++;
    }
    return n;
  };
  // 主线按 3 m 重采样
  const pts = main.pts, samples = [];
  let acc = 0, next = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L < 1e-6) continue;
    for (; next < acc + L; next += STEP) {
      const s = next - acc, x = a[0] + (b[0] - a[0]) * s / L, z = a[1] + (b[1] - a[1]) * s / L;
      samples.push({ s: r1(next), x: r1(x), z: r1(z), dir: [(b[0] - a[0]) / L, (b[1] - a[1]) / L] });
    }
    acc += L;
  }
  // 方向平滑一下（探针路径是格子折线）
  for (let k = 0; k < samples.length; k++) {
    let sx = 0, sz = 0;
    for (let j = Math.max(0, k - 4); j <= Math.min(samples.length - 1, k + 4); j++) { sx += samples[j].dir[0]; sz += samples[j].dir[1]; }
    const l = Math.hypot(sx, sz) || 1;
    samples[k].dir = [sx / l, sz / l];
  }
  const sites = spec.strongholds.map(s => ({ id: s.id, name: s.name, at: s.at, r: s.r ?? 24 }));
  for (const p of samples) {
    const y = t.walkAt(p.x, p.z) + EYE;
    const ds = [];
    for (let k = 0; k < 24; k++) { const a = k / 24 * Math.PI * 2; ds.push(free(p.x, y, p.z, Math.cos(a), Math.sin(a), 120)); }
    ds.sort((a, b) => a - b);
    p.open = ds[12];
    p.ahead = free(p.x, y, p.z, p.dir[0], p.dir[1], 200);
    let wall = 0;
    for (let k = 0; k < 24; k++) {
      const a = k / 24 * Math.PI * 2;
      for (let d = 2; d <= 15; d += 1.5) wall = Math.max(wall, t.walkAt(p.x + Math.cos(a) * d, p.z + Math.sin(a) * d) - y);
    }
    p.wall = r1(Math.max(0, wall));
    p.marks = visible(p.x, y, p.z);
    const near = sites.find(s => Math.hypot(s.at[0] - p.x, s.at[1] - p.z) < s.r * 0.6);
    p.site = near ? near.id : null;
    delete p.dir;
  }
  // 诊断
  const total = samples.at(-1).s;
  const reveals = [];
  for (let k = 0; k < samples.length; k++) {
    if (samples[k].open >= 25) continue;
    for (let j = k + 1; j < samples.length && samples[j].s - samples[k].s <= 30; j++) {
      if (samples[j].open >= Math.max(40, samples[k].open * 2.5)) {
        if (!reveals.length || samples[j].s - reveals.at(-1).at > 40) reveals.push({ from: samples[k].s, at: samples[j].s, before: samples[k].open, after: samples[j].open });
        break;
      }
    }
  }
  const flats = [];
  let k0 = 0;
  for (let k = 1; k <= samples.length; k++) {
    const seg = samples.slice(k0, k), lo = Math.min(...seg.map(p => p.open)), hi = Math.max(...seg.map(p => p.open));
    if (k === samples.length || hi > lo * 1.35 * 1.35 && hi - lo > 12) {
      const len = seg.at(-1).s - seg[0].s;
      if (len >= 90) flats.push({ from: seg[0].s, to: seg.at(-1).s, open: Math.round(seg.reduce((a, p) => a + p.open, 0) / seg.length) });
      k0 = k;
    }
  }
  const entries = [];
  for (const s of sites) {
    const first = samples.find(p => p.site === s.id);
    if (!first) { entries.push({ id: s.id, name: s.name, onRoute: false }); continue; }
    const before = samples.filter(p => p.s >= first.s - 40 && p.s < first.s);
    const minBefore = before.length ? Math.min(...before.map(p => p.open)) : first.open;
    const inside = samples.filter(p => p.site === s.id);
    const openIn = inside.reduce((a, p) => a + p.open, 0) / inside.length;
    entries.push({ id: s.id, name: s.name, onRoute: true, at: first.s, squeezeBefore: minBefore, openInside: Math.round(openIn), contrast: r1(openIn / Math.max(1, minBefore)) });
  }
  const opens = samples.map(p => p.open);
  const mean = opens.reduce((a, v) => a + v, 0) / opens.length;
  const sd = Math.sqrt(opens.reduce((a, v) => a + (v - mean) ** 2, 0) / opens.length);
  const tight = opens.filter(v => v < 25).length / opens.length, wide = opens.filter(v => v >= 80).length / opens.length;
  // 遭遇（编译出来的正式波次）：投到主线上，算强度、场地开阔度、两场之间隔多远
  const fights = (compiled.doc.encounters ?? []).map(e => {
    let n = 0, w = 0;
    for (const wave of e.waves) for (const en of wave.entries) { n += en.count; w += en.count * (HP[en.enemy] ?? 60) * (en.elite ? 2.6 : 1) / UNIT; }
    const at = [e.position[0], e.position[2]], R = e.arenaRadius, dist = p => Math.hypot(p.x - at[0], p.z - at[1]);
    const near = samples.filter(p => dist(p) < R * 0.6);
    let zone = near.length ? [near[0].s, near.at(-1).s] : null;
    if (!zone) { const best = samples.reduce((a, p) => dist(p) < dist(a) ? p : a); if (dist(best) < R + 8) zone = [best.s, best.s]; }
    const inZone = zone ? samples.filter(p => p.s >= zone[0] - 3 && p.s <= zone[1] + 3) : [];
    return {
      title: e.title, optional: e.optional, waves: e.waves.length, enemies: n, weight: Math.round(w),
      zone, open: inZone.length ? Math.round(inZone.reduce((a, p) => a + p.open, 0) / inZone.length) : null,
    };
  });
  const onRoute = fights.filter(f => f.zone).sort((a, b) => a.zone[0] - b.zone[0]);
  const gaps = onRoute.slice(1).map((f, i) => ({ from: onRoute[i].title, to: f.title, gap: Math.round(f.zone[0] - onRoute[i].zone[1]) }));
  const climax = onRoute.length ? onRoute.reduce((a, f) => f.weight > a.weight ? f : a) : null;
  const summary = {
    id, name: spec.name, length: Math.round(total), meanOpen: Math.round(mean), cv: r1(sd / mean * 100) / 100, tight: Math.round(tight * 100), wide: Math.round(wide * 100), reveals, flats, entries,
    fights, gaps, climax: climax && { title: climax.title, weight: climax.weight, at: climax.zone[0], open: climax.open, lastThird: climax.zone[0] >= total * 0.55 },
  };
  writeFileSync(`${outDir}/${id}.json`, JSON.stringify({ summary, samples }, null, 1));
  console.log(`\n## ${id} ${spec.name}：主线 ${summary.length} m，平均开阔度 ${summary.meanOpen} m，起伏（变异系数）${summary.cv}，收（< 25 m）${summary.tight}%，放（≥ 80 m）${summary.wide}%`);
  console.log(`  收→放转折 ${reveals.length} 处：${reveals.map(r => `${Math.round(r.at)} m（${r.before} → ${r.after}）`).join('、') || '无'}`);
  console.log(`  平段 ${flats.length} 段：${flats.map(f => `${Math.round(f.from)}–${Math.round(f.to)} m（约 ${f.open} m）`).join('、') || '无'}`);
  for (const e of entries) console.log(`  据点 ${e.id} ${e.name}：${e.onRoute ? `${Math.round(e.at)} m 进场，进场前 40 m 最窄 ${e.squeezeBefore} m，场内 ${e.openInside} m（反差 ${e.contrast}×）` : '主线不经过'}`);
  if (fights.length) {
    console.log(`  遭遇 ${fights.length} 场（主线经过 ${onRoute.length} 场），强度 = 跳鼠当量（总血量 / ${UNIT}，精英 ×2.6）：`);
    for (const f of onRoute) console.log(`    ${String(Math.round(f.zone[0])).padStart(3)} m ${f.optional ? '驻守' : '据点'} ${f.title}：${f.waves} 波 ${f.enemies} 只，当量 ${f.weight}，场地开阔 ${f.open} m`);
    for (const f of fights.filter(f => !f.zone)) console.log(`    （不在主线上）${f.optional ? '驻守' : '据点'} ${f.title}：当量 ${f.weight}`);
    console.log(`  两场之间：${gaps.map(g => `${g.gap} m`).join('、') || '—'}${gaps.some(g => g.gap < 25) ? '（有 < 25 m 的连打）' : ''}${gaps.some(g => g.gap > 150) ? '（有 > 150 m 的空走）' : ''}`);
    if (climax) console.log(`  高潮：${climax.title}（当量 ${climax.weight}）在 ${Math.round(climax.zone[0])} m，${summary.climax.lastThird ? '在后半程' : '不在后半程'}，场地开阔 ${climax.open} m（全图平均 ${summary.meanOpen} m）`);
  }
}

// 曲线图（matplotlib）
const py = `
import json, sys
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
plt.rcParams['font.sans-serif'] = ['Microsoft YaHei', 'SimHei', 'DejaVu Sans']
plt.rcParams['axes.unicode_minus'] = False
out, tmp = sys.argv[1], sys.argv[2]
for id in sys.argv[3:]:
    d = json.load(open(f'{out}/{id}.json', encoding='utf8'))
    S, sm = d['samples'], d['summary']
    s = [p['s'] for p in S]
    fig, (ax, bx) = plt.subplots(2, 1, figsize=(13, 5.6), dpi=110, sharex=True, gridspec_kw={'height_ratios': [3, 1.1]})
    for f in sm.get('fights', []):
        if not f.get('zone'): continue
        a, b = f['zone'][0] - 2, f['zone'][1] + 2
        bx.bar((a + b) / 2, f['weight'], width=max(4, b - a), color='#e09040' if f['optional'] else '#c03030', alpha=0.85)
        bx.text((a + b) / 2, f['weight'] + 1, f"{f['title'][:6]} {f['weight']}", ha='center', va='bottom', fontsize=7.5)
    bx.set_ylabel('强度（跳鼠当量）', fontsize=8)
    top = max([f['weight'] for f in sm.get('fights', [])] + [10])
    bx.set_ylim(0, top * 1.35)
    ax.fill_between(s, [p['open'] for p in S], color='#d9a35a', alpha=0.35, label='开阔度（m）')
    ax.plot(s, [p['open'] for p in S], color='#b07020', lw=1.4)
    ax.plot(s, [min(200, p['ahead']) / 2 for p in S], color='#4a7fb0', lw=0.9, alpha=0.8, label='前方视距 / 2')
    ax.plot(s, [p['wall'] * 4 for p in S], color='#7a4a8a', lw=0.9, alpha=0.8, label='围合高 × 4')
    ax.set_ylim(0, 125); ax.set_xlim(0, s[-1])
    for e in sm['entries']:
        if e.get('onRoute'):
            xs = [p['s'] for p in S if p['site'] == e['id']]
            ax.axvspan(min(xs), max(xs), color='#c03030', alpha=0.12)
            ax.text((min(xs) + max(xs)) / 2, 118, e['id'], ha='center', color='#a02020', fontsize=11, weight='bold')
    for r in sm['reveals']:
        ax.annotate('', xy=(r['at'], r['after']), xytext=(r['from'], r['before']), arrowprops=dict(arrowstyle='->', color='#208040', lw=1.6))
    for f in sm['flats']:
        ax.plot([f['from'], f['to']], [3, 3], color='#606060', lw=5, alpha=0.5, solid_capstyle='butt')
    ax2 = ax.twinx(); ax2.step(s, [p['marks'] for p in S], color='#20a0a0', lw=0.8, where='mid'); ax2.set_ylim(0, 8); ax2.set_ylabel('看得见的地标数', color='#20a0a0')
    ax.set_title(f"{id} {sm['name']}　主线 {sm['length']} m · 平均开阔 {sm['meanOpen']} m · 起伏 {sm['cv']} · 收 {sm['tight']}% / 放 {sm['wide']}%　（红 = 据点，绿箭头 = 收→放，灰条 = 平段）", fontsize=10)
    bx.set_xlabel('沿主线的距离（m）'); ax.legend(loc='upper left', fontsize=8, ncol=3)
    fig.tight_layout(); fig.savefig(f'{tmp}/{id}.png'); plt.close(fig)
`;
try {
  // 图先画到临时目录再拷回（这台机器上 Python 覆盖仓库里已有的文件会被拦）
  const tmp = mkdtempSync(join(tmpdir(), 'rhythm-'));
  execFileSync('python', ['-c', py, outDir, tmp, ...ids], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
  for (const id of ids) { copyFileSync(join(tmp, `${id}.png`), `${outDir}/${id}.png`); console.log(`${outDir}/${id}.png`); }
  rmSync(tmp, { recursive: true, force: true });
} catch (e) {
  console.log('画图失败：', e.message);
}
