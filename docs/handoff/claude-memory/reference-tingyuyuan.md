---
name: reference-tingyuyuan
description: 11-25 用户推荐的参考场景《听雨园》（three.js 0.186 全程序生成的雨中园林，MIT）；拆解和落地清单在 docs/art/reference-tingyuyuan.md
metadata:
  type: reference
---

2026-11-25 用户：「你看看别人的场景是怎么做的，很精致很有氛围感！」给了 B 站视频 BV1ZFsW6oEdJ（7:14 起是「怎么做的」）和仓库 github.com/Wode44398/tingyuyuan（MIT，three.js 0.186 和我们同版本，作者用 Opus 5.5 做了 34 天）。

拆解写在 `docs/art/reference-tingyuyuan.md`：为什么精致（部分阴影 + 天空环境光 + AgX/程序化 LUT 调色 + 俯视高度图驱动整套天气 + 高度图推出的程序材质 + 交界处理 + 电影式取景）、他们的流程（零件先单独过关、材质广场、同机位逐轮挑刺、逐项开关查回归、闪点检测），以及按「每毫秒的观感」排的 10 项落地清单（前四项：出图 pass、Bloom、柔光、顶点烘 AO）和不学的（TAA、SSR、PCSS、DDGI、体积光步进）。

**How to apply:** 做场景观感、后期、材质、天气时先看这份清单；用户之后说「照那个做」就从清单第 1 项开始。他们的目标机器是 RTX 5090，学做法不学预算。相关 [[level-art-rules]]、[[atmosphere-matters]]、[[scene-composition-rules]]。

11-25 前四项已做（用户：「先做，如果性能不行再降级砍掉」）：`src/render/FilmPost.ts` + `FilmLut.ts`（出图 pass、Bloom、部分自动曝光）、`src/world/plateau/skyAmbient.ts`（天空探针 + 半透明阴影）、`HeightGrid.skyVisibility()` + `patchMaterial({ sky })`（地形 AO），接在 4-1 / 4-2 / 4-4 检视页；P / O 键和网址 post / bloom / lut / ae / soft / ao=0 对照；画质「低」自动降级。正式游戏（Game.ts 的 PostStack）还没接。

11-26 第 5、6 项（地表按高度混层 + 交界距离场 / 碎石）也做了，`src/world/plateau/contact.ts` + `materials.ts` splat 块，网址 ground=0 / contact=0 对照。

11-26 第 7、8 项（俯视遮挡图 `plateau/coverMap.ts` + GPU 雨 `plateau/rain.ts` + materials 的淋湿 / 积水块 + 4-4 湖面雨点圈）也做了，雷暴时下，网址 wet=0 关淋湿。1–8 项都还只接在三个高原检视页。

11-26 第 9 项环境声床也做了：`audio/ambienceWorklet.ts`（AudioWorklet 合成风 / 颗粒雨 / 江溪拍岸 / 雷）+ `audio/AmbienceBed.ts` + `plateau/ambienceSense.ts`（读遮挡图 CPU 副本、地形材质、水面坡度），`tests/ambience-bed.test.mjs`。
11-27 第 10 项流程工具也做了（清单 10 项全部完成，都只接在高原检视页）：`plateau-lab.html?matboard=1` 材质样板页；`plateau/lookdev.ts`（面板逐项开关、测开销、找闪点、进图预热、定格出图）；`node scripts/plateau/lookdev.mjs shots|toggles|fireflies|warm`（图在系统临时目录 roguelike-lookdev，不进仓库）。
坑：GPU 计时在这几张图上量到的是 CPU 节奏（每帧七百多次绘制、显卡空等），要把分辨率临时 ×2 让显卡成瓶颈；`renderer.compileAsync` 按画到屏幕的状态编，出图后期用不上，要 `FilmPost.compileScene`；截图要定格 uTime、从画布取，不然两张图之间雨水在动；脚本出图天气放外层（先晴后雷暴）。PIL 写中文字用文件名 'msyh.ttc'（这台机器系统不在 C 盘）。
无头 Chrome 里 AudioContext 一直 suspended 量不到电平：用页面里的 OfflineAudioContext 跑同一个处理器（processorOptions 传参）。
调试坑：后台标签页 rAF 不跑，`uTime` / 雷暴强度停在 0，会误以为 uniform 没上传——测之前先 `simulate`；屏幕空间拉出的面片注意绕序，反了被背面剔除。
