import { BRIDGE } from './devices';
import { Stone, tau, type Point } from './stone';
import type { Piece } from './palace';
import { arc, banner, bark, brass, cable, chain, diamond, disc, gild, iron, ivory, knot, lantern,
  metal, patina, rod, sides, silk, stud, timber, vermilion, wine } from './craft';
import { eaves, swag } from './eaves';
import { ash, jug, print, register } from './keepsakes';

const lacquer=0x582839, cold=0x6adbe0;

function casket(b:Stone,empty:boolean) {
  const lid=()=>{
    b.block(0,0,0,4.88,.188,2.132,metal,.078);
    b.block(0,.173,0,4.921,.081,2.156,metal,.021);
    b.block(0,.243,0,4.681,.246,2.029,lacquer,.108);
    b.block(0,.478,0,4.312,.043,1.782,bark,.016);
    for (const s of sides) {
      for(const d of sides) {
        b.block(s*1.797,.498,d*.624,.316,.064,.256,metal,.019);
        b.vessel(s*1.793,.551,d*.624,[[0,.081],[.062,.067]],brass,7);
      }
      b.block(s*1.43,.503,0,.117,.036,1.776,metal,.013);
    }
    b.at(0,.527,0,0,()=>{
      diamond(b,0,0,.024,.449,.518,metal);
      diamond(b,0,0,.027,.338,.396,iron);
    },1,0,-tau/4);
  };
  b.shade(0,0,4,2.574,empty?.91:.35);
  b.block(0,0,0,4.289,.297,1.879,bark,.088);
  b.block(0,.218,0,4.449,.149,1.975,metal,.062);
  b.block(0,.354,0,4.124,.044,1.76,iron,.011);
  for(const d of sides){
    // 两侧棺帮为外斜漆木板，空棺能从上方看清铺底与榫头。
    b.at(0,.324,.82*d,0,()=>{
      b.block(0,0,0,4.198,1.067,.19,lacquer,.036);
      b.block(0,.925,0,4.521,.145,.267,bark,.032);
      b.block(0,1.019,0,4.545,.084,.299,metal,.026);
    },1,0,d*.115);
    b.block(2.023*d,.343,0,.341,1.044,1.935,timber,.061);
    b.at(2.19*d,.843,0,d*tau/4,()=>{
      b.block(0,-.51,.015,1.771,.973,.098,metal,.028);
      arc(b,0,0,.061,.419,.315,.096,iron,14);
      diamond(b,0,0,.139,.211,.237,patina);
    });
    b.at(0,0,0,d>0?0:Math.PI,()=>{
      for(const s of sides) {
        const x=1.583*s;
        b.block(x,.277,1.007,.243,1.173,.201,metal,.034);
        b.block(x,1.265,0,.286,.151,2.279,metal,.044);
        for(const h of [.412,.736,1.281])stud(b,x,h,1.108,.064,brass);
        arc(b,x,1.186,1.135,.208,.122,.115,brass,12);
      }
      b.block(0,.309,1.023,.775,1.036,.139,bark,.022);
      if(!empty) {
        diamond(b,0,.842,1.126,.462,.591,brass);
        diamond(b,0,.842,1.133,.353,.459,b.dark);
        diamond(b,0,.842,1.145,.169,.297,patina);
      } else {
        b.block(0,.294,1.159,.513,1.072,.062,metal,.022);
        b.write('焚甲',0,.827,1.196,.38,0xb28363);
      }
    });
  }
  if(!empty) b.at(0,1.403,0,0,lid);
  else {
    // 仍能看见空堂和归期签。纸鹤留给真正可读的手记。
    b.at(0,1.422,-.743,0,()=>b.at(0,0,-1.068,0,lid),.974,0,1.476);
    for(const s of sides) {
      rod(b,[1.264*s,1.386,-.813],[1.824*s,1.386,-.813],.127,brass);
      b.block(s*1.557,1.346,-.769,.222,.43,.212,metal,.021);
    }
    b.block(0,.395,0,3.76,.469,1.497,0x382031,.074);
    b.block(-1.387,.846,0,.83,.297,1.46,wine,.093);
    b.at(-.972,2.492,-.056,0,()=>{
      b.block(0,-.771,0,.396,1.412,.083,bark,.016);
      b.write('归期未定',0,-.096,.051,.274,0x9d7966);
      stud(b,0,.551,.043,.048,gild);
    },1,-.161);
  }
}

