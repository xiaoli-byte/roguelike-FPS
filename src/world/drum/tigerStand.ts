/**
 * 第四章 · 雷泽夔鼓 · 4-A 虎座的实机样片（docs/level-design/scenes-v4/feasibility.md「先做样片」，ch4.md「4-A 虎座」）。
 * 只搭那一个画面，不接玩法：镜子一样的浅水，四条朱漆描金的虎腿（各带一只四趾的虎爪，趾尖包铜），头顶整片是鼓的肚子，
 * 正中的音孔漏下一根光柱；水上漂着掉下来的鼓钉帽，虎尾在后面拱出水面；鼓沿外面是紫色的雷暴。
 * 全章规则「雷落鼓响」：鼓沿那一圈铜钉一颗颗亮过去（倒数），雷劈在鼓外的缺口里，电顺着虎腿下来、从爪底下推出水环。
 *
 * 渲染和第四章进正式游戏的那一套一样（plateau/stage/layer.ts）：高原材质补丁、雷暴天气（plateau/weather.ts）、出图后期（FilmPost），
 * 检视页是 sample-lab.html?map=4-A（样片的组装在 tigerSample.ts）。坐标：鼓心在原点，y 向上，水面 y = 0；主视觉从南（+z）往北看。
 */
import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { buildSky } from '../plateau/backdrop';
import { srgb } from '../plateau/fx';
import { HeightGrid } from '../plateau/grid';
import { WORLD_UNIFORMS, patchMaterial } from '../plateau/materials';
import { CollisionWorld } from '../plateau/walker';
import { bellyTexture, bronzeTexture, hideRollTexture, lacquerTigerTexture } from './textures';

export const TIGER = {
  /** 水面、水底（浅水：没过脚面） */
  water: 0,
  bed: -0.35,
  /** 鼓肚子：最低处（音孔）离水面多高、鼓沿半径和高度、音孔半径 */
  hubY: 76,
  rimR: 178,
  rimY: 122,
  holeR: 9,
  /**
   * 四条虎腿（x, z）和腿粗（半径）。四只虎都朝南跪（尾巴在北），前面两只往里转一点：从鼓底往南走进来的人，
   * 一抬眼四只爪的趾都正对着他（主视觉的构图：前爪在画面两下角、后爪在中间两侧）
   */
  legs: [[-60, 48], [60, 48], [-60, -62], [60, -62]] as [number, number][],
  legR: 19,
  /** 可走的范围（离鼓心） */
  playR: 150,
  /** 鼓沿那一圈铜钉几颗 */
  studs: 48,
  /** 光 */
  light: {
    /** 主光（低角度，从南偏西的缺口斜照进鼓底）：指向太阳的方向 */
    sunDir: new THREE.Vector3(-0.35, 0.2, 1).normalize(),
    sun: '#ffd2a0', sunIntensity: 3.4,
    /** 半球光：天 = 头顶朱漆鼓肚子的反光（暗红紫）；地 = 镜面水反上来的雷暴天光（偏冷的粉紫，鼓肚子靠它照亮） */
    hemiSky: '#6a4058', hemiGround: '#a07a96', hemiIntensity: 1.5,
    /** 水面的反光（从下往上，照亮朝下的鼓肚子）：镜面水把鼓外的天光反上去 */
    bounce: '#e0a6b4', bounceIntensity: 1.6,
    /**
     * 出图曝光（FilmPost 的 exposure，第四章缺省 1）：鼓底是盖着的，比高原露天暗。按概念图同一块地方比明度定的：
     * 曝光 1 时腿 / 鼓肚子 / 水 / 缺口的天比概念图暗 10–16（Lab L*），彩度对得上——要调的是曝光，不是颜色
     */
    exposure: 1.9,
    /** 地平线、雾（晴 / 雷暴） */
    horizon: '#8c7aa6', stormHorizon: '#6a5a86',
    fog: { near: 140, far: 2200 },
  },
};

