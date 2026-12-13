import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from 'three';
import { buildPalace, CollisionWorld, fixture, PalaceView } from './prologue-fixture.mjs';
const {BRIDGE,DEVICES,SHRINE}=await import('../src/world/prologue/devices.ts');
const {floorAt}=await import('../src/world/prologue/levels.ts');
const {chart,ascents,approach}=await import('../src/world/prologue/guide.ts');

function open(step){
  const {ctx,items}=fixture(),p=ctx.player,world=ctx.world=new CollisionWorld();
  const {prologue:plan,colliders}=buildPalace(step);
  for(const {min,max,name} of colliders)world.addBox(...min,...max,name);
  const baseline=world.boxes.length;
  const info=ctx.stage.exploration;
  info.encounters=plan.halls.map(()=>({phase:'undiscovered'}));
  const targets=[],statuses=[],chests=[],modifiers=new Map();
  ctx.enemies={list:targets};
  ctx.combat={applyStatus(...args){statuses.push(args);}};
  ctx.loot.spawnChest=(pos,reward)=>chests.push([pos.clone(),reward]);
  ctx.weapons.addAmmoFraction=f=>{ctx.ammo=f;};
  Object.assign(p,{velocity:new T.Vector3(),radius:.35,height:1.8,onGround:true,
    hp:1,shield:0,heal(x){this.hp=Math.min(this.hp+x,100);},addShield(x){this.shield=Math.min(this.shield+x,100);},
    maxHp:()=>100,maxShield:()=>100,stats:{add:(key,f,id)=>modifiers.set(id,f),removeSource:id=>modifiers.delete(id),getBase:()=>7}});
  const view=new PalaceView(ctx,plan),room=i=>view.rooms[i];
  let now=0;
  const tick=(duration=.04,fps=30)=>{
    for(let left=duration;left>.00001;){
      const dt=Math.min(left,1/fps);
      ctx.camera.position.copy(p.position);ctx.camera.position.y+=1.62;
      view.update(dt,now+=dt);
      left-=dt;
    }
  };
  function enter(i,active=true) {
    const r=room(i).hall;
    view.insideVault=r===plan.vault;view.crossed=r===plan.sand;
    info.encounters.forEach((e,j)=>e.phase=j===i&&active?'active':j===0&&i!==0?'cleared':'undiscovered');
    info.phase=r.setting==='moon'&&active?'battle':'explore';
    p.position.set(r.x,0,r.z+7);
    tick(i===0?.08:1);
    return room(i).works;
  }
  function stand(i,j=0){
    const item=room(i).works.items[j];
    const pos=item.position;
    const d=DEVICES[room(i).hall.setting][j];
    p.position.copy(pos);p.position.y-=d.height?Math.min(1.29,d.height):.91;
    p.position.z+=1.06;
    tick();
    return item;
  }
  function use(i,j=0){
    const item=stand(i,j);
    assert.ok(item.enabled,item.prompt().title+' · 不可用');
    item.onInteract();assert.equal(item.enabled,false);tick();
    return item;
  }
  function mob(x,z,extra={}){
    const e={alive:true,position:new T.Vector3(x,0,z),velocity:new T.Vector3(),radius:.54,height:1.7,
      taunt(d,s){this.lure=d;this.time=s;},knockback(v){this.impulse=v.clone();},...extra};
    targets.push(e);
    return e;
  }
  function walk(x,z,count=55){
    const step=new T.Vector3(x,-.046,z);
    for(let i=0;i<count;i++){
      world.moveBody(p.position,.35,1.8,step,true,.45);
      tick(.016,60);
    }
  }
  const cleanup=()=>{
    view.dispose();
    assert.equal(items.size,0);assert.equal(world.boxes.length,baseline);assert.equal(modifiers.size,0);
  };
  return {ctx,p,world,view,plan,room,enter,tick,stand,use,walk,mob,targets,statuses,modifiers,chests,cleanup};
}

