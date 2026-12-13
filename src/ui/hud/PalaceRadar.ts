import { type HudFrame, HudWidget } from './HudWidget';
import { drawEdict } from './PalaceWarnings';

/** 序章的圆形行旅图。正上方跟着视角，底图与 M 键大图共享坐标。 */
export class PalaceRadar extends HudWidget {
  readonly id='palace-radar';
  override readonly order=45;
  private canvas!: HTMLCanvasElement;
  private image?: HTMLImageElement;
  private next=0;

  protected build(){
    const canvas=this.canvas=document.createElement('canvas');
    canvas.width=730;canvas.height=504;
    canvas.style.cssText='position:absolute;left:34px;top:25px;width:365px;height:252px;display:none';
    return canvas;
  }

  override resetState(){this.next=0;this.image=undefined;}

  override tick(f:HudFrame){
    const {player,stage,enemies,run}=this.game;
    const info=stage.exploration;
    this.visible=stage.stage?.map==='0-1' && !!info;
    if(!this.visible || !info || f.unscaledTime<this.next) return;
    this.next=f.unscaledTime+.04;
    const g=this.canvas.getContext('2d');
    if(!g) return;
    const map=info.mapImage;
    if(map && this.image?.src!==map.url){
      this.image=new Image();
      this.image.src=map.url;
    }
    const p=player.position, scale=3.55;
    const circle=(r:number)=>{g.beginPath();g.arc(0,0,r,0,Math.PI*2);};
    g.setTransform(2,0,0,2,0,0);
    g.clearRect(0,0,365,252);
    g.translate(94,96);
    const ground=g.createRadialGradient(0,0,4,0,0,90);
    ground.addColorStop(0,'#17373bdf');ground.addColorStop(1,'#051419eb');
    g.fillStyle=ground;circle(92);g.fill();
    g.strokeStyle='#eaca85';g.lineWidth=1.4;circle(90);g.stroke();
    g.strokeStyle='#947449';circle(83);g.stroke();
    g.save();
    for(let i=0;i<48;i++){
      g.rotate(Math.PI/24);
      g.strokeStyle=i%6===0?'#ffdfa0':'#caaf827d';
      g.lineWidth=i%6===0?2:1;
      g.beginPath();g.moveTo(0,-88);g.lineTo(0,i%6===0?-82:-85);g.stroke();
    }
    g.restore();
    g.save();circle(82);g.clip();g.rotate(player.yaw);
    if(map && this.image?.naturalWidth) {
      const [x0,x1,z0,z1]=map.area;
      g.save();g.scale(-scale,-scale);
      g.globalAlpha=.78;
      g.drawImage(this.image,p.x-x1,p.z-z1,x1-x0,z1-z0);
      g.restore();
    }
    const rite=info.phase==='battle'?enemies.list.find(e=>e.alive&&e.palaceRite)?.palaceRite:undefined;
    const reading=rite?.reading;
    if(rite?.attack&&reading!=='past'&&reading!=='hit'){
      drawEdict(g,rite.attack,rite.center.x-p.x,rite.center.z-p.z,scale);
    }
    const marker=(pos:{x:number;z:number},size:number,color:string,hollow=false)=>{
      let x=(pos.x-p.x)*scale,z=(pos.z-p.z)*scale;
      const k=Math.min(1,74/Math.max(.1,Math.hypot(x,z)));
      x*=k;z*=k;
      g.save();g.translate(x,z);g.rotate(.785);g.lineWidth=2.2;
      g.strokeStyle=hollow?color:'#281012';g.fillStyle=color;
      if(!hollow) g.fillRect(-size,-size,size*2,size*2);
      g.strokeRect(-size,-size,size*2,size*2);g.restore();
    };
    if(info.exit) marker(info.exit,6,'#ffda73',true);
    else if(!rite&&!info.encounters?.some(e=>e.phase==='active')) marker(info.objective,5,'#ffda73',true);
    if(info.preparation) marker(info.preparation.position,4,'#77dfff');
    if(info.challengePortal) marker(info.challengePortal,5,'#df82ff',true);
    const up=info.palaceAscent;
    if(up){
      const x=(up.x-p.x)*scale,z=(up.z-p.z)*scale;
      const k=Math.min(1,67/Math.max(1,Math.hypot(x,z)));
      g.save();g.translate(k*x,k*z);g.rotate(Math.atan2(up.dx,-up.dz));
      // 双折线指向上行方向，和出口方菱形、可操作物圆环分开。
      const bob=Math.sin(f.unscaledTime*4)*1.35;
      g.lineJoin='round';g.lineCap='round';
      g.beginPath();
      for(const y of [bob,bob+7]){g.moveTo(-7,y);g.lineTo(0,y-5);g.lineTo(7,y);}
      g.lineWidth=6;g.strokeStyle='#15111d';g.stroke();
      g.lineWidth=2.8;g.strokeStyle='#ffe09d';g.stroke();g.restore();
    }
    const signal=info.palaceSignal;
    if(signal)for(const q of signal.points){
      const x=(q.x-p.x)*scale,z=(q.z-p.z)*scale;
      const d=Math.hypot(x,z);
      if(d<9)continue;
      const k=Math.min(1,72/d);
      g.save();g.translate(x*k,z*k);
      const r=6.7+.82*Math.sin(f.unscaledTime*5);
      g.fillStyle='#110f19';circle(r+1);g.fill();
      g.strokeStyle=signal.active?'#78f9cc':'#ffad51';
      g.lineWidth=1.56;circle(r);g.stroke();
      g.rotate(-player.yaw+Math.PI/4);g.fillStyle=g.strokeStyle;g.fillRect(-2.6,-2.6,5.2,5.2);
      g.restore();
    }
    if(info.unreadCrane){
      const x=(info.unreadCrane.x-p.x)*scale,z=(info.unreadCrane.z-p.z)*scale;
      // 只在本地范围绘制，避免挤占外圈的主线导航标志。
      const d=Math.hypot(x,z);
      if(d>12 && d<80){
        g.save();
        g.translate(x,z);g.rotate(-player.yaw);
        g.beginPath();
        g.moveTo(-10,-5);g.lineTo(-2,-1);g.lineTo(2,-7);g.lineTo(3,-1);
        g.lineTo(7,-4);g.lineTo(10,-3);g.lineTo(7,-2);g.lineTo(3,4);g.lineTo(-4,4);
        g.closePath();
        g.strokeStyle='#281827';g.lineWidth=3;g.lineJoin='round';g.stroke();
        g.fillStyle='#fff3c9';g.fill();
        g.beginPath();g.moveTo(-5,-1);g.lineTo(1,4);g.lineTo(-3,4);g.closePath();
        g.fillStyle='#e78041';g.fill();
        g.restore();
      }
    }
    for(const e of enemies.list) if(e.alive && !e.ambient) marker(e.position,e.isBoss?6:3.6,e.isElite?'#ed76ff':'#ff5749');
    g.restore();
    g.fillStyle='#6cffe5';g.strokeStyle='#062126';g.lineWidth=2;
    g.beginPath();g.moveTo(0,-11);g.lineTo(8,8);g.lineTo(0,4);g.lineTo(-8,8);g.closePath();g.fill();g.stroke();
    g.fillStyle='rgba(5,20,24,.91)';
    g.beginPath();g.moveTo(67,-78);g.lineTo(253,-78);g.lineTo(231,-64);g.lineTo(235,-64);g.lineTo(220,-47);g.lineTo(79,-47);g.fill();
    g.fillRect(-44,79,88,26);
    g.strokeStyle='#d1b174a8';g.lineWidth=1;g.strokeRect(-44,79,88,26);
    g.fillStyle='#f4db9f';g.textAlign='center';g.font='bold 20px "SF Title", "Microsoft YaHei",sans-serif';
    g.fillText(info.title ?? '照夜地宫',154,-56,125);
    g.font='20px "SF Number",sans-serif';
    g.fillText(Math.floor(run.time/60)+' : '+String(Math.floor(run.time%60)).padStart(2,'0'),0,99,82);
    if(signal){
      const tint=reading==='danger'?'#ff9877':reading==='safe'||reading==='past'?'#8effde':signal.active?'#78f9cc':'#ffbd63';
      g.font='bold 17px "Microsoft YaHei",sans-serif';
      const w=Math.min(344,g.measureText(signal.label).width+54);
      g.save();g.translate(-85,110);
      const grad=g.createLinearGradient(0,0,w,0);
      grad.addColorStop(0,'rgba(6,9,18,.94)');grad.addColorStop(.84,'rgba(6,9,18,.81)');grad.addColorStop(1,'rgba(6,9,18,0)');
      g.fillStyle=grad;g.fillRect(0,0,w,31);
      g.fillStyle=tint;g.fillRect(0,0,2,31);
      if(signal.progress>0)g.fillRect(0,30,(w-13)*signal.progress,2);
      g.textAlign='left';g.fillStyle=reading||signal.active?tint:'#ffe5b8';
      g.fillText(signal.label,34,21.5,w-47);
      g.translate(18,15.5);circle(8);g.strokeStyle=tint;g.lineWidth=1.5;g.stroke();
      if(reading==='danger'){
        g.lineWidth=2.5;g.beginPath();g.moveTo(0,-5);g.lineTo(0,1);g.stroke();g.fillRect(-1.2,3,2.4,2.4);
      }else if(reading==='safe'||reading==='past'){
        g.lineWidth=2;g.beginPath();g.moveTo(-4,0);g.lineTo(-1,3);g.lineTo(5,-3);g.stroke();
      }else{g.rotate(Math.PI/4);g.fillStyle=tint;g.fillRect(-3,-3,6,6);}
      g.restore();
    }
  }
}
