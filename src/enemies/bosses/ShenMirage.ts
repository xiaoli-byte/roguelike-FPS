/**
 * 蜃的海市（docs/ch1-elites-bosses.md「首领 · 蜃」）：壳顶那座城、它吐出来的假城（会消失的假掩体）、它自己的幻影都用这一套。
 *
 * - MirageCity：半透明的金白色建筑（城楼、塔、圆顶、城墙，几何拼的），像热浪里的倒影——
 *   边缘比中间亮（菲涅耳，亮度过 1 让泛光吃到），整座城左右晃、往上一道道波纹爬，底部化进蜃气里；外加一层错开一点、更淡的重影。
 *   加法混合、不写深度：看着是「光」不是「实物」。setOpacity 渐隐渐显（假城消失、幻影散掉）。
 * - MirageVapour：蜃气。一团团珠光色（金白、淡粉、淡青）的软烟从源头滚出来、往上飘、边飘边胀大变淡；一个 Points 一次绘制。
 *
 * 纯表现，不碰战斗；坐标都是局部的，挂到哪个节点下面就跟着它走。
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// ───────────── 建筑（单位：米，脚底 y = 0） ─────────────

const parts: THREE.BufferGeometry[] = [];
const box = (w: number, h: number, d: number, x: number, y: number, z: number): void => {
  parts.push(new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z));
};
/** 四坡屋顶：压扁的四棱锥，底下一块出檐的薄板 */
const roof = (w: number, d: number, h: number, x: number, y: number, z: number): void => {
  parts.push(new THREE.BoxGeometry(w * 1.18, h * 0.12, d * 1.18).translate(x, y + h * 0.06, z));
  parts.push(new THREE.ConeGeometry(Math.SQRT1_2 * w, h, 4, 1).rotateY(Math.PI / 4).scale(1, 1, d / w).translate(x, y + h * 0.12 + h / 2, z));
};
const dome = (r: number, x: number, y: number, z: number): void => {
  parts.push(new THREE.CylinderGeometry(r, r, r * 0.9, 16, 1).translate(x, y + r * 0.45, z));
  parts.push(new THREE.SphereGeometry(r * 1.03, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2).translate(x, y + r * 0.9, z));
  parts.push(new THREE.CylinderGeometry(r * 0.05, r * 0.05, r * 0.55, 6).translate(x, y + r * 2.2, z));
};
/** 城楼：墩台 + 两层楼阁 */
function gate(x: number, z: number, s: number, yaw = 0): void {
  const start = parts.length;
  box(3 * s, 1.4 * s, 1.2 * s, 0, 0, 0);
  for (let i = -3; i <= 3; i++) box(0.22 * s, 0.22 * s, 1.2 * s, i * 0.42 * s, 1.4 * s, 0);
  box(2.1 * s, 0.75 * s, 0.85 * s, 0, 1.4 * s, 0);
  roof(2.4 * s, 1.1 * s, 0.55 * s, 0, 2.15 * s, 0);
  box(1.3 * s, 0.45 * s, 0.6 * s, 0, 2.75 * s, 0);
  roof(1.6 * s, 0.85 * s, 0.5 * s, 0, 3.2 * s, 0);
  place(start, x, z, yaw);
}
/** 塔：五层，一层比一层小，顶上塔刹 */
function pagoda(x: number, z: number, s: number): void {
  const start = parts.length;
  let y = 0;
  for (let i = 0; i < 5; i++) {
    const w = (1.0 - i * 0.14) * s;
    box(w, 0.5 * s, w, 0, y, 0);
    roof(w * 1.1, w * 1.1, 0.28 * s, 0, y + 0.5 * s, 0);
    y += 0.72 * s;
  }
  parts.push(new THREE.CylinderGeometry(0.05 * s, 0.05 * s, 0.7 * s, 6).translate(0, y + 0.35 * s, 0));
  parts.push(new THREE.SphereGeometry(0.11 * s, 10, 6).translate(0, y + 0.75 * s, 0));
  place(start, x, z, 0);
}
/** 圆顶屋：方台上一个鼓座加圆顶 */
function domeHall(x: number, z: number, s: number): void {
  const start = parts.length;
  box(1.6 * s, 0.7 * s, 1.6 * s, 0, 0, 0);
  dome(0.62 * s, 0, 0.7 * s, 0);
  place(start, x, z, 0);
}
/** 一段城墙（带垛口） */
function wall(x0: number, z0: number, x1: number, z1: number, s: number): void {
  const start = parts.length;
  const len = Math.hypot(x1 - x0, z1 - z0);
  box(len, 0.7 * s, 0.3 * s, 0, 0, 0);
  const n = Math.max(2, Math.floor(len / (0.42 * s)));
  for (let i = 0; i < n; i++) box(0.2 * s, 0.2 * s, 0.3 * s, -len / 2 + (i + 0.5) * (len / n), 0.7 * s, 0);
  place(start, (x0 + x1) / 2, (z0 + z1) / 2, Math.atan2(z1 - z0, x1 - x0) * -1);
}
function place(start: number, x: number, z: number, yaw: number): void {
  for (let i = start; i < parts.length; i++) parts[i].rotateY(yaw).translate(x, 0, z);
}
function take(): THREE.BufferGeometry {
  const list = parts.splice(0).map(g => (g.index ? g.toNonIndexed() : g));
  for (const g of list) for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  const out = mergeGeometries(list, false) as THREE.BufferGeometry;
  for (const g of list) g.dispose();
  out.computeBoundingBox();
  return out;
}

