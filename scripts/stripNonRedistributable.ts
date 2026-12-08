/**
 * 生产构建去掉不可再分发的资产（2026-12-09，用户：「需要达到能够上线发布的标准」）。
 *
 * 枪火重生提取的原作武器（冲锋枪 / 左轮的枪模、第一人称双手和开火 / 换弹动画）许可是
 * 「installed-game asset; local prototype use only, no redistribution rights implied」。2026-11-25 用户定的是原型期本机「暂时保留」、
 * 「对外发布前必须换掉」（tests/asset-licenses.test.mjs）。`vite build` 会把 public/ 原样拷进 dist，不剔就随包发出去了。
 *
 * 开发服务器不动（apply: 'build'）；构建完在 dist 里：
 *   - 删 assets/gunfire-original/（OriginalWeaponLibrary 读的那份，没进主清单）；
 *   - 主清单 assets/manifest.json 里许可是 installed-game asset 的条目连同文件（url / hiUrl）一起删。
 * 游戏读不到就退回程序化枪模和程序化双手（OriginalWeaponLibrary 清单 404 → 空表，AssetLibrary 清单里没有 → 程序化）。
 */
import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

/** 许可文本里带这个的就是不可再分发（同 tests/asset-licenses.test.mjs 的 third-party-game 一类） */
export const NOT_REDISTRIBUTABLE = /installed-game asset/;

export interface StripReport {
  /** 删掉的清单条目 */
  entries: string[];
  /** 删掉的文件 / 目录（相对 dist） */
  files: string[];
}

export function stripDist(dist: string): StripReport {
  const report: StripReport = { entries: [], files: [] };
  const original = path.join(dist, 'assets', 'gunfire-original');
  if (fs.existsSync(original)) {
    fs.rmSync(original, { recursive: true, force: true });
    report.files.push('assets/gunfire-original/');
  }
  const manifestPath = path.join(dist, 'assets', 'manifest.json');
  if (fs.existsSync(manifestPath)) {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as { assets: Record<string, { license?: string; url?: string; hiUrl?: string }> };
    for (const [id, entry] of Object.entries(manifest.assets ?? {})) {
      if (!NOT_REDISTRIBUTABLE.test(entry.license ?? '')) continue;
      for (const url of [entry.url, entry.hiUrl]) {
        if (!url) continue;
        const file = path.join(dist, url);
        if (fs.existsSync(file)) {
          fs.rmSync(file, { force: true });
          report.files.push(url);
        }
      }
      delete manifest.assets[id];
      report.entries.push(id);
    }
    fs.writeFileSync(manifestPath, JSON.stringify(manifest));
  }
  return report;
}

export function stripNonRedistributable(): Plugin {
  let outDir = 'dist';
  return {
    name: 'strip-non-redistributable',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const report = stripDist(outDir);
      if (report.entries.length || report.files.length) {
        console.log(`[strip-non-redistributable] 去掉 ${report.entries.length} 条清单、${report.files.length} 个文件 / 目录：${report.files.join('、')}`);
      }
    },
  };
}
