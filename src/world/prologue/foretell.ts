import * as T from 'three';
import type { Hall,Rect } from './palace';
import { BANKS, treads } from './levels';
import { EDICT, ROAD, STRIP, WAVE, type Edict } from './edict';

/** 共用一个贴地网格，在台阶、观礼台和两对移动月台上补等高面。遮挡仍由场景深度决定。 */
export function foretell(hall:Hall,heights:T.Vector2) {
  const positions:number[]=[],moving:number[]=[];
  function face(a:Rect,top:number,type=0){
    for(const [i,j] of [[-1,-1],[-1,1],[1,1],[1,1],[1,-1],[-1,-1]]){
      positions.push(a.x+a.w*i*.5,top+.121,a.z+a.d*j*.5);
      moving.push(type);
    }
  }
  face({x:0,z:0,w:hall.w,d:hall.d},0);
  for(const t of hall.tiers)treads(t,(a,y)=>face(a,y));
  BANKS.forEach((bank,i)=>bank.forEach(a=>face(a,a.top,1+i%2)));
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('moving',new T.Float32BufferAttribute(moving,1));
  const info=new T.Vector4(),clock=new T.Vector4();
  const mat=new T.ShaderMaterial({
    uniforms:{info:{value:info},clock:{value:clock},heights:{value:heights}},
    transparent:true,depthWrite:false,toneMapped:false,
    vertexShader:`
      attribute float moving;
      uniform vec2 heights;
      varying vec3 floorPt;
      void main(){
        floorPt=position;
        if(moving>.5)floorPt.y+=moving<1.5?heights.x:heights.y;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(floorPt,1.);
      }`,
    fragmentShader:`
      uniform vec4 info,clock;
      varying vec3 floorPt;
      void main(){
        if(floorPt.y<.118)discard;
        vec2 q=floorPt.xz;
        float r=length(q),t=clock.y,k=clock.z,mode=clock.x;
        float band,strip;
        bool glow=false;
        float alpha=.39+.105*k+.051*sin(13.*t);
        vec3 inner=vec3(.95,.116,.094),edge=vec3(1.,.752,.241);
        if(mode<.5){
          vec2 rel=q-info.xy;
          float across=abs(dot(rel,vec2(info.w,-info.z))),along=dot(rel,info.zw);
          band=max(-${STRIP.behind}-along,min(across,abs(across-${STRIP.offset}))-${STRIP.width});
          strip=along-abs(band)*.814;
          if(t>=0.)alpha=1.-smoothstep(.01,.51,t);
        }else if(mode<1.5){
          // 起浪前，低处显出向外的浪线。起浪后仅波峰危险，月台顶是青色。
          glow=floorPt.y>.12+${WAVE.height};
          strip=r;
          if(glow){
            band=-.66;
            alpha=.33+.13*sin(t*8.);
          }else if(t<0.){
            band=mod(r-5.*t,3.8)-.32;
            if(band>.23)discard;
            alpha=.26+.4*k;
          }else{
            band=abs(r-t*${WAVE.speed})-${WAVE.width};
            alpha=.91;
          }
        }else{
          float side=abs(q.x)*.5-abs(q.y)*sqrt(.75);
          band=${ROAD.half}+${ROAD.slope}*r-min(abs(q.x),abs(side));
          strip=r;
          if(band>0.){
            glow=true;
            band=-band;
            alpha=.47;
          }else if(t>=0.)alpha=1.-smoothstep(.08,.59,t);
        }
        if(glow){inner=vec3(.022,.798,.689);edge=vec3(.671,1.,.942);}
        float smoothness=clamp(fwidth(band),.024,.14);
        if(band>smoothness)discard;
        float line=1.-smoothstep(.067,.108+smoothness,abs(band));
        float echo=1.-smoothstep(.022,.048+smoothness,abs(band+.27));
        float ray=1.-smoothstep(.01,.035+smoothness*.24,abs(fract(strip*.306-t*1.713)-.5));
        vec3 paint=mix(inner,edge,max(line,.69*echo));
        paint=mix(paint,edge,ray*.74);
        if(t>=0.&&!glow)paint=mix(paint,vec3(1.,.48,.12),.72);
        float opacity=alpha*(.86+line+.46*echo+.34*ray)*(1.-smoothstep(.0,smoothness,band));
        gl_FragColor=sRGBTransferEOTF(vec4(paint,clamp(opacity,.0,.98)));
        #include <colorspace_fragment>
      }`,
  });
  const mesh=new T.Mesh(geometry,mat);
  mesh.name='祭台 · 誓印预警';
  mesh.visible=false;mesh.renderOrder=1;
  // 火焰围成的立面与浪高同尺。低视角、背向观星仪时也能识别波头。
  const crest=new T.Mesh(new T.CylinderGeometry(1,1,1,144,2,true),new T.ShaderMaterial({
    uniforms:{clock:{value:clock}},transparent:true,depthWrite:false,side:T.DoubleSide,toneMapped:false,
    vertexShader:`
      varying vec3 point;
      void main(){
        vec4 p=modelMatrix*vec4(position,1.);
        point=p.xyz;
        gl_Position=projectionMatrix*viewMatrix*p;
      }`,
    fragmentShader:`
      varying vec3 point;
      uniform vec4 clock;
      void main(){
        if(abs(point.x-${hall.x.toFixed(2)})>27.94||abs(point.z-(${hall.z.toFixed(2)}))>27.94)discard;
        float a=atan(point.x,point.z-(${hall.z.toFixed(2)}));
        float y=point.y/${WAVE.height};
        float f=.663+.137*sin(a*59.+clock.y*10.)+.17*sin(a*133.-clock.y*8.9);
        float lick=1.-smoothstep(f-.19,f+.04,y);
        float seam=1.-smoothstep(.011,.062,abs(y-.94));
        vec3 c=mix(vec3(1.,.193,.016),vec3(1.,.907,.359),max(seam,(1.-y)*(1.-y)));
        gl_FragColor=sRGBTransferEOTF(vec4(c,min(.96,.931*lick+.87*seam)));
        #include <colorspace_fragment>
      }`
  }));
  crest.position.y=WAVE.height*.5;crest.name='焚潮 · 波峰';crest.renderOrder=2;
  mesh.add(crest);crest.visible=false;
  function show(a?:Edict){
    mesh.visible=!!a;
    crest.visible=a?.id==='palace_tide'&&a.time>0;
    if(!a)return;
    if(crest.visible)crest.scale.set(a.time*WAVE.speed,WAVE.height,a.time*WAVE.speed);
    info.set(a.x,a.z,a.dx,a.dz);
    clock.set(EDICT.indexOf(a.id),a.time,T.MathUtils.clamp(1+a.time/a.windup,0,1),0);
  }
  return {mesh,show};
}
