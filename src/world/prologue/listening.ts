import type { AmbienceParams } from '../../audio/AmbienceBed';
import type { Hall } from './palace';
import { FALLEN_BELL } from './devices';

function near(dx:number,dz:number,range:number) {
  const u=Math.max(0,1-Math.hypot(dx,dz)/range);
  return u*u*(3-2*u);
}

/** 走近才能听见的物证。玩家转头时，水源在相机右轴上的投影决定声像。 */
export function palaceMix(p:AmbienceParams,r:Hall,eye:{x:number;z:number},rightX:number,rightZ:number,
  safeTime:number,fighting:boolean) {
  const x=eye.x-r.x,z=eye.z-r.z,key=r.setting;
  const pan=(dx:number,dz:number)=>(dx*rightX+dz*rightZ)/Math.max(1,Math.hypot(dx,dz));
  const outside=key==='pass'||key==='moon';
  p.volume=fighting?.129:.298;
  p.roof=outside?0:1;
  p.indoor=outside?0:.748;
  p.exposure=outside?.866:.135;
  p.wind=key==='pass'?.517:key==='moon'?.423:.062;
  p.windPan=outside?-.467*rightX:0;
  p.roar=p.lap=p.stream=p.drip=p.chime=0;
  p.roarPan=p.lapPan=p.streamPan=p.dripPan=0;
  if(key==='ferry'){
    const fall=near(6-x,1-z,23),boat=near(-6.25-x,3.35-z,13);
    p.indoor=.352;
    p.roar=fall*.749;
    p.roarPan=pan(6-x,1-z);
    p.lap=.21+.62*boat;
    p.lapPan=pan(-6.25-x,3.35-z);
    p.drip=.328;p.dripPan=-.483*rightZ;
  }else if(key==='sluice'){
    const u=Math.sign(x||1)*7.73-x,v=-14.2-z;
    const flow=Math.max(0,1-safeTime/2.64);
    p.indoor=.47;
    p.stream=(.094+.828*flow)*near(9.526-x,-z,18);
    p.streamPan=pan(9.526-x,-z);
    p.drip=.247+.271*p.stream;p.dripPan=p.streamPan;
    p.roar=near(u,v,15)*.525*flow;
    p.roarPan=pan(u,v);
  }else if(key==='jade'){
    p.drip=.329*near(14.73-x,-14.21-z,17);
    p.dripPan=pan(14.73-x,-14.21-z);
  }else if(key==='bell'&&safeTime>0){
    p.chime=.795*near(FALLEN_BELL.x-x,FALLEN_BELL.z-z,14);
  }else if(key==='moon'&&safeTime>0&&safeTime<5) {
    p.chime=.597;
  }else if(key==='pass'&&safeTime>3&&safeTime<9) {
    p.chime=.428;
  }
}
