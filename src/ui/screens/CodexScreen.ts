/**
 * 图鉴（照译 Unity G/UI/Screens/CodexScreen.cs，样式 css/screens/codex.css）：主菜单里打开，不挡游戏；返回回主菜单。
 *   上：标题 + 总收录数；四个页签（武器 / 秘卷 / 敌人 / 灵宠，各带「已收录 / 总数」与新条目红点）；
 *   左：一页 12 格（4 × 3）——缩略图（CodexThumbs 现拍的模型图；秘卷使用独立纹样）+ 名字；未收录的模型图染黑成剪影、名字写「？？？」；
 *       新收录的角上有朱印「新」，选中看过就清掉；
 *   右：选中条目的详情——大图、名字、副标题、标签、描述；武器写基础数值与固有特性，秘卷按 1 层和叠满的描述，敌人写打法要点与基础数值，
 *       灵宠写攻击 / 被动 / 灵技 / 觉醒；未收录的只写怎么收录（敌人另写出没的章）。
 *   下：页码、上一页 / 下一页（也可以 Q / E 换页签，← → 在格子边上翻页）、返回。
 * 缩略图每帧最多拍一张，先拍选中的，再拍当前页；拍好之前显示单字占位。
 */
import type { EnemyDef, GameContext, ScrollDef, WeaponInstance } from '../../core/types';
import { ELEMENT_NAMES, RARITY_NAMES } from '../../core/types';
import type { PetDefView } from '../PetData';
import { chapterTitle, scrollRichText } from '../ScreenData';
import { PALACE_CARDS } from '../codex/Codex';
import { type Codex, type CodexCatalog, type CodexEntry, type CodexKind, CODEX_COLUMNS, CODEX_KINDS, CODEX_PER_PAGE, KIND_NAMES, describeEnemy, lockedHint, pageCount, wrapPage } from '../codex/Codex';
import type { CodexThumbs } from '../codex/CodexThumbs';
import { ClayStudy } from '../codex/ClayStudy';
import { isClay } from '../../enemies/palace/ClayBody';
import { sfx } from '../dom';
import { el, setText, show, text, toggle } from '../toolkit/el';
import { mark } from '../toolkit/Marks';
import { scrollEmblem } from '../toolkit/ScrollEmblems';
import { UIFontRole, warmup } from '../toolkit/UIFonts';
import { type BlockState, UIScreen } from '../toolkit/UIRouter';
import { CinnabarHi, GoldHi, type RGBA, css, elementColor, lerpColor, rarityColor, rgb, withAlpha } from '../toolkit/UITheme';
import { btn, card, easeOut, num, num1, scroll, scrollPainting } from './ScreenKit';

export const CODEX_ID = 'codex';

/** 保留品质色，给深色底上的细字补亮度。 */
function labelColor(color: RGBA): string {
  return css(lerpColor(color, [1, .97, .91, 1], .33));
}

interface Cell {
  button: HTMLButtonElement;
  frame: HTMLDivElement;
  thumb: HTMLDivElement;
  badge: HTMLDivElement;
  glyph: HTMLDivElement;
  name: HTMLDivElement;
  entry: CodexEntry | null;
}

const MODE_NAMES: Record<string, string> = { semi: '半自动', auto: '全自动', burst: '点射', beam: '光束', spinup: '预热连射', charge: '蓄力' };

export class CodexScreen extends UIScreen {
  readonly id = CODEX_ID;
  override get blockState(): BlockState | null {
    return null;
  }
  override get freezeTime(): boolean {
    return false;
  }
  override get defaultFocus(): HTMLElement | null {
    return this.cells[0]?.entry ? this.cells[0].button : this.backBtn;
  }

  private readonly tabs: HTMLButtonElement[] = [];
  private readonly tabCounts: HTMLDivElement[] = [];
  private readonly tabDots: HTMLDivElement[] = [];
  private readonly cells: Cell[] = [];
  private frame!: HTMLDivElement;
  private heroThumb!: HTMLDivElement;
  private heroFrame!: HTMLDivElement;
  private study?: ClayStudy;
  private studyButton!: HTMLButtonElement;
  private chips!: HTMLDivElement;
  private statGrid!: HTMLDivElement;
  private traits!: HTMLDivElement;
  private total!: HTMLDivElement;
  private pageLabel!: HTMLDivElement;
  private heroGlyph!: HTMLDivElement;
  private dName!: HTMLDivElement;
  private dSub!: HTMLDivElement;
  private dDesc!: HTMLDivElement;
  private dFoot!: HTMLDivElement;
  private prevBtn!: HTMLButtonElement;
  private nextBtn!: HTMLButtonElement;
  private backBtn: HTMLButtonElement | null = null;
  private openedAt = 0;
  kind: CodexKind = 'weapon';
  page = 0;
  selected: CodexEntry | null = null;

