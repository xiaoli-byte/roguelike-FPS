/**
 * 实机样片登记表（sample-lab.html?map=<图>）。设计见 docs/level-design/scenes-v4/，结果写在 feasibility.md「样片 N」。
 * 每张样片按需读（只读这一张的代码）。
 */
import type { SampleModule } from './types';

export const SAMPLES: Record<string, { name: string; load: () => Promise<SampleModule> }> = {
  '2-1': { name: '2-1 浪谷', load: () => import('../sea/waveTrough').then(m => m.WAVE_SAMPLE) },
  '4-A': { name: '4-A 虎座', load: () => import('../drum/tigerSample').then(m => m.TIGER_SAMPLE) },
};
