/**
 * 火舌（Unity Fx/FlameTongues.cs 的 FlameTongue / FlameTongues + SF_FxFlame.shader；原型是网页 enemies/fx/FlameFx.ts 的 createFlameTongue）：
 *   一片朝镜头的卡通翻卷火苗面片——水滴形主体按一道往上走的 S 形摆动 + 噪声翻卷，顶上分成两三条左右换位的火舌，
 *   上半段不时断开一团小火往上飘、越飘越小；颜色是硬边色阶（外缘暗红描边 → 尖端色 → 中间色 → 底部白热芯）。
 *   网格：宽 0.6、高 1 的四边形，底边中点在原点，大小 = 物体缩放。
 *   朝向：面片竖直方向 = 世界「上」投影到屏幕上的方向（火苗永远往上窜，镜头翻滚 / 震屏时不跟着歪），几乎正对着往下看时退回屏幕的「上」。
 *   混合：预乘「半加法」——颜色照加法叠上去，同时按 0.7 × 不透明度压暗身后（纯加法在亮沙地 / 天空前会被洗成一片淡黄白，看不出橙红）。
 * 一次性的火舌组（FlameTongues.Ground / Pillar）：地上一簇一跳一跳的火苗（最后 0.6 s 收小熄灭），爆炸火柱（一圈 7 片 0.12 s 蹿到顶再收回，约 0.7 s）。
 *   池化，同场上限 160 片，句柄可以提前熄灭（0.3 s 收掉）；换关清场。
 * 挂在骨骼上的常驻火舌由调用方自己建（createFlameTongue）、每帧写 uAlpha 和缩放（同 Unity FlameTongue.Attach + Set）。
 */
import * as THREE from 'three';
import { roundHalfEven } from './budget';
import { FxHandle, FxSlot } from './handle';

/** 全场火舌共用的时间（Unity _Time.y）：内核每帧写；没有内核时（检视页）调用方自己写 */
export const FLAME_TIME = { value: 0 };

/** Three.js 默认三色：白热芯 0xfff1c0、橙 0xffa030、暗红尖 0xd8401a（FlameTongue.DefaultHot / Mid / Tip） */
export const FLAME_HOT = 0xfff1c0, FLAME_MID = 0xffa030, FLAME_TIP = 0xd8401a;
/** FlameTongues.MaxTongues */
export const MAX_TONGUES = 160;
/** 半加法压暗身后的比例（SF_FxFlame：a × 0.7） */
export const FLAME_COVER = 0.7;

const VERT = /* glsl */ `
varying vec2 vUv;
varying float vFogDepth;
void main() {
  vUv = uv;
  vec4 originVS = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  float sx = length(modelMatrix[0].xyz), sy = length(modelMatrix[1].xyz);
  // 世界「上」投影到屏幕（观察空间 xy）：火苗往上窜；正对着往下看时投影退化，退回屏幕的上
  vec3 upVS = (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz;
  vec2 up2 = upVS.xy;
  float len = length(up2);
  up2 = len > 0.25 ? up2 / len : normalize(mix(vec2(0.0, 1.0), up2 / max(len, 1e-4), len / 0.25));
  vec2 right2 = vec2(up2.y, -up2.x);
  vec4 vs = originVS;
  vs.xy += right2 * (position.x * sx) + up2 * (position.y * sy);
  vFogDepth = -vs.z;
  gl_Position = projectionMatrix * vs;
}`;

