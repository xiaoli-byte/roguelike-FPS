import { Stone, tau, type Point } from './stone';
import { floorAt } from './palace';
import { DEVICES, FALLEN_BELL } from './devices';
import { arc, banner, brass, cable, chain, cordPoint, diamond, disc, gild, iron, ivory, knot, metal, patina, rod, sides, silk, stud, vermilion, wine } from './craft';
import { handbell, print } from './keepsakes';
import { crack } from './masonry';

/** 石狮的双目用赭泥封过。口、牙、胡须和髻毛为独立凸起，侧看仍有轮廓。 */
function lion(b:Stone,blind:boolean) {
  const cheek=0x586477,mane=0x293552,clay=0x985647;
  b.block(0,1.03,-.74,3.86,4.84,1.42,mane,.26);
  b.block(0,2.33,.045,3.08,2.79,1.38,cheek,.2);
  b.block(0,2.32,.697,2.31,1.28,.434,b.dark,.16);
  b.block(0,2.029,.618,1.86,.444,1.12,cheek,.11);
  b.block(0,2.46,.841,1.09,.176,.547,wine,.057);
  for (const d of sides){
    const plate=(z:number,poly:number[][],c:number,t=.18)=>b.relief(0,0,z,poly.map(([x,y])=>[d*x,y]),t,c);
    plate(-.59,[[.64,4.34],[1.1,5.16],[2.26,6.41],[2.08,4.58],[1.67,3.75]],b.edge,.83);
    plate(.242,[[1.23,4.74],[2.14,6.09],[1.92,4.59],[1.58,4.12]],brass);
    for(let i=0;i<5;i++){
      const t=i*.603-.86,x=d*1.77*Math.cos(t),y=3.82+1.713*Math.sin(t);
      const z=.51+i*.032;
      rod(b,[x,y,-.04],[x,y,z+.028],.682,mane,.589,8);
      arc(b,x,y,z,.49,.336,.185,cheek,11,i*.859,i*.859+5.41);
      disc(b,x,y,z+.074,.254,metal,9);
      stud(b,x,y,z+.083,.154,brass);
    }
    plate(.78,[[.08,4.06],[.48,3.57],[1.27,3.72],[1.65,4.38]],b.dark,.24);
    // 两侧泥封的裂纹不同。
    if(blind) {
      plate(1.028,[[.12,4.118],[.43,3.71],[1.06,3.823],[1.54,4.239],[1.05,4.34]],clay,.11);
      for(let i=0;i<3;i++) plate(1.12,[[.53+.243*i,3.91],[.59+.242*i,3.42+.086*i],[.72+.23*i,4.06]],clay,.04);
      plate(1.152,[[.57,4.06],[.873,3.778],[1.15,4.227],[.914,3.934]],barkClay,.009);
    } else {
      b.kindle(()=>plate(1.02,[[.27,3.891],[.91,3.833],[1.349,4.197],[.671,4.034]],0xff8c32,.027));
    }
    plate(.869,[[.018,4.267],[.929,4.72],[1.893,5.379],[1.63,4.46],[.27,4.07]],cheek,.369);
    plate(1.234,[[.184,4.41],[1.103,4.771],[1.683,5.181],[1.14,4.661],[.218,4.301]],brass,.036);
    plate(.988,[[.18,3.214],[.767,3.08],[1.796,3.336],[1.254,3.927],[.36,3.72]],cheek,.342);
    plate(1.334,[[.31,3.31],[1.415,3.564],[1.492,3.471],[.514,3.224]],b.edge,.139);
    for(let j=0;j<3;j++)stud(b,(.521+j*.22)*d,3.534+.029*j,1.338,.058,brass);
    rod(b,[.873*d,3.234,1.218],[.699*d,2.481,1.432],.196,ivory,.059,6);
    rod(b,[.699*d,2.481,1.432],[.592*d,2.386,1.322],.068,silk,0,6);
    rod(b,[.459*d,2.532,1.217],[.398*d,2.823,1.291],.096,silk,.01);
    for(let j=0;j<3;j++){
      const x=d*(.15+j*.172);
      b.block(x-.016*d,2.978,1.078,.159,.237,.135,silk,.032);
    }
    for(let j=0;j<3;j++){
      const x=1.26+j*.32;
      plate(.213,[[x-.24,2.936],[x+.26,3.071],[x+.166,1.562-j*.22],[x-.113,1.192-j*.21]],mane,.362);
      plate(.58,[[x-.061,2.684],[x+.04,2.72],[x+.038,1.65-j*.21]],brass,.021);
    }
  }
  b.relief(0,0,1.22,[[-.563,3.741],[0,3.893],[.563,3.741],[.371,3.431],[0,3.268],[-.371,3.431]],.238,b.dark);
  for(const s of sides) disc(b,s*.26,3.587,1.461,.125,metal,8);
  b.relief(0,4.787,.932,[[0,1.18],[.547,.41],[0,-.674],[-.547,.41]],.403,metal);
  diamond(b,0,5.11,1.339,.302,.584,brass);
  diamond(b,0,5.11,1.345,.114,.339,0xffb64a,true);
  arc(b,0,1.984,1.507,.806,.621,.186,brass,23);
  b.block(0,2.549,1.072,.274,.331,.714,metal,.053);
  stud(b,0,2.706,1.397,.103,gild);
}
const barkClay=0x482739;

