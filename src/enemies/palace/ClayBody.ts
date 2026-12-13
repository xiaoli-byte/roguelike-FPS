import * as T from 'three';
import { joint, type HumanoidRig } from '../Models';
import { cast, halo, type Kiln, type Pt } from './Kiln';

export const CLAY_KINDS = ['clay_guard','clay_archer','clay_hurler','clay_bulwark'] as const;
export type ClayKind = (typeof CLAY_KINDS)[number];
export function isClay(id:string):id is ClayKind { return CLAY_KINDS.some(k=>k===id); }

const colors = {
  clay_guard:   {skin:0xe3a682,hair:0xa77354,coat:0x905a44,collar:0xb65c46,hem:0xac6247,boot:0x644840},
  clay_archer:  {skin:0xc6bddd,hair:0x4d3181,coat:0x66477f,collar:0xc64071,hem:0x754584,boot:0x665472},
  clay_hurler:  {skin:0xefd0a0,hair:0x493033,coat:0xa85840,collar:0x682f30,hem:0x954838,boot:0x513735},
  clay_bulwark: {skin:0x918293,hair:0x534c65,coat:0x776e81,collar:0xb1a2a2,hem:0x837687,boot:0x423c52},
};
const sides=[-1,1];
const seam=0xb3f6ff;

// 额头、眉棱和下颌共用边线。前方留一条中脊，侧面从颧骨向小耳朵折回去。
function skull(w:number,y:number,z:number,offset=0):Pt[] {
  return [[0,y,offset+z],[w*.71,y,offset+z*.802],[w,y,offset],[w*.72,y,offset-z*.77],
    [0,y,offset-z],[w*-.72,y,offset-z*.77],[-w,y,offset],[-w*.71,y,offset+z*.802]];
}

function effigy(k:Kiln,kind:ClayKind) {
  const {skin,hair}=colors[kind], officer=kind==='clay_archer', fire=kind==='clay_hurler';
  const brow=skull(.233,.295,.233);
  brow[0][1]=.246;
  k.loft(skin,[skull(.117,-.025,.135,.069),skull(.183,.111,.188,.039),
    skull(.227,.184,.207,.016),brow,skull(.224,.432,.199)],true);

  for(const s of sides){
    k.turn(skin,[[.133,.031,.027,0,s*.203],[.238,.047,.055,0,s*.239],[.266,.031,.033,.008,s*.241]],4,.45);
    // 眉弓下的色块沿着脸的折面走。瞳孔在另一层，不受墓室环境光影响。
    k.paint(fire?0x882a24:officer?0x665578:0x8e5a48,
      [[.015,.245,.235],[.162,.303,.196],[.133,.222,.199],[.036,.19,.224]],s);
    if(fire)k.paint(hair,[[.159,.359,.184],[.162,.285,.198],[.041,.246,.23],[.132,.302,.203]],s);
    if(officer){
      k.loft(0xd6cadc,[
        [[.018*s,.067,.254],[.181*s,.078,.224],[.171*s,.09,.159],[.015*s,.058,.208]],
        [[.014*s,.138,.267],[.295*s,.204,.185],[.265*s,.188,.155],[.02*s,.12,.212]],
      ].map(row=>(s<0?row.reverse():row) as Pt[]));
    }else{
      k.paint(fire?0xa17151:0x7c4939,[[0,.094,.235],[.083,fire?.094:.071,.211],[.059,.054,.216],[0,.068,.232]],s);
      k.paint(fire?0xffdda8:0xedb091,[[0,.08,.237],[.07,fire?.082:.066,.217],[.058,.063,.222],[0,.068,.239]],s);
    }
  }
  k.loft(skin,[[[0,.125,.278],[.049,.119,.214],[-.049,.119,.214]],
    [[0,.249,.238],[.03,.246,.221],[-.03,.246,.221]]]);

  const fringe=skull(.244,.405,.239,-.008);
  fringe[0][1]=.327;
  fringe[2][1]=fringe[6][1]=.165;
  fringe[3][1]=fringe[5][1]=.106;
  fringe[4][1]=.078;
  const crown=skull(.262,.481,.257,-.015);
  crown[0][1]=.38;
  crown[2][1]=crown[6][1]=.424;
  k.loft(hair,[fringe,crown,skull(.146,.563,.164,-.043)],true);

  if(officer){
    k.turn(0x967eb3,[[.513,.17,.162,-.042],[.59,.163,.15,-.042]],4,.26);
    k.turn(0xbca2ce,[[.575,.084,.083,-.042],[.81,.176,.095,-.069]],6,.41);
    k.paint(seam,[[.018,.385,.249],[.069,.436,.226],[.183,.49,.188],[.076,.456,.225]]);
  }else{
    const tie=fire?0xd2482c:0xbc7857;
    k.bar(tie,[0,.487,-.095],[0,.567,-.222],.092,.081,5);
    k.bar(hair,[0,.55,-.193],[0,.652,-.309],.087,.137,6);
    k.bar(tie,[0,.556,-.183],[fire?.237:-.181,.527,-.241],.035,.07,4);
    if(!fire)k.paint(seam,[[-.178,.422,.182],[-.087,.409,.218],[.051,.407,.24],[-.021,.398,.242]]);
  }
}