test('雷达与大图共用实际路线，西阶标志从入口移到顶端，双层祭坛分两程导航',()=>{
  const {p,enter,tick,ctx,cleanup}=open(2);
  const info=ctx.stage.exploration;
  enter(1);assert.equal(info.palaceAscent,undefined);
  info.encounters[1].phase='cleared';
  p.position.set(-3.4,0,-34.9);tick();
  const sign=info.palaceAscent;
  assert.equal(sign.x,-7);assert.ok(sign.z>-35&&sign.z<-34);
  p.position.set(-7,1,-37.5);tick();assert.ok(info.palaceAscent.z<-40);
  p.position.set(-7,2,-41.5);tick();assert.equal(info.palaceAscent,undefined);
  cleanup();
  const vigil=buildPalace(4).prologue.main[1],door={x:0,z:vigil.z-vigil.d/2+2};
  const ways=ascents(vigil,false);
  assert.ok(approach(ways,{x:0,y:0,z:-8},door).z>vigil.z-3);
  assert.ok(approach(ways,{x:0,y:1.2,z:vigil.z+SHRINE.z},door).z<vigil.z-13);
  const moon=buildPalace(5).prologue;
  assert.notEqual(chart(moon,{banks:'east'}).url,chart(moon,{banks:'north'}).url);
});

test('莲灯和棺桥接通后地图才变，静止时不重画，收桥恢复原图',()=>{
  for(const step of [1,4]){
    const {enter,use,tick,plan,ctx,cleanup}=open(step);
    const info=ctx.stage.exploration,original=info.mapImage=chart(plan);
    enter(0);use(0);
    if(step===1){use(0,1);enter(1);use(1);}
    tick(.69);assert.equal(info.mapImage,original);
    tick(3.36);const after=info.mapImage;
    assert.notEqual(after.url,original.url);
    tick(.66);assert.equal(after,info.mapImage);
    if(step===4){use(0);tick(2);assert.equal(info.mapImage.url,original.url);}
    cleanup();
  }
});

test('每处机关都能从可站立的一侧接近，分段清空接触体和交互',()=>{
  let n=0;
  for(let step=0;step<6;step++){
    const {plan,room,world,cleanup}=open(step);
    for(const [i,r] of plan.halls.entries()){
      for(const [j,item] of room(i).works.items.entries()){
        const device=DEVICES[r.setting][j], {x,z}=item.position;
        const y=floorAt(r,z,x);
        assert.ok(Math.abs(item.position.y-y-.91)<.5);
        const free=[];
        for(let a=0;a<12;a++){
          const u=x+1.42*Math.cos(a*Math.PI/6),v=z+1.42*Math.sin(a*Math.PI/6);
          if(!world.overlapsBody(u,y+.019,v,.35,1.8)&&Math.abs(world.groundHeight(u,v,y+.123,.33)-y)<.23)free.push(a);
        }
        assert.ok(free.length>=3,device.title+' · 站位过窄');
        n++;
      }
    }
    cleanup();
  }
  assert.equal(n,19);
});

test('双灯在同一段内跨房生效，莲台离地后才升阶，角色可以直接登顶且奖励仅一次',()=>{
  const {p,room,enter,tick,use,stand,world,chests,walk,ctx,cleanup}=open(1);
  enter(0);
  const first=stand(0);ctx.game.state='paused';first.onInteract();
  ctx.game.state='playing';p.alive=false;first.onInteract();p.alive=true;
  assert.equal(p.shield,0);
  use(0);first.onInteract();assert.equal(p.shield,26);
  use(0,1);assert.equal(p.shield,52);
  enter(1);
  const lamp=room(1).group.getObjectByName('莲灯');
  assert.equal(lamp.position.y,0);
  assert.equal(world.overlapsBody(0,.001,-20,.35,1.8).tag,'守灯莲台');
  const seal=use(1);tick(1.38);
  assert.ok(lamp.position.y>4);assert.equal(world.groundHeight(0,-22,2),0);
  assert.equal(world.overlapsBody(0,.001,-20,.35,1.8),null);
  tick(2.2);
  p.position.set(0,0,-16.38);walk(0,-.154);
  assert.ok(p.position.y>=1.999&&p.position.z< -24);
  assert.equal(world.boxes.filter(b=>b.tag==='机关踏步').length,10);
  seal.onInteract();tick(.4);assert.equal(chests.length,1);
  cleanup();
});

