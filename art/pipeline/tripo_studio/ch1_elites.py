"""第一章精英怪 / 新首领的四视图（2026-12-01，docs/ch1-elites-bosses.md）。

    python art/pipeline/tripo_studio/ch1_elites.py concept <ID> [N]    # 设计稿用的概念图（给人看、定方向）→ sheets_raw/<ID>_concept_vN.png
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

# 版式：高个子的排一行；身子长的（四足、六足、张着翅膀的）排 2×2，每张图的像素多一倍（figs.figures 的 "row" / "grid"）
ROW = """ONE SINGLE HORIZONTAL ROW of exactly FOUR full-body orthographic views of the SAME creature, same scale, feet on the same baseline, evenly spaced with a wide empty gap between neighbours (the figures never touch or overlap):
1. FRONT view, facing the viewer.
2. SIDE view facing the LEFT edge of the image — its face and chest point to the left.
3. BACK view.
4. SIDE view facing the RIGHT edge of the image — its face and chest point to the right."""
GRID = """A 2 x 2 GRID of exactly FOUR full-body orthographic views of the SAME creature, all at exactly the same scale, each one centred in its own quarter of the image with wide empty margins around it (the figures never touch or overlap, and nothing crosses into a neighbouring quarter):
- TOP-LEFT quarter: FRONT view — the head faces the viewer.
- TOP-RIGHT quarter: SIDE view facing the LEFT edge of the image — its head points to the left.
- BOTTOM-LEFT quarter: BACK view — seen from directly behind.
- BOTTOM-RIGHT quarter: SIDE view facing the RIGHT edge of the image — its head points to the right."""

VIEWS = """Character turnaround sheet for a real-time 3D game enemy. Plain flat light-grey background. No text, no labels, no arrows, no ground plane, no cast shadows.
{layout}
{pose}

THE CREATURE — {subject}

STYLE: stylised hand-painted game art for a colourful roguelike shooter — chunky readable forms, large clean planes with bevelled edges, painted edge highlights, soft painted gradients, a little cel-shading. Not photoreal, not gritty. Even neutral studio lighting, no rim light.
BUILDABILITY RULES — this will be built as a real-time 3D model, so draw only what such a model can be: every part is thick and chunky, nothing thinner than a finger; NO cloth ribbons, NO chains, NO thin spikes, NO pierced holes or lattice, NO floating parts; NO fire, NO smoke, NO dust, NO glow haze — anything that glows is a flat inlaid coloured area with a crisp edge. The creature is perfectly symmetric left / right."""

BIPED_POSE = "POSE: neutral A-pose for rigging — standing upright, feet apart at shoulder width, both arms straight and held away from the body at about 40 degrees, hands open with every finger separated and clearly drawn, symmetric. Exactly the same pose in all four views."

MUSICIAN = """a small Tang-dynasty SANCAI glazed pottery tomb figurine of a seated court musician come alive, about 1.0 m tall including its hat. Draw ONLY this one musician — NO camel, NO platform, NO seat cushion, NO other musicians.
- BODY: chubby, toy-like proportions — a big round head (about a quarter of its height), plump cheeks with a flat rosy blush, a round belly; sitting cross-legged with fat folded legs and small boots showing at the front.
- HAT: a tall pointed cloth cap like a soft cone, a little bent at the tip.
- GLAZE: everything is glazed pottery — glossy running glazes with fine crackle lines; the robe has wide sleeves and flat cloud-scroll patterns; skin is pale cream glaze.
- HANDS: small chubby hands with the fingers grouped and clearly drawn, gripping the instrument.
{part}"""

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
    # ── 2026-12-05 重定的六只（概念图见 CONCEPTS；出四视图时把概念图当参考传进去）──
    # 贡鸵：裂缝房「追贡」里的宝怪。两只贡罐之间留缝（各自成件，打碎一只掉一只的钱）；流苏画成实心的坠子
    "SK_Elite_Ostrich": {
        "layout": "grid",
        "pose": "POSE: neutral standing pose for rigging — standing still and upright on both legs, legs straight and planted apart at hip width, neck held straight up, head level and looking straight ahead, beak CLOSED, the two small wings held a little away from the body. Exactly the same pose in all four views.",
        "subject": """the "Tribute Ostrich", a runaway royal tribute bird of the Silk Road: a big comical-but-fierce OSTRICH about 2.8 m tall.
