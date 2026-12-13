import { Stone, tau, type Point } from './stone';

export const brass=0xb5793b, gild=0xf0be69, metal=0x695046, iron=0x29293a, patina=0x33615e;
export const timber=0x623735, bark=0x382432, cedar=0x9d5640, vermilion=0xba3930, wine=0x702331;
export const silk=0xe3bf87, ivory=0xffe6ac, ember=0xff9c43;
export const sides=[-1,1] as const;

export function lerp(a:Point,b:Point,t:number):Point {
  return [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t];
}

/** 圆木、绳股、枝干。用任意方向的正交截面连接两端，可以逐段收尖。 */
export function rod(b:Stone,a:Point,c:Point,r:number,color:number,tip=r,n=6,glow=false) {
  let x=c[0]-a[0],y=c[1]-a[1],z=c[2]-a[2];
  const length=Math.hypot(x,y,z);
  if(length<.0001) return;
  x/=length;y/=length;z/=length;
  const k=Math.hypot(x,z),u=k<.001?1:z/k,v=k<.001?0:-x/k;
  const px=y*v,py=z*u-x*v,pz=-y*u;
  const ring=(p:Point,radius:number)=>Array.from({length:n},(_,j):Point=>{
    const t=tau*j/n,h=Math.cos(t)*radius,f=Math.sin(t)*radius;
    return [p[0]+h*u+f*px,p[1]+f*py,p[2]+h*v+f*pz];
  });
  b.loft(color,[ring(a,r),ring(c,Math.max(tip,.001))],glow);
}

/** 矩形的斜撑、横梁。height 沿上方，width 沿垂直于梁的横向。 */
export function beam(b:Stone,a:Point,c:Point,width:number,height:number,color:number,bevel=0) {
  const x=c[0]-a[0],y=c[1]-a[1],z=c[2]-a[2],len=Math.hypot(x,y,z);
  if(len<.0001) return;
  const [mx,my,mz]=lerp(a,c,.5);
  b.at(mx,my,mz,Math.atan2(x,z),()=>b.block(0,-height/2,0,width,height,len,color,bevel),1,0,-Math.asin(y/len));
}

/** 嵌片或空心圆环，位于 XY 平面，正面朝 +Z，可截取任意一段。 */
export function arc(b:Stone,x:number,y:number,z:number,outer:number,inner:number,depth:number,color:number,
                    segments=20,start=0,end=tau,glow=false) {
  const point=(r:number,t:number,d:number):Point=>[x+r*Math.cos(t),y+r*Math.sin(t),z+d];
  let a=point(outer,start,0),c=point(inner,start,0),p=point(outer,start,depth),q=point(inner,start,depth);
  if(end-start<tau-.001) b.face(color,[a,p,q,c],.76,glow);
  for(let i=1;i<=segments;i++) {
    const t=start+(end-start)*i/segments;
    const f=point(outer,t,0),g=point(inner,t,0),m=point(outer,t,depth),n=point(inner,t,depth);
    b.face(color,[p,m,n,q],1,glow);
    if(depth>.001){
      b.face(color,[c,g,f,a],.81,glow);
      b.face(color,[a,f,m,p],.79,glow);
      b.face(color,[c,q,n,g],.72,glow);
    }
    a=f;c=g;p=m;q=n;
  }
  if(end-start<tau-.001) b.face(color,[a,c,q,p],.76,glow);
}

export function disc(b:Stone,x:number,y:number,z:number,r:number,color:number,n=12,glow=false) {
  b.face(color,Array.from({length:n},(_,i):Point=>[x+r*Math.cos(tau*i/n),y+r*Math.sin(tau*i/n),z]),1,glow);
}

export function stud(b:Stone,x:number,y:number,z:number,r:number,color=brass) {
  rod(b,[x,y,z],[x,y,z+r*.55],r,color,r*.74,6);
}

export function cordPoint(a:Point,c:Point,sag:number,f:number):Point {
  const p=lerp(a,c,f);
  p[1]-=4*sag*f*(1-f);
  return p;
}

export function cable(b:Stone,a:Point,c:Point,sag:number,r=.038,col=timber,n=10) {
  let last=a;
  for(let i=1;i<=n;i++){
    const next=cordPoint(a,c,sag,i/n);
    rod(b,last,next,r,col,r,5);
    last=next;
  }
}

