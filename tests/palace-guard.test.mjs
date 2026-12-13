import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {Vector3 as V,Group} from 'three';
import {fixture,CollisionWorld,noop} from './prologue-fixture.mjs';

const {Rng}=await import('../src/core/Rng.ts');
const {TaskRunner}=await import('../src/core/Tasks.ts');
const {ProjectileSystem}=await import('../src/combat/Projectiles.ts');
const {attackDirector}=await import('../src/enemies/AttackTokens.ts');
const {ClayGuard,COURT_GUARD}=await import('../src/enemies/palace/ClayGuard.ts');
const {CodexCatalog,describeEnemy}=await import('../src/ui/codex/Codex.ts');
const {equip}=await import('../src/enemies/palace/Regalia.ts');
const {previewMove,replayLength}=await import('../src/ui/codex/ClayGallery.ts');
const {clayPortrait,pose}=await import('../src/enemies/palace/ClayPose.ts');
const {applyBindPose,HUMANOID_JOINTS}=await import('../src/assets/HumanoidBind.ts');

test('地宫四俑 · 渲染骨架、三角面预算、发布文件与游戏清单一致',()=>{
  const root=new URL('../',import.meta.url);
  const read=(base,name)=>readFileSync(new URL(name,base));
  const hash=data=>createHash('sha256').update(data).digest('hex');
  function mesh(bytes){
    assert.equal(bytes.toString('ascii',0,4),'glTF');
    assert.equal(bytes.readUInt32LE(8),bytes.length);
    const doc=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)));
    assert.equal(doc.meshes.length,1);
    assert.equal(doc.meshes[0].primitives.length,1);
    const p=doc.meshes[0].primitives[0];
    assert.equal(p.mode??4,4);
    return {doc,triangles:doc.accessors[p.indices].count/3};
  }
  const {assets}=JSON.parse(read(root,'public/assets/manifest.json'));
  const entries=Object.values(assets).filter(e=>e.bind?.source==='enemy'&&e.bind.id.startsWith('clay_'));
  assert.deepEqual(entries.map(e=>e.bind.id).sort(),Object.keys(COURT_GUARD).sort());
  for(const entry of entries){
    const rig=equip(entry.bind.id);
    const game=read(root,'public/'+entry.url);
    assert.equal(hash(game),entry.sha256);
    const {doc,triangles}=mesh(game);
    assert.ok(triangles<=(entry.bind.id==='clay_bulwark'?2400:1850));
    assert.equal(doc.materials.length,1);
    const bones=doc.skins[0].joints.map(j=>doc.nodes[j].name);
    assert.deepEqual(bones.sort(),[...HUMANOID_JOINTS,...Object.keys(rig.bindExtras)].sort());
    assert.ok(Math.abs(entry.bounds.min[1])<.001);
  }
});

test('地宫四俑 · 行走支撑脚贴地，持物合指，恢复空手姿态时脚踝和手指复位',()=>{
  const v=new V();
  for(const kind in COURT_GUARD){
    const rig=equip(kind);
    for(let frame=0;frame<48;frame++){
      pose(rig,kind,{age:1.5,phase:frame*Math.PI/24,gait:.576,raise:0,strike:0,reset:0,
        flinch:0,stagger:0,pitch:0,broken:false});
      const bottom=Math.min(...[rig.footL,rig.footR].map(o=>o.localToWorld(v.set(0,-.13,0)).y));
      assert.ok(Math.abs(bottom)<1e-5,kind+' 脚底高度 '+bottom);
      assert.ok(rig.right.knuckles.rotation.x<-.8);
    }
    applyBindPose(rig);
    for(const {joint,rest} of Object.values(rig.bindExtras)){
      assert.deepEqual(joint.position,rest);
      assert.equal(joint.quaternion.w,1);
    }
  }
});

