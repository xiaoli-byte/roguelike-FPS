import { Stone, tau } from './stone';
import { arc, banner, bark, brass, cable, chain, cordPoint, diamond, disc, gild, iron, ivory,
  knot, metal, patina, rod, sides, silk, stud, timber, vermilion, wine } from './craft';
import { ash, print } from './keepsakes';
import { fractureArt } from './fracture';

/** 紫门嵌在左侧石壁里。灯纸或誓简的封印在清场后亮起，让玩家先看到门的轮廓。 */
export function vaultWall(b:Stone) {
  fractureArt(b);
  const title=b.room.setting==='wick'?'余烬':'碧魄';
  const size=b.room.w/2,glow=0xc282ff;
  b.at(-size+.071,2.376,1,tau/4,()=>{
    disc(b,0,0,.011,2.787,b.dark,36);
    arc(b,0,0,.013,3.184,2.736,.204,b.wall,36);
    arc(b,0,0,.22,2.873,2.811,.102,metal,36);
    arc(b,0,0,.008,2.734,2.663,.346,b.edge,36);
    for(let j=0;j<18;j++){
      const start=j*tau/18;
      arc(b,0,0,.198,3.163,2.964,.113,j%2?metal:b.edge,4,start+.023,start+.323);
      b.at(0,0,0,0,()=>{
        diamond(b,0,3.042,.344,.143,.219,b.dark);
        b.kindle(()=>diamond(b,0,3.042,.353,.074,.131,glow,true));
        if(j%3===0) {
          b.block(0,3.138,.163,.311,.316,.116,metal,.031);
          stud(b,0,3.321,.223,.083,brass);
        }
      },1,start);
    }
    // 墙上只剩暗刻的封泥，门开后这部分被旋涡遮住。
    for(let i=0;i<3;i++){
      const x=(i-1)*.588;
      b.at(x,.235,.056,0,()=>{
        b.block(0,-.991,.011,.386,1.956,.024,i===1?metal:iron,.019);
        b.block(0,-.843,.031,.296,1.644,.016,b.dark,.011);
        for(let j=0;j<5;j++)diamond(b,0,.561-j*.274,.058,.068,.104,i===1?brass:metal);
      },1,(i-1)*-.329);
    }
    b.block(0,2.994,.194,2.098,.719,.353,b.dark,.048);
    b.block(0,3.636,.211,2.166,.113,.412,brass,.034);
    b.write(title,0,3.334,.379,.486,0x866d86,false);
    b.kindle(()=>arc(b,0,0,.345,2.782,2.739,.031,glow,36,0,tau,true));
    b.shade(0,.712,4.08,2.993,.874);
  });
}

function copperShelves(b:Stone,z:number,d:number) {
  b.at(d*2.84,1.4,z,-d*tau/4,()=>{
    for(const x of [-1.521,1.484]) {
      b.block(x,.092,0,2.471,2.176,.239,b.dark,.061);
      b.block(x,.167,.132,2.331,2.001,.073,bark,.021);
      for(let j=0;j<3;j++){
        const u=x+.711*(j-1);
        arc(b,u,1.487,.171,.184,.139,.049,brass,11,2.396,6.526);
        stud(b,u-.132,1.631,.217,.053,gild);
        b.block(u,.577,.196,.079,.641,.024,cedarTone,.012);
        b.kindle(()=>diamond(b,u,.651,.213,.067,.144,0xffa044,true));
      }
      for(const s of sides)b.block(x,s>0?2.218:0,.072,2.672,.141,.471,timber,.027);
    }
  });
}
const cedarTone=0x804242;

function ironGate(b:Stone,z:number,d:number) {
  b.at(d*2.83,0,z,-d*tau/4,()=>{
    for(const x of [-1.57,1.57]){
      b.block(x,1.251,0,2.454,3.198,.153,b.dark,.019);
      for(let j=-2;j<=2;j++){
        rod(b,[x+j*.452,1.329,.194],[x+j*.452,4.207,.194],.063,metal);
        b.vessel(x+j*.452,1.662,.193,[[0,.089],[.122,.093]],brass,7);
      }
      for(const h of [1.138,2.363,4.072])b.block(x,h,.146,2.672,.171,.139,metal,.018);
      chain(b,[x-1.124,3.231,.224],[x+1.174,3.706,.224],.093,.831,metal);
    }
  });
}

function wetPass(b:Stone,z:number,d:number) {
  b.block(d*1.959,.018,z,.621,.015,7.851,b.dark,0);
  b.current(()=>b.block(d*1.959,.034,z,.531,.012,7.837,patina,0));
  for(let i=0;i<28;i++)b.block(d*1.963,.044,z-3.86+i*.284,.636,.021,.099,metal,0);
  b.air('mist',d*1.937,.323,z,3.462,1.32,0x6dfbd1,.169,3);
  b.at(d*2.831,1.48,z,-d*tau/4,()=>{
    for(const x of [-1.551,1.551]) {
      arc(b,x,1.119,.012,.997,.701,.106,patina,22);
      arc(b,x,1.119,.126,.893,.842,.031,brass,22);
      for(let j=0;j<3;j++)b.block(x,1.031+j*.164,.14,.234+.107*j,.066,.016,brass,0);
      b.kindle(()=>diamond(b,x,1.167,.144,.157,.417,0x59e3b2,true));
    }
  });
}

function memorial(b:Stone,z:number,d:number) {
  b.at(2.757*d,0,z,-d*tau/4,()=>{
    for(const x of [-1.542,1.542]){
      b.block(x,1.054,0,2.26,3.496,.173,bark,.077);
      b.block(x,1.142,.104,2.039,3.236,.059,wine,.023);
      const t=d>0?(x>0?'七年':'守闸'):(x>0?'寒泉':'灯火');
      b.write(t,x,2.814,.164,.721,ivory);
      for(const i of sides)banner(b,x+i*.718,4.143,.252,.327,2.763,silk,metal,true);
    }
  });
}

/** 五段门廊各留下一段前室的痕迹，玩家由此预知下一室的用途。 */
export function footprints(b:Stone,step:number,z:number) {
  for(const d of sides) {
    if(step===1)copperShelves(b,z,d);
    if(step===2)ironGate(b,z,d);
    if(step===3)wetPass(b,z,d);
    if(step===4)memorial(b,z,d);
    if(step===5) {
      b.at(d*2.863,0,z,-d*tau/4,()=>{
        for(const x of [-1.498,1.498]){
          const a:[number,number,number]=[x-1.142,3.77,.223],c:[number,number,number]=[x+1.142,3.64,.223];
          cable(b,a,c,.487,.03,vermilion);
          for(let i=0;i<3;i++){
            const p=cordPoint(a,c,.487,i*.346+.141);
            knot(b,...p,1.142);
          }
        }
      });
    }
    for(let j=0;j<3;j++)b.block(d*1.358,.006,z+(j-1)*2.514,.035,.013,2.458,brass,0);
  }
  if(step===1)ash(b,-1.392,.006,z+1.835,.847);
  if(step>1) {
    for(let i=0;i<7;i++) {
      const forward=step===4||step===5;
      print(b,(forward?-.844:.326)+(i%2?.184:-.197),0,z+3.05-i,.149,i%2===0,forward?1.11:.718,b.dark,forward);
    }
  }
}
