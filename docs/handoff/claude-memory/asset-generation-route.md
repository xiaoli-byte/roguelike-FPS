---
name: asset-generation-route
description: "How new building/terrain 3D assets should be generated: local Codex for reference/concept/multiview images, then Tripo web for the model"
metadata:
  node_type: memory
  type: reference
  originSessionId: 4c50e5a1-faa4-4dc5-9090-a7e102e590aa
  modified: 2026-11-06T17:56:15.449Z
---

User instruction (2026-10-17): for new architecture / terrain models, generate reference, concept and multi-view images with the local Codex CLI (pipeline.toml `[concept] provider = "codex"`), then open the Tripo Studio web app (studio.tripo3d.ai) to generate the model.

Repo route that matches: `art/pipeline/tripo_assets.py` — `concept <ID>` (GPT Image four-view sheet via Codex) → `inputs <ID>` (the four views to upload as Tripo multiview) → user/agent generates in Tripo Studio → `import <ID> --file <inbox file> --task <studio url>` → assetctl build / validate / review / approve / publish → `unity_export.py`.

Tripo Studio settings that worked (2026-10-17 desert batch): 智能网格 tab, multiview input (main = front, then 左侧 / 右侧 / 后 = pipeline left/right/back), 生成数量 1, AI 模型 P2.0, 拓扑 三角面, face count ≈ class LOD0 budget (8000 architecture, 4000 for repeated wall pieces). Mesh = 100 credits; it comes out untextured, 纹理生成 = +30 credits (ask first). 导出 GLB 4k is free and lands in S:\文档\Downloads. The DCC Bridge "发送至" path (Blender receiver `art/tools/tripo_receiver.py`, addon installed in Blender 5.2.1) handshakes but never delivered files, so archive downloads into `art/source/_tripo_inbox/<UTC>_<ID>.glb` + JSON receipt (sha256) and import from there.

Codex concept model: codex-cli 0.146.0 on PATH rejects `gpt-6.1-sol`, and on 2026-10-20 its `gpt-5.6-sol` returned 429 for everything. The Codex desktop app bundles codex-cli 0.160 at `%LOCALAPPDATA%/OpenAI/Codex/bin/<hash>/codex.exe`, which runs the configured `gpt-6.1-sol` fine: prepend that dir to PATH for `tripo_assets.py concept` (codex_image uses shutil.which). Two parallel concept runs are OK (~1 min each).

Tripo gotchas (2026-10-20 ch1 map kit, 24 assets): upload tight 1024² crops of the four concept figures, not the 512×1024 registered panels; verify all four slots filled before 生成 (an upload can silently fail); navigating away while the export dialog shows 导出中 cancels the download, so wait for the file to land; after ~15 4k model loads the tab freezes — open a new tab. Smart mesh can turn a bush into a thin slab: feed the front view to all four slots for radially symmetric scatter. Image models often draw the BACK view unmirrored — flip it before Tripo. Don't run `bridge.sh` while the user may be launching the Unity editor: a concurrent batchmode package resolve made both hit EPERM in PackageCache. Record: docs/art/ch1-map-kit.md.

2026-10-22 (ART5/ART7, 23 Tripo pieces): run Codex steps through a Python wrapper that prepends the 0.160 dir to PATH — a bash `PATH=...` with `$LOCALAPPDATA` silently falls back to 0.146 ("gpt-6.1-sol not supported"). Studio can switch to English mid-session; the input panel keeps the last topology/face count. Queue work as: generate → when the mesh appears click Texture → clear the four slots (trash icons) and generate the next; earlier meshes are textured by clicking their tile in the asset list. Exports: close the dialog (Escape) before navigating to the next task URL or the page stays on the old model; and poll the Downloads folder until the file size is stable before navigating — a fixed 10 s wait silently cancelled 6 of 20 downloads. Tripo meshes come out narrower than the concept, so many pieces publish smaller than registered (uniform fit to the tightest axis): give placement scales in the doc. Modular kit pieces that must tile exactly (plank road) are better as Blender procedural (art/pipeline/blender/bl_proc_timber.py). Records: docs/art/ch2-kit.md, props-loot.md, ch3-kit.md.