function duel(t,id,d,fps=60) {
  attackDirector.reset();
  const {ctx}=fixture();
  const hits=[],shots=[],motion=[],tells=[];
  const tell=(what,at)=>{
    const rec={what,at:at.clone(),done:false};
    tells.push(rec);
    return ()=>{rec.done=true;};
  };
  Object.assign(ctx,{
    settings:{quality:'high'},rng:new Rng(301),tasks:new TaskRunner(),stageGroup:new Group(),
    world:new CollisionWorld(),time:{now:0,dt:1/fps},events:{on:noop,emit:noop},
    nav:{randomWalkable:()=>false,platformAt:()=>false,isWalkable:()=>true,findPath:()=>false,nearestWalkable:(p,out)=>out.copy(p)},
    enemies:{list:[],spawn:()=>null,queryRadius:()=>[]},
    combat:{addOutgoingModifier:()=>noop,damagePlayer(amount,element){hits.push({amount,element,time:ctx.time.now});return amount;}},
    fx:{...ctx.fx,groundWarning:at=>tell('ring',at),beam:(_,at)=>tell('beam',at),
      tracer:noop,shake:noop,impact:noop,explosion:noop,spawnEffect:noop},
  });
  ctx.stage.arena={floorY:0,center:new V(),minX:-100,maxX:100,minZ:-100,maxZ:100};
  ctx.run.chapter=0;
  ctx.world.addBox(-100,-1,-100,100,0,100,'ground');
  Object.assign(ctx.player,{radius:.388,height:1.79,velocity:new V(),eye:new V(),invulnerableTime:0,
    hp:100,maxHp:100,shield:30,maxShield:()=>60,armor:0,
    stats:{get:()=>6,hasSource:()=>false,add:noop,removeSource:noop},
    applyImpulse:force=>motion.push(force.clone())});
  const move=(x,z,y=0)=>{
    ctx.player.position.set(x,y,z);
    ctx.player.eye.set(x,y+1.61,z);
    ctx.camera.position.copy(ctx.player.eye);
  };
  move(0,d);
  const system=new ProjectileSystem(ctx);
  system.init();
  ctx.projectiles={spawn(spec){shots.push(spec);system.spawn(spec);}};
  const opts={position:new V(),prewarm:true};
  const e=typeof id==='string'?new ClayGuard(ctx,opts,id):new id(ctx,opts);
  e.init();ctx.enemies.list.push(e);
  e.age=2;e.cooldown=0;e.losTimer=0;e.settleLeft=0;
  const tick=(seconds,stop=()=>false)=>{
    for(let i=0;i<Math.ceil(seconds*fps);i++){
      ctx.time.now+=1/fps;
      e.update(1/fps);
      system.update(1/fps);ctx.tasks.update(1/fps);
      if(stop())return;
    }
  };
  t.after(()=>{e.dispose();system.clear();ctx.tasks.clear(true);attackDirector.reset();});
  return {ctx,e,hits,shots,tells,motion,tick,move,system};
}

test('地宫四俑 · 图鉴按在甬道、灯台、大殿遇见的顺序列在第一章之前，缩略图用同一套关节',()=>{
  const cat=new CodexCatalog({
    weapons:[],pets:[],scrolls:[],enemies:[{id:'jerboa_blade',name:'跳鼠刀兵'},...Object.values(COURT_GUARD).reverse()],
    rarityName:()=>'',rarityColor:()=>[],elementColor:()=>[],
  });
  assert.deepEqual(cat.of('enemy').map(e=>e.id),[...Object.keys(COURT_GUARD),'jerboa_blade']);
  for(const id in COURT_GUARD){
    const e=cat.find('enemy',id);
    assert.equal(e.chapter,0);assert.ok(describeEnemy(e).length>33);
    const root=clayPortrait(id);
    assert.ok(root.getObjectByName(id+'-head'));
    root.updateMatrixWorld();
    root.traverse(m=>assert.ok(m.matrixWorld.elements.every(Number.isFinite),id));
  }
});

for(const fps of [30,60,120]){
  test('弩手 · 43 米开火，实际弹道命中站立玩家，瞄线及时撤销 · '+fps,t=>{
    const {e,hits,shots,tells,tick}=duel(t,'clay_archer',43,fps);
    tick(3,()=>hits.length>0);
    assert.equal(shots.length,1);
    assert.equal(tells.length,1);
    assert.ok(tells[0].done);
    assert.equal(hits[0]?.amount,e.def.damage);
    assert.ok(hits[0].time>2 && hits[0].time<2.7);
  });

  test('投弹手 · 38 米投罐，警示与锁定位置对齐，余火按时熄灭 · '+fps,t=>{
    const {ctx,hits,tells,tick}=duel(t,'clay_hurler',38,fps);
    tick(3,()=>hits.length>0);
    assert.ok(tells[0].at.distanceTo(ctx.player.position)<.01);
    assert.ok(tells[0].done && hits[0]?.element==='fire');
    tick(3);
    assert.ok(hits.length>=4);
    const last=hits.at(-1).time;
    assert.ok(last-hits[0].time<=2.37);
  });
}

test('弩手 · 最后一次瞄准后横移能避开，不能拐弯追人',t=>{
  const {hits,shots,tells,tick,move}=duel(t,'clay_archer',30);
  tick(1,()=>tells.length>0);
  move(4,30);tick(2);
  assert.equal(shots.length,1);
  assert.equal(hits.length,0);
});

