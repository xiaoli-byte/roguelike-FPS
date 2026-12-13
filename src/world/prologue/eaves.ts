import { Stone, type Point } from './stone';
import { bark, beam, brass, cedar, gild, metal, rod, sides, timber, vermilion, wine } from './craft';
import { handbell } from './keepsakes';

/** 两坡瓦面从正脊向檐口下凹，翼角反翘。滴水瓦、檩条和檐下的短枋共用曲线。 */
export function eaves(b:Stone,width:number,depth:number,rise:number,tile=b.wall,detail=true) {
  const w=width/2,d=depth/2,k=Math.min(1.18,width*.113);
  const n=detail?Math.ceil(width/.44):Math.ceil(width/.91),m=detail?4:2;
  const roof=(x:number,t:number,side:number):Point=>{
    const up=.64*rise*Math.pow(Math.max(0,Math.abs(x)*2.9-1.9),2);
    return [x*w*(.842+.158*t),rise*(1-t)*(1-.426*t)+up*(.52+.48*t),side*d*t];
  };
  for(const side of sides) {
    b.block(0,-.45*k,d*side*.814,width*.889,.42*k,.31*k,bark,.035);
    b.block(0,-.4*k,d*side*.818,width*.911,.081*k,.362*k,brass,.012);
    for(let i=0;i<n;i++){
      const x=i*2/n-1,v=(i+1)*2/n-1;
      const col=i%3?tile:b.edge;
      for(let j=0;j<m;j++) {
        const t=j/m,u=(j+1)/m,a=roof(x,t,side),c=roof(v,t,side),p=roof(x,u,side),q=roof(v,u,side);
        b.face(col,[a,c,q,p],.79+b.random()*.203);
        if(detail || i%2===0) {
          rod(b,a,p,.058*k,b.edge,.079*k,5);
          if(j===m-1){
            rod(b,p,[p[0],p[1]-.028,p[2]+side*.013],.094*k,metal,.101*k,7);
            rod(b,[p[0],p[1],p[2]+side*.021],[p[0],p[1],p[2]+side*.064],.062*k,brass,.058*k,7);
          }
        }
        if(i===0||i===n-1) {
          const edge=i===0?a:c,out=i===0?p:q;
          rod(b,edge,out,.109*k,brass,.145*k,7);
        }
      }
      const a=roof(x,1,side),c=roof(v,1,side);
      beam(b,[a[0],a[1]-.122*k,a[2]],[c[0],c[1]-.122*k,c[2]],.176*k,.195*k,timber);
      if(i%2===0){
        beam(b,[a[0]*.812,-.302*k,side*d*.652],[a[0],a[1]-.206*k,a[2]],.113*k,.178*k,cedar);
      }
    }
    for(const s of sides) {
      const p=roof(s,1,side),tip:Point=[p[0]+s*.325*k,p[1]+.577*k,p[2]+side*.19*k];
      rod(b,p,tip,.148*k,brass,.027*k);
      if(detail){
        handbell(b,p[0]*.975,p[1]-.243*k,p[2],1.09*k);
        b.vessel(p[0]*.975,p[1]-.265*k,p[2],[[0,.069*k],[.19*k,.075*k]],metal);
      }
    }
  }
  b.block(0,rise-.086*k,0,width*.852,.29*k,.343*k,metal,.041);
  b.block(0,rise+.178*k,0,width*.827,.076*k,.209*k,brass,.026);
  for(const s of sides) {
    const x=s*w*.83;
    const a:Point=[s*w*.676,rise+.135*k,0],c:Point=[x,rise*1.351,0];
    rod(b,a,c,.124*k,brass,.15*k);
    rod(b,c,[x+s*.24*k,rise*1.35+.392*k,0],.152*k,brass,.014*k);
    for(let i=0;i<3;i++){
      b.block(.619*w*s,-(.962-.222*i)*k,0,(1.16+i*.537)*k,.218*k,(.82+i*.372)*d,i===1?brass:bark,.041);
    }
  }
}

/** 绸幔的下摆有独立的压边，缝合处和主体用同样的风权重。 */
export function swag(b:Stone,a:Point,c:Point,sag:number,width:number,cloth=wine,n=20) {
  const point=(t:number,u:number):Point=>{
    const s=4*t*(1-t);
    return [a[0]+(c[0]-a[0])*t,
      a[1]+(c[1]-a[1])*t-s*sag-width*u*(.176+.824*Math.sqrt(s)),
      a[2]+(c[2]-a[2])*t+Math.sin(t*31+u*3)*.164*s+.19*u*s];
  };
  for(let i=0;i<n;i++){
    const t=i/n,v=(i+1)/n;
    for(const [u,h,col] of [[0,.14,vermilion],[.14,.36,cloth],[.36,.83,cloth],[.83,.911,gild],[.911,1,cloth]]){
      b.face(col,[point(t,u),point(v,u),point(v,h),point(t,h)],.86+.116*Math.sin(29*t+u*4),false,[u,u,h,h]);
    }
  }
}
