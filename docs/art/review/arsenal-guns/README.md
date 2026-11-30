# 网页原创枪：实机核对记录（2026-11-30）

> **2026-12-01 更新：爆竹钉铳 `firecracker`、逐日机铳 `sunchaser` 两把已从游戏删除**（用户：「逐日机铳和爆竹钉铳这两把枪不要了」）。
> 这份记录原来核对的是四把；下面只留连珠雷铳、回雪环刃两把的内容，那两把的量测行和实机图（`firecracker-ingame.jpg`、`sunchaser-ingame.jpg`）已删，
> 要查看 `git show 44a50aec:docs/art/review/arsenal-guns/README.md`。[gun-sheet.png](gun-sheet.png) 是删除前截的四把总览，原样留着。

连珠雷铳 `arcchain`、回雪环刃 `glaive`。机制在 `src/weapons/arsenal/`，特效在 `src/fx/guns/`，数值和规则写在 [DESIGN.md](../../../../DESIGN.md) 第 7 节的武器表。

## 怎么核对的

靶场页带调试参数：`range.html?weapon=<id>&debug`。带 `debug` 时不锁鼠标也不会暂停，可以用 `__range.ctx.input.simulateButton(0, true)` 模拟按住左键；靶场左上角的伤害统计是按靶子血量差算的。刚进靶场的头几秒游戏时钟走得慢、靶子还在出生保护里，等 `ctx.time.now` 走过 2 秒再开火。

多角度总览：`gun-sheet.html?weapons=arcchain,glaive`（六个机位，正交相机）。

## 量到的数（普通品质，靶子是 80 血的小兵）

| 枪 | 量到的 | 设计值 |
|---|---|---|
| 连珠雷铳 | 一发主弹 31，电弧依次跳 21.7、15.2、10.6、7.4；五个靶站在 12 m 内时一发合计 86。暴击 62 | 31，每跳 ×0.7，最多 4 跳，合计 86 |
| 回雪环刃 | 8 m 靶去程中 28，约 1.1 秒后回程再中 28，接住后弹匣从 3 回到 4 | 28，去程回程各算一次，接住返还 1 发 |

核对期间浏览器控制台没有报错；换弹只看了连珠雷铳（从顶上抽出电容匣，弹匣 8 → 12）。

## 图

- [gun-sheet.png](gun-sheet.png)：四把枪的六机位总览（删除前截的，含已删的两把）。
- [arcchain-ingame.jpg](arcchain-ingame.jpg)：电弧在 15 m 那组靶子之间跳。
- [glaive-ingame.jpg](glaive-ingame.jpg)：环刃刚掷出，带拖尾。

## 还没做的

- **枪模是程序化搭的占位**。环刃认得出主题；雷铳的底子还是现实步枪的轮廓，不符合「武器要奇幻、每把是一件神话物件」的要求，要照朱雀吐息那套（概念图 → Tripo → 拆件 → 按结构做换弹）重做。
- 没有专属枪声：两把都复用现有枪声，只调了音高和音量。
- 环刃的换弹动作没看；抛壳、个性化后坐、拔枪动作都还没有（属于「全枪铺开」那一批）。
- 只在靶场里对着站桩的小兵打过，没带进正式关卡打一整局。

## 2026-12-01 两把枪换成 Tripo 建的新枪模

连珠雷铳、回雪环刃的程序化枪模换成了 Tripo 建的（特斯拉连弧铳、月轮法器），做法和教训在 [武器结构文档第 7 节](../../weapon-structures.md)。

| 图 | 内容 |
|---|---|
| `thunderfork-design-vs-model.jpg` | 特斯拉：上半张设计稿，下半张 Tripo 真模型（Blender 无光照渲染） |
| `thunderfork-parts.jpg` | 特斯拉的 Tripo 结构拆分，每种颜色一个独立件 |
| `moonrack-design-vs-model.jpg` | 月轮法器：上半张设计稿，下半张整理后的模型（本体 + 单独建的月轮、冰晶） |
| `arcchain-ingame.jpg`、`glaive-ingame.jpg` | 靶场实机（磐的手臂），替换了原来程序化枪模的那两张 |

靶场里跑过的（`range.html?weapon=arcchain&debug`、`?weapon=glaive&debug`，手动出帧）：
- 特斯拉：连开 9 枪弹匣 12 → 3，前面两只电容暗下去、最后一只还亮；线圈转过 41 弧度；换弹中段三只电容弹起 7 厘米，换完落回原位，弹匣回到 12。
- 月轮法器：只有右臂；掷出后弹匣 4 → 3、月轮离架，飞回接住后回到 4、月轮弹回；换弹时法器绕握把转一圈（手臂不跟着翻），转完月轮凝出来。
- 两把都没有控制台报错。`npm run typecheck` 0 报错，`npm test` 1546 条 0 失败。
