import * as T from 'three';
import type { Hall, Light } from './palace';
import { GroundPaint, heightPaint } from './ground';
import { Inscriptions } from './inscriptions';
import { roomAir, type AirSource, type AirKind } from './air';

export type Point = [number,number,number];
export const tau = Math.PI*2;
export const rgb = (hex:number) => new T.Color().setHex(hex,T.LinearSRGBColorSpace);

export const PALETTE: Record<Light,[number,number,number,number,number]> = {
  // 墙面，地板，压边，阴刻，远雾。色值为画面色，叠加局部灯光后再转线性。
  spring:[0x163670,0x3863ac,0x345791,0x0c1938,0x244889],
  night: [0x202342,0x333954,0x474c6f,0x0b0f21,0x171e40],
  jade:  [0x102e29,0x24433c,0x335347,0x061618,0x0b332d],
  vault: [0x241e42,0x3b2b51,0x574070,0x150b21,0x281941],
  camp:  [0x24314d,0x344360,0x445874,0x0d1727,0x1a2c4b],
  moon:  [0x24304f,0x364b74,0x4a5474,0x111933,0x66567e],
  sand:  [0x914544,0xce8d5e,0x9c5642,0x592c3e,0xe9ad73],
};
const kiln=[0x472442,0x573348,0x733f48,0x210f21,0x482038];
const crypt=[0x152537,0x233947,0x3d5162,0x070f21,0x132a46];
const shrine=[0x21263d,0x353545,0x435169,0x0d1022,0x242038];
const kennel=[0x261e35,0x46303b,0x664451,0x0f0b1e,0x271631];
function palette(r:Hall) {
  switch(r.setting){
    case 'pen':case 'bell':return kennel;
    case 'workshop':return kiln;
    case 'coffins':return crypt;
    case 'vigil':return shrine;
    default:return PALETTE[r.light];
  }
}

export function randomStream(seed:number) {
  return () => { seed = (Math.imul(1664525,seed)+1013904223)>>>0; return seed/4294967296; };
}

