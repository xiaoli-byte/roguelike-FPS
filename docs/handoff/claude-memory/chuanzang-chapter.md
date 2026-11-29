---
name: chuanzang-chapter
description: 新章节「雪域天路·川藏高原」：网页 v1 完成；2026-11-01 Unity 移植第一期（地基 / 4-1 / 九雷魅 / 三领主）完成并推送，第二期（4-2、4-4、大鹗雷神、音效）用户暂停
metadata:
  node_type: memory
  type: project
  originSessionId: 9f3819d2-b3ca-43fd-bd91-1e47859311e8
  modified: 2026-11-01T10:09:16.920Z
---

用户 2026-10-18 的决定（问题卡片，都选了推荐，除章节定位）：
- 川藏高原是**新增的一章**，不替换第二章昆仑雪墟。编号未定，文档里暂称第四章，章名暂定「雪域天路」。
- 4-1 折多垭口·天路草甸，夏末绿草甸色调；用户原话"先在网页上搭建让我看效果，后续再迁移unity"。
- 第二轮（看了第一版后，见 [[open-level-design]]）：**约 600×500 m 开放盆地**；**6 个据点任意顺序**（碉楼寨、白塔溪谷、牧民营地、圣湖海子、冰川口、经幡山头），**点亮 3 处灵火解锁垭口出口**；**不加攀爬**。

状态 2026-10-18：开放盆地版已在网页检视页建成并验证（盆地可走 96%、全部据点可达、10 条视线全过、天路/翻草坡/往外冲的行走测试都通过）。代码 `src/world/plateau/`，入口 `src/dev/plateauLab.ts` + `plateau-lab.html`，白盒检视页章节下拉「川藏高原」跳转。已提交并推送（fa15334 起）；现在 origin 用 SSH，可以直接推送（见仓库 CLAUDE.md）。还没有：敌人 AI 与战斗、灵火规则（只是滑块）、正式资产。

**Why:** 想要一个有标志性地标、能自由探索的完整章节；网页迭代快，先看效果。
**How to apply:** 设计文档 `docs/level-design/chuanzang-v1.md`（第 2 节布局、第 6 节进度）。代码放置按 [[level-code-location]]。

怪物（2026-10-18 用户定稿，推荐项全选）：反派夔（雷兽），邪火紫红雷光白芯；8 只常规怪——啸獭、天狗、獓狠、举父、蛮蛮、连鼓灵、帝江、**穷奇**（精英游猎；原定狰，但狰已是灵宠 [[pet-system]]，改穷奇）。首领后改为下面的「领主」方案。战斗设计在 `docs/art/enemy-roster-v2.md`「第四章 · 雪域天路」。
设计稿 v001 已出（`art/source/characters/_design/plateau/`，审稿总图 `docs/art/review/plateau-roster-v001.png`，`enemy_designs_v2.json` 的 `plateau_*` 为 proposed），**等用户审**；自查：天狗偏狼、夔头偏熊，可能重出。出图要用 gpt-5.6-sol 覆盖（脚本在会话 scratchpad，做法同 pet_concepts.py）。
网页检视页第三轮已做：怪物白模 + 7 处遇敌（`monsters.ts`、`spec.ENCOUNTERS/ROAMER`）、雷暴天气（`weather.ts`）、地表细节贴图、环山峰与冲沟、草抽稀 / 画质选项 / 自动分辨率。仍未提交。
领主（2026-10-18 用户定）：「这关可以多放几个 boss」→ **4-1 三个领主 + 4-4 终局雷泽雷神**。夔守⑥经幡山头、只在雷暴时从残鼓里现身；飞廉守⑤冰川口（冰舌顶上）；圣湖领主否了相柳，出饕餮 / 冰夷 / 化蛇对比后**选化蛇**（v002，v001 侧视图缺后腿；饕餮 v002 改成商代青铜兽面纹仍落选）。领主据点更难、奖励更好，打败即点亮该处灵火。
飞廉的「风的引导」（用户要求：越靠近 boss 特征越明显）：`wind.ts` 一个风场驱动经幡、桑烟、草浪、空中风痕、地面刮痕、风蚀冰脊和冰川口上空的风涡柱。领主白模 `lords.ts`、`spec.LORDS/WIND`；自动验收含领主擂台可达。文档 chuanzang-v1.md 2.2/2.5/第 6 节、enemy-roster-v2.md「领主分配」。
天狗设计稿不改（用户 2026-10-18）。夔的移动定为「蹦跳 + 双拳拄地」，不做走路（用户担心一条腿不好做动画；位移和转身放在空中就不会滑步），已写进 enemy-roster-v2.md「夔 · 移动」并在白模上做出（面板「夔一直现身」）。夔头偏熊要不要重出还没回答。

