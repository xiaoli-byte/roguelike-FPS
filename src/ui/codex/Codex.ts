/**
 * 图鉴数据（照译 Unity P/Progression/Codex.cs：Codex 存档段 + CodexEntry + CodexCatalog + Lore）：
 * 武器 / 秘卷 / 敌人（含首领）/ 灵宠，首次获得（敌人：首次交手）时收录；新收录的条目带「新」标记，图鉴里看过之后清掉。
 * 存档：{ "weapon": [...], "scroll": [...], "enemy": [...], "pet": [...], "fresh": ["enemy:apsara", …] }——认不出的 id 原样保留，只是不计进收录数。
 * 网页存 localStorage（CODEX_KEY；Unity 是存档文件里的 codex 段，M11d 存档迁移时并进去）。
 * 条目清单由 CodexCatalog 按来源表建：武器按定义表顺序，秘卷按稀有度再按注册顺序，敌人只列 Unity 图鉴有的（ENEMY_ORDER / BOSS_CARDS），
 * 按章、章内照 Unity 的 [Defs] 序（章末是首领；附属单位不单列），灵宠按名录顺序。
 * 本文件不 import 运行时模块（测试按 data: URL 直接加载）。
 */

export const CODEX_KEY = 'gunflame.codex.v1';
export const CODEX_KINDS = ['weapon', 'scroll', 'enemy', 'pet'] as const;
export type CodexKind = (typeof CODEX_KINDS)[number];
export const KIND_NAMES: Record<CodexKind, string> = { weapon: '武器', scroll: '秘卷', enemy: '敌人', pet: '灵宠' };

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export class Codex {
  private readonly unlocked: Record<CodexKind, string[]> = { weapon: [], scroll: [], enemy: [], pet: [] };
  private readonly lookup: Record<CodexKind, Set<string>> = { weapon: new Set(), scroll: new Set(), enemy: new Set(), pet: new Set() };
  private readonly fresh = new Set<string>();
  private readonly listeners: ((kind: CodexKind, id: string) => void)[] = [];
  private dirty = false;
  /** 条目清单（收录数只数清单里有的；UIManager 建好后给） */
  catalog: CodexCatalog | null = null;

  constructor(private readonly storage: Store | null = null) {
    try {
      const raw = storage?.getItem(CODEX_KEY);
      if (raw) this.restore(raw);
    } catch (err) {
      console.warn('[UI] 图鉴存档读不了，从空的开始', err);
    }
  }

  /** 新收录了一条（类别, id）：局内提示用 */
  onUnlocked(fn: (kind: CodexKind, id: string) => void): () => void {
    this.listeners.push(fn);
    return () => {
      const i = this.listeners.indexOf(fn);
      if (i >= 0) this.listeners.splice(i, 1);
    };
  }

  isUnlocked(kind: CodexKind, id: string | null | undefined): boolean {
    return !!id && this.lookup[kind].has(id);
  }

  /** 新收录、还没在图鉴里看过 */
  isFresh(kind: CodexKind, id: string | null | undefined): boolean {
    return !!id && this.fresh.has(`${kind}:${id}`);
  }

  /** 按收录先后的 id（含认不出的） */
  unlockedIds(kind: CodexKind): readonly string[] {
    return this.unlocked[kind];
  }

  /** 某一类收录了几条（只数条目清单里有的；没有清单时数全部） */
  count(kind: CodexKind): number {
    const list = this.catalog?.of(kind);
    if (!list) return this.unlocked[kind].length;
    let n = 0;
    for (const e of list) if (this.isUnlocked(kind, e.id)) n++;
    return n;
  }

  get totalCount(): number {
    return CODEX_KINDS.reduce((n, k) => n + this.count(k), 0);
  }

  /** 某一类里还没看过的新条目数 */
  freshCount(kind: CodexKind): number {
    let n = 0;
    for (const e of this.catalog?.of(kind) ?? []) if (this.isFresh(kind, e.id)) n++;
    return n;
  }

  /** 收录一条：第一次收录返回 true（记「新」标记、稍后写盘、通知）；已经收录过、id 为空返回 false。不在清单里的 id 也收 */
  unlock(kind: CodexKind, id: string | null | undefined): boolean {
    if (!id || this.lookup[kind].has(id)) return false;
    this.lookup[kind].add(id);
    this.unlocked[kind].push(id);
    this.fresh.add(`${kind}:${id}`);
    this.dirty = true;
    for (const fn of this.listeners.slice()) {
      try {
        fn(kind, id);
      } catch (err) {
        console.error(err);
      }
    }
    return true;
  }

  /** 在图鉴里看过了：清掉「新」标记 */
  markSeen(kind: CodexKind, id: string | null | undefined): void {
    if (id && this.fresh.delete(`${kind}:${id}`)) this.dirty = true;
  }

  /** 清空（测试 / 调试） */
  clear(): void {
    for (const k of CODEX_KINDS) {
      this.unlocked[k].length = 0;
      this.lookup[k].clear();
    }
    this.fresh.clear();
    this.dirty = true;
  }

  capture(): string {
    const o: Record<string, string[]> = {};
    for (const k of CODEX_KINDS) o[k] = this.unlocked[k].slice();
    o.fresh = [...this.fresh];
    return JSON.stringify(o);
  }

  /** 宽容读取：某一项不是字符串数组就当空；重复的 id 去重 */
  restore(json: string): void {
    this.clear();
    this.dirty = false;
    let o: Record<string, unknown> | null = null;
    try {
      const v = JSON.parse(json) as unknown;
      if (v && typeof v === 'object' && !Array.isArray(v)) o = v as Record<string, unknown>;
    } catch {
      o = null;
    }
    if (!o) return;
    const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length > 0) : []);
    for (const k of CODEX_KINDS)
      for (const id of strings(o[k]))
        if (!this.lookup[k].has(id)) {
          this.lookup[k].add(id);
          this.unlocked[k].push(id);
        }
    for (const key of strings(o.fresh)) this.fresh.add(key);
  }

  /** 有改动就写盘（界面每秒 / 关图鉴时调；Unity SaveSoon） */
  flush(): void {
    if (!this.dirty) return;
    this.dirty = false;
    try {
      this.storage?.setItem(CODEX_KEY, this.capture());
    } catch {
      /* ignore */
    }
  }
}

