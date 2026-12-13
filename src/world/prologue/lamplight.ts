import { Stone, tau, type Point } from './stone';
import { arc, banner, bark, beam, brass, cable, cedar, disc,
  ember, gild, iron, ivory, knot, lantern, metal, patina, rod, sides, silk, stud, timber, vermilion, wine } from './craft';
import { ash, bedroll, crate, jug, register } from './keepsakes';
import type { Fire } from './halls';
import type { Piece } from './palace';

/** 迎客照壁只剩一扇月下渡舟。画面用石色，暖光留给两盏可点的灯。 */
export function brokenScreen(b:Stone,c:Piece) {
  const {w,h}=c,large=h>2;
  b.at(c.x,0,c.z-b.room.z,0,()=>{
    b.block(0,0,0,w,.32,.968,iron,.045);
    b.block(0,.302,0,w,.122,.93,metal,.023);
    b.block(0,.417,0,w-.018,h-.59,.758,b.wall,.07);
    for(let j=0;j<4;j++){
      const width=w/4;
      b.block(-w/2+(j+.5)*width,h-.207,0,width-.012,
        large&&j<3?.204:.11,.836,b.edge,.032);
    }
    if(large) {
      const k=w/3.2;
      for(const s of sides) b.at(0,.52-.514*k,s*(.38-.38*k),s<0?Math.PI:0,()=>{
        // 照壁用同色浅刻，留出东侧的归航灯轮廓。渡舟与月轮不再镶金。
        b.block(0,.514,.39,3.021,3.315,.056,0x1a2036,.012);
        const cold=0x3e4f68;
        disc(b,0,2.39,.429,1.105,0x252e46,32);
        arc(b,0,2.39,.455,1.104,1.072,.015,cold,30,.22,3.43);
        disc(b,-.25,2.72,.453,.356,cold,20);
        for(let i=0;i<3;i++){
          const x=(i-1)*.624,y=1.79+i*.057;
          b.relief(x,y,.481+i*.02,[[-.536,0],[.019,.431+.24*i],[.616,0]],.012,[0x2b3951,0x36445c,0x1c263b][i]);
        }
        for(let i=0;i<3;i++) b.block(.149*Math.sin(i*3),1.16+.142*i,.537,1.64-.58*Math.sin(i*4),.03,.019,0x343b52,0);
        b.relief(0,1.596,.573,[[-.82,.18],[-.47,0],[.48,0],[.78,.198],[.29,.129],[-.28,.129]],.028,0x52516a);
      },k);
      b.block(.11,h-.061,0,w-.14,.087,.939,metal,.021);
      b.shade(0,0,w*.92,1.58,.81);
    }else {
      b.block(.43,h-.15,0,.59,.165,.754,b.wall,.027);
      b.block(.63,h-.02,0,.223,.097,.71,b.edge,.021);
      b.shade(0,0,w*.89,1.26,.71);
    }
  });
}

// 渡簿记载十三枚铜钩。十二道旧痕只在近处可见，第十三钩压低并系着红绳。
function hooks(b:Stone){
  b.at(8.78,.92,.35,-Math.PI*.5,()=>{
    b.block(0,.24,.097,5.69,3.36,.25,bark,.056);
    for(let i=0;i<12;i++) b.block(-2.43+i*.442,.28,.23,.433,3.2,.22,i%3?timber:cedar,.016);
    for(const i of sides) {
      b.block(i*2.76,-.26,.29,.26,4.03,.36,metal,.034);
      b.block(i*2.76,.021,.344,.34,.22,.393,brass,.034);
    }
    for(let row=0;row<3;row++) {
      const h=3.25-row*.952;
      b.block(0,h,.378,5.86,.266,.17,bark,.024);
      for(let i=0;i<4;i++){
        const u=-2.04+i*1.23;
        arc(b,u,h-.012,.49,.154,.109,.073,metal,9,.9*Math.PI,tau+.62);
        b.face(0x7f5341,[[u+.13,h-.22,.458],[u-.24,h-.31,.458],[u-.07,h-.233,.458]]);
      }
    }
    arc(b,2.18,.504,.476,.241,.158,.123,gild,14,Math.PI,6.84);
    knot(b,2.19,.314,.642,1.39);
    cable(b,[2.19,.341,.674],[2.64,-.83,1.38],.26,.041,vermilion);
    b.block(0,3.57,.309,6.26,.259,.982,metal,.045);
    b.block(0,3.82,.284,5.76,.14,.842,timber,.026);
    b.write('过泉领灯',-.107,.371,.36,.382,silk,false);
  });
}

