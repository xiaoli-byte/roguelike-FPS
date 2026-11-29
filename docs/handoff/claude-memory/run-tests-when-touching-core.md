---
name: run-tests-when-touching-core
description: 给 StageDirector 这类游戏核心文件加 import 后要跑 npm test——测试按模块名打桩，新引用没桩会让整份测试加载失败
metadata:
  node_type: memory
  type: feedback
  originSessionId: 65ed0dbc-c028-46c3-8e1c-dda7ade65a53
  modified: 2026-11-17T13:39:38.371Z
---

2026-11-16 我在 `src/world/StageDirector.ts` 里加了 `import { UnityAtmosphereDressing } from './unityAtmosphereDressing'`（提交 21453b4e），只跑了 `npm run typecheck` 和实机进关，没跑 `npm test`。结果四份关卡导演的测试整份加载失败，是「Unity 迁移至 Three.js」会话发现并补了模块桩（06e48498）。

**Why:** `tests/*.test.mjs` 是把被测文件的依赖按模块名换成桩再加载的；核心文件多一个 import，桩表里没有就整份挂，类型检查发现不了。

**How to apply:** 改到 `StageDirector`、`Game`、`WaveRunner` 这类被测试直接加载的文件（尤其是新增 import）时，除了 CLAUDE.md 要求的 typecheck，再跑一次 `npm test`，把新模块加进对应测试的桩表。11-17 时 `npm test` 本身有 25 条和已发布模型 / 资产相关的失败（LOD、Tripo 资产、远景件），不是空气层引起的，看失败项要先分清是不是自己的。
