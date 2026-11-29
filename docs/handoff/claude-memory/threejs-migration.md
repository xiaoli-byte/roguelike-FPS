---
name: threejs-migration
description: 2026-11-15 方向反转：删 Unreal，Unity 停止开发、一比一迁回 Three.js；计划 docs/threejs-migration.md；2026-11-28 Unity 工程已删除（快照 tag unity-final，删除 4a9088f6，守卫测试 tests/no-unity-deps.test.mjs）
metadata:
  node_type: memory
  type: project
  originSessionId: 81596268-fecf-4acf-9e0c-24ac1b644804
  modified: 2026-11-15T15:02:00.970Z
---

2026-11-15 用户：「把 unreal 的代码删除，把 unity 完全迁移到 threeJS 里，要使用 threeJS 一比一还原 unity 所做的。」另一会话转述用户确认「是，全部迁回」，已写进 CLAUDE.md「方向」一节（26a5f5c9）：新工作一律落 `src/`，不再往 `unity/` 加功能。

已做：Unreal（`unreal/`、`scripts/unreal/`、`tests/unreal-*`，从未入库）移到回收站；总计划 `docs/threejs-migration.md`（79346ffb，M0–M13 分期）；M1 场景（49ac6435）——Unity 导出器 `WebSceneExporter`（bridge.sh webexport → `exports/unity-levels-raw`，Git 忽略；11-25 从 `public/assets/unity-levels.next` 挪出，放 public/ 下会被 vite build 拷进 dist、正式包多 2.5 GB）→ `npm run unity:web:publish`（`scripts/unity/optimize-web-levels.mjs`：地形 GLB 只留材质、meshopt 无损、WebP、法线解包）→ `public/assets/unity-levels`（入库，343 MB）；网页 `src/world/Unity*.ts` 读场景文档。

**Why:** 用户认定网页版更好迭代（参考 crimson-loong 纯 Three.js 短片的氛围）；Unity 那一个月做的地图 / 首领 / 系统要原样带回来。
**How to apply:** Unity C# 是规格，数值以 Unity 为准，逐文件翻译；能导出的（场景、定义表）走导出器，不手抄。重新导出要用 Unity 编辑器，别的会话在用时别抢。不迁 GunfireOriginal*（商业游戏提取资源）。旧记忆 [[unity-critical-not-copy]]（批判式移植）说的是 Three.js→Unity 方向，现已不适用。网页独有的空气透视层（`src/world/Atmosphere.ts`）是用户要的、有意叠在 Unity 规格之上。相关：[[unity-migration]]、[[git-workflow]]。

坑：vite 开发服务器曾对所有 html 请求不响应——另一会话当时用「单入口 vite build + 静态服务器」绕过去；根因是监视 `gunfire-reborn-replica` 符号链接（F 盘整个 Unity 工程，chokidar 跟进去）等目录，49ac6435 已在 vite.config.ts 排除；浏览器面板隐藏时截不了图，用 `scripts/plateau/cdp.mjs` 无头 Chromium，停任务后要手动杀它留下的 chrome.exe。

2026-11-26 用户（看到第一章重做在读 Unity 导出的场景文件）：「现在是要从unity迁移到threeJS，以后unity是要删除的」。
**How to apply（补充）:** 新做的东西不能在运行时依赖 Unity 导出物（`public/assets/unity-levels/` 的场景 JSON、mechanisms.json、volumes.json、textures、boundary）——那批会跟 Unity 一起删。要借 Unity 的数据（波次、奖励、贴图）就一次性搬进 `src/` / 自己的资源目录，之后不再读原件。第一章重做（[[ch1-full-redo]]）照此办：场景文档和机关数据由白盒编译器自己生成。

2026-11-26 同日用户又说：「不能有任何依赖unity的代码」。
**How to apply（再补充）:** 范围不只新东西——删掉 `unity/` 和 `public/assets/unity-levels/` 之后，运行、build、typecheck、test 都要照常：src 运行时不读这两处；scripts 里不留读 `unity/` 的导出 / 比对脚本（一次性转换跑完即删）；测试的期望值照 C# 抄成常量（注释注明出处），不去打开 `unity/` 下的 .cs / 场景 / 资产。迁移代理的规则里要写明这一条，审查时把新增 Unity 依赖当 blocker。

2026-11-26 用户对删 Unity（P1）的三个决定：unity/ 下没提交 / 未跟踪的改动**先提交成「Unity 最终快照」、打 tag unity-final 推送，再删目录**；本机未入库的 exports/unity-levels-raw、Library/GunfireBundles、logfile/、根目录空 Assets/ **一起删**；用户级配置里的 unity-mcp 服务器（~/.claude.json）和 ~/.claude/skills/unity-mcp-skill **移除**。gunfire-reborn-replica 复刻工程这次不处理。去依赖方案与查漏：会话 81596268 的 scratchpad audit.json（易丢，要点已写进迁移计划时以计划为准）。

2026-11-28 P1 做完：快照 32a7f687 + tag `unity-final`（已推送）→ 删除提交 4a9088f6（unity/、public/assets/unity-levels/、scripts/unity/、只出 Unity 资产的生成脚本 liangu_anims.py / 龙卷 build_tornado.py；手 K 动画脚本默认输出改到 `art/source/characters/<资产>/anim/_tmp/`）→ 守卫 10ee2055。干净检出验证：typecheck / build / build:labs 通过，测试 1433 条 0 失败。本机目录删了，unity-mcp 服务器和技能已移除。
**How to apply（删除之后）:** 查 Unity 源码一律 `git show unity-final:unity/<路径>`，不要重建 `unity/`。`tests/no-unity-deps.test.mjs` 扫入库代码里读写 unity/、unity-levels、unity-gameplay 的路径字面量（只扫 git 跟踪的文件；工作区里别人的旧未跟踪文件如 art/tools/map_replica_weapon_sources.py、scripts/unity/optimize_web_export.py 还指着 unity/，不是我的，没删）。M14 还剩：R1/R2 改名（Unity* 模块名、动画 JSON 的 `unity: 'keyframed'` 等数据键）、P5 烘掉 Unity 约定、M11b 第二三段（要和枪械那条线协调）。
