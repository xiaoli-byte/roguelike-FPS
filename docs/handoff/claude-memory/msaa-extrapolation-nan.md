---
name: msaa-extrapolation-nan
description: 远处山壁 / 草坡上一串串带彩边的黑点 = HDR 目标里的 NaN：掠射角下侧对镜头的三角形在多重采样时把顶点色外推溢出；查法是读 film.hdr 数 NaN
metadata:
  node_type: memory
  type: reference
  originSessionId: 5ecfbd1d-c889-488b-bcab-cf628ceb9937
  modified: 2026-11-29T05:19:48.483Z
---

2026-11-29 4-4 打磨细节时，雪带边上一串串「绿点 / 黑点」查了很久：先当成草、灌木、碎石（都不是），最后读出图后期的 HDR 目标才看清是 NaN 像素（一帧 584 个）。

原因：掠射角下几乎侧对镜头的地形三角形（屏幕上是极细的一条），开了 MSAA 后片元在三角形外面取值，顶点色 / 材质权重 / 自定义 varying 被外推成极大的正负数，写进半精度（HalfFloat）HDR 目标溢出成 ±inf，几个采样一平均就是 NaN；后期的泛光 / 色调映射再把它变成带彩边的黑点。和用什么材质无关（换 MeshBasicMaterial 照样有），关掉出图后期（直接画到画布）就没有。

修法（9349f5a8，`src/world/plateau/materials.ts` 的 patchMaterial）：`diffuseColor.rgb = clamp(…, 0, 1.5)` 放在 color_fragment 最前、`vMat` 先 clamp 到 0..1、出口 `gl_FragColor.rgb` 夹到 0..64。自己加的 varying（如 dawnLight 的 vSun）也要 clamp 再用。

**How to apply:** 再看到远处表面上规则排列的小黑点 / 彩色噪点：先在页面里 `renderer.readRenderTargetPixels(film.hdr, …, Uint16Array)` 数 NaN（指数全 1 且尾数非 0），叠在截图上看分布；再逐个藏物体、换材质二分。别先猜是撒点物体。写新着色器时，凡是顶点插值来的量都先夹范围再进 pow / 除法 / 累加。相关 [[hidden-preview-pane-capture]]、[[lowpoly-scene-style]]。
