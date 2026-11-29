---
name: range-page
description: 试枪用靶场页 range.html（正式游戏 + 刷怪闸 + 分距离靶子 + 伤害统计）；朱雀吐息现在射 Tripo 建模的火鸟
metadata:
  node_type: memory
  type: project
  originSessionId: b4012491-bc67-4748-aadc-af4264a1e073
  modified: 2026-11-29T05:23:17.106Z
---

2026-11-29 用户要「能体验这把枪的靶场网页」，做了 range.html（src/dev/rangeLab.ts）：
- 跑正式游戏，开局后在刷怪入口加闸，玩家无敌、备弹无限。
- 靶子按 8 / 15 / 25 / 35 米左右错开摆放，打死自动重生；左上角显示伤害统计。
- 换枪用 `?weapon=`，换英雄用 `?hero=`，换靶子用 `?target=`。
- 快捷键：T 重置、H 耐打靶子、N 靶子走动、B 免换弹。

同日朱雀吐息的改动：喷火 → 火球 → 火鸟（visual 'firebird'）。火鸟模型 SM_Projectile_ZhuqueBird.glb 由 build_zhuque_firebird.py 构建，Tripo 任务 01a225af。

**Why:** 用户要亲手试枪的手感，不想只看截图。
**How to apply:** 新枪或改枪先在靶场里实测。内置浏览器面板隐藏时游戏不跑，用无头浏览器加 `__range.game.frame` 手动步进抓图。相关：[[gunplay-ownership]]、[[fp-pose-tune-page]]
