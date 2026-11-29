---
name: scene-composition-rules
description: 2026-11-04 user sent 7 Giraffe游戏美术 videos and said study them well — scene art now follows docs/art/composition.md + composition_check.py
metadata:
  node_type: memory
  type: feedback
  originSessionId: 9fe459cf-5fc1-4f96-8972-1acc2088bcd8
  modified: 2026-11-06T15:57:05.664Z
---

On 2026-11-04 the user sent seven Bilibili videos by Giraffe游戏美术 (composition traits, 631 rule, 8 composition laws, GPT+Tripo workflow, level art for shooters) and said 「那3个视频你要好好学」. I studied the AI subtitles and wrote them up as the project standard in `docs/art/composition.md`, with the self-check script `scripts/unity/composition_check.py`. The script's thresholds are calibrated on the user's 3-3 throne reference image, which comes out at exactly 60/31/9 colour and 64/33/2 density.

**Why:** the user said chapter 3 looks 「太脏」 and keeps sending composition material; they want principled art direction, not ad-hoc tweaks.

2026-11-06 the user caught me starting a scene kit after only skimming the art docs (「你有没有看美术的那些文档？composition.md看了吗？README.md看了吗」) and said 「要把这份文档仔细阅读，作为场景的美术管线指南」.

**How to apply:**
- Before ANY scene concept, kit split, modelling or scene build, read `docs/art/composition.md` and `art/README.md` in full (not grep) plus the chapter look doc (e.g. `docs/art/ch3-look.md`); bake their rules into every prompt (no commercial game names, thick simple shapes, no fine seams/cracks/carvings, no mid-range fake-human verticals like banner poles / tall lantern posts, asymmetric nameable landmarks, Tripo texture 「去光处理」 on).
- Every scene or art pass follows the doc's order: big shapes → leading lines → lighting (lock exposure first) → colour areas by 631 → small props last.
- Enemies-first beats pretty composition: keep background value in a narrow band and reserve top saturation for gameplay.
- Briefs to map and art agents must require composition_check stats, and a grayscale shot with enemies in it.
- When the user sends more art videos, fetch the subtitles (bilibili player wbi/v2 API from their logged-in Chrome tab) and fold them into the doc.

Related: [[feel-over-realism]], [[follow-user-concept-art]], [[open-level-design]].