- HEAD AND NECK: a long bare pink-grey neck as thick as a man's thigh; a small head with huge dark eyelashes and an angry stare, a wide flat orange beak, a small tuft of white down on the crown.
- BODY: a big round barrel body covered in black plumage drawn as big chunky feather clumps like thick overlapping leaves; the short stubby wings and the tail carry white plumes, also drawn as thick rounded clumps (never thin feathers).
- LEGS: very thick, powerful, bare pink scaly legs with knobby joints and big TWO-TOED feet with thick dark claws.
- HARNESS: a wide old-gold collar plate across the breast with a malachite-green and lapis-blue lotus panel in its middle and THREE fat solid cinnabar-red tassel bobs hanging from its lower edge (short and thick like bells); a thick old-gold ring around the base of the neck.
- LOAD ON ITS BACK: a small cinnabar-red lacquered saddle pad with an old-gold border; standing on the saddle side by side, with a clear gap between them, TWO round sealed pottery tribute jars (cream glaze with blue-green cloud bands, a round red wax seal on each lid, each held by one wide leather strap); behind the jars, lying across the back, ONE thick rolled carpet (cinnabar red with old-gold cloud pattern).""",
    },
    # 铁甲将军：只建蜣螂，日丸另做。中性站姿（六条腿撑开、各自分明），游戏里再摆成头朝下、后足蹬丸的推丸姿势
    "SK_Elite_Scarab": {
        "layout": "grid",
        "pose": "POSE: neutral standing pose for rigging — the beetle stands level on all six legs on flat ground, body horizontal, belly lifted clear of the ground; the six legs are spread out sideways and evenly fanned, each leg clearly separated from its neighbours and from the body; wing cases closed. It carries nothing — there is NO ball anywhere in the picture. Exactly the same pose in all four views.",
        "subject": """"General Iron-Armour", a GIANT DUNG BEETLE (scarab) about 3 m long and 1.4 m tall, built like a little tank, pompous and stubborn.
- HEAD: a broad flat shovel-shaped head shield with a scalloped front edge, like the crest of a general's helmet — cinnabar red with one flat old-gold cloud scroll and a thick old-gold border; under it a small dark face with two round flat golden-white eyes and short thick mouth parts. No antennae.
- THORAX SHIELD: a wide domed plate behind the head, wider than the head, malachite green with flat old-gold cloud scrolls and a thick old-gold rim.
- WING CASES: one big high dome split by a straight seam down the middle, engraved as rows of rectangular lamellar armour plates in lapis blue with small old-gold studs, thick old-gold rim; on the seam near the front, ONE round flat golden-white disc like the mirror on a general's breastplate.
- LEGS: six thick armoured legs of glossy black-bronze with a blue-green sheen; every leg is two fat segments plus a blunt clawed foot. The FRONT pair are digging tools: the lower segment is flattened into a wide toothed spade with old-gold teeth, and the upper segment wears a green-and-gold guard plate. The HIND pair are the longest, gently curved, with one old-gold band each.
- BELLY: pale cream segmented belly plates (its soft underside), visible under the body between the legs.""",
    },
    # 载乐驼：只建骆驼和空乐台（四个坐垫），四个乐俑各自单独建、游戏里挂上去（一个一个打得掉）
    # v1（2026-12-05）写成了「桶形身子、四条结实的腿、背上一块椭圆厚垫」，出来短腿圆身、没有驼峰、一圈流苏围着，俯视像乌龟（用户：「跟乌龟一样」）。
    # v2 按西安出土的三彩骆驼载乐俑的比例写死：腿长、身子窄长收腹、两个驼峰把一块长方形平台顶起来，毯子只从两侧垂下
    "SK_Elite_BandCamel": {
        "layout": "grid",
        "pose": "POSE: neutral standing pose for rigging — standing still on flat ground, the four legs straight down and planted apart (in the front and back views the left and right legs are clearly separated by a gap), the long neck curving up and the head thrown back with the mouth wide open, braying at the sky — the classic pose of Tang pottery camels. Exactly the same pose in all four views.",
        "subject": """the "Band Camel", a Tang-dynasty SANCAI (three-colour glazed pottery) BACTRIAN CAMEL tomb figurine come alive, about 3.5 m tall at the head, modelled on the famous Tang "camel carrying a band" figurine. It carries a band platform that is EMPTY — NO people, NO musicians, NO instruments anywhere in the picture.
