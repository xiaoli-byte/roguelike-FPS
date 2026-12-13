// 使用游戏里的建模、交互、可见性和资源释放逻辑。WebGL、字图和真实键盘输入见 scripts/web/prologue-smoke.mjs。
import assert from 'node:assert/strict';
import test from 'node:test';
import * as T from 'three';
import {buildPalace,planPalace,relicPlace,TITLES,MEMORIES,reading,palaceMix,PalaceView,trail,caravan,fixture} from './prologue-fixture.mjs';

test('渡灯记 · 十四处案面各有一则记录，正面有实际落脚点，主线无须进入秘室',()=>{
  const found=[],main=[];
  for(let step=0;step<TITLES.length;step++){
    const {prologue:p,navigation,colliders}=buildPalace(step);
    for(const r of p.halls){
      const desk=relicPlace(r);
      assert.ok(p.pieces.some(q=>q.kind==='relic'&&q.x===desk.x&&q.z===desk.z));
      const pos=[desk.x,desk.y,desk.z+1.75];
      const [x,y,z]=pos;
      assert.ok(navigation.vertices.some(([u,v,w])=>Math.hypot(u-x,v-y,w-z)<.81),r.name+' · 无导航');
      const blocked=colliders.filter(({min,max})=>min[0]<x+.35 && max[0]>x-.35 && min[2]<z+.35 && max[2]>z-.35 &&
        min[1]<y+1.72 && max[1]>y+.045);
      assert.deepEqual(blocked.map(b=>b.name),[],r.name+' · 无法靠近纸鹤');
      found.push(r.setting);
      if(r!==p.vault)main.push(r.setting);
      assert.ok(MEMORIES[r.setting].every(t=>t.trim().length && t.length<=32),r.name);
    }
  }
  assert.equal(found.length,14);
  assert.deepEqual(new Set(found),new Set(Object.keys(MEMORIES)));
  assert.equal(new Set(found.map(k=>MEMORIES[k][0])).size,14);
  assert.deepEqual(main,['ferry','wick','tree','pen','bell','sluice','jade','coffins','vigil','inn','moon','pass']);
});

test('渡灯记 · 无效状态和战斗禁读，失焦、离开、再按一次均能收起，重读只保留一次印记',()=>{
  const {ctx,items,flashes}=fixture();
  const entry=reading(ctx,planPalace(0).halls[0]),item=entry.item;
  assert.ok(items.has(item));
  item.onInteract();
  entry.update(true);
  ctx.player.alive=false;item.onInteract();
  ctx.player.alive=true;ctx.game.state='paused';item.onInteract();
  assert.equal(entry.wasRead(),false);
  ctx.game.state='playing';ctx.interact.current=item;
  item.onInteract();entry.update(true);
  assert.deepEqual(item.prompt().lines,MEMORIES.ferry.slice(1));
  assert.equal(item.prompt().reading,true);
  ctx.interact.current=undefined;entry.update(true);
  assert.match(item.prompt().title,/^重读/);
  ctx.interact.current=item;
  item.onInteract();entry.update(false);
  assert.equal(item.prompt().lines,undefined);
  entry.update(true);item.onInteract();item.onInteract();
  assert.equal(item.prompt().lines,undefined);
  assert.equal(flashes.length,1);
  entry.dispose();
  assert.equal(items.size,0);
  assert.deepEqual(ctx.run.flags,{'palace.read.ferry':1});
});

function walk(view,x,z,south=false,dt=.9){
  const {ctx}=view;
  ctx.player.position.set(x,0,z);
  ctx.camera.position.set(x,1.6,z);
  ctx.camera.lookAt(x,1.6,z+(south?1:-1));
  view.update(dt,2.75);
}
function verifyRoom(room,events){
  const m=room.group.children[0],geom=m.geometry;
  const {position,normal,ink}=geom.attributes;
  assert.ok(position.count>0 && position.count%3===0);
  assert.equal(normal.count,position.count);
  assert.equal(ink.count,position.count);
  assert.ok(position.array.every(Number.isFinite)&&normal.array.every(Number.isFinite),room.hall.name);
  assert.deepEqual(m.position.toArray(),[room.hall.x,0,room.hall.z]);
  const modes=new Set();
  for(let i=3;i<ink.array.length;i+=4)modes.add(ink.array[i]);
  assert.ok(modes.has(12),room.hall.name+' · 纸鹤缺失');
  if(['tree','jade','workshop','archive'].includes(room.hall.setting)){
    for(let j=0;j<13;j++)assert.ok(modes.has(87+j),room.hall.name+' · 门心或锁叶缺失');
  }
  const lights=new Set([...modes].filter(n=>n>=201).map(n=>Math.floor((n-201)/2)));
  if(room.hall.setting==='pass'){
    assert.deepEqual(lights,new Set(Array.from({length:12},(_,i)=>i)));
    // 灯群只画十二人。双结灯是可交互部件，不能在沙口再复制一盏。
    assert.equal(m.children.filter(o=>o.name==='归灯').length,1);
  }
  else if(room.hall.setting==='moon')assert.deepEqual(lights,new Set([13]));
  else assert.equal(lights.size,0);
  assert.equal(m.material.uniforms.readAmount,room.read);
  const floor=m.material.uniforms.groundPaint.value;
  assert.ok(floor.image.width<=512);
  floor.addEventListener('dispose',()=>events.push(room.hall.setting));
  assert.ok(position.count/3<=155000,room.hall.name+' · 主网格超出预算');
  return position.count/3;
}

