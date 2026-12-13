// 使用运行中的 BossMove、阶段配置、祭台视图和碰撞世界。仅演员动作和伤害接收器换成可观测的桩。
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { fixture, PalaceView, CollisionWorld, planPalace } from './prologue-fixture.mjs';
const {EdictMove,PalaceRite}=await import('../src/enemies/bosses/PalaceRite.ts');
const {WarlordDef}=await import('../src/enemies/bosses/WarlordDef.ts');
const {EDICT,WAVE,ROAD,STRIP,signedDistance,crossedTide,readEdict}=await import('../src/world/prologue/edict.ts');
const {oathEdge}=await import('../src/ui/hud/PalaceWarnings.ts');
const {buildPalaceIntro}=await import('../src/enemies/bosses/WarlordIntro.ts');

function make(){
  const {ctx}=fixture(),log=[],hits=[],actions=[],pending=[],multipliers=new Map();
  const bdef=new WarlordDef().asPalaceGuardian();
  const p=ctx.player;
  Object.assign(p,{velocity:new T.Vector3(),radius:.35,height:1.8,shield:0,addShield(v){this.shield+=v;},
    maxHp:()=>100,maxShield:()=>60,heal(){}});
  const w={ctx,bdef,wdef:bdef,alive:true,introDone:true,staggered:false,transitioning:false,phase:0,
    position:new T.Vector3(0,0,-10),bossCenter:new T.Vector3(0,0,-4),isBoss:true,velocity:new T.Vector3(),radius:1.3,height:3.6,
    windupScale:1,halt(){},endDash(){},turnToward(){},playSfx(){},playAct(...a){actions.push(a);},moveDamage(k){return k*bdef.damage;},
    queueMove(k){pending.push(k);},stagger(seconds,anim,mult){this.action?.cancel();log.push([seconds,anim,mult]);this.staggered=true;return true;},
    expose(seconds){this.exposed=seconds;},getBodyCenter(out){return out.copy(this.position).addScalar(.5);},
    setTaken(k,m){if(m)multipliers.set(k,m);else multipliers.delete(k);},
    waves:{clear(){}},hazards:{hurt(n,element){hits.push([n,element]);return n;},clear(){}},
  };
  ctx.world=new CollisionWorld();
  ctx.enemies={list:[w]};
  ctx.stage.exploration.phase='battle';
  const rite=w.palaceRite=new PalaceRite(w);
  rite.start();
  p.position.set(0,0,10);
  const begin=i=>{
    w.phase=i;
    const m=new EdictMove(bdef.move(EDICT[i]),w);
    w.action=m;m.bind(w);
    assert.ok(m.allowed());m.begin();
    return m;
  };
  const play=(m,hz=60,advance=()=>{})=>{
    for(let i=0;i<15*hz;i++){
      advance(i/hz);
      rite.update(1/hz);
      if(m.step(1/hz)){m.finish();return;}
    }
    assert.fail(m.id+' 招式未能结束');
  };
  return {ctx,p,bdef,w,rite,begin,play,hits,log,actions,pending,multipliers};
}

test('守关焚甲归渡三套招式互斥，序章镜头有效，第三章的数值、招式与阶段不变',()=>{
  const {bdef,begin,rite,pending}=make(),other=new WarlordDef();
  const timings=bdef.moves.map(m=>[m.id,m.recovery]);
  assert.deepEqual(bdef.asPalaceGuardian().moves.map(m=>[m.id,m.recovery]),timings);
  assert.deepEqual(bdef.validate(),[]);
  assert.deepEqual(bdef.phases.map(p=>p.at),[.68,.33]);
  assert.deepEqual(pending,[EDICT[0]]);
  assert.equal(buildPalaceIntro().validate().length,0);
  for(const [i,id] of EDICT.entries()){
    const m=begin(i);
    assert.equal(m.id,id);
    for(const n of [0,1,2]){
      m.host.phase=n;assert.equal(m.allowed(),n===i);
    }
    m.cancel();
    assert.equal(rite.attack,undefined);
    assert.equal(other.move(id),null);
  }
  assert.ok(!bdef.move('warlord_meteor'));assert.ok(other.move('warlord_meteor'));
  assert.notDeepEqual(other.phases.map(p=>p.at),[.68,.33]);
});

