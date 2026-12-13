import type { GameContext,StageNode } from '../core/types';
import { TITLES } from '../world/prologue/route';
import { paintJourney } from './JourneyArt';
import { el,text } from './toolkit/el';
import { UIFontRole } from './toolkit/UIFonts';

const clues=[
  ['寒泉寄书','拾起渡口的纸鹤。沿路十四封信，记着守陵人的最后一夜。'],
  ['墙后有声','留心西侧石墙的紫光。击破封石，清场后可进入秘室。'],
  ['引兽离阵','敲响诱兽铃引开守卫。在大殿让镇墓兽撞上石柱，会露出破绽。'],
  ['借火照路','支路里的守卫有转生或殉火之力。倒地后先看脚下的预警圈。'],
  ['上下皆敌','悬棺廊的敌人占据高台。试试松开吊索，从侧面登上回廊。'],
  ['双结家书','在守夜驿补给并带上家书。祭台两岸的渡灯能打断将军的攻势。'],
  ['沙海来信','井边可休整并保存进度。望乡亭还有一盏灯在等你。'],
  ['旅途未尽','沙口的金门通向第一章。每一路点亮的金爵与携带的铭刻都会保留。'],
];

export function journeyPage(parent:HTMLElement,ctx:GameContext,next:StageNode,toWell=false):HTMLDivElement|undefined{
  const {run}=ctx;
  const desert=next.map!=='0-1';
  if(desert&&(run.stage.map!=='0-1'||next.chapter!==0))return;
  const step=desert?7:(toWell||run.flags['palace.rested'])?6:Math.min(5,Math.max(0,run.flags.prologueStep|0));
  const index=desert?0:step;
  const nodes=desert?['1-1','1-2','1-3','1-4']:[...TITLES,'赤沙古井'];
  const label=desert?ctx.runPlan.stageLabel(next).split(' · ')[1]??'赤沙古道':nodes[index];
  const [motto,detail]=clues[step];
  const page=el('sf-journey');
  page.dataset.scene=desert?'sand':step===6?'well':'palace';
  page.setAttribute('aria-label','正在前往'+label);
  const canvas=document.createElement('canvas');
  canvas.setAttribute('aria-hidden','true');
  paintJourney(canvas,run.heroId,step>=6,step);
  page.appendChild(canvas);
  const copy=el('sf-journey__copy',page);
  text('sf-journey__chapter',copy,desert?'第一章　·　赤沙古道':'序章　·　照夜地宫');
  text('sf-journey__place',copy,label,UIFontRole.Title);
  text('sf-journey__motto',copy,motto,UIFontRole.Title);
  text('sf-journey__hint',copy,detail);
  const route=el('sf-journey__route',page);
  const fill=el('sf-journey__fill',route);
  fill.style.width=(100*index/(nodes.length-1))+'%';
  nodes.forEach((node,i)=>{
    const section=el('sf-journey__node '+(i===index?'is-now':i<index?'is-lit':''),route);
    if(i===index)section.setAttribute('aria-current','step');
    el('sf-journey__gem',section);
    text('',section,node);
  });
  text('sf-journey__wait',page,'正在载入');
  parent.appendChild(page);
  return page;
}
