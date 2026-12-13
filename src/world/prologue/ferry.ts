import { Stone, tau, type Point } from './stone';
import { arc, bark, beam, brass, cable, cedar, ivory, lantern, metal, rod, sides, silk, timber, wine } from './craft';
import { druse, grass, roots, shelf, vine } from './growth';

// 船肋沿首尾收束。每舷的纵向木板共用船肋，前后舷有真实厚度。
function skiff(b:Stone) {
  const ribs=[[-4.12,.43,1.55],[-3.4,1.18,1.09],[-2.49,1.44,.87],[-.7,1.53,.81],
    [1.26,1.55,.83],[2.65,1.31,1.04],[3.7,.74,1.45],[4.31,.045,1.81]];
  const point=(i:number,t:number,s:number):Point=>{
    const [z,w,h]=ribs[i];
    return [s*w*(.62+t*.38),-.41+t*(h+.41),z];
  };
  for(let i=1;i<ribs.length;i++){
    for(const s of sides){
      for(let j=0;j<6;j++) {
        const a=point(i-1,j/6,s),u=point(i-1,(j+1)/6-.009,s);
        const c=point(i,j/6,s),v=point(i,(j+1)/6-.009,s);
        b.face([bark,bark,timber,cedar,0x85433b,wine][j],[a,u,v,c],.85+.19*b.random());
        if(j>=3) rod(b,a,c,.021,bark,.021,4);
      }
      const a=point(i-1,1,s),c=point(i,1,s);
      rod(b,a,c,.118,bark,.118,7);
      rod(b,point(i-1,.88,s),point(i,.88,s),.043,brass);
      rod(b,point(i,.23,s),c,.084,timber);
      b.vessel(...c,[[0,.14],[.16,.13],[.218,.081]],brass,6);
    }
    const [z,w]=ribs[i],[pz,pw]=ribs[i-1];
    const n=Math.ceil((z-pz)/.35);
    for(let j=0;j<n;j++){
      const t=(j+.5)/n;
      b.block(0,.326,pz+t*(z-pz),1.68*(pw*(1-t)+w*t),.132,(z-pz)/n-.012,j%3?timber:cedar,.019);
    }
  }
  for(const z of [-3.2,-2.12,.46,1.57,2.85]) b.block(0,.66,z,Math.abs(z)>2.5?2.35:2.83,.14,.46,cedar,.024);
  for(const s of sides){
    rod(b,[s*1.43,.74,-2.4],[s*1.43,1.33,-2.4],.09,metal);
    rod(b,[s*1.43,.74,.12],[s*1.43,1.33,.12],.09,metal);
  }
  // 油布篷，弯木脊与大漆包边。最后一幅油布已撕开。
  const curve=(i:number,z:number,k=1):Point=>[1.47*k*Math.cos(i*Math.PI/10),1.33+1.29*k*Math.sin(i*Math.PI/10),z];
  for(let i=0;i<10;i++){
    for(let j=0;j<6;j++){
      const z=-2.53+j*.48;
      if(i===2&&j===5 || i===3&&j>3)continue;
      b.face(j%2?0x255066:0x2b6373,[curve(i,z),curve(i+1,z),curve(i+1,z+.48),curve(i,z+.48)],.83+b.random()*.21);
      if(i===0||i===9) rod(b,curve(i===0?0:10,z),curve(i===0?0:10,z+.48),.055,brass);
    }
    for(const z of [-2.53,-1.56,-.59,.36]) rod(b,curve(i,z,1.02),curve(i+1,z,1.02),.059,z>.2?brass:bark);
  }
  for(const s of sides){
    const x=s*1.21;
    rod(b,[x,.36,1.91],[x,3.78,1.91],.09,timber,.073);
    for(const y of [.91,2.83,3.64]) b.vessel(x,y,1.91,[[0,.113],[.12,.113]],brass);
    cable(b,[x,3.57,1.91],[s*.32,1.78,4.08],.23,.032,silk);
    cable(b,[x,3.57,1.91],[s*1.31,1.23,-1.06],.14,.03,timber);
  }
  rod(b,[-1.68,3.51,1.91],[1.68,3.51,1.91],.093,cedar);
  // 末班船卸下的站牌后来装在沙口的篷车上。
  for(const s of sides)rod(b,[s*.461,3.478,1.923],[s*.461,3.854,1.914],.049,brass);
  b.block(0,3.703,1.931,1.682,.559,.117,metal,.036);
  b.block(0,3.754,2.001,1.577,.456,.056,bark,.018);
  b.write('寒泉渡',0,3.987,2.038,.411,ivory,false);
  lantern(b,.65,3.32,1.96,.72,0xab6844,'pair');
  b.vessel(0,1.56,4.21,[[0,.168],[.53,.152],[.68,.048]],brass,8);
  for(const s of sides){
    arc(b,s*.53,1.25,3.991,.19,.129,.07,brass,12);
    b.block(s*.47,1.16,3.959,.14,.31,.124,metal,.024);
  }
  // 一支留在船上的桨，另一支系在栈桥上。
  rod(b,[-.81,1.09,2.68],[1.74,1.01,-1.3],.075,cedar,.042);
  beam(b,[-.81,1.09,2.68],[-1.36,1.14,3.61],.42,.114,cedar,.036);
  b.shade(0,0,3.42,8.1,.86);
}

