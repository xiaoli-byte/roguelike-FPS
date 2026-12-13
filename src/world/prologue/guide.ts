import type {Hall,Palace,Rect} from './palace';
import {BANKS,treads,type Tier} from './levels';
import {BRIDGE,COUNTER,STEPS,TIDAL} from './devices';

export interface Passages {
  stairs:boolean;
  drained:boolean;
  bridge:boolean;
  banks:'east'|'north'|'flat';
}

/** 地图原点在右上方。雷达和大图共用这块底图，只在通道实际接通或收起时重新生成。 */
export function chart(p:Palace,state?:Passages) {
  // 各段房间大小不同。按实际边界取景，给出口和玩家标记留出边距，雷达仍按世界坐标绘制。
  const margin = 6;
  const left = Math.max(...p.halls.map(r => r.x + r.w / 2)) + margin;
  const right = Math.min(...p.halls.map(r => r.x - r.w / 2)) - margin;
  const top = Math.max(...p.halls.map(r => r.z + r.d / 2)) + margin;
  const bottom = Math.min(...p.halls.map(r => r.z - r.d / 2)) - margin;
  const w=left-right,h=top-bottom, parts=[`<svg xmlns="http://www.w3.org/2000/svg" width="${w*5}" height="${h*5}" viewBox="0 0 ${w} ${h}">`];
  function rect(r:Rect,fill:string,stroke='none') {
    parts.push(`<rect x="${left-r.x-r.w/2}" y="${top-r.z-r.d/2}" width="${r.w}" height="${r.d}" fill="${fill}" stroke="${stroke}" stroke-width=".35"/>`);
  }
  // 五米方格与比例尺对应。格纹只画在大厅底面，台阶与障碍不受影响。
  parts.push(`<defs>
    <linearGradient id="floor" x2="0" y2="1"><stop stop-color="#204d52"/><stop offset="1" stop-color="#122f3d"/></linearGradient>
    <pattern id="tiles" width="5" height="5" patternUnits="userSpaceOnUse">
      <path d="M0 5V0H5" stroke="#c2eee2" stroke-width=".14" fill="none" opacity=".16"/>
      <path d="M.25 .25V.9M.25 .25H.9M4.75 4.75V4.1M4.75 4.75H4.1" stroke="#c2eee2" stroke-width=".09" opacity=".26"/>
    </pattern>
  </defs>`);
  for (const r of p.halls) {
    rect(r, r === p.vault ? '#462966' : 'url(#floor)', '#abd7cb');
    rect(r, 'url(#tiles)');
  }
  if(p.door) rect(p.door,'#345367');
  for(const r of p.halls){
    if(r.setting==='sluice'){
      const dry=state?.drained;
      rect({x:r.x,z:r.z,w:TIDAL.w,d:TIDAL.d},dry?'#4b8078':'#0071ad',dry?'#65e7c2':'#42c9ff');
    }
    if(r.setting==='coffins'&&state?.bridge){
      rect({...BRIDGE,x:r.x+BRIDGE.x,z:r.z+BRIDGE.z},'#48c7ae','#c9fff2');
    }
    if(r.setting==='moon'&&state?.banks&&state.banks!=='flat'){
      const parity=state.banks==='east'?0:1;
      for(let i=parity;i<BANKS.length;i+=2)for(const [j,a] of BANKS[i].entries())
        rect({...a,x:r.x+a.x,z:r.z+a.z},j===6?'#62ead7':j%2?'#42bcab':'#d6f3c7');
    }
    for(const t of routes(r,r.setting==='coffins'?!!state?.bridge:!!state?.stairs)){
      rect({...t,x:r.x+t.x,z:r.z+t.z},t.up?'#476e80':'#487284');
      if(!t.up)continue;
      treads(t,(a,h,i)=>{if(i%2===0)rect({...a,x:r.x+a.x,z:r.z+a.z},'#95b3b2');});
      const {dx,dz}=uphill(t);
      const u=left-r.x-t.x,v=top-r.z-t.z;
      parts.push(`<path d="M${u+dx+dz*1.31} ${v+dz-dx*1.31}L${u-dx} ${v-dz}L${u+dx-dz*1.31} ${v+dz+dx*1.31}" fill="none" stroke="#ffda88" stroke-width=".64"/>`);
    }
  }
  for(const c of p.pieces)if(c.kind!=='lift'||!state?.stairs)rect(c,'#0b1a25','#2c4b55');
  return {url:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(parts.join('')+'</svg>'),area:[right,left,bottom,top] as [number,number,number,number]};
}

function routes(r:Hall,open:boolean):Tier[]{
  if(open&&r.setting==='coffins')return [...r.tiers,{
    x:COUNTER.x-STEPS.d/2,z:COUNTER.z,w:STEPS.d,d:STEPS.w,foot:0,top:STEPS.height,up:'W',skin:'basalt',
  }];
  if(!open||(r.setting!=='tree'&&r.setting!=='jade'))return r.tiers;
  return [...r.tiers,{x:0,z:-STEPS.d/2,w:STEPS.w,d:STEPS.d,foot:0,top:STEPS.height,up:'N',skin:'jade'}];
}

function uphill(t:Tier){
  return {dx:t.up==='E'?1:t.up==='W'?-1:0,dz:t.up==='S'?1:t.up==='N'?-1:0};
}

export interface Ascent {
  x:number;z:number;dx:number;dz:number;
}

/** 出口在高处时从脚下这一层找上行阶梯。上到守陵大殿中层后，改指通向祭坛的北阶。 */
export function ascents(r:Hall,open:boolean){
  return routes(r,open).filter(t=>t.up).map(t=>{
    const {dx,dz}=uphill(t);
    const x=r.x+t.x,z=r.z+t.z;
    const length=(dx?t.w:t.d)*.5+.37;
    return {
      foot:t.foot,top:t.top,half:(dx?t.d:t.w)*.5,length:2*length,
      landing:{x:x+length*dx,z:z+length*dz,dx,dz},
      sign:{x:x-length*dx,z:z-length*dz,dx,dz},
    };
  });
}
export function approach(ways:ReturnType<typeof ascents>,p:{x:number;y:number;z:number},destination:{x:number;z:number}){
  let best:Ascent|undefined,cost=Infinity;
  for(const {sign,top,foot,half,length,landing} of ways){
    if(foot>p.y+.31||p.y>=top-.11)continue;
    const x=p.x-sign.x,z=p.z-sign.z;
    const ahead=x*sign.dx+z*sign.dz;
    if(ahead>=-.26&&ahead<=length&&Math.abs(x*sign.dz-z*sign.dx)<half-.12)return landing;
    const score=Math.hypot(x,z)+.63*Math.hypot(landing.x-destination.x,landing.z-destination.z);
    if(score<cost){cost=score;best=sign;}
  }
  return best;
}
