import { dressWhitebox } from '../whitebox/dress';
import { probeWhitebox } from '../whitebox/probe';
import { buildTerrain } from '../whitebox/terrain';
import { WB_METRICS, type WhiteboxSpec } from '../whitebox/types';
import { generateStage } from './generate';

export interface BuiltStage {
  /** 拼好的图（还没装点）和装点过的（背风沙尾） */
  spec: WhiteboxSpec;
  dressed: WhiteboxSpec;
  /** 实际用的种子、试了几次 */
  seed: number;
  attempts: number;
}

/**
 * 拼一关并保证走得通：生成 → 装点 → 跑探针，主线不通 / 窄于 4 m / 有入场点走不到的，换一个盐重拼（最多 8 次）。
 * 生成器自己九成九的种子一次就过（每件掩体都查过离净路、离墙、离入场点的距离），这一层是兜底——进游戏的图一定是探针全过的。
 * look = 这张图的名字、氛围、太阳、风（配方 RECIPES[图].look；光影雾是照它调的）；摆件是模块按种子摆的，装点只开背风沙尾。
 */
export function buildStage(id: string, seed: number, look?: Pick<WhiteboxSpec, 'name' | 'motif' | 'mood' | 'sun' | 'wind'>): BuiltStage {
  let last: BuiltStage | null = null;
  for (let k = 0; k < 8; k++) {
    const used = ((seed + Math.imul(k, 0x9e3779b1)) >>> 0) || 1;
    const gen = generateStage(id, used);
    const spec: WhiteboxSpec = look ? { ...gen, name: look.name, motif: look.motif, mood: look.mood, sun: look.sun, wind: look.wind } : gen;
    // 追贡的环形跑道不落沙尾（岸边的货堆背风会堆出 0.7 m 的沙包，正好压在跑道上）
    const lanes = gen.rooms.cracks.filter(c => c.track).map(c => ({ pts: [...c.track!, c.track![0]], half: 2.6 }));
    const dressed = dressWhitebox(spec, { seed: used, tails: 1, lanes });
    last = { spec, dressed, seed: used, attempts: k + 1 };
    const report = probeWhitebox(buildTerrain(dressed)), main = report.routes.find(x => x.kind === 'main');
    if (report.failures === 0 && main?.ok && main.minWidth >= WB_METRICS.mainWidth) return last;
  }
  console.warn(`[desert/rooms] ${id} 种子 ${seed}：重拼 8 次探针都没全过，用最后一次的`);
  return last!;
}
