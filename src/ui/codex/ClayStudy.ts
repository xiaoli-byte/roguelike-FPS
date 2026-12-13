import * as T from 'three';
import { AssetLibrary } from '../../assets/AssetLibrary';
import type { GameContext } from '../../core/types';
import { type ClayKind, type ClayRig } from '../../enemies/palace/ClayBody';
import { equip } from '../../enemies/palace/Regalia';
import { btn } from '../screens/ScreenKit';
import { el, show, text } from '../toolkit/el';
import { UIFontRole } from '../toolkit/UIFonts';
import type { CodexThumbs } from './CodexThumbs';
import { bindGalleryBody, lightGallery, previewMove, replayLength, viewAngle } from './ClayGallery';

/** 只在打开已收录陶俑的近看页时创建。用图鉴现有离屏目标，静止时无需逐帧读回。 */
export class ClayStudy {
  private readonly scene=new T.Scene();
  private readonly camera=new T.OrthographicCamera(-1.31,1.31,1.31,-1.31,.1,16);
  private readonly canvas=document.createElement('canvas');
  private readonly panel:HTMLDivElement;
  private readonly title:HTMLDivElement;
  private readonly lore:HTMLDivElement;
  private readonly play:HTMLButtonElement;
  private item?:{kind:ClayKind,rig:ClayRig,release?:()=>void};
  private yaw=0;
  private tilt=.215;
  private dirty=false;
  private pointer=-1;
  private fromX=0;
  private fromY=0;
  private start=-Infinity;
  private last=-Infinity;

  constructor(ctx:GameContext,host:HTMLElement,private readonly thumbs:CodexThumbs,back:()=>void) {
    lightGallery(this.scene);
    const root=this.panel=el('sf-clay',host);
    show(root,false);
    const mount=el('sf-clay__mount',root);
    this.canvas.setAttribute('aria-label','拖动旋转陶俑');
    mount.append(this.canvas);
    const copy=el('sf-clay__copy',root);
    text('sf-clay__brow',copy,'照夜地宫　／　守陵俑');
    this.title=text('sf-clay__title',copy,'',UIFontRole.Title);
    this.lore=text('sf-clay__lore',copy,'',UIFontRole.Body,true);
    const bar=el('sf-clay__bar',copy);
    this.play=btn(ctx,'演示招式','sf-btn--primary',bar,()=>this.replay());
    btn(ctx,'返回图鉴','',bar,back);
    text('sf-clay__hint',copy,'拖动或方向键旋转　　空格演示　　Esc 返回');
    const c=this.canvas;
    c.onpointerdown=e=>{
      if(!e.isPrimary||e.button!==0)return;
      this.pointer=e.pointerId;
      this.fromX=e.clientX;this.fromY=e.clientY;
      c.setPointerCapture(e.pointerId);
      e.preventDefault();
    };
    c.onpointermove=e=>{
      if(e.pointerId!==this.pointer)return;
      const unit=1/Math.max(1,c.getBoundingClientRect().width);
      this.rotate(6.28*(e.clientX-this.fromX)*unit,2.4*(e.clientY-this.fromY)*unit);
      this.fromX=e.clientX;this.fromY=e.clientY;
    };
    c.onlostpointercapture=()=>{this.pointer=-1;};
    c.ondblclick=()=>{if(this.item)this.reset(this.item.kind);};
  }

  get active(){return !!this.item;}

  open(kind:ClayKind,name:string,note:string) {
    this.close();
    const rig=equip(kind);
    this.item={kind,rig,release:bindGalleryBody(rig,kind)};
    if(!this.item.release)void AssetLibrary.ensureBound('enemy',[kind]).then(()=>{
      if(this.item?.rig!==rig)return;
      this.item.release=bindGalleryBody(rig,kind);
      this.dirty=true;
    });
    this.scene.add(rig.root);
    this.title.textContent=name;
    this.lore.textContent=note;
    this.reset(kind);
    show(this.panel,true);
    this.tick();
    this.play.focus({preventScroll:true});
  }

  private reset(kind:ClayKind){
    this.yaw=viewAngle[kind];
    this.tilt=.215;
    // 紫冠朝脑后伸出，略俯视时比正视图更高。为整圈旋转留够画幅。
    this.camera.zoom=kind==='clay_archer'?.83:kind==='clay_guard'?.90:.96;
    this.camera.updateProjectionMatrix();
    this.dirty=true;
  }

  rotate(dx:number,dy:number) {
    this.yaw+=dx;
    this.tilt=T.MathUtils.clamp(this.tilt+dy,-.085,.59);
    this.dirty=true;
  }

  replay() {
    this.start=performance.now()*.001;
    this.dirty=true;
  }

  tick() {
    if(!this.item)return;
    const now=performance.now()*.001,t=now-this.start;
    if(!this.dirty&&(this.start===-Infinity||now-this.last<1/30))return;
    const {kind,rig}=this.item;
    this.last=now;
    this.dirty=false;
    if(t>=replayLength)this.start=-Infinity;
    previewMove(rig,kind,t>=replayLength?0:t);
    rig.root.rotation.y=this.yaw;
    const center=kind==='clay_archer'?1.255:kind==='clay_guard'?1.16:1.09;
    this.camera.position.set(0,center+6*Math.sin(this.tilt),6*Math.cos(this.tilt));
    this.camera.lookAt(0,center,0);
    this.thumbs.draw(this.scene,this.camera,this.canvas,true);
  }

  close() {
    if(!this.item)return;
    if(this.pointer>=0&&this.canvas.hasPointerCapture(this.pointer))this.canvas.releasePointerCapture(this.pointer);
    this.pointer=-1;
    this.start=-Infinity;
    this.scene.remove(this.item.rig.root);
    this.item.release?.();
    this.item=undefined;
    show(this.panel,false);
  }
}
