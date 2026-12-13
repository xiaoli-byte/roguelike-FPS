import * as T from 'three';
import type { GameContext, IEnemy, Interactable } from '../../core/types';
import type { AmbienceBed } from '../../audio/AmbienceBed';
import { DEVICES, SHRINE, TIDAL, type Rite } from './devices';
import type { Hall, Setting } from './palace';
import { floorAt } from './levels';
import type { Stone } from './stone';
import { MovingFloor } from './movingFloor';
import { Courier } from './courier';
import { completeEcho, rank } from '../../player/skills/illumination';

const JADE=0x62ffda,FIRE=0xffb449;
const STILL='palace.current';
const RETURN_TIME=3.16;
const hint:Record<Setting,string>={
  ferry:'登右岸渡亭 · 放引渡灯',wick:'点亮双灯',tree:'踏上莲印 · 震慑守卫',
  workshop:'余火二选一 · 补给或铸钱',pen:'西台鸣铃 · 引走守卫',bell:'残钟引兽 · 铃止震晕',
  sluice:'登东岸落闸 · 中路水深',jade:'转动玉璧 · 接通中路',archive:'集齐两拓',coffins:'上吊装台 · 放下棺桥',
  vigil:'点香 · 回盾并震晕镇墓兽',inn:'上茶座 · 为将军带家书',moon:'接引渡灯',pass:'望乡亭 · 留一盏归灯',
};

const distance2=(x:number,z:number,pos:T.Vector3)=>(pos.x-x)**2+(pos.z-z)**2;
const bounded=(v:number)=>Math.max(0,Math.min(1,v));

/** 每室只保留一份交互状态。离开房间禁用交互，但已改变的路线保留。 */
export class Works {
  readonly items:Interactable[]=[];
  private readonly off:(()=>void)[]=[];
  private readonly signal={label:'',points:[] as T.Vector3[],progress:0,active:false};
  private readonly decoy={alive:false,position:new T.Vector3()};
  private readonly here=new T.Vector3();
  private readonly water?:T.Object3D;
  private readonly lamp?:T.Object3D;
  private readonly letter?:Courier;
  private readonly floor:MovingFloor;
  private readonly used=new Set<number>();
  private readonly key:Setting;
  private ready=false;
  private combat=false;
  private slowed=false;
  private disposed=false;
  private age=-1;
  private live=0;
  private primed=false;
  private ward=false;
  private cooldown=0;
  private tick=0;
  private rite?:Rite;
  private readonly hand:Pick<Stone,'strikes'|'struck'|'after'>;

  constructor(private readonly ctx:GameContext, private readonly room:Hall, mesh:T.Mesh,stone:Stone,
    private readonly circuit:{lanterns:number},private readonly bed?:Pick<AmbienceBed,'bronzeAt'>) {
    this.key=room.setting;
    // 不保留建模器的大型顶点缓冲。
    this.hand={strikes:stone.strikes,struck:stone.struck,after:stone.after};
    this.floor=new MovingFloor(ctx,room,mesh);
    this.water=mesh.getObjectByName('水位');
    this.lamp=mesh.getObjectByName(this.key==='pass'?'归灯':'引渡灯');
    if(this.key==='inn')this.letter=new Courier(mesh);
    if(this.key==='pass'&&ctx.run.flags['palace.farewell']){
      this.age=12;this.hand.strikes.x=1;this.used.add(0);
    }
    DEVICES[this.key].forEach((d,i)=>{
      const x=room.x+d.x,z=room.z+d.z;
      const position=new T.Vector3(x,floorAt(room,z,x)+(d.height?Math.min(1.29,d.height):.91),z);
      const item:Interactable={
        position,enabled:false,radius:d.height?2.63:2.86,
        prompt:()=>{
          let {title, effect:subtitle}=d;
          if(this.key==='coffins'&&this.floor.down){
            title='绞起棺桥';subtitle='让出桥下通道 · 可再次放下';
          }
          if(this.key==='tree'&&circuit.lanterns===2){
            title='双灯齐明 · 升起莲台';subtitle='开启暗道，取回封在莲座下的渡资';
          }
          if(this.key==='moon')subtitle=this.rite?.phase===3?'灯火能打断残月 · 旧誓将解':subtitle;
          if(this.key==='pass'&&rank(ctx,'echo')===2)subtitle='点亮两灯相照第三阶 · 施技时另一技能冷却减 2.4 秒';
          return {title,subtitle,color:'#ffdb81'};
        },
        onInteract:()=>{
          const p=ctx.player;
          if(!item.enabled||!this.ready||this.disposed||!this.available(i)||
            ctx.game.state!=='playing'||!p.alive||distance2(x,z,p.position)>item.radius**2||
            Math.abs(p.position.y-position.y)>2.81)return;
          if(this.key==='moon'&&!this.rite?.answer(i))return;
          item.enabled=false;
          this.activate(i,position);
        },
      };
      this.items.push(item);
      this.off.push(ctx.interact.add(item));
    });
  }

