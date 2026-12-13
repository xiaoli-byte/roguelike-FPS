import * as T from 'three';
import type { GameContext, Interactable, StageNode } from '../../core/types';
import type { StaticBox } from '../Collision';
import { AmbienceBed } from '../../audio/AmbienceBed';
import { palaceMix } from './listening';
import { ARMS, INN_MARKET, TITLES, relicPlace, type Hall, type Palace } from './palace';
import { reading, type Reading } from './story';
import { Stone } from './stone';
import { guardian, paintHall, type Fire } from './halls';
import { halo, motes, sky, springWater, vortex } from './atmosphere';
import { trail } from './traces';
import { caravan } from './caravan';
import { Works } from './works';
import { approach, ascents, chart, type Passages } from './guide';
import { MoonCourt } from './moonCourt';
import { bowlArt, Offering } from './offering';
import { bargainArt, Bargain } from './bargain';
import { Fracture } from './fracture';
import { Trials } from './trials';
import { Well, wellArt } from './well';
import { Bindings } from './bindings';

const BLUE=0x268dff,PURPLE=0xb04bff,GOLD=0xffb833;
const TIPS = [
  '', '碎刃 · 飞刃留痕，回星补盾，蚀月降下刃雨',
  '连珠雷铳 · 已解锁鸣雷，召雷攻击附近的敌人',
  '白虎·裂天 · 已解锁虎啸，震退敌人并恢复护盾',
  '朱雀吐息 · 已解锁百羽，同时放出五只火鸟',
];

type Rift = { mesh:T.Mesh; item:Interactable; dispose:()=>void; color:number; age:number; light?:T.Vector4 };
type Room = Pick<Stone,'release'|'after'|'read'|'gate'|'gateTint'|'guides'|'passage'> & {
  hall:Hall; group:T.Group; note:Reading; glint:T.Mesh; works:Works;
  ways:ReturnType<typeof ascents>;
};
export class PalaceView {
  readonly group=new T.Group();
  private readonly time={value:0};
  private readonly court?:MoonCourt;
  private readonly offering?:Offering;
  private readonly seal?:Fracture;
  private readonly bargain?:Bargain;
  private readonly well?:Well;
  readonly trials:Trials;
  private readonly bindings:Bindings;
  private readonly ambience?:AmbienceBed;
  private readonly ambient=new T.HemisphereLight(0xbdd9ff,0x6381ce,1.35);
  private readonly key=new T.DirectionalLight(0xffc795,1.65);
  private readonly gateLight=new T.PointLight(BLUE,0,9);
  private readonly glows:T.Mesh[]=[];
  private readonly aperture=new T.Box3();
  private readonly frustum=new T.Frustum();
  private readonly projectionView=new T.Matrix4();
  private readonly rifts:Rift[]=[];
  private readonly rooms:Room[]=[];
  private readonly paths:Passages={stairs:false,bridge:false,drained:false,banks:'flat'};
  private readonly desert=new T.Group();
  private readonly palace=new T.Group();
  private readonly door?:T.Mesh;
  private lock?:StaticBox;
  private courtDoor?:T.Mesh;
  private courtLock?:StaticBox;
  private lift=0;
  private main?:Rift;
  private branch?:Rift;
  private back?:Rift;
  private sandGate?:Rift;
  private insideVault=false;
  private crossed=false;
  private spray?: (t:number)=>void;
  private stepTrail?: ReturnType<typeof trail>;
  private journey?: ReturnType<typeof caravan>;
  private readonly oldBackground:T.Scene['background'];
  private readonly oldFog:T.Scene['fog'];

