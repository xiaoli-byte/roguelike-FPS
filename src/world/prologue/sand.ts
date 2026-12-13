import { Stone, tau, type Point } from './stone';
import { MILESTONES } from './palace';
import { arc, banner, bark, beam, brass, cable, cedar, cordPoint, crane, gild, iron, ivory,
  knot, lantern, metal, rod, sides, silk, stud, timber, vermilion, wine } from './craft';
import { eaves } from './eaves';
import { grass } from './growth';
import { bedroll, crate, jug, print } from './keepsakes';

const spice=0xbc6a44, sunstone=0xc68756, cliff=0x954e3f, ashred=0x774339;

/** 两只木轮、穿轴和棚布。车篷尾部留开口，储物和折鹤都能从古道看见。 */
function cart(b:Stone) {
  b.at(-6.85,0,9,.178,()=>{
    b.shade(0,0,3.615,4.807,.937);
    b.shade(1.359,.822,3.711,4.768,.488,-.373);
    rod(b,[-1.824,.914,0],[1.824,.914,0],.151,iron);
    for(const s of sides){
      b.at(1.56*s,.946,0,s*tau/4,()=>{
        arc(b,0,0,-.121,.931,.794,.23,timber,18);
        arc(b,0,0,-.13,.971,.931,.256,metal,18);
        arc(b,0,0,.114,.877,.842,.011,brass,18);
        for(let i=0;i<12;i++) {
          const a=tau*i/12;
          rod(b,[.124*Math.cos(a),.124*Math.sin(a),0],[.837*Math.cos(a),.837*Math.sin(a),0],.061,cedar,.045);
          stud(b,.844*Math.cos(a),.844*Math.sin(a),.123,.034,gild);
        }
        rod(b,[0,0,-.164],[0,0,.242],.213,timber,.184,10);
        rod(b,[0,0,.181],[0,0,.254],.193,brass,.173,10);
        stud(b,0,0,.261,.134,metal);
      });
      b.block(s*1.198,.847,0,.186,.199,4.531,bark,.028);
      beam(b,[s*1.077,1.016,1.41],[s*1.077,.127,2.391],.141,.178,timber);
      b.block(s*.793,.091,2.416,.94,.183,.27,brass,.034);
      for(let i=0;i<3;i++)b.block(s*1.344,1.114+.236*i,0,.114,.226,4.31,i%2?timber:cedar,.028);
      for(const z of [-2.084,-.513,1.164,2.04]){
        b.block(s*1.411,.876,z,.141,1.071,.161,bark,.018);
        for(const h of [1.042,1.671])stud(b,s*1.411,h,z+.069,.068,brass);
      }
    }
    for(let j=0;j<12;j++)b.block(0,1.014,-2.109+j*.387,2.683,.136,.374,j%2?cedar:timber,.014);
    const rib=(t:number,z:number,k=1):Point=>[1.343*k*Math.cos(t),1.782+1.124*k*Math.sin(t),z];
    for(let j=0;j<9;j++) {
      const t=Math.PI*j/9,v=t+Math.PI/9;
      for(let i=0;i<6;i++){
        const z=-2.183+i*.62,clr=i===0||i===5?wine:i%2?0xc19063:0xe9bc86;
        if(i!==5||j!==2)b.face(clr,[rib(t,z),rib(t,z+.62),rib(v,z+.62),rib(v,z)],.878+b.random()*.149);
        if(i%2===1||i===0)rod(b,rib(t,z,1.022),rib(v,z,1.022),.039,cedar);
      }
      rod(b,rib(t,1.56,1.011),rib(v,1.56,1.011),.062,brass);
    }
    crate(b,-.635,1.153,1.513,.032,.872,true);
    bedroll(b,.639,1.18,1.951,-.854,.773,0x477376);
    jug(b,.358,1.151,.971,1.141,wine);
    crane(b,-.494,2.132,1.746,.588,-.37);
    b.block(0,1.167,-2.146,2.64,.631,.096,timber,.021);
    b.block(0,.678,2.211,1.881,.431,.087,metal,.018);
    b.write('寒泉渡',0,.896,2.265,.396,ivory,false);
    for(const s of sides){
      b.block(1.348*s,1.829,1.571,.169,1.866,.171,timber,.022);
      cable(b,[s*1.341,3.623,1.573],[s*1.286,1.931,-2.081],.149,.037,cedar);
    }
    rod(b,[-1.646,3.542,1.578],[1.646,3.542,1.578],.089,brass);
    knot(b,1.351,3.395,1.684,1.263);
    banner(b,-1.212,3.456,1.731,.562,1.526,wine,gild,true);
    grass(b,-1.846,.016,1.031,.764);
    grass(b,.616,.019,2.511,.526);
  });
}

