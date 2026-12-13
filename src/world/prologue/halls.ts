import { Stone, tau } from './stone';
import { steps } from './stairs';
import { landmarks, shutter } from './landmarks';
import { doorSeal } from './doorSeal';
import { ferry } from './ferry';
import { brokenScreen, lamplight } from './lamplight';
import { beasts } from './beasts';
import { sluices } from './sluices';
import { burial, emptyTomb } from './burial';
import { inn } from './inn';
import { moon, moonCover } from './moon';
import { mechanismArt } from './mechanismArt';
import { sandRoad } from './sand';
import { druse, grass, vine } from './growth';
import { floorAt, type Palace, type Piece } from './palace';
import { readingDesk } from './story';
import { courtAlcove, dressColumn, lintel, passage, pavements, sarcophagus, urn, wallBays } from './masonry';
import { arc, diamond, gild, metal, rod, stud } from './craft';

export type Fire = {x:number;y:number;z:number;color:number};
export const amber=0xff852e, ice=0x48bcff, jade=0x3dffbc;
const bronze=0xa5763b;

function pillar(b:Stone,x:number,y:number,z:number,w:number,h:number){
  const {edge,wall,dark}=b;
  b.block(x,y,z,w,.42,w,edge,.12);
  b.block(x,y+.42,z,w*.93,.58,w*.93,wall,.06);
  b.block(x,y+.98,z,w*.94,.12,w*.94,dark,.02);
  b.block(x,y+1.1,z,w*.92,.17,w*.92,edge);
  b.block(x,y+1.24,z,w*.75,h-2.34,w*.75,wall,.15);
  for(const s of [-1,1]) {
    b.block(x,y+1.38,z+s*w*.377,w*.46,h-3,w*.02,dark,0);
    b.block(x,y+1.52,z+s*w*.39,w*.4,h-3.25,w*.02,wall,0);
    for(const t of [-1,1]) b.block(x+t*w*.26,y+1.3,z+s*w*.38,.04,.44,.04,bronze,0);
  }
  b.block(x,y+h-1.3,z,w*.81,.15,w*.81,bronze);
  b.block(x,y+h-1.16,z,w*.95,.33,w*.95,edge);
  b.block(x,y+h-.83,z,w*1.18,.64,w*1.18,wall,.12);
  b.block(x,y+h-.2,z,w*1.24,.2,w*1.24,edge);
  // 仅在门柱上保留铜钉、斗拱与菱纹，掩体和墙柱只留结构线和接地阴影。
  if(Math.abs(x)<4 && Math.abs(z)>b.room.d/2-2) dressColumn(b,x,y,z,w,h);
  else b.shade(x,z,w*1.32,w*1.42,.65);
}

function flame(b:Stone,fires:Fire[],x:number,y:number,z:number,color:number){
  b.vessel(x,y-.74,z,[[0,.096],[.15,.218],[.24,.188],[.49,.51],[.59,.52]],bronze,8);
  b.vessel(x,y-.47,z,[[0,.246],[.19,.466],[.226,.464]],b.dark,8);
  b.vessel(x,y-.19,z,[[0,.45],[.19,.48]],b.dark,8);
  b.vessel(x,y-.114,z,[[0,.48],[.061,.513]],gild,8);
  b.flame(y,()=>{
    b.vessel(x,y,z,[[0,.24],[.28,.35],[.63,.157,.045],[.98,.008,.16]],color,7,true);
    b.vessel(x,y+.02,z+.14,[[0,.23],[.17,.27],[.55,.01,-.15]],0xfff6bd,5,true);
    b.vessel(x+.27,y,z+.088,[[0,.11],[.25,.136],[.61,.008,.162]],color,5,true);
  });
  b.lamp(x,y+.5,z+.43,6.6,color,.94);
  b.shade(x,z,2.8,2.93,.18,0,color);
  fires.push({x:x+b.room.x,y:y+.35,z:z+b.room.z,color});
}

