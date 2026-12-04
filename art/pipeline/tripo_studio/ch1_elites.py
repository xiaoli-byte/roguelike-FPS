"""第一章精英怪 / 新首领的四视图（2026-12-01，docs/ch1-elites-bosses.md）。

    python art/pipeline/tripo_studio/ch1_elites.py sheet <ID> [N]      # 出四视图一行 → sheets_raw/<ID>_views_vN.png
    python art/pipeline/tripo_studio/ch1_elites.py split <ID> <N>      # 抠底、切成四张 → inputs/<ID>/{front,left,back,right}.png（1024² 透明底，同比例、同地面线）
    python art/pipeline/tripo_studio/ch1_elites.py check <ID>          # 四张拼一行存预览（上传 Tripo 前逐张核对朝向用）

之后走 Tripo MCP：四张图各要一个上传授权（tripo_create_image_upload_grant）→ curl PUT → tripo_multiview_to_model。
朝向规矩（用户级 CLAUDE.md）：「左侧」= 脸朝画面左边缘，「右侧」= 脸朝画面右边缘；放反会长出双面头。

提示词的规矩（记忆 concept-must-be-buildable / enemy-vfx-fitted-to-model / no-held-shields-on-rigs）：
只画 Tripo 建得出来的厚实实体件，不画飘带 / 镂空 / 细线 / 火焰烟雾光晕；发光只画成平镶的色块（进游戏走发光遮罩）；
双足的画 A 字站姿、左右对称、手指脚趾画清；防御长在身体上，不拿盾。
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(HERE.parent))

VIEWS = """Character turnaround sheet for a real-time 3D game enemy. Plain flat light-grey background. No text, no labels, no arrows, no ground plane, no cast shadows.
ONE SINGLE HORIZONTAL ROW of exactly FOUR full-body orthographic views of the SAME creature, same scale, feet on the same baseline, evenly spaced with a wide empty gap between neighbours (the figures never touch or overlap):
1. FRONT view, facing the viewer.
2. SIDE view facing the LEFT edge of the image — its face and chest point to the left.
3. BACK view.
4. SIDE view facing the RIGHT edge of the image — its face and chest point to the right.
{pose}

THE CREATURE — {subject}

STYLE: stylised hand-painted game art for a colourful roguelike shooter — chunky readable forms, large clean planes with bevelled edges, painted edge highlights, soft painted gradients, a little cel-shading. Not photoreal, not gritty. Even neutral studio lighting, no rim light.
BUILDABILITY RULES — this will be built as a real-time 3D model, so draw only what such a model can be: every part is thick and chunky, nothing thinner than a finger; NO cloth ribbons, NO chains, NO thin spikes, NO pierced holes or lattice, NO floating parts; NO fire, NO smoke, NO dust, NO glow haze — anything that glows is a flat inlaid coloured area with a crisp edge. The creature is perfectly symmetric left / right."""

BIPED_POSE = "POSE: neutral A-pose for rigging — standing upright, feet apart at shoulder width, both arms straight and held away from the body at about 40 degrees, hands open with every finger separated and clearly drawn, symmetric. Exactly the same pose in all four views."

ELITES: dict[str, dict[str, str]] = {
    # 负岳（雅丹石傀）：一座会走的雅丹。胸口三块岩板合着，里面是琥珀色的沙心；背上一小块裸露的沙心是常驻弱点
    "SK_Elite_Fuyue": {
        "pose": BIPED_POSE,
        "subject": """"Fuyue", a YARDANG STONE GOLEM about 3.4 m tall: slow, silent, like a walking desert mesa.