  constructor(private readonly ctx:GameContext,readonly plan:Palace) {
    const {step, main,door}=plan;
    this.trials=new Trials(ctx,plan);
    this.bindings=new Bindings(ctx,this.palace);
    const port=ctx.audio.ambiencePort?.();
    if(port)this.ambience=new AmbienceBed(port);
    this.oldBackground=ctx.scene.background;
    this.oldFog=ctx.scene.fog;
    ctx.scene.background=new T.Color(0x101d45);
    ctx.scene.fog=new T.Fog(0x18254b,12,main[1]?.court?82:66);
    this.group.name='序章 · 照夜地宫';
    this.group.add(this.palace,this.desert,this.ambient,this.key,this.gateLight);
    this.desert.visible=false;
    this.key.position.set(-5,9,4);
    if(step===3 || step===4) {
      this.ambient.color.set(0xa7ffda);this.ambient.groundColor.set(0x388685);
      this.key.color.set(0xffca6f);
      ctx.scene.fog.color.set(0x0f3630);
    }
    const circuit={lanterns:0};
    let orbit:T.Vector4|undefined;
    for(const r of plan.halls) {
      const g=new T.Group();
      g.name=r.name;
      (r===plan.sand?this.desert:this.palace).add(g);
      const b=new Stone(r,this.time),fires:Fire[]=[];
      paintHall(b,plan,fires);
      bowlArt(b,plan);
      bargainArt(b);
      if(r===plan.sand){wellArt(b);this.well=new Well(ctx,r);}
      for(const f of fires){
        b.air('halo',f.x-r.x,f.y,f.z-r.z,3.6,3.6,f.color,.34);
        b.air('spark',f.x-r.x,f.y-.061,f.z-r.z,.383,r.setting==='moon'?3.73:1.64,f.color,.893,r.setting==='moon'?22:9);
      }
      if(r===plan.vault) b.lamp(0,3,-13,11,PURPLE);
      const roomMesh=b.finish();
      if(r.bargain)this.bargain=new Bargain(ctx,r,roomMesh);
      if(r===plan.main[1]) this.offering=new Offering(ctx,plan,roomMesh);
      if(plan.vault&&r===plan.main[0])this.seal=new Fracture(ctx,r,roomMesh);
      g.add(roomMesh);
      if(r.setting==='ferry') this.spray=springWater(g,this.time,(roomMesh.material as T.ShaderMaterial).uniforms.groundPaint.value);
      if(r.setting==='ferry'||r===plan.sand)this.stepTrail=trail(g,r.setting==='ferry');
      if(r===plan.sand)this.journey=caravan(g,r);
      const p=relicPlace(r);
      const glint=halo(g,{x:p.x-.41,y:p.y+1.82,z:p.z-.03,color:0xffbf55},2.7,this.time);
      this.glows.push(glint);
      const works=new Works(ctx,r,roomMesh,b,circuit,this.ambience);
      if(r.setting==='moon'){
        orbit=b.orbit;
        this.court=new MoonCourt(ctx,r,roomMesh,orbit,this.ambient);
      }
      this.rooms.push({works,hall:r,ways:ascents(r,false),group:g,release:b.release,after:b.after,read:b.read,note:reading(ctx,r),glint,
        gate:b.gate,gateTint:b.gateTint,guides:b.guides,passage:b.passage});
    }
    if(step===0) {
      this.main=this.forward();
      ctx.loot.spawnChest(new T.Vector3(-3.4,0,-9.6),'coins');
    }
    if(door && !plan.sand) {
      const b=new Stone(main[0],this.time);
      guardian(b,-main[0].d/2+.36,0,step<3?0x61caff:0xffac30);
      this.door=b.finish();this.palace.add(this.door);
      this.lock=this.barrier();
    }
    if(plan.sand) {
      sky(this.palace,this.time,false,orbit);
      sky(this.desert,this.time,true);
      motes(this.desert,this.time,48,50,0xffc970,true);
      this.glows.push(halo(this.palace,{x:0,y:4,z:-28,color:0xff7a36},10,this.time));
    }
    motes(this.palace,this.time,step?36:29,step?80:34,step<3?0x89e8ff:0xffcc65);
  }

  private barrier() {
    const z=this.plan.main[0].z-this.plan.main[0].d/2+.45;
    return this.ctx.world.addBox(-3.18,-1,z-.65,3.18,10,z+.65,'地宫石门');
  }

