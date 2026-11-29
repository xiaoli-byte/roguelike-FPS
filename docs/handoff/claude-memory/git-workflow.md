---
name: git-workflow
description: User wants commits made directly on master and pushed to origin (no feature branches/PRs)
metadata:
  node_type: memory
  type: feedback
  originSessionId: 12c3af01-f9a9-4994-8ce1-43c2a70d4ed7
  modified: 2026-11-29T05:24:01.266Z
---

Commit directly to `master` and push to `origin` over SSH — don't create feature branches or PRs. Since 2026-10-19 the rules live in the repo's CLAUDE.md (SSH only, commit + push every finished piece without being asked, stage only your own paths); this memory keeps the history behind them.

**Why:** Solo project; user explicitly said "你直接提交到master就好" (2026-10-03) after I proposed a feature branch. `gh` CLI is not installed on this machine anyway.

**How to apply:** 2026-10-19 the user said "完成的都要提交" — commit and push each finished, verified piece without waiting to be asked; leave half-done work uncommitted. Verify typecheck first (npm test too when touching core modules; Unity / csc_check is gone since 2026-11-28). See [[user-profile]].

HTTPS push hangs in this environment (Git Credential Manager's sign-in dialog never completes). 2026-10-19 the user said "你尝试使用ssh": SSH key auth works (`ssh -T git@github.com` → xiaoli-byte), so origin was switched to `git@github.com:xiaoli-byte/roguelike-FPS.git` and the push succeeded (510a528..fa15334). Push over SSH; if a push hangs, check `git remote -v` hasn't drifted back to HTTPS. Before pushing, `git status -sb` to see what's unpushed.

The working tree often holds uncommitted work from other sessions. When asked to commit only one feature, check shared files for other sessions' hunks first and tell the user. If the feature depends on that work, commit the base separately, building each commit's tree in a temp index and compile-checking an export of it.

2026-10-23 事故：`git pull --rebase --autostash` 先把整个工作区（别的会话 82 个文件的半成品）收进 autostash，rebase 又因为别的会话同时写文件报「You have unstaged changes」中止，autostash 留在 `.git/rebase-merge/autostash` 没放回，别人的改动从工作区消失了约 20 分钟。恢复：`git rebase --quit`（转成 stash）→ 只把期间没人动过的文件逐个 `git checkout stash -- f && git reset -q -- f` 放回，被别人重新提交 / 编辑过的保留现状。
**How to apply（补充，2026-10-23 主会话「第1、2章游玩完整性」定的推送规则）：** 主工作区常有多个代理同时改文件，带 autostash 的 pull / rebase 会把它们的改动卷走。推送前 `git fetch origin`，再看 `git rev-list --count master..origin/master`：0 就直接 `git push origin master`；不是 0 就先告诉负责合并的主会话（或用户），不要在主工作区跑带 autostash 的 pull / rebase。永远不要对别人的路径跑 `git checkout --` / `restore` / `reset` / `stash`、`commit -a`。


2026-10-25 事故：索引是所有代理共用的。`git add <自己的路径>` 之后裸 `git commit`，把别人已经暂存的删除（bl_lod_budget.py）也带进了我的提交；想用 `--amend` 摘掉时别人正好提交在我上面，amend 改写了别人的提交（71d6d25f → a34df9a7）。
**How to apply：** 提交一律 `git commit -m … -- <自己的路径>`（只提交这些路径，不管索引里别人暂存了什么）；永远不要 `--amend`（HEAD 可能已经不是你的提交）；提交后用 `git show --stat HEAD` 核对只有自己的文件。规则已写进 coordinator 的 editor-rules.md。

2026-11-07 又犯一次：`git add` 自己的路径后裸 `git commit`，带进了别的会话暂存的 132 项（LarchLake → Level_4_3 改名 / 删除）。未推送，`reset --soft HEAD~1` 后用 `git commit -o <自己的路径>` 重提，别人的暂存原样保留。**提交前必看 `git diff --cached --name-only`，命令里一律写路径。**

2026-11-15 第三次：网页版特效提交时又是 `git add` + 裸 `git commit`，带进别的会话暂存的 2841 个文件（未推送，同样 `reset --soft HEAD~1` + `git commit --only -F msg -- <路径>` 修好）。**不要再用「先 add 再 commit」这个两步写法，直接一条 `git commit --only … -- <自己的路径>`（新文件先 `git add` 也必须带 `--only -- 路径`）。**

**本地 master 落后又不能 pull 时（2026-11-27）：** 远端有新提交、而上游改过的文件里有别的会话的半成品（不能 autostash）时，不前移本地 master：本地照常提交（临时索引 + `commit-tree` + `update-ref master NEW OLD` 做 CAS），再在临时索引里以 origin/master 为底重放同一份改动（清单按条目、registry 按小节合并，其余路径与上游有重叠就中止），`git push origin <重放提交>:refs/heads/master` 快进推送。本地多出的重复提交在下次有人 `pull --rebase` 时会因补丁已在上游被丢掉。

**同一文件里有别人的半成品时（2026-11-18）：** `git commit --only -- <path>` 提交的是整份工作区文件——音频代理正在主检出改 `docs/threejs-migration.md`，我只想改一行，结果把它带 `@@HASH@@` 占位符的两行也提交推送了。动手前先 `git diff -- <path>` 看有没有别人的 hunk；有就用 `git add -p` 只暂存自己的块再 `git commit`（不带 `--only`），或者等对方提交后再改。

2026-11-29 补充：在共享文件上用「HEAD + 只套我的改动」提交时，16adf201 的块尾锚点写松了（"\n    }\n"），把别的会话还没提交的环刃分支一起带进了 master，master 过不了类型检查，5e3c477f 才修掉。
- 块尾锚点要写到精确的下一段开头，不要用宽泛的缩进花括号。
- 提交前把拼好的树 git archive 到临时目录，用 node_modules 联接跑 tsc 和测试。删目录前先 rmdir 联接。
- 11-29 下午又中一次：临时暂存区提交 84f0e2f1 后马上 reset，仍被夹在中间的 777286d3（别的会话裸 commit）把七个文件整份撤回，75af979d 补回。「提交后再 reset」有窗口——顺序要反过来：**先**把我的 blob 写进共享暂存区（`git update-index --add --cacheinfo`，或 `git apply --cached` 只套我的块），**再**用临时暂存区（read-tree HEAD + 从共享暂存区抄这些路径的 blob）提交，这样共享暂存区从不落后于 HEAD。推送后 `git show --stat HEAD` 和 `git log -3` 核对没被后面的提交撤掉。
- 用临时暂存区 + commit-tree 提交后，共享暂存区还停在旧版本，等于暂存了一份「撤销我改动」的差异（11-29 发现 9 个文件这样；任何会话直接 git commit 都会把火球 / 换弹撤掉）。提交后对提交里的**所有**路径跑一次 `git reset -q -- <paths>`，共享文件也要，不只自己的新文件；这一步只动暂存区，不碰工作区。
