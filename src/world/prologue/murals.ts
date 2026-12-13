import { Stone, tau, type Point } from './stone';
import { arc, brass, diamond, disc, sides, vermilion, wine } from './craft';

type Pigment = { ink:number; light:number; ground:number; gilt:number };

function stroke(b:Stone,a:Point,c:Point,w:number,col:number,gain=1) {
  const dx=c[0]-a[0],dy=c[1]-a[1],m=w/Math.max(.001,Math.hypot(dx,dy));
  b.face(col,[a,c,[c[0]-dy*m,c[1]+dx*m,c[2]],[a[0]-dy*m,a[1]+dx*m,a[2]]],gain);
}

function water(b:Stone,p:Pigment,rise:number) {
  for(let i=0;i<4;i++) {
    const h=rise-i*.197;
    for(let j=-2;j<=2;j++){
      const x=j*.828+.116*(i%2),z=.077+i*.003;
      arc(b,x,h,z,.458,.339,0,i%2?p.light:p.ink,9,.495,2.658);
      arc(b,x,h,z+.005,.297,.266,0,i%2?p.ink:p.gilt,7,.266,2.841);
    }
  }
}

/** 首幅为渡船，下一幅只有船尾的灯。图案按侧壁顺序变化。 */
function ferryScene(b:Stone,p:Pigment,k:number) {
  const {ink,gilt,light}=p;
  disc(b,-1.062,.553,.034,.659,gilt,24);
  disc(b,-1.191,.641,.036,.531,light,24);
  b.face(ink,[[-2.23,-.847,.04],[-1.41,.321,.04],[-.91,-.116,.04],[.15,.569,.04],[1.341,-.876,.04]]);
  b.face(light,[[-1.614,-.831,.041],[.141,.569,.041],[-.491,-.586,.041]]);
  if(k%2===0) {
    b.face(ink,[[-1.51,-.211,.08],[-1.053,-.922,.08],[1.166,-.821,.08],[1.687,-.305,.08]]);
    b.face(gilt,[[-1.521,-.248,.084],[.716,-.416,.084],[1.694,-.319,.084],[1.078,-.626,.084]]);
    arc(b,.049,-.398,.078,.912,.449,0,ink,15,0,Math.PI);
    arc(b,.049,-.398,.082,.797,.732,0,gilt,15,0,Math.PI);
    stroke(b,[1.228,-.481,.083],[1.228,.913,.083],.083,ink);
    stroke(b,[.673,.786,.082],[1.522,.786,.082],.057,gilt);
    diamond(b,.885,.453,.086,.163,.277,vermilion);
  } else {
    for(let i=0;i<4;i++){
      const x=-1.21+i*.896,y=.26*Math.sin(i*.836)+.216;
      stroke(b,[x,y,.063],[x,y-.819,.063],.083,gilt);
      diamond(b,x,y,.069,.169,.147,vermilion);
    }
  }
  water(b,p,-.977);
}

/** 赭色封泥、一只铜铃和循声而来的镇兽。 */
function beastScene(b:Stone,p:Pigment,k:number) {
  const {ink,gilt,light}=p;
  if(k!==1){
    for(const d of sides) {
      const shape=(z:number,pts:number[][],c:number)=>b.face(c,pts.map(([x,y])=>[x*d,y,z]));
      shape(.031,[[.026,1.222],[.884,.702],[1.671,1.506],[1.374,.095],[.954,-.702],[0,-1.004]],ink);
      shape(.044,[[.056,.234],[.989,.727],[1.574,1.37],[1.012,.271],[.131,-.017]],gilt);
      shape(.056,[[.239,.021],[1.173,.276],[.89,-.139],[.459,-.248]],vermilion);
      shape(.065,[[.279,-.41],[.963,-.241],[1.4,-.403],[.536,-.69]],light);
      shape(.071,[[.437,-.591],[.763,-.587],[.514,-1.171]],gilt);
      for(let i=0;i<3;i++) {
        const x=d*(1.326-i*.114),y=.516-i*.656;
        arc(b,x,y,.049,.458,.326,0,gilt,11,.241+i*.473,5.447+i*.473);
      }
    }
    diamond(b,0,.892,.069,.316,.548,light);
    diamond(b,0,.892,.072,.177,.331,gilt);
    arc(b,0,-.979,.083,.537,.413,0,gilt,19);
  }else{
    for(let i=0;i<4;i++) {
      for(const d of sides)b.at(0,0,.032,0,()=>{
        arc(b,0,0,0,1.063+i*.277,1.023+i*.269,0,i%2?gilt:light,13,-.737,.737);
      },1,d<0?Math.PI:0);
    }
    arc(b,0,.914,.058,.31,.199,0,gilt,12);
    b.face(ink,[[-.839,-.66,.061],[-.544,.557,.061],[0,.834,.061],[.544,.557,.061],[.839,-.66,.061]]);
    for(const h of [.452,-.483])stroke(b,[-.576,h,.065],[.576,h,.065],.109,gilt);
    disc(b,0,-.789,.062,.22,gilt,10);
    diamond(b,0,0,.067,.199,.27,vermilion);
  }
}