test('单灯不解封，莲印仍能震慑。铸钱和煨药互斥，同帧连按也不能重复领',()=>{
  const {p,ctx,room,enter,use,mob,statuses,chests,tick,world,cleanup}=open(1);
  enter(0);use(0);
  enter(1);const e=mob(1,-12);use(1);
  assert.ok(statuses.some(a=>a[0]===e&&a[1]==='stun'));
  tick(3.4);assert.equal(world.overlapsBody(0,.001,-20,.35,1.8).tag,'守灯莲台');
  enter(2);const left=room(2).works.items[0],right=use(2,1);
  left.onInteract();right.onInteract();
  assert.equal(p.hp,1);assert.equal(chests.length,1);assert.equal(ctx.ammo,1);
  assert.ok(room(2).works.items.every(e=>!e.enabled));
  cleanup();
});

test('铜铃改变本室守卫和后续增援的目标，铃止震晕，隔室、首领、不可选目标不受影响',()=>{
  const {enter,use,mob,statuses,tick,cleanup}=open(2);
  enter(1);const beast=mob(-13,-20),distant=mob(3,-24);
  const excluded=[mob(-3,21),mob(-4,-14,{isBoss:true}),mob(-4,-14,{untargetable:true})];
  const bell=use(1);const reinforcement=mob(-13,-19);tick(.46);
  assert.ok(beast.lure.alive);assert.equal(reinforcement.lure,beast.lure);
  assert.equal(beast.lure.position.x,DEVICES.bell[0].x);
  assert.ok(distant.lure.alive);assert.ok(!excluded.some(e=>e.lure));
  tick(4.55);assert.equal(beast.lure.alive,false);
  assert.deepEqual(statuses.map(a=>a[0]),[beast,reinforcement]);assert.ok(beast.impulse.length()>0);
  assert.equal(bell.enabled,false);tick(6.1);assert.ok(bell.enabled);
  use(1);assert.equal(beast.lure.alive,true);
  cleanup();assert.equal(beast.lure.alive,false);
});

test('铃声四拍加一次震荡，低帧率也不错拍，离开房间停止',()=>{
  for(const [i,sound,fps] of [[0,'chime',13],[1,'bell',61]]){
    const {enter,use,mob,tick,cleanup}=open(2);
    const works=enter(i),beats=[];
    const enemy=mob(-6,i?-11:22,{untargetable:true});
    works.bed={bronzeAt(id){beats.push(id);return true;}};
    use(i);tick(2,fps);assert.deepEqual(beats,[]);assert.equal(enemy.lure,undefined);
    enemy.untargetable=false;tick(.08,fps);
    assert.ok(enemy.lure.alive);assert.equal(enemy.time,4.8);
    tick(4.35,fps);assert.deepEqual(beats,Array(4).fill(sound));
    tick(.6,fps);assert.deepEqual(beats,[sound,sound,sound,sound,'strike']);
    tick(7,fps);use(i);enter(i?0:1);tick(5,fps);
    assert.equal(beats.length,6);
    cleanup();
  }
});

test('落闸真实退水，移速、冲击和轮转与水位同步，藏卷两拓可换一次藏金',()=>{
  const {ctx,room,p,enter,tick,use,mob,statuses,modifiers,chests,cleanup}=open(3);
  enter(0);
  const submerged=mob(1,24),bird=mob(1,24,{flying:true});
  p.position.set(0,0,22);tick(.43);
  assert.equal(modifiers.size,1);assert.ok(statuses.some(a=>a[0]===submerged&&a[1]==='slow'));
  assert.ok(!statuses.some(a=>a[0]===bird));
  use(0);assert.equal(modifiers.size,0);
  assert.ok(statuses.some(a=>a[0]===submerged&&a[1]==='stun'));
  assert.ok(submerged.impulse.z<0);
  const water=room(0).group.getObjectByName('水位'),wheel=room(0).group.getObjectByName('手轮');
  tick(.86);const halfway=water.position.y;
  assert.ok(halfway<-.14&&halfway>-.4);
  ctx.stage.exploration.encounters[0].phase='cleared';tick(1.15);
  assert.ok(water.position.y<-.52&&room(0).after.value<2.2);
  assert.ok(wheel.quaternion.angleTo(new T.Quaternion())>.3);
  p.position.set(0,0,22);tick(.41);assert.equal(modifiers.size,0);
  enter(2);use(2,1);assert.equal(chests.length,0);
  use(2);assert.equal(chests.length,1);
  cleanup();
});

