import { Stone, tau } from './stone';
import { arc, brass, cable, cedar, diamond, disc, gild, iron, ivory, knot, lantern, metal,
  patina, rod, sides, silk, stud, timber, vermilion, wine } from './craft';
import { handbell, jug, print, tea } from './keepsakes';
import { COUNTER, DEVICES, SHRINE, STEPS, TIDAL, type Device } from './devices';
import { floorAt } from './levels';

const amber=0xffbb50, mist=0x7bf8ef, lake=0x285e68;
const sigil=(b:Stone,index:number,draw:()=>void)=>b.signal(index,draw);

function axle(b:Stone,i:number) {
  const jade=b.room.setting==='jade';
  b.block(0,.13,-.2,.356,1.154,.334,timber,.05);
  rod(b,[0,.983,-.38],[0,.983,.276],.133,brass,.124,10);
  for(const s of sides){
    rod(b,[s*.34,.143,-.249],[0,.941,-.21],.081,brass,.071);
  }
  // 轴心的本地位置固定，手柄与轮缘一起转。
  b.part('手轮',()=>{
    arc(b,0,.983,.04,.592,.493,.122,jade?patina:brass,20);
    sigil(b,i,()=>arc(b,0,.983,.164,.556,.518,.012,amber,20));
    for(let j=0;j<6;j++) b.at(0,.983,.095,0,()=>{
      rod(b,[0,.161,0],[0,.724,0],.061,jade?gild:cedar,.048,6);
      rod(b,[0,.659,0],[0,.753,0],.076,brass,.062);
      if(!j)rod(b,[0,.621,0],[0,.621,.318],.061,vermilion,.074);
    },1,j*tau/6);
  });
  disc(b,0,.983,.287,.243,gild);
  disc(b,0,.983,.302,.207,iron);
}

