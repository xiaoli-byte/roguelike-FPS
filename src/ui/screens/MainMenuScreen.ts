/** 主菜单。保留续玩状态与开局确认，背景由下层 MenuBackdrop 绘制。 */
import type { OpeningPath } from '../../player/skills/illumination';
import type { GameContext } from '../../core/types';
import { debugStartStage, isDemo, final as finalStage, playable } from '../../progression/RunPlan';
import { stageCatalogVersion } from '../../progression/StagePlan';
import { careerItems, firstRunText, forfeitConfirmText, menuHints } from '../ScreenData';
import type { Codex, CodexCatalog } from '../codex/Codex';
import { el, show, text, toggle } from '../toolkit/el';
import { UIFontRole, warmup } from '../toolkit/UIFonts';
import { UIIcon } from '../toolkit/UIIcons';
import { type BlockState, type IScreen, type ScreenRouter, UIScreen } from '../toolkit/UIRouter';
import { mark, type Mark } from '../toolkit/Marks';
import { CODEX_ID } from './CodexScreen';
import { ConfirmScreen } from './ConfirmScreen';
import { CONTROLS_ID } from './ControlsScreen';
import { card, icon, num } from './ScreenKit';
import { SETTINGS_ID } from './SettingsScreen';

export const MAIN_MENU_ID = 'main-menu';
export const HERO_SELECT_ID = 'hero-select';
export const TALENTS_ID = 'talents';

type Suspended = NonNullable<ReturnType<NonNullable<GameContext['game']['suspendedRun']>>>;

/** 主菜单当前档里未完成的征程（续玩档；没有 / 坏档 / 读出错为 null） */
function suspendedOf(ctx: GameContext): Suspended | null {
  try {
    return ctx.game.suspendedRun?.() ?? null;
  } catch (err) {
    console.error('[UI] 读未完成的征程失败', err);
    return null;
  }
}

/**
 * 出征（Unity MenuFlow.StartRun）：有未完成的征程时先弹确认框（不可撤销：旧局按败北结算），确认后才开新局；
 * 没有确认框界面时直接开（ConfirmScreen.ask 当作确认）。返回这次有没有直接开局
 */
export function startNewRun(ctx: GameContext, router: ScreenRouter | null, heroId: string, path?: OpeningPath): boolean {
  const s = suspendedOf(ctx);
  if (s && router) {
    ConfirmScreen.ask(router, { ...forfeitConfirmText(s.stageCode), onConfirm: () => ctx.game.startRun(heroId, path) });
    return false;
  }
  ctx.game.startRun(heroId, path);
  return true;
}

export class MainMenuScreen extends UIScreen {
  readonly id = MAIN_MENU_ID;
  override get blockState(): BlockState | null {
    return null;
  }
  override get freezeTime(): boolean {
    return false;
  }
  override get defaultFocus(): HTMLElement | null {
    return this.suspendedV ? this.continueBtn : this.startBtn;
  }

  private readonly navItems: HTMLButtonElement[] = [];
  private home!: HTMLDivElement;
  private stats!: HTMLDivElement;
  private essence!: HTMLDivElement;
  private codexHint!: HTMLDivElement;
  private startBtn: HTMLButtonElement | null = null;
  private startHint!: HTMLDivElement;
  private continueBtn: HTMLButtonElement | null = null;
  private continueHint!: HTMLDivElement;
  private suspendedV: Suspended | null = null;
  /** 上次看续玩档时的场景清单版本（清单晚到时重看一次） */
  private catalogSeen = -1;
  private offs: (() => void)[] = [];
  /** 被别的页盖住（选英雄、天赋…） */
  covered = false;

  constructor(private readonly ctx: GameContext, private readonly book: Codex | null, private readonly catalog: (() => CodexCatalog) | null) {
    super();
  }

