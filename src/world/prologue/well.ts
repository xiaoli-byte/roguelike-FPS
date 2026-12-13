import {Vector3} from 'three';
import type {GameContext, Interactable} from '../../core/types';
import {WELL, type Hall} from './palace';
import {brass, cable, cedar, gild, iron, ivory, knot, lantern, metal, patina, rod, sides, silk, timber, vermilion} from './craft';
import {jug} from './keepsakes';
import {grass} from './growth';
import {Stone,tau} from './stone';

const water=0x5fe7dc;
const visited='palace.rested';

/** 风口的汲水井。井台分三圈错缝石，辘轳、绳和水桶指向能用的那一侧。 */
export function wellArt(b:Stone){
  b.at(WELL.x,0,WELL.z,0,()=>{
    b.shade(0,0,3.61,3.61,.96);
    b.shade(.67,-.8,3.43,4.3,.5,.15);
    b.vessel(0,.015,0,[[0,1.58],[.14,1.51],[.205,1.382]],0x8c5646,12);
    b.vessel(0,.208,0,[[0,1.1],[.54,1.1]],0x205360,12);
    b.vessel(0,.744,0,[[0,1.04],[.019,1.04]],0x38acb0,12,true);
    for(let n=0;n<3;n++)for(let j=0;j<12;j++)b.at(0,0,0,tau*(j+n*.5)/12,()=>{
      const rim=n===2;
      b.block(0,.21+n*.285,1.145,rim?.627:.59,rim?.244:.281,rim?.516:.347,
        rim?(j%4===1?0xd89554:0xeaba7a):[0x9d6446,0xc28358,0xba8059,0xad6e54][(j+2*n)%4],.04);
      if(!n&&j%3===1)grass(b,.023,.027,1.574,.44,'sand',4);
    });
    for(const s of sides){
      const x=s*1.26;
      b.block(x,0,0,.219,3.31,.247,timber,.03);
      for(const y of [1.072,2.303,2.79,3.15])b.block(x,y,0,.296,.103,.326,brass,.019);
      rod(b,[x,2.597,0],[s*.783,3.08,0],.071,cedar);
      b.block(x,3.324,0,.123,.16,.153,gild,.024);
    }
    b.block(0,3.028,0,3.57,.197,.304,cedar,.032);
    b.block(0,2.861,.159,1.873,.507,.11,patina,.036);
    b.write('赤沙古井',0,3.122,.219,.34,ivory,false);
    knot(b,-1.687,2.985,0,.764);
    lantern(b,1.605,2.98,0,.786,0x66fff4,true);
    rod(b,[-1.53,2.196,0],[1.73,2.196,0],.096,metal);
    rod(b,[-.378,2.196,0],[.401,2.196,0],.192,timber,.192,10);
    for(let j=0;j<13;j++){
      const x=-.336+j*.051;
      rod(b,[x,2.196,0],[x+.044,2.196,0],.21,j%3===0?brass:silk,.205,10);
    }
    rod(b,[1.643,2.196,0],[1.643,1.819,.236],.056,brass);
    rod(b,[1.643,1.819,.236],[1.966,1.819,.236],.066,vermilion);
    rod(b,[.027,2.23,.199],[.118,1.634,.279],.022,silk);
    for(const s of sides)cable(b,[.118,1.634,.279],[.118+s*.233,1.388,.279],.022,.019,silk,4);
    b.vessel(.118,1.022,.279,[[0,.171],[.366,.251],[.376,.213],[.31,.213]],cedar,10);
    for(const y of [1.07,1.319])b.vessel(.118,y,.279,[[0,y>1.2?.246:.196],[.039,y>1.2?.251:.202]],iron,10);
    b.vessel(.118,1.361,.279,[[0,.201],[.012,.199]],water,10,true);
    jug(b,-.767,1.027,.861,.552,0x32676b);
    b.air('halo',0,1.057,.208,2.982,1.1,water,.49);
    b.air('spark',0,1.16,0,1.321,1.19,water,.76,10);
    b.lamp(0,1.11,.332,3.65,water);
  });
}

export class Well{
  readonly item:Interactable;
  private remove:()=>void;
  constructor(private ctx:GameContext,h:Hall){
    const position=new Vector3(h.x+WELL.x,1.34,h.z+WELL.z);
    this.item={
      enabled:false,position,radius:3.27,
      prompt:()=>({title:'赤沙古井',color:'#91efde',subtitle:ctx.run.flags[visited]?'再次保存 · 从古井继续征程':'在井边休整 · 恢复生命和护盾并保存进度'}),
      onInteract:()=>{
        if(!this.item.enabled||ctx.game.state!=='playing'||!ctx.player.alive||
          ctx.player.position.distanceToSquared(position)>3.75**2)return;
        const first=!ctx.run.flags[visited];
        if(first){
          ctx.player.heal(ctx.player.maxHp());
          ctx.player.addShield(ctx.player.maxShield());
        }
        ctx.run.flags[visited]=1;
        const saved=ctx.game.saveCheckpoint?.()===true;
        if(!saved&&first)delete ctx.run.flags[visited];
        ctx.audio.play('pickup_health',{position});
        ctx.fx.burst(position,water,22,1.5,.95,.085,-.83);
        ctx.fx.ring(ctx.player.position,2.35,water,.52);
        if(saved)ctx.ui.toast((first?'生命与护盾已恢复 · ':'')+'进度已保存到赤沙古井','#8bfada',3.7);
        else ctx.ui.toast((first?'已恢复 · ':'')+'未能保存进度，可在井边重试','#ffbd8c',4);
      },
    };
    this.remove=ctx.interact.add(this.item);
  }
  dispose(){this.item.enabled=false;this.remove();}
}
