import * as T from 'three';
import type { GameContext, Interactable } from '../../core/types';
import { relicPlace, type Hall, type Setting } from './palace';
import type { Stone } from './stone';
import { arc,bark,beam,brass,cable,cedar,crane,diamond,gild,iron,ivory,knot,lantern,metal,patina,rod,silk,sides,stud,timber,vermilion,wine } from './craft';
import { handbell,jug,tea } from './keepsakes';

/** 十二人的出路与第十三盏灯。支线补叙父女和誓文，跳过紫门仍能读完主线。 */
export const MEMORIES:Record<Setting,[title:string,first:string,last:string]>={
  ferry:    ['浸湿的渡簿','下城进了水。末班船，百姓十二，带路的将军一人。','过泉领灯，一人一盏。共十三盏。'],
  wick:     ['灯架上的刻痕','架上十三枚铜钩，十二道新划痕朝着沙口。','最矮的钩上还缠着一截红绳，绳头朝里。'],
  tree:     ['灯匠的手记','将军叫我把十二盏灯上的铃都摘了。','临走又折回来，说铃给他，一个也别落下。'],
  workshop: ['没烧完的灯纸','“爹，别人的灯都是白绳。我在你的灯底下打了两个红结。','等你走到沙口，我一眼就能认出来。”'],
  pen:      ['驯兽人的木牌','守陵兽双目封泥，闻铃便追。','栏门已破。带孩子的，千万别出声。'],
  bell:     ['裂钟下的红绳','一串小铃铛卡在钟口，数了数，正好十二个。','爪痕全都朝着那一串铃。过台阶的鞋印，一双也没乱。'],
  sluice:   ['闸工的水尺','水涨到第三道刻线，沙口就要灌满了。','东闸能截住水，可绞盘在闸里头。'],
  jade:     ['断成两截的玉扣','半枚腰扣楔死了闸轮。露在外头的一面刻着“焚甲”。','闸外有十二双湿鞋印。闸内，只有一双铁靴。'],
  archive:  ['守陵旧誓','“执印者，以身守闸。身死，魂系于甲。','月升则起，甲碎方休。”'],
  coffins:  ['悬棺匠的工账','给将军做的棺，用了四挂铜链，至今一挂也没吃重。','我昨夜来换销子，听见祭台上又响起了铁靴声。'],
  vigil:    ['更夫的灯油账','每晚月亮一出来，那副甲就提着灯去守闸。','我给它添了七年的油。它还在等沙口报平安。'],
  inn:      ['压在茶碗下的信','“爹，我们十二个都到了。我如今也能撑船了。','从前你在渡口等我，往后换我在沙口等你。”'],
  moon:     ['甲缝里的纸鹤','甲缝里落出一只纸鹤。翅上两个“正”字，外加两笔。','翻开折缝，里面只有四个字。“十二俱安。”'],
  pass:     ['渡簿的最后一行','沙口的渡簿上，十二个人名后面一直空着一行。','今天添上了“焚甲”。旁边一行小字。“爹，到岸了。”'],
};

/** 故事承载在现场遗物上。门厅用小案，工坊用粗板，祭台的几座石龛则留有供奉的痕迹。 */
function base(b:Stone,setting:Setting) {
  const shrine=['tree','bell','jade','vigil','moon'].includes(setting);
  const madeByHand=['pen','workshop','sluice','coffins'].includes(setting);
  const wood=shrine?iron:madeByHand?bark:timber;
  if(shrine) {
    b.block(0,0,0,1.246,.115,.849,b.dark,.032);
    b.block(0,.108,0,1.133,.115,.769,metal,.028);
    b.block(0,.214,0,1.036,.599,.664,b.wall,.051);
    for(const s of sides) {
      b.block(s*.457,.232,0,.092,.587,.739,brass,.018);
      b.block(s*.345,.27,.342,.027,.478,.056,metal,.011);
    }
    arc(b,0,.496,.35,.244,.199,.024,brass,18);
    diamond(b,0,.497,.383,.119,.156,setting==='jade'?0x54f8b4:0xe99249,true);
  } else {
    for(const i of sides)for(const j of sides){
      b.block(.46*i,0,.28*j,.14,.9,.13,wood,.025);
      b.block(.46*i,.013,.28*j,.2,.146,.2,madeByHand?cedar:brass,.024);
      b.block(.46*i,.68,.28*j,.21,.08,.23,cedar,.02);
    }
    b.block(0,.21,0,1.03,.11,.19,wood,.02);
    if(madeByHand)for(const d of sides)beam(b,[-.389*d,.166,0],[.482*d,.809,0],.084,.101,cedar,.015);
    else {
      b.block(.21,.71,.398,.33,.21,.058,brass,.022);
      b.block(.21,.74,.434,.22,.13,.04,iron,.01);
      b.block(.21,.771,.46,.1,.08,.02,gild,.01);
    }
  }
  b.block(0,.77,0,1.17,.17,.76,wood,.04);
  b.block(0,.926,0,1.28,.048,.83,brass,.015);
  if(madeByHand)for(let i=0;i<5;i++)b.block(0,.965,(i-2)*.17,1.31,.085,.164,i%2?timber:cedar,.015);
  else b.block(0,.965,0,1.31,.085,.86,wood,.025);
}

