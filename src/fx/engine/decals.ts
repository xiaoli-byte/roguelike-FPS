/**
 * 战斗贴花（Unity FxDecals + SF_FxDecal）：
 *   图集格（模式 0）：弹孔 / 焦痕 / 溅痕 / 霜纹 / 裂痕——贴图 T_Fx_DecalAtlas 的三个通道是遮罩（R 压暗、G 余热、B 提亮），
 *     余热按 exp(−age · coolRate) 冷却，最后 2 s（或寿命 30%）淡出；上限按画质（低 40 / 中 80 / 高 140），满了替换最老的。
 *   地面（模式 1 熔池 / 2 出生法阵 / 3 归墟涡旋）：程序纹理，句柄可取消（0.15 s 淡出），熔池 / 涡旋自己往外冒粒子。
 * 预乘输出（One, OneMinusSrcAlpha）：压暗、提亮、发光一次画完。
 *
 * 网页投射：图集格贴花是贴着命中面法线放的小方片（弹孔、焦痕本来就小，平面足够）；地面贴花铺贴地网格（drape.ts，同预警）。
 * 手绘弹孔（Unity SF_FxHole + FxShotAssets）和霜纹 / 地火两种地面模式不在这一段：⬜ 随第二段（射击 / 元素特效）。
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
attribute float iFade;
varying vec2 vUv;
varying vec4 vP;
varying float vFade;
void main() {
  vUv = uv;
  vP = iParams;
  vFade = iFade;
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  if (iFade <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;

const SPRITE_FRAG = /* glsl */ `
uniform sampler2D uMap;
varying vec2 vUv;
varying vec4 vP;
varying float vFade;
void main() {
  vec2 uv = vUv;
  vec4 P = vP;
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

  constructor(private readonly rt: FxRuntime, private readonly cap: () => number, private readonly surface: SurfaceFn, private readonly maxSprites = 160) {
    this.group.name = 'fx.decals';
    const geo = new THREE.PlaneGeometry(1, 1);
    this.aParams = new THREE.InstancedBufferAttribute(new Float32Array(maxSprites * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aFade = new THREE.InstancedBufferAttribute(new Float32Array(maxSprites), 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iParams', this.aParams);
    geo.setAttribute('iFade', this.aFade);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: fxTexture('T_Fx_DecalAtlas') } },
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
    if (!Number.isFinite(point.x + point.y + point.z) || !(size > 0.01)) return FxHandle.NONE;
    const s = this.takeSprite();
    s.claim();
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
    const sz = size * (0.88 + Math.random() * 0.24);
    if (normal.lengthSq() > 1e-6) _n.copy(normal).normalize();
    else _n.set(0, 1, 0);
    _q.setFromUnitVectors(_z, _n);
    _q.multiply(new THREE.Quaternion().setFromAxisAngle(_z, Math.random() * Math.PI * 2));
    _v.copy(point).addScaledVector(_n, 0.012 + (s.stamp % 5) * 0.002);
    this.spriteMesh.setMatrixAt(s.index, _m.compose(_v, _q, _s.set(sz, sz, 1)));
    this.spriteMesh.instanceMatrix.needsUpdate = true;
    this.write(s);
    return FxHandle.of(s);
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
    F[i] = s.fadeOut > 0 ? Math.min(1, Math.max(0, (s.life - s.age) / s.fadeOut)) : 1;
    this.aParams.needsUpdate = true;
    this.aFade.needsUpdate = true;
  }

  private release(s: SpriteSlot): void {
    s.active = false;
    (this.aFade.array as Float32Array)[s.index] = 0;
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