// ───────────── 条目清单 ─────────────

export type RGBA4 = readonly [number, number, number, number];

/** 图鉴里的一条（名字、章节、稀有度、对应的定义） */
export interface CodexEntry<D = unknown> {
  kind: CodexKind;
  id: string;
  name: string;
  /** 名字下面的一行（武器类别、秘卷稀有度、敌人定位、灵宠称号） */
  subtitle: string;
  /** 主题色（稀有度色、元素色、首领朱砂） */
  color: RGBA4;
  /** 出没的章（敌人；0 = 不分章） */
  chapter: number;
  boss: boolean;
  note?: string;
  sign?: string;
  def: D;
}

export interface WeaponSrc { id: string; name: string; category: string; element: string; path?: { tier: string; style: string; color: string } }
export interface ScrollSrc { id: string; name: string; rarity: number }
export interface EnemySrc { id: string; name: string; isBoss?: boolean; rank?: string; flying?: boolean; element?: string; placement?: string }
export interface PetSrc { id: string; name: string; title: string; rarityName: string; rarityColor: number }

export interface CatalogSources {
  bestiary?: Readonly<Record<string,{order?:number;title?:string;text:string}>>;
  weapons: readonly WeaponSrc[];
  scrolls: readonly ScrollSrc[];
  enemies: readonly EnemySrc[];
  pets: readonly PetSrc[];
  rarityName(r: number): string;
  rarityColor(r: number): RGBA4;
  elementColor(e: string): RGBA4;
}

const PAPER: RGBA4 = [0.937, 0.894, 0.8, 1], PAPER2: RGBA4 = [0.784, 0.725, 0.6, 1], CINNABAR_HI: RGBA4 = [1, 0.353, 0.235, 1];
const hex = (n: number): RGBA4 => [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1];

