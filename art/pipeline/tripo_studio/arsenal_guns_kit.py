"""网页原创四把枪的枪模四视图（2026-11-30）：连珠雷铳 = 雷音叉、回雪环刃 = 臂缚月牙架、爆竹钉铳 = 舞狮竹铳、逐日机铳 = 金乌。

    python art/pipeline/tripo_studio/arsenal_guns_kit.py prompts            # 把四份提示词写到 prompts/<ID>.txt
    python art/pipeline/tripo_studio/arsenal_guns_kit.py concept <ID> [N]   # 出第 N 版四视图 → sheets_raw/<ID>_vN.png
    python art/pipeline/tripo_studio/arsenal_guns_kit.py split <ID> N [--rows a,b,c,d] [--mirror left,top,...]
                                                                              # 切开、转成立姿 → inputs/<ID>/{front,left,back,right}.png

每把是什么物件、怎么拿，定在 docs/art/weapon-structures.md 第 3 节；画风照《枪火重生》的武器（低多边形大块面、平涂、亮边、
两三个干净色块加一个发光点缀），不出现现实枪的结构（导轨、弹匣、枪托、螺丝）。

**出图按横放、切完再转成立姿。** 第一版让模型直接画「立起来、出口朝上」的四视图，鸟兽造型的枪被画成了站立的偶
（狮脸朝侧面、乌鸦蹲着、雷音叉两股叠成上下）。所以改成枪最自然的姿势：四行，出口朝左，从上到下是
左侧视、俯视、右侧视（出口朝右）、仰视；切开后各转 90° 成「出口朝上」，再按朱雀步枪的摆法（build_zhuque_rifle.py）交给 Tripo 多视图：
    front 槽 = 左侧视顺时针转 90°（握把伸向画面左边）    left 槽 = 俯视顺时针转 90°（从枪的脊背看，枪的左侧在画面左边）
    back 槽  = 右侧视逆时针转 90°（握把伸向画面右边）    right 槽 = 仰视顺时针转 90°（从握把这一侧看，枪的左侧在画面右边）
Tripo 的「正面」是剪影信息最多的侧面；按用户定的规矩，left 槽里「脸」（= front 槽朝观众的那一面，枪的左侧）朝画面左边缘。
持握沿用游戏里现成的右手姿势：物件沿射击线伸展，后倾的握把挂在物件下方靠后的位置（WeaponModels 的约定：原点 = 右手握把顶端，出口朝 −Z）。
活动件里要逐片动、要按弹量增减的（环刃、鞭炮弹链、日芒鳍）不画进模型，运行时用程序化部件挂在模型的节点上。

出图走 OpenAI 图像接口（key 在 gitignore 的 art/pipeline/.env）。2026-11-30 本机的 Codex CLI 用 ChatGPT 账号登录时不支持
gpt-6.1-sol，pipeline.toml 默认的 codex 通道出不了图。接口对「weapon / launcher / blade」这类词有时按 illicit 拦掉，提示词用道具口吻写。
"""
from __future__ import annotations

import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

SHEET = """Orthographic model sheet of ONE stylized fantasy game prop for 3D modelling: {what}.
The image shows exactly FOUR views of the SAME object stacked in FOUR HORIZONTAL ROWS, one view per row, on a plain flat light grey background.
STRICTLY NOTHING ELSE: no text, no labels, no numbers, no arrows, no frames, no hands, no character, no ground, no cast shadows, no effects, no sparks, no glow halos.

The object lies HORIZONTALLY in every row, drawn at the same scale and centred, nothing cropped, with empty margin above and below each view. Flat orthographic drawing with no perspective. Even neutral lighting.

ROW 1 (top) — LEFT SIDE VIEW: the front end points to the LEFT edge of the image, the grip handle hangs DOWN below the body. {side}
ROW 2 — TOP VIEW, looking straight down on the object's back: the front end points to the LEFT edge, the view is symmetric about its horizontal centre line, the grip handle is hidden under the body. {top}
ROW 3 — RIGHT SIDE VIEW, the exact mirror image of row 1: the front end points to the RIGHT edge of the image, the grip handle hangs DOWN.
ROW 4 (bottom) — BOTTOM VIEW, looking straight up at the object's underside: the front end points to the LEFT edge, symmetric about its horizontal centre line, the grip handle is seen end-on in the middle. {bottom}

THE OBJECT: {body}

HOW IT IS HELD (must be drawn): one short thick grip handle hangs under the body in the rear third and slants backward, sized for one fist, with a small ring guard just in front of it. {hold}

DO NOT DRAW: {omit}

PROPORTIONS: total length about {length} cm, about {height} cm tall without the grip, and narrow: in the top view its widest part is about {width} cm. Chunky and sturdy: every part is at least two fingers thick, no thin wires, no fragile spikes, no floating parts — everything is one connected solid object.

ART STYLE: stylized low-poly hand-painted game prop in the style of Gunfire Reborn. Very few large flat facets, sharp shard-like plates, flat colours with simple two-step shading and thin bright edge highlights, almost no surface texture or noise. Only {colours}. Glowing parts are small and few: {glow}. It must read as a mythical Chinese ritual object: no rails, no magazine box, no shoulder stock, no screws, no scope."""

