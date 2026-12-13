import * as T from 'three';
import { randomStream, rgb, tau } from './stone';
import type { Fire } from './halls';

type Clock = {value:number};
const vertexShader = `
varying vec2 vUv;
varying vec3 wp;
void main(){
  vUv=uv;
  vec4 p=modelMatrix*vec4(position,1.);
  wp=p.xyz;
  gl_Position=projectionMatrix*viewMatrix*p;
}`;
const preamble = `
varying vec2 vUv;
varying vec3 wp;
uniform float time;
uniform vec3 tint;
float hash(vec2 p){
  return fract(sin(dot(p,vec2(13.54,78.233)))*4192.675);
}
float field(vec2 p){
  vec2 i=floor(p),f=fract(p);
  f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
}
void main(){
  float alpha=1.;
  vec3 col=tint;
`;
const end = `
  gl_FragColor=sRGBTransferEOTF(vec4(col,alpha));
  #include <colorspace_fragment>
}`;
function fx(time:Clock,fragment:string,color=0xffffff,transparent=false,additive=false) {
  return new T.ShaderMaterial({vertexShader,fragmentShader:preamble+fragment+end,
    uniforms:{time,tint:{value:rgb(color)}},side:T.DoubleSide,transparent,depthWrite:!transparent,
    blending:additive?T.AdditiveBlending:T.NormalBlending,toneMapped:false});
}

// 黑心、三层旋臂、卷入的星点和扫过门框的外晕。
export function vortex(time:Clock,color:number) {
  const mat=fx(time,`
    vec2 p=(vUv-.5)*2.;
    float r=length(p),a=atan(p.y,p.x);
    float spin=3.5*r-1.87*time;
    vec2 q=mat2(cos(spin),sin(spin),-sin(spin),cos(spin))*p;
    float whirl=field(q*6.+.2*time)*.7+field(q*15.)*.3;
    float curl=sin(a*5.+spin*5.+whirl*5.)*.5+.5;
    float ring=.56+.09*whirl;
    float dist=abs(r-ring);
    float glow=exp(-dist*7.)*(.45+.48*curl+whirl*.38);
    float star=step(.977,hash(floor(q*29.)))*(1.-smoothstep(0.,.44,length(fract(q*29.)-.5)));
    float streak=pow(max(0.,cos(9.*a+spin*9.+whirl*3.)),15.)*smoothstep(.52,.94,r);
    col=vec3(.014,.02,.11)+tint*(glow+whirl*.23+streak*.51)+vec3(.5,.7,1.)*(star+.36*exp(-dist*64.));
    alpha=(1.-smoothstep(.61,1.,r))*(.86+.14*whirl);
  `,color,true);
  const m=new T.Mesh(new T.PlaneGeometry(7.45,7.45),mat);
  m.name='地宫 · 旋涡';m.renderOrder=3;
  return m;
}

