---
name: ch4-concepts-631
description: 2026-11-17 第四章三张场景概念图（4-2 峡谷、4-4 海子、新备选图 4-A 雪域宫堡）+ 套件图 + 路线 / 配怪标注，都在 docs/art/concepts/ch4-631/；4-A 只有设计稿没建
metadata:
  type: project
---

2026-11-17 用户：「根据631法则出几张游戏场景概念图，要能够实现并且拆件、模块化的」，做到一半补了一句「还需要考虑地图路线规划和怪物设计」。

选了第四章缺的三张图（按推荐直接定，没问）：4-2 铁索桥峡谷、4-4 神山海子（两张在网页检视页只有白盒：`src/world/gorge/`、`src/world/haizi/`），加一张新备选图 **4-A 雪域宫堡**（攻山：草甸 +0 → 下院 +6 → 中台 +26 → 顶殿 +48，三条路上山，五处灵火点亮三处）。

产出（已提交推送）：`docs/art/concepts/ch4-631/`——每张图一张场景概念、一张套件图（件件分开、中性白光、固有色）、一张概念图叠标、一张俯视规划图、一张 631 六格自检；`README.md` 是总说明（631 对表、拆件表带层级 / 做法 / 尺寸 / 掩体级 / 顶替哪个白盒 kind、4-2 多波编制 38 → 77 只、4-4 转阶段小怪提案）；`docs/level-design/maps/4-A.md` 是新图设计稿；标注图由 `tools/route_maps.py` 画。

**Why:** Unity 冻结后第四章主线缺 4-2 / 4-4、图池缺第四章备选图，这三张在 Three.js 里马上用得上。
**How to apply:** 接着做就是按 README 第 5 节的顺序落到网页版（4-4 → 4-2 → 4-A），先出套件四视图再走 Tripo；位置以 spec.ts 为准，概念图只定层次、配色和件的样子。用户还没看过这批图，可能会有修改意见。相关 [[chuanzang-chapter]]、[[scene-composition-rules]]、[[route-encounter-first]]、[[far-layer-procedural]]、[[run-variety]]、[[asset-generation-route]]。

2026-11-18 补了可达性验证（用户追问后）：4-2 修 7 个点、4-4 修 2 个点，`scripts/plateau/reach_probe.mjs` 全部通过；4-A 纸面检查修了坡道（每段 17–27 m、升 4–7 m）、去掉二段跳、E8 挪到路上。README 3.3、maps/4-A.md 3.1 / 第 8 节验收清单。本机 node_modules 的 rolldown 原生库包缺 package.json，vite build 报 Cannot find native binding——用 `NAPI_RS_NATIVE_LIBRARY_PATH` 指向 `node_modules/@rolldown/binding-win32-x64-msvc/*.node` 绕过（reach_probe.mjs 自动设），没动 node_modules。11-18 晚 node_modules 已重装（原因见 [[worktree-disk-space]]：删 worktree 时连带删坏了主检出的 node_modules），`npm run typecheck`、`vite build`、两个探针不靠绕行都通过；探针里的绕行只在包缺 package.json 时才生效，留作后备。

2026-11-18 用户「重出概念图」：第二轮改成**在真实白模上重绘**——`tools/render_blockouts.mjs` 打包检视页（4-2 gorgeLab / 4-4 haiziLab；4-A 用按设计稿搭的 `tools/fortress_blockout.ts`）在无头 Chromium 渲染概念机位白模，同一台相机把点位 / 路线投影成 `tools/views/*.json`；白模 + 套件表图生图，叠标按投影画（被挡的半透明）。发现第一轮 4-2 的深 V 峡谷和真实地形（两岸草坡 + 石槽）不符。定稿 4-2 v5、4-4 v5（v6 改坏退回，代码压暗前景）、4-A v7。**以后场景概念图默认先出白模底图再重绘**，别纯文字出。坑：iife 打包要 define import.meta.url、alias three/addons → examples/jsm；机器内存紧时无头 Chromium 起不来（重试 + 结束残留 ms-playwright chrome）。

11-18 补 4-2 西桥头机位（铁索桥）概念图。坑：**4-2 检视页每帧把相机视角重置成 flight.fov（72°）**，只改 camera.fov 的截图其实是 72°，投影要按 72° 算（render_blockouts.mjs 已同时设 flight.fov）；图生图会漂移几个百分点，叠标以白模为准。

11-19 / 20 把 4-4 概念图落进网页检视页（`src/world/haizi/`：cliffs.ts 切面岩壳、glacier.ts 冰舌、DAWN 光照、CloudSky / MistStreams）。用户「只是布局像，细节不像」→ 逐块对；又说「**你先把远处的雪山还原！你可以做任何事，做shader也好 做管线也好**」→ 程序山怎么调都不像画，改成**绘景背景板**：`tools/make_far_matte.py` 从概念图裁远山 + 天、抠冰斗壁、两侧程序补画淡远山并各加宽 384 px → `public/assets/environment/haizi/far_mountains_matte.webp`；`farMatte.ts` 按出生点相机把像素反投影到 1.5 km 竖直面上（出生点逐像素对齐，不吃雾不过色调映射），东西岸核对机位 4-4e / 4-4w 不露缝。peak.ts 删了。**远景要和概念图一模一样时，绘景板比程序建模快且准**（对 [[far-layer-procedural]] 的补充：用户允许任何手段）。坑：file:// 无头页面加载贴图要 `--allow-file-access-from-files`（cdp.mjs 已加）；打包 `base: './'`；`.env` 里的 OpenAI 新 key 11-20 也没额度了（credit_balance_exhausted）。

11-21 用户看了绘景后：「这里穿帮了，而且光线也不是像概念图那样」（缺口 3D 地形平白一片 + 白雾墙）→ **投影绘景** `src/world/haizi/paintProject.ts`：整张概念图从出生点相机投到冰斗壁 / 冰舌 / 缺口 / 远岸 3D 地形（深度图判遮挡、近处渐出、道具用镜像纹理抹掉），出生点基本就是概念图，换位视差正确。**场景要和概念图一样时：远景贴绘景板 + 中景投影到粗模，比调程序着色有效得多。** 没做的：湖里金顶倒影（几何上看不到，要做得在湖面着色器里压缩远景倒影）。cdp.mjs 起 Chromium 的竞态（/json 先返回空列表）已修。
