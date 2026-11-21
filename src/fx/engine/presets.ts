/**
 * 特效预设注册表（Unity Registry<FxPreset>）与特效的纯数据规则：FxScale 求值、颜色取法、章节环境色（FxTone）、
 * 元素爆炸主题（Fx.BlastThemeOf / ExplosionId）、弹着点材质（Surfaces / Fx.ImpactId）、枪口样式 / 抛壳（Fx.MuzzleStyleOf / ShellOf）。
 * 不依赖 three（测试直接载入）。颜色一律按 Unity 的写法在 sRGB 数值上算，发给 GPU 前才换成线性（runtime.ts）。
 */
import { FX_PRESET_DATA } from './presetData';
import type {
  FxColorMode, FxDecalSpecData, FxFlipbookData, FxLayerData, FxLightSpecData, FxNum, FxParticleData, FxPresetEntry, FxRingSpecData, FxScaleData,
  FxShakeSpecData, FxTrailSpecData, Rgba,
} from './types';

// ───────────────────────────── FxScale ─────────────────────────────

const num = (v: FxNum): number => (v === 'Infinity' ? Infinity : v === '-Infinity' ? -Infinity : v);

/** 随规模变化的系数：value(s) = clamp(c + k · s^p, min, max)；没写（null）按常数 1 */
export class FxScale {
  constructor(readonly c: number, readonly k: number, readonly p = 1, readonly min = -Infinity, readonly max = Infinity, readonly set = true) {}

  static readonly UNSET = new FxScale(0, 0, 1, -Infinity, Infinity, false);

  static of(d: FxScaleData): FxScale {
    return d ? new FxScale(d[0], d[1], d[2], num(d[3]), num(d[4])) : FxScale.UNSET;
  }

  eval(s: number): number {
    if (!this.set) return 1;
    const v = this.c + (this.k === 0 ? 0 : this.k * (this.p === 1 ? s : Math.pow(Math.max(0, s), this.p)));
    return Math.min(this.max, Math.max(this.min, v));
  }
}

// ───────────────────────────── 颜色 ─────────────────────────────

/** sRGB 颜色（与 Unity Color 的数值相同；a 是透明度） */
export interface FxRgba { r: number; g: number; b: number; a: number }

export const rgba = (r: number, g: number, b: number, a = 1): FxRgba => ({ r, g, b, a });
export const fromArr = (c: Rgba): FxRgba => ({ r: c[0], g: c[1], b: c[2], a: c[3] });
/** 0xRRGGBB → sRGB（Unity Hex.Rgb） */
export const fromHex = (hex: number, a = 1): FxRgba => ({ r: ((hex >> 16) & 255) / 255, g: ((hex >> 8) & 255) / 255, b: (hex & 255) / 255, a });
export const toHex = (c: FxRgba): number =>
  (Math.round(Math.min(1, Math.max(0, c.r)) * 255) << 16) | (Math.round(Math.min(1, Math.max(0, c.g)) * 255) << 8) | Math.round(Math.min(1, Math.max(0, c.b)) * 255);
export const WHITE: Readonly<FxRgba> = Object.freeze(rgba(1, 1, 1, 1));

/** Color.Lerp（t 钳到 0..1，四个通道都插） */
export function lerpRgba(a: FxRgba, b: FxRgba, t: number, out: FxRgba = rgba(0, 0, 0, 0)): FxRgba {
  t = Math.min(1, Math.max(0, t));
  out.r = a.r + (b.r - a.r) * t;
  out.g = a.g + (b.g - a.g) * t;
  out.b = a.b + (b.b - a.b) * t;
  out.a = a.a + (b.a - a.a) * t;
  return out;
}

/** Unity 导出的颜色常量（Fx.ImpactColor、FrostPalette.Ice、BlastPalette.Core(Shock)…） */
export function unityColor(name: string): FxRgba {
  const c = FX_PRESET_DATA.colors[name];
  if (!c || Array.isArray(c[0])) throw new Error(`[Fx] 没有颜色常量 ${name}`);
  return fromArr(c as Rgba);
}

export function unityColors(name: string): FxRgba[] {
  const c = FX_PRESET_DATA.colors[name];
  if (!c || !Array.isArray(c[0])) throw new Error(`[Fx] 没有颜色表 ${name}`);
  return (c as Rgba[]).map(fromArr);
}

