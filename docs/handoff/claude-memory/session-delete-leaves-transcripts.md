---
name: session-delete-leaves-transcripts
description: 这台机器上用应用的 delete_session 删会话只删条目，记录文件还留在 ~/.claude/projects，要腾空间得再手动清
metadata:
  node_type: memory
  type: reference
  originSessionId: 25fd5564-1d0b-432e-a2d9-ec8e73a0e7d2
  modified: 2026-11-24T13:43:21.937Z
---

2026-11-24 清理占用大的会话时发现：`mcp__ccd_session_mgmt__delete_session` 删完 14 个会话后，当前账号的会话条目没了，但 `H:\Users\贺文渊\.claude\projects\<项目>\<cliSessionId>.jsonl` 和同名目录（subagents / tool-results，大头在这里）原样留着，磁盘一点没腾出来；应用的存储统计只是把它们从「对话记录」挪到了「其他历史」。

**我的推测（未证实）**：三个账号的会话条目指向同一份记录文件（见 [[account-session-migration]]），另外两个账号的条目还在，所以应用不删文件。

**怎么做：**
- 会话占多大：`get_storage_usage` 不给单会话数字。读 `%LOCALAPPDATA%\Claude-Data\claude_pzs8sxrjxfjjc\claude-code-sessions\<账号>\<组织>\local_<id>.json` 里的 `cliSessionId`，对上 `~/.claude/projects/*/<cliSessionId>.jsonl` + 同名目录的大小。
- 一个会话可能有不止一段记录：更早的几段记在条目 JSON 的 `priorCliSessionIds` 数组里，算占用和清理时要一起算（11-24 四个会话的早期分段合计 182 MB，占主记录的三分之一多）。
- 删完条目后复查文件还在不在；还在就在用户确认过的范围内手动删 jsonl + 同名目录，删前确认当前账号剩下的条目没有引用它。只动 `~/.claude/projects`，不碰 Claude-Data 里的条目文件。
- 删父会话会把它的整棵子会话树都归档（不止直接子会话），事先要说清楚。
- 当前账号是 0b811589（2026-11-24）。
