// npm run test:trades [-- <Vite port> [output path] [specific mastery]]
// In an isolated browser profile. All encounters use the prologue starting platform.
// Winners must be obtainable through regular offer/learn calls. The test finds a
// deterministic seed, simulates earning the three rewards, and freezes enemy AI.
// Real player motor, collision, target queries, effects, statuses, shield, cooldowns
// and hit callbacks run normally. No campaign files, network or game client required.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'vite';
import { launch } from '../plateau/cdp.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';

if (process.platform === 'win32' && !process.env.CHROME) {
  const paths = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA];
  const exe = paths.filter(Boolean).map(base => join(base, 'Google/Chrome/Application/chrome.exe')).find(p => existsSync(p));
  if (exe) process.env.CHROME = exe;
}

const port = process.argv[2];
const shots = process.argv[3] || 'tests/.cache/trade-review';
const server = port ? null : await createServer({ server: { host: '127.0.0.1', port: 5745, hmr: false, watch: null }, logLevel: 'error' });
let b;
const evaluate = (fn, ...args) => b.eval('(' + fn.toString() + ')(...' + JSON.stringify(args) + ')');
const until = (expr, ms = 12000) => b.waitFor(expr, ms);
const builds=[
  ['falcon','primary','cross stitch selvedge cut'],
  ['falcon','secondary','returning guard spindle keep'],
  ['falcon','passive','ladder ladder needle weave'],
  ['bear','primary','fry borrow scald wok'],
  ['bear','secondary','kindling counter second stove'],
  ['bear','passive','bank warm rescue simmer'],
];

