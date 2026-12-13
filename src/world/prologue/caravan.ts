import * as T from 'three';
import { Stone,tau,type Point } from './stone';
import type { Hall } from './palace';
import { bark,brass,cable,gild,metal,patina,rod,sides,silk,vermilion,wine } from './craft';

// 四头骆驼和三根引绳共用一张蒙皮。绳首跟着笼头，绳尾跟着前一头的鞍架。
type Part={end:number;bone:number;other?:number;left?:number;right?:number};
type Tick=(time:number,travel:number,weight:number)=>void;
const coats=[0x874033,0xba723d,0xae5836,0x673335];
const lengths=[1,.923,.817,1.063];
const span=4.276;
const hip=1.61,ankle=.143,half=(hip-ankle)*.5,kink=.273;
const boneLength=Math.hypot(half,kink),restAngle=Math.atan2(kink,half);

function silhouette(b:Stone,coat:number,fabric:number,lead:boolean){
  // 沿胸腹放样，臀、腹、肩的横截面与腿根衔接。
  b.loft(coat,[
    [-1.315,1.71,.166,.254],[-1.122,1.713,.454,.498],[-.812,1.691,.538,.618],
    [-.374,1.599,.529,.642],[.294,1.601,.566,.667],[.866,1.702,.471,.521],
    [1.068,1.782,.392,.423],[1.221,1.758,.307,.289],
  ].map(([x,y,w,h])=>Array.from({length:10},(_,i):Point=>[x,y+h*Math.cos(i*tau/10),w*Math.sin(i*tau/10)])),false,.117);
  for(const d of sides) {
    b.vessel(d*.52,1.937,0,[[0,.499],[.423,.403,-.02],[.626,.275,-.09],[.742,.136,-.152],[.78,.049,-.181]],coat,8);
    for(const side of sides){
      const z=.31*side,u=.858*d;
      rod(b,[u,1.759,z],[u,1.386,z],.296,coat,.241,8);
    }
    // 鞍毯上的两道锁边、皮带、侧袋、小铜铃。
    const z=d*.561;
    b.block(-.056,1.257,z*.786,1.366,.864,.204,fabric,.055);
    for(const y of [1.297,1.394])b.block(-.056,y,z,1.327,.035,.037,silk,.008);
    for(const x of [-.651,.546])b.block(x,1.311,z,.063,.784,.077,bark,.013);
    b.block(-.069,1.461,z*1.194,.998,.623,.349,0x663337,.056);
    b.block(-.069,1.771,z*1.507,1.059,.252,.069,fabric,.026);
    for(const x of [-.389,.257]){
      b.block(x,1.463,d*.879,.076,.602,.047,metal,.012);
      b.block(x,1.689,d*.901,.119,.114,.023,brass,.007);
    }
    rod(b,[-.53,2.043,z],[.397,2.039,z],.169,lead?patina:silk,.159,8);
    for(const x of [-.24,.161])rod(b,[x,2.046,z],[x+.047,2.046,z],.176,bark,.176,8);
    b.vessel(-.577,1.042,z,[[0,.066],[.091,.052],[.176,.019],[.237,.014]],gild,7);
  }
  // 蹄下两层薄影只随水平位移。顶点着色器把它们贴回沙脊，无需额外阴影纹理。
  for(const shade of [0,1]){
    b.face(shade?0x7d3a2b:0x9e5136,Array.from({length:14},(_,j):Point=>[
      .213+(1.884-.441*shade)*Math.cos(j*tau/14),-.175+shade*.067,
      .259+(.828-.311*shade)*Math.sin(j*tau/14),
    ]));
  }
  rod(b,[.884,1.449,0],[1.348,1.944,0],.411,coat,.31,9);
  rod(b,[1.283,1.824,0],[1.651,2.866,0],.324,coat,.162,9);
  rod(b,[1.452,2.277,0],[1.519,2.436,0],.278,lead?vermilion:wine,.269,10);
  rod(b,[1.499,2.387,0],[1.524,2.444,0],.275,brass,.272,9);
  b.vessel(1.714,2.012,0,[[0,.087],[.066,.083],[.143,.052],[.241,.018]],brass,7);
}

