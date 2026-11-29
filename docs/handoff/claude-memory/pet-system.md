---
name: pet-system
description: 灵宠系统：8 只（3 凡灵 / 3 灵兽 / 2 神兽 3%），2026-10-19 第二版已走正式管线（原生骨骼 + 动作）并推送 ba666ed；设计 docs/pet-system.md
metadata:
  node_type: memory
  type: project
  originSessionId: b0566523-567a-4414-ad95-66763d6cb498
  modified: 2026-10-19T00:05:13.846Z
---

用户 2026-10-18 要求做宠物系统（协助、陪伴、辅助战斗），允许极稀有的超模宠物；名单 当康、讙、精卫｜重明鸟、狻猊、狰｜白泽、应龙。
第一版是静态 Tripo 网格；用户看后要求"画风高度统一"，于是第二版（2026-10-19 完成，提交 ba666ed）和敌人走同一条正式管线：
设计稿（画风锚点 = 已批角色成品渲染）→ Tripo 网格 + 贴图（不用 Tripo 自动绑骨）→ creature_rigs/SK_Pet_*.json 原生骨骼 →
build_tripo_creature --publish → unity_export → scripts/unity/bake-pet-anims.mjs 动作 → Unity Sync（PetArtImport 生成 Resources/Pets）。

- 精卫的火石、应龙的宝珠：用户指出模型熔在一起 → 单独做部件；Tripo 版又做不好，用户说"用 unity/blender 写代码做" → `bl_proc_pet_part.py` 程序化生成（registry `source_provider = "procedural"`）。
- 从 GLB 构建会在 UV 缝处断顶点 → 热扩散权重全失败，只能 segments；segments 叠 rigid/ground 软边前没归一化（未修，见文档第 10 节）。
- 腿短的宠物（当康、狻猊、狰）跑步要做长腾空蹦跳，否则 MoveScale 超 2.5× 滑步。
- Unity 同步会把所有敌人 AC_*.controller 重新生成（增删行数相同的噪声）——提交前 `git checkout` 掉，别带进灵宠提交。

**Why:** 用户要宠物做新的构筑 / 陪伴维度，且美术必须和现有角色统一。
**How to apply:** 改宠物先读 docs/pet-system.md；代码在 `unity/Assets/Game/Scripts/Pets/`；验证用 `bridge.sh petcompare` 与 playtest（`Library/SpiritfireBridge/playtest-focus.txt` 写 pets）。数值原则见 [[feel-over-realism]]，资产路线见 [[asset-generation-route]]。
