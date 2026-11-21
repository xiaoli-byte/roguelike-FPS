/**
 * 地面预警（Unity Telegraph.cs + SF_Telegraph.shader）：圆 / 环 / 扇形 / 长条 / 辐条 / 正多边形；样式：预警 / 冲击环 / 持续区域。
 *   预警：倒计时填充（圆类从外沿往里收，长条 / 辐条由近到远推；紧迫度 = 进度²，亮边随之变亮，脉动 10 → 32 rad/s 相位逐帧积分），
 *         填满后闪一下、略放大、消失；撤回时停在当前进度、0.1 s 淡出。默认统一危险色（第三章品红、其余正红）+ 暗衬边 + 地面乘色。
 *   冲击环：线性（与冲击波判定同步）或缓出扩散，越往外越细，淡出。持续区域：流动的熔岩 / 火焰纹理 + 亮边。
 * 池化（上限 64，满了先挤掉正在淡出的，再挤最老的）。
 *
 * 网页投射方式：Unity 首选体积投射（从深度图重建坐标），网页没有现成的场景深度图，所以用「贴地网格」——按形状的投影盒铺一张网格，
 * 每个顶点按那一点的地面高度落下来（坡面 / 台阶跟着起伏，同 Unity 的贴合效果；角色本来就不在网格上，不需要角色排除），
 * 形状坐标作为顶点属性传进去，片元着色器与 SF_Telegraph 的 ShadeTelegraph / MultiplyWeight 逐行一致；乘色另一遍（Blend DstColor Zero）先画。
 */
import * as THREE from 'three';
import { linear } from './color';
import { drapeGrid } from './drape';
import { FxHandle, FxSlot } from './handle';
import { type FxRgba, fromHex, rgba } from './presets';

export type TelegraphShape = 'Circle' | 'Annulus' | 'Sector' | 'Line' | 'Spokes' | 'Polygon';
export type TelegraphStyle = 'Warning' | 'Ring' | 'Zone';
export type TelegraphTone = 'Auto' | 'Danger' | 'Own' | 'Thunder';

/** 预警的统一色板（Unity TelegraphPalette） */
export const TelegraphPalette = {
  /** 赤红：沙地、冰雪、石地 */
  Crimson: fromHex(0xff1c24),
  /** 电光品红：火狱（第三章） */
  Magenta: fromHex(0xff2bd6),
  /** 紫红雷光：第四章雷的身份层 */
  Thunder: fromHex(0xff4fd8),
  ThunderBacking: rgba(0.29, 0.1, 0.43, 0.55),
  DangerBacking: rgba(0.05, 0, 0.025, 0.62),
  /** 当前关卡的危险色：关卡 id 以「3-」开头是品红，其余赤红 */
  danger(levelId: string): FxRgba {
    return levelId.startsWith('3-') ? this.Magenta : this.Crimson;
  },
  /** 乘色：危险色按最亮通道归一后往白里退 10% */
  multiplyFor(d: FxRgba): FxRgba {
    const m = Math.max(1e-3, d.r, d.g, d.b);
    const t = 0.1;
    return rgba(d.r / m + (1 - d.r / m) * t, d.g / m + (1 - d.g / m) * t, d.b / m + (1 - d.b / m) * t, 1);
  },
  /** 原色预警的暗衬边：同色压暗 */
  backingFor(c: FxRgba): FxRgba {
    return rgba(c.r * 0.12, c.g * 0.12, c.b * 0.12, 0.45);
  },
};

/** 一个预警的全部参数（Unity TelegraphSpec；yaw / halfAngle 是度，yaw 0 = +Z、往 +X 为正，同网页 atan2(dx, dz)） */
export interface TelegraphSpec {
  shape: TelegraphShape;
  style: TelegraphStyle;
  center: THREE.Vector3;
  yaw: number;
  radius: number;
  inner: number;
  halfAngle: number;
  width: number;
  count: number;
  duration: number;
  hold: number;
  color: FxRgba;
  tone: TelegraphTone;
  additive: boolean;
  linear: boolean;
}

export const isDanger = (sp: Pick<TelegraphSpec, 'tone' | 'style'>): boolean => sp.tone === 'Danger' || (sp.tone === 'Auto' && sp.style === 'Warning');

function specOf(p: Partial<TelegraphSpec> & { center: THREE.Vector3; radius: number }): TelegraphSpec {
  return {
    shape: 'Circle', style: 'Warning', yaw: 0, inner: 0, halfAngle: 0, width: 0, count: 0, duration: 0.5, hold: 0, color: rgba(1, 1, 1, 1), tone: 'Auto',
    additive: false, linear: false, ...p, center: p.center.clone(),
  };
}

const CANCEL_FADE = 0.1, OUTRO = 0.14, MAX_SLOTS = 64;
/** 投影盒在形状外留的余量（米）：暗衬边画在这里面 */
const PAD = 0.6;
/** 网格离地抬高（米）+ 深度偏移，免得和地面打架 */
const LIFT = 0.05;

