import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Group, Vector3 } from 'three';
import { importTs } from './hanba-load.mjs';

const { HEROES } = await importTs('../src/player/Heroes.ts');
const { SkillController } = await importTs('../src/player/SkillController.ts');
const { fieldStatus } = await importTs('../src/player/skills/waystation.ts');
const { schoolStatus } = await importTs('../src/player/skills/schoolEffects.ts');
const { schools, opening, beginSchool, rank, kindle, completeEcho, lightChoices } =
  await importTs('../src/player/skills/illumination.ts');

const v = (x=0,y=0,z=0) => new Vector3(x,y,z);
const noop = () => {};
const close = (a,b) => assert.ok(Math.abs(a-b)<1e-6,a+' != '+b);
const paths = ['primary','secondary','passive'];

// Run the real skill controller, including charge consumption, hook fan-out
// and cleanup. Only the motor, targets and room are fixtures.
function room(id, path, levels={}) {
  const state = {run:{heroId:id,flags:{}}};
  assert.equal(beginSchool(state,path),id!=='fox');
  const hero=HEROES.find(h=>h.id===id);
  for (const [key,n] of Object.entries(levels)) state.run.flags['palace.light.'+id+'.'+key]=n;
  const projectiles=[], all=[], damage=[], statuses=[], events=[], bus=new Map(), modifiers=new Set(), pending=new Set();
  const ctx=Object.assign(state,{
    time:{now:0}, stageGroup:new Group(),
    input:{pressed:()=>false},
    projectiles:{spawn(spec){projectiles.push(spec);}},
    audio:{play:noop}, fx:new Proxy({}, {get:()=>noop}),
    tasks:{
      add(fn){fn(5);return noop;},
      delay(t,fn){pending.add(fn);return ()=>pending.delete(fn);},
      tween(t,step,end){step(1);end();return noop;},
    },
    events:{
      on(key,fn){if(!bus.has(key))bus.set(key,new Set());bus.get(key).add(fn);return ()=>bus.get(key).delete(fn);},
      emit(key,data){events.push([key,data]);for(const fn of [...(bus.get(key)??[])])fn(data);},
    },
    world:{raycast:()=>null,groundHeight:()=>0,segmentBlocked:()=>false},
    enemies:{
      queryRadius(pos,r,out){
        out.length=0;
        for (const t of all) if(t.alive&&!t.untargetable&&pos.distanceTo(t.position)<=r+t.radius) out.push(t);
        return out;
      },
    },
    combat:{
      applyStatus(t,tag,base,length){statuses.push({t,tag,base,length});t.statuses.set(tag,true);},
      addOutgoingModifier(fn){modifiers.add(fn);return ()=>modifiers.delete(fn);},
      damageEnemy(t,request){
        const result={request,immune:!!t.immune,dealt:t.immune?0:request.base,isCrit:!!request.isCrit};
        damage.push({t,...request});
        assert.ok(damage.length<200,'nested skill hit recursed');
        ctx.events.emit('enemy:damaged',{enemy:t,result});
        return result;
      },
    },
    player:{
      alive:true,isLunging:false,onGround:true,yaw:0,hp:30,shield:0,
      position:v(), velocity:v(), get eye(){return this.position.clone().add(v(0,1.46,0));},
      stats:{mult:()=>1,get:()=>0,add:noop,removeSource:noop},
      maxHp:()=>140, maxShield:()=>80,
      addShield(n){const before=this.shield;this.shield=Math.min(this.shield+n,80);return this.shield-before;},
      heal(n){const before=this.hp;this.hp=Math.min(this.hp+n,140);return this.hp-before;},
      isDashing:false,cancelDash(){this.isDashing=false;},
      getForward:out=>out.set(0,0,1),getAimDirection:out=>out.set(0,0,1),
      lunge(dir,dist,seconds){
        if(this.isLunging)return false;
        this.isLunging=true;this.travel=dir.clone().setLength(dist/seconds);this.left=seconds;return true;
      },
      reduceCooldowns(n,which){skills.reduce(n,which);},
    },
  });
  const p=ctx.player, skills=new SkillController(ctx,p.stats);
  skills.setup(hero);
  p.skills=skills.states;p.hero=hero;
  const off=hero.passive.apply(ctx);
  function enemy(x,z,y=0){
    const t={
      position:v(x,y,z),height:1.7,radius:.25,alive:true,statuses:new Map(),impulses:[],
      getBodyCenter(out){return out.copy(this.position).add(v(0,.79));},
      getHeadCenter(out){return out.copy(this.position).add(v(0,1.54));},
      knockback(dir){this.impulses.push(dir.clone());},
    };
    all.push(t);return t;
  }
  function cast(slot){
    ctx.input.pressed=k=>k===(slot==='primary'?'skillPrimary':'skillSecondary');
    const n=events.length;
    skills.update(0,true);
    ctx.input.pressed=()=>false;
    return events.slice(n).some(([key,s])=>key==='skill:used'&&s.slot===slot);
  }
  function tick(seconds,hz=60){
    for(let i=0;i<Math.round(seconds*hz);i++){
      const dt=1/hz;
      ctx.time.now+=dt;
      skills.update(dt,false);
      if(p.isLunging){
        p.position.addScaledVector(p.travel,Math.min(dt,p.left));
        p.left-=dt;
        if(p.left<=0)p.isLunging=false;
      }
      skills.tick(dt);
      for(const fn of pending)fn();
      pending.clear();
    }
  }
  function end(){
    skills.teardown();off();
    assert.equal(ctx.stageGroup.children.length,0);
    assert.equal(modifiers.size,0);
    for(const [name,set] of bus)assert.equal(set.size,0,'listener left over '+name);
  }
  return {ctx,p,skills,enemy,damage,statuses,cast,tick,end,events,projectiles,modifiers};
}

