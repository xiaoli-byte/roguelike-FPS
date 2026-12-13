import { Stone, tau, type Point } from './stone';
import { arc, banner, bark, beam, brass, cable, cedar, chain, diamond, gild, iron, lantern, metal,
  lerp, rod, sides, stud, timber, vermilion, wine } from './craft';
import { crack } from './masonry';
import { eaves } from './eaves';
import { ash } from './keepsakes';
import { lunarCourt } from './lunar';
import type { Piece } from './palace';
import type { Fire } from './halls';

const night=0x18213b, old=0x59424c, rust=0x8b5945, lamp=0xffb548;
const moonstone=0xa2d4ee;

/** 风蚀成高低两截的祭座，避开首领和地面预警所在的中央战斗带。 */
export function moonCover(b:Stone,p:Piece) {
  const x=p.x-b.room.x,z=p.z-b.room.z,d=Math.sign(x);
  b.at(x,p.y,z,0,()=>{
    b.shade(0,0,3.27,3.29,.91);
    b.shade(-.28,-1.13,3.22,4.046,.546);
    b.block(0,.008,0,3.061,.391,3.058,b.wall,.134);
    b.block(0,.326,0,2.895,.236,2.956,b.edge,.059);
    b.block(0,.54,0,2.586,.786,2.649,night,.124);
    b.block(0,1.287,0,2.873,.141,2.937,metal,.049);
    for(let i=0;i<4;i++)b.at(0,0,0,i*tau/4,()=>{
      b.block(0,.59,1.314,2.145,.565,.16,b.edge,.05);
      b.block(0,.723,1.41,1.978,.245,.046,night,.011);
      for(const u of [-1,0,1]){
        diamond(b,u*.521,.86,1.462,.119,.213,brass);
        diamond(b,u*.521,.86,1.464,.069,.152,iron);
      }
    });
    b.block(0,1.407,0,2.781,.332,2.806,b.edge,.061);
    if(z===2){
      b.rock(-.37*d,1.662,0,2.239,.523,2.604,b.wall,-.451*d);
      b.rock(.924*d,1.642,-.34,.772,.329,1.497,b.wall);
    } else {
      b.vessel(0,1.715,0,[[0,1.212],[.176,1.327],[.323,1.386],[.425,1.241],[.396,1.027],[.313,.933]],old,12);
      b.vessel(0,2.013,0,[[0,1.357],[.086,1.333]],brass,12);
      for(let i=0;i<9;i++){
        const a=tau*i/9,r=.61+.19*b.random();
        b.rock(r*Math.cos(a),2.024,r*Math.sin(a),.409,.219,.406,b.dark);
      }
      ash(b,0,2.094,0,.683);
      b.kindle(()=>b.vessel(0,2.103,0,[[0,.652],[.126,.391],[.457,.027,.168]],lamp,7,true));
    }
    for(let i=0;i<4;i++) b.rock(-1.481*d+b.random()*.48,.008,b.random()*2.864-1.43,.448,.219,.353,b.edge);
  });
}