  private rift(pos:number[],title:string,action:()=>void,color=BLUE,yaw=0) {
    const ctx=this.ctx,mesh=vortex(this.time,color);
    mesh.position.set(pos[0],pos[1]+(color===GOLD?3.63:2.38),pos[2]);mesh.rotation.y=yaw;
    mesh.name='传送门 · '+title;
    mesh.scale.setScalar(.01);
    (color===GOLD?this.desert:this.palace).add(mesh);
    const item:Interactable={
      enabled:false,position:new T.Vector3(pos[0],pos[1]+1.4,pos[2]),radius:3.6,
      prompt:()=>({title,subtitle:color===PURPLE?'穿过紫色裂隙':'进入传送门',color:'#'+color.toString(16).padStart(6,'0')}),
      onInteract:()=>{
        if(!item.enabled || ctx.game.state!=='playing' || !ctx.player.alive) return;
        const proceed=()=>{item.enabled=false;action();};
        // 漏过金爵时，穿主门前仍能点灯。取消则留在门前，支线往返不占用灯位。
        if(this.main?.item===item&&this.offering?.offer(proceed))return;
        proceed();
      },
    };
    const room=this.rooms.find(({hall:h})=>Math.abs(pos[0]-h.x)<=h.w/2 && Math.abs(pos[2]-h.z)<=h.d/2);
    room?.gateTint.setHex(color,T.LinearSRGBColorSpace);
    room?.gate.set(mesh.position.x,mesh.position.y,mesh.position.z,0);
    const portal={mesh,item,dispose:ctx.interact.add(item),color,age:0,light:room?.gate};
    this.rifts.push(portal);
    return portal;
  }

  private forward(){
    const {ctx,plan}=this;
    return this.rift(plan.exit,TITLES[plan.step+1],()=>{
      // 同一个序章节点，沿用进关快照和换场淡入。重进时只恢复到这道门的另一边。
      ctx.run.flags.prologueStep=plan.step+1;
      ctx.game.advance(ctx.run.stage);
    });
  }

  private warp(x:number,z:number) {
    const ctx=this.ctx;
    ctx.player.teleport(new T.Vector3(x,0,z),0);
    ctx.audio.play('portal');
    ctx.fx.ring(ctx.player.position,3,0x84daff,.5);
    ctx.input.flushMouse();
  }

  private unlock() {
    const {plan,ctx}=this;
    const place=new T.Vector3(0,.75,plan.main[0].z-8);
    if (plan.step>1) ctx.run.flags['palace.'+ARMS[plan.step]]=1;
    ctx.loot.dropWeapon(place,ctx.weapons.roll({defId:ARMS[plan.step],chapter:0,rarity:plan.step>2?2:1}));
    ctx.ui.toast(TIPS[plan.step],'#87deff');
  }

  private openBranch(){
    const {ctx,plan}=this;
    if(plan.vault){
      const vault=plan.vault;
      this.branch=this.rift([-plan.main[0].w/2+.85,0,plan.main[0].z+1],vault.name,()=>{
        this.insideVault=true;
        this.warp(vault.x,vault.z+vault.d/2-3.5);
        ctx.ui.banner(vault.name,'清除守卫 · 夺回秘卷',1.9);
      },PURPLE,Math.PI/2);
    }
  }

  /** 关底分两次穿门，先到无战斗的戈壁，第二次才提交本关结算。 */
  openExit(next:StageNode) {
    if(this.main||!this.plan.sand||this.crossed)return;
    this.main=this.rift(this.plan.exit,'赤沙古道 · 入口',()=>{
      const {game}=this.ctx;
      if(game.crossPass)game.crossPass(()=>this.enterPass(next));
      else this.enterPass(next);
    },0xff5738);
  }

  enterPass(next:StageNode,restore=false){
    const {ctx,plan,well}=this;
    if(this.crossed||!plan.sand||!well)return;
    this.crossed=true;
    this.palace.visible=false;this.desert.visible=true;
    this.ambient.color.set(0xffe7bf);this.ambient.groundColor.set(0xa25748);
    this.key.color.set(0xffdb9f);
    ctx.scene.fog=new T.Fog(0xd69c72,12,74);
    well.item.enabled=true;
    if(restore){
      const pos=well.item.position;
      ctx.player.teleport(new T.Vector3(pos.x-2.43,0,pos.z+1.842),-.49);
    }else{
      this.warp(plan.sand.x,21);
      ctx.ui.banner('赤沙古道','右手古井可休整 · 金门通往第一章',2.6);
    }
    this.sandGate=this.rift([plan.sand.x,0,-19],ctx.runPlan.stageLabel(next),()=>{
      const proceed=()=>ctx.game.advance(next);
      if(!ctx.ui.stageCard?.(next,proceed)) proceed();
    },GOLD);
  }