const specialists=HEROES.filter(h=>h.id!=='fox');
test('鼯和磐 · 六条开局路线互斥，金爵可专精、兼修，复原存档不重复给阶',()=>{
  assert.equal(HEROES.length,3);
  const unique=new Set();
  for(const hero of specialists){
    assert.deepEqual(schools(hero.id).map(a=>a.path),paths);
    for(const row of schools(hero.id)){
      unique.add(row.name);
      const ctx={run:{heroId:hero.id,flags:{}}};
      assert.ok(beginSchool(ctx,row.path));
      assert.equal(opening(ctx),row.path);
      assert.equal(paths.reduce((n,key)=>n+rank(ctx,key),0),1);
      assert.equal(beginSchool(structuredClone(ctx),'secondary'),false);
      const other=paths.find(path=>path!==row.path);
      for(const [i,choice] of [row.path,row.path,other,'echo','echo'].entries()){
        ctx.run.flags.prologueStep=i+1;
        assert.ok(kindle(ctx,i+1,choice));
        assert.equal(kindle(ctx,i+1,other),false);
      }
      assert.equal(rank(ctx,other),1);assert.equal(rank(ctx,row.path),3);
      assert.equal(completeEcho(ctx),false);
      ctx.run.flags['palace.farewell']=1;
      assert.ok(completeEcho(ctx));assert.equal(rank(ctx,'echo'),3);
      assert.ok(!lightChoices(ctx).some(l=>l.path===row.path));
    }
  }
  assert.equal(unique.size,6);
});

test('燎 · 开局零阶，三个金爵选项与原版一致，专精后可点亮两灯相照',()=>{
  const c={run:{heroId:'fox',flags:{}}};
  assert.deepEqual(schools('fox'),[]);
  for(const path of paths)assert.equal(beginSchool(c,path),false);
  assert.deepEqual(c.run.flags,{});
  assert.deepEqual(lightChoices(c).map(a=>[a.name,a.source,a.level]),[
    ['繁星引','尾焰火灵',0],['漫山红','燃爆雷',0],['薪火相传','余烬',0],
  ]);
  for(const [i,path] of ['primary','primary','primary','echo','echo'].entries()){
    c.run.flags.prologueStep=i+1;
    assert.equal(kindle(c,i+1,path),true);
    assert.equal(kindle(c,i+1,path),false);
    assert.equal(unspent(c),0);
  }
  assert.equal(rank(c,'primary'),3);
  c.run.flags['palace.farewell']=1;
  assert.ok(completeEcho(c));
  assert.equal(rank(c,'echo'),3);
});

