import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

/**
 * 实时景深。只对演武台以外的几何体采样深度，避免虚焦颜色渗到角色轮廓、发梢和粒子上。
 * 和战斗共用 WebGL 上下文。低画质直接绘制，跳过离屏纹理与散景采样。
 */
export class CourtLens {
  private readonly target = new THREE.WebGLRenderTarget(1, 1, {
    depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType),
    generateMipmaps: false,
  });

  private readonly mat = new THREE.ShaderMaterial({
    uniforms: {
      field: { value: this.target.texture },
      depth: { value: this.target.depthTexture },
      nearFar: { value: new THREE.Vector2() },
      pupil: { value: new THREE.Vector2() },
      focus: { value: 4 },
    },
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    vertexShader: `
      varying vec2 st;
      void main() {
        st = uv;
        gl_Position = vec4(position.xy, 0., 1.);
      }`,
    fragmentShader: `
      varying vec2 st;
      uniform sampler2D field, depth;
      uniform vec2 nearFar, pupil;
      uniform float focus;
      void main() {
        float z = texture2D(depth, st).r;
        float d = nearFar.x * nearFar.y / mix(nearFar.y, nearFar.x, z);
        vec2 radius = pupil * clamp(1. - focus / d, .0, .94);
        vec3 rgb = texture2D(field, st).rgb;
        float w = 1.;
        // 旋转圆盘采样，日轮与灯火保留比暗部稍多的亮度。
        vec2 v = vec2(1., 0.);
        for (int i = 0; i < 14; i++) {
          v = mat2(-.73737,.67549,-.67549,-.73737) * v;
          vec3 c = texture2D(field, st + v * radius * sqrt((float(i)+.5)/14.)).rgb;
          float k = 1. + dot(c,c) * .28;
          rgb += c * k;
          w += k;
        }
        rgb /= w;
        float valley = smoothstep(8., 26., d) * (1. - smoothstep(42., 105., d));
        rgb = mix(rgb, vec3(.78,.285,.155), valley * .113);
        rgb *= mix(vec3(.72,.79,.88), vec3(1.), smoothstep(.027,.48,rgb.r));
        gl_FragColor = vec4(rgb,1.);
        #include <colorspace_fragment>
      }`,
  });

  private readonly quad = new FullScreenQuad(this.mat);

  draw(r: THREE.WebGLRenderer, world: THREE.Scene, camera: THREE.PerspectiveCamera, zoom: number,
    quality: 'low' | 'medium' | 'high'): void {
    if (quality === 'low') {
      r.render(world, camera);
      r.clearDepth();
      return;
    }
    const { width, height } = r.domElement;
    const scale = Math.min(quality === 'high' ? .84 : .675, 1260 / height);
    this.target.setSize(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
    const old = r.getRenderTarget();
    try {
      r.setRenderTarget(this.target);
      r.clear();
      r.render(world, camera);
    } finally {
      r.setRenderTarget(old);
    }
    const k = .0047 + .0041 * zoom;
    this.mat.uniforms.nearFar.value.set(camera.near, camera.far);
    this.mat.uniforms.focus.value = Math.hypot(camera.position.x, camera.position.z) - .15;
    this.mat.uniforms.pupil.value.set(k * height / width, k);
    this.quad.render(r);
  }

  dispose(): void {
    this.quad.dispose();
    this.mat.dispose();
    this.target.dispose();
  }
}