test('封渡在起手瞬间锁线，伤害只判一次。横移闪开后出现限时破绽，取消不判伤',()=>{
  for(const x of [0,1.79,2.23,4.61,6.76,9.136]){
    const {begin,play,p,hits,multipliers,rite}=make(),m=begin(0);
    assert.ok(rite.attack.time<0);
    p.position.x=x;
    const safe=x>STRIP.width&&Math.abs(x-STRIP.offset)>STRIP.width;
    assert.equal(rite.hint.includes('已离赤印'),safe);
    assert.equal(rite.reading,safe?'safe':'danger');
    for(let k=0;k<12;k++)m.step(.1);
    assert.equal(hits.length,0);
    play(m,20);
    const inside=x<=STRIP.width||Math.abs(x-STRIP.offset)<=STRIP.width;
    assert.equal(hits.length,+inside);
    assert.equal(multipliers.get('lantern'),inside?undefined:1.28);
    assert.equal(rite.opportunityLeft>0,safe);
    rite.update(3);
    assert.equal(multipliers.size,0);assert.equal(rite.attack,undefined);
  }
  const {begin,hits,rite}=make(),m=begin(0);
  m.step(.7);m.cancel();
  assert.equal(rite.attack,undefined);assert.equal(hits.length,0);
});

test('焚潮在低帧率或迎面冲刺时也不穿透，高台与跳跃躲开火环',()=>{
  assert.equal(crossedTide(3,-4),true);
  assert.equal(crossedTide(3,1.1),false);
  for(const fps of [8,15,60,144])for(const y of [0,.77,.91,1.2,2]){
    const {begin,play,hits,p}=make(),m=begin(1);
    p.position.y=y;
    play(m,fps,t=>{p.position.z=19-t*5;});
    assert.equal(hits.length,+(y<WAVE.height),fps+' FPS, '+y+'m');
  }
});

test('归渡的三枚灯印、中心与六条灯路均安全，两灯之间的红区会命中',()=>{
  for(const r of [0,5.5,11,18,24,27])for(let j=0;j<12;j++){
    const {begin,play,hits,p,rite}=make(),m=begin(2);
    const a=j*Math.PI/6,x=Math.sin(a)*r,z=Math.cos(a)*r;
    p.position.set(x,0,z-4);
    const harm=j%2===1&&r*.5>ROAD.half+r*ROAD.slope;
    assert.equal(signedDistance(rite.attack,x,z)<=0,harm);
    assert.equal(rite.hint.includes('已在灯路'),!harm);
    play(m,20);
    assert.equal(hits.length,+harm);
  }
});

test('预警与判定同帧结束。落印之后走回原位不会再次警报，接灯能清空预警',()=>{
  for(const id of [0,2])for(const danger of [false,true]){
    const {p,begin,rite,w}=make(),m=begin(id);
    p.position.x=id===0?(danger?0:3.2):(danger?12:0);
    p.position.z=id===0?10:-4;
    assert.equal(rite.center,w.bossCenter);
    assert.equal(rite.reading,danger?'danger':'safe');
    for(let i=0;i<240&&rite.attack?.time<0;i++)m.step(1/60);
    p.position.x=0;
    assert.equal(rite.reading,danger?'hit':'past');
    assert.match(rite.hint,/落印已过/);
    if(id===2)assert.ok(rite.answer(1));
    else m.cancel();
    assert.equal(rite.reading,undefined);
  }
});