const FRAG = /* glsl */ `
uniform float uTime; uniform float uSeed; uniform float uAlpha; uniform vec3 uHot; uniform vec3 uMid; uniform vec3 uTip;
varying vec2 vUv;
varying float vFogDepth;
#ifdef USE_FOG
  uniform vec3 fogColor;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
#endif
float sfHash(vec3 p) { return fract(sin(dot(p, vec3(17.1, 113.7, 51.3))) * 43758.5453); }
float sfNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(sfHash(i), sfHash(i + vec3(1, 0, 0)), f.x), mix(sfHash(i + vec3(0, 1, 0)), sfHash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(sfHash(i + vec3(0, 0, 1)), sfHash(i + vec3(1, 0, 1)), f.x), mix(sfHash(i + vec3(0, 1, 1)), sfHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
vec2 sfHash2(vec2 p) { return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
// 带抗锯齿的硬台阶
float sfBand(float v, float edge, float w) { return clamp((v - edge) / w + 0.5, 0.0, 1.0); }
void main() {
  float seed = uSeed;
  float h = vUv.y;
  float t = uTime * 2.2 + seed * 13.0;
  float x = (vUv.x - 0.5) * 2.0;
  float n1 = sfNoise(vec3(vUv.x * 2.5 + seed * 7.0, h * 2.2 - t, seed));
  float n2 = sfNoise(vec3(vUv.x * 5.5, h * 4.5 - t * 1.6, seed + 3.0));
  // 翻卷：一道往上走的 S 形摆动 + 噪声扭动，越往上越厉害
  float sway = (sin(h * 5.2 - t * 2.3 + seed * 6.28) * 0.2 + (n1 - 0.5) * 0.6) * h;
  float xs = x + sway;
  // 水滴形主体
  float width = sqrt(max(h, 0.0)) * (1.0 - h * 0.78) + 0.05;
  float d = 1.0 - abs(xs) / width;
  // 顶上分成两三条火舌：顶边按 x 起伏，舌尖跟着时间左右换位
  float tongues = 0.5 + 0.5 * sin(xs * 7.0 + n2 * 3.0 + t * 0.7);
  float topCut = 0.6 + 0.32 * tongues * clamp(1.0 - abs(xs) * 0.8, 0.0, 1.0);
  d = min(d, (topCut - h) * 3.2);
  d += (n2 - 0.5) * 0.22;
  // 断开往上飘的小火团：上半段一格一格的圆团，越高越小
  vec2 bp = vec2(xs * 2.4 + seed * 3.1, h * 3.2 - t * 1.25);
  vec2 cell = floor(bp);
  vec2 rc = sfHash2(cell + seed * 17.0);
  vec2 f = fract(bp) - (0.3 + 0.4 * rc);
  float br = 0.3 * smoothstep(1.02, 0.5, h) * step(0.45, rc.x) * step(abs(x), 0.75) * step(0.45, h);
  float blob = br > 0.01 ? (1.0 - length(f) / br) * 0.6 : -1.0;
  d = max(d, blob);
  d *= smoothstep(0.0, 0.06, h);
  // 夹住再求导：格子之间的跳变不能把抗锯齿宽度撑大
  d = clamp(d, -0.5, 1.0);
  float aa = clamp(fwidth(d) * 1.2, 1e-3, 0.06);
  float body = sfBand(d, 0.0, aa);
  float a = body * clamp(uAlpha, 0.0, 1.0);
  if (a < 0.01) discard;
  // 卡通色阶：外缘一圈暗红描边 → 尖端色 → 中间色 → 底部白热芯
  vec3 col = uTip * 0.62;
  col = mix(col, uTip, sfBand(d, 0.07, aa));
  col = mix(col, uMid * 1.2, sfBand(d - h * 0.2, 0.14, aa));
  col = mix(col, uHot * 1.55, sfBand(d - h * 0.75, 0.38, aa));
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogF = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
  #else
    float fogF = smoothstep(fogNear, fogFar, vFogDepth);
  #endif
  col = mix(col, vec3(0.0), fogF);
#endif
  gl_FragColor = vec4(col, a);
  #include <colorspace_fragment>
  // 半加法：叠色的同时压暗身后 70%（实心的卡通火苗，亮沙地前也看得出橙红）
  gl_FragColor = vec4(gl_FragColor.rgb * a, a * ${FLAME_COVER.toFixed(2)});
}`;

let quad: THREE.BufferGeometry | null = null;

/** 宽 0.6、高 1 的四边形，底边中点在原点（FlameTongues.Quad） */
export function flameQuad(): THREE.BufferGeometry {
  if (quad) return quad;
  quad = new THREE.PlaneGeometry(0.6, 1, 1, 1);
  quad.translate(0, 0.5, 0);
  quad.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), 1.6);
  return quad;
}

export type FlameTongueMesh = THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;

let base: THREE.ShaderMaterial | null = null;