  constructor(private readonly ctx: GameContext, private readonly book: Codex, private readonly catalog: () => CodexCatalog, private readonly thumbs: CodexThumbs | null, private readonly now: () => number) {
    super();
  }

  get pageCount(): number {
    return pageCount(this.catalog().of(this.kind).length);
  }

  /** 当前页显示的条目 */
  get pageEntries(): CodexEntry[] {
    return this.cells.filter((c) => c.entry).map((c) => c.entry!);
  }

  /** 当前页的缩略图都拍好了（或确认拍不了） */
  get pageThumbsReady(): boolean {
    return this.cells.every((c) => !c.entry || !this.thumbs || this.thumbs.ready(c.entry));
  }

  get detailName(): string {
    return this.dName?.textContent ?? '';
  }

  get detailText(): string {
    return this.dDesc?.textContent ?? '';
  }

  protected build(): HTMLElement {
    const ctx = this.ctx;
    const root = el('sf-codex-screen', null, 'codex');
    el('sf-backdrop sf-menu-sub__backdrop', root);
    this.frame = el('sf-frame sf-codex', root);
    const head = el('sf-panel__head sf-panel__head--split', this.frame);
    const titles = el('sf-panel__titles', head);
    text('sf-panel__title', titles, '图鉴', UIFontRole.Title);
    text('sf-panel__sub', titles, '旅途中遇到的敌人、获得的物品和结契的灵宠都会跨局保留。');
    this.total = text('sf-codex__total', head, '', UIFontRole.Number);

    const tabRow = el('sf-codex__tabs', this.frame);
    for (const k of CODEX_KINDS) {
      const b = card(ctx, 'sf-codex__tab', tabRow, () => this.select(k));
      b.dataset.name = 'codex-tab-' + k;
      text('sf-codex__tabname', b, KIND_NAMES[k], UIFontRole.Title);
      this.tabCounts.push(text('sf-codex__tabcount', b, '', UIFontRole.Number));
      this.tabDots.push(el('sf-codex__dot', b));
      this.tabs.push(b);
    }

    const body = el('sf-codex__body', this.frame);
    const grid = el('sf-codex__grid', body);
    for (let i = 0; i < CODEX_PER_PAGE; i++) {
      const button = card(ctx, 'sf-codex__cell', grid, () => this.pick(i));
      button.dataset.name = 'codex-cell-' + i;
      button.addEventListener('focusin', () => this.pick(i));
      const frame = el('sf-codex__thumbframe', button);
      const thumb = el('sf-codex__thumb', frame);
      const glyph = text('sf-codex__glyph', frame, '', UIFontRole.Title);
      const badge = text('sf-seal sf-codex__new', button, '新', UIFontRole.Title);
      const label = el('sf-codex__label', button);
      mark('lock', label);
      const name = text('sf-codex__name', label, '', UIFontRole.Title);
      this.cells.push({ button, frame, thumb, badge, glyph, name, entry: null });
    }

    const detail = el('sf-codex__detail', body);
    this.heroFrame = el('sf-codex__heroframe', detail);
    this.heroThumb = el('sf-codex__herothumb', this.heroFrame);
    this.heroGlyph = text('sf-codex__heroglyph', this.heroFrame, '', UIFontRole.Title);
    this.studyButton = btn(ctx, '旋转查看', 'sf-btn--sm sf-codex__study', this.heroFrame, () => {
      const e = this.selected;
      if (!this.thumbs || !e || e.kind !== 'enemy' || !isClay(e.id) || !this.book.isUnlocked(e.kind, e.id)) return;
      this.study ??= new ClayStudy(ctx, root, this.thumbs, () => this.onBack());
      this.frame.inert = true;
      this.study.open(e.id, e.name, PALACE_CARDS[e.id][1]);
    });
    this.dName = text('sf-codex__dname', detail, '', UIFontRole.Title);
    this.dSub = text('sf-codex__dsub', detail, '');
    this.chips = el('sf-codex__chips', detail);
    const sv = scroll('sf-codex__dscroll', detail);
    this.dDesc = text('sf-codex__ddesc', sv, '', UIFontRole.Body, true);
    this.statGrid = el('sf-codex__stats', sv);
    this.traits = el('sf-codex__traits', sv);
    this.dFoot = text('sf-codex__dfoot', sv, '');

    const foot = el('sf-panel__foot', this.frame);
    this.prevBtn = btn(ctx, '上一页', 'sf-btn--sm', foot, () => this.prevPage());
    this.prevBtn.dataset.name = 'codex-prev';
    this.pageLabel = text('sf-codex__page', foot, '', UIFontRole.Number);
    this.nextBtn = btn(ctx, '下一页', 'sf-btn--sm', foot, () => this.nextPage());
    this.nextBtn.dataset.name = 'codex-next';
    text('sf-panel__hint', foot, 'Q / E 换类别　　← → 在边上翻页');
    el('sf-grow', foot);
    this.backBtn = btn(ctx, '返回', 'sf-btn--primary', foot, () => this.close());
    return root;
  }

