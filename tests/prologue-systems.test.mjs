import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Group,Vector3} from 'three';
import {fixture,noop,planPalace} from './prologue-fixture.mjs';

const {kindle,lights,lightChoices,onLightCast,rank}=await import('../src/player/skills/illumination.ts');
const {Stats}=await import('../src/core/Stats.ts');
const {Rng}=await import('../src/core/Rng.ts');
const {SkillController}=await import('../src/player/SkillController.ts');
const {FOX}=await import('../src/player/skills/fox.ts');
const {Bindings}=await import('../src/world/prologue/bindings.ts');
const {trialFor,Trials}=await import('../src/world/prologue/trials.ts');
const {bargain}=await import('../src/world/prologue/bargain.ts');
const {Well}=await import('../src/world/prologue/well.ts');

function setup(){
  const {ctx,items,flashes}=fixture();
  const handlers=new Map(),messages=[],money=[];
  ctx.events={
    emit(key,data){for(const fn of handlers.get(key)??[])fn(data);},
    on(key,fn){if(!handlers.has(key))handlers.set(key,new Set());const h=handlers.get(key);h.add(fn);return ()=>h.delete(fn);},
  };
  ctx.events.on('coins:changed',e=>money.push(e.delta));
  ctx.run={coins:500,flags:{},heroId:'fox',seed:132,stage:{map:'0-1'},chapter:-1};
  ctx.rng=new Rng(421);
  ctx.player={...ctx.player,height:1.8,radius:.35,stats:new Stats(),hp:83,shield:43,maxHp:()=>100,maxShield:()=>60,
    addShield(n){this.shield=Math.min(60,this.shield+n);},heal(n){this.hp=Math.min(100,this.hp+n);}};
  ctx.ui.toast=t=>messages.push(t);
  ctx.game.state='modal';
  return {ctx,items,flashes,messages,money,handlers};
}

for(const id of ['fox','falcon','bear'])test(id+' · 五盏金爵独立于秘卷，不可跨房重领，三阶后开放联动',()=>{
  const {ctx}=setup();
  ctx.run.heroId=id;
  let h=ctx.run.flags;
  assert.equal(kindle(ctx,0,'primary'),false);
  for(let i=1;i<=3;i++){
    h.prologueStep=i;
    assert.equal(kindle(ctx,i,'echo'),false);
    assert.ok(lightChoices(ctx).every(t=>t.steps.length===3));
    assert.ok(kindle(ctx,i,'primary'));
    assert.equal(kindle(ctx,i,'secondary'),false);
    assert.equal(rank(ctx,'primary'),i);
  }
  ctx.run.flags=h=JSON.parse(JSON.stringify(h));
  h.prologueStep=4;
  assert.equal(kindle(ctx,4,'primary'),false);
  assert.equal(kindle(ctx,5,'passive'),false);
  assert.ok(kindle(ctx,4,'echo'));
  h.prologueStep=5;
  assert.ok(kindle(ctx,5,'secondary'));
  assert.deepEqual(lights(ctx).map(v=>v.level),[3,1,0,1]);
  const reduced=[];
  ctx.player.reduceCooldowns=(...args)=>reduced.push(args);
  onLightCast(ctx,'primary');onLightCast(ctx,'secondary');
  assert.deepEqual(reduced,[[.8,'secondary'],[.8,'primary']]);
  ctx.run={...ctx.run,heroId:id==='fox'?'bear':'fox'};
  assert.ok(lights(ctx).every(v=>v.level===0));
});

test('技能实际充能和被动增伤随灯阶变化，清场清除事件不触发回盾',()=>{
  const {ctx}=setup();
  const controls=new SkillController(ctx,ctx.player.stats);
  controls.setup(FOX);
  const skill=controls.states.secondary;
  assert.equal(skill.maxCharges,2);
  skill.charges=1;skill.cooldownRemaining=4;
  ctx.run.flags['palace.light.fox.secondary']=3;
  controls.recharge(skill,'secondary',0);
  assert.deepEqual([skill.cooldownTotal,skill.cooldownRemaining,skill.maxCharges,skill.charges],[7,3.5,3,2]);
  let buff;
  ctx.combat={addOutgoingModifier(fn){buff=fn;return noop;}};
  const dispose=FOX.passive.apply(ctx),enemy={statuses:new Set(['burn'])};
  assert.equal(buff(enemy),1.2);
  ctx.run.flags['palace.light.fox.passive']=3;
  assert.equal(buff(enemy),1.44);
  const kill=tags=>ctx.events.emit('enemy:killed',{enemy,result:{request:{tags}}});
  kill(['purge']);assert.equal(ctx.player.shield,43);
  kill([]);assert.equal(ctx.player.shield,49);
  dispose();kill([]);assert.equal(ctx.player.shield,49);
  ctx.run.heroId='falcon';ctx.run.flags['palace.light.falcon.passive']=3;
  ctx.player.onGround=true;onLightCast(ctx,'primary');assert.equal(ctx.player.shield,49);
  ctx.player.onGround=false;onLightCast(ctx,'primary');assert.equal(ctx.player.shield,57);
});

