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

# ───────────── 照设计稿出四视图（2026-12-01） ─────────────
# 上面 GUNS 里的物件描述是第一版（细长条，被否）。设计稿定下来以后（docs/art/weapon-structures.md 第 7 节），四视图改成
# 拿设计稿当参考图出：造型、配色、比例照设计稿，版式照旧（横放四行，切开转成立姿给 Tripo）。
# 用户 2026-12-01 定的是月轮法器（回雪环刃）和特斯拉连弧铳（连珠雷铳）这两把，金乌和醒狮的设计稿不做。
TURN = """IMAGE 1 is the approved design sheet of a stylized fantasy game prop. Draw an orthographic model sheet of EXACTLY this prop for 3D modelling.

The image shows exactly FOUR views of the SAME object stacked in FOUR HORIZONTAL ROWS, one view per row, on a plain flat light grey background.
STRICTLY NOTHING ELSE: no text, no labels, no numbers, no arrows, no frames, no hands, no arms, no character, no scenery, no ground, no cast shadows, no sparks, no particles, no glow halos.

The object lies HORIZONTALLY in every row, drawn at the same scale and centred, nothing cropped, with empty margin above and below each view. Flat orthographic drawing with no perspective. Even neutral lighting.

ROW 1 (top) — LEFT SIDE VIEW: the front end points to the LEFT edge of the image, the grip handle hangs DOWN below the body.
ROW 2 — TOP VIEW, looking straight down on the object's top: the front end points to the LEFT edge, symmetric about its horizontal centre line.
ROW 3 — RIGHT SIDE VIEW, the exact mirror image of row 1: the front end points to the RIGHT edge of the image, the grip handle hangs DOWN.
ROW 4 (bottom) — BOTTOM VIEW, looking straight up at the object's underside: the front end points to the LEFT edge, symmetric about its horizontal centre line, the grip handle is seen end-on.

KEEP FROM IMAGE 1: every part of the prop, its proportions and bulk, its colours and materials, its level of detail and its painting style (stylized low-poly hand-painted, big flat facets, bright edge highlights).

FOR MODELLING: {notes}
{tail} All four views must agree with each other part by part."""