/** 一片火舌（材质每片一份：uAlpha / uSeed / 三色各自写；调用方持有，dispose 自己管） */
export function createFlameTongue(seed = Math.random(), hot = FLAME_HOT, mid = FLAME_MID, tip = FLAME_TIP): FlameTongueMesh {
  if (!base) {
    base = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
        uTime: { value: 0 }, uSeed: { value: 0 }, uAlpha: { value: 1 },
        uHot: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uTip: { value: new THREE.Color() },
      }]),
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, depthTest: true, side: THREE.DoubleSide, fog: true, toneMapped: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    base.name = 'fx.flame';
  }
  const mat = base.clone();
  // 时间全场共用一个对象（clone 会拷成新对象）
  mat.uniforms.uTime = FLAME_TIME;
  mat.uniforms.uSeed.value = seed;
  (mat.uniforms.uHot.value as THREE.Color).setHex(hot);
  (mat.uniforms.uMid.value as THREE.Color).setHex(mid);
  (mat.uniforms.uTip.value as THREE.Color).setHex(tip);
  const m = new THREE.Mesh(flameQuad(), mat);
  m.frustumCulled = false;
  m.renderOrder = 15;
  m.castShadow = false;
  m.name = 'fx.flameTongue';
  return m;
}

// ───────────────────────────── 一次性火舌组 ─────────────────────────────

/** 火柱一片在 u（0..1 的寿命进度）时的 [宽, 高, 不透明度]（FlameTongues.Step 的 pillar 分支） */
export function pillarPose(u: number, h: number): [number, number, number] {
  const rise = u < 0.17 ? u / 0.17 : 1 - ((u - 0.17) / 0.83) * 0.6;
  const w = h * 0.55 * (1 - u * 0.5);
  return [w, Math.max(0.01, h * rise), Math.max(0, 1 - u * u)];
}

/** 地火一片在 age 秒时的 [x, y, z 缩放, 不透明度]（FlameTongues.Step 的地面分支；base = 这片的大小，phase = 相位） */
export function groundPose(age: number, duration: number, base: number, phase: number, killK = 1): [number, number, number, number] {
  const fadeIn = Math.min(1, age / 0.2);
  const fadeOut = Math.min(1, Math.max(0, (duration - age) / 0.6)) * killK;
  const pulse = 0.75 + 0.35 * Math.sin(age * 9 + phase) + 0.15 * Math.sin(age * 23 + phase * 2);
  const s = base * fadeIn * fadeOut;
  return [s * 0.9, s * pulse * 1.4, s, 0.9 * fadeOut];
}

/** Ground 的片数：Clamp(Round(count × Lerp(0.6, 1, 画质密度)), 1, 24) */
export function groundCount(count: number, density: number): number {
  return Math.min(24, Math.max(1, roundHalfEven(count * (0.6 + 0.4 * Math.min(1, Math.max(0, density))))));
}

class Group extends FxSlot {
  readonly items: FlameTongueMesh[] = [];
  readonly base: number[] = [];
  readonly phase: number[] = [];
  readonly delay: number[] = [];
  readonly height: number[] = [];
  pillar = false;
  age = 0;
  duration = 1;
  kill = -1;

  cancelFx(): void {
    if (this.active && this.kill < 0) this.kill = this.age;
  }
}

export interface FlameHost {
  groundY(x: number, y: number, z: number, maxDrop: number): number;
  density(): number;
}

const _p = new THREE.Vector3();

export class FlameTongues {
  readonly group = new THREE.Group();
  private readonly groups: Group[] = [];
  private readonly pool: FlameTongueMesh[] = [];
  private live = 0;

  constructor(private readonly host: FlameHost) {
    this.group.name = 'fx.flames';
  }

  /** 场上一次性火舌的片数 */
  get activeCount(): number {
    return this.live;
  }

  private take(hot: number, mid: number, tip: number): FlameTongueMesh {
    const t = this.pool.pop() ?? createFlameTongue();
    t.material.uniforms.uSeed.value = Math.random();
    (t.material.uniforms.uHot.value as THREE.Color).setHex(hot);
    (t.material.uniforms.uMid.value as THREE.Color).setHex(mid);
    (t.material.uniforms.uTip.value as THREE.Color).setHex(tip);
    t.visible = true;
    this.group.add(t);
    this.live++;
    return t;
  }

  private give(t: FlameTongueMesh): void {
    t.visible = false;
    t.removeFromParent();
    this.pool.push(t);
    this.live--;
  }

  private takeGroup(): Group {
    let g = this.groups.find(x => !x.active);
    if (!g) this.groups.push(g = new Group());
    g.claim();
    g.age = 0;
    g.kill = -1;
    g.items.length = g.base.length = g.phase.length = g.delay.length = g.height.length = 0;
    return g;
  }

