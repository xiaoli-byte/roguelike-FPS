import { Stone, tau } from './stone';
import { floorAt } from './palace';
import { arc, bark, beam, brass, cable, chain, diamond, disc, gild, iron, ivory,
  knot, metal, patina, rod, sides, silk, stud, timber, vermilion, wine } from './craft';
import { druse, grass, vine } from './growth';
import { print, register } from './keepsakes';
import { crack } from './masonry';

const aqua=0x50edd3, glaze=0x238b78, deep=0x175253;

/** 水痕穿过底座。白刻线是水工量尺，最高的刻线已经没进了绿锈。 */
function tide(b:Stone,x:number,y:number,z:number) {
  b.at(x,y,z,0,()=>{
    b.block(0,0,0,.471,4.571,.23,bark,.042);
    b.block(0,.129,.124,.341,4.212,.064,brass,.022);
    for(let i=0;i<=18;i++){
      const v=.408+i*.198,large=i%6===0;
      b.block(large?0:-.077,v,.158,large?.332:.171,large?.092:.036,.014,large?ivory:deep,0,0,large);
      if(large&&i>0)for(let j=0;j<i/6;j++)b.block(.13-j*.053,v-.189,.172,.029,.129,.014,ivory,0);
    }
    b.block(.03,3.966,.192,.473,.084,.05,vermilion,.02);
    b.block(0,4.389,0,.628,.232,.358,metal,.039);
    knot(b,.25,3.966,.213,.898);
  });
}

function channel(b:Stone,s:number) {
  const x=s*(b.room.w/2-3.27);
  b.at(x,0,-14.2,0,()=>{
    b.block(0,.005,0,4.782,.571,3.52,b.dark,.16);
    b.block(0,.567,-.921,4.398,5.613,1.481,b.wall,.151);
    b.block(0,1.114,-.171,3.521,4.981,.237,deep,.042);
    b.block(0,4.709,.192,3.38,1.181,1.057,patina,.124);
    b.block(0,4.837,.756,3.111,.887,.099,b.dark,.021);
    for(let i=-4;i<=4;i++)b.block(.316*i,4.771,.86,.091,1.121,.132,metal,.016);
    // 门锁解除，闸板顺铜槽落下，水帘消退后才看清背后的刻字。
    b.sluice(()=>{
      b.block(0,4.716,.966,3.011,1.117,.147,deep,.039);
      for(let j=-4;j<=4;j++)b.block(.326*j,4.769,1.039,.312,1.021,.092,j%2?patina:glaze,.029);
      for(const h of [4.71,5.617]) {
        b.block(0,h,1.102,3.111,.126,.132,brass,.021);
        for(let k=-2;k<=2;k++)stud(b,.622*k,h+.057,1.178,.057,gild);
      }
      arc(b,0,5.236,1.111,.293,.227,.086,brass,14);
      diamond(b,0,5.236,1.214,.141,.172,gild);
    });
    b.block(0,2.035,.113,1.101,2.526,.121,b.dark,.036);
    b.block(0,2.137,.177,.916,2.311,.071,patina,.019);
    b.write(s>0?'东闸':'西闸',0,3.298,.221,.753,ivory);
    for(const d of sides)b.block(d*1.526,4.633,1.1,.188,1.75,.177,brass,.039);
    for(const d of sides){
      b.block(d*1.89,0,0,.699,6.411,2.63,b.wall,.089);
      for(const h of [.74,4.619,5.71])b.block(d*1.89,h,0,.821,.241,2.88,metal,.041);
      b.block(d*1.56,.396,.321,.45,.476,2.57,b.edge,.096);
      b.block(d*1.13,5.686,.88,.53,.119,.383,brass,.03);
      b.block(d*1.907,1.3,1.331,.16,2.81,.047,deep,0);
      druse(b,d*1.713,.831,1.362,1.186,true,4);
      grass(b,d*1.901,.188,1.679,1.089);
    }
    // 分出多片有落差的水帘，底下是承水盘和引水篦。
    for(let j=0;j<9;j++){
      const u=-1.298+j*.312,w=.191+.142*b.random(),off=.031+b.random()*.203;
      const v=.803+off;
      b.spill(()=>{
        b.face(j%3?aqua:0x2cbea6,[[u,4.903,.879],[u+w,4.903,.879],[u+w,4.77,v+.42],[u,4.77,v+.42]]);
        b.face(j%3?0x2eae99:glaze,[[u,4.77,v+.42],[u+w,4.77,v+.42],[u+w+.116,.68,v+.602],[u-.037,.68,v+.602]]);
        b.vessel(u,.617,1.441,[[0,.287],[.261,.139],[.398,.003,.083]],aqua,6,true);
      });
    }
    b.current(()=>b.block(0,.572,.3,3.024,.096,2.876,0x1e967b,0));
    b.block(0,.116,1.717,4.73,.48,.303,b.edge,.081);
    b.block(0,.569,1.838,3.06,.106,.068,brass,.014);
    b.block(0,6.023,0,4.658,.477,3.229,b.edge,.123);
    b.block(0,6.483,0,4.858,.288,3.34,b.dark,.048);
    for(let i=0;i<5;i++)vine(b,-2.19+1.056*i,6.643,1.699,.718+2.13*b.random(),'jade');
    b.shade(0,0,4.56,3.96,.811);
    b.shade(0,2.53,3.28,4.47,.18,0,aqua);
    b.air('mist',0,1.073,1.633,5.218,1.564,0x74fee4,.136,4);
    b.air('mist',0,.426,4.164,6.641,1.719,0x24d6c6,.163,3);
    b.lamp(0,3,2.119,6.4,aqua,.28);
  });
  b.at(x,0,-9.623,0,()=>{
    b.block(0,.008,0,1.459,.019,6.91,b.dark,0);
    b.current(()=>b.block(0,.029,0,1.109,.002,6.92,glaze,0));
    for(let i=0;i<23;i++) b.block(0,.032,-3.272+i*.293,1.206,.027,.141,metal,.011);
    for(const d of sides)b.block(d*.621,.029,0,.101,.043,6.809,brass,.012);
  });
}

