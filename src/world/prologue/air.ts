import * as T from 'three';
import type { Point } from './stone';

const kinds={mist:0,steam:1,spark:2,ray:3,halo:4,sand:5};
export type AirKind=keyof typeof kinds;
export type AirSource={kind:AirKind; at:Point; width:number; height:number; color:number; alpha:number; count:number; drift:Point};

/** 每室一批实例。烟、斜光和火星用世界尺寸，随深度遮挡；雾在接近眼睛时渐隐。 */
export function roomAir(sources:AirSource[],time:{value:number}) {
  const offsets:number[]=[],spans:number[]=[],inks:number[]=[],drifts:number[]=[];
  for(const s of sources) {
    for(let i=0;i<s.count;i++){
      const phase=(i+.31)/s.count,seed=offsets.length*.6924+s.at[0]+i*.719;
      offsets.push(...s.at,kinds[s.kind]);
      spans.push(s.width,s.height,phase,seed);
      inks.push((s.color>>>16)/255,((s.color>>8)&255)/255,(s.color&255)/255,s.alpha);
      drifts.push(...s.drift);
    }
  }
  const plane=new T.PlaneGeometry(1,1);
  const geo=new T.InstancedBufferGeometry();
  geo.setIndex(plane.getIndex());
  geo.setAttribute('position',plane.getAttribute('position'));
  geo.setAttribute('uv',plane.getAttribute('uv'));
  geo.setAttribute('origin',new T.InstancedBufferAttribute(new Float32Array(offsets),4));
  geo.setAttribute('span',new T.InstancedBufferAttribute(new Float32Array(spans),4));
  geo.setAttribute('tint',new T.InstancedBufferAttribute(new Float32Array(inks),4));
  geo.setAttribute('drift',new T.InstancedBufferAttribute(new Float32Array(drifts),3));
  geo.instanceCount=offsets.length/4;
  const material=new T.ShaderMaterial({
    uniforms:{time},transparent:true,depthTest:true,depthWrite:false,blending:T.AdditiveBlending,
    toneMapped:false,side:T.DoubleSide,forceSinglePass:true,
    vertexShader:`
      attribute vec4 origin,span,tint;
      attribute vec3 drift;
      uniform float time;
      varying vec2 uv0;
      varying vec4 ink;
      varying float kind,seed;
      void main(){
        uv0=uv;
        ink=tint;
        kind=origin.w;seed=span.w;
        vec3 p=origin.xyz;
        float phase=span.z;
        float clock=time+seed;
        vec2 sz=span.xy;
        float ripple=sin(clock*1.173);
        if(kind<.5){
          // 雾片仅在其出生点的小范围内涌动，不横穿整个战斗区。
          p.x+=sz.x*.22*ripple;
          p.y+=sz.y*.11*sin(clock*.89);
          p.z+=sz.x*.163*cos(clock*.76);
          sz.x*=.97+.14*sin(clock*1.631);
          ink.a*=.88+.12*ripple;
        }else if(kind<1.5){
          float u=fract(phase+time*.338);
          float r=sz.x;
          p.x+=r*(.19*sin(u*4.+clock*1.623)+.32*sin(clock*.914))*u;
          p.z+=r*.19*u*cos(clock*.713);
          p.y+=u*sz.y;
          p+=drift*u;
          sz=vec2(r*(.39+.92*u),r*(.63+.61*u));
          ink.a*=sin(u*3.14159)*(1.18-.38*u);
        }else if(kind<2.5){
          float u=fract(phase+time*(.411+.13*sin(seed*1.217)));
          p+=vec3(sz.x*(.4*ripple+sin(seed*3.86))*(.42+u),u*sz.y,sz.x*.63*cos(clock));
          p+=drift*u;
          sz=vec2(.027,.072)*(.78+.442*cos(seed)+.34*ripple);
          ink.a*=sin(u*3.14159);
        }else if(kind<3.5){
          p.y+=uv.y*sz.y;
          p+=uv.y*drift;
          sz.x*=1.53-uv.y;
          sz.y=0.;
        }else if(kind<4.5){
          ink.a*=.95+.08*sin(clock*4.37);
        }else{
          float u=fract(phase+time*.119);
          p.x+=(u-.5)*sz.x*2.18;
          p.z+=sin(clock)*.631;
          p.y+=sin(clock*1.16)*sz.y*.13;
          ink.a*=sin(u*3.14159);
        }
        vec4 mv=modelViewMatrix*vec4(p,1.);
        if(kind<.5 || kind>2.5)ink.a*=smoothstep(.35,min(3.8,span.x*.39+1.11),-mv.z);
        mv.xy+=position.xy*sz;
        gl_Position=projectionMatrix*mv;
      }
    `,
    fragmentShader:`
      varying vec2 uv0;
      varying vec4 ink;
      varying float kind,seed;
      uniform float time;
      float hash(vec2 v){
        vec3 p=fract(vec3(v.xyx)*.1031);
        p+=dot(p,p.yzx+33.33);
        return fract((p.x+p.y)*p.z);
      }
      float cloud(vec2 v){
        vec2 h=floor(v),f=fract(v);f=f*f*(3.-2.*f);
        return mix(mix(hash(h),hash(h+vec2(1.,0.)),f.x),
                   mix(hash(h+vec2(0.,1.)),hash(h+1.),f.x),f.y);
      }
      void main(){
        vec2 p=uv0*2.-1.;
        float a=ink.a;
        if(kind<1.5 || kind>4.5){
          float damp=1.-smoothstep(.024,.937,dot(p,p));
          vec2 v=vec2(uv0.x*4.3-time*.127,uv0.y*2.32-time*.194)+seed;
          float f=cloud(v)*.64+cloud(v*2.61)*.36;
          a*=damp*damp*(.28+.86*smoothstep(.25,.741,f));
        }else if(kind<2.5){
          a*=1.-smoothstep(.21,1.,abs(p.x)+abs(p.y));
        }else if(kind<3.5){
          float streak=cloud(vec2(uv0.x*19.83,seed+time*.06));
          a*=pow(1.-abs(p.x),1.712)*smoothstep(.01,.41,uv0.y)*(.27+.87*streak);
          a*=1.-smoothstep(.944,1.,uv0.y);
        }else{
          a*=pow(max(0.,1.-length(p)),3.);
        }
        gl_FragColor=sRGBTransferEOTF(vec4(ink.rgb,clamp(a,0.,1.)));
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh=new T.Mesh(geo,material);
  mesh.name='照夜 · 局部烟尘与灯晕';
  mesh.frustumCulled=false;
  mesh.renderOrder=4;
  return mesh;
}
