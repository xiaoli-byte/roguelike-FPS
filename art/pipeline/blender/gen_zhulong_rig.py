"""烛龙头颈的骨骼配置 art/pipeline/creature_rigs/SK_Boss_Zhulong.json。

模型（本机 Hunyuan3D 2mv 出形 + bl_proj_texture.py 四视图投影上色，art/source/characters/SK_Boss_Zhulong/00_source/）：
一截竖着的赤蛇脖子顶着一张石窟大像那样的人脸，脖子底下一道金箍（截面，游戏里接程序化的身子），胡须编成一根粗辫子垂在脖子前面，
头顶到后颈一排鳍。设计高 5 m（Blender 轴：front = -Y，生物左侧 = +X，up = +Z）。

    python art/pipeline/blender/gen_zhulong_rig.py
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
H = 5.0
EYE_X, EYE_Z, EYE_Y = 0.28, 4.09, -1.12

bones = {
    "root": {"head": [0, 0, 0], "tail": [0, 0, 0.3], "parent": None, "deform": False},
    "hips": {"head": [0, 0, 0.6], "tail": [0, 0, 1.0], "parent": "root", "deform": False},
    # 金箍 + 脖子根（接身子的截面，不动）
    "base": {"head": [0, 0.05, 0.0], "tail": [0, 0.05, 1.2], "parent": "hips"},
    "neck_1": {"head": [0, 0.05, 1.2], "tail": [0, 0.05, 2.3], "parent": "base"},
    "neck_2": {"head": [0, 0.05, 2.3], "tail": [0, 0.0, 3.3], "parent": "neck_1"},
    # 头（脸、鳞兜、头顶的鳍、八字胡）
    "head": {"head": [0, 0.0, 3.3], "tail": [0, -0.9, 4.3], "parent": "neck_2"},
    # 辫子不单独动：Hunyuan 出形时辫子和脖子前面长在一起（v001 给辫子两根骨头，一甩就把它从脖子上撕下来，拉伸 p99 26），跟着脖子走
    # 两只眼睛（发光壳）
    "eyes": {"head": [0, EYE_Y + 0.05, EYE_Z], "tail": [0, EYE_Y - 0.25, EYE_Z], "parent": "head"},
}
limits = [
    {"bones": ["eyes"], "box": [[90, 90, 90], [91, 91, 91]]},
    {"bones": ["base"], "box": [[-1.2, -1.6, -0.1], [1.2, 1.6, 1.3]]},
    {"bones": ["neck_1", "neck_2"], "box": [[-1.2, -1.6, 1.05], [1.2, 1.6, 3.5]]},
    {"bones": ["head"], "box": [[-1.2, -1.6, 2.75], [1.2, 1.6, 9]]},
]
soft_limits = [
    {"bones": ["neck_1", "neck_2"], "to": "base", "box": [[-2, -2, 1.05], [2, 2, 9]], "soft": [0, 0, 0.2]},
    {"bones": ["head"], "to": "neck_2", "box": [[-2, -2, 3.1], [2, 2, 9]], "soft": [0, 0, 0.25]},
]
rig = {
    "doc": "烛龙的头颈（第一章关底三选一，docs/ch1-elites-bosses.md「首领 · 烛龙」）：《大荒北经》「人面蛇身而赤……其瞑乃晦，其视乃明」。"
           "Tripo 没额度（2026-12-07），本机 Hunyuan3D 2mv 出形、bl_proj_texture.py 四视图投影上色。"
           "模型空间 front = -Y，生物左侧 = +X，up = +Z；设计高 5 m。base = 金箍和脖子根（接程序化的身子），脖子两节，head = 脸、鳞兜、鳍、八字胡，"
           "辫子和脖子前面长在一起、跟着脖子走，eyes = 两只眼（刚性 + 发光壳：睁眼是白昼）。",
    "source": "art/source/characters/SK_Boss_Zhulong/00_source/SK_Boss_Zhulong_proj.glb",
    "generator": {"tool": "Hunyuan3D 2mv (local ComfyUI) shape + four-view projection texture (art/pipeline/blender/bl_proj_texture.py) + semantic rig",
                  "mode": "hunyuan_native"},
    "license": "Tencent Hunyuan 3D 2.0 Community License：不得在欧盟 / 英国 / 韩国境内使用或分发（形状）；贴图由项目四视图投影",
    "height_m": H,
    "weights": "segments",
    "bones": bones,
    "limits": limits,
    "soft_limits": soft_limits,
    "rigid": [
        # 脸和八字胡整块跟头：两边的胡梢垂到下巴以下（z 2.9）；正中下巴底下是辫子的根，跟脖子走（只把下巴本身算头）
        {"bone": "head", "box": [[0.3, -1.6, 2.9], [0.95, -0.55, 3.75]]},
        {"bone": "head", "box": [[-0.95, -1.6, 2.9], [-0.3, -0.55, 3.75]]},
        {"bone": "head", "box": [[-0.3, -1.6, 3.3], [0.3, -0.55, 3.75]]},
        {"bone": "eyes", "sphere": [[EYE_X, EYE_Y, EYE_Z], 0.17], "blend": 0.2},
        {"bone": "eyes", "sphere": [[-EYE_X, EYE_Y, EYE_Z], 0.17], "blend": 0.2},
    ],
    "glow_shell": {"Eyes": "eyes"},
    "repack_uv": False,
    "provider_pbr": False,
    "bake_normal": False,
    "paint_shading": {"cavity_distance": 0.04, "cavity": 0.4, "ao": 0.25, "saturation": 1, "contrast": 1.04, "keep_brightness": False},
}
out = ROOT / "art/pipeline/creature_rigs/SK_Boss_Zhulong.json"
out.write_text(json.dumps(rig, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
print(out)
