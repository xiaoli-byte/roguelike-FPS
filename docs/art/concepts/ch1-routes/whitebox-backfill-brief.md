# 第一章白模回补（每个代理一张图）

仓库 I:\projects\roguelike-FPS（Windows，Git Bash）。所有汇报用简体中文。先读：`CLAUDE.md`、`docs/art/level-art.md`（地编准则）、`docs/art/concepts/ch1-routes/README.md` 的「白盒」一节、`src/world/desert/whitebox/types.ts`（白模数据格式，必读）、`src/world/desert/whitebox/assets.ts`（现成资产的真实尺寸）、你那张图的 `src/world/desert/whitebox/maps/<图>.ts`。

## 背景
用户 2026-11-27：「你的白模都没建完善好」。玩家视角的构图概念图（`docs/art/concepts/ch1-routes/views/<图>_<机位>.jpg`，机位 = spawn / s1 / s2 / s3 / s4 / exit，1-4 是 spawn / sB / exit）是拿白模同机位渲染图生图出来的：构图一致，但概念图里画出了大量白模没有的体块——屋顶和出檐、垛口、门楼、楼阁、塔、成片的房子、集市摊棚、围墙和断墙、残墩、石碑、树、远处的城墙角楼和台地。现在白模只是光板方盒子，崖面是光滑斜坡。用户要的是高保真还原概念图（原话：「时刻和概念图进行对比，光影也好、模型、特效也好，都需要高保真还原」「该放大对比就进行放大对比，细节很重要」）。

## 你的任务
把你这张图的白模补完整：**概念图每个机位里看得见的每一个体块，都要在白模同一机位的同一屏幕位置上有对应的体块**（位置、大小、高矮、朝向对上；带屋顶的要有屋顶的轮廓）。

工作循环：
1. 出白模同机位渲染：`node scripts/desert/whitebox-shots.mjs 5199 <你的临时目录> <图>`（开发服务器已在 5199 端口开着，不要自己起服务器；偶尔会崩，重跑即可；别的代理同时在改别的图的文件，页面可能中途热重载导致失败，重跑）。
2. 拼对照页：`python docs/art/concepts/ch1-routes/tools/make_whitebox_pairs.py <你的临时目录> <图>` → `<临时目录>/<图>_wb_vs_concept.jpg`（左白模右概念图），用 Read 看图。**必须放大看**：对每个机位再把概念图和白模渲染各裁成 2–4 块放大并排（自己用 PIL 裁），逐块列出概念图里有而白模没有 / 位置大小不对的体块。
3. 改 `src/world/desert/whitebox/maps/<图>.ts`，回到 1。至少迭代到每个机位的大中体块都对上（小件如陶罐、草不用白模管）。
临时目录用 `H:/Users/贺文渊/AppData/Local/Temp/claude/73ebea52974a0bcd/dc353880-c603-42aa-a0c3-af82fafb8010/scratchpad/wb-<图>/`。

## 规则（违反会弄坏游戏）
- **只改你那张图的 `src/world/desert/whitebox/maps/<图>.ts`**。不动别的图、`redo/`、`pieces/`、测试、脚本；不 git commit / push；不删别人的文件。
- 每个体块都要能在游戏里显示：体块必须带 `asset`（`assets.ts` 里的 ID，或下面「新件」表里的 ID），或者是地形图章（台地、沙丘、崖体、坡道用 `terrain` 里的 mound / poly / ridge / ramp，图章必须整个放在图内）。没有合适资产的体块：照样按概念图的尺寸摆上，写 `needs: '<件名>：<一句话说明，含尺寸>'`，并在回报里列进「要新做的件」清单——不要拿不像的旧件硬凑。
- 一件资产对应一组同名体块（`name` + `asset` 相同 = 同一件）：实心部分管碰撞，屋顶 / 出檐 / 门楣用 `canopy: true` + `clear`（悬空，只画不挡路）。参考文件里现成的 `gateway()`、`cloister()`、`shops()` 这类帮手函数的写法。资产会被缩放进这组体块的占地并集里，所以体块尺寸照资产真实尺寸 × 一个整体缩放来定，别压扁拉长（拉伸超过 1.7 倍编译会报）。
- 树：白杨照文件里（或 1-4.ts 的 `poplar()`）的写法——`needs` 以「白杨：」开头的细圆柱 + 悬空树冠，游戏里是程序化的树。枯树用 `asset: 'SM_Tripo_DesertDeadPoplar'` 的圆柱（见 1-1.ts）。红柳 `SM_Env_DesertTamarisk`。旗幡是特效层的事：在回报里列出「概念图里哪儿有旗 / 幡（坐标、高度、颜色）」，不要建体块。
- 玩法不让步：主线和侧翼路线、据点场地中心（半径的 45% 内）不许被新体块堵住或塞满；掩体高度只用 1.0–1.1 m（半身）或 ≥ 2.2 m（全身）；交战区中景不要竖一根根像人影的细柱。`spec.sights` 里的视线要保住。
- 每轮改完必须跑，全过才算数：
  - `node scripts/desert/whitebox-probe.mjs <图>` → 结尾「全部通过」
  - `node --test tests/desert-whitebox.test.mjs tests/desert-redo.test.mjs` → fail 0
  - `npx tsc --noEmit 2>&1 | grep "whitebox/maps/<图>"` → 没有输出