function device(b:Stone,d:Device,i:number){
  const {form,glyph}=d;
  const s=form==='seal'?1.43:1;
  b.shade(0,0,1.631,1.549,.919);
  // 金环在可操作时亮起，生效瞬间转青，之后退回暗铜色。
  b.at(0,.064,0,0,()=>{
    if(!d.height) {
      disc(b,0,0,0,1.052,iron,24);
      arc(b,0,0,.003,1.013,.893,.013,brass,24);
      diamond(b,0,0,.019,.782,.839,wine);
      b.write(glyph,0,0,.03,.964,ivory);
    }
    for(let j=0;j<4;j++){
      const angle=tau*j/4;
      sigil(b,i,()=>arc(b,0,0,.024,s*1.09,s*1.014,.014,amber,7,angle+.097,angle+1.474));
      b.at(0,0,.015,0,()=>{
        diamond(b,0,1.094*s,.023,.149,.24,brass);
        sigil(b,i,()=>diamond(b,0,1.094*s,.025,.088,.167,amber));
      },1,angle);
    }
  },1,0,-tau/4);
  if(!d.height)return;
  b.vessel(0,0,0,[[0,.59],[.093,.57],[.263,.449],[.283,.391]],metal,8);
  b.vessel(0,.112,0,[[0,.584],[.049,.58]],brass,8);
  if(form==='bell'){
    for(const s of sides){
      rod(b,[s*.463,.212,0],[s*.474,2,0],.072,timber);
      rod(b,[s*.463,1.846,0],[s*.48,2,0],.087,gild);
    }
    b.block(0,1.953,0,1.323,.174,.192,vermilion,.04);
    b.swing(1,[-.6,1.946,0],[.6,1.946,0],.81,()=>{
      handbell(b,0,1.872,0,2.14);
      // 只给能敲的铃做一圈嵌青。九个菱钉落在钟腰的九个平面上，随铃一起摆动。
      b.vessel(0,1.354,0,[[0,.312],[.108,.306]],patina,9);
      for(let j=0;j<9;j++) b.at(0,1.408,0,tau/4-(j+.5)*tau/9,()=>{
        diamond(b,0,0,.294,.077,.049,gild);
        diamond(b,0,0,.297,.041,.027,wine);
      });
      cable(b,[0,1.064,0],[.032,.784,.24],.09,.028,vermilion);
      knot(b,.032,.807,.231,.77);
    });
  }else if(form==='axle') {
    axle(b,i);
    b.write(glyph,0,.984,.329,.318,ivory);
  }else if(form==='lantern'){
    // 八角灯转半格，正面留一整片灯纸写字，灯骨只沿折角走。
    const panel=tau/16;
    b.at(0,0,0,panel,()=>b.vessel(0,.263,0,[[0,.356],[.29,.194],[.386,.39]],patina,8));
    const build=()=>{
      b.at(0,0,0,panel,()=>{
        sigil(b,i,()=>b.vessel(0,.63,0,[[0,.283],[.189,.417],[.594,.417],[.831,.274]],amber,8));
        for(let j=0;j<8;j++)b.at(0,0,0,j*tau/8,()=>{
          rod(b,[0,.655,.289],[0,.819,.414],.024,cedar);
          rod(b,[0,.81,.414],[0,1.248,.414],.024,cedar);
          rod(b,[0,1.231,.414],[0,1.457,.288],.024,cedar);
        });
        b.vessel(0,1.424,0,[[0,.428],[.053,.431],[.177,.122]],wine,8);
      });
      arc(b,0,1.603,0,.161,.127,.049,brass,9,0,Math.PI);
      b.write(glyph,0,1.037,.417*Math.cos(panel)+.004,.343,wine);
    };
    if(b.room.setting==='ferry')b.part('引渡灯',build);
    else build();
  }else{
    b.vessel(0,.251,0,[[0,.386],[.287,.328],[.367,.471],[.484,.519]],patina,8);
    b.vessel(0,.671,0,[[0,.557],[.093,.557]],brass,8);
    if(form==='scroll'){
      b.block(0,.723,0,.799,.771,.167,timber,.041);
      b.block(0,.771,.114,.594,.657,.061,silk,0);
      b.write(glyph,0,1.081,.162,.535,wine);
      for(const s of sides)rod(b,[s*.31,.768,.119],[s*.31,1.478,.119],.052,brass);
    }else if(form==='kettle'){
      jug(b,.143,.761,-.1,.739,patina);
      tea(b,-.184,.782,.133,1.064);
      b.air('steam',-.191,.868,.144,.221,.871,ivory,.51,6);
    }else if(form==='forge'){
      b.vessel(0,.728,0,[[0,.499],[.194,.432],[.288,.516]],iron,10);
      sigil(b,i,()=>b.vessel(0,1.011,0,[[0,.452],[.064,.436]],amber,10));
    }else if(b.room.setting==='pass'){
      b.part('归灯',()=>lantern(b,0,1.525,0,.697,amber,'pair'));
    }else{
      b.vessel(0,.731,0,[[0,.263],[.19,.396],[.271,.461],[.306,.406]],metal,10);
      for(let k=-1;k<=1;k++){
        rod(b,[.061*k,.974,0],[.129*k,1.53,0],.019,vermilion);
        b.air('steam',.129*k,1.553,0,.163,1.231,ivory,.346,3);
      }
    }
  }
  if(form!=='axle'&&form!=='scroll'&&form!=='lantern') {
    diamond(b,0,.405,.486,.325,.328,wine);
    b.write(glyph,0,.405,.511,.324,ivory);
  }
  for(const s of sides)sigil(b,i,()=>stud(b,s*.293,.207,.361,.062,amber));
}

// 暗道、玉阶和棺桥的位置由工作中的碰撞体同步。待机时阶面全部藏在地板下。
function stairs(b:Stone) {
  const {w,d,n,height}=STEPS,jade=b.room.setting==='jade';
  for(const s of sides){
    b.block(s*w*.49,.019,-d/2,.093,.021,d,brass,0);
    for(let i=0;i<n;i++)stud(b,s*w*.49,.052,-(i+.5)*d/n,.067,gild);
  }
  b.part('升阶',()=>{
    for(let i=0;i<n;i++){
      const y=height*(i+1)/n,z=-(i+.5)*d/n;
      b.block(0,-.064,z,w,y+.051,d/n,jade?lake:metal,.018);
      b.block(0,y-.091,z,w,.091,d/n,jade?0x499384:timber,.019);
      b.block(0,y-.112,z+d/n*.489,w,.044,.041,brass,.008);
      for(const s of sides) {
        b.block(s*w*.428,y-.057,z,.186,.066,d/n*.842,brass,.017);
        b.block(s*w*.428,y+.01,z,.078,.007,d/n*.646,jade?mist:amber,0,0,true);
      }
    }
  });
}