test('小地图上的六条灯路逐圈对齐地面伤害边线，火环越过人后解除警报',()=>{
  const mark={id:EDICT[2]};
  for(let r=5.32;r<40;r+=.37)for(let i=0;i<6;i++){
    const [u,v]=oathEdge(r),theta=i*Math.PI/3,c=Math.cos(theta),s=Math.sin(theta);
    for(const sign of [-1,1]){
      const x=c*u-sign*s*v,z=s*u+sign*c*v;
      assert.ok(Math.abs(signedDistance(mark,x,z))<1e-6);
    }
  }
  const tide={id:EDICT[1],time:1};
  assert.equal(readEdict(tide,0,WAVE.speed+.1,1.3,false),'danger');
  assert.equal(readEdict(tide,0,WAVE.speed+.1,1.3,true),'safe');
  assert.equal(readEdict(tide,0,WAVE.speed-WAVE.width,0,true),'danger');
  assert.equal(readEdict(tide,0,WAVE.speed-WAVE.width-.01,0,true),'past');
});

test('焚潮按玩家脚下高度反馈，接灯替换闪避破绽，增伤不叠加',()=>{
  const {begin,p,rite,multipliers}=make();
  const m=begin(1);
  p.onGround=true;p.position.y=1.2;
  assert.match(rite.hint,/保持高位/);
  p.position.y=.4;
  assert.match(rite.hint,/跃过/);
  m.cancel();
  rite.opportunity(2);
  assert.equal(rite.opportunityLeft,2);
  assert.match(rite.hint,/反击/);
  assert.ok(rite.answer(0));
  assert.equal(rite.opportunityLeft,0);assert.equal(multipliers.size,0);
});

test('三印各引四灯。焚甲最多八灯，家书在归渡时远程接引并打断，重复按键无效',()=>{
  const {w,ctx,rite,log,hits,p,begin}=make();
  assert.equal(rite.answer(0),false);
  w.phase=1;w.transitioning=true;rite.shift();
  assert.equal(rite.answer(0),false);
  w.transitioning=false;
  assert.ok(rite.answer(0));assert.equal(rite.answer(1),false);
  w.staggered=false;rite.update(3);
  assert.equal(rite.answer(0),false);assert.equal(rite.answer(2),true);
  w.staggered=false;rite.update(3);
  assert.equal(rite.lights,8);assert.equal(rite.answer(1),false);
  ctx.run.flags['palace.letter']=1;
  w.phase=2;rite.shift();w.transitioning=true;w.transitionTime=1.9;
  rite.update(.05);assert.ok(rite.delivery>0&&rite.delivery<.27);
  w.transitioning=false;rite.transitionEnded();rite.update(.41);
  const m=begin(2);
  for(let i=0;i<84;i++){rite.update(1/30);m.step(1/30);}
  assert.ok(!m.cancelled&&rite.attack.time>0&&rite.delivery>.9);
  assert.equal(rite.lights,8);
  for(let i=0;i<6&&!m.cancelled;i++){rite.update(1/30);if(!m.cancelled)m.step(1/30);}
  assert.equal(rite.lights,12);assert.ok(rite.freed&&m.cancelled);
  assert.equal(rite.delivery,-1);
  assert.equal(p.shield,71);assert.equal(log.length,3);
  assert.ok(log[2][0]>log[0][0]&&log[2][2]>log[0][2]);
  w.staggered=false;rite.update(9);
  assert.equal(rite.ready,false);
  assert.equal(log.length,3);assert.equal(hits.length,0);
  rite.finish();assert.equal(rite.answer(1),false);
  assert.equal(ctx.run.flags['palace.lights'],12);
});

test('带信提前接灯打断第一道灯路时，纸鹤等硬直结束后接最远的灯，不会重收同一印',()=>{
  const {w,ctx,rite,log,begin}=make();
  ctx.run.flags['palace.letter']=1;
  w.phase=2;rite.shift();rite.transitionEnded();
  const m=begin(2);
  m.step(.14);rite.update(.14);assert.ok(rite.answer(0));assert.ok(m.cancelled);
  rite.update(4.4);assert.equal(rite.lights,4);
  w.staggered=false;rite.update(.02);
  assert.equal(rite.lights,8);assert.ok(rite.lit(2));
  assert.equal(rite.delivery,-1);
  w.staggered=false;rite.update(18);
  assert.equal(log.length,2);assert.equal(rite.lights,8);
});

