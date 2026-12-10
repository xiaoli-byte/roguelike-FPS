"""后三章场景重做 v4 概念图排版：raw/<名字>_<版本>.png → final/*.jpg（带中文说明）。

出四种：
  final/ch2_overview.jpg   每章一张总览：左边全章剖面，右边五张图的主视觉 + 这一章的故事
  final/2-1.jpg            每张图一页：主视觉 + 三联（三个区；首领图是「打的时候 / 打完」），各带说明
  final/ch2_world.jpg      全章剖面单张
  final/ch2_micro.jpg      全章八处小景，每处一句

用法（仓库根目录）：python docs/art/concepts/scenes-v4/tools/make_sheets.py v1
某张图要用别的版本：--pick 2-1=v2 3-3z=v3
"""
from __future__ import annotations

import argparse
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent.parent
BG = (18, 18, 22)
BAR = (26, 26, 31)
TITLE = (242, 233, 214)
TEXT = (200, 200, 208)
DIM = (150, 150, 160)

# 章 → (章名, 一句话, 故事（总览右下角那一格）, 线, 剖面从上到下)
CHAPTERS: dict[int, tuple[str, str, list[str], str, str]] = {
    2: ('第二章 · 北冥冻海', '风暴最大的那一刻，整片海冻住了。', [
        '昆仑的贡船队横渡北冥，去送四盏灵火的「火账」。走到海心撞上风暴，风暴最大的那一刻，霜火从海底涌上来，一口气的工夫整片海冻住了：浪、船、雨，连闪电都冻成了一棵通天的白树。',
        '玩家做的事是把那一刻放开。每打完一处，那里停住的事接着做完；章末鲲化成鹏撞穿冰海，整场风暴接着下完，然后放晴。',
    ], '线 · 那头母鲸：她冲出海面的那一瞬冻住了。每张图都会从另一个方向再看见她一次，章末她落回海里，幼鲸迎上去。',
        '从上到下：风暴云和冻住的闪电 → 冻浪（2-1）→ 冰层里翻了身的冰山（2-A）→ 冰下的海床和鲸落（2-2）→ 冻住的大漩涡（2-3）→ 涡底的鲲（2-4）'),
    3: ('第三章 · 鼎中不夜城', '一尊盖着盖子的巨鼎里，全城在过同一个上元夜，过了三千遍。', [
        '祝融的铸城建在一尊山那么大的鼎里。每六十年的上元夜是开炉节，子时一到拉开鼎盖。今年演到最热闹的时候邪火涌上来：灯油不干，炮仗不哑，戏唱不完，子时一直没到。',
        '外头才过了半年，城里把同一夜过了三千遍，人熬没了，衣裳、面具和傀儡还照着那一夜演。玩家做的事是散场：每打完一处，那里的灯一片片灭掉。最后拉开鼎盖。',
    ], '线 · 打更人：全城只有他还在走，每一夜都想把子时敲出来。梆子声总在前面一条街；最后在炉心找到他的灯笼，我们替他拉链子。',
        '从上到下：挂满灯的鼎盖 → 鼎耳是城门 → 鼎腹里的城：灯河和鳌山（3-1）、走马灯（3-2）、戏台（3-3）→ 鼎壁里的铸神井（3-A）→ 吊着的小鼎和炉心（3-4）→ 鼎足间的火'),
    4: ('第四章 · 雷泽夔鼓', '最后一章在一面山那么大的鼓上打。它从里面裂开了。', [
        '黄帝以夔皮为鼓，声闻五百里。鼓有一座山那么大，立在云上的雷泽里，四只跪着的漆虎驮着。守鼓人住在鼓肚子里，一代一代补鼓，鼓面上每块补丁是一代人。',
        '夔的雷魂一直关在鼓里。最后一个守鼓人是个阿婆，她听出每一声鼓底下都压着一声叫。鼓是从里面裂的，可最后那几针是她从外面拆的。整个游戏的祸，起自一次心软。',
    ], '线 · 阿婆的针脚：越新的补丁越小、针脚越歪。她的骨针、绳结很密的绳梯、够不着的地方，四张图上都有；最后鼯照着她留下的图敲响新鼓。',
        '从上到下：雷暴 → 鼓面和裂口（4-1）→ 鼓帮外的大绳（4-2）→ 鼓肚子里的悬村（4-3）→ 驮鼓的四只漆虎（4-A）→ 雷泽的水面（4-4）→ 云海'),
}

