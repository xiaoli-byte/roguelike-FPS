import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildPalace,CollisionWorld} from './prologue-fixture.mjs';
import {Vector3} from 'three';
const {buildShopLayout}=await import('../src/progression/loot/shopLayout.ts');

function scene(step){
  const doc=buildPalace(step),world=new CollisionWorld();
  for(const b of doc.colliders)world.addBox(...b.min,...b.max,b.name);
  return {doc,world};
}
test('守夜驿 · 五至七柜都能营业，顾客能走到台前，商人身后有余量',()=>{
  const {doc,world}=scene(5);
  const {position:[x,,z],yaw}=doc.camps[0];
  for(const count of [5,6,7]){
    const mid=count===5?2:3;
    const shops=buildShopLayout({x,z},yaw,count,mid);
    const bench=shops[mid].position;
    assert.ok(bench.x>-11 && bench.x< -9);
    for(const {customer,position} of shops){
      for(const [point,r] of [[position,.82],[customer,.5]]){
        assert.equal(world.groundHeight(point.x,point.z,2.5,r),0);
        assert.ok(!world.overlapsBody(point.x,.01,point.z,r,2.2));
      }
      const start=new Vector3(customer.x,1.57,customer.z);
      const dir=new Vector3(position.x,1,position.z).sub(start);
      assert.ok(!world.raycast(start,dir.clone().normalize(),dir.length()));
    }
    const angle=12.5*Math.PI/180;
    assert.ok(!world.overlapsBody(x-7.2*Math.cos(angle),.01,z+7.2*Math.sin(angle),.64,2.3));
  }
});
test('长廊照壁挡住直视线，两侧能通行。东哨廊和棺桥都有高低接敌位',()=>{
  const {world,doc}=scene(1);
  const p=new Vector3(...doc.spawn.position);
  p.y=1.62;
  assert.ok(world.raycast(p,new Vector3(0,0,-1),7));
  for(const x of [-6.35,3.1]){
    p.x=x;
    assert.ok(!world.raycast(p,new Vector3(0,0,-1),7));
  }
  for(const n of [2,4]){
    const {doc}=scene(n);
    const a=doc.encounters[0].anchors;
    assert.ok(a.filter(p=>p.position[1]>=2&&[3,6].includes(p.role)).length>=2);
    assert.ok(a.some(p=>p.position[1]===0&&p.role===2));
    const sentries=doc.encounters[0].waves[0].entries.filter(e=>e.enemy==='qingniao');
    assert.equal(sentries.length,2);
    const posts=sentries.map(e=>{
      assert.equal(e.count,1);
      const post=a.find(p=>p.lane===e.lane);
      assert.ok(post&&post.position[1]>=2);
      return new Vector3(...post.position);
    });
    assert.ok(posts[0].distanceTo(posts[1])>6);
    if(n===4)assert.ok(posts[0].x*posts[1].x<0);
  }
});