test('盾兵 · 盾面跟随姿态，额头和背后可打，打碎后永久失效',t=>{
  const {e,tick}=duel(t,'clay_bulwark',8);
  tick(.05);
  const front=new V(0,1.5,8),out={};
  const center=e.ward.center(new V());
  const aim=center.clone().sub(front).normalize();
  assert.ok(e.guarding&&e.raycastHit(front,aim,12,out)&&!out.headshot);
  const at=front.clone().addScaledVector(aim,out.distance);
  const face=e.hitZones.zoneAt(at);
  assert.ok(face?.facingPasses(aim));
  assert.ok(!face.facingPasses(aim.clone().negate()));
  assert.equal(e.ward.raycast(new V(0,1.5,-8),new V(0,0,1),12),-1);
  const head=e.getHeadCenter(new V()).sub(front).normalize();
  assert.ok(e.raycastHit(front,head,12,out)&&out.headshot);
  assert.equal(e.hitZones.zoneAt(front.clone().addScaledVector(head,out.distance),true),null);
  face.record(45,true);
  assert.ok(e.shieldBroken&&!e.guarding&&!e.rig.prop.visible);
  assert.ok(e.dazedRemaining>.94);
  tick(1.3);
  assert.equal(e.dazedRemaining,0);
  assert.equal(e.hitZones.zoneAt(at),null);
  assert.ok(!e.rig.prop.visible);
});

test('图鉴与实战共用的备用造型含光效与描边不超过 1500 个三角面，脚掌站稳',()=>{
  const pos=new V();
  for(const id in COURT_GUARD){
    const r=equip(id);
    let count=0;
    r.root.traverse(mesh=>{
      if(!mesh.isMesh)return;
      count+=(mesh.geometry.index?.count??mesh.geometry.attributes.position.count)/3;
    });
    assert.ok(count>0&&count<=1500,id+' 实际三角面 '+count);
    for(let t=0;t<replayLength;t+=1/30){
      previewMove(r,id,t);
      r.root.updateMatrixWorld(true);
      for(const foot of [r.footL,r.footR]){
        const y=foot.localToWorld(pos.set(0,-.13,0)).y;
        assert.ok(Math.abs(y)<.018,id+' 脚底 '+y+' t='+t);
        assert.ok(Math.abs(pos.set(0,1,0).transformDirection(foot.matrixWorld).y-1)<1e-5);
      }
      r.root.traverse(obj=>assert.ok(obj.matrixWorld.elements.every(Number.isFinite),obj.name));
    }
  }
});

test('盾缘的缺口和侧面不会把空处判作盾面',t=>{
  const {e,tick}=duel(t,'clay_bulwark',7);
  tick(.05);
  const hit=(x,y)=>{
    const org=e.rig.prop.localToWorld(new V(x,y,5));
    const dir=new V(0,0,-1).transformDirection(e.rig.prop.matrixWorld);
    return e.ward.raycast(org,dir,12)>=0;
  };
  assert.ok(hit(.41,.536)&&hit(-.41,.536));
  assert.ok(!hit(0,.536)&&!hit(.48,-.3)&&!hit(0,-.76));
  const side=new V(-1,0,0).transformDirection(e.rig.prop.matrixWorld);
  assert.ok(!e.ward.face.facingPasses(side));
});

test('弩手被爆头时撤回已锁定的预警射线',t=>{
  const {e,tick,shots,tells}=duel(t,'clay_archer',25);
  tick(1,()=>tells.length>0);
  assert.equal(tells[0]?.done,false);
  e.onHurt({dealt:10,request:{headshot:true},killed:false});
  assert.ok(tells[0].done&&e.dazedRemaining>.65);
  tick(1);
  assert.equal(shots.length,0);
});

test('招式回放与战斗握点一致，举盾和收势均不触地',()=>{
  const expected=new V(),actual=new V();
  const check=(hand,prop,x,y,z)=>{
    prop.localToWorld(expected.set(x,y,z));
    const error=hand.getWorldPosition(actual).distanceTo(expected);
    assert.ok(error<.006,hand.name+' 握点偏差 '+error);
  };
  for(const id in COURT_GUARD){
    const r=equip(id);
    for(let t=0;t<replayLength;t+=1/60){
      previewMove(r,id,t);
      r.root.updateMatrixWorld(true);
      if(id==='clay_archer'){
        check(r.handL,r.prop,.092,-.053,.216);
        check(r.handR,r.prop,0,-.067,-.062);
      }else if(id==='clay_bulwark'){
        check(r.handR,r.blade,0,0,0);
        check(r.handL,r.prop,.083,.083,-.086);
        const attr=r.prop.getObjectByName('clay-ward').geometry.attributes.position;
        for(let i=0;i<attr.count;i++)
          assert.ok(actual.fromBufferAttribute(attr,i).applyMatrix4(r.prop.matrixWorld).y>-.01,'盾底碰地 '+t);
      }else if(id==='clay_guard')check(r.handR,r.prop,0,0,0);
      else if(r.prop.visible)check(r.handR,r.prop,0,-.11,-.047);
    }
  }
});