  get duel(){return this.rite;}
  get stairsOpen(){return (this.key==='tree'||this.key==='jade')&&this.floor.complete;}
  get bridgeDown(){return this.key==='coffins'&&this.floor.down&&!this.floor.moving;}
  get dry(){return this.key==='sluice'&&this.hand.after.value>=1.84*.66;}

  private available(i:number){
    if(this.cooldown>0)return false;
    switch(this.key){
      case 'moon': return this.combat&&!!this.rite?.ready&&!this.rite.lit(i);
      case 'pass':return !this.used.has(i)&&this.hand.after.value>=RETURN_TIME;
      case 'pen': case 'bell': case 'vigil':return this.combat;
      case 'tree':return this.circuit.lanterns===2?!this.used.has(i):this.combat;
      case 'workshop':return !this.used.size;
      case 'coffins':return !this.floor.moving;
      default:return !this.used.has(i);
    }
  }

  private canReach(e:IEnemy){
    const r=this.room;
    return e.alive&&!e.isBoss&&!e.ambient&&!e.untargetable&&
      Math.abs(e.position.x-r.x)<=r.w*.5+1&&Math.abs(e.position.z-r.z)<=r.d*.5+1;
  }
  private eachEnemy(f:(e:IEnemy)=>void){
    for(const e of this.ctx.enemies.list)if(this.canReach(e))f(e);
  }
  private pulse(pos:T.Vector3,r:number,duration:number,push=0){
    this.ctx.fx.ring(pos,r,JADE,.59);
    this.eachEnemy(e=>{
      if(distance2(pos.x,pos.z,e.position)>r*r)return;
      this.ctx.combat.applyStatus(e,'stun',1,duration);
      if(push)e.knockback(e.position.clone().sub(pos).setY(.21).normalize().multiplyScalar(push));
    });
  }
  private notify(s:string){
    this.ctx.ui.toast(s,'#bfffe8');
  }
  private activate(i:number,p:T.Vector3){
    const {ctx,room:r,key:k}=this,player=ctx.player;
    this.here.copy(p).setY(floorAt(r,p.z,p.x)+.15);
    this.age=0;this.tick=0;
    this.used.add(i);
    this.hand.struck.value=0;
    this.hand.strikes.w=i+1;
    this.hand.strikes.setComponent(i,1);
    ctx.fx.burst(p,JADE,22,3,.68,.093,-2.4);
    ctx.fx.ring(this.here,2.5,FIRE,.48);
    const lures=k==='pen'||k==='bell';
    const gear=k==='coffins'||k==='jade'||k==='sluice'||k==='tree'&&this.circuit.lanterns===2;
    const brass=lures?(k==='pen'?'chime':'bell'):gear?'chain':undefined;
    this.primed=lures&&!ctx.enemies.list.some(e=>this.canReach(e));
    if(this.primed)ctx.audio.play('pipa_snap',{position:p,volume:.51,pitch:.72});
    else if(!brass||!this.bed?.bronzeAt(brass,p,ctx.camera))
      ctx.audio.play(lures?'pipa_hit':gear?'chest_open':'pipa_bless',
        {position:p,volume:.93,pitch:k==='bell'?.61:k==='wick'?1+i*.27:.91});
    switch(k){
      case 'ferry':
        this.notify('跟着引渡灯，拾取旧渡资');
        break;
      case 'wick':
        this.circuit.lanterns=this.used.size;
        player.addShield(26);
        this.pulse(this.here,6,1.6);
        this.notify(this.used.size===2?'双灯应和 · 前往后殿莲印开启暗道':'一灯已明 · 对岸还有一盏');
        break;
      case 'tree':
        this.pulse(this.here,10,2.25,6);
        if(this.circuit.lanterns===2){
          this.floor.raise();
          this.notify('莲灯离座 · 中路升阶');
        } else {
          this.used.delete(i);this.cooldown=12;
          this.notify('莲印震慑 · 双灯齐明可开暗道');
        }
        break;
      case 'workshop':
        if(i===0){
          player.heal(player.maxHp()*.62);player.addShield(player.maxShield());
          this.notify('药香入骨 · 恢复气血与护盾');
        }else{
          ctx.weapons.addAmmoFraction(1);
          ctx.loot.spawnChest(new T.Vector3(r.x+1.914,0,r.z+4.1),'coins');
          this.notify('铸钱出炉 · 弹药已补满');
        }
        this.items.forEach(item=>item.enabled=false);
        break;
      case 'pen':case 'bell':
        this.cooldown=11;this.live=4.8;this.decoy.alive=!this.primed;
        this.decoy.position.copy(this.here).setY(this.here.y-.15);
        this.notify(this.primed?'已扣住铃索 · 守卫入场时敲响':k==='bell'?'兽群循声而去 · 留意冲锋路线':'诱兽铃响 · 四声后震晕');
        break;
      case 'sluice':
        this.notify('闸门落下 · 水退后可直走河床');
        this.eachEnemy(e=>{
          if(!e.flying&&Math.abs(e.position.x-r.x)<3.5&&Math.abs(e.position.z-r.z)<9){
            e.knockback(new T.Vector3(0,2,-10));ctx.combat.applyStatus(e,'stun',1,3);
            ctx.fx.burst(e.position,0x51dbff,18,4,.74,.132,4);
          }
        });
        break;
      case 'jade':
        this.floor.raise();
        this.notify('玉璧归位 · 中阶升起');
        break;
      case 'archive':
        if(this.used.size===2){
          this.pulse(this.here,23,2.52);
          ctx.loot.spawnChest(new T.Vector3(r.x,0,r.z+7),'coins');
          this.notify('旧誓合印 · 墨池藏金已现');
        }else this.notify(i?'甲碎方休 · 还差上句':'以身守闸 · 还差下句');
        break;
      case 'coffins':
        this.floor.toggle();
        this.notify(this.floor.down?'东棺落下 · 西侧配重阶升起':'收起棺桥 · 西侧横梯落回地面');
        break;
      case 'vigil':
        this.live=SHRINE.duration;this.cooldown=17;this.ward=true;
        this.here.set(r.x+SHRINE.x,1.38,r.z+SHRINE.z);
        this.pulse(this.here,SHRINE.r+1,1.76,11);
        this.notify('守在青环内 · 引镇墓兽入阵破防');
        break;
      case 'inn':
        player.heal(player.maxHp());player.addShield(player.maxShield());
        ctx.run.flags['palace.letter']=1;
        this.notify('把家书收好 · “爹，我们十二个都到了。”');
        break;
      case 'pass':
        ctx.run.flags['palace.farewell']=1;
        this.notify('第十三盏灯 · “爹，到岸了。”'+(completeEcho(ctx)?'　两灯相照升至三阶':''));
        break;
    }
  }