function altar(b:Stone,side:number,pen:boolean) {
  const r=b.room,x=side*(r.w/2-3.27);
  b.at(x,r.raised?2:0,-r.d/2+1.75,-side*.112,()=>{
    b.shade(0,0,4.26,3.29,.92);
    b.block(0,0,0,5.19,.42,3.48,b.dark,.17);
    b.block(0,.381,0,4.64,.534,3.04,b.wall,.12);
    b.block(0,.858,0,5.099,.21,3.31,metal,.06);
    b.block(0,6.017,0,4.67,.397,2.85,b.edge,.112);
    b.block(0,6.372,-.049,5.049,.149,3.176,brass,.053);
    b.block(0,6.516,-.052,5.227,.271,3.391,b.wall,.065);
    if(pen) {
      b.block(0,6.059,1.639,3.219,.615,.191,iron,.031);
      b.write(side<0?'闻铃即追':'入殿禁声',0,6.341,1.741,.51,gild,false);
    }
    if(pen) {
      b.block(0,1,-1.23,4.52,5.07,.38,b.dark,.074);
      b.at(0,1.21,-.38,0,()=>lion(b,true),.645);
      for(const d of sides) {
        b.block(2.175*d,1.012,0,.431,5,2.769,iron,.087);
        for(const h of [1.316,5.569])b.block(2.175*d,h,0,.56,.296,3.033,brass,.06);
      }
      for(let i=-3;i<=3;i++){
        const u=i*.51;
        const broken=side<0&&Math.abs(i)<=1;
        const mid:Point=[u+(broken?i*.441:0),2.67,1.316+(broken?.727:0)];
        if(broken){
          const a:Point=[u,1,1.339],c:Point=[u+i*.327,1.311+Math.abs(i)*.69,1.589+Math.abs(i)*.431];
          rod(b,a,c,.127,metal,.074);
          rod(b,[u,6.172,1.339],[u,4.57,1.339],.121,metal);
          rod(b,[u,4.57,1.339],[mid[0],4.312-Math.abs(i)*.666,mid[2]],.124,metal,.081);
        } else {
          rod(b,[u,1,1.334],[u,6.154,1.334],.109,metal,.109,7);
          for(const y of [1.47,3.532,5.57])b.vessel(u,y,1.334,[[0,.145],[.166,.145]],brass,7);
        }
      }
      if(side>0) {
        chain(b,[-1.87,4.26,1.56],[1.97,3.16,1.56],.125,.519);
        chain(b,[1.84,4.18,1.725],[-1.86,2.8,1.725],.134,.45,brass);
        b.block(0,2.37,1.891,.636,.829,.25,metal,.076);
        diamond(b,0,2.801,2.02,.192,.335,0xf66725,true);
      } else {
        chain(b,[-1.84,4.47,1.58],[-1.5,.917,1.835],.139,.048,brass);
        chain(b,[1.74,4.09,1.53],[1.38,2.16,2.11],.146,.13);
        knot(b,1.42,2.197,2.21,1.69);
      }
      b.lamp(0,4.6,.669,5.6,0xff7437,.49);
    } else {
      lion(b,true);
      for(const d of sides) {
        chain(b,[0,1.701,1.53],[2.23*d,2.09,1.22],.113,.39);
        stud(b,2.16*d,2.012,1.191,.133);
      }
      b.lamp(-.79*side,4.89,2.94,7.99,0xff8d48,.8);
    }
  });
}

