"""后三章房间链概念图排版：raw/<图>_<版本>.png → final/<图>.jpg（单张，底下一条中文说明）+ final/ch<N>_overview.jpg（每章一张总览）。

用法（仓库根目录）：python docs/art/concepts/rooms-v3/tools/make_sheets.py v1
某张图要用别的版本：--pick 2-1=v2 3-3=v3
"""
from __future__ import annotations

import argparse
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent.parent

# 图 → (章, 图名, 招牌房间, 一句话故事)
MAPS: dict[str, tuple[int, str, str, str]] = {
    '2-1': (2, '2-1 冰瀑栈道', '精英房 · 瀑顶冰潭', '千丈瀑布冻在落下的那一刻；背夫的背篓还靠在岩龛里，冰潭中心一道青紫的裂。'),
    '2-2': (2, '2-2 昆仑天阙 · 开明九门', '精英房 · 开明兽庭', '九首巨像坐镇十字庭院，九个头里六个的眼睛结了冰；冰封的门里冻着推门的门卒。'),
    '2-3': (2, '2-3 瑶池冰湖', '精英房 · 湖心亭', '夕照铺满冰湖，亭檐风铃冻在被风吹起的那一刻；冰窟一个个破开，冰下有巨影游过。'),
    '2-A': (2, '2-A 玄冰裂谷', '精英房 · 古祠角楼', '冰川把上一次续火时歇脚的古祠一年年推下山，角楼歪了，香冻在燃到一半。'),
    '2-4': (2, '2-4 北冥冰台 · 鲲鹏', '首领擂台 · 环形冰台', '极夜里唯一的光从冰窟底下的冰海透上来；冰壁里冻着巨大的鳍影。'),
    '3-1': (3, '3-1 熔湖关隘', '精英房 · 锚链大墩', '四根巨链把镇湖鼎吊在熔湖上，鼎里的熔岩凝在溢出的那一刻；秤盘上还压着砝码。'),
    '3-2': (3, '3-2 铸神井', '精英房 · 悬炉井底', '一路往下走到井底：悬炉锻台吊在头顶，熔泉在四周喷，砂轮上还架着磨到一半的刀。'),
    '3-3': (3, '3-3 铸范大坊', '精英房 · 神范台', '逆着熔铜往上走，王座就在头顶；神范模子里凝着半个鼓框，浇包倒到一半凝住。'),
    '3-A': (3, '3-A 赤焰灰原', '精英房 · 矿场', '一夜火山灰埋了匠人村：矿车停在井口，灶上的锅里饭还在，灰像雪一样落。'),
    '3-4': (3, '3-4 祝融炉心 · 火麒麟', '首领擂台 · 炉心圆殿', '吊鼎的铁链上挂满历代续火人的符铁；殿门口的空鼓架等着它的鼓槌。'),
    '4-1': (4, '4-1 折多垭口 · 天路草甸', '精英房 · 经幡山头', '雷暴从垭口压过来，紫红的雷光落在山头；夔的残鼓躺在草地上，鼓面破了个洞。'),
    '4-2': (4, '4-2 大渡河 · 铁索桥峡谷', '精英房 · 江嘴碉楼', '大鹗把碉楼当成了巢；铁索桥在身后横过翻滚的江，一节铁链被雷熔断还在放电。'),
    '4-3': (4, '4-3 彩林海子', '精英房 · 守鼓人鼓楼', '金林照水，空鼓架上挂着一块破鼓皮还在噼啪放电，石案上摊着修鼓的旧簿——真相在这里。'),
    '4-A': (4, '4-A 雪域宫堡', '精英房 · 宫堡广场', '风雪夜里宫堡的每一扇窗都亮着灯；主楼门口一盏被雷劈落的酥油灯还在燃。'),
    '4-4': (4, '4-4 神山海子 · 雷泽雷神', '首领擂台 · 湖岸与湖心岛', '黎明前雷暴压顶，湖边一排历代商队留下的灵火坛残基；打完，天边破晓。'),
}
CHAPTERS = {2: '第二章 · 昆仑雪墟', 3: '第三章 · 祝融火狱', 4: '第四章 · 雪域天路'}
# 奇观房（docs/level-design/rooms-v3/spectacle.md）：章号 0 = 单独一张总览
WILD: dict[str, tuple[int, str, str, str]] = {
    '2-1w': (0, '2-1 冰瀑之内', '奇观房', '走进冻住的千丈瀑布里：墙是凝固的水流，冰里冻着被卷进去的水车、松树、背篓和飞鸟。'),
    '2-2w': (0, '2-2 冻住的雪崩', '奇观房', '雪崩冻在砸上天阙的那一刻，几百米高的雪浪悬在头顶，浪里卷着整座金顶楼阁。'),
    '2-3w': (0, '2-3 冰下之湖', '奇观房', '站在瑶池冰面的底下：头顶是被夕阳照透的冰和湖心亭的倒影，黑水里巨大的鱼影在游。'),
    '3-1w': (0, '3-1 吊在熔湖上的铁城', '奇观房', '整座税关小城建在铁台上，四根房子大的巨链把它吊在熔湖上，铁台歪着，铜鼎在倾。'),
    '3-2w': (0, '3-2 下沉的吊笼', '奇观房', '整间房是一只往井底沉的铁吊笼，井壁上的工坊和炉口一层层飞速掠过。'),
    '3-3w': (0, '3-3 倒下的铜巨人', '奇观房', '铸坊建在倒下的铜守卫像的空心身体里：肋骨是穹顶，心脏是一座悬着的熔炉。'),
    '4-1w': (0, '4-1 风暴眼', '奇观房', '四周是几公里高、缓缓转动的雷暴云墙，正中是一片绝对平静的草甸和夔的残鼓。'),
    '4-2w': (0, '4-2 铁索桥上', '奇观房', '战斗房就是铁索桥本身：十三根铁链悬在翻滚的江上，一根被雷熔断还在放电。'),
    '4-3w': (0, '4-3 记得的倒影', '奇观房', '现实里鼓楼破旧、鼓架是空的；湖里的倒影还记得大鼓挂在架上发光的时候。'),
}