test('碧火台升阶跨帧托起边沿玩家和敌人，低帧率也不穿入，侧路一直开放',()=>{
  const {p,enter,tick,use,world,mob,walk,cleanup}=open(3);
  enter(1);
  assert.equal(world.groundHeight(0,-22.9,3),0);
  use(1);const e=mob(.51,-21.32);
  p.position.set(-2.11,0,-22.59);
  assert.equal(world.overlapsBody(p.position.x,.003,p.position.z,p.radius,p.height),null);
  for(let j=0;j<23;j++){
    tick(.09,12);
    for(const a of [p,e])assert.equal(world.overlapsBody(a.position.x,a.position.y+.003,a.position.z,a.radius,a.height),null);
  }
  assert.ok(p.position.y>=2&&e.position.y>=1.4);
  p.position.set(0,0,-16.34);walk(0,-.174);
  assert.ok(p.position.y>=1.999&&p.position.z< -24);
  cleanup();
});

test('棺桥落下可在盖上走，阻挡视线和通行，收回后恢复；受阻会回退',()=>{
  const {p,world,enter,tick,use,walk,room,cleanup}=open(4);
  enter(0);use(0);const z=22+BRIDGE.z;
  p.position.set(BRIDGE.x,0,z);tick(5.4);
  assert.equal(world.overlapsBody(BRIDGE.x,.001,z,.35,1.8),null);
  assert.equal(world.groundHeight(-5.7,16,2.1),0);
  assert.ok(Math.abs(room(0).group.getObjectByName('棺桥').position.y)<.01);
  use(0);tick(2.1);
  assert.ok(Math.abs(world.groundHeight(BRIDGE.x,z,2.75)-2.4)<.01);
  assert.equal(world.overlapsBody(BRIDGE.x,.001,z,.35,1.8).tag,'棺桥');
  const hit=world.raycast(new T.Vector3(.91,1.57,z),new T.Vector3(1,0,0),6);
  assert.ok(hit && hit.distance<4);
  p.position.set(BRIDGE.x,2.4,21.1);walk(0,-.136,38);
  assert.ok(p.position.z<z+1&&p.position.y>=2.399);
  walk(0,-.136,31);
  assert.ok(p.position.z<12&&p.position.y>=2.399);
  walk(.141,0,64);
  assert.ok(p.position.x>13.5&&p.position.y<.05);
  p.position.set(-.09,0,16);walk(-.13,0,51);
  assert.ok(p.position.x<-6.6&&p.position.y>=1.999);
  assert.ok(world.raycast(new T.Vector3(-6.5,3.15,16),new T.Vector3(-1,0,0),3));
  use(0);tick(2.15);assert.equal(world.overlapsBody(BRIDGE.x,.01,z,.35,1.8),null);
  assert.equal(world.groundHeight(-5.7,16,2.1),0);
  for(const d of [-1,1]){
    p.position.set(-6.92,0,16+8*d);walk(0,-d*.13,60);
    assert.ok(p.position.y>=1.99,'固定边梯可登高');
  }
  assert.ok(!world.raycast(new T.Vector3(.91,1.57,z),new T.Vector3(1,0,0),6));
  cleanup();
});

test('实体门盘挡住门后空间，门前传送点、回程点仍有完整的站立高度',()=>{
  for(const step of [0,1,3,4]){
    const {plan,world,cleanup}=open(step);
    for(const hall of plan.halls){
      if(hall.front)continue;
      const z=hall.z-hall.d*.5;
      const y=hall.raised?2.005:.005;
      assert.ok(world.overlapsBody(hall.x,y,z+.81,.35,1.8),hall.name);
      assert.ok(!world.overlapsBody(hall.x,y,z+2,.35,1.8),hall.name);
    }
    cleanup();
  }
});

test('渡灯越过亭栏才贴水，靠近落点时仅生成一份渡资',()=>{
  const {enter,room,tick,use,chests,cleanup}=open(0);
  enter(0,false);
  const existing=chests.length;
  use(0);
  const lamp=room(0).group.getObjectByName('引渡灯');
  tick(.78);
  assert.ok(lamp.position.x< -1.49&&lamp.position.y>0);
  tick(2.29);assert.ok(lamp.position.y<-.62);assert.equal(chests.length,existing);
  tick(1.1);assert.ok(!lamp.visible);assert.equal(chests.length,existing+1);
  assert.deepEqual(chests.at(-1)[0].toArray(),[7.77,0,-6.42]);
  tick(4.7);assert.equal(chests.length,existing+1);
  cleanup();
});

