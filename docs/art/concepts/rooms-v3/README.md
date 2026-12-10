# 后三章封闭房间链 · 概念图（rooms-v3）

设计稿在 [docs/level-design/rooms-v3/](../../../level-design/rooms-v3/README.md)。这里的图是定画面用的：每张图一幅**招牌房间**（大多是精英房，首领关是擂台），
加 9 幅**奇观房**（[spectacle.md](../../../level-design/rooms-v3/spectacle.md)，每张图一间不讲规矩的房间）。

## 看哪几张

| 文件 | 内容 |
|---|---|
| `final/ch2_overview.jpg` | 第二章 · 昆仑雪墟：2-1 瀑顶冰潭、2-2 开明兽庭、2-3 湖心亭、2-A 古祠角楼、2-4 北冥冰台 |
| `final/ch3_overview.jpg` | 第三章 · 祝融火狱：3-1 锚链大墩、3-2 悬炉井底、3-3 神范台、3-A 矿场、3-4 炉心圆殿 |
| `final/ch4_overview.jpg` | 第四章 · 雪域天路：4-1 经幡山头、4-2 江嘴碉楼、4-3 守鼓人鼓楼、4-A 宫堡广场、4-4 神山海子 |
| `final/spectacle_overview.jpg` | 奇观房：冰瀑之内、冻住的雪崩、冰下之湖、吊在熔湖上的铁城、下沉的吊笼、倒下的铜巨人、风暴眼、铁索桥上、记得的倒影 |
| `final/<图>.jpg` | 单张（底下一条中文说明），奇观房带 `w` |

## 画的规矩

- 招牌房间（`prompts/_style.txt`）：一间约 50 m 的封闭战斗房，四面是崖、墙或建筑，前面进、后墙出；机位在入口内抬高约 8 m、俯 25°，看得清地面、掩体和后墙；
  大中小件 6:3:1，小景放在房间边角；出口旁一座青金灵火坛（全图唯一的青金），邪火色只在几道裂缝或伤痕里；不画人和怪。
- 奇观房（`prompts/_wild_style.txt`）：只守画风和「能走能打」，尺度、物理、机位、颜色比例全部放开。
- 每张图的房间描述在 `prompts/<图>.txt`，写的是设计稿里这间房的原型、故事、掩体、三处小景、地标、时刻和色板。

## 重出

```
python docs/art/concepts/rooms-v3/tools/gen_room_concepts.py v1 2-1 2-2 ...
python docs/art/concepts/rooms-v3/tools/gen_room_concepts.py v1 2-1w 3-2w ... --style prompts/_wild_style.txt
python docs/art/concepts/rooms-v3/tools/make_sheets.py v1            # 某张换版本：--pick 2-1=v2
```

OpenAI 图像接口（gpt-image-2.6-sunburst，1536×1024，high），密钥只从 `art/pipeline/.env` 读；原始 PNG 在 `raw/`（不入库），
`raw/records.json` 记每张的模型、耗时、请求号和用了哪些提示词文件。
