/**
 * 房间链的全图底图（M 键全图，ui/screens/MapScreen.ts）：手写大图的俯视图是旧版面，房间链每局重拼，底图也按这一局的布局现画——
 * 每间房的轮廓（战斗房、补给站、精英房、起点、出口各一种颜色）+ 房名、主线路线（虚线）、两条金色裂缝的位置。
 * 输出 SVG 的 data URL 和它盖住的世界范围（场景文档的 map 字段）。纯字符串，不碰 DOM，node 里测得了。
 *
 * 坐标照 ui/MapMarkers.ts 的 worldToMap：图的左边 = 世界 +X 最大处，上边 = 世界 +Z 最大处。
 */
import type { V2 } from '../whitebox/types';
import type { RoomsLayout } from './generate';
import type { RoomKind } from './types';

/** 每米多少像素（底图分辨率） */
const PX = 4;
/** 房间外再留多少米 */
const MARGIN = 18;

const FILL: Record<RoomKind, string> = {
  start: '#5d6b4a', combat: '#8a6a44', elite: '#9a4a36', supply: '#4f7a72', exit: '#7a6a9a', vault: '#8a7a3a',
};
const TAG: Partial<Record<RoomKind, string>> = { start: '起点', supply: '补给站', exit: '出口' };

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export interface RoomsMap {
  url: string;
  /** [minX, maxX, minZ, maxZ]（世界米） */
  area: [number, number, number, number];
  /** SVG 原文（测试 / 调试用） */
  svg: string;
}

export function roomsMapImage(layout: RoomsLayout): RoomsMap {
  // 挑战房（地窟、天井）按 F 传送进去，不在主线上，不画
  const rooms = layout.rooms.filter(r => r.kind !== 'vault');
  const xs = rooms.flatMap(r => r.outline.map(p => p[0])), zs = rooms.flatMap(r => r.outline.map(p => p[1]));
  const area: [number, number, number, number] = [Math.min(...xs) - MARGIN, Math.max(...xs) + MARGIN, Math.min(...zs) - MARGIN, Math.max(...zs) + MARGIN];
  const W = Math.round((area[1] - area[0]) * PX), H = Math.round((area[3] - area[2]) * PX);
  const px = (p: V2): string => `${((area[1] - p[0]) * PX).toFixed(1)},${((area[3] - p[1]) * PX).toFixed(1)}`;
  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`);
  parts.push('<defs><pattern id="g" width="24" height="24" patternUnits="userSpaceOnUse"><circle cx="12" cy="12" r="1.2" fill="#3a3024"/></pattern></defs>');
  parts.push(`<rect width="${W}" height="${H}" fill="#14100c"/><rect width="${W}" height="${H}" fill="url(#g)"/>`);
  // 主线（虚线，房间之间那几段就是夹道）
  if (layout.lane.length > 1) {
    parts.push(`<polyline points="${layout.lane.map(px).join(' ')}" fill="none" stroke="#c9a46a" stroke-opacity="0.35" stroke-width="${(5 * PX).toFixed(0)}" stroke-linecap="round" stroke-linejoin="round"/>`);
    parts.push(`<polyline points="${layout.lane.map(px).join(' ')}" fill="none" stroke="#f0d49a" stroke-opacity="0.8" stroke-width="3" stroke-dasharray="10 9" stroke-linecap="round"/>`);
  }
  // 房间
  for (const r of rooms) {
    parts.push(`<polygon points="${r.outline.map(px).join(' ')}" fill="${FILL[r.kind]}" fill-opacity="0.55" stroke="#e8cf9a" stroke-opacity="0.85" stroke-width="3" stroke-linejoin="round"/>`);
  }
  // 房名（压在房间中心，上下两行：房名 + 类别）
  for (const r of rooms) {
    const [cx, cy] = px(r.center).split(',').map(Number);
    const tag = TAG[r.kind] ?? (r.kind === 'elite' ? '精英' : '');
    parts.push(`<text x="${cx}" y="${cy}" font-size="30" font-family="serif" fill="#f6e8c8" text-anchor="middle" stroke="#14100c" stroke-width="5" paint-order="stroke">${esc(r.name)}</text>`);
    if (tag) parts.push(`<text x="${cx}" y="${cy + 30}" font-size="21" font-family="serif" fill="#e0c690" text-anchor="middle" stroke="#14100c" stroke-width="4" paint-order="stroke">${tag}</text>`);
  }
  // 金色裂缝（主线墙上那块封石）
  for (const c of layout.cracks) {
    const [cx, cy] = px(c.at).split(',').map(Number);
    parts.push(`<path d="M${cx} ${cy - 13} L${cx + 9} ${cy} L${cx} ${cy + 13} L${cx - 9} ${cy} Z" fill="#ffcf5a" stroke="#14100c" stroke-width="3"/>`);
  }
  parts.push('</svg>');
  const svg = parts.join('');
  return { url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`, area, svg };
}