# 图 → (章, 图名, 一眼, 玩家会怎么说, 三联的三格 [(名字, 一句)])
MAPS: dict[str, tuple[int, str, str, str, list[tuple[str, str]]]] = {
    '2-1': (2, '2-1 浪谷', '十层楼高的浪冻成半透明的墙，浪里悬着整条船。', '就是那张在冻住的巨浪中间走的图，船都冻在浪里头。', [
        ('倾货谷', '商船在浪里裂成两半，货泼出来冻在半空搭成一道拱；一锅鱼汤冻成一道弧。'),
        ('浪管', '卷浪冻成的冰隧道，壁里的鱼群像一条银河；旋龟在管子里来回弹。'),
        ('「不系」的甲板', '旗舰冻在最高的浪尖上。青鸟带着账匣悬在上空，打完它才把那一下翅膀扇完。')]),
    '2-2': (2, '2-2 冰天', '头顶是透光的冰，船底和一条鲸尾垂下来；海床上一副鲸骨像大殿。', '在冰面底下那张，海底，有一副巨大的鲸鱼骨头。', [
        ('半沉的贡船 · 货舱', '先竖着穿过一条卡在冰里的船。驮碑的旋龟卡在舱门里。'),
        ('锚林', '几十条锚链从冰天垂到海床。裂纹发亮的锚和压舱石可以打下来砸怪。'),
        ('珠田', '鲛人养珠的地方，珊瑚架上晾着鲛绡，水母装在罐里当灯；最大的那只蚌是空的。')]),
    '2-3': (2, '2-3 归墟', '四百米宽的漩涡冻住了，内壁嵌着一圈圈的船，越往下船越老。', '那个冻住的大漩涡，绕着圈往下走，最底下那面墙是活的。', [
        ('灯还亮着的船', '今年的贡船斜插在涡壁上，甲板是斜的战场；一桌棋冻在斜着的棋盘上没滑下去。'),
        ('桅杆桥', '三条船的桅杆接起来横穿漩涡。对面壁上的怪隔着深渊打你。'),
        ('信墙', '冰里冻着成千上万的竹筒信，卡着鲛珠的发着光。海上丢的东西最后都到这儿。')]),
    '2-A': (2, '2-A 海若宫', '翻了身的冰山里，人在球形的大气泡之间走；冰窗里是倒挂着上朝的满朝文武。', '在冰山里面，房间全是圆的气泡，从冰窗里能看见外面倒挂着一群鱼大臣。', [
        ('朝堂泡', '倒过来的屋脊像船一样搁在地上，立灯从地上往上长。最大的冰窗正对着空着的宝座。'),
        ('库房泡', '珊瑚树和斗大的珠子。珠子一打就滚。'),
        ('大泡', '门楼从顶上倒垂下来像钟乳，脚下是一片净冰，冰下有鲸的影子。')]),
    '2-4': (2, '2-4 北冥冰台 · 鲲鹏', '漩涡最底下，脚下的冰是透明的，下面一只眼睛睁开了。', '最后那个 Boss，你一直站在它眼睛上。', [
        ('打的时候', '鲲从冰窟里探出来砸环台。'),
        ('化鹏', '它顺着漩涡冲上去，涡壁开始转。'),
        ('打完 · 解冻', '十层楼高的浪落回海里，雨接着下完，母鲸带着幼鲸游走，放晴。')]),
    '3-1': (3, '3-1 灯河', '一条漂满河灯的河，尽头一座十万盏灯扎成的鳌山。', '有条全是河灯的河，怪坐着灯船漂过来，最后爬一座用灯扎的山。', [
        ('鼎耳门', '巨鼎的耳朵就是城门。一进城先把整座灯海看个够。'),
        ('猜谜桥', '梁上挂满灯谜。怪坐灯船来，靠岸之前打灭船头的灯，船就沉。'),
        ('夜市街', '七个摊子就是七个货位。别的摊主的空衣裳都还坐在自己摊后。')]),
    '3-2': (3, '3-2 走马灯', '八十米高的纸屏绕着你转，剪出来的千军万马把影子扫过整条街。', '整张图是一盏走马灯，你在灯里面，墙在转，影子里会走出怪来。', [
        ('外环 · 出征', '屏上是行军的队伍。影子扫到哪儿，哪儿出怪。灯匠的梯子还靠在屏上。'),
        ('内环 · 蒙鼓', '屏上是一张皮被绷上鼓架：这盏灯演的是这面鼓的来历。那一格被人用墨涂掉过。'),
        ('灯芯', '正中的热气柱，头顶的纸叶轮带着整盏灯转。')]),
    '3-3': (3, '3-3 戏台', '万盏灯下一座大戏台，台下坐满空衣裳；每打完一折，整台布景翻过去。', '在戏台上打，底下坐着一堆没有人的衣服在看，打完一波舞台自己换布景。', [
        ('化妆间', '墙上一百张傩面，有几张转过来看你。魔将的卸妆油没动过：他一直没卸妆。'),
        ('台底机关层', '绞盘、配重石、活板门。提词人的本子翻在最后一页。'),
        ('第三折 · 取火', '布景换成地府。那句没唱出来的词，他倒下之前唱出来了。')]),
    '3-A': (3, '3-A 铁花', '一口深井里，铁水泼上天，金色的火雨一阵阵落满整口井。', '往井底下走，头上一直在下铁水打出来的金雨，得躲在棚子底下。', [
        ('风箱廊', '两人高的风箱一鼓一瘪：掩体在喘气。'),
        ('范库', '这座城铸过的每一样东西的石范。最里面一格是空的：鼓钉，待铸。'),
        ('井底 · 出铁口', '地上放铁水的沟像一张网。沟的尽头一只铸到一半的小铁牛，是给孩子的。')]),
    '3-4': (3, '3-4 炉心 · 火麒麟', '鼎肚子正中吊着一口小鼎，像一轮假太阳。链子底下搁着一盏还亮着的灯笼。', '打完把鼎盖拉开，全城的灯一下全灭了，然后看见星星。', [
        ('吊鼎落地', '砸碎的小鼎里是那根兽骨鼓槌。'),
        ('开盖', '鼎盖滑开一道月牙，月牙里是真的夜空。'),
        ('子时到了', '全城的灯一起灭了。三千夜以来第一次看见星星。只有打更人的灯笼还亮着。')]),
    '4-1': (4, '4-1 鼓面', '兽皮绷成的平原，天边一圈塔那么高的铜钉；雷一响，满地黑沙跳成花纹。', '地是一张鼓皮，一打雷沙子就自己变图案，得站在沙线上。', [
        ('风撕的补丁', '没缝牢的皮角像帆一样一起一落：掩体跟着风走。'),
        ('水沤的补丁', '鼓面塌下去积了水，皮泡软了，长出芦苇。雷响时要上干的地方。'),
        ('裂口', '口沿的皮是往外翻的。两边一排针眼，线是齐齐剪断的，不是崩断的。')]),
    '4-2': (4, '4-2 鼓索', '一面红漆的崖，之字形绷着桥那么粗的大绳，脚下是云海。', '挂在鼓外面那张，踩着大绳往下走，底下全是云，绳子上还会过电。', [
        ('大楔', '调音的木楔有一个院子大。大木槌的柄上缠着几十层防滑的布。'),
        ('漆画廊', '画匠的脚手架，上下三层都能打。画上夔的眼睛被重描过，描的人手抖。'),
        ('铺首', '虎面衔着的大铜环是悬空的战场。虎的一只眼睛重新点了金，另一只她够不着。')]),
    '4-3': (4, '4-3 鼓腔', '木头穹窿里一片黑，一道裂缝把光劈下来，照着吊在半空的一村空屋。', '鼓里面有个村子吊在半空，墙上全是抓痕，是关在里面那个东西抓的。', [
        ('门厅', '住在鼓里人人要戴耳罩。一面墙的耳罩，大大小小，一人一副。'),
        ('调音钟廊', '打钟能震晕附近的怪。最小的那口系着红绳，是给孩子学的。'),
        ('阿婆的屋', '修鼓簿最后一页：「它不是坏了，它是不想再响了。」旁边一张不用皮的鼓的图。')]),
    '4-A': (4, '4-A 虎座', '镜子一样的浅水，四条山那么粗的漆虎腿，鼓的肚子遮住了天。', '在鼓底下那张，水像镜子，四根柱子其实是四只老虎的腿。', [
        ('前爪', '四根虎趾像四道拱，趾缝是窄巷。铜包的趾甲有一只只包了一半。'),
        ('后爪 · 锁链', '鼓和虎的脚踝之间锁着铜链，链环比人高。链上挂着一把钥匙，没有锁。'),
        ('鼓脐', '音孔正下方，鼓声最响的地方。掉下来的鼓钉帽漂在水上像铜的荷叶。')]),
    '4-4': (4, '4-4 雷泽 · 雷泽雷神', '鼓的影子底下一面水，裂口漏下的光像日晷的针。', '最后在鼓底下打雷神，打完敲了一面新鼓，天亮了。', [
        ('打的时候', '那道光每隔一阵扫过水面一次。雷神盘在虎腿上。'),
        ('新鼓', '照阿婆的图做的，蒙的不是皮。鼯敲了一下，大鼓很轻地应了一声。'),
        ('灵火破晓', '鼓皮被照透了，像一盏点着的灯。鼓沿上一只一条腿的兽站了一会儿，走了。')]),
}

