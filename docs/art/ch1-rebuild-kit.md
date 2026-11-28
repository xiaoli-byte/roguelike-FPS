# 第一章重建件（2026-11-22，1-1 / 1-2 场景重搭）

1-1 / 1-2 按 [level-art.md](level-art.md) 重搭场景时补的 5 件 Tripo 新模型。登记在 `art/pipeline/registry.toml` 末尾「第一章重建件」一节（`style_theme = "silkroad"`），
定义与提示词在 `art/pipeline/tripo_studio/ch1_rebuild_kit.py`。11-27 构成 / 特效那一步又补 3 件（白色覆钵塔、驼队帐篷，登记在「第一章重建件 · 补」；驿站木门框，照 1-1 出生第一眼的构图概念图做）。

## 1. 生产路线

1. 登记：`python art/pipeline/tripo_studio/ch1_rebuild_kit.py registry` 打印登记段，追加到 registry.toml。
2. 四视图：OpenAI 图像接口（`lib/openai_image.py generate()`，`gpt-image-2.6-sunburst`，2048×1152，quality high，一张 25–40 秒）。
   - `ch1_rebuild_kit.py concept <ID> --round N [--extra "..."]`：调用前把 `art/pipeline/.env` 的 `OPENAI_API_KEY` 强制写进 `os.environ`（系统变量里有一把没额度的旧 key），原图和调用记录（用量、请求号）落在 `tripo_studio/sheets_raw/<ID>_r<N>.png/.json`，实际提示词在 `tripo_studio/prompts/<ID>_r<N>.txt`。
   - 提示词：一行四视图（前 / 左 / 后 / 右）、纯白底、中性白光只画固有色（不烘明暗 / AO）、厚实简化大形、第一章配色，< 2500 字。
   - 登记：`register_sheet.py` 写死了 Tripo 图片页的出处，这批用同样逻辑、但把 OpenAI 调用记录写进 `asset.json` 的脚本登记（会话临时目录 `reg_openai.py`，逻辑与 register_sheet.py 相同），审核人 `Claude AI visual review`（用户授权免审）。
   - `crop_inputs.py <ID>` → `tripo_studio/inputs/<ID>/{front,left,back,right}.png`（1024² 透明底，统一比例）。
3. Tripo Studio 多视图智能网格 P2.0 → 纹理生成（去光、4K）→ 导出 GLB 4k → `wait_dl.py` → `archive.py`。
4. `run_pipe.py <ID>`（import → build → validate → review）→ `texture_clean.py hp <ID> --preview` 量紫偏 → `tone_match.py measure <ID>` 量彩度 → 必要时 `tone_match.py apply <ID> --factor … --run`（见第 5 节）→ `ap.sh <ID> "<备注>"` 发布。Unity 已冻结，不跑 `unity_export.py` / `bridge.sh`。

## 2. 资产表

发布件在 `public/assets/props/<ID>.glb`，尺寸取 `public/assets/manifest.json` 的 bounds（X 宽 × Y 高 × Z 深，m，脚底 y = 0、轴心居中）。
构建按登记尺寸等比适配、先顶到上限的那一轴说了算，所以有几件比登记的小；「摆放」一栏是想回到登记尺寸时场景里该乘的等比缩放。