function helm(k:Kiln) {
  k.loft(0x51495d,[skull(.182,.007,.16,.018),skull(.238,.217,.236),skull(.235,.338,.21),
    skull(.088,.516,.087,-.035)],true);
  k.turn(0x938499,[[.493,.069,.07,-.036],[.593,.042,.042,-.038]],5);
  for(const s of sides){
    k.paint(0x988792,[[0,.306,.26],[.196,.384,.155],[.165,.265,.204],[0,.201,.274]],s);
    k.paint(0xcebbb4,[[0,.314,.261],[.19,.386,.161],[.155,.338,.191],[0,.29,.266]],s);
    k.bar(0xb9abb0,[s*.092,.044,.19],[s*.244,.37,.061],.078,.046,4);
    k.bar(0x847788,[s*.164,.043,.086],[s*.24,.283,-.044],.087,.056);
  }
}

function uniform(k:Kiln,kind:ClayKind) {
  const {coat,boot,collar,skin}=colors[kind];
  const heavy=kind==='clay_bulwark', fire=kind==='clay_hurler';
  const w=heavy?.415:fire?.247:.318, d=heavy?.292:.233;
  k.turn(coat,[[.046,.247,.181],[.43,w,d],[.61,w*.96,d*.91],[.719,.155,.123]],8,.64);
  k.turn(fire?skin:coat,[[.661,.139,.133,.031],[.795,.123,.116,.059]],5);
  k.turn(boot,[[-.031,.305,.228],[.118,.28,.217],[.143,.27,.205]],6,.57);

  if(fire){
    k.paint(skin,[[-.147,.626,.216],[.154,.626,.216],[-.014,.389,.256],[-.081,.432,.239]]);
    k.bar(collar,[-.141,.143,.207],[.161,.682,.212],.063,.071);
    return;
  }

  for(const s of sides){
    if(heavy){
      k.bar(collar,[s*.148,.227,.228],[s*.289,.545,.168],.089,.116);
      k.bar(0x746378,[s*.084,.543,.245],[s*.28,.766,.064],.066,.108);
    }else{
      k.bar(collar,[s*.038,s===1?.368:.42,.231],[s*.208,.673,.101],.097,.11);
      if(kind==='clay_guard'){
        k.paint(0xbf7953,[[.096,.193,.219],[.177,.289,.212],[.244,.22,.183],[.207,.206,.198],[.163,.25,.221]],s);
      }
    }
  }
}

