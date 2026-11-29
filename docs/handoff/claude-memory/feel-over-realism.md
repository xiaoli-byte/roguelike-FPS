---
name: feel-over-realism
description: "射得爽 = 武器牛逼 + 怪要多（2026-11-08 补充）；power fantasy + scroll synergies, not realistic/hardcore FPS"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 4c50e5a1-faa4-4dc5-9090-a7e102e590aa
  modified: 2026-10-18T07:05:20.997Z
---

User (2026-10-18): "我们这个游戏不是传统的FPS游戏，没那么多考量，主要是要让玩家射得爽，各种卷轴组合起来射得更爽！"
Asked twice to lighten recoil (Unity now: camera RecoilScale 0.3, full recoil recovery, viewmodel kick 0.55 kept as punch), then said spread was too big too → spread cut to ~40% of Three.js values, move/air spread penalty +20% / ×1.15 (was +60% / ×1.5).

**Why:** Gunfire Reborn-style roguelike ([[user-profile]]) — the fun is power fantasy and scroll/build synergies stacking up, not mastering recoil or punishing accuracy.
**How to apply:** when tuning weapons/enemies/feedback, default to generous and juicy — low camera recoil, strong visual/audio hit feedback, readable "immune/blocked" feedback instead of silent misses, numbers that make scroll stacks feel big. Don't import hardcore-FPS constraints (recoil control, ammo scarcity, tight spread) unless the user asks. Related: [[unity-critical-not-copy]].

2026-11-08 补充（用户原话）："我说的射得爽是指武器牛逼，怪物少了满足不了玩家的爽感。" 我当时以为按时间刷怪和「射得爽」冲突，被纠正。
**How to apply（补充）:** 爽感要靠大量敌人来承接强力武器——默认往「怪多、成群、持续有东西可打」调（游荡刷怪、据点加量都算），不要以节奏 / 手工编制为由压低敌人数量；性能预算内尽量多。