TURN_GUNS: dict[str, tuple[str, str]] = {
    # 资产 → （设计稿版本，建模注意事项）
    # 第八轮（2026-12-01）：月轮法器换回这组「左 / 俯 / 右 / 仰」。第一次用「左侧 / 右侧 / 后视 / 前视」建出来，月牙的两只角
    # 没有左右张开、并成了一道窄槽（任务 01a22d69-dd1a）：四张图里没有俯视，Tripo 判断不出月牙有多宽；水平悬着的月轮在那四张里
    # 也全是侧棱。俯视里月牙是一根横杠、月轮是带孔的整圈，侧视里是竖起的角和一条扁杠，两样都定得住。
    # 月轮和冰晶画进模型里（用户：「需要做结构拆分的就使用tripo进行结构拆分啊」），建完用 Tripo 结构拆分拆开。
    "SM_Weapon_MoonRack": ("object_v8",
        "Parts, exactly as in IMAGE 1: (1) the thick curved white-jade grip with the big swirl relief and the silver pommel cap with a "
        "blue gem; (2) the short thick silver neck running straight forward from the top of the grip, with the blue rune line inlaid on "
        "its top; (3) the thick silver crescent placed CROSSWISE at the front end of the neck, its two horns rising to the left and to "
        "the right of the neck; (4) the white jade wave crest above the rear end of the neck, with the snowflake rune; (5) the jade bead "
        "and the short thick blue tassel under the pommel; (6) the solid moon ring — a flat silver-and-jade band with a round hole and a "
        "thin blue line on its outer edge — hovering horizontally ABOVE THE MIDDLE OF THE NECK, halfway between the crescent and the "
        "wave crest, at the height of the horn tip; (7) the solid blue crystal floating above the centre of the ring. "
        "The ring is at the same place in all four views: its centre is above the middle of the neck, and it reaches from just behind "
        "the crescent to just in front of the wave crest. "
        "In the two SIDE views: the two horns overlap exactly and look like ONE horn rising at the front end; the ring is seen edge-on "
        "as a thin flat bar hovering above the neck, between the horn and the wave crest, with the crystal above its middle. "
        "In the TOP VIEW: the crescent is one straight thick bar lying ACROSS the front end, its two horn tips seen end-on at its two "
        "ends; behind it the neck runs back to the wave crest; the ring is seen face-on as a full round ring with a round hole, CENTRED "
        "ON THE NECK between the crossbar and the wave crest — the neck passes under the ring and its rune line is seen through the "
        "hole, with the crystal seen end-on in the centre of the hole. The ring does not touch or overlap the crossbar or the wave "
        "crest. The grip hangs DOWN under the wave crest, so in the top view it is completely hidden: the wave crest is the rear end of "
        "the object and NOTHING sticks out behind it — no pommel, no bead, no tassel. "
        "In the BOTTOM VIEW: the crossbar of the crescent with its gem at the front, the underside of the neck, the ring seen from "
        "below at the same place — centred on the neck, sticking out on both sides of it, its middle hidden by the neck — and at the "
        "rear the grip seen END-ON from below: one round silver pommel cap with the blue tassel seen end-on in its centre, inside the "
        "outline of the wave crest. Again nothing sticks out behind the wave crest. "
        "SAME SCALE in all four rows: the distance from the front of the crescent to the rear of the wave crest is identical in every row."),
    "SM_Weapon_ThunderFork": ("design_v5",
        "Draw the device WITHOUT the electric arc between the rails. Keep: the two thick parallel conductor rails at the front with the "
        "open gap between them, the fat ring of copper coil windings around their roots, the dark gunmetal-blue housing with off-white "
        "armour panels and orange stripes, the three glass capacitor cells in a row on top (draw the cyan content as solid coloured glass), "
        "the orange cable arching from the rear power cell, the round gauge on the rear face, the rear pistol grip that slants backward, "
        "and — important — the grey bracket handle under the FRONT of the housing: a sturdy D-shaped loop big enough for a whole hand to "
        "grip, hanging below the body under the coil. The left hand holds this front bracket and the right hand holds the rear grip, so "
        "both must be clearly drawn in the two side views and the bottom view."),
}


# 四视图提示词的收尾句：默认整件是一个连着的实体；有悬浮件的写在这里
TURN_TAIL_DEFAULT = "Everything is one connected solid object with no floating parts."
TURN_TAIL: dict[str, str] = {
    "SM_Weapon_MoonRack": "The ring and the crystal are separate solid parts that float: in every view draw them at exactly the same "
                          "place, with a clear empty gap between them and everything else. Everything else is one connected solid object.",
}

# 「左 / 俯 / 右 / 仰」这组里没有前视和后视：招牌件在后端面的枪（特斯拉的仪表盘朝着玩家）用它建模，后端面只能靠 Tripo 猜，
# 第一次出图时模型还把仪表盘挪到了两个侧面。这类枪改用「左侧 / 右侧 / 后视 / 前视」，横放着直接给 Tripo（不转成立姿）：
#     front 槽 = 左侧视（出口朝画面左边）    left 槽 = 后视（从枪尾往前看，枪的左侧在画面左边）
#     back 槽  = 右侧视（出口朝画面右边）    right 槽 = 前视（正对出口，枪的左侧在画面右边）
# 后视正好是玩家端枪时看到的那一面。
TURN_ENDS = """IMAGE 1 is the approved design sheet of a stylized fantasy game prop. Draw an orthographic model sheet of EXACTLY this prop for 3D modelling.

The image shows exactly FOUR views of the SAME object on a plain flat light grey background, all drawn at the same scale:
ROW 1 (top third) — LEFT SIDE VIEW: the object lies horizontally, its front end points to the LEFT edge of the image, the grips hang DOWN below the body.
ROW 2 (middle third) — RIGHT SIDE VIEW, the exact mirror image of row 1: the front end points to the RIGHT edge of the image.
ROW 3 (bottom third) — TWO views side by side with a wide empty gap between them:
   on the LEFT, the REAR VIEW: looking straight at the back end of the object from behind (this is what the person holding it sees);
   on the RIGHT, the FRONT VIEW: looking straight at the front end of the object.
STRICTLY NOTHING ELSE: no text, no labels, no numbers, no arrows, no frames, no hands, no arms, no character, no scenery, no ground, no cast shadows, no sparks, no particles, no glow halos.
Flat orthographic drawing with no perspective. Even neutral lighting. Nothing cropped; clear empty margin around every view.

KEEP FROM IMAGE 1: every part of the prop, its proportions and bulk, its colours and materials, its level of detail and its painting style (stylized low-poly hand-painted, big flat facets, bright edge highlights).

FOR MODELLING: {notes}
{tail} All four views must agree with each other part by part."""

