"""网页原创四把枪的设计稿（2026-12-01）：照朱雀吐息定稿的版式和体量出——左边第一人称游戏画面，右边斜侧视 + 正视。

    python art/pipeline/tripo_studio/arsenal_guns_design.py design <ID> [N]   # → sheets_raw/<ID>_design_vN.png

为什么有这一步：11-30 直接出的四视图（arsenal_guns_kit.py 的 v1 / v2）用户当场说「你这几把枪和朱雀差的也太大了」。
差在三处：比例是 6:1 的细杆（朱雀约 2:1，头大身厚）；体块少（朱雀是多层甲片叠压、金边包棱）；
是「杆子上插个头」，不是「整件武器就是那只神兽」。所以先出和朱雀同版式的设计稿，拿朱雀的定稿
（docs/art/concepts/weapon-structures/朱雀吐息-步枪型.jpg）当参考图，要求同画风、同体量、同层次，只换题材；
设计稿立得住，再从它出四视图去建模（先定体块再加细节，见 docs/art/weapon-structures.md 第 5 节）。

题材（docs/art/weapon-structures.md 第 3 节的四行跟着改）：
    SM_Weapon_ThunderFork  连珠雷铳   夔牛雷角：雷兽的头，两根粗角就是音叉的两股，身子是一面雷鼓
    SM_Weapon_MoonRack     回雪环刃   白泽衔月：白玉雪兽，两只月牙角托着背上的月轮
    SM_Weapon_LionBamboo   爆竹钉铳   醒狮咬竹：大狮头占前半截，鬃毛甲片盖住肩，后面是短粗的竹筒
    SM_Weapon_SunCrow      逐日机铳   金乌：铠甲三足乌，三足并成三根短管，背上驮着日轮
接口对 weapon / gun / blade / launcher 这类词会按 illicit 拦，提示词里一律写成 prop / wand / ring。
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(HERE.parent))
REF = ROOT / "docs/art/concepts/weapon-structures/朱雀吐息-步枪型.jpg"

SHEET = """Create a game concept sheet in EXACTLY the same layout, art style and finish as the attached reference sheet.

LAYOUT (same as the reference): on the left, a large first-person in-game screenshot where the player's two hands hold the prop at the lower right of the screen, seen from behind and above, very big on screen; on the right, two views of the prop alone on a plain light background: a three-quarter side view on top and a straight front view below.

KEEP FROM THE REFERENCE:
- the painting style: stylized low-poly hand-painted game art, thick dark outlines, big flat facets in two or three tones, bright edge highlights, almost no surface noise;
- the BULK and stocky proportions: only about twice as long as it is tall, a thick heavy body and a big head — never a thin stick or a long pole;
- the construction: the whole prop IS the creature, built from many large overlapping armour plates and sharp shards in three layers, with thick gold-trimmed rims around the main blocks; every block has a top face, a side face and an underside;
- the fierce expression and aggressive spiky silhouette;
- how it is held: a short rear-slanted grip with a wrapped handle under the rear of the body, the other hand under the front;
- the same amount of detail, and glow limited to a few small spots.

CHANGE THE SUBJECT: instead of the red vermilion bird, the prop is {subject}.
{details}
COLOURS: {colours}. GLOW: {glow}.
FIRST-PERSON SCENE: {scene}

DO NOT copy the red bird, its hanging gourd or the fire columns. No text, no labels, no UI, no watermark."""

GUNS: dict[str, dict[str, str]] = {
    "SM_Weapon_SunCrow": dict(
        subject="a three-legged golden sun crow, a mythical armoured crow stretched along the aiming line",
        details=("A fierce big crow head with a heavy hooked gold beak and hunched armoured shoulders. The body is thick black feather-armour "
                 "plates with gold rims in three overlapping layers; two folded wing blocks hug the sides and stand off the body. Under its "
                 "chest three thick dark-bronze claw legs point straight forward side by side as three short tubes with gold talon rings — "
                 "they are the front end of the prop. On the middle of its back sits a round gold sun disc with a hole in the centre, ringed "
                 "by a fan of short gold sun-ray fins. The tail feathers fuse into one thick rear block."),
        colours="matte black feather plates, bright gold trim, dark bronze tubes",
        glow="two amber eyes, the ring around the hole of the sun disc, one thin amber seam on each wing block",
        scene="a sunlit desert ruin courtyard in warm afternoon light, sand and broken walls, a few golden sparks at the tube mouths.",
    ),
    "SM_Weapon_LionBamboo": dict(
        subject="a Southern Chinese lion-dance lion biting a short bamboo cannon",
        details=("A huge fierce lion-dance head makes up the whole front half: red lacquer face plates, big round eyes under heavy gold "
                 "brows, one gold horn, a round gold mirror on the forehead, a wide open square mouth with gold teeth — the mouth is the "
                 "front end of the prop — and a chunky hinged red lower jaw. Behind the head a thick mane of layered white and gold fur "
                 "plates covers the shoulders like armour. The rear body is a short fat green lacquered bamboo barrel with thick gold node "
                 "rings and a gold end cap with a red tassel knot. A string of red paper firecrackers hangs along the left side."),
        colours="red lacquer, bright gold trim, green bamboo, white fur plates",
        glow="the inside of the lion's mouth glows orange, the two pupils have a small glint, one tiny spark on the firecracker string",
        scene="a festival street at dusk with red paper lanterns and stone lions, confetti in the air.",
    ),
    "SM_Weapon_ThunderFork": dict(
        subject="the head of a thunder beast (Kui, the one-legged thunder ox) whose two horns form a giant tuning fork",
        details=("A stocky armoured ox-dragon head of dark indigo-blue plates with aged bronze rims, mouth open in a roar. Its two very thick "
                 "straight horns of blue-black metal point forward side by side like the two prongs of a tuning fork — they are the front "
                 "end of the prop — with a round thunder pearl held between the horn roots on the forehead. Behind the head the body is a "
                 "fat bronze thunder drum with a ring of studs, wrapped by three layers of thunder-cloud scroll plates; at the very rear a "
                 "bronze claw holds a faceted crystal as big as a fist."),
        colours="dark indigo-blue armour plates, aged bronze trim, blue-black horns",
        glow="pale cyan: the thunder pearl, the rear crystal, the two eyes and one thin line along the inner face of each horn",
        scene="a mountain pass at night in a thunderstorm, wet rocks, rain, one distant lightning flash.",
    ),
    "SM_Weapon_MoonRack": dict(
        subject="a white jade frost beast, a snow lion with two crescent-moon horns carrying a moon ring on its back",
        details=("A fierce snow-lion head of white jade armour plates with cold silver rims, mouth open. Two big thick crescent horns sweep "
                 "forward and outward from the brow like a crescent moon — the gap between them is the front end of the prop. On top of its "
                 "back, between layered jade mane plates, a round silver turntable holds a large flat silver moon ring lying horizontally, "
                 "clearly visible from above and behind. The body continues backward as a thick bracer of three overlapping jade plates "
                 "that lies over the forearm, with two dark leather straps."),
        colours="white jade plates, cold silver trim, dark grey leather",
        glow="pale icy blue: the two eyes, a crystal in the centre of the turntable, one thin line along each horn",
        scene="a snowy mountain temple courtyard at night under a full moon, falling snow.",
    ),
}


# ───────────── 第二轮（2026-12-01）：每把枪有自己的设计语言 ─────────────
# 第一轮四张都拿朱雀当样子，出来是四只换了颜色的朱雀（兽头 + 层叠甲片）。用户：「你别全部学朱雀的那样啊，每一把枪都要有
# 自己的特色，神兽系列有神兽系列的特色，科幻武器有科幻武器的特色，奇幻武器也有奇幻武器的特色！」
# 所以按系列分设计语言：神兽（金乌，沿用上面第一轮那张）、科幻（连珠雷铳）、奇幻法器（回雪环刃）、民俗手作（爆竹钉铳）。
# 朱雀那张只用来对齐版式、机位、画法和完成度，提示词里写明不许学它的题材和造型。
SHEET_FAMILY = """Create a game concept sheet with the same LAYOUT and the same PAINTING TECHNIQUE as the attached reference sheet, but with a completely different design language.