/** 不单列的附属单位（蜃景分身、炭童余烬）；复燃的炭童算炭童；测试场用的首领不列 */
export const HIDDEN_ENEMIES = new Set(['mirage_toad_decoy', 'tantong_ember', 'boss_proxy', 'boss_hazard_lab']);
export const ENEMY_ALIAS: Record<string, string> = { tantong_reborn: 'tantong' };

/**
 * 图鉴列哪些敌人、按什么顺序（照 Unity：EnemyRoster.All / Registry<BossDef>.All 按各定义类的 [Defs(order)] 排，同章内照它排，首领排在本章敌人之后）。
 * id → Unity 的 [Defs] 序。网页注册表里还有 Unity 图鉴没有的：旧三英雄时代的名册（grunt / archer / brute / bomber / wisp / shaman / mortar /
 * marksman、boss_colossus / boss_matriarch，只剩旧白盒关的兜底在用）和首领的附属件（狐巫冰壁、寒霜冰晶、吊鼎锁扣、龙卷风柱）——不在表里的不列
 * （收录记录照样留着，只是不计数，同 Unity 认不出的 id）。
 */
// 网页序章有自己的编制。章号 0 也用于未分类卡片，地宫守军单独排在第一章之前。
export const PALACE_CARDS: Readonly<Record<string, readonly [number, string]>> = {
  clay_guard: [60, '甬道两侧的陶俑每逢换防，裙甲上的青纹便会依次亮起。看见他提剑过肩，就往侧面闪，趁他收剑时还击。'],
  clay_archer: [70, '守灯人说，望楼上最后消失的总是那顶紫冠。远处的弩手抬弩后，等青线停住再横移躲箭。蓄力时击中头部能打断瞄准。'],
  clay_hurler: [80, '生前背着朱陶瓮给地宫添灯，成俑后却朝活人泼火。举罐时击中头部可打断投掷。避开落点，等余火熄灭后再靠近。'],
  clay_bulwark: [90, '最后一班殿卫把守夜灯封进胸甲，盔顶的蓝焰至今未熄。举盾时朝上方露出的头部射击，或绕到侧后。打碎盾牌能令它踉跄。'],
};

export const ENEMY_ORDER: Readonly<Record<string, number>> = {
  // 第一章 100 起
  jerboa_blade: 100, scorpion_archer: 110, mirage_toad: 120, tomb_beast: 130, apsara: 140, fire_rat: 150, sand_wraith: 160,
  // 第一章精英和宝怪（网页原创，docs/ch1-elites-bosses.md）170 起
  scarab_general: 170, feiyi: 171, band_camel: 172, nine_deer: 173, yong: 174, tribute_ostrich: 175,
  // 第二章 200 起
  jiaoren: 200, xingxing: 210, xuangui: 220, frost_crab: 230, qingniao: 240, ice_puffer: 250, haozhi: 260, fox_witch: 270, lantern_jelly: 280, fuzhu: 290, ice_whale: 295,
  // 第三章 300 起
  tantong: 300, huodou: 302, iron_ox: 310, tuo: 311, bifang: 320, mamian: 321, firecracker: 370, fire_crow: 375, founder: 380, nuo: 385,
  // 川藏高原 400 起（Lore 里没有，章 = 0，排在最后）
  marmot: 400, tiangou: 410, aoyin: 420, leiyak: 421, jufu: 430, manman: 440, liangu: 450, dijiang: 460, qiongqi: 470,
};

/** 首领：id → [Defs 序, 名字, 称号]（Unity BossDef 的 name / title；网页注册表的名字有的把称号拼在后面，图鉴照 Unity 分开写） */
export const BOSS_CARDS: Readonly<Record<string, readonly [number, string, string]>> = {
  boss_hanba: [10, '旱魃', '赤地之源'],
  boss_shen: [11, '蜃', '海市主'],
  boss_zhulong: [12, '烛龙', '人面蛇身 · 其瞑乃晦'],
  boss_warlord: [13, '熔心魔将', '熔火深渊的统帅'],
  boss_kunpeng: [20, '鲲鹏', '北冥之鱼 · 化而为鸟'],
  boss_qilin: [30, '火麒麟', '祝融炉心 · 守炉神兽'],
  boss_kui: [40, '夔', '一足之雷'],
  boss_feilian: [41, '飞廉', '风伯'],
  boss_huashe: [42, '化蛇', '人面豺身 · 鸟翼蛇行'],
};