/** 椭圆链环逐节换向，首尾落在指定挂点。 */
export function chain(b:Stone,a:Point,c:Point,gauge=.115,sag=0,col=metal) {
  const length=Math.hypot(c[0]-a[0],c[1]-a[1],c[2]-a[2]);
  const n=Math.max(1,Math.round(Math.hypot(length,sag*2)/(gauge*3.2)));
  let start=a;
  for(let i=0;i<n;i++) {
    const end=cordPoint(a,c,sag,(i+1)/n),mid=lerp(start,end,.5);
    const x=end[0]-start[0],y=end[1]-start[1],z=end[2]-start[2],l=Math.hypot(x,y,z);
    const yaw=Math.atan2(x,z);
    b.at(...mid,yaw,()=>{
      // 局部 Y 轴沿链的走向，扁环用内外两圈八边形构成。
      b.at(0,0,0,i%2?.97:-.6,()=>{
        const loop=(u:number,d:number)=>Array.from({length:8},(_,k):Point=>{
          const turn=tau*(k+.5)/8;
          return [gauge*u*Math.cos(turn),l*.74*u*Math.sin(turn),gauge*d];
        });
        const o=loop(1,.22),s=loop(.56,.22),t=loop(1,-.22),v=loop(.56,-.22);
        for(let j=0;j<8;j++) {
          const k=(j+1)%8;
          b.face(col,[o[j],o[k],s[k],s[j]],1.18);
          b.face(col,[t[k],t[j],v[j],v[k]],.85);
          b.face(col,[t[j],t[k],o[k],o[j]],.99);
          b.face(col,[v[j],s[j],s[k],v[k]],.62);
        }
      });
    },1,0,Math.atan2(Math.hypot(x,z),y));
    start=end;
  }
}

export function diamond(b:Stone,x:number,y:number,z:number,w:number,h:number,col:number,glow=false) {
  b.face(col,[[x-w,y,z],[x,y-h,z],[x+w,y,z],[x,y+h,z]],1,glow);
}

/** 朱绳与双套结出现在渡船、失落的灯和将军的信物上。 */
export function knot(b:Stone,x:number,y:number,z:number,s=1) {
  b.at(x,y,z,0,()=>{
    for(const v of sides) {
      arc(b,v*.103,0,.012,.113,.07,.049,vermilion,10);
      rod(b,[0,-.03,.035],[v*.061,-.22,.05],.021,vermilion);
      b.vessel(v*.061,-.56,.05,[[0,.061],[.28,.032],[.33,.048]],0xe34929,6);
      b.vessel(v*.061,-.295,.05,[[0,.046],[.055,.046]],gild,6);
    }
    b.block(0,-.061,.03,.15,.12,.1,vermilion,.035);
    diamond(b,0,0,.09,.058,.066,gild);
  },s);
}

/** 渡灯的提梁、竹骨、分纸、锁口、铜护脚分开建。锚点在上盖。 */
export function lantern(b:Stone,x:number,y:number,z:number,s=1,tint=0xffb245,redKnot:boolean|'pair'=false,lightOnClear=false) {
  b.at(x,y,z,0,()=>{
    arc(b,0,.016,-.024,.195,.162,.048,brass,10,0,Math.PI);
    b.vessel(0,0,0,[[0,.36],[.064,.34],[.17,.14]],metal,8);
    b.vessel(0,-.062,0,[[0,.31],[.05,.38],[.079,.36]],brass,8);
    const body=()=>b.paper(0,0,tint);
    if(lightOnClear)b.kindle(body);
    else {
      body();
      b.air('halo',0,-.48,0,3.46,3.46,tint,.32);
    }
    for(let i=0;i<8;i++) {
      const sn=Math.sin(i*tau/8),cs=Math.cos(i*tau/8);
      rod(b,[.39*sn,-.81,.39*cs],[.39*sn,-.19,.39*cs],.022,timber,.022,4);
    }
    for(const dy of [-.79,-.205]) b.vessel(0,dy,0,[[0,.402],[.037,.402]],brass,8);
    b.vessel(0,-1.1,0,[[0,.075],[.08,.167],[.14,.34],[.21,.32]],timber,8);
    b.vessel(0,-.985,0,[[0,.34],[.047,.361]],brass,8);
    if(redKnot==='pair') {
      for(const side of sides) {
        rod(b,[0,-1.035,0],[side*.208,-1.263,.022],.024,vermilion);
        knot(b,side*.208,-1.263,.022,.844);
      }
    } else if(redKnot) knot(b,0,-1.17,0,1.25);
    else {
      b.vessel(0,-1.46,0,[[0,.061],[.24,.025],[.29,.05],[.4,.016]],b.room.setting==='pass'?ivory:vermilion,5);
      b.vessel(0,-1.225,0,[[0,.052],[.052,.046]],gild,6);
    }
  },s);
}