// 腰部独立于上身，出剑时胸甲转过腰带，裙甲依然包住两边抬起的腿。
function tunic(k:Kiln,kind:ClayKind) {
  const {hem,collar}=colors[kind],heavy=kind==='clay_bulwark',fire=kind==='clay_hurler';
  const w=heavy?.469:fire?.405:.399;
  k.turn(hem,[[-.283,w,.334,.048],[-.19,w*.944,.304,.034],[-.017,.288,.225]],8,.38,true);
  if(fire){
    k.turn(collar,[[-.29,.412,.345,.049],[-.237,.405,.333,.039]],8,.38);
    for(const y of [-.135,-.181]){
      const z=.223-y*.596;
      k.paint(0xeda780,[[-.141,y,z],[-.085,y+.031,z-.016],[-.091,y+.011,z-.006],[-.138,y-.017,z+.012]]);
    }
  }else{
    k.paint(0x422f3f,[[.025,-.02,.23],[.08,-.116,.304],[.012,-.207,.353],[-.021,-.205,.35]]);
    k.paint(seam,[[.025,-.02,.232],[.045,-.115,.303],[.066,-.118,.306]]);
    k.paint(seam,[[.045,-.116,.303],[.066,-.118,.306],[.01,-.21,.353],[-.008,-.207,.35]]);
    k.paint(seam,[[-.008,-.207,.35],[.01,-.21,.353],[.018,-.281,.381]]);
  }
}

function shoulder(k:Kiln,kind:ClayKind,s:number) {
  const {skin,coat,collar}=colors[kind], heavy=kind==='clay_bulwark', fire=kind==='clay_hurler';
  if(fire){
    k.turn(skin,[[-.377,.068,.077],[-.107,.085,.081],[.042,.112,.099]],5,.7);
    return;
  }
  const d=heavy?.202:.138;
  k.turn(kind==='clay_guard'?collar:coat,[[-.368,d*.78,d*.87],[-.253,d*1.1,d*1.08],
    [-.162,d*.94,d*.9],[.034,d,d]],5,.62,kind==='clay_archer');
  if(kind==='clay_archer')return;
  // 上臂外侧的整块折甲。上角向内收，肩线与短袖从侧面仍然分开。
  const w=heavy?.252:.185;
  k.turn(coat,[[-.177,w,d*1.22,0,s*.04],[-.039,w,d*1.17],[.145,w*.61,d*.86,0,-s*.052]],6,.35,true);
  if(heavy){
    k.bar(collar,[s*.164,-.097,.197],[-s*.031,-.013,.226],.052,.041);
    k.bar(collar,[-s*.028,-.019,.224],[-s*.102,.163,.14],.053,.063);
  }else k.paint(0xd79569,[[-.136,-.064,.167],[.136,-.096,.166],[.123,-.051,.163],[-.114,-.029,.16]],s);
}

interface Fingers { knuckles:T.Group; tips:T.Group; thumb:T.Group }
export interface ClayRig extends HumanoidRig {
  root:T.Group; prop:T.Group; ember:T.Group; blade:T.Group; skirt:T.Group; footL:T.Group; footR:T.Group;
  left:Fingers; right:Fingers;
}

