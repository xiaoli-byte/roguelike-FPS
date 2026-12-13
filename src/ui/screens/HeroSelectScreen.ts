/** 楼台与菜单共享实时 3D 舞台。燎沿用原版双页，鼯、磐另有可选的流派页。 */
import type { GameContext, HeroDef, StatKey } from '../../core/types';
import { schools, type OpeningPath } from '../../player/skills/illumination';
import { TradeBook } from './TradeBook';
import { skillsAtStart } from './skillText';
import { BASE_STATS, STAT_INFO } from '../../core/Stats';
import { getWeaponDef, hasWeaponDef, hitsPerShot, shotsPerSecond } from '../../weapons/WeaponDefs';
import type { CodexEntry } from '../codex/Codex';
import type { CodexThumbs } from '../codex/CodexThumbs';
import type { HeroPreview } from '../HeroPreview';
import { LAST_HERO_KEY } from './MenuBackdrop';
import type { KeyBinds } from '../KeyBinds';
import { barRatio, cnNum, skillRow } from '../ScreenData';
import { sfx } from '../dom';
import { DIFFICULTY_NAMES, ELEMENT_GLYPH, fmtStat, heroMeta } from '../labels';
import { el, text, toggle } from '../toolkit/el';
import { mark, skillMark, usePortrait } from '../toolkit/Marks';
import { UIFontRole, warmup } from '../toolkit/UIFonts';
import { UIIcon } from '../toolkit/UIIcons';
import { type BlockState, UIScreen } from '../toolkit/UIRouter';
import { Bad, css, elementColor, rgb } from '../toolkit/UITheme';
import { startNewRun } from './MainMenuScreen';
import { card, icon, num, num1, scroll } from './ScreenKit';

export const HERO_SELECT_SCREEN_ID = 'hero-select';
export const HERO_UNLOCK_COST = 300;

const BARS = [
  { label: '生命', key: 'maxHp', icon: 'hp' },
  { label: '护盾', key: 'maxShield', icon: 'ward' },
  { label: '移速', key: 'moveSpeed', icon: 'speed' },
] as const;
const baseOf = (h: HeroDef, k: StatKey) => h.base[k] ?? BASE_STATS[k];

export class HeroSelectScreen extends UIScreen {
  readonly id = HERO_SELECT_SCREEN_ID;
  override get blockState(): BlockState | null { return null; }
  override get freezeTime(): boolean { return false; }
  override get defaultFocus(): HTMLElement | null {
    return this.showcase ? this.galleryBtn : this.tabs[this.selected] ?? this.backBtn;
  }

  private readonly tabs: HTMLButtonElement[] = [];
  private readonly pages: HTMLButtonElement[] = [];
  private list!: HTMLDivElement;
  private info!: HTMLDivElement;
  private head!: HTMLDivElement;
  private details!: HTMLDivElement;
  private skills!: HTMLDivElement;
  private schools!: HTMLDivElement;
  private guide?:HTMLDivElement;
  private restoreFocus?:HTMLElement;
  private inerted:HTMLElement[]=[];
  private readonly openings=new Map<string,OpeningPath>();
  private dossier!: HTMLDivElement;
  private weapon!: HTMLDivElement;
  private weaponArt!: HTMLDivElement;
  private pending: CodexEntry | null = null;
  private funds!: HTMLDivElement;
  private viewBtn!: HTMLButtonElement;
  private backBtn!: HTMLButtonElement;
  private confirmBtn!: HTMLButtonElement;
  private replayBtn!: HTMLButtonElement;
  private galleryBtn!: HTMLButtonElement;
  private galleryLabel!: HTMLElement;
  private galleryName!: HTMLElement;
  private gestures!: HTMLDivElement;
  private motionButtons: HTMLButtonElement[] = [];
  private freezeBtn!: HTMLButtonElement;
  private freezeLabel!: HTMLElement;
  private speedLabel!: HTMLElement;
  private actionHero = '';
  private showcase = false;
  private selected = 0;
  private page = 0;
  private closeUp = false;

