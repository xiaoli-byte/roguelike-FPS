/**
 * 高原天空（深蓝天顶、浅色地平线、积云、雷暴时压暗）。天空着色器直接输出 sRGB，地平线颜色与雾色相同，天地衔接处没有接缝。
 * 原来这里还有 4-1 开放盆地的一圈远山和贡嘎主峰，已随开放大图删掉。
 */
import * as THREE from 'three';
import { srgb } from './fx';
import { WORLD_UNIFORMS } from './materials';

export const SKY = {
  top: '#2a63c6',
  mid: '#5d97df',
  horizon: '#c9e0f1',
  /** 雷暴时的地平线 / 雾色 */
  stormHorizon: '#6d7384',
  sunDir: new THREE.Vector3(-0.52, 0.74, 0.42).normalize(),
};

const SKY_VS = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;

const SKY_FS = /* glsl */ `
uniform vec3 uTop; uniform vec3 uMid; uniform vec3 uHorizon; uniform vec3 uSunDir; uniform float uTime;
uniform float uStorm; uniform float uFlash; uniform vec3 uStormHorizon;
varying vec3 vDir;
float h(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float n(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1.0, 0.0)), u.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) { float v = 0.0; float a = 0.5; for (int i = 0; i < 5; i++) { v += a * n(p); p = p * 2.02 + 7.3; a *= 0.5; } return v; }
void main() {
  vec3 d = normalize(vDir);
  float y = d.y;
  vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.22, y));
  col = mix(col, uTop, smoothstep(0.18, 0.85, y));
  if (y < 0.0) col = uHorizon;
  // 太阳
  float s = max(dot(d, uSunDir), 0.0);
  col += vec3(1.0, 0.96, 0.86) * (pow(s, 1400.0) * 4.0 + pow(s, 60.0) * 0.18 + pow(s, 6.0) * 0.06) * (1.0 - uStorm);
  // 雷暴：铅灰带紫的天，越往天顶越暗
  vec3 stormSky = mix(uStormHorizon, vec3(0.14, 0.13, 0.2), smoothstep(0.0, 0.7, y));
  col = mix(col, stormSky, uStorm);
  // 积云：投到一张高空平面上
  if (y > 0.0) {
    vec2 p = d.xz / (y + 0.12) * 1.3 + vec2(uTime * 0.004, uTime * 0.0015);
    float c = fbm(p + vec2(4.0, 1.0));
    float m = smoothstep(0.5 - uStorm * 0.32, 0.72 - uStorm * 0.22, c) * smoothstep(0.0, 0.14, y) * (1.0 - smoothstep(0.75, 1.0, y) * 0.5 * (1.0 - uStorm));
    float shade = smoothstep(0.5, 0.85, fbm(p * 1.7 + 2.0));
    vec3 cloud = mix(vec3(1.0, 1.0, 1.0), vec3(0.74, 0.8, 0.88), shade * 0.7);
    cloud = mix(cloud, mix(vec3(0.36, 0.35, 0.44), vec3(0.18, 0.17, 0.25), shade), uStorm);
    cloud += vec3(1.0, 0.95, 0.85) * pow(s, 8.0) * 0.25;
    col = mix(col, cloud, m * 0.92);
  }
  col += vec3(0.95, 0.85, 1.0) * uFlash * 0.85;
  gl_FragColor = vec4(col, 1.0);
}`;

export function buildSky(): THREE.Mesh {
  const geo = new THREE.SphereGeometry(1, 48, 24);
  const mat = new THREE.ShaderMaterial({
    vertexShader: SKY_VS,
    fragmentShader: SKY_FS,
    uniforms: {
      uTop: { value: srgb(SKY.top) }, uMid: { value: srgb(SKY.mid) }, uHorizon: { value: srgb(SKY.horizon) },
      uSunDir: { value: SKY.sunDir }, uTime: WORLD_UNIFORMS.uTime,
      uStorm: WORLD_UNIFORMS.uStorm, uFlash: WORLD_UNIFORMS.uFlash, uStormHorizon: { value: srgb(SKY.stormHorizon) },
    },
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
  });
  const sky = new THREE.Mesh(geo, mat);
  sky.scale.setScalar(4000);
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  sky.name = 'sky';
  return sky;
}