function wheel(b:Stone) {
  b.at(9.526,0,0,-Math.PI/2,()=>{
    b.shade(0,0,5.88,3.55,.89);
    b.shade(0,1.26,5.81,2.991,.13,0,aqua);
    b.air('mist',1.37,.45,.672,5.141,2.527,0x68ecca,.136,4);
    for(const s of sides) {
      b.block(s*2.75,0,0,2.038,.463,2.92,b.wall,.116);
      b.block(s*2.75,.45,.03,1.91,.209,2.822,metal,.051);
      b.block(s*2.75,0,1.31,.283,1.469,.403,brass,.051);
      beam(b,[s*2.792,.52,1.057],[s*.341,4.357,1.051],.357,.32,timber,.058);
      beam(b,[s*2.847,.69,1.073],[s*1.344,1.19,1.051],.374,.289,metal,.042);
      b.block(3.35*s,0,-1.019,.445,9.881,.481,patina,.066);
      chain(b,[3.38*s,9.121,-.989],[s*.286,4.514,1.137],.13,.493,metal);
      grass(b,s*3.208,.31,1.451,.821);
      for(let i=0;i<4;i++)vine(b,(.649+i*.878)*s,8.842,-.939,1.72+b.random()*2.474,'jade');
    }
    b.block(0,8.632,-.839,8.121,.541,.843,b.edge,.091);
    b.block(0,8.616,-.334,8.032,.159,.174,brass,.028);
    b.current(()=>b.block(0,.006,0,7.162,.092,1.941,0x219986,.031));
    b.rotate(0,4.361,0,'x',.169,()=>{
      for(const d of sides) {
        arc(b,0,4.361,d*.615-.074,3.684,3.338,.162,patina,48);
        arc(b,0,4.361,d*.789-.084,3.621,3.509,.064,metal,48);
        arc(b,0,4.361,d*.434,1.58,1.406,.163,metal,32);
      }
      for(let i=0;i<16;i++) b.at(0,4.361,0,0,()=>{
        if(i%2===0){
          b.block(0,.43,0,.286,3.1,.343,timber,.047);
          b.block(0,1.351,0,.514,.28,1.176,metal,.054);
        }
        b.block(0,3.285,0,.212,.498,1.587,metal,.034);
        b.at(0,3.826,0,0,()=>{
          b.block(0,-.119,0,1.048,.143,1.283,timber,.022);
          b.block(-.463,-.143,0,.112,.456,1.217,timber,.019);
          for(const d of sides)b.block(0,-.133,d*.664,1.061,.362,.09,metal,.017);
        },1,.29);
      },1,i*tau/16);
      rod(b,[0,4.361,-.886],[0,4.361,.664],.85,metal,.834,16);
    });
    rod(b,[0,4.361,-1.42],[0,4.361,1.289],.491,metal,.499,12);
    arc(b,0,4.361,1.22,.632,.487,.158,patina,16);
    tide(b,3.65,0,1.324);
    b.lamp(0,3.876,2.61,6.1,0x79ffd1,.26);
  });
}