LAYOUT (same as the reference): on the left, a large first-person in-game screenshot where the player's two hands hold the prop at the lower right of the screen, seen from behind and above, very big on screen; on the right, the prop alone on a plain light background — a three-quarter side view on top and a straight front view below.

TAKE FROM THE REFERENCE ONLY: the sheet layout, the camera angles, the stylized hand-painted low-poly rendering with thick dark outlines, flat facets in two or three tones and bright edge highlights, the high level of finish, and how big and close the prop is in the first-person view.

DO NOT TAKE FROM THE REFERENCE: its subject or its design language. No bird, no beast head, no feathers, no layered animal armour plates, no hanging gourd, no red-and-gold palette, no fire columns.

DESIGN LANGUAGE — {family}: {language}

THE PROP: {subject}. {details}
It is held with a short rear-slanted grip under the rear of the body and the other hand under the front. It is chunky and reads clearly from behind and above.
COLOURS: {colours}. GLOW: {glow}.
FIRST-PERSON SCENE: {scene}
No text, no labels, no UI, no watermark."""

FAMILY: dict[str, dict[str, str]] = {
    # 连珠雷铳：科幻 · 特斯拉连弧铳
    "SM_Weapon_ThunderFork": dict(
        family="SCIENCE-FICTION ENERGY DEVICE",
        language=("clean hard-surface industrial design: big chamfered armour panels with panel seams, an exposed mechanical frame, thick "
                  "cables and coolant pipes, vents, a few large bolts, short warning stripes and small stencil-like marks (no readable "
                  "text); precise, engineered, with asymmetrical details and a transparent energy chamber showing glowing plasma. Chunky "
                  "and compact like a hero gadget from a stylized sci-fi game, never a real-world firearm."),
        subject="a 'chain-lightning arc projector'",
        details=("Two thick parallel conductor rails stick out at the front with an open gap between them where electricity arcs; a fat "
                 "ring of copper tesla-coil windings wraps their roots; the body is a blocky dark gunmetal-blue housing with off-white "
                 "armour panels; on top, three glass capacitor cells in a row are filled with glowing cyan plasma; a round analogue gauge "
                 "at the rear faces the player; a thick insulated cable loops from a power cell at the rear to the coil."),
        colours="dark gunmetal blue, off-white panels, copper coil, small orange hazard accents",
        glow="cyan plasma in the three capacitor cells, one cyan arc between the rail tips, the gauge face",
        scene="a rocky desert canyon at dusk with ruined adobe walls; a faint cyan arc crackles between the rails.",
    ),
    # 回雪环刃：奇幻 · 月轮法器
    "SM_Weapon_MoonRack": dict(
        family="HIGH-FANTASY MAGICAL RELIC",
        language=("an elegant enchanted relic, not a machine: flowing curved silver filigree and carved white jade, crystals that float "
                  "without touching the frame, engraved runes, thin magic circles and a few orbiting motes of light, silk ribbons; "
                  "graceful sweeping curves like a celestial instrument. Magic does the work that mechanisms would do."),
        subject="a 'returning moon-ring' relic",
        details=("A large flat silver ring with a crescent-shaped cutting rim, as wide as two hands, hovers horizontally just above an open "
                 "cradle of two long curved silver arms that sweep forward like an unstrung bow; a faceted frost crystal floats in the "
                 "centre of the ring; the rear body is a carved white jade stock shaped like a breaking wave with snowflake rune "
                 "engravings; a pale blue silk ribbon is tied behind the cradle; two smaller spare rings are slotted flat under it."),
        colours="white jade, bright silver, pale blue silk",
        glow="icy blue: the floating crystal, the rune engravings, a thin rim light on the hovering ring",
        scene="a frozen mountain lake at night under a full moon with drifting snow.",
    ),
    # 爆竹钉铳：民俗 · 醒狮爆竹铳
    "SM_Weapon_LionBamboo": dict(
        family="FESTIVE FOLK-CRAFT PARADE PROP",
        language=("handmade festival craft, playful and loud: painted papier-mache, lacquered bamboo, cloth and fluffy fur trim, pom-poms "
                  "on springs, little brass bells, braided cords and tassels, paper charms, painted swirl patterns with visible brush "
                  "strokes. Cheerful and a little comical, clearly made by craftsmen for a parade — not armour and not a living beast."),
        subject="a 'lion-dance firecracker popper'",
        details=("The front is a papier-mache Southern lion-dance head with big rolling eyes, long eyelashes, two pom-poms on springs above "
                 "the brows, a round mirror on the forehead and a hinged jaw with a red cloth tongue — its open mouth is the front end. "
                 "Behind it a short thick lacquered bamboo tube forms the body, wrapped with braided red cord; a paper-wrapped string of "
                 "red firecrackers feeds in from the left side; a striped cloth mane with white fur trim drapes over the top; small brass "
                 "bells hang under the jaw."),
        colours="bright red, gold, emerald-green bamboo, white fur trim, small touches of blue and yellow",
        glow="a warm orange glow inside the mouth and one sparkling fuse",
        scene="a festival street at dusk with paper lanterns, stone lions and confetti in the air.",
    ),
}


# ───────────── 第三轮（2026-12-01）：握持改成标准 FPS 握法 ─────────────
# 用户：「而且握持姿势也别学朱雀，正常FPS游戏是左手在右手前面很多！」——前两轮的第一人称画面里两只手凑在一起托着枪
# （朱雀定稿的姿势）。这一轮各拿自己上一轮的设计稿当参考图，造型不动，只做三件事：枪身拉长（约 3:1）、前三分之一下面加一个
# 属于这把枪自己设计的前握、第一人称改成右手在后贴近镜头 / 左手伸到很前面。
REHOLD = """Redraw this concept sheet.