export function emptyTomb(b:Stone,p:Piece) {
  const x=p.x-b.room.x,z=p.z-b.room.z;
  b.at(x,p.y,z,0,()=>{
    casket(b,true);
    for(const d of sides) {
      chain(b,[d*1.528,1.126,1.148],[d*1.92,.131,1.596],.117,.086,brass);
      chain(b,[d*1.92,.128,1.596],[d*1.053,.108,2.203],.115);
    }
    ash(b,.02,0,1.636,1.12);
  },.824);
}

// 两头的铜墩都能作掩体。西墩保留起重辘轳，东墩拴着断过又接上的缆绳。
function capstans(b:Stone){
  b.at(-8.54,2,-6,0,()=>{
    b.block(0,0,0,1.632,.257,1.332,bark,.061);
    for(const s of sides){
      b.block(s*.614,.138,0,.266,1.299,1.245,bark,.061);
      for(const y of [.288,1.074,1.33]){
        b.block(s*.614,y,0,.289,.093,1.283,brass,.024);
      }
    }
    rod(b,[-.825,.861,0],[.825,.861,0],.402,iron,.402,12);
    for(let i=-4;i<=4;i++){
      const x=.106*i;
      rod(b,[x-.048,.861,0],[x+.048,.861,0],.462,i%2?gild:brass,.456,12);
    }
    for(const side of sides)b.at(.755*side,.861,0,side*tau/4,()=>{
      disc(b,0,0,.025,.619,metal,16);
      arc(b,0,0,.036,.613,.521,.039,brass,16);
      arc(b,0,0,.079,.494,.451,.014,iron,24);
      for(let j=0;j<8;j++)stud(b,.373*Math.cos(j*tau/8),.373*Math.sin(j*tau/8),.04,.063,gild);
      diamond(b,0,0,.057,.264,.264,gild);
      diamond(b,0,0,.059,.167,.167,wine);
    });
    chain(b,[.14,.914,-.44],[.14,6.86,-.44],.148,0,brass);
    b.shade(0,0,2.218,1.917,.68);
  });
  b.at(3.734,2.4,-11.81,0,()=>{
    b.block(0,0,0,1.273,1.151,1.131,bark,.074);
    for(const y of [.069,.849,1.079]){
      b.block(0,y,0,1.299,.125,1.142,brass,.024);
      for(const s of sides)stud(b,.474*s,y+.061,.576,.049,metal);
    }
    for(const s of sides){
      rod(b,[.42*s,.14,.571],[.42*s,1.142,.577],.037,iron);
      cable(b,[-.551,1.173,.52*s],[.528,1.194,.522*s],.057,.041,vermilion);
    }
    diamond(b,0,.552,.579,.291,.316,brass);
    knot(b,0,.689,.616,.612);
    b.shade(0,0,1.71,1.52,.83);
  });
  const a:Point=[-8.393,8.86,-6.44],d:Point=[4.94,8.87,-6.49];
  chain(b,a,d,.139,.642,brass);
  for(const [x,y,z] of [a,d]){
    arc(b,x,y,z-.18,.516,.292,.39,brass,14);
    rod(b,[x,y,z-.258],[x,y,z+.317],.142,metal);
  }
}

