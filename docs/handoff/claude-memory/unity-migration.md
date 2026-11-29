---
name: unity-migration
description: 2026-10-16 decision to move the game from Three.js to Unity; first phase is the art pipeline + showcase scene
metadata:
  node_type: memory
  type: project
  originSessionId: 4c50e5a1-faa4-4dc5-9090-a7e102e590aa
  modified: 2026-10-16T16:32:55.722Z
---

On 2026-10-16 the user decided to rebuild the game (灵火破晓, Three.js prototype already playable) in Unity, starting with a better art pipeline.

Decisions (confirmed via question card):
- Phase 1 scope: Unity project + art pipeline + showcase/test scene with a few representative assets; gameplay port (TS → C#) comes later.
- Location: `unity/` subfolder in this repo, sharing `art/source` and `art/pipeline/registry.toml`.
- Render pipeline: URP. Local editor is Unity 6000.5.4f1 (S:\Unity Hub\Editor); user's other project I:\塔防肉鸽 uses URP 17.5 + CoplayDev unity-mcp v10.
- Priorities (all four): real skeleton + Mecanim animation, stylized shading/lighting (Gunfire Reborn look), mesh/texture quality, import automation.

Status 2026-10-17: phase 1 built (uncommitted at that point): `art/pipeline/unity_export.py` (+ `blender/bl_unity_export.py`) → `unity/Assets/Art/<Cat>/<ID>/` FBX+PNG+`*.art.json`; Unity editor tools in `unity/Assets/Pipeline/` (Sync / QA / Showcase / ReviewCapture batch via `-executeMethod Spiritfire.Art.Editor.ReviewCapture.BatchAll`); stylized URP shader `Spiritfire/StylizedLit`. 2026-10-17: full library (193 assets) exported and passing QA (registry qa_waivers honored); three themed showcase scenes Showcase_Desert/Frost/Inferno from ShowcaseTheme.cs. Repo keeps .meta/sidecars/prefabs but ignores FBX/PNG (user chose this) — on a fresh clone run unity_export.py --all BEFORE opening Unity. Hub must add the `unity/` subfolder, not repo root (user hit this). Native-rig enemy animation: scripts/unity/bake-native-anims.mjs runs the real TS enemy code headlessly in Node (ts-hooks loader + EnemyArt stub building GLB-exact skeletons) and records model-space bone poses per state; Unity NativeClipBuilder converts to clips (humanoids via HumanPoseHandler muscles) + AC_<ID> controllers; 27 enemies + 3 heroes done (heroes sampled from hero-select shows), bosses/parts rigs not yet. Runtime layer (CreatureRig: foot IK w/ stance lock + ankle-height clamp, look-at, hit spring, spring bones; CreatureLocomotion; CreatureRagdoll) auto-built by CreatureRigBuilder; verified via ShowcaseSimulator metrics (docs/unity-art-pipeline.md 5.2). Mixamo clips still to be downloaded by the user (heroes only need them now). unity-mcp (relay_win.exe, Unity official) showed 0 tools; batchmode needs the editor closed. Doc: docs/unity-art-pipeline.md. Non-obvious gotcha: Blender FBX axis_forward doesn't change Unity result (Unity compensates); orientation is fixed by yawing root objects 180° before export.

**Why:** Three.js version proved gameplay; the art ceiling (procedural joints as bones, projection-painted textures, limited shading) is the bottleneck.
**How to apply:** Build the Unity pipeline on top of the existing art/pipeline stages (concept → Hunyuan → Blender) rather than replacing them; keep the "registry + manifest contract" design. See [[user-profile]].