/** 鼓肚子在离鼓心 r 处的高度（从音孔往外缓缓抬到鼓沿） */
export const bellyY = (r: number): number => TIGER.hubY + (TIGER.rimY - TIGER.hubY) * Math.pow(Math.min(1, r / TIGER.rimR), 1.7);

/** 浅水的水底：一张平的高度网格（行走、天气的落点查它）；水面 0、水底 −0.35 */
class DrumFloor extends HeightGrid {
  constructor() {
    super({ minX: -220, maxX: 220, minZ: -220, maxZ: 220 });
    this.h.fill(TIGER.bed);
    for (let j = 0; j < this.nz; j++) for (let i = 0; i < this.nx; i++) {
      const k = this.idx(i, j);
      this.basin[k] = Math.hypot(this.X(i), this.Z(j)) - TIGER.playR;
      this.colors.set([0.2, 0.18, 0.22], k * 3);
      this.mat.set([0, 0, 0, 1], k * 4);
    }
  }
  waterLevelAt(): number { return TIGER.water; }
}

// ───────────────────────────── 水 ─────────────────────────────

const WATER_VS = /* glsl */ `
uniform mat4 textureMatrix;
varying vec4 vUv;
varying vec3 vWorld;
void main() {
  vUv = textureMatrix * vec4(position, 1.0);
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const WATER_FS = /* glsl */ `
uniform vec3 color;
uniform sampler2D tDiffuse;
uniform float uTime;
uniform float uFlash;
uniform vec3 uDeep;
uniform vec3 uFogCol;
uniform vec2 uFogNF;
uniform vec3 uSpot;
uniform vec3 uSpotCol;
uniform vec3 uRingCol;
#define RINGS 6
uniform vec4 uRing[RINGS];
varying vec4 vUv;
varying vec3 vWorld;
float h(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float n(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1.0, 0.0)), u.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), u.x), u.y);
}
void main() {
  vec2 p = vWorld.xz;
  float t = uTime;
  // 两层细浪：近看有皱纹，远看是镜子
  vec2 w = vec2(n(p * 0.3 + vec2(t * 0.2, t * 0.1)), n(p * 0.37 - vec2(t * 0.15, -t * 0.18))) - 0.5;
  w += (vec2(n(p * 1.4 + t * 0.5), n(p * 1.5 - t * 0.4)) - 0.5) * 0.45;
  vec4 uv = vUv;
  uv.xy += w * 0.014 * uv.w;
  // 水环：雷落在水上，一圈电光贴着水面往外推（30 m/s），推过的地方水面一皱
  float glow = 0.0;
  for (int i = 0; i < RINGS; i++) {
    vec4 R = uRing[i];
    float age = t - R.z;
    if (R.w <= 0.0 || age < 0.0 || age > 6.0) continue;
    vec2 dv = p - R.xy;
    float d = length(dv);
    float x = d - (12.0 + age * 26.0);
    float env = exp(-x * x / 1.3);
    float fade = 1.0 - age / 6.0;
    glow += R.w * env * fade;
    uv.xy += (dv / max(d, 1e-3)) * env * 0.05 * uv.w * fade;
  }
  vec3 refl = texture2DProj(tDiffuse, uv).rgb;
  vec3 view = normalize(cameraPosition - vWorld);
  float fres = 0.2 + 0.8 * pow(1.0 - clamp(view.y, 0.0, 1.0), 4.0);
  vec3 body = uDeep * (0.85 + 0.3 * n(p * 0.05 + t * 0.01));
  vec3 col = mix(body, refl * vec3(0.74, 0.7, 0.82), clamp(0.2 + 0.55 * fres, 0.0, 0.78));
  // 音孔光柱落在水上的一块亮斑
  float sd = length(p - uSpot.xy);
  col += uSpotCol * (1.0 - smoothstep(uSpot.z * 0.3, uSpot.z * 1.7, sd)) * (0.75 + 0.25 * n(p * 0.6 + t * 0.4));
  col += uRingCol * min(glow, 1.0) * (1.3 + 0.5 * sin(t * 40.0 + p.x * 0.7));
  col += vec3(0.85, 0.8, 1.0) * uFlash * 0.22;
  float fd = length(cameraPosition - vWorld);
  col = mix(col, uFogCol, clamp((fd - uFogNF.x) / (uFogNF.y - uFogNF.x), 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const lin = (hex: THREE.ColorRepresentation): THREE.Vector3 => { const c = new THREE.Color(hex); return new THREE.Vector3(c.r, c.g, c.b); };

/** 镜面浅水：一张半径 900 m 的圆盘（远处被雾吃掉） */
export class MirrorWater {
  readonly mesh: Reflector;
  private readonly mat: THREE.ShaderMaterial;
  private ringNext = 0;

  constructor(width: number, height: number) {
    this.mesh = new Reflector(new THREE.CircleGeometry(900, 96), {
      textureWidth: width, textureHeight: height, clipBias: 0.003, multisample: 0,
      shader: {
        name: 'DrumWater',
        uniforms: {
          color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null },
          uTime: { value: 0 }, uFlash: { value: 0 }, uDeep: { value: lin('#2a2236') },
          uFogCol: { value: new THREE.Vector3(0.5, 0.45, 0.6) }, uFogNF: { value: new THREE.Vector2(140, 2200) },
          uSpot: { value: new THREE.Vector3(0, 0, TIGER.holeR * 1.3) }, uSpotCol: { value: lin('#ffd9a0').multiplyScalar(1.4) },
          uRingCol: { value: lin('#d46cff') },
          uRing: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, -1e3, 0)) },
        },
        vertexShader: WATER_VS,
        fragmentShader: WATER_FS,
      },
    });
    this.mesh.name = 'drum-water';
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.y = TIGER.water;
    this.mat = this.mesh.material as THREE.ShaderMaterial;
    this.mat.uniforms.uTime = WORLD_UNIFORMS.uTime;
    this.mat.uniforms.uFlash = WORLD_UNIFORMS.uFlash;
  }

  /** 在 (x, z) 起一圈水环（时间用 WORLD_UNIFORMS.uTime，和着色器同一个钟）；一次最多同时 6 圈 */
  ring(x: number, z: number, strength = 1): void {
    (this.mat.uniforms.uRing.value as THREE.Vector4[])[this.ringNext].set(x, z, WORLD_UNIFORMS.uTime.value, strength);
    this.ringNext = (this.ringNext + 1) % 6;
  }

  /** 每帧：雾跟着场景的雾（雷暴时雾色、远近都在变） */
  update(fog: THREE.Fog): void {
    const c = fog.color;
    (this.mat.uniforms.uFogCol.value as THREE.Vector3).set(c.r, c.g, c.b);
    (this.mat.uniforms.uFogNF.value as THREE.Vector2).set(fog.near, fog.far);
  }

  resize(width: number, height: number): void { this.mesh.getRenderTarget().setSize(width, height); }
}