def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    d = Path('C:/Windows/Fonts')
    for name in (['msyhbd.ttc'] if bold else []) + ['msyh.ttc', 'simhei.ttf']:
        if (d / name).exists():
            return ImageFont.truetype(str(d / name), size)
    return ImageFont.load_default()


def captioned(img: Image.Image, title: str, room: str, story: str, width: int) -> Image.Image:
    img = img.convert('RGB')
    h = round(img.height * width / img.width)
    img = img.resize((width, h), Image.LANCZOS)
    bar = 96 * width // 1536
    out = Image.new('RGB', (width, h + bar), (24, 24, 28))
    out.paste(img, (0, 0))
    d = ImageDraw.Draw(out)
    s = width / 1536
    d.text((round(24 * s), h + round(12 * s)), f'{title}　·　{room}', font=font(round(34 * s), True), fill=(240, 232, 214))
    d.text((round(24 * s), h + round(56 * s)), story, font=font(round(26 * s)), fill=(196, 196, 204))
    return out


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument('version')
    ap.add_argument('--pick', nargs='*', default=[])
    a = ap.parse_args()
    pick = dict(p.split('=') for p in a.pick)
    final = HERE / 'final'
    final.mkdir(exist_ok=True)
    singles: dict[str, Image.Image] = {}
    for m, (ch, title, room, story) in {**MAPS, **WILD}.items():
        src = HERE / 'raw' / f'{m}_{pick.get(m, a.version)}.png'
        if not src.exists():
            print(f'缺 {src.name}')
            continue
        one = captioned(Image.open(src), title, room, story, 1536)
        one.save(final / f'{m}.jpg', quality=88)
        singles[m] = one
        print(f'final/{m}.jpg')
    for ch, name in CHAPTERS.items():
        ms = [m for m, v in MAPS.items() if v[0] == ch and m in singles]
        if not ms:
            continue
        w = 1024
        tiles = [s.resize((w, round(s.height * w / s.width)), Image.LANCZOS) for s in (singles[m] for m in ms)]
        th = tiles[0].height
        cols = 2
        rows = (len(tiles) + cols - 1) // cols
        head = 80
        sheet = Image.new('RGB', (w * cols, head + th * rows), (16, 16, 20))
        d = ImageDraw.Draw(sheet)
        d.text((24, 18), f'{name}　·　封闭房间链 · 各图招牌房间（rooms-v3 概念图）', font=font(36, True), fill=(240, 232, 214))
        for i, t in enumerate(tiles):
            sheet.paste(t, ((i % cols) * w, head + (i // cols) * th))
        sheet.save(final / f'ch{ch}_overview.jpg', quality=86)
        print(f'final/ch{ch}_overview.jpg')
    ws = [m for m in WILD if m in singles]
    if ws:
        w, cols = 1024, 3
        tiles = [singles[m].resize((w, round(singles[m].height * w / singles[m].width)), Image.LANCZOS) for m in ws]
        th, head = tiles[0].height, 96
        sheet = Image.new('RGB', (w * cols, head + th * ((len(tiles) + cols - 1) // cols)), (16, 16, 20))
        d = ImageDraw.Draw(sheet)
        d.text((28, 22), '奇观房　·　每张图一间不讲规矩的房间（rooms-v3 概念图）', font=font(44, True), fill=(240, 232, 214))
        for i, t in enumerate(tiles):
            sheet.paste(t, ((i % cols) * w, head + (i // cols) * th))
        sheet.save(final / 'spectacle_overview.jpg', quality=86)
        print('final/spectacle_overview.jpg')


if __name__ == '__main__':
    main()