test('摇签在确认前不抽取，三种礼盒分支和空池都正确结账',()=>{
  for(const [roll,delta,id] of [[.15,-95,'book'],[.71,55,undefined],[.93,-60,undefined]]){
    const {ctx,money}=setup(),got=[];
    let calls=0;
    ctx.rng.next=()=>{calls++;return roll;};
    ctx.scrolls={roll:(count,o)=>{assert.deepEqual([count,o.minRarity],[1,2]);return [{id:'book'}];},add:k=>got.push(k)};
    const visit=bargain(ctx,false);
    const action=visit.options()[2].actions[0];
    visit.options();assert.equal(calls,0);
    action.commit();action.commit();
    assert.equal(calls,1);
    assert.equal(ctx.run.coins,500+delta);
    assert.equal(money.reduce((a,b)=>a+b,0),delta);
    assert.deepEqual(got,id?[id]:[]);
    assert.equal(ctx.run.flags['palace.drawn'],1);
  }
  const {ctx,money}=setup();
  ctx.scrolls={roll:()=>[]};
  const visit=bargain(ctx,false);
  assert.match(visit.options()[0].actions[0].commit(),/未扣费/);
  ctx.run.coins=4;
  const a=visit.options()[1].actions[0];assert.ok(a.disabled);a.commit();
  assert.deepEqual(money,[]);
  assert.equal(ctx.run.flags['palace.drawn'],undefined);
});

test('血秤用当前生命并向下取整。过期、重复、致死和离场交易都被拒绝',()=>{
  for(const [i,cost,reward] of [[0,20,55],[1,41,125],[2,62,210]]){
    const {ctx,money}=setup();
    const visit=bargain(ctx,true),pay=visit.options()[i].actions[0];
    ctx.player.hp--;
    assert.ok(pay.commit());
    ctx.player.hp++;
    assert.deepEqual(money,[]);
    ctx.game.state='playing';pay.commit();assert.deepEqual(money,[]);
    ctx.game.state='modal';pay.commit();pay.commit();
    assert.deepEqual([ctx.player.hp,ctx.player.shield,ctx.run.coins],[83-cost,43,500+reward]);
    assert.deepEqual(money,[reward]);
  }
  const {ctx,money}=setup();
  ctx.player.hp=1;
  for(const q of bargain(ctx,true).options()){
    assert.ok(q.actions[0].disabled);
    q.actions[0].commit();
  }
  assert.equal(ctx.player.hp,1);assert.deepEqual(money,[]);
});

