/** 主画布实时绘制楼台与角色，覆盖层负责镜头交互。 */
import type { GameContext } from '../../core/types';
import { h } from '../dom';
import { HeroPreview } from '../HeroPreview';

export const LAST_HERO_KEY = 'gunflame.menu.lastHero';

export class MenuBackdrop {
  readonly preview: HeroPreview;
  private readonly root: HTMLDivElement;

  constructor(private readonly ctx: GameContext, host: HTMLElement) {
    const root = this.root = h('div', 'gf-menu-backdrop');
    root.hidden = true;
    root.setAttribute('aria-hidden', 'true');
    host.insertBefore(root, host.firstChild);
    this.preview = new HeroPreview(ctx, root);
  }

  get visible(): boolean { return !this.root.hidden; }

  show(mode: 'home' | 'summary', heroId?: string): void {
    if (!heroId) {
      try { heroId = this.ctx.game.suspendedRun?.()?.heroId || localStorage.getItem(LAST_HERO_KEY) || undefined; }
      catch { /* 存储不可用时按名录顺序展示 */ }
    }
    const hero = this.ctx.heroes.find(h => h.id === heroId) ?? this.ctx.heroes[0];
    if (!hero) return;
    this.root.hidden = false;
    this.preview.setView(mode);
    this.preview.setHero(hero);
    this.preview.start();
    this.preview.prewarm(this.ctx.heroes);
  }

  hide(): void {
    this.root.hidden = true;
    this.preview.stop();
  }
}
