import type { GameContext, HeroDef } from '../../core/types';
import type { OpeningPath } from '../../player/skills/illumination';
import { opening, schools } from '../../player/skills/illumination';
import { book, canSwap, exchange, learn, learned, limit, offers, paths, round, signature, swapsLeft, trades, unspent, type Lesson, type Trick } from '../../player/skills/trades';
import { el, text } from '../toolkit/el';
import { mark } from '../toolkit/Marks';
import { UIFontRole } from '../toolkit/UIFonts';
import { card } from './ScreenKit';


const tones=['#ffb860','#7bdfce','#e2b0fc'];
const caps=['一阶','二阶'];
const title=UIFontRole.Title;
const tone=(q:Lesson)=>tones[paths.indexOf(q[2])];

export class TradeBook {
  private focus?:Trick;
  private firstKey?:Trick;
  private controls=new Map<Trick,HTMLButtonElement>();
  private action?:HTMLButtonElement;
  private swap?:HTMLButtonElement;
  private choices:Lesson[]=[];
  private ready=0;
  private guide?:{hero:HeroDef;path:OpeningPath};
  constructor(private ctx:GameContext,private root:HTMLElement,private changed?:()=>void){
    root.classList.add('sf-trade');
  }
  private level(q:Lesson){return this.guide?0:learned(this.ctx,q[0]);}
  draw(guide?:{hero:HeroDef;path:OpeningPath},notice=''){
    this.guide=guide;
    const {ctx,root}=this;
    const hero=guide?.hero??ctx.player.hero;
    const id=hero?.id??ctx.run.heroId;
    const art=trades(id);
    root.replaceChildren();
    if(!art||!hero)return;
    const items=book(id);
    const page=guide?.path??opening(ctx);
    const points=guide?0:unspent(ctx);
    const pick=guide?0:round(ctx);
    const master=items.find(q=>signature(q)&&this.level(q));
    const special=pick===4;
    this.choices=guide?[]:offers(ctx);
    this.firstKey=this.choices[0]?.[0]??master?.[0]??items.find(q=>q[2]===page)?.[0];
    this.controls.clear();this.action=this.swap=undefined;
    root.classList.toggle('is-prize',points>0);
    root.classList.toggle('is-guide',!!guide);
    const body=el('sf-trade__main',root);
    const meta=el('sf-trade__heading',body);
    const info=el('',meta);
    text('sf-trade__kicker',info,hero.name+'　/　'+art.name+'手艺');
    text('sf-trade__title',info,guide?'行当手册':points?(special?'定下绝活':'领悟手艺'):'本局手艺',title);
    const tally=el('sf-trade__tally',meta);
    if(guide)text('',tally,'三门手艺　·　九招可精进　·　绝活只选一招');
    else{
      text('sf-trade__points',tally,'待领  '+points, title);
      text('',tally,master?'绝活　'+master[1]:pick<=4?'第 4 次领悟时选定绝活':'');
    }
    const head=el('sf-trade__callout',body);
    mark(id==='bear'?'bear_steam':'falcon_thread',head);
    const trait=el('',head);
    const meter=master?.[0]==='keep'?'敌人触线攒梭，上限 3 枚。每次收结最多用 1 梭，有梭时再送 1 梭。':
      master?.[0]==='simmer'?'每份食物首口攒 1 火候，上限 3。揭盖只用 1 层，留火可在破盾时恢复护盾。':art.meter;
    const rule=master?.[0]==='wok'?'每层对 4.5 米内敌人造成 155 点火伤。揭盖只震晕，不击退。':
      master?.[0]==='stove'?'有食物落地时，每层使各处分灶喷火 102 点。没有分灶时改为在身边追震。':art.rule;
    text('sf-trade__meter',trait,art.resource+'　'+meter);
    text('sf-trade__rule',trait,rule);
    const summary=el('sf-trade__info',body);
    const note=text('',summary,special&&points?'任选一门绝活，本局无法更换。':notice||(points?'从亮起的招式中选一招。未选的手艺以后仍有机会遇见。':'任选一招查看说明，三门可自由搭配。'));
    if(notice&&!special)note.classList.add('is-ok');
    if(points&&!special){
      const swap=card(ctx,'sf-trade__swap',summary,()=>{
        if(performance.now()<this.ready)return;
        if(exchange(ctx)){
          ctx.audio.play('ui_confirm');this.draw(undefined,'已换过本页，下一次领悟才能再换。');
          this.focusFirst();
        }
      });
      swap.dataset.name='trade-swap';
      swap.disabled=!canSwap(ctx);
      mark('swirl',swap);
      text('',swap,'R  换页　'+swapsLeft(ctx)+'/2');
      this.swap=swap;
    }
    const grid=el('sf-trade__grid',body);
    const detail=el('sf-trade__detail',root);
    const inspect=(q:Lesson)=>{
      this.focus=q[0];
      for(const [key,b] of this.controls)b.setAttribute('aria-pressed',String(key===q[0]));
      this.detail(detail,q,pick);
    };
    for(let k=0;k<paths.length;k++){
      const row=el('sf-trade__row',grid);
      row.style.setProperty('--ink',tones[k]);
      const label=el('sf-trade__label',row);
      text('',label,art.paths[k],title);
      const group=items.filter(q=>q[2]===paths[k]);
      const count=group.reduce((s,q)=>s+this.level(q),0);
      text('sf-trade__step',label,guide?['壹','贰','叁'][k]:'已悟 '+count+' 阶');
      for(const q of group){
        const [key,name]=q;
        const n=this.level(q),inHand=this.choices.indexOf(q),unique=signature(q);
        const b=card(ctx,'sf-trade__tile',row,()=>inspect(q));
        b.addEventListener('keydown',e=>{
          if((e.code==='Enter'||e.code==='NumpadEnter')&&!e.repeat&&this.confirm(b))e.preventDefault();
        });
        this.controls.set(key,b);
        b.dataset.name='trade-'+key;
        if(unique)b.classList.add('is-master');
        if(unique&&master&&q!==master)b.classList.add('is-locked');
        if(n)b.classList.add('is-known');
        if(inHand>=0){
          b.classList.add('is-choice');
          text('sf-trade__which',b,String(inHand+1),UIFontRole.Number);
        }
        const disk=el('sf-trade__medal',b);
        mark(key,disk);
        const l=el('sf-trade__short',b);
        text('sf-trade__name',l,name,title);
        const dots=el('sf-trade__dots',l);
        if(unique)text('',dots,n?'已选绝活':master?'本局封存':'绝活');
        for(let j=0;j<limit(q);j++)el('sf-trade__dot'+(j<n?' filled':''),dots);
        if(inHand>=0&&!unique)text('',dots,n?'精进':'领悟');
        b.addEventListener('focus',()=>inspect(q));
        if(guide)b.addEventListener('pointerenter',e=>{if(e.pointerType!=='touch')inspect(q);});
      }
    }
    const foot=el('sf-trade__foot',body);
    text('',foot,points?'1 / 2 / 3　选招　　回车　确认　　Esc　稍后再选':'开局、第 2 和第 4 盏金爵、每张普通地图首次清场时，获得一次领悟。');
    const first=items.find(q=>q[0]===this.firstKey)??items[0];
    inspect(first);
    this.ready=performance.now()+230;
  }
  private detail(parent:HTMLElement,q:Lesson,pick:number){
    const {ctx,guide}=this;
    const id=guide?.hero.id??ctx.run.heroId;
    const art=trades(id)!;
    const active=this.choices.includes(q),n=this.level(q),master=signature(q);
    const group=paths.indexOf(q[2]);
    parent.replaceChildren();
    parent.style.setProperty('--ink',tone(q));
    const crest=el('sf-trade__crest',parent);
    mark(q[0],crest);
    const tag=art.paths[group]+'　/　'+(master?'绝活':n===2?'已精通':n?'已领悟':'手艺');
    text('sf-trade__kicker',parent,tag);
    text('sf-trade__big',parent,q[1],title);
    for(let i=0;i<2;i++){
      const row=el('sf-trade__effect',parent);
      row.classList.toggle('is-applied',i<n);
      row.classList.toggle('is-next',active&&(i===n||master));
      const name=master?(i?'取舍':'效果'):caps[i];
      text('sf-trade__rank',row,name);
      text('sf-trade__desc',row,i?q[4]:q[3]);
    }
    const rec=art.recipes[group];
    const lower=el('sf-trade__combo',parent);
    text('sf-trade__cue',lower,'搭配思路　·　'+rec[0],title);
    const names=el('sf-trade__mates',lower);
    const otherMaster=!guide&&book(id).some(t=>signature(t)&&this.level(t)&&t[2]!==q[2]);
    const friends=book(id).filter(x=>x!==q&&(!otherMaster||!signature(x))&&rec.some(t=>t===x[1]));
    const order=friends.sort((a,b)=>this.level(b)-this.level(a)).slice(0,2);
    const lamp=schools(id)[group];
    text('',names,lamp.name);
    for(const m of order){
      text('',names,'＋');
      text(this.level(m)?'is-ok':'',names,m[1]+(this.level(m)?' ✓':''));
    }
    text('sf-trade__guide',lower,rec[4]);
    this.action=undefined;
    if(active){
      const btn=card(ctx,'sf-trade__take',parent,()=>{
        if(this.action!==btn||performance.now()<this.ready||ctx.game.state!=='modal'||!ctx.player.alive)return;
        if(!learn(ctx,q[0],pick))return;
        ctx.audio.play('skill_buff');
        this.draw(undefined,(n?'已精进「':'已领悟「')+q[1]+'」　'+(unspent(ctx)?'继续选下一招。':'本局持续生效。'));
        this.changed?.();
        this.focusFirst();
      });
      this.action=btn;
      btn.dataset.name='trade-learn';
      text('',btn,(n?'精进':master?'选定绝活':'领悟')+'　'+q[1],title);
      text('sf-key',btn,'Enter');
    }else{
      const taken=master&&book(id).some(o=>signature(o)&&this.level(o));
      const line=guide?'进入征程后可领悟':n===limit(q)?'已习得全部效果':taken?'本局已选定其他绝活':
        master?'第四次领悟时可选':this.choices.length?'本轮可从左侧亮起的手艺中挑选':'在金爵或新战斗关领悟新招';
      text('sf-trade__locked',parent,line);
    }
  }
  focusFirst(){
    if(this.firstKey)this.controls.get(this.firstKey)?.focus({preventScroll:true});
  }
  key(code:string){
    if(code==='KeyR'&&this.swap){this.swap.click();return true;}
    if(code==='Enter'||code==='NumpadEnter'){
      if(!this.action)return false;
      this.action.click();return true;
    }
    const k=/^(?:Digit|Numpad)([1-3])$/.exec(code);
    if(!k)return false;
    const q=this.choices[+k[1]-1];
    if(q)this.controls.get(q[0])?.focus({preventScroll:true});
    return true;
  }
  /** The router normally leaves Enter on a button to the browser. */
  confirm(target:HTMLElement|null){
    if(!this.action||!this.focus||target!==this.controls.get(this.focus))return false;
    this.action.click();return true;
  }
}
