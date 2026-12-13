import * as T from 'three';
import { clamp01, damp } from '../../core/math';
import type { DamageResult, GameContext, SpawnOptions } from '../../core/types';
import type { ScaledEnemyDef } from '../EnemyBase';
import { registerEnemy } from '../Registry';
import { StandardEnemy } from '../StandardEnemy';
import { CLAY_KINDS, type ClayKind, type ClayRig } from './ClayBody';
import { pose, type Gesture } from './ClayPose';
import { castPot } from './KilnFire';
import { equip } from './Regalia';
import { Ward } from './Ward';

const body={height:2.03,headY:1.675,headRadius:.259,essence:1};
export const COURT_GUARD: Record<ClayKind,ScaledEnemyDef> = {
  clay_guard:{...body,id:'clay_guard',name:'兵马俑战士',scale:1,hp:108,damage:13,speed:5.4,
    radius:.47,role:'melee',placement:'assault',knockbackResist:.19,color:0xf57335,coins:[2,3]},
  clay_archer:{...body,id:'clay_archer',name:'弩箭射手',scale:.96,hp:84,damage:13,speed:3.95,
    radius:.432,role:'ranged',placement:'ranged',standoff:[17,32,44],color:0x56eedc,coins:[2,4]},
  clay_hurler:{...body,id:'clay_hurler',name:'燃烧投弹手',scale:1,headY:1.514,hp:102,damage:14,speed:3.35,
    radius:.517,role:'heavy',placement:'artillery',standoff:[16,29,39],color:0xff862b,coins:[3,4],element:'fire'},
  clay_bulwark:{...body,id:'clay_bulwark',name:'盾牌重甲兵',scale:1.185,headY:1.634,hp:184,armor:38,damage:19,speed:3.4,
    radius:.623,role:'heavy',placement:'assault',groundOnly:true,needsCourt:true,color:0x76cbff,knockbackResist:.63,
    coins:[4,6],essence:2,affixExclusions:['shielded']},
};
const at=new T.Vector3(),from=new T.Vector3(),impulse=new T.Vector3();

export function registerCourtGuard(){
  for(const id of CLAY_KINDS)registerEnemy(COURT_GUARD[id],(ctx,opts)=>new ClayGuard(ctx,opts,id));
}

export class ClayGuard extends StandardEnemy {
  private rig!:ClayRig;
  private ward?:Ward;
  private cancelLine?:()=>void;
  private lock=new T.Vector3();
  private decoy=false;
  private wind=1;
  private recover=.66;
  private fracture=0;
  private stamp=0;
  private nextSpark=0;
  private readonly m:Gesture={age:0,phase:0,gait:0,raise:0,strike:0,reset:0,flinch:0,stagger:0,pitch:0,broken:false};

  constructor(ctx:GameContext,opts:SpawnOptions,readonly kind:ClayKind){
    super(ctx,COURT_GUARD[kind],opts);
    this.stepRate=kind==='clay_bulwark'?2.24:1.97;
    this.walkScale=kind==='clay_bulwark'?.48:.65;
    this.spawnDuration=.69;
    this.deathDuration=.66;
    this.rollCooldown(.83,1.74);
  }
  get hitZones(){return this.ward?.zones;}
  get barHeadroom(){
    if(!this.hasArtBody)return 0;
    return this.sizeScale*(this.kind==='clay_archer'?.48:this.kind==='clay_guard'?.22:.10);
  }
  get shieldBroken(){return !!this.ward?.face.broken;}
  get guarding(){
    return this.kind==='clay_bulwark'&&!this.shieldBroken&&this.alive&&!this.untargetable
      &&this.stunTime<=0&&!this.hitStaggered&&this.state!=='recover'&&this.state!=='swing';
  }
  get dazedRemaining(){return this.hitStaggered?Math.max(0,this.fracture-this.ctx.time.now):0;}
  get combatCue(){
    if(this.hitStaggered)return this.shieldBroken?'盾碎 · 追击':'打断';
    if(this.guarding)return this.state==='raise'?'盾击 · 侧闪':'举盾 · 绕侧或瞄头';
    if(this.state==='raise'||this.state==='swing'){
      if(this.kind==='clay_archer')return '凝矢 · 横移';
      if(this.kind==='clay_hurler')return '燃罐 · 离开火圈';
      return '踏斩';
    }
    return undefined;
  }

  protected override buildModel(){
    this.rig=equip(this.kind);
    this.setHeadAnchor(this.rig.head,0,.236,.037);
    if(this.kind==='clay_bulwark'){
      const ward=this.ward=new Ward(this.rig.prop,.22*this.maxHp,()=>this.guarding);
      ward.face.broke.push(()=>{
        ward.face.setActive(false);
        this.rig.prop.visible=false;
        ward.center(at);
        this.ctx.fx.burst(at,0xffb34c,21,4.2,.55,.106,8);
        this.ctx.fx.burst(at,0x64cdfc,12,3.6,.5,.076,6);
        this.ctx.audio.play('shield_break',{position:at,volume:.81,pitch:.86});
        this.stagger(.99);
      });
    }
    this.pose(0);
    return this.rig.root;
  }

