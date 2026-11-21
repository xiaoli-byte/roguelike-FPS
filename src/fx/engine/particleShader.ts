/**
 * 粒子面片的着色器（一个风格一份材质，同一种「贴图类 × 朝向 × 混合」共用一个程序）。
 *
 * 三类贴图：
 *   ATLAS：Unity 的程序贴图集 T_FxAtlas（URP Particles/Unlit：顶点色 × 贴图 × 亮度，加法 1.35 / 透明 1；贴脸 0.12–0.9 m 淡出）；
 *   TOON：卡通序列帧 T_Fx_Blast（Unity SF_FxToon 的火 / 烟 / 光三种模式：按年龄抬阈值硬边啃掉、五段色阶、元素色阶按色相换）；
 *   PROC：网页特效分层的程序形状（docs/art/fx-style.md 第五节：柔光、火花、团块烟、碎屑、火舌、四角星芒、篆书符点，原 Particles.ts）。
 * 三种朝向（Unity FxRender）：面向相机（可转角）/ 沿速度拉伸 / 水平贴地。
 * 输出一律预乘（One, OneMinusSrcAlpha）：加法 = 遮盖 0；透明 = 遮盖 1；网页火舌只遮一部分（主色和亮芯遮住身后七成）。
 */
import { GLSL_FOG_FADE, GLSL_FOG_MIX } from '../shared';

export const KIND_ATLAS = 0, KIND_TOON = 1, KIND_PROC = 2;

export const PARTICLE_VERT = /* glsl */ `
attribute vec3 iPos;
attribute vec3 iVel;
attribute vec2 iSizeRot;
attribute vec4 iColor;
attribute vec4 iMisc;
uniform vec2 uGrid;
uniform vec2 uStretch;
varying vec2 vUv;
varying vec4 vUv2;
varying vec4 vColor;
varying vec3 vMisc;
varying float vDepth;
#include <fog_pars_vertex>

vec2 cellUv(float cell, vec2 corner01) {
  float cols = uGrid.x, rows = uGrid.y;
  float c = mod(cell, cols);
  float r = floor(cell / cols);
  return vec2((c + corner01.x) / cols, 1.0 - (r + 1.0 - corner01.y) / rows);
}

void main() {
  vec2 corner = position.xy;
  vec2 c01 = corner + 0.5;
  float size = iSizeRot.x;
  float rot = iSizeRot.y;
  vec4 mvPosition;
#if defined(RENDER_HORIZONTAL)
  float cs = cos(rot), sn = sin(rot);
  vec2 r = vec2(corner.x * cs - corner.y * sn, corner.x * sn + corner.y * cs) * size;
  mvPosition = viewMatrix * vec4(iPos + vec3(r.x, 0.0, r.y), 1.0);
#elif defined(RENDER_STRETCHED)
  mvPosition = viewMatrix * vec4(iPos, 1.0);
  vec3 vv = (viewMatrix * vec4(iVel, 0.0)).xyz;
  vec2 dir = vv.xy;
  float l2 = dot(dir, dir);
  dir = l2 > 1e-10 ? dir * inversesqrt(l2) : vec2(0.0, 1.0);
  float len = size * uStretch.y + length(iVel) * uStretch.x;
  vec2 side = vec2(-dir.y, dir.x);
  // 拉丝沿速度往身后拖（头在粒子位置）
  mvPosition.xy += side * (corner.x * size) + dir * ((corner.y - 0.5) * len);
#else
  mvPosition = viewMatrix * vec4(iPos, 1.0);
  // 贴脸的大闪光最多占画面高度的 0.6（Unity maxParticleSize）
  float maxSize = 1.2 * max(-mvPosition.z, 0.0) / projectionMatrix[1][1];
  size = min(size, maxSize);
  float cs = cos(rot), sn = sin(rot);
  mvPosition.xy += vec2(corner.x * cs - corner.y * sn, corner.x * sn + corner.y * cs) * size;
#endif
  vDepth = -mvPosition.z;
  gl_Position = projectionMatrix * mvPosition;
  vColor = iColor;
  vMisc = iMisc.yzw;
  float frame = iMisc.x;
  float f0 = floor(frame);
  vUv = cellUv(f0, c01);
  vUv2 = vec4(cellUv(f0 + 1.0, c01), fract(frame), 0.0);
#if defined(KIND_PROC)
  vUv = c01;
#endif
  if (iColor.a <= 0.0005 || size <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  #include <fog_vertex>
}
`;