| ID | 中文 / 用途 | 登记 W×H×D | 面数（目标 → 实得） | 发布 X×Y×Z | 摆放 | 版本 |
|---|---|---|---|---|---|---|
| SM_Tripo_DesertPosthouseGate | 驿站残门（1-1 出生点前门框） | 9.8 × 5.5 × 3.2 | 15000 → 14970 | 8.96 × 4.87 × 3.58 | ×1.13 → 10.1 × 5.5 × 4.05（门洞约 4.3 m） | v002 |
| SM_Tripo_DesertLowRockA | 风蚀卧石·长（半身掩体） | 3.6 × 1.0 × 1.9 | 6000 → 5870 | 3.65 × 1.00 × 1.89 | ×1 | v002 |
| SM_Tripo_DesertLowRockB | 风蚀卧石·块（半身掩体） | 2.2 × 1.2 × 1.8 | 6000 → 6107 | 1.78 × 1.20 × 1.59 | ×1（高度已是 1.2 m 掩体高；要 2.2 m 宽得 ×1.24，高会到 1.5 m） | v002 |
| SM_Tripo_DesertCamelSkeleton | 半埋驼骨（近景叙事件） | 3.2 × 1.0 × 1.6 | 8000 → 8786 | 2.70 × 0.99 × 1.79 | ×1；要 3.2 m 长 ×1.19 | v002 |
| SM_Tripo_DesertDeadPoplar | 胡杨枯木（1-1 干河床两岸） | 4.5 × 5.5 × 4.0 | 12000 → 12153 | 4.11 × 5.50 × 4.12 | ×1 | v002 |
| SM_Tripo_DesertWhiteStupa | 白色覆钵塔（1-2 ③ 塔尖广场地标，立在 10 m 塔座上） | 12.2 × 19.8 × 12.2 | 16000 → 15356 | 13.66 × 19.07 × 12.62 | ×1.04 → 19.8 m 高；X 含两侧积沙，塔座顶面要留 ≥ 14 m | v002 |
| SM_Tripo_DesertCaravanTent | 驼队帐篷（1-1 ④ 营地，全身掩体） | 5.4 × 2.8 × 3.4 | 9000 → 8354 | 5.18 × 2.80 × 3.81 | ×1 | v002 |
| SM_Tripo_DesertTimberGate | 驿站木门框（1-1 出生点门框，褪色朱红） | 9.4 × 6.8 × 2.8 | 14000 → 13617 | 9.16 × 6.80 × 3.02 | ×1 | v002 |

八件都是 v002：v001 是 Tripo 原贴图，v002 只换了调过彩度的底色（几何、UV、法线、ORM 不变，见第 5 节）。

## 3. 四视图

| 件 | 采用 | 轮次 | 说明 |
|---|---|---|---|
| PosthouseGate | r3 | 3 | r1 / r2 门洞只有约 3.5 m（按 5.5 m 总高折算）；r3 把高墩写成 1.8 m 宽、门洞「大于两倍墩宽、等于高墩高度的四分之三」，门洞约 4.3 m。登记尺寸按画出的比例改成 9.8 × 5.5 × 3.2（前视 1.83、背视 1.93、侧视 0.6 含断梁和积沙） |
| LowRockA | r1 | 1 | 钝头在前视左、尾巴在右；侧视宽高比 1.9–2.0，登记深度改成 1.9 m |
| LowRockB | r2 | 2 | r1 腰收得太细（帽檐从 0.55 m 起，半身掩体底下全透）；r2 加「腰只比帽窄一点（约 75%）、帽占上面三分之二、条带淡」 |
| CamelSkeleton | r1 | 1 | 骨架画成伏卧（脊椎在上、肋骨两侧下弯），读得清、骨头够粗，保留 |
| DeadPoplar | r1 | 1 | 画出的背视不是前视的镜像（剪影 IoU 0.79 / 镜像 0.77），四个方向各画了一棵树；背视改用前视镜像，左 / 右保留 |

## 4. Tripo 任务与积分

2026-11-27 00:24–00:59（北京时间），Claude in Chrome 里已登录的 Tripo Studio（界面英文）。设置八件相同：Smart Mesh（智能网格）→ 多视图（Front = front，Left / Right / Back = left / right / back），AI 模型 **P2.0**（下拉里只有 P2.0 和 P1.0 - Fast），拓扑三角面，生成数量 1；纹理用左侧 Texture 模块：Remove Lighting（去光）开、4K。导出 GLB、贴图 4k，文件名 = 资产 ID。
任务地址都是 `https://studio.tripo3d.ai/workspace/generate/<任务>`。

| 件 | 任务 | 面数 | 积分（网格 + 纹理） |
|---|---|---|---|
| CamelSkeleton | `1189f48a-509a-45b0-9c3a-8f988e48a8f6` | 8786 | 100 + 20 |
| DeadPoplar | `946940e6-4e5d-413e-9e66-fd408f113a22` | 12153 | 100 + 20 |
| LowRockA | `7c4d211b-af25-4b52-a383-d0b37627f9af` | 5870 | 100 + 20 |
| LowRockB | `e6c19954-c0dc-4a66-956e-76af4f862354` | 6107 | 100 + 20 |
| PosthouseGate | `9c87c50e-7f9a-470a-9ae8-7cf1e5093acf` | 14970 | 100 + 20 |
| WhiteStupa | `b9058d92-64a2-41d5-8a91-348afbe1e626` | 15356 | 100 + 20 |
| CaravanTent | `de244b9c-bcb6-4bcd-8b20-b6a50b571153` | 8354 | 100 + 20 |
| TimberGate | `99f15fea-410f-4c96-b5d2-69b3d1eacab5` | 13617 | 100 + 20 |