const vertexShader = `
attribute vec4 ink;
uniform float time, release, after, readAmount;
uniform vec4 axle, strikes, orbit;
uniform vec4 guides[5];
uniform float struck;
uniform vec4 fulcrum[2];
uniform vec3 hinge[2];
varying vec4 vInk;
varying vec3 wn,wp;
void main(){
  vec3 pos=position;
  float code=floor(ink.a*255.+.5);
  vInk=vec4(ink.rgb*1.1,code);
  vec3 n=normal;
  // 同一网格内只摆动火苗上段、帘幔下摆。杆头、布脚接缝的顶点权重相同。
  if(code>200.) {
    // 每盏灯共用一条轨迹，灯骨、流苏与提梁不会各自飘散。
    float id=floor((code-201.)*.5);
    float u=smoothstep(0.,1.,min(1.,after*.107));
    float breeze=id*4.117+after*.83;
    float bob=sin(breeze)*.21;
    if(id==13.) {
      if(after<=0.)pos.y-=12.;
      else pos+=vec3(3.83*u+sin(after*.97)*.27,4.61*u+bob,-4.06*u);
    }else{
      pos+=vec3(.46*sin(breeze)-1.42*u,(2.63+.16*id)*u+bob,-1.82*u);
      // 亭里放灯后，三组渡灯按祭台的节奏依次回应。流苏与灯骨一起上浮。
      float answer=struck-.72-floor(id*.25)*.83;
      float flash=smoothstep(0.,.57,answer)*(1.-smoothstep(.57,1.61,answer))*strikes.x;
      pos.y+=flash*.73+smoothstep(1.2,5.4,answer)*strikes.x*1.86;
      vInk.rgb+=vec3(.84,.49,.17)*flash;
    }
    vInk.a=mod(code-201.,2.);
  } else if(code>=100.) {
    float freeEnd=(code-100.)/100.;
    float breeze=sin(pos.x*1.4+pos.y*.66+time*1.6)+sin(pos.z*.8+pos.y*3.4+time*2.4)*.24;
    pos.x+=freeEnd*(.047*breeze+.042);
    pos.z+=freeEnd*breeze*.16;
    vInk.a=0.;
  } else if(code>=87.) {
    // 门心转动一齿，十二瓣各自沿本瓣径向退进槽内，蓝门从中间显形。
    float i=code-87.,a=i*.52359878;
    float t=smoothstep(.034+mod(i,2.)*.042,.349,release);
    if(i==12.) {
      float u=smoothstep(0.,.184,release);
      float w=u*.52359878;
      mat2 spin=mat2(cos(w),sin(w),-sin(w),cos(w));
      pos.xy=spin*(pos.xy-vec2(0.,4.53))+vec2(0.,4.53);
      n.xy=spin*n.xy;
      pos.z-=.41*u*u;
    } else {
      pos.xy+=vec2(cos(a),sin(a))*2.14*t;
      pos.z-=.59*t*t+1.08*t*t*t;
    }
    vInk.a=0.;
  } else if(code==86.) {
    float tip=max(0.,abs(pos.x)-.18);
    pos.y+=tip*.68*sin(time*9.3);
    vInk.a=1.;
  } else if(code==85.) {
    // 仍在护体的金纹和可震开兽甲的青环各自熄灭。
    vInk.rgb=mix(ink.rgb,vec3(1.,.67,.21)*(.9+.1*sin(4.*time)),strikes.x);
    vInk.a=strikes.x;
  } else if(code==84.) {
    // 护阵外沿是战斗范围，亮度跟随护阵判定，与香炉交互的冷却分开。
    vInk.rgb=mix(ink.rgb,vec3(.32,.98,.9),strikes.y);
    vInk.a=1.;
  } else if(code>=81.) {
    int slot=int(code)-81;
    float ready=guides[slot].w;
    float hit=strikes.w==float(slot+1)?1.-smoothstep(.12,.81,struck):0.;
    vec3 bronze=mix(ink.rgb*.24,vec3(.20,.147,.113),.55);
    vec3 gold=ink.rgb*(1.21+.075*sin(3.2*time+code));
    vInk.rgb=mix(mix(bronze,gold,ready),vec3(.32,.98,.9),hit);
    vInk.a=1.;
  } else if(code>=20.) {
    float height=(code-20.)/60.;
    float f=time*8.+pos.x*1.5+pos.z*.38;
    pos.x+=height*(sin(f)*.079+cos(f*2.1)*.036);
    pos.y+=height*(sin(f*1.35)*.12+cos(f*2.4)*.045);
    vInk.a=1.;
  } else if (code==18.) {
    float w=sin(pos.z*2.1-time*3.6+pos.x*2.1)*.019+sin(pos.x*3.8+pos.z-time*2.)*.013;
    pos.y+=w*smoothstep(.02,.31,pos.y);
  } else if (code==4.) {
    float light=smoothstep(.0,.92,release*1.42-.47*fract(pos.x*.0625+pos.z*.037));
    vInk.rgb*=.24+.76*light;
    vInk.a=1.;
  } else if (code==5. || code==6.) {
    // 截流时保留水轮的角速度，按指数衰减积分。观星仪用另一根轴，始终匀速。
    float t=(code==5.?time-after+.8*(1.-exp(-1.25*after)):time)*axle.w+(code==6.?orbit.z:0.);
    mat2 turn=mat2(cos(t),sin(t),-sin(t),cos(t));
    if(code==5.){
      pos.yz=turn*(pos.yz-axle.yz)+axle.yz;
      n.yz=turn*n.yz;
    }else{
      pos.xy=turn*(pos.xy-axle.xy)+axle.xy;
      n.xy=turn*n.xy;
    }
    vInk.a=0.;
  } else if(code==10. || code==11.) {
    // 油纸在灯腹最薄，收边处叠纸，呈更深的暖色。
    vInk.rgb*=code==10.?vec3(.6,.48,.48):vec3(.84,.73,.76);
    vInk.a=1.;
  } else if(code==12.) {
    // 读过的纸鹤会离开手记，停在灯下。折痕和颈下的红线与它一起移动。
    float q=smoothstep(0.,1.,readAmount);
    pos.y+=q*(.29+.064*sin(time*1.8));
    pos.x+=q*.043*sin(time*1.13);
    vInk.rgb=mix(vInk.rgb,vec3(1.,.68,.265),q*.55);
    vInk.a=0.;
  } else if(code==13. || code==14.) {
    // 铃串和悬钩绕实际吊点轻摆。门升起的震动传到链上，最后只剩通风带来的细微晃动。
    int i=int(code)-13;
    vec3 axis=hinge[i],p=pos-fulcrum[i].xyz;
    float cadence=2.27+fulcrum[i].w*9.+float(i)*.15;
    float age=struck<0.?after:struck;
    float angle=.022*sin(time*1.97+float(i)*2.2)+fulcrum[i].w*sin(age*cadence)*exp(-age*.445);
    float s=sin(angle),c=cos(angle);
    pos=fulcrum[i].xyz+c*p+s*cross(axis,p)+(1.-c)*dot(p,axis)*axis;
    n=c*n+s*cross(axis,n)+(1.-c)*dot(n,axis)*axis;
    vInk.a=0.;
  } else if(code==15.) {
    pos.y=mix(pos.y,.588,smoothstep(.26,2.64,after));
    vInk.a=7.;
  } else if(code==16.) {
    pos.y+=1.17*(1.-smoothstep(0.,1.14,after));
    vInk.a=0.;
  }
  wn=mat3(modelMatrix)*n;
  vec4 p=modelMatrix*vec4(pos,1.);
  wp=p.xyz;
  gl_Position=projectionMatrix*viewMatrix*p;
}`;