function floor(b:Stone) {
  const {w,d,light,raised}=b.room;
  const sand=light==='sand', y0=raised?2:0;
  b.block(0,-.38,0,w,.33,d,b.dark,0);
  function slabs(a:number,c:number,y:number) {
    const n=Math.ceil((c-a)/3.8),depth=(c-a)/n;
    for(let i=0;i<n;i++){
      const z=a+(i+.5)*depth;
      for(let x=-w/2;x<w/2-.01;){
        const width=Math.min(w/2-x,x===-w/2&&i%2===0?2:4+b.random()*1.4);
        const xx=x+width/2;
        const shade=.9+b.random()*.17;
        const color=b.floor;
        b.block(xx,y-.15,z,Math.max(.03,width-.022),.15,depth-.02,color,.035);
        if(b.random()>.42 && width>2) {
          const x1=xx-.34*width;
          b.face(color,[[x1,y+.004,z+.9],[x1+width*.52,y+.004,z+.48],[x1+width*.25,y+.004,z-.15],[x1-.23,y+.004,z-.3]],shade);
        }
        x+=width;
      }
    }
  }
  if(sand) { b.block(0,-.17,0,w*4,.16,d*4,b.floor,0);return; }
  pavements(b);
  slabs(-d/2,d/2,0);
  if(b.room.setting!=='bell')for(const s of [-1,1]) {
    b.block(s*2.35,y0+.005,-d/2+4,.06,.01,7,bronze,0);
    for(let k=0;k<6;k++) b.block(s*2.55,y0+.007,-d/2+1+k*.88,.24,.012,.24,b.edge,0,.785);
  }
  for(let i=0;i<9;i++){
    const s=b.random()>.5?1:-1,z=(b.random()-.5)*(d-1);
    const x=s*(w/2-.3-b.random()*3.8),y=floorAt(b.room,b.room.z+z,b.room.x+x);
    const scale=.06+b.random()**3*.67;
    b.rock(x,y,z,scale*1.7,scale*.5,scale,b.random()>.5?b.edge:b.wall);
  }
}

// 兽面石门。眉弓和发光的眼窝单独挤出，远处能辨认开闭状态。
export function guardian(b:Stone,z:number,y:number,glow:number) {
  if(['pen','sluice','coffins'].includes(b.room.setting))return shutter(b,z,y);
  b.block(0,y,z,5.98,5.8,.5,b.wall,.12);
  for(const s of [-1,1]) {
    const plate=(pts:number[][],color:number,k:number,lit=false)=>b.relief(0,y,z+k,pts.map(([x,v])=>[x*s,v]),.22,color,lit);
    plate([[.04,.3],[2.78,.3],[2.78,5.46],[.04,5.46]],b.edge,.26);
    plate([[.05,3],[1.68,3.5],[2.45,5.3],[.08,4.24]],b.wall,.52);
    plate([[.13,2.48],[1.93,2.99],[2.43,4.51],[.12,3.48]],b.dark,.64);
    plate([[.29,2.74],[1.56,3.18],[1.86,3.55],[.56,3.18]],glow,.88,true);
    plate([[.1,3.19],[2.38,3.86],[2.81,4.78],[.16,3.77]],b.edge,.93);
    plate([[.19,3.65],[2.27,4.4],[2.67,4.74],[.21,3.79]],bronze,1.16);
    plate([[.34,3.04],[1.8,3.46],[1.86,3.55],[.56,3.18]],0xfff3bf,1.104,true);
    plate([[.44,1.42],[1.66,1.76],[2.42,2.95],[1.47,2.46]],b.wall,.67);
    plate([[.88,1.7],[1.37,1.8],[1.04,.72]],bronze,.92);
    plate([[.32,1.7],[.87,1.9],[.46,2.4],[.14,2.11]],b.edge,1.01);
    plate([[1.53,2.29],[2.21,2.67],[1.7,1.91],[1.38,1.92]],metal,.92);
    b.block(s*2.806,y+.17,z+.47,.134,5.35,.134,bronze,.03);
    for(let i=0;i<7;i++)stud(b,s*2.808,y+.46+i*.783,z+.563,.092,gild);
    for(let i=0;i<4;i++) {
      b.block(s*(.87+i*.482),y+.43,z+.49,.35,.09,.082,metal,.015);
      b.block(s*(.87+i*.482),y+5.29,z+.49,.35,.09,.082,metal,.015);
    }
  }
  b.relief(0,y,z+1.05,[[0,3.61],[.53,2.16],[0,1.77],[-.53,2.16]],.4,b.wall);
  b.relief(0,y,z+.72,[[0,5.27],[.36,4.58],[0,3.84],[-.36,4.58]],.28,bronze);
  diamond(b,0,y+4.54,z+1.03,.175,.424,glow,true);
  arc(b,0,y+1.15,z+1.23,.676,.511,.163,bronze,24);
  arc(b,0,y+1.15,z+1.396,.644,.62,.018,gild,24);
  rod(b,[0,y+1.64,z+1.29],[0,y+1.97,z+1.31],.147,metal);
}