function lockScene(b:Stone,p:Pigment,k:number) {
  const {ink,gilt,light}=p;
  const x=.61*(k-1),y=.154;
  arc(b,x,y,.032,1.414,1.173,0,ink,32);
  arc(b,x,y,.034,1.347,1.292,0,gilt,32);
  for(let i=0;i<12;i++){
    const t=tau*i/12,dx=Math.cos(t),dy=Math.sin(t);
    stroke(b,[x,y,.035],[x+dx*1.19,y+dy*1.19,.035],.083,k%2?light:ink);
    diamond(b,x+dx*1.316,y+dy*1.316,.038,.076,.096,light);
  }
  disc(b,x,y,.044,.346,ink,14);
  diamond(b,x,y,.048,.206,.239,gilt);
  water(b,p,k===1?-.653:-1.033);
}

function nightScene(b:Stone,p:Pigment,k:number) {
  const {ink,gilt,light,ground}=p;
  const x=(k-1)*.417;
  disc(b,x,.473,.031,.967,light,24);
  disc(b,x+.332,.657,.033,.821,ground,24);
  arc(b,x,.473,.035,1.259,1.225,0,gilt,29,.149,5.411);
  const stars=[[-1.929,.236],[-1.436,.631],[-1.582,1.016],[-.915,1.207],[-.633,1.428]];
  for(const [j,[a,c]] of stars.entries()){
    diamond(b,a,c,.05,.062,.093,gilt);
    if(j>0)stroke(b,[stars[j-1][0],stars[j-1][1],.049],[a,c,.049],.014,gilt);
  }
  for(let i=0;i<6;i++){
    const u=(i-2.5)*.672,h=.327*b.random()-.731;
    b.face(ink,[[u-.611,-1.527,.053],[u,h,.053],[u+.62,-1.527,.053]]);
    b.face(p.light,[[u-.611,-1.527,.055],[u,h,.055],[u-.126,-1.195,.055]],.59);
  }
  for(let i=0;i<3;i++){
    const y=-.359+.079*i,u=.474*i-.599;
    stroke(b,[u,y,.057],[u+1.664,y,.057],.039,gilt);
  }
}

function craneScene(b:Stone,p:Pigment,k:number) {
  const x=(k-1)*.311;
  for(let j=0;j<3;j++)arc(b,x,.024,.037,1.139+j*.176,1.108+j*.176,0,j===1?p.light:p.gilt,23);
  b.face(p.ink,[[-1.67,.639,.041],[-.46,.071,.041],[.063,-.821,.041],[-1.183,-.427,.041]]);
  b.face(p.light,[[-1.671,.641,.048],[-.31,-.296,.048],[.062,-.819,.048]]);
  b.face(p.gilt,[[.128,-.661,.052],[-.24,.072,.052],[1.836,1.14,.052],[.961,-.287,.052]]);
  b.face(p.light,[[.128,-.661,.054],[.86,-.087,.054],[1.836,1.14,.054]]);
  b.face(p.gilt,[[-.352,-.66,.058],[-.76,.791,.058],[-.158,-.502,.058]]);
  b.face(p.gilt,[[-.76,.791,.06],[-1.25,.453,.06],[-.618,.576,.06]]);
  diamond(b,-.084,-.583,.064,.774,.357,p.light);
  diamond(b,-.084,-.583,.067,.449,.227,vermilion);
}

const poems={
  tree:['行灯过水','闻风不响','卸铃十二'],workshop:['制骨','糊纸','结绳'],
  pen:['入殿禁声','循铃而行','封目'],bell:['不追灯影','循声','踏阶无声'],
  sluice:['东闸水尺','三刻为限','闭闸截流'],jade:['水退','断璧','守闸'],
  archive:['月升则起','孤誓','甲碎方休'],coffins:['守夜','夜半闻履','空棺'],
  moon:['月出','更尽','灯归'],
};

/** 墙面叙事从入口向内读。一张图只留一个轮廓和一枚小朱印，不在准星附近追加文字。 */
export function mural(b:Stone,side:number,index:number,w:number,h:number,accent:number,paper:number) {
  const key=b.room.setting;
  if(!(key in poems))return false;
  const k=index%3,label=poems[key as keyof typeof poems][k];
  const p={ink:b.dark,light:accent,gilt:brass,ground:paper};
  b.at(0,h*.481,.167,0,()=>{
    const scale=Math.min(w/5.62,(h-.57)/3.551);
    b.at(-side*.077,.036,0,0,()=>{
      switch(key) {
        case 'tree':case 'workshop':ferryScene(b,p,k);break;
        case 'pen':case 'bell':beastScene(b,p,k);break;
        case 'sluice':case 'jade':lockScene(b,p,k);break;
        case 'coffins':case 'moon':nightScene(b,p,k);break;
        case 'archive':craneScene(b,p,k);break;
      }
    },scale);
    // 褪色的泥皮只沿墙脚和边框剥落。
    for(let j=0;j<13;j++){
      const u=(b.random()-.5)*w*.846,v=-h*.481+.231,jag=b.random()*.39;
      b.face(j%2?b.wall:b.dark,[[u-.098,v,.102],[u+.129,v+jag,.102],[u+.206,v,.102]],.887);
    }
    const x=side*(w/2-.636),y=h*.242;
    b.block(x,y-.69,.106,.396,1.458,.041,b.dark,.011);
    b.write(label,x,y+.023,.132,.302,0xd3af76);
    b.block(x,y-.96,.129,.214,.211,.023,wine,0);
    b.write('渡',x,y-.853,.147,.181,0xeda078);
  });
  return true;
}