  override onOpen(arg?: unknown): void {
    this.openedAt = this.now();
    if (typeof arg === 'string' && (CODEX_KINDS as readonly string[]).includes(arg)) this.kind = arg as CodexKind;
    this.page = 0;
    this.selected = null;
    void warmup('图鉴武器秘卷敌人灵宠新？', UIFontRole.Title);
    this.showPage();
    this.tick();
  }

  override onBack(): boolean {
    if (!this.study?.active) return false;
    this.study.close();
    this.frame.inert = false;
    this.studyButton.focus({ preventScroll: true });
    return true;
  }

  override onClose(): void {
    this.study?.close();
    this.frame.inert = false;
    this.book.flush();
    this.thumbs?.releaseRig();
  }

  // ───────────── 页签 / 翻页 ─────────────

  /** 换页签（回到第一页、选中第一条） */
  select(k: CodexKind): void {
    if (k === this.kind && this.selected) return;
    this.kind = k;
    this.page = 0;
    this.selected = null;
    this.showPage();
  }

  /** 翻到某一条所在的页签和页并选中它 */
  reveal(e: CodexEntry | null): boolean {
    if (!e) return false;
    const i = this.catalog().of(e.kind).indexOf(e);
    if (i < 0) return false;
    this.kind = e.kind;
    this.page = Math.floor(i / CODEX_PER_PAGE);
    this.selected = e;
    this.showPage();
    return true;
  }

  nextPage(): void {
    this.goPage(this.page + 1);
  }

  prevPage(): void {
    this.goPage(this.page - 1);
  }

  /** 翻到某一页（超出两端就绕回）；选中这一页第一条 */
  goPage(p: number): void {
    this.page = wrapPage(p, this.pageCount);
    this.selected = null;
    this.showPage();
    sfx(this.ctx, 'ui_confirm');
  }

  private showPage(): void {
    const book = this.book, cat = this.catalog();
    const list = cat.of(this.kind);
    this.page = Math.min(Math.max(0, this.page), this.pageCount - 1);
    this.frame.style.setProperty('--progress', book.totalCount / Math.max(1, cat.total) * 100 + '%');
    this.total.textContent = `收录 ${book.totalCount} / ${cat.total}`;
    CODEX_KINDS.forEach((k, i) => {
      toggle(this.tabs[i], 'sf-codex__tab--on', k === this.kind);
      this.tabs[i].setAttribute('aria-pressed', String(k === this.kind));
      this.tabCounts[i].textContent = `${book.count(k)} / ${cat.of(k).length}`;
      show(this.tabDots[i], book.freshCount(k) > 0);
    });
    this.cells.forEach((c, i) => {
      c.entry = list[this.page * CODEX_PER_PAGE + i] ?? null;
      toggle(c.button, 'sf-codex__cell--empty', !c.entry);
      c.button.disabled = !c.entry;
      this.paintCell(c);
    });
    this.pageLabel.textContent = `第 ${this.page + 1} / ${this.pageCount} 页`;
    this.prevBtn.disabled = this.nextBtn.disabled = this.pageCount <= 1;
    if (!this.selected || !this.cells.some((c) => c.entry === this.selected)) this.selected = this.cells[0].entry;
    this.showDetail();
  }

  private pick(i: number): void {
    const e = this.cells[i]?.entry;
    if (!e || e === this.selected) return;
    this.selected = e;
    this.showDetail();
  }

  // ───────────── 格子 ─────────────

