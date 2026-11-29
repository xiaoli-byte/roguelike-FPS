---
name: texture-no-purple-no-blur
description: "11-07 user rejected purple/grey, blotchy, blurry Tripo textures; Tripo retexture (upload mesh, keep UV) is blurry; colour-only clean via texture_clean.py"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 4c67cd49-6513-42fb-88bd-5a0a038ddf13
  modified: 2026-11-07T16:44:21.060Z
---

2026-11-07 用户看了第三章 Inferno 件和 ZR31 件：「这些模型都泛紫色 灰色，生成的贴图太脏了」「这个贴图都是模糊的」。

- 紫色只该在光照（ch3-look 的紫色环境光）里，固有色要回到暖灰石 / 铜 / 朱漆；概念图和四视图在紫光下画，Tripo 会把紫色暗部烘进底色，去光处理去不掉色相。
- Tripo Studio「纹理生成」上传网格 + 使用原始 UV 重出的贴图（art/pipeline/retexture.py 那条路）比原始生成明显糊、带紫斑——不要拿它修贴图；Inferno 件 v001 原始贴图清晰不紫，v002 重贴图三样毛病全占。11-08 用户「丢掉 v002」：已由 9dd6fb54 驳回 41 件、current 全指回 v001，游戏里用的是 v001。
- 汇报别的会话的工作状态前先看 `git log`：11-07 我说那批 v002「还没处理」，其实对方 22:14 已提交驳回。
- 修色用 art/pipeline/texture_clean.py：Lab 空间去紫 / 补斑 / 提固有色，只改颜色、原分辨率、绝不平滑（第一版用均值漂移压平，被指出模糊后撤掉）。

**Why:** 场景光已经是紫的，固有色再紫一层整件发灰发紫；任何平滑都会被用户读成「糊」。
**How to apply:** 新出 Tripo 件发布前量一下底色紫偏（texture_clean.py --preview）；修贴图优先回到原始生成、只做颜色校正，不做重贴图、不做滤波。出四视图时提示词要求中性白光、固有色，不要带场景色光。相关 [[asset-generation-route]]、[[scene-composition-rules]]。