合计 **960 积分**，每件一次成形、没有重生成。导出 GLB 4k 不扣积分（导出前后余额相同）。
4K + 去光的纹理生成现在是 **20** 积分（`archive.py` 写死记 30，这批的 inbox 收据已改成 20）。
账号余额 25200 → 23880（−1320）：多出的 360（用量记录里 00:30:29、00:51:01 和 00:53–00:54 之间各一次 Multiview to Model，00:31–00:33、00:52:32、01:00:15 各一次 Texture Generation）不是这批的，资产列表里也没有对应件，应是同账号的别的会话。

流程备忘：
- 槽位用 `file_upload` 直接传给四个 file input（Front / Left / Right / Back 顺序），换下一件前点四个垃圾桶清空，清完 file input 才会重新出现。八件没有一次静默失败，生成前都缩放核对过四槽有图。
- Topology 弹窗的面数会被记住；Remove Lighting / 4K 这次也保持住了（第一件手动开过，后面七件都默认开着）。
- 排队：一件网格出来就在资产列表点它 → 左侧 Texture 生成纹理 → 回 Model 清槽排下一件；导出一次一件，`wait_dl.py` 等落地再 Escape。点资产列表后列表会重排（正在生成的件插到最前），点之前看一眼地址栏 / 缩略图。
- 一个标签页跑完 8 次网格 + 8 次纹理 + 8 次导出，没卡（中途窗口尺寸变过一次，坐标要重新截图取）。

## 5. 审核中的修正

**彩度（八件都改了）。** Tripo 去光 4K 纹理和四视图的色相、明度大体一致，但彩度普遍高出一截（底色 vs 概念正视的 Lab 彩度中位数）：

| 件 | 底色 C50 | 概念 C50 | 比 | 处理 |
|---|---|---|---|---|
| CamelSkeleton | 42.8 | 28.9 | 0.68 | ×0.7 |
| DeadPoplar | 25.3 | 14.8 | 0.59 | ×0.7 |
| LowRockA | 73.0 | 49.6 | 0.68 | ×0.7 |
| LowRockB | 79.9 | 53.3 | 0.67 | ×0.7 |
| PosthouseGate | 63.6 | 45.2 | 0.71 | ×0.7 |
| WhiteStupa | 37.3 | 18.1 | 0.49 | 按分位数匹配（中位 ×0.5，相轮 / 朱带 ×0.8） |
| CaravanTent | 35.8 | 28.6 | 0.80 | ×0.8 |
| TimberGate | 57.0 | 38.2 | 0.67 | ×0.7 |

不改的样子：沙丘是橙黄颜料色、两块砂岩橙得像熔岩、夯土门墩明黄、白塔的灰泥成了奶油黄、木门框是新漆的正红而不是褪色朱红。`texture_clean.py` 量出来紫偏都是 0，它把饱和橙当熔岩色键原样留着，管不到这个。
用 `tone_match.py` 只缩 Lab a*/b*：原分辨率、不平滑、几何和 UV 不动，写成 `_tripo_inbox/<UTC>_<ID>_tone.glb`（收据记 `tone_match` 参数、`retexture_of_highpoly` 指回 v001），重新 import → build → validate → review 成 v002 再发布。
×0.7 比按中位数完全对齐略留一点彩度（胡杨按 0.59 会灰成一片）；白塔浅灰泥和铜相轮差得不一样多，均匀缩放要么灰泥还黄、要么相轮发灰，所以按分位数匹配。

