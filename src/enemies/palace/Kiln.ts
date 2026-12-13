import * as T from 'three';

export type Pt = [number, number, number];
type Band = [y:number, width:number, depth:number, z?:number, x?:number];
const TAU = Math.PI*2;
const base = new T.MeshStandardMaterial({vertexColors:true,roughness:1,flatShading:true});
const light = new T.MeshBasicMaterial({vertexColors:true,toneMapped:false});
const geometry = new Map<string,T.BufferGeometry>();
const scratch = new T.Color();
const v = new T.Vector3(), up = new T.Vector3(), right = new T.Vector3();

/** 沿 +Y 排截面，正面朝 +Z。关节内部的色块、刻痕和反向描边合成一个 draw call。 */
export class Kiln {
  private readonly pts:number[] = [];
  private readonly hues:number[] = [];
  private readonly indices:number[] = [];
  private readonly contours:number[] = [];

  private vertex([x,y,z]:Pt, color:number, shade=1) {
    this.pts.push(x,y,z);
    scratch.setHex(color).multiplyScalar(shade);
    this.hues.push(scratch.r,scratch.g,scratch.b);
    return this.pts.length/3-1;
  }

  private cap(start:number,n:number,reverse:boolean) {
    for(let i=1;i<n-1;i++)this.indices.push(start,start+i+Number(reverse),start+i+Number(!reverse));
  }

  /** 一组封闭截面，可用不同高度的点做斜切口。每圈按从上方看逆时针排列。 */
  loft(color:number,rows:Pt[][],outline=false) {
    const n=rows[0].length, start=this.pts.length/3, begin=this.indices.length;
    for(let row=0;row<rows.length;row++){
      const shade=row===0?.73:row===rows.length-1?1.1:1;
      for(const p of rows[row])this.vertex(p,color,shade);
      if(!row)continue;
      const a=start+(row-1)*n,b=a+n;
      for(let i=0;i<n;i++){
        const j=(i+1)%n;
        this.indices.push(a+i,a+j,b+j,a+i,b+j,b+i);
      }
    }
    this.cap(start,n,true);
    this.cap(start+(rows.length-1)*n,n,false);
    if(outline)this.contours.push(...this.indices.slice(begin));
  }

  turn(color:number,rows:Band[],n=6,boxiness=.65,outline=false) {
    this.loft(color,rows.map(([y,w,d,z=0,x=0])=>{
      const ring:Pt[]=[];
      for(let i=0;i<n;i++){
        const a=TAU*(i+.5)/n, u=Math.sin(a), h=Math.cos(a);
        ring.push([x+w*Math.sign(u)*Math.abs(u)**boxiness,y,z+d*Math.sign(h)*Math.abs(h)**boxiness]);
      }
      return ring;
    }),outline);
  }

  bar(color:number,a:Pt,b:Pt,r:number,tip=r,n=4,outline=false) {
    v.set(b[0]-a[0],b[1]-a[1],b[2]-a[2]).normalize();
    if(Math.abs(v.z)>.96)right.set(0,1,0);else right.set(0,0,1);
    right.cross(v).normalize();
    up.crossVectors(v,right);
    this.loft(color,[a,b].map((p,k)=>{
      const ring:Pt[]=[],radius=k?tip:r;
      for(let i=0;i<n;i++){
        const t=(i+.5)*TAU/n,x=Math.cos(t)*radius,y=Math.sin(t)*radius;
        ring.push([p[0]+right.x*x+up.x*y,p[1]+right.y*x+up.y*y,p[2]+right.z*x+up.z*y]);
      }
      return ring;
    }),outline);
  }

  /** 在现有面上落釉，自动翻转镜像后的绕序。用于眼缝、襟片与裂纹。 */
  paint(color:number,points:Pt[],mirror=1) {
    const start=this.pts.length/3;
    let area=0;
    for(let i=0;i<points.length;i++){
      const [x,y,z]=points[i], [u,w]=points[(i+1)%points.length];
      area+=x*w-y*u;
      this.vertex([x*mirror,y,z],color);
    }
    this.cap(start,points.length,area*mirror<0);
  }

  /** 只给影响剪影的大块实体加薄墨边。先用共享顶点的法线向外扩壳，再把壳的绕序反转。 */
  finish() {
    const g=new T.BufferGeometry();
    if(this.contours.length){
      g.setAttribute('position',new T.Float32BufferAttribute(this.pts,3));
      g.setIndex(this.contours);
      g.computeVertexNormals();
      const normals=g.getAttribute('normal'), outer=new Map<number,number>();
      for(let i=this.contours.length-1;i>=0;i--){
        const j=this.contours[i];
        let index=outer.get(j);
        if(index===undefined){
          v.fromBufferAttribute(normals,j).multiplyScalar(.009);
          index=this.vertex([this.pts[3*j]+v.x,this.pts[3*j+1]+v.y,this.pts[3*j+2]+v.z],0x1c1426);
          outer.set(j,index);
        }
        this.indices.push(index);
      }
    }
    g.setAttribute('position',new T.Float32BufferAttribute(this.pts,3));
    g.setAttribute('color',new T.Float32BufferAttribute(this.hues,3));
    g.setIndex(this.indices);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

export function cast(parent:T.Object3D,key:string,draw:(k:Kiln)=>void,lit=false) {
  let geo=geometry.get(key);
  if(!geo){
    const k=new Kiln();
    draw(k);
    geo=k.finish();
    geometry.set(key,geo);
  }
  const mesh=new T.Mesh(geo,lit?light:base);
  mesh.name=key;
  parent.add(mesh);
  return mesh;
}
/** 釉光在面前的小平面内衰减，深度测试仍有效，隔着墙或从后脑不会看见。 */
const haze=new T.PlaneGeometry(1,1);
const luminous=new Map<number,T.MeshBasicMaterial>();
function falloff(){
  const side=32, pixels=new Uint8Array(side*side*4);
  for(let i=0;i<side*side;i++){
    const x=(i%side+.5)/side-.5,y=(Math.floor(i/side)+.5)/side-.5;
    const a=Math.max(0,1-Math.sqrt(x*x+y*y)*2);
    pixels.set([255,255,255,Math.round(220*a*a)],i*4);
  }
  const tex=new T.DataTexture(pixels,side,side);
  tex.minFilter=tex.magFilter=T.LinearFilter;
  tex.needsUpdate=true;
  return tex;
}
const radial=falloff();
export function halo(parent:T.Object3D,color:number,x:number,y:number,z:number,w:number,h:number) {
  let mat=luminous.get(color);
  if(!mat){
    mat=new T.MeshBasicMaterial({map:radial,color,transparent:true,depthWrite:false,
      blending:T.AdditiveBlending,toneMapped:false});
    luminous.set(color,mat);
  }
  const shine=new T.Mesh(haze,mat);
  shine.name='clay-halo';
  shine.position.set(x,y,z);
  shine.scale.set(w,h,1);
  parent.add(shine);
  return shine;
}