for(const [n,title] of TITLES.entries())test('照夜地宫 · '+title+' · 场景构件、石门可见性、秘室与卸载',()=>{
  const {ctx,items,locks}=fixture(),p=planPalace(n),events=[];
  const v=new PalaceView(ctx,p),info=ctx.stage.exploration;
  ctx.scene.add(v.group);
  const [a,b,h]=v.rooms;
  let triangles=0;
  for(const room of v.rooms)triangles+=verifyRoom(room,events);
  assert.ok(triangles<=320000,'单段主网格超出预算');
  walk(v,0,p.main[0].z+9);
  assert.ok(a.group.visible);
  if(n===0){
    assert.ok(a.note.item.enabled);
    assert.equal(info.unreadCrane,a.note.item.position);
    ctx.interact.current=a.note.item;
    a.note.item.onInteract();
    walk(v,0,13);
    assert.equal(a.read.value,1);
    assert.equal(a.glint.visible,false);
    assert.equal(info.unreadCrane,undefined);
  } else if(p.sand) {
    assert.ok(!b.note.item.enabled && !h.note.item.enabled);
    info.phase='battle';
    walk(v,0,19);
    assert.equal(locks.size,1);
    assert.ok(v.rooms.every(r=>!r.note.item.enabled));
    info.phase='cleared';v.openExit({});
    walk(v,0,-18);
    assert.ok(b.note.item.enabled && b.after.value>0);
    assert.equal(h.after.value,0);
    v.main.item.onInteract();walk(v,112,21);
    assert.ok(h.after.value>0 && h.note.item.enabled);
    assert.ok(!a.note.item.enabled && !b.note.item.enabled);
    assert.equal(v.palace.visible,false);
    assert.equal(v.desert.visible,true);
    assert.equal(info.unreadCrane,h.note.item.position);
    assert.ok(h.gate.w>0);
  } else {
    const barriers=()=>[...locks].map(box=>box[6]).sort();
    const moving=n===4?['棺桥']:p.vault?['裂隙封石']:[];
    assert.deepEqual(barriers(),[...moving,'地宫石门'].sort());
    assert.equal(b.group.visible,false);
    info.encounters=p.halls.map(()=>({phase:'idle'}));
    info.encounters[0].phase='cleared';
    walk(v,0,17);walk(v,0,15);
    assert.deepEqual(barriers(),moving);
    assert.ok(a.note.item.enabled && b.group.visible);
    walk(v,0,-7);
    assert.equal(a.group.visible,false);
    walk(v,0,-7,true);
    assert.ok(a.group.visible);
    if(p.vault) {
      assert.equal(h.group.visible,false);
      assert.ok(!v.branch);
      const plug=[...locks].find(b=>b[6]==='裂隙封石');
      plug.onHit(12);
      walk(v,-5,23);
      assert.ok(v.seal.broken && v.branch.item.enabled);
      assert.ok(!locks.has(plug));
      v.branch.item.onInteract();
      walk(v,52,9);
      assert.ok(h.group.visible&&!a.group.visible&&!b.group.visible);
      assert.equal(info.title,h.hall.name);
      assert.equal(h.note.item.enabled,false);
      info.encounters[2].phase='cleared';walk(v,52,-5);
      assert.equal(h.note.item.enabled,true);
      v.back.item.onInteract();walk(v,0,15);
      assert.equal(h.note.item.enabled,false);
    }
    info.encounters[1].phase='active';walk(v,0,-9);
    assert.ok(v.rooms.every(r=>!r.note.item.enabled));
    assert.equal(info.unreadCrane,undefined);
    assert.equal(b.gate.w,0);
    info.encounters[1].phase='cleared';walk(v,0,-16);
    assert.ok(b.note.item.enabled && v.main.item.enabled);
    assert.equal(info.unreadCrane,b.note.item.position);
    assert.equal(b.gate.w,1);
  }
  v.dispose();
  assert.deepEqual(events.sort(),p.halls.map(r=>r.setting).sort());
  assert.equal(items.size,0);
  assert.equal(locks.size,0);
  assert.equal(ctx.scene.children.length,0);
  assert.equal(ctx.scene.fog,null);
});

