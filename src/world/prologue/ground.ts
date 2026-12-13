import * as T from 'three';
import type { Hall } from './palace';
import { levelAt } from './levels';

/** 高台的台面和台脚取不同地面高度。四分之一米一个样本，平台边缘不跨层插值。 */
export function heightPaint(room:Hall) {
  const w=room.w*4,h=room.d*4,texels=new Uint8Array(w*h);
  for(const a of room.tiers) {
    const l=(a.x-a.w/2+room.w/2)*4,n=(a.z-a.d/2+room.d/2)*4;
    for(let i=l;i<l+4*a.w;i++)for(let j=n;j<n+4*a.d;j++){
      texels[j*w+i]=Math.round(80*levelAt(a,(i+.5)/4-room.w/2,(j+.5)/4-room.d/2));
    }
  }
  const tex=new T.DataTexture(texels,w,h,T.RedFormat);
  tex.name=room.name+' · 脚下高差';
  tex.needsUpdate=true;
  return tex;
}

/** 每间房一张俯视的光影图。RGB 是纸灯、玉光落在地上的漫反射，A 是墙脚、器物底部的遮蔽。
 * 以米为单位打椭圆笔触，出图后由地板材质采样，不给每件道具各画一张透明投影。 */
export class GroundPaint {
  private readonly size: number;
  private readonly data: Uint8Array;
  constructor(private readonly room: Hall) {
    this.size = room.w > 40 ? 384 : 256;
    this.data = new Uint8Array(this.size * this.size * 4);
    for (let i=3; i<this.data.length; i+=4) this.data[i]=255;
  }

  dab(x:number,z:number,rx:number,rz:number,angle:number,opacity:number,light?:number) {
    const {w,d}=this.room, n=this.size, c=Math.cos(angle), s=Math.sin(angle);
    const dx=Math.abs(rx*c)+Math.abs(rz*s), dz=Math.abs(rx*s)+Math.abs(rz*c);
    const left=Math.max(0,Math.floor(((x-dx)/w+.5)*n)), right=Math.min(n,Math.ceil(((x+dx)/w+.5)*n));
    const start=Math.max(0,Math.floor(((z-dz)/d+.5)*n)), stop=Math.min(n,Math.ceil(((z+dz)/d+.5)*n));
    for(let j=start;j<stop;j++) {
      const v=((j+.5)/n-.5)*d-z;
      for(let i=left;i<right;i++) {
        const u=((i+.5)/n-.5)*w-x;
        const r2=((u*c-v*s)/rx)**2+((u*s+v*c)/rz)**2;
        if(r2>=1) continue;
        const a=opacity*(1-r2)**2, k=4*(i+j*n);
        if(light===undefined) this.data[k+3]=Math.max(45,this.data[k+3]*(1-a));
        else for(let b=0;b<3;b++) this.data[k+b]=Math.min(255,this.data[k+b]+a*((light>>(16-b*8))&255));
      }
    }
  }

  texture() {
    const texture=new T.DataTexture(this.data,this.size,this.size,T.RGBAFormat);
    texture.magFilter=texture.minFilter=T.LinearFilter;
    texture.name='照夜 · '+this.room.name+' · 地表光影';
    texture.needsUpdate=true;
    return texture;
  }
}
