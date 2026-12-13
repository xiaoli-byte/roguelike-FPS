import * as T from 'three';
import type { Stone } from './stone';
import { crane, knot, sides, vermilion } from './craft';

const ease=(t:number)=>t*t*(3-2*t);

/** 从茶案飞向门楼、再飞到将军身前的是同一只系着两枚红结的纸鹤。 */
export function buildCourier(b:Stone) {
  b.part('双结家书',()=>{
    b.flyingPaper(()=>crane(b,0,0,0,1,0,0xfff2ca,true));
    for(const s of sides){
      b.block(s*.116,.031,.003,.073,.098,.154,vermilion,.014);
      knot(b,s*.13,.035,-.03,.56);
    }
    b.air('halo',0,.145,0,2.121,1.975,0xffbb59,.388);
    b.air('spark',0,0,0,.664,.713,0xffcb80,.87,6);
  });
}

export class Courier {
  private readonly bird:T.Object3D;
  private readonly start=new T.Vector3();
  private readonly end=new T.Vector3();
  private readonly side=new T.Vector3();
  constructor(mesh:T.Mesh){
    this.bird=mesh.getObjectByName('双结家书')!;
    this.bird.visible=false;
  }
  /** 先从杯沿起飞，越过下茶台的阶沿，再贴着红毯转进门楼。 */
  lead(seconds:number) {
    const b=this.bird;
    if(seconds<0||seconds>5.63){b.visible=false;return;}
    const a=ease(Math.min(1,seconds/2.84)),h=ease(Math.min(1,seconds/.87));
    const f=ease(Math.min(1,Math.max(0,(seconds-1.46)/4.17)));
    b.visible=true;
    b.position.set(6.496-6.496*a,2.023+h*.838+.154*Math.sin(seconds*4.2)-.53*f,-2.62-1.563*a-11.2*f);
    b.rotation.set(.13*Math.cos(seconds*3.8),-1.956-1.186*ease(Math.min(1,seconds/3.41)),.21*Math.sin(seconds*2.12));
    b.scale.setScalar(.714*h*(1-ease(Math.max(0,(seconds-4.63)))));
  }
  /** 起点只取一次。即使玩家绕到另一岸，信也不会黏着镜头一起转。 */
  deliver(t:number,time:number,from:T.Vector3,to:T.Vector3,room:{x:number;z:number}) {
    const b=this.bird;
    if(t<0){b.visible=false;return;}
    if(!b.visible){
      this.start.copy(from);
      this.start.y+=1.31;
      this.side.set(to.z-from.z,0,from.x-to.x).normalize();
      this.start.addScaledVector(this.side,1.47);
      b.visible=true;
    }
    this.end.copy(to);
    const arch=Math.sin(Math.PI*t);
    b.position.lerpVectors(this.start,this.end,t).addScaledVector(this.side,arch*2.07);
    b.position.x-=room.x;
    b.position.y+=2.764*arch+.19*Math.sin(time*3.83)*arch;
    b.position.z-=room.z;
    const v=6.504*Math.cos(Math.PI*t);
    const yaw=Math.atan2(this.end.x-this.start.x+v*this.side.x,this.end.z-this.start.z+v*this.side.z);
    b.rotation.set(-.273*Math.cos(t*Math.PI),yaw,.25*Math.sin(t*7.61));
    b.scale.setScalar(.944*ease(Math.min(1,t*8))*(1+.51*arch));
  }
}
