/** 招式与地面着色器共用的投影。坐标相对祭台中心，X 向东，Z 向入口。 */
export const EDICT=['palace_gate','palace_tide','palace_oath'] as const;
export type EdictId=typeof EDICT[number];
export const EDICT_NAME=['封渡','焚潮','渡灯引路'] as const;
export const PHASE=['守关','焚甲','归渡'] as const;
export const STRIP={offset:6.8,width:1.83,behind:1.85};
export const WAVE={speed:14.9,height:.84,width:.79};
export const ROAD={half:1.99,slope:.123};
export const MARKS=[-Math.PI/3,0,Math.PI/3] as const;
export const COURT_SIZE=56;
export type Reading='danger'|'safe'|'past'|'hit';

export interface Edict {
  id:EdictId;
  x:number;z:number;
  dx:number;dz:number;
  windup:number;
  /** 出手前为负。时钟同时驱动预警、伤害和残光。 */
  time:number;
  /** 瞬时落印与已经命中过本人的焚潮不再预警，独立于场地上渐隐的余光。 */
  result?:'past'|'hit';
}

/** 界内为负数，边线算危险。三组灯从三条直径引出六条归路。 */
export function signedDistance(a:Edict,x:number,z:number) {
  if(a.id==='palace_gate'){
    const u=x-a.x,v=z-a.z;
    const across=Math.abs(u*a.dz-v*a.dx),along=u*a.dx+v*a.dz;
    return Math.max(-STRIP.behind-along,Math.min(across,Math.abs(across-STRIP.offset))-STRIP.width);
  }
  const r=Math.hypot(x,z);
  if(a.id==='palace_tide')return Math.abs(r-WAVE.speed*Math.max(0,a.time))-WAVE.width;
  const side=Math.abs(x)*.5-Math.abs(z)*Math.sqrt(.75);
  return ROAD.half+ROAD.slope*r-Math.min(Math.abs(x),Math.abs(side));
}

/** 连续检测波面上一帧到本帧扫过的范围，包含迎着火环冲过去的情况。 */
export function crossedTide(before:number,now:number){
  return Math.max(before,now)>=-WAVE.width&&Math.min(before,now)<=WAVE.width;
}

/** HUD 和提示语共用同一判定。提前跳离地面仍可能落在波峰上，只有踩稳高台才算安全。 */
export function readEdict(a:Edict,x:number,z:number,height:number,grounded:boolean):Reading{
  if(a.result)return a.result;
  if(a.id==='palace_tide'){
    if(Math.hypot(x,z)<a.time*WAVE.speed-WAVE.width)return 'past';
    return grounded&&height>=WAVE.height?'safe':'danger';
  }
  return signedDistance(a,x,z)>0?'safe':'danger';
}
