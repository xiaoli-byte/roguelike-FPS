import { Stone, tau, type Point } from './stone';
import { arc, bark, beam, brass, cable, cedar, disc, gild, iron, ivory, knot, metal, rod, sides, silk, stud, timber, vermilion, wine } from './craft';

/** 一只口沿外翻、露出舌头的小铜铃。铜树上只留下穿铃的小孔。 */
export function handbell(b:Stone,x:number,y:number,z:number,s=1) {
  b.at(x,y,z,0,()=>{
    arc(b,0,0,-.024,.09,.046,.048,brass,9);
    b.vessel(0,-.371,0,[[0,.189],[.048,.199],[.13,.142],[.245,.137],[.304,.097],[.339,.043]],brass,9);
    for(const h of [-.363,-.19]) b.vessel(0,h,0,[[0,h<-.3?.204:.15],[.031,h<-.3?.197:.15]],gild,9);
    b.vessel(0,-.446,0,[[0,.03],[.058,.078],[.101,.027]],metal,6);
  },s);
}

/** 卷起的铺盖上有可见的卷心与两道麻绳。 */
export function bedroll(b:Stone,x:number,y:number,z:number,yaw=0,s=1,cloth=0x506e76) {
  b.at(x,y,z,yaw,()=>{
    rod(b,[-.76,.29,0],[.76,.29,0],.29,cloth,.29,10);
    for(const side of sides) {
      b.at(.76*side,.29,0,side*Math.PI/2,()=>{
        disc(b,0,0,.003,.233,silk,10);
        for(let i=0;i<3;i++) arc(b,0,0,.011,.071+i*.067,.036+i*.067,.017,cloth,10,.39,6.22);
      });
      rod(b,[.38*side,.29,0],[.48*side,.29,0],.312,cedar,.312,10);
      for(let i=0;i<3;i++) rod(b,[(.38+.04*i)*side,.29,0],[(.407+.04*i)*side,.29,0],.316,silk,.316,10);
    }
    cable(b,[-.42,.59,0],[.42,.59,0],-.19,.037,cedar,5);
    b.shade(0,0,1.29,.63,.72);
  },s);
}

/** 运送油和灯骨的木箱。单独画木板、楔缝、铜包角、绳环。 */
export function crate(b:Stone,x:number,y:number,z:number,yaw=0,s=1,red=false) {
  b.at(x,y,z,yaw,()=>{
    b.block(0,.04,0,1.15,1.01,1.15,bark,.035);
    for(let i=0;i<5;i++) b.block(-.502+i*.251,1.05,0,.244,.068,1.206,i%2?cedar:timber,.015);
    for(let f=0;f<4;f++) b.at(0,0,0,f*tau/4,()=>{
      for(let i=0;i<4;i++) b.block(0,.062+i*.248,.583,1.138,.239,.067,i%3?timber:cedar,.01);
      for(const d of sides){
        b.block(d*.507,.015,.623,.136,1.088,.078,bark,.014);
        b.block(0,d<0?.025:.951,.653,1.235,.121,.067,timber,.016);
        for(const h of [.094,1.012]){
          b.block(d*.485,h-.091,.696,.289,.182,.051,metal,.014);
          stud(b,d*.446,h,.719,.044,gild);
        }
      }
      if(f%2)beam(b,[-.42,.16,.637],[.42,.95,.637],.083,.142,cedar);
      else {
        b.block(0,.557,.637,.45,.089,.067,metal,.01);
        arc(b,0,.6,.66,.163,.126,.053,brass,10,Math.PI,tau);
        if(red && f===0) knot(b,0,.497,.714,.76);
      }
    });
    b.shade(0,0,1.43,1.42,.87);
  },s);
}

export function jug(b:Stone,x:number,y:number,z:number,s=1,col=0x40606c) {
  b.at(x,y,z,b.random()*.85,()=>{
    b.vessel(0,0,0,[[0,.186],[.058,.204],[.28,.336],[.45,.32],[.584,.229],[.61,.141],[.762,.143]],col,10);
    for(const [h,r] of [[.042,.219],[.51,.291],[.72,.173]]) b.vessel(0,h,0,[[0,r],[.043,r-.012]],brass,10);
    b.vessel(0,.74,0,[[0,.112],[.092,.122],[.109,.098]],cedar,8);
    arc(b,.224,.522,-.035,.164,.111,.07,col,10);
    for(const i of sides) rod(b,[.084*i,.658,.136],[.18*i,.424,.285],.034,wine,.041);
    b.shade(0,0,.517,.487,.74);
  },s);
}