- PROPORTIONS (most important — it must read as a CAMEL from every side and from above): a TALL, LEGGY, LEAN camel. The LEGS are LONG: from the ground to the bottom of the belly is about 40 % of the total height, longer than the body is deep. The body is LONG and NARROW (seen from the front it is no wider than the hips) with a deep chest and a tucked-up waist — NOT round, NOT a barrel. The long neck curves down from the chest and up again like a swan's neck, and sticks far out in front of the body; the rump sticks out behind.
- TWO HUMPS: two big rounded humps on top of the back, one over the shoulders and one over the hips, each topped with a thick tuft of amber hair.
- THE PLATFORM: a flat RECTANGULAR board laid across the tops of the two humps (longer than it is wide, about as long as the distance between the two hump tops), covered by a thick striped rug (cinnabar red, lapis blue, cream stripes with a pearl-roundel border) that hangs straight down ONLY over the LEFT and RIGHT flanks to about mid-body and ends in a row of short fat old-gold tassels. The rug does NOT wrap round the front or the back: the hump tufts, the chest, the neck and the rump stay uncovered. The TOP of the board is flat, and on it lie exactly FOUR low round flat seat cushions (two red, two blue) in a square, each clearly separated from the others. Nothing sits on them.
- GLAZE: the whole camel is glazed pottery: amber, cream and green running glazes that drip into each other, fine crackle lines; three or four thick hairline cracks on the chest and flanks are flat golden-white.
- HEAD AND NECK: a heavy amber mane clump hanging under the neck and on the crown; open mouth with a red tongue and blunt teeth; small ears; half-closed haughty eyes.
- LEGS AND FEET: knobby knees, slim lower legs, big flat round two-toed camel pads; a short thick tail hanging down with a curled tuft.""",
    },
    # 载乐驼背上的四个乐俑：各自单独建（打掉一个少一招），游戏里坐到乐台的四个坐垫上、各朝外一个方向。
    # 坐姿就是绑骨姿势（盘腿坐、屁股平），乐器和手连成一体的地方切成刚性块；乐器一律画厚（不画琴弦、不画细管）
    **{f"SK_Elite_Band{key}": {
        "layout": "grid",
        "asymmetric": "yes",
        "pose": "POSE: sitting cross-legged on flat ground with a flat bottom, back upright, playing its instrument — frozen in exactly the same pose in all four views. The knees stick out to the sides; the hands, the instrument and the face are all clearly visible from the front.",
        "subject": MUSICIAN.format(part=part),
    } for key, part in {
        # 腰鼓：鼓横在腿上，两手各一根鼓槌举在鼓面上方
        "Drum": """THE DRUMMER: a round waist drum lies across its lap like a short fat barrel (cream drum heads with a thick red rim, the barrel painted with blue-green cloud scrolls, two old-gold bands); in each fist one short THICK drumstick with a big round knob end, both raised a little above the drum heads. Robe: amber-orange with cream cloud scrolls; hat: malachite green with one cream cloud. Round cheerful face, eyes closed.""",
        # 琵琶：斜抱在胸前，左手按琴颈、右手在琴面上拨
        "Pipa": """THE PIPA PLAYER: a PIPA lute held diagonally across its chest, the pear-shaped body resting on its right knee and the neck rising to its left shoulder: a THICK pear-shaped body of polished amber wood with a cream sound board painted with a small green flower, a short THICK neck, a bent-back peg box with four fat round pegs; NO strings drawn, only four flat painted lines. Its left hand wraps the neck, its right hand rests flat on the sound board. Robe: malachite green with cream cloud scrolls; hat: cinnabar red with an old-gold band. Long face with a curled black moustache and a small pointed beard, eyes closed in bliss.""",
        # 筚篥：一根粗短的直管，两手托着送到嘴边，往前平伸
        "Bili": """THE PIPE PLAYER: blowing a BILI reed pipe — a short straight FAT pipe (as thick as a wrist, about 45 cm long) of amber wood with three old-gold rings and a flared cream bell at the far end — held level and pointing straight FORWARD from its mouth with both hands around it; cheeks puffed out. Robe: lapis blue with cream cloud scrolls; hat: lapis blue with one cream cloud. Eyes closed.""",
        # 拍板：三块厚木板一端扎在一起，两手捏着举在胸前，仰头唱
        "Clapper": """THE CLAPPER PLAYER: holding up a set of PAIBAN clappers in front of its chest with both hands — THREE thick rectangular boards of dark amber wood (each as thick as a book), tied together at their lower end with a fat red cord knot and fanned slightly open at the top. Head tilted a little back as if singing, mouth a small round "o". Robe: cinnabar red with cream cloud scrolls; hat: amber with an old-gold band.""",
    }.items()},
    # 九色鹿：头朝前的中性站姿（回眸是动作）；色斑是壁画那种平涂、带勾线
    "SK_Elite_NineDeer": {
        "layout": "grid",
        "pose": "POSE: neutral standing pose for rigging — standing still on flat ground, the four legs straight down and planted apart (in the front and back views the left and right legs are clearly separated by a gap), neck raised, head level and looking STRAIGHT AHEAD (not turned). Exactly the same pose in all four views.",
        "subject": """the NINE-COLOURED DEER KING stepped out of the Dunhuang cave mural: an elegant white stag about 2.3 m tall to the antler tips, graceful and aloof.
