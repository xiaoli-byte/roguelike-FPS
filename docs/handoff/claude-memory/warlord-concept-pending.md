---
name: warlord-concept-pending
description: 熔心魔将重做——2026-11-07 用户选定 v006 方案 4（重甲剑士），按它重建本体和大剑；造型照图，不自作改良
metadata:
  node_type: memory
  type: project
  originSessionId: 9fe459cf-5fc1-4f96-8972-1acc2088bcd8
  modified: 2026-11-06T16:56:00.253Z
---

2026-11-03 the user looked at v005 (demon face, lava body) and said 「相比之下我还是更喜欢铠甲多一些、剑士元素多一些的」. A v006 prompt was written from that: a fully armoured demon swordsman general.
- v006 was generated on the old account, but the images never loaded.
- 11-06 it was regenerated on the new Tripo account; the four-option sheet is docs/art/review/warlord-remodel/concept-v006-4options.jpg.

**2026-11-07 the user picked 「方案4」** (`DS_inferno_boss_warlord_v006_4.png`). The remodel of SK_Boss_Warlord plus the greatsword is approved and under way.

The selected design:
- horned helm with orange eye-slit faceplate;
- copper beast-head pauldrons;
- cracked copper heart-mirror;
- crimson front banner and rear cape;
- lamellar tassets;
- broad greatsword with a molten centre crack, cross guard, ring pommel and red tassel.

**Why:** user's choice; the 11-01 model stays in game until the new one passes Unity checks.

**How to apply:**
- Model the selected sheet faithfully. Only make the modelling-required changes: sword separate, A-pose empty hands, lava cracks as flat dark orange, flames/glow left to FX. No "improved" variants; see [[follow-user-concept-art]] and [[model-part-fx-separation]].
- Reuse the 11-01 pipeline in docs/art/boss-warlord.md: build_warlord_rig.py, warlord_anims_humanoid.py with 33 clips, sockets, and the boss-warlord / beats-warlord playtests.