test('家书从茶座去往祭台，飞行起点不随玩家移动，切换到战后场景收起纸鹤',()=>{
  const {ctx,w,p,rite}=make(),view=new PalaceView(ctx,planPalace(5));
  const bird=i=>view.rooms[i].group.getObjectByName('双结家书');
  let t=0;
  const tick=()=>view.update(.04,t+=.04);
  ctx.stage.exploration.phase='explore';
  p.position.set(5.6,.8,40.86);tick();
  assert.ok(!bird(0).visible&&!bird(1).visible);
  view.rooms[0].works.items[0].onInteract();
  for(let i=0;i<79;i++)tick();
  assert.ok(bird(0).visible&&bird(0).position.x<.1&&bird(0).position.z< -5);
  ctx.stage.exploration.phase='battle';p.position.set(4,0,9);
  w.phase=2;rite.shift();rite.transitionEnded();rite.update(.35);tick();
  assert.ok(bird(1).visible);
  const initial=bird(1).position.clone();p.position.x=-9;tick();
  assert.ok(Math.abs(initial.x-bird(1).position.x)<.01);
  rite.finish();ctx.stage.exploration.phase='cleared';tick();
  assert.ok(!bird(1).visible);
  view.dispose();
});

test('打断收回预警。未带家书也能点齐，地印不阻断清场',()=>{
  const {begin,w,rite}=make(),m=begin(1);
  m.step(.81);
  assert.ok(rite.answer(1));assert.ok(m.cancelled);assert.ok(!rite.attack);
  w.staggered=false;w.phase=2;rite.shift();rite.transitionEnded();rite.update(7);
  assert.equal(rite.lights,4);
  assert.ok(rite.answer(0));w.staggered=false;rite.update(4);
  assert.ok(rite.answer(2));assert.ok(rite.freed);
  const other=make();
  other.rite.finish();assert.equal(other.rite.lights,0);
});

test('两对月台交替升降，锁链断开，渡灯点亮，场景随死亡归平且没有机关残留',()=>{
  const {ctx,w,rite,p,begin}=make(),view=new PalaceView(ctx,planPalace(5)),r=view.rooms[1],court=view.court;
  const {world}=ctx;
  let time=0;
  const advance=n=>{for(let i=0;i<n;i++)view.update(.04,time+=.04);};
  advance(2);
  p.position.set(7.36,0,-4);
  begin(0);advance(3);
  assert.equal(court.judge.mesh.visible,true);
  w.phase=1;rite.shift();advance(66);
  assert.equal(court.judge.mesh.visible,false);
  assert.ok(court.locks.every(l=>!l.visible));
  assert.equal(court.orbit.x,1);
  assert.ok(p.position.y>=1.2);assert.equal(world.groundHeight(7.36,-4,2),1.2);
  assert.equal(world.groundHeight(0,3.36,2),-Infinity);
  assert.equal(world.boxes.filter(b=>b.tag==='月台').length,26);
  assert.ok(rite.answer(0));advance(29);
  assert.equal(court.flares.filter(l=>l.visible).length,1);
  w.phase=2;rite.shift();advance(55);
  assert.equal(court.orbit.x,0);assert.equal(court.orbit.y,1);
  assert.equal(world.groundHeight(7.36,-4,2),-Infinity);
  assert.equal(world.groundHeight(0,3.36,2),1.2);
  rite.finish();w.alive=false;
  const messages=[];
  ctx.ui.toast=text=>messages.push(text);
  ctx.stage.exploration.phase='cleared';advance(71);
  assert.equal(court.flares.filter(l=>l.visible).length,3);
  assert.equal(world.boxes.filter(b=>b.tag==='月台').length,0);
  assert.ok(r.works.items.every(i=>!i.enabled));
  advance(95);
  assert.equal(messages.filter(v=>v.includes('十二俱安')).length,1);
  assert.ok(!messages.some(v=>v.includes('到岸了')));
  view.dispose();assert.equal(world.boxes.length,0);
});
