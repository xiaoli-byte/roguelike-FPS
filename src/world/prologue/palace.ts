import { DEVICES, FALLEN_BELL, PEN_RAIL, SECRET } from './devices';
import { TITLES } from './route';
export { TITLES };
import { COURT_SIZE } from './edict';
import { chart } from './guide';
import type { UnityEncounter, UnitySceneDocument, UnityWave } from '../UnityLevelLibrary';
import { floorAt, levelAt, terraces, tierAt, treads, type Tier } from './levels';
export { floorAt } from './levels';

type Vec = [number, number, number];
const sides=[-1,1] as const;
export type Light = 'spring' | 'night' | 'jade' | 'vault' | 'camp' | 'moon' | 'sand';
const ROUTE = [
  ['ferry'], ['wick','tree','workshop'], ['pen','bell'], ['sluice','jade','archive'],
  ['coffins','vigil'], ['inn','moon','pass'],
] as const;
export type Setting = (typeof ROUTE)[number][number];
export interface Rect { x: number; z: number; w: number; d: number }
export interface Hall extends Rect {
  bargain?: {x:number;z:number};
  setting: Setting;
  name: string; light: Light; height: number; raised: boolean;
  front: boolean; back: boolean; tiers: Tier[];
  /** 可供大体型地面敌人转身的连续平地，世界坐标。 */
  court?: Rect;
}
export interface Piece extends Rect {
  y: number; h: number;
  kind: 'column' | 'block' | 'pot' | 'rock' | 'relic' | 'fixture' | 'lift' | 'device' | 'alcove' | 'screen';
}
export const WELL={x:3.84,z:14.75};
// 沙道两侧的路标与图上、寻路和实体碰撞用同一组坐标。
export const MILESTONES=Array.from({length:6},(_,i)=>{
  const z=-13.243+i*4.861;
  return {x:4.341+.827*Math.sin(z*.594),z};
});
// 记事物放在通向下一道门的路边。祭台、驿站和沙口的线索远离宝箱、摊位和交互点。
const DESKS:Record<Setting,[number,number]> = {
  ferry:[-2.4,7.3], wick:[-2.95,-9.9], tree:[3.75,-8.78], workshop:[-3.72,-7.45],
  pen:[3.8,-11.2], bell:[-2.94,-16.71], sluice:[-2.97,-12.53], jade:[3.73,-8.78],
  archive:[3.71,-7.4], coffins:[-3.77,-10.6], vigil:[-3.72,-17.68], inn:[6.68,3.32],
  moon:[-4.35,-21], pass:[-3.2,-9.3],
};
export function relicPlace(r:Hall):Piece {
  const [dx,dz]=DESKS[r.setting];
  return {kind:'relic',x:r.x+dx,z:r.z+dz,w:1.22,d:.82,h:1.02,y:r.setting==='ferry'?.126:floorAt(r,r.z+dz,r.x+dx)};
}
/** 后殿和秘室共用的秘卷落点。与案头分居左右，避开中线和悬莲下的渡资。 */
export function scrollPlace(r:Hall) {
  return {x:-Math.sign(DESKS[r.setting][0])*3.39,z:-r.d/2+(r.setting==='bell'?6.38:5.54)};
}
export interface Palace {
  step: number;
  halls: Hall[];
  pieces: Piece[];
  main: Hall[];
  vault?: Hall;
  sand?: Hall;
  door?: Rect;
  exit: Vec;
}