// 卷上用短句，靠近俯视时也能读到。三列正文从右向左，印记落在最末列。
const LABELS:Record<Setting,[string,string,string,string]> = {
  ferry:   ['渡簿','末班渡船','百姓十二人','引路一人'],
  wick:    ['领灯','过泉领灯','每人一盏','共十三盏'],
  tree:    ['手记','取灯下铃','尽交将军','共十二枚'],
  workshop:['家书','爹的灯上','有我打的','两个红结'],
  pen:     ['禁声','封其双目','闻铃便追','切莫出声'],
  bell:    ['引铃','裂钟之下','铃犹未绝','人已过关'],
  sluice:  ['水志','水至三刻','须闭东闸','绞盘在内'],
  jade:    ['焚甲','以玉为楔','止水于此','人已出闸'],
  archive: ['旧誓','身死守闸','魂系于甲','甲碎方休'],
  coffins: ['工账','悬链四挂','空棺一具','归期未定'],
  vigil:   ['油账','月升添油','夜夜守闸','至今七载'],
  inn:     ['平安','爹别担心','我们到了','我会撑船了'],
  moon:    ['俱安','末班渡船','过闸十二','十二俱安'],
  pass:    ['到岸','行人十二','今日又添','一盏红灯'],
};

// 两岸是同一册渡簿。每个人都能在另一头找到名字，只有最左一栏后来补了朱墨。
const passengers=['阿渡','石生','许平','许安','罗婶','云娘','春和','小满','沈青','姜柏','叶荷','祝川'];
function registerPage(b:Stone,arrived:boolean) {
  b.at(-.421,1.056,.081,.037,()=>{
    b.block(0,0,0,.376,.036,.506,patina,.004);
    b.parchment(()=>b.block(0,.034,0,.354,.019,.486,silk,.004));
    b.at(0,.055,0,0,()=>{
      for(let i=0;i<6;i++)b.block(-.155+i*.062,-.208,0,.0025,.416,.001,0xb07956,0);
      for(let i=0;i<5;i++)b.block(0,-.21+i*.105,0,.308,.0026,.001,0xb07956,0);
      passengers.forEach((name,i)=>b.write(name,.124-.062*Math.floor(i/4),.156-i%4*.105,.002,.048,bark));
      if(arrived){
        b.write('焚甲',-.062,.156,.002,.049,wine);
        b.write('爹到岸了',-.124,.109,.002,.043,wine);
      }
      b.block(.003,.216,0,.277,.009,.002,wine,0);
    },1,0,-Math.PI/2);
    rod(b,[-.173,.072,.227],[.158,.073,.246],.011,bark);
    rod(b,[-.173,.072,.227],[-.198,.071,.226],.014,brass);
    rod(b,[-.198,.071,.226],[-.258,.032,.222],.016,arrived?vermilion:iron,.001);
  });
}

function prop(b:Stone,setting:Setting) {
  if(setting==='ferry'||setting==='pass')return registerPage(b,setting==='pass');
  // 把与文字对应的实物摆在卷轴左侧，留出靠近察看的空间。
  b.at(-.433,1.054,.117,-.271,()=>{
    switch(setting) {
      case 'wick':
        arc(b,0,.149,0,.111,.068,.051,brass,12,2.487,6.953);
        stud(b,-.081,.228,-.003,.052,gild);
        b.block(-.076,.012,-.034,.097,.232,.108,bark,.012);
        knot(b,.062,.128,.113,.49);
        break;
      case 'tree':case 'vigil':
        jug(b,0,0,0,.536,patina);
        break;
      case 'workshop':
        b.vessel(0,.01,0,[[0,.119],[.034,.112],[.29,.106],[.317,.12]],wine,10);
        for(let j=0;j<2;j++)b.vessel(0,.295*j,0,[[0,.131],[.026,.129]],cedar);
        cable(b,[0,.15,.103],[-.014,.024,.363],.066,.011,vermilion);
        knot(b,.008,.018,.369,.578);
        break;
      case 'pen':
        b.block(0,.016,0,.237,.306,.161,bark,.022);
        b.write('禁',0,.161,.087,.201,ivory);
        for(const j of sides)rod(b,[.102*j,.121,-.074],[.261*j,.018,.102],.019,brass);
        break;
      case 'bell':
        b.at(0,.107,-.035,.243,()=>handbell(b,0,0,0,.483),1,0,-1.474);
        cable(b,[-.158,.006,.38],[-.045,.137,-.137],.032,.021,vermilion);
        break;
      case 'sluice':
        b.block(0,0,-.132,.169,.609,.069,brass,.014);
        for(let j=0;j<13;j++)b.block(j%4?-.041:0,.076+.039*j,-.089,j%4?.079:.174,.014,.014,j===12?vermilion:ivory,0);
        break;
      case 'jade':
        arc(b,0,.205,0,.203,.089,.123,0x279572,16,.21,4.487);
        arc(b,0,.205,.126,.162,.137,.009,0x93ffd1,16,.21,4.487,true);
        b.block(0,0,.036,.234,.056,.199,metal,.021);
        break;
      case 'archive':case 'coffins':
        for(let i=0;i<3;i++){
          b.block(0,.062*i,.036,.231,.066,.371,i%2?metal:patina,.011,i*.073);
          b.block(0,.062*i+.012,.221,.214,.038,.014,silk,.004);
        }
        break;
      case 'inn':
        b.block(.099,0,-.016,.439,.009,.216,silk,.003);
        b.block(.139,.01,-.016,.339,.004,.168,ivory,.002);
        tea(b,0,.014,0,.643);
        b.air('steam',0,.127,0,.107,.307,ivory,.281,3);
        break;
      case 'moon':
        for(let j=0;j<3;j++) {
          b.at(0,.021+j*.062,0,j*.266,()=>{
            b.block(0,0,0,.313,.057,.216,iron,.017);
            b.block(0,.029,.121,.29,.041,.048,brass,.009);
            b.vessel(.074,.059,.018,[[0,.029],[.024,.017]],gild);
          });
        }
    }
  });
}

