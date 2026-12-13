import * as T from 'three';
import type { GameContext, IEnemy, IPlayer } from '../../core/types';
import type { StaticBox } from '../Collision';
import type { Hall } from './palace';
import type { Rite } from './devices';
import { BANKS, RISE, type Step } from './levels';
import { foretell } from './foretell';
import { Courier } from './courier';

const smooth=(v:number)=>{const t=Math.max(0,Math.min(v,1));return t*t*(3-2*t);};
const toward=(from:number,to:number,dt:number)=>from+Math.sign(to-from)*Math.min(Math.abs(to-from),dt);

/** 月台两侧均有阶梯。先托起角色再更新碰撞；退台时自然下落。 */
class MoonBank {
  private readonly boxes:(StaticBox|undefined)[]=[];
  readonly part:T.Object3D;
  constructor(private ctx:GameContext,private hall:Hall,private steps:Step[],mesh:T.Mesh,i:number){
    this.part=mesh.getObjectByName('月台'+i)!;
    this.part.position.y=-RISE-.081;
  }
  private lift(p:IEnemy|IPlayer,s:Step,y:number){
    if(!p.alive||p.position.y>=y)return;
    if(Math.abs(p.position.x-this.hall.x-s.x)>=s.w*.5+p.radius+.002||
      Math.abs(p.position.z-this.hall.z-s.z)>=s.d*.5+p.radius+.002)return;
    p.position.y=y+.001;if(p.velocity.y<0)p.velocity.y=0;
  }
  move(offset:number){
    if(this.part.position.y===offset)return;
    const {world,player,enemies}=this.ctx;
    const rising=offset>this.part.position.y;
    this.part.position.y=offset;
    for(const [i,s] of this.steps.entries()){
      const y=s.top+offset;
      if(y<=.001){
        if(this.boxes[i])world.remove(this.boxes[i]!);
        this.boxes[i]=undefined;
        continue;
      }
      const x=this.hall.x+s.x,z=this.hall.z+s.z;
      const b=this.boxes[i]??=world.addBox(x-s.w*.5,0,z-s.d*.5,x+s.w*.5,y,z+s.d*.5,'月台');
      if(rising){
        this.lift(player,s,y);
        for(const e of enemies.list)this.lift(e,s,y);
      }
      b.maxY=y;
    }
  }
  dispose(){for(const b of this.boxes)if(b)this.ctx.world.remove(b);}
}