function gate(b:Stone) {
  for(const s of sides){
    b.at(s*6,0,-19,0,()=>{
      b.shade(0,0,3.436,4.296,.921);
      b.shade(.954,2.266,2.696,5.916,.54,-.473);
      b.block(0,0,0,3.251,.338,4.459,ashred,.104);
      b.block(0,.311,0,3.12,.424,4.046,spice,.098);
      b.block(0,.704,0,2.767,.422,3.822,b.dark,.076);
      b.block(0,1.097,0,2.521,4.779,3.323,cliff,.156);
      b.block(0,1.187,1.706,1.875,4.726,.183,sunstone,.064);
      b.block(0,1.476,1.821,1.522,4.092,.109,bark,.041);
      b.write(s<0?'十二俱安':'渡人归乡',0,3.615,1.896,.916,ivory);
      b.block(0,5.827,0,3.06,.446,3.973,metal,.069);
      b.block(0,6.261,0,3.133,.233,4.198,brass,.032);
      for(const d of sides) {
        b.block(d*1.243,.461,0,.241,5.66,3.683,ashred,.068);
        for(const h of [1.188,5.161])b.block(d*1.243,h,0,.362,.397,3.757,metal,.064);
        knot(b,d*1.209,5.179,1.989,1.107);
      }
      b.at(0,6.713,0,0,()=>eaves(b,5.186,5.732,1.191,ashred));
      b.block(0,6.11,0,.246,4.642,.243,timber,.052);
      b.vessel(0,10.674,0,[[0,.179],[.159,.259],[.668,.012]],brass,9);
      b.at(0,10.176,0,0,()=>banner(b,0,0,0,1.711,3.314,wine,gild,true),1,s*1.228);
      for(let i=0;i<4;i++)grass(b,1.362*s,.034,2.322-i*.896,.67+b.random());
      for(let i=0;i<5;i++)b.rock(s*(1.121+b.random()*.862),0,1.95+b.random()*.914,.45,.42,.641,cliff);
    });
  }
  const a:Point=[-6,10.219,0],c:Point=[6,10.219,0];
  b.at(0,0,-19.65,0,()=>{
    cable(b,a,c,1.462,.07,cedar,17);
    for(let i=0;i<12;i++){
      const [x,y,z]=cordPoint(a,c,1.462,(i+.5)/12);
      banner(b,x,y,z,.674,.726+.435*b.random(),i%3?0xb34231:silk,brass,true);
    }
  });
  for(let i=0;i<7;i++) {
    b.block(0,-.046,-21.214+i*.974,8.836,.081,.961,i%3?sunstone:spice,.041);
  }
  b.shade(0,-18.482,8.233,6.641,.391,0,0xffbd47);
}

