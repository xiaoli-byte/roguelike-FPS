---
name: tripo-fbx-sources-missing
description: "Older creatures' Tripo FBX sources (_tripo_inbox, gitignored) are not on this machine, so only GLB-sourced creatures can be rebuilt here"
metadata:
  node_type: memory
  type: project
  originSessionId: 7045d548-e505-4a71-8c1b-4fb951592060
  modified: 2026-11-05T12:26:33.554Z
---

As of 2026-10-24, every `creature_rigs/*.json` whose `source` is an `.fbx` (most chapter 1–3 enemies / bosses, the three heroes, the FrostCrab / IronOx / Nuo / FoxWitch highpoly FBX) points at a file that does not exist on this machine: `art/source/_tripo_inbox/` is gitignored and those FBX were downloaded elsewhere. Only the GLB-sourced creatures (ch4 roster, merchant, 8 pets, Dae / Leize / Hanba / Feilian / Huashe / Kui) can be rebuilt with `build_tripo_creature.py`.

**Why:** found while rebuilding all creatures after the LOD seam-weld fix (a85a2eab); the FBX ones also didn't need it (FBX import is already connected at UV seams).

**Update 2026-11-05:** re-exports of all of these now exist locally in `art/source/_tripo_inbox/_export_20261104/<name>/`, listed in `art/pipeline/tripo_account_export_20261104.json`. They are not byte-identical to the originals: FBX, Blender preset, 4k textures. The heroes' Tripo skeletons are in the skel FBX (FlyingSquirrel) or the viewer meshopt GLB (Pangolin, RedPanda, JerboaBlade). The old Tripo account can no longer export (membership expired), see [[tripo-account-switch]].

**How to apply:** before planning a pipeline-wide rebuild, check `Path(source).exists()` per rig. If the file is missing, point the rig at the re-export from the export manifest; validate the result against the shipped prefab first. Blender here is `D:/AI-Tools/Blender/blender-5.2.1-windows-x64/blender.exe` (ART_BLENDER in .env), not the pipeline.toml default. See [[asset-generation-route]].
