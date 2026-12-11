/**
 * 第二章 · 北冥冻潮的活海（2-1 浪谷样片用）：冻线南边那片还活着的风暴海，和隔一阵扑上冰缘、在卷到最高处冻住的浪。
 * - LiveSea：一大张水面，顶点按几道往北推的 Gerstner 浪起伏；面是一块块的（屏幕空间求法线），浪头白沫、靠冰缘一圈拍岸的白沫。
 * - Surge：一道扑上来的浪。从远处的海面鼓起来、往北推、越推越高、卷起来，到冰缘那一刻从浪尖往下冻住（材质从水渐变成冰），
 *   冻住以后立在冰缘上成了一道新墙；过一阵化开、沉回海里（样片里循环，正式游戏里打完这间房才化）。
 *   浪里有影：浪还没冻的时候，浪身里看得见一团怪的影子。
 * - SeaRain：海上的雨（冻线北边的雨冻成了冰针，在 waveTrough.ts）。
 * 坐标同 waveTrough.ts：冰缘在 z = EDGE，往南（+z）是海。
 */
import * as THREE from 'three';
import { WORLD_UNIFORMS } from '../plateau/materials';

export const EDGE = 72;
/** 活海的基准水位（冰面在 0 上下） */
export const SEA_Y = -1.6;

/** 几道往北推的浪：方向、振幅、波长、速度、尖度 */
const WAVES: [number, number, number, number, number, number][] = [
  [0.15, -1, 1.9, 72, 11, 0.6],
  [-0.35, -1, 1.0, 31, 7.5, 0.5],
  [0.6, -1, 0.5, 15, 5, 0.4],
  [-0.1, -1, 0.25, 7, 3.3, 0.3],
];

const GLSL_WAVES = WAVES.map(([dx, dz, a, l, s, q]) => {
  const n = Math.hypot(dx, dz);
  return `  p += gerstner(xz, vec2(${(dx / n).toFixed(4)}, ${(dz / n).toFixed(4)}), ${a.toFixed(3)} * damp, ${l.toFixed(2)}, ${s.toFixed(2)}, ${q.toFixed(2)});`;
}).join('\n');

/** 靠冰缘一带的浪小一点（不然浪头会顶穿冰面） */
const damp = (z: number): number => 0.2 + 0.8 * Math.min(1, Math.max(0, (z - EDGE) / 45));

/** 海面在 (x, z) 的高度（和着色器同一组浪；浮冰、浮船跟着它起伏） */
export function seaHeight(x: number, z: number, t: number): number {
  let y = SEA_Y;
  const d = damp(z);
  for (const [dx, dz, a, l, s] of WAVES) {
    const n = Math.hypot(dx, dz), k = (2 * Math.PI) / l;
    y += a * d * Math.sin(k * ((dx / n) * x + (dz / n) * z - s * t));
  }
  return y;
}