  constructor(
    private readonly ctx: GameContext,
    private readonly toast: (text: string, color?: string) => void,
    private readonly keys: KeyBinds,
    private readonly thumbs: CodexThumbs,
    private readonly equip: (id: string) => CodexEntry | null,
    private readonly preview: HeroPreview,
  ) {
    super();
  }

  private get heroes(): readonly HeroDef[] { return this.ctx.heroes; }
  get selectedHero(): HeroDef | null { return this.heroes[this.selected] ?? null; }

  protected build(): HTMLElement {
    const root = el('sf-heroes', null, 'hero-select');
    root.style.pointerEvents = 'none';
    el('sf-heroes__wash', root);

    const title = el('sf-heroes__head', root);
    mark('flame', title);
    const titles = el(null, title);
    text('sf-heroes__title', titles, '选择英雄', UIFontRole.Title);
    text('sf-heroes__latin', titles, 'HERO SELECT', UIFontRole.Number);

    this.galleryName = text('sf-heroes__gallery-name', root, '', UIFontRole.Title);
    this.galleryBtn = card(this.ctx, 'sf-heroes__tool sf-heroes__inspect', root, () => this.setShowcase(!this.showcase));
    this.galleryBtn.dataset.name = 'hero-gallery';
    this.galleryBtn.setAttribute('aria-keyshortcuts', 'F');
    this.galleryBtn.setAttribute('aria-pressed', 'false');
    text('sf-key', this.galleryBtn, 'F', UIFontRole.Number);
    this.galleryLabel = text('', this.galleryBtn, '动作鉴赏');
    this.gestures = el('sf-heroes__motions', root);
    this.gestures.setAttribute('role', 'group');
    this.gestures.setAttribute('aria-label', '动作鉴赏');
    const playback = el('sf-heroes__playback', root);
    const control = (id: string, key: string, label: string, action: () => void) => {
      const button = card(this.ctx, 'sf-heroes__control', playback, action);
      button.dataset.name = 'hero-' + id;
      button.setAttribute('aria-keyshortcuts', key);
      text('sf-key', button, key, UIFontRole.Number);
      return { button, label: text('', button, label, UIFontRole.Body) };
    };
    const still = control('freeze', 'C', '定格', () => this.preview.toggleFreeze());
    this.freezeBtn = still.button;
    this.freezeLabel = still.label;
    const speed = control('speed', 'T', '1×', () => this.preview.slowMotion());
    this.speedLabel = speed.label;
    speed.button.setAttribute('aria-label', '切换动作速度');
    control('step', '.', '下一帧', () => this.preview.stepMotion());
    this.list = el('sf-heroes__list', root);
    this.list.setAttribute('role', 'group');
    this.list.setAttribute('aria-label', '英雄名录');
    const foot = el('sf-heroes__foot', root);
    this.backBtn = card(this.ctx, 'sf-heroes__tool', foot, () => this.router?.back());
    text('sf-key', this.backBtn, 'Esc', UIFontRole.Number);
    text('', this.backBtn, '返回');
    const hint = el('sf-heroes__tool', foot);
    text('sf-key', hint, '↑ ↓');
    text('', hint, '切换英雄');
    this.viewBtn = card(this.ctx, 'sf-heroes__tool', foot, () => this.preview.setZoom(this.closeUp ? 0 : 1));
    this.viewBtn.dataset.name = 'hero-model';
    this.viewBtn.setAttribute('aria-keyshortcuts', 'V');
    this.replayBtn = card(this.ctx, 'sf-heroes__tool', foot, () => this.preview.replay());
    this.replayBtn.dataset.name = 'hero-replay';
    this.replayBtn.setAttribute('aria-keyshortcuts', 'R');
    text('sf-key', this.replayBtn, 'R', UIFontRole.Number);
    text('', this.replayBtn, '重播登场');
    text('sf-heroes__drag-tip', foot, '拖动旋转  ·  滚轮缩放');

    this.info = el('sf-heroes__info', root);
    this.head = el('sf-hero-detail__head', this.info);
    this.head.setAttribute('aria-live', 'polite');
    const nav = el('sf-heroes__pages', this.info);
    for (const [i, label] of ['英雄技能', '装备与身世', '流派'].entries()) {
      const button = card(this.ctx, 'sf-heroes__page', nav, () => this.setPage(i));
      button.dataset.name = 'hero-page-' + i;
      text('', button, label, UIFontRole.Title);
      this.pages.push(button);
    }
    for (const tool of [this.viewBtn, this.replayBtn, ...this.pages]) {
      tool.addEventListener('click', event => {
        // 鼠标查看资料或模型后仍能直接回车出征，Tab 聚焦则保留原生按钮行为。
        if (event.detail > 0) this.defaultFocus?.focus({ preventScroll: true });
      });
    }
    text('sf-key', nav, 'Q / E', UIFontRole.Number);
    this.details = scroll('sf-heroes__scroll', this.info);
    this.skills = el('sf-hero-skills', this.details);
    this.dossier = el('sf-hero-dossier', this.details);
    this.schools = el('sf-schools', this.details);
    const action = el('sf-heroes__action', this.info);
    this.funds = el('sf-heroes__funds', action);
    this.confirmBtn = card(this.ctx, 'sf-deploy sf-sound-confirm', action, () => this.confirm());
    this.confirmBtn.dataset.name = 'hero-confirm';
    this.confirmBtn.setAttribute('aria-keyshortcuts', 'Enter');
    return root;
  }

