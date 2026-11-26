/**
 * 战斗贴花（Unity FxDecals + SF_FxDecal）：
 *   图集格（模式 0）：弹孔 / 焦痕 / 溅痕 / 霜纹 / 裂痕——贴图 T_Fx_DecalAtlas 的三个通道是遮罩（R 压暗、G 余热、B 提亮），
 *     余热按 exp(−age · coolRate) 冷却，最后 2 s（或寿命 30%）淡出；上限按画质（低 40 / 中 80 / 高 140），满了替换最老的。
 *   地面（模式 1 熔池 / 2 出生法阵 / 3 归墟涡旋）：程序纹理，句柄可取消（0.15 s 淡出），熔池 / 涡旋自己往外冒粒子。
 * 预乘输出（One, OneMinusSrcAlpha）：压暗、提亮、发光一次画完。
 *
 *   手绘弹孔 / 焦痕（Unity SF_FxHole + FxShotAssets，M11b 第二段）：T_Fx_Holes 8 × 4 图集（0–15 弹孔：行 = 地表 石 / 沙 / 冰 / 金属，列 = 变体；
 *     16–19 焦痕变体）+ 切线空间法线；凹凸按「主光照在凹凸法线上 ÷ 照在原表面法线上」的比值改底色（暗的走预乘乘法、亮的按地表底色加上去），
 *     再叠坑底焦黑、提亮（崩白 / 翻沙 / 擦亮金属带高光）、余热由里往外熄（暗红 → 橙 → 黄白，焦痕的余热闪烁）。同一地表连着两发不用同一种变体。
 *     弹孔、焦痕都走这条（同 Unity：手绘资产在时 Hole / Scorch / Sprite(弹孔格) 一律改走手绘），和图集格贴花共用上限与槽位。
 * 网页投射：图集格贴花是贴着命中面法线放的小方片（弹孔、焦痕本来就小，平面足够）；地面贴花铺贴地网格（drape.ts，同预警）。
 * 霜纹 / 地火两种地面模式：⬜（霜纹随冰系场地、地火随首领 M6）。
 */
import * as THREE from 'three';
import { linear } from './color';
import { drapeGrid, type SurfaceFn } from './drape';
import { FxHandle, FxSlot } from './handle';
import { type FxRgba, type SurfaceKind, elementColor, fromHex, lerpRgba, rgba, WHITE } from './presets';
import type { FxRuntime } from './runtime';
import { DECAL_COLUMNS, DECAL_ROWS, fxTexture } from './textures';
import { FX_DECAL_CELL, type FxDecalKind } from './types';

export const HOLE_LIFE = 11, SCORCH_LIFE = 16, FADE_OUT_TIME = 2;
const MAX_GROUND = 24;

// ───────────────────────────── 图集格（模式 0） ─────────────────────────────