/** ATLAS：Unity URP Particles/Unlit（顶点色 × 贴图 × 亮度），贴脸淡出 */
const FRAG_ATLAS = /* glsl */ `
  vec4 t = texture2D(uMap, vUv);
  vec3 col = vColor.rgb * t.rgb * uBright;
  float a = vColor.a * t.a * clamp((vDepth - uNear.x) * uNear.y, 0.0, 1.0);
  if (a < 0.002) discard;
  float cover = ADDITIVE_COVER;
`;

/** TOON：Unity SF_FxToon */
const FRAG_TOON = /* glsl */ `
  vec4 ta = texture2D(uMap, vUv);
  vec4 tb = texture2D(uMap, vUv2.xy);
  vec4 t = mix(ta, tb, clamp(vUv2.z, 0.0, 1.0));
  float age = clamp(vMisc.x, 0.0, 1.0);
  float rnd = vMisc.y;
  float thr = max(0.02, mix(uErode.x, uErode.y, pow(age, max(0.05, uErode.z))) + (rnd - 0.5) * 0.05);
  float d = t.r;
  float w = max(fwidth(d), 1e-3) * 1.2 + uErode.w;
  float mask = clamp((d - thr) / w + 0.5, 0.0, 1.0);
  float nearFade = clamp((vDepth - 0.25) / 0.75, 0.0, 1.0);
  mask *= vColor.a * nearFade;
  if (mask < 0.004) discard;
  vec3 tint = vColor.rgb;
  float rim = 1.0 - clamp((d - thr) / 0.07, 0.0, 1.0);
  float lw = max(fwidth(t.b), 1e-3) * 1.5;
  float lit = toonBand(t.b, 0.46, lw);
  vec3 col;
  float opacity;
  if (uToonMode < 0.5) {
    float heat = clamp(t.g * uCool.y * (1.0 - uCool.x * age) - rim * 0.06 - (1.0 - lit) * 0.16, 0.0, 1.0);
    float hw = max(fwidth(heat), 1e-3) * 1.2;
    float b1 = toonBand(heat, 0.12, hw), b2 = toonBand(heat, 0.34, hw), b3 = toonBand(heat, 0.6, hw), b4 = toonBand(heat, 0.84, hw);
    vec3 hot = mix(tint, vec3(1.0, 0.97, 0.86), 0.85);
    vec3 yel = mix(tint, vec3(1.0, 0.88, 0.36), 0.5);
    vec3 deep = tint * tint * vec3(0.78, 0.6, 0.48);
    vec3 smk = mix(vec3(0.3, 0.19, 0.13), tint * 0.36, 0.25);
    vec3 we = elementWeights(tint);
    float wsum = we.x + we.y + we.z;
    vec3 rimWarm = vec3(0.06, 0.015, 0.0);
    if (wsum > 0.001) {
      float wf = clamp(1.0 - wsum, 0.0, 1.0);
      vec3 hotG = mix(tint, vec3(0.9, 1.0, 0.55), 0.8), yelG = mix(tint, vec3(0.64, 1.0, 0.1), 0.55);
      vec3 deepG = vec3(0.03, 0.26, 0.039), smkG = vec3(0.038, 0.1, 0.038);
      vec3 hotB = mix(tint, vec3(0.88, 0.96, 1.0), 0.85), yelB = mix(tint, vec3(0.58, 0.83, 1.0), 0.6);
      vec3 deepB = vec3(0.127, 0.155, 0.79), smkB = vec3(0.1, 0.09, 0.3);
      vec3 hotP = mix(tint, vec3(1.0, 0.88, 1.0), 0.85), yelP = mix(tint, vec3(0.75, 0.55, 1.0), 0.5);
      vec3 deepP = vec3(0.26, 0.06, 0.64), smkP = vec3(0.115, 0.06, 0.19);
      hot = hot * wf + hotG * we.x + hotB * we.y + hotP * we.z;
      yel = yel * wf + yelG * we.x + yelB * we.y + yelP * we.z;
      deep = deep * wf + deepG * we.x + deepB * we.y + deepP * we.z;
      smk = smk * wf + smkG * we.x + smkB * we.y + smkP * we.z;
      rimWarm *= wf;
    }
    col = mix(smk, deep, b1);
    col = mix(col, tint, b2);
    col = mix(col, yel, b3);
    col = mix(col, hot, b4);
    col *= mix(0.9, 1.0, lit);
    vec3 rimCol = mix(deep * 0.75 + rimWarm, smk * 0.85, clamp(age * 1.8 - 0.7, 0.0, 1.0));
    col = mix(col, rimCol, rim * 0.6);
    col *= mix(1.0, uBright, b2 * (0.6 + 0.4 * b4));
    opacity = mix(1.0, uCool.z, b1);
  } else if (uToonMode < 1.5) {
    col = mix(tint * vec3(0.68, 0.7, 0.8), tint * 1.12, lit);
    col = mix(col, tint * vec3(0.6, 0.6, 0.72), rim * 0.35);
    opacity = 1.0;
  } else {
    float heat = clamp(t.g * uCool.y * (1.0 - uCool.x * age), 0.0, 1.0);
    float hw = max(fwidth(heat), 1e-3) * 1.2;
    vec3 hot = mix(tint, vec3(1.0, 0.98, 0.92), 0.7);
    col = mix(tint, hot, toonBand(heat, 0.9, hw)) * uBright;
    opacity = uCool.z;
  }
  float a = mask;
  float cover = opacity;
`;

