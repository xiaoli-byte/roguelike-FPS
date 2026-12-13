import { Vector3, type Object3D } from 'three';
import type { GameContext, Interactable } from '../../core/types';
import type { StaticBox } from '../Collision';
import type { Hall } from './palace';
import { rod } from './craft';
import { Stone, tau, type Point } from './stone';

const slabs=8;
const faceName='裂隙封石';
const rim=(i:number):Point=>[2.58*Math.cos(i*tau/slabs),2.58*Math.sin(i*tau/slabs),.39];
function split(i:number):Point[]{
  const [x,y]=rim(i);
  return [[-.27,-.21,.41],[.32*x-.24,.49*y,.453],[.77*x+.17,.64*y-.08,.411],[x,y,.39]];
}

/** 入墙石分八片，各片共用折线边。裂纹沿破面发光，击碎后才露出后面的封泥。 */
export function fractureArt(b:Stone){
  const wall=-b.room.w/2+.071;
  for(let i=0;i<slabs;i++){
    b.part(faceName+i,()=>b.at(wall,2.376,1,tau/4,()=>{
      const left=split(i),right=split((i+1)%slabs),stone=i%3===0?b.edge:b.wall;
      for(let j=0;j<3;j++){
        const a=left[j],c=left[j+1],d=right[j+1],e=right[j];
        b.face(stone,[a,c,d],1.18-j*.11);
        if(j)b.face(stone,[d,e,a],1.08-j*.14);
        const from:Point=[a[0],a[1],a[2]+.043],to:Point=[c[0],c[1],c[2]+.043];
        b.fissure(()=>{
          rod(b,from,to,.069-j*.013,0x66287d,.054-j*.012,5);
          rod(b,[a[0],a[1],a[2]+.088],[c[0],c[1],c[2]+.088],.031-j*.007,0xe2b3ff,.025-j*.009,5);
          if(j===1&&i%2===0)rod(b,to,[c[0]*.92+.3,c[1]-.39,.459],.03,0xb874ff,.003,4);
        });
      }
      b.face(stone,[left[3],[left[3][0],left[3][1],.15],[right[3][0],right[3][1],.15],right[3]],.65);
    }));
  }
}
export class Fracture {
  readonly item:Interactable;
  readonly plates:Object3D[];
  private readonly off:()=>void;
  private plug?:StaticBox;
  private elapsed=0;
  broken=false;

  constructor(private ctx:GameContext,h:Hall,mesh:Object3D){
    const x=h.x-h.w/2,z=h.z+1;
    this.plates=Array.from({length:slabs},(_,i)=>mesh.getObjectByName(faceName+i)!);
    const plug=this.plug=ctx.world.addBox(x+.02,.04,z-2.31,x+.61,4.74,z+2.31,faceName);
    plug.onHit=()=>this.breakOpen();
    this.item={position:new Vector3(x+.69,1.71,z),radius:2.74,enabled:false,
      prompt:()=>({title:'紫光石缝',subtitle:'击碎封石，探一探墙后',color:'#e3aeff'}),
      onInteract:()=>{if(this.item.enabled&&ctx.player.position.distanceTo(this.item.position)<3.6)this.breakOpen();}};
    this.off=ctx.interact.add(this.item);
  }
  private breakOpen(){
    const {ctx}=this;
    if(!this.plug||this.broken||ctx.game.state!=='playing'||!ctx.player.alive)return;
    this.broken=true;
    this.item.enabled=false;
    this.removePlug();
    ctx.audio.play('explosion',{position:this.item.position,pitch:.73,volume:.56});
    ctx.fx.burst(this.item.position,0xd28afe,31,5,.77,.11,-4);
    ctx.fx.ring(this.item.position,2.8,0xa953ff,.47);
    ctx.ui.toast(ctx.stage.exploration?.encounters?.[0]?.phase==='cleared'?'封石已碎 · 发现秘室':'发现秘室 · 清除前厅守卫后可进入','#ebbdff');
  }
  update(dt:number,enabled:boolean){
    this.item.enabled=enabled&&!this.broken;
    if(!this.broken||this.elapsed>=.63)return;
    this.elapsed+=dt;
    const t=Math.min(1,this.elapsed/.63);
    this.plates.forEach((part,i)=>{
      const a=(i+.5)*tau/slabs;
      part.position.set(t*(.88+.22*(i%3)),1.24*t*Math.sin(a)-3*t*t,-t*Math.cos(a));
      part.visible=t<.91;
    });
  }
  private removePlug(){
    if(this.plug){
      this.plug.onHit=undefined;
      this.ctx.world.remove(this.plug);
      this.plug=undefined;
    }
  }
  dispose(){this.removePlug();this.off();}
}