  override onOpen(arg?: unknown): void {
    this.buildRoster();
    let want = typeof arg === 'string' ? arg : '';
    try { want ||= localStorage.getItem(LAST_HERO_KEY) ?? ''; } catch { /* 无本地存储 */ }
    this.setPage(0);
    this.preview.onZoom = close => this.displayZoom(close);
    this.preview.setView('select');
    this.confirmBtn.disabled = !this.heroes.length;
    this.viewBtn.hidden = !this.heroes.length;
    this.select(Math.max(0, this.heroes.findIndex(h => h.id === want)), false, true);
    void warmup('燎鼯磐爆竹游侠雷鼓机关师工匠武僧选择英雄名录基础属性技能初始武器出征返回要诀上手简单中等进阶生命护盾移速被动冷却充能伤害射速弹匣暴击', UIFontRole.Body);
  }

  override onClose(): void {
    this.endGuide(false);
    this.setShowcase(false, false);
    this.preview.onZoom = null;
    this.preview.setView('home');
    this.thumbs.releaseRig();
    this.pending = null;
  }

  override tick(): void {
    if (this.showcase) this.updateMotions();
    if (this.page !== 1 || !this.pending) return;
    const url = this.thumbs.get(this.pending);
    if (url) this.weaponArt.style.backgroundImage = `url("${url}")`;
    if (this.thumbs.ready(this.pending)) this.pending = null;
  }

  override onBack(): boolean {
    if(this.guide){this.endGuide();return true;}
    if (!this.showcase) return false;
    this.setShowcase(false);
    return true;
  }

  private setShowcase(active: boolean, focus = true): void {
    if (active === this.showcase || !this.root) return;
    this.showcase = active;
    this.preview.setShowcase(active);
    toggle(this.root, 'is-gallery', active);
    this.info.inert = this.list.inert = active;
    this.galleryBtn.setAttribute('aria-pressed', String(active));
    this.galleryLabel.textContent = active ? '退出鉴赏' : '动作鉴赏';
    if (active) this.updateMotions();
    else this.preview.setZoom(0);
    if (focus) this.defaultFocus?.focus({ preventScroll: true });
  }