# 图 → (档, 实机怎么做)：docs/level-design/scenes-v4/feasibility.md 的摘要。概念图是画，实机做不到它的细节量，要搭的是这一句
FEAS: dict[str, tuple[str, str]] = {
    '2-1': ('乙', '浪墙是不透明的渐变曲面，浪里的船只是一张深色剪影；旗舰和小船是真模型。'),
    '2-2': ('甲', '冰天是一张发光的大贴图，鲸骨是一排程序化的弯肋，光柱用现成的。'),
    '2-3': ('乙', '脚下这一圈的船是真模型，对面和下面几圈全是剪影；深处全黑。'),
    '2-A': ('丙', '设计改过：冰不透，只透出倒悬屋顶的暗影；满朝文武是冰窗里的一幅画。'),
    '2-4': ('甲', '眼睛是地面上一张会动的贴图。解冻不做动画，白闪一下换天换海。'),
    '3-1': ('乙', '城是黑的，只有打仗的桥和码头是真房子；灯是几千个发光小片；鳌山是简单山形贴满灯点。'),
    '3-2': ('甲', '一个大圆筒贴镂空贴图绕轴转，影子是跟着转的投影贴图。'),
    '3-3': ('乙', '布景片就是平的画；观众近处两三百件，远处只剩一排排灯点。'),
    '3-A': ('甲', '火雨是粒子；井是圆筒加几圈环廊。'),
    '3-4': ('甲', '一口发光的鼎、几根链子、泛光。开盖是头顶一块圆板平移。'),
    '4-1': ('甲', '一张平地，沙纹是预先算好的十几张图，铜钉一件绕一圈。'),
    '4-2': ('乙', '鼓帮是一面墙贴一张漆画，能走的是绳上的木板道和木楔平台，摆设减到每处两三件。'),
    '4-3': ('甲', '黑替我们省细节：一道光、五六间吊脚屋、墙上的爪痕是贴图。'),
    '4-A': ('甲', '四根大柱、四只爪、一个红色大穹面、镜面水。'),
    '4-4': ('甲', '4-A 的东西加一束会平移的光。'),
}
TIER = {'甲': (150, 200, 150), '乙': (226, 190, 110), '丙': (232, 140, 120)}
TIER_NOTE = {'甲': '实机 · 甲档（照现在的管线能搭）', '乙': '实机 · 乙档（能搭，画面要降级）', '丙': '实机 · 丙档（照画搭不出来，设计改了）'}

