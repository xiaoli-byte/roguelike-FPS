---
name: unity-formal-dev-scope
description: "2026-10-17 user decisions for formal development: three Ch1 desert maps, Ch2 icefall map, Ch1 boss redesign as 旱魃, Unity Terrain tech"
metadata:
  node_type: memory
  type: project
  originSessionId: 4c50e5a1-faa4-4dc5-9090-a7e102e590aa
  modified: 2026-10-17T08:10:13.167Z
---

User framing (2026-10-17): the Three.js version only validated ideas; Unity is formal development that needs more detailed design and polish, not ports.

Decisions (question card):
- Chapter 1 (赤沙古道) gets THREE distinct maps, all wanted: 古道穿越戈壁 (open gobi: gravel plain, dunes, yardang groups, caravan road, beacon tower / Han wall / half-buried roofs / Mogao-like grotto cliff, sandstorm), 雅丹迷城 (yardang maze corridors, sunken-city rooftops), 沉沙古城 (city swallowed by dunes, walkable roofs, sand pouring through gates).
- Chapter 2 first formal map: 冰瀑栈道 (vertical frozen-waterfall canyon, cliff plank roads, ice bridges, icefall-top pool) — chosen for maximum contrast with Ch1's open terrain.
- Chapter 1 boss redesigned as 旱魃 (drought demon; lore source of the chapter's corruption — Apsara text says she was corrupted by 旱魃's sun fire), fought in a dried 月牙泉 basin, phases drain the spring. Replaces old 沙暴巨像 (boss_colossus).
- Terrain tech: Unity Terrain + custom stylized terrain shader (same lighting model as SF_StylizedLit), procedural heightmap drafts that artists can sculpt/paint later.
- Existing V2 Ch1 level plans (walled octagon courts) are what the user called "template-stamped" — do not rebuild them as-is. Ch2 V2 plans (Kunlun descent → 北冥) are good reference.

**Why:** user found the shared showcase plaza and walled-court layouts repetitive.
**How to apply:** write a design doc per map/boss and confirm before building; follow [[unity-critical-not-copy]]; see [[unity-migration]].