export type MirageLayout = 'crown' | 'gate' | 'pagoda' | 'domes';

const geoCache = new Map<MirageLayout, THREE.BufferGeometry>();
/** 几种布局（1 倍大小）：crown = 壳顶上一整座小城（约 5 米宽），gate / pagoda / domes = 单独一座（假城的掩体用） */
function cityGeometry(layout: MirageLayout): THREE.BufferGeometry {
  const hit = geoCache.get(layout);
  if (hit) return hit;
  if (layout === 'crown') {
    gate(0, 0.6, 0.62);
    pagoda(-1.55, -0.55, 0.55);
    domeHall(1.45, -0.35, 0.62);
    domeHall(0.35, -1.25, 0.45);
    wall(-2.2, 0.3, -0.95, 0.75, 0.55);
    wall(0.95, 0.75, 2.2, 0.25, 0.55);
    wall(-1.0, -1.3, 1.1, -1.35, 0.5);
  } else if (layout === 'gate') {
    gate(0, 0, 1.25);
    wall(-3.4, 0.0, -1.9, 0.0, 1.2);
    wall(1.9, 0.0, 3.4, 0.0, 1.2);
  } else if (layout === 'pagoda') {
    pagoda(0, 0, 1.3);
  } else {
    domeHall(-0.9, 0, 1.1);
    domeHall(1.0, 0.3, 0.9);
  }
  const g = take();
  geoCache.set(layout, g);
  return g;
}

// ───────────── 海市的着色器 ─────────────

const CITY_VERT = /* glsl */ `
uniform float uTime, uHeight, uShimmer, uSeed;
varying vec3 vN;
varying vec3 vView;
varying vec3 vWorld;
varying float vH;
void main() {
  vec3 p = position;
  float h = clamp(p.y / uHeight, 0.0, 1.0);
  // 热浪：横向的波一道道往上爬，越高晃得越厉害
  float k = uShimmer * (0.5 + h);
  p.x += k * 0.07 * sin(p.y * 3.3 - uTime * 4.6 + uSeed);
  p.z += k * 0.05 * sin(p.y * 2.4 - uTime * 3.7 + uSeed * 1.7);
  p.y *= 1.0 + 0.025 * uShimmer * sin(uTime * 1.9 + uSeed);
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorld = wp.xyz;
  vH = h;
  vN = normalize(mat3(modelMatrix) * normal);
  vView = cameraPosition - wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const CITY_FRAG = /* glsl */ `