function claw(b:Stone,x:number,y:number,z:number,yaw:number,len:number) {
  b.at(x,y+.022,z,yaw,()=>{
    for(let i=-1;i<=1;i++){
      const u=i*.253;
      const v=len*(1-Math.abs(i)*.109);
      b.face(b.dark,[[u-.172,0,-v*.57],[u+.019,0,.12],[u+.056,0,v*.53],[u+.112,0,.038]]);
      b.face(b.edge,[[u-.172,.003,-v*.57],[u+.032,.003,.036],[u+.074,.003,.046]],1.15);
      b.face(metal,[[u+.049,.003,v*.42],[u+.14,.003,.011],[u+.09,.003,-.079]],.81);
    }
    b.shade(0,0,.78,len*.63,.67);
  });
}

function paw(b:Stone,x:number,z:number,yaw:number) {
  const y=floorAt(b.room,b.room.z+z,b.room.x+x);
  b.at(x,y+.017,z,yaw,()=>{
    b.vessel(0,0,.053,[[0,.191],[.006,.181]],b.dark,7);
    for(let i=-1;i<=1;i++) {
      const v=-.241+Math.abs(i)*.106;
      b.vessel(i*.206,0,v,[[0,.088],[.007,.071]],b.dark,6);
      b.face(b.dark,[[i*.206-.052,0,v-.11],[i*.206+.026,0,v-.39],[i*.206+.053,0,v-.07]]);
    }
    b.shade(0,0,.601,.543,.48);
  });
}

/** 倒钟以 Z 为轴，大小两层钟壁留出贯通裂缝，内沿还挂着绳结。 */
function crackedBell(b:Stone) {
  b.at(FALLEN_BELL.x,1.747,FALLEN_BELL.z,.936,()=>{
    const rings=[[-1.81,.55,0],[-1.656,1.081,.113],[-1.51,1.263,-.019],[-1.271,1.241,.113],
      [-.982,1.238,.156],[.431,1.364,.084],[.799,1.521,.187],[1.22,1.565,.115],[1.638,1.774,.233]];
    const n=24;
    const point=(k:number,j:number,inside=false):Point=>{
      const [z,r,bend]=rings[k],t=1.646+bend+j/n*(tau-.018-.018*k),s=r-(inside?.15:0);
      return [Math.cos(t)*s,Math.sin(t)*s,z+(k===8?.059*Math.cos(t*8):0)];
    };
    for(let i=1;i<rings.length;i++){
      for(let j=0;j<n;j++){
        const a=point(i-1,j),c=point(i-1,j+1),p=point(i,j),q=point(i,j+1);
        const d=point(i-1,j,true),e=point(i-1,j+1,true),u=point(i,j,true),v=point(i,j+1,true);
        b.face([0,patina,brass,metal,brass,0x366567,metal,0x4b7770,brass][i],[a,c,q,p],.83+.21*b.random());
        b.face(iron,[d,u,v,e],.94-.39*(1-i/8));
        if(i===8)b.face(gild,[p,q,v,u],.76+.24*b.random());
        if(j===0)b.face(metal,[a,p,u,d]);
        if(j===n-1)b.face(metal,[c,e,v,q]);
      }
    }
    for(const [z,r] of [[-1.588,1.204],[-1.031,1.299],[-.78,1.314],[.335,1.425],[.816,1.584],[1.146,1.638],[1.5,1.774]]){
      arc(b,0,0,z,r,r-.166,.075,brass,28,1.94,7.87);
    }
    disc(b,0,0,-1.479,1.091,metal,20);
    arc(b,0,0,-1.41,.97,.86,.19,brass,22);
    for(let i=0;i<16;i++) b.at(0,0,0,0,()=>{
      for(let j=0;j<3;j++) {
        const r=1.274+j*.042;
        rod(b,[r,0,-.546+.31*j],[r+.093,0,-.546+.31*j],.094,i%4===1?patina:brass,.061,7);
      }
      b.face(gild,[[1.407,0,1.651],[1.481,.117,1.659],[1.644,0,1.657],[1.48,-.117,1.655]]);
    },1,tau*(i+.5)/16);
    arc(b,0,0,-2.121,.511,.291,.371,brass,12);
    rod(b,[0,0,-1.352],[.056,-.763,.92],.108,metal,.071);
    rod(b,[.056,-.739,.89],[.061,-.881,1.12],.314,brass,.269,10);
    const a:Point=[-1.29,.846,1.667],c:Point=[1.389,.677,1.659];
    b.swing(0,a,c,.421,()=>{
      cable(b,a,c,.844,.048,vermilion,19);
      for(let i=0;i<12;i++){
        const p=cordPoint(a,c,.844,(i+.5)/12);
        handbell(b,...p,.561);
      }
    });
    for(const p of [a,c]){
      stud(b,p[0],p[1],p[2]-.02,.098);
      knot(b,...p,.939);
    }
    b.shade(0,0,3.81,4.78,.978);
    b.shade(0,1.69,2.71,1.78,.77);
    b.shade(0,1.83,3.95,3.82,.28,0,0xff982e);
    b.lamp(1.19,.99,3.208,7.78,0xff914d,1.04);
  },1,0,.116);
  b.at(FALLEN_BELL.x,0,FALLEN_BELL.z,0,()=>{
    chain(b,[-1.67,1.979,-1.227],[-1.478,.146,-2.785],.186);
    chain(b,[-1.478,.143,-2.785],[1.599,.151,-2.622],.177,0,brass);
    for(let i=0;i<4;i++) crack(b,.27,0,.122,i*1.661+.06,3.136);
    for(let i=0;i<3;i++) claw(b,4.07+i*1.13,0,1.238+i*.889,1.09+i*.172,2.56);
  });
}

