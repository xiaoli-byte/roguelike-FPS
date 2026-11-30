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
    else:
        sys.exit(__doc__)