TURN_ENDS_GUNS: dict[str, tuple[str, str]] = {
    # 第七轮（2026-12-01）：底图换成 object_v7——只画物件、按可建模约束收过的三视图（arsenal_guns_design.py 的 object7）。
    # 之前拿带第一人称画面的设计稿当底，四个视图互相对不上（月牙的两只角一会儿左右一会儿前后，电容一会儿一列一会儿一排）。
    "SM_Weapon_MoonRack": ("object_v7",
        "Draw the relic WITHOUT its magic: remove the hovering glowing ring, the floating crystal and all sparkles — they are added later "
        "as effects. What remains is one solid object, exactly as in IMAGE 1: (1) the thick curved white-jade pistol grip with the big "
        "swirl relief and the silver pommel cap with a blue gem; (2) the short thick silver neck running straight forward from the top of "
        "the grip, with the blue rune line inlaid on its top; (3) the thick silver crescent placed CROSSWISE at the front end of the neck, "
        "its two horns rising to the left and to the right of the neck; (4) the white jade wave crest above the rear end of the neck, with "
        "the snowflake rune; (5) the jade bead and the short thick blue tassel under the pommel. "
        "In the two SIDE views the two horns overlap exactly and look like ONE horn rising at the front end; the neck is a straight bar "
        "between the horn and the wave crest. In the REAR VIEW the crescent is a wide symmetric U open to the top, and in front of it, in "
        "the middle, are the wave crest with the snowflake on its rear face and below it the grip, the bead and the tassel. In the FRONT "
        "VIEW the crescent U is nearest to us with the silver collar and its blue gem in the middle, and the grip hangs below behind it."),
    "SM_Weapon_ThunderFork": ("object_v7",
        "This is a toy-like sci-fi energy tool. Parts, exactly as in IMAGE 1: (1) two thick conductor rails at the front, one ABOVE the other, with an open gap between them; "
        "(2) the fat ribbed copper coil ring around the body right behind the rails; (3) the thick boxy dark housing with beige armour "
        "covers and one orange hazard stripe on each side; (4) exactly three chunky energy cells — short thick cylinders of solid glowing "
        "cyan with dark caps — standing in ONE single row along the centre line of the top; (5) one thick orange pipe arching on the "
        "centre line from behind the rear cell down into the rear drum; (6) the thick round rear drum with a glowing cyan band around it; "
        "(7) the ribbed dark angled hand grip with the orange base plate under the rear of the housing; (8) the thick grey D-shaped bracket "
        "handle hanging on the centre line under the FRONT of the housing, below the coil. "
        "In the two SIDE views: three cells in a row, the D shape of the bracket seen in full, the drum seen from the side with its cyan "
        "band — there is NO gauge on the left or right side. In the REAR VIEW: the rear face of the drum is one big round gauge seen "
        "face-on (cyan dial, tick marks, one chunky needle); above it only ONE cell is visible in the middle with the orange pipe in "
        "front of it; below it the angled hand grip. In the FRONT VIEW: the two rail tips one above the other with the dark gap between them, "
        "the copper coil ring around them, only ONE cell visible on top in the middle, and below them the bracket seen edge-on as one "
        "thick vertical bar loop on the centre line. Do not draw any lightning."),
}