function challenge(step,start){
  const {ctx,handlers}=setup(),plan=planPalace(step),room=plan.halls[start],at=new Vector3(room.x+2,0,room.z+2);
  const info=ctx.stage.exploration;
  info.encounters=plan.halls.map((_,i)=>({phase:i===start?'active':'cleared'}));
  ctx.world.overlapsBody=()=>false;
  ctx.world.segmentBlocked=()=>false;
  const warnings=[],spawned=[],hits=[];
  ctx.nav={nearestWalkable:(source,target)=>{target.copy(source);return true;},isWalkable:()=>true};
  ctx.fx.groundWarning=(pos,radius,time)=>{const mark={pos:pos.clone(),radius,time};warnings.push(mark);return ()=>{mark.cancelled=true;};};
  ctx.fx.explosion=noop;ctx.fx.shake=noop;ctx.player.velocity=new Vector3();ctx.player.applyImpulse=noop;
  ctx.player.position.copy(at);
  ctx.enemies={spawn:(id,options)=>spawned.push([id,options])};
  ctx.combat={damagePlayer:(n,element)=>{hits.push([n,element]);return n;}};
  const trials=new Trials(ctx,plan);
  const fall=(spec={},tags=[])=>ctx.events.emit('enemy:killed',{enemy:{position:at,level:2,def:{id:'grunt'},...spec},result:{request:{tags}}});
  const advance=dt=>trials.update(dt,info);
  advance(.001);
  return {ctx,trials,advance,fall,warnings,spawned,hits,info,handlers};
}
test('转生只跟随本场守卫。金龟不会套娃，预警完成前维持战斗，离场撤销所有警告',()=>{
  const {ctx,fall,advance,warnings,trials,spawned,handlers}=challenge(1,2);
  for(const spec of [{ambient:true},{isBoss:true},{def:{id:'gilt_beetle'}},{def:{id:'mirage_toad_decoy'}}])fall(spec);
  fall({},['purge']);assert.equal(warnings.length,0);
  fall();fall();advance(.51);
  assert.ok(trials.pending);assert.equal(spawned.length,0);
  advance(.31);
  assert.equal(spawned.length,2);
  assert.equal(spawned[0][0],'gilt_beetle');
  assert.equal(spawned[0][1].level,2);
  assert.ok(warnings.every(q=>q.cancelled));
  assert.ok(!trials.pending);
  ctx.world.overlapsBody=()=>true;
  fall();assert.ok(!trials.pending);
  ctx.world.overlapsBody=()=>false;
  fall();trials.dispose();advance(2);
  assert.equal(spawned.length,2);assert.ok(warnings.at(-1).cancelled);
  assert.equal(handlers.get('enemy:killed').size,0);
});
test('整室殉火有延时、视线和距离判定。离场、死亡或卸载不遗留爆炸',()=>{
  const {ctx,trials,advance,fall,warnings,hits,info}=challenge(4,1);
  fall();advance(.75);
  assert.ok(trials.pending);assert.equal(hits.length,0);assert.equal(info.palaceTrial.pending,1);
  advance(.45);assert.equal(hits.length,1);assert.equal(hits[0][1],'fire');
  assert.ok(!trials.pending);
  ctx.world.segmentBlocked=()=>true;
  fall();advance(2);assert.equal(hits.length,1);
  ctx.world.segmentBlocked=()=>false;
  fall();ctx.player.position.x+=12;advance(2);
  assert.equal(hits.length,1);
  ctx.player.position.x-=12;
  fall();ctx.player.alive=false;advance(2);
  ctx.player.alive=true;fall();info.encounters[1].phase='cleared';advance(2);
  assert.equal(info.palaceTrial,undefined);
  assert.equal(hits.length,1);assert.ok(warnings.every(q=>q.cancelled));
  trials.dispose();
  const vault=planPalace(3).vault;
  assert.equal(new Set([trialFor(vault,1),trialFor(vault,2)]).size,2);
  assert.equal(trialFor(planPalace(5).main[1],3),undefined);
});

test('精英锁链仅在眩晕或撞墙硬直时出现，破甲和破盾反馈可卸载',()=>{
  const {ctx,flashes,handlers}=setup();
  const e={alive:true,isElite:true,isBoss:false,radius:1.9,height:4,position:new Vector3(),stunTime:0,getBodyCenter:v=>v.set(0,1,0)};
  ctx.enemies={list:[e,{...e,isElite:false,stunTime:1},{...e,isBoss:true,stunTime:1}]};
  const group=new Group(),links=new Bindings(ctx,group);links.update(0);
  assert.equal(group.children.length,0);
  e.dazedRemaining=.95;links.update(.1);
  const band=group.children[0];
  assert.ok(band.visible&&band.isInstancedMesh);
  const color=band.material.color.getHex();
  e.dazedRemaining=.1;links.update(.15);
  assert.ok(band.material.opacity<.5);assert.notEqual(band.material.color.getHex(),color);
  e.dazedRemaining=0;links.update(.2);assert.ok(!band.visible);
  e.stunTime=.76;links.update(.25);
  assert.equal(group.children.length,1);assert.ok(band.visible);
  for(const key of ['enemy:armorBroken','enemy:shieldBroken'])ctx.events.emit(key,{enemy:e});
  assert.equal(flashes.length,2);
  e.alive=false;links.update(.3);assert.ok(!band.visible);
  links.dispose();
  assert.equal(handlers.get('enemy:shieldBroken').size,0);
});
test('赤沙古井只在到达后有效，恢复先于快照，写入失败不宣称存档成功',()=>{
  const {ctx,messages,items}=setup();
  const well=new Well(ctx,planPalace(5).sand);
  ctx.player.position.copy(well.item.position).setY(0);
  let writes=0;
  ctx.game.state='playing';
  ctx.game.saveCheckpoint=()=>{
    writes++;assert.equal(ctx.run.flags['palace.rested'],1);
    assert.deepEqual([ctx.player.hp,ctx.player.shield],[100,60]);
    return writes>1;
  };
  well.item.onInteract();assert.equal(writes,0);
  well.item.enabled=true;well.item.onInteract();
  assert.equal(ctx.run.flags['palace.rested'],undefined);
  assert.match(messages.at(-1),/未能保存/);
  well.item.onInteract();assert.equal(ctx.run.flags['palace.rested'],1);
  assert.match(messages.at(-1),/进度已保存/);
  ctx.player.position.x+=7;well.item.onInteract();
  well.dispose();assert.equal(items.size,0);
  assert.equal(writes,2);
});