function suspended(b:Stone) {
  const h=b.room.height;
  capstans(b);
  for(const s of sides) {
    const x=s*8.327;
    b.air('mist',x,3.919,.913,11.484,2.373,0x6dddf4,.081,3);
    b.block(x,h-1.03,0,1.029,1.04,31.13,bark,.078);
    // 东侧为可动棺桥，西侧只留一座旧棺，桥上垂下两道引路的绢幡。
    const lift=s===1;
    const z=lift?BRIDGE.z:-9.021,base=lift?BRIDGE.top+BRIDGE.drop-2.02:6.073;
    const u=lift?BRIDGE.x:-7.687,yaw=lift?Math.PI/2:-.213;
    b.at(u,0,z,yaw,()=>{
      b.block(0,h-1.561,0,6.031,.64,3.357,iron,.069);
      for(const d of sides)b.block(d*1.6,h-1.626,0,.619,.281,3.482,brass,.051);
      // 下放时，原先收在顶梁里的四段链随棺滑出。
      const move=()=>{
        for(const d of sides)for(const t of sides){
          const p:Point=[d*1.601,h-1.444+(lift?BRIDGE.drop:0),t*1.332],q:Point=[1.579*d,base+1.199,1.177*t];
          chain(b,p,q,.164,0,lift?brass:metal);
        }
        b.at(0,base,0,0,()=>casket(b,false));
        if(lift)for(const d of sides) {
          banner(b,d*1.11,base+1.809,1.151,.369,1.751+b.random()*.835,silk,wine,true);
        }
      };
      if(lift)b.part('棺桥',move);else move();
      b.shade(0,0,4.66,2.673,.256,0,cold);
      if(lift)b.lamp(0,base-.562,0,5.78,cold,.31);
    });
  }
  for(let j=3;j<9;j++){
    const z=9.573-1.709*j;
    print(b,.97*Math.sin(z*.48)+(j%2?.22:-.24),0,z,.412*Math.cos(z*.48),j%2===0,1.391,b.dark,true);
  }
}

