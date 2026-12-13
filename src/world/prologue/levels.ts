import type { Hall, Rect, Setting } from './palace';

/** 室内使用相对坐标。矩形共享等高边，不叠实体。
 * 走道、层级图、寻路和碰撞都从这里取数。阶高 20cm，水平进深 50cm。 */
type Rise = 'N' | 'S' | 'W' | 'E';
export type Surface = 'pine' | 'basalt' | 'copper' | 'ivory' | 'jade' | 'ochre';

/** 阶高、碰撞、地面投影和地图共用月台尺寸。每对同向月台交替升起。 */
export interface Step extends Rect { top:number }
export const RISE=1.2;
export const BANKS:Step[][]=[];
for(const s of [-1,1])for(const cross of [false,true]) {
  const steps:Step[]=[];
  for(let i=-6;i<=6;i++) {
    const mid=i===0;
    const l=mid?3.65:.49;
    const u=mid?0:Math.sign(i)*(1.825+(Math.abs(i)-.5)*l);
    const v=7.367*s;
    const top=mid?RISE:.2*(7-Math.abs(i));
    steps.push(cross?{x:u,z:v,w:l,d:3.53,top}:{x:v,z:u,w:3.53,d:l,top});
  }
  BANKS.push(steps);
}

export interface Tier extends Rect {
  skin: Surface;
  top: number;
  foot: number;
  up?: Rise;
}

export function terraces(id:Setting,half:number,depth=32):Tier[] {
  const tiers:Tier[]=[];
  let skin:Surface='basalt';
  function bay(l:number,r:number,n:number,s:number,top:number,up?:Rise,foot=0){
    tiers.push({x:(l+r)/2,z:(n+s)/2,w:r-l,d:s-n,top,up,foot,skin});
  }
  const dais=(end=-5)=>bay(-half,half,-depth/2,end,2);
  const leftRight=(f:(l:number,r:number)=>void,a:number,b:number)=>{f(-b,-a);f(a,b);};
  switch(id){
    case 'ferry':
      // 绕瀑的高栈道，通往右岸背水的旧渡亭。
      skin='pine';
      bay(10,14,-5,5,1.6);
      bay(10,14,5,9,1.6,'N');
      bay(10,14,-9,-5,1.6,'S');
      break;
    case 'wick':
      // 领灯长凳兼作高路，贴墙从行李上方绕过。
      skin='pine';
      bay(3,7,-3,3,1.2);
      bay(3,7,3,6,1.2,'N');
      bay(3,7,-6,-3,1.2,'S');
      break;
    case 'tree':
      skin='copper';
      dais();
      leftRight((l,r)=>{
        bay(l,r,-5,-1,2);
        bay(l,r,-1,4,2,'N');
      },4,10);
      break;
    case 'workshop':
      skin='pine';
      dais();
      bay(-13,-6,-5,0,2);
      bay(-11,-7,0,5,2,'N');
      bay(-6,-1,-4,0,2,'W');
      bay(3,7,-5,0,2,'N');
      break;
    case 'pen':
      // 西侧驯兽道在栅栏背后。东侧哨廊高出西侧 80cm，前梯登高、横梯落回后场。
      skin='pine';
      bay(-9,-5,-5,3,1.6);
      bay(-9,-5,3,7,1.6,'N');
      bay(-9,-5,-9,-5,1.6,'S');
      bay(7,11,-10,3,2.4);
      bay(7,11,3,9,2.4,'N');
      bay(1,7,-9,-5,2.4,'E');
      break;
    case 'bell':
      // 钟坑北面是兽首看台，右边有一条从入口直通看台的长廊。
      skin='ochre';
      dais(-14);
      bay(19,half,-14,5,2);
      bay(19,25,5,10,2,'N');
      bay(-10,-4,-14,-9,2,'N');
      break;
    case 'sluice':
      skin='jade';
      bay(-7,-2,-7,6,1.2);
      bay(-7,-2,6,9,1.2,'N');
      bay(-7,-2,-10,-7,1.2,'S');
      bay(2,6,-4,4,.8);
      bay(2,6,4,6,.8,'N');
      bay(2,6,-6,-4,.8,'S');
      break;
    case 'jade':
      // 西侧栈桥从河床横向登高，东面是较远的环路，中央可用机关接通。
      skin='jade';
      dais();
      bay(-12,-7,-5,4,2);
      bay(-7,-2,-2,3,2,'W');
      bay(7,12,-5,1,2);
      bay(7,12,1,6,2,'N');
      break;
    case 'archive':
      skin='ivory';
      dais();
      bay(-3,3,-5,0,2,'N');
      bay(7,13,-5,5,2);
      bay(8,12,5,10,2,'N');
      break;
    case 'coffins':
      // 看守链轴的吊装台，和可放下的棺桥错层交叉。
      skin='basalt';
      bay(2,7,-4,1,2.4);
      bay(2,7,1,7,2.4,'N');
      bay(7,13,-4,0,2.4,'W');
      // 桥的远端也与地面相接。放下棺桥可以沿高处直穿，不用下到伏兵中再爬楼梯。
      bay(3,7,-13,-9,2.4);
      bay(7,13,-13,-9,2.4,'W');
      // 坑底另一侧的配重台，两端固定梯，中腰的横梯由绞盘升起。
      bay(-10,-6,-8,-4,2);
      bay(-10,-6,-4,1,2,'N');
      bay(-10,-6,-13,-8,2,'S');
      break;
    case 'vigil':
      // 将军殿先到祭坛，再登北阶。东西各有一条背向祭坛的侧阶。
      skin='ivory';
      // 祭坛北移，整圈焚香阵落在同一平面。正阶宽 16m，可从正中引兽，两侧撤出。
      dais(-16);
      bay(-9,9,-16,-14,2,'N',1.2);
      bay(-9,9,-14,-6,1.2);
      bay(-8,8,-6,-3,1.2,'N');
      leftRight((l,r)=>{
        bay(l,r,-16,-11,2);
        bay(l,r,-11,-6,2,'N');
      },15,21);
      break;
    case 'inn':
      skin='pine';
      bay(5,13,-7,7,.8);
      bay(3,5,-5,5,.8,'E');
      break;
    case 'moon':
      // 东西观礼台围出中央二十八米的月盘。两个方向都能上台避开低环。
      skin='basalt';
      leftRight((l,r)=>{
        bay(l,r,-8,8,2);
        bay(l+1,r-1,8,13,2,'N');
        bay(l+1,r-1,-13,-8,2,'S');
      },15,23);
      break;
    case 'pass':
      skin='ochre';
      bay(8,14,-14,-6,2.4);
      bay(8,14,-6,0,2.4,'N');
      bay(8,14,-20,-14,2.4,'S');
      break;
  }
  return tiers;
}