- BODY: cream-white hide like old mural plaster, marked with large FLAT patches in nine faded mural pigments — malachite green, cinnabar red, lapis blue, ochre yellow, umber brown — shaped like cloud scrolls and flame curls with a thin darker outline, exactly like a painted mural figure. One big cinnabar cloud scroll on each shoulder, a lapis one on each haunch, coloured stripes down the legs.
- HEAD: small proud head, long narrow eyes with cinnabar eye-liner, large leaf-shaped ears with red insides, dark nose.
- ANTLERS: two antlers like thick short coral branches (each with four or five blunt fat tines), pale gold, flat golden-white at the tips.
- LEGS: long and elegant but sturdy — nowhere thinner than a man's wrist — ending in dark cloven hooves. A short upturned white tail.
- NECK: long, with a ruff of three or four thick pointed fur clumps on the chest.""",
    },
    # 颙：翅膀张开的中性姿势（平时栖着 = 把翅膀收下来），四只眼上下两对分清楚；不带塔尖（那是场景件）
    "SK_Elite_Yong": {
        "layout": "grid",
        "pose": "POSE: neutral pose for rigging — standing upright on its two feet on flat ground (NO perch, NO rock, NO stupa), head upright and facing straight ahead (not tilted), both wings fully spread out to the sides and angled a little downward like an A-pose, tail fan pointing down. Exactly the same pose in all four views.",
        "subject": """"Yong", the drought-omen owl of the Classic of Mountains and Seas: a huge round fluffy OWL about 2 m tall with a HUMAN FACE and FOUR EYES. Silent, patient, it stares.
- FACE: a flat pale face like a white opera mask set into the feathers: long thin dark eyebrows, a small human nose, a small closed human mouth with cinnabar lips, one cinnabar curl painted on each cheek. FOUR EYES in TWO PAIRS, one pair directly above the other and clearly separated: the UPPER pair is large, wide open, flat golden-white with a small dark pupil; the LOWER pair, on the cheeks just below, is smaller and half closed under heavy lids, flat dull amber.
- EARS: two HUMAN ears, large and pink, sticking out at the sides of the head; above them two short thick feather horns edged in green and red.
- BODY: a big round body of sand-coloured plumage in large chunky feather clumps like thick overlapping leaves; a collar of pointed feathers edged in malachite green and cinnabar red around the face and across the chest.
- WINGS: short, broad and thick; each wing has one big lapis-blue cloud roundel with an old-gold outline on its shoulder and two rows of thick rounded flight feathers tipped green and red.
- FEET: two short feathered legs with huge dark talons, three toes forward and one back. A short thick tail fan.""",
    },
    # 肥遗的头：头 + 颈 + 分叉 + 两截身子的根（各自套一道金箍收口，身子从金箍接出去）。像眼镜蛇竖起来、两条身子并排垂下来
    "SK_Elite_Feiyi": {
        "pose": "REFERENCE POSE for rigging — like a cobra rearing straight up: the head at the top, held level and looking straight ahead; under it a short thick neck that goes straight down; below the neck the body FORKS into TWO thick bodies that hang straight down side by side, like an upside-down letter Y, with a clear gap between them. Each of the two bodies is cut off flat at the bottom, and the cut end is wrapped in a wide old-gold ring band that stands on the ground. Exactly the same pose in all four views; the side views show one body hiding the other.",
        "subject": """the head and fork of "Feiyi", the drought-omen serpent of the Classic of Mountains and Seas — ONE HEAD, TWO BODIES. This piece is about 3 m tall.
- HEAD: a broad flat viper head about 1.1 m long with heavy angular brow scales, a crest of thick pointed scales sweeping back from the crown, narrow golden eyes, and ONE round flat golden-white "sun scale" in the middle of the forehead ringed in old gold. Mouth slightly open: two thick fangs, cream lower jaw.
- SCALES: the back and sides are covered in big ochre-red scales shaped like overlapping roof tiles with painted edge highlights; the front (belly side) is a column of wide cream belly plates with tan edges that runs down the throat and splits to run down the front of both bodies.
- THE FORK: right below the neck the body splits smoothly into two equal bodies, each as thick as a barrel.
- ORNAMENT: one old-gold ring band around the neck just above the fork; on the outer side of each body one flat painted mural cloud panel (malachite green, lapis blue and cinnabar with an old-gold outline); the wide old-gold ring band at the cut end of each body.""",
    },
    # 肥遗的身子：一条笔直立着的身子（上端金箍接头、下端尾尖），游戏里用两条。正面 = 背（红鳞），背面 = 腹（米白腹甲）
    "SK_Elite_FeiyiBody": {
        "pose": "REFERENCE POSE for rigging — ONE long straight piece of a giant serpent's body standing perfectly vertical like a pillar, about 6 m tall and as thick as a barrel. The TOP end is cut off flat and wrapped in a wide old-gold ring band. It keeps the same thickness for most of its length and then tapers smoothly to a blunt rounded tail tip that touches the ground at the bottom. The FRONT view shows its red scaled back; the BACK view shows its cream belly; in the side view facing LEFT the red scaled back is toward the left edge and the cream belly toward the right edge, and the other side view is its mirror image.",
        "subject": """one of the two bodies of "Feiyi", the drought-omen serpent. There is NO head on this piece.