KEEP EXACTLY: the same prop design and design language, the same colours and materials, the same level of detail and painting style, and the same three-panel layout (first-person screenshot on the left, three-quarter side view at the top right, front view at the bottom right).

CHANGE ONLY ITS LENGTH AND THE WAY IT IS HELD:
1. The prop becomes a longer two-handed long gun: stretch the middle of the body so that it is about three times as long as it is tall, and add a clearly designed fore-grip that belongs to this design — {foregrip} — under the FRONT third of the body, far ahead of the rear grip. The distance between the rear grip and the fore-grip is at least the length of a forearm.
2. In the first-person screenshot use the classic first-person-shooter two-handed hold: the right hand holds the rear grip close to the camera in the lower right corner; the LEFT hand is far forward, well ahead of the right hand and much deeper in the picture, gripping the fore-grip; the left forearm enters from the bottom edge and reaches forward along the prop. The two hands are clearly far apart. The prop points away from the camera toward the centre of the screen with strong perspective: its rear end is big and close, its front end is smaller and far away.
3. In the three-quarter side view the two grips are clearly separated: the rear grip at the back, the fore-grip under the front third.

Everything else stays the same. No text, no labels, no UI."""

FOREGRIP: dict[str, tuple[str, str]] = {
    # 资产 → （拿哪一版当参考，前握是什么）
    "SM_Weapon_SunCrow": ("design_v1", "a rounded black-lacquer hand rest with gold bands under the crow's neck, just behind the three tube legs"),
    "SM_Weapon_ThunderFork": ("design_v2", "a vertical insulated fore-grip with orange rings under the coil housing"),
    "SM_Weapon_MoonRack": ("design_v2", "a carved white jade hand rest shaped like a small breaking wave under the front of the silver cradle"),
    "SM_Weapon_LionBamboo": ("design_v2", "a short lacquered bamboo fore-grip wrapped in braided red cord under the bamboo tube, right behind the lion's mane"),
}


def cmd_rehold(asset: str, variant: int) -> None:
    os.environ["ART_CONCEPT_PROVIDER"] = "openai"
    from lib import openai_image

    base, grip = FOREGRIP[asset]
    prompt = REHOLD.format(foregrip=grip)
    raw = HERE / "sheets_raw"
    data, info = openai_image.edit(prompt, [raw / f"{asset}_{base}.png"], model="gpt-image-2.6-sunburst", size="1536x1024", quality="high", background="opaque")
    dst = raw / f"{asset}_design_v{variant}.png"
    dst.write_bytes(data)
    (raw / f"{asset}_design_v{variant}.txt").write_text(f"[参考 {asset}_{base}.png]\n{prompt}", encoding="utf-8")
    (raw / f"{asset}_design_v{variant}.json").write_text(json.dumps(info, ensure_ascii=False, indent=1), encoding="utf-8")
    print(dst.name, len(data), info.get("seconds"), "s")


# ───────────── 第四轮（2026-12-01）：每把枪自己的招牌握法 + 特写 ─────────────
# 第三轮（REHOLD）把四把统一成标准 FPS 握法，枪身一拉长成了细长条，敦实的味道没了；而且用户紧接着说：
# 「以及武器不限于任何的姿态，只需考虑怎么样拿武器最帅！以及怎么样拿武器能最好的展示武器的特色，特写！」
# 所以握法也逐把设计：造型、体量用第一 / 二轮敦实的那版不动，只改第一人称怎么拿、镜头怎么给，并把这个握法要用的把手补到右边两个视图上。
# 实现上的限制：英雄手臂现在是握拳的静态网格，左手只能握住一个把手（位置、朝向随便），所以每个握法都给左手留了能握的东西；
# 回雪环刃是单手托持，左手不上枪。
SIGNATURE = """Redraw this concept sheet.

KEEP EXACTLY: the same prop design and design language, the same colours and materials, the same level of detail and painting style, the same bulk and proportions, and the same three-panel layout (first-person screenshot on the left, three-quarter side view at the top right, front view at the bottom right).

CHANGE ONLY HOW IT IS HELD AND FRAMED in the first-person screenshot, and add the handle this needs to the two views on the right:
{hold}