  private updateMotions(): void {
    const hero = this.selectedHero;
    if (!hero) return;
    const show = this.preview.show;
    if (this.actionHero !== hero.id || (show ? show.gestures.length + 2 : 1) !== this.motionButtons.length) {
      this.actionHero = hero.id;
      this.galleryName.textContent = hero.name + '  ·  ' + hero.title;
      this.gestures.replaceChildren();
      this.motionButtons = [];
      if (show) {
        const tips = el('sf-heroes__motion-head', this.gestures);
        text('', tips, '展示动作', UIFontRole.Title);
        text('sf-key', tips, 'Q / E', UIFontRole.Number);
      }
      const labels = show ? ['登场', '待机', ...show.gestures] : ['登场'];
      labels.forEach((name, i) => {
        const item = card(this.ctx, 'sf-heroes__motion', this.gestures, () => this.preview.playMotion(i));
        item.dataset.name = 'hero-motion-' + i;
        text('sf-heroes__motion-no', item, String(i + 1).padStart(2, '0'), UIFontRole.Number);
        text('', item, name, UIFontRole.Title);
        this.motionButtons.push(item);
      });
    }
    const freeze = this.preview.frozen;
    if (this.freezeBtn.getAttribute('aria-pressed') !== String(freeze)) {
      this.freezeBtn.setAttribute('aria-pressed', String(freeze));
      this.freezeLabel.textContent = freeze ? '继续' : '定格';
    }
    const speed = this.preview.playbackRate + '×';
    if (this.speedLabel.textContent !== speed) this.speedLabel.textContent = speed;
    const selected = this.preview.motionIndex;
    this.motionButtons.forEach((item, i) => {
      const value = String(i === selected);
      if (item.getAttribute('aria-pressed') !== value) item.setAttribute('aria-pressed', value);
      if (i === selected) item.style.setProperty('--progress', this.preview.motionProgress.toFixed(3));
    });
  }

  private cycleMotion(delta: number): void {
    const buttons = this.motionButtons;
    const index = this.preview.motionIndex;
    buttons[(index + delta + buttons.length) % buttons.length]?.click();
  }

  private displayZoom(close: boolean): void {
    this.closeUp = close;
    this.viewBtn.setAttribute('aria-pressed', String(close));
    this.viewBtn.replaceChildren();
    text('sf-key', this.viewBtn, 'V', UIFontRole.Number);
    mark('model', this.viewBtn);
    text('', this.viewBtn, close ? '查看全身' : '拉近查看');
  }

  private unlocked(h: HeroDef): boolean {
    try { return this.ctx.meta.isHeroUnlocked(h.id); } catch { return true; }
  }

  private buildRoster(): void {
    this.list.replaceChildren();
    this.tabs.length = 0;
    this.heroes.forEach((h, i) => {
      const tab = card(this.ctx, 'sf-hero-tab', this.list, () => this.select(i, true));
      tab.dataset.name = 'hero-tab-' + h.id;
      tab.setAttribute('aria-label', `${h.name} · ${h.title}，${heroMeta(h).role}`);
      tab.addEventListener('dblclick', () => { if (this.unlocked(h)) this.confirm(); });
      tab.addEventListener('focus', () => this.select(i, true));
      const face = el('sf-hero-tab__face', tab);
      usePortrait(face, h.id);
      text('sf-hero-tab__name', tab, h.name, UIFontRole.Title);
      if (i < 9) text('sf-hero-tab__index', tab, String(i + 1), UIFontRole.Number);
      if (!this.unlocked(h)) {
        icon(UIIcon.Lock, 'sf-hero-tab__lock', tab);
        tab.classList.add('sf-hero-tab--locked');
      }
      this.tabs.push(tab);
    });
    if (!this.heroes.length) text('sf-empty', this.list, '暂无可选的英雄。');
  }

