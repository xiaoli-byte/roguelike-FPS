import { arc, brass, chain, diamond, gild, iron, knot, lantern, metal, patina, rod, sides, stud, wine } from './craft';
import { Stone, tau } from './stone';
import { BANKS, RISE } from './levels';
import { DEVICES } from './devices';
import { buildCourier } from './courier';

function bank(b:Stone,i:number) {
  const cross=i%2!==0;
  const center=BANKS[i][6];
  // 收起时可从地砖上的沟槽认出下一对月台的轮廓。
  b.at(center.x,.008,center.z,cross?tau/4:0,()=>{
    for(const d of sides){
      b.block(0,0,4.778*d,3.534,.027,.081,brass,.004);
      b.block(1.773*d,0,0,.069,.027,9.55,brass,.004);
    }
  });
  b.part('月台'+i,()=>{
    for(const t of BANKS[i]){
      b.at(t.x,0,t.z,cross?tau/4:0,()=>{
        const l=cross?t.w:t.d,top=t.top;
        b.block(0,-.1,0,3.535,top+.092,l,iron,.026);
        b.block(0,top-.153,0,3.53,.153,l,cross?patina:0x76423e,.027);
        for(const d of sides){
          b.block(1.622*d,top-.185,0,.122,.191,l,brass,.012);
          b.block(1.398*d,top-.019,0,.065,.028,l,cross?0x74edeb:0xffc069,0,0,true);
          if(l<1)b.block(0,top-.053,l*d*.487,3.19,.044,.024,gild,0);
          // 侧壁在月台升起后才露出。两列灯芯分别标记焚潮的赤金高地、归渡的青色灯路。
          if(top<.39)continue;
          b.at(1.768*d,0,0,d*tau/4,()=>{
            const color=cross?0x82f6df:0xffbc53;
            b.block(0,top-.258,.004,l-.028,.049,.041,brass,.008);
            if(l<1){
              if(top>.55){
                b.block(0,0,.006,.064,top-.263,.022,metal,.009);
                diamond(b,0,top-.378,.044,.092,.113,gild);
              }
              return;
            }
            b.block(0,.057,.002,l-.059,.104,.085,brass,.018);
            b.block(0,.203,.006,l-.217,.674,.034,cross?0x1e454b:0x491f31,.015);
            for(let j=-2;j<=2;j++){
              const x=.63*j,y=.55;
              diamond(b,x,y,.046,.305,.325,brass);
              diamond(b,x,y,.051,.247,.263,iron);
              diamond(b,x,y,.057,.139,.171,j?gild:color,!j);
            }
            for(const s of sides){
              b.block(1.67*s,.125,.035,.12,.842,.09,gild,.02);
              stud(b,1.67*s,.548,.128,.08,iron);
            }
          });
        }
      });
    }
    b.at(center.x,RISE+.012,center.z,0,()=>{
      arc(b,0,0,0,1.316,1.148,.011,brass,24);
      arc(b,0,0,.014,1.242,1.209,.008,0xffffbb,24,0,tau,true);
      diamond(b,0,0,.026,.657,1.064,metal);
      diamond(b,0,0,.033,.451,.799,gild);
      for(let j=0;j<8;j++)stud(b,1.034*Math.sin(j*tau/8),1.034*Math.cos(j*tau/8),.014,.093,brass);
    },1,0,-tau/4);
  });
}

export function lunarCourt(b:Stone){
  buildCourier(b);
  for(let i=0;i<BANKS.length;i++)bank(b,i);
  for(const [i,seal] of DEVICES.moon.entries()){
    const theta=Math.atan2(seal.x,seal.z);
    // 四盏一组。点印后从相应的岸边升起，终战后穿过月光。
    b.part('归岸灯'+i,()=>{
      b.at(0,0,0,theta,()=>{
        for(let j=0;j<4;j++){
          // 北岸两两分列。留出通向石门的中线，抬高灯穗使其不会遮住敌人。
          const spread=(j-1.5)*1.12;
          const u=spread+(i===2?Math.sign(spread)*3.89:0);
          const v=13.56-.18*Math.abs(spread);
          const y=4.42+.67*Math.abs(spread);
          lantern(b,u,y,v,.55,j%2?0xff9046:0xffc95b,true);
        }
      });
    });
  }
  // 锁在月盘上方的两段誓索。焚甲时从封印端依次熔断。
  for(const s of sides)b.part('誓索'+s,()=>{
    const hook:[number,number,number]=[s*11.763,11.084,-23.18];
    const lock:[number,number,number]=[s*.73,8.473,-22.47];
    chain(b,hook,lock,.221,1.76,brass);
    rod(b,lock,[0,8.12,-22.473],.094,metal);
    b.at(s*.387,7.644,-22.473,0,()=>{
      diamond(b,0,0,0,.626,1.027,gild);
      diamond(b,0,0,.013,.539,.892,wine);
      diamond(b,0,0,.029,.257,.533,0xffb24b,true);
      knot(b,0,-.82,.021,1.07);
    });
  });
}