# 章 → 八处小景（顺序同提示词：上排左到右，下排左到右）
MICRO: dict[int, list[str]] = {
    2: ['厨子泼出去的一锅鱼汤，冻成一道弧', '两只手隔着一拃。打完这一处，握住了', '斜着的茶杯，茶冻成一个尖', '一桌没下完的棋，冻在斜着的棋盘上',
        '驮碑的旋龟卡在舱门里', '竹筒信，里面卡着一颗鲛珠', '接雨的木盆，水柱冻成柱子连到天上', '井沿上的蛙，冻在叫的半声里'],
    3: ['煮了三千夜的一锅元宵，还是生的', '兔儿灯的拉绳绷着，另一头没有人', '打更人歇脚的地方：灯笼底下一圈油渍', '剪坏的纸马也活了，是瘸的，跟着你走',
        '小孩的空衣裳坐在大人的衣裳膝上', '打铁花戴的葫芦瓢，一人一只，有一只小号的', '铸到一半的小铁牛，是给孩子的', '魔将镜台前的卸妆油，没动过'],
    4: ['骨针立在鼓面上像一座碑', '顶针有一间屋大', '住在鼓里要戴耳罩，一人一副', '铜钉上刻的身高线，最后一道很矮',
        '阿婆的绳梯，绳结打得很密', '最小的调音钟系着红绳，给孩子学的', '修鼓簿，和一张不用皮的鼓的图', '最后那几针，是齐齐剪断的'],
}


