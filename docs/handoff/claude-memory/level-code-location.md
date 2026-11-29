---
name: level-code-location
description: 新关卡的网页代码放进现有关卡目录（src/world/）并从白盒检视页进入，不要另开孤立的目录或页面
metadata:
  node_type: memory
  type: feedback
  originSessionId: 9f3819d2-b3ca-43fd-bd91-1e47859311e8
  modified: 2026-10-18T09:32:02.751Z
---

用户 2026-10-18 问"现在不是已经有一个专门放开发的关卡的文件夹吗？为什么还要单独开一个"，在选项卡片里选了：保留独立的地形渲染，但代码挪到 `src/world/plateau/`，并在 `whitebox-lab.html` 的章节下拉里加入口。

**Why:** 用户希望开发中的关卡集中在一处，从同一个入口找得到；我之前把川藏场景放在 `src/dev/plateau/` + 独立页面，用户觉得是另起炉灶。
**How to apply:** 新关卡 / 新章节的场景代码放 `src/world/<名字>/`，检视入口挂到白盒检视页（`src/dev/whiteboxLab.ts` 的章节下拉）；只有技术上必须独立时（比如平地白盒表达不了起伏地形）才另做渲染，并先说明理由。设计文档照旧放 `docs/level-design/`。相关：[[chuanzang-chapter]]。