const fragmentShader = `
uniform sampler2D groundPaint, elevation;
uniform vec4 footprint;
uniform vec2 ceiling;
uniform vec4 lamps[10];
uniform vec3 dyes[10], haze;
uniform vec4 gate, orbit;
uniform vec3 gateTint;
uniform vec4 guides[5];
uniform vec4 stairs[3];
uniform float passage, vestibule;
uniform float time, farEnd, enclosed;
varying vec4 vInk;
varying vec3 wn,wp;
float hash(vec2 q){
  vec3 p=fract(vec3(q.xyx)*.1031);
  p+=dot(p,p.yzx+33.33);
  return fract((p.x+p.y)*p.z);
}
void main(){
  vec3 N=normalize(wn);
  if(!gl_FrontFacing) N=-N;
  vec3 eye=cameraPosition-wp;
  float dist=length(eye);
  vec3 V=eye/max(dist,.001);
  float angle=dot(N,normalize(vec3(-.45,.82,.35)));
  float light=.62+step(-.21,angle)*.16+step(.24,angle)*.16+step(.7,angle)*.13;
  vec2 plane=abs(N.y)>.69 ? wp.xz : vec2(abs(N.z)>.68?wp.x:wp.z,wp.y);
  plane.x+=plane.y*.37;
  vec2 q=plane*vec2(.85,2.9);
  float chip=hash(floor(q));
  float stain=step(.73,chip)*step(fract(q.x)+fract(q.y)*.83,.51);
  float brush=hash(floor(q*.48))*.092+hash(floor(q*vec2(2.,9.)))*.038-stain*.13;
  vec3 base=vInk.rgb*(light+brush-.05);
  vec2 local=wp.xz-footprint.xy;
  float floorY=texture2D(elevation,local/footprint.zw+.5).r*(255./80.);
  float above=wp.y-floorY;
  bool stone=vInk.a>1.5 && vInk.a<3.5;
  if(stone){
    float patina=hash(floor(q*vec2(3.4,5.3)));
    // 石面保留大笔触。细刻线仅近看出现，避免远处网格闪烁。
    float fine=1.-smoothstep(6.,24.,dist);
    base*=.96+fine*(.072*patina-.11*step(.94,patina));
    if (abs(N.y)<.2 && vInk.a<2.5){
      vec2 uv=vec2(abs(N.z)>.7?wp.x:wp.z,wp.y)*vec2(.43,.94);
      uv.x+=.5*mod(floor(uv.y),2.);
      vec2 seam=min(fract(uv),1.-fract(uv));
      float edge=min(seam.x*2.,seam.y);
      float id=hash(floor(uv));
      float soft=max(.007,fwidth(uv.y)*.62);
      float cut=1.-smoothstep(.004,.004+soft,edge);
      base*=.92+id*.13-fine*cut*.38+fine*.09*(1.-smoothstep(.004,.025,abs(edge-.023)));
    }
  }
  if(abs(vInk.a-9.)<.1){
    vec2 sand=wp.xz;
    float dune=sand.y*5.5+2.6*sin(sand.x*.41+sand.y*.27)+.8*sin(sand.x*.91+.44*sand.y);
    float ripples=sin(dune)+.34*sin(dune*2.);
    float apron=smoothstep(1.6,9.,abs(sand.x-footprint.x))*(1.-smoothstep(16.,41.,dist));
    float grooved=.12*smoothstep(.68,1.14,ripples)-.136*smoothstep(.63,1.05,-ripples);
    float trail=.084*sin(sand.x*1.7+sand.y*.41)*exp(-abs(sand.x-footprint.x)*.179);
    base*=.984+apron*grooved+trail;
    base+=vec3(.039,.022,.008)*step(.982,hash(floor(sand*31.)))*(1.-smoothstep(1.,12.,dist));
  }
  // 三处机关、纸鹤案和当前可领的奖励。斜光只扫过来路的几级台阶，背墙留暗。
  float task=0.,note=0.,spill=0.;
  for(int i=0;i<5;i++){
    if(guides[i].w<.002)continue;
    vec3 offset=guides[i].xyz-wp;
    float u=max(0.,1.-dot(offset,offset)*(i==3?.112:.085));
    float pool=u*u*guides[i].w;
    if(i==3)note=pool;
    else if(i==4)task=max(task,pool);
    else {
      task=max(task,pool);
      vec4 beam=stairs[i];
      float run=clamp(-offset.z*beam.y,0.,1.);
      float edge=abs(offset.x+beam.x*run)*beam.w*(1.31-.48*run);
      float stripe=(1.-smoothstep(.59,1.,edge))*(1.-smoothstep(.19,1.,run));
      float floorMask=smoothstep(-.06,.6,offset.y)*(1.-smoothstep(beam.z,beam.z+.97,offset.y));
      spill=max(spill,stripe*floorMask*guides[i].w*(1.-smoothstep(.0,1.76,offset.z)));
    }
  }
  // 门洞内亮，地面光带沿来路放宽变淡，贴合门槛与地砖。
  float depth=local.y+footprint.w*.5;
  float sill=1.-smoothstep(1.72,2.88+.14*max(0.,depth),abs(local.x+.12*depth));
  float openDoor=passage*sill*(1.-smoothstep(1.25,10.,abs(depth)))*(1.-smoothstep(1.,5.,above));
  float focus=max(max(task,.54*spill),max(note,openDoor));
  vec3 bounce=vec3(0.);
  for(int i=0;i<10;i++) {
    vec3 d=lamps[i].xyz-wp;
    float r=length(d);
    float k=max(0.,1.-r*lamps[i].w);
    float wave=1.+.035*sin(7.*time+lamps[i].x*5.)+.02*cos(time*12.+lamps[i].z);
    bounce+=dyes[i]*k*k*(.33+.87*max(0.,dot(N,d/max(.01,r))))*wave;
  }
  float low=1.-smoothstep(.0,1.621,above);
  float alcove=1.-smoothstep(.0,4.7,min(footprint.z*.5-abs(local.x),footprint.w*.5-abs(local.y)));
  float underRoof=1.-smoothstep(.0,3.65,ceiling.x-wp.y);
  float shade=enclosed*(.152+.186*alcove+.212*underRoof+.071*(1.-low));
  vec3 color=base*(1.-shade)+bounce*(base*.93+.29);
  color+=vec3(.075,.10,.16)*pow(max(0.,1.-max(0.,dot(N,V))),4.)*max(0.,N.y+.27);
  vec2 margins=footprint.zw*.5-abs(local);
  float wallDist=min(margins.x,margins.y);
  if(above<3.8 && wallDist>=-.1) {
    vec4 ground=texture2D(groundPaint,local/footprint.zw+.5);
    float contact=1.-smoothstep(.09,.85,above);
    float flattish=smoothstep(.15,.95,N.y);
    float ao=1.-(1.-ground.a)*contact*mix(.36,.94,flattish);
    if(stone) ao*=1.-.24*(1.-smoothstep(.0,1.4,wallDist))*(.4+.6*contact);
    color=color*ao+ground.rgb*(.19+base*1.12)*(1.-smoothstep(.05,3.8,above));
  }
  if(stone && ceiling.x>0.) color*=.77+.23*smoothstep(.0,1.9,ceiling.x-wp.y);
  if(abs(vInk.a-17.)<.1)color=mix(vInk.rgb*(.91+.437*brush),color,.279);
  float recess=max(alcove*.19,underRoof*.17)*enclosed;
  color*=1.-recess*(1.-focus);
  color+=vec3(.3,.64,.85)*openDoor*(.16+.41*max(0.,N.y));
  // 远处让轮廓可读。走近后用材料自身的颜色承光，铜边有反光，木架仍然是深色。
  if(task>.002){
    vec3 beacon=vec3(1.,.59,.19)*(.53+.12*N.y);
    float closeUp=(1.-smoothstep(2.3,7.,dist))*smoothstep(.04,.57,above);
    float key=max(0.,angle);
    float polish=pow(max(0.,dot(reflect(-V,N),normalize(vec3(-.52,.35,.76)))),12.);
    vec3 reflected=base*vec3(.62,.53,.34)*(.36+.76*key);
    reflected+=vec3(1.,.70,.33)*(.054+.055*key+.31*polish*smoothstep(.36,.79,vInk.r));
    color+=task*mix(beacon,reflected,closeUp);
  }
  color+=vec3(.76,.45,.2)*note*(.37+.28*N.y);
  color+=vec3(1.,.65,.27)*spill*(.123+.176*max(0.,N.y))*(1.-.79*task);
  // 门出现后，石阶和门框才吃到相应颜色的光。湿石上的亮带随视角和旋涡缓慢变化。
  if(gate.w>0.) {
    vec3 d=gate.xyz-wp;
    float r=length(d);
    float energy=max(0.,1.-r*.111);
    vec3 l=d/max(.001,r);
    float wave=sin(r*3.6-time*4.3+brush);
    float pool=.13+.56*max(dot(l,N),0.);
    vec3 halfDir=(l+V)/max(.01,length(l+V));
    float shine=pow(max(0.,dot(halfDir,N)),17.)*max(0.,N.y);
    color+=gateTint*gate.w*energy*energy*(pool*(.86+.134*wave)+shine*(.674+brush*2.+.147*wave));
  }
  // 保留炉光中铜和陶的色阶，避免强光把小面积的亮面烧成一整片白。
  vec3 excess=max(vec3(0.),color-.76);
  color=min(color,vec3(.76))+.26*(1.-exp(-excess*3.85));
  if(abs(vInk.a-1.)<.1) color=vInk.rgb*(.72+.35*focus+.018*sin(time*3.+wp.x));
  if(abs(vInk.a-19.)<.1) color=vInk.rgb*(.205+.508*passage);
  if(abs(vInk.a-18.)<.1){
    // 大块深青水色，亮边只出现在落差和两岸。水流方向仍从波脊可读。
    vec2 st=vec2(local.x,local.y-time*1.22);
    float riffle=sin(st.y*4.4+sin(st.x*2.3+st.y*.83)*1.8+st.x*.7);
    float curl=sin(st.y*1.24+st.x*3.7+riffle*.38);
    float banks=max(smoothstep(1.67,2.,abs(st.x)),smoothstep(5.71,6.47,abs(local.y)));
    float crest=smoothstep(.77,.96,riffle)*smoothstep(-.55,.23,curl);
    color=mix(vec3(.044,.209,.236),vec3(.092,.331,.343),.48+.24*curl+.22*riffle);
    color+=vec3(.164,.304,.267)*(banks*(.61+.17*curl)+crest*(.26+.41*banks));
    color+=vec3(.11,.137,.11)*openDoor;
  }
  if(abs(vInk.a-7.)<.1){
    vec2 u=vec2(wp.x,abs(N.y)>.42?-wp.z*.91:wp.y);
    float fall=hash(floor(vec2(u.x*4.5,.0)));
    float sheen=sin(u.y*3.46+time*5.4+fall*5.97);
    color=mix(vec3(.04,.164,.185),vInk.rgb,.19+.19*fall);
    color+=vec3(.05,.107,.093)*smoothstep(.37,.91,sheen)*smoothstep(.47,.81,fall);
  }
  // 前室不靠全局压暗，沿进深分区。近端受天井蓝光，穿过门廊后露出暖色后殿。
  if(vestibule>0. && vInk.a<20.){
    float shadow=smoothstep(3.3,10.2,local.y);
    float threshold=1.-smoothstep(.6,4.6,abs(local.y+footprint.w*.5+3.8));
    float pool=smoothstep(2.,8.,-local.y)*(1.-smoothstep(12.,16.,-local.y));
    float falloff=(1.-focus*.76)*vestibule;
    color*=mix(vec3(1.),vec3(.49,.72,1.05),falloff*max(shadow,threshold));
    color+=vec3(.042,.017,.0)*pool*falloff;
    color+=vec3(.17,.061,.008)*passage*smoothstep(4.3,7.8,-local.y-footprint.w*.5)*(.51+.49*max(0.,N.y));
  }
  color=mix(color,haze,smoothstep(3.,farEnd,dist)*(.87-.28*focus));
  color+=orbit.x*(vec3(.73,-.26,-.29)*color+vec3(.06,.009,.002));
  color+=orbit.y*vec3(-.082,.19,.134)*color;
  color+=orbit.w*vec3(.076,.04,.007);
  gl_FragColor=sRGBTransferEOTF(vec4(color,1.));
  #include <colorspace_fragment>
}`;

