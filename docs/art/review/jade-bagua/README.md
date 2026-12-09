# 玉蝉冲锋枪、八卦转轮铳：实机核对（2026-12-09）

狐的初始武器蜂鸣冲锋枪 `smg` = 玉蝉，隼的初始武器赤铜左轮 `revolver` = 八卦转轮铳。原来用的是《枪火重生》安装包提取的枪模（不可再分发），换成程序化建的原创枪模。设计和做法见 [docs/art/weapon-structures.md](../../weapon-structures.md) 第 7 节末尾。

第一人称图是靶场（`range.html?weapon=smg&hero=fox&debug`、`?weapon=revolver&hero=falcon&debug`）里逐帧推出来截的画布，准星是后加的白十字（HUD 不在画布里）。

| 图 | 内容 |
|---|---|
| [sheets.jpg](sheets.jpg) | 两把的右侧 / 顶视 / 正后 / 斜前（`gun-sheet.html`） |
| [smg-states.jpg](smg-states.jpg) | 玉蝉：待机、开火（翅膀抬起振成虚影）、开镜、空仓（蜜囊空了、复眼暗） |
| [smg-reload.jpg](smg-reload.jpg) | 玉蝉换蜜囊逐帧：托住一拧、拔出、甩掉、新囊送上来、塞进去拧紧、灌蜜 |
| [revolver-states.jpg](revolver-states.jpg) | 八卦转轮铳：待机、打了三发（盘转三卦、打过的熄掉）、开镜、空仓（八卦全暗） |
| [revolver-reload.jpg](revolver-reload.jpg) | 换盘逐帧：摆臂甩出、托住旧盘、甩掉、新盘挂上、一甩腕合上、八卦一卦卦亮起 |
| [draw.jpg](draw.jpg) | 拔枪逐帧：八卦依次点亮、盘转半圈；玉蝉翅膀一张一振 |
| [revolver-ingame.jpg](revolver-ingame.jpg) | 八卦转轮铳第一人称（调参页的对照图） |

量到的准星留空（离准星最近的顶点，单位屏高；标准是腰射 ≥ 8%、开镜 ≥ 6%）：玉蝉腰射 31% / 开镜 13.7%，八卦转轮铳腰射 26% / 开镜 9.9%。

发布包（`vite build` + `vite preview`）里核对过：狐、隼开局手上就是这两把，开火、换弹、拔枪正常，控制台无报错，没有请求任何原作资产。
