import * as T from 'three';
import { applyCrouch, applyWalk, reachPalmGrip } from '../Models';
import type { ClayKind, ClayRig } from './ClayBody';
import { equip } from './Regalia';

const lowL=new T.Vector3(.82,-1,-.27),lowR=new T.Vector3(-.82,-1,-.27);
const palm=new T.Vector3();
const ease=(n:number)=>{const t=Math.max(0,Math.min(1,n));return t*t*(3-2*t);};

function curl(hand:ClayRig['left'],side:number,amount:number){
  hand.knuckles.rotation.x=-1.28*amount;
  hand.tips.rotation.x=-1.42*amount;
  hand.thumb.rotation.y=side*1.31*amount;
  hand.thumb.rotation.x=.31*amount;
}
export interface Gesture {
  age:number; phase:number; gait:number;
  raise:number; strike:number; reset:number;
  flinch:number; stagger:number; pitch:number; broken:boolean; brace?:boolean;
}

const ankle=new T.Vector3(), shinQ=new T.Quaternion(), toeQ=new T.Quaternion(), localUp=new T.Vector3(0,1,0);

// 按两侧脚踝中较低的一侧确定支撑脚。另一侧保留步幅，不把两只靴子同时吸到地面。
function sole(thigh:T.Object3D,knee:T.Object3D,y:number) {
  shinQ.multiplyQuaternions(thigh.quaternion,knee.quaternion);
  ankle.copy(knee.position).applyQuaternion(thigh.quaternion);
  const kneeY=y+ankle.y;
  ankle.set(0,-.285,0).applyQuaternion(shinQ);
  return kneeY+ankle.y-.13;
}

function plant(thigh:T.Object3D,knee:T.Object3D,foot:T.Object3D,offset:number) {
  shinQ.multiplyQuaternions(thigh.quaternion,knee.quaternion);
  ankle.set(0,-.285,0).applyQuaternion(shinQ);
  ankle.y+=offset;
  foot.position.copy(ankle).applyQuaternion(shinQ.invert());
  toeQ.setFromAxisAngle(localUp,thigh.rotation.y);
  foot.quaternion.copy(shinQ).multiply(toeQ);
}

