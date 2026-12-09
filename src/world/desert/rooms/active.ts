/**
 * 房间链模式的开关和随机种子（没有依赖：白盒登记表、编译器、关卡导演都能轻量引用）。
 * 浏览器里默认开，网址 `rooms=0` 回到手写的大图；node 里（脚本、测试）默认关——节奏 / 探针 / 压缩这些脚本和测试看的是手写大图，
 * 要看房间链设环境变量 WB_ROOMS=1。首领关 1-4 不走房间链（照手写白盒），地图编辑器编的也是手写白盒。
 * 裂缝：一关两条，考什么按种子抽（types.ts 的 crackKinds）；网址 `crack=chase` 把第一条钉成追贡（调试 / 截图用）。
 * 种子：进关前由关卡导演按本局种子设（setRoomsSeed），每局拼出来的房间不一样；网址 `roomseed=<数>` 钉死一个种子（调试 / 截图对照用）。
 */
let seed = 20261201;
const listeners = new Set<() => void>();

const env = (): Record<string, string | undefined> | undefined => (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env;
const query = (key: string): string | null => (typeof location !== 'undefined' ? new URLSearchParams(location.search).get(key) : null);

export function roomsEnabled(): boolean {
  if (typeof location === 'undefined') return env()?.WB_ROOMS === '1';
  if (query('rooms') === '0') return false;
  // 地图编辑器编的是手写白盒（首领关和 rooms=0 时还用它们）
  return !/map-editor\.html$/.test(location.pathname);
}

/** 钉死的种子（网址 roomseed / 环境变量 WB_ROOMSEED）；没有返回 null */
function pinned(): number | null {
  const v = query('roomseed') ?? env()?.WB_ROOMSEED;
  return v != null && v !== '' && Number.isFinite(Number(v)) ? Number(v) >>> 0 : null;
}

/** 调试：网址 crack=chase（或环境变量 WB_CRACK）把每关第一条裂缝钉成某一种挑战（guardian / urns / lamps / chase）；没有返回 null */
export function pinnedCrack(): string | null {
  return query('crack') ?? env()?.WB_CRACK ?? null;
}

export function roomsSeed(): number {
  return pinned() ?? seed;
}

/** 某张图用的种子（同一局里每张图不一样） */
export function stageSeed(id: string): number {
  let h = roomsSeed() >>> 0;
  for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 2654435761) >>> 0;
  return h || 1;
}

/** 换种子（进关前）：登记表、编译缓存跟着作废 */
export function setRoomsSeed(next: number): void {
  const v = next >>> 0;
  if (v === seed) return;
  seed = v;
  for (const f of listeners) f();
}

export function onRoomsSeed(f: () => void): void {
  listeners.add(f);
}

/**
 * 正在打的地窟 / 天井挑战数（runtime.ts 进挑战时领一张、结束或离关时交回）。关卡导演据此把游荡怪停掉，跟据点交战中一样：
 * 不停的话，打完的房间入场点离地窟口只有二三十米，刷出来的游荡怪会顺着夹道走进地窟搅局（2026-12-09 发布检查）
 */
let challenges = 0;

/** 开始一场挑战；返回的函数结束它（多调无害） */
export function beginRoomChallenge(): () => void {
  challenges++;
  let open = true;
  return () => {
    if (!open) return;
    open = false;
    challenges = Math.max(0, challenges - 1);
  };
}

export function roomChallengeActive(): boolean {
  return challenges > 0;
}
