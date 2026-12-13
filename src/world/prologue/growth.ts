import { Stone, tau, type Point } from './stone';
import { rod, sides } from './craft';

type Foliage=[number,number,number];
const leaves:Record<string,Foliage>={
  spring:[0x123052,0x186184,0x40a6af],
  night:[0x171f38,0x263759,0x486583],
  jade:[0x0d2820,0x206044,0x65985a],
  amber:[0x392126,0x8f4126,0xc48a3d],
  sand:[0x915032,0xc7853d,0xffce69],
};

export function grass(b:Stone,x:number,y:number,z:number,scale:number,palette=b.room.light as string,n=9) {
  const colors=leaves[palette]??leaves.night;
  for(let i=0;i<n;i++){
    const a=tau*i/n+b.random()*.58, u=Math.cos(a),v=Math.sin(a);
    const d=scale*(.27+.64*b.random()),h=scale*(.58+b.random()*.8)-.45*d,w=scale*(.055+b.random()*.08);
    const color=colors[i%3];
    const root:Point=[x+d*.18*u,y-.03,z+d*.18*v],tip:Point=[x+d*u,y+h,z+d*v];
    const l:Point=[x+d*.4*u+w*v,y+h*.58,z+d*.4*v-w*u];
    const r:Point=[x+d*.4*u-w*v,y+h*.58,z+d*.4*v+w*u];
    b.face(color,[root,l,tip],.92,false,[0,.11,.43]);
    b.face(color,[root,tip,r],.71,false,[0,.43,.11]);
  }
  b.shade(x,z,.92*scale,.84*scale,.48);
}

/** 一条藤的叶片共享茎的折线。藤尖和老根的间距不同。 */
export function vine(b:Stone,x:number,y:number,z:number,length:number,palette:string,swing=.34) {
  const colors=leaves[palette]??leaves.night;
  let p:Point=[x,y,z];
  const n=Math.ceil(length/.42);
  const phase=b.random()*tau;
  for(let i=1;i<=n;i++) {
    const a=i/n,k=1-.62*a;
    const q:Point=[x+swing*Math.sin(i*.61+phase)*a,y-length*a,z+Math.sin(i*.66)*.13];
    rod(b,p,q,.043*k,colors[0],.035*k,4);
    const s=i%2?1:-1,w=(.27+b.random()*.42)*k;
    const tip:Point=[q[0]+s*w,q[1]-.45*w,q[2]+.15];
    const mid:Point=[q[0]+.51*s*w,q[1]-.22*w,q[2]+.23];
    b.face(colors[i%2+1],[p,tip,mid,q],.85,false,[0,.52,.24,0]);
    b.face(colors[1],[q,mid,tip,[q[0]+s*.55*w,q[1]-.79*w,q[2]+.12]],.85,false,[0,.24,.52,.3]);
    p=q;
  }
}

export function druse(b:Stone,x:number,y:number,z:number,size:number,green=false,n=5) {
  const base=green?0x153b34:0x192e60;
  b.shade(x,z,size,size,.69);
  for(let i=0;i<n;i++){
    const theta=tau*i/n, r=i===0?0:b.random()*.45*size;
    const h=i===0?size:size*(.26+.47*b.random()),width=.095*h+.045*size;
    const lean=i===0?.18:.24+b.random()*.58;
    b.at(x+r*Math.cos(theta),y-.087,z-r*Math.sin(theta),theta,()=>{
      const color=green?0x20836b:0x276db6;
      const gleam=green?0x71ffd3:0x8be9ff;
      const edge=(j:number,top:boolean):Point=>{
        const a=tau*j/6;
        return [(top?lean*h:0)+width*Math.cos(a),top?h*(.76+.084*Math.sin(a)):0,width*Math.sin(a)];
      };
      const tip:Point=[lean*h*.93,h,0];
      for(let j=0;j<6;j++){
        const l=edge(j,false),u=edge(j,true),m=edge(j+1,true),k=edge(j+1,false);
        b.face(j%2?color:base,[l,u,m,k],.73+b.random()*.36);
        b.face(j%3===1?gleam:color,[u,tip,m],.9+b.random()*.22,j===1);
        if(j===2||j===5){
          const f=(a:number,v:number):Point=>[l[0]*(1-a)+a*u[0]+width*.025*Math.cos(tau*j/6)+v,
            u[1]*a,l[2]+width*.052*Math.sin(tau*j/6)];
          b.face(gleam,[f(.26,0),f(.84,0),f(.68,width*.16)],.92,true);
        }
      }
    });
  }
}