function wick(b:Stone) {
  hooks(b);
  const z=-.89,slant=2.36;
  for(const s of sides){
    const u=z+s*slant;
    b.block(s*6.03,5.84,u,5.94,.39,.52,bark,.049);
    b.block(s*4.26,5.73,u,.54,.55,.68,brass,.052);
    beam(b,[s*8.61,4.43,u],[s*6.16,5.93,u],.26,.26,timber,.03);
  }
  // 两头残梁之间不再挂灯，玩家走近时能从暗墙上分出两盏引路灯。
  b.at(.18,1.576,1.06,.35,()=>jug(b,0,0,0,.72),1,1.55);
  b.shade(-.24,2.3,.61,1.09,.83,.86);
}

function lotusCup(b:Stone,x:number,y:number,z:number,s:number) {
  b.at(x,y,z,0,()=>{
    b.vessel(0,-.27,0,[[0,.148],[.09,.157],[.214,.41],[.324,.449],[.38,.31]],brass,9);
    for(let i=0;i<8;i++) b.at(0,0,0,tau*i/8,()=>{
      b.relief(0,0,.32,[[-.175,.014],[-.221,.184],[0,.383],[.213,.141],[.146,-.012]],.064,i%2?gild:patina);
    });
    b.vessel(0,.085,0,[[0,.31],[.062,.28]],ember,9,true);
    b.flame(.15,()=>{
      b.vessel(0,.15,0,[[0,.171],[.27,.226],[.72,.113,.072],[.94,.008,-.036]],0xff9839,7,true);
      b.vessel(0,.16,.14,[[0,.117],[.16,.161],[.56,.004,-.075]],ivory,6,true);
    });
  },s);
}

function lampTree(b:Stone,side:number) {
  const x=side*(b.room.w/2-3.27);
  b.at(x,2,-13.9,-side*.17,()=>{
    b.shade(0,0,4.4,3.8,.82);
    b.block(0,0,0,4.46,.37,4.11,b.dark,.139);
    b.block(0,.351,0,4.24,.23,3.92,b.edge,.078);
    b.vessel(0,.58,0,[[0,1.71],[.16,1.79],[.44,1.31],[.94,1.22],[1.14,1.38],[1.23,.879]],patina,10);
    for(const [y,w] of [[.61,1.86],[1.58,1.39],[1.81,1.03]])b.vessel(0,y,0,[[0,w],[.132,w-.028]],brass,10);
    b.vessel(0,1.72,0,[[0,.71],[.74,.492,-side*.296],[2.19,.36,.103],[3.41,.306,-side*.19],[4.16,.169]],metal,9);
    for(let i=0;i<6;i++) {
      const t=i*tau/6+.26*side,c=Math.cos(t),s=Math.sin(t);
      const h=2.34+.45*i,w=i%2?2.05:1.71,h1=h+.91+.38*s;
      const a:Point=[0,h-.22,0],u:Point=[1.3*c,h+.13,1.3*s],v:Point=[w*c,h1-.32,w*s],tip:Point=[w*c,h1,w*s];
      rod(b,a,u,.229,patina,.18,8);
      rod(b,u,v,.184,patina,.141,8);
      rod(b,v,tip,.179,brass,.112);
      b.vessel(...u,[[-.17,.219],[.179,.229]],brass,8);
      if(i>=4)lotusCup(b,...tip,.74);
      arc(b,u[0],u[1]-.214,u[2]+.02,.172,.101,.066,brass,9);
      // 提铃的圆孔留下，六个孔里一个铃都没有。
      if(i===1||i===5) {
        rod(b,[u[0],u[1]-.361,u[2]],[u[0],u[1]-.61,u[2]],.033,vermilion);
        banner(b,u[0],u[1]-.61,u[2],.313,.72+b.random()*.54,vermilion,gild,true);
      }
    }
    b.vessel(0,5.78,0,[[0,.179],[.14,.341],[.67,.221],[1.07,.004]],brass,8);
    for(let i=0;i<3;i++)b.vessel(0,2.12+i*1.321,0,[[0,.49],[.18,.47],[.26,.399]],brass,8);
    arc(b,0,4.01,-.68,2.61,2.58,.147,brass,39,.27,2.88);
    b.lamp(0,4.33,1.52,6.24,0xff8830,.38);
  });
}

