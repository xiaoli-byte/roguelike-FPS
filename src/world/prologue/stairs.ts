import type { Stone } from './stone';
import { treads, type Surface, type Tier } from './levels';
import { brass, gild, iron, metal, sides } from './craft';

const hues:Record<Surface,[number,number,number,number]>={
  pine:[0x5a3440,0x794741,0x905345,0xffab52],
  basalt:[0x1f283d,0x313d54,0x43567b,0x6dafff],
  jade:[0x103039,0x205052,0x31706c,0x4affd7],
  copper:[0x312231,0x513341,0x85523c,0xff9d39],
  ivory:[0x25283d,0x474865,0x64627b,0xffca68],
  ochre:[0x532637,0x8a4840,0xb36b4f,0xffca66],
};

function deck(b:Stone,a:Tier){
  const {x,z,w,d,skin,top:y}=a;
  const [shadow,timber,cap,glow]=hues[skin],wood=skin==='pine';
  b.block(x,-.09,z,w-.032,y+.018,d-.032,shadow,.037);
  b.block(x,y-.263,z,w+.013,.139,d+.013,cap,.031);
  b.block(x,y-.169,z,w+.018,.028,d+.018,brass,0);
  b.block(x,y-.129,z,w-.004,.103,d-.006,iron,.021);
  // 盖板横跨走道；石台的长短砖错缝，侧壁不延伸到同高平台的上方。
  const count=Math.max(1,Math.round(d/(wood?.43:2.16)));
  for(let j=0;j<count;j++) {
    const v=z-d*.5+(j+.5)*d/count;
    let l=x-w*.5;
    while(l<x+w*.5-.01){
      const dx=Math.min(x+w*.5-l,wood?12:(l===x-w*.5&&j%2?2.16:4.81));
      b.block(l+dx*.5,y-.084,v,dx-.012,.084,d/count-.017,wood?j%4?timber:cap:j%5===0?timber:b.floor,.014);
      l+=dx;
    }
  }
  for(const s of sides) {
    for(const north of [true,false]){
      const len=north?w:d;
      b.at(x+(north?0:s*w*.5),0,z+(north?s*d*.5:0),north?s<0?Math.PI:0:s*Math.PI*.5,()=>{
        b.block(0,y,-.158,len-.182,.014,.179,shadow,0);
        b.block(0,y+.014,-.212,len-.21,.009,.036,brass,0);
        b.block(0,.035,-.048,len-.071,.156,.158,timber,.021);
        const pillars=Math.max(2,Math.round(len/(wood?2.2:3.8)));
        for(let i=0;i<pillars;i++) {
          const u=(i+.5)*len/pillars-len*.5;
          b.block(u,.026,-.048,.218,y-.241,.191,wood?cap:timber,.028);
          b.block(u,y-.523,.013,.276,.222,.089,metal,.023);
          b.block(u,y-.438,.066,.091,.084,.024,brass,.01);
          b.block(u,y+.015,-.141,.074,.012,.077,glow,0,.785,true);
        }
      });
    }
  }
  b.shade(x,z,w*.68,d*.68,.31);
}

function stair(b:Stone,t:Tier){
  const [shadow,material,cap,glow]=hues[t.skin];
  const yaw=t.up==='W'?Math.PI/2:t.up==='E'?-Math.PI/2:t.up==='S'?Math.PI:0;
  const span=t.up==='N'||t.up==='S'?t.w:t.d;
  treads(t,(a,h,index)=>{
    b.at(a.x,0,a.z,yaw,()=>{
      b.block(0,-.04,0,span,h+.04,.5,material,.026);
      b.block(0,h-.083,.227,span-.112,.069,.069,cap,.012);
      b.block(0,h-.14,.254,span-.209,.031,.014,shadow,0);
      if(t.skin==='ivory'||t.skin==='copper'){
        const w=span*.47;
        b.block(0,h+.002,0,w,.009,.502,t.skin==='ivory'?0x813144:shadow,0);
        for(const s of sides)b.block(s*(w*.5-.14),h+.011,0,.052,.008,.493,brass,0);
      }
      for(const s of sides){
        const x=s*(span*.5-.259);
        b.block(x,h-.153,.238,.451,.16,.05,shadow,.018);
        b.block(x,h-.024,0,.442,.041,.49,shadow,.008);
        if(index%3===0){
          b.block(x,h-.118,.267,.194,.044,.016,glow,0,0,true);
          b.block(x,h+.018,0,.102,.01,.108,gild,0,.785);
        }
      }
    });
  });
}

/** 同一份踏步尺寸交给 CollisionWorld。材质、灯钉、织毯不参与碰撞。 */
export function steps(b:Stone){
  for(const tier of b.room.tiers) {
    if(tier.up)stair(b,tier);
    else deck(b,tier);
  }
}