- SCALES: the back and sides are covered in big ochre-red scales shaped like overlapping roof tiles with painted edge highlights; the belly side is a column of wide cream belly plates with tan edges running the whole length.
- ORNAMENT: three more old-gold ring bands spaced evenly along the body; between the rings, on the back, flat painted mural cloud panels (malachite green, lapis blue and cinnabar with an old-gold outline). The tail tip has one small old-gold cap.""",
    },
    # ───── 首领 ─────
    # 蜃：只建蚌（两扇壳、外套膜、蜃珠）。壳顶的海市和吐出来的假城是游戏里程序化的半透明建筑（海市本来就该是虚的、会晃）。
    # 上壳张开约 35° 画（壳缝宽、上壳只在铰链处连着），游戏里按铰链切开、整块转着开合；蜃珠一根骨头
    "SK_Boss_Shen": {
        "layout": "grid",
        "pose": "POSE: the clam rests flat on the ground on its lower shell, the hinge at the BACK and the open mouth facing FORWARD; the upper shell is lifted open about 35 degrees, so there is a wide open gap all along the front and the sides and the two halves touch ONLY at the hinge. Exactly the same pose in all four views.",
        "subject": """"Shen", the Mirage Lord: a GIANT ANCIENT CLAM about 8 m wide and 4 m tall with its shell open. Draw ONLY the clam — NO city, NO buildings, NO vapour, NO ground, NO salt floor.
- SHELL: two huge deeply ribbed shell halves (a giant bivalve like a cockle), upper and lower, each a wide fan with seven thick radial ribs and a thick wavy scalloped lip. Outer surface: weathered pale sandstone colour painted with faded Dunhuang mural pictures — malachite-green and lapis-blue cloud scrolls, and on the upper shell a cinnabar-robed flying apsara — with old-gold bands along the main ribs and chunky blocky white salt crystal clusters along the lips.
- HINGE: at the back, one thick old-gold hinge knuckle like a fat horizontal cylinder joining the two halves.
- INSIDE: the inside of the upper shell is smooth pearly pink-cream nacre. The lower half holds a thick pale pink-cream fleshy mantle with a fat wavy frilled edge lying along the inside of the lower lip, and in the middle of the mantle sits ONE huge perfectly round pearl as big as a man, flat golden-white.""",
    },
    # 烛龙的头颈：Tripo 没额度了（2026-12-07 insufficient_balance），走本机 Hunyuan3D 2mv 出形 + 四视图投影上色；
    # 一行四视图，头颈立在金箍底座上、脸朝正前方（概念图 SK_Boss_ZhulongHead 当参考）
    "SK_Boss_Zhulong": {
        "pose": "POSE: the head-and-neck piece stands perfectly upright on its flat gold-ring base, the face looking STRAIGHT AHEAD (not turned), the braided beard hanging straight down the front of the neck. Exactly the same pose in all four views; in the side views the face points to the image edge named for that view.",
        "subject": """ONLY THE HEAD AND NECK of "Zhulong", the Torch Dragon of the Classic of Mountains and Seas, as one solid sculpture-like piece about 5 m tall.
- THE NECK: a thick scarlet serpent's neck as tall as the head is long, rising straight up, cut off FLAT at the bottom and wrapped there in one wide old-gold ring band painted with a blue-green cloud scroll (this flat base stands on the ground). Glossy scarlet-red scales on the back and sides, a column of wide cream-gold belly plates down the front.
- THE HEAD: a huge calm ancient HUMAN FACE like a giant cave-temple statue — broad forehead, high cheekbones, a straight nose, closed lips; long straight eyes with heavy lids, HALF OPEN, the visible part of each eye a flat inlaid golden-white area with a crisp edge; a THICK moustache of red scale-strands curving down past the mouth; a long THICK braided beard of red scales hanging straight down the front of the neck, ending in an old-gold bead.
- The face is framed by a hood of big scarlet scales over the top, sides and back of the head; a crest of five short THICK crimson fins runs from the top of the head down the back of the neck.""",
    },
    # 烛龙的身子：一段笔直立着的身子，只拿来展开成贴图（游戏里是程序化的管子，背鳍另做几何）。正面 = 背（红鳞），背面 = 腹（金白腹甲）
    "SK_Boss_ZhulongBody": {
        "pose": "REFERENCE POSE — ONE long straight piece of a colossal serpent's body standing perfectly vertical like a temple column, about 8 m tall and 1.6 m thick, the same thickness from top to bottom, both ends cut off flat. The FRONT view shows its scarlet scaled back; the BACK view shows its cream-gold belly; in the side view facing LEFT the scaled back is toward the left edge and the belly toward the right edge, and the other side view is its mirror image.",
        "subject": """one piece of the body of "Zhulong", the Torch Dragon. There is NO head, NO tail, NO fins, NO crest on this piece.