  private current(here:boolean){
    const {ctx,room:r}=this,p=ctx.player;
    const {w,d,height}=TIDAL;
    const inWater=(pos:T.Vector3)=>Math.abs(pos.x-r.x)<w/2&&Math.abs(pos.z-r.z)<d/2&&pos.y<.41;
    const level=bounded(this.hand.after.value/1.84);
    this.water!.position.y=-(height+.059)*level;
    this.floor.crank(level);
    const wet=here&&level<.66;
    if(wet&&this.tick<=0){
      if(this.combat)this.eachEnemy(e=>{
        if(!e.flying&&inWater(e.position))ctx.combat.applyStatus(e,'slow',.45,.46);
      });
      this.tick=.31;
    }
    const immersed=wet&&inWater(p.position)&&p.onGround&&!p.isDashing&&p.alive;
    if(immersed&&!this.slowed){
      this.slowed=true;
      p.stats.add('moveSpeed',-p.stats.getBase('moveSpeed')*.32,STILL);
      ctx.fx.burst(p.position,0x8eeeff,16,3,.47,.081,4);
    }else if(!immersed&&this.slowed){
      this.slowed=false;p.stats.removeSource(STILL);
    }
  }
  private chime(dt:number,here:boolean){
    if(this.live<=0)return;
    const {ctx,decoy}=this;
    if(this.primed){
      if(!here||!this.combat){
        this.primed=false;this.live=this.cooldown=0;
        return;
      }
      // 玩家可能抢在现身动画或下一波增援前拉铃，目标出现才开始计算四拍。
      this.cooldown=11;this.age=this.hand.struck.value=0;
      if(!ctx.enemies.list.some(e=>this.canReach(e)))return;
      this.primed=false;decoy.alive=true;
      if(!this.bed?.bronzeAt(this.key==='pen'?'chime':'bell',this.here,ctx.camera))
        ctx.audio.play('pipa_hit',{position:this.here,volume:.93,pitch:.72});
      dt=0;
    }
    this.live=Math.max(0,this.live-dt);
    if(!here||!this.combat)this.live=0;
    if(this.live===0){
      if(decoy.alive&&here&&this.combat){
        this.pulse(this.here,7.5,2.36,4);
        if(!this.bed?.bronzeAt('strike',this.here,ctx.camera))
          ctx.audio.play('pipa_chord',{position:this.here,volume:1,pitch:.54});
      }
      decoy.alive=false;
    }else{
      // 四声间隔一致。吸引增援用的短计时器不参与计拍，低帧率也不会错拍。
      if(Math.floor(this.age/1.2)>Math.floor((this.age-dt)/1.2)&&
        !this.bed?.bronzeAt(this.key==='pen'?'chime':'bell',this.here,ctx.camera,.68))
        ctx.audio.play('pipa_hit',{position:this.here,volume:.49,pitch:.84});
      if(this.tick>0)return;
      this.tick=.38;
      this.eachEnemy(e=>e.taunt?.(decoy,this.live,1.13));
      ctx.fx.ring(this.here,7.5,FIRE,.86);
    }
  }
  private incense(dt:number,here:boolean){
    if(this.live<=0)return;
    const {ctx,hand}=this,p=ctx.player;
    const active=Math.min(this.live,dt);
    this.live=here&&this.combat?this.live-active:0;
    const inRing=here&&this.combat&&p.alive&&distance2(this.here.x,this.here.z,p.position)<=SHRINE.r**2;
    if(inRing)p.addShield(14*active);
    if(!this.live){this.ward=false;hand.strikes.x=hand.strikes.y=0;return;}
    // 护阵外圈按兽身半径判接触。每帧检查，免得冲锋穿过两次回盾脉冲之间的空隙。
    if(this.ward&&inRing){
      for(const e of ctx.enemies.list){
        if(e.def?.id!=='tomb_beast'||e.stunImmune||!this.canReach(e)||
          distance2(this.here.x,this.here.z,e.position)>(SHRINE.r+e.radius)**2)continue;
        this.ward=false;
        ctx.combat.applyStatus(e,'stun',1,SHRINE.stun);
        const impact=e.position.clone().add(new T.Vector3(0,1.34,0));
        ctx.fx.ring(this.here,SHRINE.r+1.6,JADE,.42);
        ctx.fx.ring(impact,2.46,FIRE,.44);
        ctx.fx.burst(impact,JADE,38,4.7,.84,.11,-2.9);
        if(!this.bed?.bronzeAt('strike',impact,ctx.camera))
          ctx.audio.play('pipa_chord',{position:impact,volume:1,pitch:.72});
        this.notify('守陵香震开釉甲 · 趁眩晕反击');
        break;
      }
    }
    hand.strikes.y=this.ward?(inRing?1:.36):0;
    if(this.tick<=0){
      this.tick=.68;
      this.ctx.fx.ring(this.here,SHRINE.r,JADE,.87);
      if(inRing)this.ctx.fx.burst(p.position,JADE,8,1.55,.93,.067,-2.13);
      this.eachEnemy(e=>{
        if(distance2(this.here.x,this.here.z,e.position)<SHRINE.r**2){
          e.knockback(e.position.clone().sub(this.here).setY(.12).normalize().multiplyScalar(8));
        }
      });
    }
  }
  /** 过门时飞过旧渡车，先向北再折向东，从西栏上方落到亭中。交互后同一盏灯回到队尾。 */
  private homeward(dt:number){
    const offset=this.lamp!.position;
    if(this.age<0){
      const t=bounded(this.hand.after.value/RETURN_TIME);
      const left=1-t*t*(3-2*t);
      offset.set(-13.29*left,1.91*Math.sin(left*Math.PI)-.927*left,21.947*left*left);
      if(t===1&&this.hand.after.value-dt<RETURN_TIME){
        const p=this.items[0].position;
        this.ctx.audio.play('pipa_snap',{position:p,volume:.7,pitch:1.24});
        this.ctx.fx.burst(p,FIRE,15,1.4,1.12,.062,-1);
      }
      return;
    }
    const t=bounded(this.age/6),f=bounded((this.age-3.94)/6.57),rise=f*f*(3-2*f);
    offset.set(-6.14*t-4.86*rise,2.12*Math.sin(t*1.43)+.25*Math.sin(this.age*2.1)+5.69*rise,2.57*t-4.61*rise);
    if(t<1&&this.tick<=0){
      this.tick=.135;
      this.ctx.fx.burst(this.items[0].position.clone().add(offset),FIRE,3,.51,.93,.04,-.45);
    }
    for(let i=0;i<3;i++){
      const beat=.72+i*.83;
      if(this.age-dt<beat&&this.age>=beat)
        this.ctx.audio.play(i===2?'pipa_chord':'pipa_snap',{position:this.items[0].position,volume:.61,pitch:[.75,1,1.125][i]});
    }
  }
  private drift(dt:number) {
    const lamp=this.lamp!;
    const t=bounded(this.age/3.6);
    // 先横过西侧矮栏，避开亭角立柱，再落到水面，最后一束光留在渡资上。
    const lift=Math.sin(t*Math.PI);
    lamp.position.set(-4.23*t-.92*lift,.79*lift-1.64*t*t+.086*Math.sin(this.age*3),-5.7*t);
    if(t<1&&this.tick<=0){
      this.tick=.127;
      const bead=this.here.clone().add(lamp.position);
      bead.y+=.51;
      this.ctx.fx.burst(bead,FIRE,4,.69,.61,.049,1.28);
      if(t>.52)this.ctx.fx.ring(bead.setY(.083),.61,JADE,.58);
    }
    if(this.age-dt<3.6&&this.age>=3.6) {
      this.ctx.loot.spawnChest(new T.Vector3(7.77,0,-6.42),'coins');
      this.ctx.fx.ring(new T.Vector3(7.77,.081,-6.42),2.37,FIRE,.93);
      this.ctx.fx.burst(new T.Vector3(7.77,1.2,-6.42),FIRE,27,2,.81,.077,-2);
      lamp.visible=false;
    }
  }