- 概念图是图生图，个别地标可能被挪了位置（比如画到了机位正中）。先按白模里地标的真实方位核对；概念图挪了位的远景地标，如果照它摆会破坏别的机位的视线或路线，就保持原位并在回报里写明。

## 新件（Tripo 正在做，今天内发布；发布前 `assets.ts` 里还没有它们，别写 `WB_ASSETS[...]` 取尺寸，直接写数字）
| asset ID | 是什么 | 宽 × 高 × 深（m，正面朝 +Z） |
|---|---|---|
| SM_Tripo_DesertAdobeWall | 浅黄夯土墙直段，两端切平可连排 | 5.69 × 3.5 × 1.63 |
| SM_Tripo_DesertAdobeWallEnd | 夯土墙断口（一头整墙、另一头台阶状塌下去露砖） | 7.5 × 3.5 × 2.89 |
| SM_Tripo_DesertBeaconKeep | 方形夯土烽燧（垛口、飞天壁画） | 10.78 × 16 × 9.77 |
| SM_Tripo_DesertAdobeRuinBlock | 土坯残墩（全身掩体） | 3.0 × 2.5 × 2.05 |
| SM_Tripo_DesertAdobeLowWall | 彩绘土坯矮墙（半身掩体，朱红波纹带） | 4.03 × 1.15 × 1.17 |
| SM_Tripo_DesertAdobeBastion | 夯土墩台 / 城墙角楼（垛口、壁画） | 11.27 × 13 × 6.94 |
| SM_Tripo_DesertAdobeShop | 二层土坯店铺楼（底层敞开店面 + 布篷，上层木构檐廊，灰瓦顶） | 7.1 × 8 × 4.27 |
| SM_Tripo_DesertWellPavilion | 朱柱灰瓦四柱井亭 + 石井栏 | 2.88 × 3.4 × 2.23 |
| SM_Tripo_DesertCliffNiches | 砂岩崖壁段，正面三个拱形佛龛 | 12.54 × 8.63 × 3.69 |
| SM_Tripo_DesertAdobePagoda | 圆形夯土塔（三层灰瓦檐） | 10.47 × 22.16 × 9.44 |
已发布可直接用的近期新件：SM_Tripo_DesertTimberGate（朱红木门框 9.16 × 6.8 × 3.02）、SM_Tripo_DesertWhiteStupa、SM_Tripo_DesertCaravanTent（5.18 × 2.8 × 3.81）、SM_Tripo_DesertCamelSkeleton、SM_Tripo_DesertDeadPoplar、SM_Tripo_DesertLowRockA / B。其余现成件看 `assets.ts`（深红褐的旧件 SM_Tripo_DesertHanWall / HanWallEnd / CornerTower / ShopHouse / Well 和概念图的浅黄夯土不符：新摆的体块用上表的新件；已有体块里的这些旧件也换成对应的新件，尺寸按新件重定）。

## 回报（最后一条消息）
1. 每个机位：补了哪些体块（一两句），还有哪些对不上及原因。
2. 「要新做的件」清单：件名、一句话造型说明、尺寸、用在哪儿、对应概念图哪个机位的哪一块。
3. 旗 / 幡清单（坐标、杆高或挂点高、颜色）。
4. 探针、测试、类型检查的结果（贴最后几行）。
5. 最终的对照页路径。