- SCALES: the back and sides are covered in big glossy scarlet-red scales shaped like overlapping roof tiles with bright orange painted edge highlights; the belly side is a column of wide cream-gold belly plates with tan edges running the whole length.
- ORNAMENT: four wide old-gold ring bands spaced evenly along the body, each painted with a blue-green cloud scroll; nothing else.""",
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


# ───────────── 设计稿用的概念图（2026-12-05 重定的六只精英，docs/ch1-elites-bosses.md） ─────────────
# 用户否掉了负岳（石头人）和楼兰尸将（铠甲干尸）：「没有任何的特色，需要更多的像飞天、年兽、蝎子、跳鼠这种能够一眼记住并且有特色的怪物」。
# 新的六只每只都过得了一句话检验（「一只 ___ 的 ___」）。概念图只给人看、定方向；定了再照它出四视图（sheet 命令带参考图）。
CONCEPT = """Enemy concept art for a colourful stylised roguelike first-person shooter set on the ancient Silk Road near Dunhuang, in a land struck by a supernatural drought.
ONE creature, full body, three-quarter front view, centred, on a plain flat warm light-grey background with only a soft contact shadow. No text, no labels, no UI, no border.

THE CREATURE — {subject}

STYLE: stylised hand-painted game art — chunky readable forms, exaggerated proportions, a strong funny-but-dangerous silhouette that reads from 30 metres away, large clean colour planes with bevelled edges and painted edge highlights, a little cel-shading. Not photoreal, not gritty, not horror.
PALETTE: ochre-red desert sandstone, faded Dunhuang mural pigments (malachite green, cinnabar red, lapis blue), old gold; anything magical glows golden-white like the noon sun.
Everything is thick and solid enough to be built as a real-time 3D model: no thin ribbons, no chains, no fine filigree."""

CONCEPTS: dict[str, str] = {
    # 铁甲将军：《本草纲目》里蜣螂的别名（又叫推丸、推车客）。它把旱魃掉在戈壁上的一团日火当粪球滚成了「日丸」
    "SK_Elite_Scarab": """"General Iron-Armour", a GIANT DUNG BEETLE as big as an ox, shown in the classic dung-beetle pose: walking BACKWARDS, head down near the sand, front legs planted, hind legs up on a huge ball that it pushes.
- THE BALL is a "sun pellet", twice the beetle's height: a crusted sphere of baked ochre sand and rock with a web of glowing golden-white cracks, like a small captured sun.
- THE BEETLE: glossy black-bronze carapace with a lapis-blue and malachite-green iridescent sheen and old-gold edge trim; a broad shovel-shaped head horn like the crest of a general's helmet; the front legs are wide toothed spades; the closed wing cases are engraved like rows of lamellar armour plates; one small round glowing golden-white mark in the middle of its back.
- PERSONALITY: pompous, stubborn, treats the ball as its treasure.""",
    # 载乐驼：唐三彩骆驼载乐俑。和镇墓兽同一座墓里的明器，背上的乐队按拍子放招
    "SK_Elite_BandCamel": """the "Band Camel", a Tang-dynasty SANCAI (three-colour glazed pottery) BACTRIAN CAMEL tomb figurine come alive, about 3 m tall at the head: neck stretched up, head thrown back, mouth wide open braying.
- GLAZE: amber, cream and green running glazes with fine crackle; a few hairline cracks glow golden-white from inside the hollow pottery body.
- ON ITS BACK, across the two humps: an oval platform covered by a thick striped carpet with a border of pearl roundels and short thick tassels, carrying a BAND OF FOUR small pottery musicians in pointed hats sitting back to back — one beats a waist drum, one plays a pipa lute, one blows a short reed pipe, one claps wooden clappers.
- PERSONALITY: haughty and unhurried; the little musicians play on, absorbed in their music.""",
    # 九色鹿：敦煌 257 窟《鹿王本生》。跃起时在原地留下一个扁平的壁画影
    "SK_Elite_NineDeer": """the NINE-COLOURED DEER KING stepped out of the Dunhuang cave mural: an elegant white stag with long slender legs and a long neck, its body marked with large flat patches in nine faded mural pigments (malachite green, cinnabar red, lapis blue, ochre yellow, umber, cream…), painted with the flat outlined look of an old mural.
