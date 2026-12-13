import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { Vector3 } from 'three';

import { importTs } from './hanba-load.mjs';
const { buildPalace, palaceStep, roster, TITLES, ARMS, GUARDIAN } =
  await importTs('../src/world/prologue/palace.ts');

test('序章金门结算留下纸鹤与战中接灯记录，仅送灯后显示回信，第一章仍结算秘卷',async()=>{
  const {stageCardView}=await importTs('../src/ui/ScreenData.ts');
  const info={
    stage:{chapter:0,chapterName:'归渡沙口',label:'照夜地宫'},next:null,nextReady:false,
    time:306,kills:111,coins:445,coinsDelta:445,scrolls:2,scrollsGained:1,
    palace:{cranes:14,lights:12,farewell:true},
  };
  const full=stageCardView(info);
  assert.match(full.chapter,/爹，到岸了/);
  assert.deepEqual(full.stats.map(s=>s.value),['5:06','111','+445','14 / 14']);
  assert.equal(full.stats[3].sub,'战中接灯 12 / 12');
  const skip=stageCardView({...info,palace:{cranes:0,lights:0,farewell:false}});
  assert.equal(skip.chapter,'序章 · 归渡沙口');
  assert.equal(skip.stats[3].value,'0 / 14');
  assert.equal(skip.stats[3].sub,'战中接灯 0 / 12');
  const next=stageCardView({...info,stage:{chapter:1,chapterName:'赤沙古道'}});
  assert.equal(next.chapter,'第一章 · 赤沙古道');
  assert.equal(next.stats[3].label,'秘卷');
});

const skillSource = readFileSync(new URL('../src/weapons/PalaceSkills.ts', import.meta.url), 'utf8');
const { PalaceSkills } = await import('data:text/javascript;charset=utf-8,' + encodeURIComponent(stripTypeScriptTypes(skillSource)));

test('地宫技能按本局解锁，鸣雷不穿墙且至多击中五个敌人，虎啸补盾，百羽扇形散开，同类武器共享冷却', () => {
  const skills = new PalaceSkills();
  const hits = [], shots = [], shields = [];
  const ctx = {
    run: {flags:{}}, camera: {position:new Vector3(0,1,0)},
    player: {position:new Vector3(), stats:{get:()=>.25}, addShield:x=>shields.push(x), getAimDirection:v=>v.set(0,0,-1)},
    world: {segmentBlocked:(_,p)=>p.x===2},
    enemies: {queryRadius:()=>Array.from({length:7},(_,i)=>({
      position:new Vector3(i+1,0,0), getBodyCenter:p=>p.set(i+1,1,0),
    }))},
    combat: {damageEnemy:(e,d)=>hits.push([e.position.x,d.element])},
    projectiles: {spawn:s=>shots.push(s)}, audio: {play(){}},
    fx: {lightning(){}, burst(){}, shake(){}, ring(){}},
  };
  const cast = (id,uid=27) => skills.cast(ctx,{defId:id,uid},30);
  assert.equal(skills.state(ctx,'arcchain'), null);
  cast('arcchain');
  assert.equal(hits.length,0);
  for(const id of ['arcchain','baihu','flamer']) ctx.run.flags['palace.'+id] = 1;
  cast('arcchain');
  cast('arcchain',28);
  assert.deepEqual(hits,[1,3,4,5,6].map(x=>[x,'shock']));
  assert.equal(skills.state(ctx,'arcchain').cooldownRemaining,8);
  cast('baihu');
  assert.deepEqual(shields,[20]);
  cast('flamer');
  assert.equal(shots.length,5);
  assert.ok(shots.every(s=>s.visual==='firebird' && s.damage.source==='skill'));
  assert.equal(new Set(shots.map(s=>s.velocity.x)).size,5);
  skills.tick(8);
  assert.equal(skills.state(ctx,'arcchain').cooldownRemaining,0);
  assert.ok(skills.state(ctx,'flamer').cooldownRemaining>0);
  skills.reset();
  assert.equal(skills.state(ctx,'flamer').cooldownRemaining,0);
});

test('六个秘卷台在纸鹤案对岸，不占门前中线或门柱，清场后可走到台边',()=>{
  let count=0;
  for(const step of [1,2,3,4]){
    const {prologue,encounters,colliders}=buildPalace(step);
    for(const [i,site] of encounters.entries()){
      if(!site.reward)continue;
      const hall=prologue.halls[i];
      const [x,y,z]=site.position.map((v,k)=>v+site.chestOffset[k]);
      const desk=prologue.pieces.find(p=>p.kind==='relic'&&Math.abs(p.x-hall.x)<hall.w/2&&Math.abs(p.z-hall.z)<hall.d/2);
      assert.ok((desk.x-hall.x)*(x-hall.x)<0,site.title);
      assert.ok(Math.abs(x-hall.x)>3&&y===2);
      assert.ok(!colliders.some(c=>c.max[1]>y+.04&&x+.91>=c.min[0]&&x-.91<=c.max[0]&&z+.91>=c.min[2]&&z-.91<=c.max[2]),site.title);
      count++;
    }
  }
  assert.equal(count,6);
});