/** 旧观星仪。三道铜圈有真厚度，留出断口和穿月的缝，中央不再套一块实墙。 */
function armillary(b:Stone) {
  b.at(0,5.374,-29.563,0,()=>{
    for(const s of sides) {
      const t=s>0?.522:-.31;
      // 左侧断在云里，裂齿从整环上剥开。
      b.at(s*.171,s*.197,.141,s*.11,()=>{
        const start=s<0?1.789:-1.007,end=s<0?4.088:1.42;
        arc(b,0,0,0,8.691,7.722,.574,old,38,start,end);
        arc(b,0,0,.578,8.503,8.419,.159,brass,38,start,end);
        arc(b,0,0,.58,7.896,7.774,.126,brass,38,start,end);
        for(let i=0;i<24;i++){
          const theta=start+(i+.5)*(end-start)/24;
          b.at(0,0,.548,0,()=>{
            b.block(8.152,-.058,.032,i%3?.17:.436,.116,.128,i%3?metal:brass,.026);
            if(i%3===0) {
              b.block(8.698,-.211,-.636,.691,.422,.677,metal,.08);
              stud(b,8.956,0,.032,.147,brass);
            }
          },1,theta);
        }
        for(let i=0;i<3;i++){
          const r=7.73+i*.317;
          b.at(0,0,.058,0,()=>{
            b.relief(0,0,0,[[r,.372*s],[r+.111,-s*(.247+b.random()*.896)],[r+.344,.298*s]],.392,rust);
          },1,s<0?start:end);
        }
      },1,0,t*.41);
    }
    // 内侧月份刻度缓慢运转，外环的缺口、支座以及出口不动。
    b.rotate(0,0,0,'z',.027,()=>{
      arc(b,0,0,.733,6.873,6.538,.231,metal,72);
      arc(b,0,0,.967,6.721,6.678,.057,brass,72);
      for(let i=0;i<12;i++)b.at(0,0,0,0,()=>{
        b.block(6.676,-.271,.906,.528,.561,.166,night,.058,.0);
        diamond(b,6.689,.009,1.114,.347,.376,brass);
        diamond(b,6.689,.01,1.118,.155,.246,moonstone);
        for(let j=1;j<6;j++)b.at(0,0,.912,0,()=>b.block(6.521,-.056,.054,.218,.074,.103,brass,.014),1,tau*j/72);
      },1,i*tau/12);
    });
    b.at(0,0,-1.154,.479,()=>{
      arc(b,0,0,0,7.492,7.271,.28,brass,53,-1.409,3.931);
      arc(b,0,0,.069,7.205,7.139,.112,old,57,-.865,3.835);
    },1,.495,.136);
    for(const s of sides) {
      const top:Point=[s*7.06,.31,.654],foot:Point=[s*11.717,-3.88,4.351];
      rod(b,top,foot,.322,metal,.671,10);
      for(let j=0;j<6;j++){
        const t=.049+j*.161,w=.327+t*.349;
        rod(b,lerp(top,foot,t),lerp(top,foot,t+.047),w+.046,j%2?old:brass,w+.074,10);
        rod(b,lerp(top,foot,t+.043),lerp(top,foot,t+.054),w+.082,brass,w+.083,10);
      }
      arc(b,s*7.04,.306,.571,.585,.179,.292,old,16);
      arc(b,s*7.04,.306,.854,.492,.412,.059,brass,16);
      stud(b,s*7.04,.306,.861,.237,gild);
      rod(b,[s*8.243,-1.76,.24],[s*11.364,-4.04,4.287],.181,old,.292,7);
      chain(b,[s*8.176,1.117,1.018],[s*12.447,4.554,4.947],.196,1.333,brass);
      // 铜座落在最后一级石台上，锁住小环的两个断端。
      b.at(s*2.944,-5.374,1.872,0,()=>{
        b.block(0,0,0,1.113,.25,.967,night,.07);
        b.block(0,.199,0,.84,.431,.759,old,.052);
        b.block(0,.613,0,.883,.129,.851,brass,.046);
        b.vessel(0,.73,0,[[0,.352],[.243,.235],[.307,.246]],metal,10);
        b.kindle(()=>diamond(b,0,.448,.391,.127,.161,lamp));
        b.shade(0,0,1.189,1.038,.688);
      });
      b.block(s*6.64,-5.379,1.05,4.312,.811,2.913,night,.067);
      for(let j=0;j<3;j++) {
        b.at(s*(6.621-j*.42),-4.711+j*.83,1.05,0,()=>{
          b.block(0,0,0,4.424,.817,2.982,b.wall,.091);
          b.block(0,.718,0,4.566,.152,3.151,metal,.036);
          for(let k=-1;k<=1;k++){
            const x=k*1.299;
            b.block(x,.113,1.486,1.169,.483,.119,night,.036);
            diamond(b,x,.344,1.556,.22,.212,brass);
            diamond(b,x,.344,1.567,.154,.15,old);
            b.kindle(()=>diamond(b,x,.344,1.571,.085,.084,lamp));
          }
        });
      }
    }
    // 战斗结束时刻线和红结渡灯依次亮起。
    b.kindle(()=>{
      arc(b,0,-2.961,1.832,3.647,3.573,.074,lamp,40,-.622,3.791,true);
      for(let i=0;i<9;i++){
        const t=.042+i*.382;
        diamond(b,3.851*Math.cos(t),-2.961+3.851*Math.sin(t),1.943,.079,.223,lamp,true);
      }
    });
  });
}