- Small proud head turned to look back over its shoulder (the famous pose of the mural); antlers like thick short coral branches glowing soft golden-white at the tips; a short tail; dark hooves.
- BEHIND IT stands its "mural shadow": a completely FLAT painted cut-out copy of the same deer, like a piece of the wall painting standing upright, thin as a board.
- PERSONALITY: graceful, aloof, it no longer trusts people.""",
    # 肥遗：《山海经·北山经》「有蛇一首两身，名曰肥遗，见则其国大旱」。头藏在沙下，两条身子像两条蛇
    "SK_Elite_Feiyi": """"Feiyi", the drought-omen serpent of the Classic of Mountains and Seas: ONE HEAD, TWO BODIES.
- A broad flat viper head with heavy brow scales and one round glowing golden-white "sun scale" in the middle of its forehead; mouth slightly open showing two fangs.
- Right behind the short neck the body FORKS into two thick serpent bodies, each as thick as a barrel: ochre-red back scales like roof tiles, old-gold ring bands, cream belly plates; each body ends in its own blunt tail.
- The two bodies arch out of the desert sand in two separate big loops, as if they were two different snakes, with the single head rising between them.
- PERSONALITY: sly and greedy, it likes to encircle its prey.""",
    # 颙：《山海经·南山经》「其状如枭，人面四目而有耳，其名曰颙，其鸣自号也，见则天下大旱」。被它盯着就渴
    "SK_Elite_Yong": """"Yong", the drought-omen owl of the Classic of Mountains and Seas: a huge round fluffy OWL about 2 m tall with a HUMAN FACE and FOUR EYES, perched on the broken top of a small sandstone stupa.
- The face is flat and pale like a white opera mask: long thin eyebrows, a small closed human mouth, and two pairs of eyes stacked one above the other — the upper pair wide open and glowing golden-white, the lower pair half closed.
- Feather tufts shaped like two human ears; sand-coloured plumage in big chunky feather clumps with malachite-green and cinnabar-red edging; short thick wings folded; huge dark talons gripping the stone.
- Its head is tilted eerily far to one side.
- PERSONALITY: silent, patient, it stares.""",
    # 贡鸵：唐代西域进贡的鸵鸟（乾陵有鸵鸟石刻）。从贡队里跑丢了，一直在跑，吓急了把头埋进沙里
    "SK_Elite_Ostrich": """the "Tribute Ostrich", a runaway royal tribute bird of the Silk Road: a big comical-but-fierce OSTRICH about 2.8 m tall, caught mid-stride at a full run.
- Long bare pink-grey neck, small head with huge eyelashes and a furious stare, beak open; a big round body of black and white plumage in chunky feather clumps, small stubby wings held out for balance; very thick powerful scaly legs with big two-toed feet.
- It still wears the remains of its tribute harness: a wide old-gold breast collar with thick cinnabar-red tassel knots, a small lacquered saddle with two sealed tribute jars and a rolled carpet strapped on, and a broken golden ring around the base of its neck.
- PERSONALITY: panicky, proud and short-tempered.""",
    # ───── 第一章关底首领（docs/ch1-elites-bosses.md「首领」：旱魃 / 蜃 / 烛龙三选一） ─────
    # 蜃（海市主）：壳上驮着一座海市蜃楼的巨蚌。壳合着刀枪不入，吐蜃气造假城、造自己的幻影；壳张开时打蜃珠。场地是干涸的盐湖
    "SK_Boss_Shen": """BOSS — "Shen", the Mirage Lord: a GIANT ANCIENT CLAM about 8 m wide, resting half sunk in the cracked white salt crust of a dried-up salt lake.
- THE SHELL: two huge deeply ribbed shell halves like weathered pale sandstone, crusted with white salt crystals, old-gold bands running along the ribs, faded malachite-green and lapis-blue mural paint in the grooves; the hinge at the back is a thick old-gold knuckle.
- ON TOP OF THE UPPER SHELL stands a small MIRAGE CITY: a tight cluster of miniature Silk-Road buildings — a gate tower, a little pagoda, crenellated walls, two domed roofs — all made of translucent shimmering golden-white haze like a heat mirage, faintly doubled as if wavering.
- The shell is OPEN a crack: inside, a pale pink-cream fleshy mantle with a thick frilly edge, and in the middle a huge round glowing golden-white PEARL as big as a man.
- Thick soft plumes of shimmering pearly mirage vapour roll out of the gap and pool on the salt.
- PERSONALITY: ancient, patient and deceitful — it shows you what you want to see.""",
    # 烛龙：《山海经·大荒北经》「人面蛇身而赤……其瞑乃晦，其视乃明」。睁眼是白昼、闭眼是黑夜。场地是章尾山下的盐碛，竖着石柱。
    # 第一版画了「衔烛」，嘴里那根蜡烛看着像叼着雪茄，去掉了：光从眼睛里出来（招式本来就是睁眼 / 闭眼）
    "SK_Boss_Zhulong": """BOSS — "Zhulong", the Torch Dragon of the Classic of Mountains and Seas: a colossal SCARLET SERPENT with a HUMAN FACE, its upper body rearing about 10 m tall out of a coil wrapped around a weathered sandstone pillar on a white salt flat.
