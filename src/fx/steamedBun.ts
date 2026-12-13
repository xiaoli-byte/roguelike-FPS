import * as T from 'three';

/** The same pleated bun is served at the inn and in the field. */
export function bunGeometry(r:number){
  const shape=new T.LatheGeometry([[0,0],[.55,0],[.92,.16],[1,.39],[.94,.66],[.78,.86],[.35,1.18],[.22,1.29],[.18,1.36],[.11,1.35],[0,1.23]].map(([w,h])=>new T.Vector2(w*r,h*r)),80);
  const p=shape.getAttribute('position');
  const pigment=new Float32Array(p.count*3);
  for(let i=0;i<p.count;i++){
    const a=p.getX(i),b=p.getY(i),c=p.getZ(i);
    const t=Math.atan2(c,a)+.33*b/r, crease=Math.pow(.5+.5*Math.sin(10*t),4);
    const k=1-Math.pow(b/(1.36*r),2)*.24*crease;
    p.setXYZ(i,a*k,b-.035*b*crease,c*k);
    // Warm reflected light under the dough and occlusion inside each pleat.
    // Use the lathe section for shading. Both vertices on the seam agree.
    const h=b/r, seam=crease*T.MathUtils.smoothstep(h,.53,1.23);
    const foot=1-T.MathUtils.smoothstep(h,0,.58);
    const pocket=Math.hypot(a,c)<.09*r&&h>1?.63:0;
    const shade=Math.max(pocket,seam*.73+foot*.38);
    pigment.set([1-.54*shade,1-.85*shade,1-.98*shade],i*3);
  }
  shape.setAttribute('color',new T.BufferAttribute(pigment,3));
  shape.computeVertexNormals();
  return shape;
}