function stream(b:Stone) {
  // 筑闸的铁靴印在退水后显露，朝东折回十字闸柄。碎玉留在主水道内。
  for(let i=0;i<13;i++){
    const t=i/12;
    const x=-.48+.64*Math.sin(2.3*t)+1.54*t**4;
    const z=-4.856+8.021*t;
    print(b,x+(i%2?.173:-.173),.039,z,-.11-.967*t*t,i%2===1,1.18,iron,true);
    b.shade(x,z,.531,.65,.61);
  }
  b.at(.547,.074,2.11,.73,()=>{
    b.at(0,0,0,0,()=>{
      arc(b,0,0,0,.34,.221,.085,patina,15,.079,4.266);
      arc(b,0,0,.081,.269,.245,.011,mist,15,.079,4.266,true);
      diamond(b,0,.305,.103,.064,.063,gild);
    },1,0,-tau/4);
    cable(b,[0,.078,-.289],[-.314,.117,-.427],.056,.024,wine);
  });
  for(const s of sides)for(let j=0;j<7;j++){
    const z=-5.46+1.705*j;
    b.block(s*1.891,.032,z,.115,.043,1.286,metal,.012);
    b.block(s*1.887,.068,z,.061,.008,.824,brass,.006);
    b.rock(s*1.671,.023,z+.55,.318,.229,.43,patina);
    b.shade(s*1.696,z+.48,.67,.469,.621);
  }
  const {w,d,height:h}=TIDAL;
  b.part('水位',()=>b.river(()=>{
    const rows=[[-6.2,.023],[-6,.416],[-5.541,h],[-3.966,h],[-2.033,h],[0,h],[2.264,h],[4.21,h],[5.42,h],[5.762,.433],[6.018,.292],[6.217,.117],[6.391,.029]];
    for(let i=1;i<rows.length;i++){
      const [z,y]=rows[i],[za,ya]=rows[i-1];
      for(let j=0;j<10;j++){
        const l=w*(j/10-.5),r=w*((j+1)/10-.5);
        b.face(0x25818d,[[l,ya,za],[l,y,z],[r,y,z],[r,ya,za]]);
      }
      for(const s of sides){
        const x=s*w*.5;
        b.face(0x216f83,[[x,ya,za],[x,y,z],[x,.011,z],[x,.011,za]]);
      }
    }
    for(const s of sides) {
      b.air('mist',0,h,s*4.75,4.286,.732,0xacf9ef,.281,4);
    }
  }));
  for(const s of sides){
    b.block(0,0,s*(d+.19)*.5,w,.107,.18,metal,.019);
    for(let j=-7;j<=7;j++)b.block(j*.251,.082,s*(d+.19)*.5,.069,.033,.216,brass,.004);
  }
}

export function mechanismArt(b:Stone) {
  const r=b.room;
  DEVICES[r.setting].forEach((d,i)=>{
    const y=floorAt(r,r.z+d.z,r.x+d.x);
    // 面向入口的梯段，从机关底座向真实梯脚投下斜光，窄台上的光不会跨到邻道。
    const entry=r.tiers.find(t=>t.up==='N'&&Math.abs(t.x-d.x)<t.w/2&&
      Math.abs(y-t.top)<.01&&t.z-t.d/2>=d.z&&t.z-t.d/2-d.z<4);
    if(entry)b.stairs[i].set(entry.x-d.x,1/(entry.z+entry.d/2-d.z+1.06),y+1.52,2/entry.w);
    b.at(d.x,y,d.z,0,()=>device(b,d,i));
  });
  if(r.setting==='tree'||r.setting==='jade')stairs(b);
  if(r.setting==='coffins')b.at(COUNTER.x,0,COUNTER.z,tau/4,()=>stairs(b));
  if(r.setting==='sluice')stream(b);
  if(r.setting==='vigil'){
    b.at(SHRINE.x,1.264,SHRINE.z,0,()=>{
      for(let j=0;j<12;j++) {
        const t=j*tau/12;
        b.ward(()=>arc(b,0,0,0,SHRINE.r,SHRINE.r-.064,.019,brass,6,t+.044,t+.454));
        b.guardRing(()=>{
          arc(b,0,0,.012,SHRINE.r+.075,SHRINE.r+.018,.023,0x16444c,7,t+.028,t+.496);
          arc(b,0,0,.013,SHRINE.r-.12,SHRINE.r-.21,.022,0x102533,4,t+.186,t+.338);
        });
      }
    },1,0,-tau/4);
  }
}