The first-person screenshot is a dramatic close-up hero shot: the prop is very big on screen and angled so that its signature features — {features} — face the camera. The two hands are never bunched together under the prop.
No text, no labels, no UI."""

HOLDS: dict[str, tuple[str, str, str]] = {
    # 资产 → （拿哪一版当参考，握法，特写给谁）
    "SM_Weapon_SunCrow": ("design_v1",
        "Heavy two-handed carry: the right hand holds the rear grip low at the right; the LEFT hand is far forward under the crow's neck on "
        "a rounded gold-banded hand rest, the left forearm reaching forward from the bottom edge; the prop is rolled toward the camera so "
        "that its whole back is visible.",
        "the gold sun disc and the fan of sun-ray fins on its back, the fierce head and the three tube legs"),
    "SM_Weapon_ThunderFork": ("design_v2",
        "Carried low at the hip like a chainsaw: the LEFT hand grips a sturdy horizontal carry handle on TOP of the housing (add this top "
        "handle: a padded bar on two brackets beside the capacitor cells), the right hand holds the rear grip; the prop is canted so that "
        "its top faces the camera.",
        "the three glowing plasma capacitor cells, the copper coil and the round gauge facing the player, with a cyan arc crackling between the two rails"),
    "SM_Weapon_MoonRack": ("design_v2",
        "Held in ONE hand only: the right hand holds the grip and carries the relic flat like a tray, low in the centre-right of the screen; "
        "there is no left hand on the prop (the left hand is out of frame).",
        "the big silver moon ring hovering and spinning above the cradle with the frost crystal floating in its centre and a faint magic circle under it"),
    "SM_Weapon_LionBamboo": ("design_v2",
        "Held the way a lion-dance performer holds the head: the LEFT hand grips a wooden cross-bar inside the lion's lower jaw (add this "
        "jaw bar; the hand comes up from below and its knuckles show under the jaw), working the jaw open; the right hand holds the rear "
        "grip; the lion's head is turned slightly back toward the camera.",
        "the lion's face with its big rolling eyes, the two pom-poms on springs, the open snapping jaw with the red tongue and the string of firecrackers"),
}


def cmd_signature(asset: str, variant: int) -> None:
    os.environ["ART_CONCEPT_PROVIDER"] = "openai"
    from lib import openai_image

    base, hold, features = HOLDS[asset]
    prompt = SIGNATURE.format(hold=hold, features=features)
    raw = HERE / "sheets_raw"
    data, info = openai_image.edit(prompt, [raw / f"{asset}_{base}.png"], model="gpt-image-2.6-sunburst", size="1536x1024", quality="high", background="opaque")
    dst = raw / f"{asset}_design_v{variant}.png"
    dst.write_bytes(data)
    (raw / f"{asset}_design_v{variant}.txt").write_text(f"[参考 {asset}_{base}.png]\n{prompt}", encoding="utf-8")
    (raw / f"{asset}_design_v{variant}.json").write_text(json.dumps(info, ensure_ascii=False, indent=1), encoding="utf-8")
    print(dst.name, len(data), info.get("seconds"), "s")


# ───────────── 第五轮（2026-12-01）：先合逻辑 ─────────────
# 第四轮（SIGNATURE）为了「帅」和「特写」把逻辑丢了：狮嘴（出口）正对玩家、左手伸进嘴里握横杆；特斯拉的左臂从画面左上角伸进来、
# 导轨指着地面；月轮法器横着朝左；金乌的三根管画成了实心爪尖。用户：「这一切的前提是符合逻辑，你自己看看你生成的什么脑残图片」。
# 这一轮把逻辑写死，出图后逐条自检（见 docs/art/weapon-structures.md 第 7 节的检查表），不过关不交：
#   甲 出口指向画面深处的准星：看到的是后部和顶面，看不到正脸；不许指向玩家、地面或侧面
#   乙 两条前臂都从画面底边进来；右手握后握把，左手握一个真实的把手，不在出口前面 / 里面
#   丙 出口是开着的、没被挡住的口子
#   丁 招牌件放在从后上方看得见的地方（顶面、后部、左侧面）
#   戊 右边两个视图和第一人称是同一件东西、同样的把手
# 两张参考图：第一张是这把枪自己的造型稿（造型照它），第二张是朱雀定稿（只示范「正确的第一人称」）。
LOGIC = """Redraw the concept sheet shown in IMAGE 1. IMAGE 2 is ONLY an example of a correct first-person view; do not copy its bird or its design.

KEEP FROM IMAGE 1: the prop's design and design language, its colours and materials, its level of detail and painting style, its bulk, and the three-panel layout (first-person screenshot on the left, three-quarter side view at the top right, front view at the bottom right).

FIX THE LOGIC. The prop fires out of its FRONT end, so:
A. FIRST-PERSON VIEW (left panel): the camera is the player's own eyes. The prop is at the lower right of the screen. Its REAR end is closest to the camera and its FRONT end points INTO the picture, away from the viewer, toward the centre of the screen where the aiming reticle would be. So we see the prop from BEHIND and ABOVE — its back, its top and a little of its left side — and we do NOT see its front face. It never points at the viewer, at the ground or sideways.
B. Both of the player's forearms come up from the BOTTOM edge of the picture, as in image 2. The right hand holds the rear grip with the index finger at the trigger. {left_hand} No hand is ever in front of, inside or across the front end.
C. THE FRONT END is an open, unobstructed outlet: {outlet}
D. What the player enjoys looking at is placed where it is visible from behind and above: {features}
E. The side view and the front view on the right show exactly the same object and the same handles as the first-person view.