const SEA_VS = /* glsl */ `
uniform float uTime;
varying vec3 vW;
varying float vCrest;
vec3 gerstner(vec2 p, vec2 dir, float amp, float len, float speed, float steep) {
  float k = 6.2831853 / len;
  float f = k * (dot(dir, p) - speed * uTime);
  return vec3(dir.x * steep * amp * cos(f), amp * sin(f), dir.y * steep * amp * cos(f));
}
void main() {
  vec4 w0 = modelMatrix * vec4(position, 1.0);
  vec2 xz = w0.xz;
  float damp = 0.2 + 0.8 * clamp((xz.y - ${EDGE.toFixed(1)}) / 45.0, 0.0, 1.0);
  vec3 p = vec3(0.0);
${GLSL_WAVES}
  vec3 w = vec3(w0.x + p.x, ${SEA_Y.toFixed(2)} + p.y, w0.z + p.z);
  vW = w;
  vCrest = p.y / (3.6 * damp + 0.01);
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

const SEA_FS = /* glsl */ `
uniform float uTime;
uniform float uFlash;
uniform vec3 uDeep;
uniform vec3 uMid;
uniform vec3 uFoam;
uniform vec3 uSky;
uniform vec3 uSunDir;
uniform vec3 uSun;
uniform vec3 uFogCol;
uniform vec2 uFogNF;
varying vec3 vW;
varying float vCrest;
float h(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float n(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1.0, 0.0)), u.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), u.x), u.y);
}
void main() {
  // 屏幕空间求法线：一块块的水面（和大块面的画风一路）
  vec3 N = normalize(cross(dFdx(vW), dFdy(vW)));
  if (N.y < 0.0) N = -N;
  vec3 V = normalize(cameraPosition - vW);
  float fres = 0.04 + 0.96 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
  vec3 col = mix(uDeep, uMid, smoothstep(-0.4, 0.8, vCrest));
  col *= 0.85 + 0.3 * max(dot(N, uSunDir), 0.0);
  col = mix(col, uSky, clamp(fres, 0.0, 0.35));
  // 浪头的白沫、顺着浪拉长的沫纹、靠冰缘一圈拍岸的沫
  vec2 q = vW.xz * vec2(0.12, 0.05) + vec2(0.0, uTime * 0.25);
  float streak = smoothstep(0.62, 0.8, n(q) * 0.7 + n(q * 3.1) * 0.3);
  float crest = smoothstep(0.75, 1.05, vCrest + n(vW.xz * 0.2 + uTime * 0.1) * 0.35);
  float shore = 1.0 - smoothstep(0.0, 4.5, vW.z - ${EDGE.toFixed(1)} - 1.2 * sin(vW.x * 0.07 + uTime * 1.3));
  shore *= smoothstep(0.35, 0.75, n(vW.xz * vec2(0.35, 0.8) + vec2(uTime * 0.6, -uTime * 0.9)));
  float far = 1.0 - 0.85 * smoothstep(80.0, 400.0, length(cameraPosition.xz - vW.xz));
  float foam = clamp((crest * 0.8 + streak * 0.3 * (0.4 + crest)) * far + shore * 0.9, 0.0, 1.0);
  col = mix(col, uFoam, foam);
  // 太阳在北边的冰后面：迎着看的远海上一道金
  float glint = pow(max(dot(reflect(-V, N), uSunDir), 0.0), 80.0);
  col += uSun * glint * 0.8;
  col += vec3(0.8, 0.75, 1.0) * uFlash * 0.25;
  float fd = length(cameraPosition - vW);
  col = mix(col, uFogCol, clamp((fd - uFogNF.x) / (uFogNF.y - uFogNF.x), 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const lin = (hex: string): THREE.Vector3 => { const c = new THREE.Color(hex); return new THREE.Vector3(c.r, c.g, c.b); };

export class LiveSea {
  readonly mesh: THREE.Mesh;
  private readonly mat: THREE.ShaderMaterial;

  constructor(sunDir: THREE.Vector3) {
    const geo = new THREE.PlaneGeometry(1400, 900, 280, 180);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, EDGE - 2 + 450);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: SEA_VS, fragmentShader: SEA_FS,
      uniforms: {
        uTime: WORLD_UNIFORMS.uTime, uFlash: WORLD_UNIFORMS.uFlash,
        uDeep: { value: lin('#0f2629') }, uMid: { value: lin('#24504f') }, uFoam: { value: lin('#d8e4e2') },
        uSky: { value: lin('#3e4c55') }, uSunDir: { value: sunDir }, uSun: { value: lin('#ffc27a') },
        uFogCol: { value: new THREE.Vector3(0.5, 0.55, 0.6) }, uFogNF: { value: new THREE.Vector2(90, 1900) },
      },
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.name = 'live-sea';
    this.mesh.frustumCulled = false;
  }

  update(fog: THREE.Fog): void {
    (this.mat.uniforms.uFogCol.value as THREE.Vector3).set(fog.color.r, fog.color.g, fog.color.b);
    (this.mat.uniforms.uFogNF.value as THREE.Vector2).set(fog.near, fog.far);
  }
}

// ───────────────────────────── 扑上来的浪 ─────────────────────────────

/**
 * 扑上来那道浪的截面（z 往浪面那边为正，y 高）：平的是还没卷起来的涌（PLAIN），卷的是卷到最高那一刻（CURL）。
 * 卷的那一截是一只爪：浪唇往前甩出去、尖尖地往下勾，浪顶是一道尖脊（圆顶的话远看像一个充了气的枕头），浪背陡陡地落回海里
 */
const CURL: [number, number][] = [
  [3, -2], [0, 0], [-4, 4], [-8, 10], [-10.5, 17], [-11.5, 24], [-10.5, 31], [-7, 37], [-1, 41.5], [7, 43.5], [15, 41.5], [21, 36.5], [24, 30],
  [24.5, 26], [26.5, 29], [27, 36], [23.5, 44], [16, 50], [7, 53.5], [-3, 50.5], [-16, 44], [-32, 34], [-52, 21], [-74, 8], [-96, -2],
];
const PLAIN: [number, number][] = [
  [3, -2], [0, 0], [-5, 3], [-10, 6.5], [-15, 10], [-20, 13.5], [-25, 17], [-30, 20], [-35, 22.5], [-40, 24.5], [-45, 26], [-50, 27], [-54, 27.5],
  [-57, 27.6], [-59, 27.7], [-61, 27.6], [-64, 27.3], [-68, 26.5], [-72, 25.2], [-76, 23.5], [-80, 21], [-84, 18], [-88, 13], [-92, 6], [-96, -2],
];
const THIN = [0, 0, 0.05, 0.12, 0.2, 0.28, 0.38, 0.5, 0.65, 0.78, 0.88, 0.95, 1, 1, 1, 0.95, 0.85, 0.7, 0.55, 0.45, 0.35, 0.25, 0.15, 0.05, 0];

function catmull(pts: [number, number][], sub: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let k = 0; k < sub; k++) {
      const t = k / sub, t2 = t * t, t3 = t2 * t;
      const cr = (a: number, b: number, c: number, d: number): number => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([cr(p0[0], p1[0], p2[0], p3[0]), cr(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

/** 一道浪：width 米宽（两头收尖），底面在 y = 0，浪面朝北（-z），本地原点在浪脚的正中 */
function surgeGeometry(width: number, scale: number): THREE.BufferGeometry {
  const sub = 3;
  const plain = catmull(PLAIN, sub), curl = catmull(CURL, sub);
  const thin: number[] = [];
  for (let i = 0; i < THIN.length - 1; i++) for (let k = 0; k < sub; k++) thin.push(THIN[i] + (THIN[i + 1] - THIN[i]) * (k / sub));
  thin.push(0);
  const rows = plain.length, cols = Math.round(width / 2) + 1;
  const pos: number[] = [], dCurl: number[] = [], aThin: number[] = [], aH: number[] = [], aEnv: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i < cols; i++) {
    const u = i / (cols - 1), x = (u - 0.5) * width;
    const env = Math.pow(Math.sin(Math.PI * u), 0.16);
    for (let j = 0; j < rows; j++) {
      const [pz, py] = plain[j], [cz, cy] = curl[j];
      // 浪面朝北：截面里的 z（往北为负）翻过来；两头的浪矮、浪唇伸得短
      const zp = -pz * scale * (0.5 + 0.5 * env), yp = py * scale * env, zc = -cz * scale * (0.5 + 0.5 * env), yc = cy * scale * env;
      pos.push(x, yp, zp);
      dCurl.push(0, yc - yp, zc - zp);
      aThin.push(thin[j] * env);
      aH.push(j / (rows - 1));
      aEnv.push(env);
      uv.push(x / 30, j / 12);
    }
  }
  for (let i = 0; i < cols - 1; i++) for (let j = 0; j < rows - 1; j++) {
    const a = i * rows + j, b = a + rows;
    idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aCurl', new THREE.Float32BufferAttribute(dCurl, 3));
  g.setAttribute('aThin', new THREE.Float32BufferAttribute(aThin, 1));
  g.setAttribute('aH', new THREE.Float32BufferAttribute(aH, 1));
  g.setAttribute('aEnv', new THREE.Float32BufferAttribute(aEnv, 1));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

const SURGE_VS = /* glsl */ `
attribute vec3 aCurl;
attribute float aThin;
attribute float aH;
attribute float aEnv;
uniform float uCurl;
uniform float uRise;
uniform float uFreeze;
uniform float uTime;
varying vec3 vW;
varying float vThin;
varying float vH;
varying float vLy;
varying float vEnv;
varying vec2 vUv;
varying vec3 vL;
void main() {
  vec3 p = position + aCurl * uCurl;
  float ly = p.y / max(aEnv, 0.2);
  p.y *= uRise;
  // 没冻的时候水在动：浪身上一层细的起伏；冻住了就停
  float live = 1.0 - smoothstep(0.0, 1.0, uFreeze);
  p.y += live * 0.6 * sin(p.x * 0.25 + uTime * 3.0 + aH * 9.0) * aThin;
  p.z += live * 0.8 * sin(p.x * 0.18 - uTime * 2.2) * aThin;
  vec4 w = modelMatrix * vec4(p, 1.0);
  vW = w.xyz;
  vLy = ly;
  vEnv = aEnv;
  vL = p;
  vThin = aThin;
  vH = aH;
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

/**
 * 水和冰同一张面：uFreeze 0 → 1 从浪唇、浪尖这些薄的地方往浪脚冻下去，正在冻的那一圈一道亮边。
 * 冰那一半照 waveTrough.ts 的两层冰算（外层半透明的冰 + 冰芯），在一遍里按外层的透明度把两层叠好——这道浪只有一层面，不用另画冰芯
 */
const SURGE_FS = /* glsl */ `
uniform float uFreeze;
uniform float uTime;
uniform float uFlash;
uniform float uTop;
uniform vec3 uSunDir;
// 透过浪尖的那道暖光从哪边来（云缝里的夕照；和主光分开，主光在北面冻浪后面）
uniform vec3 uBack;
uniform vec3 uGlow;
uniform vec3 uSky;
uniform vec3 uWaterDeep;
uniform vec3 uWaterMid;
uniform vec3 uWaterGlow;
uniform vec3 uFoam;
uniform vec3 uIceDeep;
uniform vec3 uIceMid;
uniform vec3 uIceLight;
uniform vec3 uFogCol;
uniform vec2 uFogNF;
// 浪里有影：影子层在这道浪自己的坐标里（浪面朝本地 -z，层在浪面后面 z = uShade.z），uCamL = 镜头在本地坐标里的位置
uniform vec4 uShade;
uniform float uShadeK;
uniform vec3 uCamL;
varying vec3 vW;
varying float vThin;
varying float vH;
varying float vLy;
varying float vEnv;
varying vec2 vUv;
varying vec3 vL;
float h(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float n(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1.0, 0.0)), u.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), u.x), u.y);
}
float ell(vec2 q, vec2 c, vec2 r) { return length((q - c) / r) - 1.0; }
float ridge(vec2 p) { return 1.0 - abs(2.0 * n(p) - 1.0); }
/** 冰的晶面：Voronoi 的格子，一格一面；xyz = 这一格的三个随机数（拿来歪法线、调明暗），w = 离格子边多近（1 = 正在棱上：晶面的棱亮一道） */
vec4 facet(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float md = 8.0, md2 = 8.0; vec2 mc = i;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    vec2 r = g + vec2(h(i + g), h(i + g + 17.0)) - f;
    float d = dot(r, r);
    if (d < md) { md2 = md; md = d; mc = i + g; } else if (d < md2) { md2 = d; }
  }
  float e = 1.0 - smoothstep(0.0, 0.045, sqrt(md2) - sqrt(md));
  return vec4(h(mc + 3.1), h(mc + 5.3), h(mc + 9.7), e);
}
float shade() {
  if (uShadeK <= 0.0) return 0.0;
  vec3 d = vL - uCamL;
  if (abs(d.z) < 1e-3) return 0.0;
  float t = (uShade.z - uCamL.z) / d.z;
  if (t <= 1.0) return 0.0;
  vec2 q = (uCamL.xy + d.xy * t - uShade.xy) / uShade.w;
  float s = ell(q, vec2(0.0), vec2(2.6, 0.85));
  s = min(s, ell(q, vec2(-2.5, 0.1), vec2(0.75, 0.7)));
  s = min(s, ell(q, vec2(3.1, 0.55), vec2(1.2, 0.35)));
  s = min(s, ell(q, vec2(3.1, -0.55), vec2(1.2, 0.35)));
  s = min(s, ell(q, vec2(-0.2, 1.05), vec2(1.0, 0.45)));
  s = min(s, ell(q, vec2(-0.2, -1.05), vec2(1.0, 0.45)));
  return (1.0 - smoothstep(-0.35, 0.45, s)) * uShadeK;
}
void main() {
  vec3 N0 = normalize(cross(dFdx(vW), dFdy(vW)));
  vec3 V = normalize(cameraPosition - vW);
  if (dot(N0, V) < 0.0) N0 = -N0;
  vec3 N = N0;
  float ndv = clamp(dot(N, V), 0.0, 1.0);
  float fres = pow(1.0 - ndv, 3.0);
  float hy = clamp(vLy / uTop, 0.0, 1.0);
  float tr = pow(max(dot(-V, uBack), 0.0), 3.0);
  float trb = pow(max(dot(-V, uBack), 0.0), 2.0);
  float lit = mix(0.62, 1.05, smoothstep(-0.1, 0.25, dot(N, uSunDir)));
  float sh = shade();

  // ── 水：浪脚墨绿、往上发青；浪尖薄处透出绿光；白沫顺着浪面往上爬，浪脚翻滚、浪唇一线白 ──
  vec3 water = mix(uWaterDeep, uWaterMid, smoothstep(0.05, 0.75, hy)) * lit;
  water += uWaterGlow * vThin * vThin * (0.25 + 0.9 * tr);
  water = mix(water, uSky, fres * 0.3);
  // 蕾丝一样的白沫：两层脊线噪声（一格 3 m 左右），顺着浪面往上爬
  float wob = n(vUv * vec2(4.0, 1.2)) * 1.6;
  vec2 q = vec2(vUv.x * 15.0 + wob, vUv.y * 1.4 - uTime * 0.25);
  float veins = smoothstep(0.84, 0.97, ridge(q)) * (0.5 + 0.5 * n(q * vec2(0.3, 3.0)))
    + 0.6 * smoothstep(0.88, 0.98, ridge(q * vec2(2.3, 1.6) + vec2(4.3, uTime * 0.2)));
  float churn = (1.0 - smoothstep(0.0, 0.13 + 0.07 * n(vUv * vec2(8.0, 1.0)), vH)) * smoothstep(0.3, 0.55, n(vec2(vUv.x * 14.0 + uTime * 0.3, vUv.y * 10.0 - uTime)));
  float lipFoam = smoothstep(0.82, 0.97, vThin + 0.15 * n(vUv * vec2(4.0, 2.0) + uTime));
  float foam = clamp((veins * (0.35 + 0.65 * smoothstep(0.1, 0.6, hy)) * (1.0 - step(0.72, vH)) + churn) * smoothstep(0.45, 0.8, vEnv) + lipFoam, 0.0, 1.0);
  // 影子盖住的地方沫也少：一大团暗的东西贴着浪面往上顶
  water = mix(water, uFoam * lit, foam * 0.9 * (1.0 - sh * 0.75));
  water = mix(water, uWaterDeep * 0.12, sh * 0.9);

  // ── 冰：同北面那道冻浪的两层冰（外层的色、纹、光，按透明度盖在冰芯上）；一格一格的晶面，各自歪一点 ──
  vec4 fr = facet(vUv * vec2(3.6, 2.4));
  vec3 Ni = normalize(N0 + (fr.xyz - 0.5) * 0.9);
  lit = mix(0.62, 1.05, smoothstep(-0.1, 0.25, dot(Ni, uSunDir))) * (0.88 + 0.24 * fr.z);
  fres = pow(1.0 - clamp(dot(Ni, V), 0.0, 1.0), 3.0);
  vec3 body = mix(uIceDeep * 0.7, uIceMid, smoothstep(0.08, 0.8, hy));
  body = mix(body, uIceLight, vThin * 0.55);
  float warp = n(vUv * vec2(0.6, 0.6)) * 2.0;
  float flow = n(vec2(vUv.x * 0.45, vUv.y * 1.8 + warp));
  body *= 0.78 + 0.44 * flow;
  float band = smoothstep(0.66, 0.72, n(vec2(vUv.x * 0.25 + warp * 0.2, vUv.y * 3.4)));
  body += uIceLight * band * 0.28;
  float fleck = step(0.985, h(floor(vUv * vec2(80.0, 60.0))));
  body += vec3(0.9) * fleck * 0.12 * (0.3 + vThin);
  vec3 outer = body * lit + uGlow * vThin * (0.3 * vThin + 0.45 * tr * vThin + 0.25 * smoothstep(0.5, 1.0, hy)) * smoothstep(0.25, 0.9, hy);
  outer += uGlow * pow(max(dot(reflect(-V, Ni), uSunDir), 0.0), 24.0) * 0.6;
  outer = mix(outer, uSky, fres * 0.15);
  vec3 core = mix(uIceDeep * 0.55, uIceMid * 0.8, smoothstep(0.05, 0.95, hy)) * (0.85 + 0.3 * n(vUv * vec2(0.5, 1.2)));
  core += uGlow * smoothstep(0.35, 1.0, hy) * (0.4 + 0.35 * tr * tr) * (0.3 + 0.7 * vThin);
  float alpha = clamp(mix(0.78, 0.3, vThin) * mix(1.0, 0.82, smoothstep(0.2, 0.6, hy)) + fres * 0.15, 0.0, 1.0);
  vec3 ice = mix(core, outer, alpha);
  // 云缝里的夕照透过浪尖（概念图里最亮的就是这一块）：
  // - 最亮的是卷起来那一截浪肚子（中上段），浪尖最顶上反倒留青白；迎着云缝看最亮，背着也留三成
  // - 按晶面一格一格地染：有的格子透满金光，有的还是青的（金青相间的碎晶），金里掺一点冰的浅青
  // - 金不能太亮：一过曝就褪成奶白，要压在能保住彩度的亮度上
  float belly = smoothstep(0.3, 0.62, hy) * (1.0 - 0.5 * smoothstep(0.88, 1.0, hy)) * (1.0 - smoothstep(0.52, 0.62, vH));
  float gold = clamp(sqrt(vThin) * belly * (0.35 + 0.9 * trb) * mix(0.3, 1.5, fr.x), 0.0, 1.0);
  ice = mix(ice, mix(uGlow, uIceLight, 0.12) * (0.72 + 0.35 * vThin), gold * 0.9);
  ice += mix(uIceLight * 0.55, uGlow * 0.9, gold) * fr.w * step(0.45, fr.y) * (0.25 + 0.45 * vThin);
  ice = mix(ice, mix(uIceLight, vec3(1.0), 0.4) * lit, smoothstep(0.9, 0.99, vThin + 0.05 * n(vUv * vec2(20.0, 4.0))) * 0.75);
  ice = mix(ice, uIceDeep * 0.25, sh * 0.7);

  // ── 冻：薄的先冻，冻线往浪脚扫下去；冻线上一道亮边 ──
  float f = uFreeze * 1.3;
  float frozen = smoothstep(1.0 - f, 1.1 - f, vThin + 0.1 * n(vUv * vec2(6.0, 3.0)) + 0.25 * hy);
  vec3 col = mix(water, ice, frozen);
  float rim = (smoothstep(0.0, 0.5, frozen) - smoothstep(0.5, 1.0, frozen)) * step(0.01, uFreeze) * (1.0 - step(0.99, uFreeze));
  col += mix(uIceLight, vec3(1.0), 0.5) * rim * 1.1;
  col += vec3(0.8, 0.75, 1.0) * uFlash * 0.2;
  float fd = length(cameraPosition - vW);
  col = mix(col, uFogCol, clamp((fd - uFogNF.x) / (uFogNF.y - uFogNF.x), 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

/** 一道浪的时间表（秒）：推过来 → 冻 → 立着 → 化开沉下去 → 等下一道 */
/** 扑上来那道浪的大小（截面是冻浪的 0.82 倍：浪尖离海面约 41 m） */
const SCALE = 0.82;

export const SURGE_TIMES = { approach: 6, freeze: 1.6, hold: 18.5, thaw: 2.6, cycle: 30 };

export interface SurgeColors { waterDeep: string; waterMid: string; waterGlow: string; foam: string; iceDeep: string; iceMid: string; iceLight: string; glow: string; sky: string }

export interface SurgeOptions {
  /** 冻住时浪脚正中落在哪（世界 x、z） */
  x: number;
  z: number;
  /** 绕 y 转多少（0 = 浪面朝北、浪身东西向；浪从浪面的反方向推过来） */
  yaw?: number;
  width: number;
  /** 截面放大多少（缺省 0.82：浪尖离海面约 41 m） */
  scale?: number;
  /** 主光（照亮浪面） */
  sunDir: THREE.Vector3;
  /** 透过浪尖的暖光从哪边来 */
  backDir: THREE.Vector3;
  colors: SurgeColors;
  sprayMat: THREE.Material;
}

export class Surge {
  readonly mesh: THREE.Mesh;
  private readonly mat: THREE.ShaderMaterial;
  /** 冻住时浪尖上蹦出来的一团碎冰（冻在半空的浪花） */
  private readonly spray: THREE.InstancedMesh;
  private readonly sprayAt: THREE.Vector3[] = [];
  /** 这道浪现在冻没冻：冻住 = 立在冰缘上的一道墙（碰撞、掩体看它） */
  frozen = false;

  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly width: number;
  readonly scale: number;
  /** 浪面朝哪（世界，水平单位向量）：浪顺着它推上来 */
  readonly face: THREE.Vector3;

  constructor(o: SurgeOptions) {
    const { width, sunDir, backDir, colors: c, sprayMat } = o;
    this.x = o.x;
    this.z = o.z;
    this.yaw = o.yaw ?? 0;
    this.width = width;
    this.scale = o.scale ?? SCALE;
    this.face = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: SURGE_VS, fragmentShader: SURGE_FS, side: THREE.DoubleSide,
      uniforms: {
        uCurl: { value: 0 }, uRise: { value: 0.1 }, uFreeze: { value: 0 }, uTime: WORLD_UNIFORMS.uTime, uFlash: WORLD_UNIFORMS.uFlash,
        uTop: { value: 50 * this.scale }, uSunDir: { value: sunDir }, uBack: { value: backDir }, uGlow: { value: lin(c.glow) }, uSky: { value: lin(c.sky) },
        uWaterDeep: { value: lin(c.waterDeep) }, uWaterMid: { value: lin(c.waterMid) }, uWaterGlow: { value: lin(c.waterGlow) }, uFoam: { value: lin(c.foam) },
        uIceDeep: { value: lin(c.iceDeep) }, uIceMid: { value: lin(c.iceMid) }, uIceLight: { value: lin(c.iceLight) },
        uFogCol: { value: new THREE.Vector3(0.5, 0.55, 0.6) }, uFogNF: { value: new THREE.Vector2(90, 1900) },
        uShade: { value: new THREE.Vector4(0, 0, 0, 1) }, uShadeK: { value: 0 }, uCamL: { value: new THREE.Vector3() },
      },
    });
    this.mesh = new THREE.Mesh(surgeGeometry(width, this.scale), this.mat);
    this.mesh.rotation.y = this.yaw;
    this.mesh.name = 'surge';
    this.mesh.frustumCulled = false;
    // 浪唇一线上的碎冰：位置照卷到最高时的浪唇（本地坐标），冻住那一下从 0 长出来
    const lip = catmull(CURL, 1)[13], top = catmull(CURL, 1)[16];
    let seed = Math.round(Math.abs(this.x * 13 + this.z * 7) + 7);
    const rnd = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 260; i++) {
      const u = 0.08 + rnd() * 0.84, env = Math.pow(Math.sin(Math.PI * u), 0.55), a = rnd();
      const zl = -(lip[0] + (top[0] - lip[0]) * a) * this.scale * (0.5 + 0.5 * env), yl = (lip[1] + (top[1] - lip[1]) * a) * this.scale * env;
      // 大半贴着浪唇一溜；三成往外甩出去冻在半空，越远越碎
      const out = rnd() < 0.45 ? Math.pow(rnd(), 0.7) * 18 * this.scale : 0;
      this.sprayAt.push(new THREE.Vector3((u - 0.5) * width, yl + (rnd() - 0.4) * 2 + out * 0.35, zl - (rnd() - 0.2) * 2 - out));
    }
    this.spray = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), sprayMat, this.sprayAt.length);
    this.spray.frustumCulled = false;
    this.mesh.add(this.spray);
  }

  /** 推到第 tau 秒（这道浪自己的钟，0..cycle） */
  set(tau: number): void {
    const T = SURGE_TIMES, u = this.mat.uniforms;
    const ease = (v: number): number => { const t = Math.min(1, Math.max(0, v)); return t * t * (3 - 2 * t); };
    let back = 0, rise = 1, curl = 1, freeze = 1, sink = 0, visible = true;
    if (tau < T.approach) {
      const k = tau / T.approach;
      back = (1 - k) * (1 - k) * 120;
      rise = 0.12 + 0.88 * ease(k * 1.1);
      curl = ease((k - 0.45) / 0.55);
      freeze = 0;
    } else if (tau < T.approach + T.freeze) {
      freeze = (tau - T.approach) / T.freeze;
    } else if (tau < T.approach + T.freeze + T.hold) {
      freeze = 1;
    } else if (tau < T.approach + T.freeze + T.hold + T.thaw) {
      const k = (tau - T.approach - T.freeze - T.hold) / T.thaw;
      freeze = 1 - ease(k * 2);
      sink = ease(k) * 46;
      rise = 1 - 0.6 * ease(k);
    } else visible = false;
    this.mesh.visible = visible;
    // 推过来：从浪面的反方向（海那边）120 m 外顺着浪面推到落点
    this.mesh.position.set(this.x - this.face.x * back, SEA_Y + 0.4 - sink, this.z - this.face.z * back);
    u.uRise.value = rise;
    u.uCurl.value = curl;
    u.uFreeze.value = freeze;
    this.frozen = visible && freeze > 0.5 && sink < 5;
    // 浪里有影：推过来的后半段，浪身里看得见一团怪的影子；冻住以后影子还在冰里
    const shadeOn = tau > T.approach * 0.45 && tau < T.approach + T.freeze + 3;
    u.uShadeK.value = shadeOn ? Math.min(1, (tau - T.approach * 0.45) / 1.5) * (tau > T.approach + T.freeze ? 0.6 : 0.9) : 0;
    // 影子那一层（本地坐标）要在浪面后面（浪面往后仰，半腰处离浪脚 9 m），不然视线先穿过影子层才碰到浪面，影子就没了
    (u.uShade.value as THREE.Vector4).set(-this.width * 0.15, 12 * rise * this.scale - 0.4, 22 * this.scale, 3.2 * this.scale);
    // 冻在半空的浪花：冻住那一下长出来，化开时一起沉
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    const grow = ease((freeze - 0.3) / 0.5) * (tau < T.approach + T.freeze + T.hold + T.thaw * 0.5 ? 1 : 0);
    this.sprayAt.forEach((p, i) => {
      const s = (0.5 + ((i * 37) % 10) / 6) * this.scale * grow;
      e.set(i * 0.7, i * 1.3, i * 0.4);
      q.setFromEuler(e);
      this.spray.setMatrixAt(i, m4.compose(p, q, new THREE.Vector3(s * 1.2, s * 0.6, s)));
    });
    this.spray.instanceMatrix.needsUpdate = true;
    this.spray.visible = grow > 0.01;
  }

  update(fog: THREE.Fog, camera: THREE.Vector3): void {
    (this.mat.uniforms.uFogCol.value as THREE.Vector3).set(fog.color.r, fog.color.g, fog.color.b);
    (this.mat.uniforms.uFogNF.value as THREE.Vector2).set(fog.near, fog.far);
    this.mesh.updateMatrixWorld();
    this.mesh.worldToLocal((this.mat.uniforms.uCamL.value as THREE.Vector3).copy(camera));
  }
}

