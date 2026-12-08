"""Hunyuan3D-Omni 出形（腾讯混元 3D Omni，2025-09-25；本机能跑的最新一代 Hunyuan3D，继承 2.1，多了包围盒 / 骨架姿势 / 点云 / 体素控制）。

2026-12-08 起本机建模先用它（用户：「生成模型用最新的 hunyuan3D」「tripo 额度用完了，用 hunyuan3D 来先生成」）。
2026 年的 Hunyuan3D-Buffalo 1.0、WorldClaw 只发了论文没放权重，3.x 只在腾讯云上，所以本机最新的是 Omni。
出的是白模（形）；上色走四视图投影（art/pipeline/blender/bl_proj_texture.py）。

环境（不在项目里，装在 C:/Users/admin/Hunyuan3D-Omni）：
  · 代码：github.com/Tencent-Hunyuan/Hunyuan3D-Omni（官方仓库，原样 clone，不改）
  · 权重：huggingface.co/tencent/Hunyuan3D-Omni 的 EMA 版（model/pytorch_model_ema.bin）+ vae + 各 config → weights/
  · 图像编码器 facebook/dinov2-large 在 hf_cache/
  · venv：Python 3.11 + torch cu128（RTX 5090 的 sm_120 要 cu128 起；官方写的 torch 2.5.1 cu124 跑不了 50 系）
  · 显存约 10 GB
许可：Tencent Hunyuan 3D Omni Community License（不得在欧盟 / 英国 / 韩国境内使用或分发），资产清单的 license 字段照写（tests/asset-licenses.test.mjs 认「Hunyuan」这个词和地区限制）。

用法（用 Omni 的 venv 跑）：
  C:/Users/admin/Hunyuan3D-Omni/venv/Scripts/python.exe art/pipeline/hunyuan/omni_shape.py <输入图> <输出.glb>
      [--bbox 宽 高 深]   包围盒控制（米或任意单位，只看比例）：定死长宽高的比例——四视图里量出来的尺寸照填，出来就不会是「圆滚滚的玩具比例」
      [--steps 50] [--octree 512] [--guidance 4.5] [--seed 1234] [--no-ema]
输入图：正面（或正侧 3/4）一张，没有透明通道时按四边的底色抠掉背景（lib/imaging.key_flat_background）。
输出：<输出.glb>（米制不定：最长边归一到 2，后面的管线按 height_m 缩放）+ 同名 .json（参数、耗时、面数）。
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path

OMNI = Path(os.environ.get("HY3D_OMNI", "C:/Users/admin/Hunyuan3D-Omni"))
os.environ.setdefault("HF_HOME", str(OMNI / "hf_cache"))
sys.path.insert(0, str(OMNI))
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import numpy as np  # noqa: E402
import torch  # noqa: E402
from PIL import Image  # noqa: E402


def clean(mesh):
    """去浮块、清退化面（官方的 FloaterRemover / DegenerateFaceRemover 经临时文件转 pymeshlab，Windows 上临时文件开着就不能再打开，跑不了）：
    连通块里面数不到最大那块 2% 的丢掉，再去掉退化面、合并重复顶点"""
    import trimesh

    parts = mesh.split(only_watertight=False)
    if len(parts) > 1:
        big = max(len(p.faces) for p in parts)
        mesh = trimesh.util.concatenate([p for p in parts if len(p.faces) >= big * 0.02])
    mesh.update_faces(mesh.nondegenerate_faces())
    mesh.remove_unreferenced_vertices()
    mesh.merge_vertices()
    return mesh


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("image")
    ap.add_argument("out")
    ap.add_argument("--bbox", type=float, nargs=3, metavar=("W", "H", "D"))
    ap.add_argument("--steps", type=int, default=50)
    ap.add_argument("--octree", type=int, default=512)
    ap.add_argument("--guidance", type=float, default=4.5)
    ap.add_argument("--seed", type=int, default=1234)
    ap.add_argument("--no-ema", action="store_true")
    a = ap.parse_args()

    from lib.imaging import key_flat_background
    from hy3dshape.pipelines import Hunyuan3DOmniSiTFlowMatchingPipeline

    out = Path(a.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    img = key_flat_background(Image.open(a.image))
    rgba = out.with_name(out.stem + "_input.png")
    img.save(rgba)

    t0 = time.time()
    pipe = Hunyuan3DOmniSiTFlowMatchingPipeline.from_pretrained(str(OMNI / "weights"), variant=None if a.no_ema else "ema")
    t1 = time.time()
    bbox = None
    if a.bbox:
        b = np.asarray(a.bbox, np.float32)
        b = b / b.max()
        bbox = torch.from_numpy(b).view(1, 1, 3).to(pipe.device).to(pipe.dtype)
    res = pipe(
        image=str(rgba), bbox=bbox, num_inference_steps=a.steps, octree_resolution=a.octree, mc_level=0,
        guidance_scale=a.guidance, generator=torch.Generator("cuda").manual_seed(a.seed),
    )
    mesh = clean(res["shapes"][0][0])
    mesh.export(out)
    t2 = time.time()
    ext = (mesh.bounds[1] - mesh.bounds[0]).tolist()
    info = {
        "generator": "Hunyuan3D-Omni (tencent/Hunyuan3D-Omni, " + ("pytorch_model.bin" if a.no_ema else "EMA") + ")",
        "license": "Tencent Hunyuan 3D Omni Community License：不得在欧盟 / 英国 / 韩国境内使用或分发",
        "image": str(a.image), "bbox": a.bbox, "steps": a.steps, "octree": a.octree, "guidance": a.guidance, "seed": a.seed,
        "faces": int(len(mesh.faces)), "verts": int(len(mesh.vertices)), "extent": [round(v, 4) for v in ext],
        "load_s": round(t1 - t0, 1), "gen_s": round(t2 - t1, 1), "vram_gb": round(torch.cuda.max_memory_allocated() / 2**30, 2),
    }
    out.with_suffix(".json").write_text(json.dumps(info, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(info, ensure_ascii=False))


if __name__ == "__main__":
    main()
