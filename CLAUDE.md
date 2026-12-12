# 协作约定（所有会话必读）

设计与架构见 [DESIGN.md](DESIGN.md)，美术管线见 `art/README.md`。回复用户一律用简体中文。

**2026-11-29 换了新电脑**：先读 [docs/handoff/2026-11-29.md](docs/handoff/2026-11-29.md)，里面有装机步骤、怎么恢复旧电脑没提交的半成品（远端 `wip/` 备份分支）、各条线的待办。（旧电脑的 Claude 记忆早已导入本机，那份 11-29 的备份 2026-12-12 删了，原文在 tag `old-docs-final`。）

## 方向：全部迁回 Three.js（2026-11-15），Unity 工程已删除（2026-11-28）

- 用户确认 Unity 版停止开发，游戏整体迁回网页版（Three.js + TypeScript + Vite，源码在 `src/`）。原话：「可以不落到unity里，我希望全部迁移到threeJS」「是，全部迁回」。
- 2026-11-28 删掉了 Unity 工程 `unity/` 和它的导出物（用户：「以后unity是要删除的」「不能有任何依赖unity的代码」）。删除前的最终状态在 tag `unity-final`，查 Unity 源码用 `git show unity-final:unity/<路径>`。
- **新的玩法、场景、特效、美术工作一律落在网页版**（`src/`）；不要重建 `unity/`，也不要写读 Unity 工程或导出物的代码、脚本、测试。

## Git：提交与推送

- **远端只用 SSH**：`git@github.com:xiaoli-byte/roguelike-FPS.git`。这台机器上 HTTPS 推送会卡在 Git Credential Manager 的登录框，不要用。
  推送前看一眼 `git remote -v`；如果变回了 https，执行 `git remote set-url origin git@github.com:xiaoli-byte/roguelike-FPS.git`。
- **直接提交到 `master` 并推送到 `origin`**，不开分支、不开 PR。
- **做完一项就提交并推送**，不要把完成的工作攒在工作区。做到一半的不提交。
- **只提交自己的改动**：同一个工作区经常有好几个会话同时在改。用 `git add <具体路径>`，不要 `git add -A` / `git add .`；
  共享文件里别人的 hunk 用 `git add -p` 排除。别人的半成品留在工作区，不要替别人提交或回退。
- **提交前先验证**：TS 改动跑 `npm run typecheck`（涉及构建时跑 `npm run build`）。
- **推送前**先 `git fetch origin`；远端有新提交时 `git pull --rebase --autostash origin master`，再推送。
- 单个文件不能超过 GitHub 的 100 MB 上限。可再生的中间产物按 `.gitignore` 留在本机，新增大体积目录先确认是否该入库。
- 提交信息沿用现有风格：`feat(scope): 简述`，scope 如 `desert`、`plateau`、`pets`、`art`。

## 工作方式

- **不要停下来请用户审查**：设计稿、四视图、模型、方案都按推荐选项直接推进，做完再汇报结果。用户原话："其他会话不要再让我做审查了，我都同意。"
- **场景搭建 / 地编按 [docs/art/level-art.md](docs/art/level-art.md) 做**：氛围、打光、光影、构图、特效和几何同等重要，交付前过一遍文末的验收清单（2026-11-21 用户确认）。2026-11-29 用户确认按《终末地》的思路做，已并进这份准则：开工前写基调卡、用原型做「熟悉又陌生」、配色 6:3:1、概念先过可行性；学方法，不换画风。**画风**（我们游戏的风格化地编：大块面、三尺度笔触、暖主光冷影子、层层退进雾）按 [docs/art/stylized-level-art.md](docs/art/stylized-level-art.md)，交付前跑 `docs/art/stylized/style_metrics.py` 量冷暖分离和地面笔触。
- **不做大世界**（2026-12-11，用户：「现在不做大世界了」）：地图一律做成肉鸽的房间链 / 封闭战斗房，不做开放大图。第四章开放高原、程序化竞技场、手写十五关白盒、它们的检视页和设计文档都已删（删除前的状态在 tag `open-world-final`）；二到四章按 [docs/level-design/scenes-v4/](docs/level-design/scenes-v4/README.md) 重做成房间图。
- **第一章是房间链**（2026-12-01）：1-1 / 1-2 / 1-3 / 1-A 每局按种子把房间模块拼成一串封闭的战斗房（结界、清场宝箱、补给站、精英房、金色裂缝通地窟），代码在 `src/world/desert/rooms/`，说明见 [docs/desert-rooms.md](docs/desert-rooms.md)。每张图的名字、氛围、太阳、风写在配方 `RECIPES` 里（清场宝箱一律秘卷，枪从怪身上掉，见 DESIGN.md §3），光雾调色在 `redo/maps.ts` / `redo/play.ts` 的 `ROOM_PLAY`。从前的手写大图和切回它们的 `rooms=0` / `redo=0` 开关 2026-12-11 删了（tag `open-world-final`）。首领关 1-4 还是手写白盒。
- **地图编辑器**：首领关 1-4 能在 `map-editor.html?map=1-4` 里所见即所得地摆件、挪件（游戏画面原样；房间链每局重拼，没有手写白盒可编），改动存在 `src/world/desert/whitebox/edits/<图>.ts`，用法见 [docs/map-editor.md](docs/map-editor.md)。手写白盒里改了件的名字或位置，会让编辑档里对应的改动对不上（`tests/map-editor-edits.test.mjs` 会报）。