export function sculpt(kind:ClayKind):ClayRig {
  const heavy=kind==='clay_bulwark', fire=kind==='clay_hurler';
  const {skin,boot,coat}=colors[kind];
  const root=new T.Group(), hipY=.801, hips=joint(root,0,hipY,0);
  const torso=joint(hips), head=joint(torso,0,heavy?.664:fire?.619:.656,heavy?.184:fire?.173:.114);
  head.scale.setScalar(heavy?1.03:fire?1.11:1.125);

  cast(head,kind+'-head',k=>heavy?helm(k):effigy(k,kind));
  cast(head,kind+'-eyes',k=>{
    for(const s of sides){
      if(heavy)k.paint(0xa9f3ff,[[0,.059,.226],[.093,.088,.225],[.169,.263,.193],[0,.201,.266]],s);
      else k.paint(fire?0xff4221:0xdbfaff,[[.034,.238,.231],[.151,.288,.202],[.117,.221,.212],[.041,.193,.229]],s);
    }
  },true);
  if(heavy)halo(head,0x55cfff,0,.172,.272,.49,.389);
  else for(const s of sides){
    const glint=halo(head,fire?0xff5626:0x93dcff,s*.084,.233,.236,.248,.155);
    glint.rotation.set(0,s*.24,s*.41);
  }
  cast(torso,kind+'-chest',k=>uniform(k,kind));

  const skirt=joint(hips);
  cast(skirt,kind+'-skirt',k=>tunic(k,kind));

  const legs=(s:number)=>{
    const thigh=joint(hips,(heavy?.192:.167)*s,0,0),shin=joint(thigh,0,-.386,0);
    const w=fire?.171:heavy?.151:.139;
    cast(thigh,kind+'-trousers',k=>{
      k.turn(boot,[[-.454,w*.76,.106],[-.383,w,.152],[-.035,w*.62,.115]],6,.57);
    });
    cast(shin,kind+'-shin',k=>{
      k.turn(boot,[[-.345,.09,.096],[-.156,fire?.146:.112,.135],[.04,.116,.11]],5);
    });
    const foot=joint(shin,0,-.285,0);
    cast(foot,kind+'-boot',k=>{
      k.turn(heavy?coat:boot,[[-.13,.122,.211,.05],[-.046,.123,.203,.059],[.036,.098,.128,.01]],6,.38,!heavy);
    });
    return [thigh,shin,foot];
  };
  const arms=(s:number)=>{
    const arm=joint(torso,(heavy?.437:fire?.257:.346)*s,.567,0);
    const elbow=joint(arm,0,-.35,0), hand=joint(elbow,0,-.337,0);
    cast(arm,kind+'-arm'+s,k=>shoulder(k,kind,s));
    cast(elbow,kind+'-bracer',k=>{
      const w=fire?.083:heavy?.14:.112;
      k.turn(skin,[[-.339,w*.78,w*.79],[-.131,w,w*1.03],[.029,w*.87,w*.92]],5,.64);
      if(fire||heavy)k.turn(boot,[[-.271,w*1.01,w*1.03],[-.209,w*1.11,w*1.1]],5);
    });
    cast(hand,kind+'-fist'+s,k=>{
      k.turn(skin,[[-.106,.08,.073],[-.042,.114,.11],[.064,.084,.085]],5,.49);
      k.bar(skin,[-s*.082,.039,.053],[-s*.052,-.042,.106],.042,.035);
    });
    return [arm,elbow,hand];
  };
  const [armL,elbowL,handL]=arms(1), [armR,elbowR,handR]=arms(-1);
  const [legL,kneeL,footL]=legs(1), [legR,kneeR,footR]=legs(-1);
  const prop=joint(torso), ember=joint(prop), blade=joint(torso);
  const bind=(joint:T.Group)=>({joint,rest:joint.position.clone()});
  const fingers=(hand:T.Group,s:number)=>{
    const knuckles=joint(hand,0,-.043,0);
    return {knuckles,tips:joint(knuckles,0,-.09,0),thumb:joint(hand,-s*.073,.004,0)};
  };
  const left=fingers(handL,1),right=fingers(handR,-1);
  const bindExtras={skirt:bind(skirt),footL:bind(footL),footR:bind(footR),
    knucklesL:bind(left.knuckles),tipsL:bind(left.tips),thumbL:bind(left.thumb),
    knucklesR:bind(right.knuckles),tipsR:bind(right.tips),thumbR:bind(right.thumb)};
  return {root,hips,hipY,torso,head,armL,armR,elbowL,elbowR,handL,handR,legL,kneeL,legR,kneeR,
    prop,ember,blade,skirt,footL,footR,bindExtras,left,right};
}