function arch(b:Stone,fires:Fire[],z:number,y:number,light:number,passage:boolean) {
  lintel(b,z,y);
  for(const sign of [-1,1]){
    const x=sign*3.67;
    pillar(b,x,y,z+.13,1.64,6.5);
    b.block(x,y+2.24,z+.9,.55,.78,.65,b.edge,.09);
    flame(b,fires,x,y+3.08,z+1.21,light);
    b.block(sign*3.56,y+5.01,z+.58,2,.51,1.3,b.wall,.1);
    b.block(sign*3.56,y+5.52,z+.62,2.62,.31,1.5,b.edge);
    b.block(sign*3.56,y+5.87,z+.67,1.8,.15,1.35,bronze);
  }
  b.block(0,y+5.66,z,6.1,.77,1.4,b.wall,.08);
  b.block(0,y+6.38,z,10,.45,2,b.edge,.08);
  b.block(0,y+6.82,z,10.5,.17,2.2,b.dark);
  for(const s of [-1,1]) for(let i=1;i<=4;i++) b.block(s*i*.56,y+5.89,z+.74,.38,.21,.15,b.edge,0);
  b.relief(0,y,z+.87,[[0,6.9],[.75,6.17],[0,5.38],[-.75,6.17]],.25,bronze);
  if(!passage) {
    b.block(0,y,z-.17,6,5.72,.91,b.dark,.04);
    arc(b,0,y+2.53,z+.31,2.92,2.48,.28,b.edge,32);
    arc(b,0,y+2.53,z+.59,2.59,2.49,.063,bronze,32);
    for(let i=0;i<16;i++){
      const a=tau*i/16;
      arc(b,0,y+2.53,z+.607,2.884,2.67,.122,b.wall,3,a+.014,a+.378);
      const x=Math.cos(a+.196)*2.778,dy=y+2.53+Math.sin(a+.196)*2.778;
      b.kindle(()=>diamond(b,x,dy,z+.743,.061,.1,0x70dbff));
    }
  }
}