  private paintCell(c: Cell): void {
    const e = c.entry;
    toggle(c.button, 'sf-codex__cell--on', !!e && e === this.selected);
    if (!e) {
      c.name.textContent = c.glyph.textContent = '';
      c.thumb.style.backgroundImage = '';
      c.button.removeAttribute('aria-label');
      scrollPainting(c.frame, null);
      show(c.badge, false);
      return;
    }
    const have = this.book.isUnlocked(e.kind, e.id);
    toggle(c.button, 'sf-codex__cell--locked', !have);
    toggle(c.button, 'sf-codex__cell--boss', e.boss);
    c.name.textContent = have ? e.name : '未收录';
    c.name.style.color = have ? labelColor(e.color) : '';
    c.button.setAttribute('aria-label', have ? e.name : KIND_NAMES[e.kind] + '，未收录');
    show(c.badge, have && this.book.isFresh(e.kind, e.id));
    this.paintThumb(e, have, c.thumb, c.glyph, c.frame);
  }

  /** 缩略图（拍好了用模型图，未收录压黑成剪影）或单字签 */
  private paintThumb(e: CodexEntry, have: boolean, thumb: HTMLElement, glyph: HTMLElement, frame: HTMLElement): void {
    const t = this.thumbs;
    toggle(frame, 'is-locked', !have);
    scrollPainting(frame, have && e.kind === 'scroll' ? (e.def as ScrollDef).rarity : null);
    const url = t && t.hasModel(e) ? t.peek(e) : null;
    if (url) {
      frame.style.borderColor = '';
      // SVG 的 transform 和渐变引用会保留括号，必须作为带引号的 CSS 字符串传入。
      thumb.style.backgroundImage = `url("${url}")`;
      glyph.textContent = '';
      return;
    }
    thumb.style.backgroundImage = '';
    const pending = !!t && t.hasModel(e) && !t.ready(e);
    glyph.replaceChildren();
    if (!have) glyph.textContent = '？';
    else if (e.kind !== 'scroll' || !scrollEmblem(glyph, e.id)) glyph.textContent = e.sign ?? e.name.charAt(0);
    glyph.style.color = have && e.kind !== 'scroll' ? css(e.color) : '';
    glyph.style.opacity = pending ? '0.35' : '1';
    // 已收录的图签描成稀有度色
    frame.style.borderColor = have && !pending ? css(withAlpha(e.color as RGBA, 0.55)) : '';
  }

  // ───────────── 详情 ─────────────

  private showDetail(): void {
    this.onBack();
    show(this.studyButton, false);
    if (this.dDesc.parentElement) this.dDesc.parentElement.scrollTop = 0;
    for (const c of this.cells) {
      const active = !!c.entry && c.entry === this.selected;
      toggle(c.button, 'sf-codex__cell--on', active);
      c.button.setAttribute('aria-pressed', String(active));
    }
    this.chips.replaceChildren();
    this.statGrid.replaceChildren();
    this.traits.replaceChildren();
    const e = this.selected;
    if (!e) {
      this.dName.textContent = this.dSub.textContent = this.dFoot.textContent = this.heroGlyph.textContent = '';
      this.setDesc(this.kind === 'pet' ? '灵宠名录还没有条目。' : '这一类还没有条目。');
      this.heroThumb.style.backgroundImage = '';
      this.heroFrame.style.borderColor = '';
      scrollPainting(this.heroFrame, null);
      toggle(this.heroFrame, 'is-locked', false);
      return;
    }
    const book = this.book;
    const have = book.isUnlocked(e.kind, e.id);
    this.paintThumb(e, have, this.heroThumb, this.heroGlyph, this.heroFrame);
    this.dFoot.textContent = '';
    if (!have) {
      this.dName.textContent = '尚未收录';
      this.dName.style.color = '';
      this.dSub.textContent = KIND_NAMES[e.kind] + '  /  ' + String(this.catalog().of(e.kind).indexOf(e) + 1).padStart(3, '0');
      this.setDesc(lockedHint(e));
      if (e.kind === 'enemy' && PALACE_CARDS[e.id]) this.chip('出没 · 照夜地宫', null);
      else if (e.kind === 'enemy' && e.chapter > 0) this.chip(`出没 · ${chapterTitle(e.chapter)}`, null);
      return;
    }
    show(this.studyButton, !!this.thumbs && e.kind === 'enemy' && isClay(e.id));
    this.dName.textContent = e.name;
    this.dName.style.color = labelColor(e.color);
    this.dSub.textContent = e.subtitle ?? '';
    try {
      if (e.kind === 'weapon') this.describeWeapon(e);
      else if (e.kind === 'scroll') this.describeScroll(e.def as ScrollDef);
      else if (e.kind === 'enemy') this.describeEnemy(e);
      else this.describePet(e.def as PetDefView);
    } catch (err) {
      console.error('[UI] 图鉴详情失败', err);
    }
    if (book.isFresh(e.kind, e.id)) {
      book.markSeen(e.kind, e.id);
      for (const c of this.cells) if (c.entry === e) show(c.badge, false);
      CODEX_KINDS.forEach((k, i) => show(this.tabDots[i], book.freshCount(k) > 0));
    }
  }