function pens(b:Stone) {
  // 断栏让出看铃的视线，战斗开始后由机关光照上台阶。
  const bell=DEVICES.pen[0];
  b.lamp(bell.x+.64,4.94,bell.z+1.54,6.13,0xffc067,.32);
  b.lamp(-2.23,4.21,4.18,10.32,0xffdaab,.37);
  for(const s of sides){
    // 兽栏上方拉断的吊链与锈迹，中央留给飞行敌人。
    const x=s*8.73;
    chain(b,[x,6.469,-13.16],[s*9.34,9.995,-6],.174,.96);
  }
  claw(b,-5.63,0,-10.446,-.89,3.37);
  claw(b,-1.391,0,-8.911,-1.27,4.769);
  chain(b,[-7.91,.133,-11.631],[-4.118,.145,-10.338],.174);
  for(let i=0;i<6;i++) paw(b,-6.173+1.021*i,-12.331+i*.712+(i%2?.319:0),-2.15);
  for(let i=0;i<5;i++)paw(b,1.312+1.11*i,3.349+i*1.112+(i%2?.419:0),-2.191);
  for(let i=0;i<7;i++) {
    const x=-6.93+b.random()*2.21,z=-10.49+b.random()*2.76;
    b.rock(x,.042,z,.52,.23,.46,i%2?b.edge:patina);
  }
}

// 兽圈的两半各挂在一根柱上。断开的链扣朝向倒钟，墙上三道划痕贯穿铜箍。
function brokenCollar(b:Stone,s:number) {
  b.at(s*5.745,2,-b.room.d/2+.586,-s*.186,()=>{
    b.block(0,.071,-.14,2.33,5.863,.489,iron,.142);
    b.block(0,.321,.103,2.016,5.249,.193,barkClay,.03);
    for(let j=-2;j<=2;j++) {
      const x=j*.418;
      b.block(x,.29,.219,.091,5.512,.14,metal,.013);
      b.vessel(x,.694,.224,[[0,.103],[.183,.092]],brass);
    }
    for(const y of [.346,1.019,4.543,5.346]) {
      b.block(0,y,.373,2.483,.282,.29,b.wall,.049);
      b.block(0,y+.039,.534,2.254,.184,.061,metal,.024);
      for(const d of sides)stud(b,.928*d,y+.136,.583,.081,brass);
    }
    const pivot:Point=[-s*.29,4.717,.614];
    chain(b,pivot,[0,3.781,.691],.157,.053,brass);
    disc(b,0,2.829,.735,.772,barkClay,23);
    arc(b,0,2.829,.56,1.114,.733,.251,metal,29,-.521,4.919);
    for(const r of [.851,1.074])arc(b,0,2.829,.82,r,r-.076,.05,brass,29,-.521,4.919);
    for(let j=0;j<10;j++) {
      const a=-.28+j*.553;
      stud(b,.92*Math.cos(a),2.829+.92*Math.sin(a),.801,.086,gild);
    }
    for(let i=-1;i<=1;i++){
      const x=i*.235,y=2.482+i*.058;
      b.face(iron,[[x-.493,y-.683,.913],[x-.038,y+.037,.915],[x+.643,y+.929,.916],[x+.101,y-.019,.914]]);
      b.face(silk,[[x-.493,y-.683,.918],[x+.12,y-.009,.917],[x+.643,y+.929,.918],[x+.08,y-.037,.916]],.714);
    }
    chain(b,[-.458,1.953,.722],[.176*s,.987,.839],.158,.16,metal);
    arc(b,.177*s,.822,.787,.218,.139,.098,brass,13,-.551,4.712);
    b.shade(0,.674,1.844,2.142,.734);
  });
}