export const ARMS = ['', 'demon_blade', 'arcchain', 'baihu', 'flamer', ''];
export const GUARDIAN = 'boss_warlord';
/** 柜台弧半径 6.4 米，行商还要往后退 0.8 米。西墙内的立柱伸出 1.09 米。 */
export const INN_MARKET:Vec = [-3.9,0,42];
type Unit = [enemy:string, count:number, elite?:boolean, arrivalDelay?:number, station?:number];
type Fight = [title: string, hint: string, first: Unit[], ...reinforcements: Unit[][]];
const guard='clay_guard', archer='clay_archer', pot='clay_hurler', shield='clay_bulwark';
const rat='fire_rat', blade='jerboa_blade', shade='sand_wraith';
const beast='tomb_beast', flyer='apsara', toad='mirage_toad', bird='qingniao';
// 换防顺序：长廊认识刀、弩。灯台引入火罐。越过折门才见重盾，最后在大殿合阵。
// 仍是原先的 110 个出场名额。兽、盾都在开阔地上走，悬棺两条窄路只上轻兵。
const FIGHTS: Fight[][] = [
  [],
  [
    ['灯影长廊', '俑兵抬手时侧闪 · 青光锁定后横移', [[guard,2],[rat,2,false,.55],[archer,1,false,1.14]]],
    ['守灯台', '升莲台震慑俑兵 · 留意后排火罐',
      [[guard,2],[bird,2],[archer,1]], [[guard,2],[shade,2],[pot,1,false,1.35]]],
    ['秘室 · 余烬', '熄灭窑火 · 火罐举过头顶时可打断', [[guard,1,true],[rat,3],[pot,1],[archer,1]]],
  ], [
    ['石卫回廊', '东廊有羽袭 · 敲西铃引开伏兵',
      [[guard,3],[bird,1,false,.36,5],[bird,1,false,.72,6],[shade,1,false,.72,2]],
      [[guard,2],[archer,2],[pot,1,false,1.17],[shade,1]]],
    ['镇兽台', '撞钟引兽 · 绕过重盾或击碎盾面',
      [[beast,1],[guard,2],[archer,1],[flyer,1]],
      [[shield,1],[guard,1],[archer,1],[pot,1,false,1.24],[beast,1,false,2.45]]],
  ], [
    ['沉璧廊', '落闸震慑俑兵 · 退到石柱后避开弩矢',
      [[guard,2],[archer,2],[shade,2]], [[guard,2],[bird,2],[pot,1]]],
    ['碧火台', '升起中阶 · 留意两翼弩手',
      [[guard,2],[archer,2],[rat,3]], [[bird,2],[guard,2],[shade,1],[pot,1]]],
    ['秘室 · 碧魄', '绕过简架，打断后排的蓄力',
      [[bird,1],[archer,2],[guard,2],[shade,2]], [[pot,1,true],[guard,2],[shade,2]]],
  ], [
    ['悬棺回廊', '落棺为桥，西侧配重台也能登高',
      [[bird,1,false,0,5],[bird,1,false,.38,6],[guard,3,false,.36,1],[blade,2,false,.84,2]],
      [[flyer,1],[archer,1],[blade,1,false,2.65]], [[flyer,1],[shade,1,false,1.92]]],
    ['守陵大殿', '重盾压阵 · 先破高台弩手，再引兽入阵',
      [[guard,2,false,0,0],[shield,1,false,.31],[archer,2,false,.6],[pot,1,false,1.08]],
      [[shield,1],[guard,2],[archer,2],[toad,1,false,1.19],[shade,1,false,1.88]],
      [[rat,3],[flyer,2,false,1.31],[beast,1,true,3.86]]],
  ], [],
];

export function palaceStep(n = 0) {
  return Number.isInteger(n) && n >= 0 && n < TITLES.length ? n : 0;
}

export function roster(step: number): string[] {
  if (step === 5) return [GUARDIAN];
  return [...new Set(FIGHTS[step].flatMap(([, , ...waves]) => waves.flat().map(([id]) => id)))];
}

