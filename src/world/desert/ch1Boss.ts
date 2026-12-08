/**
 * 第一章关底（1-4 鸣沙山月牙泉）的首领：每局按种子从池子里抽一只（docs/ch1-elites-bosses.md「首领」：旱魃 / 蜃 / 烛龙三选一，做好一只加一只）。
 * 1-4 的场景文档里写死的是 boss_hanba（白盒的首领点、拴绳半径都是同一个首领场）；StageDirector 建首领战时经 UnitySceneAdapter 换成这里抽到的那只，
 * 进关预载（assets/StageArt）和月牙泉的水（world/UnityWater：蜃、烛龙的场地是干涸的盐湖，进关时泉水就是干的）也读这里——同一局里怎么问都是同一只。
 * 没有依赖（只读房间链的种子）。网址 ?ch1boss=shen 钉死一只（调试 / 截图）。
 */
import { stageSeed } from './rooms/active';

/** 第一章关底首领池（只放已经进游戏的） */
export const CH1_BOSS_POOL: readonly string[] = ['boss_hanba', 'boss_shen', 'boss_zhulong'];

/** 场景文档里 1-4 的首领 id（被换掉的那个） */
export const CH1_BOSS_SLOT = 'boss_hanba';
export const CH1_BOSS_MAP = '1-4';

function pinned(): string | null {
  if (typeof location === 'undefined') return null;
  const q = new URLSearchParams(location.search).get('ch1boss');
  if (!q) return null;
  const id = q.startsWith('boss_') ? q : `boss_${q}`;
  return CH1_BOSS_POOL.includes(id) ? id : null;
}

/** 这一局 1-4 的首领 id */
export function ch1BossFor(): string {
  const pin = pinned();
  if (pin) return pin;
  const h = stageSeed(`${CH1_BOSS_MAP}/boss`);
  return CH1_BOSS_POOL[h % CH1_BOSS_POOL.length];
}

/** 场景文档里的首领 id → 这一局真正刷的那只（只换 1-4 的首领点） */
export function resolveStageBoss(mapId: string, bossId: string): string {
  return mapId === CH1_BOSS_MAP && bossId === CH1_BOSS_SLOT ? ch1BossFor() : bossId;
}

/** 关底首领的名字（关卡标题、行旅图用；这里不 import 首领模块） */
export const CH1_BOSS_NAMES: Readonly<Record<string, string>> = { boss_hanba: '旱魃', boss_shen: '蜃', boss_zhulong: '烛龙' };

/** 关卡标题里的首领名：1-4「鸣沙山月牙泉 · 旱魃」→ 这一局抽到的那只（mapId = 地图编号，路线槽位换图时看地图本身） */
export function stageTitleFor(mapId: string, title: string): string {
  if (mapId !== CH1_BOSS_MAP) return title;
  const name = CH1_BOSS_NAMES[ch1BossFor()];
  return name ? title.replace(CH1_BOSS_NAMES[CH1_BOSS_SLOT], name) : title;
}