/** 甲士托灯，头冠和肩甲在受光后有铜色轮廓，胸前束带和手指围住灯托。 */
function sentinel(b:Stone,tall:boolean) {
  const plate=0x31505a,band=0x766444,slate=0x213440,shine=0x5e7882;
  b.vessel(0,1.14,-.229,[[0,1.47],[1.21,1.63],[2.75,1.022],[4.622,1.563],[5.052,.911]],slate,10);
  b.vessel(0,4.58,-.131,[[0,1.273],[.671,1.74],[1.34,1.807],[1.67,.911]],plate,10);
  for(const d of sides) {
    b.block(.786*d,1.193,.741,1.096,.626,1.891,plate,.146);
    b.block(.786*d,1.541,.769,1.138,.169,1.926,band,.06);
    b.block(.786*d,1.651,.356,.94,1.35,1.137,slate,.124);
    for(let j=0;j<4;j++){
      const u=1.038+j*.137;
      b.at(u*d,3.899-j*.415,.517,d*.274,()=>{
        b.block(0,0,0,1.186,.649,.903,j%2?plate:slate,.083);
        b.block(0,.021,.436,1.227,.102,.136,band,.032);
        for(const s of sides) stud(b,s*.437,.34,.433,.065,brass);
      });
    }
    const y=tall?5.76:5.573;
    b.at(1.743*d,y,-.16,-d*.07,()=>{
      b.block(0,-1.441,0,1.078,1.717,1.162,slate,.127);
      for(let k=0;k<3;k++){
        b.block(.089*d*k,-.869+.359*k,.021,1.346+.132*k,.477,1.796,k%2?slate:plate,.084);
        b.block(.089*d*k,-.88+.359*k,.021,1.391+.132*k,.128,1.837,band,.04);
        for(let i=-1;i<2;i++)stud(b,.081*d*k+i*.432,-.633+.359*k,.914,.077,brass);
      }
      const lip=(a:number[][])=>a.map(([u,v])=>[d*u,v]);
      b.relief(0,0,-.6,lip([[-.72,.386],[.86,.62],[1.14,1.144],[1.002,.041],[-.61,.127]]),1.479,shine);
      b.relief(0,0,.886,lip([[-.63,.343],[.883,.581],[1.14,1.079],[1.014,.398],[-.587,.179]]),.069,brass);
    });
    const elbow:Point=[d*1.819,4.61,.303],hand:Point=[d*.626,4.383,1.571];
    rod(b,elbow,hand,.467,band,.319,9);
    for(let j=0;j<3;j++){
      const a:Point=[d*(1.738-j*.347),4.588-j*.075,.424+j*.39];
      rod(b,a,[a[0]-.26*d,a[1]-.052,a[2]+.334],.505-j*.046,j===1?band:slate,.471-j*.039,8);
    }
    b.block(d*.488,4.051,1.588,.679,.569,.619,shine,.116);
    for(let i=0;i<4;i++)b.block(d*(.264+.149*i),4.243,1.903,.143,.338,.177,plate,.047);
    // 分叉的冠沿和角由三段石材折向上方。
    b.relief(0,0,-.074,[[.52,7.048],[1.198,7.268],[1.622,7.977],[1.264,7.037],[.81,6.75]].map(([u,v])=>[d*u,v]),.361,band);
    rod(b,[d*.667,7.151,0],[d*1.366,7.833,0],.271,brass,.192,7);
    rod(b,[d*1.366,7.833,0],[d*1.119,8.456,.121],.205,brass,.104,7);
    rod(b,[d*1.119,8.456,.121],[d*.739,8.778,.317],.113,brass,.016,6);
    b.block(d*.77,6.129,.17,.433,1.293,1.076,plate,.085,d*.314);
    for(let j=0;j<3;j++){
      b.block(d*(.999-j*.054),6+j*.331,-.074,.339,.417,1.137,j%2?band:slate,.056,d*.117);
    }
  }
  for(let j=0;j<4;j++){
    b.block(0,2.059+j*.509,1.187-j*.076,1.287-j*.072,.613,.34,wine,.064);
    b.block(0,2.064+j*.509,1.36-j*.076,1.287-j*.072,.063,.093,brass,.014);
  }
  diamond(b,0,3.084,1.391,.32,.727,brass);
  diamond(b,0,3.109,1.398,.164,.45,slate);
  b.vessel(0,4.409,1.545,[[0,.581],[.194,.766],[.294,.802],[.391,.49]],metal,10);
  lantern(b,0,5.837,1.526,.94,0xffb445,false,true);
  b.block(0,6.246,.207,1.473,1.231,1.209,b.dark,.24);
  b.vessel(0,7.124,-.077,[[0,1.104],[.372,.939],[.716,.541],[.904,.109]],plate,11);
  b.vessel(0,7.123,-.077,[[0,1.12],[.113,1.087]],brass,11);
  for(const d of sides) {
    b.relief(0,6.232,.783,[[.027,.538],[.623,.743],[.63,.208],[.136,-.09]].map(([x,y])=>[d*x,y]),.142,plate);
    b.relief(0,6.964,.838,[[0,.126],[.952,.438],[.679,.064],[.153,-.096]].map(([x,y])=>[d*x,y]),.253,band);
    b.face(0xffb94e,[[d*.102,6.801,.957],[d*.502,6.939,.955],[d*.42,6.819,.956],[d*.167,6.709,.958]],1,true);
  }
  b.relief(0,0,.97,[[0,7.855],[.347,7.327],[0,6.924],[-.348,7.327]],.167,brass);
  diamond(b,0,7.328,1.154,.143,.242,slate);
}

function censer(b:Stone,x:number,y:number,z:number,s:number){
  b.at(x,y,z,0,()=>{
    for(let i=0;i<3;i++){
      const t=tau*i/3;
      rod(b,[Math.cos(t)*.593,0,Math.sin(t)*.593],[Math.cos(t)*.435,.62,Math.sin(t)*.435],.116,metal,.184);
    }
    b.vessel(0,.372,0,[[0,.416],[.129,.756],[.476,.782],[.674,.561],[.726,.763],[.831,.739],[.823,.642],[.624,.48]],patina,12);
    b.vessel(0,.976,0,[[0,.614],[.13,.674]],metal,12);
    for(const [h,r] of [[.54,.775],[.961,.688],[1.122,.802]])b.vessel(0,h,0,[[0,r],[.073,r-.012]],brass,12);
    for(const d of sides) arc(b,d*.862,1.124,-.056,.289,.182,.136,brass,12);
    for(let j=-2;j<=2;j++){
      const h=1.944+b.random()*.383;
      rod(b,[j*.074,1.101,0],[j*.138,h,0],.023,timber,.019);
      b.vessel(j*.138,h,0,[[0,.029],[.074,.024]],0xff5b37,6,true);
    }
    b.air('steam',0,1.927,0,.716,2.794,0xbedfff,.199,10,[.841,0,.251]);
    b.shade(0,0,1.117,1.153,.811);
  },s);
}