2026-10-23 (ch4 lords 大鹗 / 雷泽雷神): plain `codex` (0.146) rejected 6.1-sol / 5.6-sol and its image tool returned 403 with gpt-5.6-terra (the 0.160 bundle above was not tried); the OpenAI API key in art/pipeline/.env had no credits (429). Working fallback: **Tripo Studio's own 图片 tab (GPT Image 2.5, free quota, 16:9, reference upload, 4K upscale 10 credits)**. Its model rewrites long prompts: drop chapter backstory naming other creatures (it drew 夔 instead of 大鹗), put "MANDATORY CHANGES from the attached sheet" first (else it copies the reference's glow / pose), and say "ONE SINGLE HORIZONTAL ROW". Register with the redesign_sheets format (`generation.provider = tripo_studio`); `ART_CONCEPT_PROVIDER=openai` forces the API for one run. Claude in Chrome dropped twice mid-session (another session may hold it); the extension must be signed in with the desktop app's account.

2026-11-03: the user said Codex has no balance left — 「用tripo出概念图即可」. Concept / four-view images now go through Tripo Studio's 图片 tab by default, not Codex.

2026-11-07 Tripo Studio facts (zhurong kit, docs/art/zhurong-kit-31.md §4–5): image-page prompts over ~3000 chars fail silently (no record) — keep < 2700; clicking the 16:9 button when already selected DESELECTS it; a reference crop containing braziers makes GPT paint flaming braziers in — go text-only + "STRICTLY NOTHING ELSE". Model page: 智能网格 → 多视图, triangle topology up to 50000 faces; texture via the LEFT 纹理生成 module with 去光处理 on + 4K (20 credits) — the quick 纹理生成 button under the model starts at once with defaults (no delight); settings don't persist. Export dialog lets you set the filename (= asset ID); the first click after navigation is often swallowed — open the dialog / fill the name with page JS, then click its 导出 by coordinate. The "Claude is active in this tab group" banner can cover the toolbar.

2026-11-07: the user gave a new OpenAI API key with credits (stored in gitignored `art/pipeline/.env` as OPENAI_API_KEY; tested: /v1/models 200, gpt-image-2.5-sunburst available). BUT image generation then failed with `credit_balance_exhausted` (the key lists models but its org has no image balance), and Codex (ChatGPT sign-in) rejects gpt-6.1-sol while `gpt-6-luna` answers DONE without making an image — so both OpenAI routes were unusable on 11-07; Tripo Studio 图片页 stayed the working route. The Tripo Studio helper scripts (register_sheet / figs / crop_inputs / archive / run_pipe / ap.sh) now live in `art/pipeline/tripo_studio/`.

2026-11-08 (火神殿, art/reviews/ch3-fire-temple/): the desktop app's built-in browser pane is NOT logged into Tripo (shows 注册/登录, premium models locked) — go straight to Claude in Chrome. Converting a user's off-style image (western temple) worked in two free rounds: v1 text-only describing the user's composition with our architecture (got the buildings right but photoreal + carved everywhere), then v2 = upload v1 as reference + numbered "MANDATORY CHANGES" subtraction list (hand-painted, plain blocks, peaks without lava, layered fog, no red-brown cast). Image-page outputs are `.../<task>/image_0.png` etc. (actually WebP); fetch them in-page and save as one bundle download. A long in-page JS polling loop froze the tab (CDP 45 s timeout) — poll with short calls instead.

