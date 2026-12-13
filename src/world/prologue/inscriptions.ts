import * as T from 'three';
import { fontStack, UIFontRole, warmup } from '../../ui/toolkit/UIFonts';
import type { Point } from './stone';

/** 匾额、残碑和卷宗共用每室一张字图。字的四角跟随器物的局部变换，背面不透出反字。 */
export class Inscriptions {
  private readonly glyphs=new Map<string,number>();
  private readonly vertices:number[]=[];
  private readonly cells:number[]=[];
  private readonly colors:number[]=[];

  write(text:string,x:number,y:number,z:number,size:number,ink:number,vertical:boolean,
    local:(x:number,y:number,z:number)=>Point) {
    const chars=Array.from(text),r=size*.5,c=new T.Color(ink);
    chars.forEach((char,i)=>{
      const d=(i-(chars.length-1)*.5)*size*.959;
      const u=vertical?x:x+d,v=vertical?y-d:y;
      let code=this.glyphs.get(char);
      if(code===undefined){code=this.glyphs.size;this.glyphs.set(char,code);}
      const corners=[local(u-r,v-r,z),local(u+r,v-r,z),local(u+r,v+r,z),local(u-r,v+r,z)];
      for(const k of [0,1,2,0,2,3]){
        this.vertices.push(...corners[k]);
        this.cells.push(code%8+(k===1||k===2?.975:.025),Math.floor(code/8)+(k<2?.975:.025));
        this.colors.push(c.r,c.g,c.b);
      }
    });
  }
  attach(parent:T.Mesh) {
    if(typeof document==='undefined'||!this.glyphs.size)return;
    const canvas=document.createElement('canvas'),cell=80,rows=Math.ceil(this.glyphs.size/8);
    canvas.width=cell*8;canvas.height=rows*cell;
    const ctx=canvas.getContext('2d');
    if(!ctx)return;
    const tex=new T.CanvasTexture(canvas);
    tex.anisotropy=4;
    tex.name='照夜 · '+parent.name+' · 题记';
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(this.vertices,3));
    geo.setAttribute('color',new T.Float32BufferAttribute(this.colors,3));
    geo.setAttribute('uv',new T.Float32BufferAttribute(this.cells.map((v,i)=>i%2?1-v/rows:v/8),2));
    const mat=new T.MeshBasicMaterial({map:tex,toneMapped:false,vertexColors:true,alphaTest:.085,
      transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1});
    const mesh=new T.Mesh(geo,mat);
    mesh.name=tex.name;parent.add(mesh);
    let alive=true;
    mat.addEventListener('dispose',()=>{alive=false;tex.dispose();});
    const draw=()=>{
      if(!alive)return;
      ctx.clearRect(0,0,canvas.width,canvas.height);
      ctx.font='64px '+fontStack(UIFontRole.Title);
      ctx.textAlign='center';ctx.textBaseline='middle';
      ctx.fillStyle=ctx.strokeStyle='#fff';
      ctx.lineWidth=1.65;
      this.glyphs.forEach((n,char)=>{
        const x=(n%8+.5)*cell,y=(Math.floor(n/8)+.507)*cell;
        ctx.strokeText(char,x,y);
        ctx.fillText(char,x,y);
      });
      tex.needsUpdate=true;
    };
    draw();
    if(document.fonts)void warmup([...this.glyphs.keys()].join(''),UIFontRole.Title).then(draw);
  }
}