function thorn(b:Stone,x:number,z:number,s:number,k:number) {
  b.at(x,0,z,s*.281,()=>{
    const wood=0x633035;
    const trunk:Point[]=[[0,-.19,0],[.16*s,1.557,0],[1.36*s,3.503,.14],[1.043*s,5.462,.046],[1.594*s,7.107,-.192],[2.849*s,8.295,-.163]];
    const branch=(line:Point[],radius:number)=>{
      for(let j=1;j<line.length;j++) {
        const u=1-(j-1)/(line.length-1),v=1-j/(line.length-1);
        rod(b,line[j-1],line[j],u*radius,wood,v*radius+.009,7);
      }
    };
    branch(trunk,.665);
    branch([trunk[2],[-1.432*s,4.207,.6],[-2.952*s,5.531,.02],[-3.429*s,7.251,.319]],.422);
    branch([[-1.432*s,4.207,.61],[-2.219*s,5.964,.65],[-1.846*s,7.035,.694]],.232);
    branch([trunk[3],[3.362*s,6.112,.349],[4.497*s,7.88,-.418]],.321);
    branch([trunk[4],[.419*s,8.041,.262],[-.015,8.846,.133]],.198);
    for(let i=0;i<6;i++) {
      const a=i*tau/6;
      branch([trunk[1],[1.107*Math.cos(a),.41,1.109*Math.sin(a)],[2.473*Math.cos(a),-.066,2.316*Math.sin(a)]],.292);
    }
    cable(b,trunk[3],[3.004*s,5.927,.289],.383,.054,vermilion,7);
    knot(b,s*1.326,5.286,.276,1.512);
    banner(b,s*2.432,5.454,.297,.531,1.833,wine,gild,true);
    b.shade(0,0,3.343,3.679,.839);
    b.shade(1.997,3.52,1.17,5.737,.47,-.517);
  },k);
}

/** 远沙脊与驼队足底齐平，边缘分层埋进沙丘。 */
function ridge(b:Stone){
  b.block(-11.071,-1.333,-32.674,23.561,3.429,3.662,cliff,.148);
  b.block(-11.071,1.951,-32.816,23.89,.145,4.124,spice,.063);
  for(let i=0;i<11;i++) {
    const x=-21.47+i*2.021;
    b.rock(x,-.31,-30.741,2.81,2.122,1.843,i%2?spice:cliff,i*.064);
  }
}

function dune(b:Stone,x:number,z:number,w:number,d:number,h:number) {
  // 迎风面缓，背风面短而陡，侧光只在脊线上留一线亮边。
  const point=(i:number,u:number):Point=>{
    const k=i/13;
    return [x+(k-.5)*w,crestHeight(k,u),z+d*(.081*Math.sin(k*5.93)+u)];
  };
  function crestHeight(k:number,u:number){return -.183+Math.sin(k*Math.PI)*h*(u<0?1+u/.33:1-u/.69);}
  for(let i=0;i<13;i++){
    for(const [u,v,col] of [[-.334,0,spice],[0,.044,0xffc07c],[.044,.692,sunstone]]){
      b.face(col,[point(i,u),point(i,v),point(i+1,v),point(i+1,u)],.972+.093*Math.sin(i*.667));
    }
  }
}

function tower(b:Stone,x:number,z:number,s:number){
  b.at(x,0,z,.081,()=>{
    b.block(0,0,0,6.876,7.426,6.546,cliff,.158);
    b.block(0,7.41,0,7.37,.562,7.069,ashred,.114);
    for(let i=0;i<2;i++){
      const h=7.949+i*4.566;
      b.block(0,h,0,5.123,4.513,4.799,ashred,.121);
      for(let j=-1;j<=1;j++)b.block(j*1.431,h+1.256,2.436,.927,1.534,.117,sunstone,.073);
      b.at(0,h+3.656,0,0,()=>eaves(b,8.733-i,7.826-i,1.672,ashred,false));
    }
    rod(b,[0,16.87,0],[0,22.74,0],.123,timber);
    b.at(0,22.018,0,0,()=>banner(b,0,0,0,1.854,5.518,wine,brass,true),1,1.384);
  },s);
}

