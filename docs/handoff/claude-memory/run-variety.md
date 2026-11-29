---
name: run-variety
description: 2026-11-08 「每开一局都是不同的地图」——开放图洗牌 + 图池（每章 1 张备选图）+ 布局变体 + 战斗导演（游荡怪从入场点进）；怪分驻守点 / 据点 / 入场点三类摆
metadata:
  node_type: memory
  type: project
  originSessionId: 1dd34112-4bfe-4da9-b75a-4bbaf4bfdbb1
  modified: 2026-11-08T05:26:12.196Z
---

2026-11-08 用户说「现在我希望玩家每开一局都是不同的地图」，看了《雨中冒险 2》的做法后说「按效果最好的来」（= 每个关卡位置多几张图），又补了两条：
「射得爽是指武器牛逼，怪物少了满足不了爽感」（见 [[feel-over-realism]]）；「要考虑哪些地方能够安排怪物，哪些作为据点刷多轮怪物，哪些地方作为怪物入场点」。

已做（都已推送）：
- 路线层 `RunRoute`：每章开放图按种子洗牌，补给营那张钉在章末；`RunPlan.Pool` 备选图（1-A 千佛崖、2-A 玄冰裂谷、3-A 赤焰灰原，都已建好）和主图一起抽满本章槽位。生涯第一局、调试局不带路线。
- 图内层 `LevelLayout`：1-1 / 1-2 / 1-3 / 1-A / 2-A / 3-A 都有 2–3 种走法。
- 战斗导演 `CombatDirector`：正式的局（非 dev）持续刷游荡怪群，只从 `MonsterEntry` 入场点进；据点普通单位 × 1.5。
- 三类怪点：第一、二章主图 + 三张备选图摆了驻守点（路遇埋伏）/ 据点 / 入场点。
- 设计文档 docs/level-design/run-variety.md；冒烟 `playtest layout` / `playtest director`。

**Why:** 用户要 roguelike 的每局新鲜感，又要怪多、怪的来处合乎情理。
**How to apply:** 新建开放图默认要做：多种走法（BuildLayout）+ 三类怪点（AsRoadside+Ambush 驻守、多波据点、LevelKit.Entry 入场点 + CheckEntries）+ 编制偏多；想加图就往 RunPlan.BuildPool 加备选图。没做的：第三、四章老图的入场点、二三四章主图的走法、场景导演（宝箱按预算撒点）。相关：[[open-level-design]]、[[unity-formal-dev-scope]]。
