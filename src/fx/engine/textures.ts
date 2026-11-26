/**
 * 特效贴图（Unity FxTextures / FxToon 的图集、FxShotAssets 的手绘弹孔 / 枪口形状集；2026-11 原样拷进 public/assets/fx/ 入库，网页只读这里）。
 * 全部按线性读（RGB 存亮度 / 数据，A 存形状；Unity 导入时也关了 sRGB），带 mip。
 */
import * as THREE from 'three';

/** 粒子贴图集 T_FxAtlas：4 × 8 格，格序见 types.ts FX_TEXTURE_CELL */
export const ATLAS_COLUMNS = 4, ATLAS_ROWS = 8;
/** 贴花图集 T_Fx_DecalAtlas：4 × 2 格（R 压暗、G 余热、B 提亮） */
export const DECAL_COLUMNS = 4, DECAL_ROWS = 2;
/** 卡通序列帧 T_Fx_Blast：8 × 8 */
export const BLAST_COLUMNS = 8, BLAST_ROWS = 8;
/** FxToon 的帧号 */
export const TOON_FRAMES = { FireFirst: 0, SmokeFirst: 16, FlameFirst: 48, SeqFrames: 16, RingFrame: 32, BurstFrame: 33, DustRingFrame: 34, SealFrame: 35, CracksFrame: 36, CrownFrame: 37 } as const;

export type FxTextureFile = 'T_FxAtlas' | 'T_Fx_DecalAtlas' | 'T_Fx_Blast' | 'T_Fx_Glow' | 'T_Fx_Line' | 'T_Fx_Band' | 'T_Fx_BeamFade' | 'T_Fx_Muzzle'
  /** FxShotAssets（Resources/Fx/Shot）：手绘弹孔 / 焦痕 8 × 4 图集（R 压暗 / G 余热 / B 提亮 / A 高度）、它的切线空间法线、枪口火焰形状集 4 × 4 */
  | 'T_Fx_Holes' | 'T_Fx_Holes_N' | 'T_Fx_MuzzleSet';

const cache = new Map<FxTextureFile, THREE.Texture>();

function baseUrl(): string {
  const env = (import.meta as unknown as { env?: { BASE_URL?: string } }).env;
  return `${env?.BASE_URL ?? '/'}assets/fx/`;
}

/** 取（第一次时开始加载）一张特效贴图；加载完之前是 1×1 透明，粒子照常模拟只是看不见 */
export function fxTexture(name: FxTextureFile, wrap: THREE.Wrapping = THREE.ClampToEdgeWrapping): THREE.Texture {
  let t = cache.get(name);
  if (t) return t;
  if (typeof document === 'undefined') {
    t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1);
    t.needsUpdate = true;
  } else {
    t = new THREE.TextureLoader().load(`${baseUrl()}${name}.png`);
    t.colorSpace = THREE.NoColorSpace;
    t.anisotropy = 4;
  }
  t.wrapS = t.wrapT = wrap;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.name = name;
  cache.set(name, t);
  return t;
}
