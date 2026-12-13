import { Vector3, type Object3D } from 'three';
import type { GameContext, Interactable } from '../../core/types';
import { claimed, kindle, lightChoices } from '../../player/skills/illumination';
import { arc, brass, diamond, gild, iron, ivory, patina, rod, sides } from './craft';
import { Stone, tau } from './stone';
import type { Palace } from './palace';

/** 主线后殿与祭台各留一盏，支路不占次数。用房间共用的材质，只加一件会浮动的器物。 */
const name='金爵 · 续灯';
export function bowlPlace(plan:Palace){
  const [x,y,z]=plan.exit;
  return new Vector3(x,y+1.07,z+(plan.sand?5.4:3.75));
}
export function bowlArt(b:Stone,p:Palace){
  if(!p.step||b.room!==p.main[1])return;
  const v=bowlPlace(p);
  b.part(name,()=>b.at(v.x-b.room.x,v.y,v.z-b.room.z,0,()=>{
    for(let i=0;i<3;i++)b.at(0,0,0,i*tau/3,()=>{
      rod(b,[0,-.4,.19],[0,-.846,.361],.076,brass,.037);
      b.vessel(0,-.861,.365,[[0,.065],[.069,.037]],gild,6);
    });
    b.vessel(0,0,0,[[-.468,.196],[-.411,.293],[-.155,.417],[.104,.44],[.189,.571],[.244,.57]],brass,16);
    b.vessel(0,0,0,[[-.349,.338],[-.117,.455],[.104,.459]],patina,16);
    for(const h of [-.12,.069,.204])b.vessel(0,h,0,[[0,h>.2?.603:.477],[.051,h>.2?.591:.463]],gild,16);
    for(let i=0;i<12;i++)b.at(0,0,0,i*tau/12,()=>diamond(b,0,0,.467,.063,.078,ivory,true));
    for(const s of sides){
      arc(b,s*.505,.044,0,.224,.166,.064,gild,16);
      b.vessel(s*.449,.227,0,[[0,.032],[.153,.041],[.181,.089],[.221,.082]],gild,7);
    }
    b.vessel(0,.235,0,[[0,.524],[.026,.522]],iron,16);
    b.vessel(0,.265,0,[[0,.489],[.021,.486]],0xff941f,16,true);
    b.flame(.27,()=>b.vessel(0,.269,0,[[0,.122],[.198,.171],[.39,.086,-.07],[.632,.006,.057]],0xffe686,8,true));
    b.air('halo',0,.42,0,2.4,2.4,0xffba32,.59);
    b.air('spark',0,.486,0,.811,2.8,0xffc262,.96,16);
    b.at(0,-.978,0,0,()=>{
      arc(b,0,0,0,1.021,.991,0,gild,40,0,tau,true);
      for(let j=0;j<5;j++)arc(b,0,0,0,.916,.868,.01,gild,10,j*tau/5+.139,(j+1)*tau/5-.139,true);
    },1,0,-tau/4);
  }));
}

export class Offering {
  readonly item:Interactable;
  private readonly bowl:Object3D;
  private readonly off:()=>void;
  constructor(private ctx:GameContext,private p:Palace,mesh:Object3D){
    this.bowl=mesh.getObjectByName(name)!;
    this.bowl.visible=false;
    this.item={position:bowlPlace(p),radius:2.73,enabled:false,
      prompt:()=>({title:name,subtitle:'选择一项英雄觉醒 · 本局持续有效',color:'#ffd676'}),
      onInteract:()=>{if(this.item.enabled)this.offer();}};
    this.off=ctx.interact.add(this.item);
  }
  offer(after?:()=>void){
    const {ctx,p:{step}}=this,hero=ctx.player.hero;
    if(!hero||claimed(ctx,step)||!ctx.ui.showPalace||!lightChoices(ctx).length)return false;
    return ctx.ui.showPalace({
      kind:'kindle',caption:'照夜地宫　·　'+hero.name+'　·　第'+['','一','二','三','四','五'][step]+'盏',
      title:'金爵觉醒',hint:'专精或兼修，已学效果全部保留。一脉修满三阶后解锁「两灯相照」。',
      options:()=>lightChoices(ctx).map(a=>({
        name:a.name,source:a.source,level:a.level,lines:a.steps,
        emblem:a.path==='echo'?'flame':a.path==='passive'?hero.id+'_passive':hero[a.path].id,
        actions:[{label:a.level?'升至'+['一','二','三'][a.level]+'阶':'点亮一阶',commit:()=>{
          if(a.level===3||!kindle(ctx,step,a.path))return '这一盏已经领过了';
          this.bowl.visible=this.item.enabled=false;
          ctx.audio.play('skill_buff');
          ctx.fx.burst(this.item.position,0xffca63,25,4,.66,.09,1);
          ctx.ui.toast(a.name+' · '+a.steps[a.level],'#ffdc8b',3);
        }}],
      })),after,
    });
  }
  update(show:boolean,time:number){
    const active=show&&!claimed(this.ctx,this.p.step);
    this.bowl.visible=this.item.enabled=active;
    if(active)this.bowl.position.y=.056*Math.sin(time*2.12);
  }
  dispose(){this.off();}
}