uniform float uTime, uOpacity, uSeed;
uniform vec3 uColor, uRim;
varying vec3 vN;
varying vec3 vView;
varying vec3 vWorld;
varying float vH;
void main() {
  vec3 n = normalize(vN);
  float fres = pow(1.0 - abs(dot(n, normalize(vView))), 2.2);
  // 一道道往上走的亮纹（热浪里的折光）
  float band = 0.5 + 0.5 * sin(vWorld.y * 8.0 - uTime * 3.2 + sin(vWorld.x * 1.3 + uTime * 0.9 + uSeed) * 1.6);
  float flick = 0.86 + 0.14 * sin(uTime * 6.5 + vWorld.x * 2.1 + uSeed);
  // 底部化进蜃气、顶上略淡
  float fade = smoothstep(0.0, 0.3, vH) * (1.0 - 0.3 * smoothstep(0.75, 1.0, vH));
  float a = (0.1 + 0.5 * fres + 0.08 * band) * fade * flick * uOpacity;
  vec3 col = mix(uColor, uRim, fres) * (0.85 + 0.35 * band);
  gl_FragColor = vec4(col * a, a);
}`;

/** 描边：建筑的棱线一道金光（海市是「光画出来的城」），和墙面一起晃 */
const LINE_FRAG = /* glsl */ `
uniform float uTime, uOpacity, uSeed;
uniform vec3 uRim;
varying vec3 vN;
varying vec3 vView;
varying vec3 vWorld;
varying float vH;
void main() {
  float fade = smoothstep(0.0, 0.3, vH) * (1.0 - 0.3 * smoothstep(0.75, 1.0, vH));
  float flick = 0.7 + 0.3 * sin(uTime * 7.3 + vWorld.y * 5.0 + uSeed);
  float a = 0.6 * fade * flick * uOpacity;
  gl_FragColor = vec4(uRim * a, a);
}`;

const edgeCache = new Map<MirageLayout, THREE.BufferGeometry>();
function cityEdges(layout: MirageLayout): THREE.BufferGeometry {
  const hit = edgeCache.get(layout);
  if (hit) return hit;
  const e = new THREE.EdgesGeometry(cityGeometry(layout), 25);
  const n = e.getAttribute('position').count;
  const nor = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) nor[i * 3 + 1] = 1;
  e.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  edgeCache.set(layout, e);
  return e;
}

/** 一座海市（一组建筑 + 棱线 + 一层重影） */
export class MirageCity {
  readonly root = new THREE.Group();
  private readonly mats: THREE.ShaderMaterial[] = [];
  private opacity = 1;
  private time = 0;

  constructor(layout: MirageLayout, opts: { seed?: number; shimmer?: number; color?: THREE.ColorRepresentation; rim?: THREE.ColorRepresentation; intensity?: number } = {}) {
    const geo = cityGeometry(layout);
    const height = Math.max(0.5, geo.boundingBox ? geo.boundingBox.max.y : 3);
    const seed = opts.seed ?? Math.random() * 10;
    const k = opts.intensity ?? 1;
    const color = new THREE.Color(opts.color ?? 0xffcf78).multiplyScalar(1.0 * k);
    const rim = new THREE.Color(opts.rim ?? 0xffecc0).multiplyScalar(2.2 * k);
    for (const [i, off] of [[0, 0], [1, 1]] as const) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: CITY_VERT,
        fragmentShader: CITY_FRAG,
        uniforms: {
          uTime: { value: 0 }, uHeight: { value: height }, uShimmer: { value: opts.shimmer ?? 1 }, uSeed: { value: seed + i * 3.1 },
          uOpacity: { value: i === 0 ? 1 : 0.4 }, uColor: { value: color }, uRim: { value: rim },
        },
        transparent: true,
        depthWrite: false,
        blending: THREE.CustomBlending,
        // 预乘的加法：颜色加上去、不压暗背后
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
        side: THREE.FrontSide,
        toneMapped: false,
      });
      const m = new THREE.Mesh(geo, mat);
      m.frustumCulled = false;
      m.renderOrder = 6;
      // 重影：错开一点、略高一点
      if (off) m.position.set(0.16, 0.06, -0.08);
      this.root.add(m);
      this.mats.push(mat);
    }
    const lineMat = new THREE.ShaderMaterial({
      vertexShader: CITY_VERT,
      fragmentShader: LINE_FRAG,
      uniforms: {
        uTime: { value: 0 }, uHeight: { value: height }, uShimmer: { value: opts.shimmer ?? 1 }, uSeed: { value: seed },
        uOpacity: { value: 1 }, uRim: { value: rim.clone().multiplyScalar(0.9) },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      toneMapped: false,
    });
    const lines = new THREE.LineSegments(cityEdges(layout), lineMat);
    lines.frustumCulled = false;
    lines.renderOrder = 6;
    this.root.add(lines);
    this.mats.push(lineMat);
  }

  /** 0..1：渐隐渐显 */
  setOpacity(o: number): void {
    this.opacity = THREE.MathUtils.clamp(o, 0, 1);
    this.mats[0].uniforms.uOpacity.value = this.opacity;
    this.mats[1].uniforms.uOpacity.value = this.opacity * 0.4;
    this.mats[2].uniforms.uOpacity.value = this.opacity;
    this.root.visible = this.opacity > 0.003;
  }

  update(dt: number): void {
    this.time += dt;
    for (const m of this.mats) m.uniforms.uTime.value = this.time;
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const m of this.mats) m.dispose();
  }
}

// ───────────── 蜃气 ─────────────

const VAPOUR_VERT = /* glsl */ `
attribute vec3 aStart;
attribute vec3 aVel;
attribute vec4 aLife; // x = 出生时刻偏移, y = 寿命, z = 尺寸, w = 色相
uniform float uTime, uPx, uEmit, uGrow;
varying float vA;
varying float vTint;
varying float vSeed;
void main() {
  float life = aLife.y;
  float age = mod(uTime + aLife.x, life);
  float u = age / life;
  // 每一团从源头滚出来：先往外推、再往上飘，边飘边打卷
  vec3 p = aStart + aVel * age;
  p.y += 0.35 * age * age;
  p.x += 0.35 * sin(age * 1.7 + aLife.w * 6.28);
  p.z += 0.35 * cos(age * 1.3 + aLife.w * 4.0);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float size = aLife.z * (0.6 + uGrow * u);
  gl_PointSize = size * uPx / max(0.1, -mv.z);
  gl_Position = projectionMatrix * mv;
  // 淡入、淡出；喷得少的时候整体淡
  vA = smoothstep(0.0, 0.15, u) * (1.0 - smoothstep(0.55, 1.0, u)) * uEmit;
  vTint = aLife.w;
  vSeed = aLife.x;
}`;

const VAPOUR_FRAG = /* glsl */ `
uniform float uOpacity, uTime;
uniform vec3 uGold, uPink, uCyan;
varying float vA;
varying float vTint;
varying float vSeed;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c) * 2.0;
  // 软边 + 一点不规则（像一团烟，不是圆点）
  float ang = atan(c.y, c.x);
  float lump = 0.82 + 0.18 * sin(ang * 3.0 + vSeed * 5.0 + uTime * 0.7);
  float a = smoothstep(1.0, 0.25, r / lump) * vA * uOpacity;
  if (a < 0.003) discard;
  // 珠光：金白里透一点粉、一点青
  vec3 col = vTint < 0.6 ? uGold : (vTint < 0.8 ? mix(uGold, uPink, 0.6) : mix(uGold, uCyan, 0.55));
  col *= 0.9 + 0.3 * (1.0 - r);
  gl_FragColor = vec4(col * a, a);
}`;

/** 蜃气（count 团烟，从局部原点附近的 radius 范围里滚出来；dir = 主要往哪边推，局部坐标） */
export class MirageVapour {
  readonly points: THREE.Points;
  private readonly mat: THREE.ShaderMaterial;
  private time = 0;

  constructor(opts: { count?: number; radius?: number; size?: number; speed?: number; dir?: THREE.Vector3; lift?: number; life?: number; intensity?: number; seed?: number } = {}) {
    const n = opts.count ?? 70;
    const rad = opts.radius ?? 1;
    const speed = opts.speed ?? 0.8;
    const dir = (opts.dir ?? new THREE.Vector3(0, 0, 0)).clone();
    const lift = opts.lift ?? 0.4;
    const life = opts.life ?? 4.5;
    let s = (opts.seed ?? 1) * 9301 + 49297;
    const rnd = (): number => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
    const start = new Float32Array(n * 3), vel = new Float32Array(n * 3), lf = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * rad;
      start.set([Math.cos(a) * r, rnd() * 0.3, Math.sin(a) * r], i * 3);
      vel.set([dir.x * speed + Math.cos(a) * speed * 0.35, lift * (0.6 + 0.6 * rnd()), dir.z * speed + Math.sin(a) * speed * 0.35], i * 3);
      lf.set([rnd() * life, life * (0.7 + 0.6 * rnd()), (opts.size ?? 1.3) * (0.7 + 0.6 * rnd()), rnd()], i * 4);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    geo.setAttribute('aStart', new THREE.BufferAttribute(start, 3));
    geo.setAttribute('aVel', new THREE.BufferAttribute(vel, 3));
    geo.setAttribute('aLife', new THREE.BufferAttribute(lf, 4));
    const k = opts.intensity ?? 1;
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VAPOUR_VERT,
      fragmentShader: VAPOUR_FRAG,
      uniforms: {
        uTime: { value: 0 }, uPx: { value: 600 }, uEmit: { value: 1 }, uGrow: { value: 1.6 }, uOpacity: { value: 0.34 * k },
        uGold: { value: new THREE.Color(0xfff0c8).multiplyScalar(1.15) }, uPink: { value: new THREE.Color(0xffc8d8) }, uCyan: { value: new THREE.Color(0xc8f4ff) },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      toneMapped: false,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 7;
  }

  /** 喷多少（0..1，淡出 = 慢慢降到 0） */
  setEmit(e: number): void {
    this.mat.uniforms.uEmit.value = THREE.MathUtils.clamp(e, 0, 1);
    this.points.visible = e > 0.003;
  }

  /** camera / 视口高（像素）：粒子按透视换算像素大小 */
  update(dt: number, camera: THREE.PerspectiveCamera, viewportHeight: number): void {
    this.time += dt;
    this.mat.uniforms.uTime.value = this.time;
    const f = 1 / Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
    this.mat.uniforms.uPx.value = (viewportHeight / 2) * f;
  }

  dispose(): void {
    this.points.removeFromParent();
    this.points.geometry.dispose();
    this.mat.dispose();
  }
}
