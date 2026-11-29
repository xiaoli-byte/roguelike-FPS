---
name: slice-1-1-scope
description: "2026-10-18 agreed scope for the first playable Unity slice of level 1-1 (hero, weapons, enemies per site, rewards)"
metadata:
  node_type: memory
  type: project
  originSessionId: 4c50e5a1-faa4-4dc5-9090-a7e102e590aa
  modified: 2026-10-18T08:01:46.198Z
---

User chose (2026-10-18) the 1-1 古道穿越戈壁 playable slice scope, all recommended options:
- Hero 燎 (爆竹游侠, internal id fox, red-panda model/arms): SMG starter, E 燃爆雷 grenade, Q 尾焰火灵, passive +20% vs burning.
- Weapons: SMG + revolver + shotgun (2 slots, 1/2 swap), all hitscan; revolver/shotgun come from chests.
- Enemies by site per docs/level-design/unity-maps-v1.md: ① jerboa_blade + scorpion_archer, ② mirage_toad + jerboa, ③ tomb_beast + apsara, ④ mixed + fire_rat + one elite. Sandstorm deferred. Build site ①→④ in order, each playable as it lands.
- Rewards: kill drops (coins/ammo/health), one chest per cleared site (weapon or upgrade), 8–10 stat-only scrolls as 3-choice.

Status 2026-10-18: all of the above implemented (committed ef83fa8) and passing `bridge.sh playtest` end to end (4 sites → chests → exit portal → stage-complete). Damage numbers now merge per target. Still open: enemy HP bars, audio, sandstorm, 1-2 level.
2026-10-18 later: demo week-1 element work landed in Unity (shock/corrode/stun/slow, 4 reactions in Combat/ReactionSystem.cs, launcher/beam/stormpod; chest ① beam, ③ stormpod, test weapon rack at spawn), playtest shows all 4 reactions in real fights. Not yet: detonate/collapse/forced reactions, reaction scrolls, element-damage stats.
Compile check without the editor (user often sits in Play mode, bridge then rejects): `python scripts/unity/csc_check.py` (reuses Unity's Bee .rsp + bundled Roslyn).
Playtest gotcha: Play mode freezes on frame 1 when the Unity window is unfocused (runInBackground=0) — Playtest.cs now forces it during tests; never edit scripts while a playtest is running (recompile kills the runner).

**Why:** Unity port had zero gameplay; user wants to play chapter 1 asap, slice first.
**How to apply:** port Three.js logic critically (see [[unity-critical-not-copy]]), numbers from src/ (weapons/WeaponDefs.ts, enemies/types/*, combat/Combat.ts). Related: [[unity-formal-dev-scope]].