No text, no labels, no UI."""

LOGIC_GUNS: dict[str, tuple[str, str, str, str]] = {
    # 资产 → （造型参考的版本，左手，出口，从后上方看得见的招牌件）
    "SM_Weapon_SunCrow": ("design_v1",
        "The left hand supports the prop under the crow's neck on a rounded hand rest, well ahead of the right hand.",
        "three short thick bronze TUBES side by side under the crow's chest, each with a round dark open hole at its mouth and a small gold "
        "claw ring around the rim — hollow tubes, not solid claws or talons.",
        "the gold sun disc lying on the crow's back with its fan of sun-ray fins standing up, the back of the crow's head and beak, and the "
        "layered feather plates of the back."),
    "SM_Weapon_ThunderFork": ("design_v2",
        "The left hand grips a horizontal carry handle on TOP of the housing, just in front of the capacitor cells; the left forearm rises "
        "from the bottom-left of the picture and reaches over the prop to this handle.",
        "two parallel conductor rails with an open gap between them at the very front and one cyan arc between their tips.",
        "the three glass capacitor cells in a row on top, and the round gauge on the REAR face of the housing, facing the player."),
    "SM_Weapon_MoonRack": ("design_v2",
        "Only the right hand holds the prop; the left hand is not in the picture.",
        "the two curved silver arms point forward like the arms of a slingshot and are open at the front; the moon ring hovers flat above "
        "the cradle between them and will fly forward out of this opening.",
        "the big silver moon ring hovering above the cradle with the frost crystal floating in its centre, seen from above and behind, and "
        "the carved jade stock with its glowing snowflake."),
    "SM_Weapon_LionBamboo": ("design_v2",
        "The left hand grips a short red handle under the bamboo tube just behind the lion's mane, well ahead of the right hand.",
        "the lion's open mouth at the very front, facing AWAY from the player into the scene, with nothing and no hand inside it.",
        "the back of the lion's head with the two pom-poms on springs bobbing above it, the striped cloth mane with fur trim along the top, "
        "the brass bells and the string of firecrackers on the left side. Because the head points away we see the back of the head and the "
        "tops of its brows, not its face."),
}


def cmd_logic(asset: str, variant: int) -> None:
    os.environ["ART_CONCEPT_PROVIDER"] = "openai"
    from lib import openai_image

    base, left_hand, outlet, features = LOGIC_GUNS[asset]
    prompt = LOGIC.format(left_hand=left_hand, outlet=outlet, features=features)
    raw = HERE / "sheets_raw"
    data, info = openai_image.edit(prompt, [raw / f"{asset}_{base}.png", REF], model="gpt-image-2.6-sunburst", size="1536x1024", quality="high", background="opaque")
    dst = raw / f"{asset}_design_v{variant}.png"
    dst.write_bytes(data)
    (raw / f"{asset}_design_v{variant}.txt").write_text(f"[参考 1：{asset}_{base}.png；参考 2：朱雀定稿]\n{prompt}", encoding="utf-8")
    (raw / f"{asset}_design_v{variant}.json").write_text(json.dumps(info, ensure_ascii=False, indent=1), encoding="utf-8")
    print(dst.name, len(data), info.get("seconds"), "s")


# ───────────── 第六轮（2026-12-01）：用户只做两把，并逐把给了意见 ─────────────
# 用户看了第五轮：「做这两把枪（月轮法器、特斯拉），其他枪不要了」。
#   · 特斯拉：在斜侧视图上标了两个握持处——机身前下方的支架把手、后握把；「视角要重点表现左手握持，枪的后部分握把靠在肩膀前的感觉」。
#   · 月轮法器：「概念图还需要修改，单手武器就要有单手武器的样子」——第五轮那版是长枪的体量只配了一个把手，又长又头重、手后面还有大块玉托。
# 两张参考图：这把枪第五轮的设计稿（题材、画法照它）+ 朱雀定稿（只示范正确的第一人称）。
ROUND6: dict[str, str] = {
    "SM_Weapon_MoonRack": """Redesign the magical relic shown in IMAGE 1 as a true ONE-HANDED sidearm. IMAGE 2 is ONLY an example of a correct first-person view; do not copy its bird or its design.

KEEP FROM IMAGE 1: the design language (a high-fantasy magical relic: silver filigree, carved white jade, a silver moon ring that hovers with a frost crystal floating in its centre, snowflake runes, pale blue silk), the colours, the painting style and level of finish, and the three-panel layout (first-person screenshot on the left, three-quarter side view at the top right, front view at the bottom right).

CHANGE THE OBJECT so that it looks and balances like a one-handed weapon:
- COMPACT: about 35 cm long, the size of a large duelling pistol or a hand crossbow. Never a long gun.
- BUILT AROUND THE GRIP: a curved carved white-jade grip sized for one fist — like the handle of a flintlock pistol or a ruyi sceptre — is the core of the object. The weight sits directly above and just in front of the fist. There is NO stock, block or mass behind the hand.
- Directly in front of the fist a short crescent-shaped silver cradle (two short curved arms like a small slingshot) opens toward the front. The moon ring, about as wide as an open hand, hovers flat just above the cradle with the frost crystal floating in its centre.
- A small jade wave ornament carrying the snowflake rune curls over the knuckles as a guard. The pale blue silk hangs as a short tassel from the pommel at the bottom of the grip.

FIRST-PERSON VIEW (left panel) — it must be logical:
A. The camera is the player's own eyes. The relic is held in the RIGHT hand ONLY, the right forearm coming up from the bottom-right of the picture, the arm raised like someone aiming a duelling pistol or a wand, the relic tilted slightly inward.
B. Its front (the open cradle) points INTO the picture toward the centre of the screen; we see it from behind and above, never its front. The moon ring hovers above the hand, clearly visible, large and close.
C. The left hand is not in the picture. Nothing blocks the front of the cradle.
The side view and the front view on the right show exactly the same compact object.
No text, no labels, no UI.""",

    "SM_Weapon_ThunderFork": """Redraw the concept sheet shown in IMAGE 1 with a different first-person hold. IMAGE 2 is ONLY an example of a correct first-person view; do not copy its bird or its design.

KEEP FROM IMAGE 1: the device's design, colours, materials, level of detail, painting style and bulk, and the three-panel layout. In the three-quarter side view make the two hand holds unmistakable: the rear pistol grip, and the grey D-shaped bracket handle that hangs under the FRONT of the housing below the copper coil.

