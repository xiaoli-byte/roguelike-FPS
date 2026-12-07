"""蜃的骨骼配置 art/pipeline/creature_rigs/SK_Boss_Shen.json：按 bl_proc_shen.py 输出的件表生成。

蚌全是硬件：每一块（上壳、下壳、外套膜、铰链、每一簇盐晶、蜃珠）是一个网格岛，用 islands 整块绑到一根骨头上——
上壳 → shell_top（骨头的头在铰链轴上，绕 X 转就是开合），蜃珠 → pearl（升起、转、发光壳），其余 → shell_lo。
规则按顺序套：先上壳、下壳（包围盒大、会把挨着的小件也框进去），再一块块小件（盖过前面的），最后蜃珠。

    python art/pipeline/blender/gen_shen_rig.py
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
SRC = ROOT / "art/source/characters/SK_Boss_Shen/00_source"
info = json.loads((SRC / "parts.json").read_text(encoding="utf-8"))

hy, hz = info["hinge"][1], info["hinge"][2]
px, py, pz, pr = info["pearl"]
lip = info["lip_z"]
bones = {
    "root": {"head": [0, 0, 0], "tail": [0, 0, 0.3], "parent": None, "deform": False},
    "hips": {"head": [0, hy - 2.0, 0.8], "tail": [0, hy - 2.0, 1.2], "parent": "root", "deform": False},
    # 下壳（连外套膜、铰链、下唇的盐晶）
    "shell_lo": {"head": [0, hy - 2.0, 0.2], "tail": [0, hy - 2.0, lip], "parent": "hips"},
    # 上壳：骨头的头在铰链轴上（壳喙那条线），沿张开的壳往前
    "shell_top": {"head": [0, hy, hz], "tail": [0, hy - 2.6, hz + 1.15], "parent": "shell_lo"},
    "pearl": {"head": [px, py, pz], "tail": [px, py, pz + 0.5], "parent": "shell_lo"},
}


def box(bb, pad=0.01):
    return [[v - pad for v in bb[0]], [v + pad for v in bb[1]]]


big = {"shell_top": 0, "shell_lo": 1}
parts = sorted(info["parts"], key=lambda p: (big.get(p["name"], 2), p["bone"] == "pearl"))
islands = [{"box": box(p["bbox"]), "bone": p["bone"], "max_verts": 10 ** 6, "part": p["name"]} for p in parts]

rig = {
    "doc": "蜃的蚌（第一章首领，docs/ch1-elites-bosses.md「首领 · 蜃」）：Blender 程序化（art/pipeline/blender/bl_proc_shen.py，"
           "Tripo 多视图建模 2026-12-07 被套餐拒了）。模型空间 front = -Y（张口朝前），生物左侧 = +X，up = +Z；"
           f"高 {info['height']:.2f} m（下壳底到张开的上壳顶），上壳张开 {info['open_deg']:.0f}° 建，游戏里绕铰链轴（shell_top 骨头的头，沿 X）转着开合。"
           "全是硬件：每一块整块绑一根骨头（islands）。蜃珠一根骨头 + 发光壳（弱点）。",
    "source": "art/source/characters/SK_Boss_Shen/00_source/SK_Boss_Shen_proc.glb",
    "generator": {"tool": "Blender procedural (art/pipeline/blender/bl_proc_shen.py) + semantic rig", "mode": "procedural_native"},
    "license": "project-original procedural model (art/pipeline/blender/bl_proc_shen.py)",
    "height_m": round(info["height"], 4),
    "weights": "segments",
    "bones": bones,
    "islands": islands,
    "glow_shell": {"Pearl": "pearl"},
    "repack_uv": True,
    "uv_method": "smart",
    "uv_angle": 60,
    "provider_pbr": False,
    "bake_normal": False,
    "paint_shading": {"cavity_distance": 0.05, "cavity": 0.35, "ao": 0.25, "saturation": 1, "contrast": 1.04, "keep_brightness": False},
}
out = ROOT / "art/pipeline/creature_rigs/SK_Boss_Shen.json"
out.write_text(json.dumps(rig, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
print(out, len(islands), "islands")