function structure(b:Stone,fires:Fire[]) {
  const r=b.room,{height:h,w,d}=r;
  const green=r.light==='jade',vault=r.light==='vault';
  const moon=r.light==='moon';
  const kiln=r.setting==='workshop';
  const hot=kiln?0xff8146:green?0xff9126:vault?0xc257ff:amber;
  const cold=kiln?0xff6830:r.light==='camp'?0xff913d:green?0x36db9e:vault?0x974bff:ice;
  const z=-d/2,up=r.raised?2:0;
  if(!moon){
    b.block(0,h,0,w+2,1,d+2,b.wall,0);
    for(let i=-d/2+4;i<d/2;i+=9){
      b.block(0,h-.49,i,w,.51,1.24,b.edge);
      b.block(0,h-.61,i,w,.13,.95,b.dark);
    }
  }
  for(const s of [-1,1]){
    const x=s*(w/2+.4);
    b.block(x,-.1,0,.85,h+.4,d+1,b.wall,0);
    for(const [y,thick] of [[0,.7],[.77,.14],[h-1,.18],[h-.78,.6]]) b.block(x,y,0,1.44,thick,d,b.edge);
    for(let i=z+4;i<=-z-3;i+=8){
      pillar(b,x-s*.7,0,i,1.6,h);
      if(i===z+4 && r.court) {
        const y=floorAt(r,i+r.z,x+r.x);
        b.block(x-s*1.04,y+2.78,i,1.18,.26,.38,metal,.025);
        rod(b,[x-s*.7,y+2.01,i],[x-s*1.57,y+2.91,i],.092,bronze);
        flame(b,fires,x-s*1.6,y+3.25,i,i===z+4?hot:cold);
      }
    }
    const open=s<0?r.front:r.back;
    const span=open?3:0;
    const wallH=moon && s<0 ? 2 : h;
    for(const dir of [-1,1]) {
      const mid=dir*(w/4+span/2),len=w/2-span;
      b.block(mid,-.1,s*(d/2+.45),len,wallH+.2,1,b.wall,0);
      for(const y of [0,.73,wallH-.86]) b.block(mid,y,s*d/2,len,y===.73?.16:.63,.53,b.edge);
    }
    if(open) b.block(0,5.7,s*d/2,6,h-5.7,1,b.wall,0);
  }
  wallBays(b);
  if(!moon) {
    if(!['bell','jade','vigil'].includes(r.setting))arch(b,fires,z+.64,up,hot,r.front);
    if(r.back) for(const s of [-1,1]) pillar(b,s*3.8,0,d/2-.55,1.7,h);
    // 藤蔓沿两侧石墙落下，额枋、眼窝和传送门保留轮廓。
    const foliage=green?'jade':kiln||r.setting==='bell'||r.setting==='pen'?'amber':'night';
    for(let k=0;k<(green?6:r.setting==='tree'?3:0);k++) {
      const side=k%2?1:-1;
      const x=side*(5.31+b.random()*(w/2-6.09)),y=h-.14;
      b.block(x,y-.028,z+.53,.24,.26,1.13,b.dark,.036);
      vine(b,x,y,z+.96,.94+b.random()*(green?4.819:2.916),foliage,.243);
    }
  }
  b.lamp(0,h*.53,3,14,cold,.19);
  if(r.setting==='inn')inn(b,fires);
}

function clutter(b:Stone,c:Piece) {
  const x=c.x-b.room.x,z=c.z-b.room.z,{w,h,d,y}=c;
  if(c.kind==='screen')brokenScreen(b,c);
  if(c.kind==='column') pillar(b,x,y,z,w,h);
  if(c.kind==='alcove') b.at(x,y,z,z>0?Math.PI:0,()=>courtAlcove(b,z>0));
  if(c.kind==='block') {
    if(b.room.setting==='coffins'&&x===-4)emptyTomb(b,c);
    else if(b.room.setting==='moon')moonCover(b,c);
    else sarcophagus(b,c);
  }
  if(c.kind==='pot') urn(b,x,y,z);
  if(c.kind==='rock'){
    b.shade(x,z,w,d,.8);
    if(c.h>12) return;
    if (b.room.light==='jade') {
      b.rock(x,y,z,w,h*.65,d,b.wall);
      druse(b,x,y+h*.34,z,h*.74,true,4);
      grass(b,x+.694,y,z+d*.439,.61);
      b.shade(x,z,w,d,.13,0,jade);
      return;
    }
    b.rock(x,y,z,w*1.24,h,d*1.18,b.room.light==='spring'?b.wall:0x925248,w*.1);
  }
}