美术管线（2026-10-18 用户要求「怪物和领主进美术管线」，4-2 铁索桥峡谷另开会话 gorge-4-2 做）：
- 用户强调：拆分要先规划（哪些单独建模、哪些是特效），要考虑 Boss 体型，真正上传给 Tripo 的多视图要体现拆分和特效分离。规则和清单写在 enemy-roster-v2.md「建模、骨架与特效拆分（第二版）」「领主的体型与建模规格」「Tripo 四视图审核与上传清单」。
- 夔出了 v002（长臂 + 无角牛头），用户认可。化蛇定为全长 9 m、翼展 9 m。
- 14 个模型已在 Tripo 生成网格 + 贴图并导出到 art/source/_tripo_inbox（2026-10-19，记录 art/source/_tripo_tasks_plateau.json，积分 12295→10215）。用户指出啸獭四视图没分离特效 → 规则：上传 Tripo 的多视图画「特效分离的底态」（不发光、无电刺、雷纹平涂），写在 enemy-roster-v2.md 拆分原则第 7 条。
- 2026-10-19 14 个全部登记、自定义绑骨、校验并发布到网页和 Unity（050bdc9 … cead2ba）。骨架、高度取舍、审核数值、绑骨经验（硬限制盒会撕面、用辅助骨和渐变球）都在 enemy-roster-v2.md「绑骨与发布」。没做：Unity 动作片段（第四章还没有玩法代码可采样）；举父是 A-pose 人形，套 Mixamo 前要处理 T-pose。同日 boss 档加了 4096 高清贴图版本（pipeline.toml texture_hi）。
- 4-2 大渡河·铁索桥峡谷由 gorge-4-2 会话做完并提交（f0f163d，领主大鹗）。
- 出图脚本在会话 scratchpad（run_plateau_turnarounds.py、huashe_big_views.py），模型要覆盖成 gpt-5.6-sol。
4-1 可玩版（2026-10-19，d9e2280）：用户要求在网页检视页加射击、敌人 AI、灵火规则、三场领主战，「先做成能完整打一遍的版本」，并指出要用已建好的正式模型而不是白模。入口 `/plateau-lab.html` 选「开始游玩」或 `?play`；代码 `src/world/plateau/play/`；规则数值 chuanzang-v1.md 2.6。脚本化试玩全流程跑通（`plateau.simulate(秒)`：面板隐藏时 rAF 不跑，得用它推进）。数值是第一版，待用户亲手试玩后调。
**Unity 移植（2026-10-31 用户选「移植进 Unity」）**：计划 `docs/unity-ch4-port.md`（接在第三章后、整局 16 关；4-3 先写设计；开放图沿用；腐化紫红只做雷的身份层，危险填充仍正红；Tripo 金属度改 0；4-1 领主按先后变强；采样打底 + 手 K）。第一期已完成并推送（fc5af1cb，2026-11-01）：F 地基（Charge / Conductor / LightningStrike / PlateauStorm / WindField / BreakBar / LordScaling / 受击四层、RunPlan 第四章、VP_Plateau 单遍重调）、M1 4-1 地图（L4_1_Zheduo，3×3 地形、据点模式接三领主、map-4-1 / map-4-1-lords 套件）、E 九只雷魅（Enemies/AI/Plateau、`scripts/unity/bake/_plateau.mjs` 共用采样）、B1 夔 / 飞廉 / 化蛇（Bosses/Lords + 三只，夔和化蛇只改权重重蒙皮）。现在整局 3-4 之后进 4-1，4-1 暂为终局。**第二期用户 2026-11-01 说「先停在这」**：4-2 峡谷、4-4 海子 + 4-3 设计、大鹗 / 雷泽雷神、音效与书法名字卡、第四章整局自动通关；另有天气 / 屏效覆盖值因单遍后处理变弱待重调、雷暴天空盒未压暗、展示场景待 `bridge.sh scenes` 重建。

第四章战斗 v1（2026-10-23，另开会话做，b7ebb684 … 920079fd 已推送）：设计 `docs/level-design/chuanzang-combat-v1.md`（招式时间轴、带电与元素反应、8 雷魅招式表、5 首领演出 / 招式 / 破防、4.0 登场导演、第 7 节美术清单、第 8 节进度）。网页版 4-1 / 4-2 / 4-4 共用 `play/session.ts`；用户要求首领登场「电影级运镜过渡到第一人称」→ 镜头表 + 过肩落回、零误差交还、第二次起可跳过，镜头表导出 `docs/art/ch4-boss-intros.json` 给 Unity BossIntroDirector，招式时间点 `docs/art/ch4-move-events.json`。试玩脚本 `node scripts/plateau/playtest.mjs foes kui feilian huashe dae leize`（总图在 docs/art/review/ch4-combat/）。大鹗、雷泽雷神还是白盒，等正式模型。

**4-3 改成彩林海子（2026-11-07）**：用户发川西秋景照片要「这种场景」，建好后选「加成第四章新关」→ 占了原计划雪域宫堡的 4-3 位（宫堡只有一行设计）。场景 L4_3_Cailin、构建器 Level_4_3（bridge.sh level 4-3），5 据点 + 谷口守卫、点 3 灵火开谷口，93bed527。同日用户选「谷口加守鼓人鼓楼」：谷口西侧山腰小鼓楼 + 修鼓旧簿（新组件 LoreNote，剧情草案「遗物」第一份），ef3cb513；檐下灵石窖藏会让 4-4 补给营经济超上限，没放。
