---
name: hidden-preview-pane-capture
description: 会话不在前台时预览面板隐藏：rAF 不跑、截图挂起、toBlob 不回调；改用手动出帧 + toDataURL 回传自己的静态服务器再 Read 图片
metadata:
  node_type: memory
  type: reference
  originSessionId: 65ed0dbc-c028-46c3-8e1c-dda7ade65a53
  modified: 2026-11-16T14:14:36.391Z
---

2026-11-16 做网页版氛围模块时遇到：这个会话不在任何窗口里显示时（`show_pane` 返回 "isn't open in any window"），Browser 面板里的页面是后台页——
`requestAnimationFrame` 不触发、`computer screenshot` 超时、`canvas.toBlob` 的回调永远不来，`read_console_messages` 还会一直返回上一个页面的旧报错。

**How to apply:**
- 检视页暴露一个手动出帧的入口（`atmosphere-lab` 是 `lab.set({})`），WebGL 画布要 `preserveDrawingBuffer: true`。
- 截图：页面里 `canvas.toDataURL('image/jpeg')` → 转成字节 → `fetch POST` 给自己起的静态服务器（serve.mjs 加一个 `/__shot/<名字>` 写文件的入口）→ 用 Read 看 scratchpad 里的图。
- 大场景（4-1：723 次调用、1300 万三角形）第一帧要编译着色器十几秒，`javascript_tool` 45 秒超时会把渲染打断在中途（水面深度那一遍的 overrideMaterial 卡住，之后全黑）：用 `setTimeout` 异步触发、把结果挂到 `window.__r` 上再轮询。
- 判断有没有着色器报错看 `document.title === 'error'` / 状态栏文字，不要信控制台缓冲。
- 检视页的构建方式见 [[threejs-migration]]（vite dev 卡死，build 到 scratchpad + 静态服务器）。

2026-11-17 补充：工作区里别的会话正在 cherry-pick、文件里留着冲突标记时，检视页打不了包（`npx tsc` / vite 都会撞上）。绕法：`git archive HEAD src atmosphere-lab.html tsconfig.json package.json | tar -x -C <scratchpad>/snap` 导一份干净快照（不动索引和工作区），`mklink /J snap\node_modules <仓库>\node_modules`，把自己改的文件盖进去，再用仓库里的 `node_modules/typescript/bin/tsc -p snap/tsconfig.json` 和 `node_modules/vite/bin/vite.js build --config <root 指向 snap 的配置>`。那期间不能提交（cherry-pick 进行中 git 不让做部分提交），等对方做完再提。
