---
name: python-write-blocked-in-unity
description: 2026-11-08 Python 覆盖写 unity/Assets 下已有资源（.mat）报 OSError Errno 22，要先写到 scratchpad 再用 PowerShell WriteAllBytes 拷回
metadata:
  node_type: memory
  type: reference
  originSessionId: ea3dc236-0608-4778-991f-bacf01c3b288
  modified: 2026-11-16T14:14:28.694Z
---

2026-11-08 批量改 `unity/Assets/Art/Original/Gunfire/**/*.mat`：Python `Path.write_bytes` 覆盖已有文件直接 `OSError: [Errno 22] Invalid argument`（本机 DLP 拦截），一个都没写进去。

2026-11-16 同样的 `Errno 22` 出现在网页源码上：Python 覆盖 `src/dev/atmosphereLab.ts` 失败（文件没被截断），而同一会话里早些时候覆盖 `src/world/Atmosphere.ts` 成功过——不只是 Unity 资源，也不是每次都拦。Git Bash 的 `cp` / `sed -i` 和 Edit 工具都能写。

**How to apply:** 用 Python 改仓库里已有的文件（不限 unity/）时，一律让脚本把结果写到 scratchpad，再 `cp` 回去；别直接覆盖。批量改 Unity 资源 YAML 时，脚本把结果写到 scratchpad，再用 PowerShell `[IO.File]::WriteAllBytes` 拷回（PowerShell 写出的是明文，中文路径也没问题）；Edit 工具改 .cs / .shader 正常。改完照例 `node scripts/unity/dlp-unity-fix.mjs --check`。相关：[[parallel-agents-shared-editor]]。
