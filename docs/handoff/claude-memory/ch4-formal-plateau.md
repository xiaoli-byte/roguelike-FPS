---
name: ch4-formal-plateau
description: 正式游戏第四章改用网页原生高原场景（src/world/plateau/stage/，网址 plateau=1）：4-1 已接，4-2/4-4 待编玩法数据；正式坐标 = 高原坐标转 180°
metadata:
  node_type: memory
  type: project
  originSessionId: 776478f1-172d-4cf6-a906-39a7075ec659
  modified: 2026-11-27T12:49:05.338Z
---

2026-11-27 用户：「接进正式游戏」（把《听雨园》十项带进正式游戏）。正式游戏第四章原来读 Unity 导出（只有 4-1、4-3；4-2、4-4 没导出、不在路线里），照第一章重做版的路子改用网页原生高原场景。

- 4-1 已接，`?plateau=1` 开（同第一章 `redo=1`）；玩法数据一次性搬到 `public/assets/plateau/4-1.play.json`（`scripts/plateau/extract-play.mjs`），高度场 / 碰撞由高原场景生成，画面层 `stage/layer.ts`，出图后期 `render/stageFilm.ts`，雷暴画面经 `mechanisms/Storm.ts` 的 `stormVisuals` 交给高原天气。
- 正式游戏的 4-1 = 高原检视页 4-1 绕竖轴转 180°：玩法数据 / 关卡目标 / 机关不动，高原场景套转 180° 的根节点。
- 核对用 `node scripts/plateau/stage-check.mjs`。
- 11-27 4-4 也接了：不转向（yaw 0），玩法数据按 spec 编（play44.ts），导航网格自己生成（navmesh.ts），雷泽雷神经 `enemies/plateau/PlateauBossAdapter.ts` 进正式游戏（复用 PlateauCombatRuntime + 检视页 Cinema；倒下演出放完才正式击杀，靠血量下限挡）。剩 4-2（大鹗）。
- 玩法数据要连 `mechanisms`（天气 / 软边界 / 导体 / 据点）一起搬：11-27 远端把机关并进了 `public/assets/levels/<图>/level.json`，机关系统改从文档读；extract-play 已改读这个新目录。

**Why:** Unity 要删（[[threejs-migration]]），十项效果都长在高原场景上。
**How to apply:** 下一步 4-4、4-2（检视页 spec 里的据点 / 领主编成场景文档，加进 RunRoute 的可用图），验完把 plateau=1 改默认；动关卡导演要同步四份测试里的 `./plateau/stage/document` 桩（[[run-tests-when-touching-core]]）。相关 [[reference-tingyuyuan]]、[[chuanzang-chapter]]。