function watch(b:Stone,s:number,fires:Fire[]) {
  const x=s*12.5;
  b.at(x,0,-25,-.079*s,()=>{
    b.shade(0,0,5.05,6.271,.981);
    b.shade(0,2.299,6.289,7.479,.331,0,0xff6434);
    b.block(0,.008,0,4.455,.418,5.528,b.wall,.139);
    b.block(0,.369,0,4.411,.451,5.371,b.edge,.102);
    b.block(0,.738,0,4.062,4.681,4.735,night,.149);
    for(let i=0;i<3;i++) b.block(0,.923+i*1.394,0,3.874-i*.183,1.36,5.012-i*.247,b.wall,.147);
    for(const d of sides) {
      b.block(d*1.783,1.13,2.33,.493,4.194,.422,metal,.112);
      for(const t of sides){
        const u=d*1.788,v=t*1.926;
        b.vessel(u,5.583,v,[[0,.244],[4.709,.212]],timber,8);
        for(const h of [5.76,6.653,9.373,9.768])b.vessel(u,h,v,[[0,.277],[.176,.281]],brass,8);
        beam(b,[u,8.827,v],[u*.341,10.098,v],.224,.302,timber,.032);
      }
    }
    b.block(0,5.241,0,4.712,.33,5.257,b.edge,.113);
    b.block(0,5.564,0,4.608,.239,5.131,brass,.047);
    b.block(0,9.908,0,4.649,.261,5.032,bark,.057);
    b.at(0,10.16,0,0,()=>eaves(b,7.307,7.55,1.663,night));
    b.vessel(0,5.74,0,[[0,1.225],[.313,1.134],[.754,.661],[1.056,1.086],[1.291,1.137]],old,10);
    b.vessel(0,6.91,0,[[0,1.177],[.18,1.296]],brass,12);
    b.flame(7.064,()=>{
      for(let i=0;i<6;i++){
        const a=tau*i/6,u=Math.cos(a)*.563,v=Math.sin(a)*.563;
        b.vessel(u,7.046,v,[[0,.391],[.667,.42,-.081],[1.71+b.random()*.628,.034,s*.269]],i%3?0xff692b:0xffbf42,6,true);
      }
    });
    const [u,y,z]=b.local(0,7.811,.529);
    fires.push({x:b.room.x+u,y,z:b.room.z+z,color:0xff6424});
    b.lamp(0,7.831,1.193,13.382,0xff783b,.917);
    b.air('spark',0,7.118,1.075,1.533,3.61,0xff9234,.71,11,[s*1.931,0,0]);
    b.air('mist',0,1.316,-9.714,23.551,4.84,0xff7666,.131,3);
    b.block(0,11.426,0,.33,6.828,.33,bark,.052);
    b.vessel(0,18.174,0,[[0,.269],[.21,.341],[.792,0]],brass);
    // 旗向山口展开，边沿逐片缺失，根部不随风摆动。
    b.at(0,17.873,0,0,()=>banner(b,0,0,0,3.116,4.192,vermilion,gild,true),1,1.416*s);
  });
}

// 两圈远山只在祭台外围出现。塔楼的明窗比近景烽火暗一档，避免和交互物混淆。
function skyline(b:Stone) {
  for(const d of sides){
    for(let j=0;j<5;j++) {
      const x=d*(19.342+4.621*j),z=-48.264-9.02*(j%3),h=4.813+j*2.787;
      b.rock(x,-5,z,9.962+b.random()*6.41,6.371+h,13.37,night,1.442*d);
      if(j%2===0) {
        b.at(x,h,z,.104*d,()=>{
          for(let i=0;i<3;i++){
            const w=5.7-i*.853;
            b.block(0,i*3.17,0,w,3.333,w,night,.144);
            for(let k=-1;k<=1;k++) b.block(k*w*.241,i*3.17+1.071,w*.5,.273,.882,.099,0xd38367,0,0,true);
            b.at(0,i*3.17+2.853,0,0,()=>eaves(b,w*1.61,w*1.36,1.456,night,false));
          }
          rod(b,[0,9,0],[0,13.3,0],.293,night,.048);
        },.884+j*.086);
      }
    }
  }
}

function galleries(b:Stone) {
  for(const s of sides) {
    for(let i=0;i<5;i++){
      const z=-17+i*9;
      const reach=i===1?7.956:i===3?9.813:11.814;
      b.at(26.63*s,0,z,0,()=>{
        // 屋架从墙上伸出。榫头、斜撑和折断的椽子限制在通路上方。
        b.block(0,.019,0,2.671,11.827,2.632,night,.116);
        b.block(-s*2.446,9.811,0,6.921,1.133,2.883,b.wall,.133);
        beam(b,[-s*.316,6.489,0],[-s*6.307,11.962,0],1.201,.86,timber,.091);
        b.block(-s*(reach*.5),11.217,0,reach+1.843,.796,2.631,bark,.084);
        b.block(-s*(reach*.5),12.004,0,reach+1.67,.339,2.747,metal,.069);
        for(const j of sides) {
          const v=j*1.159;
          b.block(-s*(reach*.5),11.572,v,reach+1.918,.273,.481,brass,.028);
          b.block(-s*reach,10.927,v,.668,1.884,.624,bark,.053);
          stud(b,-s*reach,11.692,v+.287,.213,gild);
        }
        for(let k=0;k<6;k++){
          const w=reach*(i%2?.672:.784)+b.random()*4.413,v=k*1.479-3.748;
          const a:Point=[s*1.227,13.462,v],c:Point=[-s*w,12.947-.101*b.random(),v+.264];
          beam(b,a,c,.361,.545,timber,.051);
          if(i%2===1&&k<3) continue;
          beam(b,[a[0],a[1]+.426,a[2]],[c[0]+s*1.371,c[1]+.426,c[2]],1.572,.407,night,.069);
          beam(b,[c[0],c[1],c[2]],[c[0]-s*(.577+b.random()),c[1]+.327,c[2]-.084],.351,.223,cedar);
        }
      });
      if(i<4) {
        const u=26.63-reach*.44;
        cable(b,[s*u,11.779,z],[s*22.496,11.863,z+9],2.872,.08,bark);
      }
      b.shade(s*23.917,z,9.684,6.411,.46,.041*s);
      if(i%2===1) b.air('ray',s*15.285,0,z+1.472,5.883,13.745,0x7caeff,.196,1,[-s*4.91,0,1.341]);
    }
  }
}