  private indicators(){
    const {key:k,signal:s,items,floor,rite}=this;
    s.points.length=0;s.active=false;s.progress=0;
    for(const item of items)if(item.enabled)s.points.push(item.position);
    s.label=s.points.length?hint[k]:'';
    if(k==='pass'&&this.age<0&&!items[0].enabled){
      s.label='跟随双结灯 · 前往望乡亭';
      s.points.push(items[0].position);
    }else if(this.primed){
      s.label='铃索待发 · 守卫入场即响';
      s.points.push(this.here);
    }else if(this.live>0||this.cooldown>0){
      if(this.live>0){
        const incense=this.ward?'守阵回盾 · 引兽入环 ':'守陵香 · 阵内回盾 ';
        s.label=(k==='vigil'?incense:'铃声引敌 · 震荡倒数 ')+Math.ceil(this.live)+'秒';
        s.active=true;s.progress=this.live/(k==='vigil'?SHRINE.duration:4.8);
        s.points.push(this.here);
      }else if(this.combat)s.label=(k==='vigil'?'守陵香':k==='tree'?'莲印':'铜铃')+' · '+Math.ceil(this.cooldown)+'秒后可用';
    }else if(k==='coffins'&&floor.moving){
      s.label=floor.blocked?'棺桥下方受阻':floor.down?'落棺成桥':'收回棺桥';
      s.active=true;s.progress=floor.down?floor.fraction:1-floor.fraction;
    }else if(s.label){
      if(k==='archive'||k==='wick')s.label+=' · '+this.used.size+' / 2';
      if(k==='tree'&&this.circuit.lanterns===2)s.label='双灯齐明 · 开莲下暗道';
      if(k==='coffins'&&floor.down)s.label='棺桥落定 · 西阶可登高';
      if(k==='sluice'&&this.slowed)s.label='急流减速 · 跳上河岸落闸';
    }
    if(k==='moon'&&rite&&this.combat) {
      s.label=rite.hint;
      s.active=rite.lights>0;s.progress=rite.lights/12;
    }
    const info=this.ctx.stage.exploration;
    if(info && s.label)info.palaceSignal=s;
  }
  update(dt:number,here:boolean,combat:boolean,safe:boolean){
    if(this.disposed)return;
    const {key:k,hand}=this;
    this.ready=here;this.combat=combat;
    if(k==='sluice'&&safe&&!this.used.has(0)){
      this.used.add(0);hand.strikes.x=1;
    }
    if(k==='moon')this.rite=here?this.ctx.enemies?.list.find(e=>e.alive&&e.isBoss)?.palaceRite:undefined;
    if(this.age>=0){
      this.age+=dt;
      hand.struck.value=this.age;
      if(k==='ferry')this.drift(dt);
      this.letter?.lead(this.age);
    }
    if(k==='pass'&&here)this.homeward(dt);
    this.tick-=dt;
    this.cooldown=Math.max(0,this.cooldown-dt);
    this.floor.update(dt,here);
    if(k==='bell'||k==='pen')this.chime(dt,here);
    if(k==='vigil')this.incense(dt,here);
    if(k==='sluice'){
      // 与清场泄水共用水轮时间；先落闸再清场时不加速，不重置。
      if(this.age>=0&&!safe)hand.after.value+=dt;
      this.current(here);
    }
    for(const [i,item] of this.items.entries()){
      item.enabled=here&&this.available(i);
      if(k==='coffins')hand.strikes.x=this.floor.fraction;
      else if(k==='moon')hand.strikes.setComponent(i,safe||this.rite?.lit(i)?1:0);
      else if(item.enabled)hand.strikes.setComponent(i,0);
    }
    if(here)this.indicators();
  }
  dispose(){
    this.disposed=true;
    this.decoy.alive=false;
    for(const item of this.items)item.enabled=false;
    for(const off of this.off)off();
    this.floor.dispose();
    if(this.slowed)this.ctx.player.stats.removeSource(STILL);
  }
}
