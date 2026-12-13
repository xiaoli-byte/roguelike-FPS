import { Vector3 } from 'three';
import type { AdventureInfo, DamageResult, GameContext, IEnemy } from '../../core/types';
import { blastPlayer } from '../../enemies/Hazards';
import { isPurgeKill } from '../../progression/scrolls/ScrollKit';
import { floorAt, type Hall, type Palace } from './palace';

type Trial='hatch'|'burst';
const colors={hatch:0xffc850,burst:0xff5639};
const rules={
  hatch:{title:'余烬转生',detail:'守卫倒下，金龟破壳'},
  burst:{title:'殉火附身',detail:'敌人倒下后避开红圈'},
};
type Pending={kind:Trial; at:Vector3; left:number; cancel:()=>void; level:number; hall:Hall};

/** 首次遭遇有固定教学。第二间秘室按本局种子选规则，不推进掉落随机序列。 */
export function trialFor(r:Hall,seed:number):Trial|undefined {
  if(r.setting==='workshop')return 'hatch';
  if(r.setting==='vigil')return 'burst';
  if(r.setting==='archive')return (Math.imul(seed,0x9e3779b1)>>>31)?'burst':'hatch';
}
const scarab='gilt_beetle';
const radius=3.25;
export class Trials {
  private readonly queue:Pending[]=[];
  private readonly stop?:()=>void;
  private active?:Hall;
  private count=0;
  constructor(private ctx:GameContext,private plan:Palace){
    if(plan.vault||plan.step===4)
      this.stop=ctx.events?.on('enemy:killed',({enemy,result})=>this.fall(enemy,result));
  }
  get pending(){return this.queue.length>0;}
  private room(info?:AdventureInfo|null){
    const i=info?.encounters?.findIndex(r=>r.phase==='active')??-1;
    return this.plan.halls[i];
  }
  private fall(e:IEnemy,result:DamageResult){
    if(isPurgeKill(result)||e.ambient||e.isBoss||e.def.id===scarab||e.def.id==='mirage_toad_decoy')return;
    const ctx=this.ctx,hall=this.room(ctx.stage.exploration);
    if(!hall||!ctx.player.alive)return;
    const kind=trialFor(hall,ctx.run.seed);
    if(!kind)return;
    // 飞行敌人的预警也落在地面。转生挪到最近的有净空的走面，不在楼梯中间或棺内生成。
    const at=e.position.clone();
    at.y=floorAt(hall,at.z,at.x);
    if(kind==='hatch'){
      const probe=new Vector3();
      if(ctx.nav.nearestWalkable(at,probe)&&Math.abs(probe.x-hall.x)<hall.w/2&&Math.abs(probe.z-hall.z)<hall.d/2)
        at.copy(probe);
      if(ctx.world.overlapsBody(at.x,at.y+.07,at.z,.51,.93)){
        const clear=this.spawnPoint(hall,at);
        if(!clear)return;
        at.copy(clear);
      }
    }
    at.y+=.041;
    const left=kind==='hatch'?.81:1.18;
    const cancel=ctx.fx.groundWarning(at,kind==='burst'?radius:.96,left,colors[kind]);
    this.queue.push({kind,at,left,cancel,level:e.level,hall});
    ctx.fx.burst(at,colors[kind],9,1.9,.63,.095,1);
    ctx.audio.play('telegraph',{position:at,pitch:kind==='burst'?.89:1.4,volume:.39});
  }
  private spawnPoint(h:Hall,origin:Vector3){
    const {world,nav}=this.ctx;
    for(let k=1;k<=32;k++){
      const angle=k*2.4,r=.73+.14*k;
      const pos=new Vector3(origin.x+Math.sin(angle)*r,0,origin.z+Math.cos(angle)*r);
      if(Math.abs(pos.x-h.x)>=h.w/2-.64||Math.abs(pos.z-h.z)>=h.d/2-.64)continue;
      pos.y=floorAt(h,pos.z,pos.x);
      if(nav.isWalkable(pos.x,pos.z)&&!world.overlapsBody(pos.x,pos.y+.061,pos.z,.51,.93))return pos;
    }
    return null;
  }
  update(dt:number,info:AdventureInfo){
    const hall=this.room(info),ctx=this.ctx;
    const kind=hall&&trialFor(hall,ctx.run.seed);
    if(this.active!==hall){
      this.active=hall;this.count=0;
      if(kind)ctx.ui.toast(rules[kind].title+' · '+rules[kind].detail,'#ffbf74',3.4);
    }
    for(let i=this.queue.length-1;i>=0;i--){
      const q=this.queue[i];
      if(q.hall===hall&&ctx.player.alive&&(q.left-=dt)>0)continue;
      this.queue.splice(i,1);q.cancel();
      if(q.hall!==hall||!ctx.player.alive)continue;
      this.count++;
      if(q.kind==='hatch'){
        ctx.fx.ring(q.at,1.34,colors.hatch,.36);
        ctx.enemies.spawn(scarab,{position:q.at,level:q.level});
      }else{
        const point=q.at.clone();point.y+=.46;
        ctx.fx.explosion(point,radius,colors.burst);
        ctx.audio.play('explosion',{position:point,volume:.45,pitch:1.17});
        blastPlayer(ctx,point,radius,18,'fire',null,.52,.16,2.4);
      }
    }
    info.palaceTrial=kind?{...rules[kind],pending:this.queue.length,count:this.count}:undefined;
  }
  dispose(){this.stop?.();for(const q of this.queue)q.cancel();this.queue.length=0;}
}