test('燎 · 火灵每阶多两团，燃爆雷半径、充能时间、上限和元素逐阶生效',()=>{
  for(let n=0;n<=3;n++){
    const {p,cast,tick,projectiles,end}=room('fox',undefined,{primary:n,secondary:n});
    assert.deepEqual([p.hero.name,p.hero.primary.name,p.hero.secondary.name,p.hero.passive.name],['燎','尾焰火灵','燃爆雷','余烬']);
    assert.equal(p.skills.primary.cooldownTotal,20);
    assert.equal(p.skills.secondary.cooldownTotal,n>=2?7:8);
    assert.equal(p.skills.secondary.charges,n===3?3:2);
    assert.ok(cast('primary'));assert.ok(cast('secondary'));
    tick(3.2);
    const [grenade,...spirits]=projectiles;
    assert.equal(grenade.damage.base,120);
    close(grenade.explosionRadius,4.5+.6*n);
    assert.equal(spirits.length,9+2*n);
    assert.ok(spirits.every(q=>q.damage.base===60&&q.homing>0));
    assert.ok(projectiles.every(q=>q.element==='fire'));
    end();
  }
});

test('燎 · 余烬只对灼烧目标增伤，二阶和三阶击杀恢复护盾，清场移除不算击杀',()=>{
  for(let n=0;n<=3;n++){
    const {p,ctx,enemy,modifiers,end}=room('fox',undefined,{passive:n});
    const e=enemy(0,1);
    const [modify]=modifiers;
    close(modify(e),1);
    e.statuses.set('burn',true);
    close(modify(e),1.2+.08*n);
    ctx.events.emit('enemy:killed',{enemy:e,result:{request:{tags:['purge']}}});
    assert.equal(p.shield,0);
    ctx.events.emit('enemy:killed',{enemy:e,result:{request:{}}});
    assert.equal(p.shield,Math.max(0,n-1)*3);
    end();
  }
});

test('燎 · 兼容已开始的征程，沿用金爵等级，不会再次选起手或领取旧信差手艺',()=>{
  const ctx={run:{heroId:'fox',flags:{
    'tingyu.open.fox':2,'tingyu.trade.earned':3,'tingyu.trade.fox.express':1,'palace.light.fox.secondary':2,
  }},player:{alive:true},ui:{toast:()=>assert.fail('不应提示领取手艺')}};
  const before=structuredClone(ctx.run);
  assert.equal(beginSchool(ctx),false);
  assert.equal(rank(ctx,'secondary'),2);
  assert.deepEqual([book('fox'),offers(ctx),unspent(ctx)],[[],[],0]);
  sitePrize(ctx,{map:'1-1',chapter:0,type:'combat'});
  assert.equal(award(ctx,'lamp4'),false);
  assert.deepEqual(ctx.run,before);
});

test('鼯 · 经纬阵交点共享判定，二阶跳弧、三阶回拉，线阵在换关时消失',()=>{
  const {ctx,enemy,cast,tick,damage,statuses,end}=room('falcon','primary',{primary:3});
  const middle=enemy(0,5), north=enemy(0,9), flank=enemy(3,5), far=enemy(3,9);
  assert.ok(cast('primary'));tick(.2);
  assert.match(fieldStatus(ctx),/线阵 8s/);
  for(const t of [middle,north,flank])assert.equal(damage.filter(d=>d.t===t&&d.base===85).length,1);
  assert.equal(damage.filter(d=>d.t===far&&d.base===85).length,0);
  assert.ok(damage.some(d=>d.base===48));assert.ok(statuses.some(s=>s.length===.52));
  assert.equal(far.impulses.length,0);
  tick(1.6);
  const f=far.impulses.at(-1);
  assert.ok(f.x<0&&f.z<0);
  ctx.events.emit('stage:loaded');
  assert.equal(fieldStatus(ctx),'');assert.equal(ctx.stageGroup.children.length,0);
  end();
});

