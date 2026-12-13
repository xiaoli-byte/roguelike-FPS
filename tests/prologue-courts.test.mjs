import assert from 'node:assert/strict';
import test from 'node:test';
import {Vector3} from 'three';
import {buildPalace, CollisionWorld, fixture, PalaceView} from './prologue-fixture.mjs';

const {unityFights}=await import('../src/world/UnitySceneAdapter.ts');
const {WaveRunner}=await import('../src/world/WaveRunner.ts');
const {UnityNavMesh}=await import('../src/world/UnityNavMesh.ts');
const {registerEnemy,getEnemyDef}=await import('../src/enemies/Registry.ts');
const {SHRINE}=await import('../src/world/prologue/devices.ts');
const {registerCourtGuard}=await import('../src/enemies/palace/ClayGuard.ts');
registerCourtGuard();
for(const type of ['TombBeast','ScorpionArcher','MirageToad','SandWraith','JerboaBlade','FireRat','Qingniao','Apsara']){
  const defs=await import('../src/enemies/types/'+type+'.ts');
  for(const [key,def] of Object.entries(defs))if(key.endsWith('_DEF'))registerEnemy(def,()=>{throw Error('不实例化美术模型');});
}

function arena(step){
  const d=buildPalace(step),r=d.prologue.main[1],f=unityFights(d)[1],court=r.court;
  const {ctx}=fixture(),world=ctx.world=new CollisionWorld();
  for(const b of d.colliders)world.addBox(...b.min,...b.max,b.name);
  ctx.nav=new UnityNavMesh(ctx,d);
  const center=new Vector3(r.x,0,r.z);
  const region={center,site:f.site,anchors:f.anchors.map(a=>({...a,position:new Vector3(a.x,a.y,a.z)}))};
  const runner=new WaveRunner(ctx,{floorY:0,center,minX:-40,maxX:40,minZ:-52,maxZ:56,spawnPoints:[]},[],0,center,()=>{},region);
  return {d,r,ctx,f,court,world,runner,region};
}

test('按怪物定义和精英倍率检查每一波。窄室没有大型地面单位，冲锋兽每波至多一只',()=>{
  const beasts=[];
  let count=0;
  for(const step of [1,2,3,4]){
    const d=buildPalace(step);
    for(const [i,f] of unityFights(d).entries()){
      const r=d.prologue.halls[i];
      assert.deepEqual(f.site.largeGround,r.court??null);
      for(const w of f.plans){
        let charging=0;
        for(const e of w.entries){
          const def=getEnemyDef(e.enemyId);
          assert.ok(def,e.enemyId);
          count+=e.count;
          const radius=def.radius*(def.scale??1)*(e.elite?1.25:1);
          if(!def.flying && (radius>=1||def.charger))assert.ok(r.court,r.name+' · '+def.name);
          if(!def.charger)continue;
          assert.ok(e.minPlayerDistance>=12 && w.triggerRemaining===0);
          charging+=e.count;
          beasts.push([r.setting,e.elite]);
        }
        assert.ok(charging<=1);
      }
    }
  }
  assert.equal(count,110);
  assert.deepEqual(beasts,[['bell',false],['bell',false],['vigil',true]]);
});

