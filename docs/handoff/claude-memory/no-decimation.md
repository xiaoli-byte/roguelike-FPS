---
name: no-decimation
description: "2026-10-25 user: never decimate models; every asset ships one full-resolution LOD, no far LODs"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 7045d548-e505-4a71-8c1b-4fb951592060
  modified: 2026-10-25T03:51:35.018Z
---

2026-10-25 the user said 「不要减面了，所有的模型都不需要减少面数」. Every model is published at its own face count with a single `<ID>_LOD0`; no LOD1/LOD2 chains, no collapse decimation of finished meshes (Tripo provider meshes, kit / chest cuts, hero parts, FP arms). Class `lod_tris` in pipeline.toml is a one-entry reference only (Tripo tier choice, procedural cap, Hunyuan retopo target), not a QA gate.

**Why:** decimating Tripo's UV-split glTF meshes cracked and shredded LOD1/LOD2 on every GLB-sourced creature; the user decided the models don't need reducing at all rather than keep patching the decimator.

**How to apply:** don't propose LODs, far-LOD budgets or "reduce faces to budget" steps for any asset; if a model is too heavy, fix it at generation (Tripo face tier) instead. Unity static FBX rely on `preserveHierarchy` (ArtImportPostprocessor) to keep the single `_LOD0` node. Related: [[asset-generation-route]], [[scope-feedback-narrowly]].