test('鼯 · 连心结按一、二、五个目标传导，不递归，离场或超时立即断线',()=>{
  for(const tier of [1,2,3]){
    const {ctx,enemy,cast,tick,damage,end}=room('falcon','secondary',{secondary:tier});
    const t=enemy(0,5);
    for(let i=0;i<7;i++)enemy(1+.38*i,5);
    assert.ok(cast('secondary'));
    assert.match(schoolStatus(ctx),/连心 8/);
    const req={source:'skill',base:165};
    damage.length=0;
    ctx.combat.damageEnemy(t,req);
    assert.equal(damage.length,1+[1,2,5][tier-1]);
    assert.ok(damage.slice(1).every(d=>d.t!==t&&d.base===66&&d.procDepth===1));
    damage.length=0;
    ctx.combat.damageEnemy(t,{...req,source:'status'});
    ctx.combat.damageEnemy(t,{...req,procDepth:1});
    assert.equal(damage.length,2);
    tick(4.1);
    assert.equal(schoolStatus(ctx),'');
    ctx.combat.damageEnemy(t,req);assert.equal(damage.length,3);
    assert.ok(cast('secondary'));
    ctx.events.emit('stage:loaded');assert.equal(schoolStatus(ctx),'');
    end();
  }
  const lone=room('falcon','secondary',{secondary:3});
  const t=lone.enemy(0,3);
  lone.cast('secondary');
  lone.ctx.combat.damageEnemy(t,{source:'skill',base:100});
  assert.equal(lone.damage.at(-1).base,40);
  lone.end();
});

test('鼯 · 步云梭只在空中回弹，三阶回盾，落地重置滞空计时',()=>{
  const {p,cast,enemy,damage,tick,end}=room('falcon','passive',{passive:3});
  for(let i=0;i<4;i++)enemy(i,3);
  assert.ok(cast('secondary'));close(p.velocity.y,0);
  p.onGround=false;p.velocity.y=-2;
  assert.ok(cast('secondary'));
  close(p.velocity.y,6.7);close(p.shield,8);
  const arcs=()=>damage.filter(d=>d.base===86).length;
  assert.equal(arcs(),3);
  tick(.8);p.onGround=true;tick(.1);p.onGround=false;tick(.65);
  assert.equal(arcs(),3);
  tick(.65);assert.equal(arcs(),6);
  end();
});

test('磐 · 走火灶随人物移动，多敌命中每次只回一次盾，三阶满血也可续锅',()=>{
  const {ctx,p,enemy,cast,tick,damage,end}=room('bear','primary',{primary:3});
  const t=enemy(0,1);enemy(1,1);
  assert.ok(cast('primary'));tick(.55);close(p.shield,3);
  const pulses=()=>damage.filter(d=>d.t===t&&d.base===32).length;
  assert.equal(pulses(),1);
  p.position.x=9;tick(2);
  assert.equal(pulses(),1);
  // The target returns at 2.55 s. The remaining pulses are at 3.0, 3.5 and 4.0 s.
  t.position.x=10;tick(1.65);assert.equal(pulses(),4);close(p.shield,12);
  assert.equal(schoolStatus(ctx),'');
  p.hp=140;assert.ok(cast('secondary'));tick(.41);p.position.z=1;tick(.05);
  assert.match(schoolStatus(ctx),/沸汤 4s/);assert.equal(fieldStatus(ctx),'');
  end();
});

test('磐 · 长明灶六次脉冲，多笼共存，满血转护盾，三阶各笼单独响应',()=>{
  const {ctx,p,enemy,cast,tick,damage,end}=room('bear','secondary',{secondary:3});
  assert.ok(cast('secondary'));tick(6.44);assert.equal(p.hp,78);assert.equal(fieldStatus(ctx),'');
  const t=enemy(0,1);
  p.hp=140;
  assert.ok(cast('secondary'));
  tick(7.75);
  p.shield=0;
  assert.ok(cast('secondary'));tick(.42);
  close(p.shield,10);
  assert.ok(cast('primary'));
  assert.equal(damage.filter(d=>d.t===t&&d.tags?.includes('steam')).length,2);
  ctx.events.emit('run:ended');
  assert.equal(fieldStatus(ctx),'');
  end();

  const more=room('bear','secondary',{secondary:2});
  more.cast('secondary');more.cast('secondary');
  assert.match(fieldStatus(more.ctx),/蒸笼 × 2/);
  more.tick(.44);assert.equal(more.p.hp,46);
  more.p.position.z=-9;more.tick(2);assert.equal(more.p.hp,46);
  more.end();
});

