---
name: fp-pose-tune-page
description: 第一人称持枪角度/位置让用户自己在调参页调，不要反复出截图猜；朱雀用 zhuque-tune.html
metadata:
  node_type: memory
  type: feedback
  originSessionId: b4012491-bc67-4748-aadc-af4264a1e073
  modified: 2026-11-28T15:08:33.192Z
---

2026-11-28 调朱雀步枪第一人称角度时，我出了几轮截图变体，用户说「要不你给我一个能调参数的网页让我来调整？」。
做了 zhuque-tune.html（src/dev/zhuqueTune.ts）：滑块实时改 StyledWeapons 的 ZHUQUE_VIEW / ZHUQUE_AIM / ZHUQUE_HAND，背景是 1-1 游戏截图，侧栏放概念图，可以一键复制参数。

**Why:** 持枪构图是主观审美，用户自己拖滑块比我一轮轮猜快。
**How to apply:** 新画风枪的持枪摆位照这个做法：先给可调参页面加合理的默认值，用户贴回参数后写进代码默认值。页面渲染要先 renderer.clear()，因为 Game 关了 autoClear，不清会在枪身上留条纹。相关：[[fantasy-weapons-not-realistic]]、[[gunplay-ownership]]
