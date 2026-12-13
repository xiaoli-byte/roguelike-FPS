import * as T from 'three';
import type { GameContext, IEnemy } from '../../core/types';

const count=28;
type Band=T.InstancedMesh<T.TorusGeometry,T.MeshBasicMaterial>;
/** 两股交错的锁链在精英身上合拢。剩余时间由战斗系统提供，锁链不改变敌人动作。 */
export class Bindings {
  private bands=new Map<IEnemy,Band>();
  private spare:Band[]=[];
  private link=new T.Object3D();
  private off:(()=>void)[]=[];
  constructor(private ctx:GameContext,private group:T.Group){
    if(ctx.events){
      this.off.push(ctx.events.on('enemy:armorBroken',({enemy})=>this.shatter(enemy,0xffba51)),
        ctx.events.on('enemy:shieldBroken',({enemy})=>this.shatter(enemy,0x61dfff)));
    }
  }
  private shatter(e:IEnemy,color:number){
    if(!e.isElite||e.isBoss||!e.alive)return;
    const p=e.getBodyCenter(new T.Vector3());
    this.ctx.fx.burst(p,color,32,6,.55,.11,-7);
    this.ctx.fx.ring(e.position,e.radius*1.84,color,.39);
    this.ctx.audio.play('shield_break',{position:p,volume:.61});
  }
  private make(){
    const b=new T.InstancedMesh(new T.TorusGeometry(1,.207,5,10),
      new T.MeshBasicMaterial({color:0x67ffe2,toneMapped:false,transparent:true,depthWrite:false}),count*2);
    b.name='镇印锁链';b.frustumCulled=false;
    b.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.group.add(b);
    return b;
  }
  update(t:number){
    const enemies=this.ctx.enemies?.list;
    if(!enemies)return;
    for(const [e,b] of this.bands){
      if(e.alive&&enemies.includes(e)&&Math.max(e.stunTime,e.dazedRemaining??0)>0)continue;
      b.visible=false;this.spare.push(b);this.bands.delete(e);
    }
    for(const e of enemies){
      if(!e.alive||!e.isElite||e.isBoss)continue;
      const remain=Math.max(e.stunTime,e.dazedRemaining??0);
      if(!(remain>0))continue;
      let b=this.bands.get(e);
      if(!b){
        b=this.spare.pop()??this.make();
        b.visible=true;
        this.bands.set(e,b);
        this.ctx.fx.ring(e.position,e.radius*1.6,0x58ffdf,.22);
      }
      const fade=Math.min(1,remain/.29);
      const radius=e.radius*(1.27+.18*(1-fade));
      b.position.copy(e.position);b.position.y+=e.height*.46;
      b.material.opacity=(.83+.13*Math.sin(t*12))*fade;
      b.material.color.setHex(remain<.68?0xffcd67:0x65f9d6);
      for(let j=0;j<2*count;j++){
        const s=j<count?1:-1,a=(j%count)*Math.PI*2/count+s*t*.29;
        const l=this.link;
        l.position.set(Math.sin(a)*radius,s*Math.sin(a)*e.height*.212,Math.cos(a)*radius);
        l.rotation.set(j%2===0?.21:1.335,a,s*Math.atan(.212*e.height*Math.cos(a)/radius),'YZX');
        l.scale.set(.148*radius,.085*radius,.105*radius);
        l.updateMatrix();
        b.setMatrixAt(j,l.matrix);
      }
      b.instanceMatrix.needsUpdate=true;
    }
  }
  dispose(){this.off.forEach(fn=>fn());this.bands.clear();this.spare=[];}
}