export function pose(r:ClayRig,kind:ClayKind,m:Gesture) {
  const {age,phase,gait,raise,flinch,stagger,broken}=m;
  const hot=ease(raise)*(1-stagger),sweep=ease(m.strike),reset=ease(m.reset);
  const wind=hot*(1-sweep),hit=sweep*(1-reset);
  const motion=Math.sin(phase)*gait,idle=Math.sin(age*3.2);
  const {prop,torso,head,blade,ember}=r;
  const heavy=kind==='clay_bulwark',ranged=kind==='clay_archer',fire=kind==='clay_hurler';
  applyWalk(r,phase,gait,.55);
  r.handL.rotation.set(0,0,0);r.handR.rotation.set(0,0,0);
  const wide=fire?.24:heavy?.182:ranged?.192:.15;
  r.legL.rotation.z=wide;r.legR.rotation.z=-wide;
  r.legL.rotation.y=fire?.404:.263;r.legR.rotation.y=fire?-.514:-.291;
  applyCrouch(r,(fire?.091:heavy?.04:ranged?.049:.024)+.066*wind+.087*stagger);
  r.legL.rotation.x-=.088+.101*hit;
  r.legR.rotation.x+=.087+.083*hit;
  const left=sole(r.legL,r.kneeL,r.hips.position.y),right=sole(r.legR,r.kneeR,r.hips.position.y);
  const lift=Math.max(0,Math.min(left,right));
  const drop=Math.min(.074,lift*.58);
  r.hips.position.y-=drop;
  const compensation=drop-lift-.036*(1-Math.min(1,2*gait));
  plant(r.legL,r.kneeL,r.footL,Math.max(drop-left,compensation));
  plant(r.legR,r.kneeR,r.footR,Math.max(drop-right,compensation));
  r.skirt.rotation.x=-.051-.19*wind-.34*gait-.063*hit;
  torso.rotation.x=(fire?.262:heavy?.141:.111)+gait*.079+idle*.014+.17*hit-.21*flinch+.22*stagger;
  torso.rotation.z=stagger*Math.sin(age*9)*.1-.062*flinch;
  prop.visible=true;

  if(ranged) {
    const aim=hot*(1-reset),kick=hit*(1-ease(reset*3));
    torso.rotation.y*=.11;
    torso.rotation.x*=.21;
    prop.position.set(-.077,.364+.202*aim-.085*hit-.16*stagger,.328-.022*aim-.092*kick);
    prop.rotation.set(1.021*(1-aim)-m.pitch*aim-.131*kick+.32*stagger,.168*(1-aim),-.148*(1-aim),'YXZ');
    reachPalmGrip(r,-1,prop,0,-.067,-.062,palm,lowR);
    reachPalmGrip(r,1,prop,.092,-.053,.216,palm,lowL);
    ember.visible=hit<.25;
    ember.scale.x=ember.scale.y=.64+1.06*wind;
  }else{
    r.armL.rotation.x=-.186-.6*wind+.23*hit+.48*motion;
    r.elbowL.rotation.x=-.41-.19*motion;
    r.armL.rotation.z=fire?.34:.244;
    if(fire){
      // 转身举罐，离手后由战斗弹体接管，收势才补罐。
      torso.rotation.y+=-.46*wind+.31*hit;
      prop.position.set(-.528+.034*wind+.225*hit,.173+.889*wind+.562*hit+.021*idle,.301-.466*wind+.214*hit);
      prop.rotation.set(-.28*wind+.44*hit,0,.371-.078*wind);
      prop.visible=!stagger&&(sweep<1||reset>.84);
      reachPalmGrip(r,-1,prop,0,-.11,-.047,palm,lowR);
      ember.rotation.y=age*4.3;
      ember.scale.set(.82+hot*.37,.65+.12*Math.sin(age*15)+hot*.64,.83+hot*.4);
    }else{
      // 守势时左手把盾从身侧收到胸前，右手一直持剑。破盾后仍能挥剑。
      const sword=heavy?blade:prop;
      const lift=heavy&&!broken?.14*wind:wind,slash=heavy&&!broken?.22*hit:hit;
      torso.rotation.y+=-.086-.44*lift+.62*slash;
      torso.rotation.x-=.118*lift;
      sword.position.set((heavy?-.642:-.516)-.043*lift+.317*slash,
        .062+.879*lift+.294*slash+.022*idle,.217-.312*lift+.306*slash-.181*motion);
      sword.rotation.set(2.47-2.62*lift-.364*slash+.097*motion,.042-.471*lift+.86*slash,
        (heavy?.443:.24)+.077*lift-.442*slash,'YXZ');
      reachPalmGrip(r,-1,sword,0,0,0,palm,lowR);
      if(heavy){
        const bash=hit*(1-ease(reset/.85));
        const ready=m.brace?1-sweep+ease((reset-.57)/.43):0;
        const guard=Math.min(1,Math.max(ready,wind+bash))*(1-stagger);
        prop.visible=!broken;
        prop.position.set(.662-.49*guard,.064+.181*guard+.051*wind+.119*bash,.173+.401*guard+.127*bash-.058*wind);
        prop.rotation.set(-.035-.131*wind+.11*bash,1.285-1.142*guard,.017-.056*guard,'YXZ');
        if(!broken)reachPalmGrip(r,1,prop,.083,.083,-.086,palm,lowL);
        ember.scale.y=.88+.129*Math.sin(age*11)+.46*hot;
        ember.rotation.z=.19*Math.sin(age*6)-.19*gait;
      }else{
        ember.scale.x=ember.scale.z=.79+wind*1.4;
      }
    }
  }
  // 手心是 IK 终点，保留前臂的朝向，避免握柄的旋转把手腕翻折。
  curl(r.right,-1,fire?.76*(1-ease((sweep-.48)/.52))+.76*ease((reset-.78)/.22):1);
  curl(r.left,1,ranged?.83:heavy&&!broken?1:.34+.23*wind);
  head.rotation.set(-torso.rotation.x*.82+.45*stagger-.18*flinch,
    -torso.rotation.y*.86,Math.sin(age*8)*stagger*.32);
}

export function clayPortrait(kind:ClayKind,r=equip(kind)) {
  pose(r,kind,{age:1,phase:1,gait:0,raise:kind==='clay_archer'?.28:0,
    strike:0,reset:0,flinch:0,stagger:0,pitch:0,broken:false});
  return r.root;
}