/** 名册 id → 图鉴 id（别名换成本体，附属单位返回 null） */
export function codexEnemyId(rosterId: string | null | undefined): string | null {
  if (!rosterId || HIDDEN_ENEMIES.has(rosterId)) return null;
  return ENEMY_ALIAS[rosterId] ?? rosterId;
}

const ROLES: Record<string, string> = { assault: '突击', flank: '侧袭', ranged: '远程', precision: '狙击', artillery: '炮击', support: '辅助' };

/** 敌人的定位（站位角色 + 飞行）；没有站位数据的写「敌人」 */
export function roleName(e: EnemySrc): string {
  const role = e.placement ? ROLES[e.placement] ?? '辅助' : '敌人';
  return e.flying ? `${role} · 飞行` : role;
}

export class CodexCatalog {
  private readonly lists: Record<CodexKind, CodexEntry[]>;

  constructor(src: CatalogSources) {
    const elemental = (e: string | undefined, fallback: RGBA4) => (e && e !== 'none' ? src.elementColor(e) : fallback);
    const weapon: CodexEntry[] = src.weapons.map((w) => ({
      kind: 'weapon', id: w.id, name: w.name,
      subtitle: w.path ? w.path.tier + ' · ' + w.path.style + '流' : w.category,
      color: elemental(w.element, PAPER), chapter: 0, boss: false, def: w,
    }));
    const scroll: CodexEntry[] = src.scrolls
      .map((s, i) => ({ s, i }))
      .sort((a, b) => a.s.rarity - b.s.rarity || a.i - b.i)
      .map(({ s }) => ({ kind: 'scroll', id: s.id, name: s.name, subtitle: `${src.rarityName(s.rarity)}秘卷`, color: src.rarityColor(s.rarity), chapter: 0, boss: false, def: s }));
    const seqOf = new Map<CodexEntry, number>();
    const enemy: CodexEntry[] = [];
    src.enemies.forEach((e) => {
      if (codexEnemyId(e.id) !== e.id) return;
      const note = src.bestiary?.[e.id];
      const card = BOSS_CARDS[e.id] ?? (note?.order ? [note.order,e.name,note.title] as const : undefined);
      const palace = PALACE_CARDS[e.id];
      const order = card ? card[0] : palace?.[0] ?? ENEMY_ORDER[e.id];
      if (order === undefined) return;
      const entry: CodexEntry = card
        ? { kind: 'enemy', id: e.id, name: card[1], subtitle: card[2] ? `首领 · ${card[2]}` : '首领', chapter: loreChapter(e.id), boss: true, color: CINNABAR_HI, def: e }
        : { kind: 'enemy', id: e.id, name: e.name, subtitle: roleName(e), chapter: loreChapter(e.id), boss: false, color: elemental(e.element, PAPER2), def: e };
      // 首领排在本章敌人之后
      seqOf.set(entry, (card ? 100000 : 0) + order);
      if (palace) entry.note = palace[1];
      else if (note) { entry.note = note.text; entry.chapter = 4; }
      enemy.push(entry);
    });
    const chapterOrder = (e: CodexEntry) => PALACE_CARDS[e.id] ? 0 : e.chapter || 99;
    enemy.sort((a, b) => chapterOrder(a) - chapterOrder(b) || seqOf.get(a)! - seqOf.get(b)!);
    const pet: CodexEntry[] = src.pets.map((p) => ({ kind: 'pet', id: p.id, name: p.name, subtitle: `${p.rarityName} · ${p.title}`, color: hex(p.rarityColor), chapter: 0, boss: false, def: p }));
    this.lists = { weapon, scroll, enemy, pet };
  }

  of(kind: CodexKind): readonly CodexEntry[] {
    return this.lists[kind];
  }

  find(kind: CodexKind, id: string | null | undefined): CodexEntry | null {
    return (id && this.lists[kind].find((e) => e.id === id)) || null;
  }

  get total(): number {
    return CODEX_KINDS.reduce((n, k) => n + this.lists[k].length, 0);
  }
}