test('过门后同一盏双结灯飞到亭里，放飞时三声回应，重复交互无效',()=>{
  for(const fps of [9,60]){
    const {ctx,enter,stand,room,tick,cleanup}=open(5);
    const notes=[],sounds=[];
    ctx.ui.toast=t=>notes.push(t);
    ctx.audio.play=s=>sounds.push(s);
    tick(6,fps); // 停在祭台时，沙口的灯不会先行入座。
    const works=enter(2,false),lamp=room(2).group.getObjectByName('归灯'),offset=lamp.position;
    assert.ok(offset.x< -9&&offset.z>9&&!works.items[0].enabled);
    assert.equal(ctx.stage.exploration.palaceSignal.points[0],works.items[0].position);
    const checkPavilion=()=>{
      // 西柱相对灯座 x = -2.26。进出都要从两柱之间和梁下飞过。
      if(Math.abs(offset.x+2.26)<.47){
        assert.ok(Math.abs(offset.z-.97)<2.2);
        assert.ok(offset.y<2.13&&offset.y>-.06);
      }
    };
    for(let j=0;j<fps*3;j++){tick(1/fps,fps);checkPavilion();}
    assert.equal(offset.length(),0);
    const device=stand(2);
    assert.equal(device.enabled,true);
    assert.equal(ctx.run.flags['palace.farewell'],undefined);
    ctx.run.heroId='fox';
    const echo='palace.light.fox.echo';
    ctx.run.flags[echo]=fps===60?2:1;
    assert.equal(device.prompt().subtitle.includes('两灯相照'),fps===60);
    assert.equal(sounds.filter(s=>s==='pipa_snap').length,1);
    sounds.length=0;
    device.onInteract();device.onInteract();
    for(let j=0;j<fps*12;j++){tick(1/fps,fps);checkPavilion();}
    assert.equal(device.enabled,false);
    assert.equal(works.lamp,lamp);
    assert.ok(offset.x<=-10&&offset.y>7);
    assert.equal(notes.filter(t=>t.includes('爹，到岸了')).length,1);
    assert.equal(ctx.run.flags['palace.farewell'],1);
    assert.equal(ctx.run.flags[echo],fps===60?3:1);
    assert.deepEqual(sounds.filter(s=>s==='pipa_snap'||s==='pipa_chord'),['pipa_snap','pipa_snap','pipa_chord']);
    cleanup();
  }
});

test('守陵香只在阵内回盾，离阵、战斗结束、冷却与重启独立',()=>{
  const {ctx,p,enter,tick,use,mob,cleanup}=open(4);
  const z=enter(1).room.z+SHRINE.z;
  const e=mob(0,z);
  const tray=use(1);
  p.position.set(SHRINE.x,1.2,z);tick(1);
  assert.ok(p.shield>13&&p.shield<16&&e.impulse);
  const before=p.shield;p.position.set(0,0,-8);tick(.9);
  assert.equal(p.shield,before);assert.ok(!tray.enabled);
  tick(16);assert.ok(tray.enabled);
  use(1);ctx.stage.exploration.encounters[1].phase='cleared';tick(18);
  assert.ok(!tray.enabled);cleanup();
});

test('护阵每次焚香只能震开一次兽甲，须在阵内守候，按兽身前缘触发',()=>{
  const {p,enter,tick,use,mob,statuses,cleanup}=open(4);
  const works=enter(1);
  use(1);
  const z=SHRINE.z+works.room.z;
  const radius=1.53*1.25;
  const beast=mob(SHRINE.r+radius+.07,z,{def:{id:'tomb_beast'},radius,isElite:true});
  const struck=()=>statuses.filter(([e,id,,d])=>e===beast&&id==='stun'&&d===SHRINE.stun).length;
  tick(.23);assert.equal(struck(),0);
  p.position.set(0,0,-9);
  beast.position.x-=.15;
  tick(.24);assert.equal(struck(),0);
  p.position.set(0,1.2,z);
  tick(.04);assert.equal(struck(),1);
  beast.position.x+=1;tick(.44);
  beast.position.x-=1;tick(.4);assert.equal(struck(),1);
  assert.equal(works.hand.strikes.y,0);
  tick(16);
  use(1);assert.equal(struck(),2);
  tick(1);assert.equal(struck(),2);
  tick(8);assert.equal(works.hand.strikes.x,0);
  cleanup();
});