  select(i: number, sound: boolean, force = false): void {
    const n = this.heroes.length;
    if (!n) return;
    i = ((i % n) + n) % n;
    if (i === this.selected && !force) return;
    this.selected = i;
    const h = this.heroes[i];
    this.tabs.forEach((t, k) => {
      toggle(t, 'sf-hero-tab--on', k === i);
      t.setAttribute('aria-pressed', String(k === i));
    });
    this.root!.dataset.hero = h.id;
    this.pages[2].hidden = !schools(h.id).length;
    if (this.page === 2 && this.pages[2].hidden) this.setPage(0);
    this.preview.setZoom(0);
    this.preview.setHero(h);
    if (this.showcase) this.updateMotions();
    this.render(h);
    if (sound) sfx(this.ctx, 'ui_hover');
  }

  private setPage(index: number): void {
    const length = this.pages[2].hidden ? 2 : 3;
    this.page = (index + length) % length;
    if (this.root) this.root.dataset.page = String(this.page);
    this.pages.forEach((b, i) => b.setAttribute('aria-pressed', String(i === this.page)));
    this.skills.hidden = this.page !== 0;
    this.dossier.hidden = this.page !== 1;
    this.schools.hidden = this.page !== 2;
    this.details.scrollTop = 0;
  }

  private endGuide(focus=true){
    if(!this.guide)return;
    this.guide.remove();this.guide=undefined;
    for(const elem of this.inerted)elem.inert=false;
    this.inerted.length=0;
    if(focus)(this.restoreFocus?.isConnected&&this.restoreFocus!==document.body?this.restoreFocus:this.defaultFocus)?.focus({preventScroll:true});
    this.restoreFocus=undefined;
  }

  private openGuide(){
    const h=this.selectedHero;
    if(!h||!this.root||this.guide||this.showcase||!schools(h.id).length)return;
    this.restoreFocus=document.activeElement as HTMLElement;
    this.inerted=Array.from(this.root.children).filter((t):t is HTMLElement=>t instanceof HTMLElement&&!t.inert);
    this.inerted.forEach(t=>t.inert=true);
    const scrim=this.guide=el('sf-trade-window',this.root);
    scrim.setAttribute('role','dialog');scrim.setAttribute('aria-label','行当手册');
    scrim.addEventListener('pointerdown',e=>e.stopPropagation());
    scrim.addEventListener('dblclick',e=>e.stopPropagation());
    scrim.addEventListener('wheel',e=>e.stopPropagation());
    const frame=el('sf-frame sf-trade-window__frame',scrim);
    const row=el('sf-trade-window__head',frame);
    text('',row,h.name+'　/　'+h.title+'　·　流派预览',UIFontRole.Title);
    const close=card(this.ctx,'',row,()=>this.endGuide());
    close.dataset.name='hero-guide-close';close.textContent='返回名录　Esc';
    const paper=new TradeBook(this.ctx,el('',frame));
    paper.draw({hero:h,path:this.openings.get(h.id)??'primary'});
    paper.focusFirst();
  }

  confirm(): void {
    if(this.guide)return;
    if (this.showcase) return;
    const h = this.selectedHero;
    if (!h) return;
    if (!this.unlocked(h)) {
      let ok = false;
      try {
        ok = this.ctx.meta.unlockHero(h.id, HERO_UNLOCK_COST);
        if (ok) this.ctx.meta.persist();
      } catch (err) {
        console.error('[UI] 解锁英雄失败', err);
      }
      sfx(this.ctx, ok ? 'ui_confirm' : 'ui_deny');
      this.toast(ok ? `已解锁 ${h.name}` : '魂晶不足', ok ? css(rgb(h.color)) : css(Bad));
      if (ok) {
        this.buildRoster();
        this.select(this.selected, false, true);
        this.defaultFocus?.focus();
      }
      return;
    }
    try { localStorage.setItem(LAST_HERO_KEY, h.id); } catch { /* 无本地存储 */ }
    startNewRun(this.ctx, this.router, h.id, schools(h.id).length ? this.openings.get(h.id)??'primary' : undefined);
  }