const SPRITE_VERT = /* glsl */ `
attribute vec4 iParams;
attribute vec2 iFade;
varying vec2 vUv;
varying vec4 vP;
varying float vFade;
varying float vHole;
varying vec3 vWorld;
varying vec3 vT;
varying vec3 vB;
varying vec3 vN;
void main() {
  vUv = uv;
  vP = iParams;
  vFade = iFade.x;
  vHole = iFade.y;
  mat4 m = modelMatrix * instanceMatrix;
  vec4 wp = m * vec4(position, 1.0);
  vWorld = wp.xyz;
  vT = normalize(mat3(m) * vec3(1.0, 0.0, 0.0));
  vB = normalize(mat3(m) * vec3(0.0, 1.0, 0.0));
  vN = normalize(mat3(m) * vec3(0.0, 0.0, 1.0));
  gl_Position = projectionMatrix * viewMatrix * wp;
  if (iFade.x <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;

const SPRITE_FRAG = /* glsl */ `
uniform sampler2D uMap;
uniform sampler2D uHoleMap;
uniform sampler2D uHoleNormal;
uniform vec3 uLightDir;
uniform vec3 uLightCol;
uniform vec3 uSh0;
uniform vec3 uSh1;
uniform vec3 uSh2;
uniform float uTime;
varying vec2 vUv;
varying vec4 vP;
varying float vFade;
varying float vHole;
varying vec3 vWorld;
varying vec3 vT;
varying vec3 vB;
varying vec3 vN;
vec4 cellRect(float cell) {
  if (cell < 15.5) {
    float col = mod(cell, 4.0), row = floor(cell / 4.0);
    return vec4(col / 8.0, 1.0 - (row + 1.0) / 4.0, 1.0 / 8.0, 1.0 / 4.0);
  }
  float k = cell - 16.0;
  float col = 4.0 + 2.0 * mod(k, 2.0), row = 2.0 * floor(k / 2.0);
  return vec4(col / 8.0, 1.0 - (row + 2.0) / 4.0, 2.0 / 8.0, 2.0 / 4.0);
}
vec3 heatRamp(float t) {
  vec3 c = mix(vec3(0.45, 0.03, 0.01), vec3(1.0, 0.32, 0.04), clamp(t * 2.0, 0.0, 1.0));
  c = mix(c, vec3(1.0, 0.82, 0.45), clamp(t * 2.0 - 1.0, 0.0, 1.0));
  return c * (0.8 + 2.6 * t * t);
}
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
// Unity SF_FxHole.FragHole（贴着命中面的方片：原表面法线 = 方片法线，T / B = 方片的 x / y 轴 = 贴图 u / v）
vec4 shadeHole(vec2 uv, vec4 P) {
  vec4 rect = cellRect(clamp(floor(P.x + 0.5), 0.0, 19.0));
  vec2 auv = rect.xy + clamp(uv, 0.0, 1.0) * rect.zw;
  vec4 m = texture2D(uHoleMap, auv);
  vec3 nts = texture2D(uHoleNormal, auv).xyz * 2.0 - 1.0;
  float surf = floor(P.z + 0.5);
  vec3 V = cameraPosition - vWorld;
  vec3 N0 = normalize(vN);
  if (dot(N0, V) < 0.0) N0 = -N0;
  vec3 T = normalize(vT - N0 * dot(vT, N0) + 1e-5);
  vec3 B = normalize(vB - N0 * dot(vB, N0) - T * dot(vB, T) + 1e-5);
  float reliefK = surf > 3.5 ? 0.7 : (surf > 1.5 && surf < 2.5 ? 0.8 : 1.0);
  nts.xy *= reliefK;
  vec3 Nd = normalize(T * nts.x + B * nts.y + N0 * max(nts.z, 0.05));
  vec3 L = normalize(uLightDir);
  float lum = luma(uLightCol);
  // SampleSH(N0)：带状球谐（只随世界 y 变），同场景材质的环境光
  vec3 amb = max(uSh0 + uSh1 * N0.y + uSh2 * (1.5 * N0.y * N0.y - 0.5), vec3(0.0));
  float ambL = luma(amb);
  float d0 = clamp(dot(N0, L), 0.0, 1.0), d1 = clamp(dot(Nd, L), 0.0, 1.0);
  float base = ambL + d0 * lum;
  float relief = (ambL + d1 * lum) / max(1e-3, base);
  float ao = 1.0 - clamp((0.5 - m.a) * 2.4, 0.0, 1.0) * 0.5;
  float mul = clamp(relief * ao, 0.0, 2.0);
  vec3 tint = surf < 0.5 ? vec3(0.55, 0.5, 0.45) : surf < 1.5 ? vec3(0.85, 0.68, 0.48) : surf < 2.5 ? vec3(0.78, 0.88, 0.98)
            : surf < 3.5 ? vec3(0.62, 0.64, 0.68) : vec3(0.5, 0.42, 0.34);
  vec3 lightCol = surf < 0.5 ? vec3(0.85, 0.8, 0.72) : surf < 1.5 ? vec3(0.98, 0.87, 0.66) : surf < 2.5 ? vec3(0.93, 0.97, 1.0)
                : surf < 3.5 ? vec3(1.0, 0.97, 0.92) : vec3(0.62, 0.6, 0.58);
  vec3 soot = (surf > 1.5 && surf < 2.5) ? vec3(0.05, 0.08, 0.12) : vec3(0.03, 0.024, 0.02);
  vec3 lit1 = amb + d1 * uLightCol;
  float spec = 0.0;
  if (surf > 2.5 && surf < 3.5) {
    vec3 H = normalize(L + normalize(V));
    spec = pow(clamp(dot(Nd, H), 0.0, 1.0), 24.0) * 1.5;
  }
  vec3 rgb = vec3(0.0);
  float a = 0.0;
  if (mul < 1.0) a = 1.0 - mul;
  else rgb = tint * base * (mul - 1.0);
  float k = clamp(m.r, 0.0, 1.0) * 0.92;
  rgb = rgb * (1.0 - k) + soot * lit1 * k;
  a = a * (1.0 - k) + k;
  float k2 = clamp(m.b, 0.0, 1.0) * 0.85;
  rgb = rgb * (1.0 - k2) + lightCol * (lit1 + spec * uLightCol) * k2;
  a = a * (1.0 - k2) + k2;
  float heat = clamp(P.y, 0.0, 1.0);
  if (heat > 0.001 && !(surf > 1.5 && surf < 2.5)) {
    float on = clamp((m.g - (1.0 - heat)) / 0.3, 0.0, 1.0);
    float t = clamp(m.g * heat * 1.25, 0.0, 1.0);
    float flick = surf > 3.5 ? 0.82 + 0.18 * sin(uTime * 7.0 + m.g * 23.0 + P.w * 6.3) : 1.0;
    rgb += heatRamp(t) * on * flick * 1.6;
  }
  return vec4(rgb, clamp(a, 0.0, 1.0));
}
void main() {
  vec2 uv = vUv;
  vec4 P = vP;
  if (vHole > 0.5) {
    vec4 h = shadeHole(uv, P) * vFade;
    if (h.a < 0.003 && max(h.r, max(h.g, h.b)) < 0.003) discard;
    gl_FragColor = h;
    return;
  }
  float cell = clamp(floor(P.x + 0.5), 0.0, 7.0);
  float col = mod(cell, ${DECAL_COLUMNS}.0), row = floor(cell / ${DECAL_COLUMNS}.0);
  vec2 cuv = vec2((col + uv.x) / ${DECAL_COLUMNS}.0, 1.0 - (row + 1.0 - uv.y) / ${DECAL_ROWS}.0);
  vec3 m = texture2D(uMap, cuv).rgb;
  float g = floor(P.z + 0.5);
  vec3 glowCol = g > 1.5 ? vec3(0.62, 1.0, 0.29) : g > 0.5 ? vec3(0.45, 0.9, 1.0) : vec3(1.0, 0.42, 0.1);
  vec3 lightCol = mix(vec3(0.9, 0.94, 1.0), vec3(0.95, 0.84, 0.62), clamp(P.w, 0.0, 1.0));
  float aDark = m.r * 0.92;
  float aLight = m.b * 0.85 * (1.0 - aDark);
  vec3 rgb = vec3(0.035, 0.03, 0.028) * aDark + lightCol * aLight;
  rgb += glowCol * (m.g * clamp(P.y, 0.0, 1.0)) * 1.7;
  float a = clamp(aDark + aLight, 0.0, 1.0);
  vec4 c = vec4(rgb, a) * vFade;
  if (c.a < 0.003 && max(c.r, max(c.g, c.b)) < 0.003) discard;
  gl_FragColor = c;
}
`;

class SpriteSlot extends FxSlot {
  index = 0;
  cell = 0;
  glow = 0;
  sandMix = 0;
  heat0 = 0;
  coolRate = 1;
  age = 0;
  life = 1;
  fadeOut = 1;
  stamp = 0;
  logical: FxDecalKind = 'HoleStone';
  /** 走手绘弹孔（SF_FxHole）：cell = 手绘图集格 0–19、glow = 地表 0–4、sandMix = 闪烁种子 */
  hole = false;

  constructor(private readonly owner: FxDecals) {
    super();
  }

  cancelFx(): void {
    if (!this.active) return;
    this.life = Math.min(this.life, this.age + 0.15);
    this.fadeOut = Math.min(this.fadeOut, 0.15);
  }

  override moveFx(position: THREE.Vector3): void {
    this.owner.moveSprite(this, position);
  }
}

// ───────────────────────────── 地面（模式 1–3） ─────────────────────────────

const GROUND_VERT = /* glsl */ `
attribute vec2 aQ;
varying vec2 vQ;
void main() {
  vQ = aQ;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const GROUND_FRAG = /* glsl */ `
#define SF_TAU 6.2831853
uniform float uMode;
uniform vec4 uP;
uniform float uTime;
uniform float uFade;
varying vec2 vQ;
float sfHash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float sfNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = sfHash12(i), b = sfHash12(i + vec2(1.0, 0.0)), c = sfHash12(i + vec2(0.0, 1.0)), d = sfHash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float sfFbm(vec2 p) {
  float s = 0.0, amp = 0.5;
  for (int k = 0; k < 3; k++) {
    s += amp * sfNoise(p);
    p = p * 2.03 + vec2(1.7, -0.9);
    amp *= 0.5;
  }
  return s / 0.875;
}
vec4 shadePool(vec2 q, vec4 P) {
  float t = clamp(P.x, 0.0, 1.0), seed = P.y, time = uTime;
  float d = length(q);
  float ang = atan(q.y, q.x);
  float grow = 0.55 + 0.45 * clamp(t * 9.0, 0.0, 1.0);
  float edgeN = sfFbm(vec2(ang * 1.6 + seed * 7.0, time * 0.45 + seed));
  float R = (0.78 + 0.16 * (edgeN - 0.5) * 2.0) * grow;
  float inside = clamp((R - d) / 0.05, 0.0, 1.0);
  vec2 p = q * 3.2 + seed * 13.0;
  float flow = sfFbm(p + vec2(time * 0.35, -time * 0.22));
  float flow2 = sfFbm(p * 1.9 - vec2(time * 0.5, time * 0.3));
  float cracks = 1.0 - smoothstep(0.02, 0.09, abs(flow - flow2));
  vec3 col = mix(vec3(0.22, 0.05, 0.015), vec3(1.0, 0.36, 0.05) * 1.25, clamp(flow * 1.5 - 0.3, 0.0, 1.0));
  col = mix(col, vec3(1.0, 0.7, 0.18) * 1.6, cracks * 0.75);
  vec3 corrode = vec3(0.45, 1.0, 0.15) * 1.1;
  col = mix(col, corrode, smoothstep(R - 0.24, R - 0.02, d) * 0.6);
  vec2 g = q * 5.0 + seed * 3.1;
  vec2 cell = floor(g);
  vec2 f = fract(g) - 0.5;
  float h = sfHash12(cell + seed);
  float phase = fract(time * (0.6 + h) + h * 7.0);
  float br = 0.08 + 0.24 * phase;
  vec2 off = (vec2(sfHash12(cell + 3.1), sfHash12(cell + 7.3)) - 0.5) * 0.4;
  float bubble = (1.0 - smoothstep(br - 0.05, br, length(f - off))) * step(0.55, h) * (1.0 - phase);
  col = mix(col, corrode * 1.25, bubble * 0.8);
  col *= mix(1.0, 0.3, smoothstep(0.7, 1.0, t));
  float life = smoothstep(0.0, 0.05, t) * (1.0 - smoothstep(0.84, 1.0, t));
  float a = inside * 0.92 * life;
  return vec4(col * a, a);
}
vec4 shadeRune(vec2 q, vec4 P) {
  float t = clamp(P.x, 0.0, 1.0), time = uTime;
  vec3 c = max(P.yzw, 0.0);
  float scale = mix(0.35, 1.0, 1.0 - pow(1.0 - clamp(t / 0.2, 0.0, 1.0), 3.0));
  q /= max(scale, 0.05);
  float d = length(q);
  float ang = atan(q.y, q.x);
  float px = max(fwidth(d), 1e-4);
  float ring1 = 1.0 - smoothstep(0.0, 0.035 + px, abs(d - 0.9));
  float ring2 = 1.0 - smoothstep(0.0, 0.022 + px, abs(d - 0.72));
  float ticks = step(0.5, fract(ang / SF_TAU * 36.0 - time * 0.4)) * step(0.75, d) * step(d, 0.87) * 0.5;
  float seg = step(0.6, fract((ang + time * 1.6) / SF_TAU * 3.0)) * (1.0 - smoothstep(0.0, 0.03 + px, abs(d - 0.81)));
  float star = 0.0;
  for (int k = 0; k < 2; k++) {
    float fk = float(k);
    float rot = fk * 1.0471976 + (k == 0 ? -time : time) * 0.7;
    float a3 = ang - rot + SF_TAU * 8.0;
    float sector = mod(a3, 2.0943951) - 1.0471976;
    float pd = d * cos(sector);
    star = max(star, (1.0 - smoothstep(0.0, 0.022 + px, abs(pd - 0.33))) * step(d, 0.67));
  }
  float core = (1.0 - smoothstep(0.0, 0.55, d)) * 0.16;
  float shape = clamp(ring1 + ring2 * 0.8 + ticks + seg + star * 0.75 + core, 0.0, 1.0) * step(d, 1.0);
  float env = clamp(t / 0.12, 0.0, 1.0) * (1.0 - smoothstep(0.86, 1.0, t));
  float flash = exp(-pow((t - 0.8) / 0.06, 2.0));
  float pulse = 0.85 + 0.15 * sin(time * 14.0);
  vec3 col = c * (1.0 + flash * 1.2) * pulse + flash * 0.25;
  return vec4(col * shape * (env + flash * 0.4), 0.0);
}
vec4 shadeVortex(vec2 q, vec4 P) {
  float t = clamp(P.x, 0.0, 1.0), time = uTime;
  float d = length(q);
  float ang = atan(q.y, q.x);
  float swirl = ang + d * 5.5 - time * (4.0 + 10.0 * t);
  float k = swirl * 3.0 / SF_TAU;
  float arm = pow(0.5 + 0.5 * cos(k * SF_TAU), 3.0);
  float idx = mod(floor(k + 0.5) + 300.0, 3.0);
  vec3 armCol = idx < 0.5 ? vec3(1.0, 0.42, 0.12) : idx < 1.5 ? vec3(0.44, 0.85, 1.0) : vec3(0.62, 1.0, 0.29);
  float rad = (1.0 - smoothstep(0.7, 1.0, d)) * smoothstep(0.08, 0.3, d);
  float core = exp(-d * d * 18.0);
  vec3 violet = vec3(0.78, 0.6, 1.0);
  vec3 col = armCol * arm * rad * 1.6 + violet * (core * 1.6 * t + rad * 0.25);
  float env = clamp(t * 5.0, 0.0, 1.0) * (1.0 - smoothstep(0.92, 1.0, t));
  float voidA = clamp((1.0 - smoothstep(0.0, 0.45, d)) * 0.7 * (0.4 + 0.6 * t) + rad * 0.35, 0.0, 1.0);
  return vec4(col * env, voidA * env);
}
void main() {
  vec2 q = vQ;
  if (max(abs(q.x), abs(q.y)) > 1.0) discard;
  vec4 c;
  if (uMode < 1.5) c = shadePool(q, uP);
  else if (uMode < 2.5) c = shadeRune(q, uP);
  else c = shadeVortex(q, uP);
  c *= uFade;
  if (c.a < 0.002 && max(c.r, max(c.g, c.b)) < 0.002) discard;
  gl_FragColor = c;
}
`;

type GroundKind = 'Pool' | 'Rune' | 'Vortex';
const GROUND_MODE: Record<GroundKind, number> = { Pool: 1, Rune: 2, Vortex: 3 };

class GroundSlot extends FxSlot {
  readonly geo = new THREE.BufferGeometry();
  readonly mat: THREE.ShaderMaterial;
  readonly mesh: THREE.Mesh;
  kind: GroundKind = 'Pool';
  age = 0;
  life = 1;
  fadeOut = 0.15;
  radius = 1;
  seed = 0;
  emitAcc = 0;
  stamp = 0;
  userSize = 0;
  yaw = 0;
  readonly color = rgba(1, 1, 1, 1);
  readonly center = new THREE.Vector3();

  constructor(private readonly owner: FxDecals) {
    super();
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uMode: { value: 1 }, uP: { value: new THREE.Vector4() }, uTime: { value: 0 }, uFade: { value: 1 } },
      vertexShader: GROUND_VERT, fragmentShader: GROUND_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.name = 'fx.decal.ground';
  }

  cancelFx(): void {
    if (!this.active) return;
    this.life = Math.min(this.life, this.age + 0.15);
    this.fadeOut = Math.min(this.fadeOut, 0.15);
  }

  override moveFx(position: THREE.Vector3): void {
    this.center.copy(position);
    this.owner.drapeGround(this);
  }
}