/** 卷到最高处那道浪的浪唇尖（本地坐标，同 Surge / frozenWaveGeometry）：u = 0..1 沿浪身，两头收尖 */
export function lipAt(u: number, width: number, scale = SCALE): THREE.Vector3 {
  const [lz, ly] = CURL[13];
  const env = Math.pow(Math.sin(Math.PI * u), 0.16);
  return new THREE.Vector3((u - 0.5) * width, ly * scale * env, -lz * scale * (0.5 + 0.5 * env));
}

/**
 * 一道早就冻住的浪（不动）：扑上来那道浪卷到最高处的形，烘死在顶点里，带法线和「薄」（aThin）——给两层冰的着色器用。
 * 本地坐标同 Surge：浪面朝 -z，浪脚正中在原点，宽 width
 */
export function frozenWaveGeometry(width: number, scale = SCALE): THREE.BufferGeometry {
  const g = surgeGeometry(width, scale);
  const p = g.getAttribute('position') as THREE.BufferAttribute, c = g.getAttribute('aCurl') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + c.getX(i), p.getY(i) + c.getY(i), p.getZ(i) + c.getZ(i));
  g.deleteAttribute('aCurl');
  g.computeVertexNormals();
  return g;
}

// ───────────────────────────── 海上的雨 ─────────────────────────────

