# 灵火破晓（Spiritfire Dawn）— 设计与架构文档

> 一款受《枪火重生》启发的浏览器第一人称射击肉鸽。原创世界观、角色与美术，不使用任何外部素材：程序化几何是每个模型的白模与兜底，
> 正式美术资产由本地管线（`art/`：白模 → GPT Image 2.5 概念重绘 → Hunyuan3D 2.1 高模 → Blender 游戏化）基于白模生成，规范见 `art/README.md`。
> 技术栈：Three.js 0.186 + TypeScript 7（原生 tsc）+ Vite 8。只依赖 `three`（可用 `three/examples/jsm/*` 附加模块）。
> 所有面向玩家的文字使用**简体中文**。

---

## 1. 设计支柱

1. **爽快射击**：高移速、冲刺、二段跳；命中反馈强（闪白、伤害数字、命中标记、音效、屏震）；爆头即暴击。
2. **构筑成长**：每局靠「秘卷」（被动 Buff）、武器掉落与强化、元素协同构建流派，局与局之间差异大。
3. **可读的敌人**：所有高伤攻击都有前摇与预警（地面圈、激光瞄准线、蓄力发光），可以闪避。
4. **短局**：一局 3 章 × 5 关，约 20–30 分钟。

## 2. 操作

| 按键 | 功能 |
|---|---|
| WASD | 移动 |
| 空格 | 跳跃（部分英雄可二段跳） |
| Shift | 冲刺（有充能与冷却） |
| 鼠标左键 | 射击 |
| 鼠标右键 | 瞄准（缩放视野、降低散布）；持碎刃时切换形态「斩」/「千刃」（不开镜） |
| R | 换弹（碎刃「千刃」形态为召回飞刃，「斩」形态无效果） |
| 1 / 2 / 滚轮 / X | 切换武器 |
| Q | 主技能（长冷却） |
| E | 副技能（多充能投掷类） |
| V / 鼠标中键 | 武器技能（当前武器有武器技能时；目前只有碎刃「千刃·无间」） |
| F | 交互（拾取武器、开宝箱、购买、进入传送门） |
| Tab（按住） | 查看已获得秘卷与属性 |
| Esc / P | 暂停 |

## 3. 一局的结构

- 3 章：**荒漠遗迹（desert）→ 霜雪古寺（frost）→ 熔火深渊（inferno）**。
- 每章 5 关：第 0–3 关为普通关，第 4 关是 **Boss**。
- 关卡类型 `StageType`：
  - `combat` 战斗：沿主路房间推进，清除终点守卫后出现成长宝箱与主线出口。
  - `elite` / `treasure` / `shop`：保留给检视页与旧流程兼容；正常主线不再抽取整关分支。
  - `boss` 首领。
- 清关后只有 **一个主线出口传送门**，按章节顺序进入下一关。门牌和交互提示不预告具体奖励，也不展示下一关的支路物资与攻略。
- 可选探索留在当前关卡：主路房间自动触发遭遇；已有侧路房间的隐秘入口在 12 米内且可见时才显露，按 F 调查后才启用支路守卫或物资发现。守卫房需清场才解锁奖励；可跳过，也可在主线终战后回头完成，再沿原路返回。不改变章节序号，不重复结算清关。
- 行旅图不提前标出未发现的支路遭遇、未显露的物资或隐藏内容总数；进场路线提示只说明主路与调查方式，不提前给出奖励攻略。
- 奖励 `RewardType`：`scroll`（三选一秘卷）、`weapon`（一把武器）、`coins`（一堆金币）、`heal`（回复 50% 生命并 +10 生命上限）、`upgrade`（免费强化当前武器一级）。
- 规划规则（`RunPlanner`）：
  - 每章第 0–3 关固定 `combat` + `scroll`；第 3 关后进入 Boss。
  - 武器、秘卷等额外收益通过关内探索发现；已有首领前安全区提供商店、强化和战备补给。
  - Boss 清关：奖励宝箱（`weapon`，第一章 Boss 保底史诗、第二章 Boss 保底传说）+ 回满生命，出口通往下一章第 0 关；最终 Boss 清关后 4 秒判定胜利（`ctx.game.endRun(true)`）。
- **每局不同的地图（Unity，2026-11-08，[docs/level-design/run-variety.md](docs/level-design/run-variety.md)）**：正式开局按局种子把每章的开放大图洗牌（带首领前补给营的那张钉在章内最后，首领永远章末，编号 / 难度按位置），存在 `RunState.route`；同一张图还有几种「走法」（`LevelLayout`：换出生点 / 出口 / 据点先后，编制和奖励跟着走法调）。生涯第一局、调试局按设计顺序和主走法。
- 难度倍率 `difficultyFor(node) = 1 + chapter × 0.8 + index × 0.12`（第一章 1.00–1.36，第二章 1.80–2.16，第三章 2.60–2.96）。
  敌人生命 × 难度；敌人伤害 × `1 + (难度 − 1) × 0.55`（EnemyBase 已实现）。

## 4. 数值基准（所有模块共同遵守）

- 玩家：生命 90–140、护盾 50–80（按英雄）；护盾在 3 秒未受伤后以 30/秒 恢复。移速 7.5 m/s，跳跃初速 8.6 m/s，重力 26 m/s²。
- 第一章敌人单次伤害 8–15（近战重击 / 冲锋 20–30），难度 1。玩家满状态约能承受第一章 12–15 次普通命中。
- 武器（普通稀有度、无加成）身体 DPS 约 60–90；稀有度伤害倍率 `[1, 1.15, 1.35, 1.6, 1.9]`；强化每级 +12%（最多 5 级）。
- 第一章普通敌人 1–3 秒击杀；Boss 战 60–120 秒。
- 金币：普通敌人 2–5，精英 ×3，Boss 60–100；每关约 40–70 金币（第一章）。击杀金币 × (1 + 0.15 × chapter)（敌人数量本身已随章节增长），宝箱金币 × (1 + 0.35 × chapter)。
- 魂晶（局外货币）：普通敌人 1、精英 5、Boss 60；每清一关 +10；胜利额外 +200。

## 5. 元素与状态

伤害分三层：**护盾（蓝）→ 护甲（黄）→ 生命（红）**，打穿上一层的溢出伤害继续打下一层（按下一层倍率重新换算）。

| 元素 | 对护盾 | 对护甲 | 对生命 | 附着状态 |
|---|---|---|---|---|
| 物理 none | ×1.0 | ×0.75 | ×1.0 | — |
| 灼烧 fire | ×0.8 | ×1.0 | ×1.25 | burn |
| 雷殛 shock | ×1.6 | ×0.8 | ×1.0 | shock |
| 蚀化 corrode | ×1.0 | ×1.6 | ×1.0 | corrode |

- **burn 灼烧**：每层独立持续 4 秒，每 0.5 秒造成 `Σ各层 power × 0.16` 火焰伤害；最多 3 层，满层时新附着替换最旧的一层（不会无限续命）。
- **shock 雷殛**：附着瞬间向 8 米内最多 3 个其他敌人弹射闪电，造成 `power × 0.5` 雷电伤害（procDepth+1，不再弹射）；标记 3 秒内受到雷电伤害 +15%；叠满 3 层时眩晕 0.8 秒并清空层数。
- **corrode 蚀化**：持续 5 秒，受到所有伤害 +20%（写入 `damageTakenMult`）、移速 −20%（写入 `slowMult`），每 0.5 秒 `power × 0.08` 伤害。
- **stun 眩晕**：写 `enemy.stunTime`。**slow 减速**：`slowMult` 取所有减速中最强的。
- `power` = 触发附着的那一击最终伤害（上限为敌人最大生命 × 0.5）。元素伤害类属性（`elementDamagePct`、`fireDamagePct` 等）作用于直接元素伤害与 DOT。
- 元素附着概率 = 武器/技能给出的 `elementChance` + `elementChancePct`。

### 5.1 元素反应（`combat/Reactions.ts`，完整规格见 `docs/arsenal-expansion.md` 第 1–2 节）

给玩家的一句话规则：**两种元素在同一个敌人身上相遇就会反应**（灼烧 × 雷殛 =「焚雷」，灼烧 × 蚀化 =「熔金」，雷殛 × 蚀化 =「封脉」）；**三种同时在身上，再补任何一种就坍缩成「归墟」**；两两反应不消耗状态，叠元素永远不亏；贯虹灵炮满蓄、「破势」词条、「点穴」秘卷可以主动**引爆**已有的元素。