  protected build(): HTMLElement {
    const root = el('sf-menu', null, 'main-menu');
    root.style.pointerEvents = 'none';
    this.home = el('sf-menu__home', root);
    const column = el('sf-menu__column', this.home);
    const brand = el('sf-menu__brand', column);
    const logo = document.createElement('img');
    logo.className = 'sf-menu__title';
    logo.alt = '灵火破晓';
    logo.src = '/assets/ui/title.webp';
    logo.draggable = false;
    logo.addEventListener('error', () => logo.replaceWith(text('sf-menu__fallback', null, logo.alt, UIFontRole.Title)));
    brand.appendChild(logo);
    text('sf-menu__seal', brand, '不\n熄', UIFontRole.Title);
    text('sf-menu__latin', brand, 'SPIRITFIRE  ·  DAWN', UIFontRole.Number);

    const nav = el('sf-menu__nav', column);
    nav.setAttribute('role', 'navigation');
    nav.setAttribute('aria-label', '主菜单');
    const open = (id: string) => () => this.router?.open(id);
    const cont = this.navItem(nav, 'resume', '继续征程', '', () => this.continueRun(), true);
    this.continueBtn = cont.b;
    this.continueHint = cont.hint;
    show(cont.b, false);
    const start = this.navItem(nav, 'flame', '开始游戏', menuHints(null).startHint, () => this.startGame(), true);
    this.startBtn = start.b;
    this.startHint = start.hint;
    this.navItem(nav, 'talent', '天赋', '用魂晶强化之后的每一局', open(TALENTS_ID));
    this.codexHint = this.navItem(nav, 'book', '图鉴', '武器、秘卷、敌人与灵宠', open(CODEX_ID)).hint;
    this.navItem(nav, 'settings', '设置', '画面、声音与按键', open(SETTINGS_ID));
    this.navItem(nav, 'keys', '操作说明', '按键一览', open(CONTROLS_ID));

    const foot = el('sf-menu__foot', this.home);
    const wallet = el('sf-wallet sf-wallet--menu', foot);
    icon(UIIcon.Essence, 'sf-icon--essence', wallet);
    text('sf-wallet__label', wallet, '魂晶');
    this.essence = text('sf-wallet__num', wallet, '0', UIFontRole.Number);
    this.stats = el('sf-menu__stats', foot);
    const hints = el('sf-menu__keys', foot);
    text('sf-key', hints, '↑ ↓');
    text('', hints, '选择');
    text('sf-key', hints, 'Enter');
    text('', hints, '确认');
    return root;
  }

  private navItem(parent: HTMLElement, glyph: Mark, label: string, hint: string, onClick: () => void, primary = false): { b: HTMLButtonElement; hint: HTMLDivElement } {
    const b = card(this.ctx, primary ? 'sf-nav sf-nav--primary' : 'sf-nav', parent, onClick);
    b.dataset.name = 'nav-' + label;
    b.style.pointerEvents = 'auto';
    b.style.setProperty('--order', String(this.navItems.length));
    mark(glyph, b);
    const col = el('sf-nav__text', b);
    text('sf-nav__label', col, label, UIFontRole.Title);
    const h = text('sf-nav__hint', col, hint);
    mark('right', b, 'sf-nav__go');
    this.navItems.push(b);
    return { b, hint: h };
  }

  /** 「开始游戏」：选英雄页（没有选英雄页时直接用第一位英雄出征；有未完成的征程时先确认） */
  startGame(): void {
    if (this.router?.get(HERO_SELECT_ID)) this.router.open(HERO_SELECT_ID);
    else startNewRun(this.ctx, this.router, this.ctx.heroes[0]?.id ?? '');
  }

  /** 有未完成的征程（「继续征程」显示着，I5） */
  get suspended(): Suspended | null {
    return this.suspendedV;
  }