function terrain(b:Stone) {
  for(let i=0;i<38;i++){
    const t=tau*i/38,x=Math.cos(t)*39.961,z=Math.sin(t)*48.563;
    if(z<0&&Math.abs(x)<22)continue;
    const h=4+b.random()**1.293*18,w=9+b.random()*9;
    b.rock(x,-3,z,w*1.376,h*.649+4,w,cliff,-x*.069);
    b.rock(x,h*.45,z,w,h*.39,w*.886,spice,-x*.047);
    b.rock(x*.972,h*.821,z,w*.887,h*.176,w*.832,cliff,-x*.051);
    b.rock(x*.952,h*.986,z,w*.771,.861,w*.783,sunstone);
  }
  for(const s of sides) {
    for(let i=0;i<8;i++) {
      const x=s*(22.861+b.random()*6.75),z=i*7.455-26;
      b.rock(x,0,z,8.414,2.627+b.random()*3.549,10.143,spice,1.916*s);
      dune(b,x,z,12.514,8.367,3.386);
    }
    dune(b,s*15.313,-30.056,26.531,8.212,2.266);
    dune(b,s*12.976,-38.223,44.821,9.715,5.181);
  }
  tower(b,20.262,-37.613,.814);
  tower(b,-28.739,-39.367,.739);
  tower(b,8.806,-56.673,.541);
  ridge(b);
  thorn(b,-14.172,12.016,-1,.78);
  thorn(b,15.256,-4.532,1,.902);
  thorn(b,-16.741,-14.724,1,.92);
  for(let i=0;i<38;i++) {
    const x=(3.74+b.random()*19)*(i%2?1:-1),z=(b.random()-.5)*49.271;
    if(i%4===0)grass(b,x,.002,z,.36+.633*b.random(),'sand',9);
    else {
      const r=.093+b.random()**3*.914;
      b.rock(x,-.04,z,r*1.446,r*.563,r,cliff,.161);
      b.shade(x+.274*r,z+.426*r,r*1.744,1.95*r,.692,-.36);
    }
  }
}

function path(b:Stone) {
  // 车辙止在枯树下，两种大小的鞋印从车边一直走到关口。
  for(const d of sides) {
    let x=-6.726+d*1.427,z=10.247;
    for(let i=0;i<22;i++){
      const u=x+.089+.181*Math.sin(i*.151),v=z+.743;
      b.face(0x955943,[[x,.007,z],[x+.104,.007,z],[u+.127,.007,v],[u,.007,v]],.969);
      x=u;z=v;
    }
    for(let j=0;j<35;j++) {
      const v=11.137-j*.853;
      const u=d*.714+.721*Math.sin(v*.336)-4.407*Math.max(0,(v-3.271)*.116);
      print(b,u+(j%2?.158:-.158),0,v+d*.084,-.429*Math.max(0,v*.119)+.226*Math.cos(v*.336),j%2===1,d>0?.686:1.031,0x99513d);
    }
  }
  for(const d of sides){
    for(const [j,{x:dx,z:v}] of MILESTONES.entries()){
      const x=d*dx;
      b.block(x,-.173,v,.541,.722,.721,spice,.098,.048);
      b.block(x,.418,v,.619,.146,.79,ashred,.033);
      b.shade(x+.244,v+.434,.981,1.451,.632,-.283);
      if(j%2===0)grass(b,x+.346*d,.01,v-.583,.434,'sand',6);
      if(j===0)knot(b,x,.381,v+.391,.831);
    }
  }
}

export function sandRoad(b:Stone) {
  terrain(b);
  cart(b);
  path(b);
  gate(b);
  for(let i=0;i<5;i+=2) b.air('sand',0,.443+i*.095,-17.841+i*7.611,13.174,1.321,0xffbd73,.143,2);
  b.air('mist',-7.4,3.286,-31.771,38.66,4.23,0xffc075,.237,3);
  // 十二位乘客先在关口候着。第十三盏双结灯由望乡亭的机关带入，抵达和放飞共用同一盏。
  for(let i=0;i<12;i++){
    const d=i%2?1:-1,x=d*(3.677+1.571*Math.floor(i/2));
    const z=-14.216+(i%4)*3.894;
    const y=4.726+1.61*Math.sin(i*1.716)+(i%2)*1.561;
    b.launch(i,()=>lantern(b,x,y,z,1.064+.171*(i%3),i%3?0xffb136:0xff8438));
  }
}