// 分作两爿的玉璧。内外金线、断面、镂空和星点在同一弧上。
function bi(b:Stone,x:number,y:number,z:number,r:number) {
  for(const s of sides) b.at(x+s*r*.023,y+(s>0?-.108:.164),z,s*.089,()=>{
    const a=s<0?1.654:-.761,c=s<0?3.924:1.524;
    arc(b,0,0,0,r,r*.73,r*.084,glaze,27,a,c);
    for(const [radius,w,col] of [[1.019,.045,brass],[.975,.011,aqua],[.931,.009,patina],[.795,.021,deep],[.75,.021,gild]])
      arc(b,0,0,r*.085,r*radius,r*(radius-w),r*.026,col,27,a,c,col===aqua);
    for(let j=0;j<15;j++) {
      const t=a+(c-a)*(j+.5)/15;
      b.at(0,0,r*.086,0,()=>{
        const v=.866*r;
        if(j%3===1) {
          arc(b,v,0,0,.052*r,.039*r,.027*r,brass,10);
          b.kindle(()=>diamond(b,v,0,.029*r,r*.018,r*.027,aqua));
          for(const d of sides) b.face(patina,[[v,d*.066*r,.008],[v+.071*r,d*.039*r,.008],[v+.029*r,d*.056*r,.009],[v,d*.072*r,.008]]);
        } else {
          b.block(v,-.013*r,.007,.051*r,.026*r,.022*r,deep,.013);
          b.block(v,-.007*r,.023*r,.039*r,.013*r,.009*r,brass,0);
        }
        b.block(.989*r,-.009*r,.086,.084*r,.018*r,.035*r,metal,.015);
      },1,t);
    }
    for(const j of [0,1]) b.at(0,0,.091*r,0,()=>{
      for(let k=0;k<3;k++){
        const h=r*(.74+.08*k);
        b.face(aqua,[[h,0,0],[h+r*.053,(j?1:-1)*.046*r,.001],[h+.084*r,0,0]],.94,true);
      }
    },1,j?c:a);
  });
}

function lockWheel(b:Stone,s:number) {
  const x=s*(b.room.w/2-3.27);
  b.at(x,2,-14.211,-s*.187,()=>{
    b.block(0,0,0,4.799,.46,3.62,b.dark,.136);
    b.block(0,.45,0,4.54,.293,3.454,b.edge,.079);
    b.block(0,.68,-.921,4.11,5.629,1.147,b.wall,.183);
    for(const d of sides){
      b.block(d*1.91,.54,-.236,.486,5.917,1.396,patina,.08);
      b.block(d*1.91,5.834,-.236,.634,.338,1.686,brass,.06);
      chain(b,[1.816*d,5.813,.782],[1.929*d,.802,1.068],.143);
      druse(b,d*1.473,.746,1.092,1.29,true,4);
    }
    b.block(0,6.069,-.351,4.811,.51,2.02,b.edge,.116);
    b.block(0,6.568,-.342,4.267,.186,1.923,brass,.037);
    for(let i=0;i<5;i++)vine(b,-2.08+i*1.009,6.578,.67,.665+b.random()*2.025,'jade');
    const h=3.478;
    rod(b,[0,h,-.653],[0,h,.239],1.871,iron,1.874,20);
    arc(b,0,h,.221,1.925,1.492,.419,metal,32);
    arc(b,0,h,.655,1.812,1.731,.094,patina,32);
    for(let i=0;i<20;i++) b.at(0,h,0,0,()=>{
      b.block(0,1.839,.246,.262,.29,.401,metal,.036);
      if(i%2) b.block(0,.467,.273,.218,1.048,.254,patina,.036);
    },1,tau*i/20);
    rod(b,[0,h,.119],[0,h,1.02],.686,metal,.629,12);
    arc(b,0,h,1.024,.577,.506,.086,patina,12);
    if(s>0) {
      b.at(-1.46,2.151,.739,0,()=>{
        b.relief(0,0,0,[[-.769,-.458],[-.41,.062],[.031,.408],[.391,.146],[.244,-.261],[-.228,-.586]],.227,glaze);
        arc(b,-.236,-.194,.231,.384,.326,.054,aqua,12,-.73,2.941,true);
        b.write('焚甲',-.156,-.122,.24,.252,ivory);
        knot(b,-.535,-.377,.288,.924);
        cable(b,[-.534,-.419,.287],[-.658,-1.416,.719],.234,.046,vermilion);
      },1,.392);
      b.vessel(0,3.37,1.088,[[0,.127],[.199,.159],[.312,.022]],aqua,6,true);
      b.lamp(-1.37,2.326,2.35,4.56,aqua,.37);
    } else {
      b.relief(0,h,1.089,[[0,.37],[.367,-.024],[0,-.367],[-.361,-.021]],.149,deep);
      diamond(b,0,h,1.24,.151,.254,brass);
    }
    b.shade(0,0,4.74,3.85,.936);
    b.shade(0,2.129,3.68,3.76,.488,0,glaze);
  });
}