GUNS: dict[str, dict[str, str]] = {
    # 连珠雷铳 arcchain：雷音叉（两股左右并排：玩家从后上方看得到两根发光的叉股）
    "SM_Weapon_ThunderFork": dict(
        what="a giant bronze 'thunder tuning fork' wand",
        side="The two prongs line up exactly one behind the other, so only ONE prong is visible as a single straight bar; the yoke is seen edge-on as a thick block.",
        top="BOTH prongs are visible side by side with the empty gap between them; the cloud-scroll yoke is seen face-on with the round pearl in its centre.",
        bottom="BOTH prongs are visible side by side with the gap between them.",
        body=("Front half: two long thick parallel prongs of dark blue-black metal, rectangular in cross-section, straight, with chamfered tips; "
              "the two prongs lie side by side in one horizontal plane (like a tuning fork lying flat on a table) and the gap between them is as "
              "wide as one prong. Middle: a heavy flat U-shaped bronze yoke where the prongs join, shaped like a rolled thunder-cloud scroll with "
              "two spiral curls, with one round pale-cyan pearl set in the middle of its top face. Rear half: a thick straight stem of dark metal "
              "with three raised bronze bands, ending in a bronze claw socket that holds a faceted pale-cyan crystal as big as a hen's egg."),
        hold="The grip is wrapped in indigo cord and has a chunky bronze knuckle-guard bar in front of the fist.",
        omit="lightning, electricity, sparks, any second handle, any strap.",
        length="78", height="12", width="13",
        colours="dark blue-black metal, aged bronze, indigo cord",
        glow="the pearl in the yoke, the crystal at the rear end, and one thin pale-cyan line along the inner face of each prong",
    ),
    # 回雪环刃 glaive：臂缚月牙架（环刃本身运行时程序化，不画）
    "SM_Weapon_MoonRack": dict(
        what="a white jade 'moon-ring spinner' forearm bracer",
        side="The bracer plate is a low curved shell; the turntable dish is seen edge-on as a thin slab with the short pin standing on it.",
        top="The turntable dish is seen as a full circle with the pin in its centre; the two horns curve outward to both sides at the front like a crescent moon.",
        bottom="Two thick leather straps cross the underside of the bracer plate.",
        body=("A long flat sled of white jade and cold silver. Rear half: a curved bracer plate that lies on top of a forearm, made of three "
              "overlapping white jade plates with silver rims, with two thick dark leather straps underneath. Front half: a round flat silver "
              "turntable dish as wide as a hand, lying flat on top of the sled, with one short thick upright pin in its centre (a toy moon ring "
              "will be placed on the pin later). At the very front two short thick horns of white jade curve outward to the left and right like "
              "a crescent moon, with silver caps."),
        hold="The grip hangs under the front of the bracer plate, wrapped in pale grey cord.",
        omit="any ring, disc or other object on the turntable (the turntable is EMPTY, only the pin), strings, feathers.",
        length="62", height="10", width="26",
        colours="white jade, cold silver, dark grey leather",
        glow="one pale blue crystal on top of the pin and one thin pale blue line along each horn",
    ),
    # 爆竹钉铳 firecracker：舞狮竹铳（鞭炮弹链运行时程序化，不画）
    "SM_Weapon_LionBamboo": dict(
        what="a 'lion dance bamboo horn' festival prop",
        side=("The lion head is seen in PROFILE looking to the LEFT: its open mouth is at the far left end, the horn and brows are on top, the "
              "lower jaw is at the bottom; the bamboo pole comes straight out of the back of the head."),
        top="We see the TOP of the lion's head (the horn, the gold mirror and the two brows), NOT its face; the mouth opening is at the far left end.",
        bottom="We see the underside of the lower jaw and the bamboo.",
        body=("A thick green lacquered bamboo pole, as thick as a wrist, with four raised gold bamboo nodes, lying horizontally. Mounted on its front "
              "end is a Southern Chinese lion dance head as big as two fists that looks straight FORWARD along the pole (the pole is its neck): "
              "red lacquer face, a round gold mirror on the forehead, one short gold horn on top, two big round white eyes with black pupils under "
              "thick gold brows on the sides of the head, a wide OPEN square mouth at the very front with a dark hollow inside and a separate chunky "
              "red lower jaw, and a short collar of white fur plates behind the head. The rear end of the bamboo is closed by a gold cap with a "
              "short red tassel knot. On the left side of the bamboo, just behind the fur collar, is one square gold feed port."),
        hold="The grip is red lacquered wood. Under the bamboo in front of the ring guard there is one more short red hand hold.",
        omit="firecrackers, fuses, sparks, smoke, any hanging belt or chain, any ribbon longer than the tassel knot.",
        length="70", height="20", width="17",
        colours="red lacquer, green bamboo, gold trim, a little white fur",
        glow="the inside of the lion's mouth glows dull orange; nothing else glows",
    ),
    # 逐日机铳 sunchaser：金乌（日芒鳍运行时程序化，不画）
    "SM_Weapon_SunCrow": dict(
        what="a 'three-legged golden sun crow' ritual horn",
        side=("The crow is seen in PROFILE flying to the LEFT with its body level: the beak points left, the three tube legs stick out to the left "
              "under the head, the tail points right; the sun disc on its back is seen edge-on as a thin slab."),
        top="We look down on the crow's back: the sun disc is seen as a FULL CIRCLE in the middle of the back, the head and beak point left, both folded wings are symmetric.",
        bottom="We see the crow's belly, the undersides of the three tubes and the rounded hand rest.",
        body=("A three-legged golden crow stretched out horizontally like a bird in level flight. Front: three short thick dark bronze tubes "
              "side by side in a triangle — the crow's three legs held straight forward under its chest, with gold claw rings around each tube "
              "mouth; the tube mouths are the very front of the object. Above and just behind the tubes the crow's head looks forward: a thick "
              "gold beak, a small flat black head, one amber eye on each side. Middle: a broad armoured body of big black feather plates with "
              "gold rims, the two wings folded tight against the sides. Lying flat on the middle of the back is a round gold sun disc as wide "
              "as a hand with a hole in the centre. Rear: three thick black tail feathers with gold tips, fused into one blunt block."),
        hold="The grip is black lacquer with gold bands. Under the neck there is a rounded black hand rest for the other hand.",
        omit="flames, sun rays, fins or spikes on the back (the back is smooth except for the sun disc), spread wings, smoke.",
        length="74", height="20", width="16",
        colours="matte black feather plates, bright gold trim, dark bronze tubes",
        glow="the two amber eyes and a thin ring around the hole of the sun disc",
    ),
}