| id | 名称 | 组合 | k | 下限 | 上限 | 基础冷却 | 颜色 | 效果（`B` = 反应威力） |
|---|---|---|---|---|---|---|---|---|
| `thunderfire` | 焚雷 | 灼烧 + 雷殛 | 1.0 | 14S | 80S | 1.0 秒 | `#ffd84a` | 中心 B 火焰；`r(3)` 米爆炸 0.6B（击退 7，边缘 60%）；给周围敌人附着灼烧 0.2B（可连锁一级） |
| `meltdown` | 熔金 | 灼烧 + 蚀化 | 1.0 | 14S | 100S | 1.2 秒 | `#ff7a1a` | 中心 B 蚀化（有护甲 ×2）；脚下 `r(2.5)` 米熔池 3 秒 6 跳 × 0.12B 火焰，首次被跳到的敌人附着蚀化 0.25B；全场最多 4 个熔池 |
| `veinseal` | 封脉 | 雷殛 + 蚀化 | 1.0 | 14S | 90S | 1.2 秒 | `#5affd0` | 中心 B 雷电（有护盾 ×2）；非首领眩晕 0.7 秒（独立 3.5 秒冷却，不吃急速）+ 减速 40% 3 秒，首领改为「脉滞」4 秒受伤 ×1.12；导流：8 米内最近 3 名有视线的敌人各 0.3B 雷电 + 附着蚀化 0.35B |
| `abyss` | 归墟 | 三种齐聚 | 1.5 | 40S | 320S | 6.0 秒 | `#c89bff` | 消耗灼烧（结清剩余伤害）与雷殛、保留蚀化；0.35 秒紫色收束预警后三段各 B/3（火、雷、蚀依次）；`r(3)` 米余波 0.3B（中心已死 0.6B，击退 9）；不扩散元素 |

- **判定入口**：Combat 私有 `attach()` 统一替换伤害管线第 4 步与 `applyStatus` 的 burn / shock / corrode 分支（stun / slow 直接走 `status.apply`）。先 `ReactionSystem.tryReact`，**再**照常 `status.apply`（雷殛第 3 层会自删；击杀那一击状态尚未清空）。
- **tryReact 顺序**：① 拒绝：附着 depth ≥ 2、不是元素状态、敌人已死且不是击杀那一击、本帧已接受 8 次、队列已满 32 条；② `others` = 身上除本次元素外已有的元素状态，为空不反应；③ 另外两种都在、非击杀、归墟冷却就绪 → 归墟；④ 否则在 (本次, 已有) 组合中按 **焚雷 > 熔金 > 封脉** 取第一个冷却就绪的。每次附着最多引发 1 个反应，本次元素照常附着。
- **状态消耗**：焚雷 / 熔金 / 封脉**不消耗任何状态**（频率由逐敌冷却封顶）；只有归墟消耗灼烧与雷殛。灼烧结清值 `Σ各层强度 × 0.22 × ceil(剩余秒 / 0.5)`，以一次不带标签的普通火焰持续伤害请求打出。
- **威力**：`B = clamp(k × Pin, 下限 × S, 上限 × S) × scale`。`S = 1 + max(0, run.difficulty − 1) × 0.85`；`Pin` = 引发反应那次附着的 power（`min(实际伤害, 最大生命 × 0.5)`）；`scale` 来自 `StatusApplyOpts.reactionScale`（「万象」0.6）或强制反应的 `opts.scale`；强制反应传 `fixedBase` 时 `B = fixedBase`。范围 `r(x) = x × explosionRadiusPct`。
- **冷却**：实际冷却 = 基础冷却 / (1 + `reactionHaste`)，最低 0.3 秒，逐敌人、逐反应计时。
- **反应伤害请求**：`{ source: 'status', canCrit: false, procDepth: depth + 1, tags: ['reaction', <id>] }`（熔池跳伤 `['reaction','meltdown','dot']`，崩解 `['reaction','collapse']`）。`DamageCalc.statMultiplier` 遇到 `reaction` 标签**只乘 `reactionDamagePct`**（Pin 已含伤害 / 元素 / 精英加成，避免二次相乘）；outgoing 修饰器、`damageTakenMult`、雷殛标记、脉滞、层倍率照常生效；不暴击、不吸血、不附着元素、不触发命中类词条 / 秘卷。`isDot` 排除 `reaction`（带 `dot` 的熔池除外），所以反应有命中火花与「免疫」提示。
- **归属**：反应的 `weaponUid` 取自引发它的武器命中或 `applyStatus` 的 `opts.weaponUid`；技能、秘卷、持续伤害引发的反应没有武器归属，「本武器引发」类词条不触发（有意为之）。
- **引爆** `ICombat.detonate(enemy, opts)`：只入队。拒绝（返回 `null`）：敌人不存活、depth ≥ 2、该敌人引爆冷却 0.5 秒未就绪、身上没有元素状态、预算或队列已满。三种齐聚且归墟就绪 → 归墟；≥ 2 种 → 身上已有组合中第一个冷却就绪的两两反应；否则「崩解」：按 灼烧 > 蚀化 > 雷殛 取一种，造成 `min(0.3 × 剩余持续伤害, 30S) × mult`（雷殛为 `min(0.5 × power, 30S) × mult` 并重新弹射一次），不消耗状态、不派发 `'enemy:reaction'`。**与设计文档的差异**：直接引爆（depth 0）延后到下一次 flush（约一帧）执行；引爆冷却内再来的引爆若能找到本帧 / 上一帧入队、尚未执行的引爆，就并入它（强度取较高者、返回那次的结果、不占帧预算），否则照常拒绝——同一次爆头的「点穴」（同帧先到）、贯虹灵炮满蓄（同帧）与「破势」（下一帧）因此合并为一次，不会被先到的弱引爆占掉冷却。「点穴」只在引爆被接受（含合并）时才计 1.2 秒冷却。
- **强制反应** `ICombat.triggerReaction(enemy, id, power, opts?)`：供「涅槃」「蛊种」「劫火」使用，不需要也不消耗元素状态；敌人可以已死（必须传 `opts.point`，只结算范围部分）；被深度 / 预算 / 冷却拒绝时返回 `false`，`ignoreIcd` 跳过冷却；事件 `origin: 'forced'`，`tag` 透传。
- **防递归与预算**：
  - 深度：直接命中（0）引发的反应扩散元素为 depth 1，可再引发**一级**连锁；连锁扩散的元素为 depth 2，不再反应。反应自身伤害 `procDepth = depth + 1`、`source: 'status'`，不会再附着元素。雷殛弹射仍只在 depth 0 时触发。
  - `tryReact` / `detonate` / `triggerReaction` 都**只入队**；效果在 `Combat.update()` 开头的 `reactions.flush()` 执行（处理队列快照，执行中新产生的条目进入下一批）。连锁条目延后 0.15 秒，归墟另有 0.35 秒收束。
  - 每帧最多接受 8 次反应（含引爆、强制）、大爆炸特效 3 个、反应浮字 4 个（同一敌人 0.3 秒一次）；熔池同时最多 4 个；队列上限 32。
  - 击杀那一击：可以引发两两反应（跳过中心伤害与控制，爆炸 / 熔池 / 导流照常），不引发归墟。反应造成的击杀 depth ≥ 1，野火燎原、蚀爆、连环爆等原有连锁按各自 `depth < 2` 规则最多再走一级。野火燎原原本不看深度、以 depth 0 附着，会让反应击杀重新起链：现改为以「击杀那一击的深度 + 1」（最多 2）附着蔓延的灼烧——直接击杀蔓延出的灼烧可再引发一级反应，反应 / 持续伤害击杀蔓延出的不再反应；蔓延本身照旧不受深度限制。
  - `ReactionSystem.clear()`（由 `Combat.clear()` 调用）清空队列、冷却、脉滞、熔池与帧计数，换关不残留。