How to apply: prefer Claude in Chrome (the user's logged-in browser) for Tripo; never type credentials; generation spends the user's Tripo credits and downloads need confirmation per action. Related: [[unity-formal-dev-scope]].

2026-10-20: the user rejected two Tripo vegetation/scatter pieces (plant on sand mound, bush cluster) as low quality and had them remodelled in local Blender (5.2.1, bpy scripts under art/pipeline/blender). The rest of the ch1 kit stays on the Tripo route — see [[scope-feedback-narrowly]].

2026-11-17：Claude in Chrome 连不上（list_connected_browsers 有一台，tabs_context 一直超时），Tripo 图片页走不了。用户当场给了新的 OpenAI key（「改用chatgpt新key」，已写进 gitignore 的 `art/pipeline/.env`），**API 出图可用**：`lib/openai_image.py` 的 generate / edit，`gpt-image-2.5-sunburst`、2048x1152、high，一张 35–50 秒。坑：本机系统环境变量里还挂着一把没额度的旧 `OPENAI_API_KEY`，会盖掉 .env（报 credit_balance_exhausted）——调用前把 .env 的值强制写进 os.environ；pipeline.toml 的 `[concept] provider` 还是 codex，走管线命令要 `ART_CONCEPT_PROVIDER=openai`。场景概念的有效流程：纯文字出初稿（按 6/3/1 三段写）→ 把上一版当参考图 + 编号的「MANDATORY CHANGES」减法清单改稿 → 用定稿当风格参考出套件表。见 [[ch4-concepts-631]]。

2026-11-22：用户连给两把 ChatGPT key。第一把出图 429 `credit_balance_exhausted`；**第二把能出图**（gpt-image-2.6-sunburst，1024² low 一张约 11 s），已写进 `art/pipeline/.env` 的 OPENAI_API_KEY。现在概念图 / 四视图优先走 API（`art/pipeline/lib/openai_image.py` 的 generate / edit；调用前把 .env 的值强制写进 os.environ，本机系统变量里有没额度的旧 key），Tripo 图片页是后备；模型照旧走 Chrome 里的 Tripo 建模页（用户 11-22：「需要模型生成和图片生成请大胆使用 chrome 的 tripo」）。测额度用 1024² low 一张即可。

2026-11-28：装了 Tripo Studio MCP（用户级，连接名 `tripo`，`https://msapi.tripo3d.ai/mcp`，OAuth client `studio-claude-code`，回调端口 3000）+ Skill 插件 `tripo-studio-mcp@tripo-studio`。**建模、贴图、PBR、重拓扑、分件、绑骨、动作、导出现在优先走 MCP 工具（`mcp__tripo__*`），不再开 Chrome**。上传图片：先 `tripo_create_image_upload_grant` 拿签名地址，curl PUT 上传后再传 object_key；GLB 直接用 `tripo_get_model_asset` 返回的 model_url 下载（不占导出额度）。重新登录要在终端面板里跑 `claude mcp login tripo`，后台 Bash 没有 TTY 会失败。授权当天账号里的资产和任务列表都是空的——如果和网页上的积分账号对不上，先核对授权的是哪个账号。图片页（GPT Image）MCP 里没有对应工具，出概念图仍走 OpenAI API / 网页。

11-28 补充（朱雀步枪拆件）：用户提醒「你不是可以用mcp去做了吗」——Tripo 的活**先走 MCP，别绕 Chrome**。
- 11-29 查实更正：MCP 和 Chrome 里登录的 Studio 是**同一个 Tripo 账号**（用户编号 2251799815491998），但资产库分开。MCP 只看得到经 MCP 创建的模型；Studio 网页工作区里的项目（例如朱雀 e38a3ea4 和用户做的拆件）用 get_model_asset 取会报 not_found，MCP 做的东西在 Studio 资产面板里也不显示。要在 MCP 里操作 Studio 的模型，得先把本地 GLB 走 upload grant → import_model。别的会话也在用这个 MCP 账号。
- 11-28 晚 Chrome 的下载不落盘，S:\文档\Downloads 22:22 以后没有新文件。从页面往 127.0.0.1 发数据也会被 Chrome 拦。
- segment_model 出的件会重新展 UV，每件一张小贴图。所以拆件版只拿来给原模型的面贴标签（面心最近邻），切原模型，原 UV 和贴图保留。见 build_zhuque_rifle.py --seg。

2026-11-29（第一章渡船，docs/art/ch1-rebuild-kit.md「渡船」）：静态件第一次全程走 MCP，不开 Chrome。
- 四视图照旧：`ch1_rebuild_kit.py concept` → `register_sheet.py … --openai <调用记录>` → `crop_inputs.py`。
- 四张视图各 `tripo_create_image_upload_grant` + curl PUT（带返回的三个头），再 `tripo_multiview_to_model`：family smart_mesh、Nexus-v2.0（= P2.0）、quad false、face_limit、texture true + detailed（4K）+ delight true、pbr false——网格和纹理一个任务出，一分多钟。
- `tripo_get_model_asset` 的 model_url 是带 EXT_meshopt_compression 的 GLB：Blender 5.2 能直接导入；`retexture.replace_images` 11-29 已修成会搬压缩块的偏移（之前 tone_match 后导入报 Meshopt decoding failed）。
- `archive.py` 用 `TRIPO_DOWNLOADS=<临时目录>` 指到下载的 `<ID>.glb`；收据里手工补 MCP 的工具名、幂等键、任务号、模型号。MCP 不返回实际扣的积分。
- 摆进场景后要从出生点实拍确认看不看得到（渡船第一版被台沿挡住，只露出缆桩尖）。