  override onNavigate(dx: number, dy: number): boolean {
    if(this.guide)return false;
    if (this.showcase) {
      if (dy) this.select(this.selected - dy, true);
      else if (dx) this.cycleMotion(dx);
      return true;
    }
    const current = document.activeElement as HTMLButtonElement;
    const i = this.tabs.indexOf(current);
    if (dy && this.tabs.length) {
      this.tabs[(this.selected - dy + this.tabs.length) % this.tabs.length].focus();
      return true;
    }
    if (i >= 0 && dx > 0) {
      this.confirmBtn.focus();
      return true;
    }
    if (current === this.confirmBtn && dx < 0) {
      this.defaultFocus?.focus();
      return true;
    }
    return false;
  }

  onKey(code: string): boolean {
    if(this.guide){
      if(this.keys.matches('trade',code))this.endGuide();
      return code!=='Escape'&&!code.startsWith('Arrow')&&code!=='Tab';
    }
    if(!this.showcase&&!this.pages[2].hidden&&this.keys.matches('trade',code)){this.openGuide();return true;}
    if (this.showcase && code === 'KeyC') { this.preview.toggleFreeze(); return true; }
    if (this.showcase && code === 'KeyT') { this.preview.slowMotion(); return true; }
    if (this.showcase && code === 'Period') { this.preview.stepMotion(); return true; }
    if (code === 'KeyX' && !this.showcase && !this.pages[2].hidden && this.selectedHero) {
      const id=this.selectedHero.id, all=schools(id);
      const i=all.findIndex(a=>a.path===(this.openings.get(id)??'primary'));
      if(this.page===2&&all.length)this.chooseSchool(all[(i+1)%all.length].path);
      else this.setPage(2);
      return true;
    }
    if (code === 'KeyF') { this.galleryBtn.click(); return true; }
    if (code === 'KeyR') { this.replayBtn.click(); return true; }
    if (code === 'KeyV') { this.viewBtn.click(); return true; }
    if (code === 'KeyQ' || code === 'KeyE') {
      if (this.showcase) { this.cycleMotion(code === 'KeyQ' ? -1 : 1); return true; }
      this.setPage(this.page + (code === 'KeyQ' ? -1 : 1));
      if (this.pages.includes(document.activeElement as HTMLButtonElement)) this.pages[this.page].focus();
      sfx(this.ctx, 'ui_hover');
      return true;
    }
    const m = /^(?:Digit|Numpad)([1-9])$/.exec(code);
    if (!m || Number(m[1]) > this.tabs.length) return false;
    if (this.showcase) this.select(Number(m[1]) - 1, true);
    else this.tabs[Number(m[1]) - 1].focus();
    return true;
  }

  submitOnTab(target: EventTarget | null): boolean {
    if(this.guide)return false;
    if (this.showcase) return false;
    if (this.tabs[this.selected] !== target && target !== document.body) return false;
    this.confirm();
    return true;
  }

  private chooseSchool(path:OpeningPath):void {
    const h=this.selectedHero;
    if(!h||!schools(h.id).some(line=>line.path===path))return;
    this.openings.set(h.id,path);
    this.render(h);
    this.defaultFocus?.focus({preventScroll:true});
    sfx(this.ctx,'ui_confirm');
  }

