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


def key_holes(img: Image.Image, tol: float = 22.0, min_share: float = 0.0015) -> Image.Image:
    """key_flat_background 只抠和图边连通的底色；被物件围起来的底色（辘轳和两根立柱之间、门洞里）会被当成实体，出形时长成一面薄墙。
    这里再把和底色几乎一样、成片（≥ 全图 0.15%）的封闭区域也抠掉"""
    from scipy import ndimage

    a = np.asarray(img.convert("RGBA")).copy()
    opaque = a[..., 3] > 0
    if not opaque.any() or opaque.all():
        return img
    rgb = a[..., :3].astype(np.float64)
    # 四视图的底是平整的中性浅灰（#CDCDCD–#D6D6D6）：几乎无彩、亮度 185–235。注册好的视图透明处 RGB 是 0，没法拿它估底色，直接按这个特征找
    neutral = (rgb.max(-1) - rgb.min(-1) < 7) & (rgb.mean(-1) > 185) & (rgb.mean(-1) < 235) & opaque
    lab, n = ndimage.label(neutral)
    if n == 0:
        return img
    idx = np.arange(1, n + 1)
    sizes = ndimage.sum(np.ones_like(lab), lab, index=idx)
    lum = rgb.mean(-1)
    std = np.sqrt(np.maximum(ndimage.mean(lum ** 2, lab, idx) - ndimage.mean(lum, lab, idx) ** 2, 0))
    # 成片（≥ 全图 0.15%）而且平（亮度起伏 < 4，石头、灰泥都有明暗，不会被当成底）
    keep = idx[(sizes >= min_share * lab.size) & (std < 4)]
    a[np.isin(lab, keep), 3] = 0
    return Image.fromarray(a, "RGBA")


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
    # 被 assetctl 当子进程调时标准输出不是控制台（Windows 默认 GBK），打印带中文许可证的 JSON 会报编码错
    sys.stdout.reconfigure(encoding="utf-8")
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
    src = Image.open(a.image)
    # 抠底色：先按图边连通抠（lib.imaging），再抠被围起来的成片底色。底色取原图四边的中位数
    img = key_flat_background(src)
    img = key_holes(img)
    rgba = out.with_name(out.stem + "_input.png")
    img.save(rgba)
    # Omni 读图用 cv2.imread，路径里有中文（项目在「枪火重生」下）就读成 None：另存一份到纯英文的临时目录给它读
    import tempfile
    feed = Path(tempfile.gettempdir()) / f"omni_input_{os.getpid()}.png"
    img.save(feed)

    t0 = time.time()
    pipe = Hunyuan3DOmniSiTFlowMatchingPipeline.from_pretrained(str(OMNI / "weights"), variant=None if a.no_ema else "ema")
    t1 = time.time()
    bbox = None
    if a.bbox:
        b = np.asarray(a.bbox, np.float32)
        b = b / b.max()
        bbox = torch.from_numpy(b).view(1, 1, 3).to(pipe.device).to(pipe.dtype)
    res = pipe(
        image=str(feed), bbox=bbox, num_inference_steps=a.steps, octree_resolution=a.octree, mc_level=0,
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
