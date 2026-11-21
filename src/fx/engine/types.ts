/**
 * 特效预设的数据形状（Unity Fx/FxPreset.cs 的 FxParticle / FxLayer / FxLightSpec / FxRingSpec / FxShakeSpec / FxDecalSpec）。
 * 数据由 scripts/web/export-fx-presets.mjs 从 Unity 源码编译运行后导出到 presetData.ts；运行时在 presets.ts 里补默认值、换成可求值的对象。
 */

/** 粒子混合方式：加法（发光类）/ 普通透明（烟、尘、碎屑） */
export type FxBlend = 'Additive' | 'Alpha';

/** T_FxAtlas 的格子（4 × 8，第 0 格在左上角）；名字同 Unity FxTexture */
export type FxTextureName =
  | 'Glow' | 'Spark' | 'Streak' | 'Smoke' | 'Ring' | 'Chunk' | 'Flare' | 'Dust'
  | 'Shard' | 'Hex' | 'Star' | 'Drop' | 'Flame' | 'Crackle' | 'Plate' | 'Glyph'
  | 'IceStar' | 'Snowflake' | 'Crystal' | 'Paper' | 'Cinder' | 'Link' | 'Blob';

/** 格号（同 Unity 枚举值） */
export const FX_TEXTURE_CELL: Readonly<Record<FxTextureName, number>> = {
  Glow: 0, Spark: 1, Streak: 2, Smoke: 3, Ring: 4, Chunk: 5, Flare: 6, Dust: 7,
  Shard: 8, Hex: 9, Star: 10, Drop: 11, Flame: 12, Crackle: 13, Plate: 14, Glyph: 15,
  IceStar: 16, Snowflake: 17, Crystal: 18, Paper: 19, Cinder: 20, Link: 21, Blob: 22,
};

export type FxRender = 'Billboard' | 'Stretched' | 'Horizontal';
export type FxFade = 'Linear' | 'Quadratic' | 'Smoke' | 'Hold' | 'Flicker' | 'Streak' | 'Linger';
export type FxShape = 'Sphere' | 'UpperSphere' | 'MostlyUp' | 'Hemisphere' | 'Cone' | 'Disc' | 'Point';
export type FxColorMode = 'Tint' | 'Hot' | 'Alternate' | 'White' | 'Fixed' | 'RandomMix' | 'Ground';
export type FxDecalKind = 'HoleStone' | 'HoleSand' | 'HoleIce' | 'HoleMetal' | 'Scorch' | 'Splat' | 'Crack' | 'Frost';

/** 贴花图集的格号（同 Unity FxDecalKind 枚举值，4 × 2） */
export const FX_DECAL_CELL: Readonly<Record<FxDecalKind, number>> = {
  HoleStone: 0, HoleSand: 1, HoleIce: 2, HoleMetal: 3, Scorch: 4, Splat: 5, Crack: 6, Frost: 7,
};

/** 数字或导出器写的 ±Infinity 字符串 */
export type FxNum = number | 'Infinity' | '-Infinity';
/** FxScale：[c, k, p, min, max]，value(s) = clamp(c + k·s^p, min, max)；null = 定义里没写，按常数 1 */
export type FxScaleData = [number, number, number, FxNum, FxNum] | null;
/** sRGB 颜色 [r, g, b, a]（0..1，与 Unity Color 的数值相同） */
export type Rgba = [number, number, number, number];

export interface FxFlipbookData {
  material: string;
  columns: number;
  rows: number;
  first: number;
  count: number;
  cycles: number;
}

export interface FxParticleData {
  blend: FxBlend;
  texture: FxTextureName;
  render: FxRender;
  gravity: number;
  drag: number;
  grow: number;
  fade: FxFade;
  alpha: number;
  bounce: boolean;
  stretchVelocity: number;
  stretchLength: number;
  spin: number;
  maxParticles: number;
  randomRotation: boolean;
  sortOrder: number;
  flipbook: FxFlipbookData | null;
}

export interface FxLayerData {
  style: string | null;
  count: FxScaleData;
  maxCount: number;
  density: boolean;
  shape: FxShape;
  coneAngle: number;
  normalBias: number;
  speed: [number, number];
  speedScale: FxScaleData;
  up: number;
  upJitter: number;
  size: [number, number];
  sizeScale: FxScaleData;
  life: [number, number];
  offset: number;
  spread: FxScaleData;
  spreadY: number;
  spreadMin: number;
  color: FxColorMode;
  fixedColor: Rgba;
  mix: number;
  every: number;
  shade: [number, number];
  alpha: number;
  delay: number;
}

export interface FxLightSpecData {
  intensity: FxScaleData;
  range: FxScaleData;
  life: number;
  color: FxColorMode;
  fixedColor: Rgba;
  mix: number;
  lift: number;
}

export interface FxRingSpecData {
  radius: FxScaleData;
  duration: number;
  heightFactor: number;
  band: boolean;
}

export interface FxShakeSpecData {
  strength: FxScaleData;
  range: FxScaleData;
  duration: FxScaleData;
  durationPerK: number;
}

export interface FxDecalSpecData {
  kind: FxDecalKind;
  size: FxScaleData;
  heightFactor: number;
  heat: number;
  life: number;
}

export interface FxTrailSpecData {
  life: number;
  headTime: number;
  maxSamples: number;
  fringe: number;
  bodyAlpha: number;
  hotMix: number;
  headHotMix: number;
  bodyIntensity: number;
  fringeIntensity: number;
  screenWiden: number;
  slowSpeed: number;
  fastSpeed: number;
  minBrightness: number;
}

export interface FxPresetEntry {
  id: string;
  particle?: Partial<FxParticleData>;
  layers?: Partial<FxLayerData>[];
  includes?: string[];
  light?: FxLightSpecData;
  ring?: FxRingSpecData;
  shake?: FxShakeSpecData;
  decal?: FxDecalSpecData;
  trail?: FxTrailSpecData;
  defaultColor: Rgba;
  scaleMin: number;
  scaleMax: number;
}

export interface FxPresetData {
  defaults: { layer: FxLayerData; particle: FxParticleData };
  /** Unity 的颜色常量（Fx.* / FrostPalette.* / InfernoPalette.* / ExplosionKit.* / BlastPalette.Core(…) …），sRGB */
  colors: Record<string, Rgba | Rgba[]>;
  presets: FxPresetEntry[];
}
