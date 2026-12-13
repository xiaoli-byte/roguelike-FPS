import type { GameContext, PalaceAction, PalaceOption, PalaceVisit } from '../../core/types';
import { el, text } from '../toolkit/el';
import { mark, skillMark } from '../toolkit/Marks';
import { UIFontRole } from '../toolkit/UIFonts';
import { UIScreen } from '../toolkit/UIRouter';
import { card } from './ScreenKit';

export const PALACE_ID='palace-visit';
const tones=['#ffc36d','#69ddda','#cfabff'];

/** 同一层模态路由处理三选一、面对面买卖与双栏改造。所有报价来自当前实例。 */
export class PalaceScreen extends UIScreen {
  readonly id=PALACE_ID;
  private visit?:PalaceVisit;
  private actions:HTMLButtonElement[]=[];
  private ready=0;
  private busy=false;
  constructor(private ctx:GameContext,private now:()=>number){super();}
  protected build(){return el('sf-rite',null,PALACE_ID);}
  override get defaultFocus(){return this.actions.find(a=>!a.disabled)??null;}
  override onOpen(arg:PalaceVisit){
    this.visit=arg;
    this.ready=this.now()+.25;
    this.busy=false;
    this.paint();
  }
  override onClose(){
    this.actions=[];
    this.visit=undefined;
    this.root?.replaceChildren();
  }
  override onBack(){
    if(!this.busy){this.close();this.ctx.game.closeModal();}
    return true;
  }
  onKey(code:string){
    const key=/^(Digit|Numpad)([1-9])$/.exec(code);
    if(!key)return false;
    this.actions[Number(key[2])-1]?.click();
    return true;
  }
  private paint(message='',focus?:number){
    const v=this.visit!,root=this.root!;
    root.replaceChildren();
    this.actions=[];
    root.dataset.kind=v.kind;
    const mast=el('sf-rite__mast',root);
    text('sf-rite__cap',mast,v.caption);
    text('sf-rite__title',mast,v.title,UIFontRole.Title);
    const sub=text('sf-rite__note',mast,message||v.hint);
    if(message){sub.classList.add('is-feedback');sub.setAttribute('role','status');}
    if(v.kind!=='kindle'){
      const purse=el('sf-rite__purse',mast);
      text('sf-rite__coin',purse,'灵石  '+this.ctx.run.coins);
      if(v.kind==='pledge')text('',purse,'生命  '+Math.ceil(this.ctx.player.hp)+' / '+this.ctx.player.maxHp());
    }
    const row=el('sf-rite__row',root);
    if(v.kind==='market')this.catalog(row,v.options());
    else v.options().forEach((opt,i)=>this.option(row,opt,i));
    const footer=el('sf-rite__footer',root);
    text('',footer,'数字键选择　·　方向键切换　·　回车确认');
    const back=card(this.ctx,'sf-rite__leave',footer,()=>this.onBack());
    back.textContent=v.kind==='kindle'?'Esc　稍后再选':'Esc　离开';
    back.dataset.name='palace-back';
    if(focus!==undefined){
      const next=this.actions[focus];
      (next&&!next.disabled?next:this.defaultFocus??back).focus({preventScroll:true});
    }
  }
  private catalog(row:HTMLElement,options:PalaceOption[]){
    const shelf=el('sf-market__shelf',row),panel=el('sf-market__panel',row);
    let shown:HTMLButtonElement|undefined;
    options.forEach((opt,i)=>{
      const a=opt.actions[0];
      const item=this.action(shelf,a,'sf-market__item');
      item.style.setProperty('--tint',opt.color??tones[0]);
      // 售罄或买不起的商品仍可查看详情。
      if(a.disabled){item.disabled=false;item.setAttribute('aria-disabled','true');}
      text('sf-rite__key',item,String(i+1),UIFontRole.Number);
      text('sf-market__seal',item,opt.emblem??'',UIFontRole.Title);
      const title=el('sf-market__title',item);
      text('',title,opt.name);
      if(a.disabled)text('sf-rite__reason',title,a.disabled);
      text('sf-rite__price',item,a.price+' 灵石');
      const preview=()=>{
        if(shown===item)return;
        shown?.classList.remove('is-preview');
        item.classList.add('is-preview');
        shown=item;
        panel.replaceChildren();
        panel.style.setProperty('--tint',opt.color??tones[0]);
        text('sf-rite__source',panel,opt.source);
        text('sf-rite__name',panel,opt.name,UIFontRole.Title);
        const lines=el('sf-market__lines',panel);
        for(const line of opt.lines){
          const t=text('',lines,line);
          if(line.includes(' ▲'))t.classList.add('is-up');
          if(line.includes(' ▼'))t.classList.add('is-down');
          if(line.startsWith('◆'))t.classList.add('is-trait');
        }
        const bill=el('sf-rite__strip',panel);
        text('',bill,a.disabled||'确认购买');
        text('sf-rite__price',bill,a.price+' 灵石');
      };
      item.addEventListener('pointerenter',preview);
      item.addEventListener('focus',preview);
      if(i===0)preview();
    });
  }
  private option(row:HTMLElement,opt:PalaceOption,i:number){
    const standalone=opt.actions.length===1;
    const parent=standalone?this.action(row,opt.actions[0],'sf-rite__option'):el('sf-rite__option',row);
    parent.style.setProperty('--tint',opt.color??tones[i%3]);
    const header=el('sf-rite__crest',parent);
    const image=opt.emblem&&skillMark(opt.emblem);
    if(image)mark(image,header);
    else if(!opt.emblem)mark('metal',header);
    else text('',header,opt.emblem,UIFontRole.Title);
    text('sf-rite__source',parent,opt.source);
    text('sf-rite__name',parent,opt.name,UIFontRole.Title);
    const list=el('sf-rite__list',parent);
    opt.lines.forEach((line,j)=>{
      const item=el('sf-rite__line',list);
      if(opt.level!==undefined){
        item.classList.add(j<opt.level?'is-done':j===opt.level?'is-next':'is-later');
        text('sf-rite__rank',item,['壹','贰','叁'][j]);
      }
      text('sf-rite__detail',item,line);
    });
    if(standalone){
      this.label(parent,opt.actions[0],this.actions.length);
    }else for(const a of opt.actions){
      this.label(this.action(parent,a,'sf-rite__service'),a,this.actions.length);
    }
  }
  private action(parent:HTMLElement,a:PalaceAction,style:string){
    const i=this.actions.length;
    const b=card(this.ctx,style,parent,()=>{
      if(this.actions[i]!==b||a.disabled||b.disabled||!this.visit||this.busy||this.now()<this.ready)return;
      if(!this.ctx.player.alive||this.ctx.game.state!=='modal')return;
      this.busy=true;
      try{
        const response=a.commit();
        if(response!==undefined){
          this.ready=this.now()+.16;
          this.paint(response,i);
        }else{
          const after=this.visit.after;
          this.close();
          this.ctx.game.closeModal();
          after?.();
        }
      }finally{this.busy=false;}
    });
    b.disabled=!!a.disabled;
    b.dataset.name='palace-option-'+(i+1);
    this.actions.push(b);
    return b;
  }
  private label(button:HTMLElement,a:PalaceAction,index:number){
    const strip=el('sf-rite__strip',button);
    text('sf-rite__key',strip,String(index),UIFontRole.Number);
    text('',strip,a.label);
    if(a.price!==undefined)text('sf-rite__price',strip,a.price+' 灵石');
    if(a.disabled)text('sf-rite__reason',strip,a.disabled);
  }
}