/** 反射用的天空：同一个着色器，颜色换成线性值 */
function linearSky(sky: THREE.Mesh): THREE.Mesh {
  const src = sky.material as THREE.ShaderMaterial;
  const m = src.clone();
  for (const k of ['uTime', 'uStorm', 'uFlash'] as const) m.uniforms[k] = WORLD_UNIFORMS[k];
  for (const k of ['uTop', 'uMid', 'uHorizon', 'uStormHorizon']) {
    const v = src.uniforms[k].value as THREE.Vector3;
    const c = new THREE.Color().setRGB(v.x, v.y, v.z, THREE.SRGBColorSpace);
    m.uniforms[k] = { value: new THREE.Vector3(c.r, c.g, c.b) };
  }
  const mesh = new THREE.Mesh(sky.geometry, m);
  mesh.scale.copy(sky.scale);
  mesh.renderOrder = sky.renderOrder;
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.name = 'sky-linear';
  return mesh;
}

// ───────────────────────────── 光柱 ─────────────────────────────

const SHAFT_VS = /* glsl */ `
varying vec3 vN;
varying vec3 vW;
varying float vH;
uniform float uHeight;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vH = position.y / uHeight + 0.5;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const SHAFT_FS = /* glsl */ `
uniform vec3 uCol;
uniform float uTime;
uniform float uK;
varying vec3 vN;
varying vec3 vW;
varying float vH;
float h(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float n(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1.0, 0.0)), u.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), u.x), u.y);
}
void main() {
  vec3 v = normalize(cameraPosition - vW);
  // 正对镜头的中间厚、两边薄；上亮下淡；一缕缕慢慢往下飘的尘
  float edge = pow(abs(dot(normalize(vN), v)), 1.6);
  float dust = 0.75 + 0.5 * n(vec2(atan(vW.z, vW.x) * 3.0, vW.y * 0.08 + uTime * 0.12));
  float a = edge * mix(0.18, 0.7, smoothstep(0.0, 1.0, vH)) * dust * uK;
  gl_FragColor = vec4(uCol, a);
}`;

// ───────────────────────────── 组装 ─────────────────────────────

export interface TigerStand {
  /** 全部可见的东西（不含天空：天空跟着镜头走） */
  group: THREE.Group;
  sky: THREE.Mesh;
  water: MirrorWater;
  terrain: HeightGrid;
  world: CollisionWorld;
  /** 落雷：鼓外这一带（attract 用）；样片不用导体 */
  conductors: THREE.Vector3[];
  /** 四只爪的趾尖前沿（水环从这里推出去：雷打在鼓上，电顺着虎腿下来） */
  paws: [number, number][];
  /** 倒数：0..1，鼓沿的铜钉亮到哪一颗（1 = 一圈全亮，接着落雷） */
  setCountdown(k: number): void;
  update(dt: number, time: number): void;
  stats: { meshes: number; triangles: number };
}

/** 高原材质补丁（云影、轮廓光）套在标准材质上：和第四章别的件同一套光 */
function lacquer(map: THREE.Texture, rough = 0.42): THREE.MeshStandardMaterial {
  return patchMaterial(new THREE.MeshStandardMaterial({ map, roughness: rough, metalness: 0, side: THREE.DoubleSide }), { rim: 0.35 });
}

export function buildTigerStand(reflectW: number, reflectH: number): TigerStand {
  const group = new THREE.Group();
  group.name = 'tiger-stand';
  const terrain = new DrumFloor();
  const world = new CollisionWorld(terrain);
  const tigerTex = lacquerTigerTexture();
  const tigerMat = lacquer(tigerTex);
  const bronzeTex = bronzeTexture();
  const bronzeMat = patchMaterial(new THREE.MeshStandardMaterial({ map: bronzeTex, roughness: 0.38, metalness: 0.25 }), { rim: 0.25 });

  // ── 天：只在鼓沿和水之间露出一条；雷暴的地平线偏紫 ──
  const sky = buildSky();
  {
    const u = (sky.material as THREE.ShaderMaterial).uniforms;
    u.uTop.value = srgb('#4b3e6e');
    u.uMid.value = srgb('#6e5c94');
    u.uHorizon.value = srgb(TIGER.light.horizon);
    u.uStormHorizon.value = srgb('#76698e');
    u.uSunDir.value = TIGER.light.sunDir;
  }

  // ── 水：反射那一遍换成线性色的天空（天空着色器直接出 sRGB，倒影里的天会发白；同 haizi/scene.ts）──
  const water = new MirrorWater(reflectW, reflectH);
  const skyLin = linearSky(sky);
  group.add(water.mesh, skyLin);
  const reflect = water.mesh.onBeforeRender;
  water.mesh.onBeforeRender = function (renderer, sc, cam, geometry, material, grp) {
    sky.visible = false; skyLin.visible = true;
    skyLin.position.copy(sky.position);
    reflect.call(this, renderer, sc, cam, geometry, material, grp);
    sky.visible = true; skyLin.visible = false;
  };

  // ── 鼓肚子（从音孔到鼓沿）+ 鼓沿的铜箍、一圈铜钉 + 音孔 ──
  {
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 40; i++) {
      const r = TIGER.holeR + (TIGER.rimR - TIGER.holeR) * (i / 40);
      pts.push(new THREE.Vector2(r, bellyY(r)));
    }
    // 鼓帮：鼓沿往上竖一截（远处看鼓沿是一道厚的边）
    pts.push(new THREE.Vector2(TIGER.rimR + 1.5, TIGER.rimY + 6), new THREE.Vector2(TIGER.rimR + 2, TIGER.rimY + 46));
    const belly = new THREE.Mesh(new THREE.LatheGeometry(pts, 160), lacquer(bellyTexture(), 0.5));
    belly.name = 'drum-belly';
    group.add(belly);
    // 鼓沿的铜箍
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(TIGER.rimR + 0.6, 2.4, 10, 180), bronzeMat);
    hoop.rotation.x = Math.PI / 2;
    hoop.position.y = TIGER.rimY + 1;
    group.add(hoop);
    // 音孔：一圈铜边 + 孔里透下来的天光（亮到出泛光）
    const lip = new THREE.Mesh(new THREE.TorusGeometry(TIGER.holeR, 1.3, 12, 64), bronzeMat);
    lip.rotation.x = Math.PI / 2;
    lip.position.y = TIGER.hubY;
    const glow = new THREE.Mesh(new THREE.CircleGeometry(TIGER.holeR, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.8, 2.2), side: THREE.DoubleSide, fog: false }));
    glow.rotation.x = Math.PI / 2;
    glow.position.y = TIGER.hubY + 2;
    group.add(lip, glow);
  }

  // 鼓沿的铜钉（倒数用：一颗颗亮过去）
  const studMats: THREE.MeshStandardMaterial[] = [];
  {
    const geo = new THREE.SphereGeometry(2.8, 16, 10);
    for (let i = 0; i < TIGER.studs; i++) {
      const a = (i / TIGER.studs) * Math.PI * 2;
      const m = bronzeMat.clone();
      m.emissive = new THREE.Color('#e7a0ff');
      m.emissiveIntensity = 0;
      studMats.push(m);
      const s = new THREE.Mesh(geo, m);
      s.position.set(Math.sin(a) * (TIGER.rimR + 1.2), TIGER.rimY - 1.4, -Math.cos(a) * (TIGER.rimR + 1.2));
      group.add(s);
    }
  }

  // ── 光柱：音孔正下方一根，落到水上一块亮斑；光柱底下一盏暖光，照亮附近的钉帽 ──
  const shaftMat = new THREE.ShaderMaterial({
    vertexShader: SHAFT_VS, fragmentShader: SHAFT_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uCol: { value: new THREE.Color(1.0, 0.78, 0.5) }, uTime: WORLD_UNIFORMS.uTime, uK: { value: 0.55 }, uHeight: { value: TIGER.hubY } },
  });
  {
    const geo = new THREE.CylinderGeometry(TIGER.holeR * 0.85, TIGER.holeR * 1.55, TIGER.hubY, 48, 1, true);
    const shaft = new THREE.Mesh(geo, shaftMat);
    shaft.position.y = TIGER.hubY / 2;
    shaft.renderOrder = 3;
    shaft.frustumCulled = false;
    group.add(shaft);
    const warm = new THREE.PointLight('#ffcf94', 2600, 90, 2);
    warm.position.set(0, 18, 0);
    group.add(warm);
  }

  // ── 四条虎腿：一根车出来的柱（脚踝外撇、膝处鼓起、上端插进鼓肚子）+ 一只朝外的四趾爪 ──
  {
    const R = TIGER.legR;
    for (const [lx, lz] of TIGER.legs) {
      const r0 = Math.hypot(lx, lz), top = bellyY(r0) + 10;
      const prof = [
        [R * 1.28, -1], [R * 1.18, 4], [R * 1.0, 12], [R * 0.95, 22], [R * 1.08, 36], [R * 1.12, 48], [R * 1.02, 62], [R * 1.1, top - 10], [R * 1.3, top],
      ].map(([r, y]) => new THREE.Vector2(r, y));
      const leg = new THREE.Mesh(new THREE.LatheGeometry(prof, 48), tigerMat);
      leg.position.set(lx, 0, lz);
      leg.castShadow = leg.receiveShadow = true;
      group.add(leg);
      world.add({ kind: 'cyl', x: lx, z: lz, r: R * 1.2, y0: -1, y1: 300, walkable: false });
      // 爪（朝南）：一块抬起来的掌垫 + 四根拱起来的趾（拱下面是空的，水从拱下穿过：趾缝就是窄巷）+ 包铜的趾甲
      const out = new THREE.Vector2(-lx * (lz > 0 ? 0.008 : 0.004), 1).normalize(), side = new THREE.Vector2(out.y, -out.x);
      const pad = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), tigerMat);
      pad.scale.set(R * 1.05, 7, R * 0.8);
      pad.position.set(lx + out.x * R * 0.55, 4.5, lz + out.y * R * 0.55);
      pad.rotation.y = Math.atan2(out.x, out.y);
      pad.castShadow = pad.receiveShadow = true;
      group.add(pad);
      world.add({ kind: 'cyl', x: pad.position.x, z: pad.position.z, r: R * 0.85, y0: -1, y1: 11, walkable: false });
      for (let t = 0; t < 4; t++) {
        const o = (t - 1.5) * (R * 0.5);
        const bx = lx + out.x * R * 0.95 + side.x * o, bz = lz + out.y * R * 0.95 + side.y * o;
        const base = new THREE.Vector3(bx, 9.5, bz);
        const knuckle = new THREE.Vector3(bx + out.x * 8, 14.5, bz + out.y * 8);
        const tip = new THREE.Vector3(bx + out.x * 15, -0.3, bz + out.y * 15);
        const curve = new THREE.QuadraticBezierCurve3(base, knuckle, tip);
        const toe = new THREE.Mesh(new THREE.TubeGeometry(curve, 28, R * 0.2, 16, false), tigerMat);
        toe.castShadow = toe.receiveShadow = true;
        group.add(toe);
        // 趾根一颗圆的指节，接住掌垫
        const knob = new THREE.Mesh(new THREE.SphereGeometry(R * 0.21, 16, 12), tigerMat);
        knob.position.copy(base);
        group.add(knob);
        // 趾甲（包铜的）：扣在趾尖朝前的那一面，像一片铜指甲（概念图里画面最亮的金就是这一排）
        const claw = new THREE.Mesh(new THREE.SphereGeometry(R * 0.21, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), bronzeMat);
        const at = curve.getPoint(0.86), dir = curve.getTangent(0.86);
        const fwd = new THREE.Vector3(out.x, 0, out.y);
        claw.position.copy(at).addScaledVector(fwd, R * 0.06);
        claw.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), fwd.clone().multiplyScalar(0.85).addScaledVector(dir, 0.35).normalize());
        claw.scale.set(1, 0.7, 1.1);
        claw.castShadow = true;
        group.add(claw);
        world.add({ kind: 'cyl', x: tip.x, z: tip.z, r: R * 0.22, y0: -1, y1: 5, walkable: false });
      }
    }
  }

  // ── 虎尾：在两条后腿之间拱出水面，像一座桥 ──
  {
    const pts = [[-38, -2, -120], [-26, 16, -128], [0, 25, -130], [26, 17, -126], [36, 3, -118], [33, -2, -110]].map(([x, y, z]) => new THREE.Vector3(x, y, z));
    const tail = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 64, 5.2, 16, false), tigerMat);
    tail.castShadow = tail.receiveShadow = true;
    group.add(tail);
  }

  // ── 水上漂的鼓钉帽（能站的掩体）+ 一处料场（皮卷、胶缸）──
  const caps: [number, number, number][] = [
    [0, 126, 5.5], [-18, 112, 5], [24, 104, 6.5], [9, 86, 4.5], [-13, 72, 6], [-30, 96, 3.5], [36, 84, 4.5], [-8, 70, 5], [14, 44, 3.5], [-26, 30, 6],
    [30, 18, 4], [-40, -8, 4.5], [44, -20, 5.5], [-14, -36, 3.5], [16, -54, 6], [-46, -60, 4], [50, -66, 3.5], [0, -96, 7],
    [-60, 40, 3.5], [62, 44, 5], [-64, -30, 5.5], [70, 8, 3.5],
  ];
  {
    const capTex = bronzeTex.clone();
    capTex.repeat.set(3, 1);
    capTex.needsUpdate = true;
    const capMat = patchMaterial(new THREE.MeshStandardMaterial({ map: capTex, color: '#f2e2c4', roughness: 0.5, metalness: 0.1 }), { rim: 0.3 });
    const geo = new THREE.SphereGeometry(1, 40, 10, 0, Math.PI * 2, 0, 1.0);
    for (const [x, z, r] of caps) {
      const m = new THREE.Mesh(geo, capMat);
      const sy = 0.55;
      m.scale.set(r, r * sy, r);
      // 帽沿贴着水面下 0.15 m，帽顶露出水面
      const c = -0.15 - Math.cos(1.0) * r * sy;
      m.position.set(x, c, z);
      m.rotation.y = (x * 13 + z * 7) % 6;
      m.castShadow = m.receiveShadow = true;
      group.add(m);
      world.add({ kind: 'cyl', x, z, r: r * 0.8, y0: -1, y1: c + r * sy * 0.97, walkable: true });
    }
    // 料场：右前方那顶大钉帽上码着几卷皮、两只胶缸
    const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.75, 3.6, 18), patchMaterial(new THREE.MeshStandardMaterial({ map: hideRollTexture(), roughness: 0.85 }), {}));
    const [cx, cz, cr] = caps[2], ctop = -0.15 - Math.cos(1.0) * cr * 0.55 + cr * 0.55;
    const stack: [number, number, number][] = [[-1.2, 0, 0], [0.4, 0, 0], [2.0, 0, 0], [-0.4, 1.35, 0], [1.2, 1.35, 0]];
    for (const [dx, dy, dz] of stack) {
      const m = roll.clone();
      m.rotation.set(0, 0.3, Math.PI / 2);
      m.position.set(cx + dx - 1.5, ctop + 0.7 + dy, cz + dz - 1.2);
      m.castShadow = m.receiveShadow = true;
      group.add(m);
    }
    const jarPts = [[0, 0], [0.7, 0.05], [0.95, 0.5], [0.9, 1.1], [0.55, 1.45], [0.6, 1.6], [0, 1.6]].map(([a, b]) => new THREE.Vector2(a, b));
    const jarMat = patchMaterial(new THREE.MeshStandardMaterial({ color: '#3a2422', roughness: 0.35 }), { rim: 0.3 });
    for (const [dx, dz] of [[2.6, 1.6], [3.8, 0.4]]) {
      const j = new THREE.Mesh(new THREE.LatheGeometry(jarPts, 20), jarMat);
      j.scale.setScalar(1.15);
      j.position.set(cx + dx - 1.5, ctop - 0.05, cz + dz - 1.2);
      j.castShadow = true;
      group.add(j);
    }
    world.add({ kind: 'box', x: cx - 1, z: cz - 1.2, hx: 2.6, hz: 1.2, yaw: 0, y0: ctop, y1: ctop + 2.8, walkable: true });
  }

  // ── 芦苇墩：钉帽和虎爪边上一丛丛 ──
  {
    const blade = new THREE.PlaneGeometry(0.14, 1.9, 1, 3);
    blade.translate(0, 0.95, 0);
    const pos = blade.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); pos.setX(i, pos.getX(i) * (1 - y / 2.1)); }
    const mat = patchMaterial(new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.9, side: THREE.DoubleSide }), { sway: 0.06 });
    const spots: [number, number][] = [];
    for (const [x, z, r] of caps) if ((x * 7 + z) % 3 !== 0) spots.push([x + r * 0.9, z - r * 0.5]);
    for (const [lx, lz] of TIGER.legs) spots.push([lx * 0.84, lz * 0.84], [lx * 0.9 + 6, lz * 0.9]);
    const per = 22, inst = new THREE.InstancedMesh(blade, mat, spots.length * per);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), col = new THREE.Color();
    let k = 0, seed = 17;
    const rnd = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (const [sx, sz] of spots) for (let i = 0; i < per; i++) {
      const a = rnd() * Math.PI * 2, d = rnd() * 1.6;
      e.set((rnd() - 0.5) * 0.5, rnd() * Math.PI, (rnd() - 0.5) * 0.5);
      q.setFromEuler(e);
      const s = 0.7 + rnd() * 0.7;
      m4.compose(new THREE.Vector3(sx + Math.cos(a) * d, TIGER.bed, sz + Math.sin(a) * d), q, new THREE.Vector3(s, s * (0.8 + rnd() * 0.6), s));
      inst.setMatrixAt(k, m4);
      inst.setColorAt(k, col.set(rnd() < 0.5 ? '#6d6a4a' : '#827a56').multiplyScalar(0.8 + rnd() * 0.3));
      k++;
    }
    inst.castShadow = true;
    group.add(inst);
  }

  // ── 远处：鼓外一圈低低的云团（云海的边），被雷暴的雾吃成一层层的剪影 ──
  {
    const geo = new THREE.SphereGeometry(1, 20, 10);
    const mat = new THREE.MeshBasicMaterial({ color: '#4a3f63' });
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + Math.sin(i * 7.1) * 0.1, d = 620 + ((i * 37) % 5) * 70;
      const m = new THREE.Mesh(geo, mat);
      m.scale.set(140 + ((i * 53) % 4) * 40, 26 + ((i * 29) % 3) * 14, 90);
      m.position.set(Math.sin(a) * d, -14, -Math.cos(a) * d);
      m.rotation.y = -a;
      group.add(m);
    }
  }

  let meshes = 0, triangles = 0;
  group.traverse(o => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    meshes++;
    const g = m.geometry;
    const tris = (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    triangles += tris * ((m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh).count : 1);
  });

  return {
    group, sky, water, terrain, world, conductors: [],
    paws: TIGER.legs.map(([x, z]): [number, number] => [x * (z > 0 ? 0.8 : 0.9), z + TIGER.legR * 0.95 + 12]),
    setCountdown(k: number): void {
      const lit = k * TIGER.studs;
      studMats.forEach((m, i) => { m.emissiveIntensity = Math.max(0, Math.min(1, lit - i)) * 3.2; });
    },
    update(): void {
      // 光柱随雷暴的闪光暗一下（闪的那一瞬外面更亮）
      shaftMat.uniforms.uK.value = 0.55 * (1 - 0.5 * WORLD_UNIFORMS.uFlash.value);
    },
    stats: { meshes, triangles: Math.round(triangles) },
  };
}

/** 机位：主视觉对照概念图 docs/art/concepts/scenes-v4/final/4-A.jpg；其余看三联里的三个区 */
export interface TigerView { id: string; name: string; pos: [number, number, number]; look: [number, number, number]; walk: boolean; fov?: number }
export const TIGER_VIEWS: TigerView[] = [
  { id: 'key', name: '主视觉（对照概念图）', pos: [0, 0, 126], look: [0, 20, -60], walk: true, fov: 62 },
  { id: 'paw', name: '左前爪 · 趾缝', pos: [-30, 0, 104], look: [-58, 6, 68], walk: true },
  { id: 'chain', name: '后爪 · 虎尾', pos: [-10, 0, -30], look: [-40, 10, -110], walk: true },
  { id: 'hole', name: '鼓脐 · 音孔光柱', pos: [12, 0, 40], look: [0, 30, 0], walk: true },
  { id: 'up', name: '抬头看鼓肚子', pos: [0, 0, 100], look: [0, 95, 10], walk: true },
  { id: 'wide', name: '高处总览（飞行）', pos: [0, 34, 168], look: [0, 22, -40], walk: false },
];
