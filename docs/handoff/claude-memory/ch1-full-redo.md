---
name: ch1-full-redo
description: 2026-11-24 第一章全部场景重做：路线概念图（已批）→ 11-25 白盒五张全过探针、体块对上已有资产（f8c7d3a2）；出完图必须逐段 review；尽量复用已生成的美术资产
metadata:
  node_type: memory
  type: project
  originSessionId: dc353880-c603-42aa-a0c3-af82fafb8010
  modified: 2026-11-25T14:00:00.650Z
---

2026-11-24 用户：「你先给我生成关卡路线概念图，第一大关全部场景重做」，我开始写程序白盒工具时被打断：「你先用 chatgpt 来生成图片给我看」；成品发过去后用户圈出 1-A 金线竖直爬九层楼问：「这条线路确定能走吗？你做完图也需要 review 一下」。

已交付（72dbd336 + 复核改稿，已推送）：`docs/art/concepts/ch1-routes/`——1-1 / 1-2 / 1-3 / 1-4 / 1-A 各一张斜俯瞰路线概念图（金线主线按顺序穿四个据点、白线侧翼、驻守点 / 入场点 / 藏宝）+ 中文图例说明 + 章节总览；提示词、改稿清单、`tools/gen_route_concepts.py`（gpt-image-2.6-sunburst，支持 `--ref raw/{m}_v2.png --extra prompts/{m}_v3_changes.txt` 并行改稿）、`tools/make_sheets.py`。重做的是空间版面（1-1 整片能走的戈壁盆地、1-2 辫状河道迷宫、1-3 圆角城 + 沙丘灌城、1-4 绕泉环线与荫蔽、1-A 月牙形长崖登高），玩法内容照现有设计稿。用户还没回复版面定不定。

**Why:** 用户等了几轮只看到基础设施没看到画面，要先看图再谈搭建；又发现我没审图就交，线爬墙。
**How to apply:**
- 用户要概念 / 方向时，先用 ChatGPT 接口快速出图给看（几分钟内），别先造工具；精确白盒 / 叠标放到版面定了之后（见 [[ch4-concepts-631]]）。
- 带路线的图出完必须自己逐段放大复核再发：线只能落在可走的地面 / 坡道 / 台阶 / 栈道上，不爬墙 / 立面、不翻岩脊、不越沿；入场点只放在真开口；主线要穿过全部必清据点。查出问题用「参考图 + MANDATORY CHANGES + 一条总规则」改稿，改完再复核一遍。汇报里写明只做了画面复核还是实测过（[[route-encounter-first]]）。
- 竖向通道别设计成「楼内上去」（九层楼梯间没法打）：用看得见的外挂栈梯、坡道、沙堆坡、之字石阶。
- bash heredoc 里有奇数个英文撇号（wall's）会报 unexpected EOF：这类文本用 Write 工具写文件。
- 之前按「叠在 Unity 数据上的美术重建层」做的 `src/world/desert/`（框架 + farLayer / terrainSculpt / sandFx / props + reach.mjs / ch1-shots.mjs，未提交）在「全部重做」下是否沿用要等版面定稿再定；1-1 / 1-2 搭建工作流和 Tripo 五件新模型工作流 11-22 因周用量上限中断，没有产出。相关：[[level-art-rules]]、[[asset-generation-route]]、[[open-level-design]]。

2026-11-25 用户批准版面（「可以，搭白盒」），又说「尽量复用原来的已生成的美术资产」。已交付 f8c7d3a2：`src/world/desert/whitebox/`（一图一份数据：地形图章 + 体块 + 点位 + 走法 + 视线）、探针 `scripts/desert/whitebox-probe.mjs`（0.5 m 行走面，迈 0.45 m、每格坡度 > 40° 站不住、主线宽 ≥ 4 m / 最陡 ≤ 32°、怪按体宽、视线跳过地标自身半径）、检视页 `desert-lab.html`、复用清单 `whitebox-assets.mjs --report`（assets.ts 从 manifest 生成 59 件；体块标 asset / sink / needs，五图共 418 处复用）、对照图 `docs/art/concepts/ch1-routes/whitebox/`、测试 `tests/desert-whitebox.test.mjs`。1-2 / 1-3 / 1-4 / 1-A 由四个代理并行搭（只改各自 maps 文件）。
**待用户定**：要新做的件（胡杨枯木、半埋驼骨、白杨、九层楼、贴崖木栈梯）；1-4 环线不穿月泉阁敞厅（现成阁件开间 1.8–2.8 m 过不去）；1-3 坐像无罩殿。
2026-11-25 用户选「照现在这样」（新件照清单出），又说「和概念图不一样的两处你也要补齐」→ 1-4 环线改穿月泉阁敞厅 + 长廊 + 门楼、1-3 坐像罩殿（1f929373）；七种新件全程序化（src/world/desert/pieces/，两个代理在做）；玩家视角构图概念图 27 张（a3919259，views/）。用户看旧 1-1 截图说「这个佛像远景做的很不错」——旧 1-1 出生点左前方约 40°、244 m 外放大 2.2 倍的 SeatedColossus 坐在沙丘顶上：重做的 1-1 要保留这尊远景坐佛（同视角大小）。
**How to apply（补充）:** 复用已有资产时先查件的实际尺寸和可走性——台阶件 Stairs 是 43° 走不上、月牙阁外楼梯约 50°、城墙 / 角楼 9–13 m；白盒体块按资产真实尺寸摆，换件才一对一。之前那批「叠在 Unity 数据上的美术重建层」（src/world/desert/ 里 whitebox 以外的文件 + StageDirector 等挂点）仍未提交，等白盒定了再决定沿用还是删。