export class MoonCourt {
  private readonly banks:MoonBank[];
  private readonly heights=new T.Vector2(-RISE-.081,-RISE-.081);
  private readonly judge:ReturnType<typeof foretell>;
  private readonly letter:Courier;
  private readonly locks:T.Object3D[];
  private readonly flares:T.Object3D[];
  private readonly progress=[0,0,0];
  private readonly pivot=new T.Vector3();
  private readonly point=new T.Vector3();
  private phase=1;
  private age=0;
  private readonly arc=new T.Vector3(0,0,1);
  private ended=false;
  private exchange=0;
  private released=0;
  private farewell=false;
  private readonly night=new T.Color(0xbdd9ff);
  private readonly red=new T.Color(0xff8161);
  private readonly silver=new T.Color(0x8cf6ff);
  constructor(private readonly ctx:GameContext,private readonly hall:Hall,mesh:T.Mesh,
    private readonly orbit:T.Vector4,private readonly light:T.HemisphereLight){
    this.banks=BANKS.map((steps,i)=>new MoonBank(ctx,hall,steps,mesh,i));
    this.judge=foretell(hall,this.heights);
    this.letter=new Courier(mesh);
    mesh.add(this.judge.mesh);
    this.locks=[-1,1].map(s=>mesh.getObjectByName('誓索'+s)!);
    this.flares=[0,1,2].map(i=>mesh.getObjectByName('归岸灯'+i)!);
    for(const light of this.flares)light.visible=false;
  }
  private snap(age:number,dt:number){
    const r=this.hall;
    for(const [i,lock] of this.locks.entries()){
      const t=age-.26-.224*i;
      if(t<=0)continue;
      if(t<=dt){
        this.point.set(r.x,7.84,r.z-22.462);
        this.ctx.fx.burst(this.point,0xffb841,38,6,1.36,.181,5);
        this.ctx.audio.play('pipa_snap',{position:this.point,volume:1.2,pitch:i?.87:.62});
      }
      if(t>1.67){lock.visible=false;continue;}
      const s=i?1:-1;
      this.pivot.set(s*11.763,11.084,-23.18);
      const angle=s*1.338*(1-Math.cos(t*4.87)*Math.exp(-t*1.89));
      lock.quaternion.setFromAxisAngle(this.arc,angle);
      lock.position.copy(this.pivot).applyQuaternion(lock.quaternion).negate().add(this.pivot);
      lock.position.y-=14*smooth((t-.723)/.95);
    }
  }
  private shift(dt:number){
    const target=this.ended?0:this.phase;
    const targetX=target===2?1:0,targetZ=target===3?1:0;
    this.exchange=toward(this.exchange,targetX,dt/1.38);
    this.released=toward(this.released,targetZ,dt/1.38);
    const x=smooth(this.exchange),z=smooth(this.released);
    const v=this.orbit;
    v.x=toward(v.x,targetX,dt/1.16);
    v.y=toward(v.y,this.phase===3?1:0,dt/1.68);
    v.z=toward(v.z,this.phase===3?Math.PI*1.75:Math.PI*.75,dt*(this.phase===3?1.688:1.302));
    this.heights.set((x-1)*(RISE+.081),(z-1)*(RISE+.081));
    for(const [i,bank] of this.banks.entries())bank.move(i%2?this.heights.y:this.heights.x);
    this.light.color.copy(this.night).lerp(this.red,v.x*.72).lerp(this.silver,v.y*.52);
    if(this.phase===2&&this.age<2.63)this.snap(this.age,dt);
    if(this.phase===3)for(const l of this.locks)l.visible=false;
  }
  private fly(dt:number,time:number,after:number,rite?:Rite){
    for(const [i,light] of this.flares.entries()){
      if(!rite?.lit(i)&&!this.ended&&this.progress[i]===0)continue;
      if(!light.visible&&this.ended&&after<.12*i)continue;
      light.visible=true;
      const duration=(this.progress[i]+=dt);
      const rise=smooth(duration/1.07),away=smooth((after-.42*i)/9.61);
      // 北岸灯群向上飘离，绕场心旋转会横穿出口和纸鹤案。
      const circle=light.rotation.y=.014*Math.sin(time*.966+i)+(i===2?0:away*1.567);
      light.position.y=-4.416*(1-rise)+Math.sin(duration*1.64+i)*.165+11.93*away;
      light.position.z=-away*11.36;
      light.position.x=.683*away*Math.cos(circle);
    }
  }
  update(dt:number,t:number,after:number,rite:Rite|undefined,safe:boolean,here:boolean){
    if(rite&&rite.phase>this.phase){this.phase=rite.phase;this.age=0;}
    if(safe&&!this.ended){this.ended=true;this.phase=3;}
    this.age+=dt;
    this.judge.show(here&&!safe?rite?.attack:undefined);
    const progress=here&&!safe?rite?.delivery??-1:-1;
    const general=progress>=0?this.ctx.enemies.list.find(e=>e.alive&&e.palaceRite===rite):undefined;
    if(general)general.getBodyCenter(this.point);
    this.letter.deliver(general?progress:-1,t,this.ctx.player.position,this.point,this.hall);
    if(!here&&!safe)return;
    if(this.phase>1&&here)this.shift(dt);
    this.fly(dt,t,after,rite);
    this.orbit.w=toward(this.orbit.w,Number(this.ended||!!rite?.freed),dt*.67);
    if(!this.farewell&&this.ended&&after>3.9&&here){
      this.farewell=true;
      this.ctx.ui.toast('十二俱安 · 双结灯飞向了沙口','#ffe2a2');
    }
  }
  get highGround(){
    return this.heights.x>-.36?'east':this.heights.y>-.36?'north':'flat';
  }
  dispose(){for(const b of this.banks)b.dispose();}
}