export function tierAt(r:Hall,x:number,z:number):Tier|undefined {
  return r.tiers.find(a=>Math.abs(x-a.x)<=a.w*.5+1e-5 && Math.abs(z-a.z)<=a.d*.5+1e-5);
}

/** 以单元格中心确定所属台阶，分别从两边求共边的高度，峭壁不焊在一起。 */
export function levelAt(a:Tier|undefined,x:number,z:number) {
  if(!a)return 0;
  if(!a.up)return a.top;
  const along=a.up==='N'?a.z-z:a.up==='S'?z-a.z:a.up==='E'?x-a.x:a.x-x;
  const depth=a.up==='N'||a.up==='S'?a.d:a.w;
  return a.foot+(a.top-a.foot)*Math.max(0,Math.min(1,.5+along/depth));
}

export function floorAt(r:Hall,z:number,x=r.x) {
  x-=r.x; z-=r.z;
  return levelAt(tierAt(r,x,z),x,z);
}

export function treads(tier:Tier,visit:(rect:Rect,height:number,index:number)=>void) {
  const {x,z,w,d,up,top,foot}=tier;
  if(!up){visit(tier,top,0);return;}
  const vertical=up==='N'||up==='S';
  const n=Math.round((top-foot)*5);
  for(let i=0;i<n;i++){
    const shift=((i+.5)/n-.5)*(up==='N'||up==='W'?-1:1);
    visit({x:x+(vertical?0:shift*w),z:z+(vertical?shift*d:0),
      w:vertical?w:w/n,d:vertical?d/n:d},foot+(i+1)*.2,i);
  }
}
