"""后三章十五张图的骨架平面图（示意，不按比例）：final/plan_<图>.jpg + 每章一张 final/ch<N>_plans.jpg。

画的是 docs/level-design/scenes-v4/roguelike.md 第九节：槽位怎么排、哪间是定房、哪间是抽的、哪里分岔、裂缝开在哪。
纯程序画（PIL），不出图。用法（仓库根目录）：python docs/art/concepts/scenes-v4/tools/make_plans.py
"""
from __future__ import annotations

import math
import sys
from pathlib import Path

from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parent))
from make_sheets import draw_block, font  # noqa: E402

HERE = Path(__file__).resolve().parent.parent
W, H = 1600, 900
BG = (20, 21, 26)
PANEL = (28, 29, 35)
INK = (236, 230, 214)
DIM = (150, 152, 164)
FAINT = (58, 62, 74)
PATH = (188, 190, 200)
GOLD = (236, 190, 70)
KIND = {
    'start': ((84, 100, 118), '起点'),
    'draw': ((176, 84, 62), '战斗房（抽）'),
    'fixed': ((214, 142, 58), '定房（每局都有）'),
    'supply': ((72, 140, 104), '补给'),
    'elite': ((138, 42, 58), '精英 / 领主 / 首领'),
    'exit': ((54, 146, 164), '出口'),
}

Pt = tuple[float, float]


def polar(c: Pt, r: float, deg: float) -> Pt:
    return (c[0] + r * math.cos(math.radians(deg)), c[1] + r * math.sin(math.radians(deg)))


def text_center(d: ImageDraw.ImageDraw, at: Pt, lines: list[tuple[str, int, bool]], fill=INK) -> None:
    hs = [round(s * 1.3) for _, s, _ in lines]
    y = at[1] - sum(hs) / 2
    for (t, s, b), h in zip(lines, hs):
        f = font(s, b)
        w = f.getlength(t)
        # 字压在线上时垫一层底
        d.text((at[0] - w / 2, y), t, font=f, fill=fill, stroke_width=3, stroke_fill=(16, 16, 20))
        y += h


