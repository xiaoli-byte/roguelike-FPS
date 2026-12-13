import * as T from 'three';
import { BossMove } from './framework/BossMove';
import type { BossMoveSpec } from './framework/BossDef';
import type { Warlord } from './Warlord';
import { EDICT, PHASE, STRIP, WAVE, MARKS, signedDistance, crossedTide, readEdict, type Edict, type EdictId } from '../../world/prologue/edict';
import { DEVICES, type Rite } from '../../world/prologue/devices';

const TEAL=0x73ffe2,FLARE=0xff7b48,HONEY=0xffc76b;
const moveHint=['封渡 · 移出三道赤印','焚潮 · 跃过火环或登高','渡灯引路 · 站进青色灯路'];
const named=['一 · 守关','二 · 焚甲','三 · 归渡'];
const bounded=(n:number)=>Math.min(1,Math.max(0,n));

/** 祭台只读将军自己的阶段、硬直和出招时钟。战败、重进或预热时不把灯数留在存档里。 */
export class PalaceRite implements Rite {
  attack?:Edict;
  private readonly seals=new Set<number>();
  private readonly spot=new T.Vector3();
  private readonly pulse=new T.Vector3();
  private pause=0;
  private grace=0;
  private answerAge=-1;
  private travel=-1;
  private sent=false;
  private ended=false;
  private leapPending=false;
  private lastLine='';
  private dialogue=0;
  constructor(private readonly w:Warlord) {}
  get phase(){return this.w.phase+1;}
  get center(){return this.w.bossCenter;}
  get reading(){
    if(!this.attack)return undefined;
    const p=this.w.ctx.player,q=p.position,c=this.center;
    return readEdict(this.attack,q.x-c.x,q.z-c.z,q.y-c.y,p.onGround);
  }
  get letter(){return !!this.w.ctx.run?.flags?.['palace.letter'];}
  get lights(){return this.seals.size*4;}
  get freed(){return this.lights===12;}
  get opportunityLeft(){return this.grace;}
  get delivery(){return this.sent||this.ended||this.freed?-1:this.travel;}
  get ready(){
    const w=this.w;
    return !this.ended&&w.alive&&w.introDone&&!w.transitioning&&!w.staggered&&this.pause<=0&&
      this.phase>1&&this.lights<(this.phase===2?8:12);
  }
  get hint(){
    if(!this.w.introDone||this.ended)return '';
    if(this.w.transitioning)return this.phase===2?'双锁断裂 · 东西月台升起':'残月重圆 · 南北月台升起';
    if(this.w.staggered)return this.freed?'旧誓已解 · 将军放下了戒备':'灯火打断 · 趁机进攻';
    if(this.attack){
      const a=this.attack,reading=this.reading;
      if(reading==='past')return a.id===EDICT[1]?'火环已过 · 可以下台':'落印已过 · 可以移动';
      if(reading==='hit')return a.id===EDICT[1]?'焚潮已过 · 重新站位':'落印已过 · 重新站位';
      if(reading==='safe'){
        if(a.id===EDICT[1])return '月台已挡住焚潮 · 保持高位';
        return a.id===EDICT[0]?'已离赤印 · 等待落印':'已在灯路内 · 守住青光';
      }
      return moveHint[EDICT.indexOf(a.id)];
    }
    if(this.grace>0)return '闪避成功 · 趁破绽反击';
    if(this.phase===1)return '封渡后露出破绽 · 留意赤印';
    if(this.freed)return '十二人平安 · 送将军归渡';
    if(this.delivery>=0&&this.lights===8)return '家书将至 · 按 F 可提前接灯';
    if(this.ready)return '靠近金印按 F · 打断将军';
    if(this.phase===2&&this.lights===8)return '还差四灯 · 待月圆接引';
    return this.letter&&!this.sent?'家书越过了七年':'地印积蓄灯火';
  }
  get caption(){
    if(this.ended)return '七年旧誓 · 至此方休';
    const head=named[this.phase-1],w=this.w;
    if(!w.introDone)return w.wdef.title??'残月祭台的守陵人';
    if(this.dialogue>0)return head+'　“'+this.lastLine+'”';
    return head+'　'+(this.phase===1?'执印者，以身守闸':this.freed?'十二俱安，甲碎方休':'渡灯 '+this.lights+' / 12');
  }
  lit(i:number){return this.seals.has(i);}
  private line(text:string,duration:number){
    this.lastLine=text;this.dialogue=duration;
  }
  start(){
    this.w.queueMove(EDICT[0]);
    this.line('止步。闸外还有人。',4.3);
  }
  shift(){
    const w=this.w;
    this.attack=undefined;
    this.grace=0;
    w.setTaken('lantern',null);
    w.waves.clear();
    w.hazards.clear();
    this.leapPending=this.phase===2;
    const second=this.phase===2;
    this.travel=!second&&this.letter&&!this.sent?0:-1;
    this.line(second?'以身守闸，身死不退。':'那两枚红结……是你系的？',4.4);
    w.ctx.ui.banner(PHASE[this.phase-1],second?'锁链已断 · 登上月台躲避焚潮':'月圆照旧岸 · 沿灯路接回十二人',2.27);
    w.ctx.audio.play(second?'pipa_snap':'pipa_chord',{position:w.position,volume:.94,pitch:second?.68:.9});
    this.pause=0;
  }
  afterMove(m:BossMove){
    if(!this.leapPending||m.id!=='warlord_leap')return;
    this.leapPending=false;
    if(this.phase===2&&this.w.alive&&!this.w.transitioning)this.w.queueMove(EDICT[1]);
  }
  transitionEnded(){
    if(this.phase===3&&this.letter&&!this.sent)this.answerAge=0;
  }
  update(dt:number){
    if(this.ended||!this.w.alive||!this.w.introDone)return;
    this.pause=Math.max(0,this.pause-dt);
    this.dialogue=Math.max(0,this.dialogue-dt);
    if(this.grace>0){
      this.grace=Math.max(0,this.grace-dt);
      if(!this.grace)this.w.setTaken('lantern',null);
    }
    if(this.travel>=0&&this.w.transitioning)
      this.travel=Math.max(this.travel,.27*bounded(this.w.transitionTime/this.w.wdef.phases[1].seconds));
    if(this.answerAge>=0&&!this.sent&&!this.freed){
      this.answerAge+=dt;
      // 纸鹤随首轮灯路过河。落印后才送信，给玩家一次完整的辨路和躲避机会。
      // 主动打断、硬直等使首轮无法完成时，仍会在恢复后接灯，绝不吞掉家书。
      const oath=this.attack?.id===EDICT[2]?this.attack:undefined;
      const crossing=oath?bounded((oath.time+oath.windup)/(oath.windup+.31)):bounded(this.answerAge/4.36);
      this.travel=Math.max(this.travel,.27+.73*crossing);
      if(crossing>=1&&this.ready){
        // 优先替玩家接最远的灯。用过的印不重复计数。
        const w=this.w,p=w.ctx.player.position;
        let far=-1,chosen=-1;
        for(const [i,s] of DEVICES.moon.entries())if(!this.lit(i)){
          const d=Math.hypot(s.x+w.bossCenter.x-p.x,s.z+w.bossCenter.z-p.z);
          if(d>far){far=d;chosen=i;}
        }
        if(chosen>=0)this.answer(chosen,true);
      }
    }
  }
  /** F 或家书会撤销正在执行的招式和遗留预警。最后四盏留到归渡。 */
  answer(i:number,letter=false){
    if(!this.ready||this.lit(i)||!DEVICES.moon[i]||!Number.isInteger(i))return false;
    const w=this.w,{ctx}=w,s=DEVICES.moon[i],last=this.lights===8;
    const seconds=last?3.7:1.58;
    if(!w.stagger(seconds,'crash',last?1.85:1.37))return false;
    // 接灯打断替换闪避奖励。两种增伤不会叠乘。
    this.grace=0;
    w.setTaken('lantern',null);
    this.attack=undefined;
    this.seals.add(i);
    if(letter||last&&this.letter)this.sent=true;
    w.waves.clear();w.hazards.clear();w.endDash();
    w.expose(seconds);
    this.pause=seconds+.87;
    this.spot.set(s.x+w.bossCenter.x,.28,s.z+w.bossCenter.z);
    w.getBodyCenter(this.pulse);
    ctx.fx.burst(this.spot,HONEY,23,4.1,1.38,.135,-4);
    ctx.fx.ring(this.spot,6,HONEY,.74);
    ctx.fx.ring(w.position,9,TEAL,.96);
    ctx.fx.burst(this.pulse,TEAL,last?66:37,5.6,1.05,.163,-2);
    ctx.audio.play(last?'pipa_bloom':'pipa_chord',{position:w.position,volume:1.17,pitch:.83+this.seals.size*.123});
    ctx.player.addShield(last?35:18);
    if(letter)ctx.ui.toast('家书 · 爹，我们十二个都到了。','#ffdd8a');
    else ctx.ui.toast(last?'旧誓已解 · 破绽大开':'渡灯 '+this.lights+' / 12 · 打断成功','#8bffef');
    this.line(last?'十二个……一个都没少。':letter?'原来，你已会撑船了。':this.lights===4?'有人在点灯？':'还差一程……',seconds+1.4);
    return true;
  }
  opportunity(seconds:number){
    this.grace=seconds;
    this.w.expose(seconds);
    this.w.setTaken('lantern',1.28);
  }
  finish(){
    if(this.ended)return;
    this.ended=true;
    this.w.ctx.run.flags['palace.lights']=this.lights;
    this.grace=0;
    this.attack=undefined;
    this.w.setTaken('lantern',null);
    this.w.ctx.audio.play('pipa_bless',{position:this.w.position,volume:.99,pitch:.83});
  }
}