/** 退路沿钟坑折向西阶。十二盏小灯嵌进矮墙，呼应钟口摘下来的十二枚铃。 */
function westStair(b:Stone){
  const lit=0xffce69; // 西阶和北看台共用落点。
  b.at(0,0,-5.896,0,()=>{
    b.block(-2.31,.734,0,2.974,.812,.093,brass,.032);
    b.block(-2.31,.795,.048,2.856,.69,.057,wine,.015);
    b.write('西阶',-2.061,1.15,.086,.563,ivory,false);
    for(const x of [-3.47,-3.129,-2.788])for(const s of sides)
      rod(b,[x+.173,1.133+.184*s,.101],[x,1.133,.101],.043,gild,.049,5,true);
    for(let i=0;i<12;i++) {
      const x=-.27+.653*i;
      b.block(x,.46,0,.492,.864,.112,metal,.024);
      for(const d of sides) b.block(x,.876+d*.341,.071,.504,.051,.061,brass,.012);
      diamond(b,x,.909,.067,.201,.302,brass);
      b.kindle(()=>diamond(b,x,.91,.075,.133,.219,lit));
    }
  });
  // 已经贴到阶侧时，斜纹指向台阶底部。沿着阶沿的油灯往高处走。
  for(let i=0;i<4;i++){
    b.at(-3.973,0,-5.56+i*.63,tau/4,()=>{
      for(const s of sides)rod(b,[-.089,.573,.015],[.148,.573+.212*s,.015],.059,brass,.057,5);
      b.kindle(()=>diamond(b,-.089,.573,.082,.086,.101,lit));
    });
  }
  for(let i=0;i<10;i++) {
    const z=-1.25-i*.5,y=(i+1)*.2;
    const x=-6.43+(i%2?.16:-.13);
    print(b,x,y,z,0,i%2===0,.815,b.dark);
    for(const s of sides)b.kindle(()=>{
      b.block(-7+s*2.304,y+.002,z,.083,.018,.432,lit,0);
    });
  }
}

export function beasts(b:Stone) {
  const pen=b.room.setting==='pen';
  for(const s of sides)altar(b,s,pen);
  if(pen) { pens(b);return; }
  crackedBell(b);
  for(const s of sides) {
    brokenCollar(b,s);
    // 吊索越过场地两翼，幡下仍有七米净高。门口能看见整只镇墓兽的剪影。
    const a:Point=[s*13.9,14.56,16.41],c:Point=[s*8.12,14.66,-17.62];
    chain(b,a,c,.264,3.67,metal);
    const [u,y,v]=cordPoint(a,c,3.67,.75);
    banner(b,u,y,v,1.94,2.86,wine,gild,true);
    for(const [x,y,z] of [a,c])b.block(x,y-.26,z,1.244,.89,1.493,metal,.093);
    b.lamp(s*18,4.5,14,10,0xff9834,.81);
  }
  b.at(0,0,16-b.room.d/2,0,()=>westStair(b));
  // 只留下通往残钟的兽印。
  for(let i=0;i<10;i++)paw(b,-6.06-1.061*i,6.43+.24*i+(i%2?.586:0),1.872);
}