export type Element = 'None' | 'Fire' | 'Shock' | 'Corrode';
export type DamageLayer = 'Shield' | 'Armor' | 'Health';

/** Fx.ElementColor */
export const elementColor = (e: Element): FxRgba => unityColor(`Fx.ElementColor(${e})`);
/** Fx.ShotColor：无元素是暖白的枪火色 */
export const shotColor = (e: Element): FxRgba => unityColor(`Fx.ShotColor(${e})`);
/** Fx.LayerColor */
export const layerColor = (l: DamageLayer): FxRgba => unityColor(`Fx.LayerColor(${l})`);

/** 网页元素下标（combat：0 无 / 1 火 / 2 雷 / 3 蚀）→ Unity Element */
export const ELEMENT_BY_INDEX: readonly Element[] = ['None', 'Fire', 'Shock', 'Corrode'];

// ───────────────────────────── 章节环境色（FxTone） ─────────────────────────────

const FROST_DARK = rgba(0.27, 0.33, 0.43), FROST_LIGHT = rgba(0.84, 0.9, 0.96);
const INFERNO_DARK = rgba(0.14, 0.09, 0.12), INFERNO_LIGHT = rgba(0.5, 0.38, 0.44);
const PLATEAU_DARK = rgba(0.25, 0.23, 0.21), PLATEAU_LIGHT = rgba(0.6, 0.54, 0.42);

/**
 * FxTone.Ground：定义里写沙寺（第一章）的烟尘色，按章节换成同明暗的霜山冷灰 / 熔火紫褐 / 雪域灰褐。chapter 1 起算（第一章 = 1）。
 */
export function toneGround(sand: FxRgba, chapter: number, out: FxRgba = rgba(0, 0, 0, 1)): FxRgba {
  if (chapter !== 2 && chapter !== 3 && chapter !== 4) {
    out.r = sand.r; out.g = sand.g; out.b = sand.b; out.a = sand.a;
    return out;
  }
  const lum = sand.r * 0.3 + sand.g * 0.59 + sand.b * 0.11;
  const t = Math.min(1, Math.max(0, (lum - 0.08) / 0.7));
  if (chapter === 2) lerpRgba(FROST_DARK, FROST_LIGHT, t, out);
  else if (chapter === 4) lerpRgba(PLATEAU_DARK, PLATEAU_LIGHT, t, out);
  else lerpRgba(INFERNO_DARK, INFERNO_LIGHT, t, out);
  out.a = sand.a;
  return out;
}

// ───────────────────────────── 预设对象 ─────────────────────────────

export interface FxParticleDef extends Omit<FxParticleData, 'flipbook'> {
  flipbook: FxFlipbookData | null;
}

export interface FxLayer extends Omit<FxLayerData, 'count' | 'speedScale' | 'sizeScale' | 'spread' | 'fixedColor'> {
  count: FxScale;
  speedScale: FxScale;
  sizeScale: FxScale;
  spread: FxScale;
  fixedColor: FxRgba;
}

export interface FxLightSpec extends Omit<FxLightSpecData, 'intensity' | 'range' | 'fixedColor'> {
  intensity: FxScale;
  range: FxScale;
  fixedColor: FxRgba;
}

export interface FxRingSpec extends Omit<FxRingSpecData, 'radius'> { radius: FxScale }
export interface FxShakeSpec extends Omit<FxShakeSpecData, 'strength' | 'range' | 'duration'> { strength: FxScale; range: FxScale; duration: FxScale }
export interface FxDecalSpec extends Omit<FxDecalSpecData, 'size'> { size: FxScale }

export interface FxPreset {
  readonly id: string;
  /** 本预设自己的粒子风格；null = 只组合别的风格 */
  readonly particle: FxParticleDef | null;
  readonly layers: readonly FxLayer[];
  readonly includes: readonly string[] | null;
  readonly light: FxLightSpec | null;
  readonly ring: FxRingSpec | null;
  readonly shake: FxShakeSpec | null;
  readonly decal: FxDecalSpec | null;
  readonly trail: FxTrailSpecData | null;
  readonly defaultColor: FxRgba;
  readonly scaleMin: number;
  readonly scaleMax: number;
  /** 网页自己加的风格（不在 Unity 预设里：特效分层的火舌 / 光屑 / 符点…，见 webStyles.ts） */
  readonly web?: boolean;
}