/** 封渡判定三条锁印，焚潮扫过一次高度，归渡沿灯影留下六条安全通路。 */
export class EdictMove extends BossMove {
  private mark!:Edict;
  private previous=0;
  private touched=false;
  private impact=false;
  private nextPulse=0;
  private readonly atPoint=new T.Vector3();

  constructor(spec:BossMoveSpec,private readonly w:Warlord){
    super(spec);
    this.windupAnim=spec.id===EDICT[0]?'sweepReady':'raise';
    this.activeAnim=spec.id===EDICT[0]?'sweep':spec.id===EDICT[1]?'plant':'land';
  }
  protected override onStart(){
    const w=this.w,c=w.bossCenter;
    const p=w.ctx.player.position;
    w.halt();
    const yaw=Math.atan2(p.x-w.position.x,p.z-w.position.z);
    this.mark={id:this.id as EdictId,x:w.position.x-c.x,z:w.position.z-c.z,dx:Math.sin(yaw),dz:Math.cos(yaw),
      time:-this.windupTime,windup:this.windupTime};
    w.palaceRite!.attack=this.mark;
    this.touched=this.impact=false;this.nextPulse=0;
  }
  protected override onTelegraph(){
    const w=this.w;
    w.playSfx('telegraph',.87,.77);
    w.ctx.fx.ring(w.position,3.5,FLARE,.64);
  }
  protected override onWindup(dt:number){
    this.mark.time=Math.min(0,this.stageT-this.windupTime);
    this.w.turnToward(Math.atan2(this.mark.dx,this.mark.dz),5,dt);
  }
  protected override onActiveBegin(){
    const w=this.w,p=w.ctx.player.position,c=w.bossCenter,a=this.mark;
    a.time=0;
    w.playSfx('boss_slam',.83,.91);
    if(a.id===EDICT[1]){
      this.previous=Math.hypot(p.x-c.x,p.z-c.z);
      w.ctx.fx.burst(c,FLARE,32,7,1,.32,5);
      this.tide(0);
    }else{
      if(signedDistance(a,p.x-c.x,p.z-c.z)<=0)this.strike();
      else a.result='past';
      if(a.id===EDICT[0]){
        for(let i=1;i<=13;i++)for(const k of [-1,0,1]){
          const r=i*2.56,t=k*STRIP.offset;
          const x=c.x+a.x+r*a.dx+a.dz*t,z=c.z+a.z+r*a.dz-a.dx*t;
          if(Math.max(Math.abs(x-c.x),Math.abs(z-c.z))<27)
            w.ctx.fx.burst(this.atPoint.set(x,.15,z),FLARE,5,3.26,.48,.136,-6);
        }
      }else{
        for(const angle of MARKS)for(const d of [-1,1])for(let i=3;i<=23;i+=3){
          w.ctx.fx.burst(this.atPoint.set(c.x+d*i*Math.sin(angle),.15,c.z+d*i*Math.cos(angle)),TEAL,5,2,.78,.146,-4);
        }
      }
    }
  }
  private strike(){
    if(this.touched)return;
    this.touched=true;
    const n=EDICT.indexOf(this.mark.id);
    this.impact=this.w.hazards.hurt(this.damage([1.04,1.3,1.49][n]),'fire',this.w.bossCenter)>0;
    this.mark.result=this.impact?'hit':'past';
  }
  private tide(t:number){
    const {ctx,bossCenter:c}=this.w,p=ctx.player.position;
    const r=t*WAVE.speed;
    const edge=Math.hypot(p.x-c.x,p.z-c.z)-r;
    if(p.y<WAVE.height&&crossedTide(this.previous,edge))this.strike();
    this.previous=edge;
    if(t>=this.nextPulse){
      this.nextPulse=t+.126;
      for(let i=0;i<22;i++){
        const a=i*2*Math.PI/22+t;
        const dx=Math.sin(a)*r,dz=Math.cos(a)*r;
        if(Math.max(Math.abs(dx),Math.abs(dz))<27)
          ctx.fx.burst(this.atPoint.set(c.x+dx,.21,c.z+dz),FLARE,2,1.49,.341,.125,-4.1);
      }
    }
  }
  protected override onActive(){
    this.mark.time=this.stageT;
    if(this.mark.id===EDICT[1])this.tide(this.stageT);
  }
  protected override onRecoverBegin(){
    const rite=this.w.palaceRite!;
    rite.attack=undefined;
    if(!this.impact)rite.opportunity(this.recover+this.recovery);
  }
  protected override onEnd(){
    if(this.w.palaceRite?.attack===this.mark)this.w.palaceRite.attack=undefined;
  }
}
