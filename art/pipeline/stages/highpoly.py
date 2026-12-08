"""阶段 02 · 高模：用本地 ComfyUI 的 Hunyuan3D 生成高精度形状（无贴图）。

- single（默认）：Hunyuan3D 2.1，从配准后的正面概念图生成，细节最好，但深度只能猜。
- multiview：Hunyuan3D 2mv，四个配准后的概念视图一起作条件，深度由侧视图约束；前后很厚或很薄、
  宽裙摆 / 披风这类单视图容易猜错深度的资产用它（登记表 `highpoly_mode = "multiview"` 或命令行 `--mode multiview`）。
- omni（2026-12-08 起推荐）：本机 Hunyuan3D-Omni（继承 2.1、多了包围盒控制），正面概念图 + 登记表 reference_dimensions 当包围盒，
  比例由包围盒定死、不用猜深度。不走 ComfyUI，调 art/pipeline/hunyuan/omni_shape.py（Omni 自己的 venv，pipeline.toml [omni]）。
高模是「雕刻稿」的角色：只提供形状，后续在 Blender 里对齐、减面、烘焙法线与 AO。
输出不进 git（.gitignore），asset.json 里记录了可复现它的全部参数。
"""

from __future__ import annotations

import json
import shutil
import subprocess
import time

from PIL import Image

from lib import comfy, imaging
from lib.config import CFG, ROOT, AssetSpec
from lib.state import AssetState


def run_omni(spec: AssetSpec, st: AssetState, cn: dict, seed: int | None) -> None:
    """Hunyuan3D-Omni：正面概念图 + 包围盒（登记表 reference_dimensions）→ 白模"""
    o = CFG.section("omni")
    seed = seed or o["seed"]
    ver = st.next_version("highpoly")
    out = spec.stage_dir("highpoly")
    stem = f"HP_{spec.id}_v{ver:03d}"
    front = st.file(cn, f"CN_{spec.id}_v{cn['version']:03d}_front.png")
    glb = out / f"{stem}.glb"
    w, h, d = spec.raw["reference_dimensions"]
    cmd = [o["python"], str(ROOT / "art/pipeline/hunyuan/omni_shape.py"), str(front), str(glb), "--bbox", str(w), str(h), str(d),
           "--steps", str(o["steps"]), "--octree", str(o["octree"]), "--guidance", str(o["guidance"]), "--seed", str(seed)]
    print(f"→ Hunyuan3D-Omni（{o['steps']} 步，体素 {o['octree']}，包围盒 {w:g} × {h:g} × {d:g}，种子 {seed}）…", flush=True)
    t0 = time.time()
    subprocess.run(cmd, check=True)
    dt = time.time() - t0
    info = json.loads(glb.with_suffix(".json").read_text(encoding="utf-8"))
    inp = glb.with_name(glb.stem + "_input.png")
    st.add_version("highpoly", {
        "version": ver, "from_concept": cn["version"], "mode": "omni", "tool": "Hunyuan3D-Omni（本机，包围盒控制）", "checkpoint": info["generator"],
        "license": info["license"], "seed": seed, "steps": o["steps"], "octree_resolution": o["octree"], "guidance": o["guidance"],
        "bbox": [w, h, d], "faces": info["faces"], "seconds": round(dt, 1), "vram_gb": info["vram_gb"], "size_mb": round(glb.stat().st_size / 1e6, 1),
    }, [p for p in (inp, glb, glb.with_suffix(".json")) if p.exists()])
    print(f"✔ 高模 v{ver:03d}：{glb.relative_to(ROOT)}（{dt:.0f} 秒，{info['faces']} 面）")


def run(spec: AssetSpec, a) -> None:
    st = AssetState(spec)
    cn = st.require("concept")
    mode = getattr(a, "mode", None) or spec.raw.get("highpoly_mode", "single")
    if mode == "omni":
        run_omni(spec, st, cn, getattr(a, "seed", None))
        return
    p = CFG.section("highpoly")
    seed = getattr(a, "seed", None) or p["seed"]
    stats = comfy.ping()

    ver = st.next_version("highpoly")
    out = spec.stage_dir("highpoly")
    stem = f"HP_{spec.id}_v{ver:03d}"
    if mode == "multiview":
        panels = [Image.open(st.file(cn, f"CN_{spec.id}_v{cn['version']:03d}_{v}.png")).convert("RGBA") for v in imaging.VIEW_ORDER]
        imgs, xform = imaging.hunyuan_inputs_multiview(panels, p["input_size"], p["input_fill"])
        inputs, names = [], {}
        for v, im in zip(imaging.VIEW_ORDER, imgs):
            ip = out / f"{stem}_input_{v}.png"
            im.save(ip)
            inputs.append(ip)
            names[v] = comfy.upload_image(ip)
        graph = comfy.hunyuan3d_mv_graph(names, f"spiritfire/{stem}", p, seed)
        tool, ckpt = "Hunyuan3D 2mv（ComfyUI 原生节点，四视图条件）", p["checkpoint_mv"]
        license_ = "Tencent Hunyuan 3D 2.0 Community License：不得在欧盟 / 英国 / 韩国境内使用或分发"
    else:
        front = st.file(cn, f"CN_{spec.id}_v{cn['version']:03d}_front.png")
        inp, xform = imaging.hunyuan_input(Image.open(front).convert("RGBA"), p["input_size"], p["input_fill"])
        inp_path = out / f"{stem}_input.png"
        inp.save(inp_path)
        inputs = [inp_path]
        graph = comfy.hunyuan3d_graph(comfy.upload_image(inp_path), f"spiritfire/{stem}", p, seed)
        tool, ckpt = "Hunyuan3D 2.1（ComfyUI 原生节点）", p["checkpoint"]
        license_ = "Tencent Hunyuan 3D 2.1 Community License：不得在欧盟 / 英国 / 韩国境内使用或分发"
    # Preserve the exact local graph even when inference fails; track its hash with successful output.
    graph_path = out / f"{stem}_graph.json"
    graph_path.write_text(json.dumps(graph, indent=2), encoding="utf-8")
    print(f"→ {tool.split('（')[0]}（{p['steps']} 步，体素 {p['octree_resolution']}，种子 {seed}）…", flush=True)
    t0 = time.time()
    outputs = comfy.run(graph)
    dt = time.time() - t0
    src = comfy.output_file(outputs)
    glb = out / f"{stem}.glb"
    shutil.copyfile(src, glb)
    comfy.free_memory()

    params = {k: p[k] for k in ("steps", "cfg", "shift", "octree_resolution", "num_chunks", "threshold")}
    st.add_version("highpoly", {
        "version": ver, "from_concept": cn["version"], "mode": mode, "tool": tool, "checkpoint": ckpt,
        "license": license_,
        "seed": seed, **params, "input_transform": xform, "seconds": round(dt, 1),
        "comfyui": stats["system"].get("comfyui_version"), "gpu": stats["devices"][0]["name"],
        "size_mb": round(glb.stat().st_size / 1e6, 1),
    }, [*inputs, glb, graph_path])
    print(f"✔ 高模 v{ver:03d}：{glb.relative_to(ROOT)}（{dt:.0f} 秒，{glb.stat().st_size / 1e6:.1f} MB）")