function makeLayer(d: Partial<FxLayerData>): FxLayer {
  const base = FX_PRESET_DATA.defaults.layer;
  const m = { ...base, ...d };
  return {
    ...m,
    count: FxScale.of(m.count), speedScale: FxScale.of(m.speedScale), sizeScale: FxScale.of(m.sizeScale), spread: FxScale.of(m.spread),
    fixedColor: fromArr(m.fixedColor),
  };
}

function makePreset(e: FxPresetEntry): FxPreset {
  const particle = e.particle ? ({ ...FX_PRESET_DATA.defaults.particle, ...e.particle } as FxParticleDef) : null;
  return {
    id: e.id,
    particle,
    layers: (e.layers ?? []).map(makeLayer),
    includes: e.includes ?? null,
    light: e.light ? { ...e.light, intensity: FxScale.of(e.light.intensity), range: FxScale.of(e.light.range), fixedColor: fromArr(e.light.fixedColor) } : null,
    ring: e.ring ? { ...e.ring, radius: FxScale.of(e.ring.radius) } : null,
    shake: e.shake ? { ...e.shake, strength: FxScale.of(e.shake.strength), range: FxScale.of(e.shake.range), duration: FxScale.of(e.shake.duration) } : null,
    decal: e.decal ? { ...e.decal, size: FxScale.of(e.decal.size) } : null,
    trail: e.trail ?? null,
    defaultColor: fromArr(e.defaultColor),
    scaleMin: e.scaleMin,
    scaleMax: e.scaleMax,
  };
}

let list: FxPreset[] | null = null;
let byId: Map<string, FxPreset> | null = null;

function ensure(): void {
  if (list) return;
  list = FX_PRESET_DATA.presets.map(makePreset);
  byId = new Map(list.map(p => [p.id, p]));
}

/** 全部预设（Unity 预设在前，同 Registry 顺序；网页风格在后） */
export function allPresets(): readonly FxPreset[] {
  ensure();
  return list!;
}

export function getPreset(id: string | null | undefined): FxPreset | null {
  if (!id) return null;
  ensure();
  return byId!.get(id) ?? null;
}

/** 网页自己的粒子风格（webStyles.ts 在载入时登记；id 不能和 Unity 的重复） */
export function registerWebPreset(p: Omit<FxPreset, 'layers' | 'includes' | 'light' | 'ring' | 'shake' | 'decal' | 'trail'> & Partial<FxPreset>): FxPreset {
  ensure();
  if (byId!.has(p.id)) return byId!.get(p.id)!;
  const full: FxPreset = {
    layers: [], includes: null, light: null, ring: null, shake: null, decal: null, trail: null, ...p, web: true,
  };
  list!.push(full);
  byId!.set(full.id, full);
  return full;
}

/** 预设层用的默认值（补齐网页风格的一层） */
export function layer(d: Partial<Omit<FxLayerData, 'fixedColor'>> & { fixedColor?: Rgba }): FxLayer {
  return makeLayer(d as Partial<FxLayerData>);
}

/** FxRuntime.ColorOf：灯 / 层的取色（Alternate 在逐颗发射时另算） */
export function colorOf(mode: FxColorMode, tint: FxRgba, fixed: FxRgba, mix: number, chapter: number, out: FxRgba = rgba(0, 0, 0, 1)): FxRgba {
  switch (mode) {
    case 'Hot': return lerpRgba(tint, WHITE, mix, out);
    case 'White': out.r = out.g = out.b = out.a = 1; return out;
    case 'Fixed': return lerpRgba(fixed, tint, mix, out);
    case 'RandomMix': return lerpRgba(fixed, tint, Math.random(), out);
    case 'Ground': return lerpRgba(toneGround(fixed, chapter, out), tint, mix, out);
    default: out.r = tint.r; out.g = tint.g; out.b = tint.b; out.a = tint.a; return out;
  }
}

// ───────────────────────────── 爆炸主题（Fx.Blast） ─────────────────────────────

export type BlastTheme = 'Fire' | 'Shock' | 'Corrode' | 'Gold' | 'Spirit' | 'Ice';
export const EXPLOSION_SMALL_BELOW = 1.6, EXPLOSION_LARGE_FROM = 4;

export function explosionId(radius: number, theme: BlastTheme = 'Fire'): string {
  const base = !(radius >= EXPLOSION_SMALL_BELOW) ? 'ExplosionSmall' : radius >= EXPLOSION_LARGE_FROM ? 'ExplosionLarge' : 'Explosion';
  return theme === 'Fire' || theme === 'Ice' ? base : `${base}.${theme}`;
}

