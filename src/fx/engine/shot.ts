/**
 * 开枪时的特效请求（Unity WeaponController.Feedback 调 Fx.MuzzleFlash、MuzzleFlashes.OnWeaponFired 补弩的气浪、ShellCasings.OnFired 抛壳）：
 * 纯函数，不碰场景（测试直接载入）；适配层（src/fx/Fx.ts）在 weapon:fired 事件里调用，再交给内核的 MuzzleFlashes / ShellCasings。
 */
import { type Element, type FxRgba, type MuzzleStyle, type MuzzleWeapon, type ShellKind, elementColor, muzzleStyleOf, shellOf } from './presets';

/** 武器表里和开枪特效有关的几列（网页 WeaponDef 同名） */
export interface ShotWeapon extends MuzzleWeapon {
  /** 枪口火焰大小（武器表 flash；0 = 不出火焰，弩另由开火事件补气浪） */
  flash: number;
}

export interface ShotFxRequest {
  style: MuzzleStyle;
  /** 显式颜色；null = 无元素，按枪口火焰的橙色默认色画（MuzzleFlashes.WeaponColor） */
  color: FxRgba | null;
  /** 武器表 flash / 0.12 × (0.5 + 0.5 × 蓄力)，1 ≈ 冲锋枪一发 */
  strength: number;
  /** 打不打闪光灯（弩不打） */
  light: boolean;
}

/** 弩弦响的气浪色（MuzzleFlashes.BowTint） */
export const BOW_TINT: Readonly<FxRgba> = Object.freeze({ r: 0.86, g: 0.92, b: 1, a: 1 });
/** 1 ≈ 冲锋枪一发的武器表 flash 值（WeaponController.Feedback：def.flash / 0.12f） */
export const FLASH_UNIT = 0.12;

/**
 * 开一枪的枪口火焰请求；不出火焰时 null。charge = 蓄力强度（非蓄力武器 1；WeaponController.Feedback 的 strength，0.5 + 0.5 × 强度减弱）。
 * 弩（flash = 0）：开火事件里补一圈弦响的气浪（BowTint、强度 1、不打灯，MuzzleFlashes.OnWeaponFired）
 */
export function muzzleRequestFor(def: ShotWeapon | null | undefined, element: Element, charge = 1): ShotFxRequest | null {
  if (!def) return null;
  const style = muzzleStyleOf(def);
  if (style === 'None') return null;
  if (style === 'Crossbow') return { style, color: { ...BOW_TINT }, strength: 1, light: false };
  if (!(def.flash > 0)) return null;
  const k = Math.min(1, Math.max(0, Number.isFinite(charge) ? charge : 1));
  // 无元素的武器传 Fx.ElementColor(None)（近白），MuzzleFlashes.Request 认出来按暖黄 / 橙画
  return { style, color: element !== 'None' ? elementColor(element) : null, strength: (def.flash / FLASH_UNIT) * (0.5 + 0.5 * k), light: true };
}

/** 开一枪抛的弹壳（ShellCasings.OnFired → Fx.ShellOf） */
export function shellFor(def: MuzzleWeapon | null | undefined): ShellKind {
  return shellOf(def);
}

/** 网页的元素名（core/types Element：none / fire / shock / corrode）→ Unity Element */
export function unityElement(e: string | null | undefined): Element {
  switch (e) {
    case 'fire': return 'Fire';
    case 'shock': return 'Shock';
    case 'corrode': return 'Corrode';
    default: return 'None';
  }
}