function spillway(b:Stone) {
  const r=b.room,upper=r.setting==='jade';
  for(const s of sides){
    if(upper) lockWheel(b,s);else channel(b,s);
    const w=r.w/2;
    for(const z of [-12,-4,4,12]) {
      if(!upper&&s>0&&Math.abs(z)===4)continue;
      const x=s*(w-1.46),y=floorAt(r,z+r.z,r.x+x);
      grass(b,x,y,z+.416,1.21);
      grass(b,x-.47*s,y,z-.796,.621);
      for(let i=0;i<3;i++)vine(b,x+i*.338*s,r.height-.45,z-1.05+i,.98+b.random()*4.581,'jade');
    }
    // 一道水碱沿墙脚和柱座延伸。
    for(let i=0;i<62;i++) {
      const z=i*.49-15.22,x=s*(w-.155),y=floorAt(r,z+r.z,r.x+x)+1.12;
      b.block(x,y-.43*b.random(),z,.042,.47+b.random()*.33,.491,deep,.006);
    }
  }
  if(!upper) {
    wheel(b);
    tide(b,-5.924,0,-12.318);
    for(let i=0;i<4;i++){
      const z=8.83+i*.651;
      b.shade(-4.76+i*.519,z,.61+b.random()*.56,1.47,.713,-.182);
    }
    return;
  }
  bi(b,0,6.859,-13.84,6.29);
  b.air('ray',-4.516,1.978,-7.948,9.224,11.37,0x52ffc9,.31,1,[5.169,0,-4.811]);
  b.air('mist',2.67,2.216,-12.21,11.16,2.126,0x5de3b7,.146,3);
  for(const s of sides){
    const x=s*6;
    for(let i=0;i<3;i++)vine(b,x+.219*i,12.22,-10.16,1.61+3*b.random(),'jade');
    for(let i=0;i<3;i++) {
      const z=5.918+2.661*i;
      druse(b,s*(16.93-b.random()),0,z,.892+b.random()*.865,true,4);
    }
  }
  b.lamp(0,10.519,-11.874,12,aqua,.92);
  for(let i=0;i<12;i++){
    const z=12.597-i*.944;
    const x=1.571*Math.sin(z*.209)-.588;
    for(const s of sides)print(b,x+s*.167,0,z+s*.143,.31*s,s<0,.764+i%3*.102,b.dark);
  }
  for(let j=0;j<9;j++){
    const x=2.339+1.253*j,z=-5.912-j*.759;
    print(b,x,2,z,-1.092,j%2===0,1.33,b.dark,true);
  }
  for(let i=0;i<3;i++)crack(b,11.751,2,-12.051,i*.661,2.84);
}

const violet=0xd890ff, oak=0x512f43;
function tablet(b:Stone,x:number,y:number,z:number,s:number,lit:boolean) {
  b.at(x,y,z,0,()=>{
    b.relief(0,0,0,[[-.202,0],[.201,0],[.201,.91],[0,1.068],[-.201,.91]],.12,oak);
    b.block(0,.089,.132,.313,.736,.034,b.room.light==='vault'?0x302048:iron,.01);
    diamond(b,0,.91,.127,.067,.069,brass);
    for(const [u,h,w,l] of [[0,.623,.213,.037],[0,.399,.034,.248],[.042,.499,.094,.033],[-.074,.396,.032,.167],[0,.301,.247,.034]]){
      b.block(u,h,.151,w,l,.033,lit?violet:brass,0,0,lit);
    }
    b.block(0,0,0,.503,.116,.367,metal,.028);
    b.block(0,.109,0,.46,.064,.24,brass,.016);
  },s);
}