const near = (a: FxRgba, b: FxRgba): boolean => Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b) < 0.02;

/** Color.RGBToHSV（h 0..1） */
function hsv(c: FxRgba): { h: number; s: number; v: number } {
  const max = Math.max(c.r, c.g, c.b), min = Math.min(c.r, c.g, c.b), d = max - min;
  let h = 0;
  if (d > 0) {
    if (max === c.r) h = ((c.g - c.b) / d + 6) % 6;
    else if (max === c.g) h = (c.b - c.r) / d + 2;
    else h = (c.r - c.g) / d + 4;
    h /= 6;
  }
  return { h, s: max > 0 ? d / max : 0, v: max };
}

/** Fx.BlastThemeOf：按调用方的颜色认元素（先认登记过的颜色，再按色相） */
export function blastThemeOf(c: FxRgba): BlastTheme {
  const C = (n: string) => unityColor(n);
  if (near(c, elementColor('Shock')) || near(c, C('Fx.LightningColor')) || near(c, C('Fx.BeamColor')) || near(c, C('Fx.ShieldColor'))) return 'Shock';
  if (near(c, elementColor('Corrode'))) return 'Corrode';
  if (near(c, elementColor('Fire')) || near(c, C('Fx.ExplosionColor')) || near(c, C('Fx.NoneColor'))) return 'Fire';
  for (const n of ['Ice', 'IceDeep', 'IceHot', 'Snow', 'Mist', 'Frost', 'Shard']) if (near(c, C(`FrostPalette.${n}`))) return 'Ice';
  if (near(c, unityColors('CombatTuning.ReactionColors')[0])) return 'Gold';
  if (near(c, C('Fx.AbyssColor'))) return 'Spirit';
  const { h, s, v } = hsv(c);
  const deg = h * 360;
  if (s < 0.12 || v < 0.08) return 'Fire';
  if (deg >= 60 && deg < 165) return 'Corrode';
  if (deg >= 165 && deg < 248) return s < 0.45 ? 'Ice' : 'Shock';
  if (deg >= 248 && deg < 330) return 'Spirit';
  if (deg >= 40 && deg < 60 && s >= 0.45) return 'Gold';
  return 'Fire';
}

// ───────────────────────────── 弹着点材质（Surfaces） ─────────────────────────────

export type SurfaceKind = 'Stone' | 'Sand' | 'Ice' | 'Metal';
const METAL_WORDS = ['metal', 'bronze', 'iron', 'steel', 'copper', 'brass', 'anvil', 'cauldron', 'gong', 'chain', 'gear', 'cannon', 'slagcart', 'hoist', 'furnace', 'crucible'];
const ICE_WORDS = ['ice', 'frost', 'snow', 'glacier', 'frozen', 'icicle', 'crystal'];
const STONE_WORDS = ['stone', 'rock', 'brick', 'cliff', 'wall', 'basalt', 'gravel'];
const SAND_WORDS = ['sand', 'dune', 'ash', 'soil', 'packed', 'dirt', 'mud'];
const has = (s: string, words: readonly string[]) => words.some(w => s.includes(w));

/** Surfaces.FromWords：物体 / 材质名里的词 → 材质；认不出 null */
export function surfaceFromWords(name: string | null | undefined): SurfaceKind | null {
  if (!name) return null;
  const s = name.toLowerCase();
  if (has(s, METAL_WORDS)) return 'Metal';
  if (has(s, ICE_WORDS)) return 'Ice';
  if (has(s, STONE_WORDS)) return 'Stone';
  if (has(s, SAND_WORDS)) return 'Sand';
  return null;
}

/** Surfaces.LayerKind：地形层名（主题 + 材质）→ 材质，先去掉章节主题词（冻土是土不是冰） */
export function surfaceOfLayer(layerName: string | null | undefined): SurfaceKind {
  const s = (layerName ?? '').toLowerCase().replaceAll('desert', '').replaceAll('frost', '').replaceAll('inferno', '');
  if (has(s, ICE_WORDS)) return 'Ice';
  if (has(s, STONE_WORDS)) return 'Stone';
  if (has(s, SAND_WORDS)) return 'Sand';
  if (has(s, METAL_WORDS)) return 'Metal';
  return 'Stone';
}