- THE FACE: a huge, calm, ancient human face like a giant cave-temple statue — high cheekbones, a long thin moustache and a long braided beard of red scales, lips closed; NOTHING in its mouth (no candle, no torch, no pipe).
- THE EYES are the light of the world: long straight eyes, the heavy lids half open, and through the gap they blaze golden-white like the noon sun, casting light rays forward.
- THE BODY: as thick as a temple column, glossy scarlet-red scales, a darker crimson ridge of short thick fins down the back, cream-gold belly plates, old-gold ring bands every few metres; no legs, no horns, no wings.
- PERSONALITY: vast, slow and indifferent — when it opens its eyes it is day, when it closes them it is night.""",
    # 烛龙的头颈：Tripo 多视图建模被套餐拒了（2026-12-07），头颈走单图建模——这一张就是建模的输入：只画头和一截脖子（身子游戏里程序化），
    # 正面略偏、看得到脸和脖子的侧面；脸是石窟大像那种静穆的人脸，眼睛的光画成平镶的金白色块（游戏里走发光壳）
    "SK_Boss_ZhulongHead": """ONLY THE HEAD AND NECK of "Zhulong", the Torch Dragon of the Classic of Mountains and Seas, as one solid sculpture-like piece standing upright on its cut base.
- THE NECK: a thick scarlet serpent's neck about as tall as the head is long, rising straight up from the bottom, cut off FLAT at the bottom and wrapped there in one wide old-gold ring band (this flat gold-banded base stands on the ground). Glossy scarlet-red scales on the back and sides, a column of wide cream-gold belly plates down the front.
- THE HEAD: a huge calm ancient HUMAN FACE like a giant cave-temple statue — broad forehead, high cheekbones, a straight nose, closed lips; long straight eyes with heavy lids, HALF OPEN, the visible part of each eye a flat inlaid golden-white area with a crisp edge (no glow haze); a long thin moustache of red scale-strands curving down past the mouth; a long THICK braided beard of red scales hanging down the front of the neck, ending in an old-gold bead above the gold ring.
- The face is framed by a hood of scarlet scales over the top and sides of the head; a crest of five short THICK crimson fins runs from the top of the head down the back of the neck.
- No body, no coil, no pillar, no ground, no smoke, no light rays. Three-quarter front view, the face turned slightly to the left.""",
}


def concept(asset: str, variant: int, refs: list[Path] | None = None) -> None:
    _env()
    from lib import openai_image

    prompt = CONCEPT.format(subject=CONCEPTS[asset])
    raw = HERE / "sheets_raw"
    raw.mkdir(exist_ok=True)
    if refs:
        data, info = openai_image.edit(prompt, refs, model="gpt-image-2.6-sunburst", size="1536x1024", quality="high", background="opaque")
    else:
        data, info = openai_image.generate(prompt, model="gpt-image-2.6-sunburst", size="1536x1024", quality="high", background="opaque")
    dst = raw / f"{asset}_concept_v{variant}.png"
    dst.write_bytes(data)
    (raw / f"{asset}_concept_v{variant}.txt").write_text(prompt, encoding="utf-8")
    print(dst, len(data), info.get("seconds"), "s")


def sheet(asset: str, variant: int, refs: list[Path] | None = None) -> None:
    _env()
    from lib import openai_image

    spec = ELITES[asset]
    prompt = VIEWS.format(layout=GRID if spec.get("layout") == "grid" else ROW, pose=spec["pose"], subject=spec["subject"])
    if spec.get("asymmetric"):
        # 抱着乐器的人左右不对称（琵琶斜抱、筚篥伸在前面）：去掉「左右对称」那句
        prompt = prompt.replace(" The creature is perfectly symmetric left / right.", "")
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
    parts = figs.figures(src, ELITES[asset].get("layout", "row"))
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
    elif cmd == "concept":
        concept(asset, int(sys.argv[3]) if len(sys.argv) > 3 else 1, [Path(p) for p in sys.argv[4:]])
    else:
        raise SystemExit(__doc__)
