/**
 * 第二章 · 北冥冻潮的天（2-1 浪谷样片用）：压得很低的深蓝雷暴天，云一团一团的蓝灰；
 * 南边天上一道横着的金色云缝（夕照从那儿漏下来），缝两边的云边被照成金色，缝下面几道斜斜的光。
 * 高原那套天（plateau/backdrop.ts）的雷暴档是写死的铅灰带紫，这一章要深蓝，所以单写一个。
 * 同高原的天：着色器直接输出 sRGB（uniform 也给 sRGB 分量），球面画在最远处、不写深度。
 */
import * as THREE from 'three';
import { srgb } from '../plateau/fx';
import { WORLD_UNIFORMS } from '../plateau/materials';

const VS = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;

const FS = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uMid;
uniform vec3 uHorizon;
uniform vec3 uCloudDark;
uniform vec3 uCloudLit;
uniform vec3 uGold;
uniform vec3 uGoldDeep;
uniform vec3 uSeam;
uniform float uTime;
uniform float uFlash;
varying vec3 vDir;
float h(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float n(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1.0, 0.0)), u.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) { float v = 0.0; float a = 0.5; for (int i = 0; i < 5; i++) { v += a * n(p); p = p * 2.03 + 7.1; a *= 0.5; } return v; }
void main() {
  vec3 d = normalize(vDir);
  float y = d.y;
  vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.25, y));
  col = mix(col, uTop, smoothstep(0.2, 0.9, y));
  if (y < 0.0) col = uHorizon;

  // 云缝自己的坐标：u 沿地平线（缝往两边拉长），v 往上
  vec3 sr = normalize(cross(vec3(0.0, 1.0, 0.0), uSeam));
  vec3 su = normalize(cross(uSeam, sr));
  float u = dot(d, sr), v = dot(d, su), front = smoothstep(0.0, 0.3, dot(d, uSeam));
  float seam = exp(-u * u / 0.05 - v * v / 0.003) * front;
  float halo = exp(-u * u / 0.3 - v * v / 0.05) * front;

  // 云：投到一张高空平面上，一团一团压得很低
  float cloud = 0.0, shade = 0.0;
  if (y > -0.05) {
    vec2 p = d.xz / (max(y, 0.0) + 0.12) * 1.25 + vec2(uTime * 0.006, uTime * 0.0025);
    float c = fbm(p + vec2(3.0, 1.0));
    cloud = smoothstep(0.32, 0.55, c);
    shade = fbm(p * 1.8 + 5.0);
  }
  // 缝后面的天：金，越靠缝心越亮越黄；缝里的云被吃掉一大半
  vec3 gold = mix(uGoldDeep, uGold, smoothstep(0.15, 0.9, seam));
  col = mix(col, gold, clamp(seam * 1.6 + halo * 0.4, 0.0, 1.0));
  // 云：背光一面深蓝灰，迎着缝的云边被照成金色
  vec3 cc = mix(uCloudLit, uCloudDark, smoothstep(0.3, 0.75, shade));
  float rim = smoothstep(0.05, 0.5, cloud) * (1.0 - smoothstep(0.5, 0.95, cloud));
  cc += uGold * rim * (halo * 1.6 + seam * 2.0) + uGoldDeep * halo * 0.35;
  // 缝心的云薄一些（亮缝从云的豁口里漏出来，不是一整团光）
  col = mix(col, cc, cloud * (1.0 - seam * 0.55) * smoothstep(-0.05, 0.05, y));
  // 缝下面一把斜斜的光（往下散开的几道条纹）
  if (v < 0.0) {
    float ang = atan(u, -v);
    float rays = smoothstep(0.5, 0.9, n(vec2(ang * 6.0, 0.5))) * exp(-u * u / 0.2) * smoothstep(0.0, -0.1, v) * exp(v * 2.5);
    col += uGold * rays * 0.14 * front * (1.0 - cloud * 0.5);
  }
  col += vec3(0.75, 0.8, 1.0) * uFlash * 0.7;
  gl_FragColor = vec4(col, 1.0);
}`;

export interface SeaSkyColors { top: string; mid: string; horizon: string; cloudDark: string; cloudLit: string; gold: string; goldDeep: string }

export const SEA_SKY: SeaSkyColors = {
  top: '#0a101c', mid: '#18233a', horizon: '#33435a',
  cloudDark: '#141b2a', cloudLit: '#3a4660',
  gold: '#ffdc8c', goldDeep: '#e08a38',
};

/** seam = 云缝在哪个方向（单位向量，朝天上） */
export function buildSeaSky(seam: THREE.Vector3, c: SeaSkyColors = SEA_SKY): THREE.Mesh {
  const mat = new THREE.ShaderMaterial({
    vertexShader: VS, fragmentShader: FS, side: THREE.BackSide, depthWrite: false, depthTest: false,
    uniforms: {
      uTop: { value: srgb(c.top) }, uMid: { value: srgb(c.mid) }, uHorizon: { value: srgb(c.horizon) },
      uCloudDark: { value: srgb(c.cloudDark) }, uCloudLit: { value: srgb(c.cloudLit) },
      uGold: { value: srgb(c.gold) }, uGoldDeep: { value: srgb(c.goldDeep) },
      uSeam: { value: seam }, uTime: WORLD_UNIFORMS.uTime, uFlash: WORLD_UNIFORMS.uFlash,
    },
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), mat);
  sky.scale.setScalar(4000);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  sky.name = 'sky';
  return sky;
}