- **事件与时序**：`DamageResult.reaction` 在第 4 步写入（早于 `enemy.onDamaged` 与 `'enemy:damaged'`）；`'enemy:reaction'` 在 flush 中**效果执行完毕后**派发，载荷 `{ enemy, reaction, point, base, depth, hits, weaponUid?, origin, tag?, centerKilled, stunned }`，已在伤害管线之外，监听者可直接造成伤害（`point` 为复用向量，保存需 `clone()`）。`applyStatus` / `detonate` / `triggerReaction` 不会同步造成伤害，可在任意回调里同步调用；在 `'enemy:damaged'` / `'enemy:killed'` / `'enemy:statusApplied'` 回调里要造成伤害仍包进 `ctx.tasks.delay(0, …)`。
- **可读性**（不新增状态小标 / SfxId / StatusId）：反应浮字（`DamageNumberOpts.kind = 'reaction'`，归墟大号）、每局首次出现某反应的 toast 教学（`ui/ReactionTips.ts`）、敌人血条状态行发光（两种元素 = 可反应呼吸光，三种 = 紫色「归墟就绪」急促光）。
- **新属性**：`reactionDamagePct`（反应伤害）、`reactionHaste`（反应急速）。

## 6. 英雄（`player/Heroes.ts`，id 固定）

| id | 名称 | 定位 | 基础 | 初始武器 |
|---|---|---|---|---|
| `fox` | 赤狐 · 焰尾游侠 | 火焰爆发 | 生命 100 / 护盾 60 / 移速 7.8 | `smg` |
| `falcon` | 雷隼 · 天穹猎手 | 雷电机动 | 生命 90 / 护盾 70 / 额外跳跃 1 | `revolver` |
| `bear` | 岩熊 · 镇山守卫 | 近战坦克 | 生命 140 / 护盾 80 / 移速 7.0 / 减伤 10% | `shotgun` |

- **赤狐**
  - E「燃爆雷」：投掷火焰手雷（2 充能，8 秒），落地/碰撞后 4.5 米爆炸，120 × 技能伤害，必定附着灼烧。
  - Q「九尾狐火」：3 秒内依次放出 9 团追踪狐火，各 60 伤害 + 灼烧（冷却 20 秒）。
  - 被动「余烬」：对灼烧中的敌人伤害 +20%（用 `ctx.combat.addOutgoingModifier` 实现）。
- **雷隼**
  - E「雷暴信标」：投出信标，落地后 5 秒内每 0.5 秒电击 7 米内最多 4 个敌人（45 × 技能伤害，雷殛 100%）（2 充能，10 秒）。
  - Q「鹰眼·裁决」：8 秒内无限弹药（不消耗弹匣）、射速 +40%、每次命中额外向 1 个附近敌人弹射闪电（冷却 25 秒）。
  - 被动「凌空」：二段跳；空中时伤害 +15%；按住空格下落减缓（滑翔）。
- **岩熊**
  - E「裂地重击」：向前小跃后砸地，6 米范围 150 × 技能伤害、强击退、眩晕 1.2 秒（2 充能，9 秒）。
  - Q「磐石壁垒」：8 秒内受到伤害 −50%、立即回满护盾、武器伤害 +25%，结束时释放冲击波（冷却 22 秒）。
  - 被动「厚皮」：护盾恢复延迟 −1 秒；护盾被打破时释放冲击波击退周围敌人（内置冷却 8 秒）。

## 7. 武器（`weapons/`，id 固定）

| id | 名称 | 类别 | 模式 | 要点 |
|---|---|---|---|---|
| `revolver` | 赤铜左轮 | 手枪 | 半自动 | 伤害 38、射速 3.5、弹匣 8、暴击倍率 2.5，极准 |
| `smg` | 蜂鸣冲锋枪 | 冲锋枪 | 全自动 | 伤害 11、射速 13、弹匣 36，散布大 |
| `rifle` | 裂风步枪 | 步枪 | 全自动 | 伤害 18、射速 8、弹匣 30，均衡 |
| `burst` | 三叠点射枪 | 步枪 | 三连发 | 每发 24、弹匣 24、暴击 2.2 |
| `shotgun` | 碎岩霰弹 | 霰弹枪 | 半自动 | 9 弹丸 × 12、射速 1.4、弹匣 6、逐发装填 |
| `sniper` | 鹰隼狙击 | 狙击枪 | 半自动 | 伤害 160、射速 0.9、弹匣 5、暴击 3.0、穿透 2、开镜 |
| `launcher` | 焚城榴弹 | 发射器 | 半自动投射物 | 抛物线、4 米爆炸 110、默认灼烧 |
| `crossbow` | 追魂连弩 | 弩 | 半自动投射物 | 高速弩箭 55、穿透 3 |
| `beam` | 雷弧发射器 | 光束 | 持续 | 25 米光束，约 60 DPS，默认雷殛，命中弹射 |
| `minigun` | 旋风机炮 | 重武器 | 预热全自动 | 预热 0.6 秒、射速 20、弹匣 120、开火时减速 |
| `swarm` | 蜂群飞弹 | 发射器 | 半自动投射物 | 一次 5 枚小型追踪火箭，各 30 伤害 1.8 米爆炸 |
| `flamer` | 朱雀吐息 | 喷火器 | 全自动投射物 | 伤害 7.5、射速 14、弹匣 70，射程约 10 米、穿透 3，默认灼烧 8%；约 69 DPS / 目标，群体灼烧施加器 |
| `stormpod` | 青冥雷蛊 | 发射器 | 半自动弹跳榴弹 | 95 伤害 3.2 米爆炸，撞墙反弹 2 次、触敌或 1.8 秒后爆炸；蚀化 60% + 固有「副·雷」40%，封脉引擎 |
| `magmashot` | 赤蛟霰铳 | 霰弹枪 | 半自动双管 | 8 弹丸 × 11、弹匣 2、逐发装填；灼烧 7% + 固有「副·蚀」每弹丸 6%，熔金破甲 |
| `trinity` | 三才转轮 | 手枪 | 半自动 + 元素轮转 | 伤害 42、射速 3、弹匣 6、暴击 2.4；弹巢按 灼烧 → 雷殛 → 蚀化 轮转出膛（各 45%），换弹从灼烧重来；归墟引擎 |
| `railgun` | 贯虹灵炮 | 蓄能炮 | 蓄力 | 按住蓄力 0.9 秒、松开发射，满蓄 155（未满 20%–100%，按进度平方）；满蓄额外穿透 3 并引爆命中目标的元素状态 |
| `lantern` | 蚀蛊灯 | 蛊灯 | 半自动慢速追踪 | 55 伤害、穿透 6、自动寻敌；蚀化 60% + 固有「蛊种」50%（反应传染给附近敌人） |
| `demon_blade` | 碎刃 | 刀 | 近战 + 刃群（无弹药） | 128 片碎刃组成的刀（2026-10-18 由「魔刀千刃」改名，玩法不变）。左键「斩」：30 / 30 / 60，第三段伸刃到 6 米（一轮 1.1 秒约 109 DPS），斩中回刃气；右键按住「千刃出窍」：刃群追着准星绞杀，半径 2.2 米、每 0.1 秒 6 点（约 60 DPS / 目标、最多 8 个），无视护盾；R 按住「碎刃屏障」挡敌方弹道、受伤 −30%。两者共用刃气（100，出窍 −20/秒）。V「杀气爆发」：碎片聚于一点后炸开（6 米、240，冷却 15 秒）；杀意满时变为「人刀合一」（强化爆发 + 8 秒斩波 / 刃群不耗刃气 / 移速 +15%）。被动「噬灵鬼眼」：用碎刃击杀回复 2% / 5% / 12% 最大生命 |
| `arcchain` | 连珠雷铳 | 雷铳 | 半自动 + 电弧连跳 | 网页原创。伤害 31、射速 3.2、弹匣 12、暴击 2.0，默认雷殛 25%（主目标持续 66 DPS，含换弹；理论 99）；每发命中后电弧依次跳向 12 米内最近的、这一发没打过的敌人，最多 4 跳、每跳 ×0.7、相邻两跳错开 45 ms（打满 5 个一发合计约 86）；被墙挡住的不跳，主弹穿透时只起一串、从最后一个命中的身上起跳 |
| `glaive` | 回雪环刃 | 环刃 | 半自动回旋投掷 | 网页原创。伤害 28、射速 1.5、弹匣 4、暴击 2.0（去程 + 回程各中一次约 84 DPS）；掷出旋转环刃（弹速 38、判定半径 0.34），穿透所有敌人，飞出 24 米、撞墙 / 落地后折返，以 1.25 倍速飞回玩家，回程重新计命中（去程打过的再中一次）、不认墙；飞回 1.6 米内接住返还 1 发（没扣弹药的那一枚——无限弹药期间、传说「无尽」免耗——不返还），一直接住就不用换弹；弹匣打空时还有环刃在外面就先等它回来、不自动换弹，打空后起的换弹被接回的环刃当场中断；弹匣 / 换弹 / 备弹 / 回填类词条与「终焉」「无尽」不出现在它身上 |
| `firecracker` | 爆竹钉铳 | 钉铳 | 全自动 + 黏附引线 | 网页原创。直击 5 + 爆炸 8、射速 6、弹匣 30、暴击 1.8，默认灼烧 10%（持续 DPS 含换弹：盯着一个打、每枚都连环约 73，零散命中约 56；理论 102 / 78）；引线爆炸是 procDepth 1 的衍生伤害、带 `tags: ['fuse']`，不触发命中类词条，但击杀类（击杀回填、涅槃）照认；爆竹钉（弹速 70）钉在敌人身上跟着走，引线 0.9 秒后炸开（半径 2.2 米，吃爆炸范围 / 爆炸伤害加成，不伤自己）；同一名敌人身上叠到 5 枚立刻连环引爆，依次错开 60 ms、每枚 ×1.5；钉在墙 / 地上的到时也炸，敌人先倒下则就地依次炸；场上最多挂 48 枚，超了让最旧的提前炸 |
| `sunchaser` | 逐日机铳 | 机铳 | 全自动 + 升温过载 | 网页原创。伤害 7.2、射速 7 → 13.3（按住约 2.2 秒、约 22 发烧满）、弹匣 70、暴击 1.8（冷枪约 50 DPS，过载约 110，一匣从冷枪打空平均约 97，含 2.6 秒换弹持续约 67、连着打第二匣起约 70）；热度满进入「过载」：每发穿透 +1、伤害 ×1.15、曳光加粗，枪口日芒、打中迸金星；停火 0.5 秒后每秒掉 2.5 热度，换弹不清零、只按每秒 0.25 慢慢掉（换完还剩约三成半，换完后 0.5 秒内不回落）；切枪 / 死亡 / 换关清零；热度显示在准星蓄力环与武器栏计量条（标签「热度」，满了转金），枪上的日轮瞄具也按热度一道道点亮 |