function head(b:Stone,coat:number){
  const muzzle:Point=[2.169,2.799,0];
  rod(b,[1.586,2.844,0],[1.838,2.876,0],.216,coat,.226,9);
  rod(b,[1.771,2.904,0],muzzle,.208,coat,.14,9);
  rod(b,[2.108,2.815,0],[2.223,2.777,0],.154,0x6a342f,.099,8);
  rod(b,[1.974,2.851,0],[2.024,2.838,0],.189,wine,.184,9);
  for(const d of sides){
    rod(b,[1.584,2.962,.106*d],[1.463,3.201,.203*d],.086,coat,.018,7);
    rod(b,[1.806,2.917,.177*d],[1.826,2.912,.231*d],.042,bark,.035,6);
    rod(b,[1.59,2.816,d*.162],[1.994,2.774,d*.176],.018,brass,.023);
    rod(b,[1.712,3.042,d*.118],[1.664,2.621,d*.136],.025,wine);
  }
}

function leg(b:Stone,coat:number,d:number,lateral:number,i:number,root:T.Bone,part:(bone:T.Bone)=>void,tick:Tick[]) {
  const scale=lengths[i],x=.858*d,z=.294*lateral;
  const a:Point=[x,hip,z],k:Point=[x+kink*d,ankle+half,z],c:Point=[x,ankle,z];
  const upper=new T.Bone(),lower=new T.Bone(),foot=new T.Bone();
  root.add(upper);upper.add(lower);lower.add(foot);
  upper.position.set(...a).multiplyScalar(scale);
  lower.position.set(kink*d*scale,-half*scale,0);
  foot.position.set(-kink*d*scale,-half*scale,0);
  rod(b,a,k,.226,coat,.117,8);
  b.vessel(k[0],k[1]-.123,z,[[0,.112],[.131,.143],[.219,.102]],coat,7);
  part(upper);
  rod(b,k,c,.102,coat,.068,7);
  rod(b,[x+.047*d,.294,z],c,.088,0x6d352c,.093);
  part(lower);
  rod(b,c,[x+.12,.061,z],.091,coat,.111,7);
  b.block(x+.091,0,z,.302,.099,.194,bark,.043);
  part(foot);

  // 同侧前后腿接近同步，着地段的脚掌抵消根节点平移。摆动段用两节等长的腿骨解出膝角。
  tick.push((_,travel,weight)=>{
    const stride=1.086*scale;
    const u=(travel/stride+(lateral>0?.5:0)+(d>0?.079:0)+.217*i)%1;
    const v=Math.max(0,(u-.63)/.37);
    const forward=(.315-u+v*v*(3-2*v))*stride*weight;
    const lift=.173*scale*Math.sin(v*Math.PI)**2*weight;
    const down=root.position.y+(hip-ankle)*scale-lift;
    const halfAngle=Math.acos(Math.min(1,Math.hypot(down,forward)/(2*boneLength*scale)));
    const line=Math.atan2(forward,down);
    const bend=d*(halfAngle-restAngle);
    upper.rotation.z=line+bend;
    lower.rotation.z=-2*bend;
    foot.rotation.z=-line+bend+.132*Math.sin(v*tau)*weight;
  });
}

