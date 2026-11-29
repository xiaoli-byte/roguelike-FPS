---
name: tripo-account-switch
description: "2026-11-04 Tripo account wenyuan8022 (premium ends 2026-11-05, 125 credits) is being retired; user switches to another account for new models, so all used models must be exported first"
metadata:
  node_type: memory
  type: project
  originSessionId: 9fe459cf-5fc1-4f96-8972-1acc2088bcd8
  modified: 2026-11-06T15:30:42.848Z
---

On 2026-11-04 the user said they'll switch to another Tripo account that still has credits, and that every model we use must be exported or downloaded first. The old account (nickname wenyuan8022, premium valid until 2026-11-05) has 125 credits left.

State on 2026-11-04:
- `art/source/_tripo_inbox` (gitignored) already holds GLB sources for everything since 10-17, including the ch3 v2 kit, the Warlord and the greatsword.
- 57 sources referenced in the repo were missing locally: 38 creature_rigs FBX, 3 hero generations, PangolinBall, and 16 desert HP FBX. They were exported as FBX (Blender preset, 4k textures, zip) through the studio API:
  - POST `api.tripo3d.ai/v2/studio/operation/export`;
  - poll `/progress`;
  - `/operation/download_with_name`.
- Exporting costs no credits.
- Chrome blocked the scripted downloads until the user allowed multiple downloads for studio.tripo3d.ai.
- Rigged projects need `with_animation: true` (the UI's 「Export Skeleton」 toggle). Without it the FBX has no bones. The heroes' Mixamo rigs only exist in that version.
- **Done 11-05 (dd185d8f)**: all 66 are archived in `art/source/_tripo_inbox/_export_20261104/<name>/`. Keep each FBX together with its `.fbm/`. The tracked list is `art/pipeline/tripo_account_export_20261104.json`.
- The membership expired 11-05 20:06. Since then every export call is refused with code 6102 「Insufficient membership」.
- Two fallbacks still work on the expired account:
  - `operation/download_with_name` on an export operation that already exists;
  - the project's `model_url`, the viewer GLB (meshopt-compressed and quantized). For rigged projects it keeps the skin.
- The Tripo skeletons of Pangolin, RedPanda and JerboaBlade survive only in those viewer GLBs. Decode them with gltf-transform or gltfpack.

**2026-11-06**: the user is now on the new account and has topped it up to **31800 credits** (「积分非常充足」). The new account's asset library starts empty apart from Tripo samples. Old-account tasks, including the Warlord v006 images in the old image feed, are not reachable from it. Regenerate from the prompt files saved in the repo instead. The old 150 stop line no longer applies. Keep logging every spend, and note the account, in the kit docs.

**Why:** after the switch, tasks in the old account may become unreachable, and rebuilds need the raw sources.

**How to apply:**
- New Tripo generations go to the new account; log the account with each receipt in docs/art/ch3-kit.md.
- Never type credentials. The user logs in themselves.
- Check that a rig's `source` file exists before planning a rebuild.

Related: [[tripo-fbx-sources-missing]], [[asset-generation-route]], [[ch3-models-paused]].