# 行名 → Tripo 槽位和转法：True = 顺时针 90°，False = 逆时针 90°
ROW_TO_SLOT = {"left": ("front", True), "top": ("left", True), "right": ("back", False), "bottom": ("right", True)}


def prompt_of(asset: str) -> str:
    return SHEET.format(**GUNS[asset])


def cmd_prompts() -> None:
    out = HERE / "prompts"
    out.mkdir(exist_ok=True)
    for a in GUNS:
        (out / f"{a}.txt").write_text(prompt_of(a), encoding="utf-8")
        print(a, len(prompt_of(a)), "chars")


def cmd_concept(asset: str, variant: int) -> None:
    import json
    import os

    os.environ["ART_CONCEPT_PROVIDER"] = "openai"
    from lib import openai_image

    data, info = openai_image.generate(prompt_of(asset), model="gpt-image-2.6-sunburst", size="2048x2048", quality="high")
    raw = HERE / "sheets_raw"
    raw.mkdir(exist_ok=True)
    dst = raw / f"{asset}_v{variant}.png"
    dst.write_bytes(data)
    (raw / f"{asset}_v{variant}.txt").write_text(prompt_of(asset), encoding="utf-8")
    (raw / f"{asset}_v{variant}.json").write_text(json.dumps(info, ensure_ascii=False, indent=1), encoding="utf-8")
    print(dst, len(data), info.get("seconds"), "s")