2026-11-26 进游戏：白盒编译器 `src/world/desert/redo/`（compile.ts 纯数据 / runtime.ts 运行时 / play.ts 玩法数据 / maps.ts 每图补充 / active.ts 开关），网址带 `redo=1` 才走重做版（美术搭完再改缺省）。用户「以后unity是要删除的」→ 重做版不读 unity-levels 任何东西：波次奖励等一次性搬进 play.ts，地形贴图在 public/assets/desert/terrain，文档 / 机关 / 水体都由编译器生成；tests/desert-redo.test.mjs 锁住。七件新件全部做完（flora / bones / timber / yuequanHall / statueHall / nineStorey / timberStairs，REDO_BUILDERS 按件名接进来，tests/desert-timber.test.mjs 24 项度量）。提交：54fdc771、83292733、1d520af1、f0a53078。
**How to apply（补充）:** 游戏里验：`?debugStage=1-x&redo=1&debug`，开始游戏 → 选英雄确认（右下红钮），`window.__ctx` 查 stage / water / enemies；unity-map.html 检视页没有玩家和事件总线，有水的图（1-4）在那里会崩，用游戏验。下一步是光影雾（现在全章是同一片阴天云）、构成（1-3 出生看城太平、1-A 崖后台地、1-1 烽燧狼烟）、特效、细节散布，然后把 redo 改成缺省。

2026-11-26 光影雾（用户：「接着做光影雾」）：每张图的光、天、雾、调色、远景剪影全在 `redo/maps.ts` 的 `look`；远景地面 + farLayer 剪影接在 runtime。验法：`node scripts/desert/redo-poses.mjs` → `CH1_QUERY='&redo=1' CH1_FOES=0 CH1_ASSETS=0 CH1_GUN=0 CH1_NOFOG=0 node scripts/desert/ch1-shots.mjs <端口> docs/art/concepts/ch1-routes/game/<轮次> docs/art/concepts/ch1-routes/game/poses.json` 后台跑（每张图 5–10 分钟），`make_game_sheets.py` 出 概念图 | 上一轮 | 这一轮 对照页，再看去色拼图。坑：截图脚本每张图重开页面，跑的中途改 maps.ts 会让后面几张图拍到新参数（一轮里新旧混着）。

2026-11-26/27 构成（用户：「接着做构成」）：e89edf80。拍两轮 game/v4、v5 对构图概念图：1-3 寺塔 31 m + 井亭 2.4 倍、1-1 烽燧 ×1.36 + 雅丹陡壁平顶 + ④ 营地南沿背景块面、1-4 碗沿峰鞍 + 南鞍露出抬到 140–380 m 的远景沙海、1-A 崖顶北边图内起 56–58 m 后崖、砾石贴图 2.6 m 一铺。
**How to apply（补充）:** 白盒图章必须放在图内（x ∈ [0,W]、z ∈ [0,D]）——编译器 buildField 图外沿图边续高度，图外的图章不算。圆鼓包上挂岩件会被吞掉，别靠放大件来罩（fitAsset 会连排成一串拉扁的小件），改陡壁平顶（flat ≥ 0.7）让地形岩层纹出形。构图概念图是图生图，会把地标挪到机位正中（1-3 ④ 的寺塔其实在画外 70°），对照时先查真实方位再判断「缺东西」。还差：近景明度（路 / 沙最亮）、1-1 雅丹陡壁显斑点、1-3 出生前景空——都留给细节 / 特效。

