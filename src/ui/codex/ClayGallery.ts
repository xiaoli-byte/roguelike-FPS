import * as T from 'three';
import { AssetLibrary } from '../../assets/AssetLibrary';
import { attachSkinnedBody } from '../../assets/SkinnedBody';
import type { ClayKind, ClayRig } from '../../enemies/palace/ClayBody';
import { pose } from '../../enemies/palace/ClayPose';

/** 图鉴与战斗共用绑定。只释放实例拥有的骨骼纹理与材质。 */
export function bindGalleryBody(rig:ClayRig,kind:ClayKind) {
  const asset=AssetLibrary.findBound('enemy',kind);
  const body=asset && attachSkinnedBody(rig.root,rig,asset);
  if(!body)return;
  return ()=>{
    body.dispose();
    for(const material of body.materials)material.dispose();
  };
}

export function lightGallery(scene:T.Scene) {
  scene.add(new T.HemisphereLight(0xf6e2ff,0xffb583,1.85));
  const key = new T.DirectionalLight(0xffe8bd,2.95);
  key.position.set(4,5,3);
  const rim = new T.DirectionalLight(0xaaa8ff,3.2);
  rim.position.set(-3,4,-3);
  const fill = new T.DirectionalLight(0xdac6ff,.72);
  fill.position.set(-2,1,2);
  scene.add(key,rim,fill);
  return key;
}

export const viewAngle:Record<ClayKind,number>={
  clay_guard:.51,clay_archer:.203,clay_hurler:-.55,clay_bulwark:-.236,
};

const clamp=(x:number)=>Math.min(1,Math.max(0,x));
export const replayLength=2.12;

/** 共用战斗姿势。留出起手、落招、收势和回到图鉴站姿的时间。 */
export function previewMove(rig:ClayRig,kind:ClayKind,time:number) {
  const idle=kind==='clay_archer'?.18:0;
  const t=time-.23;
  const wind=kind==='clay_guard'?.53:kind==='clay_archer'?.82:kind==='clay_hurler'?.94:.76;
  const swing=kind==='clay_guard'||kind==='clay_bulwark'?.164:.108;
  const step=t-wind,returning=step-swing-.09;
  pose(rig,kind,{age:1.5+time,phase:0,gait:0,raise:idle+(1-idle)*clamp(t/(.75*wind)),
    strike:clamp(step/swing),reset:clamp(returning/.69),flinch:0,stagger:0,pitch:0,broken:false});
}