export function readingDesk(b:Stone) {
  const r=b.room, p=relicPlace(r);
  b.at(p.x-r.x,p.y,p.z-r.z,-Math.sign(p.x-r.x)*.21,()=>{
    b.shade(0,0,1.2,.89,.75);
    base(b,r.setting);
    b.block(-.39,1.02,-.314,.066,1.27,.063,timber,.014);
    b.block(-.396,2.24,-.284,.713,.069,.083,brass,.013);
    lantern(b,-.42,2.11,-.234,.513,0xffbf61);
    prop(b,r.setting);
    b.at(.136,1.071,.072,.11,()=>{
      b.block(0,-.021,0,.707,.021,.504,0xa4744d,.004);
      b.parchment(()=>b.block(0,0,0,.702,.015,.51,silk,0));
      for(const s of sides) {
        b.block(s*.318,0,0,.036,.023,.5,vermilion,0);
        b.at(s*.329,.038,0,0,()=>b.vessel(0,-.288,0,[[0,.042],[.576,.042]],ivory),1,0,Math.PI/2);
      }
      b.at(0,.018,0,0,()=>{
        const [title,...body]=LABELS[r.setting];
        for(const s of sides)b.block(0,.21*s,0,.583,.006,.0015,0xaa593e,0);
        b.block(.112,-.203,0,.004,.411,.0015,0xaa593e,0);
        b.write(title,.205,-.024,.001,.112,bark);
        for(const [i,line] of body.entries())b.write(line,.048-.107*i,.159-line.length*.031,.002,.071,bark);
        b.block(-.229,-.171,0,.066,.069,.003,vermilion,.001);
        b.write('渡',-.228,-.136,.006,.063,silk);
      },1,0,-Math.PI/2);
    });
    b.memento(()=>{
      b.at(.303,1.097,-.146,-.594,()=>{
        crane(b,0,0,0,1,0,ivory,r.setting==='moon');
        b.vessel(0,.244,.214,[[0,.071],[.035,.056]],vermilion);
        cable(b,[0,.252,.263],[-.147,.054,.383],.026,.015,vermilion,5);
        rod(b,[-.147,.054,.383],[-.246,.039,.53],.023,vermilion,.004);
      },.46);
    });
    if(r.setting==='pass') {
      for(const sign of sides) {
        cable(b,[0,1.049,.413],[sign*.185,.923,.473],.014,.014,vermilion,4);
        knot(b,sign*.185,.923,.476,.611);
      }
    } else knot(b,-.16,.878,.47,.639);
  });
}

export interface Reading {
  hall:Hall; item:Interactable; wasRead:()=>boolean;
  update:(available:boolean)=>void;
  dispose:()=>void;
}

export function reading(ctx:GameContext,hall:Hall):Reading {
  const p=relicPlace(hall),[title,a,b]=MEMORIES[hall.setting];
  const flag='palace.read.'+hall.setting;
  let open=false;
  const item:Interactable={
    enabled:false, radius:2.58, position:new T.Vector3(p.x,p.y+1.2,p.z),
    prompt:()=>open?{title,subtitle:'渡灯记 · 收起',lines:[a,b],color:'#ffda91',reading:true}:{
      title:(ctx.run.flags[flag]?'重读 · ':'查看 · ')+title, subtitle:'纸鹤旁的旧物 · 渡灯记', color:'#ffd58a',
    },
    onInteract:()=>{
      if(!item.enabled || !ctx.player.alive || ctx.game.state!=='playing')return;
      open=!open;
      if(!open)return;
      if(!ctx.run.flags[flag]){
        ctx.run.flags[flag]=1;
        ctx.fx.burst(item.position,0xffce81,16,1.16,.98,.054,-.32);
      }
      ctx.audio.play('scroll_get',{volume:.48,position:item.position});
    },
  };
  return {
    hall,item,wasRead:()=>!!ctx.run.flags[flag],dispose:ctx.interact.add(item),
    update(available){
      item.enabled=available;
      if(!available || ctx.interact.current!==item)open=false;
    },
  };
}