  /** 说明是富文本标签（同 Unity dDesc）：秘卷的代价行按 <color> 标红 */
  private setDesc(s: string): void {
    setText(this.dDesc, s);
  }

  private chip(label: string, color: RGBA | null): void {
    const chip = el('sf-chip sf-codex__chip', this.chips);
    const l = text('sf-chip__name', chip, label);
    if (color) {
      l.style.color = labelColor(color);
      chip.style.borderColor = css(withAlpha(color, 0.5));
    }
  }

  private stat(label: string, value: string): void {
    const row = el('sf-codex__stat', this.statGrid);
    text('sf-codex__statk', row, label);
    text('sf-codex__statv', row, value, UIFontRole.Number);
  }

  private trait(body: string, head?: string): void {
    const row = el('sf-codex__trait', this.traits);
    if (head) text('sf-codex__traithead', row, head, UIFontRole.Title);
    text('sf-codex__traittext', row, body, UIFontRole.Body, true);
  }

  private describeWeapon(e: CodexEntry): void {
    const w = e.def as {
      id: string; category: string; element: string; mode?: string; description?: string;
      projectile?: { explosionRadius?: number; returnAfter?: number } | null; chain?: object | null;
    };
    const inst = { uid: -1, defId: w.id, rarity: 0, element: w.element, level: 0, mag: 0, reserve: 0, affixes: [] } as unknown as WeaponInstance;
    const desc = this.ctx.weapons.describe(inst);
    this.dSub.textContent = desc?.category ?? w.category;
    if (desc?.elementLabel) this.chip(desc.elementLabel, GoldHi);
    else if (w.element !== 'none') this.chip(ELEMENT_NAMES[w.element as keyof typeof ELEMENT_NAMES] ?? w.element, elementColor(w.element));
    if (w.mode) this.chip(MODE_NAMES[w.mode] ?? w.mode, null);
    if ((w.projectile?.explosionRadius ?? 0) > 0) this.chip('爆炸', null);
    // 网页原创枪的机制标签（数值在下面的属性行：连跳 / 回旋）
    if (w.chain) this.chip('电弧连跳', null);
    if ((w.projectile?.returnAfter ?? 0) > 0) this.chip('回旋', null);
    this.setDesc(w.description ?? '');
    if (desc) {
      for (const s of desc.stats) this.stat(s.label, s.value);
      for (const t of desc.traits) this.trait(t);
      if (desc.skill) this.trait(`${desc.skill.description}（冷却 ${num1(desc.skill.cooldown)} 秒）`, `武器技能 · ${desc.skill.name}`);
    }
    this.dFoot.textContent = '以上为未强化的基础数值。品阶和流派固定，锻造品质和词条随掉落变化。';
  }

  private describeScroll(s: ScrollDef): void {
    this.chip(RARITY_NAMES[s.rarity] ?? '', rarityColor(s.rarity));
    if (s.maxStacks > 1) this.chip(`最多 ${s.maxStacks} 层`, null);
    if (s.heroOnly) this.chip(`${this.ctx.heroes.find((h) => h.id === s.heroOnly)?.name ?? s.heroOnly} 专属`, GoldHi);
    // Unity DescribeScroll：dDesc = Describe(1)、叠满一层另列 Describe(maxStacks)；高风险卷的代价行是红色富文本
    const one = scrollRichText(s, 1);
    this.setDesc(one);
    if (s.maxStacks > 1) {
      const full = scrollRichText(s, s.maxStacks);
      if (full && full !== one) this.trait(full, `叠满 ${s.maxStacks} 层`);
    }
  }