test('近场音效 · 瀑布随转身换侧，清场后响铃，跨房不会残留水声，战斗降低环境音',()=>{
  const p={},ferry=planPalace(0).main[0],bell=planPalace(2).main[1],pass=planPalace(5).sand;
  palaceMix(p,ferry,{x:0,z:1},1,0,0,false);
  const {roarPan,volume}=p;
  assert.ok(p.roar>0 && roarPan>0 && p.lapPan<0);
  palaceMix(p,ferry,{x:0,z:1},-1,0,0,false);
  assert.equal(p.roarPan,-roarPan);
  const place={x:-18.88,z:bell.z+6};
  palaceMix(p,bell,place,1,0,0,true);
  assert.ok(p.volume<volume && p.chime===0 && p.roar===0 && p.lap===0);
  palaceMix(p,bell,place,1,0,2,false);
  assert.ok(p.chime>0);
  palaceMix(p,pass,pass,1,0,12,false);
  assert.ok(p.wind>0 && p.chime===0 && p.roof===0);
  const wheel=planPalace(3).main[0],near={x:8,z:wheel.z-8.4};
  palaceMix(p,wheel,near,1,0,0,false);
  const running=p.stream;
  assert.ok(p.roar>0);
  palaceMix(p,wheel,near,1,0,3,false);
  assert.ok(p.roar===0 && p.drip>0 && p.stream<running/5);
});

test('脚下反馈 · 栈桥和跳跃不留波纹，传送不连线，沙印复用并随时间消退',()=>{
  for(const water of [true,false]){
    const g=new T.Group(),step=trail(g,water),m=g.children[0],geo=m.geometry;
    const pos=new T.Vector3(-3,.126,9);
    step(.1,pos);
    step(.1,pos.set(-3,.126,7));
    step(.1,pos.set(-3,1.24,6));
    step(.1,pos.set(7,0,2));
    assert.equal(geo.instanceCount,0);
    for(let j=1;j<45;j++)step(.1,pos.set(7,0,2-j*.93));
    assert.equal(geo.instanceCount,water?10:30);
    assert.equal(m.visible,true);
    assert.ok(geo.attributes.stamp.array.every(Number.isFinite));
    step(12,pos);
    assert.equal(m.visible,false);
    m.geometry.dispose();m.material.dispose();
  }
});

test('沙脊 · 四头骆驼的着地脚不滑动，缰绳双端有权重，停步后不从起点重复出现',()=>{
  const g=new T.Group(),tick=caravan(g,planPalace(5).sand),m=g.children[0];
  const bones=m.skeleton.bones;
  assert.ok(m.isSkinnedMesh && g.children.length===1);
  const legs=bones.filter(b=>b.parent===m);
  assert.equal(legs.length,4);
  const weights=m.geometry.attributes.skinWeight;
  assert.ok(weights.array.every(Number.isFinite));
  let links=0;
  for(let i=0;i<weights.count;i++){
    assert.ok(Math.abs(weights.getX(i)+weights.getY(i)-1)<.00001);
    if(weights.getY(i)>.1 && weights.getY(i)<.9)links++;
  }
  assert.ok(links>50);
  const feet=legs.flatMap(root=>root.children.filter(o=>o.children.length).map(b=>b.children[0].children[0]));
  assert.equal(feet.length,16);
  function sample(time){
    tick(time);
    g.updateMatrixWorld(true);
    return feet.map(b=>b.getWorldPosition(new T.Vector3()));
  }
  const standing=sample(15),travelled=legs[0].position.x;
  assert.ok(travelled>5);
  sample(270);
  assert.equal(legs[0].position.x,travelled);
  let prev=sample(0),planted=0,raised=0;
  for(let j=1;j<=360;j++){
    const now=sample(j/30);
    for(const [i,p] of now.entries()){
      const floor=standing[i].y;
      assert.ok(p.y>=floor-.001);
      if(p.y>floor+.04)raised++;
      if(j<290 && Math.abs(p.y-floor)<.000001 && Math.abs(prev[i].y-floor)<.000001){
        assert.ok(Math.abs(prev[i].x-p.x)<.00001);
        planted++;
      }
    }
    prev=now;
  }
  assert.ok(planted>1500 && raised>800);
  m.geometry.dispose();m.material.dispose();m.skeleton.dispose();
});