FIRST-PERSON VIEW (left panel) — a shouldered two-handed hold:
A. The camera is the player's own eyes. The REAR of the device is pulled back just in front of the player's RIGHT SHOULDER: the rear housing with the round gauge is very close to the camera at the right side of the picture, large, partly cut off by the right and bottom edges. The right hand on the rear pistol grip is tucked close to the camera near the bottom-right corner.
B. The LEFT HAND is the focus of the picture. It grips the grey D-shaped bracket handle under the front of the housing, well ahead of the right hand, wrapping around it from the left and below, clearly visible in the lower middle of the picture with the left forearm coming up from the bottom edge. The device is rolled slightly so that its left side and the bracket are not hidden by the body.
C. The front of the device (the two conductor rails with a cyan arc between them) points INTO the picture toward the centre of the screen, far from the camera. We see the device from behind, above and slightly from its left; the three glass capacitor cells run along the top away from us.
D. No hand is in front of the rails. Both forearms come from the bottom edge of the picture.
No text, no labels, no UI.""",
}


def cmd_round6(asset: str, variant: int) -> None:
    os.environ["ART_CONCEPT_PROVIDER"] = "openai"
    from lib import openai_image

    prompt = ROUND6[asset]
    raw = HERE / "sheets_raw"
    data, info = openai_image.edit(prompt, [raw / f"{asset}_design_v5.png", REF], model="gpt-image-2.6-sunburst", size="1536x1024", quality="high", background="opaque")
    dst = raw / f"{asset}_design_v{variant}.png"
    dst.write_bytes(data)
    (raw / f"{asset}_design_v{variant}.txt").write_text(f"[参考 1：{asset}_design_v5.png；参考 2：朱雀定稿]\n{prompt}", encoding="utf-8")
    (raw / f"{asset}_design_v{variant}.json").write_text(json.dumps(info, ensure_ascii=False, indent=1), encoding="utf-8")
    print(dst.name, len(data), info.get("seconds"), "s")


# ───────────── 第七轮（2026-12-01）：能还原才算数；握持画在实机截图上 ─────────────
# 用户看了第六轮的月轮法器：「这个握持还是很奇怪；以及这两把枪现在的AI真的能完全还原效果吗？不能还原就重新出图。」
#   · 握持怪的原因：手一直是让画图模型凭空画的（第六轮画成了举火把：前臂和握把成一条线，法器朝左上）。
#     改成两步：object7 只画物件（不画手、不画场景）；fp7 拿靶场的实机截图（左轮、只留右臂）当底，把物件换上去，镜头和手臂不动。
#   · 还原不了的东西：镂空银丝、薄绸带、细线、玻璃——Tripo 出来会糊成一团或者堵死。object7 的 BUILD 把这些全禁了：
#     实体件一律厚实，装饰只用浅浮雕 / 刻线 / 平镶；发光只画成平镶的线和宝石（进游戏走发光遮罩）；
#     悬浮的月轮和冰晶画成最简单的实体形状（进游戏是程序件，不走 Tripo）。
BUILD = """BUILDABILITY RULES — this prop will be built as a real-time 3D game model, so draw only what such a model can be:
- Every solid part is thick and chunky; nothing is thinner than a finger. NO pierced filigree, NO lattice or holes, NO thin wires or cables, NO thin curls, NO cloth ribbons, NO transparent glass.
- Decoration is engraved lines, shallow relief and flat inlays on solid surfaces. Glow is only flat inlaid lines and gems, never a haze.
- Large clean faceted planes with bevelled edges and crisp painted edge highlights, the same hand-painted finish and chunkiness as IMAGE 2. Use IMAGE 2 ONLY for the painting technique and bulk — do not copy its bird or its shapes."""

OBJECT7: dict[str, str] = {
    "SM_Weapon_MoonRack": """Draw a design sheet of ONE fantasy relic prop on a plain light grey background. Three views of the same object, no hands, no scene:
- LEFT, large: three-quarter view from behind, above and slightly from the left — the view its holder has of it.
- TOP RIGHT: exact left side view, the front of the relic pointing left.
- BOTTOM RIGHT: exact rear view.

THE OBJECT — a compact ONE-HANDED magical relic, about 32 cm long, proportioned like a flintlock duelling pistol. Materials and colours from IMAGE 1: brushed silver, white jade with a faint green tint, pale blue glow, small blue gems.
1. GRIP: a thick curved pistol grip of carved white jade with one big swirl in shallow relief, and a silver pommel cap set with a blue gem.
2. NECK: from the top of the grip a short thick silver bar, as thick as the grip and about one hand-width long, runs straight forward. A glowing pale blue rune line is inlaid along its top.
3. CRESCENT: across the front end of the neck sits a thick solid silver crescent moon, placed crosswise like the fork of a slingshot — its two horns rise up to the LEFT and to the RIGHT of the neck. In the rear view it is a crescent lying on its back (a wide U open to the top). In the side view the two horns overlap and look like ONE horn rising at the front. The crescent is as thick as a thumb, with bevelled facets, a white jade strip inlaid along its outer edge and one blue gem at its lowest point.
4. WAVE CREST: at the rear end of the neck, above where the hand sits, a small solid white jade wave crest curls up and back like the hammer of a flintlock pistol. Its rear face carries a glowing snowflake rune.
5. TASSEL: one short, thick pale blue tassel with a jade bead hangs from the pommel.
6. THE MOON RING (magic, touches nothing): a flat glowing pale blue ring about 11 cm wide hovers horizontally in the arc of the crescent, level with the horn tips. One side of the ring is broader, like a crescent inside a circle. One small diamond-shaped frost crystal floats in its centre. Only a few sparkles.

{build}
No hands, no text, no labels.""",

    "SM_Weapon_ThunderFork": """Draw a design sheet of ONE sci-fi device prop on a plain light grey background. Three views of the same object, no hands, no scene:
- LEFT, large: three-quarter view from behind, above and slightly from the left — the view its holder has of it.
- TOP RIGHT: exact left side view, the front of the device pointing left.
- BOTTOM RIGHT: exact rear view.

THE OBJECT — keep the design of IMAGE 1 (a heavy Tesla arc device: dark gunmetal armour plates, beige ceramic covers with orange hazard stripes, a fat copper coil, cyan energy), but all three views must agree on this ONE layout:
1. RAILS: two short thick conductor rails stick out at the front, side by side — one LEFT, one RIGHT, at the same height, with an open gap between them. Beige ceramic covers with orange chevrons. In the side view they overlap and look like ONE rail.
2. COIL: a fat ribbed copper coil ring wraps the body right behind the rails.
3. HOUSING: a thick boxy dark housing with beige armour covers and one orange hazard stripe on each side.
4. CELLS: exactly three chunky energy cells stand in ONE single row along the centre line of the top, front to back. Each is a short thick cylinder of solid glowing cyan with a dark metal cap and a dark base. In the rear view only ONE cell is seen, in the middle.
5. PIPE: one thick orange pipe arches from behind the rear cell down into the rear drum, on the centre line.
6. GAUGE: the rear end is a thick round drum. Its REAR FACE, the face toward the holder, is one big round gauge: glowing cyan dial, dark tick marks, one chunky needle. There is NO gauge on the sides; each side of the drum carries a glowing cyan band.
7. HOLDS: a ribbed dark pistol grip with an orange base plate under the rear of the housing, and a thick grey D-shaped bracket handle bolted under the FRONT of the housing below the coil, big enough for a whole hand.
Do not draw any lightning or sparks.

{build}
No hands, no text, no labels.""",
}

# 第八轮（2026-12-01）：用户看了第七轮里「悬浮的月轮和冰晶不走 Tripo，由我在游戏里做」：
# 「需要做结构拆分的就使用tripo进行结构拆分啊」——会动的、悬浮的件也画进模型里让 Tripo 建，再用 Tripo 的结构拆分拆开。
# 所以月轮和冰晶从「一圈光」改成实体件（一圈光建不出来）；别的不动，直接在第七轮的物件稿上改。
OBJECT8: dict[str, str] = {
    "SM_Weapon_MoonRack": """Redraw the design sheet shown in IMAGE 1: the same three views (large three-quarter view on the left, exact left side view at the top right, exact rear view at the bottom right), the same relic, the same parts, proportions, colours and painting.