function vigil(b:Stone) {
  for(const s of sides) {
    const x=s*(b.room.w/2-3.27);
    b.at(x,2,-21.646,-s*.194,()=>{
      b.shade(0,0,5.35,4.631,.971);
      b.shade(0,1.93,5.708,6.142,.532,0,0xff853e);
      b.block(0,0,0,5.728,.37,4.599,b.dark,.144);
      b.block(0,.358,0,5.387,.607,4.259,b.wall,.136);
      b.block(0,.892,0,5.589,.193,4.461,metal,.061);
      b.block(0,1.06,0,5.538,.153,4.387,b.edge,.046);
      sentinel(b,s>0);
      b.lamp(-s*.946,5.09,3.471,10.574,0xff9d4e,.969);
      b.lamp(s*.911,9.273,-.837,8.213,0x66d3de,1.254);
      b.block(0,.388,2.172,2.743,.487,.151,b.dark,.021);
      b.write(s<0?'七年未息':'照夜长明',0,.61,2.255,.392,gild,false);
    });
    b.at(x,11.541,-21.437,-s*.091,()=>eaves(b,7.692,5.69,1.481));
    {
      const z=-19,u=s*9;
      b.block(u,13.513,z+1.516,3.678,.241,.29,brass,.046);
      banner(b,u,13.51,z+1.646,2.613,7.226,wine,gild,true);
      lantern(b,u,6.992,z+1.921,1.48,0xff9936,true);
    }
  }
  // 大殿的正脊承接将军冠上的双角。中央留出通往传送门的空间。
  b.at(0,9.524,-22.471,0,()=>eaves(b,13.181,5.469,2.385));
  b.block(0,8.542,-20.31,5.41,1.181,.44,bark,.078);
  b.block(0,8.611,-20.069,5.26,.923,.042,metal,.012);
  b.write('守陵大殿',0,9.068,-20.035,.926,ivory,false);
  for(const s of sides) {
    swag(b,[0,8.823,-20.366],[9*s,9.691,-18.326],.944,1.154);
    chain(b,[s*4.66,9.304,-21.449],[s*4.659,6.642,-21.131],.11);
    lantern(b,s*4.66,6.464,-21.097,1.108,0xff7a3e,true);
    // 七对油盏嵌入地砖，沿着守夜人七年的巡更路引到正阶，场中不立灯柱。
    for(let j=0;j<7;j++){
      const x=s*(4.15+j*.21),z=18.7-j*3.22;
      b.at(x,.018,z,0,()=>{
        arc(b,0,0,0,.31,.274,.007,metal,12);
        disc(b,0,0,.026,.103,brass,8);
      },1,0,-tau/4);
    }
    b.lamp(s*9.24,3.42,-6.9,11,0xff9e49,.75);
  }
  censer(b,-22.845,1.265,7.049,.962);
  censer(b,22.968,3.927,-17,.961);
  for(const i of [1,3,6]) {
    const x=-23.94+i*.32;
    jug(b,x,1.269,7.678,.473,i===6?wine:metal);
  }
  register(b,-22.246,1.28,7.214,-.044,.641);
  for(let j=0;j<6;j++) {
    const x=-18.39+.825*j,z=6.927-.486*j;
    print(b,x,0,z,-1.054,j%2===0,1.26,b.dark,true);
  }
}

export function burial(b:Stone) {
  if(b.room.setting==='coffins')suspended(b);
  else vigil(b);
}