/** PROC：网页特效分层的程序形状（原 Particles.ts；c 的 y 朝下，同点精灵的 gl_PointCoord） */
const FRAG_PROC = /* glsl */ `
  vec2 c = vec2(vUv.x * 2.0 - 1.0, 1.0 - vUv.y * 2.0);
  float d = dot(c, c);
  float t = clamp(vMisc.x, 0.0, 1.0);
  float vSeed = vMisc.y;
  vec3 col = vColor.rgb;
  float a;
  float cover = ADDITIVE_COVER;
  int shape = int(uShape + 0.5);
  if (shape == 0) {
    if (d > 1.0) discard;
    float f = 1.0 - d;
    a = f * f;
    col += vec3(0.85) * pow(f, 8.0);
  } else if (shape == 1) {
    if (d > 1.0) discard;
    float f = 1.0 - d;
    a = f * f * f * 0.7 + smoothstep(0.22, 0.0, d);
    col = mix(col, vec3(1.0), smoothstep(0.18, 0.0, d) * 0.75);
  } else if (shape == 2) {
    if (d > 1.0) discard;
    float n = pNoise(c * 1.7 + vSeed * 17.0 + vec2(0.0, t * 0.7)) * 0.6 + pNoise(c * 4.0 + vSeed * 5.0) * 0.4;
    float r = sqrt(d) + (n - 0.5) * (0.5 + 0.5 * t);
    a = (1.0 - smoothstep(0.42 - 0.2 * t, 0.95, r)) * (1.0 - smoothstep(0.62, 0.98, d)) * 0.9;
    col *= 0.8 + 0.35 * smoothstep(-0.6, 0.8, -c.y + (n - 0.5));
  } else if (shape == 3) {
    float m = abs(c.x) + abs(c.y);
    if (m > 0.9) discard;
    a = 1.0;
    col *= 0.55 + 0.6 * vUv.y;
  } else if (shape == 4) {
    vec2 q = vec2(c.x, -c.y);
    float n = pNoise(q * 2.1 + vSeed * 31.0 + vec2(0.0, -t * 2.2)) * 0.6 + pNoise(q * 4.6 - vSeed * 13.0 + vec2(0.0, -t * 3.6)) * 0.4;
    float body = 1.0 - length(q * vec2(1.35 + 0.8 * max(q.y, 0.0), 0.95)) - (n - 0.3) * (0.55 + 0.8 * t) - t * 0.5;
    a = smoothstep(0.0, 0.08, body) * smoothstep(0.0, 0.06, t + 0.03);
    if (a < 0.01) discard;
    float hot = clamp(body * 1.25 * (1.0 - 0.5 * t), 0.0, 1.0);
    vec3 rimC = vColor.rgb * vec3(0.85, 0.42, 0.28);
    vec3 core = mix(vColor.rgb, vec3(1.0, 0.96, 0.82), 0.78);
    col = mix(rimC, vColor.rgb, smoothstep(0.16, 0.24, hot));
    col = mix(col, core, smoothstep(0.5, 0.6, hot));
  #ifdef ADDITIVE
    cover = 0.7 * smoothstep(0.2, 0.34, hot);
  #endif
  } else if (shape == 5) {
    float f = max(1.0 - sqrt(d), 0.0);
    float rays = max(max(1.0 - abs(c.x) * 7.0 - abs(c.y), 0.0), max(1.0 - abs(c.y) * 7.0 - abs(c.x), 0.0));
    a = f * f * f + 0.8 * rays * rays;
    if (a < 0.01) discard;
    col = mix(col, vec3(1.0), smoothstep(0.5, 1.0, a) * 0.7);
  } else {
    vec2 g = c * 1.2;
    vec2 ag = abs(g);
    if (max(ag.x, ag.y) > 1.0) discard;
    float w = 0.085;
    float b0 = step(0.5, fract(vSeed * 2.0)), b1 = step(0.5, fract(vSeed * 4.0)), b2 = step(0.5, fract(vSeed * 8.0)), b3 = step(0.5, fract(vSeed * 16.0));
    float I = (1.0 - smoothstep(w, w + 0.07, ag.x)) * step(ag.y, 0.74);
    I = max(I, (1.0 - smoothstep(w, w + 0.07, abs(g.y + 0.7))) * step(ag.x, 0.72));
    I = max(I, (1.0 - smoothstep(w, w + 0.07, abs(g.y - 0.7))) * step(ag.x, 0.72));
    I = max(I, (1.0 - smoothstep(w, w + 0.07, ag.y)) * step(ag.x, mix(0.4, 0.72, b1)));
    float sideL = max(b3, 1.0 - b2), sideR = max(b2, b0);
    I = max(I, sideR * (1.0 - smoothstep(w, w + 0.07, abs(g.x - 0.68))) * step(ag.y, 0.74));
    I = max(I, sideL * (1.0 - smoothstep(w, w + 0.07, abs(g.x + 0.68))) * step(ag.y, mix(0.74, 0.36, b0)));
    a = I;
    if (a < 0.01) discard;
    col = mix(col, vec3(1.0), 0.35);
  }
  a *= vColor.a * smoothstep(0.12, 0.9, vDepth);
  col *= uBright;
`;