/** 冻线南边的雨：一根根往下落的线（着色器里按时间往下挪，到底再回顶上） */
export function seaRain(count: number, seed: number): THREE.LineSegments {
  let s = seed;
  const rnd = (): number => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const pos = new Float32Array(count * 6), top = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    const x = -260 + rnd() * 520, z = EDGE + 4 + rnd() * 320, y = rnd() * 70;
    pos.set([x, y, z, x - 0.25, y - 2.2, z - 0.1], i * 6);
    top[i * 2] = y; top[i * 2 + 1] = y;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aTop', new THREE.BufferAttribute(top, 1));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: WORLD_UNIFORMS.uTime, uCol: { value: new THREE.Color('#b9c8cc') } },
    // 一根线的两头按同一个偏移往下挪（按线头 aTop 算回绕），不会有一头先回到顶上、拉成一根通天的线
    vertexShader: `attribute float aTop; uniform float uTime; varying float vA;
void main() { vec3 p = position; float off = mod(aTop - uTime * 26.0, 70.0) - aTop; p.y += off - 2.0; vA = 0.32; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`,
    fragmentShader: `uniform vec3 uCol; varying float vA; void main() { gl_FragColor = vec4(uCol, vA); }`,
  });
  const lines = new THREE.LineSegments(g, m);
  lines.frustumCulled = false;
  lines.renderOrder = 3;
  return lines;
}