/** 水边的扇菌只生在岩面，底座必须插进岩石里。 */
export function shelf(b:Stone,x:number,y:number,z:number,s:number) {
  b.at(x,y,z,0,()=>{
    for(const k of [-1,0,1]){
      const u=k*.32,v=-Math.abs(k)*.24;
      b.vessel(u,v,0,[[0,.075],[.27,.059,.14],[.38,.034,.18]],0x3a688f,6);
      b.vessel(u+.15,v+.26,.03,[[0,.114],[.066,.304],[.11,.29]],0x73eaf6,9,true);
      b.vessel(u+.15,v+.36,.03,[[0,.31],[.077,.261],[.162,.053]],0x1469a2,9);
    }
  },s);
}

/** 从洞壁伸出的老根，近端分叉，根须伸向水汽。让出渡船、码头和洞门的剪影。 */
export function roots(b:Stone) {
  const wood=0x171932;
  const bough=(points:Point[],r:number)=>{
    for(let i=1;i<points.length;i++){
      const f=(i-1)/(points.length-1),k=i/(points.length-1);
      rod(b,points[i-1],points[i],r*(1.08-f),wood,r*(1.08-k),7);
      if(i<points.length-2){
        const [x,y,z]=points[i];
        const q:Point=[x+.62,y+.63,z-.93];
        rod(b,points[i],q,r*.23,wood,.05);
        grass(b,...q,.66,'spring',7);
      }
    }
  };
  bough([[-18,3,1],[-13.1,5.7,1.4],[-10.3,6.9,.2],[-5.67,7.43,-1.5],[-3.2,8.77,-2.4],[1,9.75,-4],[3.5,11.96,-4.5]],1.3);
  bough([[-14.2,4.3,1],[-12,3.5,-1],[-9.8,2.3,-4.35],[-9.15,2.08,-6.77],[-6.05,1.2,-7.26],[-4.51,-.48,-7.3]],.83);
  bough([[-10.3,6.9,.2],[-9.33,5.66,-2.5],[-6.62,4.83,-4],[-5.67,4.94,-6.1],[-3.48,6.8,-9]],.55);
  bough([[17,1.3,-5],[13.6,4.96,-6],[11.4,5.14,-9],[9.14,5.42,-10.3],[6.4,6.3,-12],[3.07,8.6,-14]],1.17);
  for(const i of [1,3,4,11,13]) {
    const x=-11+i*.47,z=.48-.245*i;
    vine(b,x,6.83+Math.max(0,i-9)*.276,z,1.16+b.random()*2.61,'spring');
  }
  for(const s of sides)for(let i=0;i<11;i++){
    const z=-14+i*2.76,x=s*(12.6+b.random()*1.89)+(s>0&&Math.abs(z)<11.8?3.83:0);
    b.rock(x,-.8,z,4,1.55+b.random()*3.23,4.3,b.wall,s*.5);
    if(i===1||i===8)druse(b,x-s*1.83,.06,z,.85+b.random()*1.4,false,4);
    if(i%3===0)grass(b,x-s*2.18,.02,z+1.04,.72+b.random()*.43,'spring',9);
    if(i%4===0)shelf(b,x-s*1.56,.65+b.random(),z+.96,.75+b.random()*.4);
    const dx=x-s*b.random()*4,h=1.1+b.random()*6.1;
    b.vessel(dx,16.6-h,z,[[0,.004],[h*.42,.44],[h,1.4]],b.edge,5);
  }
}
