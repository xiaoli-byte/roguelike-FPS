/**
 * 特效线的批渲染（Unity M_Fx_Line：LineRenderer 面向相机、拉伸贴图 T_Fx_Line、加法、HDR × 1.5；垫底线是同一个着色器的普通混合版）。
 * 每帧 begin → 若干 seg / poly → end，全部写进同一个动态 BufferGeometry，一次绘制。
 * 宽度是**全宽**（同 LineRenderer.startWidth），颜色是 sRGB（同 Unity Color，这里换成线性再上 GPU），透明度原样。
 * 横截面 = T_Fx_Line 的像素公式（FxTextures.LinePixel）：clamp(0.6·exp(−4.5x²) + 0.55·exp(−40x²))，x = 横向 −1..1。
 */
import * as THREE from 'three';
import { srgbToLinear } from './color';
import type { FxRgba } from './presets';

const VERT = /* glsl */ `
attribute vec4 aColor;
attribute float aAcross;
varying vec4 vColor;
varying float vAcross;
#include <fog_pars_vertex>
void main() {
  vColor = aColor;
  vAcross = aAcross;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const frag = (additive: boolean, bright: number) => /* glsl */ `
varying vec4 vColor;
varying float vAcross;
#include <fog_pars_fragment>
void main() {
  float x = vAcross;
  float prof = clamp(exp(-x * x * 4.5) * 0.6 + exp(-x * x * 40.0) * 0.55, 0.0, 1.0);
  vec3 col = vColor.rgb * ${bright.toFixed(2)};
  float a = vColor.a * prof;
  if (a < 0.002) discard;
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogF = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
  #else
    float fogF = smoothstep(fogNear, fogFar, vFogDepth);
  #endif
  ${additive ? 'a *= 1.0 - fogF;' : 'col = mix(col, fogColor, fogF);'}
#endif
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
}
`;

const _side = new THREE.Vector3();

export class LineBatch {
  readonly mesh: THREE.Mesh;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly acr: Float32Array;
  private readonly aPos: THREE.BufferAttribute;
  private readonly aCol: THREE.BufferAttribute;
  private readonly aAcr: THREE.BufferAttribute;
  private readonly geo = new THREE.BufferGeometry();
  private count = 0;
  private last = 0;
  private cx = 0;
  private cy = 0;
  private cz = 0;

  /** additive = 特效线（加法，亮度 1.5）；否则垫底线（普通混合，亮度 1） */
  constructor(readonly capacity: number, readonly additive: boolean) {
    const v = capacity * 4;
    this.pos = new Float32Array(v * 3);
    this.col = new Float32Array(v * 4);
    this.acr = new Float32Array(v);
    const idx = new Uint16Array(capacity * 6);
    for (let q = 0; q < capacity; q++) {
      const b = q * 4, o = q * 6;
      idx.set([b, b + 1, b + 2, b, b + 2, b + 3], o);
    }
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage);
    this.aAcr = new THREE.BufferAttribute(this.acr, 1);
    for (let q = 0; q < capacity; q++) this.acr.set([-1, 1, 1, -1], q * 4);
    this.geo.setAttribute('position', this.aPos);
    this.geo.setAttribute('aColor', this.aCol);
    this.geo.setAttribute('aAcross', this.aAcr);
    this.geo.setIndex(new THREE.BufferAttribute(idx, 1));
    this.geo.setDrawRange(0, 0);
    this.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    const mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog]),
      vertexShader: VERT,
      fragmentShader: frag(additive, additive ? 1.5 : 1),
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: true,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.SrcAlphaFactor,
      blendDst: additive ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    // Unity：垫底线队列 +5、特效线 +6（都在加法粒子 +4 之后）
    this.mesh.renderOrder = additive ? 22 : 21;
    this.mesh.name = additive ? 'fx.lines' : 'fx.lines.back';
  }

  get used(): number {
    return this.count;
  }

  begin(cam: THREE.Vector3): void {
    this.count = 0;
    this.cx = cam.x;
    this.cy = cam.y;
    this.cz = cam.z;
  }

  /** 一段 a → b：全宽 w0 / w1，两端颜色 c0 / c1（sRGB + 透明度） */
  seg(a: THREE.Vector3, b: THREE.Vector3, w0: number, w1: number, c0: FxRgba, c1: FxRgba): void {
    this.quad(a.x, a.y, a.z, b.x, b.y, b.z, w0 * 0.5, w1 * 0.5, c0, c1);
  }

  /** 折线（LineRenderer 多点）：宽度、颜色按累计长度在两端之间插值 */
  poly(pts: readonly THREE.Vector3[], n: number, w0: number, w1: number, c0: FxRgba, c1: FxRgba): void {
    if (n < 2) return;
    let total = 0;
    for (let i = 1; i < n; i++) total += pts[i].distanceTo(pts[i - 1]);
    if (!(total > 1e-6)) return;
    let s = 0;
    const ca = { r: 0, g: 0, b: 0, a: 0 }, cb = { r: 0, g: 0, b: 0, a: 0 };
    for (let i = 1; i < n; i++) {
      const s1 = s + pts[i].distanceTo(pts[i - 1]);
      const t0 = s / total, t1 = s1 / total;
      lerpC(c0, c1, t0, ca);
      lerpC(c0, c1, t1, cb);
      const a = pts[i - 1], b = pts[i];
      this.quad(a.x, a.y, a.z, b.x, b.y, b.z, (w0 + (w1 - w0) * t0) * 0.5, (w0 + (w1 - w0) * t1) * 0.5, ca, cb);
      s = s1;
    }
  }

  private quad(ax: number, ay: number, az: number, bx: number, by: number, bz: number, ha: number, hb: number, c0: FxRgba, c1: FxRgba): void {
    if (this.count >= this.capacity) return;
    if (!(c0.a > 0.001 || c1.a > 0.001) || !(ha > 0 || hb > 0)) return;
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const vx = (ax + bx) * 0.5 - this.cx, vy = (ay + by) * 0.5 - this.cy, vz = (az + bz) * 0.5 - this.cz;
    _side.set(dy * vz - dz * vy, dz * vx - dx * vz, dx * vy - dy * vx);
    const len = _side.length();
    if (len < 1e-9) return;
    const sx = _side.x / len, sy = _side.y / len, sz = _side.z / len;
    const q = this.count++;
    let o = q * 12;
    const p = this.pos;
    p[o] = ax - sx * ha; p[o + 1] = ay - sy * ha; p[o + 2] = az - sz * ha;
    p[o + 3] = ax + sx * ha; p[o + 4] = ay + sy * ha; p[o + 5] = az + sz * ha;
    p[o + 6] = bx + sx * hb; p[o + 7] = by + sy * hb; p[o + 8] = bz + sz * hb;
    p[o + 9] = bx - sx * hb; p[o + 10] = by - sy * hb; p[o + 11] = bz - sz * hb;
    o = q * 16;
    const c = this.col;
    const r0 = lin(c0.r), g0 = lin(c0.g), b0 = lin(c0.b), a0 = clamp01(c0.a);
    const r1 = lin(c1.r), g1 = lin(c1.g), b1 = lin(c1.b), a1 = clamp01(c1.a);
    c[o] = r0; c[o + 1] = g0; c[o + 2] = b0; c[o + 3] = a0;
    c[o + 4] = r0; c[o + 5] = g0; c[o + 6] = b0; c[o + 7] = a0;
    c[o + 8] = r1; c[o + 9] = g1; c[o + 10] = b1; c[o + 11] = a1;
    c[o + 12] = r1; c[o + 13] = g1; c[o + 14] = b1; c[o + 15] = a1;
  }

  end(): void {
    const n = this.count;
    if (n > 0 || this.last > 0) {
      const v = Math.max(n, 1) * 4;
      this.aPos.clearUpdateRanges();
      this.aPos.addUpdateRange(0, v * 3);
      this.aPos.needsUpdate = true;
      this.aCol.clearUpdateRanges();
      this.aCol.addUpdateRange(0, v * 4);
      this.aCol.needsUpdate = true;
    }
    this.last = n;
    this.geo.setDrawRange(0, n * 6);
  }
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const lin = (c: number) => srgbToLinear(clamp01(c));

function lerpC(a: FxRgba, b: FxRgba, t: number, out: FxRgba): FxRgba {
  out.r = a.r + (b.r - a.r) * t;
  out.g = a.g + (b.g - a.g) * t;
  out.b = a.b + (b.b - a.b) * t;
  out.a = a.a + (b.a - a.a) * t;
  return out;
}