- MATERIAL: ochre-red desert SANDSTONE with clear horizontal sedimentary strata — alternating bands of rust red, warm tan and pale cream running level across the whole body — with wind-eroded rounded edges. Matte stone, no metal.
- SILHOUETTE: enormously wide flat-topped shoulders and upper back shaped like a small flat mesa, capped with a slab of darker brown cap-rock that overhangs slightly; NO neck; the head is a small wedge-shaped block of stone sunk between the shoulders, with two deep-set horizontal eye slits that are flat bright amber.
- CHEST: three big interlocking sandstone plates closed like a heavy door, with thin flat amber seams between them.
- BACK: between the shoulder blades one exposed hexagonal amber crystal face set flush into the stone (the "sand heart"), about the size of its head, flat bright amber-orange.
- ARMS: forearms thicker than its thighs, like stacked stone drums; each hand is a huge blunt fist with THREE thick stone fingers and one thumb.
- LEGS: short, sturdy, like squat pillars; wide flat feet with three blunt toes.
- DETAIL: one shallow engraved spiral petroglyph on each shoulder; two or three small tufts of dry yellow desert grass growing on top of the shoulder cap-rock (short and thick, like little cushions).""",
    },
}


def _env() -> None:
    """art/pipeline/.env 里的值强制盖过系统环境变量（本机系统变量里挂着一把没额度的旧 key）"""
    env = HERE.parent / ".env"
    if env.exists():
        for line in env.read_text(encoding="utf-8").splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.split("=", 1)
                os.environ[k.strip()] = v.strip().strip('"').strip("'")
    os.environ["ART_CONCEPT_PROVIDER"] = "openai"


def sheet(asset: str, variant: int, refs: list[Path] | None = None) -> None:
    _env()
    from lib import openai_image

    spec = ELITES[asset]
    prompt = VIEWS.format(pose=spec["pose"], subject=spec["subject"])
    raw = HERE / "sheets_raw"
    raw.mkdir(exist_ok=True)
    if refs:
        data, info = openai_image.edit(prompt, refs, model="gpt-image-2.6-sunburst", size="1536x1024", quality="high", background="opaque")
    else:
        data, info = openai_image.generate(prompt, model="gpt-image-2.6-sunburst", size="1536x1024", quality="high", background="opaque")
    dst = raw / f"{asset}_views_v{variant}.png"
    dst.write_bytes(data)
    (raw / f"{asset}_views_v{variant}.txt").write_text(prompt, encoding="utf-8")
    (raw / f"{asset}_views_v{variant}.json").write_text(json.dumps(info, ensure_ascii=False, indent=1), encoding="utf-8")
    print(dst, len(data), info.get("seconds"), "s")


def split(asset: str, variant: int) -> None:
    """抠底（四边洪泛的背景色 → 透明），按背景空白分成四个图（不按固定四等分），统一比例放进 1024² 透明画布、脚踩同一条线"""
    import numpy as np
    from PIL import Image
    from tripo_studio import figs

    src = Image.open(HERE / "sheets_raw" / f"{asset}_views_v{variant}.png").convert("RGB")
    parts = figs.figures(src, "row")
    assert len(parts) == 4, f"切出 {len(parts)} 个图，不是 4 个"
    out = HERE / "inputs" / asset
    out.mkdir(parents=True, exist_ok=True)
    tall = max(p.height for p in parts)
    wide = max(p.width for p in parts)
    k = min(940 / tall, 940 / wide)
    for name, fig in zip(["front", "left", "back", "right"], parts):
        im = fig.resize((max(1, round(fig.width * k)), max(1, round(fig.height * k))), Image.LANCZOS)
        canvas = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
        # 水平居中、脚底落在同一条地面线上（画布底边往上 42 像素）
        canvas.paste(im, ((1024 - im.width) // 2, 1024 - 42 - im.height), im)
        canvas.save(out / f"{name}.png")
        a = np.asarray(im)[..., 3]
        print(name, im.size, "不透明", round(float((a > 8).mean()), 3))
    check(asset)


def check(asset: str) -> None:
    from PIL import Image

    out = HERE / "inputs" / asset
    row = Image.new("RGB", (1024 * 4 // 2, 1024 // 2), (120, 124, 130))
    for i, name in enumerate(["front", "left", "back", "right"]):
        im = Image.open(out / f"{name}.png").resize((512, 512), Image.LANCZOS)
        row.paste(im, (i * 512, 0), im)
    dst = out / "check_front_left_back_right.jpg"
    row.save(dst, quality=90)
    print(dst)


if __name__ == "__main__":
    cmd, asset = sys.argv[1], sys.argv[2]
    if cmd == "sheet":
        sheet(asset, int(sys.argv[3]) if len(sys.argv) > 3 else 1, [Path(p) for p in sys.argv[4:]])
    elif cmd == "split":
        split(asset, int(sys.argv[3]))
    elif cmd == "check":
        check(asset)
    else:
        raise SystemExit(__doc__)
