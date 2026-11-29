---
name: far-layer-procedural
description: "11-08 user: far/background scene pieces don't need high precision — build them procedurally, don't spend Tripo on them; split concept into near/mid/far layers properly"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 4c67cd49-6513-42fb-88bd-5a0a038ddf13
  modified: 2026-11-08T03:58:40.235Z
---

2026-11-08 用户看 ZR31 对照概念图：「远近景物件拆分完全不到位。没有完全按照概念图来做。」我准备给远景崖壁 / 尖峰 / 渡槽走 Tripo 时用户打断：
「那些物件又不需要很高精度，你使用tripo干什么？」「看得见走不到的场景件就用程序化建模把场景建起来就好了」

- 拆概念图时先按远 / 中 / 近三层逐件列清单（每层有什么、在画面哪、多大），再定每件怎么做；远景的形（陡直层叠的峡谷崖壁、崖上望楼、高拱渡槽）和近景的摆法（码头、长桥、灯柱、前景岩堆）都要照概念图。
- 规则：**看得见、走不到的场景件一律程序化建模**（崖壁、山影、渡槽、崖上建筑这类）——多棱硬边、平涂，或复用已有件；不走 Tripo。Tripo 只给玩家走得到、看得清细节的近 / 中景件。

**Why:** 远景隔着雾只读轮廓和大块面，高精度模型浪费积分和时间；之前用孤立岩堆顶替崖壁、拱堤放大顶替渡槽，形状和层次都不对。
**How to apply:** 新场景拆件表里给每件标层级和做法（程序 / 复用 / Tripo）；远景默认程序生成。相关 [[follow-user-concept-art]]、[[atmosphere-matters]]、[[scene-composition-rules]]。

2026-11-25 补充（看完《听雨园》全程序生成之后）用户：「该使用tripo建模的地方还是要用tripo建模，你觉得需要使用的地方就用tripo」——别因为参考作品全靠代码就把近景件也改成程序化；玩家走得到、凑近看的主角件（祭坛、石柱、雕像、建筑细部等）由我判断，需要就直接走 Tripo（见 [[asset-generation-route]]），不用再问。[[reference-tingyuyuan]]