- 共 22 把：Unity 冻结的 18 把（原 11 把 + 武器库扩充 6 把 + 碎刃，详见 `docs/arsenal-expansion.md` 第 3 节与 `docs/demon-blade-v2.md`）+ 网页原创 4 把（连珠雷铳、回雪环刃、爆竹钉铳、逐日机铳）。新武器裸 DPS 63–86（持续 DPS，含换弹：伤害 × 弹匣 ÷ (弹匣 ÷ 每秒发数 + 换弹)；网页原创 4 把同一口径，清群能力靠机制，武器卡上的「秒伤」仍是不含换弹的理论值），反应引擎类压在 63–71，用差额换取反应潜力；贯虹灵炮必须蓄满才划算；碎刃「斩」因必须贴身，允许到约 110。
- **碎刃**（`docs/demon-blade-v2.md`）：`WeaponDef.blade` 非空的武器不走开火状态机，整帧交给 `weapons/demonBlade/DemonBlade` 控制器（右键不开镜、R 不换弹）；根字段描述「千刃出窍」的结算（`damage × fireRate` = 刃群单体秒伤），供描述与词条换算。所有伤害 `source: 'weapon'`，正常吃伤害加成、稀有度、词条、元素附着与命中类效果；每段斩击视为一次开火（`weapon:fired`），射速加成同时加快斩击。没有弹药（`mag 1 / reserve 0`），弹药补给、应急补给与弹匣 / 换弹 / 散布 / 后坐 / 穿透 / 爆头类词条自动跳过它。
- **武器技能**（V / 鼠标中键，目前只有碎刃的杀气爆发 / 人刀合一）：冷却由控制器持有、全局一条（两把碎刃互切不能刷技能），受「技能急速」影响、不受英雄技能冷却缩减影响，换关保留、开新局清零；伤害不吃「技能伤害」。`IPlayer.lunge()`（受控突进）保留在契约里，当前没有武器使用。
- 新开火机制只有两种：**元素轮转**（`WeaponDef.cycle`，三才转轮；武器灵纹显示下一发元素）与**蓄力**（`mode: 'charge'` + `chargeTime / chargeMinMult / chargeFullPierce / chargeDetonate`，贯虹灵炮；准星显示蓄力环）。投射物新增 `bounces`（撞墙反弹）。网页原创枪不新增开火模式：各带一个可选的机制字段，节奏照 `semi` / `auto` 走，由 `shoot()` 的分派链交给 `weapons/arsenal/` 结算——**电弧连跳**（`WeaponDef.chain: { hops, range, keep, delay }`，连珠雷铳，`arsenal/ArcChain`：主弹照常命中扫描，命中后排一串延时的跳，第 n 跳伤害 = 主弹这一击 × `keep^n`，到点才找目标；跳弹 `procDepth 1` + `tags: ['chain']`，照常附着元素但不再触发词条效果）；**回旋**（`WeaponDef.projectile` 的 `pierceAll / returnAfter / returnSpeedMult`，回雪环刃，飞行在 `combat/Projectiles`、表现与退弹在 `arsenal/GlaiveReturn`：`ProjectileSpec.returnAfter` 米后或撞墙时折返并回调 `onTurn`，回程每帧对准玩家、不认墙、清空已命中表，进 `catchRadius` 回调 `onCatch` 后消失；伤害只有弹体直击，去程回程都是 `procDepth 0` 的武器命中）；**黏附引线**（`WeaponDef.cracker: { fuse, radius, damage, stack, stackMult, stagger, cap }`，爆竹钉铳，`arsenal/Firecracker`：弹体是不爆炸的直击弹，碰到敌人 / 墙时经 `ProjectileSpec.onStick` 把钉子交给机制模块自己的黏附队列，只在每帧 `update` 里结算；引线到时走 `combat.explode`，请求 `source 'weapon'` + `weaponUid` + `procDepth 1`，伤害 = `cracker.damage` × 本武器伤害倍率 ×（连环时）`stackMult`，带 `noFx`——炸开的样子和脆响由 `fx/guns/FirecrackerFx` 的 `crackerPop` 与机制模块自己出）；**升温过载**（`WeaponDef.ramp: { time, maxRate, coolDelay, coolRate, reloadCoolRate, overdrive: { pierce, damageMult, tracerMult } }`，逐日机铳，`arsenal/SunRamp`：热度 0..1 每帧在 `update` 里走——这一帧扳机按着且打得出去就按 `1 / time` 涨，换弹中按 `reloadCoolRate` 掉，其余在距最后一发 / 换弹结束满 `coolDelay` 秒后按 `coolRate` 掉；`autoFire` 的射击间隔 = `1 / (射速 × (1 + (maxRate − 1) × 热度))`，热度经 `IWeaponSystem.chargeProgress` / `gaugeLabel` 给 HUD；热度满 = 过载，这一发仍是普通命中扫描（`procDepth 0` 的武器命中），只是带上 `ShotMods.pierceBonus`、伤害倍率与 `Ballistics.tracerScale`，机制模块自己不结算伤害；切枪 / 死亡 / 换关清零，暂停期间原样保留）。
- 固有词条 `WeaponDef.innate`：生成实例时放在词条最前面，不占名额、不随稀有度放大、不会被重复抽到。
- 掉落权重 `WeaponDef.dropWeight`（默认 1）：三才转轮、贯虹灵炮、蚀蛊灯与网页原创的连珠雷铳、回雪环刃、爆竹钉铳、逐日机铳为 0.8，碎刃为 0.6。
- 稀有度决定伤害倍率与词条数（普通 0 / 精良 1 / 稀有 1 / 史诗 2 / 传说 3 + 1 个传说特性）。
- 反应类词条 10 个（副·焚 / 副·雷 / 副·蚀〔按射速归一化为每次命中几率〕、化合、回元、疾化、乘隙、化盾、破势、蛊种）与传说特性 4 个（合璧〔同一敌人按最短反应冷却限频，避免雷殛叠层眩晕锁死；可抽条件比文档的 `canReact` 窄，只允许带元素或元素轮转的武器——合璧附加的是本发实际元素，物理弹即使有副元素词条 / 满蓄引爆也无元素可附加，按文档会出现完全无效的传说，因此物理的贯虹灵炮 / 赤铜左轮只有随机到元素时才能抽到合璧〕、轮回、涅槃、鼎沸），词条池 19 → 29、传说 6 → 10，见设计文档第 4–5 节。
- 物理武器在精良及以上有 35% 概率带随机元素（含 railgun）；自带元素的武器保持默认元素：launcher、flamer、magmashot、trinity 为火（trinity 实际按轮转出膛），beam 为雷，stormpod、lantern 为蚀。
- 稀有度随章节提升：第一章以普通/精良为主，第三章常见史诗；`luck` 属性提高高稀有度权重。
- 强化：商店强化台，费用 `50 × (level + 1) × (1 + 0.3 × chapter)`，最多 5 级。
- 瞄准（右键）：只有武器系统写 `ctx.cameraFx.fovKick`（负数 = 放大），玩家控制器读取它来设置 FOV。持碎刃时右键只用于切换形态，不写 `fovKick`。

