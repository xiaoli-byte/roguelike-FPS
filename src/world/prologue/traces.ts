import * as T from 'three';

// 同一张四边形按步距复用。水面露出短弧与次波，沙土上留带鞋跟的凹痕，慢慢被风抹平。
export function trail(parent:T.Group,water:boolean) {
  const span=water?1.49:11.8;
  const count=water?10:30;
  const stamps=new T.InstancedBufferAttribute(new Float32Array(count*4),4).setUsage(T.DynamicDrawUsage);
  const elapsed={value:0};
  const geo=new T.InstancedBufferGeometry();
  geo.setIndex([0,1,2,2,3,0]);
  geo.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0,1,-1,0,1,1,0,-1,1,0],3));
  geo.setAttribute('stamp',stamps);
  geo.instanceCount=0;
  const mat=new T.ShaderMaterial({
    uniforms:{elapsed,span:{value:span}},
    transparent:true,depthWrite:false,toneMapped:false,side:T.DoubleSide,forceSinglePass:true,
    vertexShader:`
      uniform float elapsed,span;
      attribute vec4 stamp;
      varying vec2 p;
      varying float phase;
      void main(){
        phase=(elapsed-stamp.z)/span;
        p=position.xy;
        vec2 offset=${water?'p*1.672':'p*vec2(.157,.253)'};
        float s=sin(stamp.w),c=cos(stamp.w);
        offset=mat2(c,s,-s,c)*offset;
        vec3 pos=vec3(stamp.x+offset.x,${water?'.017':'.014'},stamp.y+offset.y);
        gl_Position=phase>=1.?vec4(3.,3.,3.,1.):projectionMatrix*viewMatrix*vec4(pos,1.);
      }
    `,
    fragmentShader:`
      varying vec2 p;
      varying float phase;
      void main(){
        ${water?`
          float a=atan(p.y,p.x),r=length(p)+sin(7.*a+phase*5.)*.009;
          float w=max(fwidth(r),.008);
          float front=.059+.895*(1.-pow(1.-phase,1.45));
          float lip=1.-smoothstep(.009,.015+w,abs(r-front));
          float foam=1.-smoothstep(.011,.026+w,abs(r-front*.641));
          float g=cos(a*5.+phase*3.)+.53*sin(a*17.-.7);
          float alpha=(lip*(.34+.29*smoothstep(-.24,.67,g))+.41*foam*step(.052,g))*(1.-phase);
          vec3 tint=vec3(.55,.89,1.);
        `:`
          vec2 q=p+vec2(0.,.25);
          float tip=max(abs(q.x)*1.32+q.y*.085,abs(q.y)*1.76);
          float toe=max(tip,(abs(q.x)+abs(q.y))*1.03);
          float heel=max(1.68*abs(p.x),abs(p.y-.626)*4.);
          float d=min(toe,heel);
          float scuff=fract(sin(dot(floor(p*19.),vec2(91.6,42.51)))*155.41);
          float fade=smoothstep(.09,1.,phase);
          float edge=d+.137*scuff+.38*fade;
          float ridge=step(.81,edge)*step(p.x,.03);
          float tread=step(.63,fract(4.*p.y+abs(p.x)*.31));
          vec3 tint=mix(vec3(.469,.243,.169),vec3(1.,.827,.491),ridge);
          float alpha=(1.-smoothstep(.924,1.094,edge))*(.65-.29*tread)*(1.-fade);
        `}
        gl_FragColor=sRGBTransferEOTF(vec4(tint,alpha));
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh=new T.Mesh(geo,mat);
  mesh.name=water?'寒泉 · 涟漪':'沙口 · 足印';
  mesh.frustumCulled=false;
  mesh.visible=false;
  parent.add(mesh);

  let x0=0,z0=0,ready=false,index=0,last=-span;
  const stride=water?.883:.763;
  return (dt:number,{x,y,z}:T.Vector3)=>{
    elapsed.value+=dt;
    mesh.visible=elapsed.value-last<span;
    const dx=x-x0,dz=z-z0,length=Math.hypot(dx,dz);
    const pier=water && x>-4.59 && x<-1.39 && z>.219 && z<10.9;
    // 跳跃、走上栈桥以及传送时断开足迹，避免两地之间出现一条直线。
    if(!ready || y>.087 || pier || length>2.8){
      ready=true;x0=x;z0=z;
      return;
    }
    if(length<stride)return;
    const nx=dx/length,nz=dz/length;
    while(Math.hypot(x-x0,z-z0)>=stride){
      x0+=nx*stride;z0+=nz*stride;
      const side=index%2?-1:1,shift=side*(water?.131:.147);
      stamps.setXYZW(index,x0-nz*shift,z0+nx*shift,elapsed.value,Math.atan2(dx,-dz)+side*.102);
      index=(index+1)%count;
      geo.instanceCount=Math.min(count,geo.instanceCount+1);
    }
    mesh.visible=true;
    last=elapsed.value;
    stamps.needsUpdate=true;
  };
}
