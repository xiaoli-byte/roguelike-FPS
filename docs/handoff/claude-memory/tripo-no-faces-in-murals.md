---
name: tripo-no-faces-in-murals
description: Tripo 纹理会把壁画里的人脸画错位——壁画的艺术元素（飞天等人物）要保留，但出件后必须放大查脸，崩了就重出纹理
metadata:
  node_type: memory
  type: feedback
  originSessionId: dc353880-c603-42aa-a0c3-af82fafb8010
  modified: 2026-11-28T14:05:58.195Z
---

2026-11-28 用户否掉第一章土塔 SM_Tripo_DesertAdobePagoda：「这个模型要重新出，这个模型的细节崩盘了，墙上的画人脸错位了」（截图里塔身飞天壁画的人脸错位、五官崩坏）。我起初打算把壁画改成纯纹样，用户随即补充：「这不是你的错，壁画上加入一些艺术元素是好的」。

**Why:** 用户要的是有艺术感的壁画（飞天、人物都好），不能接受的是崩坏的细节；人脸是最容易被一眼看出崩的地方。
**How to apply:** 别为了避险把人物壁画删成纯纹样。出 Tripo 四视图时人物脸画清楚、端正、够大；出件后渲染正对每张人脸的放大图逐个看。崩了先用 Tripo 重新生成纹理（换种子 / 参考图）试两三次，再不行把脸画成褪色风化、看不清五官，最后才换成凤鸟 / 卷云。相关：[[asset-generation-route]]、[[texture-no-purple-no-blur]]、[[concept-high-fidelity]]。