test('磐 · 回锅劲上限三层，消耗后追加三次独立震荡，吃到补给也能攒火候',()=>{
  const {ctx,p,enemy,cast,tick,damage,end}=room('bear','passive',{passive:3});
  const t=enemy(1,0);
  for(let i=0;i<5;i++)ctx.events.emit('player:damaged',{amount:1});
  assert.match(schoolStatus(ctx),/3\/3/);
  assert.ok(cast('primary'));tick(1);
  assert.equal(damage.filter(d=>d.t===t&&d.base===68).length,3);
  assert.match(schoolStatus(ctx),/0\/3/);
  assert.ok(cast('secondary'));tick(.45);
  p.position.z=1.3;tick(.1);assert.equal(p.hp,66);
  assert.match(schoolStatus(ctx),/1\/3/);
  ctx.events.emit('player:shieldBroken');tick(.08);
  assert.match(schoolStatus(ctx),/3\/3/);close(p.shield,12);
  end();
});

test('无落点不扣次数，战斗结束后无旧标记，下局无残留的蓄力、路径或连心',()=>{
  for(const hero of specialists){
    const {ctx,skills,cast,tick,end}=room(hero.id,'secondary');
    ctx.world.groundHeight=()=>-Infinity;
    assert.equal(cast('secondary'),false);
    assert.equal(skills.states.secondary.charges,2);
    ctx.world.groundHeight=()=>0;
    assert.ok(cast('primary'));tick(.43);
    assert.ok(cast('secondary'));
    ctx.events.emit('run:ended');
    assert.equal(fieldStatus(ctx),'');
    assert.equal(schoolStatus(ctx),'');
    assert.equal(ctx.stageGroup.children.length,0);
    end();
  }
});

const {trades,book,signature,learned,offers,round,award,sitePrize,learn,canSwap,exchange,swapsLeft,unspent}=
  await importTs('../src/player/skills/trades.ts');