// ───────────────────────────── 着色器 ─────────────────────────────

const VERT = /* glsl */ `
attribute vec2 aQ;
varying vec2 vQ;
void main() {
  vQ = aQ;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SHAPE = /* glsl */ `
#define SF_PI 3.14159265
#define SF_TAU 6.2831853
uniform vec4 uColor;
uniform vec4 uColor2;
uniform vec4 uAnim;
uniform vec4 uAnim2;
uniform vec4 uShape0;
uniform vec4 uShape1;
uniform vec4 uMode;
uniform vec4 uMul;
varying vec2 vQ;
struct TeleShape { float edge; float prog; float span; float ang; float along; float lane; };
TeleShape evalShape(vec2 q) {
  TeleShape s;
  float d = length(q);
  float ang = atan(q.x, q.y);
  s.ang = ang; s.along = d; s.lane = 0.0;
  float kind = uMode.x;
  if (kind < 0.5) {
    float outer = uShape0.x, inner = uShape0.y, halfAngle = uShape0.z;
    float e = outer - d;
    if (inner > 0.0) e = min(e, d - inner);
    if (halfAngle < 3.1) {
      float da = abs(ang) - halfAngle;
      e = min(e, -d * sin(clamp(da, -1.5707, 1.5707)));
    }
    s.edge = e;
    s.span = max(outer - inner, 1e-3);
    s.prog = clamp((d - inner) / s.span, 0.0, 1.0);
  } else if (kind < 1.5) {
    float w = uShape1.x, len = uShape0.x;
    s.edge = min(w - abs(q.x), min(q.y, len - q.y));
    s.span = max(len, 1e-3);
    s.prog = clamp(q.y / s.span, 0.0, 1.0);
    s.along = q.y; s.lane = q.x;
  } else if (kind < 2.5) {
    float n = max(1.0, uShape0.w), seg = SF_TAU / n, rot = uShape1.y;
    float phi = rot + floor((ang - rot) / seg + 0.5) * seg;
    vec2 dir = vec2(sin(phi), cos(phi));
    float along = dot(q, dir);
    float across = q.x * dir.y - q.y * dir.x;
    float len = uShape0.x, inner = uShape0.y, w = uShape1.x;
    s.edge = min(w - abs(across), min(along - inner, len - along));
    s.span = max(len - inner, 1e-3);
    s.prog = clamp((along - inner) / s.span, 0.0, 1.0);
    s.along = along; s.lane = across;
  } else {
    float n = max(3.0, uShape0.w), seg = SF_TAU / n;
    float a = ang - uShape1.y + seg * 0.5;
    a = a - seg * floor(a / seg) - seg * 0.5;
    float pd = d * cos(a);
    float apothem = uShape0.x * cos(SF_PI / n);
    s.edge = apothem - pd;
    s.span = max(apothem, 1e-3);
    s.prog = clamp(pd / s.span, 0.0, 1.0);
  }
  return s;
}
`;

const FRAG_MAIN = /* glsl */ `
${SHAPE}
vec4 shadeTelegraph(vec2 q) {
  q /= 1.0 + 0.06 * uAnim2.x;
  TeleShape s = evalShape(q);
  float fw = clamp(fwidth(s.edge), 1e-4, 0.6);
  float fwp = clamp(fwidth(s.prog) * s.span, 1e-4, 0.6);
  float inside = clamp(s.edge / fw + 0.5, 0.0, 1.0);
  float rimM = uShape1.z;
  float rimW = max(rimM, fw * 3.4);
  float rim = inside * (1.0 - clamp((s.edge - rimW) / fw + 0.5, 0.0, 1.0));
  float backW = min(max(rimM * 0.6, fw * 2.6), max(uShape1.w, fw));
  float backing = (1.0 - inside) * (1.0 - clamp((-s.edge - backW) / fw + 0.5, 0.0, 1.0));
  float progress = uAnim.x, opacity = uAnim.y, pulse = uAnim.z, flash = uAnim.w;
  float t = uAnim2.y, u = uAnim2.w;
  bool additive = uMode.z > 0.5;
  vec3 base = uColor.rgb;
  vec3 col;
  float a;
  if (uMode.y < 0.5) {
    bool closing = uMode.x < 0.5 || uMode.x > 2.5;
    float f = closing ? 1.0 - progress : progress;
    float frontM = (s.prog - f) * s.span;
    float filled = (closing ? clamp(frontM / fwp + 0.5, 0.0, 1.0) : clamp(-frontM / fwp + 0.5, 0.0, 1.0)) * step(0.001, progress);
    float front = (1.0 - clamp((abs(frontM) - fwp * 1.3) / fwp, 0.0, 1.0)) * step(0.02, progress) * step(progress, 0.995);
    float deco = 0.0;
    if (uMode.x < 0.5) {
      float r01 = length(q) / max(uShape0.x, 1e-3);
      deco = step(0.55, fract(s.ang / SF_TAU * 28.0 + t * 0.35)) * step(0.8, r01) * step(r01, 0.86) * 0.22;
    } else if (uMode.x < 2.5) {
      deco = step(0.55, fract(s.along * 0.3 - abs(s.lane) * 0.3 - t * 1.6)) * 0.1;
    }
    float body = 0.15 + 0.05 * u + filled * (0.19 + 0.13 * u) + deco;
    body *= uMul.x > 0.0 ? mix(1.0, 0.7, clamp(uMul.x, 0.0, 1.0)) : 1.0;
    float glow = mix(1.0, 1.3, u) * mix(0.85, 1.0, pulse);
    float rimA = mix(0.88, 1.0, u) * mix(0.85, 1.0, pulse);
    col = base * mix(0.85, 1.0, filled);
    vec3 frontCol = uMul.x > 0.0 ? base * 1.45 + vec3(0.06, 0.02, 0.02) : mix(base, vec3(1.0), 0.35) * 1.4;
    col = mix(col, frontCol, front);
    col = mix(col, base * glow, rim);
    a = max(max(body, front * 0.9), rim * rimA);
  } else if (uMode.y < 1.5) {
    float th = max((0.035 + 0.09 * (1.0 - progress)) * s.span, fwp * 2.5);
    float dm = abs(s.prog - progress) * s.span;
    float ring = 1.0 - smoothstep(th * 0.5, th, dm);
    float wake = s.prog < progress ? pow(s.prog / max(progress, 1e-3), 4.0) * 0.3 : 0.0;
    a = ring + wake;
    col = additive ? base + 0.7 * ring * ring * ring : base * (1.0 + 0.6 * ring);
    if (!additive) {
      float outside = (s.prog - progress) * s.span;
      float shade = step(0.0, outside - th * 0.5) * (1.0 - smoothstep(fwp * 2.0, fwp * 3.5 + th * 0.4, outside - th * 0.5)) * step(0.02, progress);
      col = mix(col, uColor2.rgb, shade * (1.0 - ring));
      a = max(a, shade * uColor2.a * 0.8);
    }
    backing = 0.0;
  } else {
    float n = sin(q.x * 1.3 + t * 1.2) * sin(q.y * 1.5 - t * 0.9);
    n += 0.6 * sin((q.x - q.y) * 0.8 + t * 2.3);
    n += 0.35 * sin(length(q) * 2.2 - t * 3.0);
    float hot = clamp(0.5 + 0.3 * n, 0.0, 1.0);
    col = mix(base * 0.55, base * 1.35 + vec3(0.25, 0.18, 0.05), hot);
    a = 0.38 + 0.3 * hot + rim * 0.5;
    col *= 1.0 + rim * 0.5;
  }
  col = mix(col, col * 1.6 + 0.15, clamp(flash * 0.5, 0.0, 1.0));
  a = clamp(a, 0.0, 1.0) * inside;
  if (!additive) {
    float back = backing * uColor2.a;
    col = mix(uColor2.rgb, col, inside);
    a = max(a, back);
  }
  a *= opacity * uColor.a;
  return vec4(col, a);
}
void main() {
  vec4 c = shadeTelegraph(vQ);
  if (c.a < 0.002) discard;
  gl_FragColor = c;
  #include <colorspace_fragment>
}
`;

const FRAG_MUL = /* glsl */ `
${SHAPE}
float multiplyWeight(vec2 q) {
  q /= 1.0 + 0.06 * uAnim2.x;
  TeleShape s = evalShape(q);
  float fw = clamp(fwidth(s.edge), 1e-4, 0.6);
  float fwp = clamp(fwidth(s.prog) * s.span, 1e-4, 0.6);
  float inside = clamp(s.edge / fw + 0.5, 0.0, 1.0);
  float progress = uAnim.x;
  bool closing = uMode.x < 0.5 || uMode.x > 2.5;
  float f = closing ? 1.0 - progress : progress;
  float frontM = (s.prog - f) * s.span;
  float filled = (closing ? clamp(frontM / fwp + 0.5, 0.0, 1.0) : clamp(-frontM / fwp + 0.5, 0.0, 1.0)) * step(0.001, progress);
  float k = inside * (0.8 + 0.2 * filled) * clamp(uMul.x, 0.0, 1.0);
  return k * clamp(uAnim.y, 0.0, 1.0) * uColor.a;
}
void main() {
  float k = multiplyWeight(vQ);
  if (k < 0.002) discard;
  gl_FragColor = vec4(mix(vec3(1.0), uMul.yzw, clamp(k, 0.0, 1.0)), 1.0);
}
`;

interface TeleUniforms {
  [k: string]: THREE.IUniform;
  uColor: THREE.IUniform<THREE.Vector4>;
  uColor2: THREE.IUniform<THREE.Vector4>;
  uAnim: THREE.IUniform<THREE.Vector4>;
  uAnim2: THREE.IUniform<THREE.Vector4>;
  uShape0: THREE.IUniform<THREE.Vector4>;
  uShape1: THREE.IUniform<THREE.Vector4>;
  uMode: THREE.IUniform<THREE.Vector4>;
  uMul: THREE.IUniform<THREE.Vector4>;
}

function makeUniforms(): TeleUniforms {
  const v = () => ({ value: new THREE.Vector4() });
  return { uColor: v(), uColor2: v(), uAnim: v(), uAnim2: v(), uShape0: v(), uShape1: v(), uMode: v(), uMul: v() };
}

// ───────────────────────────── 槽位 ─────────────────────────────

export class TelegraphSlot extends FxSlot {
  readonly geo = new THREE.BufferGeometry();
  readonly u = makeUniforms();
  readonly mat: THREE.ShaderMaterial;
  readonly mulMat: THREE.ShaderMaterial;
  readonly mesh: THREE.Mesh;
  readonly mulMesh: THREE.Mesh;
  spec!: TelegraphSpec;
  age = 0;
  phase = 0;
  fade = -1;
  fadeFrom = 0;
  progress = 0;
  opacity = 0;
  pulse = 1;
  flash = 0;
  grow = 0;
  seed = 0;
  stamp = 0;
  private placedKey = '';

  constructor(readonly owner: Telegraph) {
    super();
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.u, vertexShader: VERT, fragmentShader: FRAG_MAIN, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.mulMat = new THREE.ShaderMaterial({
      uniforms: this.u, vertexShader: VERT, fragmentShader: FRAG_MUL, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mulMesh = new THREE.Mesh(this.geo, this.mulMat);
    for (const m of [this.mesh, this.mulMesh]) {
      m.visible = false;
      m.frustumCulled = false;
      m.matrixAutoUpdate = false;
    }
    this.mesh.name = 'fx.telegraph';
    this.mulMesh.name = 'fx.telegraph.mul';
  }

  /** 还在倒计时（没填满、没撤回）：只有这时候撤回才算数 */
  get pending(): boolean {
    return this.active && this.fade < 0 && this.spec.style === 'Warning' && this.age < this.spec.duration;
  }

  cancelFx(): void {
    if (!this.active || this.fade >= 0) return;
    if (this.spec.style === 'Warning' && this.age >= this.spec.duration) return;
    this.owner.fade(this);
  }

  override moveFx(position: THREE.Vector3): void {
    this.spec.center.copy(position);
    this.owner.place(this);
  }

  override retargetFx(from: THREE.Vector3, to: THREE.Vector3): void {
    new TelegraphHandle(this, this.gen).setLine(from, to, this.spec.width);
  }

  /** 已经按这组参数铺过网格就不重铺 */
  needsDrape(key: string): boolean {
    if (key === this.placedKey) return false;
    this.placedKey = key;
    return true;
  }

  resetDrape(): void {
    this.placedKey = '';
  }
}

/** 预警句柄（Unity TelegraphHandle）：查询进度、撤回、改位置 / 朝向 / 半径 / 颜色；槽位被复用或结束后都是空操作 */
export class TelegraphHandle extends FxHandle {
  static override readonly NONE = new TelegraphHandle(null, 0);

  constructor(private readonly tslot: TelegraphSlot | null, private readonly tgen: number) {
    super(tslot, tgen);
  }

  private get s(): TelegraphSlot | null {
    return this.tslot && this.tslot.gen === this.tgen && this.tslot.active ? this.tslot : null;
  }

  get pending(): boolean {
    return !!this.s?.pending;
  }

  get progress(): number {
    return this.s?.progress ?? 0;
  }

  /** 不管填没填满，约 0.1 s 淡出 */
  fadeOut(): void {
    const s = this.s;
    if (s) s.owner.fade(s);
  }

  /** 立刻收起（不淡出） */
  end(): void {
    const s = this.s;
    if (s) s.owner.hide(s);
  }

  setLine(from: THREE.Vector3, to: THREE.Vector3, width: number): void {
    const s = this.s;
    if (!s || !Number.isFinite(from.x + from.y + from.z + to.x + to.y + to.z)) return;
    const dx = to.x - from.x, dz = to.z - from.z;
    const len = Math.hypot(dx, dz);
    s.spec.center.copy(from);
    s.spec.radius = Math.max(0.1, len);
    if (len > 1e-3) s.spec.yaw = (Math.atan2(dx, dz) * 180) / Math.PI;
    if (width > 0) s.spec.width = width;
    s.owner.place(s);
  }

  setYaw(yawDeg: number): void {
    const s = this.s;
    if (!s || !Number.isFinite(yawDeg)) return;
    s.spec.yaw = yawDeg;
    s.owner.place(s);
  }

  setRadius(outer: number, inner = -1): void {
    const s = this.s;
    if (!s || !(outer > 0)) return;
    s.spec.radius = outer;
    if (inner >= 0) s.spec.inner = Math.min(inner, outer * 0.98);
    s.owner.place(s);
  }

  setColor(color: FxRgba): void {
    const s = this.s;
    if (!s) return;
    s.spec.color = { ...color };
    s.owner.applyColor(s);
  }

  /** 预警：改成从现在起再过 remaining 秒填满（进度从当前值平滑接着走） */
  retime(remaining: number): void {
    const s = this.s;
    if (!s || s.spec.style !== 'Warning' || s.fade >= 0 || !Number.isFinite(remaining)) return;
    s.spec.duration = s.age + Math.min(60, Math.max(0.05, remaining));
  }
}

// ───────────────────────────── 预警系统 ─────────────────────────────

export interface TelegraphHost {
  /** (x, z) 处 refY 附近能站上去的表面高度（Unity SurfaceAt：从 refY + 4 往下 12 m）；没有返回 NaN */
  surfaceY(x: number, z: number, refY: number): number;
  /** 当前关卡 id（第三章换品红） */
  levelId(): string;
}

const _right = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _box = new THREE.Vector3();


export class Telegraph {
  readonly group = new THREE.Group();
  private readonly slots: TelegraphSlot[] = [];
  private stamp = 0;

  constructor(private readonly host: TelegraphHost) {
    this.group.name = 'fx.telegraphs';
  }

  // ── 入口 ──

  spawn(p: Partial<TelegraphSpec> & { center: THREE.Vector3; radius: number }): TelegraphHandle {
    if (!Number.isFinite(p.center.x + p.center.y + p.center.z) || !(p.radius > 0) || !Number.isFinite(p.radius)) return TelegraphHandle.NONE;
    return this.take(specOf(p));
  }

  /** 圆形落点预警：duration 秒内由外沿往里收 */
  circle(center: THREE.Vector3, radius: number, duration: number, color: FxRgba, tone: TelegraphTone = 'Auto'): TelegraphHandle {
    return this.spawn({ shape: 'Circle', center, radius, duration, color, tone });
  }

  /** 圆环预警（inner 以内安全） */
  annulus(center: THREE.Vector3, inner: number, outer: number, duration: number, color: FxRgba): TelegraphHandle {
    return this.spawn({ shape: 'Annulus', center, radius: outer, inner: Math.min(outer * 0.98, Math.max(0, inner)), duration, color });
  }

  /** 扇形预警：中线朝 yaw（度），半角 halfAngle（度），可带内半径 */
  sector(center: THREE.Vector3, yawDeg: number, halfAngleDeg: number, radius: number, duration: number, color: FxRgba, inner = 0,
    tone: TelegraphTone = 'Auto'): TelegraphHandle {
    return this.spawn({
      shape: 'Sector', center, yaw: yawDeg, halfAngle: halfAngleDeg, radius, inner: Math.min(radius * 0.98, Math.max(0, inner)), duration, color, tone,
    });
  }

  /** 长条预警：从 from 到 to、全宽 width，由近到远填满；hold = 填满后再亮几秒 */
  lane(from: THREE.Vector3, to: THREE.Vector3, width: number, duration: number, color: FxRgba, hold = 0, tone: TelegraphTone = 'Auto'): TelegraphHandle {
    const dx = to.x - from.x, dz = to.z - from.z;
    const len = Math.hypot(dx, dz);
    const yaw = len > 1e-3 ? (Math.atan2(dx, dz) * 180) / Math.PI : 0;
    return this.spawn({ shape: 'Line', center: from, yaw, radius: Math.max(0.1, len), width: Math.max(0.05, width), duration, hold, color, tone });
  }

  /** 辐条预警：count 条、长 length、全宽 width，第一条朝 yaw（度） */
  spokes(center: THREE.Vector3, count: number, length: number, width: number, yawDeg: number, duration: number, color: FxRgba, inner = 0): TelegraphHandle {
    return this.spawn({
      shape: 'Spokes', center, count: Math.max(1, count), radius: length, width: Math.max(0.05, width), yaw: yawDeg,
      inner: Math.min(length * 0.9, Math.max(0, inner)), duration, color,
    });
  }

  /** 正多边形预警：外接圆半径 radius、sides 条边，一条边的法线朝 yaw（度） */
  polygon(center: THREE.Vector3, sides: number, radius: number, yawDeg: number, duration: number, color: FxRgba): TelegraphHandle {
    return this.spawn({ shape: 'Polygon', center, count: Math.max(3, sides), radius, yaw: yawDeg, duration, color });
  }

  /** 向外线性扩散的冲击波环（与冲击波判定同步）：半径以 speed 增长到 maxRadius；伤人的传 tone = Danger */
  wave(center: THREE.Vector3, maxRadius: number, speed: number, color: FxRgba, tone: TelegraphTone = 'Auto'): TelegraphHandle {
    return this.spawn({
      shape: 'Circle', style: 'Ring', center, radius: maxRadius, duration: maxRadius / Math.max(0.1, speed), color, additive: true, linear: true, tone,
    });
  }

  /** 缓出扩散的冲击环（装饰：这一下的爆发范围；Fx.Ring 用） */
  ring(center: THREE.Vector3, radius: number, duration: number, color: FxRgba): TelegraphHandle {
    return this.spawn({ shape: 'Circle', style: 'Ring', center, radius, duration, color, additive: true });
  }

  /** 持续区域（地火、熔池）：流动纹理，持续 duration 秒 */
  zone(center: THREE.Vector3, radius: number, duration: number, color: FxRgba): TelegraphHandle {
    return this.spawn({ shape: 'Circle', style: 'Zone', center, radius, duration, color });
  }

  // ── 脚下的危险 ──

  /**
   * p（玩家脚底点）落在哪些还在倒计时的危险预警里：返回其中最高的进度 0..1，不在任何危险预警里返回 −1（Unity Telegraph.DangerAt）
   */
  dangerAt(p: THREE.Vector3, margin = 0.3): number {
    let best = -1;
    for (const s of this.slots) {
      if (!s.active || s.fade >= 0) continue;
      const sp = s.spec;
      if (sp.style !== 'Warning' || !isDanger(sp) || !(sp.color.a > 0) || s.age >= sp.duration + sp.hold) continue;
      if (Math.abs(p.y - sp.center.y) > 3) continue;
      if (!telegraphContains(sp, p, margin) || s.progress <= best) continue;
      best = s.progress;
    }
    return best;
  }

  /** 正在显示的预警数（测试） */
  get activeCount(): number {
    let n = 0;
    for (const s of this.slots) if (s.active) n++;
    return n;
  }

  /** 全部收起（换关清场） */
  clear(): void {
    for (const s of this.slots) if (s.active) this.hide(s);
  }

  // ── 槽位 ──

  private take(spec: TelegraphSpec): TelegraphHandle {
    if (spec.style === 'Warning' && !(spec.duration > 0)) spec.duration = 0.5;
    spec.duration = Math.min(60, Math.max(0.05, Number.isFinite(spec.duration) ? spec.duration : 0.5));
    spec.hold = Math.max(0, Number.isFinite(spec.hold) ? spec.hold : 0);
    spec.radius = Math.min(spec.radius, 80);
    if (spec.shape === 'Line' || spec.shape === 'Spokes') spec.width = Math.max(0.05, spec.width);
    if (spec.shape === 'Sector' && !(spec.halfAngle > 0)) spec.halfAngle = 45;
    let s: TelegraphSlot | null = null, fading: TelegraphSlot | null = null, oldest: TelegraphSlot | null = null;
    for (const x of this.slots) {
      if (!x.active) { s = x; break; }
      if (x.fade >= 0 && (!fading || x.stamp < fading.stamp)) fading = x;
      if (!oldest || x.stamp < oldest.stamp) oldest = x;
    }
    if (!s) s = this.slots.length < MAX_SLOTS ? this.create() : fading ?? oldest;
    if (!s) return TelegraphHandle.NONE;
    s.claim();
    s.stamp = ++this.stamp;
    s.spec = spec;
    s.age = 0;
    s.phase = 0;
    s.fade = -1;
    s.progress = 0;
    s.flash = 0;
    s.grow = 0;
    s.pulse = 1;
    s.seed = Math.random() * 10;
    s.opacity = spec.style === 'Ring' ? 1 : 0;
    s.resetDrape();
    this.applyColor(s);
    this.place(s);
    this.animate(s);
    s.mesh.visible = true;
    s.mulMesh.visible = this.usesMultiply(s);
    return new TelegraphHandle(s, s.gen);
  }

  private create(): TelegraphSlot {
    const s = new TelegraphSlot(this);
    this.group.add(s.mulMesh, s.mesh);
    this.slots.push(s);
    return s;
  }

  private usesMultiply(s: TelegraphSlot): boolean {
    return isDanger(s.spec) && s.spec.style === 'Warning';
  }

  /** 实际用的主色：危险配色 = 当前关卡的危险色（alpha 沿用传进来的；0 = 隐形，其余不低于 0.85） */
  private mainColor(sp: TelegraphSpec): FxRgba {
    const alpha = sp.color.a <= 0 ? 0 : Math.max(0.85, Math.min(1, sp.color.a));
    if (sp.tone === 'Thunder') return { ...TelegraphPalette.Thunder, a: alpha };
    if (!isDanger(sp)) return sp.color;
    return { ...TelegraphPalette.danger(this.host.levelId()), a: alpha };
  }

  applyColor(s: TelegraphSlot): void {
    const sp = s.spec;
    const main = this.mainColor(sp);
    const lin = linear(main, { r: 0, g: 0, b: 0 });
    s.u.uColor.value.set(lin.r, lin.g, lin.b, main.a);
    const back = sp.tone === 'Thunder' ? TelegraphPalette.ThunderBacking : isDanger(sp) ? TelegraphPalette.DangerBacking : TelegraphPalette.backingFor(sp.color);
    const bl = linear(back, { r: 0, g: 0, b: 0 });
    s.u.uColor2.value.set(bl.r, bl.g, bl.b, back.a);
    const mul = TelegraphPalette.multiplyFor(TelegraphPalette.danger(this.host.levelId()));
    const ml = linear(mul, { r: 0, g: 0, b: 0 });
    if (this.usesMultiply(s)) s.u.uMul.value.set(1, ml.r, ml.g, ml.b);
    else s.u.uMul.value.set(0, 1, 1, 1);
    const add = sp.additive && !isDanger(sp);
    s.mat.blending = add ? THREE.AdditiveBlending : THREE.NormalBlending;
    // 持续区域先画、冲击环叠在预警上（Unity 体积队列 −1 / 0 / +1）
    const order = sp.style === 'Zone' ? -1 : sp.style === 'Ring' ? 1 : 0;
    s.mesh.renderOrder = 5 + order;
    s.mulMesh.renderOrder = 4.5 + order;
  }

  /** 投影盒（Unity Place）+ 铺贴地网格 */
  place(s: TelegraphSlot): void {
    const sp = s.spec;
    const yaw = (sp.yaw * Math.PI) / 180;
    _fwd.set(Math.sin(yaw), 0, Math.cos(yaw));
    _right.set(Math.cos(yaw), 0, -Math.sin(yaw));
    let sx: number, sz: number, ox = 0, oz = 0, kind: number, rim: number;
    _box.copy(sp.center);
    switch (sp.shape) {
      case 'Line':
        sx = sp.width + PAD * 2; sz = sp.radius + PAD * 2;
        oz = -sp.radius * 0.5;
        _box.addScaledVector(_fwd, sp.radius * 0.5);
        kind = 1;
        rim = Math.min(0.4, Math.max(0.1, sp.width * 0.16));
        break;
      case 'Spokes':
        sx = sz = (sp.radius + PAD) * 2;
        kind = 2;
        rim = Math.min(0.2, Math.max(0.05, sp.width * 0.25));
        break;
      case 'Polygon':
        sx = sz = (sp.radius + PAD) * 2;
        kind = 3;
        rim = Math.min(0.5, Math.max(0.16, sp.radius * 0.08));
        break;
      default:
        sx = sz = (sp.radius + PAD) * 2;
        kind = 0;
        rim = Math.min(0.5, Math.max(0.16, sp.radius * 0.08));
    }
    const halfAngle = sp.shape === 'Sector' && sp.halfAngle < 179.5 ? (sp.halfAngle * Math.PI) / 180 : 4;
    const inner = sp.shape === 'Annulus' || sp.shape === 'Sector' || sp.shape === 'Spokes' ? sp.inner : 0;
    const add = sp.additive && !isDanger(sp);
    s.u.uShape0.value.set(sp.radius, inner, halfAngle, sp.count);
    s.u.uShape1.value.set(sp.width * 0.5, 0, rim, PAD - 0.08);
    s.u.uMode.value.set(kind, sp.style === 'Warning' ? 0 : sp.style === 'Ring' ? 1 : 2, add ? 1 : 0, 0);
    const key = `${_box.x.toFixed(2)},${_box.y.toFixed(2)},${_box.z.toFixed(2)},${sx.toFixed(2)},${sz.toFixed(2)},${sp.yaw.toFixed(1)}`;
    if (s.needsDrape(key)) this.drape(s, sx, sz, ox, oz);
  }

  /** 铺网格：每个顶点落到那一点的地面；形状坐标 q = 盒内局部坐标 − 形状原点 */
  private drape(s: TelegraphSlot, sx: number, sz: number, ox: number, oz: number): void {
    drapeGrid(s.geo, _box, (s.spec.yaw * Math.PI) / 180, sx, sz, ox, oz, (x, z, refY) => this.host.surfaceY(x, z, refY), LIFT);
  }

  // ── 动画 ──

  fade(s: TelegraphSlot): void {
    if (!s.active || s.fade >= 0) return;
    s.fade = 0;
    s.fadeFrom = s.opacity;
    s.flash = 0;
  }

  hide(s: TelegraphSlot): void {
    s.active = false;
    s.mesh.visible = false;
    s.mulMesh.visible = false;
  }

  update(dt: number): void {
    if (dt <= 0) return;
    for (const s of this.slots) {
      if (!s.active) continue;
      if (!step(s, dt)) {
        this.hide(s);
        continue;
      }
      this.animate(s);
    }
  }

  private animate(s: TelegraphSlot): void {
    const u = s.progress * s.progress;
    s.u.uAnim.value.set(s.progress, s.opacity, s.pulse, s.flash);
    s.u.uAnim2.value.set(s.grow, s.age + s.seed, s.seed, u);
  }
}

/** 推进一帧；返回 false = 该收起了（Unity Telegraph.Step） */
function step(s: TelegraphSlot, dt: number): boolean {
  const sp = s.spec;
  if (s.fade >= 0) {
    s.fade += dt;
    const o = s.fade / CANCEL_FADE;
    if (o >= 1) return false;
    s.opacity = s.fadeFrom * (1 - o) * (1 - o);
    return true;
  }
  if (sp.style === 'Warning' && s.age < sp.duration) s.progress += (1 - s.progress) * Math.min(1, dt / Math.max(1e-4, sp.duration - s.age));
  s.age += dt;
  switch (sp.style) {
    case 'Ring': {
      const t = s.age / sp.duration;
      if (t >= 1) return false;
      s.progress = sp.linear ? t : 1 - (1 - t) * (1 - t) * (1 - t);
      s.opacity = Math.pow(1 - t, 1.3) * (sp.linear ? 1 : 1.2);
      return true;
    }
    case 'Zone': {
      if (s.age >= sp.duration) return false;
      s.progress = 1;
      s.opacity = Math.min(1, s.age / 0.2) * Math.min(1, (sp.duration - s.age) / 0.3);
      return true;
    }
    default: {
      if (s.age < sp.duration) {
        s.progress = Math.min(1, Math.max(0, s.progress));
        s.opacity = Math.min(1, s.age / 0.1) * 0.95;
      } else if (s.age < sp.duration + sp.hold) {
        s.progress = 1;
        s.opacity = 0.95;
      } else {
        const o = (s.age - sp.duration - sp.hold) / OUTRO;
        if (o >= 1) return false;
        s.progress = 1;
        s.opacity = (1 - o) * 1.25;
        s.flash = 1 - o;
        s.grow = o;
      }
      const u = s.progress * s.progress;
      s.phase += dt * (10 + 22 * u);
      s.pulse = 0.7 + 0.3 * Math.sin(s.phase);
      return true;
    }
  }
}

/** 水平面上 p 在不在预警形状里（Unity Telegraph.Contains：与着色器同一套几何，外扩 margin 米） */
export function telegraphContains(sp: Pick<TelegraphSpec, 'shape' | 'center' | 'yaw' | 'radius' | 'inner' | 'halfAngle' | 'width' | 'count'>,
  p: { x: number; z: number }, margin = 0): boolean {
  const dx = p.x - sp.center.x, dz = p.z - sp.center.z;
  const yaw = (sp.yaw * Math.PI) / 180;
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  const rx = fz, rz = -fx;
  const dist = Math.hypot(dx, dz);
  switch (sp.shape) {
    case 'Line': {
      const along = dx * fx + dz * fz, lane = dx * rx + dz * rz;
      return along >= -margin && along <= sp.radius + margin && Math.abs(lane) <= sp.width * 0.5 + margin;
    }
    case 'Spokes': {
      const n = Math.max(1, sp.count);
      for (let i = 0; i < n; i++) {
        const a = yaw + (i * Math.PI * 2) / n;
        const ux = Math.sin(a), uz = Math.cos(a);
        const along = dx * ux + dz * uz, across = Math.abs(ux * dz - uz * dx);
        if (along >= sp.inner - margin && along <= sp.radius + margin && across <= sp.width * 0.5 + margin) return true;
      }
      return false;
    }
    case 'Polygon': {
      const n = Math.max(3, sp.count);
      const seg = (Math.PI * 2) / n;
      const rel = Math.atan2(dx * rx + dz * rz, dx * fx + dz * fz);
      const a = rel - Math.round(rel / seg) * seg;
      return dist * Math.cos(a) <= sp.radius * Math.cos(Math.PI / n) + margin;
    }
    default: {
      if (dist > sp.radius + margin) return false;
      const inner = sp.shape === 'Annulus' || sp.shape === 'Sector' ? sp.inner : 0;
      if (inner > 0 && dist < inner - margin) return false;
      if (sp.shape !== 'Sector' || sp.halfAngle >= 179.5 || dist < 1e-3) return true;
      let delta = ((Math.atan2(dx, dz) * 180) / Math.PI - sp.yaw) % 360;
      if (delta > 180) delta -= 360;
      if (delta < -180) delta += 360;
      const off = Math.abs(delta) - sp.halfAngle;
      return off <= 0 || dist * Math.sin((Math.min(off, 90) * Math.PI) / 180) <= margin;
    }
  }
}