## 8. 敌人（`enemies/`，id 固定）

| id | 名称 | 行为 | 基础（难度 1） |
|---|---|---|---|
| `grunt` | 沙匪刀客 | 近战冲锋，0.35 秒举刀前摇后劈砍，偶尔突进 | 生命 80，速度 6.5，伤害 12 |
| `archer` | 骨弩手 | 保持 12–20 米，发射 3 发慢速弩矢，横移 | 生命 70，伤害 8/发 |
| `brute` | 铁甲盾卫 | 缓慢逼近，12 米内蓄力 0.8 秒后冲锋 | 生命 160 + 护甲 140，冲锋伤害 25 |
| `bomber` | 爆骸虫 | 冲向玩家，2.5 米内引信 0.6 秒后自爆（4 米 30 伤害）；被提前击杀时爆炸伤害其他敌人 | 生命 45，速度 8.5 |
| `wisp` | 幽灵飞灯 | 飞行，悬停横移，发射追踪光球 | 生命 60 + 护盾 40，伤害 10 |
| `shaman` | 巫祝 | 保持距离，在玩家脚下施放 1.2 秒预警的法阵（3.5 米 22 伤害），定期给周围友军加护盾 | 生命 90 + 护盾 80 |
| `mortar` | 重炮兵 | 缓慢，抛射 3 发带地面预警的炮弹 | 生命 150 + 护甲 60，伤害 20 |
| `marksman` | 狙击手 | 远距离，激光瞄准 1.5 秒，开火前 0.25 秒锁定位置（可闪避），命中 30 | 生命 80 |

- 精英（`elite`）：体型 ×1.25、生命 ×2.6、伤害 ×1.25（EnemyBase 已处理），外加一个词缀：`swift`（+50% 移速与攻速）、`shielded`（额外大量护盾，脱战回盾）、`volatile`（死亡时爆炸）、`frenzied`（低血量时狂暴）。
- 章节敌人池：
  - 第一章：grunt、archer、bomber，第 2 关起加入 brute。
  - 第二章：grunt、archer、wisp、shaman、marksman、bomber。
  - 第三章：全部，含 mortar、brute，精英更多。
- 波次：combat 3 波（第一章）～4 波（第三章），每关总数约 `12 + 章 × 3 + 关 × 1.5`；后一波在上一波剩余 ≤ 2–3 只时进场（第三章 ≤ 2）。elite 关 2 波 + 2–3 个精英。

## 9. Boss（`enemies/bosses/`，id 固定）

- `boss_colossus` **沙暴巨像**（第一章）：约 5 米高的石像。生命 3000 + 护甲 1500，头部为弱点。
  招式：砸地冲击波环（低矮扩散环，可跳过）、5 颗带地面预警的抛物巨石、眼部扫射光束（膝盖高度旋转，需跳过）、50%/25% 血量召唤刀客。二阶段（50%）加快，冲击波变为双环。
- `boss_matriarch` **霜翼妖后**（第二章）：飞行。生命 3200 + 护盾 1800。
  招式：冰棱螺旋弹幕、快速瞄准冰枪齐射、带直线预警的俯冲、召唤冰晶（可击毁的小怪，存活时为 Boss 回盾：每个每秒 1.2% 最大护盾，单个累计最多 10%，耗尽后熄灭）。二阶段弹幕更密、护盾可再生。
- `boss_warlord` **熔心魔将**（第三章）：持焰刃的魔将。生命 4000 + 护盾 1000 + 护甲 1500。
  招式：冲锋并留下火焰地带（持续伤害区）、扇形火焰横扫、陨石雨（大量地面预警）、跃击；二阶段（50%）外圈熔岩区；三阶段（20%）陨石更频繁。
- Boss 的 `def.isBoss = true`；由 StageDirector 在 boss 关刷出并调用 `ctx.ui.setBoss()`。

## 10. 秘卷（`progression/Scrolls.ts`）

- 当前共 119 个，覆盖稀有度 0–4，主题包括：通用伤害、暴击 / 爆头、射速 / 换弹 / 弹匣、元素（火 / 雷 / 蚀）、技能、生存（护盾 / 吸血 / 减伤）、机动、经济、爆炸、「命中时 / 击杀时 / 换弹时 / 受伤时 / 护盾破碎时」触发类，以及少数高风险高回报的传说秘卷。
- 大多数可叠层（maxStacks 2–5），层数越多效果越强；描述里用 `{n}` 或直接写明每层数值。
- 触发类效果监听 `ctx.events`，要检查 `request.procDepth` 防止无限递归；所有属性修饰使用 source `scroll:<id>`，卸载时 `stats.removeSource`。
- **反应秘卷 24 个**（`progression/scrolls/defsReaction.ts`，导出 `REACTION_SCROLLS`，在 `ScrollDefs.ts` 的 `all` 末尾展开），**扩充后当时共 98 个**（原 74 个）。稀有度：普通 5（催化、灵动、雷火符、熔金符、封脉符）/ 精良 4（引雷、引火、引蚀、化劫）/ 稀有 9（化元、点穴、爆焰、熔铸、锁灵、三才印 + 英雄专属狐火引雷、蚀羽惊雷、熔岩撼地）/ 史诗 4（焚天雷狱、金乌坠、镇岳、归真）/ 传说 2（混元、劫火）。逐条描述与实现见 `docs/arsenal-expansion.md` 第 6 节。
  - 新标签（中文原样显示）：`反应`、`焚雷`、`熔金`、`封脉`、`归墟`、`引爆`、`控制`。
  - 反应秘卷监听 `'enemy:reaction'` 时可直接造成伤害；`applyStatus` / `detonate` / `triggerReaction` 可同步调用，显式施加状态一律传 `depth`。
  - **与设计文档 6.3 的差异**：引雷 / 引火 / 引蚀、狐火引雷、蚀羽惊雷、熔岩撼地的附着沿用触发那一击的深度（武器 / 技能直接命中为 0，鹰眼弹射等衍生命中为 1），而不是固定 depth 1——否则它们引发的反应全是 depth 1，爆焰 / 焚天雷狱 / 金乌坠 / 镇岳（只认 depth 0）与熔铸（depth 1 熔金的伤害为 procDepth 2，被拒绝）永远不生效，与 0.3 节流派表把它们列为同一流派核心的意图相悖。它们仍受逐敌 0.3–0.4 秒冷却与概率约束；引雷 / 狐火引雷附加的雷殛与雷属性武器命中一样会弹射一次。
  - 金乌坠的坍缩爆炸另有每帧 3 个完整爆炸特效的预算（同帧被接受的多次熔金 1.5 秒后同帧坍缩），超出的改为 `noFx` + 轻量火星 / 地面光环。
  - 抽取权重（`Scrolls.roll`）：带 `反应` 标签且非英雄专属的秘卷，本局有元素来源（赤狐 / 雷隼、任一武器带元素或副元素 / 轮回 / 万象词条、已有元素秘卷）时 ×1.4，否则 ×0.5；未拥有且属于已投入流派（焚雷 / 熔金 / 封脉 / 归墟）的再 ×1.3。

