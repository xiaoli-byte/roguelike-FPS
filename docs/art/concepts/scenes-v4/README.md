# 后三章场景重做 v4 · 概念图

设计稿在 [docs/level-design/scenes-v4/](../../../level-design/scenes-v4/README.md)。上一版（rooms-v3）被否，图已撤下。

**这些是画，不是实机。** 实机做不到画里的细节量，能保住的是大形、剪影、配色和光。
每张图下面那行带颜色的字是实机真正要搭的样子，完整的在 [降级清单](../../../level-design/scenes-v4/feasibility.md)。

## 先看哪几张

| 看什么 | 图 |
| --- | --- |
| 每章一张总览：左边是全章剖面（五张图各在这件东西的哪个部位），右边是五张图的主视觉和这一章的故事 | [第二章 北冥冻潮](final/ch2_overview.jpg)、[第三章 鼎中不夜城](final/ch3_overview.jpg)、[第四章 雷泽夔鼓](final/ch4_overview.jpg) |
| **肉鸽地图骨架**（平面示意：槽位怎么排、哪间是定房、哪间是抽的、哪里分岔；程序画的，不是出图） | [第二章](final/ch2_plans.jpg)、[第三章](final/ch3_plans.jpg)、[第四章](final/ch4_plans.jpg)；单张 `final/plan_<图>.jpg` |
| **实机样片**（sample-lab.html 拍的游戏画面，不是出图） | 4-A 虎座：[对照](sample/4-A_compare.jpg)、[六个机位](sample/4-A_views.jpg)；2-1 浪谷（冻潮版：活浪扑上冰缘冻住）：[对照](sample/2-1_compare.jpg)、[八个机位](sample/2-1_views.jpg)。重拍：`python scripts/drum/shot_receiver.py 5301 docs/art/concepts/scenes-v4/sample/raw` 开着，浏览器打开 `sample-lab.html?map=<图>&shots=http://127.0.0.1:5301`，控制台 `await sample.shots()`，再 `python docs/art/concepts/scenes-v4/tools/make_sample_sheet.py <图>` |
| 每章八处小景 | [第二章](final/ch2_micro.jpg)、[第三章](final/ch3_micro.jpg)、[第四章](final/ch4_micro.jpg) |
| 每张图一页：主视觉 + 三个区（首领图是「打的时候 / 打完」） | 第二章 [2-1](final/2-1.jpg) [2-2](final/2-2.jpg) [2-3](final/2-3.jpg) [2-A](final/2-A.jpg) [2-4](final/2-4.jpg)；第三章 [3-1](final/3-1.jpg) [3-2](final/3-2.jpg) [3-3](final/3-3.jpg) [3-A](final/3-A.jpg) [3-4](final/3-4.jpg)；第四章 [4-1](final/4-1.jpg) [4-2](final/4-2.jpg) [4-3](final/4-3.jpg) [4-A](final/4-A.jpg) [4-4](final/4-4.jpg) |
| 全章剖面单张 | [第二章](final/ch2_world.jpg)、[第三章](final/ch3_world.jpg)、[第四章](final/ch4_world.jpg) |

## 画法和上一版差在哪

上一版二十四张图是同一个机位看同一种方盒子房间。这一版分四类，各有各的画法（`prompts/_style_*.txt`）：

| 类 | 画的是什么 | 怎么画 |
| --- | --- | --- |
| 全章剖面 `ch2_world` | 大 · 一章 | 把整章这件东西竖着切开，一眼看到所有层 |
| 主视觉 `2-1` | 中 · 一张图 | 整张画只围着一个点子；机位每张图自己定（仰视、俯视、一点透视、贴地）；画里有一个指甲盖大的旅人提着青金色的长明灯，给比例 |
| 三联 `2-1z` | 小 · 三个区 | 一张图分三格，同一套配色和光 |
| 小景 `ch2_micro` | 微 · 八处 | 四列两排，每处是停在半截的一件事 |

## 重新出图

```
python docs/art/concepts/scenes-v4/tools/gen_concepts.py v1 all
python docs/art/concepts/scenes-v4/tools/make_sheets.py v1 --pick ch2_world=v6 2-1=v5 2-1z=v5 2-2=v5 2-2z=v5 2-3=v5 2-3z=v5 2-A=v5 2-Az=v5 2-4=v5 2-4z=v5 ch2_micro=v5 4-1=v2 3-4z=v2 4-4z=v2
```

平面图不出图，改 `tools/make_plans.py` 里的数据再跑一遍：`python docs/art/concepts/scenes-v4/tools/make_plans.py`。

每张图自己的提示词在 `prompts/ch2.txt`、`ch3.txt`、`ch4.txt` 的「=== 名字 ===」块里。原始 PNG 在 `raw/`（不入库），出图记录在 `raw/records.json`。

## 改过的几张

| 图 | 第一版的问题 | 定稿 |
| --- | --- | --- |
| 2-A 主视觉 | v1 宫殿不像倒的；v2 倒过来了，但隔着净冰看整座宫殿的画面实机搭不出来 | v3：照降级后的设计画（冰不透，只有几扇冰窗） |
| **第二章整章** | 第一稿「整片海冻住了」：一整章没有东西在动，和第三章的「时间停住」撞题（用户：「海不应该是动态的吗」） | v5：改成「冻潮」，南边活海、北边冰原，浪扑上冰缘就冻住；十二张全部重出。全章剖面 v5 多画了一个崖上的村子、鲲画成了龙，v6 补掉 |
| 4-1 主视觉 | 沙纹画成了装饰性的漩涡 | v2：对称的几何线条，像克拉尼图形 |
| 2-4 三联 | 鹏画成了红色的火凤凰 | v2：蓝白的大鹏 |
| 3-4 三联 | 鼓槌画成了一根带肉的骨头 | v2：一根长骨槌 |
| 4-4 三联 | 柱子画成了石山；夔画成了鸟 | v2：朱漆虎腿；一条腿站着的牛形兽 |
