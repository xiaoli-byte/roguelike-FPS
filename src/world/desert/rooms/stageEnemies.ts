import { desertDocument } from '../index';
import { WHITEBOXES } from '../whitebox';
import { CH1_ELITE_PARTS } from './elites';
import { vaultPlan } from './play';

interface WaveDoc {
  encounters?: readonly { waves?: readonly { entries?: readonly { enemy?: string }[] }[] }[];
}

/**
 * 第一章这一局这张图实际会刷的敌人（2026-12-09 发布检查：进 1-1 要下 34.5 MB，其中七只精英的高模约 16 MB，
 * 可一关只有精英房那一只、地窟守陵再一只——按整章精英池全读太浪费）。
 *  = 拼好的场景文档里每场遭遇的编制（精英房抽到的那只在里面）
 *  ∪ 每条裂缝挑战的出怪和贡鸵（rooms/play.ts 的 vaultPlan，种子和运行时 runtime.ts 一样用 layout.seed，守陵抽到哪只精英也算得出）
 *  ∪ 载乐驼背上的四个乐俑（有载乐驼时）。
 * 文档按种子编好就缓存（redo/runtime.ts 的 prepareRedo），进关时 StageDirector 再取命中缓存，不重编。
 * 这张图不走重做版、或者取不到文档时返回 null（调用方照旧按整章精英池读，宁多勿漏：漏掉的精英第一次会用程序化模型出场）。
 * 调用前本局的房间种子要已经设好（Game.loadStage 先 setRoomsSeed）。
 */
export async function ch1StageEnemies(mapId: string): Promise<Set<string> | null> {
  const pending = desertDocument(mapId);
  if (!pending) return null;
  const doc = (await pending) as unknown as WaveDoc;
  const out = new Set<string>();
  for (const e of doc.encounters ?? []) for (const w of e.waves ?? []) for (const x of w.entries ?? []) if (x.enemy) out.add(x.enemy);
  const rooms = WHITEBOXES[mapId]?.rooms;
  for (const crack of rooms?.cracks ?? []) {
    const plan = vaultPlan(mapId, rooms!.seed, crack.kind);
    for (const wave of plan.waves) for (const x of wave) out.add(x.enemy);
    if (plan.runner) out.add(plan.runner);
  }
  if (out.has('band_camel')) for (const id of CH1_ELITE_PARTS) out.add(id);
  return out;
}