/** 纸鹤，颈、喙与两翼的折线在背光下也要认得出。 */
export function crane(b:Stone,x:number,y:number,z:number,s:number,yaw=0,col=ivory,tally=false) {
  b.at(x,y,z,yaw,()=>{
    const a:Point=[0,.18,.19],c:Point=[0,.07,-.28],top:Point=[0,.27,0];
    for(const v of sides) {
      const shoulder:Point=[v*.19,.11,0],tip:Point=[v*.65,.44,-.18],tail:Point=[v*.13,0,-.26];
      b.face(col,[a,top,tip,shoulder],1.06);
      b.face(col,[tip,top,c,tail],.86);
      b.face(col,[a,shoulder,tail,c],.79);
      if(tally){
        // 顺折纸表面的三角形布笔，左翅五画，右翅七画。字与纸鹤共用同一升起轨迹。
        const paper=(u:number,k:number):Point=>{
          const p=lerp(lerp(a,shoulder,k),tip,v<0?.729-.569*u:.184+.562*u);
          p[2]+=.008;
          return p;
        };
        const stroke=(u:number,k:number,w:number,h:number)=>b.face(bark,
          [paper(u,k),paper(u+w,k),paper(u+w,k+h),paper(u,k+h)]);
        stroke(.148,.116,.498,.082);
        stroke(.397,.139,.056,.649);
        stroke(.42,.411,.187,.082);
        stroke(.206,.427,.053,.372);
        stroke(.115,.75,.559,.093);
        if(v===1) {
          stroke(.736,.223,.228,.091);
          stroke(.681,.63,.31,.098);
        }
      }
      b.face(col,[c,tail,[0,.35,-.64]],1.1);
      b.face(col,[a,shoulder,[0,.54,.32]],.97);
      b.face(col,[[0,.54,.32],[v*.051,.43,.29],[0,.41,.56]],.87);
    }
  },s);
}

/** 折边和穗子共用相同的风权重。布面的图案跟着布一起动。 */
export function banner(b:Stone,x:number,y:number,z:number,w:number,h:number,col=wine,trim=brass,ragged=false) {
  const columns=8,rows=8;
  const end=Array.from({length:columns+1},(_,j)=>ragged ? b.random()*.18 : Math.abs(j-4)*.026);
  const point=(i:number,j:number,offset=0):Point=>{
    const t=j/rows,u=i/columns;
    return [x+w*(u-.5),y-h*t*(1-end[i]),z+Math.sin(u*11+t*1.7)*.074+offset];
  };
  rod(b,[x-w*.61,y+.04,z],[x+w*.61,y+.04,z],.063,brass);
  for(let j=0;j<rows;j++) for(let i=0;i<columns;i++){
    const t=j/rows,v=(j+1)/rows;
    const dy=[t,t,v,v];
    b.face(col,[point(i,j),point(i+1,j),point(i+1,j+1),point(i,j+1)],.83+.12*Math.sin(i*.83),false,dy);
    if(i===0||i===columns-1){
      const k=i===0?i:i+1,l=i===0?1:i;
      const u=point(k,j,.012),q=point(k,j+1,.012);
      b.face(trim,[u,lerp(u,point(l,j,.012),.26),lerp(q,point(l,j+1,.012),.26),q],.93,false,dy);
    }
  }
  for(let j=1;j<6;j++) for(let i=1;i<7;i++) {
    const u=Math.abs(i+.5-4),v=Math.abs(j+.5-3.5);
    if(u+v!==2.5 && u+v!==.5) continue;
    b.face(trim,[point(i,j,.016),point(i+1,j,.016),point(i+1,j+1,.016),point(i,j+1,.016)],
      .97,false,[j/rows,j/rows,(j+1)/rows,(j+1)/rows]);
  }
}
