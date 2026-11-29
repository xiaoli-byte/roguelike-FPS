---
name: route-encounter-first
description: "11-08 user: concept art and scenes must plan the play route, where enemies go, multi-wave strongholds and monster entry points; route must be continuous"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 4c67cd49-6513-42fb-88bd-5a0a038ddf13
  modified: 2026-11-08T04:23:28.213Z
---

2026-11-08 用户在 ZR31 对照图上画了路线（码头 → 关楼台阶 → 长拱桥 → 穿过税关墩 → 右侧绕出 → 大台阶 → 宫门），圈出场景里三处「中断了」：
「概念图和实际场景都要考虑到玩家的游玩路线，以及哪些地方能够安排怪物，哪些作为据点刷多轮怪物，哪些地方作为怪物入场点。」

- 出概念图时就把路线和战斗空间想好：出生、前哨（区域触发）、据点（祭坛 / 高潮，刷多波）、路遇、补给、出口；入场点按遭遇框架的方式标（增援门、余烬起身、熔岩爬出、埋伏、跃下、飞临）。规范在 docs/encounter-design.md、第三章布局在 docs/level-design/ch3-v2.md §4.2 / §5。
- 场景里路线必须连通：桥头桥尾、码头、台阶的台面高度要对上；用试烘的人形导航网格（熔岩区排除，LavaField.WalkerFilter）验出生到每一站，熔岩爬出点离岸 3–7 m。
- 套件件不一定能当路面（码头台件台面只在 45% 高、后墙顶到全高；拱桥正中有横贯桥面的凸起；税关墩四面垛墙只有正面台阶口）——接路处用程序台面 / 石阶补。

**Why:** 之前 ZR31 只当美术样板，长桥、岛、台阶各摆各的，玩家根本走不通，也没地方安排怪。
**How to apply:** 新场景 / 概念先出一张路线 + 场地 + 入场点标注图，再搭场景；构建器里放真的 EncounterSite / SpawnAnchor / PlayerSpawn，并在报告里跑导航连通检查。相关 [[far-layer-procedural]]、[[open-level-design]]、[[scene-composition-rules]]。

2026-11-17 又提醒了一次：我按 631 出第四章场景概念图时只交了图和拆件表，用户补了一句「还需要考虑地图路线规划和怪物设计」。**概念图的交付物默认包含**：俯视路线规划图 + 概念图叠标（出生 / 据点波次 / 驻守点 / 入场点 / 出口 / 几条走法）+ 每个据点的波次配怪和「场地怎么配合这只怪的打法」，不等用户要。做法见 [[ch4-concepts-631]]。

2026-11-18 用户追问：「你确定这些地点玩家都能走过去？路线你有检查吗？」——我在俯视图上目测摆的 4-2 驻守点 / 入场点有 7 个不对（两个在河里、一个在 55° 崖面、一个在可玩区外 30 m），4-4 两个飞临点在深水里，4-A 设计稿坡道数字自相矛盾、还写了「要二段跳」。**摆完点必须先跑可达性再交**：4-2 / 4-4 用 `node scripts/plateau/reach_probe.mjs 4-2|4-4`（真地形 + 碰撞体，查出生可达 / 回得到出口 / 怪走得到据点）；没地形的新图先跑纸面检查（每段坡度、点离路多远，`docs/art/concepts/ch4-631/tools/route_check_4A.py` 的写法），并在汇报里说清楚哪些验过、哪些只是示意。