  private describeEnemy(e: CodexEntry): void {
    const d = e.def as EnemyDef;
    if (PALACE_CARDS[e.id]) this.chip('序章 · 照夜地宫', null);
    else if (e.chapter > 0) this.chip(chapterTitle(e.chapter), null);
    if (e.boss) this.chip('首领', CinnabarHi);
    if (d.element && d.element !== 'none') this.chip(ELEMENT_NAMES[d.element], elementColor(d.element));
    if (d.flying) this.chip('飞行', null);
    this.setDesc(describeEnemy(e));
    if (e.boss) return;
    this.stat('生命', num(d.hp));
    if ((d.armor ?? 0) > 0) this.stat('护甲', num(d.armor!));
    if ((d.shield ?? 0) > 0) this.stat('护盾', num(d.shield!));
    this.stat('移速', num1(d.speed));
    if (d.damage > 0) this.stat('伤害', num(d.damage));
    this.dFoot.textContent = '基础数值（难度 1）；越往后的关卡生命与伤害越高，精英另有词缀。';
  }

  private describePet(p: PetDefView): void {
    this.chip(p.rarityName, rgb(p.rarityColor));
    if (p.element !== 'none') this.chip(ELEMENT_NAMES[p.element], elementColor(p.element));
    if (p.role) this.chip(p.role, null);
    this.setDesc(p.lore ?? '');
    if (p.attackDesc) this.trait(p.attackDesc, '攻击');
    if (p.passiveDesc) this.trait(p.passiveDesc, p.passiveName ? `被动 · ${p.passiveName}` : '被动');
    if (p.skillDesc) this.trait(`${p.skillDesc}（冷却 ${num1(p.skillCooldown)} 秒）`, p.skillName ? `灵技 · ${p.skillName}` : '灵技');
    if (p.awakenDesc) this.trait(p.awakenDesc, '觉醒');
  }

  // ───────────── 每帧 / 键盘 ─────────────

  /** 在最左 / 最右一列再往外按：翻页 */
  override onNavigate(dx: number, dy: number): boolean {
    if (this.study?.active) {
      this.study.rotate(dx * .21, dy * .068);
      return true;
    }
    if (dx === 0) return false;
    const i = this.cells.findIndex((c) => c.button === document.activeElement);
    if (i < 0) return false;
    const col = i % CODEX_COLUMNS, row = Math.floor(i / CODEX_COLUMNS) * CODEX_COLUMNS;
    if (dx < 0 && col === 0) {
      this.prevPage();
      this.focusCell(row + CODEX_COLUMNS - 1);
      return true;
    }
    if (dx > 0 && col === CODEX_COLUMNS - 1) {
      this.nextPage();
      this.focusCell(row);
      return true;
    }
    return false;
  }

  private focusCell(i: number): void {
    for (let k = Math.min(Math.max(0, i), this.cells.length - 1); k >= 0; k--)
      if (this.cells[k].entry) {
        this.cells[k].button.focus();
        return;
      }
  }

  /** Q / E 换页签 */
  onKey(code: string): boolean {
    if (this.study?.active) {
      if (code === 'Space') this.study.replay();
      return code === 'Space' || code === 'KeyQ' || code === 'KeyE';
    }
    const i = CODEX_KINDS.indexOf(this.kind);
    const n = CODEX_KINDS.length;
    if (code === 'KeyQ') this.select(CODEX_KINDS[(i+n-1)%n]);
    else if (code === 'KeyE') this.select(CODEX_KINDS[(i+1)%n]);
    else return false;
    this.defaultFocus?.focus({ preventScroll: true });
    return true;
  }

  override tick(): void {
    if (this.study?.active) {
      this.study.tick();
      return;
    }
    const k = easeOut((this.now() - this.openedAt) / 0.28);
    this.frame.style.opacity = String(Math.round(k * 1000) / 1000);
    this.frame.style.translate = `0px ${(14 * (1 - k)).toFixed(2)}px`;
    const t = this.thumbs;
    if (!t) return;
    // 缩略图：每帧拍一张，先拍选中的，再拍这一页的
    if (this.selected && !t.ready(this.selected)) this.shoot(this.selected);
    else {
      const c = this.cells.find((x) => x.entry && !t.ready(x.entry));
      if (c?.entry) this.shoot(c.entry);
    }
  }

  private shoot(e: CodexEntry): void {
    this.thumbs!.get(e);
    const have = this.book.isUnlocked(e.kind, e.id);
    for (const c of this.cells) if (c.entry === e) this.paintThumb(e, have, c.thumb, c.glyph, c.frame);
    if (e === this.selected) this.paintThumb(e, have, this.heroThumb, this.heroGlyph, this.heroFrame);
  }
}
