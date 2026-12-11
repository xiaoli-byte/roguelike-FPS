// 首领测试的场地夹具（tests/frost-boss、tests/inferno-boss）：北冥冰台、祝融炉心殿两张老白盒平面图的快照——
// 碰撞盒、边界、出生点 / 奖励点 / 商店点 / 中心、熔岩地面。手写白盒系统（WhiteboxPlans / WhiteboxGen）2026-12-11 随旧地图一起删了，
// 这两份首领测试只是借它当场地，所以把当时生成出来的结果存成 tests/fixtures/boss-arenas/<图>.json，不再依赖生成器。
import { readFile } from 'node:fs/promises';

/** 平面图坐标（米，x 向右、y 向南，原点在左上）→ 世界坐标（场地居中） */
export function whiteboxPoint(plan, at) {
  return { x: at[0] - plan.bounds[0] / 2, z: at[1] - plan.bounds[1] / 2 };
}

/**
 * 读一张首领场地快照。返回：
 *   plan —— 测试用到的平面图字段（id、bounds、首领遭遇点 BOSS）；
 *   layout() —— 每次调用给一份新的场地（熔岩掩码会被熔岩系统改写，不能共用）。
 */
export async function bossArena(id) {
  const d = JSON.parse(await readFile(new URL(`./fixtures/boss-arenas/${id}.json`, import.meta.url), 'utf8'));
  const plan = { id: d.id, bounds: d.bounds, encounters: [{ id: 'BOSS', at: d.bossAt }] };
  function lava() {
    if (!d.lava) return undefined;
    const { minX, minZ, cols, rows, cell } = d.lava;
    const rects = d.lava.rects.map(([x0, z0, x1, z1]) => ({ minX: x0, minZ: z0, maxX: x1, maxZ: z1 }));
    // 掩码就是这些合并矩形的并集（存快照时核对过）
    const mask = new Uint8Array(cols * rows);
    for (const r of rects) {
      const c0 = Math.round((r.minX - minX) / cell), c1 = Math.round((r.maxX - minX) / cell);
      const r0 = Math.round((r.minZ - minZ) / cell), r1 = Math.round((r.maxZ - minZ) / cell);
      for (let z = r0; z < r1; z++) mask.fill(1, z * cols + c0, z * cols + c1);
    }
    return { minX, minZ, cols, rows, cell, mask, rects };
  }
  const layout = () => ({
    floorY: d.floorY, minX: d.minX, minZ: d.minZ, maxX: d.maxX, maxZ: d.maxZ,
    playerSpawn: { ...d.playerSpawn }, rewardPoint: { ...d.rewardPoint }, shopPoint: { ...d.shopPoint }, center: { ...d.center },
    boxes: d.boxes.map(([minX, minY, minZ, maxX, maxY, maxZ, tag, noRaycast]) => ({ minX, minY, minZ, maxX, maxY, maxZ, tag: d.tags[tag], noRaycast: noRaycast === 1 })),
    whitebox: { plan, lava: lava() },
  });
  return { plan, layout };
}