/** 剪纸覆在透光的绢屏外。两屏各留六个穿绳的铜眼，与灯树上的空孔对应。 */
function silkScreen(b:Stone,s:number) {
  const kiln=b.room.setting==='workshop';
  b.at(s*5.807,2.072,-15.639,-s*.061,()=>{
    const ink=kiln?wine:bark;
    b.block(0,0,0,2.491,5.913,.31,b.dark,.072);
    b.block(0,.269,.134,2.271,5.389,.136,kiln?vermilion:patina,.018);
    b.block(0,.391,.213,1.969,5.114,.041,kiln?0x783f39:0x60403a,0);
    for(const d of sides){
      b.block(d*1.093,.122,.267,.182,5.671,.163,ink,.021);
      b.block(d*.982,.232,.357,.041,5.527,.042,brass,0);
      for(let i=0;i<3;i++) {
        const y=1.441+1.443*i;
        const a:Point=[d*.928,y-.469,.313],c:Point=[d*.541,y-.162,.319];
        rod(b,a,c,.053,ink,.038,5);
        rod(b,c,[d*.932,y+.253,.318],.044,ink,.073,5);
        arc(b,d*.773,y-.084,.332,.124,.059,.045,brass,9);
        b.relief(0,y,.364,[[.196*d,-.69],[.26*d,-.321],[.554*d,.037],[.335*d,-.373]],.041,ink);
      }
    }
    for(const y of [.164,5.517]) {
      b.block(0,y,.169,2.881,.269,.616,ink,.043);
      b.block(0,y+.086,.486,2.831,.053,.057,brass,0);
    }
    // 灯纸中央预留透光的莲瓣和灯芯。
    for(let i=0;i<3;i++) {
      const y=1.345+i*1.438;
      b.relief(0,y,.33,[[0,-.474],[-.207,-.085],[0,.402],[.207,-.085]],.043,ink);
      b.relief(0,y,.382,[[0,-.356],[-.096,-.083],[0,.168],[.096,-.083]],.014,brass);
      if(kiln&&i===1)knot(b,0,y,.457,1.113);
    }
    b.shade(0,.451,1.767,2.043,.527);
  });
}

function tree(b:Stone) {
  for(const s of sides) {
    lampTree(b,s);
    silkScreen(b,s);
  }

}

function kiln(b:Stone,s:number,fires:Fire[]){
  const x=s*(b.room.w*.5-3.27);
  b.at(x,2,-14,-s*.21,()=>{
    b.shade(0,0,4.19,3.72,.91);
    b.shade(0,2.48,5.86,5.93,.94,0,0xff5b1a);
    b.block(0,0,0,5.06,.39,3.89,b.wall,.129);
    b.block(0,.34,0,4.83,.25,3.71,iron,.07);
    for(let i=0;i<4;i++) for(let j=0;j<6;j++){
      b.block((j-2.5)*.764,.55+i*.398,-.26,.751,.387,2.77,(i+j)%3?0x81403b:0x603338,.038);
    }
    b.block(0,.55,1.18,2.86,1.81,.18,b.dark,.058);
    arc(b,0,1.51,1.23,1.34,1.119,.174,metal,16,0,Math.PI);
    for(const d of sides)b.block(d*1.231,.54,1.329,.24,.99,.326,metal,.039);
    b.block(0,.616,1.322,2.135,.931,.08,0xff531b,0,0,true);
    disc(b,0,1.489,1.39,1.008,0xff742f,20,true);
    for(let j=-3;j<=3;j++) {
      b.flame(.68,()=>b.vessel(j*.269,.677,1.439,[[0,.219],[.41,.197],[.684+b.random()*.732,.019,.063]],j%2?ember:ivory,6,true));
      b.block(j*.313,.57,1.625,.085,1.9-.052*j*j,.126,iron,.011);
    }
    b.block(0,.503,1.69,2.817,.194,.164,brass,.021);
    b.vessel(0,2.11,-.266,[[0,1.44],[.37,1.798],[1.004,1.923],[1.72,1.536],[1.97,1.55],[2.17,.911],[4.99,.851],[6.12,1.25]],0x8b493c,14);
    for(const [h,r] of [[2.36,1.894],[3.17,1.996],[3.976,1.67],[4.48,1.049],[6.239,.976]])
      b.vessel(0,h,-.266,[[0,r],[.147,r-.01]],brass,14);
    for(let k=0;k<11;k++){
      const a=tau*k/11;
      rod(b,[Math.cos(a)*1.94,3.19,Math.sin(a)*1.94-.26],[Math.cos(a)*1.61,3.94,Math.sin(a)*1.61-.26],.068,metal);
    }
    for(const d of sides) {
      arc(b,d*1.93,3.369,-.257,.55,.366,.21,brass,13);
      stud(b,d*1.61,3.371,-.043,.201,gild);
      jug(b,d*1.763,.582,1.274,1.34,metal);
    }
    const [u,y,z]=b.local(0,1.53,1.933);
    fires.push({x:u+b.room.x,y,z:z+b.room.z,color:0xff6424});
    b.lamp(0,1.65,2.33,10.59,0xff541a,.93);
    b.air('steam',0,2.41,1.889,1.786,3.28,0xff894d,.077,7);
    b.air('spark',0,1.081,2.131,.94,3.475,0xff993d,.963,22);
  });
}