// 静态构件只生成一次。每室合成一张带平面法线的网格，火光在片元着色器算，不为每盏灯增加一轮绘制。
export class Stone {
  // 输出只有一份位置和四字节的顶点色。第四通道存材质种类或局部运动权重。
  private xyz=new Float32Array(12288);
  private rgba=new Uint8Array(16384);
  private vertices=0;
  private frame?:T.Matrix4;
  private effect=0;
  private fireY=0;
  private axle=new T.Vector4();
  private fulcrum=[new T.Vector4(),new T.Vector4()];
  private hinge=[new T.Vector3(),new T.Vector3()];
  private ground?:GroundPaint;
  private inscriptions?:Inscriptions;
  private sources:AirSource[]=[];
  private readonly moving:{name:string;geo:T.BufferGeometry;air:AirSource[];text?:Inscriptions}[]=[];
  readonly strikes=new T.Vector4(0,0,0,0);
  readonly orbit=new T.Vector4();
  readonly struck={value:-1};
  readonly release={value:0};
  readonly after={value:0};
  readonly read={value:0};
  readonly gate=new T.Vector4(0,0,0,0);
  readonly gateTint=new T.Color();
  readonly guides=Array.from({length:5},()=>new T.Vector4(0,0,0,0));
  readonly stairs=Array.from({length:3},()=>new T.Vector4(.64,1/4.25,1.81,.61));
  readonly passage={value:0};
  private readonly lamps:T.Vector4[]=[];
  private readonly dyes:T.Color[]=[];
  readonly random:()=>number;
  readonly wall:number; readonly floor:number; readonly edge:number; readonly dark:number;
  constructor(readonly room: Hall, readonly time:{value:number}) {
    this.random=randomStream(1741+room.x*63+room.z*997+room.w);
    [this.wall,this.floor,this.edge,this.dark]=palette(room);
  }
  lamp(x:number,y:number,z:number,r:number,color:number,energy=1) {
    if(this.lamps.length===10) return;
    [x,y,z]=this.local(x,y,z);
    this.lamps.push(new T.Vector4(x+this.room.x,y,z+this.room.z,1/r));
    this.dyes.push(rgb(color).multiplyScalar(energy));
  }
  /** 组合物件的局部坐标。变换烘进顶点，不为每块瓦、铆钉或链环留下 Object3D。 */
  at(x:number,y:number,z:number,yaw:number,make:()=>void,scale=1,roll=0,pitch=0) {
    const old=this.frame;
    this.frame=new T.Matrix4().makeRotationFromEuler(new T.Euler(pitch,yaw,roll,'YXZ'));
    this.frame.scale(new T.Vector3(scale,scale,scale)).setPosition(x,y,z);
    if(old) this.frame.premultiply(old);
    try { make(); } finally { this.frame=old; }
  }
  local(x:number,y:number,z:number):Point {
    if(!this.frame) return [x,y,z];
    const e=this.frame.elements;
    return [x*e[0]+y*e[4]+z*e[8]+e[12],x*e[1]+y*e[5]+z*e[9]+e[13],x*e[2]+y*e[6]+z*e[10]+e[14]];
  }
  shade(x:number,z:number,rx:number,rz:number,strength=.62,angle=0,light?:number) {
    const [cx,,cz]=this.local(x,0,z);
    if(this.frame) {
      const e=this.frame.elements, k=Math.hypot(e[0],e[1],e[2]);
      rx*=k;rz*=k;angle+=Math.atan2(-e[2],e[0]);
    }
    (this.ground??=new GroundPaint(this.room)).dab(cx,cz,rx,rz,angle,strength,light);
  }
  write(text:string,x:number,y:number,z:number,size:number,color:number,vertical=true) {
    (this.inscriptions??=new Inscriptions()).write(text,x,y,z,size,color,vertical,(a,c,d)=>this.local(a,c,d));
  }
  air(kind:AirKind,x:number,y:number,z:number,width:number,height:number,color:number,alpha:number,count=1,drift:Point=[0,0,0]){
    if(this.effect>200)return;
    const k=this.frame?Math.hypot(...this.frame.elements.slice(0,3)):1;
    if(kind==='spark')count=Math.ceil(count*.42);
    if(kind==='mist'||kind==='steam')count=Math.ceil(count*.6);
    if(kind==='halo'||kind==='ray')alpha*=.68;
    this.sources.push({kind,at:this.local(x,y,z),width:width*k,height:height*k,color,alpha,count,drift});
  }
  /** 仅被指定为灯芯的构件响应本室清场。 */
  kindle(make:()=>void) {
    const old=this.effect;
    this.effect=4;
    try { make(); } finally { this.effect=old; }
  }
  /** 每室一个轮轴，旋转和水光都在原网格内完成。 */
  rotate(x:number,y:number,z:number,axis:'x'|'z',speed:number,make:()=>void) {
    this.axle.set(...this.local(x,y,z),speed);
    this.withEffect(axis==='x'?5:6,make);
  }
  current(make:()=>void) {this.withEffect(7,make);}
  river(make:()=>void) {this.withEffect(18,make);}
  fissure(make:()=>void) {this.withEffect(19,make);}
  paper(x:number,z:number,tint:number) {
    this.withEffect(this.effect||10,()=>this.vessel(x,-.93,z,[[0,.28],[.14,.383],[.407,.39],[.72,.383],[.89,.291]],tint,8,true));
  }
  memento(make:()=>void) {this.withEffect(12,make);}
  swing(i:0|1,a:Point,c:Point,angle:number,make:()=>void) {
    const p=this.local(...a),q=this.local(...c);
    this.fulcrum[i].set(...p,angle);
    this.hinge[i].set(q[0]-p[0],q[1]-p[1],q[2]-p[2]).normalize();
    this.withEffect(13+i,make);
  }
  spill(make:()=>void) {this.withEffect(15,make);}
  sluice(make:()=>void) {this.withEffect(16,make);}
  parchment(make:()=>void){this.withEffect(17,make);}
  signal(slot:number,make:()=>void){this.withEffect(81+slot,make);}
  guardRing(make:()=>void){this.withEffect(84,make);}
  ward(make:()=>void){this.withEffect(85,make);}
  flyingPaper(make:()=>void){this.withEffect(86,make);}
  lockLeaf(index:number,make:()=>void){this.withEffect(87+index,make);}
  launch(index:number,make:()=>void) {this.withEffect(201+index*2,make);}
  private withEffect(mode:number,make:()=>void) {
    const old=this.effect;
    this.effect=mode;
    try { make(); } finally { this.effect=old; }
  }
  flame(y:number,make:()=>void) {
    const old=this.effect;
    this.effect=20;this.fireY=y;
    try { make(); } finally { this.effect=old; }
  }
  face(color:number,pts:Point[],gain=1,glow=false,wind?:number[]) {
    if(pts.length<3) return;
    const count=this.vertices+(pts.length-2)*3;
    if(count*3>this.xyz.length) {
      const length=Math.max(count,this.rgba.length/2);
      const positions=new Float32Array(length*3),inks=new Uint8Array(length*4);
      positions.set(this.xyz);inks.set(this.rgba);
      this.xyz=positions;this.rgba=inks;
    }
    const k=gain/1.1;
    const cr=Math.min(255,(color>>>16)*k+.5),cg=Math.min(255,((color>>8)&255)*k+.5),cb=Math.min(255,(color&255)*k+.5);
    const mode=this.effect>200 ? this.effect+Number(glow) : this.effect ||
      (glow?1:color===this.wall?2:color===this.floor&&this.room.light==='sand'?9:color===this.floor || color===this.edge?3:0);
    const e=this.frame?.elements;
    for(let i=1;i<pts.length-1;i++) {
      for(let j=0;j<3;j++) {
        const id=j===0?0:i+j-1;
        const [x,y,z]=pts[id],a=this.vertices*3,b=this.vertices*4;
        this.xyz[a]=e?x*e[0]+y*e[4]+z*e[8]+e[12]:x;
        this.xyz[a+1]=e?x*e[1]+y*e[5]+z*e[9]+e[13]:y;
        this.xyz[a+2]=e?x*e[2]+y*e[6]+z*e[10]+e[14]:z;
        this.rgba[b]=cr;this.rgba[b+1]=cg;this.rgba[b+2]=cb;
        this.rgba[b+3]=wind ? 100+Math.round(100*wind[id]) : mode===10?(y<-.78||y>-.174?10:11) :
          mode===20 ? 20+Math.round(60*Math.min(1,Math.max(0,y-this.fireY))) : mode;
        this.vertices++;
      }
    }
  }
  /** 从底向上连接水平截面，支持偏心石峰、器皿和内收倒角。 */
  loft(col:number, rings:Point[][],glow=false,variation=0) {
    const n=rings[0].length;
    for(let i=1;i<rings.length;i++) for(let j=0;j<n;j++) {
      const k=(j+1)%n,a=rings[i-1],b=rings[i];
      this.face(col,[a[j],b[j],b[k],a[k]],1-variation*this.random(),glow);
    }
    this.face(col,rings[0],.8,glow);
    this.face(col,[...rings.at(-1)!].reverse(),1.06,glow);
  }
  block(x:number,y:number,z:number,w:number,h:number,d:number,col:number,bevel=.055,yaw=0,glow=false) {
    const b=Math.min(bevel,w*.16,h*.26,d*.16),cs=Math.cos(yaw),sn=Math.sin(yaw);
    const ring=(dy:number,inset:number):Point[]=>{
      const a=w/2-inset,c=d/2-inset;
      const points=b>.08?[[-a+b,-c],[a-b,-c],[a,-c+b],[a,c-b],[a-b,c],[-a+b,c],[-a,c-b],[-a,-c+b]]
        :[[-a,-c],[a,-c],[a,c],[-a,c]];
      return points.map(([u,v])=>[x+cs*u+sn*v,y+dy,z+cs*v-sn*u]);
    };
    this.loft(col,b>0?[ring(0,0),ring(h-b,0),ring(h,b)]:[ring(0,0),ring(h,0)],glow);
  }
  /** y 为每层的相对高度，后两个数为半径和轴线偏移。 */
  vessel(x:number,y:number,z:number,profile:number[][],color:number,sides=8,glow=false) {
    this.loft(color,profile.map(([dy,r,dx=0])=>Array.from({length:sides},(_,i):Point=>{
      const a=tau*i/sides;
      return [x+dx+Math.cos(a)*r,y+dy,z+Math.sin(a)*r];
    })),glow,.12);
  }
  rock(x:number,y:number,z:number,w:number,h:number,d:number,col=this.wall,lean=0) {
    const n=5+Math.floor(3*this.random()),a=this.random()*tau;
    const ring=(dy:number,scale:number):Point[]=>Array.from({length:n},(_,i)=>{
      const t=i*tau/n+a,k=(.8+.27*this.random())*.5*scale;
      return [x+lean*dy+w*k*Math.cos(t),y+h*(dy+(this.random()-.5)*.135),z+d*k*Math.sin(t)];
    });
    this.loft(col,[ring(-.07,.98),ring(.48+this.random()*.29,1.05),ring(.97,.48+this.random()*.4)],false,.23);
  }
  relief(x:number,y:number,z:number,points:number[][],thickness:number,col:number,glow=false) {
    if(thickness>2) throw new RangeError('门楣浮雕超出石门厚度');
    const layer=(dz:number)=>points.map(([u,v]):Point=>[x+u,y+v,z+dz]);
    const a=layer(0),b=layer(thickness);
    this.face(col,b,1,glow);
    if(this.frame) this.face(col,[...a].reverse(),.84,glow);
    for(let j=0;j<a.length;j++){
      const k=(j+1)%a.length;
      this.face(col,[a[j],a[k],b[k],b[j]],.73,glow);
    }
  }
  get vertexCount(){return this.vertices;}
  /** 只分出需要刚体运动的构件。沿用本室的坐标、材质、灯光和贴图。 */
  part(name:string,build:()=>void) {
    const start=this.vertices,air=this.sources.length,text=this.inscriptions;
    this.inscriptions=undefined;
    build();
    this.moving.push({name,geo:this.geometry(start),air:this.sources.splice(air),text:this.inscriptions});
    this.vertices=start;
    this.inscriptions=text;
  }
  geometry(start=0):T.BufferGeometry {
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.BufferAttribute(this.xyz.slice(start*3,this.vertices*3),3));
    geo.setAttribute('ink',new T.BufferAttribute(this.rgba.slice(start*4,this.vertices*4),4,true));
    geo.computeVertexNormals();
    return geo;
  }
  finish():T.Mesh {
    const geo=this.geometry();
    const r=this.room;
    const ground=(this.ground??new GroundPaint(r)).texture(),elevation=heightPaint(r);
    while(this.lamps.length<10) { this.lamps.push(new T.Vector4());this.dyes.push(new T.Color(0)); }
    const material=new T.ShaderMaterial({
      uniforms:{orbit:{value:this.orbit},lamps:{value:this.lamps},dyes:{value:this.dyes},time:this.time,axle:{value:this.axle},
        gate:{value:this.gate},gateTint:{value:this.gateTint},guides:{value:this.guides},stairs:{value:this.stairs},passage:this.passage,elevation:{value:elevation},
        fulcrum:{value:this.fulcrum},hinge:{value:this.hinge},strikes:{value:this.strikes},struck:this.struck,
        vestibule:{value:r.front&&r.setting!=='inn'?r.setting==='wick'?1:.68:0},
        enclosed:{value:['spring','moon','sand'].includes(r.light)?0:r.light==='camp'?.52:1},
        release:this.release,after:this.after,readAmount:this.read,groundPaint:{value:ground},footprint:{value:new T.Vector4(r.x,r.z,r.w,r.d)},
        ceiling:{value:new T.Vector2(r.light==='sand'||r.light==='moon'?0:r.height,r.raised?1:0)},
        haze:{value:rgb(palette(r)[4])},farEnd:{value:r.light==='moon'?95:r.light==='sand'?73:59}},
      vertexShader,fragmentShader,side:T.DoubleSide,toneMapped:false,
    });
    material.addEventListener('dispose',()=>{ground.dispose();elevation.dispose();});
    const out=new T.Mesh(geo,material);
    out.position.set(r.x,0,r.z);
    out.name=r.name;
    for(const part of this.moving){
      const m=new T.Mesh(part.geo,material);
      m.name=part.name;
      part.text?.attach(m);
      if(part.air.length)m.add(roomAir(part.air,this.time));
      out.add(m);
    }
    this.inscriptions?.attach(out);
    if(this.sources.length)out.add(roomAir(this.sources,this.time));
    return out;
  }
}