# 读图顺序（先行后列）→ Tripo 槽位，不旋转
ENDS_SLOTS = ["front", "back", "left", "right"]
# 某个视图的可见高度占全高的比例（最低的件被挡住时）：特斯拉前视只到支架底，后握把底被挡住
ENDS_HEIGHT: dict[str, dict[str, float]] = {"SM_Weapon_ThunderFork": {"right": 0.94}}


def cmd_turnaround(asset: str, variant: int, ends: bool = False) -> None:
    import json
    import os

    os.environ["ART_CONCEPT_PROVIDER"] = "openai"
    from lib import openai_image

    base, notes = (TURN_ENDS_GUNS if ends else TURN_GUNS)[asset]
    prompt = (TURN_ENDS if ends else TURN).format(notes=notes, tail=TURN_TAIL.get(asset, TURN_TAIL_DEFAULT))
    raw = HERE / "sheets_raw"
    data, info = openai_image.edit(prompt, [raw / f"{asset}_{base}.png"], model="gpt-image-2.6-sunburst", size="2048x2048", quality="high", background="opaque")
    dst = raw / f"{asset}_v{variant}.png"
    dst.write_bytes(data)
    (raw / f"{asset}_v{variant}.txt").write_text(f"[参考 {asset}_{base}.png]\n{prompt}", encoding="utf-8")
    (raw / f"{asset}_v{variant}.json").write_text(json.dumps(info, ensure_ascii=False, indent=1), encoding="utf-8")
    print(dst.name, len(data), info.get("seconds"), "s")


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
    # 悬浮件（月轮法器的月轮、冰晶）和本体不连通：按到四个本体包围盒的距离并进最近的那个视图
    group = {m: [m] for m in main}
    for i in range(1, n + 1):
        if i in main or sizes[i - 1] < 200:
            continue
        cy, cx = ndimage.center_of_mass(lab == i)

        def gap(m: int) -> float:
            ys, xs = boxes[m - 1]
            return max(ys.start - cy, cy - ys.stop, 0) + max(xs.start - cx, cx - xs.stop, 0)

        near = min(main, key=gap)
        group[near].append(i)
        print("悬浮件", i, int(sizes[i - 1]), "px →", rows[main.index(near)])
    crops = {}
    for comp, name in zip(main, rows):
        ids = group[comp]
        y0 = min(boxes[i - 1][0].start for i in ids)
        y1 = max(boxes[i - 1][0].stop for i in ids)
        x0 = min(boxes[i - 1][1].start for i in ids)
        x1 = max(boxes[i - 1][1].stop for i in ids)
        sl = (slice(y0, y1), slice(x0, x1))
        box = (x0, y0, x1, y1)
        crop = im.crop(box).convert("RGBA")
        w, h = crop.size
        own = np.isin(lab[sl], ids)
        other = (lab[sl] != 0) & ~own  # 别的视图伸进这个框的部分
        # 抠底按这张视图周围的底色判（整张图的底色有一点明暗渐变），阈值比分块用的 40 严：白玉的亮面和底色只差二三十，
        # 用 40 会被当成背景——在轮廓上渗进去成缺口、围在里面的成破洞（第十一轮月轮法器的握把和浪头）
        rgb = a[sl]
        far = ~ndimage.binary_dilation(fg[sl], iterations=6)
        local = np.median(rgb[far], axis=0) if far.sum() > 50 else bg
        diff = np.abs(rgb - local).sum(axis=2)
        # 四周垫一圈「外面」，免得开运算把贴着框边的背景啃出一道边
        free = np.pad((diff <= 16) | other, 4, constant_values=True)
        lab2, k2 = ndimage.label(free)
        outside = lab2 == lab2[0, 0]
        # 掐掉沿浅色棱渗进物体的细缝：开运算后只留还连着外面的部分
        opened, k3 = ndimage.label(ndimage.binary_opening(outside, iterations=2))
        outside = ndimage.binary_dilation(opened == opened[2, 2], iterations=2) & outside  # 角上那一格开运算补不回来，取 (2, 2)
        alpha = np.where(outside, 0, 255).astype(np.uint8)[4:-4, 4:-4].copy()
        # 物体围出来的真背景（月轮的孔）也抠掉：面积够大、颜色就是底色（平均差 < 12、起伏 < 8；月轮的孔实测平均差 5～7、起伏 4.5）
        lab2 = lab2[4:-4, 4:-4]
        for j in range(1, k2 + 1):
            hole = lab2 == j
            if j == lab2[0, 0] or hole.sum() <= 900:
                continue
            m, sd = float(diff[hole].mean()), float(diff[hole].std())
            cut = m < 12 and sd < 8
            print(f"  围住的浅色块 {int(hole.sum())} px 平均差 {m:.1f} 起伏 {sd:.1f} → {'抠掉' if cut else '留着'}")
            if cut:
                alpha[hole] = 0
        alpha[other] = 0
        crop.putalpha(Image.fromarray(alpha))
        if name in mirror:
            crop = crop.transpose(Image.FLIP_LEFT_RIGHT)
        slot, clockwise = ROW_TO_SLOT[name]
        crops[slot] = crop.transpose(Image.ROTATE_270 if clockwise else Image.ROTATE_90)
        print(name, "→", slot, box)
    # 四个视图的长度（转成立姿后的高度）是同一段：各自缩放到同一高度（出图模型画的比例常差一截），再整体缩进 960
    tall = max(c.height for c in crops.values())
    norm = {slot: tall / c.height for slot, c in crops.items()}
    scale = min(960 / tall, 960 / max(c.width * norm[s] for s, c in crops.items()))
    out = HERE / "inputs" / asset
    out.mkdir(parents=True, exist_ok=True)
    for slot, crop in crops.items():
        k = scale * norm[slot]
        crop = crop.resize((max(1, round(crop.width * k)), max(1, round(crop.height * k))), Image.LANCZOS)
        canvas = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
        canvas.paste(crop, ((1024 - crop.width) // 2, (1024 - round(tall * scale)) // 2), crop)  # 出口那头（顶）对齐
        canvas.save(out / f"{slot}.png")
        print(slot, crop.size, f"x{norm[slot]:.2f}")


def cmd_split_ends(asset: str, variant: int) -> None:
    """「左侧 / 右侧 / 后视 / 前视」那种版式：按连通块分四个视图，读图顺序（先行后列）对到 ENDS_SLOTS，不旋转，
    四张同一比例放进 1024² 透明底、底边对齐。"""
    import numpy as np
    from PIL import Image, ImageDraw
    from scipy import ndimage

    im = Image.open(HERE / "sheets_raw" / f"{asset}_v{variant}.png").convert("RGB")
    a = np.asarray(im).astype(np.int16)
    bg = np.median(np.concatenate([a[:6].reshape(-1, 3), a[-6:].reshape(-1, 3)]), axis=0)
    fg = np.abs(a - bg).sum(axis=2) > 40
    lab, n = ndimage.label(ndimage.binary_dilation(fg, iterations=3))
    sizes = ndimage.sum(fg, lab, range(1, n + 1))
    main = [int(i) + 1 for i in np.argsort(sizes)[-4:]]
    if len(main) != 4 or min(sizes[i - 1] for i in main) < fg.sum() * 0.05:
        raise SystemExit(f"{asset} v{variant}: 没分出四个视图：{sorted(sizes)[-6:]}")
    cen = {i: ndimage.center_of_mass(lab == i) for i in main}
    # 先按行（质心 y 相差不到图高 12% 算同一行）再按列
    main.sort(key=lambda i: cen[i][0])
    rows: list[list[int]] = []
    for i in main:
        if rows and abs(cen[i][0] - cen[rows[-1][0]][0]) < a.shape[0] * 0.12:
            rows[-1].append(i)
        else:
            rows.append([i])
    order = [i for r in rows for i in sorted(r, key=lambda i: cen[i][1])]
    boxes = ndimage.find_objects(lab)
    crops = {}
    for comp, slot in zip(order, ENDS_SLOTS):
        sl = boxes[comp - 1]
        box = (sl[1].start, sl[0].start, sl[1].stop, sl[0].stop)
        crop = im.crop(box).convert("RGBA")
        w, h = crop.size
        mine = fg[sl] & (lab[sl] == comp)
        pad = Image.new("L", (w + 2, h + 2), 0)
        pad.paste(Image.fromarray((mine * 255).astype(np.uint8)), (1, 1))
        ImageDraw.floodfill(pad, (0, 0), 128)
        alpha = np.asarray(pad.crop((1, 1, w + 1, h + 1)).point(lambda v: 0 if v == 128 else 255)).copy()
        alpha[(lab[sl] != comp) & (lab[sl] != 0)] = 0
        # 物体围出来的大块背景（特斯拉的 D 形支架、管子拱出来的洞）也抠掉，不然 Tripo 会把洞建成实心板；
        # 小块的留着（高光、浅色镶条里和背景同色的点）
        inner, k = ndimage.label((alpha == 255) & ~fg[sl])
        for j, area in enumerate(ndimage.sum(np.ones_like(inner), inner, range(1, k + 1)), start=1):
            if area > 900:
                alpha[inner == j] = 0
        crop.putalpha(Image.fromarray(alpha))
        crops[slot] = crop
        print(slot, box)
    # 四个视图的高度是同一段（最高点到最低点），但出图模型常把后视 / 前视画得比侧视大一号（第八轮差了 1.2～1.3 倍）：
    # 先各自缩放到同一高度，再整体缩进 960，顶边对齐。某个视图里最低的件被挡住时（特斯拉前视看不到后握把，
    # 最低只到支架），在 ENDS_HEIGHT 里写它占全高的比例。
    tall = max(c.height for c in crops.values())
    frac = ENDS_HEIGHT.get(asset, {})
    norm = {slot: tall * frac.get(slot, 1.0) / c.height for slot, c in crops.items()}
    scale = min(960 / max(c.width * norm[s] for s, c in crops.items()), 960 / tall)
    out = HERE / "inputs" / asset
    out.mkdir(parents=True, exist_ok=True)
    for slot, crop in crops.items():
        k = scale * norm[slot]
        crop = crop.resize((max(1, round(crop.width * k)), max(1, round(crop.height * k))), Image.LANCZOS)
        canvas = Image.new("RGBA", (1024, 1024), (0, 0, 0, 0))
        canvas.paste(crop, ((1024 - crop.width) // 2, (1024 - round(tall * scale)) // 2), crop)
        canvas.save(out / f"{slot}.png")
        print(slot, crop.size, f"x{norm[slot]:.2f}")


if __name__ == "__main__":
    args = sys.argv[1:]
    if args[:1] == ["prompts"]:
        cmd_prompts()
    elif args[:1] == ["concept"]:
        cmd_concept(args[1], int(args[2]) if len(args) > 2 else 1)
    elif args[:1] == ["turnaround"] and len(args) >= 3:
        cmd_turnaround(args[1], int(args[2]), "--ends" in args)
    elif args[:1] == ["split-ends"] and len(args) >= 3:
        cmd_split_ends(args[1], int(args[2]))
    elif args[:1] == ["split"]:
        rows = args[args.index("--rows") + 1].split(",") if "--rows" in args else ["left", "top", "right", "bottom"]
        mirror = set(args[args.index("--mirror") + 1].split(",")) if "--mirror" in args else set()
        cmd_split(args[1], int(args[2]), rows, mirror)
    else:
        sys.exit(__doc__)