function pier(b:Stone) {
  for (const s of sides)b.block(-2.99+s*1.09,-.14,5.57,.28,.205,10.11,bark,.04);
  for(let i=0;i<21;i++) {
    if(i===19)continue;
    const z=.7+i*.49,w=2.93+b.random()*.21-(i===1?.87:0);
    const top=.117+b.random()*.024;
    b.block(-3.03,-.028,z,w,top+.028,.461,i%3?0x58343a:0x724343,.028,(b.random()-.5)*.026);
    for(const s of sides) b.vessel(-3.03+s*(w/2-.128),top-.001,z,[[0,.037],[.008,.035]],metal,6);
    const x=-3.03-w*.41+b.random()*(w*.8-.93);
    b.face(bark,[[x,top+.002,z],[x+.93,top+.002,z+.041],[x+.45,top+.002,z-.04]],.86);
  }
  for(const [x,z,h] of [[-4.35,10.7,1.32],[-4.39,7.54,1.08],[-4.36,.33,1.24],[-1.62,.36,.93],[-1.59,3.64,.79]]) {
    b.vessel(x,-.22,z,[[0,.16],[h+.19,.17],[h+.24,.139]],timber);
    for(let j=0;j<5;j++)b.vessel(x,h-.18-j*.054,z,[[0,.198],[.051,.206]],j%2?brass:cedar,9);
  }
  cable(b,[-4.35,1.01,10.7],[-4.39,.86,7.54],.37,.056,cedar);
  cable(b,[-1.62,.67,.36],[-1.59,.52,3.64],.35,.04,cedar);
  cable(b,[-4.39,.84,7.54],[-5.88,1.9,7.57],.26,.06,silk);
  cable(b,[-4.36,.94,.33],[-5.16,1.16,.13],.31,.057,silk);
  for(let i=0;i<5;i++) b.at(-3.46,.157+i*.043,9.52,.1*i,()=>{
    arc(b,0,0,0,.487-i*.044,.439-i*.044,.051,cedar,17);
  },1,0,-Math.PI*.5);
  rod(b,[-3.79,.22,4.56],[-2.37,.23,1.07],.057,cedar);
  beam(b,[-3.79,.22,4.56],[-4.19,.22,5.56],.32,.084,timber,.017);
  b.shade(-3,5.52,2.64,8,.89);
}

function lotus(b:Stone,x:number,z:number,s:number) {
  b.at(x,.014,z,b.random()*tau,()=>{
    for(let i=0;i<8;i++) b.at(0,0,0,i*tau/8,()=>{
      const p:Point=[.118,0,0],l:Point=[.34,.144,-.135],r:Point=[.34,.144,.135],tip:Point=[.426,.27,0];
      b.face(i%2?0xff953e:0xe8684b,[p,l,tip,r],.98,true);
      b.face(0xffce63,[p,[.2,.215,-.082],[.23,.326,0],[.2,.215,.082]],.97,true);
    });
    b.vessel(0,.08,0,[[0,.112],[.216,.091],[.395,.007]],ivory,7,true);
    b.shade(0,0,.84,.91,.32,0,0xff8a34);
    b.at(0,.007,0,0,()=>arc(b,0,0,0,.72,.701,0,0x6492c2,17,.23,5.8,true),1,0,-Math.PI/2);
  },s);
}

export function ferry(b:Stone) {
  roots(b);
  for(const d of sides) {
    b.air('mist',6+d*2.26,.324,1,6.59,1.884,0x91edff,.291,4);
    b.air('mist',d*6.336,.234,-9.716,11.814,1.651,0x5d90ff,.116,3);
  }
  b.air('ray',1.186,0,1.937,6.934,15.841,0x6edcff,.163,1,[3.618,0,-1.311]);
  b.air('ray',-5.444,0,5.629,4.449,15.99,0x6eceff,.116,1,[8.229,0,-4.937]);
  // 瀑口的岩层包住水柱。后壁上方补整块岩盘，挡住远处室外的天空。
  b.block(0,7,-20,33,10.9,3.8,b.wall);
  for(let i=0;i<18;i++) {
    const a=tau*i/18, dx=Math.cos(a), dz=Math.sin(a);
    b.rock(6+dx*3.7,12.4+b.random()*2.4,1+dz*3.7,3.5,5.2,3.4,b.wall,dx*.65);
    if(i%3===0)vine(b,6+dx*3.6,14,1+dz*3.6,2.4+b.random()*5.3,'spring');
  }
  b.at(-6.25,-.08,3.35,.094,()=>skiff(b));
  pier(b);
  b.lamp(-5.5,2.37,6.74,4.7,0xff913a,.24);
  // 十二盏莲灯向山门漂去。第十三盏仍系在船上。
  for(let i=0;i<12;i++){
    const z=10.84-2.07*i,x=1.86*Math.sin(1.35+.48*i)+(i%2?.61:-.32);
    lotus(b,x,z,.56+.26*b.random());
  }
  for(const [x,z,h] of [[-6,-7,1.31],[8,-10,2.43]]) {
    const s=Math.sign(x);
    druse(b,x,h*.82,z,1.1+b.random()*.6);
    shelf(b,x-s*.48,h*.46,z+.71,.94);
    grass(b,x-s*1.27,.015,z+.71,.64,'spring',12);
  }
  for(const s of sides) {
    b.rock(s*7.35,0,-16.1,5.17,7.5,3.8,b.wall,1.22*s);
    b.rock(s*10.74,0,-14.5,6.8,11.5,4.24,b.wall,-s*1.1);
    for(let i=0;i<2;i++) vine(b,s*(5.56+i*.79),9.35,-15.6,1.32+2*b.random(),'spring');
  }
}