const FRAG_HEAD = /* glsl */ `
uniform sampler2D uMap;
uniform float uBright;
uniform vec2 uNear;
uniform float uToonMode;
uniform vec4 uErode;
uniform vec4 uCool;
uniform float uShape;
varying vec2 vUv;
varying vec4 vUv2;
varying vec4 vColor;
varying vec3 vMisc;
varying float vDepth;
#include <fog_pars_fragment>
float pHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float pNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(pHash(i), pHash(i + vec2(1.0, 0.0)), f.x), mix(pHash(i + vec2(0.0, 1.0)), pHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float toonBand(float v, float edge, float w) { return clamp((v - edge) / w + 0.5, 0.0, 1.0); }
vec3 elementWeights(vec3 c) {
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
  float d = mx - mn;
  float sat = d / max(mx, 1e-3);
  float dd = max(d, 1e-4);
  float h = mx <= c.r ? (c.g - c.b) / dd : (mx <= c.g ? 2.0 + (c.b - c.r) / dd : 4.0 + (c.r - c.g) / dd);
  h = h < 0.0 ? h + 6.0 : h;
  float k = smoothstep(0.12, 0.24, sat);
  float green = smoothstep(1.0, 1.25, h) * (1.0 - smoothstep(2.6, 2.85, h));
  float blue = smoothstep(2.6, 2.85, h) * (1.0 - smoothstep(4.0, 4.25, h));
  float purple = smoothstep(4.0, 4.25, h) * (1.0 - smoothstep(5.35, 5.6, h));
  return vec3(green, blue, purple) * k;
}
`;

/** kind 0 / 1 / 2 → 片元着色器 */
export function particleFrag(kind: number, additive: boolean): string {
  const body = kind === KIND_TOON ? FRAG_TOON : kind === KIND_PROC ? FRAG_PROC : FRAG_ATLAS;
  const fog = additive && kind !== KIND_TOON ? GLSL_FOG_FADE : GLSL_FOG_MIX;
  return `${FRAG_HEAD}
void main() {
${body.replaceAll('ADDITIVE_COVER', additive ? '0.0' : '1.0')}
  ${fog}
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
  gl_FragColor = vec4(gl_FragColor.rgb * a, a * cover);
}
`;
}