export function planPalace(step: number): Palace {
  const halls: Hall[] = [], pieces: Piece[] = [], main: Hall[] = [];
  function hall(name: string, light: Light, x: number, z: number, w: number, d: number, height: number, raised = false): Hall {
    const setting=ROUTE[step][halls.length];
    const r = { name, light, x, z, w, d, height, raised, setting, tiers:terraces(setting,w/2,d), front: false, back: false };
    halls.push(r);
    return r;
  }
  function cover(r: Hall, kind: Piece['kind'], dx: number, dz: number, w: number, h: number, d = w) {
    const x = r.x+dx, z = r.z+dz;
    const y=floorAt(r,z,x);
    pieces.push({ kind, x, z, w, h: kind==='column'?h-y:h, d, y });
  }
  const p: Palace = { halls, pieces, main, step, exit: [0,0,0] };
  if (!step) {
    const spring = hall(TITLES[0], 'spring', 0,0,32,36,17);
    main.push(spring);
    cover(spring,'rock',6,1,5.2,16,4.6);
    cover(spring,'fixture',-6.25,3.35,3.65,2.6,8.4);
    for(const s of [-1,1]){
      cover(spring,'fixture',s*7.35,-16.1,4.91,6.2,3.74);
      cover(spring,'fixture',s*10.74,-14.5,5.93,9.6,3.97);
    }
    for (const [x,z,w,h] of [[-11.8,4.8,3,2.1],[3,5,2,1.1],[8,6,3,2],[-6,-7,2,1.2],[8,-10,4,2.8]]) {
      cover(spring,'rock',x,z,w,h);
    }
  } else if (step === 5) {
    const camp = hall('守夜驿', 'camp', 0,42,26,20,10);
    const moon = hall(TITLES[5], 'moon', 0,-4,COURT_SIZE,COURT_SIZE,17);
    main.push(camp,moon);
    p.sand = hall('赤沙古道 · 入口','sand',112,0,48,54,20);
    cover(camp,'fixture',9.8,.1,4.5,2.1,14.6);
    cover(camp,'fixture',-12.392,0,1.215,4.69,14.75);
    cover(p.sand,'fixture',-6.85,9,3.75,2.35,5.1);
    cover(p.sand,'fixture',WELL.x,WELL.z,2.95,1.22,2.83);
    for(const s of sides)cover(p.sand,'fixture',WELL.x+s*1.26,WELL.z,.26,3.3,.31);
    for (const s of [-1,1]) {
      // 观礼台上下各留一段助跑距离，两端掩体移到阶外，仍能借它们挡住横扫。
      cover(moon,'block',s*20,2,3,2.2,3);
      for (const end of sides) cover(moon,'block',s*22.4,end*16.55,3,2.2,3);
      cover(moon,'fixture',s*12.5,-25,4.4,12,5.5);
      cover(moon,'fixture',s*6.51,-27.338,4.431,3.022,1.942);
      cover(moon,'fixture',s*2.944,-27.691,1.084,1.037,.938);
      cover(moon,'fixture',s*5.826,26.972,1.933,9.626,1.933);
      for(let i=0;i<5;i++)cover(moon,'fixture',s*26.64,-17+9*i,2.56,11.827,2.62);
      cover(p.sand,'fixture',s*6,-19,3.2,6.5,4.5);
      for(const {x,z} of MILESTONES)cover(p.sand,'fixture',s*x,z,.58,.564,.746);
      for (const [x,z,w,h] of [[13,12,6,4],[9,-6,6,2.7],[16,-14,8,5]]) if(s<0||z>0) cover(p.sand,'rock',s*x,s*z,w,h);
    }
  } else {
    const light = step < 3 ? 'night' : 'jade', fights = FIGHTS[step];
    const first = hall(fights[0][0], light,0,22,[0,18,24,22,32][step],32,step===1?7:10);
    // 门廊北端固定在 z=-2，向纵深展开两座兽殿。不会拉长前室或改动支路。
    const depth=step===2||step===4?48:32;
    const last = hall(fights[1][0],light,0,-2-depth/2,[0,28,52,36,56][step],depth,[0,10,15,14,17][step],true);
    if(last.setting==='bell') last.court={x:1,z:last.z+6,w:32,d:30};
    if(last.setting==='vigil') last.court={x:0,z:last.z+9,w:36,d:24};
    main.push(first,last);
    if (fights[2]) p.vault = hall(fights[2][0], 'vault',52,0,28,32,10,true);
    if(p.vault)p.vault.bargain=step===1?{x:0,z:1.1}:{x:-3.64,z:4.36};
    for (const r of halls) {
      const wide = r.w/2;
      for(const s of sides){
        if(['wick','workshop','vigil'].includes(r.setting)){
          const north=r.setting==='vigil'?-17:r.setting==='wick'?-10.75:-8;
          const south=r.setting==='workshop'?9.3:7;
          cover(r,'block',s*(wide-5),s>0?north:south,3.1,s>0?1.9:1.25,2.3);
        }
        cover(r,'pot',s*(wide-1.75),s>0&&r.setting==='bell'?14:11,1.2,1.55);
        if(['tree','archive'].includes(r.setting))cover(r,'column',s*6,-11,2.3,r.height);
      }
      switch(r.setting) {
        case 'wick':
          // 残照壁仍遮中路。西半塌到腰下，入场能同时望见离岸灯与东阶上的归航灯。
          cover(r,'screen',-.08,7.54,1.79,2.66,.92);
          cover(r,'screen',-1.735,7.54,1.52,1.02,.92);
          cover(r,'block',1,1,3.2,1.35,2.2);
          cover(r,'column',-4.8,-4,1.62,r.height);
          cover(r,'column',5.7,9,1.8,r.height);
          break;
        case 'tree':
          cover(r,'lift',SECRET.x,SECRET.z,SECRET.w,SECRET.h,SECRET.d);
          for(const s of [-1,1])cover(r,'column',s*11.36,5.5,2.18,r.height);
          break;
        case 'workshop':
          cover(r,'column',-5.8,1.74,1.53,r.height);
          cover(r,'block',5.73,4.24,2.66,1.15,3.18);
          break;
        case 'pen':
          cover(r,'fixture',PEN_RAIL.x,PEN_RAIL.z,.41,3.25,PEN_RAIL.length);
          cover(r,'fixture',4.8,-1.78,4.12,3.61,.54);
          cover(r,'block',3,4,4,1.35,2.2);
          cover(r,'column',-2.83,-5,2.16,r.height);
          break;
        case 'bell':
          for(const s of sides)cover(r,'fixture',s*3.65,-21.48,.69,6.42,.77);
          cover(r,'column',19.96,2.24,2.1,r.height);
          cover(r,'column',-18.4,-10.84,2.4,r.height);
          for(const s of sides)cover(r,'column',s*20,15.8,2.5,r.height);
          break;
        case 'sluice':
          cover(r,'rock',-4.86,2.34,2.31,2.17,1.83);
          cover(r,'rock',4.84,-1.91,1.85,1.72,1.91);
          break;
        case 'jade':
          cover(r,'column',-12.3,4.66,2.26,r.height);
          cover(r,'column',6.64,7.14,2.24,r.height);
          cover(r,'rock',-5.94,7.68,2.73,2.57,2.91);
          break;
        case 'archive':
          cover(r,'fixture',-6.5,-.34,1.42,4.39,6.16);
          cover(r,'fixture',6.45,-1.47,1.42,4.39,5.92);
          break;
        case 'coffins':
          cover(r,'block',-4,4,4,1.6,2.6);
          cover(r,'fixture',-8.54,-6,1.632,1.57,1.332);
          cover(r,'fixture',3.734,-11.81,1.273,1.207,1.131);
          cover(r,'column',11.62,6.75,2.67,r.height);
          cover(r,'column',-11.44,-3.4,2.64,r.height);
          break;
        case 'vigil':
          for(const s of sides){
            cover(r,'column',s*9,-19,2.3,r.height);
            cover(r,'column',s*20,8,3.3,r.height);
          }
          break;
      }
      for(const s of [-1,1]) {
        const back = (w:number,h:number,d:number) => cover(r,'fixture',s*(wide-3.27),-r.d/2+d/2,w,h,d);
        switch(r.setting) {
          case 'tree': back(4.5,5.5,4.2); break;
          case 'pen': case 'bell': back(5.2,6.8,3.5); break;
          case 'sluice': case 'jade': back(4.8,6,3.6); break;
          case 'vigil': back(5.8,9,4.7); break;
          case 'workshop': case 'archive': back(5.2,6,4); break;
        }
      }
      if(r.setting==='sluice') cover(r,'fixture',wide-1.48,0,2.96,8.6,8.1);
      if(r.setting==='bell') cover(r,'fixture',FALLEN_BELL.x,FALLEN_BELL.z,4.25,3.62,4.7);
      if(r.setting==='workshop') cover(r,'fixture',wide-1.36,0,2.72,3.45,6.1);
      if(r.setting==='archive') cover(r,'fixture',-wide+1.36,0,2.72,6.13,7.6);
    }
  }
  if (main.length>1) {
    const [a,b] = main;
    a.front = true; b.back = true;
    p.door = { x:0, z:a.z-a.d/2-4, w:6, d:8 };
  }
  for (const r of halls) {
    pieces.push(relicPlace(r));
    // 传送门前的实体门盘止在旋涡背后，防止人站进门面或看见锁叶的背面。
    if(['tree','workshop','archive','jade','vigil','ferry'].includes(r.setting)){
      const depth=r.setting==='ferry'?1.61:1.37;
      cover(r,'fixture',0,-r.d/2+depth*.5,5.5,5.61,depth);
    }
    if(r.bargain)cover(r,'fixture',r.bargain.x,r.bargain.z,1.59,2.05,1.59);
    for(const d of DEVICES[r.setting])if(d.height)cover(r,'device',d.x,d.z,.95,d.height,.88);
    if(r.setting==='pass'||r.setting==='ferry'){
      const sand=r.setting==='pass';
      for(const s of sides)cover(r,'fixture',sand?11+s*2.26:12+s*1.51,sand?-10:0,.23,3.94,5.71);
    }
    if(r===p.sand)continue;
    for(const s of [-1,1]){
      if(r.setting!=='moon'){
        cover(r,'fixture',s*3.67,-r.d/2+(r.setting==='ferry'?1.33:.77),1.51,6.38,1.49);
      }
      if(r.setting==='ferry')continue;
      if(r.back)cover(r,'fixture',s*3.8,r.d/2-.55,1.6,r.height,1.24);
      if(r.court)for(const end of sides)cover(r,'alcove',s*14.44,end*(r.d/2-.68),10.42,8.76,1.36);
      for(let z=-r.d/2+4;z<=r.d/2-3;z+=8)cover(r,'fixture',s*(r.w/2-.54),z,1.089,r.height,1.44);
      if(['tree','workshop','bell','jade'].includes(r.setting)) {
        const bi=r.setting==='jade';
        cover(r,'fixture',s*5.81,bi?-14.07:-r.d/2+.57,bi?1.31:2.62,5.61,bi?1.165:1.12);
      }
    }
  }
  const last = main.at(-1)!;
  const x=last.setting==='bell'?-7.5:last.x,z=last.z-last.d/2+(last.setting==='bell'?6:2);
  p.exit = [x,floorAt(last,z,x),z];
  return p;
}