  /** 两室之间只有一条直廊。镜头看不到廊口时，连同对面整室的烟尘和题字一并跳过。 */
  private hiddenAcrossHall():Hall|undefined {
    const {door,main}=this.plan;
    if(!door||this.crossed||this.insideVault)return;
    const camera=this.ctx.camera;
    const z=camera.position.z;
    if(Math.abs(z-door.z)<=door.d/2+1.18)return;
    const side=Math.sign(z-door.z);
    const end=door.z+side*door.d/2;
    this.aperture.min.set(-3.62,-.6,end-1.08);
    this.aperture.max.set(3.62,6.45,end+1.08);
    this.frustum.setFromProjectionMatrix(this.projectionView.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    if(!this.frustum.intersectsBox(this.aperture))return side>0?main[1]:main[0];
  }

  private mapChanged(){
    const first=this.rooms[0].works,second=this.rooms[1];
    const {paths}=this;
    const stairs=second?.works.stairsOpen??false,bridge=first.bridgeDown,drained=first.dry;
    const banks=this.court?.highGround??'flat';
    if(paths.stairs===stairs&&paths.bridge===bridge&&paths.drained===drained&&paths.banks===banks)return false;
    if(second&&paths.stairs!==stairs)second.ways=ascents(second.hall,stairs);
    paths.stairs=stairs;paths.bridge=bridge;paths.drained=drained;paths.banks=banks;
    return true;
  }

  update(dt:number,t:number) {
    this.time.value=t;
    const {ctx,plan}=this,info=ctx.stage.exploration;
    this.spray?.(t);
    for(const m of this.glows) m.quaternion.copy(ctx.camera.quaternion);
    if(!info) return;
    this.trials.update(dt,info);
    this.bindings.update(t);
    if(!plan.step||this.crossed)this.stepTrail?.(dt,ctx.player.position);
    ctx.camera.updateWorldMatrix(true,false);
    const hidden=this.hiddenAcrossHall();
    const phase=(i:number)=>info.encounters?.[i]?.phase;
    const fighting=info.phase==='battle'||info.encounters?.some(e=>e.phase==='active');
    const front=plan.main[0],last=plan.main.at(-1)!;
    const listener=this.crossed?plan.sand:this.insideVault?plan.vault:
      plan.door&&ctx.player.position.z<plan.door.z?last:front;
    info.unreadCrane=undefined;
    info.palaceSignal=undefined;
    if(this.seal){
      this.seal.update(dt,listener===front&&phase(0)==='cleared'&&!fighting);
      if(this.seal.broken&&!this.branch&&phase(0)==='cleared'&&!fighting)this.openBranch();
    }
    this.bargain?.update(this.insideVault&&phase(2)==='cleared'&&!fighting,t);
    for(const [i,room] of this.rooms.entries()) {
      const {hall,group,release,note,glint}=room;
      const visible=(hall===plan.vault)===this.insideVault && (hall===plan.sand)===this.crossed;
      // 石门还封着时，后殿没有可见面。上升的第一帧恢复绘制，避免在门底露白。
      group.visible=visible && hall!==hidden && !(hall===last && this.door && this.lift===0);
      const safe=hall===plan.sand ? this.crossed : hall.light==='camp' ? !this.lock :
        hall.light==='moon' ? info.phase==='cleared' : !plan.step || phase(i)==='cleared';
      note.update(visible && safe && !fighting);
      if(hall===listener && note.item.enabled && !note.wasRead())info.unreadCrane=note.item.position;
      if(note.wasRead())room.read.value=Math.min(1,room.read.value+dt*1.54);
      release.value=Math.min(1,release.value+(safe?dt*.52:0));
      if(safe)room.after.value+=dt;
      const occupied=hall===listener && visible && !(hall===front&&plan.sand&&this.lock);
      room.works.update(dt,occupied,hall.light==='moon'?info.phase==='battle':phase(i)==='active',safe);
      // 先看当前可操作的物件。靠近后压低同场的次要灯，避免一排同样亮的提示。
      const reward=hall===plan.vault?this.bargain?.item:hall===last?this.offering?.item:undefined;
      const current=ctx.interact.current;
      for(const [j,guide] of room.guides.entries()){
        const desk=j===3,item=desk?note.item:j===4?reward:room.works.items[j];
        const lit=occupied&&item?.enabled&&(!desk||!note.wasRead());
        const strength=desk ? .62 : j===4 ? .95 : 1;
        const power=!lit ? 0 : current===item ? 1 : current?.enabled ? .39 : strength;
        guide.w+=(power-guide.w)*(1-Math.exp(-dt*6));
        if(item){
          const p=item.position;
          guide.set(p.x,p.y+(desk ? .43 : j===4 ? .19 : .06),p.z,guide.w);
        }
      }
      room.passage.value=hall.front&&occupied&&!fighting?(plan.sand?1:this.lift):0;
      if(hall.setting==='moon')this.court?.update(dt,t,room.after.value,room.works.duel,safe,occupied);
      if(hall===plan.sand&&visible)this.journey?.(room.after.value);
      if(hall===listener&&this.ambience) {
        const axis=ctx.camera.matrixWorld.elements;
        palaceMix(this.ambience.params,hall,ctx.player.position,axis[0],axis[2],room.after.value,!!fighting);
        this.ambience.update(dt);
      }
      glint.visible=occupied && note.item.enabled && room.read.value<1;
    }
    if(this.mapChanged())info.mapImage=chart(plan,this.paths);
    if(this.door && phase(0)==='cleared' && this.lift<1) {
      if(!this.lift) this.unlock();
      this.lift=Math.min(1,this.lift+dt*.85);
      this.door.position.y=6.4*this.lift*this.lift*(3-2*this.lift);
      this.door.visible=this.lift<1;
      if(this.lift>.64 && this.lock) {ctx.world.remove(this.lock);this.lock=undefined;}
    }
    // 大怪只在开阔地交战。玩家越过入口并触发后殿后才落闸，结束立即放行。
    if(last.court){
      const rim=last.z+last.d/2;
      if(!this.courtLock && phase(1)==='active' && ctx.player.position.z<rim-1.5){
        if(!this.courtDoor){
          const b=new Stone(last,this.time);
          b.at(0,0,last.d/2+.61,Math.PI,()=>guardian(b,0,0,0xff8136));
          this.courtDoor=b.finish();
          this.palace.add(this.courtDoor);
        }
        this.courtDoor.visible=true;
        this.courtLock=ctx.world.addBox(-3.18,-1,rim-.12,3.18,10,rim+.94,'兽殿闸门');
      }
      // 跌出世界被送回前厅时也要恢复入口，重进大殿再关门。
      if(this.courtLock && (phase(1)!=='active' || ctx.player.position.z>rim+1.5)){
        ctx.world.remove(this.courtLock);
        this.courtLock=undefined;
        this.courtDoor!.visible=false;
      }
    }
    if(plan.sand && info.phase==='battle' && !this.lock){
      // 站进祭台才封门。锁在祭台一端，避免跃击把玩家打回没有预警的门廊。
      const rim=last.z+last.d/2;
      const b=new Stone(last,this.time);
      this.lock=ctx.world.addBox(-3.18,-1,rim-.12,3.18,10,rim+.94,'地宫石门');
      b.at(0,0,last.d/2+.61,Math.PI,()=>guardian(b,0,0,0xff6439));
      this.palace.add(b.finish());
    }
    if(plan.vault && this.insideVault && !this.back && phase(2)==='cleared'){
      this.back=this.rift([plan.vault.x,2,plan.vault.z-plan.vault.d/2+2],'返回 · '+front.name,()=>{
        this.insideVault=false;
        this.warp(0,front.z-4);
      },PURPLE);
    }
    if(!this.main && !plan.sand && phase(1)==='cleared'){
      this.main=this.forward();
      ctx.ui.toast('传送门已开启 · 可先拾取战利品','#ffda85');
    }
    this.offering?.update(!!this.main&&!this.insideVault&&!this.crossed&&!fighting,t);
    // 已过的支路不重复激活。离开主室挑战期间只标记紫门。
    const target=this.insideVault?this.back:this.crossed?this.sandGate:this.main;
    const destination=this.insideVault?plan.vault!:phase(0)!=='cleared'&&!plan.sand?front:last;
    info.title=listener?.name??TITLES[plan.step];
    if(this.crossed&&this.well){
      if(info.preparation?.position!==this.well.item.position)
        info.preparation={room:'赤沙古道',label:'井边休整',position:this.well.item.position};
    }else if(plan.sand && !this.lock) info.preparation ??= { room:front.name, label:'补给与强化', position:new T.Vector3(...INN_MARKET) };
    else info.preparation=undefined;
    info.challengePortal=this.branch?.item.enabled?this.branch.item.position:undefined;
    const objective=target?.item.position;
    info.palaceAscent=undefined;
    if(!fighting&&objective&&listener?.raised&&objective.y-1.42>ctx.player.position.y){
      const room=this.insideVault?this.rooms[2]:this.rooms[1];
      info.palaceAscent=approach(room.ways,ctx.player.position,objective);
    }
    if(objective) {
      info.objective.copy(objective);
      info.exit ??= new T.Vector3();
      info.exit.copy(objective);
    } else {
      info.objective.set(destination.x,0,destination.z);
      info.exit=undefined;
    }
    info.objectiveLabel=target?.item.prompt().title ?? destination.name;
    info.routeHint=!plan.step&&!ctx.run.flags['palace.read.ferry']?'纸鹤旁可读渡簿 · 蓝门通往长廊' :
      this.insideVault && target ? (this.bargain?.item.enabled?(plan.step===1?'签筒可抽宝 · ':'血秤可易金 · '):'')+'紫门返回'+front.name :
      this.crossed&&!ctx.run.flags['palace.rested']?'古井可休整存档 · 金门通往第一章' :
      this.offering?.item.enabled?'门前金爵可觉醒 · 前往'+info.objectiveLabel : target ? '传送至 '+info.objectiveLabel :
      this.insideVault ? '进入秘室深处，清除守卫' :
      plan.sand ? this.lock ? '等待祭台开启' : '补给后前往残月祭台' :
      this.seal?.item.enabled ? '穿过石门继续 · 西墙有紫光透出' :
      this.branch?.item.enabled && phase(1)!=='active' ? '穿过石门继续 · 紫门通往秘室' : '前往 '+destination.name;
    let brightest=0;
    for(const gate of this.rifts) {
      gate.age+=dt;
      const f=Math.min(1,gate.age/.65);
      gate.mesh.scale.setScalar((1-(1-f)**3)*(1+.023*Math.sin(3.4*t))*(gate.color===GOLD?1.58:1));
      if(gate.age-dt<.38 && gate.age>=.38) {
        gate.item.enabled=true;
        ctx.fx.burst(gate.mesh.position,gate.color,23,3,.7,.15,0);
        ctx.audio.play('portal',{position:gate.mesh.position,volume:.53});
      }
      if(gate===this.branch && !this.insideVault && !this.back && f===1) {
        gate.item.enabled=phase(1)!=='active';
        gate.mesh.visible=gate.item.enabled;
      } else if(!gate.item.enabled && f===1 && gate!==this.main) gate.mesh.visible=false;
      if(gate.light)gate.light.w=gate.mesh.visible?f*(gate.color===GOLD?.79:1):0;
      const distance=gate.mesh.position.distanceTo(ctx.player.position);
      const power=gate.mesh.visible?Math.max(0,1-distance/19)*f*55:0;
      if(power>brightest){
        brightest=power;
        this.gateLight.position.copy(gate.mesh.position);
        this.gateLight.color.set(gate.color);
      }
    }
    this.gateLight.intensity=brightest;
  }

  dispose(){
    this.ambience?.dispose();
    this.offering?.dispose();
    this.seal?.dispose();
    this.bargain?.dispose();
    this.well?.dispose();
    this.trials.dispose();
    this.bindings.dispose();
    this.court?.dispose();
    this.ctx.scene.background=this.oldBackground;
    this.ctx.scene.fog=this.oldFog;
    for(const r of this.rifts) r.dispose();
    for(const room of this.rooms){room.note.dispose();room.works.dispose();}
    if(this.lock) this.ctx.world.remove(this.lock);
    if(this.courtLock) this.ctx.world.remove(this.courtLock);
    const materials=new Set<T.Material>();
    this.group.traverse(o=>{
      if(o instanceof T.Mesh || o instanceof T.Points){
        o.geometry.dispose();
        for(const material of Array.isArray(o.material)?o.material:[o.material]) materials.add(material);
      }
      if(o instanceof T.InstancedMesh) o.dispose();
      if(o instanceof T.SkinnedMesh)o.skeleton.dispose();
    });
    for(const material of materials)material.dispose();
    this.group.removeFromParent();
  }
}