test('序章从寒泉开始，四段守卫和独立关底，中途只有两条秘室支路', () => {
  for (const n of [-1, 8, 2.5, NaN, '1', undefined]) assert.equal(palaceStep(n), 0);
  const docs = TITLES.map((_, i) => buildPalace(i));
  assert.deepEqual(docs.map(d => d.encounters.length), [0, 3, 2, 3, 2, 0]);
  assert.deepEqual(docs.map(d => d.bosses.length), [0, 0, 0, 0, 0, 1]);
  assert.equal(new Set(ARMS.filter(Boolean)).size, 4);
  const end = docs.at(-1);
  assert.equal(end.bosses[0].id, GUARDIAN);
  assert.ok(end.camps[0].openShop);
  assert.deepEqual(roster(5), [GUARDIAN]);
  for (const d of docs.slice(1, 5)) {
    const [front, rear, side] = d.encounters;
    assert.deepEqual(rear.requires, [front.title]);
    assert.equal(rear.reward, 'scroll');
    assert.equal(rear.optional, false);
    if (side) {
      assert.ok(side.optional);
      assert.deepEqual(side.requires, [front.title]);
      assert.equal(side.reward, 'scroll');
      assert.ok(side.waves.some(w => w.entries.some(e => e.elite)));
    }
    const units = d.encounters.flatMap(e => e.waves.flatMap(w => w.entries.map(u => u.enemy)));
    assert.deepEqual(new Set(units), new Set(roster(d.prologue.step)));
  }
});

test('悬棺桥只布轻型伏兵和飞行怪，桥下后援晚到，守陵兽最后入殿',()=>{
  const [front,back]=buildPalace(4).encounters;
  assert.equal(front.waves.flatMap(w=>w.entries).reduce((sum,x)=>sum+x.count,0),12);
  assert.equal(front.waves.length,3);
  for(const wave of front.waves.slice(1)){
    const light=wave.entries.filter(x=>['jerboa_blade','sand_wraith'].includes(x.enemy));
    assert.equal(light.reduce((sum,x)=>sum+x.count,0),1);
    assert.equal(wave.triggerRemaining,0);
    assert.ok(light[0].arrivalDelay-wave.entries.find(x=>x.enemy==='apsara').arrivalDelay>1.8);
  }
  assert.ok(back.waves.at(-1).entries.find(x=>x.elite).arrivalDelay>3.5);
});

for (let step = 0; step < TITLES.length; step++) {
  test('导航可从出生点走到出口，支路须穿门，刷怪点不穿掩体 · ' + TITLES[step], () => {
    const d = buildPalace(step);
    const { vertices, indices } = d.navigation;
    const links = vertices.map(() => new Set());
    for (let i = 0; i < indices.length; i += 3) {
      const t = indices.slice(i, i + 3);
      for (const a of t) for (const b of t) {
        assert.ok(Math.abs(vertices[a][1] - vertices[b][1]) <= .41);
        links[a].add(b);
      }
    }
    const nearest = ([x, y, z]) => {
      const i = vertices.findIndex(([u, v, w]) => Math.hypot(x-u, y-v, z-w) < .76);
      assert.ok(i >= 0, '导航缺失 ' + [x, y, z]);
      return i;
    };
    const reachable = new Set([nearest(d.spawn.position)]);
    for (const a of reachable) for (const b of links[a]) reachable.add(b);
    assert.ok(reachable.has(nearest(d.prologue.exit)));
    assert.equal(reachable.has(nearest(d.exits[0].position)), step !== 5);
    for (const e of d.encounters) {
      assert.ok(e.anchors.length >= 3);
      for (const a of e.anchors) {
        assert.equal(reachable.has(nearest(a.position)), !e.optional);
        const [x,,z] = a.position;
        assert.ok(d.prologue.pieces.every(c => Math.abs(x-c.x) >= c.w/2+.6 || Math.abs(z-c.z) >= c.d/2+.6));
      }
    }
    for (const b of d.bosses) assert.ok(reachable.has(nearest(b.position)));
    for (const c of d.camps) assert.ok(reachable.has(nearest(c.position)));
  });
}