  /**
   * 地上一簇跳动的火苗：count 片撒在 center 周围 radius 内（贴地），持续 duration 秒；size = 火苗大小（0.5 ≈ 半米高）。颜色缺省白热 → 橙 → 暗红
   */
  ground(center: THREE.Vector3, radius: number, count: number, duration: number, size = 0.5, hot = FLAME_HOT, mid = FLAME_MID, tip = FLAME_TIP): FxHandle {
    if (!Number.isFinite(center.x + center.y + center.z) || !(count > 0) || !(duration > 0)) return FxHandle.NONE;
    const n = groundCount(count, this.host.density());
    if (this.live + n > MAX_TONGUES) return FxHandle.NONE;
    const g = this.takeGroup();
    g.pillar = false;
    g.duration = duration;
    for (let i = 0; i < n; i++) {
      const t = this.take(hot, mid, tip);
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * radius;
      _p.set(center.x + Math.cos(a) * r, center.y, center.z + Math.sin(a) * r);
      const gy = this.host.groundY(_p.x, _p.y + 0.8, _p.z, 2);
      if (Number.isFinite(gy) && Math.abs(gy - center.y) < 0.8) _p.y = gy;
      t.position.set(_p.x, _p.y + 0.02, _p.z);
      g.items.push(t);
      g.base.push(size * (0.6 + Math.random() * 0.6));
      g.phase.push(Math.random() * 10);
      g.delay.push(0);
      g.height.push(0);
    }
    this.step(g, 0);
    return FxHandle.of(g);
  }

  /** 爆炸火柱：一圈 7 片火舌从 ground 猛地蹿起（0.12 s 到顶）、随后收矮变细淡出（约 0.7 s）；radius = 散布、height = 中间那片的高度 */
  pillar(ground: THREE.Vector3, radius: number, height: number, hot = FLAME_HOT, mid = FLAME_MID, tip = FLAME_TIP): FxHandle {
    if (!Number.isFinite(ground.x + ground.y + ground.z) || !(height > 0)) return FxHandle.NONE;
    const n = 7;
    if (this.live + n > MAX_TONGUES) return FxHandle.NONE;
    const g = this.takeGroup();
    g.pillar = true;
    g.duration = 0.8;
    for (let i = 0; i < n; i++) {
      const t = this.take(hot, mid, tip);
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.4, r = i === 0 ? 0 : radius * (0.35 + Math.random() * 0.4);
      t.position.set(ground.x + Math.cos(a) * r, ground.y, ground.z + Math.sin(a) * r);
      g.items.push(t);
      g.base.push(0);
      g.phase.push(0);
      g.delay.push(i === 0 ? 0 : Math.random() * 0.08);
      g.height.push(height * (i === 0 ? 1 : 0.55 + Math.random() * 0.35));
    }
    this.step(g, 0);
    return FxHandle.of(g);
  }

  private step(g: Group, dt: number): void {
    g.age += dt;
    const killK = g.kill >= 0 ? Math.min(1, Math.max(0, 1 - (g.age - g.kill) / 0.3)) : 1;
    for (let i = 0; i < g.items.length; i++) {
      const t = g.items[i];
      let sx: number, sy: number, sz: number, a: number;
      if (g.pillar) {
        const u = Math.max(0, g.age - g.delay[i]) / 0.7;
        const [w, h, o] = pillarPose(u, g.height[i]);
        sx = sz = w;
        sy = h;
        a = o * killK;
      } else {
        [sx, sy, sz, a] = groundPose(g.age, g.duration, g.base[i], g.phase[i], killK);
      }
      const show = a > 0.005 && sy > 0.005;
      t.visible = show;
      if (!show) continue;
      t.scale.set(Math.max(1e-3, sx), Math.max(1e-3, sy), Math.max(1e-3, sz));
      t.material.uniforms.uAlpha.value = Math.min(1, Math.max(0, a));
    }
  }

  update(dt: number, now: number): void {
    FLAME_TIME.value = now;
    if (!(dt > 0)) return;
    for (const g of this.groups) {
      if (!g.active) continue;
      this.step(g, dt);
      const done = g.age >= g.duration + 0.1 || (g.kill >= 0 && g.age - g.kill > 0.3);
      if (!done) continue;
      for (const t of g.items) this.give(t);
      g.items.length = 0;
      g.active = false;
    }
  }

  clear(): void {
    for (const g of this.groups) {
      if (!g.active) continue;
      for (const t of g.items) this.give(t);
      g.items.length = 0;
      g.active = false;
    }
  }
}