function wild(b:Stone,fires:Fire[]) {
  const {light,w,d}=b.room, spring=light==='spring';
  const rock=b.wall;
  for(let i=0;i<58;i++){
    const a=tau*i/58,k=1.06+b.random()*.26;
    const mx=Math.max(Math.abs(Math.cos(a)),Math.abs(Math.sin(a)));
    const z=d/2*Math.sin(a)/mx*k;
    // 给观澜亭留出完整檐廊，东岸远景岩体最宽处不可伸进栏杆。
    const shore=spring&&Math.cos(a)>0&&Math.abs(z)<14.5;
    const x=w/2*Math.cos(a)/mx*k+(shore?4.7:0);
    if(spring && Math.abs(x)<5 && z<0) continue;
    if(light==='moon' && (z>0 ? Math.abs(x)<22 : Math.abs(x)<15)) continue;
    const scale=6;
    const h=spring?17+b.random()*8:2+b.random()*10;
    b.rock(x,-1,z,scale*(1+b.random()),h,scale*1.6,rock,(b.random()-.5)*7);
    if(spring) b.rock(x,h*.52,z,9,10,10,b.edge,-x*.4);
  }
  if(!spring) {
    for(let i=0;i<35;i++){
      const a=tau*i/35,r=46+b.random()*29;
      if(light==='moon' && Math.abs(Math.sin(a)*r)<(Math.cos(a)>0?36:24)) continue;
      b.rock(Math.sin(a)*r,-5,Math.cos(a)*r,18+b.random()*15,12+b.random()*22,19,rock,b.random()*20-10);
    }
    return;
  }
  b.block(0,16.6,0,w*2,3,d*2,b.dark);
  b.block(0,0,-18,18,10,1,b.wall);
  arch(b,fires,-16.8,0,amber,false);
  ferry(b);
  b.lamp(5.8,3.3,2,11,0x62cbff,.54);
  b.lamp(-7,3,-6,13,0x297cff,.39);
  b.lamp(0,2,-14,9,ice,1);
  b.lamp(-8,5,11,15,0x337cff,.32);
}



// 石板上嵌一圈磷光刻度，中央留空，避免和战斗预警混在一起。
function seal(b:Stone,x:number,y:number,z:number,r:number,color:number) {
  for(let i=0;i<48;i++){
    const a=tau*i/48,s=Math.sin(a),c=Math.cos(a);
    b.block(x+s*r,y+.007,z+c*r,.121*r,.012,.14,b.dark,0,a);
    b.block(x+s*(r+.2),y+.007,z+c*(r+.2),.11*r,.012,.058,bronze,0,a);
    const u=x+s*(r-.4),v=z+c*(r-.4);
    if(i%6===0) {
      b.block(u,y+.008,v,.48,.014,.48,bronze,0,a+.785);
      b.block(u,y+.024,v,.29,.012,.29,color,0,a+.785,true);
    } else b.block(u,y+.008,v,.057,.012,i%3?.18:.49,b.edge,0,a);
  }
}



export function paintHall(b:Stone,plan:Palace,fires:Fire[]) {
  const r=b.room;
  if(r.light!=='spring') floor(b);
  steps(b);
  landmarks(b);
  doorSeal(b);
  if(r.light!=='spring' && r.light!=='sand') structure(b,fires);
  if(r.light==='spring'||r.light==='moon') wild(b,fires);
  if(r.light==='sand') sandRoad(b);
  if(plan.step===1) lamplight(b,fires);
  if(plan.step===2) beasts(b);
  if(plan.step===3) sluices(b);
  if(plan.step===4) burial(b);
  if(r.setting==='archive')seal(b,0,0,7,4.1,0xda7aff);
  if(r.setting==='workshop')seal(b,0,0,7,4.1,0xff9335);
  for(const c of plan.pieces) if(Math.abs(c.x-r.x)<r.w/2 && Math.abs(c.z-r.z)<r.d/2) clutter(b,c);
  readingDesk(b);
  mechanismArt(b);
  if(r.light==='moon'){
    seal(b,0,0,0,9,0x74b9ff);
    moon(b,fires);
  }
  if(r.front) passage(b,plan);
}