def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    d = Path('C:/Windows/Fonts')
    for name in (['msyhbd.ttc'] if bold else []) + ['msyh.ttc', 'simhei.ttf']:
        if (d / name).exists():
            return ImageFont.truetype(str(d / name), size)
    return ImageFont.load_default()


def wrap(text: str, f: ImageFont.FreeTypeFont, width: int) -> list[str]:
    """按像素宽度折行（中文逐字折；行首不放标点）"""
    lines, cur = [], ''
    for ch in text:
        if f.getlength(cur + ch) > width and cur:
            if ch in '，。、；：！？」』）':
                cur += ch
                lines.append(cur)
                cur = ''
                continue
            lines.append(cur)
            cur = ''
        cur += ch
    if cur:
        lines.append(cur)
    return lines


def draw_block(d: ImageDraw.ImageDraw, x: int, y: int, width: int, parts: list[tuple[str, int, bool, tuple[int, int, int]]], gap: int = 8) -> int:
    """一段段往下写：(文字, 字号, 粗体, 颜色)；返回写完后的 y"""
    for text, size, bold, color in parts:
        f = font(size, bold)
        for line in wrap(text, f, width):
            d.text((x, y), line, font=f, fill=color)
            y += round(size * 1.38)
        y += gap
    return y


def block_height(width: int, parts: list[tuple[str, int, bool, tuple[int, int, int]]], gap: int = 8) -> int:
    return draw_block(ImageDraw.Draw(Image.new('RGB', (8, 8))), 0, 0, width, parts, gap)


def fit(img: Image.Image, width: int) -> Image.Image:
    img = img.convert('RGB')
    return img.resize((width, round(img.height * width / img.width)), Image.LANCZOS)


def stack(pieces: list[Image.Image], width: int) -> Image.Image:
    out = Image.new('RGB', (width, sum(p.height for p in pieces)), BG)
    y = 0
    for p in pieces:
        out.paste(p, (0, y))
        y += p.height
    return out


def bar(width: int, parts: list[tuple[str, int, bool, tuple[int, int, int]]], pad: int = 24) -> Image.Image:
    h = block_height(width - pad * 2, parts) + pad * 2 - 8
    b = Image.new('RGB', (width, h), BAR)
    draw_block(ImageDraw.Draw(b), pad, pad - 4, width - pad * 2, parts)
    return b