  private buildSchools(h:HeroDef):void {
    this.schools.replaceChildren();
    const options=schools(h.id);
    const path=this.openings.get(h.id)??'primary';
    const current=options.find(o=>o.path===path);
    if(!current)return;
    const shortcut=card(this.ctx,'sf-school-summary',this.skills,()=>this.setPage(2));
    shortcut.dataset.name='hero-schools';
    const key=el('sf-school-summary__head',shortcut);
    mark('flame',key);
    text('sf-school-summary__name',key,'起手 · '+current.name,UIFontRole.Title);
    text('sf-school-summary__action',key,'选择流派  ›');
    text('sf-school-summary__body',shortcut,current.steps[0]);
    const lead=el('sf-school-lead',this.schools);
    text('',lead,'选一门起手，金爵可升阶或兼修。');
    text('sf-key',lead,'X  切换',UIFontRole.Body);
    for(const o of options){
      const cardEl=card(this.ctx,'sf-school',this.schools,()=>this.chooseSchool(o.path));
      cardEl.dataset.name='hero-school-'+o.path;
      cardEl.setAttribute('aria-pressed',String(o.path===path));
      const head=el('sf-school__row',cardEl);
      const id=o.path==='passive'?h.id+'_passive':h[o.path].id;
      mark(skillMark(id)??'flame',head);
      text('sf-school__name',head,o.name,UIFontRole.Title);
      text('sf-school__source',head,o.source);
      text('sf-school__choice',head,o.path===path?'已选':'选用');
      text('sf-school__desc',cardEl,o.steps[0]);
    }
    const plus=el('sf-school-more',this.schools);
    for(let i=1;i<3;i++){
      const line=el('sf-school-more__row',plus);
      text('sf-school-more__rank',line,i===1?'二阶':'三阶');
      text('',line,current.steps[i]);
    }
    const guide=card(this.ctx,'sf-trade-open',this.schools,()=>this.openGuide());
    guide.dataset.name='hero-guide';
    text('',guide,'行当手册　·　九招与三门绝活');
    text('sf-key',guide,this.keys.label('trade'));
  }

  private render(h: HeroDef): void {
    const meta = heroMeta(h);
    this.head.replaceChildren();
    const names = el('sf-hero-detail__names', this.head);
    text('sf-hero-detail__name', names, h.name, UIFontRole.Title);
    const title = el('sf-hero-detail__titles', names);
    text('sf-hero-detail__title', title, h.title, UIFontRole.Title);
    const row = el('sf-hero-detail__meta', title);
    text('sf-hero-role', row, meta.role);
    text('sf-hero-tags', row, meta.tags.join(' · '));
    const diff = el('sf-hero-diff', names);
    text('', diff, '上手 · ' + DIFFICULTY_NAMES[meta.difficulty]);
    const pips = el('sf-hero-diff__pips', diff);
    for (let i = 0; i < 3; i++) el(i < meta.difficulty ? 'is-lit' : '', pips);

    const bars = el('sf-hero-bars', this.head);
    for (const b of BARS) {
      const v = baseOf(h, b.key);
      const stat = el('sf-hero-bar', bars);
      const line = el('sf-hero-bar__line', stat);
      mark(b.icon, line);
      text('', line, b.label);
      text('sf-hero-bar__value', line, num1(v), UIFontRole.Number);
      const fill = el('sf-hero-bar__fill', el('sf-hero-bar__track', stat));
      fill.style.width = `${barRatio(v, this.heroes.map(o => baseOf(o, b.key))) * 100}%`;
    }

    this.skills.replaceChildren();
    const q = skillRow(h.primary, false);
    const e = skillRow(h.secondary, true);
    const descriptions=schools(h.id).length ? skillsAtStart(h,this.openings.get(h.id)??'primary')
      : [q.desc, e.desc, h.passive.description];
    this.addSkill(h.primary.id, this.keys.label('skillPrimary'), {...q,desc:descriptions[0]});
    this.addSkill(h.secondary.id, this.keys.label('skillSecondary'), {...e,desc:descriptions[1]});
    this.addSkill(h.id + '_passive', '被动', { name: h.passive?.name ?? '—', meta: '', desc: descriptions[2] });

    this.dossier.replaceChildren();
    text('sf-hero-sect', this.dossier, '初始武器', UIFontRole.Title);
    this.weapon = el('sf-hero-weapon', this.dossier);
    this.renderWeapon(h);
    text('sf-hero-sect', this.dossier, '英雄小传', UIFontRole.Title);
    text('sf-hero-detail__desc', this.dossier, h.description);
    for (const k of Object.keys(h.base) as StatKey[]) {
      if (BARS.some(b => b.key === k)) continue;
      const delta = (h.base[k] ?? 0) - BASE_STATS[k];
      if (Math.abs(delta) > 1e-5) text('sf-hero-extra', this.dossier, `天生加成 · ${STAT_INFO[k]?.name ?? k} ${fmtStat(k, delta)}`);
    }

    if (this.pages[2].hidden) {
      this.schools.replaceChildren();
      const tip = el('sf-hero-detail__tip',this.skills);
      mark('flame',tip);
      text('',tip,meta.tip);
    } else this.buildSchools(h);
    this.details.scrollTop = 0;
    const locked = !this.unlocked(h);
    this.funds.hidden = !locked;
    this.funds.textContent = locked ? `持有魂晶  ${num(this.ctx.meta.save.essence)}` : '';
    this.confirmBtn.replaceChildren();
    text('sf-deploy__label', this.confirmBtn, locked ? `解锁 · ${num(HERO_UNLOCK_COST)} 魂晶` : `出征 · ${h.name}`, UIFontRole.Title);
    text('sf-deploy__key', this.confirmBtn, 'Enter', UIFontRole.Number);
    mark('right', this.confirmBtn);
  }