  override raycastHit(o:T.Vector3,dir:T.Vector3,max:number,out:{distance:number;headshot:boolean}){
    const body=super.raycastHit(o,dir,max,out);
    if(!this.ward||!this.guarding)return body;
    const shield=this.ward.raycast(o,dir,body?out.distance+.09:max);
    if(shield<0||shield>max)return body;
    out.distance=shield;out.headshot=false;
    return true;
  }
  override getMuzzle(out:T.Vector3) {
    if(this.kind==='clay_hurler')return this.rig.prop.localToWorld(out.set(0,.02,0));
    if(this.kind==='clay_archer')return this.rig.prop.localToWorld(out.set(0,.139,.834));
    return super.getMuzzle(out);
  }

  private stagger(t:number) {
    if(this.hitStagger(t))this.fracture=this.ctx.time.now+t;
  }
  protected override onHurt(result:DamageResult){
    super.onHurt(result);
    if(result.killed)return;
    if(result.blocked&&this.ward){
      this.flashTimer=.044;this.flashStrength=.32;this.hurtKick*=.2;
      if(this.ctx.time.now>this.nextSpark){
        this.nextSpark=this.ctx.time.now+.09;
        this.ctx.fx.burst(result.request.point??this.ward.center(at),0x74e3ff,7,3.2,.26,.058,4);
        this.ctx.audio.play('shield_break',{position:this.position,volume:.22,pitch:2.24});
      }
    }else if(this.def.standoff&&this.state==='raise'&&result.request.headshot&&result.dealt>0){
      this.stagger(.74);
    }
  }

  protected override cancelAttack(){
    this.cancelLine?.();this.cancelLine=undefined;
    this.setState('chase');
    this.cooldown=Math.max(this.cooldown,.81);
  }

  private lockTarget(){
    this.decoy=this.taunted;
    if(this.kind==='clay_hurler')this.lock.copy(this.targetPos);
    else this.playerChest(this.lock);
  }
  private start(){
    const thrower=this.kind==='clay_hurler', heavy=this.kind==='clay_bulwark';
    this.wind=this.windup(thrower?.94:this.def.standoff?.82:heavy?.76:.53,heavy?.59:.41);
    this.recover=thrower?1.04:heavy?.97:this.def.standoff?.74:.58;
    this.setState('raise');
    this.lockTarget();
    this.ctx.audio.play(this.def.standoff?'telegraph':heavy?'enemy_charge':'enemy_alert',
      {position:this.position,volume:.49,pitch:thrower?.73:heavy?.84:this.def.standoff?1.46:1.21});
  }

  private pursue(dt:number,d:number) {
    const heavy=this.kind==='clay_bulwark', speed=this.speed*(this.shieldBroken?1.48:1);
    const turn=this.guarding?2.36:7.2;
    const range=heavy?2.69:2.56;
    if(d<=range&&this.cooldown<=0&&this.sees&&this.facingDot()>.56&&this.verticalReach(1.35)&&this.requestAttack('melee',2.1)){
      this.start();return;
    }
    if(d>1.55||!this.sees||!this.verticalReach(1.25)){
      this.approachPlayer(speed,1.04);
      if(!this.sees&&d>3.8)this.faceMovement(5.8,dt);
      else this.facePlayer(turn,dt);
    }else{
      this.facePlayer(turn,dt);
      if(!heavy)this.keepRange(1.2,2,speed,.48);
    }
  }

  private range(dt:number,d:number) {
    const [near,far,reach]=this.def.standoff!, pot=this.kind==='clay_hurler';
    if(!this.sees&&this.seekSight(near-3,far,this.speed,1.51*this.sizeScale)){
      this.faceMovement(5,dt);return;
    }
    this.facePlayer(6.4,dt);
    if(this.cooldown<=0&&this.sees&&d<reach&&d>(pot?4.6:1.57)&&this.facingDot()>.93
        &&this.requestAttack(pot?'heavy':'ranged',2.46)){
      this.start();return;
    }
    this.keepRange(near,far,this.speed*(d<near?1.17:1),pot?.25:.41);
  }