- **战术秘卷 20 个**（`progression/scrolls/defsTactics.ts`，普通 2 / 精良 6 / 稀有 8 / 史诗 2 / 传说 2），在原 98 个基础上增加切枪、换弹防御、冲刺装填、落地冲击、技能交替、护盾联动与追猎印记。全部注册到宝箱和商店共用抽取池；数值、边界及验证见 `docs/scroll-tactics.md`。临时战斗状态在换关 / 死亡时清空，叠层重新安装，卸载撤销全部监听、任务和修饰器。
- **六张弱势秘卷重做**：化应为盾改为反应预存两次减伤；双诀相生返还前一个技能冷却；凝神装填强化换弹后的三次直接命中；连击心法累积五层战意；流星命中追加物理星芒；聚宝盆每层增加关卡本金和利率。保留名称、ID、稀有度与最大层数，细则见 `docs/scroll-tactics.md`。

## 11. 经济与局外成长

- 商店（每次 4–6 个摊位 + 1 个强化台）：武器（价格按稀有度 60/100/160/240/360 × (1 + 0.25 × chapter)）、秘卷（80–220）、生命药剂（40，回复 40%）、弹药箱（20，补满备弹）。
- 局外天赋（`progression/Meta.ts`，存 localStorage）：约 10 项、每项 5 级、价格 60/120/200/300/450 魂晶，例如生命强化（+8 生命/级）、护盾强化（+6）、武器精通（+4% 伤害）、致命（+2% 暴击）、迅捷（+0.15 移速）、装填（+5% 换弹）、元素亲和（+3% 元素触发）、技能急速（+5%）、财富（+8% 金币）、幸运（+1）。

## 12. 关卡生成（`world/`）

- 竞技场式关卡：combat 约 56 × 56 米，Boss 约 64 × 64 米；地面 y = 0；四周高墙（8–12 米）加装饰。
- 掩体 12–22 个（箱子、矮墙、柱子，高 1.2–3 米）、2–4 个高台（1.5–3 米）配台阶（每阶 ≤ 0.45 米，走过去自动抬升），Boss 场中央保持开阔。
- 刷怪点 10–16 个，距玩家出生点 ≥ 14 米；奖励点在中心附近；传送门点在远端。
- 主题：desert（沙地、砂岩、暖阳、橙雾）、frost（雪、冰蓝、冷光、青雾）、inferno（玄武岩、发光熔岩裂缝、红雾、偏暗）。
- 同材质的静态几何合并（`BufferGeometryUtils.mergeGeometries`）以减少 draw call；太阳光开阴影（阴影相机覆盖竞技场）；关卡固定 2 个点光源（武器枪口 1 个、特效 3 个常驻，总数固定以免着色器重编译）。
- 天空：大球体渐变 shader（`skyTop` / `skyBottom`），配合雾。

## 13. UI / HUD（`ui/`）

- 主菜单（开始游戏 → 选英雄、天赋、设置、操作说明）、英雄选择卡片、暂停菜单（继续 / 设置 / 放弃本局 / 回主菜单）、设置（灵敏度、FOV、音量、画质、伤害数字、屏震、反转 Y）、结算界面。
- 秘卷三选一模态框（按稀有度着色的卡片）。
- HUD：生命 / 护盾条、弹药、两个武器槽（名称 + 稀有度色）、Q/E 技能冷却环与充能、冲刺充能、金币、关卡标签与波次、剩余敌人数、动态准星（随 `weapons.currentSpread` 张开）、命中 / 暴击 / 击杀标记、受击方向指示、低血量暗角、护盾破碎闪光、Boss 血条（护盾 / 护甲 / 生命分层）、敌人头顶血条（受伤或精英时显示，含分层与状态图标）、交互提示（武器对比信息）、提示消息队列、大标题横幅、黑幕淡入淡出、Tab 面板（秘卷与属性）。
- 元素反应相关：血条状态行身负两种元素时呼吸发光（`is-reactive`）、三种齐聚时紫色急促发光（`is-primed`，「归墟就绪」）；准星蓄力环（读 `weapons.chargeProgress`，满蓄转金）；武器徽记优先显示 `WeaponDescription.elementLabel`（三才转轮为三色「三」徽记，Tab 面板显示「三相 轮转」）；每局每种反应首次出现时 toast 教学（`ReactionTips`，记录在 `run.flags['rx:<id>']`）。
- 碎刃相关（`docs/demon-blade-v2.md` 第 9 节）：武器槽标题前的碎刃去向徽记（斩 / 千刃 / 屏障 / 爆发，切换时翻入），弹药位换成刃气数字（低于 25% 变红），徽记下方前几次提示「右键 千刃出窍 · R 屏障」；人刀合一期间武器槽边框与准星紫色脉动；武器槽左侧的武器技能图标（冷却环 + 外圈杀意充能环，满时换成「合」并发光）；刀在手时准星换成左右两道弧形括号，敌人在下一段斩击范围内时收紧。全部读 `IWeaponSystem.bladeHud / weaponSkill`，缺省按普通武器显示。
- 风格：东方奇幻（墨色、朱红、鎏金），系统字体（"Microsoft YaHei", "PingFang SC", sans-serif），不引用外部字体或图片。

---

## 14. 技术架构

### 14.1 目录与所有权

| 路径 | 负责人 | 说明 |
|---|---|---|
| `src/core/*`、`src/main.ts`、`index.html`、配置文件 | 架构（冻结） | 契约、主循环、输入、事件、随机、属性、任务调度 |
| `src/world/Collision.ts` | 架构（冻结） | AABB 碰撞世界 |
| `src/enemies/EnemyBase.ts`、`src/enemies/Registry.ts` | 架构（冻结） | 敌人基类与注册表 |
| `src/world/**`（除 Collision.ts） | 世界 | StageDirector、NavGrid、关卡生成、主题、传送门 |
| `src/player/**` | 玩家 | PlayerController、Heroes 与技能 |
| `src/weapons/**` | 武器 | WeaponSystem、武器定义、第一人称模型、掉落模型 |
| `src/enemies/**`（除 bosses/、EnemyBase、Registry） | 敌人 | EnemyManager、8 种敌人、精英词缀、Waves |
| `src/enemies/bosses/**` | Boss | 三个 Boss |
| `src/combat/**` | 战斗 | Combat（伤害管线、状态）、ProjectileSystem |
| `src/progression/**` | 成长 | Meta、RunPlan、Scrolls、Loot、Interaction |
| `src/fx/**`、`src/audio/**` | 表现 | 粒子 / 伤害数字 / 各种特效、程序化音效与音乐 |
| `src/ui/**` | UI | 所有 DOM 界面与样式 |
| `src/assets/**` | 美术接入 | AssetLibrary（读 `public/assets/manifest.json`、预加载 GLB）、SkinnedBody（人形骨骼蒙皮）、PartsRig（部件骨架）、RigidParts（刚体部件：枪）、StaticAttachment（挂点武器）、EnemyArt、HumanoidBind（绑定姿势约定） |
| `src/dev/**` | 开发工具 | 不进正式流程：白模导出（`artExport.ts`） |
| `art/**`、`public/assets/**` | 美术管线 | 资产登记、管线脚本、源资产；发布产物与清单只由 `assetctl.py publish` 写入 |

每个负责人**只修改自己目录下的文件**，可以在自己目录里新建文件。必须保留占位文件里的导出名与构造签名（`new X(ctx)`）。

### 14.2 上下文与生命周期

- `Game` 构造全部系统并挂到 `ctx`（`GameContext`，见 `core/types.ts`）。系统之间只通过 `ctx.xxx` 的**接口**交互，不要 import 其他负责人的具体类（例外：`enemies/Waves.ts` 可以 import `enemies/bosses/index.ts` 里的 `bossIdForChapter`，StageDirector 可以 import `enemies/Waves.ts` 里的 `buildWaves`）。
- 构造函数里**不要访问其他系统**；订阅事件、读取其他系统放在 `init()`（所有系统构造完之后调用一次）。
- `clear()`：每次换关与开新局时调用（清掉本关的敌人、投射物、掉落、交互物、特效等）。`ctx.tasks.clear()` 会清掉非常驻任务。
- 每帧更新顺序（仅 `playing` 状态）：`player → weapons → enemies → projectiles → combat → loot → interact → stage → scrolls → tasks`；表现层 `fx → audio → ui` 每帧都会更新（非 playing 状态用真实 dt）。
- `ctx.time.now` 是累计的**游戏时间**（暂停时不走），冷却与计时一律基于它或 dt。
- 渲染：主场景 `ctx.scene` + `ctx.camera` → 清深度 → 第一人称武器场景 `ctx.viewScene` + `ctx.viewCamera`（FOV 60，位于原点朝 −Z）。
- 相机：玩家控制器每帧设置 `ctx.camera` 的位置与旋转（`rotation.order = 'YXZ'`，yaw = 0 朝 −Z），并读取 `ctx.cameraFx`（震动由 fx 写入，`fovKick` 只由武器写入）。
- 模态框：`ctx.game.openModal()` 冻结玩法并释放鼠标；UI 在点击处理函数里**同步**调用回调与 `ctx.game.closeModal()`（重新锁定鼠标需要用户手势）。