export function tea(b:Stone,x:number,y:number,z:number,s=1) {
  b.at(x,y,z,0,()=>{
    b.vessel(0,0,0,[[0,.102],[.039,.105],[.067,.17],[.172,.218],[.182,.211],[.172,.18],[.132,.147]],ivory,10);
    b.vessel(0,.135,0,[[0,.167],[.01,.175]],0x9b4723,10);
    b.vessel(0,.099,0,[[0,.19],[.024,.204]],0x348898,10);
    b.at(0,.147,0,0,()=>{
      arc(b,0,0,0,.157,.143,.002,0xe8a151,9,.427,2.127);
      b.face(0x665322,[[-.121,-.045,.002],[-.078,-.064,.002],[.004,-.021,.002],[-.063,-.018,.002]]);
      b.face(0x86843d,[[-.071,.031,.002],[.011,.058,.002],[.044,.096,.002],[-.019,.086,.002]]);
    },1,0,-Math.PI/2);
  },s);
}

/** 灯油渍、窑火和折断的纸捻，颜色控制在地面亮度以下，避免误读为拾取物。 */
export function ash(b:Stone,x:number,y:number,z:number,r:number,n=18) {
  b.shade(x,z,r,r*.81,.83);
  for(let i=0;i<n;i++){
    const a=b.random()*tau,k=b.random()*r,w=(.045+.28*b.random())*Math.min(1,r);
    const u=x+Math.cos(a)*k,v=z+Math.sin(a)*k*.71;
    b.at(u,y+.015+b.random()*.006,v,a,()=>{
      b.face(i%5?iron:0x756260,[[-w*.6,0,0],[0,0,w*.26],[w,0,w*.17],[w*.12,0,-w*.28]],.68);
      if(i%6===0)b.face(cedar,[[0,0,0],[.017,.036,.04],[w*.4,.013,.01]]);
    });
  }
}

/** 鞋底保留前掌、跟、三道纳底线。朝向是行走方向与 -Z 的夹角。 */
export function print(b:Stone,x:number,y:number,z:number,yaw:number,left:boolean,s=1,col=0x182436,ironShoe=false) {
  const k=left?-1:1;
  b.at(x,y+.018,z,yaw-.11*k,()=>{
    const pts:Point[]=[[-.1,0,-.156],[-.104,0,.022],[.079,0,.1],[.125,0,-.11],[.09,0,-.227],[.015,0,-.261]];
    b.face(col,pts.map(([u,h,v])=>[u*k,h,v]));
    b.face(col,[[-.088,0,.133],[.077,0,.112],[.071,0,.232],[0,0,.25],[-.093,0,.221]]);
    for(let i=0;i<3;i++) {
      const v=-.162+.073*i;
      b.face(ironShoe?metal:b.floor,[[-.071,.002,v],[.075,.002,v+.016],[.075,.002,v+.033],[-.071,.002,v+.017]],.75);
    }
    if(ironShoe) for(const d of sides) for(let i=0;i<3;i++) b.block(d*.124,0,-.155+i*.083,.038,.007,.04,metal,0);
    b.shade(0,0,.34,.392,.38);
  },s);
}

/** 摊开的纸卷带有轴头和朱印。 */
export function register(b:Stone,x:number,y:number,z:number,yaw:number,s=1,scorched=false) {
  b.at(x,y,z,yaw,()=>{
    const paper=scorched?0xc8855d:silk;
    b.block(0,0,0,1.112,.019,.822,paper,.005);
    for(const d of sides){
      const p=.531*d;
      rod(b,[p,.057,-.499],[p,.057,.499],.042,timber);
      rod(b,[p,.071,-.43],[p,.071,.43],.078,paper,.078,9);
      for(const f of sides)rod(b,[p,.051,f*.448],[p,.051,f*.494],.055,brass);
    }
    for(let i=0;i<6;i++)for(let j=0;j<6;j++) {
      if(i===0 && j>=3)continue;
      b.block(.345-.135*i,.02,.22-j*.094,.032+.062*b.random(),.002,.033,j===5?wine:bark,0);
    }
    b.block(-.362,.02,.276,.11,.002,.1,vermilion,0);
    if(scorched) for(let i=0;i<8;i++){
      const u=b.random()*.34-.42;
      b.face(iron,[[u,.023,-.41],[u+.071,.024,-.24-b.random()*.13],[u+.17,.023,-.412]]);
    }
  },s);
}