  protected override ai(dt:number){
    const d=this.distToPlayerXZ();
    switch(this.state){
      case 'chase':
        if(this.def.standoff)this.range(dt,d);else this.pursue(dt,d);
        break;
      case 'raise': {
        const u=this.stateTime/this.wind;
        if(u<.68){
          this.lockTarget();this.facePlayer(this.guarding?2.2:6.5,dt);
        }else if(this.kind==='clay_archer'&&!this.cancelLine){
          this.getMuzzle(from);
          if(!this.ctx.world.segmentBlocked(from,this.lock))
            this.cancelLine=this.ctx.fx.beam(from.clone(),this.lock.clone(),0x57ebdc,.022,Math.max(.07,this.wind-this.stateTime));
        }
        if(!this.def.standoff&&d>1.34&&this.verticalReach(1.34)&&u<.87){
          this.setMove(Math.sin(this.facing),Math.cos(this.facing),this.speed*.39);
        }
        if(u>=1){
          this.cancelLine?.();this.cancelLine=undefined;
          this.setState('swing');
        }
        break;
      }
      case 'swing': {
        const length=this.def.standoff?.108:.164;
        if(!this.def.standoff)this.setMove(Math.sin(this.facing),Math.cos(this.facing),this.shieldBroken?4.2:3.25);
        if(this.stateTime>=length){
          this.root.rotation.y=this.facing;
          this.pose(0);
          if(this.def.standoff)this.volley();else this.strike();
          this.setState('recover');
        }
        break;
      }
      case 'recover':
        if(this.stateTime>=this.recover){
          this.releaseAttack();
          if(this.kind==='clay_archer')this.rollCooldown(1.32,2.03);
          else if(this.kind==='clay_hurler')this.rollCooldown(3.1,4.28);
          else this.rollCooldown(.49,.91);
          this.setState('chase');
        }
        break;
      default:this.setState('chase');
    }
  }

  private strike(){
    const heavy=this.kind==='clay_bulwark';
    const a=this.localPoint(0,1.14,.06,from),target=this.playerChest(at);
    const visible=this.verticalReach(1.37)&&!this.ctx.world.segmentBlocked(a,target);
    if(visible&&this.melee((heavy?1.84:1.96)*this.sizeScale,this.def.damage,heavy?.57:.39)&&heavy&&!this.shieldBroken){
      impulse.set(Math.sin(this.facing)*5.3,1.14,Math.cos(this.facing)*5.3);
      this.ctx.player.applyImpulse(impulse);
      this.ctx.fx.shake(.17,.19);
    }
    this.localPoint(0,.35,1.12,at);
    this.ctx.fx.burst(at,heavy?0x84eaff:0xffb858,7,2,.21,.065,4);
  }

  private volley(){
    const ctx=this.ctx, pot=this.kind==='clay_hurler';
    this.getMuzzle(from);
    // 移动到柱后会取消这一投。弩手继续射向早已锁定的位置，拐弯后可躲开。
    this.getBodyCenter(at);
    if(ctx.world.segmentBlocked(at,from))return;
    if(pot){
      castPot(ctx,this,from,this.lock,this.def.damage*this.damageMult,this.decoy||this.taunted);
    }else {
      this.shoot({from,target:this.lock,speed:30,damage:this.decoy?0:this.def.damage,
        radius:.148,lifetime:2.25,color:0x5effe7,visual:'arrow',scale:1.25});
      ctx.fx.burst(from,0x88fff0,7,2.64,.223,.071,1);
    }
  }

  protected override pose(dt:number) {
    const m=this.m;
    m.age=this.age;m.gait=this.walkAmp;m.phase=this.walkPhase;
    m.raise=this.state==='raise'?clamp01(this.stateTime/(this.wind*.75)):this.state==='swing'||this.state==='recover'?1:0;
    m.strike=this.state==='swing'?clamp01(this.stateTime/(this.def.standoff?.108:.164)):this.state==='recover'?1:0;
    m.reset=this.state==='recover'?clamp01((this.stateTime/this.recover-.12)/.88):0;
    m.flinch=this.hurtKick;m.stagger=this.stunTime>0||this.hitStaggered?1:0;
    m.broken=this.shieldBroken;
    m.brace=this.guarding||this.state==='recover';
    if(this.kind==='clay_archer'){
      this.localPoint(0,1.436,.304,from);
      m.pitch=damp(m.pitch,m.raise?this.pitchTo(from,this.lock):0,17,dt);
    }
    pose(this.rig,this.kind,m);
    if(this.kind==='clay_hurler'&&this.rig.prop.visible&&this.state==='raise'&&this.age>=this.stamp){
      this.stamp=this.age+.113;
      this.rig.ember.getWorldPosition(at);
      this.ctx.fx.burst(at,0xffae39,2,.69,.36,.059,-3);
    }
  }

  protected override onDeath(result:DamageResult){
    super.onDeath(result);
    this.rig.ember.visible=false;
    this.getBodyCenter(at);
    this.ctx.fx.burst(at,0xc67445,18,3.6,.62,.118,9);
  }
  protected override animateDeath(t:number){
    const r=this.rig;
    const k=Math.min(1,t*2.3);
    r.head.rotation.x=.47*k;
    r.hips.position.y=r.hipY*(1-.68*k);
    r.torso.rotation.x=.48*k;
    r.kneeL.rotation.x=r.kneeR.rotation.x=k*1.46;
    r.legL.rotation.x=r.legR.rotation.x=-.61*k;
    this.model.scale.setScalar(this.sizeScale*Math.max(.008,1-t*t*t));
  }
}