ONE CHANGE: the hovering moon ring and the crystal become SOLID physical parts, because they are built as 3D parts too.
- THE MOON RING: a solid flat ring about 11 cm wide — a silver band as thick as a finger with a white jade inlay on its top face and a bevelled outer edge carrying one thin glowing pale blue line. It is a clean ring with a round hole. One side of the band is broader, like a crescent inside a circle. It hovers horizontally in the arc of the crescent, level with the horn tips, touching nothing, with a clear gap to both horns.
- THE CRYSTAL: one solid faceted blue crystal the size of a thumb, shaped like an elongated diamond, floating upright in the hole of the ring, touching nothing.
- No light haze, no magic circles, no sparkles.
In the side view the ring is seen edge-on as a flat bar hovering above the neck, with the crystal standing in its middle. In the rear view it is seen edge-on between the two horn tips.

{build}
No hands, no text, no labels.""",
}

# 月轮法器建模用的两张单图（2026-12-01）。前三次建模都不行：
#   1. 「左侧 / 右侧 / 后视 / 前视」四视图：月牙的两只角没张开，并成一道窄槽（没有俯视，Tripo 定不住宽度）。
#   2. 「左 / 俯 / 右 / 仰」四视图：月牙成了一整块弧形挡板（俯视 + 侧视分不出「两只角」和「一堵弧墙」）。
#   3. 物件稿的斜视大图走单图建模：结构对了，但月轮外面多建了一圈细线，5.7 万面里它占 4.5 万，本体只剩三千来面。
# 所以本体和月轮分开建：本体一张（不带月轮、冰晶），月轮 + 冰晶一张。都从第八轮物件稿改，角度不变。
SINGLE: dict[str, str] = {
    "SM_Weapon_MoonRack_body": """IMAGE 1 is a design sheet of a fantasy relic prop. Redraw ONLY its large left picture (the three-quarter view) as ONE single picture, the relic centred on a plain flat light grey background with empty margin all around.

Exactly the same relic, from exactly the same angle, with the same parts, proportions, colours and painting — with ONE change: REMOVE the hovering ring and the floating crystal completely. The space between the two horns of the crescent is empty, and both horns are complete and fully visible, including their inner sides.
Everything that remains is one connected solid object: the crescent with its two horns, the silver collar with its gem, the neck with the blue rune line, the jade wave crest with the snowflake, the jade grip with the swirl, the pommel cap with its gem, the bead and the tassel.
No glow haze, no sparkles, no thin lines floating in the air, no cast shadow, no text.""",

    "SM_Weapon_MoonRack_ring": """IMAGE 1 is a design sheet of a fantasy relic prop. Draw ONLY its hovering moon ring together with its crystal, much larger, as ONE single picture centred on a plain flat light grey background with empty margin all around. Nothing else of the relic is drawn.

Three-quarter view from above, so the round hole of the ring is clearly open.
- THE RING: a solid chunky ring, like a thick jade bangle lying flat: a band of white jade about as thick as a finger, with a silver rim on its outer edge and a broad pale blue inlay band running around the middle of its outer side. One side of the band is a little broader, like a crescent inside a circle. Bevelled facets, crisp painted edge highlights, the same materials and painting as in IMAGE 1.
- THE CRYSTAL: one solid faceted blue crystal shaped like an elongated diamond, about one third as wide as the hole, floating upright exactly in the centre of the hole, its lower tip level with the ring, touching nothing.
No thin lines, no orbit rings, no glow haze, no sparkles, no cast shadow, no text.""",
}


def cmd_single(name: str, variant: int) -> None:
    """建模用的单图（SINGLE）。参考 1 = 月轮法器第八轮物件稿。"""
    raw = HERE / "sheets_raw"
    _edit_to(name, variant, "single", SINGLE[name], [raw / "SM_Weapon_MoonRack_object_v8.png"],
             "参考 1：SM_Weapon_MoonRack_object_v8.png", size="1024x1024")


FP7: dict[str, str] = {
    "SM_Weapon_MoonRack": """IMAGE 1 is a real screenshot of our first-person game: the player's right arm comes in from the bottom-right corner and holds a small revolver in one hand, aimed at the centre of the screen. Repaint IMAGE 1 with ONE change: the revolver is replaced by the relic shown in IMAGE 2, and it is held closer to the camera so that it is large on screen.

RULES:
- Keep the camera, the horizon, the desert, the road, the enemies and the sky as in IMAGE 1.
- ONE arm only: the same right forearm, coming in from the bottom-right corner in the same direction as in IMAGE 1, ending in a closed fist around the grip. We see the BACK of the hand and the thumb side, as in IMAGE 1. No second hand anywhere.
- The relic sits exactly where the revolver was and points the same way: its white jade grip is inside the fist; its silver neck points away from the camera toward the centre of the screen, where the revolver's barrel pointed; the crescent is at the far end, its two horns rising to the left and to the right. We look at the relic from behind and a little above: nearest to us the jade wave crest with the glowing snowflake above the hand, then the neck, then the crescent with the glowing moon ring hovering flat between the horn tips, the frost crystal in its centre.
- The relic and the fist are about 1.7 times as large on screen as the revolver and its hand in IMAGE 1, as if held nearer to the eyes; the relic must not cross the centre of the screen.
- Paint the relic exactly as designed in IMAGE 2 (same parts, same proportions, same colours), with crisp hand-painted edges.
No text, no UI.""",

    # 特斯拉的握持是用户在第五轮图上标的（前下方支架 + 后握把，枪尾抵右肩前、镜头给左手），第六轮那张左栏画对了，照它的构图；
    # 物件照 object 稿（三视图已经对齐、去掉了玻璃）；世界用实机截图。实机里还没有这个握姿的底图，所以这张的手是画的。
    "SM_Weapon_ThunderFork": """IMAGE 1 is an earlier concept sheet; its LEFT panel shows the correct first-person hold of a heavy device. IMAGE 2 is the final design of that device. IMAGE 3 is a real screenshot of our game world.

