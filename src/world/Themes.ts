/**
 * 三章主题：契约里的 ThemeDef（名字、雾、天空、主色）。
 * 所有颜色均为 sRGB 十六进制。
 */
import type { ThemeDef, ThemeId } from '../core/types';

export const THEMES: Record<ThemeId, ThemeDef> = {
  desert: {
    id: 'desert',
    name: '荒漠遗迹',
    fogColor: 0xcbb096,
    skyTop: 0x8c9393,
    skyBottom: 0xe4be88,
    ambient: 0xe2d7c9,
    sun: 0xffd8a0,
    floor: 0xe0b786,
    wall: 0xc69b6b,
    accent: 0xa6382c,
  },
  frost: {
    id: 'frost',
    name: '霜雪古寺',
    fogColor: 0x6688ad,
    skyTop: 0x15345e,
    skyBottom: 0x709cbe,
    ambient: 0xc7dcef,
    sun: 0xc5dcff,
    floor: 0xd7e8f2,
    wall: 0x7f99b1,
    accent: 0xb3202e,
  },
  inferno: {
    id: 'inferno',
    name: '熔火深渊',
    fogColor: 0x505770,
    skyTop: 0x171c36,
    skyBottom: 0x5c5c7c,
    ambient: 0xb4c2e0,
    sun: 0xe8c0a3,
    floor: 0x55576b,
    wall: 0x657087,
    accent: 0xf7782b,
  },
};

export function themeDef(id: ThemeId): ThemeDef {
  return THEMES[id] ?? THEMES.desert;
}
