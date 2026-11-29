---
name: ch3-boss-fire-temple
description: "2026-11-08 3-3 boss arena re-skinned as 火神殿 (user's western temple image → Chu palace); warlord intro on terrace; FPS cover tiers; docs/art/fire-temple-33.md"
metadata:
  node_type: memory
  type: project
  originSessionId: 5de9093e-6372-4e91-9d59-fb0703a6a654
  modified: 2026-11-08T05:38:31.165Z
---

2026-11-08 the user sent an AI western-temple image, had it redrawn in our style (art/reviews/ch3-fire-temple/fire-temple-v2-1.webp), then said 「这个场景作为3-3的BOSS战场景，BOSS在王座那个平台进行演出，还需要设计一些我们FPS游戏的场景件」.

Done in `Level_3_3.Temple.cs` + `BuildArenaProps`: old 神范台 / 神范 / rock spire + ring removed; plaza keeps every warlord contract (BossArena rect x108–196 z120–208, FoundryChannels cross + basin, gates, threshold); terrace +10 (z 200–252) with 40-step stair + lava chute, Tripo hall/throne/fallen column (SM_Tripo_Zhurong*), boss spawns on the terrace edge (152, 203.5). `WarlordIntro` throne anchor now reads an `IntroFocus` child of the arena. Cover tiers: full = round bronze (Ding reused) / lying column, half = 1.1 m stone rail with bronze cap, vault = 0.7 m pale block.

**Why:** the user wants the concept realised as the actual boss fight, not a showcase; boss code has hard limits (34 m drop needs open sky, impact camera 13–15 m behind spawn, Map33Suite wants ≥5 surge channels).
**How to apply:** further 3-3 boss-area art goes through docs/art/fire-temple-33.md; keep the contracts table there in sync. Related: [[chuanzang-chapter]], [[scene-composition-rules]], [[atmosphere-matters]].