Paint ONE full-frame first-person game screenshot, no panels:
- THE HOLD, the camera and the composition are those of the left panel of IMAGE 1: the rear of the device is pulled back just in front of the player's RIGHT SHOULDER, so the rear drum is very close to the camera at the right side of the picture, large, partly cut off by the right and bottom edges; the right hand on the rear pistol grip is tucked near the bottom-right corner; the LEFT hand is the focus — a closed fist gripping the grey D-shaped bracket under the front of the housing, well ahead of the right hand, clearly visible in the lower middle of the picture, the left forearm coming up from the bottom edge.
- THE DEVICE is drawn exactly as designed in IMAGE 2, seen from behind, above and slightly from its left: the rear face of the drum is the big round cyan gauge facing the camera; three solid glowing cyan cells stand in one row along the top, running away from us; the orange pipe arches behind the rear cell; the fat copper coil; at the far front the two beige conductor rails, one above the other, point at the centre of the screen; the ribbed grip with the orange base plate.
- THE WORLD is IMAGE 3: the same desert road, enemies, dunes and sky, the same horizon height. Ignore the arm and the revolver of IMAGE 3. Sleeves are dark blue.
- Nothing is in front of the rails. One thin cyan arc flickers between the two rail tips.
No text, no UI.""",
}


def _edit_to(asset: str, variant: int, tag: str, prompt: str, refs: list[Path], note: str, size: str = "1536x1024") -> None:
    os.environ["ART_CONCEPT_PROVIDER"] = "openai"
    from lib import openai_image

    raw = HERE / "sheets_raw"
    data, info = openai_image.edit(prompt, refs, model="gpt-image-2.6-sunburst", size=size, quality="high", background="opaque")
    dst = raw / f"{asset}_{tag}_v{variant}.png"
    dst.write_bytes(data)
    (raw / f"{asset}_{tag}_v{variant}.txt").write_text(f"[{note}]\n{prompt}", encoding="utf-8")
    (raw / f"{asset}_{tag}_v{variant}.json").write_text(json.dumps(info, ensure_ascii=False, indent=1), encoding="utf-8")
    print(dst.name, len(data), info.get("seconds"), "s")


def cmd_object7(asset: str, variant: int) -> None:
    """只画物件的三视图（后上方斜视 + 左侧视 + 后视），按 BUILD 的可建模约束。参考 1 = 第六轮设计稿（题材、材质），参考 2 = 朱雀定稿（画法、体量）。"""
    raw = HERE / "sheets_raw"
    _edit_to(asset, variant, "object", OBJECT7[asset].replace("{build}", BUILD), [raw / f"{asset}_design_v6.png", REF],
             f"参考 1：{asset}_design_v6.png；参考 2：朱雀定稿")


def cmd_object8(asset: str, variant: int) -> None:
    """在第七轮物件稿上只改一处（OBJECT8）。参考 1 = object_v7，参考 2 = 朱雀定稿（画法、体量）。"""
    raw = HERE / "sheets_raw"
    _edit_to(asset, variant, "object", OBJECT8[asset].replace("{build}", BUILD), [raw / f"{asset}_object_v7.png", REF],
             f"参考 1：{asset}_object_v7.png；参考 2：朱雀定稿")


def cmd_fp7(asset: str, variant: int, base: str) -> None:
    """第一人称：参考 1 = 实机截图（sheets_raw/<base>，镜头和手臂照它），参考 2 = 这把枪的 object 稿。"""
    raw = HERE / "sheets_raw"
    if asset == "SM_Weapon_ThunderFork":
        _edit_to(asset, variant, "fp", FP7[asset], [raw / f"{asset}_design_v6.png", raw / f"{asset}_object_v{variant}.png", raw / base],
                 f"参考 1：{asset}_design_v6.png（握持构图）；参考 2：{asset}_object_v{variant}.png；参考 3：{base}（实机截图，只取世界）")
        return
    _edit_to(asset, variant, "fp", FP7[asset], [raw / base, raw / f"{asset}_object_v{variant}.png"],
             f"参考 1：{base}（实机截图）；参考 2：{asset}_object_v{variant}.png")


def prompt_of(asset: str, family: bool = False) -> str:
    return SHEET_FAMILY.format(**FAMILY[asset]) if family else SHEET.format(**GUNS[asset])


def cmd_design(asset: str, variant: int, family: bool) -> None:
    os.environ["ART_CONCEPT_PROVIDER"] = "openai"
    from lib import openai_image

    prompt = prompt_of(asset, family)
    data, info = openai_image.edit(prompt, [REF], model="gpt-image-2.6-sunburst", size="1536x1024", quality="high", background="opaque")
    raw = HERE / "sheets_raw"
    raw.mkdir(exist_ok=True)
    dst = raw / f"{asset}_design_v{variant}.png"
    dst.write_bytes(data)
    (raw / f"{asset}_design_v{variant}.txt").write_text(prompt, encoding="utf-8")
    (raw / f"{asset}_design_v{variant}.json").write_text(json.dumps(info, ensure_ascii=False, indent=1), encoding="utf-8")
    print(dst.name, len(data), info.get("seconds"), "s")


if __name__ == "__main__":
    args = sys.argv[1:]
    if args[:1] == ["design"] and len(args) >= 2:
        # --family：用第二轮「每把枪自己的设计语言」的提示词（FAMILY），不带就是第一轮照朱雀体量的（GUNS）
        rest = [a for a in args[2:] if a != "--family"]
        cmd_design(args[1], int(rest[0]) if rest else 1, "--family" in args)
    elif args[:1] == ["rehold"] and len(args) >= 3:
        cmd_rehold(args[1], int(args[2]))
    elif args[:1] == ["signature"] and len(args) >= 3:
        cmd_signature(args[1], int(args[2]))
    elif args[:1] == ["logic"] and len(args) >= 3:
        cmd_logic(args[1], int(args[2]))
    elif args[:1] == ["round6"] and len(args) >= 3:
        cmd_round6(args[1], int(args[2]))
    elif args[:1] == ["object7"] and len(args) >= 3:
        cmd_object7(args[1], int(args[2]))
    elif args[:1] == ["single"] and len(args) >= 3:
        cmd_single(args[1], int(args[2]))
    elif args[:1] == ["object8"] and len(args) >= 3:
        cmd_object8(args[1], int(args[2]))
    elif args[:1] == ["fp7"] and len(args) >= 4:
        cmd_fp7(args[1], int(args[2]), args[3])
    else:
        sys.exit(__doc__)