export function caravan(g:T.Group,r:Hall) {
  const b=new Stone(r,{value:0}),bones:T.Bone[]=[],parts:Part[]=[],ticks:Tick[]=[];
  const pack:T.Bone[]=[],bridles:T.Bone[]=[];
  function part(bone:T.Bone) {
    if(!bones.includes(bone))bones.push(bone);
    parts.push({end:b.vertexCount,bone:bones.indexOf(bone)});
  }
  for(let i=0;i<4;i++){
    const scale=lengths[i],x=span*i,coat=coats[i];
    const root=new T.Bone(),neck=new T.Bone(),tail=new T.Bone();
    pack.push(root);bridles.push(neck);
    root.position.x=x;
    neck.position.set(1.628,2.826,0).multiplyScalar(scale);
    tail.position.set(-1.181,1.896,0).multiplyScalar(scale);
    root.add(neck,tail);
    b.at(x,0,0,0,()=>{
      silhouette(b,coat,[patina,wine,0x355e75,vermilion][i],i===3);
      part(root);
      head(b,coat);
      part(neck);
      rod(b,[-1.181,1.896,0],[-1.461,.961,.063],.062,coat,.032);
      rod(b,[-1.436,1.071,.048],[-1.529,.788,.061],.041,bark,.083);
      part(tail);
      for(const d of sides)for(const s of sides)leg(b,coat,d,s,i,root,part,ticks);
    },scale);
    // 各根骨先结算身体起伏，再用该帧的髋部高度求腿长，不能沿用上一帧的位置。
    ticks.unshift((t,travel,weight)=>{
      const phase=tau*travel/(1.086*scale)+i*1.364;
      root.position.x=x+travel;
      root.position.y=scale*(.026*weight*Math.cos(phase*2)+.009*Math.sin(t*2.33+2.36*i));
      neck.rotation.z=.056*weight*Math.sin(phase+.66)+.117*Math.sin(t*.977+1.761*i);
      tail.rotation.x=.279*Math.sin(t*2.51+2.188*i);
      tail.rotation.z=.117*Math.sin(t*1.926+.749*i);
    });
  }
  for(let i=0;i<3;i++){
    const front=lengths[i],next=lengths[i+1];
    const left=span*i+1.99*front,right=span*(i+1)-.566*next;
    cable(b,[left,2.761*front,.042],[right,1.863*next,.651*next],.681,.022,bark,12);
    parts.push({end:b.vertexCount,bone:bones.indexOf(bridles[i]),other:bones.indexOf(pack[i+1]),left,right});
  }
  const geo=b.geometry(),position=geo.attributes.position;
  const skin=new Uint16Array(position.count*4),weights=new Float32Array(position.count*4);
  let j=0;
  for(const p of parts)for(;j<p.end;j++) {
    const w=p.other===undefined?0:T.MathUtils.clamp((position.getX(j)-p.left!)/(p.right!-p.left!),0,1);
    skin[j*4]=p.bone;weights[j*4]=1-w;
    skin[j*4+1]=p.other??0;weights[j*4+1]=w;
  }
  geo.setAttribute('skinIndex',new T.BufferAttribute(skin,4));
  geo.setAttribute('skinWeight',new T.BufferAttribute(weights,4));
  const mat=new T.ShaderMaterial({
    toneMapped:false,side:T.DoubleSide,
    vertexShader:`
      #include <common>
      #include <skinning_pars_vertex>
      attribute vec4 ink;
      varying vec3 hue,wn,wp;
      void main(){
        vec3 transformed=position,objectNormal=normal;
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <skinning_vertex>
        if(position.y<-.055)transformed.y=position.y<-.13?.007:.011;
        vec4 p=modelMatrix*vec4(transformed,1.);
        wp=p.xyz;wn=mat3(modelMatrix)*objectNormal;
        hue=ink.rgb*1.1;
        gl_Position=projectionMatrix*viewMatrix*p;
      }
    `,
    fragmentShader:`
      varying vec3 hue,wn,wp;
      void main(){
        vec3 n=gl_FrontFacing?normalize(wn):-normalize(wn);
        float sun=dot(n,normalize(vec3(-.48,.76,.37)));
        vec3 col=hue*(.649+.22*step(-.16,sun)+.264*step(.536,sun));
        col+=vec3(.161,.084,.016)*step(.673,sun);
        float haze=smoothstep(3.,76.,distance(cameraPosition,wp));
        col=mix(col,vec3(.922,.687,.439),.067+.869*haze);
        gl_FragColor=sRGBTransferEOTF(vec4(col,1.));
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh=new T.SkinnedMesh(geo,mat);
  mesh.name='沙口 · 四驼负灯';
  mesh.add(...pack);
  mesh.bind(new T.Skeleton(bones));
  mesh.position.set(r.x-20.195,2.096,r.z-32.674);
  mesh.boundingSphere=new T.Sphere(new T.Vector3(9.682,1.47,0),12.82);
  g.add(mesh);
  return (t:number)=>{
    // 先沿沙脊前行，临近关口慢慢收脚。不循环回到出发点，也不会在行进中突然消失。
    const stop=T.MathUtils.clamp((t-10)*.5,0,1);
    const travel=.593*(Math.min(t,10)+2*stop-stop*stop);
    const weight=1-stop*stop*(3-2*stop);
    for(const tick of ticks)tick(t,travel,weight);
  };
}
