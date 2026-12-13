import { COURT_SIZE, EDICT, ROAD, STRIP, WAVE, type Edict } from '../../world/prologue/edict';

const far=COURT_SIZE*Math.SQRT2;
const half=COURT_SIZE*.5;
const turn=Math.PI/3;
const danger='rgba(242,74,52,.60)',rim='#ffd499';

/** 以东西向为中线的单个红区。六条灯路沿半径加宽，不能用固定开角近似。
 * 半径小于交点的圆内，三组灯路连成完整的安全岛。边界只算一次。 */
export function oathEdge(radius:number){
  const angle=Math.max(0,Math.PI/6-Math.asin(Math.min(1,ROAD.half/radius+ROAD.slope)));
  return [radius*Math.cos(angle),radius*Math.sin(angle)] as const;
}
const start=ROAD.half/(.5-ROAD.slope);
const edge=Array.from({length:37},(_,i)=>oathEdge(start+i));

/** 使用图底的世界坐标系。画完还原变换，图上的人物、机关标记始终在招式之上。 */
export function drawEdict(g:CanvasRenderingContext2D,mark:Edict,dx:number,dz:number,scale:number){
  if(mark.result)return;
  g.save();
  g.scale(scale,scale);
  g.translate(dx,dz);
  g.beginPath();g.rect(-half,-half,COURT_SIZE,COURT_SIZE);g.clip();
  g.lineWidth=1.3/scale;
  g.strokeStyle=rim;g.fillStyle=danger;
  if(mark.id===EDICT[0]){
    // 三道印以起手时将军的位置与朝向为准，转身或后撤时仍能看见最近的空隙。
    g.transform(mark.dz,-mark.dx,mark.dx,mark.dz,mark.x,mark.z);
    for(let i=-1;i<=1;i++){
      const x=i*STRIP.offset-STRIP.width;
      g.fillRect(x,-STRIP.behind,2*STRIP.width,far);
      g.strokeRect(x,-STRIP.behind,2*STRIP.width,far);
    }
  }else if(mark.id===EDICT[1]){
    // 蓄势用虚线，出手后只沿真实波峰画实线。低于波峰的小台阶不额外涂成安全区。
    const incoming=mark.time<0;
    const wave=incoming?1.67+3.3*(1+mark.time/mark.windup):mark.time*WAVE.speed;
    if(incoming)g.setLineDash([.93,.65]);
    g.beginPath();g.arc(0,0,wave,0,Math.PI*2);
    g.lineWidth=incoming?1:2*WAVE.width;
    g.strokeStyle='#ff5a34';g.stroke();
    g.lineWidth=1.6/scale;g.strokeStyle='#fff0a2';g.stroke();
  }else{
    g.fillStyle='rgba(12,196,179,.31)';g.fillRect(-half,-half,COURT_SIZE,COURT_SIZE);
    g.fillStyle=danger;g.strokeStyle='#9bf9ec';
    for(let i=0;i<6;i++){
      g.beginPath();g.moveTo(start,0);
      for(const [x,z] of edge)g.lineTo(x,z);
      for(let j=edge.length-1;j>=0;j--)g.lineTo(edge[j][0],-edge[j][1]);
      g.closePath();g.fill();g.stroke();g.rotate(turn);
    }
  }
  g.restore();
}
