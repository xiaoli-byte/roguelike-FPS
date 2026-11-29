---
name: mouse-look-in-labs
description: 任何有鼠标视角的检视页 / 新页面都要复用 core/MouseLookFilter + unadjustedMovement 指针锁定，直接用 movementX 在用户电脑上会漂
metadata:
  node_type: memory
  type: feedback
  originSessionId: 9f3819d2-b3ca-43fd-bd91-1e47859311e8
  modified: 2026-10-18T13:50:54.664Z
---

2026-10-18 川藏高原检视页（plateauLab.ts）直接用 `e.movementX` 转视角，用户报告"移动视角的时候会出现漂移，不是鼠标的问题"。改成和正式游戏 `src/core/Input.ts` 一样的处理后用户确认不漂了：
`requestPointerLock({ unadjustedMovement: true })`（NotSupportedError 时退回普通锁定）+ `MouseLookFilter.sample()` 过滤尖峰 + 每帧 `flush()` + 锁定后 50 ms 忽略鼠标 + 解锁时清空按键。

**Why:** 用户的 Windows + Chrome 环境下，原始 pointer lock 位移有尖峰 / 系统加速，视角会跳或往一边漂。
**How to apply:** 新做的 lab 页面、Unity 以外的任何网页第一人称视角，都直接复用 `src/core/MouseLookFilter.ts` 和上面的锁定流程，不要自己写裸的 movementX 处理。相关：[[chuanzang-chapter]]。