async function encounter(id,opening,plan){
  const c=window.__ctx,p=c.player,g=window.__game;
  const t=await import('/src/player/skills/trades.ts');
  const {fieldStatus}=await import('/src/player/skills/waystation.ts');
  const {artisanStatus}=await import('/src/player/skills/artistry.ts');
  const {schoolStatus}=await import('/src/player/skills/schoolEffects.ts');
  const {kindle,rank}=await import('/src/player/skills/illumination.ts');
  const actions=plan.split(' '), master=actions[3];
  const expect=(ok,msg)=>{if(!ok)throw Error(id+'/'+master+' · '+msg);};
  const status=()=>[fieldStatus(c),artisanStatus(c),schoolStatus(c)].filter(Boolean).join(' / ');
  expect(t.unspent(c)===1&&rank(c,opening)===1,'错误的开局');
  for(let step=1;step<=4;step++){
    c.run.flags.prologueStep=step;
    const other=id==='bear'&&opening==='primary'?'passive':opening==='secondary'?'primary':opening==='primary'?'passive':'primary';
    expect(kindle(c,step,step<=2?opening:other),'第 '+step+' 盏灯未结算');
  }
  t.sitePrize(c,{chapter:0,index:0,type:'combat',map:'1-1'});
  expect(t.unspent(c)===4,'手艺点数错误');
  let seed=1;
  for(;seed<5000;seed++){
    const sample={run:{...c.run,seed,flags:{...c.run.flags}}};
    if(actions.every((a,i)=>t.learn(sample,a,i+1)))break;
  }
  expect(seed<5000,'未能从实际候选中配出这套手艺');
  c.run.seed=seed;
  for(const [i,a] of actions.entries())expect(t.learn(c,a,i+1),'第 '+(i+1)+' 次学习失败');
  expect(t.unspent(c)===0&&t.learned(c,master)===1,'绝活未生效');
  const dt=1/60,start=p.position.clone(),fwd=p.getForward(start.clone());
  const damage=[],spells=[],denied=[],samples=[];
  const off=[
    c.events.on('enemy:damaged',({result:r})=>{
      if(r.dealt>0)damage.push({base:r.request.base,tags:r.request.tags||[],dealt:r.dealt});
    }),
    c.events.on('skill:used',({skillId})=>spells.push(skillId)),
    c.events.on('skill:denied',d=>denied.push(d.reason)),
  ];
  const tally=(a,base)=>damage.filter(x=>x.tags.includes(a)&&(base===undefined||x.base===base)).length;
  const sample=()=>{
    const item={hud:status(),distance:+p.position.distanceTo(start).toFixed(2),shield:+p.shield.toFixed(2),
      q:p.skills.primary.charges,e:p.skills.secondary.charges,qCd:+p.skills.primary.cooldownRemaining.toFixed(2),eCd:+p.skills.secondary.cooldownRemaining.toFixed(2)};
    samples.push(item);
    return item;
  };
  const tick=(frames,key='')=>{
    const saved=c.input.pressed;
    try{
      for(let i=0;i<frames;i++){
        c.input.pressed=k=>i===0&&k===key;
        c.time.now+=dt;c.time.frame++;c.time.dt=dt;
        p.update(dt);c.tasks.update(dt);c.fx.update(dt);
      }
    }finally{c.input.pressed=saved;}
  };
  const Q=(n=1)=>tick(n,'skillPrimary'),E=(n=1)=>tick(n,'skillSecondary');
  function target(m,offset=0){
    const pos=start.clone().addScaledVector(fwd,m);
    pos.x-=offset*fwd.z;pos.z+=offset*fwd.x;
    const e=c.enemies.spawn('grunt',{position:pos,level:1,ambient:true});
    expect(e,'无法放置目标');
    e.hp=e.maxHp=25000;e.age=e.spawnDuration+1;e.update(0);
    return e;
  }
  const hit=(enemy,crit=false)=>c.combat.damageEnemy(enemy,{source:'weapon',base:25,element:'none',forceCrit:crit,canCrit:false,point:enemy.getBodyCenter(start.clone())});
  try{
    tick(2);
    const units=id==='falcon'?[target(5)]:[target(2.6,.88),target(3.1,-.9)];
    switch(master){
      case 'cut':{
        Q(122);const before=sample();
        expect(before.hud.includes('3/3'),'未攒到满梭 '+before.hud);
        E();const after=sample();
        expect(!after.hud.includes('线阵')&&tally('shuttle')===6,'拆阵后应追击六次 '+JSON.stringify([after,damage.slice(-5)]));
        expect(before.qCd-after.qCd>=5,'拆阵未返还冷却');
        break;
      }
      case 'keep':{
        Q(165);const before=sample();
        E();const after=sample();
        expect(before.hud.includes('3/3')&&after.hud.includes('2/3')&&tally('shuttle')===2,'第一次收结未保留两梭 '+JSON.stringify(samples));
        E();const last=sample();
        expect(last.hud.includes('1/3')&&last.hud.includes('线阵 8s')&&tally('shuttle')===4,'未续两次 '+JSON.stringify(last));
        break;
      }
      case 'weave':{
        Q(5);tick(6,'jump');tick(3,'dash');const before=sample();
        expect(!p.onGround&&before.hud.includes('3/3'),'空中冲刺未攒梭 '+JSON.stringify(before));
        E();const r=sample();
        expect(r.e===before.e&&p.velocity.y>=6,'空中消耗两梭未返还 '+JSON.stringify({samples,velocity:p.velocity,air:!p.onGround,dash:p.isDashing,spells,denied,damage}));
        hit(units[0],true);E();const twice=sample();
        expect(twice.e===before.e-1,'同一次腾空重复返还');
        tick(115);sample();expect(p.onGround,'未落地');
        break;
      }
      case 'wok':{
        p.invulnerableTime=0;p.takeDamage(1,'none',null);p.takeDamage(1,'none',null);p.takeDamage(1,'none',null);
        expect(sample().hud.includes('3/3'),'承伤未攒满火候');
        const old=units[0].velocity.clone();
        Q(46);sample();
        expect(units[0].velocity.distanceTo(old)<.01,'贴身灶仍有击退');
        expect(tally('simmer',155)===6,'三层近灶未追震两人 '+JSON.stringify(damage.slice(-6)));
        break;
      }
      case 'stove':{
        E(28);E(28);const placed=sample();
        expect(placed.hud.includes('蒸笼 × 2')&&placed.hud.includes('3/3'),'双笼未生火 '+JSON.stringify(placed));
        Q(35);sample();
        expect(tally('stove',102)===12&&!tally('simmer',68),'两笼三层两人命中数应为12 '+JSON.stringify(damage.slice(-6)));
        break;
      }
      case 'simmer':{
        p.invulnerableTime=0;
        p.takeDamage(1,'none',null);p.takeDamage(1,'none',null);p.takeDamage(1,'none',null);
        sample();Q(18);const saved=sample();
        expect(saved.hud.includes('2/3')&&tally('simmer',68)===2,'未保留两层 '+saved.hud);
        p.takeDamage(p.shield+1,'none',null);const burst=sample();
        expect(burst.shield===48&&!burst.hud.includes('3/3'),'反击与慢炖的结算顺序错误 '+JSON.stringify(burst));
        tick(1);sample();expect(p.shield===60,'破盾反震后未回盾');
        break;
      }
    }
    expect(!denied.length,'技能被拒绝 '+denied.join(','));
    expect(damage.length>0&&damage.every(x=>Number.isFinite(x.dealt)),'伤害数据缺失');
    const procs={};
    for(const {tags,base} of damage)if(tags.length){
      const key=tags.at(-1)+' ('+base+')';procs[key]=(procs[key]||0)+1;
    }
    // Two identical redraws keep WebGL and the DOM in sync for the inspection image.
    p.pitch=-.16; c.ui.update(dt);
    const frame=g.frame;
    g.frame=()=>g.render();
    window.endTrialFrame=()=>{g.frame=frame;};
    return {hero:p.hero.name,opening,master:t.book(id).find(q=>q[0]===master)[1],plan,seed,spells,procs,samples};
  }finally{off.forEach(f=>f());}
}
const output={};
const errors=[];
try {
  if(server)await server.listen();
  const url=port?'http://127.0.0.1:'+Number(port)+'/':server.resolvedUrls.local[0];
  mkdirSync(shots,{recursive:true});
  b=await launch({width:1600,height:900});
  await b.goto(url+'?debug&uishots');
  await until('window.__ctx?.ui?.root?.router?.top?.id==="main-menu"',90000);
  await b.eval('document.fonts.ready.then(()=>true)');
  for(const args of builds){
    const [hero,opening,plan]=args, master=plan.split(' ').at(-1);
    if(process.argv[4]&&!process.argv[4].split(',').includes(master))continue;
    await evaluate((id,branch)=>window.__game.startRun(id,branch),hero,opening);
    await until('__game.state==="playing"&&__ctx.run.time>1.1&&__ctx.player.onGround',90000);
    try{
      const summary=await evaluate(encounter,...args);
      output[master]=summary;
      await until('typeof window.endTrialFrame==="function"');
      await b.shot(join(shots,master+'.jpg'),94);
      console.log('通过',summary.hero,summary.master,'·',summary.spells.join(' → '),summary.samples.map(s=>s.hud).join(' | '));
    }catch(error){
      const msg=String(error).slice(0,470);
      console.error('失败',master,msg); errors.push(master+' '+msg);
    }
    await b.eval('window.endTrialFrame?.();delete window.endTrialFrame;window.__game.toMenu();true');
    await until('__ctx.ui.root.router.top?.id==="main-menu"');
  }
  const unexpected=b.logs.filter(l=>/threw|Uncaught|TypeError|WebGL: INVALID|GL_INVALID|shader error/i.test(l));
  writeFileSync(join(shots,'trade-check.json'),JSON.stringify({results:output,errors,unexpected},null,2)+'\n');
  assert.deepEqual(errors,[]);
  assert.deepEqual(unexpected,[]);
  assert.equal(Object.keys(output).length,process.argv[4]?process.argv[4].split(',').length:builds.length);
}finally{await b?.close();await server?.close();}