### 14.3 约定

- 单位：米 / 秒 / 弧度，Y 向上。实体 `position` 为脚底中心。模型朝 +Z 建模，`root.rotation.y = facing`，`facing = atan2(dx, dz)`。
- 玩法随机用 `ctx.rng`；纯视觉随机可以用 `Math.random`。
- 金币变化：修改 `ctx.run.coins` 后必须 `ctx.events.emit('coins:changed', ...)`。
- 伤害一律走 `ctx.combat.damageEnemy / damagePlayer / explode`，不要直接改血量。
- 击杀、伤害统计、魂晶（击杀部分）、killHeal / killShield / lifesteal 由 Combat 负责；清关魂晶与 `stagesCleared` 由 StageDirector 负责。
- 热路径避免每帧分配：复用模块级临时向量；几何体 / 材质做模块级缓存；每关创建的对象在 `clear()` / `unload()` 中移除并释放（共享缓存的几何体不要释放）。
- 敌人头顶血条由 UI 负责（读 `ctx.enemies.list`）；伤害数字由 Fx 负责（Combat 调用 `ctx.fx.damageNumber`）。
- 关卡临时物体（技能召唤物、Boss 危险区、信标等）挂到 `ctx.stageGroup`，换关时自动移除；配合 `ctx.tasks`（非常驻任务换关时自动清除）驱动。注意任务被清除时不会回调，所以不要依赖任务结束来移除物体。
- 临时开关放在 `ctx.run.flags`（例如 `infiniteAmmo`：雷隼 Q 期间 >0，武器射击不耗弹；换关时 Game 会归零）。
- 调试：URL 加 `?debug` 开启（`window.__game` / `window.__ctx`，F1 无敌、F2 清怪、F3 秘卷、F4 掉武器、F6 +1000 金币，未锁定鼠标也能转视角）。
- 美术资产：清单里绑定到某敌人的骨骼网格会在 `StandardEnemy.init` 自动替换脚本身体部件（武器挂件与发光提示件保留，判定仍是胶囊）；
  资产缺失或加载失败时自动退回程序化模型。URL 加 `?classic` 强制使用程序化模型（A/B 对比、排查问题）。
  人形敌人约定把 `HumanoidRig` 存在 `this.rig`，绑定姿势统一由 `assets/HumanoidBind.ts` 定义。
  非人形敌人、Boss 用通用部件骨架（`assets/PartsRig.ts`，骨骼 = 模型的非网格节点路径）；武器挂件按挂点名（`xxx.name = '...'`）绑定。
  枪（第一人称与掉落共用 `buildGunModel`）用刚体部件（`assets/RigidParts.ts`）：活动部件必须是分组节点（弹匣、转轮等），
  中空瞄具、弩箭、弓弦按名字保留程序化（`WeaponModels.PROCEDURAL_PARTS`）；改动这些节点的层级或位置会让骨架指纹对不上，美术资产随之退回程序化模型，需要重新导出白模。
  第一人称手臂由 `Viewmodel.buildArm` 生成，分组名 `arm_r` / `arm_l` 是美术手臂（每位英雄一套）的挂点名。

### 14.4 契约变更

`core/types.ts` 等冻结文件如需修改，不要自己改：先在自己的代码里绕过去，并在完成报告的「契约变更请求」中写明原因与建议改法，由集成阶段统一处理。

#### 变更记录：武器库扩充与元素反应（`docs/arsenal-expansion.md` 第 10 节）

契约阶段一次性落地，全部为可选字段 / 新键 + 编译桩，向后兼容；之后反应系统、新武器、词条、秘卷、UI 五条流并行实现。

- `core/types.ts`
  - `StatKey` 追加 `reactionDamagePct`、`reactionHaste`。
  - `StatusId` 之后新增：`ReactionId`（`thunderfire | meltdown | veinseal | abyss`）、`REACTION_IDS`、`REACTION_NAMES`、`REACTION_COLORS`、`REACTION_TAG = 'reaction'`、`DetonateOutcome`（`ReactionId | 'collapse'`）、`StatusApplyOpts`（`depth / weaponUid / reactionScale`）、`TriggerReactionOpts`（`depth / weaponUid / point / ignoreIcd / fixedBase / scale / tag`）、`DetonateOpts`（`power / mult / depth / weaponUid / point`）。
  - `DamageResult.reaction?: ReactionId | null`（可选：BossBase.ts 与 Bomber.ts 手写了字面量）。
  - `GameEvents['enemy:reaction']`：`{ enemy, reaction, point, base, depth, hits, weaponUid?, origin: 'status' | 'detonate' | 'forced', tag?, centerKilled, stunned }`。
  - `ICombat.applyStatus` 增加可选 `opts?: StatusApplyOpts`；新增 `triggerReaction(enemy, id, power, opts?) => boolean` 与 `detonate(enemy, opts) => DetonateOutcome | null`（都只入队，不同步造成伤害）。
  - `DamageNumberOpts.kind` 增加 `'reaction'`，并追加 `text? / color? / big?`。
  - `WeaponDescription.elementLabel?: string`（特殊元素显示，如「三相」）；`IWeaponSystem.chargeProgress?: number`（蓄力进度 0..1）。
- `core/Stats.ts`：`BASE_STATS` 与 `STAT_INFO` 追加「反应伤害」「反应急速」（均为 pct）。
- 编译桩：`Combat.triggerReaction` 返回 `false`、`Combat.detonate` 返回 `null`、`applyStatus` 透传 `opts.depth`；`DamageNumbers` 的 `Kind` 加 `'reaction'`。反应系统流随后替换为正式实现。
- weapons 模块内部共享接口：`FireMode` 加 `'charge'`；`ProjectileParams.bounces`（默认 0）；`WeaponDef` 加 `innate / cycle / chargeTime / chargeMinMult / chargeFullPierce / chargeDetonate / dropWeight`（默认 `[] / null / 0 / 0.2 / 0 / false / 1`）；`WeaponRuntime` 加 `cycleIndex / rxnHasteUntil`；`ResolvedWeapon.rxnHaste`。
- `ui/labels.ts`：`WEAPON_NAMES` 追加 6 把新武器（之后任何流都不改）。
- 约定：`run.flags['rx:<reactionId>']` 由 UI 写入，表示本局已提示过该反应（每局新建 RunState 自动重置）。
- 新文件：`combat/Reactions.ts`（ReactionSystem）、`progression/scrolls/defsReaction.ts`（24 个反应秘卷）、`ui/ReactionTips.ts`（反应首次提示）。

#### 变更记录：魔刀千刃改名为碎刃（2026-10-18）

只改玩家可见的名字与武器描述，玩法、数值、技能名不变。武器 id 仍是 `demon_blade`，代码目录 `weapons/demonBlade/` 与贴图 `T_DemonBlade_*` 的文件名都不动。描述去掉了原作人物与地名，改为原创设定。本文与代码注释里的旧名一并换成「碎刃」，下面的历史记录同样按新名书写。

#### 变更记录：碎刃 v2 重做（2026-10-06，`docs/demon-blade-v2.md`）

用户要求按《刺客伍六七》原作从零重做碎刃，旧的双形态实现整体移除（归档在 `archive/demon-blade-v1/`）。下面的旧记录只作历史保留。

