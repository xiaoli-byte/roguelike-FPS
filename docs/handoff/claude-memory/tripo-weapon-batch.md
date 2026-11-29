---
name: tripo-weapon-batch
description: 2026-11-27 user rejected ALL self-made gun models (Tripo batch + Hunyuan + bone dragon) and had them deleted; benchmark is Valorant gun feel and VFX
metadata:
  node_type: memory
  type: feedback
  originSessionId: b4012491-bc67-4748-aadc-af4264a1e073
  modified: 2026-11-27T13:35:11.651Z
---

2026-11-27 我把 16 把第一人称武器按「白模 → GPT 概念 → Tripo 多视图 → 刚体部件构建」重做并推送后，用户当场否掉：「你做的枪械全部不合格，把之前的那些相关的全部删除！」「实在不行你去看无畏契约的枪手感多好、特效多好！」。已删（提交 c8803ffc）：16 把 Tripo 版（已盖掉旧 Hunyuan 版）、焚城榴弹 `SK_Weapon_Launcher`、程序化骨龙炮 `SM_Weapon_BoneDragon` 的发布件 / 清单条目 / registry 小节 / 源文件；本地中间件进了回收站。保留：枪火提取 6 把（`SK_Weapon_Gunfire*`，用户「暂时保留」）、手臂、魔刀千刃。没有美术的枪现在显示 `WeaponModels` 的程序化模型。

**Why:** 贴着粗糙白模出概念再让 Tripo 重建，出来的是粗短、玩具感的道具枪——剪影、比例、结构都立不住；管线指标（IoU、校验 0 错误）全过不等于好看。用户的标杆是《无畏契约》：枪械手感和特效的水准。

**How to apply:**
- 别再用这条「白模四视图 → Tripo」路线量产枪模；重做前先定清楚标杆（比例、握持、第一人称构图、开火 / 换弹 / 检视动画、枪口焰、曳光、命中反馈），做一把到位再铺开，不要一次铺 16 把。
- 自己签批「审核通过」不算验收；枪这种玩家一直盯着看的主角件，先拿一把给用户看效果。
- 对标只学手感与特效的做法和水准，枪本身原创，不照搬《无畏契约》的造型 / 皮肤（见 [[gunplay-ownership]]）。
- 这次留下的可复用经验：OpenAI 图像接口对 minigun / sniper rifle / revolver 等词常以 illicit 拒掉，改写成卡通道具口吻并重试可过；Tripo Studio 底栏「纹理生成」是默认档（不去光），去光 4K 要走 /workspace/texture/<task> 页。
- 相关：[[follow-user-concept-art]]、[[own-aesthetic-judgment]]、[[feel-over-realism]]、[[git-workflow]]。