function court(b:Stone) {
  b.at(0,.027,0,0,()=>{
    for(const [r,w,c] of [[9.671,.12,night],[11.764,.193,b.wall],[11.91,.028,brass],[12.942,.051,metal]]){
      arc(b,0,0,0,r,r-w,0,c,72);
    }
    for(let j=0;j<24;j++) {
      const a=tau*j/24,t=a+tau/24;
      arc(b,0,0,.004,11.36,10.212,0,j%2?0x303d59:0x344260,4,a+.008,t-.008);
      b.at(0,0,.005,0,()=>{
        diamond(b,10.848,0,.002,.342,.452,metal);
        diamond(b,10.848,0,.003,.247,.338,night);
        if(j%3===0)b.kindle(()=>diamond(b,10.848,0,.004,.094,.173,lamp));
        for(const d of sides) {
          b.face(old,[[10.776,d*.577,0],[10.961,d*.577,0],[10.927,d*1.203,0],[10.883,d*1.287,0]]);
        }
      },1,a+.131);
    }
  },1,0,-Math.PI/2);
  b.shade(0,-6,5.22,4.196,.53);
  ash(b,0,.012,-6,2.684,12);
  for(let i=0;i<3;i++)crack(b,0,0,-6,i*2.12,2.51+1.96*b.random(),night);
  for(const d of sides){
    for(let i=1;i<9;i+=3){
      const x=d*(13.49+b.random()*8.45),z=-21.5+i*5.41;
      crack(b,x,0,z,b.random()*tau,1.42+2.63*b.random(),night);
      b.shade(x,z,1.682,3.038,.379,i*.511);
    }
    for(let i=0;i<11;i++){
      const x=d*(1.226+2.521*i);
      b.block(x,1.953,-28.534,2.342,.344,1.073,night,.051);
      if(i>1&&i%4!==0) b.block(x,2.262,-28.523,2.228,i%3===0?1.247:.741,1.076,b.wall,.084);
    }
  }
}

export function moon(b:Stone,fires:Fire[]) {
  lunarCourt(b);
  skyLineAndWall(b);
  galleries(b);
  court(b);
  armillary(b);
  b.launch(13,()=>lantern(b,-3.721,4.86,-20.792,.807,0xff8438,'pair'));
  for(const s of sides)watch(b,s,fires);
  b.lamp(0,12,0,34,0x91bbff,.44);
}

// 从祭台回望驿站，石门所在的高墙留有驿楼剪影。
function skyLineAndWall(b:Stone) {
  skyline(b);
  b.at(0,9.162,26.48,Math.PI,()=>eaves(b,19.685,5.384,2.947,night,false));
  b.block(0,6.681,26.56,5.822,1.298,.569,bark,.085);
  b.at(0,7.325,26.241,Math.PI,()=>b.write('残月祭台',0,0,0,1.027,gild,false));
  for(const s of sides) {
    b.block(s*5.826,0,26.972,1.966,9.626,1.933,night,.132);
    for(const h of [.382,2.531,7.926])b.block(s*5.826,h,26.972,2.239,.361,2.236,metal,.053);
    banner(b,s*5.845,8.079,25.661,2.57,5.856,wine,brass,true);
    for(let i=0;i<3;i++){
      const x=s*(10.145+i*6.262);
      b.block(x,1.21,27.711,5.371,10.77,.818,night,.113);
      b.block(x,1.378,27.268,5.183,10.405,.102,b.wall,.038);
      for(let j=0;j<3;j++) b.block(x+(j-1)*1.476,3.262,27.181,1.146,6.798,.187,old,.041);
    }
  }
}