def cmd_split(asset: str, variant: int, rows: list[str], mirror: set[str]) -> None:
    """按背景空白把四行切开（不按固定四等分），各转成「出口朝上」，放进 1024² 透明底：统一比例、出口那头对齐到同一高度。
    rows = 从上到下每一行是哪个视图（left / top / right / bottom）；mirror = 这些视图先左右镜像再转（模型把仰视 / 右视画反时用）。"""
    import numpy as np
    from PIL import Image, ImageDraw

    im = Image.open(HERE / "sheets_raw" / f"{asset}_v{variant}.png").convert("RGB")
    a = np.asarray(im).astype(np.int16)
    bg = np.median(np.concatenate([a[:6].reshape(-1, 3), a[-6:].reshape(-1, 3)]), axis=0)
    fg = np.abs(a - bg).sum(axis=2) > 40
    # 按连通块分四个视图（不用行投影：上一行的握把、下一行的角尖常伸进同一段高度，投影分不开）
    from scipy import ndimage

    lab, n = ndimage.label(ndimage.binary_dilation(fg, iterations=3))
    sizes = ndimage.sum(fg, lab, range(1, n + 1))
    main = sorted((int(i) + 1 for i in np.argsort(sizes)[-4:]), key=lambda i: ndimage.center_of_mass(lab == i)[0])
    if len(main) != 4 or min(sizes[i - 1] for i in main) < fg.sum() * 0.08:
        raise SystemExit(f"{asset} v{variant}: 没分出四个大小相近的视图：{sorted(sizes)[-6:]}")
    boxes = ndimage.find_objects(lab)
    crops = {}
    for comp, name in zip(main, rows):
        sl = boxes[comp - 1]
        box = (sl[1].start, sl[0].start, sl[1].stop, sl[0].stop)
        crop = im.crop(box).convert("RGBA")
        w, h = crop.size
        # 只抠外面连通的背景（从四边洪泛），物体内部和背景同色的空隙留着；别的视图伸进这个框的部分不要
        mine = fg[sl] & (lab[sl] == comp)
        pad = Image.new("L", (w + 2, h + 2), 0)
        pad.paste(Image.fromarray((mine * 255).astype(np.uint8)), (1, 1))
        ImageDraw.floodfill(pad, (0, 0), 128)
        alpha = np.asarray(pad.crop((1, 1, w + 1, h + 1)).point(lambda v: 0 if v == 128 else 255)).copy()
        alpha[(lab[sl] != comp) & (lab[sl] != 0)] = 0
        crop.putalpha(Image.fromarray(alpha))
        if name in mirror:
            crop = crop.transpose(Image.FLIP_LEFT_RIGHT)
        slot, clockwise = ROW_TO_SLOT[name]
        crops[slot] = crop.transpose(Image.ROTATE_270 if clockwise else Image.ROTATE_90)
        print(name, "→", slot, box)
    scale = 960 / max(c.height for c in crops.values())
    out = HERE / "inputs" / asset
    out.mkdir(parents=True, exist_ok=True)
    for slot, crop in crops.items():
        crop = crop.resize((max(1, round(crop.width * scale)), max(1, round(crop.height * scale))), Image.LANCZOS)
        canvas = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
        canvas.paste(crop, ((1024 - crop.width) // 2, 32), crop)  # 出口那头（顶）对齐
        canvas.save(out / f"{slot}.png")
        print(slot, crop.size)


if __name__ == "__main__":
    args = sys.argv[1:]
    if args[:1] == ["prompts"]:
        cmd_prompts()
    elif args[:1] == ["concept"]:
        cmd_concept(args[1], int(args[2]) if len(args) > 2 else 1)
    elif args[:1] == ["split"]:
        rows = args[args.index("--rows") + 1].split(",") if "--rows" in args else ["left", "top", "right", "bottom"]
        mirror = set(args[args.index("--mirror") + 1].split(",")) if "--mirror" in args else set()
        cmd_split(args[1], int(args[2]), rows, mirror)
    else:
        sys.exit(__doc__)