- `core/types.ts`
  - 删除 `WeaponForm`、`IWeaponSystem.activeForm / formMorphProgress / formStrikeTime / meleeInRange`、`WeaponDescription.formNames`、事件 `'weapon:formChanged' / 'weapon:skillImpale'`、`IBladeFx` 与 `IFx.blade`、`ProjectileVisual 'blade'`、`ProjectileSpec.bladeFragmentIndex / bladeWeaponUid` 及 `IProjectileSystem` 的碎片召回方法。
  - 新增 `BladeMode`、`BladeHudState`、`IWeaponSystem.bladeHud?`、`WeaponSkillState.charge?`（杀意充能环）、`DamageRequest.bypassShield?`（`Combat → applyLayers` 跳过护盾层）、`ProjectileWard` 与 `IProjectileSystem.setWard()`（敌方投射物穿过挡弹圆盘时销毁并回调）。
  - `resetForRun(startingWeaponId)` 去掉 `startingForm` 参数。
- weapons 模块内部：`WeaponDef.melee / skill / rangedSkill / recall / perProjectileAmmo` 合并为 `blade: DemonBladeParams | null`；`FireMode` 去掉 `'melee'`、`ReloadStyle` 去掉 `'recall'`；`isDualForm / formMode / weaponSkillFor` 改为 `isBlade`；`ResolvedWeapon.meleeElementChance` 删除；`WeaponRuntime.form` 删除；`ViewmodelState` 的形态 / 挥砍字段合并为 `blade: BladePoseInput | null`。
- 新目录 `weapons/demonBlade/`：`BladeShape`（128 片 Voronoi 碎刃，纯函数）、`BladeModel`（碎刃合并几何 + 每片变换纹理、刀根 / 刀柄贴图）、`BladeSwarm`（世界刃群）、`BladeView`（第一人称）、`BladeEffects`（斩波、魂力光点）、`DemonBlade`（玩法控制器）。删除 `DemonBladeModel / BladeSkill / Melee / BladeFlight / BladeFx / BladeArcs` 与检视页 `blade-range`。
- 贴图：`public/assets/weapons/T_DemonBlade_Hilt_D.webp / _E.webp`，由 `art/pipeline/demon_blade_textures.py` 从用户确认的设计图裁出。
- `SfxId` 新增 `'blade_swarm'`（千刃出窍期间的绞杀颗粒）与 `'blade_eye'`（噬灵鬼眼睁眼）；`blade_throw / blade_dash` 的配方改为「千刃出窍 / 杀气聚合」。

#### 变更记录：碎刃（`docs/demon-blade.md` 第 10 节，已被 v2 取代）

契约阶段一次性落地（清单见设计稿 10.12），全部为可选字段 / 新键 + 编译桩，向后兼容，现有 17 把武器行为不变；之后逻辑（L）、表现（V）、玩家·HUD·音效·文档（P）三条流并行实现。

- `core/types.ts`
  - `ProjectileVisual` 追加 `'blade'`（旋转飞刃，细拖尾）。
  - `SfxId` 追加 `blade_swing / blade_hit / blade_throw / blade_recall / blade_morph / blade_dash / blade_impale`（挥砍破风 / 斩击命中 / 飞刃投掷 / 召回 / 变形 / 突进 / 千刃贯穿）。
  - `GameEvents` 追加 `'weapon:formChanged' { weapon, form }`（变形**开始**时派发，`form` 为目标形态）与 `'weapon:skillUsed' { weapon, skillId }`。
  - `IPlayer` 追加 `isLunging`、`lunge(dir, dist, time, iframes?, exitSpeed?) => boolean`、`cancelLunge()`：受控突进沿水平方向匀速移动，走正常碰撞（被墙挡住提前结束）、期间忽略移动 / 冲刺 / 跳跃输入、竖直速度为 0；`iframes > 0` 时 `invulnerableTime = max(当前, iframes)`；结束时水平速度 = `dir × exitSpeed`；新的覆盖进行中的，teleport / 死亡 / 新开一局结束它。
  - 新类型 `WeaponForm = 'melee' | 'ranged'`、`WeaponSkillState { id, name, glyph, key, cooldownRemaining, cooldownTotal, active }`（复用对象，读取后不要保存引用）。
  - `IWeaponSystem` 追加可选 `activeForm / formMorphProgress / formStrikeTime / weaponSkill`（未实现时 UI 按普通武器显示）；`WeaponDescription` 追加 `formNames? / skill? { name, key, description, cooldown }`。
  - 新接口 `IBladeFx`（`slashArc / slashHit / mark / impale / dashTrail / recall`）与必填的 `IFx.blade`。
- `core/Input.ts`：`Action` 追加 `'weaponSkill'`（`KeyV` + 鼠标中键 `button 1`）；中键 `mousedown` / `auxclick` `preventDefault`（防浏览器自动滚动 / 中键粘贴）。
- `combat/Projectiles.ts`：敌方投射物在玩家 `(isDashing || isLunging) && invulnerableTime > 0` 时穿身而过；`'blade'` 投射物的细拖尾。
- weapons 模块内部共享接口：`FireMode` 加 `'melee'`（只由 `formMode()` 返回，不写在任何 def 上）、`WeaponKind` 加 `'blade'`、`ReloadStyle` 加 `'recall'`；`ProjectileParams.fanFixed`（默认 `false`）；`MeleeSegment / MeleeParams / WeaponSkillParams`；`WeaponDef` 加 `melee / skill / recall / perProjectileAmmo`（默认 `null / null / false / false`）与 `isDualForm / formMode / comboCycleTime`；`ResolvedWeapon.damageMult / meleeElementChance`；`WeaponRuntime.form`；`ViewmodelState` 加 `form / morphT / swing / swingP / swingHitP / blades / bladesMax / skillT / strikeT`（`createViewmodelState()`）与 `onSlash / onSlashHit`。
- 编译桩（各流随后替换）：`PlayerController.lunge` 返回 `false`（技能原地结算）、`Fx.blade` 为空实现、`'blade'` 暂用 shard 外观、7 个占位音色。
- `ui/labels.ts`：`WEAPON_NAMES.demon_blade`；`CONTROLS` 右键说明补「持碎刃时切换形态」，新增 V / 中键「武器技能」。
- 约定：武器技能冷却全局一条（WeaponSystem 持有，换关保留、开新局清零）；HUD 只读 `IWeaponSystem` 的可选字段，不 import weapons 模块。

#### 变更记录：权威关卡、首领备战商店与审查修复（提交 7351e37–c71dd77 及 2026-10-06 修复）

这三个提交直接改了冻结文件而未走契约变更请求；此处补记，并写明随后修复时对同一批文件的改动。均向后兼容。

- `core/types.ts`
  - `ILoot.spawnShop(center, facingYaw?)` 由 `void` 改为返回 `() => void`：幂等的清理函数，移除该商店的交互与道具碰撞（StageDirector 换关时调用，Game 清空掉落后再调用也安全）。
  - 新增 `EnemyPlacement` 战术站位，`WavePlan` 条目加 `placement? / arrivalDelay? / label? / hint? / spawnAnchors?`。
  - 新增 `AdventureInfo`（探索状态：遭遇、补给点、房区、路径、备战商店 `preparation`），`IStageDirector.exploration?` 只读暴露给 HUD。
  - 白盒检视页使用的 `whitebox / artInspectionViews / artBrief` 不属于契约：检视页把 `ctx.stage` 断言为具体的 `StageDirector` 读取，正式代码不得依赖。
- `core/Game.ts`
  - 静态引入开发用 `PerformanceMeter`，只在 `?perf=1` 时构造；`setInspectionView()` 供检视页替换渲染相机，玩家相机与操作不变。
  - 修复：`loadStage()` 返回 `boolean`。关卡搭建抛错时提示并回到主菜单，不再停在黑屏且输入锁定。
- `world/StageDirector.load()` 语义补充：权威平面图搭建失败（缺编组、入口不可达、数据错误）时记录错误、提示，并改用程序化备用地图载入本关；备用地图也失败才向 Game 抛出。
- `core/Input.ts` / `core/MouseLookFilter.ts`
  - 指针锁定优先请求原始输入（`unadjustedMovement`），不支持时回退。
  - 尖峰过滤：大位移暂存，下一事件够快或前后事件同向即确认；`endFrame()` 调用 `flush()` 结算合并成单个事件、随后鼠标静止的甩枪；硬上限按单轴 400。
- 商店服务：生命 / 护盾与弹药为可重复购买的付费服务；场上仍有敌人时所有摊位拒绝交易（防止首领战中退回备战商店反复回血）。
- 构建：生产包只含 `index.html`；`npm run build:labs` 才包含 `whitebox-lab.html`。检视页存档键在每次读写时按页面判断，带或不带 `.html` 后缀的路径都写入隔离存档。
