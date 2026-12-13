import type { Setting } from './palace';

export interface Rite {
  readonly phase:number; // 守关、焚甲、归渡，按 1、2、3 计
  readonly ready:boolean;
  readonly lights:number;
  readonly hint:string;
  readonly letter:boolean;
  readonly delivery:number;
  readonly center:Readonly<{x:number;z:number}>;
  readonly reading?:import('./edict').Reading;
  readonly attack?:import('./edict').Edict;
  readonly caption:string;
  readonly freed:boolean;
  /** 各阵四盏，分阵点亮。 */
  lit(i:number):boolean;
  answer(i:number):boolean;
}

export interface Device {
  x:number;
  z:number;
  form:'lantern'|'bell'|'axle'|'seal'|'kettle'|'scroll'|'tray'|'forge';
  glyph:string;
  title:string;
  effect:string;
  /** 地面法印不挡路。其余机关的底座参与碰撞和寻路。 */
  height:number;
}
function at(x:number,z:number,form:Device['form'],glyph:string,title:string,effect:string):Device{
  const height={seal:0,axle:1.58,bell:2.19,lantern:1.62,forge:1.17,kettle:1.11,scroll:1.35,tray:1.29}[form];
  return {x,z,form,glyph,title,effect,height};
}

export const FALLEN_BELL={x:-18.88,z:6};
// 西栏断在诱兽铃以北的台面边缘，入口至铃的斜线留空。模型和碰撞用同一截栏杆。
export const PEN_RAIL={x:-4.84,z:-.45,length:4};
export const SHRINE={x:0,z:-10,r:3.62,duration:8,stun:3.6};

// 机关的位置由模型、交互半径、地图和碰撞共用。与主线传送门、纸鹤案和宝箱错开。
export const DEVICES:Record<Setting,Device[]>={
  ferry:[at(12,-.72,'lantern','渡','放一盏引渡灯','让灯顺水而下，照出旧渡资')],
  wick:[at(-3.26,1.86,'lantern','离','点亮离岸灯','回盾 · 双灯齐明可升起后殿莲灯'),
        at(5.77,-.46,'lantern','归','点亮归航灯','回盾 · 双灯齐明可升起后殿莲灯')],
  tree:[at(0,2.89,'seal','莲','唤醒莲台','震慑守卫 · 双灯可开启莲下暗道')],
  workshop:[at(-3.91,6.21,'forge','生','煨药','恢复生命和护盾 · 余火仅够一次'),
            at(3.92,6.21,'forge','铸','回炉','补满弹药并收回铸钱 · 二选一')],
  pen:[at(-6.82,.13,'bell','引','敲响诱兽铃','把守卫引到西侧高台，铃止时震晕')],
  bell:[at(FALLEN_BELL.x+2.71,FALLEN_BELL.z+.15,'bell','镇','撞响残钟','引开镇墓兽的冲锋，余震击晕附近守卫')],
  sluice:[at(3.57,1.87,'axle','闸','落闸截流','水退后河床可快行，冲击震晕水道内守卫')],
  jade:[at(2.99,2.61,'axle','璧','转动玉璧','升起中路玉阶，直登碧火台')],
  archive:[at(-8.37,-2.05,'scroll','身','拓下上句','执印者，以身守闸 · 集齐两拓得藏金'),
           at(8.21,1.95,'scroll','甲','拓下下句','月升则起，甲碎方休 · 集齐两拓得藏金')],
  coffins:[at(2.96,-2.65,'axle','降','松开吊索','东落棺桥，西升配重阶 · 再用收回')],
  vigil:[at(SHRINE.x-2.87,SHRINE.z+.2,'tray','守','焚香护阵','阵内回盾 · 引镇墓兽撞入青环，可震开正面格挡')],
  inn:[at(6.66,-2.62,'kettle','暖','饮茶，捎上家书','恢复气血 · 将军归渡时，家书能唤醒他')],
  moon:[at(-10.45,6.04,'seal','一','接引西岸四灯','点亮四盏渡灯，震散焚甲之火'),
        at(10.45,6.04,'seal','二','接引东岸四灯','点亮四盏渡灯，震散焚甲之火'),
        at(0,-12.07,'seal','三','接引北岸四灯','十二灯齐明，可破将军旧誓')],
  pass:[at(11,-10.97,'tray','归','为将军留一盏灯','在望乡亭送他回家')],
};
export const BRIDGE={x:4.94,z:-6.49,w:2.13,d:4.93,top:2.4,drop:4.637};
export const SECRET={x:0,z:-2.47,w:4.85,d:4.64,h:4.7};
export const TIDAL={w:4,d:12,height:.51};
export const STEPS={w:3.78,d:5,n:10,height:2};
/** 西侧配重箱接出横梯，东侧落棺时从地面相向升起。 */
export const COUNTER={x:-1,z:-6};