  private addSkill(id: string, key: string, v: ReturnType<typeof skillRow>): void {
    const row = el('sf-hero-skill', this.skills);
    const emblem = el('sf-hero-skill__emblem', row);
    mark(skillMark(id) ?? 'flame', emblem);
    const body = el('sf-hero-skill__body', row);
    const name = el('sf-hero-skill__namerow', body);
    text('sf-hero-skill__name', name, v.name, UIFontRole.Title);
    text('sf-hero-skill__key', name, key);
    if (v.meta) text('sf-hero-skill__meta', name, v.meta);
    if (v.desc) text('sf-hero-skill__desc', body, v.desc);
  }

  private renderWeapon(h: HeroDef): void {
    this.weapon.replaceChildren();
    const d = hasWeaponDef(h.startingWeapon) ? getWeaponDef(h.startingWeapon) : null;
    this.pending = this.equip(h.startingWeapon);
    this.weaponArt = el('sf-hero-weapon__art', this.weapon);
    const head = el('sf-hero-weapon__head', this.weapon);
    text('sf-hero-weapon__name', head, d ? d.name : h.startingWeapon, UIFontRole.Title);
    if (!d) return;
    if (d.category) text('sf-hero-weapon__tag', head, d.category);
    const mode = { semi: '半自动', auto: '全自动', burst: `${cnNum(Math.max(1, d.burstCount))}连发`, beam: '持续光束', spinup: '预热全自动', charge: '蓄力' }[d.mode] ?? '';
    if (mode) text('sf-hero-weapon__tag', head, mode);
    if (d.element !== 'none') text('sf-hero-weapon__tag', head, `${ELEMENT_GLYPH[d.element]}属性`).style.color = css(elementColor(d.element));
    const cells = el('sf-hero-weapon__cells', this.weapon);
    const hits = Math.max(1, hitsPerShot(d));
    cell(cells, '伤害', hits > 1 ? `${num1(d.damage)}×${hits}` : num1(d.damage), null);
    cell(cells, '射速', shotsPerSecond(d).toFixed(1), d.mode === 'beam' ? '跳/秒' : '发/秒');
    cell(cells, '弹匣', String(d.mag), null);
    cell(cells, '暴击', `×${num1(d.critMult)}`, null);
    const desc = d.description;
    if (desc) text('sf-hero-weapon__desc', this.weapon, desc);
  }
}

function cell(parent: HTMLElement, label: string, value: string, unit: string | null): void {
  const c = el('sf-hero-weapon__cell', parent);
  const row = el('sf-hero-weapon__numrow', c);
  text('sf-hero-weapon__num', row, value, UIFontRole.Number);
  if (unit) text('sf-hero-weapon__unit', row, unit);
  text('sf-hero-weapon__label', c, label);
}
