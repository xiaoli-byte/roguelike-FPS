---
name: worktree-live-check
description: 在 worktree 上做实机核对：preview_start 永远起在主检出，要临时加 launch.json 项用 --config 把 vite root 指到 worktree；127.0.0.1 / localhost 坑
metadata:
  node_type: memory
  type: feedback
  originSessionId: 8caaf9fe-5687-4bc9-9a1f-a5d8950ac503
  modified: 2026-11-21T18:29:03.849Z
---

2026-11-22 合并 M8 / M12 / 界面第二期 / M11d 时踩到：`preview_start {name:"dev"}` 读的是主检出的 `.claude/launch.json`、在主检出起 vite，即使会话的工作目录切到了 worktree——服务的是主检出的旧代码（核对 `curl <port>/src/<只在分支里有的文件>`，回 index.html 就是没在 worktree 上）。另外 vite 不监视 `.claude/worktrees/` 下的改动，改完要重启服务器。

**How to apply:** 核对 worktree 时：scratchpad 写一份 vite 配置（import worktree 的 vite.config.ts，`root` = worktree，`server.fs.allow` = [worktree, 主检出 node_modules]，因为 worktree 的 node_modules 是指向主检出的联接）；主检出 launch.json 临时加一项 `node I:/projects/roguelike-FPS/node_modules/vite/bin/vite.js --config <配置> --port 57xx --strictPort --host 127.0.0.1`，先备份 launch.json，用完原样拷回（它入库了，别提交）。仓库里的实机脚本有的写死 127.0.0.1、有的写 localhost：`--host 127.0.0.1` 两种都能连；默认的 dev 只听 localhost（::1），127.0.0.1 连不上。脚本用 `../plateau/cdp.mjs` 相对导入，拷到 scratchpad 改主机名时要把导入改成 worktree 的绝对 file:/// 路径。相关：[[worktree-disk-space]]、[[worktree-vs-main-wip]]、[[hidden-preview-pane-capture]]。
