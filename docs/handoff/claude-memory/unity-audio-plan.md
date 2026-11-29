---
name: unity-audio-plan
description: 音频烘焙：浏览器离线烘焙 Three.js 合成音效/配乐 → ogg；2026-11-27 起 bake.py 直接写 public/assets/audio（不经 Unity）；重烘焙的步骤与坑
metadata:
  node_type: memory
  type: project
  originSessionId: 4c50e5a1-faa4-4dc5-9090-a7e102e590aa
  modified: 2026-10-18T19:46:47.534Z
---

Unity 版音频 2026-10-19 做完（用户经协作会话转达"按推荐方案直接做"）。音色以 Three.js 的程序合成为准，以后可逐个换正式素材（同名 ogg 覆盖即可）。

**重烘焙**（Three.js 的 src/audio 配方改了之后）：
1. `python -I scripts/audio/bake_receiver.py <临时目录> 8765`（后台跑；要 ThreadingHTTPServer，单线程版会卡住导致页面 fetch 超时）
2. preview_start "dev" 打开 `/audio-bake.html`，页面自动渲完并 POST /done，接收器自己退出
3. `python -I scripts/audio/bake.py <临时目录>` → ffmpeg 转 ogg 直接写进 `public/assets/audio`（网页 src/audio/AudioBank 按清单加载；`--check` 只检查，`--partial` 并进现有清单）
（2026-11-27 前第 3 步写进 unity/ 再由 publish-audio.mjs 拷到网页；Unity 工程 11-28 已删）

**Unity 侧（历史，工程已删）**：GameAudio（Play / PlayAt / HoldBeam / SetMusic，第一次调用时自建）、CombatSounds（命中/破层/击杀）、MusicDirector（交战 combat、否则 calm）。敌人音效在各 AI 里显式调用（烘焙动画里的 sfx: 事件被同场盟友的声音污染，不能用）。测试：playtest-focus.txt 写 audio 只跑音频组。

**Why:** 记下流程和两个坑，下次改配方时不用重新摸索。另见 [[unity-critical-not-copy]]。