def columns(width: int, cells: list[list[tuple[str, int, bool, tuple[int, int, int]]]], pad: int = 20) -> Image.Image:
    cw = width // len(cells)
    h = max(block_height(cw - pad * 2, c, 4) for c in cells) + pad * 2 - 4
    b = Image.new('RGB', (width, h), BAR)
    d = ImageDraw.Draw(b)
    for i, c in enumerate(cells):
        draw_block(d, i * cw + pad, pad - 4, cw - pad * 2, c, 4)
    return b


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('version')
    ap.add_argument('--pick', nargs='*', default=[])
    a = ap.parse_args()
    pick = dict(p.split('=') for p in a.pick)
    final = HERE / 'final'
    final.mkdir(exist_ok=True)

    def raw(name: str) -> Image.Image | None:
        src = HERE / 'raw' / f'{name}_{pick.get(name, a.version)}.png'
        if not src.exists():
            print(f'缺 {src.name}')
            return None
        return Image.open(src)

    W = 1536
    keys: dict[str, Image.Image] = {}
    # 每张图一页
    for m, (ch, title, look, say, zones) in MAPS.items():
        key, tri = raw(m), raw(m + 'z')
        if key is None:
            continue
        keys[m] = key
        tier, how = FEAS[m]
        pieces = [fit(key, W), bar(W, [(title, 40, True, TITLE), (look, 28, False, TEXT), (f'玩家会怎么说：「{say}」', 24, False, DIM),
                                       (f'{TIER_NOTE[tier]}：{how}', 24, False, TIER[tier])])]
        if tri is not None:
            pieces += [fit(tri, W), columns(W, [[(n, 28, True, TITLE), (s, 22, False, TEXT)] for n, s in zones])]
        stack(pieces, W).save(final / f'{m}.jpg', quality=88)
        print(f'final/{m}.jpg')

    for ch, (name, line, story, thread, layers) in CHAPTERS.items():
        # 全章剖面
        world = raw(f'ch{ch}_world')
        if world is not None:
            stack([fit(world, 1024), bar(1024, [(name, 36, True, TITLE), (line, 26, False, TEXT), (layers, 20, False, DIM)])], 1024).save(final / f'ch{ch}_world.jpg', quality=88)
            print(f'final/ch{ch}_world.jpg')
        # 八处小景：上下两排各配一行说明
        micro = raw(f'ch{ch}_micro')
        if micro is not None:
            mi = fit(micro, W)
            half = mi.height // 2
            cap = lambda items: columns(W, [[(t, 22, False, TEXT)] for t in items], 16)
            stack([bar(W, [(f'{name}　·　八处小景：都是停在半截的一件事', 34, True, TITLE)]), mi.crop((0, 0, W, half)), cap(MICRO[ch][:4]),
                   mi.crop((0, half, W, mi.height)), cap(MICRO[ch][4:])], W).save(final / f'ch{ch}_micro.jpg', quality=88)
            print(f'final/ch{ch}_micro.jpg')
        # 总览：左剖面，右 2 × 3（五张主视觉 + 一格故事）
        ms = [m for m, v in MAPS.items() if v[0] == ch and m in keys]
        if world is None or not ms:
            continue
        tw = 900
        tiles = []
        for m in ms:
            _, title, look, _, _ = MAPS[m]
            tier, how = FEAS[m]
            tiles.append(stack([fit(keys[m], tw), bar(tw, [(title, 30, True, TITLE), (look, 21, False, TEXT), (f'实机{tier}档：{how}', 19, False, TIER[tier])], 18)], tw))
        th = max(t.height for t in tiles)
        text = Image.new('RGB', (tw, th), BG)
        note = '这些是概念图，是画。实机做不到画里的细节量，能保住的是大形、剪影、配色和光；每张图下面那行带颜色的字，是实机真正要搭的样子（甲：现在就能搭；乙：要降级；丙：设计改了）。'
        draw_block(ImageDraw.Draw(text), 36, 36, tw - 72, [(s, 24, False, TEXT) for s in story] + [(thread, 24, False, TITLE), (note, 21, False, TIER['乙'])], 16)
        tiles.append(text)
        rows = 3
        H = th * rows
        wimg = world.convert('RGB')
        ww = round(wimg.width * H / wimg.height)
        wimg = wimg.resize((ww, H), Image.LANCZOS)
        head = bar(ww + tw * 2, [(name, 56, True, TITLE), (line, 34, False, TEXT)], 32)
        sheet = Image.new('RGB', (ww + tw * 2, head.height + H), BG)
        sheet.paste(head, (0, 0))
        sheet.paste(wimg, (0, head.height))
        for i, t in enumerate(tiles):
            sheet.paste(t, (ww + (i % 2) * tw, head.height + (i // 2) * th))
        sheet.save(final / f'ch{ch}_overview.jpg', quality=86)
        print(f'final/ch{ch}_overview.jpg')


if __name__ == '__main__':
    main()
