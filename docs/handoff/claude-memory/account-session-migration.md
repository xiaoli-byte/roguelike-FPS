---
name: account-session-migration
description: "用户在多个 Claude 账号间切换（11-05 起有第三个号）；\"拉取另一个账号的会话\"= 复制桌面端会话元数据到当前账号目录，再完全重启应用"
metadata:
  node_type: memory
  type: reference
  originSessionId: 70d0bf24-e063-42b2-b76e-8ea366a8111f
  modified: 2026-11-28T14:55:13.383Z
---

用户额度用完就换号，已多次要求"拉取另一个账号的会话"（2026-10-17、10-22、10-24、10-28、10-31、11-02、11-05、11-17、11-20、11-21、11-22、11-24、11-25、11-28；用户有时只说"拉取"，在这个会话里指的就是拉会话，不是 git pull）。
- 账号：`62f8c863-…`、`abe1df5e-…`、`0b811589-…`（11-05 新增）；11-17 当前号是 62f8c863，11-20 是 abe1df5e，11-21 是 0b811589，11-22 是 abe1df5e，11-24 是 62f8c863（用户已在 62f8c863 删掉 10 个杂项会话，脚本会拦住不再加回），11-25 是 abe1df5e，11-28 是 0b811589（新增 2 个、覆盖 4 个；那 17 个删掉的照常被拦住），同日晚上又换到 62f8c863（新增 4、更新 5、归档同步 17，归档索引 7→24）；62f8c863 里那批 16 个用户说「删掉 16 个」，已照 11-25 的文件层做法删：条目挪到 `claude-code-sessions-backup-20261128-225328\follow-delete-1124`，从 0b811589 复制 `deleted_<id>`。三个账号现在都没有这批条目了，剩 61 个。11-24 用户在 0b811589 清理大会话删了 17 个（14 个记录文件已手动清掉），11-25 拉到 abe1df5e 时这批（实为 16 个）仍留在 abe1df5e，用户说「跟着删」：在文件层面把 `local_<id>.json` 挪到 `claude-code-sessions-backup-20261125\follow-delete-1124`，再从 0b811589 复制同名 `deleted_<id>` 标记过来。没用应用的 delete_session，因为它会连带删记录文件和 worktree（worktree 里的 node_modules 联接可能删坏主检出），而 0b811589 那次删除只去掉了条目。当前账号看 `config.json` 里的 `lastKnownAccountUuid`。
- 脚本 `~/.claude/scripts/sync-sessions.ps1`（11-17 重写；scratchpad 会被清理，旧的 v2 已经丢了，别再放 scratchpad）：自动认当前账号，把**所有其他账号**依次合并；每个 id 取所有账号里最晚的 `deleted_<id>`（文件内容是删除时刻，单位毫秒），删除时刻 ≥ 副本的 lastActivityAt 就拦下。11-22 起改成这样，原来按账号先后判断，账号顺序一变，删过的「每局不同地图」就差点被加回来；当前目录没有 `archived-sessions.idx` 时新建（格式 `{"v":1,"archived":[...]}`）。不带参数=演练，`-Apply`=备份+写入，写完再演练应为 0 差异。演练也会列出"别的账号删过、当前账号仍保留"的会话（11-17 有 11 个），默认不跟着删。
- 归档状态存两处：`archived-sessions.idx` 和会话 JSON 自己的 `isArchived`；对方已归档、这边未归档且活动时间相同时也复制会话文件。
- "电脑半小时后自动关机"（6259bcd9）在 62f8c863 被删、在 abe1df5e 保留；历次都保持原样。
- 三个账号的 `scheduled-tasks.json` 都是空的，不用合并。

- 会话元数据：`%LOCALAPPDATA%\Claude-Data\claude_pzs8sxrjxfjjc\claude-code-sessions\<账号UUID>\79901677-870e-4e0f-93bf-85ef10703461\local_*.json`（10-17 时还在 `%APPDATA%\Claude\...`）。
- 完整对话记录 `~/.claude/projects/*.jsonl` 各账号共用，不用动。
- 做法：先备份当前账号目录到 `claude-code-sessions-backup-<日期>`；复制对方独有的 `local_*.json`；两边都有的按 `lastActivityAt` 取较新的覆盖；有 `deleted_<id>` 标记的不要复制回来；`archived-sessions.idx` 取并集。
- 应用不会实时读取新文件（list_sessions 仍是旧状态），必须从托盘"退出"后重开；重启前别点开被覆盖的会话，否则内存旧版本可能写回。