const {artisanStatus}=await importTs('../src/player/skills/artistry.ts');
function study(id,path,lessons,ranks={}){
  const r=room(id,path,ranks);
  for(const [key,tier] of Object.entries(lessons)){
    assert.ok(book(id).some(q=>key===q[0]));
    r.ctx.run.flags['tingyu.trade.'+id+'.'+key]=tier;
  }
  r.skills.update(0,false);
  return r;
}
const tagged=(r,tag)=>r.damage.filter(d=>d.tags?.includes(tag));
const directHit=(r,t,isCrit=true)=>r.ctx.combat.damageEnemy(t,{source:'weapon',base:30,isCrit});
test('手艺 · 二十四招可独立抽取，第四次只给绝活，防止重复领取、跨人、重开刷牌',()=>{
  const all=new Set();
  for(const {id} of specialists){
    assert.equal(book(id).length,12);
    for(const q of book(id)){assert.ok(!all.has(q[0]));all.add(q[0]);}
    for(const recipe of trades(id).recipes)
      for(const name of recipe.slice(1,4))assert.ok(book(id).some(q=>q[1]===name),name);
    const seen=new Set();
    for(let seed=1;seed<=36;seed++){
      const c={run:{heroId:id,seed,flags:{}}};
      beginSchool(c,'secondary');
      assert.equal(unspent(c),1);
      assert.equal(award(c,'first'),false);
      for(let i=2;i<20;i++)assert.ok(award(c,'site.'+i));
      for(let i=1;i<20;i++){
        assert.equal(round(c),i);
        assert.equal(unspent(c),20-i);
        let hand=offers(c);
        assert.deepEqual(hand,offers(structuredClone(c)));
        if(i===1||i===3){
          assert.ok(exchange(c));assert.equal(exchange(c),false);
          assert.notDeepEqual(offers(c),hand);
          hand=offers(c);
        }
        assert.deepEqual(offers(structuredClone(c)),hand);
        assert.ok(hand.length<=3&&hand.length>0);
        assert.equal(new Set(hand.map(q=>q[0])).size,hand.length);
        if(i===4){
          assert.equal(hand.length,3);
          assert.equal(canSwap(c),false);
          assert.equal(swapsLeft(c),0);
        }
        for(const q of hand){
          seen.add(q[0]);
          assert.equal(signature(q),i===4);
          assert.ok(learned(c,q[0])<2);
        }
        assert.equal(learn(c,'no-such-lesson',i),false);
        const k=hand[seed%hand.length][0];
        assert.ok(learn(c,k,i));
        assert.equal(learn(c,k,i),false);
      }
      assert.equal(offers(c).length,0);
      assert.equal(book(id).filter(q=>signature(q)&&learned(c,q[0])).length,1);
      assert.ok(book(id).filter(q=>!signature(q)).every(q=>learned(c,q[0])===2));
    }
    assert.equal(seen.size,12);
  }
});
test('手艺 · 前四次选择从开局到第一张普通地图，金爵、重复清场或存档重进不会多给',()=>{
  const c={run:{heroId:'falcon',seed:432,flags:{}},player:{alive:true},ui:{toast:noop}};
  beginSchool(c);
  for(const step of [1,2,3,4,5]){
    c.run.flags.prologueStep=step;
    assert.ok(kindle(c,step,step<3?'primary':'secondary'));
  }
  assert.equal(unspent(c),3);
  const apply=map=>sitePrize(c,{map,chapter:0,index:0,type:'combat'});
  apply('0-1');assert.equal(unspent(c),3);
  apply('1-A');apply('1-A');
  assert.equal(unspent(c),4);
  c.run=structuredClone(c.run);apply('1-A');
  sitePrize(c,{map:'1-4',type:'boss'});
  assert.equal(unspent(c),4);
  apply('2-1');assert.equal(unspent(c),5);
});
test('织染 · 穿线须离开后再进入，重复触线冷却共用，满梭拆阵能打单个首领',()=>{
  const r=study('falcon','primary',{cross:2,stitch:2,selvedge:2,cut:1,returning:2,guard:2,spindle:2});
  const t=r.enemy(.7,5);t.boss=true;
  r.cast('primary');r.tick(.2);
  assert.match(artisanStatus(r.ctx),/2\/3/);
  assert.ok(t.impulses.length);
  close(r.p.shield,0); // the longitudinal line starts under our feet
  r.p.position.x=2;r.tick(.06);
  r.p.position.z=5;r.tick(.08);
  assert.match(artisanStatus(r.ctx),/3\/3/);
  close(r.p.shield,6);
  r.tick(1.12);
  assert.equal(tagged(r,'stitch').length,1);close(r.p.shield,6);
  assert.ok(r.cast('secondary'));
  close(r.p.shield,28);
  assert.equal(fieldStatus(r.ctx),'');
  assert.equal(artisanStatus(r.ctx),'');
  assert.deepEqual(tagged(r,'shuttle').map(h=>h.base),[64,129,129,129,129,129]);
  assert.ok(r.skills.states.primary.cooldownRemaining<.4);
  assert.equal(r.skills.states.secondary.charges,1);
  r.end();
});
test('织染 · 长线绣只用一梭，可续两次，打空时既不耗梭也不续时',()=>{
  const r=study('falcon','secondary',{selvedge:2,keep:1,ladder:2});
  r.p.onGround=false;r.ctx.events.emit('player:dashed',{});
  r.cast('primary');r.tick(.09);
  r.cast('secondary');
  assert.match(artisanStatus(r.ctx),/3\/3/);
  assert.match(fieldStatus(r.ctx),/6s/);
  r.enemy(0,4);r.cast('secondary');
  assert.match(artisanStatus(r.ctx),/2\/3/);
  assert.match(fieldStatus(r.ctx),/8s/);
  assert.equal(tagged(r,'shuttle').length,2);
  r.skills.reduce(60);
  r.cast('secondary');r.skills.reduce(60);r.cast('secondary');
  assert.match(fieldStatus(r.ctx),/10s/);
  assert.equal(tagged(r,'shuttle').length,6);r.end();
});
test('织染 · 空中换梭每次腾空只回一次，空中冲刺、暴击、着地、清空按顺序结算',()=>{
  const r=study('falcon','passive',{ladder:2,needle:2,weave:1,fall:2});
  const t=r.enemy(0,3);
  r.p.onGround=false;r.p.isDashing=true;r.ctx.events.emit('player:dashed',{});
  r.tick(.05);assert.equal(r.p.velocity.y,0);
  r.p.isDashing=false;r.tick(.02);
  assert.ok(r.p.velocity.y>0);
  directHit(r,t);r.tick(.67);directHit(r,t);
  assert.equal(tagged(r,'needle').length,1);
  r.p.isDashing=true;r.p.velocity.y=0;
  r.cast('secondary');assert.equal(r.skills.states.secondary.charges,2);
  assert.equal(r.p.isDashing,false);
  assert.equal(r.p.velocity.y,7.4);
  for(let i=0;i<2;i++){r.tick(.59);directHit(r,t);}
  r.cast('secondary');assert.equal(r.skills.states.secondary.charges,1);
  r.tick(.59);directHit(r,t);
  r.p.onGround=true;r.tick(.1);
  assert.equal(artisanStatus(r.ctx),'');
  assert.equal(tagged(r,'fall')[0].base,128);
  r.p.onGround=false;r.ctx.events.emit('player:dashed',{});
  r.cast('secondary');assert.equal(r.skills.states.secondary.charges,1);
  r.end();
});
test('掌勺 · 泼油改为短程高热，借火留给下一锅。冲刺收尾只能爆炒一次',()=>{
  const r=study('bear','passive',{wok:1,borrow:2,scald:2,fry:2,second:2});
  const t=r.enemy(1,1);t.statuses.set('burn',true);
  const far=r.enemy(0,6);
  r.cast('secondary');
  for(let i=0;i<3;i++)r.ctx.events.emit('player:damaged',{amount:7});
  r.cast('primary');
  close(r.p.shield,15);
  close(r.skills.states.secondary.cooldownRemaining,6.5);
  assert.equal(tagged(r,'scald')[0].base,96);
  assert.ok(t.impulses.every(d=>d.length()===0));
  r.tick(.85);
  assert.equal(r.damage.filter(d=>d.t===t&&d.base===155).length,3);
  assert.equal(r.damage.filter(d=>d.t===far&&d.base===155).length,0);
  assert.match(schoolStatus(r.ctx),/1\/3/);
  r.ctx.events.emit('player:dashed',{});r.tick(.15);
  r.ctx.events.emit('player:dashed',{});r.tick(.15);
  assert.equal(tagged(r,'fry').length,1);
  assert.match(schoolStatus(r.ctx),/2\/3/);
  r.end();
});
test('掌勺 · 分灶只分给已落地的食物，双笼各受火候，身体不再额外追震',()=>{
  const r=study('bear','secondary',{stove:1,kindling:2,counter:2});
  r.enemy(0,2);
  r.cast('secondary');r.cast('secondary');r.tick(.45);
  assert.match(schoolStatus(r.ctx),/3\/3/);
  close(r.p.shield,32);
  assert.equal(tagged(r,'kindling').length,2);
  r.p.position.x=13;r.cast('primary');r.tick(1);
  assert.equal(tagged(r,'stove').length,6);
  assert.equal(tagged(r,'simmer').length,0);
  assert.match(fieldStatus(r.ctx),/蒸笼 × 2/);
  r.end();
  const parcel=study('bear','passive',{stove:1,kindling:1});
  parcel.enemy(0,3);parcel.cast('secondary');parcel.tick(.43);
  assert.match(fieldStatus(parcel.ctx),/热包子/);
  parcel.cast('primary');parcel.tick(.44);
  assert.equal(tagged(parcel,'stove').length,1);
  assert.equal(fieldStatus(parcel.ctx),'');parcel.end();
});
test('掌勺 · 文火出锅保留余火，破盾应急与焖锅分开限频，暖盾不能在零层时生效',()=>{
  const r=study('bear','primary',{simmer:1,rescue:2,warm:2,bank:2});
  r.tick(1.9);close(r.p.shield,0);
  r.tick(2.2);assert.match(schoolStatus(r.ctx),/2\/3/);
  close(r.p.shield,4);
  r.cast('primary');assert.match(schoolStatus(r.ctx),/1\/3/);
  r.cast('secondary');
  r.ctx.events.emit('player:shieldBroken',{});
  assert.equal(r.skills.states.secondary.charges,2);
  close(r.p.shield,20);close(r.p.hp,46);
  r.ctx.events.emit('player:shieldBroken',{});close(r.p.hp,46);close(r.p.shield,20);
  r.end();
});