  /** 「继续征程」（Unity MainMenuScreen.ContinueRun）：读续玩档，从那一关开头接着打；读不了（坏档已丢弃、提示由 Game 给）就刷新入口 */
  continueRun(): void {
    let ok = false;
    try {
      ok = this.ctx.game.continueRun?.() ?? false;
    } catch (err) {
      console.error('[UI] 继续征程失败', err);
    }
    if (!ok) this.refresh();
  }

  override onOpen(): void {
    this.setCovered(false);
    for (const off of this.offs.splice(0)) off();
    const r = this.router;
    if (r)
      this.offs.push(
        r.onOpened((s: IScreen) => {
          if (s !== this && this.isOpen) this.setCovered(true);
        }),
        r.onClosed((s: IScreen) => {
          if (s !== this && r.top === this) this.setCovered(false);
        }),
      );
    void warmup('灵火破晓不熄烈焰为弹破此轮回继续征程开始游戏天赋图鉴设置操作说明', UIFontRole.Title);
    this.tick();
  }

  override onClose(): void {
    for (const off of this.offs.splice(0)) off();
  }

  /** 主菜单上返回键不关 */
  override onBack(): boolean {
    return true;
  }

  private setCovered(on: boolean): void {
    this.covered = on;
    toggle(this.home, 'sf-menu__home--covered', on);
    for (const b of this.navItems) b.style.pointerEvents = on ? 'none' : 'auto';
    if (!on) this.refresh();
  }

  /** 刷新魂晶余额、未完成的征程、图鉴收录数与生涯统计 */
  refresh(): void {
    const meta = this.ctx.meta;
    let essence = 0;
    try {
      essence = meta.save.essence;
    } catch {
      essence = 0;
    }
    this.essence.textContent = num(essence);
    this.refreshSuspended();
    if (this.book && this.catalog) this.codexHint.textContent = `武器、秘卷、敌人与灵宠 · 已收录 ${this.book.totalCount} / ${this.catalog().total}`;
    this.stats.replaceChildren();
    let items: ReturnType<typeof careerItems> = null;
    try {
      items = careerItems(meta.save.stats);
    } catch {
      items = null;
    }
    if (!items) {
      let line = '尚无出征记录。';
      try {
        const stages = playable();
        line = firstRunText(stages.length + (stages[0]?.chapter === 0 ? 0 : 1), isDemo(), finalStage().label);
      } catch {
        /* 规划表读不到就只写第一句 */
      }
      text('sf-menu__stat sf-menu__stat--first', this.stats, line);
      return;
    }
    items.forEach((it, i) => {
      if (i > 0) el('sf-menu__dot', this.stats);
      const e = el('sf-menu__stat', this.stats);
      text('sf-menu__statk', e, it.k);
      text('sf-menu__statv', e, it.v, UIFontRole.Number);
    });
  }

  /** 「继续征程」显不显示、两个按钮的小字、谁是主按钮（Unity MainMenuScreen.Refresh 的续玩部分） */
  private refreshSuspended(): void {
    this.catalogSeen = stageCatalogVersion();
    const s = (this.suspendedV = suspendedOf(this.ctx));
    const cont = this.continueBtn, start = this.startBtn;
    if (!cont || !start) return;
    show(cont, !!s);
    cont.style.pointerEvents = this.covered || !s ? 'none' : 'auto';
    toggle(start, 'sf-nav--primary', !s);
    const hero = s ? this.ctx.heroes.find((h) => h.id === s.heroId) : undefined;
    const hints = menuHints(s ? { stageLabel: s.stageLabel, heroName: hero?.name ?? s.heroId, time: s.time, coins: s.coins } : null);
    this.continueHint.textContent = hints.continueHint;
    const preview = !s && debugStartStage();
    this.startHint.textContent = preview ? `选择英雄，试玩 ${preview.label}` : hints.startHint;
  }

  override tick(): void {
    // 场景清单晚到（备选图在不在要看它）：到了就重看一次有没有可以继续的征程
    if (!this.covered && this.catalogSeen !== stageCatalogVersion()) this.refreshSuspended();
  }
}