/** Fx.ImpactId */
export const impactId = (s: SurfaceKind): string => (s === 'Sand' ? 'ImpactSand' : s === 'Ice' ? 'ImpactIce' : s === 'Metal' ? 'ImpactMetal' : 'Impact');

// ───────────────────────────── 枪口 / 抛壳（Fx.Shot） ─────────────────────────────

export type MuzzleStyle = 'None' | 'Smg' | 'Rifle' | 'Minigun' | 'Shotgun' | 'Sniper' | 'Railgun' | 'Revolver' | 'Energy' | 'Flamer' | 'Launcher' | 'Rocket' | 'Crossbow';
export type ShellKind = 'None' | 'Pistol' | 'Rifle' | 'Sniper' | 'Hull';
/** Unity WeaponKind 名（网页武器表的 kind 用同一套小写名：pistol / smg / …） */
export interface MuzzleWeapon { id: string; kind?: string | null }

/** Fx.MuzzleStyleOf：先按武器 id，再按武器大类 */
export function muzzleStyleOf(def: MuzzleWeapon | null | undefined): MuzzleStyle {
  if (!def) return 'Rifle';
  switch (def.id) {
    case 'smg': return 'Smg';
    case 'rifle': case 'burst': return 'Rifle';
    case 'minigun': return 'Minigun';
    case 'shotgun': case 'magmashot': return 'Shotgun';
    case 'sniper': return 'Sniper';
    case 'railgun': return 'Railgun';
    case 'revolver': case 'trinity': return 'Revolver';
    case 'beam': case 'stormpod': case 'lantern': return 'Energy';
    case 'flamer': return 'Flamer';
    case 'launcher': return 'Launcher';
    case 'swarm': return 'Rocket';
    case 'crossbow': return 'Crossbow';
  }
  switch ((def.kind ?? '').toLowerCase()) {
    case 'pistol': return 'Revolver';
    case 'smg': return 'Smg';
    case 'shotgun': return 'Shotgun';
    case 'sniper': return 'Sniper';
    case 'launcher': return 'Launcher';
    case 'beam': return 'Energy';
    case 'crossbow': return 'Crossbow';
    case 'blade': return 'None';
    default: return 'Rifle';
  }
}

/** Fx.ShellOf：只有用弹壳的枪抛壳 */
export function shellOf(def: MuzzleWeapon | null | undefined): ShellKind {
  if (!def) return 'None';
  switch (def.id) {
    case 'smg': return 'Pistol';
    case 'rifle': case 'burst': case 'minigun': return 'Rifle';
    case 'sniper': return 'Sniper';
    case 'shotgun': return 'Hull';
    default: return 'None';
  }
}

/** 枪模相机的视场（度）：Fx.ViewmodelFov */
export const VIEWMODEL_FOV = 60;

/**
 * Fx.ViewmodelToMain：枪模相机（同位置、60°）里的一点 → 主相机里屏幕位置不变、深度为 depth 的世界点。
 * local = 该点在主相机局部坐标（x 右、y 上、z 前，米）；返回同样的局部坐标（调用方再变回世界）。
 */
export function viewmodelToMainLocal(local: { x: number; y: number; z: number }, mainFovDeg: number, depth = 0): { x: number; y: number; z: number } {
  const z = Math.max(0.05, local.z);
  const d = depth > 0 ? depth : z;
  const tanV = Math.tan((VIEWMODEL_FOV * 0.5 * Math.PI) / 180);
  const tanM = Math.tan((Math.min(170, Math.max(10, mainFovDeg)) * 0.5 * Math.PI) / 180);
  const k = (d / z) * (tanM / tanV);
  return { x: local.x * k, y: local.y * k, z: d };
}

// ───────────────────────────── 杂项 ─────────────────────────────

/** Fx.IsDustColor：不太亮、低彩度、偏暖（沙、土、灰烟） */
export function isDustColor(c: FxRgba): boolean {
  const max = Math.max(c.r, c.g, c.b), min = Math.min(c.r, c.g, c.b);
  return max < 0.9 && max - min < 0.4 && c.r >= c.b - 0.02;
}

/** 冲击环带竖直光墙的半径区间（Fx.BandMinRadius / BandMaxRadius） */
export const BAND_MIN_RADIUS = 2, BAND_MAX_RADIUS = 8;

export type { FxDecalKind, FxTextureName } from './types';