function skeleton(b:Stone,x:number,y:number,z:number,s:number) {
  b.at(x,y,z,0,()=>{
    for(let i=0;i<8;i++){
      const a=i*tau/8,c=Math.cos(a),d=Math.sin(a);
      const p=(h:number,r:number):Point=>[r*c,h,r*d];
      const a0=p(0,.29),a1=p(.16,.391),a2=p(.79,.391),a3=p(.93,.29);
      rod(b,a0,a1,.017,cedar);rod(b,a1,a2,.019,silk);rod(b,a2,a3,.017,cedar);
    }
    for(const h of [.003,.915]) b.vessel(0,h,0,[[0,.322],[.054,.345]],timber,8);
    for(const h of [.15,.772]) b.at(0,h,0,0,()=>arc(b,0,0,0,.409,.374,.032,brass,8),1,0,-tau/4);
    arc(b,0,.931,-.02,.17,.141,.04,brass,9,0,Math.PI);
  },s);
}

function workbench(b:Stone) {
  b.at(12.64,0,0,-tau/4,()=>{
    // 台面跨在阶沿和支脚上，后方架起糊灯的纸架。
    for(const x of [-2.68,0,2.68])for(const z of [-.77,.77]){
      b.block(x,.012,z,.19,1.795,.187,timber,.022);
      b.block(x,1.41,z,.35,.328,.314,brass,.039);
    }
    for(let j=0;j<5;j++)b.block(0,1.73,(j-2)*.461,6,.168,.449,j%2?timber:cedar,.016);
    for(const d of sides) b.block(d*2.69,1.84,-.95,.197,2.72,.19,bark,.021);
    b.block(0,4.489,-.861,2.613,.64,.254,bark,.041);
    b.write('渡灯坊',0,4.779,-.721,.553,gild,false);
    for(const h of [2.91,4.38]) b.block(0,h,-.86,5.71,.12,.52,cedar,.027);
    for(let i=0;i<9;i++){
      const x=2.31-i*.576;
      if(i%4===0)skeleton(b,x,3.035,-.786,.73);
      else {
        const col=i%2?0xf7c086:0xb06a45;
        rod(b,[x,3.036,-.837],[x+.104,4.076,-.875],.183,col,.161,9);
        rod(b,[x+.038,3.466,-.851],[x+.056,3.564,-.855],.189,vermilion,.187,9);
      }
    }
    for(let i=0;i<7;i++) rod(b,[.72+i*.101,1.953,-.517],[1.265+i*.092,1.952,.692],.034,silk);
    lantern(b,-2.33,2.997,.37,.963,0xff8833,true);
    skeleton(b,-1.37,1.902,.078,1.111);
    skeleton(b,2.26,1.902,-.038,.751);
    jug(b,-.383,1.899,-.46,.87,wine);
    register(b,-.189,1.899,.599,.143,1.08,true);
    knot(b,-.85,1.742,1.179,1.05);
    cable(b,[-.85,1.78,1.204],[-2.25,1.877,1.17],.217,.028,vermilion);
    ash(b,-1.58,1.903,.51,.684);
    b.lamp(-1.76,2.59,1.524,4.16,0xff993b,.32);
    b.shade(0,0,4.81,2.92,.94);
  });
}

function workshop(b:Stone,fires:Fire[]) {
  workbench(b);
  for (const s of sides) {
    kiln(b,s,fires);
    silkScreen(b,s);
    for(const z of [-8.2,9.45]){
      const x=s*(6.92+.112*z);
      cable(b,[x,10,z],[x,6.1,z],.08,.048,metal);
      skeleton(b,x,4.88,z,1.28);
    }
  }
  crate(b,-9.84,1.258,7.22,.177,.747);
  bedroll(b,-8.33,1.258,7.16,-.313,.82,wine);
  ash(b,-8.08,.007,8,2.42,38);
  jug(b,8.78,3.917,-7.67,1.11);
  jug(b,9.56,3.917,-8.17,.794,wine);
}

export function lamplight(b:Stone,fires:Fire[]){
  switch(b.room.setting){
    case 'wick': wick(b);break;
    case 'tree': tree(b);break;
    case 'workshop': workshop(b,fires);break;
  }
}
