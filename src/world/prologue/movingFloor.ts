import * as T from 'three';
import type { GameContext, IEnemy, IPlayer } from '../../core/types';
import type { StaticBox } from '../Collision';
import type { Hall, Rect } from './palace';
import { BRIDGE, COUNTER, SECRET, STEPS } from './devices';

const smooth=(v:number)=>{const f=Math.max(0,Math.min(1,v));return f*f*(3-2*f);};

function overlaps(p:IEnemy|IPlayer,room:Hall,r:Rect){
  return Math.abs(p.position.x-room.x-r.x)<r.w*.5+p.radius+.015 &&
    Math.abs(p.position.z-room.z-r.z)<r.d*.5+p.radius+.015;
}

/** 竖直运动只改变盒子的高度，碰撞世界的网格按 XZ 分桶。跨过角色脚底时同步托起。 */
export class MovingFloor {
  private lotus?:StaticBox;
  private coffin?:StaticBox;
  private readonly steps:(StaticBox|undefined)[]=[];
  private readonly dais?:T.Object3D;
  private readonly bridge?:T.Object3D;
  private readonly stair?:T.Object3D;
  private readonly wheel?:T.Object3D;
  private readonly spindle=new T.Vector3();
  private readonly pivot=new T.Quaternion();
  private readonly axis=new T.Vector3(0,0,1);
  private wantDown=false;
  private opened=false;
  private clock=0;
  private travel=0;
  private wait=0;
  private lastImpact=-1;
  constructor(private readonly ctx:GameContext,private readonly r:Hall,mesh:T.Mesh){
    this.dais=mesh.getObjectByName('莲灯');
    this.bridge=mesh.getObjectByName('棺桥');
    this.stair=mesh.getObjectByName('升阶');
    this.wheel=mesh.getObjectByName('手轮');
    if(this.stair)this.stair.position.y=-STEPS.height-.08;
    if(this.wheel){
      const m=this.wheel as T.Mesh;
      m.geometry.computeBoundingBox();
      m.geometry.boundingBox!.getCenter(this.spindle);
      // 握柄长于轮辐，轴心用实际轮毂而非包围盒中心。
      this.spindle.y=(r.setting==='coffins'?2.4:r.setting==='sluice'?.8:0)+.983;
    }
  }
  get down(){return this.wantDown;}
  get blocked(){return this.wait>.15;}
  get moving(){return this.wantDown?this.travel<1:this.travel>0;}
  get complete(){return this.clock>=(this.dais?3.26:1.74);}
  get fraction(){return this.bridge?smooth(this.travel):smooth(this.clock/(this.dais?3.26:1.74));}
  raise(){this.opened=true;}
  toggle(){this.wantDown=!this.wantDown;}
  crank(amount:number){
    if(!this.wheel)return;
    this.pivot.setFromAxisAngle(this.axis,amount*Math.PI*1.72);
    this.wheel.quaternion.copy(this.pivot);
    this.wheel.position.copy(this.spindle).applyQuaternion(this.pivot).negate().add(this.spindle);
  }
  private body(rect:Rect,y:number,h:number,name:string) {
    const {x,z,w,d}=rect,u=x+this.r.x,v=z+this.r.z;
    return this.ctx.world.addBox(u-w/2,y,v-d/2,u+w/2,y+h,v+d/2,name);
  }
  private onTop(p:IEnemy|IPlayer,step:Rect,y:number){
    if(!p.alive||p.position.y>=y || !overlaps(p,this.r,step))return;
    p.position.y=y+.002;
    if(p.velocity.y<0)p.velocity.y=0;
  }
  private slideSteps(offset:number,cross=false){
    if(!this.stair)return;
    const {w,d,n,height}=STEPS;
    this.stair.position.y=offset;
    for(let k=0;k<n;k++){
      const i=n-1-k,top=offset+(i+1)*height/n;
      if(top<=.001){
        if(this.steps[k]){
          this.ctx.world.remove(this.steps[k]!);this.steps[k]=undefined;
        }
        continue;
      }
      const along=-(i+.5)*d/n;
      const tread=cross?{x:COUNTER.x+along,z:COUNTER.z,w:d/n,d:w}:{x:0,z:along,w,d:d/n};
      const box=this.steps[k]??=this.body(tread,0,top,'机关踏步');
      this.onTop(this.ctx.player,tread,top);
      for(const e of this.ctx.enemies.list)this.onTop(e,tread,top);
      box.maxY=top;
      if(this.lastImpact<k){
        this.lastImpact=k;
        if(!(k%3))this.ctx.fx.burst(new T.Vector3(this.r.x+tread.x,top+.05,this.r.z+tread.z),0x87ffd7,7,2,.45,.071,2);
      }
    }
    if(offset<=-height)this.lastImpact=-1;
  }
  private raiseSteps(dt:number){
    if(!this.stair || this.complete)return;
    const t=this.clock+=dt;
    if(this.dais){
      // 先把座底移过头顶，才开始露出第一级台阶。
      const rise=4.48*smooth(t/1.52);
      this.dais.position.y=rise;
      if(this.lotus){
        this.lotus.minY=rise;
        this.lotus.maxY=rise+SECRET.h;
      }
    }
    this.slideSteps(-(STEPS.height+.08)*(1-smooth((t-(this.dais?1.52:0))/1.74)));
    if(!this.dais)this.crank(this.fraction);
    if(this.complete){
      this.ctx.audio.play('land',{position:new T.Vector3(this.r.x,2,this.r.z-5),volume:.81,pitch:.65});
      if(this.dais)this.ctx.loot.spawnChest(new T.Vector3(this.r.x-2.05,2,this.r.z-6.84),'coins');
    }
  }
  private stepBridge(dt:number){
    if(!this.bridge||!this.moving)return;
    const {ctx,r}=this, {drop,top}=BRIDGE;
    const next=Math.min(1,Math.max(0,this.travel+(this.down?1:-1)*dt/1.83));
    const y=top-drop*smooth(next)+drop;
    const intersects=(p:IPlayer|IEnemy)=>p.alive&&overlaps(p,r,BRIDGE)&&
      p.position.y<y+.06 && p.position.y+p.height>y-2.04;
    const caught=ctx.enemies.list.filter(intersects);
    if(intersects(ctx.player)||caught.length>0){
      if(!this.wait)for(const e of caught)e.knockback(new T.Vector3(e.position.x>BRIDGE.x?9:-9,2,0));
      this.wait+=dt;
      if(this.wait>2.2){
        this.wantDown=!this.down;this.wait=0;
        ctx.ui.toast('吊索受阻，棺桥已退回','#ffd299');
      }
      return;
    }
    this.wait=0;
    this.travel=next;
    this.bridge.position.y=-drop*this.fraction;
    this.crank(this.fraction);
    this.slideSteps(-(STEPS.height+.08)*(1-this.fraction),true);
    this.coffin??=this.body(BRIDGE,y-1.98,1.98,'棺桥');
    this.coffin.minY=y-1.98;
    this.coffin.maxY=y;
    if(!this.moving){
      const p=new T.Vector3(r.x+BRIDGE.x,y-1.81,r.z+BRIDGE.z);
      ctx.fx.burst(p,0x80eaff,28,4,.58,.133,6);
      ctx.audio.play('land',{position:p,volume:1.3,pitch:.53});
      if(this.down) {
        ctx.fx.ring(p,6,0x92ffdf,.71);
        for(const e of ctx.enemies.list){
          if(e.alive&&!e.isBoss&&!e.ambient&&e.position.distanceToSquared(p)<36)ctx.combat.applyStatus(e,'stun',1,2);
        }
      }
    }
  }
  update(dt:number,here:boolean) {
    if(this.dais&&!this.lotus&&here)this.lotus=this.body(SECRET,0,SECRET.h,'守灯莲台');
    if(this.opened)this.raiseSteps(dt);
    if(this.bridge){
      if(here&&!this.coffin)this.coffin=this.body(BRIDGE,BRIDGE.top+BRIDGE.drop-1.98,1.98,'棺桥');
      this.stepBridge(dt);
    }
  }
  dispose() {
    const w=this.ctx.world;
    if(this.lotus)w.remove(this.lotus);
    if(this.coffin)w.remove(this.coffin);
    for(const b of this.steps)if(b)w.remove(b);
  }
}