for(const step of [2,4]){
  const {d,r,ctx,court:c,world,runner,region}=arena(step);
  const def=getEnemyDef('tomb_beast'),scale=def.scale*(step===4?1.25:1),radius=def.radius*scale;
  const beast={id:def.id,placement:def.placement,elite:step===4,minDist:12,maxDist:54,lane:3,blockedSince:-1,mode:'appear'};
  test(r.name+' · 验证实际净空、连续二十米冲锋、转身余量和左右绕行',()=>{
    assert.ok(r.height>=15 && c.w>=32 && c.d>=24);
    for(const b of d.colliders){
      if(b.max[1]<=0||b.min[1]>6)continue;
      assert.ok(b.min[0]>=c.x+c.w/2 || b.max[0]<=c.x-c.w/2 ||
        b.min[2]>=c.z+c.d/2 || b.max[2]<=c.z-c.d/2,JSON.stringify(b));
    }
    for(const z of [c.z-7,c.z,c.z+7]){
      const p=new Vector3(c.x-10,.0001,z);
      for(let i=0;i<80;i++){
        const a=world.moveBody(p,radius*.85,def.height*scale,new Vector3(.25,-.003,0),true,.55);
        assert.ok(a.onGround&&!a.hitWall&&p.y<.01);
        for(const side of [-1,1])assert.ok(!world.overlapsBody(p.x,p.y,p.z+side*4,.35,1.8));
      }
      assert.ok(Math.abs(p.x-c.x-10)<.01);
    }
  });
  test(r.name+' · 实际导航吸附及备用站位均须留出兽身，门口、平台、玩家贴近时不强刷',()=>{
    const places=region.anchors.filter(a=>a.lane===3);
    assert.ok(places.length>=4);
    for(const [x,y,z] of [[0,0,-8],[0,0,r.z],[0,2,r.z-17],[-16,0,r.z+6],[16,0,r.z+6],
      ...places.map(a=>a.position.toArray())]){
      const p=ctx.player.position.set(x,y,z);
      const result=runner.pickPoint(beast,20);
      assert.ok(result,JSON.stringify(p));
      const q=result.point;
      assert.ok(Math.hypot(q.x-x,q.z-z)>=12);
      assert.ok(Math.abs(q.x-c.x)+radius+1.54<c.w/2 && Math.abs(q.z-c.z)+radius+1.54<c.d/2);
      assert.ok(q.y<.01&&!world.overlapsBody(q.x,q.y,q.z,radius+.15,def.height*scale));
    }
    ctx.player.position.set(0,0,-8);
    const saved=region.anchors;
    region.anchors=[new Vector3(0,0,0),new Vector3(0,2,r.z-17),new Vector3(0,0,c.z-c.d/2+.5)]
      .map(position=>({position,lane:3,role:'any',spread:0}));
    assert.equal(runner.pickPoint(beast,40),null);
    region.anchors=saved;
  });
  test(r.name+' · 人进场才关门，追击止于大殿，清场放行并回收碰撞',()=>{
    const n=world.boxes.length,view=new PalaceView(ctx,d.prologue);
    const states=ctx.stage.exploration.encounters=[{phase:'cleared'},{phase:'active'}];
    ctx.player.position.set(0,0,1);
    view.update(1.3,1.3);
    assert.ok(!view.courtLock);
    ctx.player.position.set(0,0,-8);
    view.update(.1,1.4);
    assert.ok(view.courtDoor.visible&&view.courtLock);
    assert.ok(world.overlapsBody(0,.0001,-2,radius*.85,def.height*scale));
    ctx.player.position.set(0,0,12);
    view.update(.1,1.5);
    assert.ok(!view.courtDoor.visible&&!view.courtLock);
    assert.ok(!world.overlapsBody(0,.0001,-2,.35,1.8));
    ctx.player.position.set(0,0,-8);
    view.update(.1,1.6);
    assert.ok(view.courtDoor.visible&&view.courtLock);
    states[1].phase='cleared';
    view.update(.1,1.7);
    assert.ok(!view.courtDoor.visible&&!view.courtLock);
    assert.ok(!world.overlapsBody(0,.0001,-2,.35,1.8));
    view.dispose();
    assert.equal(world.boxes.length,n);
  });
  if(step===4)test('精英兽能从大殿沿宽阶抵达香阵中心，整圈青环都在平台上',()=>{
    const p=new Vector3(0,.0001,r.z+10),z=r.z+SHRINE.z;
    for(let i=0;i<100;i++){
      const a=world.moveBody(p,radius*.85,def.height*scale,new Vector3(0,-.004,-.2),true,.55);
      assert.ok(!a.hitWall && a.onGround);
    }
    assert.ok(Math.abs(p.z-z)<.01 && Math.abs(p.y-1.2)<.01);
    for(let i=0;i<48;i++){
      const a=Math.PI*i/24;
      const y=world.groundHeight(SHRINE.x+SHRINE.r*Math.sin(a),z+SHRINE.r*Math.cos(a),1.3);
      assert.equal(y,1.2);
    }
  });
}

test('四段地宫 · 入场时弩手可见、分散且够得着玩家，换到殿中与后方仍可布阵',async()=>{
  const {Rng}=await import('../src/core/Rng.ts');
  let bows=0,paired=0,count=0;
  for(const step of [1,2,3,4]){
    const d=buildPalace(step),{ctx}=fixture(),world=ctx.world=new CollisionWorld();
    for(const b of d.colliders)world.addBox(...b.min,...b.max,b.name);
    ctx.nav=new UnityNavMesh(ctx,d);
    ctx.rng=new Rng(437);
    ctx.run.difficulty=1;
    ctx.player.yaw=0;
    ctx.enemies={list:[],aliveCount:()=>0};
    for(const [i,f] of unityFights(d).entries()){
      const hall=d.prologue.halls[i],center=new Vector3(hall.x,f.site.y,hall.z);
      const anchors=f.anchors.map(a=>({...a,position:new Vector3(a.x,a.y,a.z)}));
      const region={center,site:f.site,anchors};
      const arena={openTerrain:true,floorY:0,center,minX:-88,maxX:88,minZ:-63,maxZ:63,spawnPoints:[],spawnAnchors:anchors};
      for(const at of [1,0,-1]){
        const p=ctx.player.position.set(hall.x,0,hall.z+at*(hall.d/2-4));
        const ground=world.groundHeight(p.x,p.z,4);
        if(Number.isFinite(ground))p.y=ground;
        for(const plan of f.plans){
          const runner=new WaveRunner(ctx,arena,[plan],0,center,()=>{},region);
          runner.startWave(0);
          const positions=[];
          for(const m of runner.pending){
            const label=hall.name+' · '+m.id+' · '+at;
            if(at===1)count++;
            assert.ok(m.pos,label+' 没有刷怪点');
            if(m.id==='clay_bulwark')assert.ok(hall.court,label+' 需要开阔大殿');
            if(m.id!=='clay_archer'||at!==1)continue;
            const def=getEnemyDef(m.id),[near,,reach]=def.standoff;
            const dist=Math.hypot(p.x-m.pos.x,p.z-m.pos.z);
            assert.ok(dist>=near&&dist<=reach,label+' '+dist+' 米');
            const from=m.pos.clone();
            from.y+=def.height*def.scale*.75;
            assert.ok(!world.segmentBlocked(from,p.clone().add(new Vector3(0,1.15,0))),label+' 视线被挡');
            for(const other of positions){
              assert.ok(m.pos.distanceTo(other)>4.5,label+' 两名弩手不应挤在一起');
              paired++;
            }
            positions.push(m.pos);
            bows++;
          }
        }
      }
    }
  }
  assert.equal(count,110);
  assert.ok(bows>=12&&paired>=4);
});
