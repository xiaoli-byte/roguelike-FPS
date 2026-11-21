/**
 * 颜色换算：预设和调用方的颜色都是 sRGB 数值（同 Unity Color / 0xRRGGBB），发给 GPU 前换成线性
 * （Unity 线性色彩空间下粒子顶点色、灯光颜色都会做同样的换算）。
 */
import type { FxRgba } from './presets';

export type { FxRgba } from './presets';

/** sRGB 分量 → 线性 */
export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4);
}

/** sRGB 颜色写成线性到 out（只写 rgb） */
export function linear<T extends { r: number; g: number; b: number }>(c: FxRgba, out: T): T {
  out.r = srgbToLinear(Math.max(0, c.r));
  out.g = srgbToLinear(Math.max(0, c.g));
  out.b = srgbToLinear(Math.max(0, c.b));
  return out;
}