2026-11-27 特效 + Tripo 新件 + 第一轮高保真对照（用户：「接着做特效」「改用tripo的地方就用tripo」「时刻和概念图进行对比……高保真还原」，见 [[concept-high-fidelity]]）：
4cf458be 特效（sandFx.ts 五样沙尘、banners.ts 旗幡、redo/fx.ts + fxMaps.ts 每图一份、白杨落叶 / 浮尘）；fccee08e Tripo 八件（木门框、白色覆钵塔、帐篷、驼骨、胡杨枯木、卧石 A/B、夯土残门未用）+ 1-1 出生第一眼照概念图逐项补 + stormWall.ts 天边沙暴墙。
**How to apply（补充）:** 截图脚本的图名参数是逗号分隔（`1-2,1-3`），空格分开只拍第一张；跑截图时别改 src（vite 热更新会让正在拍的页面重载）。旗幡这类标准材质在场景里背光面全黑（没有给标准材质的环境光）——用「布色 × 0.42 自发光」补。Tripo 去光纹理彩度偏高，发布前 tone_match.py 压 Lab a*/b*。图章（含远景台地 / 后崖）必须放在图内，图外的高度场是沿图边续的。还差的逐项清单在 docs/art/concepts/ch1-routes/README.md「对照概念图还差的」：最大的是地面细节（近景砾石路肩、枯草、碎石、车辙），下一步做散布。

2026-11-27 地面散布（用户：「做地面散布」）：e6680e86（本地 master 落后时按 [[git-workflow]] 在临时索引重放推送；本地留着同内容的 d41c694e）。groundScatter.ts（干草 + 小石块按白盒地面材质定密度、路肩加密；沿路贴地一条乘法压暗带画车辙 / 路肩 / 路面灰褐），四张图的平地从沙改成砾石，路面分层改成砾石 + 龟裂土为主。
**How to apply（补充）:** 贴地的带子自己拼索引时先确认绕向朝上（这次反了，整条被背面剔除，游戏里怎么调颜色都看不见）——游戏里排查：`?debug&dev&debugStage=1-x&redo=1` → `__game.startRun(__ctx.heroes[0].id)` → 在 `__ctx.scene` 里按名字找网格，改成纯红 / 关深度测试来分辨「没画」还是「被挡」。概念图里能走的平地和路都是灰褐砾石 / 压实土，亮黄沙只在沙丘上。

2026-11-27/28 放大对比 + 白模回补（用户：「该放大对比就进行放大对比…该用tripo建模就用tripo建模！该用贴图就用贴图」「你的白模都没建完善好」）：13322db7（逐图还原一：地面色调、1-2 太阳、积云）、a0df6a86（专门生成的砾石 / 土路贴图 desert_terrain_textures.py、金莲纹旗幡贴图 desert_banner_texture.py、调色回冷、第二批 Tripo 十件定义 REFS、make_zoom_sheets.py / make_whitebox_pairs.py、whitebox-backfill-brief.md）。
11-28 五张图白模回补全部提交、Tripo 第二批十件全部发布（土塔因壁画人脸错位重出）；剩下的件 / 材质清单在 docs/art/concepts/ch1-routes/README.md「对照概念图还差的」。
**How to apply（补充）:** 顺序是 概念图 → 白模回补（make_whitebox_pairs.py 逐机位对，概念图里每个体块都要在白模里对上）→ 光影 → 特效 → 细节 / 换件，不能跳。原沙漠调色是偏冷的（色温 −9.5、饱和度 −11），别在 look.grade 里改暖——灰褐贴图会被染橙；量颜色用「贴图本色 vs 概念图同一块 vs 游戏截图同一块」三个数对。并行子代理别一次开满（用量上限），分批。子代理被限额打断后用 SendMessage 续跑（保留上下文）。
**How to apply（11-28 补充）:** 白模改了路线后先跑 `node scripts/desert/redo-poses.mjs` 再拍游戏图，否则机位是旧的；新件进游戏要用游戏截图（不是白模检视页）对概念图——这轮查出：件被地形埋掉（单面壳模型）、太阳方向和概念图镜像（1-3 238°→315°、1-A 236°→165°，按各机位朝向算太阳在左 / 右 / 前 / 后）、Tripo 件的重 AO（运行时减半）。量色用 scratchpad 的 sample_cmp.py 思路：同机位同一块的明度 / 彩度 / 色相。子代理被 Fable 周限额挡住时，续跑仍走原模型会再失败——用 Agent 的 model 参数换模型新开，把原任务说明和磁盘进度交给它。