**逐件：**
- TimberGate：按要求核过网格——两柱之间门洞通透、双层门楣之间的方木块彼此留空（网格里正面看是 4 块）、两只云纹雀替、左端旗杆、右柱内侧的流苏绳和两只流苏是单独垂下的件，没糊到柱子上；石础 + 积沙。剪影 IoU 0.876，尺寸 9.16 × 6.80 × 3.02 按高度适配、和登记吻合。
- PosthouseGate：形对（高墩、矮墩、斜搭断梁、断头垂落插沙、门洞约两倍墩宽），但剪影 IoU 0.673（正视 0.59）有一条警告——模型的墩比概念厚、积沙更宽，深度先顶到登记上限 3.68 m，等比下来只有 4.87 m 高；门洞净高按比例约 3.2–3.8 m，人走得过。没重生成（形没坏，再出一次大概率一样），场景里按 ×1.13 放回 5.5 m。
- WhiteStupa：方形两级台基、鼓座朱带、钟形覆钵、方座、约十三层相轮、宝盖、刹顶，四向一致；宽 13.66 m（含两侧积沙），比登记 12.2 宽。
- CaravanTent：左端叉杆立着、右端杆断一角塌、背面积沙、顶上靛蓝条带都在；正面门洞是智能网格做出的浅凹面（不是真的空腔），门帘系开、里面是比篷布略深的褐色，读得出门洞但不算黑。作全身掩体不影响，要更像敞开的门可以在门洞里补一块暗色贴花或靠场景阴影。
- LowRockB：腰约帽宽 75%，帽下不透，是可用的半身掩体；比登记窄（1.78 m 宽）。
- CamelSkeleton：长 2.70 m（登记 3.2），Tripo 把它做得短而厚，按高度适配。
- DeadPoplar、LowRockA：尺寸、形状都和登记吻合。

## 第二批（2026-11-27）

放大对比构图概念图之后重做的十件（用户：「该用tripo建模就用tripo建模」），登记在 `registry.toml` 末尾「第一章重建件 · 第二批」，定义与提示词同在 `ch1_rebuild_kit.py`。
11-27 晚登记四视图、开始建模，11-28 晚导出、审核、发布；中途主会话两次撞用量上限，由接手的代理按磁盘和 Tripo 资产列表的现状续做，没有重复生成已经成形的件。
**九件已发布，AdobeRuinBlock 还没有可用的网格**（原因和备好的输入见本节末）。

### 资产表

尺寸口径同第 2 节（manifest bounds，X 宽 × Y 高 × Z 深，m）。

| ID | 中文 / 用途 | 登记 W×H×D | 面数（目标 → 实得） | 发布 X×Y×Z | 摆放 | 版本 |
|---|---|---|---|---|---|---|
| SM_Tripo_DesertAdobeWall | 夯土墙直段（替换 HanWall） | 5.69 × 3.5 × 1.63 | 6000 → 5778 | 4.50 × 2.90 × 1.83 | ×1.21 → 5.43 × 3.5 × 2.21 | v002 |
| SM_Tripo_DesertAdobeWallEnd | 夯土墙断口（替换 HanWallEnd） | 7.5 × 3.5 × 2.89 | 7000 → 6987 | 6.70 × 3.50 × 2.56 | ×1 | v002 |
| SM_Tripo_DesertBeaconKeep | 方烽燧（1-1 主地标） | 10.78 × 16 × 9.77 | 16000 → 13502 | 10.42 × 16.00 × 8.68 | ×1 | v002 |
| SM_Tripo_DesertAdobeRuinBlock | 土坯残墩（全身掩体） | 3.0 × 2.5 × 2.05 | 6000 → — | 未发布 | — | — |
| SM_Tripo_DesertAdobeLowWall | 彩绘矮墙（半身掩体） | 4.03 × 1.15 × 1.17 | 5000 → 4718 | 3.92 × 1.15 × 1.31 | ×1 | v002 |
| SM_Tripo_DesertAdobeBastion | 夯土墩台 | 11.27 × 13 × 6.94 | 14000 → 14639 | 10.76 × 13.00 × 7.70 | ×1 | v002 |
| SM_Tripo_DesertAdobeShop | 土坯店铺楼 | 7.1 × 8 × 4.27 | 16000 → 13907 | 6.87 × 8.00 × 4.35 | ×1 | v002 |
| SM_Tripo_DesertWellPavilion | 井亭 | 2.88 × 3.4 × 2.23 | 9000 → 7551 | 2.80 × 3.40 × 2.24 | ×1 | v002 |
| SM_Tripo_DesertCliffNiches | 佛龛崖壁段 | 12.54 × 8.63 × 3.69 | 18000 → 17825 | 11.49 × 8.63 × 3.87 | ×1 | v003 |
| SM_Tripo_DesertAdobePagoda | 土塔 | 10.47 × 22.16 × 9.44 | 16000 → 15119 | 10.14 × 22.16 × 9.91 | ×1 | v002 |