function encounter(r: Hall, p: Palace, i: number): UnityEncounter {
  const [title,hint,...groups] = FIGHTS[p.step][i], optional = r === p.vault;
  function wave(units: Unit[], n: number): UnityWave {
    const lift=r.setting==='coffins';
    const cue=lift&&n>0?(n===1?'飞天先至 · 留意桥下伏兵':'沙魇断后 · 从西阶绕回桥头'):hint;
    return { label: n===0?'守卫':n===1?'增援':lift?'桥头伏兵':'守陵将', hint:cue, triggerRemaining:0, delay:n?1.25:0,
      entries: units.map(([enemy,count,elite,delay,station],lane) => ({
        enemy,count,elite:!!elite,lane:station??(enemy===beast?3:enemy===archer?4:enemy===pot?8:enemy===shield?7:lane%3),
        role:0,affix:'',via:0,holdBack:false,arrivalDelay:delay??lane*.36,
        ...(enemy===beast?{minPlayerDistance:12,maxPlayerDistance:54}:
          enemy===archer||enemy===pot?{minPlayerDistance:r.court?16:10,maxPlayerDistance:enemy===pot?39:44}:{}),
      })) };
  }
  const waves = groups.map(wave);
  const w = r.w/2 - .5, d = r.d/2 - 1;
  // 首波从玩家看得见的方位入场。相同一组兵在不同殿里也有不同的走法。
  const stations:Partial<Record<Setting,number[][]>>={
    wick:[[-2,-7],[4.5,1],[2,-10],[-3,3],[6,-11],[-5,4],[.5,7]],
    tree:[[-8,-3],[8,-3],[.5,-8],[-6,6],[5,6],[-9,-9],[9,-9],[-2,4]],
    workshop:[[-9,-2],[6,-7],[0,-9],[-5,6],[8,2],[1,3],[-8,-9]],
    // 高处两只青鸟各占一个哨位，避免同一落点附近的候选位置让它们入场时叠在一起。
    pen:[[-7,-2],[8.8,-6,5,3],[9,1.4,6,3],[-2,2,0,2],[5,-7],[-6,-10],[1,-5],[0,6],[-8,8]],
    bell:[[22,0,0],[3,-16,1],[-11,-5,2],[-12,12,0],[8,-6,1],[20,-10,2],[-2,9,1],[-6,2,2],
      [0,-3,3],[-10,3,3],[11,3,3],[-9,14,3],[11,14,3],[-11,-4,4],[12,-4,4],[0,16,4]],
    sluice:[[-4,-4],[4,2],[1,-9],[-5,5],[7,-7],[-1,4],[0,9],[-7.5,8]],
    jade:[[-9,2],[10,-1],[2,-9],[-2,7],[-10,-9],[11,-10],[-4,4],[11,7]],
    archive:[[10,2],[-9,-6],[0,-9],[-6,6],[2,3],[9,-9],[-3,1],[-2,-10]],
    coffins:[[4.7,-1.6,5,3],[-6.56,-5.2,6,3],[5.7,-10,0,6],[-2,-9,1,2],[10,3],[-9,7],[.5,5],[-8,2]],
    vigil:[[-12,4,0],[11,-5,1],[1,-11,2],[13,12,0],[-10,13,1],[-14,-3,2],[9,5,1],[4,10,2],
      [0,1,3],[-11,4,3],[11,4,3],[-10,14,3],[10,14,3],[-13,2,4],[13,2,4],[0,16,4]],
  };
  // 4 号为弩台，7 号为盾阵，8 号为投罐侧翼。包括入口一侧的后备位，供玩家压到远端后换防。
  const posts:Partial<Record<Setting,number[][]>>={
    wick:[[6.67,-8.94,4,3],[-6.2,-12.84,4,3],[-5.9,4,4,3],[6.35,3.1,4,3],[-4.93,13.52,4,3]],
    tree:[[-8,-4,4,3],[8,-4,4,3],[3.4,8,4,3],[8.9,-8,8,5],[-8.27,6.5,8,5],
      [-10,-10.8,4,3],[9.9,-11.2,4,3],[10.4,12.4,4,3],[-10.7,12.2,4,3]],
    workshop:[[4,-8,4,3],[-8,-3,4,3],[-4,8,8,5],[8,-4,8,5],
      [5.3,-12.36,4,3],[-10.7,-11.45,8,5],[10.45,12.8,4,3],[-5.5,13.2,8,5]],
    pen:[[8.43,-8.6,4,3],[-6.5,-3.57,4,3],[6.1,9,4,3],[1.5,-8.9,8,5],[-6,7,8,5],
      [-2.33,-13.49,4,3],[2.63,-12.24,8,5],[-4.68,13.32,4,3],[1.69,10.11,8,5]],
    bell:[[4,8,7,1],[-5,7,7,1],[12,-1,7,1],[21.4,-7.6,4,3],[-9,-15.8,4,3],
      [-13.6,-7,8,5],[13.42,11,8,5],[-11,14,4,3]],
    sluice:[[-4.7,-6,4,3],[3,-3.2,4,3],[-6,4,4,3],[6.78,6,8,5],[1,-8.4,8,5],
      [-8,-11,4,3],[3,-12.84,4,3],[8.53,-9.84,8,5],[-5.5,13.65,4,3],[6.4,12,4,3]],
    jade:[[-9.1,-2.6,4,3],[9,-2.7,4,3],[9,10,4,3],[-10,-8,8,5],[12.1,6,8,5],
      [-11.32,-12.56,4,3],[11.32,-12.56,4,3],[-14.3,11.73,4,3],[5.62,13.25,8,5]],
    archive:[[9.4,-3.1,4,3],[2,-7.68,4,3],[.3,8.4,4,3],[-8.74,-7,8,5],[6.8,7.65,8,5],
      [-3.51,-12.2,4,3],[3.21,-12.1,4,3],[6.5,-8,8,5],[-8,12.53,4,3],[8.64,13.47,4,3]],
    coffins:[[5.57,-10,4,3],[-6.63,-5.45,4,3],[9,6,4,3],[-5.23,-13.45,4,3],[-11.43,8.25,4,3],[4,13.28,4,3]],
    vigil:[[3,9,7,1],[-8,8,7,1],[9,3,7,1],[-16.5,-12.7,4,3],[16.5,-12.7,4,3],
      [-5.84,-10.4,4,3],[5.84,-10.4,4,3],[-16,12.7,4,3],[16,12.7,4,3],
      [-14.44,-3.45,8,5],[14.44,-4.57,8,5],[9,13,8,5]],
  };
  const slots=[...stations[r.setting]!,...(posts[r.setting]??[])];
  const y=floorAt(r,r.z,r.x);
  const scroll=scrollPlace(r);
  return {
    title, position:[r.x,y,r.z], triggerRadius:15,entryDepth:1,requireSight:false,autoTrigger:true,
    area:[[-w,-d],[w,-d],[w,d-4],[-w,d-4]].map(([x,z])=>[r.x+x,r.z+z]),
    arenaRadius:Math.hypot(w,d), requires:i?[p.main[0].name]:[],
    anchors:slots.filter(([x,z])=>!p.pieces.some(c=>Math.abs(c.x-r.x-x)<c.w/2+1 && Math.abs(c.z-r.z-z)<c.d/2+1))
      .map(([x,z,lane,role=0],i)=>({position:[r.x+x,floorAt(r,r.z+z,r.x+x),r.z+z],lane:lane??i%3,role,spread:lane>=3||role ? .45 : 1.2})),
    optional,roadside:false,reward:i?'scroll':'',chestOffset:i?[scroll.x,2-y,scroll.z]:[0,0,0],
    difficulty:0,gather:.45,minPlayerDistance:5.5,maxPlayerDistance:r.court?54:36,stagger:.2,maxAlive:8,waves,
  };
}

