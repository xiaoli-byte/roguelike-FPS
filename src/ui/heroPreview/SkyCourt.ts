import * as THREE from 'three';
import { FallingLeaves, mapleGrove } from './CourtFoliage';
import { CourtLens } from './CourtLens';
import { buildTerrace, hangingLantern } from './CourtTerrace';
import { buildLandscape } from './CourtLandscape';

/** 演武台外的天穹。光晕、晚霞和流云取自视线方向，绕行时与山峰保留真实视差。 */
function heavens() {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, toneMapped: false,
    uniforms: { time: { value: 0 } },
    vertexShader: `
      varying vec3 world;
      void main() {
        world = (modelMatrix * vec4(position, 1.)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.);
      }`,
    fragmentShader: `
      uniform float time;
      varying vec3 world;
      float hash(vec2 p) {
        vec3 p3 = fract(p.xyx * vec3(.1031,.1030,.0973));
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }
      float noise(vec2 p) {
        vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1)),f.x),f.y);
      }
      float cloud(vec2 p) {
        float a=0., w=.56;
        for(int i=0;i<4;i++){
          a+=noise(p)*w;
          p=mat2(1.81,.83,-.8,1.81)*p;
          w*=.51;
        }
        return a;
      }
      void main(){
        vec3 d=normalize(world-cameraPosition);
        vec2 p=vec2(d.x,d.y);
        float sun=distance(d,normalize(vec3(.0,.132,-1.)));
        float glow=exp(-sun*4.);
        float h=smoothstep(-.052,.295,p.y);
        vec3 c=mix(vec3(.97,.71,.49),vec3(.08,.24,.34),h);
        c=mix(c,vec3(1.,.57,.29),.85*glow);
        float band=cloud(p*vec2(8.,36.)+vec2(time*.024,4.));
        float curls=cloud(p*vec2(3.,17.)+vec2(time*.012,2.)+band*.87);
        float amount=smoothstep(.38,.74,curls)*smoothstep(-.04,.16,p.y);
        c=mix(c,mix(vec3(.26,.21,.34),vec3(1.,.48,.18),glow),amount*.68);
        c+=vec3(1.,.73,.36)*pow(glow,1.35)*.56;
        c+=vec3(.27,.16,.09)*smoothstep(.5,.91,band);
        c=mix(c,vec3(1.,.99,.83),1.-smoothstep(.071,.073,sun));
        c=mix(c,vec3(.99,.55,.33),smoothstep(.58,.73,band)*.34*glow);
        c=mix(c,vec3(.10,.26,.32),1.-smoothstep(-.24,.05,p.y));
        gl_FragColor=sRGBTransferEOTF(vec4(c,1.));
        #include <colorspace_fragment>
      }`,
  });
  const sphere = new THREE.Mesh(new THREE.SphereGeometry(135, 40, 20), mat);
  sphere.renderOrder = -100;
  return sphere;
}

export class SkyCourt {
  readonly world = new THREE.Scene();
  private readonly lens = new CourtLens();
  private readonly leaves = new FallingLeaves();
  private readonly sky = heavens();

  private readonly lanterns: THREE.Mesh[] = [];
  private readonly halos: THREE.Sprite[] = [];

  constructor(scene: THREE.Scene, glow: THREE.Texture) {
    this.world.name = 'sky-court';
    this.world.add(this.sky, buildLandscape(), buildTerrace(), mapleGrove());
    scene.add(this.leaves.mesh);
    const light = (parent: THREE.Object3D, x: number, y: number, z: number, size: number, color: number) => {
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glow, color, transparent: true, depthWrite: false,
        blending: THREE.AdditiveBlending, toneMapped: false,
      }));
      halo.position.set(x, y, z);
      halo.scale.set(size, size, 1);
      parent.add(halo);
      this.halos.push(halo);
    };
    for (const side of [-1, 1]) {
      const lamp = hangingLantern();
      lamp.position.set(side * 1.539, 2.37, -1.54);
      this.lanterns.push(lamp);
      this.world.add(lamp);
      light(lamp, 0, -.513, .189, .82, 0xff8735);
      light(this.world, side * 1.31, .374, -.815, .77, 0xff9c37);
    }
  }

  update(t: number, theme: THREE.Color, surge: number, home: number, calm: boolean): void {
    const wind = calm ? 0 : t;
    this.sky.material.uniforms.time.value = wind;
    this.leaves.mesh.visible = !calm;
    if (!calm) this.leaves.update(wind);
    this.lanterns.forEach((lamp, i) => {
      lamp.rotation.z = .084 * Math.sin(wind * 1.43 + i * 2) + .05 * Math.sin(wind * 2.11);
      lamp.rotation.x = .045 * Math.cos(wind + i);
    });
    this.halos.forEach((halo, i) => {
      halo.material.opacity = .71 + .09 * Math.sin(4.1 * wind + i) + .06 * Math.sin(12.71 * wind - i);
    });
  }

  draw(r: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, zoom: number, quality: 'low' | 'medium' | 'high'): void {
    this.lens.draw(r, this.world, camera, zoom, quality);
  }

  dispose(): void {
    this.lens.dispose();
    this.leaves.dispose();
    this.world.removeFromParent();
    this.world.traverse(o => {
      if (o instanceof THREE.Sprite) o.material.dispose();
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        o.material.dispose();
      }
    });
  }
}