export function springWater(g:T.Group,time:Clock,groundPaint:T.Texture){
  const floor=new T.Mesh(new T.PlaneGeometry(45,46),fx(time,`
    vec2 p=wp.xz-vec2(6.,1.);
    vec2 v=normalize((cameraPosition-wp).xz);
    float n=field(wp.xz*vec2(.81,2.6)+vec2(.16*time,.28*time));
    float r=length(p)+n*.82;
    float w=fract(r*.55-time*.52);
    float bands=step(.83,w)*step(.29,n)*(1.-smoothstep(4.,9.,r));
    float trail=1.-smoothstep(0.,3.3,abs(dot(p,vec2(v.y,-v.x)))+n*.77);
    vec4 contact=texture2D(groundPaint,(wp.xz+vec2((n-.5)*.51,0.))/vec2(32.,36.)+.5);
    float fall=exp(-r*.157);
    col=mix(vec3(.046,.144,.274),vec3(.22,.51,.71),fall+n*.12);
    col+=vec3(.25,.46,.59)*(bands*.32+trail*.36+step(.74,n)*.13);
    float foam=field(wp.xz*6.+vec2(time*.61,-time*.47));
    col+=vec3(.16,.22,.24)*(1.-smoothstep(2.65,3.1+.7*n+foam*.81,r));
    col+=vec3(.28,.33,.34)*step(.68,foam)*step(.6,w)*(1.-smoothstep(3.,6.,r));
    col+=vec3(.52,.27,.1)*exp(-length(wp.xz-vec2(-3.,-14.))*.34);
    col*=.84+.16*step(.39,field(wp.xz*.54));
    vec2 bow=wp.xz-vec2(-5.45,5.34);
    float wind=field(wp.xz*vec2(1.1,8.)+vec2(0.,time*.87));
    float lane=abs(dot(bow,vec2(v.y,-v.x))+(wind-.5)*1.9);
    float gleam=exp(-lane*1.35-max(0.,length(bow)-1.5)*.28)*smoothstep(.25,.72,wind);
    col=col*mix(.28,1.,contact.a)+contact.rgb*(.41+.67*wind)+vec3(.7,.36,.12)*gleam;
    vec2 gate=wp.xz-vec2(0.,-16.);
    float shimmer=abs(dot(gate,vec2(v.y,-v.x))+(wind-.5)*2.46);
    col+=vec3(.064,.386,.891)*exp(-shimmer*.57-length(gate)*.186)*(.5+wind);
  `));
  floor.material.fragmentShader='uniform sampler2D groundPaint;\n'+floor.material.fragmentShader;
  floor.material.uniforms.groundPaint={value:groundPaint};
  floor.position.y=.003;floor.rotation.x=-Math.PI/2;g.add(floor);
  const fall=new T.Mesh(new T.CylinderGeometry(2.15,2.7,18,11,1,true),fx(time,`
    vec2 p=vec2(vUv.x*33.,wp.y*.37+time*2.75);
    float sheet=field(vec2(vUv.x*19.,wp.y*.09+time*.24));
    float f=field(p)+.25*field(p*vec2(2.7,.54));
    float rim=abs(dot(normalize(wp.xz-vec2(6.,1.)),normalize(cameraPosition.xz-wp.xz)));
    col=mix(vec3(.095,.266,.434),vec3(.44,.69,.84),.44*sheet+.29*smoothstep(.47,.98,f));
    col+=.061*step(.49,sheet)+.119*step(.74,field(p*vec2(4.,.45)));
    col+=.104*(1.-rim)+.124*(1.-smoothstep(.0,2.,wp.y));
  `));
  fall.position.set(6,9,1);g.add(fall);
  const rnd=randomStream(133);
  const drops=new T.InstancedMesh(new T.OctahedronGeometry(1),new T.MeshBasicMaterial({color:0x90c4d7,toneMapped:false}),72);
  drops.frustumCulled=false;
  const motion=Array.from({length:drops.count},()=>[rnd()*tau,rnd(),rnd(),rnd()]);
  g.add(drops);
  const body=new T.Object3D();
  return (t:number)=>{
    motion.forEach(([a,k,v,d],i)=>{
      const foam=i>=44,u=(k+t*(.6+.5*v))%1,r=foam?2.41+.74*u:2.2+u*(1.2+d*1.83);
      body.position.set(6+Math.cos(a)*r,.09+u*(1-u)*(foam?.52+v:2+6*v),1+Math.sin(a)*r);
      body.scale.setScalar(foam?(.35+d*.36)*Math.sin(u*3.14):(.035+d*.13)*(1-u));body.scale.y*=foam?.75:1.85;
      body.rotation.set(u*3,a,u*4);body.updateMatrix();drops.setMatrixAt(i,body.matrix);
    });
    drops.instanceMatrix.needsUpdate=true;
  };
}