// ───────────────────────────── 系统 ─────────────────────────────

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _z = new THREE.Vector3(0, 0, 1);
const _n = new THREE.Vector3();
const _v = new THREE.Vector3();
const _c = rgba(1, 1, 1, 1);

const POOL_EMBER = fromHex(0xffa040), CORRODE_BUBBLE = fromHex(0x9dff4a);
const TRI: readonly ('Fire' | 'Shock' | 'Corrode')[] = ['Fire', 'Shock', 'Corrode'];

export class FxDecals {
  readonly group = new THREE.Group();
  private readonly sprites: SpriteSlot[] = [];
  private readonly spriteMesh: THREE.InstancedMesh;
  private readonly aParams: THREE.InstancedBufferAttribute;
  private readonly aFade: THREE.InstancedBufferAttribute;
  private readonly ground: GroundSlot[] = [];
  private stamp = 0;
  private time = 0;
  /** 打过的弹孔数（统计） */
  holesMade = 0;
  /**
   * 手绘弹孔的受光（SF_FxHole：URP 主光 + SampleSH）：主光颜色（线性、含强度）和环境光的带状球谐 E(y) = sh0 + sh1·y + sh2·(1.5y² − 0.5)，
   * 和脚下地面材质用的是同一套光（FxSystem.syncSceneLight 换关时从场景里取）；没有时用缺省的白天光
   */
  readonly light = {
    dir: new THREE.Vector3(0.4, 0.8, 0.3).normalize(), color: new THREE.Vector3(0.9, 0.85, 0.78),
    sh0: new THREE.Vector3(0.275, 0.275, 0.28), sh1: new THREE.Vector3(0.075, 0.095, 0.12), sh2: new THREE.Vector3(0, 0, 0),
  };
  /** 手绘弹孔资产可用（网页总是发布了 T_Fx_Holes；测试可以关掉退回图集格） */
  holeArt = true;
  private readonly lastVariant = [-1, -1, -1, -1, -1];