除 AdobeWall 外都按高度适配、高度和登记一致；宽 / 深差几十厘米是 Tripo 网格比四视图略瘦或略厚，不影响摆放。

### 四视图

OpenAI 图像接口（`gpt-image-2.6-sunburst`，images/edits，2048×1152，high），一轮成形。每件把构图概念图里对应的那一块裁出来当参考图（`ch1_rebuild_kit.py` 的 `REFS`：视图名 + 归一化裁框，`ref_crop()` 写 `sheets_raw/<ID>_ref.png`），提示词前面加 `REF_NOTE`：材质、配色、风化和比例照裁块，但只画这一件、纯白底四视图。
登记都是 v001（`Claude AI visual review`，用户授权免审），`crop_inputs.py` 切成 `inputs/<ID>/{front,left,back,right}.png`。

### Tripo 任务与积分

Tripo Studio 界面在这批中途改版：模型页顶上分 **HD Model**（新的 H3.5 Preview，黑五价 30 积分 / 次）和 **Smart Mesh**（智能网格，P2.0，100 积分 / 次）两个页签。这批全部用 Smart Mesh → 多视图、P2.0、三角面、面数按表、生成数量 1；纹理用左侧 Texture 模块（去光、4K）；导出 GLB 4k、文件名 = 资产 ID（导出不扣积分）。

| 件 | 任务 | 面数 | 说明 |
|---|---|---|---|
| AdobeWall | `0833cae2-b93e-4f15-8d57-38699ea5ffae` | 5778 | |
| AdobeWallEnd | `3be173b7-22cf-49fd-9f3a-dcde540c22bd` | 6987 | |
| AdobeBastion | `9fa9afdc-db65-4ed7-8d14-3d77c9fc95e4` | 14639 | |
| AdobeShop | `fa7ebd52-d5e8-407d-b8d5-12cf83acb444` | 13907 | |
| CliffNiches | `f54e96e7-b76c-4b21-85e9-152ad0bb4ac6` | 17825 | |
| BeaconKeep | `41095bc4-552a-48e7-8813-738d8f6be60b` | 13502 | |
| AdobeLowWall | `84e06298-2faf-4591-bf91-4438bfd5f11f` | 4718 | |
| WellPavilion | `f17464d1-ba37-4289-bd0e-2c8ca48bd9b8` | 7551 | |
| AdobePagoda | `ab22d687-2394-4ed9-b7f7-6c773ed3e29c` | 15119 | 第二次生成 |
| （AdobePagoda 废弃） | `1ce3918f-43d2-4ebb-a202-6e9626a638f4` | — | 塔身檐间有破洞，没上纹理 |
| （AdobeRuinBlock 废弃） | `8e283b4d-173f-4aab-961f-07f5278fd327`、`561f169a-3a5c-435c-83c5-7a81a6a178ce` | — | 多视图两次都做成圆筒 |
| （AdobeRuinBlock 废弃） | `67415a9c-4ab9-4cdd-810c-f5806ff05281` | — | 单图（正交拼的转角图 `inputs/<ID>/iso.png`）做成弯曲薄壳 |

积分：13 次 Smart Mesh × 100 = 1300，9 次纹理（上表前九件）。账号余额接手时（11-28 21:18）是 20710；同账号还有别的会话在用（枪械等），这批之外的消耗没有逐笔拆开。

流程备忘：
- 资产列表的「i」按钮打开 Model Info：创建时间、参考图（多视图会标 Front / Left / Back / Right）、Tripo 版本、纹理参考，用它把列表里的件和资产一一对上（任务地址里的英文描述是 Tripo 自动起的，不一定看得出是哪件）。
- 一个标签页跑了十几次 4k 模型加载后，扩展报这个标签页「0×0」、截图失败，开新标签页导航到同一地址即可。
- 导出对话框：文件名框三击 + Ctrl+A 再输入，用页面 JS 读 input 的值核对，再点黄色 Export；`wait_dl.py` 等大小稳定再 Escape。

### 审核中的修正

**彩度。** 和第一批一样，Tripo 去光纹理普遍比四视图艳；这批再加一条：夯土底色明度比四视图低 5–16（L50），同样的彩度看着更像橙黄。都用 `tone_match.py` 只缩 Lab a*/b*、几何和 UV 不动，重新 import 成新版本再发布。`texture_clean.py` 量紫偏全是 0。