/** 敌人 / 首领的描述（没写的按定义拼一句） */
export function describeEnemy(e: CodexEntry): string {
  const lore = e.note ?? LORE[e.id]?.[1];
  if (lore) return lore;
  return e.boss ? '镇守一方的首领。' : `${roleName(e.def as EnemySrc)}型敌人。`;
}

export function lockedHint(e: CodexEntry): string {
  switch (e.kind) {
    case 'weapon': return '尚未收录。拾取敌人掉落的武器，或在补给营购入后收录。';
    case 'scroll': return '尚未收录。获得一次这卷秘卷后收录。';
    case 'enemy': return e.boss ? '尚未收录。与这位首领交手后收录。' : '尚未收录。第一次与它交手后收录。';
    default: return '尚未收录。与这只灵宠结契后收录。';
  }
}

export function loreChapter(id: string): number {
  return LORE[id]?.[0] ?? 0;
}

/** 敌人与首领的图鉴描述（打法要点）：id → [章, 描述]（照抄 Unity CodexCatalog.Lore） */
export const LORE: Record<string, readonly [number, string]> = {
  // ── 第一章 · 赤沙古道 ──
  jerboa_blade: [1, '戈壁里成群出没的跳鼠兵，三五只一拥而上，扑斩接交叉斩。弱点：两耳之间的铜铃。'],
  fire_rat: [1, '浑身火毛的鼠妖，蜷成火球滚进人群，死时自爆。整个身体都是弱点，趁它滚过来之前打掉。'],
  scorpion_archer: [1, '披甲的蝎人弩手，躲在远处压制射击。弱点：尾巴弧顶的毒囊。'],
  tomb_beast: [1, '活过来的唐三彩镇墓兽，重甲冲锋，正面极硬。弱点：背上的龟裂，绕到身后打。'],
  apsara: [1, '怀抱琵琶的堕落飞天，悬在半空为同伴赐福。弱点：琵琶的琴轸——先打掉她。'],
  mirage_toad: [1, '躲在岩丘后吊射火球，还会吐出蜃景分身迷惑人。弱点：下颌的喉囊。'],
  sand_wraith: [1, '被旱魃的日火烧成沙的跳鼠兵，潜在沙下逼近，破沙旋斩之后会硬直片刻。'],
  scarab_general: [1, '推着「日丸」倒着走的大蜣螂，《本草纲目》里叫它铁甲将军。丸挡在它前面，打上去只崩一层沙；它把丸蹬出去在墙和残车之间弹，再跑去捡——这时背上的日斑露着。丸打爆了，离得近它会被掀翻、肚皮朝天；半血以后它爬上丸满场碾，一路留下灼地，转弯慢，引它撞墙。弱点：背上的日斑，翻倒时是肚皮。'],
  feiyi: [1, '《山海经》里一个头、两条身子的旱蛇，「见则其国大旱」。头藏在沙下，两条身子从两处拱出来像两条蛇：贴地横扫（跳过去）、立起来往你那边拍（先亮一条线）；身子挡路也挡子弹，打身子只吃三成伤害，出过两招就钻回沙里换个地方。头每隔一阵从两条身子正中钻出来（先鼓一个沙包），近了咬、远了吐三团日火——露头的两秒半是输出窗口。半血后两条身子收成一个圈把你围住、越绞越小，头在圈里从你脚下连咬三口：脚下鼓沙就挪。弱点：额上的日鳞。'],
  band_camel: [1, '背上驮着一支乐队的唐三彩骆驼，古墓里的骆驼载乐俑。四个乐俑按鼓点轮番出招：鼓一响，地上起一圈音波（跳过去）；琵琶甩出扇形的弦光；筚篥先抬管子瞄你，再吹一道跟着人扫的音柱（躲进掩体）；拍板一合，你脚下就炸开（先亮圈）。乐俑能一个个打下来——少一个就少一招，但剩下的拍子越来越急。四个全打掉，骆驼发狂：啐釉浆、刨地冲撞，两个驼峰中间的陶胎裂开、釉浆往外涌。弱点：乐俑的头、骆驼的头；发狂后是驼峰间的空腔。'],
  nine_deer: [1, '从敦煌壁画里走出来的鹿王，救过溺水的人、被那人出卖，从此不信人。一跃十几米、越过你落到身后，起跳的地方留下一张壁画影，地上亮着它跳过的那条线——两秒后影子照着这条线贴地冲过来，让开。它会低头角撞（先亮冲锋线），连跳几次以后停下来回头看你：这一下是破绽，受伤更重。身上的九色随血量从尾巴往头褪成白底，褪得越多影子越多。认真身：影子是扁的，侧着看是一幅画、正着看只有一条线。弱点：头。'],
  yong: [1, '《山海经》里人面四目的大猫头鹰，「见则天下大旱」。栖在塔顶、残墩上不落地，只是盯着你：被它看见的时候护盾一直被抽干、回不来（渴），躲进掩体断它的视线才回盾；它会整只转过来对着你，绕背没用。平时只睁上面一对眼，下面一对也睁开的时候要射日光（掩体挡得住）——这时打它的眼睛，它闭眼跌下来，在地上扑腾三秒。看不见你久了，它叫一声「颙——」换个地方，飞过去的路上会从你身边掠过抓一爪。弱点：头（四目全睁时打眼睛）。'],
  tribute_ostrich: [1, '驮着四罐贡品的鸵鸟，只在金色裂缝后面的天井贡场里出没。不咬人、只管绕着岩台跑，血厚腿快——堵在它前面它会急刹掉头，打疼了它把头埋进沙里（这时撅起来的屁股是弱点）。限时杀掉，整驮贡品都归你；到点它就钻缝跑了。弱点：头。'],
  boss_hanba: [1, '第一章首领。悬浮的干瘦女神，背负白金日轮，所到之处赤地千里。烈日、焦土、赤地三个阶段：日轮扫射、召来沙魇、吸干泉水。躲进阴影里能少受日晒。'],
  boss_shen: [1, '第一章关底三选一之一。壳上驮着一座海市蜃楼的巨蚌，伏在干涸的月牙泉——一片盐湖——湖心。壳合着的时候刀枪不入，出招时才张壳，露出里面那颗蜃珠：打珠（暴击），打壳只吃三成五。合壳一震推出一圈冲击波（跳过）；张大壳、升起蜃珠横扫一道光——墙、盐柱挡得住；吐蜃泡落地留一摊蜃气；呼出蜃气在你身边浮起几座假楼——看着能躲，挡不住珠光。半血前后放出幻影：场边多出几只一模一样的蚌，幻影没有影子、子弹从它身上穿过去，打中真身它们就散。弱点：蜃珠。'],
  boss_zhulong: [1, '第一章关底三选一之一。人面蛇身的赤色大蛇，盘在干涸的月牙泉湖心的石柱上——《大荒北经》：其瞑乃晦，其视乃明。它睁眼就是白昼：日光灼人，站在太阳底下一会儿就开始烫，躲进石柱、盐柱或者它身子的影子里；这时两只眼是弱点。它闭眼就是黑夜：天暗下来，只看得见发光的东西——身上的金箍亮起来，打金箍也算暴击；沙魇从盐里钻出来。吹气为冬（寒气，冻住了走不快）、呼气为夏（热风烧地）、尾巴贴地扫过来（跳过）；半血前后白天里两眼会射出一道日光横扫，掩体挡得住。打身子只吃两成五。弱点：白天的眼睛、黑夜的金箍。'],
  // ── 第二章 · 北冥昆仑 ──
  frost_crab: [2, '巨钳竖在脸前当墙、横着走的坦克，夹击甩人、横扫冲击环；血量低时巨钳碎裂。弱点：背后的鳃缝。'],
  ice_puffer: [2, '飘近之后俯冲、鼓气炸开，留下减速冻雾。整个身体都是弱点，鼓气时还会变大。'],
  jiaoren: [2, '先远投骨矛、再成群突刺的鲛人。弱点：额头的鲛珠，死后会掉下一点回复。'],
  xingxing: [2, '四足狂奔、跳砸冰环、攀上高台，够不着就抛冰块。弱点：额头冰晶。'],
  xuangui: [2, '正面冰壳格挡，缩壳旋转撞墙反弹，过热时翻倒露出散热孔。平时弱点在身后的蛇头。'],
  fox_witch: [2, '躲在同伴身后立冰壁、结霜甲，用照妖镜放冻结光束。打碎她的铜镜，她就只能放追踪狐火。'],
  fuzhu: [2, '精准远程。远远踱步，蓄力射出直线冰光，光下的地面结冰打滑；被逼近就后跳拉开。弱点：胸口冰晶。'],
  haozhi: [2, '刨地冲锋，冲到近前急停竖刺，炸出一圈冰刺后自毁，留下残刺阵。弱点：背上的刺冠。'],
  ice_whale: [2, '炮兵。喷气孔胀亮后喷出冰柱，落点长出挡路的冰棱阵；贴近会昂身拍击。弱点：头顶喷气孔。'],
  lantern_jelly: [2, '漂浮的辅助，光触须连着同伴为它们回血；靠近会放一圈冻电。打它的灯芯能把连线全部打断。'],
  qingniao: [2, '在高处盘旋，冰羽横排扇射，掉血时俯冲换位，飞累了落到柱顶歇脚。弱点：胸口霜晶。'],
  boss_kunpeng: [2, '第二章首领。《庄子》北冥之鱼，化而为鸟：先是冰窟里的鲲，吞吸、猛砸掀冰浪、从脚下破冰潜袭；半血之后化而为鹏，转到空中作战。'],
  // ── 第三章 · 祝融炉心 ──
  huodou: [3, '食火吐火的黑犬，三四只包抄扑咬；吃掉地上的火会变大，吃过火才吐火。弱点：两侧肋间的熔火腹。'],
  tantong: [3, '一米来高的炭块小孩，成群扑抓、抛炭；死后碎成余烬，不补刀会复燃。弱点：头顶的烛芯火苗。'],
  fire_crow: [3, '成群盘旋，轮流点火俯冲撞地爆炸；在空中打爆会炸到同伴。一枪即死。'],
  firecracker: [3, '远远一窝蜂齐射，近身撒地老鼠；引信烧着时打它的火药仓能让它哑炸。弱点：腹部铜火药仓。'],
  founder: [3, '躲在同伴身后往它们身上浇铜甲，近身泼铜；背上的坩埚被打裂就不再浇。弱点：坩埚里的熔铜。'],
  iron_ox: [3, '照镇河铁牛铸成的炉牛，铁甲极硬；胸口炉门只在鼓风吸气、呛火跪倒时敞开——那是打进炉膛的时机。'],
  mamian: [3, '马头狱卒，甩出勾魂索把人拖到身前；射断链子、跳起或冲刺都能挣脱。锁芯被打坏后改用双拳肉搏。'],
  nuo: [3, '跳火傩给附近同伴加赤 / 黑 / 金三张脸之一的光环，隔一阵变一次脸。弱点：傩面，只能从正面打。'],
  bifang: [3, '独脚火鹤，单足立在柱顶高台，「毕—方」两声：一声瞄准、一声射出火矛。打它的腿能让它摔下来。弱点：喙里的炭火。'],
  tuo: [3, '熔岩河里的巨鳄，背负玄武岩甲，潜熔游动、岸边扑咬、甩尾扫人。弱点：脊背的熔岩接缝。'],
  boss_warlord: [3, '铸范大坊的领主，熔火深渊的统帅。一身玄铁甲、角盔、一柄焰刃：烈焰冲锋、火焰横扫、陨石雨、跃击、焰刃连斩。'],
  boss_qilin: [3, '第三章的首领，祝融炉心的守炉神兽。玄鳞形态踏火奔驰、张鳞、饮熔回甲——打断锁链让巨鼎砸下能崩碎它的鳞甲；血量过半后化为焚身。'],
};

/** 分页：总页数（至少 1）、某页的条目、翻页绕回 */
export const CODEX_COLUMNS = 4, CODEX_ROWS = 3, CODEX_PER_PAGE = CODEX_COLUMNS * CODEX_ROWS;

export function pageCount(total: number): number {
  return Math.max(1, Math.ceil(total / CODEX_PER_PAGE));
}

export function wrapPage(p: number, pages: number): number {
  return ((p % pages) + pages) % pages;
}