  constructor(private readonly rt: FxRuntime, private readonly cap: () => number, private readonly surface: SurfaceFn, private readonly maxSprites = 160) {
    this.group.name = 'fx.decals';
    const geo = new THREE.PlaneGeometry(1, 1);
    this.aParams = new THREE.InstancedBufferAttribute(new Float32Array(maxSprites * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aFade = new THREE.InstancedBufferAttribute(new Float32Array(maxSprites * 2), 2).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iParams', this.aParams);
    geo.setAttribute('iFade', this.aFade);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: fxTexture('T_Fx_DecalAtlas') }, uHoleMap: { value: fxTexture('T_Fx_Holes') }, uHoleNormal: { value: fxTexture('T_Fx_Holes_N') },
        uLightDir: { value: this.light.dir }, uLightCol: { value: this.light.color }, uSh0: { value: this.light.sh0 }, uSh1: { value: this.light.sh1 }, uSh2: { value: this.light.sh2 },
        uTime: { value: 0 },
      },
      vertexShader: SPRITE_VERT, fragmentShader: SPRITE_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    });
    this.spriteMesh = new THREE.InstancedMesh(geo, mat, maxSprites);
    this.spriteMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.spriteMesh.frustumCulled = false;
    this.spriteMesh.count = maxSprites;
    this.spriteMesh.renderOrder = -11;
    this.spriteMesh.name = 'fx.decals.sprites';
    for (let i = 0; i < maxSprites; i++) {
      const s = new SpriteSlot(this);
      s.index = i;
      this.sprites.push(s);
      this.spriteMesh.setMatrixAt(i, _m.makeScale(0, 0, 0));
    }
    this.group.add(this.spriteMesh);
  }

  /** 同时存在的图集格贴花上限（画质档 decalCap，至少 4） */
  get spriteCap(): number {
    return Math.min(this.maxSprites, Math.max(4, this.cap()));
  }

  // ── 入口 ──

  /** 弹孔：按地表换格（沙坑翻边、冰裂纹、金属擦痕），冰上没有余热 */
  hole(point: THREE.Vector3, normal: THREE.Vector3, size: number, surface: SurfaceKind, heat = 0.8): FxHandle {
    this.holesMade++;
    if (this.holeArt) {
      const row = surface === 'Sand' ? 1 : surface === 'Ice' ? 2 : surface === 'Metal' ? 3 : 0;
      const logical: FxDecalKind = surface === 'Sand' ? 'HoleSand' : surface === 'Ice' ? 'HoleIce' : surface === 'Metal' ? 'HoleMetal' : 'HoleStone';
      return this.holeArtAt(logical, row * 4 + this.nextVariant(row), row, point, normal, size * 1.05, surface === 'Ice' ? 0 : heat, HOLE_LIFE, 1.6);
    }
    const [cell, glow, sand]: [FxDecalKind, number, number] =
      surface === 'Sand' ? ['HoleSand', 0, 1] : surface === 'Ice' ? ['HoleIce', 1, 0] : surface === 'Metal' ? ['HoleMetal', 0, 0] : ['HoleStone', 0, 0.35];
    return this.sprite(cell, point, normal, size, surface === 'Ice' ? 0 : heat, HOLE_LIFE, glow, sand, 2.5);
  }

  /** 焦痕：余热 3 s 左右冷却 */
  scorch(groundPoint: THREE.Vector3, normal: THREE.Vector3, diameter: number, heat = 1, life = SCORCH_LIFE): FxHandle {
    return this.sprite('Scorch', groundPoint, normal, diameter, heat, life, 0, 0, 0.8);
  }

  /** 图集格贴花（FxDecals.Sprite）：glow = 余热色（0 橙红 / 1 冰蓝 / 2 蚀绿），sandMix = 提亮色往沙色混 */
  sprite(cell: FxDecalKind, point: THREE.Vector3, normal: THREE.Vector3, size: number, heat: number, life: number, glow = 0, sandMix = 0,
    coolRate = 1): FxHandle {
    // 焦痕走手绘图集（4 种变体，龟裂缝里的余热慢慢熄：冷却慢一半）；弹孔的格子同样改走手绘（按格对应地表）
    if (this.holeArt && cell === 'Scorch') return this.holeArtAt(cell, 16 + this.nextVariant(4), 4, point, normal, size * 1.12, heat, life, coolRate * 0.55);
    if (this.holeArt && (cell === 'HoleStone' || cell === 'HoleSand' || cell === 'HoleIce' || cell === 'HoleMetal')) {
      const row = cell === 'HoleSand' ? 1 : cell === 'HoleIce' ? 2 : cell === 'HoleMetal' ? 3 : 0;
      return this.holeArtAt(cell, row * 4 + this.nextVariant(row), row, point, normal, size, heat, life, coolRate);
    }
    if (!Number.isFinite(point.x + point.y + point.z) || !(size > 0.01)) return FxHandle.NONE;
    const s = this.takeSprite();
    s.claim();
    s.hole = false;
    s.stamp = ++this.stamp;
    s.cell = FX_DECAL_CELL[cell];
    s.logical = cell;
    s.glow = glow;
    s.sandMix = sandMix;
    s.heat0 = Math.min(1, Math.max(0, heat));
    s.coolRate = coolRate;
    s.age = 0;
    s.life = life;
    s.fadeOut = Math.min(FADE_OUT_TIME, life * 0.3);
    this.place(s, point, normal, size * (0.88 + Math.random() * 0.24));
    this.write(s);
    return FxHandle.of(s);
  }

  /** 同一地表连着两发不用同一种变体 */
  private nextVariant(row: number): number {
    const v = (this.lastVariant[row] + 1 + Math.floor(Math.random() * 3)) % 4;
    this.lastVariant[row] = v;
    return v;
  }

  /** 手绘弹孔 / 焦痕（SF_FxHole）：atlasCell 0–19、surface 0 石 / 1 沙 / 2 冰 / 3 金属 / 4 焦痕；共用弹孔的上限和槽位 */
  private holeArtAt(logical: FxDecalKind, atlasCell: number, surface: number, point: THREE.Vector3, normal: THREE.Vector3, size: number, heat: number,
    life: number, coolRate: number): FxHandle {
    if (!Number.isFinite(point.x + point.y + point.z) || !(size > 0.01)) return FxHandle.NONE;
    const s = this.takeSprite();
    s.claim();
    s.hole = true;
    s.stamp = ++this.stamp;
    s.cell = atlasCell;
    s.logical = logical;
    s.glow = surface;
    s.sandMix = Math.random() * 10;
    s.heat0 = Math.min(1, Math.max(0, heat));
    s.coolRate = coolRate;
    s.age = 0;
    s.life = life;
    s.fadeOut = Math.min(FADE_OUT_TIME, life * 0.3);
    this.place(s, point, normal, size * (0.9 + Math.random() * 0.2));
    this.write(s);
    return FxHandle.of(s);
  }

  private place(s: SpriteSlot, point: THREE.Vector3, normal: THREE.Vector3, sz: number): void {
    if (normal.lengthSq() > 1e-6) _n.copy(normal).normalize();
    else _n.set(0, 1, 0);
    _q.setFromUnitVectors(_z, _n);
    _q.multiply(_q2.setFromAxisAngle(_z, Math.random() * Math.PI * 2));
    _v.copy(point).addScaledVector(_n, 0.012 + (s.stamp % 5) * 0.002);
    this.spriteMesh.setMatrixAt(s.index, _m.compose(_v, _q, _s.set(sz, sz, 1)));
    this.spriteMesh.instanceMatrix.needsUpdate = true;
  }

  /** 熔池（反应「熔毁」）：熔铜流纹 + 蚀绿边与泡，冒余烬和蚀泡 */
  pool(center: THREE.Vector3, radius: number, duration: number): FxHandle {
    const s = this.takeGround('Pool', center, radius, radius * 2.1);
    if (!s) return FxHandle.NONE;
    s.life = Math.max(0.3, duration + 0.35);
    s.fadeOut = 0.35;
    return FxHandle.of(s);
  }

  /** 出生法阵（敌人色的双环 + 刻度 + 六芒星） */
  rune(center: THREE.Vector3, radius: number, color: FxRgba, duration: number): FxHandle {
    const s = this.takeGround('Rune', center, radius, radius * 2);
    if (!s) return FxHandle.NONE;
    s.life = Math.max(0.2, duration);
    s.fadeOut = 0.01;
    Object.assign(s.color, color);
    return FxHandle.of(s);
  }

  /** 归墟涡旋：三色旋臂越转越快地向中心收，四周光点卷进来 */
  vortex(center: THREE.Vector3, radius: number, duration: number): FxHandle {
    const s = this.takeGround('Vortex', center, radius, radius * 2);
    if (!s) return FxHandle.NONE;
    s.life = Math.max(0.2, duration);
    s.fadeOut = 0.01;
    return FxHandle.of(s);
  }

  // ── 槽位 ──

  private takeSprite(): SpriteSlot {
    let free: SpriteSlot | null = null, oldest: SpriteSlot | null = null;
    let live = 0;
    for (const s of this.sprites) {
      if (s.active) {
        live++;
        if (!oldest || s.stamp < oldest.stamp) oldest = s;
      } else if (!free) free = s;
    }
    if ((live >= this.spriteCap || !free) && oldest) return oldest;
    return free!;
  }

  private takeGround(kind: GroundKind, center: THREE.Vector3, radius: number, size: number): GroundSlot | null {
    if (!Number.isFinite(center.x + center.y + center.z) || !(radius > 0)) return null;
    let s: GroundSlot | null = null, oldest: GroundSlot | null = null;
    for (const x of this.ground) {
      if (!x.active) { s = x; break; }
      if (!oldest || x.stamp < oldest.stamp) oldest = x;
    }
    if (!s) {
      if (this.ground.length < MAX_GROUND) {
        s = new GroundSlot(this);
        this.ground.push(s);
        this.group.add(s.mesh);
      } else s = oldest;
    }
    if (!s) return null;
    s.claim();
    s.stamp = ++this.stamp;
    s.kind = kind;
    s.age = 0;
    s.emitAcc = 0;
    s.radius = radius;
    s.seed = Math.random() * 10;
    s.center.copy(center);
    s.mat.uniforms.uMode.value = GROUND_MODE[kind];
    s.mesh.renderOrder = kind === 'Pool' ? -9 : -8;
    s.userSize = size;
    s.yaw = Math.random() * Math.PI * 2;
    this.drapeGround(s);
    s.mesh.visible = true;
    return s;
  }

  drapeGround(s: GroundSlot): void {
    const size = s.userSize || s.radius * 2;
    // aQ = 局部坐标（米）÷ 半边长 → −1..1（同 Unity 的 q = uv · 2 − 1）
    drapeGrid(s.geo, s.center, s.yaw, size, size, 0, 0, this.surface, 0.04, 24);
    const q = s.geo.getAttribute('aQ') as THREE.BufferAttribute;
    const Q = q.array as Float32Array;
    for (let i = 0; i < Q.length; i++) Q[i] /= size * 0.5;
    q.needsUpdate = true;
  }

  moveSprite(s: SpriteSlot, position: THREE.Vector3): void {
    this.spriteMesh.getMatrixAt(s.index, _m);
    _m.decompose(_v, _q, _s);
    this.spriteMesh.setMatrixAt(s.index, _m.compose(position, _q, _s));
    this.spriteMesh.instanceMatrix.needsUpdate = true;
  }

  private write(s: SpriteSlot): void {
    const P = this.aParams.array as Float32Array, F = this.aFade.array as Float32Array;
    const i = s.index;
    P[i * 4] = s.cell;
    P[i * 4 + 1] = s.heat0 * Math.exp(-s.age * s.coolRate);
    P[i * 4 + 2] = s.glow;
    P[i * 4 + 3] = s.sandMix;
    F[i * 2] = s.fadeOut > 0 ? Math.min(1, Math.max(0, (s.life - s.age) / s.fadeOut)) : 1;
    F[i * 2 + 1] = s.hole ? 1 : 0;
    this.aParams.needsUpdate = true;
    this.aFade.needsUpdate = true;
  }

  private release(s: SpriteSlot): void {
    s.active = false;
    (this.aFade.array as Float32Array)[s.index * 2] = 0;
    this.aFade.needsUpdate = true;
  }

  /** 正在显示的贴花（测试 / 统计） */
  get activeCount(): number {
    let n = 0;
    for (const s of this.sprites) if (s.active) n++;
    for (const s of this.ground) if (s.active) n++;
    return n;
  }

  activeOf(cell: FxDecalKind): number {
    let n = 0;
    for (const s of this.sprites) if (s.active && s.logical === cell) n++;
    return n;
  }

  update(dt: number): void {
    if (dt <= 0) return;
    this.time += dt;
    (this.spriteMesh.material as THREE.ShaderMaterial).uniforms.uTime.value = this.time;
    for (const s of this.sprites) {
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.life) {
        this.release(s);
        continue;
      }
      const settled = s.age > 3 / Math.max(0.1, s.coolRate) && s.age < s.life - s.fadeOut;
      if (!settled) this.write(s);
    }
    for (const s of this.ground) {
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.life) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      const t = Math.min(1, s.age / s.life);
      const u = s.mat.uniforms;
      u.uTime.value = this.time;
      if (s.kind === 'Rune') {
        const lin = linear(s.color, { r: 0, g: 0, b: 0 });
        u.uP.value.set(t, lin.r, lin.g, lin.b);
      } else u.uP.value.set(t, s.seed, 0, 0);
      u.uFade.value = 1;
      this.emit(s, dt, t);
    }
  }

  private emit(s: GroundSlot, dt: number, t: number): void {
    const rt = this.rt;
    if (s.kind === 'Pool') {
      if (t > 0.85) return;
      s.emitAcc += dt * (10 + 3 * s.radius) * rt.density;
      const ember = s.emitAcc >= 1 ? rt.emitter('Ember') : null;
      const glow = s.emitAcc >= 1 ? rt.emitter('GlowRise') : null;
      while (s.emitAcc >= 1) {
        s.emitAcc -= 1;
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * s.radius * 0.85;
        _v.set(s.center.x + Math.cos(a) * r, s.center.y + 0.08, s.center.z + Math.sin(a) * r);
        if (Math.random() < 0.7) {
          if (ember) rt.emitOne(ember, _v, _n.set(rand(-0.3, 0.3), rand(1.2, 2.8), rand(-0.3, 0.3)), rand(0.06, 0.12), rand(0.6, 1.1),
            lerpRgba(POOL_EMBER, WHITE, Math.random() * 0.3, _c));
        } else if (glow) rt.emitOne(glow, _v, _n.set(0, rand(0.4, 1), 0), rand(0.12, 0.22), rand(0.35, 0.6), CORRODE_BUBBLE);
      }
    } else if (s.kind === 'Vortex') {
      if (t > 0.92) return;
      s.emitAcc += dt * (30 + 30 * t) * rt.density;
      const mote = s.emitAcc >= 1 ? rt.emitter('Glow') : null;
      while (s.emitAcc >= 1) {
        s.emitAcc -= 1;
        if (!mote) continue;
        const a = Math.random() * Math.PI * 2;
        const r = s.radius * rand(0.85, 1.25);
        const dx = Math.cos(a), dz = Math.sin(a);
        _v.set(s.center.x + dx * r, s.center.y + rand(0.1, 1.4), s.center.z + dz * r);
        _n.set((-dx * r) / 0.45 + -dz * r * 2.2, -0.4, (-dz * r) / 0.45 + dx * r * 2.2);
        rt.emitOne(mote, _v, _n, rand(0.1, 0.2), rand(0.3, 0.45), elementColor(TRI[Math.floor(Math.random() * 3)]));
      }
    }
  }

  clear(): void {
    for (const s of this.sprites) if (s.active) this.release(s);
    for (const s of this.ground) {
      s.active = false;
      s.mesh.visible = false;
    }
  }

  /** 画质降档：超出新上限的弹孔从最老的收掉 */
  trim(): void {
    const live = this.sprites.filter(s => s.active).sort((a, b) => b.stamp - a.stamp);
    for (let i = this.spriteCap; i < live.length; i++) this.release(live[i]);
  }
}

const rand = (a: number, b: number) => a + (b - a) * Math.random();
