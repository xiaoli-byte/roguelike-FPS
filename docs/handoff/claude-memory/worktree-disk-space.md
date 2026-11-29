---
name: worktree-disk-space
description: 每个 worktree 代理 ~1.5 GB，派前看剩余（建完留 ≥ 5 GB），合并完立刻删；删前先拆 node_modules 联接，否则会把主检出的 node_modules 删坏
metadata:
  node_type: memory
  type: project
  originSessionId: 81596268-fecf-4acf-9e0c-24ac1b644804
  modified: 2026-11-17T14:12:28.290Z
---

2026-11-17 迁移会话一次派 4 个 `isolation: worktree` 代理，每个都要完整检出仓库（unity/ 的 .meta / prefab、art/、public/assets 的 unity-levels 等，约 1.5 GB），加上之前 4 个已合并但没删的代理 worktree（各 1.5 GB），把 I 盘写满，4 个代理全部建不起来。清掉已合并的 worktree 后 I 盘可用约 7.6 GB。

**Why:** I 盘总共约 100 GB，unity/Library、unity/Assets/Art（6 GB+，其中 _Review 3.2 GB）、Unity 原样导出（2.5 GB，11-25 起在 exports/unity-levels-raw）占了大头；磁盘满时所有会话的写入都会失败。
**How to apply:** 派之前看 `(Get-PSDrive I).Free`，按每个 worktree 1.5 GB 算，建完后要留 ≥ 5 GB；不够就先清（11-17 删了可再生的原样导出与 Art/_Review，之后有 30 GB 以上）。代理的分支摘进 master 后立刻 `git worktree remove -f -f` + `git branch -D`（先 `git -C <wt> status --porcelain` 确认干净、`git cherry master <branch>` 确认已摘入）。相关：[[worktree-vs-main-wip]]、[[parallel-agents-shared-editor]]、[[threejs-migration]]。

**删 worktree 的坑（2026-11-18）：** 代理 worktree 里的 `node_modules` 是指向主检出 `node_modules` 的目录联接（junction）。`git worktree remove` 报 "Invalid argument" 后手工递归删目录，会顺着联接把**主检出的 node_modules 删掉一大半**（11-18 只剩 20 项、没有 `.bin`，`npx tsc` 报 "This is not the tsc command you are looking for"）。正确顺序：先 `cmd //c "rmdir <wt>\node_modules"` 只拆联接，确认 `Get-ChildItem -Recurse -Attributes ReparsePoint` 为 0，再 `git worktree remove --force`。已经删坏了就在主检出 `npm install`（vite 正在跑时会报 rolldown 绑定 EPERM 的清理警告，不影响）。