def arrow(d: ImageDraw.ImageDraw, a: Pt, b: Pt, dashed: bool = False) -> None:
    n = max(1, int(math.hypot(b[0] - a[0], b[1] - a[1]) // 16))
    if dashed:
        for i in range(0, n, 2):
            p = (a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n)
            q = (a[0] + (b[0] - a[0]) * (i + 1) / n, a[1] + (b[1] - a[1]) * (i + 1) / n)
            d.line([p, q], fill=PATH, width=5)
    else:
        d.line([a, b], fill=PATH, width=7)
    m = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
    ang = math.atan2(b[1] - a[1], b[0] - a[0])
    tip = (m[0] + 11 * math.cos(ang), m[1] + 11 * math.sin(ang))
    l = (m[0] + 11 * math.cos(ang + 2.5), m[1] + 11 * math.sin(ang + 2.5))
    r = (m[0] + 11 * math.cos(ang - 2.5), m[1] + 11 * math.sin(ang - 2.5))
    d.polygon([tip, l, r], fill=BG, outline=PATH)


def rift(d: ImageDraw.ImageDraw, at: Pt) -> None:
    x, y = at
    d.polygon([(x, y - 15), (x + 12, y), (x, y + 15), (x - 12, y)], fill=GOLD, outline=(60, 44, 10))


class Plan:
    """一张图：背景提示（faint）→ 过道 → 房间 → 裂缝 → 右栏文字"""

    def __init__(self, title: str, skeleton: str, line: str):
        self.title, self.skeleton, self.line = title, skeleton, line
        self.back: list = []
        self.edges: list = []
        self.nodes: list = []
        self.rifts: list[Pt] = []
        self.side: list[tuple[str, list[str]]] = []
        self.at: dict[str, Pt] = {}

    # 房间
    def rect(self, k, kind, name, sub, x, y, w, h):
        self.nodes.append(('rect', kind, name, sub, (x, y, w, h))); self.at[k] = (x, y); return self

    def circle(self, k, kind, name, sub, x, y, r):
        self.nodes.append(('circle', kind, name, sub, (x, y, r))); self.at[k] = (x, y); return self

    def bar(self, k, kind, name, sub, a: Pt, b: Pt, width=40):
        self.nodes.append(('bar', kind, name, sub, (a, b, width))); self.at[k + '0'], self.at[k + '1'] = a, b; return self

    def arc(self, k, kind, name, sub, c: Pt, r, a0, a1, width=64):
        self.nodes.append(('arc', kind, name, sub, (c, r, a0, a1, width)))
        self.at[k + '0'], self.at[k + '1'] = polar(c, r, a0), polar(c, r, a1); return self

    def go(self, *keys, dashed=False, label=''):
        for a, b in zip(keys, keys[1:]):
            self.edges.append((a, b, dashed, label))
        return self

    def draw(self) -> Image.Image:
        im = Image.new('RGB', (W, H), BG)
        d = ImageDraw.Draw(im)
        d.rectangle([1090, 0, W, H], fill=PANEL)
        d.text((40, 26), self.title, font=font(40, True), fill=INK)
        d.text((40 + font(40, True).getlength(self.title) + 24, 38), f'骨架：{self.skeleton}', font=font(28, True), fill=GOLD)
        for b in self.back:
            if b[0] == 'circle':
                _, c, r, wd = b
                d.ellipse([c[0] - r, c[1] - r, c[0] + r, c[1] + r], outline=FAINT, width=wd)
            elif b[0] == 'line':
                d.line(b[1], fill=FAINT, width=b[2], joint='curve')
            elif b[0] == 'poly':
                d.polygon(b[1], fill=b[2], outline=FAINT)
            elif b[0] == 'text':
                d.text(b[1], b[2], font=font(18), fill=(104, 108, 124))
        pt = lambda k: self.at[k] if isinstance(k, str) else k
        for a, b, dashed, _ in self.edges:
            arrow(d, pt(a), pt(b), dashed)
        for shape, kind, name, sub, g in self.nodes:
            col = KIND[kind][0]
            if shape == 'rect':
                x, y, w, h = g
                d.rounded_rectangle([x - w / 2, y - h / 2, x + w / 2, y + h / 2], radius=14, fill=col, outline=(12, 12, 14), width=3)
                at = (x, y)
            elif shape == 'circle':
                x, y, r = g
                d.ellipse([x - r, y - r, x + r, y + r], fill=col, outline=(12, 12, 14), width=3)
                at = (x, y)
            elif shape == 'bar':
                a, b, wd = g
                d.line([a, b], fill=(12, 12, 14), width=wd + 6)
                d.line([a, b], fill=col, width=wd)
                at = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
            else:
                c, r, a0, a1, wd = g
                box = [c[0] - r - wd / 2, c[1] - r - wd / 2, c[0] + r + wd / 2, c[1] + r + wd / 2]
                d.arc(box, a0, a1, fill=col, width=wd)
                at = polar(c, r, (a0 + a1) / 2)
            text_center(d, at, [(name, 21, True)] + ([(sub, 16, False)] if sub else []))
        for r in self.rifts:
            rift(d, r)
        # 过道上的字最后写，不被房间盖住：写在过道中点偏法线一侧
        for a, b, _, label in self.edges:
            if not label:
                continue
            a, b = pt(a), pt(b)
            l = math.hypot(b[0] - a[0], b[1] - a[1]) or 1
            nx, ny = -(b[1] - a[1]) / l, (b[0] - a[0]) / l
            text_center(d, ((a[0] + b[0]) / 2 + nx * 58, (a[1] + b[1]) / 2 + ny * 58), [(label, 17, False)], PATH)
        y = draw_block(d, 1120, 36, 440, [(self.line, 19, False, DIM)], 6) + 12
        for head, items in self.side:
            y = draw_block(d, 1120, y, 440, [(head, 24, True, GOLD)], 6)
            y = draw_block(d, 1120, y, 440, [(t, 19, False, INK) for t in items], 4) + 14
        return im


def boss(title: str, arena: str, line: str, notes: list[str]) -> Plan:
    p = Plan(title, '首领关', line)
    p.rect('S', 'start', '入口', '', 150, 485, 110, 56).rect('P', 'supply', '备战营', '商人、强化、补给', 350, 485, 190, 100)
    p.circle('E', 'elite', arena, '首领场', 720, 485, 210).rect('X', 'exit', '出口', '', 1000, 485, 90, 46)
    p.go('S', 'P', 'E', 'X')
    p.side = [('首领关不抽房', ['门外一座备战营，进门就是首领场。', '场地不变，变的是首领的招式顺序和这一局你带进来的构筑。']), ('打完', notes)]
    return p


def plans() -> dict[str, Plan]:
    out: dict[str, Plan] = {}
    C: Pt = (550, 485)

    p = Plan('2-1 浪谷', '爬升链', '三间战斗房沿着冻线一间比一间高，左手冰、右手活海，最后登上浪尖。外壳：活浪扑上冰缘、在最高处冻住。')
    p.back = [('line', [(60, 840), (300, 800), (560, 640), (800, 430), (1050, 250)], 3), ('line', [(60, 640), (260, 560), (470, 400), (700, 240), (900, 130)], 3),
              ('text', (70, 600), '冻浪（冰里悬着船）'), ('text', (840, 820), '冰缘外是活海'), ('text', (640, 150), '↗ 越走越高')]
    p.rect('S', 'start', '搁浅的舢板', '起点 · 谷底 0 m', 150, 780, 170, 66).rect('A', 'draw', '战斗房', '抽 · +4 m', 330, 680, 170, 86)
    p.rect('B', 'draw', '战斗房', '抽 · +9 m', 500, 560, 170, 86).rect('C', 'fixed', '浪管', '定房 · 长筒 · +14 m', 690, 450, 230, 72)
    p.rect('P', 'supply', '切开的船舱', '补给 · +18 m', 850, 335, 170, 72).rect('E', 'elite', '「不系」的甲板', '精英 · 浪尖 +22 m', 880, 205, 270, 96)
    p.rect('X', 'exit', '船头', '出口', 1010, 128, 90, 44)
    p.go('S', 'A', 'B', 'C', 'P', 'E', 'X')
    p.rifts = [(415, 620), (595, 505)]
    p.side = [('抽房池（四选二）', ['倾货谷 · 高低台', '悬船底 · 环岛', '鱼墙 · 肋墙巷', '雨幕 · 软场']), ('每局怎么变', ['浪管落在第几间按种子换', '整张图东西镜像', '浪从哪几段冰缘扑上来、隔多久一道']),
              ('规则 · 浪扑冰墙', ['隔一阵一道活浪冲上冰缘、冻成新墙。浪里先看见怪的影子，浪一冻，它破冰而出。'])]
    out['2-1'] = p

    p = Plan('2-2 冰镜', '出舱上滩', '先在卡在冰里的船里打一场，从船底的破口出去，后面是透明的冰面。外壳：脚底下的活海、冰底下跟着游的小鲸。')
    p.back = [('poly', [(70, 150), (430, 210), (470, 380), (240, 380), (60, 250)], (30, 32, 40)), ('text', (80, 120), '半沉的贡船（斜着卡在冰里）'),
              ('line', [(560, 420), (650, 470), (760, 440), (860, 520), (950, 600)], 4), ('text', (880, 470), '冰底下：小鲸跟着游'), ('circle', (760, 420), 46, 3), ('text', (720, 472), '冰窟 · 活水')]
    p.rect('S', 'start', '上舱', '起点', 150, 205, 120, 58).rect('C', 'fixed', '货舱', '定房 · 肋墙巷 · 永远第一场', 330, 305, 230, 80)
    p.rect('A', 'draw', '冰面战斗房', '抽', 500, 500, 180, 88).rect('B', 'draw', '冰面战斗房', '抽', 720, 600, 180, 88)
    p.rect('P', 'supply', '倒扣的船', '补给 · 鲛人的集', 940, 480, 170, 72).rect('E', 'elite', '鲸落', '精英 · 肋骨像大殿', 860, 740, 290, 100)
    p.rect('X', 'exit', '尾椎尽头', '出口', 600, 790, 130, 50)
    p.go('S', 'C', 'A', 'B', 'P', 'E', 'X')
    p.go('C', 'A', label='从船底的破口上冰面')
    p.edges.pop(1)
    p.rifts = [(610, 550), (835, 538)]
    p.side = [('抽房池（四选二）', ['镜冰 · 圆场', '桅林 · 柱林', '冰脊 · 高低台', '冰窟 · 洼']), ('每局怎么变', ['冰面上两间抽', '薄冰在哪、冰脊从哪儿拱起来', '鲸落东西镜像']),
              ('规则 · 冰下活水', ['发暗的薄冰会被砸穿，掉下去要游回来；冰下的浪一顶，冰面拱起新的冰脊。'])]
    out['2-2'] = p

    p = Plan('2-3 归墟', '内旋', '贴着涡壁往里、往下转一圈半，每间低 8 米；中途在桥上打一场，横穿漩涡。外壳：上半截冻住、下半截还在转的漩涡。')
    p.back = [('circle', C, 372, 3), ('circle', C, 290, 2), ('circle', C, 205, 2), ('circle', C, 120, 2), ('text', (860, 800), '对面和下面几圈是背景'), ('text', (72, 130), '涡口')]
    p.rect('S', 'start', '涡口', '起点', 185, 350, 110, 56).rect('A', 'draw', '今年的船', '抽', 430, 178, 180, 84)
    p.bar('C', 'fixed', '桅杆桥', '定房 · 桥', (805, 300), (700, 735), 44)
    p.rect('B', 'draw', '旧贡船', '抽', 470, 745, 180, 84).rect('P', 'supply', '信墙', '补给', 262, 590, 130, 64)
    p.rect('E', 'elite', '骨舟', '精英', 430, 430, 190, 96).circle('X', 'exit', '冰断处', '出口', 565, 560, 44)
    p.go('S', 'A', 'C0').go('C1', 'B', 'P', 'E', 'X')
    p.rifts = [(300, 260), (590, 745)]
    p.side = [('抽房池（四选二）', ['灯还亮着的船 · 斜场', '藤壶船 · 柱林', '连筏 · 软场', '帆林 · 肋墙巷']), ('每局怎么变', ['顺时针还是逆时针', '对面哪一圈有怪隔着漩涡打你']),
              ('规则 · 隔涡相望、涡底活水', ['漩涡是空心的，对面的怪隔着深渊打你。涡底的活水隔一阵甩上来一股浪，冻成新的浪帘。'])]
    out['2-3'] = p

    p = Plan('2-A 海若宫', '一岔', '一串圆气泡。中间那一场两扇冰门选一扇，两条支路在下一个气泡会合。外壳：漂在活水道里的冰山、冰窗外的朝堂和海。')
    p.rect('S', 'start', '冰缝', '起点', 120, 485, 110, 56).circle('A', 'draw', '气泡', '抽', 300, 485, 80)
    p.circle('U', 'draw', '气泡', '上门 · 抽', 510, 310, 80).circle('D', 'draw', '气泡', '下门 · 抽', 510, 660, 80).circle('B', 'draw', '气泡', '抽', 720, 485, 80)
    p.circle('P', 'supply', '酒泡', '补给', 880, 320, 58).circle('E', 'elite', '大泡', '精英', 930, 590, 108).rect('X', 'exit', '出口', '', 930, 760, 90, 44)
    p.go('S', 'A').go('A', 'U', 'B').go('A', 'D', 'B').go('B', 'P', 'E', 'X')
    p.back = [('text', (350, 470), '岔：选一扇')]
    p.rifts = [(205, 485), (805, 395)]
    p.side = [('抽房池（五选四）', ['朝堂泡 · 环岛', '乐泡 · 圆场', '库房泡 · 软场', '井泡 · 圆场', '膳泡 · 洼']), ('每局怎么变', ['哪两个气泡放在岔上', '哪几扇冰窗能打穿']),
              ('选择', ['两扇冰门上标后面那间的难度；难的那间宝箱好一档。']), ('规则 · 冰山在漂、薄冰窗', ['窗外的海平线跟着浪斜；有的冰窗能打穿，开出抄后路的口子。'])]
    out['2-A'] = p

    out['2-4'] = boss('2-4 北冥冰台 · 鲲鹏', '冰板环台', '漩涡最底下。碎冰漂在漆黑的活水上，水底一只眼睛睁开了。', ['鹏顺着漩涡冲上去，冻线退回去，北冥活过来。'])

    p = Plan('3-1 灯河', '沿河链', '房间在河两岸交替，中间那一场在桥上打；每间房朝河的一面是码头，怪坐灯船来。外壳：灯河、鳌山。')
    p.back = [('poly', [(40, 440), (850, 440), (850, 520), (40, 520)], (30, 34, 48)), ('text', (60, 468), '灯河　→　怪坐着灯船顺水来，靠岸前可以打沉'), ('text', (60, 400), '北岸'), ('text', (60, 540), '南岸')]
    p.rect('S', 'start', '鼎耳门', '起点 · 高处', 150, 200, 140, 62).rect('A', 'draw', '北岸战斗房', '抽', 330, 340, 190, 92)
    p.bar('C', 'fixed', '猜谜桥', '定房 · 桥', (505, 395), (545, 610), 46)
    p.rect('B', 'draw', '南岸战斗房', '抽', 720, 640, 190, 92).rect('P', 'supply', '夜市街', '补给 · 整条街是商店', 760, 330, 240, 70)
    p.circle('E', 'elite', '鳌山', '精英 · 三层台', 955, 500, 96).rect('X', 'exit', '山后小巷', '出口', 965, 665, 120, 46)
    p.go('S', 'A', 'C0').go('C1', 'B', 'P', 'E', 'X')
    p.rifts = [(240, 262), (742, 495)]
    p.side = [('抽房池（四选二）', ['元宵码头 · 软场', '兔儿灯坊 · 软场（会滚）', '糖画巷 · 肋墙巷', '船坞 · 洼']), ('每局怎么变', ['灯船从上游来还是下游来', '一次来几条船', '鳌山三层台上的掩体']),
              ('规则 · 灯船', ['打灭船头的灯，船就沉：这一船怪少来几只，或者湿着上岸。'])]
    out['3-1'] = p

    p = Plan('3-2 走马灯', '三环内旋', '三间弧形的房一环套一环，隔着会转的纸屏。清场那一刻城门转过来停住，不用等。外壳：转着的纸屏和影子。')
    p.back = [('circle', C, 388, 3), ('circle', C, 292, 3), ('circle', C, 198, 3), ('circle', C, 104, 3), ('text', (840, 140), '细圈 = 会转的纸屏'), ('text', (540, 186), '城门'), ('text', (742, 600), '城门')]
    p.rect('S', 'start', '屏外', '起点', 120, 720, 110, 56)
    p.arc('A', 'draw', '外环 · 出征', '布局抽', C, 340, 150, 262).arc('B', 'draw', '中环 · 擒夔', '布局抽', C, 245, 280, 392).arc('D', 'draw', '内环 · 蒙鼓', '布局抽', C, 150, 60, 172, 56)
    p.rect('P', 'supply', '灯匠铺', '补给', 330, 485, 96, 54).circle('E', 'elite', '灯芯', '精英', 550, 485, 62).rect('X', 'exit', '出口', '', 690, 485, 74, 40)
    p.go('S', 'A0').go('A1', 'B0').go('B1', 'D0').go('D1', 'P', 'E', 'X')
    p.side = [('三环的布局（四种抽三种）', ['灯匠工棚 · 高低台', '纸卷库 · 柱林', '竹架场 · 软场', '浆糊池 · 洼']), ('每局怎么变', ['三环各摆哪种布局', '屏往哪边转、影子多密', '三环演的戏顺序固定：这是游戏的前史']),
              ('规则 · 影子', ['影子扫到哪儿哪儿出怪，路线是固定的，看几圈就能预判。'])]
    out['3-2'] = p

    p = Plan('3-3 戏台', '一台三折', '台底打一场，升上台面，在同一块台面上连打三场，每场换一堂景。换一堂景等于换一间房。外壳：戏台和满场空衣裳。')
    p.back = [('poly', [(520, 160), (1050, 160), (1050, 640), (520, 640)], (30, 31, 38)), ('text', (540, 172), '台上（同一块台面，不动）'), ('text', (60, 640), '后台和台底'),
              ('text', (860, 660), '观众席：满场的空衣裳')]
    p.rect('S', 'start', '化妆间', '起点', 150, 760, 130, 62).rect('A', 'draw', '台底机关层', '两种布局抽一种', 350, 760, 210, 88).rect('P', 'supply', '行头间', '补给', 570, 760, 140, 64)
    p.rect('T1', 'draw', '第一折', '景是抽的', 640, 510, 190, 84).rect('T2', 'draw', '第二折', '景是抽的', 790, 380, 190, 84).rect('T3', 'elite', '第三折 · 地府', '精英 · 熔心魔将', 920, 250, 220, 92)
    p.rect('X', 'exit', '台后的门', '出口', 660, 250, 120, 46)
    p.go('S', 'A', 'P').go('P', 'T1', dashed=True, label='门：升降台板').go('T1', 'T2', label='换景').go('T2', 'T3', label='换景').go('T3', 'X')
    p.rifts = [(250, 760)]
    p.side = [('台上的景（四堂抽两堂）', ['山 · 高低台', '海 · 软场（浪板会滚）', '天宫 · 环岛', '市集 · 肋墙巷', '第三折固定是地府']), ('台底（两种抽一种）', ['绞盘间 · 柱林', '布景库 · 肋墙巷']),
              ('每局怎么变', ['前两折是哪两堂景', '活板门的位置']), ('这张图最省', ['台面是一块平地，景是画出来的板子。'])]
    out['3-3'] = p

    p = Plan('3-A 铁花', '绕井一圈', '路贴着井壁往下转一整圈，每间低 6 米；中间那一场在横过井的花棚桥上打；精英场在井底正中。外壳：一阵阵落下来的金雨。')
    p.back = [('circle', C, 372, 4), ('circle', C, 228, 2), ('text', (80, 130), '井壁'), ('text', (470, 640), '井底')]
    p.rect('S', 'start', '井口 · 柳棚', '起点 · 0 m', 200, 500, 150, 60)
    p.arc('A', 'draw', '战斗房', '抽 · −6 m', C, 300, 205, 266).bar('C', 'fixed', '花棚桥', '定房 · 桥 · −12 m', (700, 225), (832, 588), 46)
    p.arc('B', 'draw', '战斗房', '抽 · −18 m', C, 300, 35, 96).rect('P', 'supply', '歇炉间', '补给', 395, 745, 130, 60)
    p.circle('E', 'elite', '出铁口', '精英 · −26 m', 520, 470, 104).rect('X', 'exit', '出口', '', 520, 610, 80, 40)
    p.go('S', 'A0').go('A1', 'C0').go('C1', 'B0').go('B1', 'P', 'E', 'X')
    p.rifts = [(612, 196), (828, 632)]
    p.side = [('抽房池（四选二）', ['风箱廊 · 软场（一鼓一瘪）', '范库 · 肋墙巷', '淬火池 · 洼', '锻锤场 · 环岛']), ('每局怎么变', ['火雨的节拍', '落哪几个扇面']),
              ('规则 · 铁花雨', ['火雨按节拍落。躲在棚下，把怪引出去淋。祸斗吃火，要先杀。'])]
    out['3-A'] = p

    out['3-4'] = boss('3-4 炉心 · 火麒麟', '炉台', '鼎肚子正中吊着一口小鼎，像一轮假太阳。', ['拉开鼎盖，全城的灯一起灭，看见星星。'])

    p = Plan('4-1 鼓面', '轮', '起点在正中，三块补丁在三面，先打哪块自己定，后打的更难。每块两波加一位领主。外壳：鼓皮平原、沙纹、一圈铜钉。')
    p.back = [('circle', C, 372, 5), ('text', (860, 800), '外圈：一圈铜钉')] + [('circle', polar(C, 372, a), 9, 4) for a in range(0, 360, 20)]
    p.circle('S', 'start', '新皮', '起点', 550, 500, 62).rect('T', 'elite', '雷烧的补丁', '两波 + 夔', 520, 245, 220, 104)
    p.rect('F', 'elite', '风撕的补丁', '两波 + 飞廉', 290, 660, 220, 104).rect('R', 'elite', '水沤的补丁', '两波 + 化蛇', 810, 660, 220, 104)
    p.rect('P', 'supply', '铜钉脚下', '补给', 350, 420, 130, 58).bar('X', 'exit', '裂口', '三处都亮才开 · 出口', (700, 330), (900, 430), 40)
    p.go('S', 'T').go('S', 'F').go('S', 'R').go('S', 'P').go('S', 'X0', dashed=True)
    p.rifts = [(535, 372), (420, 580)]
    p.side = [('每块两种布局抽一种', ['雷烧：铜杆林 · 柱林 / 熔玻璃 · 环岛', '风撕：皮帆场 · 软场 / 缝线巷 · 肋墙巷', '水沤：浅塘 · 洼 / 斜坡 · 斜场']),
              ('选择', ['先打哪块自己定。先打的用开场编制，最后打的用终局编制。']), ('每局怎么变', ['三块各是哪种布局', '沙纹用哪一套花样']),
              ('规则 · 沙纹', ['雷响，黑沙排成新花纹。沙线上是稳的，空地上的人和怪一起被掀起来。'])]
    out['4-1'] = p

    p = Plan('4-2 鼓索', '斜降链', '绕着鼓帮斜着往下走小半圈，一间比一间低 8 米。之字形的大绳只是看的，路不回头。外壳：红漆的崖、大绳、脚下的云海。')
    p.back = [('line', [(60, 150), (300, 760), (540, 150), (780, 760), (1020, 150)], 5), ('text', (70, 800), '背景：之字形的大绳（看的）'), ('text', (880, 130), '鼓帮')]
    p.rect('S', 'start', '上箍', '起点 · 0 m', 150, 210, 130, 60).rect('A', 'draw', '战斗房', '抽 · −8 m', 330, 320, 170, 86)
    p.rect('C', 'fixed', '漆画廊', '定房 · 肋墙巷 · −16 m', 540, 440, 240, 80).rect('B', 'draw', '战斗房', '抽 · −24 m', 730, 560, 170, 86)
    p.rect('P', 'supply', '歇脚楔', '补给', 880, 670, 130, 60).circle('E', 'elite', '铺首', '精英 · 大鹗', 965, 790, 66).rect('X', 'exit', '小门', '出口', 790, 810, 100, 44)
    p.go('S', 'A', 'C', 'B', 'P', 'E', 'X')
    p.rifts = [(240, 265), (640, 502)]
    p.side = [('抽房池（四选二）', ['大楔 · 高低台', '晾衣索 · 软场', '风口 · 斜场', '槌架 · 环岛']), ('每局怎么变', ['漆画廊落在第几间', '整条路左右镜像', '电从哪几根绳走、风从哪边来']),
              ('规则 · 索上走电', ['雷响以后电顺着湿绳往下窜。窜到脚下之前踩到木头上。'])]
    out['4-2'] = p

    p = Plan('4-3 鼓腔', '暗链', '三间战斗房贴着内壁排开，一间比一间低、一间比一间暗；最后到下鼓面的正中。外壳：一道劈下来的光、悬村、爪痕。')
    p.back = [('circle', C, 372, 5), ('text', (80, 130), '鼓的内壁'), ('text', (880, 800), '越往里越暗')]
    p.rect('S', 'start', '门厅', '起点', 250, 330, 110, 56).rect('A', 'draw', '战斗房', '抽', 440, 200, 170, 84)
    p.rect('C', 'fixed', '调音钟廊', '定房 · 长筒', 680, 215, 210, 76).rect('B', 'draw', '战斗房', '抽', 845, 410, 170, 84)
    p.rect('P', 'supply', '阿婆的屋', '补给 · 修鼓簿', 800, 640, 170, 66).circle('E', 'elite', '锁心', '精英 · 断链', 530, 520, 98).rect('X', 'exit', '出口', '', 380, 660, 80, 40)
    p.go('S', 'A', 'C', 'B', 'P').go('P', 'E', label='爪痕壁（过道）').go('E', 'X')
    p.rifts = [(560, 205), (690, 598)]
    p.side = [('抽房池（四选二）', ['吊脚屋 · 高低台', '晒皮场 · 软场', '学堂 · 肋墙巷', '绳桥集 · 桥']), ('每局怎么变', ['调音钟廊落在第几间', '雷光隔多久亮一次']),
              ('规则 · 借雷光', ['外面每打一声雷，鼓里亮一瞬：看清怪在哪。打钟能震晕附近的怪。'])]
    out['4-3'] = p

    p = Plan('4-A 虎座', '两岔', '先在虎尾下的浅滩打一场，然后选两次：前爪选一只，后爪选一只。外壳：镜面水、四条虎腿、头顶鼓的肚子。')
    p.back = [('circle', (450, 300), 130, 3), ('circle', (450, 670), 130, 3), ('circle', (690, 300), 130, 3), ('circle', (690, 670), 130, 3), ('text', (400, 140), '前爪'), ('text', (650, 140), '后爪')]
    p.rect('S', 'start', '虎尾', '起点', 110, 485, 100, 54).circle('C', 'fixed', '尾下浅滩', '定房 · 圆场', 270, 485, 78)
    p.rect('A', 'draw', '左前爪 · 趾缝', '肋墙巷', 450, 300, 180, 88).rect('B', 'draw', '右前爪 · 包铜', '高低台', 450, 670, 180, 88)
    p.rect('D', 'draw', '左后爪 · 锁链', '柱林', 690, 300, 180, 88).rect('F', 'draw', '右后爪 · 描金', '软场', 690, 670, 180, 88)
    p.rect('P', 'supply', '料场', '补给', 850, 485, 110, 58).circle('E', 'elite', '鼓脐', '精英', 985, 485, 62).rect('X', 'exit', '出口', '', 985, 610, 80, 40)
    m: Pt = (570, 485)
    p.go('S', 'C').go('C', 'A', m).go('C', 'B', m).go(m, 'D', 'P').go(m, 'F', 'P').go('P', 'E', 'X')
    p.rifts = [(190, 485), (770, 392)]
    p.side = [('四只爪走两只', ['每次岔的两扇门上标后面那间的难度', '难的那间宝箱好一档']), ('每局怎么变', ['两次岔怎么选（玩家定）', '水面上落脚点的位置']),
              ('规则 · 水环', ['雷落在水上，一圈电光贴着水面扩开。看得见、跳得过；站在铜钉帽和虎爪上淋不着。'])]
    out['4-A'] = p

    out['4-4'] = boss('4-4 雷泽 · 雷泽雷神', '浅滩', '鼓的影子底下一面水。裂口漏下的光像日晷的针。', ['敲响新鼓，破晓。'])
    return out


def legend() -> Image.Image:
    im = Image.new('RGB', (W, H), PANEL)
    d = ImageDraw.Draw(im)
    d.text((60, 40), '怎么看这些图', font=font(40, True), fill=INK)
    y = 120
    for kind, (col, name) in KIND.items():
        d.rounded_rectangle([60, y, 130, y + 40], radius=10, fill=col)
        d.text((150, y + 4), name, font=font(24), fill=INK)
        y += 58
    rift(d, (95, y + 20))
    d.text((150, y + 4), '金色裂缝 → 挑战房（一图两条，位置和考什么每局抽）', font=font(24), fill=INK)
    y += 58
    arrow(d, (60, y + 20), (130, y + 20), dashed=True)
    d.text((150, y + 4), '门：按 F 转场（上下叠着的地方）', font=font(24), fill=INK)
    draw_block(d, 800, 48, 740, [
        ('每张图分三层', 28, True, GOLD),
        ('外壳：一眼记住的那个画面，在头顶和远处，每局不变。', 22, False, INK),
        ('房间池：一间定房加四五间抽房，每局抽。', 22, False, INK),
        ('骨架：房间怎么连。十二张图十二种，但都是「槽位 + 抽房」。', 22, False, INK),
        ('一张图的编制', 28, True, GOLD),
        ('起点 → 三间战斗房 → 补给 → 精英 → 出口，两条金色裂缝。四场仗，估计六七分钟（没有实测）。', 22, False, INK),
        ('每间房的接口照第一章', 28, True, GOLD),
        ('战斗房 44–58 × 32–46 m，精英场 60–66 × 50–56 m；进门 8 m 开打，清场开门出宝箱。', 22, False, INK),
        ('地面只有一层，房间不上下叠：高低用错开加坡道。', 22, False, INK),
        ('耐刷', 28, True, GOLD),
        ('不等：没有要干等的机关。不绕：没有只看不打的路段。不读：故事是路过时看见的。', 22, False, INK),
        ('图是示意，不按比例。', 20, False, DIM),
    ], 10)
    return im


def main() -> None:
    final = HERE / 'final'
    ps = plans()
    ims = {}
    for m, p in ps.items():
        ims[m] = p.draw()
        ims[m].save(final / f'plan_{m}.jpg', quality=90)
        print(f'final/plan_{m}.jpg')
    names = {2: '第二章 · 北冥冻潮', 3: '第三章 · 鼎中不夜城', 4: '第四章 · 雷泽夔鼓'}
    tw = 1400
    th = round(H * tw / W)
    for ch, name in names.items():
        tiles = [ims[m] for m in ps if m.startswith(str(ch))] + [legend()]
        head = 110
        sheet = Image.new('RGB', (tw * 2, head + th * 3), BG)
        ImageDraw.Draw(sheet).text((40, 26), f'{name}　·　肉鸽地图骨架（每张图：外壳不变，房间每局抽）', font=font(46, True), fill=INK)
        for i, t in enumerate(tiles):
            sheet.paste(t.resize((tw, th), Image.LANCZOS), ((i % 2) * tw, head + (i // 2) * th))
        sheet.save(final / f'ch{ch}_plans.jpg', quality=88)
        print(f'final/ch{ch}_plans.jpg')


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    main()