| 件 | 底色 C50 / C90 | 概念 C50 / C90 | 处理 |
|---|---|---|---|
| AdobeWall | 48.8 / 53.9 | 43.0 / 46.8 | ×0.8 |
| AdobeWallEnd | 44.3 / 62.1 | 41.8 / 46.8 | 分位数匹配（qmap）：中位数差得不多、亮部明黄差得多 |
| AdobeBastion | 49.2 / 51.9 | 44.4 / 47.1 | ×0.8 |
| BeaconKeep | 43.5 / 46.5 | 41.6 / 45.5 | ×0.9（让四件夯土的成品彩度落在同一档，约 39） |
| AdobeLowWall | 46.5 / 68.4 | 35.3 / 42.8 | qmap |
| AdobeShop | 38.1 / 51.3 | 29.7 / 48.2 | qmap（灰瓦、朱柱、黄布篷差得不一样多） |
| WellPavilion | 30.4 / 59.5 | 22.4 / 51.0 | qmap |
| AdobePagoda | 49.5 / 64.8 | 43.1 / 52.2 | qmap |
| CliffNiches | 52.2 / 64.1 | 51.5 / 57.7 | 先 qmap（v002），渲出来仍是橙红、像熔岩；改成 ×0.8（v003），回到暖赭橙 |

**逐件：**
- AdobeWall：形对（厚板、平顶、两端切平可连排、壁画残迹、右下露砖），但 Tripo 的墙身连底部积沙比四视图厚（厚 / 宽 0.41，四视图 0.29），等比适配先顶到厚度上限，高只有 2.90 m；校验「场景高度」按这个原因豁免，场景里 ×1.21 摆回 3.5 m。剪影 IoU 0.714（警告，同一原因）。
- AdobeWallEnd：左端整墙、右端三级台阶塌落露土坯砖、碎砖堆脚，四向一致。
- BeaconKeep：方形收分塔身、一圈垛口、顶上两只积薪火盆、正面飞天壁画、右下墙角露砖；IoU 0.941。
- AdobeBastion：长方形收分、垛口、正面凤鸟壁画、斜裂缝和墙角露砖。
- AdobeShop：底层敞开店面 + 条纹布篷、上层木构檐廊和灯笼、灰瓦顶、山墙飞天壁画，背面实墙。
- WellPavilion：四根朱柱、灰瓦顶、檐下灯笼、中间石井栏和辘轳，柱间四面通透，没被糊住。
- CliffNiches：三个拱形龛各坐一尊佛，龛有深度（侧视能看到龛底凹进去），背面平。
- AdobePagoda：第一次生成（`1ce3918f`）塔身在檐与檐之间有几处破洞，弃用；第二次（`ab22d687`）塔身连续。四视图本来就是平顶、没画塔刹，模型也没有，要塔刹得另做小件或场景里补。
- AdobeLowWall：长矮墙、压顶砖、朱红波纹带夹石绿细线、右端塌角露砖，高 1.15 m 正好半身掩体。
- AdobeRuinBlock：见下。

**AdobeRuinBlock（土坯残墩）为什么难。** 四视图是正交、中性白光、只画固有色——方墩和椭圆柱在四个正交视图里的剪影完全一样，Tripo 两次多视图都做成了圆筒；拿正交拼出来的转角图做单图，又做成了弯曲的薄壳（两块板，没有体积）。

**还没做完。** 下一次要用的单图已经备好：`inputs/SM_Tripo_DesertAdobeRuinBlock/three_quarter.png`，脚本同目录 `render34.py`（`blender -b -P render34.py -- <裁好的四视图目录> <输出> 35`）。做法是在 Blender 里拿四个视图贴一只方盒子（每面按墙体实心列裁掉两侧的散砂碎砖，侧面压暗到 0.75、正面 1.0，顶上一块用正视墙体上段夯土裁出来的顶盖，墙头碎砖靠贴图透明留在顶盖边上），透视相机从右前方 35°、高 1.5 倍墙高往下看，无光照只出固有色——方角、两面明暗差、看得见的实心顶面，三条线索都在，不会再被读成圆筒或薄板。
下一步：Smart Mesh → 单图上传这张、P2.0、三角面 6000；纹理生成时如果 Texture 模块能另传纹理参考，就传原来的四视图（单图只看得到正面和右面）。11-28 21:50 起 Claude in Chrome 扩展断开（`list_connected_browsers` 为空、持续 10 分钟以上），这一步没能做。
