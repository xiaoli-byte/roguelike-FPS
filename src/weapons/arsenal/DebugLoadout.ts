/**
 * 调试开局武器：网址 ?debug&weapon=<id>[:<品质 0-4>][,<id2>[:<品质>]]（只在 ?debug 下生效，Game.installDebug 读）。
 * 开新局时把指定的武器塞进武器槽（第一把在手上、第二把在副槽），替掉英雄的初始武器；品质缺省 0（普通）。
 * 例：?debug&weapon=arcchain,sunchaser:3    ?debug&weapon=glaive:4
 * 认不得的 id 跳过并在控制台警告；最多取前两把。
 */
import { hasWeaponDef } from '../WeaponDefs';

export interface DebugWeaponSpec {
  defId: string;
  /** 0..4 */
  rarity: number;
}

/**
 * 解析 weapon 参数的值（纯函数）。unknown 收集认不得的 id（调用方拿去警告）。
 * 「id:品质」的品质不是 0–4 的整数时按 0；空段跳过
 */
export function parseDebugWeapons(value: string | null | undefined, unknown: string[] = []): DebugWeaponSpec[] {
  const out: DebugWeaponSpec[] = [];
  if (!value) return out;
  for (const part of value.split(',')) {
    const text = part.trim();
    if (!text) continue;
    const [id, r] = text.split(':');
    if (!hasWeaponDef(id)) {
      unknown.push(id);
      continue;
    }
    const n = r === undefined ? 0 : Number(r);
    const rarity = Number.isInteger(n) && n >= 0 && n <= 4 ? n : 0;
    if (out.length < 2) out.push({ defId: id, rarity });
  }
  return out;
}