function racks(b:Stone) {
  b.at(-12.624,0,0,Math.PI/2,()=>{
    b.shade(0,0,6.67,3.676,.914);
    b.block(0,0,-.919,7.487,6.49,.34,bark,.04);
    for(let j=0;j<5;j++){
      const h=1.647+j*1.072;
      b.block(0,h,-.301,7.56,.123,1.41,oak,.022);
      b.block(0,h+.031,.426,7.55,.065,.041,brass,.012);
      if(j===4)break;
      for(let i=-3;i<=3;i++){
        const x=1.054*i;
        b.block(x+.487,h,-.26,.077,1.176,1.309,timber,.012);
        if(i===1&&j===1) {knot(b,x,h+.238,.474,.787);continue;}
        if((i+j)%4===0) {tablet(b,x,h+.119,.061,.881,i===-2);continue;}
        if((j+i)%3) for(let k=0;k<3;k++) {
          const u=x+(k?-.218+.419*(k-1):0),v=h+(k?.342:.65),p=.311+.143*b.random();
          rod(b,[u,v,-.781],[u,v,p],.172,k===2?0xb0806b:silk,.151,8);
          disc(b,u,v,p+.003,.102,k%2?wine:oak,8);
          stud(b,u,v,p+.011,.061,gild);
        } else {
          for(let k=0;k<4;k++){
            b.block(x,h+.12+k*.155,.05,.821,.141,.764,k%2?oak:deep,.031);
            b.block(x,h+.142+k*.155,.439,.727,.063,.023,silk,0);
          }
        }
      }
    }
    for(const d of sides)b.block(3.787*d,0,-.12,.273,6.35,1.267,bark,.04);
    b.block(0,6.164,-.136,7.95,.339,1.514,metal,.06);
    b.block(0,5.803,.781,3.284,.632,.12,oak,.044);
    b.write('守陵旧誓',0,6.099,.849,.536,gild,false);
    b.block(0,1.463,.722,7.308,.179,1.169,oak,.039);
    b.block(0,.136,.083,7.24,1.457,1.09,bark,.042);
    for(const x of [-3.22,-2.28,-.26,1.277,2.881])b.block(x,0,.972,.19,1.563,.219,timber,.046);
    register(b,1.422,1.649,.686,-.144,1.136);
    register(b,-.596,1.649,.692,.183,1.039);
    b.lamp(.813,3.061,2.411,5.41,0xffb759,.28);
  });
}

function archive(b:Stone) {
  racks(b);
  for(const s of sides) {
    b.at(s*10.73,2,-13.98,-s*.127,()=>{
      b.shade(0,0,5.216,3.63,.899);
      b.shade(0,1.845,4.33,4.937,.47,0,violet);
      b.block(0,0,0,5.14,.49,3.81,b.dark,.12);
      b.block(0,.457,0,4.921,.334,3.601,b.edge,.09);
      b.block(0,.784,-.58,4.282,5.768,1.739,b.wall,.217);
      b.block(0,1.624,.312,3.434,4.559,.15,oak,.039);
      for(let j=0;j<3;j++) {
        const h=.764+j*.839,z=1.494-j*.441;
        b.block(0,.756,z,4.412,h-.59,.578,oak,.044);
        for(let i=0;i<6;i++)tablet(b,(i-2.5)*.727,h+.156,z,.804,j===0);
        b.block(0,h+.069,z+.286,4.419,.056,.049,brass,.006);
      }
      arc(b,0,4.739,.521,1.61,1.382,.176,metal,29);
      arc(b,0,4.739,.708,1.53,1.481,.033,patina,29);
      b.write(s<0?'身':'甲',0,4.741,.764,1.07,0x988090);
      b.block(0,6.576,-.486,5.081,.249,2.457,brass,.055);
      b.block(-s*1.816,3.398,.539,.493,2.223,.162,deep,.039);
      b.write(s<0?'以身守闸':'甲碎方休',-s*1.816,4.521,.635,.449,ivory);
      for(const d of sides) b.block(d*2.077,.786,.421,.271,5.829,.301,metal,.028);
      b.lamp(0,4.741,2.063,5.572,violet,.35);
    });
  }
}

export function sluices(b:Stone) {
  if(b.room.setting==='archive')archive(b);
  else spillway(b);
}