export function buildPalace(rawStep = 0): UnitySceneDocument {
  const step = palaceStep(rawStep), p = planPalace(step), boss = step===5;
  const colliders: UnitySceneDocument['colliders'] = [];
  const vertices: Vec[] = [], indices: number[] = [], keys = new Map<string, number>();
  function box(name: string,x:number,y:number,z:number,w:number,h:number,d:number,kind='box') {
    colliders.push({name,kind,min:[x-w/2,y,z-d/2],max:[x+w/2,y+h,z+d/2]});
  }
  function mesh(r:Rect,hall?:Hall) {
    function point(x:number,z:number,level?:Tier) {
      const y=hall?levelAt(level,x-hall.x,z-hall.z):0;
      const k=x+','+z+','+Math.round(y*100);
      if(!keys.has(k))keys.set(k,vertices.push([x,y,z])-1);
      return keys.get(k)!;
    }
    for(let x=r.x-r.w/2;x<r.x+r.w/2;x++)for(let z=r.z-r.d/2;z<r.z+r.d/2;z++){
      if(p.pieces.some(c=>Math.abs(x+.5-c.x)<c.w/2+.68 && Math.abs(z+.5-c.z)<c.d/2+.68))continue;
      const a=hall?tierAt(hall,x+.5-r.x,z+.5-r.z):undefined;
      const sw=point(x,z,a),se=point(x+1,z,a),nw=point(x,z+1,a),ne=point(x+1,z+1,a);
      indices.push(sw,nw,se,se,nw,ne);
    }
  }
  for(const r of p.halls) {
    const {x,z,w,d}=r;
    box('地面',x,-2,z,w,2,d);
    if(r.setting==='ferry') box('栈桥',-3,0,5.5,3,.126,10.6);
    if(r.setting==='coffins') box('棺盖',-4,1.09,z+3.53,3.94,1.75,.49,'cover');
    for(const s of [-1,1]) {
      box('侧墙',x+s*(w/2+.5),-1,z,1,26,d+2);
      const end=z+s*(d/2+.5);
      if(s<0?r.front:r.back) for(const sign of [-1,1]) box('门墙',x+sign*(w/4+1.5),-1,end,w/2-3,26,1);
      else box('殿墙',x,-1,end,w,26,1);
    }
    for(const t of r.tiers)treads(t,(a,h)=>box(t.up?'踏步':'高台',a.x+x,0,a.z+z,a.w,h,a.d));
    mesh(r,r);
  }
  if(p.door) {
    const {x,z,w,d}=p.door;
    box('门廊',x,-1,z,w,1,d);
    for(const s of [-1,1]) box('廊墙',x+s*3.5,-1,z,1,16,d);
    mesh(p.door);
  }
  // 莲灯的体积在寻路底图上始终留空。实体由升降机构负责。
  for(const c of p.pieces)if(c.kind!=='lift')box(c.kind,c.x,c.y,c.z,c.w,c.h,c.d,'cover');
  const start=p.main[0];
  return {
    id:'0-1',schema:3,scene:'Redo/Prologue',title:TITLES[step],prologue:p,
    spawn:{position:[0,0,start.z+start.d/2-3.5],forward:[0,0,-1]},
    bounds:{min:[-40,-6,Math.min(-45,...p.halls.map(r=>r.z-r.d/2-2))],max:[boss?140:70,36,56]},colliders,renderers:[],platforms:[],heightfields:[],water:[],activators:[],
    navigation:{vertices,indices,areas:new Array(indices.length/3).fill(0)},
    environment:{
      fog:{enabled:true,mode:1,color:[.04,.07,.16,1],start:10,end:65,density:.02},
      ambient:{mode:1,sky:[.5,.6,1,1],ground:[.1,.1,.2,1],equator:[.4,.4,.6,1],light:[1,1,1,1],intensity:1},
      sun:null,sky:null,lights:[],
    },
    encounters: !FIGHTS[step].length ? [] : p.halls.map((r,i)=>encounter(r,p,i)),
    caches:[],camps:boss?[{title:'守夜驿',position:[...INN_MARKET],yaw:Math.PI/2,safeRadius:8,openShop:true}]:[],
    exits:[{position:boss?[112,0,-19]:p.exit,rotation:[0,0,0,1],reward:'',requires:[]}],
    bosses:boss?[{id:GUARDIAN,position:[0,0,-10],center:[0,0,-4],floorY:0,radius:25,reward:[0,0,-17],stronghold:false}]:[],
    map:chart(p),
  };
}
