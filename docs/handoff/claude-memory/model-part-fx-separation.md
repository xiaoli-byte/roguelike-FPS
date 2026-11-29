---
name: model-part-fx-separation
description: "Generated models (Tripo etc.) must keep movable/breakable parts as separate meshes and leave fire/lava/smoke/glow to Unity FX, not baked into the model"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 9fe459cf-5fc1-4f96-8972-1acc2088bcd8
  modified: 2026-11-02T16:53:55.052Z
---

2026-11-03 the user said 「生成的模型要考虑部件分离、特效分离」 while the ch3 v2 kit was being generated in Tripo.

**Why:** baked flames / lava streams / glow halos can't animate or follow fx-style, and welded gate leaves, hooks, crusts or bellows can't move or break in-game.

**How to apply:**
- Concepts and models: no fire, smoke, sparks, flowing lava, glow halos (say so in the prompt). Glowing cracks are flat bright-orange areas → `emid` emission mask `T_*_E` (art/README.md step 01c), never baked into albedo.
- Prefabs carry named empty FX sockets (`FX_LavaPour`, `FX_KilnFire`, …) documented in the kit doc; map code attaches VFX there.
- Parts that move, break or get reused (gate leaf vs frame, crane hook/winch, geyser crust, bellows bag, chains via SM_Prop_InfernoChainLink) are separate meshes with sensible pivots — draw them apart in the concept, split in Blender (rigid-mode cut + cap), or generate separately.
Related: [[asset-generation-route]], [[no-decimation]], [[ch3-models-paused]].
