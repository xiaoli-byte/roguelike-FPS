import assert from 'node:assert/strict';
import test from 'node:test';
import {Vector3} from 'three';
import { buildPalace, CollisionWorld, fixture, PalaceView, planPalace } from './prologue-fixture.mjs';

test('守灯廊入口能同时望见两盏灯，靠近、点灯与熄光分别跟随实际交互',t=>{
  const {ctx}=fixture(),plan=planPalace(1),view=new PalaceView(ctx,plan);
  t.after(()=>view.dispose());
  const world=new CollisionWorld(),doc=buildPalace(1);
  for(const b of doc.colliders)world.addBox(...b.min,...b.max,b.name);
  ctx.enemies={list:[]};
  ctx.player.addShield=()=>26;
  ctx.stage.exploration.encounters=[{phase:'active'},{phase:'undiscovered'}];
  ctx.stage.exploration.phase='battle';
  const room=view.rooms[0],items=room.works.items;
  const {strikes,guides}=room.group.children[0].material.uniforms;
  const [left,right]=guides.value;
  const eye=new Vector3(...doc.spawn.position).setY(1.62);
  assert.equal(items.length,2);
  for(const item of items){
    const ray=item.position.clone().sub(eye);
    const distance=ray.length();
    const hit=world.raycast(eye,ray.normalize(),distance);
    assert.equal(hit?.box.tag,'device','从出生点应先看见灯');
    assert.ok(hit.point.distanceTo(item.position)<.7);
  }
  let time=0;
  function frame(at,focus){
    ctx.player.position.copy(at);
    ctx.camera.position.copy(at);
    ctx.interact.current=focus;
    view.update(1,++time);
  }
  frame(eye);
  assert.equal(strikes.value.w,0);
  assert.ok(left.w>.95&&right.w>.95);
  frame(items[0].position,items[0]);
  assert.ok(left.w>.95&&right.w<.45);
  for(const [i,item] of items.entries()){
    frame(item.position,item);
    assert.ok(item.enabled);
    item.onInteract();
    assert.equal(strikes.value.w,i+1);
    frame(item.position);
    assert.ok(!item.enabled&&guides.value[i].w<.01);
    if(!i)assert.ok(right.w>.95);
  }
  assert.ok(left.w<.01&&right.w<.01);
});

test('兽栏的交互光从战斗中的铃转到清场后的纸鹤和石门，读过的案面不再吸引视线',t=>{
  const {ctx}=fixture(),plan=planPalace(2),view=new PalaceView(ctx,plan);
  t.after(()=>view.dispose());
  const info=ctx.stage.exploration,[pen,court]=view.rooms;
  info.encounters=plan.halls.map(()=>({phase:'idle'}));
  const bell=pen.works.items[0],desk=pen.note.item;
  const {guides,passage}=pen.group.children[0].material.uniforms;
  const spot=guides.value[0],paper=guides.value[3];
  let time=0;
  function enter(room){
    ctx.player.position.set(room.hall.x,0,room.hall.z+9);
    ctx.camera.position.copy(ctx.player.position);
    ctx.camera.position.y+=1.6;
    view.update(1,time+=1);
  }
  enter(pen);
  assert.equal(spot.w,0);
  assert.equal(passage.value,0);
  info.encounters[0].phase='active';
  enter(pen);
  assert.ok(bell.enabled&&spot.w>.95);
  assert.equal(spot.x,bell.position.x);
  assert.equal(spot.z,bell.position.z);
  assert.equal(paper.w,0);
  assert.equal(passage.value,0);
  info.encounters[0].phase='cleared';
  enter(pen);enter(pen);
  assert.ok(!bell.enabled&&spot.w<.01);
  assert.ok(passage.value>.6);
  assert.ok(pen.glint.visible&&paper.w>.5);
  assert.equal(paper.x,desk.position.x);
  assert.equal(paper.z,desk.position.z);
  ctx.interact.current=desk;
  desk.onInteract();
  enter(pen);
  assert.ok(!pen.glint.visible&&paper.w<.01);
  assert.ok(desk.enabled);
  enter(court);
  assert.equal(passage.value,0);
  assert.ok(pen.guides.every(g=>g.w<.01));
});

test('北岸四盏渡灯升空时，流苏与灯身始终避开通往蓝门的中央通道',t=>{
  const {ctx}=fixture(),plan=planPalace(5),view=new PalaceView(ctx,plan);
  t.after(()=>view.dispose());
  const flare=view.court.flares[2],vertices=flare.geometry.attributes.position;
  const point=new Vector3();
  ctx.stage.exploration.phase='cleared';
  ctx.player.position.set(0,0,plan.main[1].z-11);
  for(let i=1;i<=24;i++){
    view.update(.45,i*.45);
    assert.ok(flare.visible);
    flare.updateMatrix();
    let left=false,right=false;
    for(let v=0;v<vertices.count;v++){
      point.fromBufferAttribute(vertices,v).applyMatrix4(flare.matrix);
      if(point.x<-3)left=true;
      else if(point.x>3)right=true;
      else assert.fail('渡灯进入门前通道');
    }
    assert.ok(left&&right);
  }
});