export function sky(g:T.Group,time:Clock,sand:boolean,orbit?:T.Vector4) {
  const mat=fx(time,sand?`
    vec3 dir=normalize(wp-cameraPosition);
    float cloud=field(dir.xz*3.+time*.007+dir.y*6.);
    col=mix(vec3(1.,.74,.46),vec3(.36,.5,.57),smoothstep(-.18,.76,dir.y+cloud*.15));
    col+=pow(max(dot(dir,normalize(vec3(-.56,.48,-.95))),0.),14.)*vec3(.51,.39,.2);
  `:`
    vec3 dir=normalize(wp-cameraPosition);
    vec2 sky=vec2(dir.x+.253*dir.z,dir.y);
    float cloud=field(sky*vec2(5.,21.)+time*.008);
    float wisps=field(sky*vec2(8.,39.)-time*.012);
    col=mix(vec3(.82,.47,.47),vec3(.07,.09,.26),smoothstep(-.12,.64,dir.y+cloud*.119));
    float vapor=cloud*.67+wisps*.33;
    col+=vec3(.141,.079,.046)*step(.49,vapor)*(1.-smoothstep(.0,.62,dir.y));
    col+=vec3(.12,.07,.08)*step(.619,vapor)*(1.-smoothstep(.0,.54,dir.y));
    col=mix(col,col*vec3(1.07,.55,.63)+vec3(.219,.034,.007),orbit.x);
    col=mix(col,col*vec3(.76,1.,1.36)+vec3(.02,.077,.124),orbit.y);
    vec2 uv=dir.xy-vec2(-.116,.388-orbit.y*.072);
    float light=length(uv);
    float edge=1.-smoothstep(.078,.081,light);
    vec2 shadow=vec2(.037,.046)*(1.-orbit.x*.92+orbit.y*2.27);
    float lune=edge*smoothstep(.075,.077,length(uv-shadow));
    float star=hash(floor(dir.xy*162.));
    col+=step(.998,star)*(.29+.16*sin(time+star*4137.));
    if(dir.z<0.){
      col=mix(col,vec3(.157,.009,.034),edge*orbit.x);
      vec3 tone=mix(vec3(.73,.75,.93),vec3(1.,.27,.077),orbit.x);
      tone=mix(tone,vec3(.66,.91,1.),orbit.y);
      float corona=exp(-abs(light-.082)*127.)*(.62+.38*vapor);
      col+=tone*(.76*lune+(.8-orbit.x*.72)*exp(-light*7.)+.13*exp(-abs(light-.138)*450.)+orbit.x*corona);
    }
  `);
  if(!sand){
    mat.fragmentShader='uniform vec4 orbit;\n'+mat.fragmentShader;
    mat.uniforms.orbit={value:orbit??new T.Vector4()};
  }
  mat.depthWrite=false;mat.side=T.BackSide;
  const dome=new T.Mesh(new T.SphereGeometry(108,40,20),mat);
  dome.position.set(sand?112:0,0,0);dome.renderOrder=-100;g.add(dome);
}

export function halo(g:T.Group,f:Fire,size:number,time:Clock) {
  const m=fx(time,`
    float d=length(vUv-.5)*2.;
    alpha=pow(max(0.,1.-d),3.)*(.48+.04*sin(time*8.+wp.x));
  `,f.color,true,true);
  const glow=new T.Mesh(new T.PlaneGeometry(size,size),m);
  glow.position.set(f.x,f.y,f.z);glow.renderOrder=4;g.add(glow);
  return glow;
}

export function motes(g:T.Group,time:Clock,w:number,d:number,color:number,sand=false) {
  const rnd=randomStream(903);
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(Array.from({length:sand?190:145},()=>[
    (rnd()-.5)*w,(rnd()**2)*9,(rnd()-.5)*d,
  ]).flat(),3));
  const mat=new T.ShaderMaterial({
    uniforms:{time,tint:{value:rgb(color)}},transparent:true,blending:T.AdditiveBlending,depthWrite:false,
    vertexShader:`
      uniform float time;
      varying float strength;
      void main(){
        vec3 p=position;
        strength=.48+.44*sin(time*1.9+p.z*9.);
        p.y=mod(p.y+time*.43,9.);
        p.x+=sin(p.z+time*.8)*.45;
        ${sand?'p.x=mod(p.x+time*3.+24.,48.)-24.;':''}
        vec4 view=modelViewMatrix*vec4(p,1.);
        gl_Position=projectionMatrix*view;
        gl_PointSize=clamp(18.*strength/max(.01,-view.z),1.,3.);
      }`,
    fragmentShader:`
      uniform vec3 tint;
      varying float strength;
      void main(){
        if(abs(gl_PointCoord.x-.5)+abs(gl_PointCoord.y-.5)>.5)discard;
        gl_FragColor=sRGBTransferEOTF(vec4(tint,strength*.42));
        #include <colorspace_fragment>
      }`,
  });
  const cloud=new T.Points(geo,mat);
  cloud.position.x=sand?112:0;g.add(cloud);
}
