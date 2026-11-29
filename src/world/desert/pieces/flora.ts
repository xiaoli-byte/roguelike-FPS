import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createStylizedFoliage, createStylizedLit, type Rgba } from '../../UnityStylizedLit';
import type { BuiltPiece, LabPiece, PieceBox, PieceContext, Quat, V2, V3 } from './types';

/**
 * 第一章新做的植物件（程序化建模，白盒标了 needs 的两种）：
 *   白杨（新疆杨）：1-4 月泉阁两侧绿叶 ×23（11–13 m，树冠底约 3 m 人能从下面走，树冠给碰撞好挡旱魃的日晒射线），
 *                  1-A 南岸金叶 ×22（8–11 m 成林）。通直灰白干 + 菱形皮孔，斜向上贴干长的枝；柱状树冠由羽状叶簇的叶片卡组成
 *                  （图集 public/assets/desert/poplar_leaves.png，alpha test），簇间漏天、透出干和细枝，风里轻摆。
 *   胡杨枯木：1-1 ×6、1-4 ×4。粗壮扭曲、深裂纹的灰褐干，三四根断头粗枝，无叶，4.5–6 m，天幕上要读得出剪影。
 *
 * 材质走游戏里 Unity 场景件同一条路：枯木 = Spiritfire/StylizedLit（createStylizedLit，程序贴图 × 顶点色），
 * 白杨的干枝和叶片卡 = Spiritfire/Foliage（createStylizedFoliage：顶点色固有色、alpha = 摆动权重、逆光透光、着色器里的风；干枝贴树皮图、叶片卡贴叶簇图集）。
 * 一片林子一次建：每种几何几个变体（按 seed 挑），InstancedMesh 实例化，按高度缩放；材质全场共享（不随件释放）。
 */

// ───────────── 小工具（bones.ts 也用） ─────────────

const UP = new THREE.Vector3(0, 1, 0);

/** 可复现的随机数（mulberry32） */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 几个数揉成一个种子 */
export function hashSeed(...values: number[]): number {
  let h = 2166136261;
  for (const v of values) {
    h ^= Math.round(v * 1000) | 0;
    h = Math.imul(h, 16777619);
  }
  // 末尾再搅一遍（murmur3 fmix32）：输入都是 1000 的整数倍时低位恒定，seed % 变体数会全挑到同一个
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

export const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
export const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** sRGB 写的颜色 → 线性（顶点色按线性存） */
export function srgb(r: number, g: number, b: number): THREE.Color {
  return new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
}

const _mix = new THREE.Color();
/** 线性空间插值（返回共享的临时色，用完即取值） */
export function mix(a: THREE.Color, b: THREE.Color, t: number): THREE.Color {
  return _mix.copy(a).lerp(b, clamp01(t));
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;
const v3 = (v: THREE.Vector3): V3 => [r3(v.x), r3(v.y), r3(v.z)];
const q4 = (q: THREE.Quaternion): Quat => [r3(q.x), r3(q.y), r3(q.z), r3(q.w)];

/** 世界坐标的线段 a→b 包成一个方截面的长盒（枝干碰撞） */
export function segmentBox(a: THREE.Vector3, b: THREE.Vector3, thick: number, name: string): PieceBox {
  const dir = b.clone().sub(a);
  const len = dir.length();
  const q = new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize());
  return { center: v3(a.clone().add(b).multiplyScalar(0.5)), size: [r3(thick), r3(len), r3(thick)], rotation: q4(q), name };
}

/** 绕 y 转 yaw 的盒（中心、尺寸都是世界坐标） */
export function yawBox(center: THREE.Vector3, size: V3, yaw: number, name: string): PieceBox {
  return { center: v3(center), size: [r3(size[0]), r3(size[1]), r3(size[2])], rotation: q4(new THREE.Quaternion().setFromAxisAngle(UP, yaw)), name };
}

export function triangles(geometry: THREE.BufferGeometry): number {
  return Math.round((geometry.index ? geometry.index.count : geometry.getAttribute('position').count) / 3);
}

/** 合并后释放零件 */
export function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts, false);
  if (!merged) throw new Error('[flora] 零件属性不一致，合并失败');
  for (const p of parts) p.dispose();
  return merged;
}

// ───────────── 管子：树干、枝、肋骨、长骨 ─────────────

export type TubeCap = 'none' | 'flat' | 'broken';

export interface TubeSpec {
  /** 中心线（≥ 2 点，向心 Catmull-Rom） */
  points: THREE.Vector3[];
  /** 半径（s = 沿长度 0..1） */
  radius(s: number): number;
  sides: number;
  segments: number;
  /** 截面形状：径向倍率（phi = 扭转后的绕圈角）——裂纹的沟脊、扁骨 */
  shape?(s: number, phi: number): number;
  /** 沟脊 / 贴图沿全长扭转的弧度 */
  twist?: number;
  /** 贴图：绕一圈 u 重复几次（整数，接缝才对得上）、每米 v 走多少 */
  uRepeat?: number;
  vPerMeter?: number;
  /** 顶点色（线性）：k = shape 的值 */
  color(s: number, phi: number, k: number, p: THREE.Vector3): THREE.Color;
  start?: TubeCap;
  end?: TubeCap;
  /** 断头参差的深度（米） */
  jag?: number;
  /** 断面颜色：rim = 茬口一圈，否则 = 断面中心 */
  capColor?(rim: boolean): THREE.Color;
  /** 截面的「上」：给了就用它定第一根法线（扁骨、扁肋要朝向确定），否则按 Frenet 框架 */
  up?: THREE.Vector3;
  rand?: () => number;
}

/** 管子几何（position / normal / uv / color3，带索引）；端头可封平口或断茬 */
export function tube(spec: TubeSpec): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(spec.points, false, 'centripetal');
  const { sides, segments } = spec;
  const frames = curve.computeFrenetFrames(segments, false);
  if (spec.up) {
    // 用固定的「上」重算框架：法线 = up 在截面里的投影
    for (let i = 0; i <= segments; i++) {
      const T = frames.tangents[i];
      const N = spec.up.clone().addScaledVector(T, -spec.up.dot(T));
      if (N.lengthSq() < 1e-6) N.set(1, 0, 0).addScaledVector(T, -T.x);
      N.normalize();
      frames.normals[i].copy(N);
      frames.binormals[i].crossVectors(T, N).normalize();
    }
  }
  const length = curve.getLength();
  const rand = spec.rand ?? Math.random;
  const twist = spec.twist ?? 0, uRepeat = spec.uRepeat ?? 1, vPerMeter = spec.vPerMeter ?? 0.5;
  const jag = spec.jag ?? 0;
  const broken = spec.end === 'broken' && jag > 0;
  // 断头：末圈每个点往回缩一截，少数几根茬子留得长
  const teeth: number[] = [];
  for (let j = 0; j < sides; j++) teeth.push(jag * (1 - Math.pow(rand(), 2.4)));
  teeth.push(teeth[0]);
  const pos: number[] = [], uv: number[] = [], col: number[] = [], index: number[] = [];
  const c = new THREE.Vector3(), d = new THREE.Vector3(), p = new THREE.Vector3();
  for (let i = 0; i <= segments; i++) {
    const s = i / segments;
    curve.getPointAt(s, c);
    const N = frames.normals[i], B = frames.binormals[i], T = frames.tangents[i];
    const last = i === segments;
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      const phi = a - twist * s;
      const k = spec.shape ? spec.shape(s, phi) : 1;
      d.copy(N).multiplyScalar(Math.cos(a)).addScaledVector(B, Math.sin(a));
      p.copy(c).addScaledVector(d, spec.radius(s) * k * (broken && last ? 0.88 : 1));
      if (broken && last) p.addScaledVector(T, -teeth[j]);
      pos.push(p.x, p.y, p.z);
      uv.push((phi / (Math.PI * 2)) * uRepeat, s * length * vPerMeter);
      const cc = spec.color(s, phi, k, p);
      col.push(cc.r, cc.g, cc.b);
    }
  }
  const row = sides + 1;
  for (let i = 0; i < segments; i++) for (let j = 0; j < sides; j++) {
    const a = i * row + j, b = a + row;
    index.push(a, a + 1, b, a + 1, b + 1, b);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  // 接缝两列法线取平均（u 接缝处顶点是重复的）
  const n = geo.getAttribute('normal') as THREE.BufferAttribute;
  for (let i = 0; i <= segments; i++) {
    const a = i * row, b = a + sides;
    const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b);
    const l = Math.hypot(x, y, z) || 1;
    n.setXYZ(a, x / l, y / l, z / l);
    n.setXYZ(b, x / l, y / l, z / l);
  }
  const parts = [geo];
  const ring = (i: number) => Array.from({ length: sides }, (_, j) => new THREE.Vector3().fromArray(pos, (i * row + j) * 3));
  const capColor = spec.capColor ?? (() => spec.color(1, 0, 1, c).clone());
  if (spec.end && spec.end !== 'none') {
    const center = curve.getPointAt(1).addScaledVector(frames.tangents[segments], broken ? -jag * 0.95 : 0);
    parts.push(capGeometry(ring(segments), center, true, capColor(true), capColor(false)));
  }
  if (spec.start && spec.start !== 'none') {
    parts.push(capGeometry(ring(0), curve.getPointAt(0), false, capColor(true), capColor(false)));
  }
  return parts.length === 1 ? geo : mergeParts(parts);
}

/** 端头的扇面：outward = 朝管子末端方向 */
function capGeometry(ring: THREE.Vector3[], center: THREE.Vector3, outward: boolean, rim: THREE.Color, mid: THREE.Color): THREE.BufferGeometry {
  const pos = [center.x, center.y, center.z], col = [mid.r, mid.g, mid.b], uv = [0.5, 0.5];
  for (const q of ring) {
    pos.push(q.x, q.y, q.z);
    col.push(rim.r, rim.g, rim.b);
    uv.push(0.5, 0);
  }
  const index: number[] = [];
  for (let j = 0; j < ring.length; j++) {
    const a = 1 + j, b = 1 + ((j + 1) % ring.length);
    if (outward) index.push(0, a, b); else index.push(0, b, a);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

/**
 * 椭球块（骨节、盆骨、肩胛……）：经纬球按 radii 拉伸、quaternion 转、移到 center；顶点色按回调（d = 单位球上的方向）。
 * 和 tube 一样出 position / normal / uv / color3 + 索引，能直接合并。
 */
export function ellipsoid(center: THREE.Vector3, radii: V3, rotation: THREE.Quaternion, widthSegments: number, heightSegments: number,
  color: (d: THREE.Vector3, p: THREE.Vector3) => THREE.Color, warp?: (d: THREE.Vector3) => number): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, widthSegments, heightSegments);
  const P = geo.getAttribute('position') as THREE.BufferAttribute;
  const N = geo.getAttribute('normal') as THREE.BufferAttribute;
  const col: number[] = [];
  const d = new THREE.Vector3(), p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) {
    d.fromBufferAttribute(P, i);
    const w = warp ? warp(d) : 1;
    p.set(d.x * radii[0] * w, d.y * radii[1] * w, d.z * radii[2] * w).applyQuaternion(rotation).add(center);
    n.set(d.x / radii[0], d.y / radii[1], d.z / radii[2]).normalize().applyQuaternion(rotation);
    P.setXYZ(i, p.x, p.y, p.z);
    N.setXYZ(i, n.x, n.y, n.z);
    const c = color(d, p);
    col.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return geo;
}

// ───────────── 材质（全场共享，和 Unity 场景件同一套风格化光照） ─────────────

const litSources = new Map<string, THREE.MeshStandardMaterial>();

/**
 * 程序件的 StylizedLit：源材质按 Unity 导出的格式写 userData（_BaseColor 白、金属 0），走 createStylizedLit，
 * 再打开顶点色（createStylizedLit 默认关掉；程序件的固有色 = 贴图 × 顶点色）。同 key 只建一次。
 */
export function proceduralLit(key: string, make: () => { map?: THREE.Texture; floats?: Record<string, number>; colors?: Record<string, Rgba> },
  environment?: PieceContext['environment']): THREE.MeshStandardMaterial {
  let source = litSources.get(key);
  if (!source) {
    const o = make();
    source = new THREE.MeshStandardMaterial({ name: key, map: o.map ?? null });
    source.userData = {
      unityShader: 'Spiritfire/StylizedLit',
      unityFloats: { _Metallic: 0, _Roughness: 1, _SpecStrength: 0, ...(o.floats ?? {}) },
      unityColors: { _BaseColor: [1, 1, 1, 1], ...(o.colors ?? {}) },
    };
    litSources.set(key, source);
  }
  const material = createStylizedLit(source, environment);
  material.vertexColors = true;
  return material;
}

/** 白杨的风：叶柄扁、风一吹就颤——枝梢摆幅比缺省大一点，细颤也大一点；整棵摆还是慢。干 / 枝和叶片卡用同一组，一起弯，叶子不脱枝 */
const POPLAR_WIND = { _WindStrength: 0.42, _WindSpeed: 1.15, _Flutter: 0.05 };
const POPLAR_ATLAS = 'assets/desert/poplar_leaves.png';

let leafSource: THREE.MeshStandardMaterial | null = null;
let woodSource: THREE.MeshStandardMaterial | null = null;
let leafAtlas: THREE.Texture | null = null;

/** 叶片卡图集（art/pipeline/desert_poplar_leaves.py 出的四簇羽状叶簇；RGB = 相对明暗，A = 叶形）。没载完时 alpha 全 0，卡片全被丢掉，不会闪黑块 */
function poplarLeafAtlas(): THREE.Texture {
  if (!leafAtlas) {
    const base = import.meta.env?.BASE_URL ?? '/';
    leafAtlas = new THREE.TextureLoader().load(`${base}${POPLAR_ATLAS}`, undefined, undefined, err => console.warn('[flora] 白杨叶簇贴图没载上', err));
    leafAtlas.name = 'T_Proc_PoplarLeaves';
    leafAtlas.colorSpace = THREE.SRGBColorSpace;
    leafAtlas.anisotropy = 8;
  }
  return leafAtlas;
}

/** 叶片卡的着色器补丁（接在 Spiritfire/Foliage 的补丁后面） */
const CARD_COLOR = /* glsl */ `
#if defined( USE_COLOR_ALPHA )
	diffuseColor.rgb *= vColor.rgb;  // 顶点色的 a 是摆动权重，不能乘进 alpha（不然树冠底的卡被 alpha test 丢光）
#elif defined( USE_COLOR )
	diffuseColor.rgb *= vColor;
#endif
`;
const CARD_ALPHA_TEST = /* glsl */ `
#ifdef USE_ALPHATEST
	#ifdef USE_MAP
		// 远处取的是小 mip，叶缘的 alpha 平均下来掉到阈值下、树冠越远越稀：按 mip 级别把 alpha 抬回来（Ben Golus, Anti-aliased Alpha Test）
		vec2 poplarTexel = vMapUv * vec2( textureSize( map, 0 ) );
		vec2 poplarDx = dFdx( poplarTexel ), poplarDy = dFdy( poplarTexel );
		float poplarMip = max( 0.0, 0.5 * log2( max( max( dot( poplarDx, poplarDx ), dot( poplarDy, poplarDy ) ), 1e-8 ) ) );
		diffuseColor.a *= 1.0 + poplarMip * 0.25;
	#endif
	if ( diffuseColor.a < alphaTest ) discard;
#endif
`;

/** 在 createStylizedFoliage 的补丁后面再接一段（同一个源材质只接一次） */
function extendFoliage(material: THREE.MeshStandardMaterial, tag: string, patch: (fragment: string) => string): void {
  if (material.userData.poplarPatch === tag) return;
  material.userData.poplarPatch = tag;
  const base = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => `${key}|${tag}`;
  material.onBeforeCompile = (shader, renderer) => {
    base(shader, renderer);
    shader.fragmentShader = patch(shader.fragmentShader);
  };
  material.needsUpdate = true;
}

/**
 * 白杨叶片卡：Spiritfire/Foliage（顶点色 rgb = 叶色，a = 摆动权重；风、逆光透光都在着色器里）+ 叶簇图集 alpha test（不走混合排序）。
 * 法线在网格里按树冠 / 叶簇往外弯好了，双面不翻法线：一整团柔和的明暗，读不出一张张卡片。
 */
function poplarLeafMaterial(environment?: PieceContext['environment']): THREE.MeshStandardMaterial {
  if (!leafSource) {
    leafSource = new THREE.MeshStandardMaterial({ name: 'M_Proc_PoplarLeafCards' });
    leafSource.userData = {
      unityShader: 'Spiritfire/Foliage',
      unityFloats: { ...POPLAR_WIND, _Translucency: 0.55, _RimStrength: 0.3, _ShadowLift: 0.3 },
      unityColors: { _BaseColor: [1, 1, 1, 1], _TranslucencyColor: [1, 0.86, 0.48, 1], _ShadowTint: [0.6, 0.66, 0.84, 1] },
    };
  }
  const material = createStylizedFoliage(leafSource, environment);
  if (material.userData.poplarPatch !== 'poplar-cards') {
    material.map = poplarLeafAtlas();
    material.alphaTest = 0.5;
    extendFoliage(material, 'poplar-cards', fragment => {
      if (!fragment.includes('#include <color_fragment>') || !fragment.includes('#include <alphatest_fragment>')) {
        console.warn('[flora] 叶片卡着色器补丁没对上（three 的片段改名了？）');
        return fragment;
      }
      return fragment.replace('#include <color_fragment>', CARD_COLOR).replace('#include <alphatest_fragment>', CARD_ALPHA_TEST);
    });
  }
  return material;
}

/**
 * 白杨的干和枝：也走 Spiritfire/Foliage 的风（摆动权重和叶片卡同一个函数，干扎在地里不动、越往上越摆），贴树皮图；
 * 不透光（逆光透光只给叶子），单面。
 */
function poplarWoodMaterial(environment?: PieceContext['environment']): THREE.MeshStandardMaterial {
  if (!woodSource) {
    woodSource = new THREE.MeshStandardMaterial({ name: 'M_Proc_PoplarBark' });
    woodSource.userData = {
      unityShader: 'Spiritfire/Foliage',
      // 暗部冷色收一点：灰白干在阴面不能发紫
      unityFloats: { ...POPLAR_WIND, _Translucency: 0, _RimStrength: 0.3, _ShadowLift: 0.34, _RampSoftness: 0.2 },
      unityColors: { _BaseColor: [1, 1, 1, 1], _ShadowTint: [0.66, 0.68, 0.8, 1] },
    };
  }
  const material = createStylizedFoliage(woodSource, environment);
  if (material.userData.poplarPatch !== 'poplar-wood') {
    material.map = poplarBarkTexture();
    material.side = THREE.FrontSide;
    extendFoliage(material, 'poplar-wood', fragment => fragment);
  }
  return material;
}

/** 画一张能四方连续的贴图：每个形状在 3×3 个错位上各画一次 */
function tileCanvas(width: number, height: number, draw: (g: CanvasRenderingContext2D, wrap: (fn: (dx: number, dy: number) => void) => void) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d')!;
  draw(g, fn => { for (const dx of [-width, 0, width]) for (const dy of [-height, 0, height]) fn(dx, dy); });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

/**
 * 新疆杨树皮：浅暖灰底 + 横宽的深色菱形皮孔（白杨最认得出的特征），零散的横向短皮孔线。
 * 只用干净的几何形，不铺噪点（用户：贴图不要斑驳、不要糊）。u 绕干一圈、v 每 3 m 一张。
 */
function poplarBarkTexture(): THREE.CanvasTexture {
  return tileCanvas(256, 512, (g, wrap) => {
    g.fillStyle = '#dedad0';
    g.fillRect(0, 0, 256, 512);
    const rand = rng(4021);
    // 两条很宽很淡的竖向色带：树皮光泽的起伏
    for (let k = 0; k < 2; k++) {
      const x = rand() * 256, w = 50 + rand() * 50;
      wrap((dx) => {
        const grad = g.createLinearGradient(x + dx - w, 0, x + dx + w, 0);
        grad.addColorStop(0, 'rgba(120,112,98,0)');
        grad.addColorStop(0.5, 'rgba(120,112,98,0.10)');
        grad.addColorStop(1, 'rgba(120,112,98,0)');
        g.fillStyle = grad;
        g.fillRect(x + dx - w, 0, w * 2, 512);
      });
    }
    // 横向短皮孔线
    g.fillStyle = 'rgba(128,120,106,0.75)';
    for (let k = 0; k < 60; k++) {
      const x = rand() * 256, y = rand() * 512, len = 5 + rand() * 12;
      wrap((dx, dy) => g.fillRect(x + dx - len / 2, y + dy, len, 1.6));
    }
    // 菱形皮孔：宽是高的 2.5–3.5 倍，大的少、小的多
    for (let k = 0; k < 48; k++) {
      const x = rand() * 256, y = rand() * 512, w = 9 + Math.pow(rand(), 2) * 30, h = w * (0.28 + rand() * 0.1);
      wrap((dx, dy) => {
        g.fillStyle = '#56514a';
        g.beginPath();
        g.moveTo(x + dx - w / 2, y + dy);
        g.quadraticCurveTo(x + dx - w * 0.1, y + dy - h * 0.62, x + dx, y + dy - h / 2);
        g.quadraticCurveTo(x + dx + w * 0.1, y + dy - h * 0.62, x + dx + w / 2, y + dy);
        g.quadraticCurveTo(x + dx + w * 0.1, y + dy + h * 0.62, x + dx, y + dy + h / 2);
        g.quadraticCurveTo(x + dx - w * 0.1, y + dy + h * 0.62, x + dx - w / 2, y + dy);
        g.fill();
        // 下沿一道浅边：皮孔是凹进去的
        g.strokeStyle = 'rgba(250,246,236,0.55)';
        g.lineWidth = 1.2;
        g.beginPath();
        g.moveTo(x + dx - w * 0.42, y + dy + h * 0.2);
        g.quadraticCurveTo(x + dx, y + dy + h * 0.75, x + dx + w * 0.42, y + dy + h * 0.2);
        g.stroke();
      });
    }
  });
}

/**
 * 胡杨枯木：近白的底 + 长条竖向深裂（两头收尖、略带波），裂纹一侧一道亮棱。颜色主要靠顶点色（沟深脊浅），
 * 这张图只补几何分不出来的细裂。u 绕一圈、v 每 2.2 m 一张。
 */
function deadwoodTexture(): THREE.CanvasTexture {
  return tileCanvas(256, 512, (g, wrap) => {
    g.fillStyle = '#efebe4';
    g.fillRect(0, 0, 256, 512);
    const rand = rng(911);
    for (let k = 0; k < 13; k++) {
      const x0 = rand() * 256, y0 = rand() * 512, len = 160 + rand() * 330, w = 2.2 + rand() * 4.2;
      const amp = 2 + rand() * 6, freq = (0.6 + rand() * 1.4) * Math.PI * 2 / 512, ph = rand() * 6.28;
      const steps = 28;
      const L: [number, number][] = [], R: [number, number][] = [], E: [number, number][] = [];
      for (let i = 0; i <= steps; i++) {
        const t = i / steps, y = y0 + t * len, x = x0 + Math.sin(y * freq + ph) * amp;
        const half = (w / 2) * Math.pow(Math.sin(Math.PI * t), 0.55);
        L.push([x - half, y]);
        R.push([x + half, y]);
        E.push([x + half + 1.4, y]);
      }
      wrap((dx, dy) => {
        g.fillStyle = '#5e5045';
        g.beginPath();
        g.moveTo(L[0][0] + dx, L[0][1] + dy);
        for (const [x, y] of L) g.lineTo(x + dx, y + dy);
        for (let i = R.length - 1; i >= 0; i--) g.lineTo(R[i][0] + dx, R[i][1] + dy);
        g.closePath();
        g.fill();
        g.strokeStyle = 'rgba(255,255,255,0.6)';
        g.lineWidth = 1.1;
        g.beginPath();
        g.moveTo(E[2][0] + dx, E[2][1] + dy);
        for (let i = 3; i < E.length - 2; i++) g.lineTo(E[i][0] + dx, E[i][1] + dy);
        g.stroke();
      });
    }
  });
}

function deadwoodMaterial(environment?: PieceContext['environment']): THREE.MeshStandardMaterial {
  return proceduralLit('M_Proc_Deadwood', () => ({
    map: deadwoodTexture(),
    floats: { _RimStrength: 0.4 },
    colors: { _ShadowTint: [0.66, 0.66, 0.8, 1] },
  }), environment);
}

// ───────────── 白杨 ─────────────

export type PoplarTint = 'green' | 'gold';

export interface PoplarTree {
  at: V2;
  /** 树根高度；缺省 ctx.ground */
  y?: number;
  /** 树高（米） */
  height: number;
  /** 挑变体、朝向、色差；缺省按序号和位置算 */
  seed?: number;
  /** 度，俯视逆时针；缺省随机 */
  yaw?: number;
  /** green = 1-4 夏季黄绿（带点银白），gold = 1-A 秋季金叶 */
  tint?: PoplarTint;
  /**
   * 树形（2026-11-29，照构图概念图补的两种；缺省 column）：
   *   column 新疆杨的柱状冠（林子里的大多数）；
   *   clump  低处三叉丛生：一根矮粗的干在 2.5–3 m 分成三根往外斜的主干，各顶一道窄火苗（概念图 1-3 集市井台旁那棵）；
   *   open   疏朗：干斜、枝长而平、叶簇稀，冠上部最宽、顶是圆的，透得见天（概念图 1-A 出口近景那棵）
   */
  form?: PoplarForm;
}

export type PoplarForm = 'column' | 'clump' | 'open';

/** 变体按 12 m 树高建：树冠底 3 m、最宽处半径 1.55 m（白盒 canopy 半径 1.7） */
const POPLAR_H = 12;
const POPLAR_CB = 3;
const POPLAR_R = 1.55;
const POPLAR_VARIANTS = 4;
/** 每个变体并生几根直立的主梢（树顶分几道火苗） */
const POPLAR_FORKS = [0, 1, 2, 1];
/** 干在树冠里长到多高（建模高度），再往上是一根细梢 */
const POPLAR_TRUNK_TOP = 9.4;

/** 树冠轮廓：底部收圆、中段直上直下（柱状，不是塔松的三角）、上三成收成尖（t = 树冠内的相对高度 0..1） */
function poplarProfile(t: number): number {
  if (t < 0.2) return 0.55 + 0.45 * Math.sin((t / 0.2) * Math.PI / 2);
  if (t < 0.5) return 1;
  return 1 - 0.88 * Math.pow((t - 0.5) / 0.5, 1.8);
}
/** 疏朗形的树冠轮廓：从下往上一路放宽，七成高处最宽，顶是圆的（不收尖）；乘 POPLAR_R × OPEN_R */
function openProfile(t: number): number {
  if (t < 0.7) return 0.42 + 0.58 * Math.sin((t / 0.7) * Math.PI / 2);
  return 1 - 0.42 * Math.pow((t - 0.7) / 0.3, 1.6);
}
const OPEN_R = 1.45;
/** 丛生形：三根主干在这个高度附近分开（建模高度） */
const CLUMP_FORK = 2.7;

/** 摆动权重（建模高度）：树冠底往下不动（干扎在地里），往上越摆越大。干、枝、叶片卡同一个函数，风里一起弯 */
function poplarSway(y: number): number {
  return Math.pow(clamp01((y - (POPLAR_CB - 0.8)) / (POPLAR_H - POPLAR_CB + 0.8)), 1.3);
}

const POPLAR_PALETTE: Record<PoplarTint, { deep: THREE.Color; mid: THREE.Color; light: THREE.Color; alt: THREE.Color }> = {
  // 夏季新疆杨（概念图 1-3 / 1-1）：受光面偏暖的黄绿，背光面橄榄；少数叶簇偏银灰绿（叶背白）
  green: { deep: srgb(0.27, 0.26, 0.09), mid: srgb(0.56, 0.52, 0.17), light: srgb(0.86, 0.79, 0.33), alt: srgb(0.6, 0.62, 0.44) },
  // 秋季金叶（概念图 1-A / 1-4）：受光面明黄、背光面赭石 / 暖褐；少数叶簇偏橙
  gold: { deep: srgb(0.46, 0.28, 0.07), mid: srgb(0.86, 0.57, 0.12), light: srgb(1, 0.83, 0.33), alt: srgb(0.9, 0.46, 0.1) },
};

/**
 * 叶片卡图集 public/assets/desert/poplar_leaves.png 的四格（art/pipeline/desert_poplar_leaves.py bake 写的 poplar_leaves.json）：
 * 叶簇紧外接框的 UV、细枝根部在框宽上的位置、宽高比。叶片卡按这个宽高比建，根部挂在枝上。
 */
const POPLAR_CARD_CELLS = [
  { u0: 0.1709, v0: 0.5, u1: 0.32812, v1: 0.99219, pivot: 0.444, aspect: 0.319 },
  { u0: 0.59375, v0: 0.5, u1: 0.90527, v1: 0.99219, pivot: 0.472, aspect: 0.633 },
  { u0: 0.09473, v0: 0, u1: 0.4043, v1: 0.49219, pivot: 0.626, aspect: 0.629 },
  { u0: 0.57129, v0: 0, u1: 0.92773, v1: 0.49219, pivot: 0.497, aspect: 0.724 },
];

/** 一簇叶（一根枝梢上的羽状叶簇）：根部 a、朝向 dir（大致朝上）、长 len、横向半径 rad、几张卡；inner = 树冠里补实的簇（压暗） */
interface Tuft { a: THREE.Vector3; dir: THREE.Vector3; len: number; rad: number; cards: number; inner: boolean; shade: number; alt: boolean }

const BARK_BASE = srgb(0.5, 0.47, 0.43);
const BARK_TOP = srgb(0.86, 0.85, 0.82);
const WHITE = new THREE.Color(1, 1, 1);

/** 管子的顶点色加上摆动权重（rgb → rgba，a = poplarSway(y)） */
function withSway(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const P = geo.getAttribute('position'), C = geo.getAttribute('color');
  const col = new Float32Array(P.count * 4);
  for (let i = 0; i < P.count; i++) {
    col[i * 4] = C.getX(i);
    col[i * 4 + 1] = C.getY(i);
    col[i * 4 + 2] = C.getZ(i);
    col[i * 4 + 3] = poplarSway(P.getY(i));
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
  return geo;
}

/**
 * 白杨的骨架：通直的干 + 干顶一根细梢，十几根又长又陡的主枝（新疆杨的枝几乎贴着干往上长，树冠才是柱状），主枝上再分细枝，
 * 有的变体再并生一两根直立主梢（forks，树顶分叉）。叶簇沿主枝 / 主梢的上段一路长到梢、细枝梢上各一簇，干旁补几簇实心的。
 * 干和枝从叶簇缝里透出来（概念图里看得见灰白的干和细枝）。
 */
/** barkLift：树皮颜色按 y + barkLift 算（丛生形的三根主干从分叉点起长，根部不该是树脚那段发暗的老皮） */
function poplarSkeleton(rand: () => number, low: boolean, forks: number, open = false, raw = false, barkLift = 0): { wood: THREE.BufferGeometry; tufts: Tuft[] } {
  const parts: THREE.BufferGeometry[] = [];
  const tufts: Tuft[] = [];
  // 疏朗形的干斜得多（概念图 1-A 出口那棵往画面外歪）
  const leanAmp = open ? 1.1 : 0.35;
  const lean = new THREE.Vector2((rand() - 0.5) * leanAmp, (rand() - 0.5) * leanAmp);
  const profile = open ? openProfile : poplarProfile;
  const crownR = POPLAR_R * (open ? OPEN_R : 1);
  const wob = new THREE.Vector2((rand() - 0.5) * 0.12, (rand() - 0.5) * 0.12);
  const top = POPLAR_TRUNK_TOP;
  const CH = POPLAR_H - POPLAR_CB;
  const axis = (y: number) => {
    const f = clamp01(y / top);
    return new THREE.Vector3(lean.x * Math.pow(f, 1.5) + wob.x * Math.sin(f * Math.PI), y, lean.y * Math.pow(f, 1.5) + wob.y * Math.sin(f * Math.PI));
  };
  const radiusAt = (y: number) => 0.235 * (1 - 0.78 * Math.pow(clamp01(y / top), 1.1)) + 0.075 * Math.exp(-Math.max(0, y) / 0.32);
  // 干：根部发暗（老皮），往上是干净的灰白；树冠里背光，压一点
  const c = new THREE.Color();
  const barkColor = (y0: number) => { const y = y0 + barkLift; return c.copy(BARK_BASE).lerp(WHITE, smooth(0.15, 1.7, y)).lerp(BARK_TOP, smooth(5, 10, y)); };
  const color = (_s: number, _phi: number, _k: number, p: THREE.Vector3) => barkColor(p.y);
  const tuftCards = (n: number) => Math.max(5, Math.round(n * (low ? 0.9 : 1)));
  const addTuft = (a: THREE.Vector3, dir: THREE.Vector3, len: number, rad: number, cards: number, inner = false) => tufts.push({
    a, dir: dir.clone().normalize(), len, rad, cards: tuftCards(cards), inner, shade: rand() * 2 - 1, alt: !inner && rand() < 0.22,
  });
  const y0 = -0.4;
  parts.push(tube({
    points: [0, 0.2, 0.4, 0.6, 0.8, 1].map(f => axis(y0 + f * (top - y0))),
    radius: s => radiusAt(y0 + s * (top - y0)),
    sides: low ? 6 : 9, segments: low ? 8 : 12,
    shape: (_s, phi) => 1 + 0.035 * Math.cos(2 * phi + 0.6),
    uRepeat: 1, vPerMeter: 1 / 3,
    color, end: 'flat', rand,
  }));
  // 细梢：干顶往上到树尖，梢上一簇收尖
  const topP = axis(top);
  const tip = new THREE.Vector3(lean.x * 1.2 + (rand() - 0.5) * 0.2, POPLAR_H - 0.95 - rand() * 0.3, lean.y * 1.2 + (rand() - 0.5) * 0.2);
  parts.push(tube({
    points: [topP, topP.clone().lerp(tip, 0.5).add(new THREE.Vector3((rand() - 0.5) * 0.12, 0, (rand() - 0.5) * 0.12)), tip],
    radius: s => radiusAt(top) * (1 - 0.7 * s),
    sides: low ? 3 : 4, segments: low ? 2 : 3, uRepeat: 1, vPerMeter: 1 / 3, color, rand,
  }));
  addTuft(topP.clone().lerp(tip, 0.3), tip.clone().sub(topP), 1.5, 0.26, 8);
  addTuft(topP.clone().lerp(tip, 0.75), tip.clone().sub(topP), 1.3, 0.2, 7);
  // 主枝：从树冠底到干顶，方位按黄金角错开；新疆杨的枝又长又陡、贴着干往上长（一根枝 = 一道朝上的「火苗」），下面的撇得开些
  // 疏朗形：枝少、长、平，叶簇隔得开（透得见天）
  const NB = open ? (low ? 7 : 11) : (low ? 9 : 15);
  const yLow = POPLAR_CB - 0.3, yHigh = top - 0.3;
  // 二次贝塞尔上的点 / 切线（枝的中心线：起点、中点、梢）
  const bez = (a: THREE.Vector3, m: THREE.Vector3, e: THREE.Vector3, s: number) =>
    a.clone().multiplyScalar((1 - s) * (1 - s)).addScaledVector(m, 2 * s * (1 - s)).addScaledVector(e, s * s);
  const bezDir = (a: THREE.Vector3, m: THREE.Vector3, e: THREE.Vector3, s: number) =>
    m.clone().sub(a).multiplyScalar(2 * (1 - s)).addScaledVector(e.clone().sub(m), 2 * s).normalize();
  for (let b = 0; b < NB; b++) {
    const f = (b + 0.15 + rand() * 0.7) / NB;
    const ys = yLow + f * (yHigh - yLow);
    const az = b * 2.39996 + rand() * 0.6;
    const el = THREE.MathUtils.degToRad(open ? 40 + f * 22 + rand() * 10 : 60 + f * 16 + rand() * 9);
    const out = new THREE.Vector3(Math.cos(az), 0, Math.sin(az));
    // 枝梢落在树冠轮廓里（七到九成半径处）：梢的高度变了轮廓半径也变，迭代几次
    let len = 2;
    const reach = open ? 0.82 + rand() * 0.2 : 0.7 + rand() * 0.22;
    for (let it = 0; it < 3; it++) {
      const t = clamp01((ys + len * Math.sin(el) - POPLAR_CB) / CH);
      len = THREE.MathUtils.clamp(profile(t) * crownR * reach / Math.cos(el), 1.1, open ? 5.2 : 4.6);
    }
    len = Math.min(len, (POPLAR_H - 0.7 - ys) / Math.sin(el));
    const start = axis(ys);
    const dir = out.clone().multiplyScalar(Math.cos(el)).setY(Math.sin(el));
    // 梢往上收
    const end = start.clone().addScaledVector(dir, len).addScaledVector(out, -len * 0.1).add(new THREE.Vector3(0, len * 0.08, 0));
    const mid = start.clone().addScaledVector(dir, len * 0.5);
    const r0 = Math.max(0.028, radiusAt(ys) * 0.4);
    parts.push(tube({
      points: [start, bez(start, mid, end, 0.5), end], radius: s => r0 * (1 - 0.72 * s),
      sides: 4, segments: low ? 2 : 3, uRepeat: 1, vPerMeter: 1 / 3, color, rand,
    }));
    // 叶簇沿枝的上七成一路长到梢（不只在梢上：只在梢上的话一层层叠成塔，簇根下面一圈暗带）
    const nT = Math.max(low ? 1 : 2, Math.round(len / (open ? (low ? 1.4 : 1.2) : (low ? 0.95 : 0.82))));
    for (let j = 0; j < nT; j++) {
      const last = j === nT - 1;
      const s = last ? 0.82 + rand() * 0.1 : 0.28 + (j + 0.2 + rand() * 0.6) / nT * 0.62;
      const a = bez(start, mid, end, s);
      const t = clamp01((a.y - POPLAR_CB) / CH);
      const tl = (last ? 1.4 + rand() * 0.45 : 1.05 + rand() * 0.45) * (1 - 0.28 * t);
      addTuft(a, bezDir(start, mid, end, s).lerp(UP, 0.35), tl, 0.24 + rand() * 0.1, last ? 8 : 6);
    }
    // 细枝：主枝中段往一侧分一根，梢上一簇（低画质不建）
    if (!low) {
      const s = 0.42 + rand() * 0.22;
      const base = bez(start, mid, end, s);
      const side = new THREE.Vector3().crossVectors(dir, UP).normalize().multiplyScalar(rand() < 0.5 ? 1 : -1);
      const tdir = dir.clone().multiplyScalar(0.5).addScaledVector(UP, 0.6).addScaledVector(side, 0.4 + rand() * 0.25).normalize();
      const tlen = 0.6 + rand() * 0.5;
      const tEnd = base.clone().addScaledVector(tdir, tlen);
      parts.push(tube({
        points: [base, base.clone().addScaledVector(tdir, tlen * 0.5), tEnd], radius: q => r0 * 0.5 * (1 - 0.6 * q),
        sides: 3, segments: 1, uRepeat: 1, vPerMeter: 1 / 3, color, rand,
      }));
      const t2 = clamp01((tEnd.y - POPLAR_CB) / CH);
      addTuft(base.clone().lerp(tEnd, 0.6), tdir.clone().lerp(UP, 0.35), (1.0 + rand() * 0.4) * (1 - 0.28 * t2), 0.22, 6);
    }
  }
  // 并生的主梢：有的树在树冠中下部分出一两根几乎直立的粗枝，一路长到树顶附近，树顶分成两三道火苗（概念图 1-3 集市、1-4 泉南都有这种分叉的冠顶）
  // 变体固定：0 / 1 / 2 根（四个变体里一棵单干、两棵一叉、一棵两叉），林子里各种冠顶都有
  const forkAz = rand() * Math.PI * 2;
  for (let k = 0; k < forks; k++) {
    const ys = forks > 1 ? POPLAR_CB + 0.4 + rand() * 0.8 : POPLAR_CB + 0.8 + rand() * 1.6;
    const az = forkAz + k * Math.PI * (forks === 2 ? 1 : 0) + (rand() - 0.5) * 0.8;
    const out = new THREE.Vector3(Math.cos(az), 0, Math.sin(az));
    const tilt = THREE.MathUtils.degToRad((forks > 1 ? 9 : 7) + rand() * 4);
    const start = axis(ys);
    const end = start.clone().add(new THREE.Vector3(0, POPLAR_H - 1.4 - rand() * 1.2 - ys, 0)).addScaledVector(out, Math.tan(tilt) * (POPLAR_H - 1.6 - ys));
    const mid = start.clone().lerp(end, 0.5).addScaledVector(out, 0.15);
    const r0 = radiusAt(ys) * 0.55;
    parts.push(tube({
      points: [start, bez(start, mid, end, 0.5), end], radius: s => r0 * (1 - 0.75 * s),
      sides: low ? 3 : 4, segments: low ? 2 : 4, uRepeat: 1, vPerMeter: 1 / 3, color, rand,
    }));
    const len = end.distanceTo(start);
    const nT = Math.max(2, Math.round(len * 0.55 / (low ? 0.95 : 0.78)));
    for (let j = 0; j < nT; j++) {
      const s = 0.45 + (j + 0.3 + rand() * 0.4) / nT * 0.5;
      const a = bez(start, mid, end, s);
      const t = clamp01((a.y - POPLAR_CB) / CH);
      addTuft(a, bezDir(start, mid, end, s).lerp(UP, 0.3), (j === nT - 1 ? 1.5 : 1.15) * (1 - 0.25 * t) + rand() * 0.3, 0.22, j === nT - 1 ? 8 : 6);
    }
  }
  // 干旁补实：几簇贴着干，从树冠里面挡住视线（不然一眼望穿），颜色压暗
  // 疏朗形不补实：要透
  const core = open ? 0 : low ? 2 : 4;
  for (let k = 0; k < core; k++) {
    const y = POPLAR_CB + 0.6 + (k + rand() * 0.6) / core * (CH * 0.62);
    const ang = rand() * Math.PI * 2, off = 0.12 + rand() * 0.22;
    const a = axis(y).add(new THREE.Vector3(Math.cos(ang) * off, 0, Math.sin(ang) * off));
    addTuft(a, new THREE.Vector3(Math.cos(ang) * 0.25, 1, Math.sin(ang) * 0.25), 1.5 + rand() * 0.4, 0.28, 7, true);
  }
  const wood = mergeParts(parts);
  return { wood: raw ? wood : withSway(wood), tufts };
}

/**
 * 丛生形（form 'clump'）：一根矮粗的干长到 CLUMP_FORK，分成三根往外斜的主干，每根是一棵窄的柱状小白杨（横向 0.6、纵向 0.68–0.8 倍），
 * 三道火苗高低不齐、中间留缝。三根的干枝 / 叶簇都换到整棵树的坐标里，摆动权重按整棵树的高度重算
 */
function poplarClump(seed: number, low: boolean): { wood: THREE.BufferGeometry; tufts: Tuft[] } {
  const rand = rng(seed);
  const parts: THREE.BufferGeometry[] = [];
  const tufts: Tuft[] = [];
  const c = new THREE.Color();
  const barkColor = (y: number) => c.copy(BARK_BASE).lerp(WHITE, smooth(0.15, 1.7, y)).lerp(BARK_TOP, smooth(5, 10, y));
  const fork = CLUMP_FORK + (rand() - 0.5) * 0.4;
  // 主干收到和三根主干的根一样粗、不封口，三根主干的根往下插进主干顶 0.35 m（检视页近看：原来主干顶露出一圈平切口）
  parts.push(tube({
    points: [-0.4, 0.5, 1.5, fork].map(y => new THREE.Vector3(0, y, 0)),
    radius: s => 0.36 - 0.17 * s + 0.08 * Math.exp(-s * 8),
    sides: low ? 6 : 9, segments: low ? 4 : 6,
    shape: (_s, phi) => 1 + 0.06 * Math.cos(3 * phi + 0.4),
    uRepeat: 1, vPerMeter: 1 / 3, color: (_s, _phi, _k, p) => barkColor(p.y), end: 'none', rand,
  }));
  const az0 = rand() * Math.PI * 2;
  for (let k = 0; k < 3; k++) {
    const az = az0 + (k * Math.PI * 2) / 3 + (rand() - 0.5) * 0.5;
    const out = new THREE.Vector3(Math.cos(az), 0, Math.sin(az));
    const tilt = THREE.MathUtils.degToRad(k === 0 ? 6 + rand() * 3 : 11 + rand() * 5);
    const sy = k === 0 ? 0.8 : 0.68 + rand() * 0.08;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3().crossVectors(UP, out).normalize(), tilt);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(out.x * 0.06, fork - 0.35, out.z * 0.06), q, new THREE.Vector3(0.6, sy, 0.6));
    const sub = poplarSkeleton(rng(hashSeed(seed, k, 977)), low, k === 0 ? 1 : 0, false, true, fork);
    parts.push(sub.wood.applyMatrix4(m));
    for (const t of sub.tufts) {
      t.a.applyMatrix4(m);
      t.dir.transformDirection(m);
      t.len *= 0.82;
      t.rad *= 0.78;
      tufts.push(t);
    }
  }
  return { wood: withSway(mergeParts(parts)), tufts };
}

/**
 * 叶片卡：每簇几张卡（图集里四种羽状叶簇随机挑、随机镜像），卡根挂在簇根附近、朝簇的方向往上长，绕朝向分层转开（哪个方向看都有正面的卡）。
 * 法线 = 整个树冠（柱状椭球）往外 0.62 + 本簇往外 0.38：明暗是一整团柔和的过渡，又分得出一簇簇；卡片自己的朝向不参与。
 * 顶点色：外侧、上部亮，树冠里、底下暗（风格化的 AO），每张卡再加一点深浅差；a = 摆动权重。
 */
function poplarCards(tufts: Tuft[], tint: PoplarTint, low: boolean, seed: number): THREE.BufferGeometry {
  const rand = rng(seed);
  const pal = POPLAR_PALETTE[tint];
  const CH = POPLAR_H - POPLAR_CB;
  const yMid = POPLAR_CB + CH * 0.42, A = CH * 0.6, R2 = POPLAR_R * POPLAR_R;
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], index: number[] = [];
  const s1 = new THREE.Vector3(), s2 = new THREE.Vector3(), up = new THREE.Vector3(), r0 = new THREE.Vector3(), f0 = new THREE.Vector3();
  const right = new THREE.Vector3(), base = new THREE.Vector3(), center = new THREE.Vector3();
  const nc = new THREE.Vector3(), nt = new THREE.Vector3(), n = new THREE.Vector3(), p = new THREE.Vector3();
  const X = new THREE.Vector3(1, 0, 0);
  const cc = new THREE.Color();
  let cardShade = 0;
  const corner = (q: THREE.Vector3, u: number, v: number, topness: number, t: Tuft) => {
    pos.push(q.x, q.y, q.z);
    uv.push(u, v);
    nc.set(q.x / R2, (q.y - yMid) / (A * A), q.z / R2).normalize();
    nt.copy(q).sub(center);
    nt.y /= 1.6;
    nt.normalize();
    n.copy(nc).multiplyScalar(0.62).addScaledVector(nt, 0.38).normalize();
    nor.push(n.x, n.y, n.z);
    const h = clamp01((q.y - POPLAR_CB) / CH);
    const radial = clamp01(Math.hypot(q.x, q.z) / (poplarProfile(h) * POPLAR_R + 0.15));
    const outward = nt.dot(nc) * 0.5 + 0.5;
    // 卡梢只比卡根亮一点点：差多了每簇根部一圈暗带，树冠读成一层层叠起来的塔
    // 外侧一般的卡落在中间色（概念图里叶簇大半是中间调，只有最外、最上的笔触提亮），里面的压到暗色
    const occ = clamp01(0.03 + 0.34 * radial + 0.2 * h + 0.14 * outward + 0.06 * topness + t.shade * 0.08 + cardShade - (t.inner ? 0.2 : 0));
    if (occ < 0.5) cc.copy(pal.deep).lerp(pal.mid, occ / 0.5); else cc.copy(pal.mid).lerp(pal.light, (occ - 0.5) / 0.5);
    if (t.alt) cc.lerp(pal.alt, 0.45 * smooth(0.25, 0.8, occ));
    col.push(cc.r, cc.g, cc.b, poplarSway(q.y));
  };
  for (const t of tufts) {
    center.copy(t.a).addScaledVector(t.dir, t.len * 0.45);
    s1.crossVectors(t.dir, Math.abs(t.dir.y) < 0.95 ? UP : X).normalize();
    s2.crossVectors(t.dir, s1).normalize();
    const phase = rand() * Math.PI;
    for (let k = 0; k < t.cards; k++) {
      const u = (k + rand()) / t.cards;
      // 卡根：从簇根往下一点到簇的一半，横向散开（越往上越收）
      const ang = rand() * Math.PI * 2, rr = Math.sqrt(rand()) * t.rad * (1 - 0.45 * u);
      base.copy(t.a).addScaledVector(t.dir, (u * 0.55 - 0.12) * t.len)
        .addScaledVector(s1, Math.cos(ang) * rr).addScaledVector(s2, Math.sin(ang) * rr);
      const cell = POPLAR_CARD_CELLS[Math.floor(rand() * POPLAR_CARD_CELLS.length)];
      const hgt = t.len * (0.6 + rand() * 0.32) * (1 - 0.3 * u) * (low ? 1.25 : 1);
      const w = hgt * cell.aspect * (0.92 + rand() * 0.16);
      // 卡的上方向：簇的朝向，越靠簇边越往外撇
      const splay = (0.3 + rand() * 0.4) * (rr / Math.max(0.01, t.rad));
      up.copy(t.dir).addScaledVector(s1, Math.cos(ang) * splay).addScaledVector(s2, Math.sin(ang) * splay).normalize();
      // 绕上方向转：簇里分层取角度
      const theta = phase + (k + rand() * 0.8) / t.cards * Math.PI;
      r0.crossVectors(up, Math.abs(up.y) < 0.95 ? UP : X).normalize();
      f0.crossVectors(r0, up);
      right.copy(r0).multiplyScalar(Math.cos(theta)).addScaledVector(f0, Math.sin(theta));
      const flip = rand() < 0.5;
      // 每张卡一点明暗差：一簇里的笔触深浅不一（概念图的叶簇是一笔笔点出来的）
      cardShade = (rand() - 0.5) * 0.22;
      const pv = flip ? 1 - cell.pivot : cell.pivot;
      const uL = flip ? cell.u1 : cell.u0, uR = flip ? cell.u0 : cell.u1;
      const i0 = pos.length / 3;
      corner(p.copy(base).addScaledVector(right, -w * pv), uL, cell.v0, 0, t);
      corner(p.copy(base).addScaledVector(right, w * (1 - pv)), uR, cell.v0, 0, t);
      corner(p.copy(base).addScaledVector(right, w * (1 - pv)).addScaledVector(up, hgt), uR, cell.v1, 1, t);
      corner(p.copy(base).addScaledVector(right, -w * pv).addScaledVector(up, hgt), uL, cell.v1, 1, t);
      index.push(i0, i0 + 1, i0 + 2, i0, i0 + 2, i0 + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  geo.setIndex(index);
  return geo;
}

interface PoplarVariant {
  wood: THREE.BufferGeometry;
  tufts: Tuft[];
  cards: Partial<Record<PoplarTint, THREE.BufferGeometry>>;
  seed: number;
}

/** 变体编号：0–3 柱状（POPLAR_FORKS 定冠顶分几叉）、4–5 丛生、6–7 疏朗 */
function poplarVariant(v: number, low: boolean): PoplarVariant {
  const seed = hashSeed(1301, v);
  if (v >= 6) return { ...poplarSkeleton(rng(seed), low, 0, true), cards: {}, seed };
  if (v >= 4) return { ...poplarClump(seed, low), cards: {}, seed };
  return { ...poplarSkeleton(rng(seed), low, POPLAR_FORKS[v % POPLAR_FORKS.length]), cards: {}, seed };
}
const poplarVariantOf = (form: PoplarForm, seed: number): number =>
  form === 'clump' ? 4 + (seed % 2) : form === 'open' ? 6 + (seed % 2) : seed % POPLAR_VARIANTS;

/**
 * 一片白杨（实例化）。树冠底 = min(3, 0.27 × 树高)：11 m 以上的树冠底都在 3 m 左右，人能从下面走。
 * 每种变体一份干枝网格 + 每种叶色一份叶片卡网格，整片林子 = 变体数 × (1 + 叶色数) 个 draw call。干、枝、叶片卡同一个实例矩阵（树冠底对齐、按树高缩放）。
 * 碰撞：每棵一根干（约 0.5 m 见方，地面到树冠底）+ 树冠两个盒（下段宽、上段窄，从树冠底往上），
 * 树冠盒挡子弹，也挡旱魃的日晒射线（树冠下面算阴凉）；名字 poplar-trunk / poplar-crown 好区分。
 */
export function buildPoplars(trees: PoplarTree[], ctx: PieceContext): BuiltPiece {
  const group = new THREE.Group();
  group.name = 'Poplars';
  const colliders: PieceBox[] = [];
  const variants: PoplarVariant[] = [];
  const getVariant = (v: number) => (variants[v] ??= poplarVariant(v, ctx.low));
  const woodBuckets = new Map<number, THREE.Matrix4[]>();
  const cardBuckets = new Map<string, { v: number; tint: PoplarTint; items: { m: THREE.Matrix4; shade: THREE.Color }[] }>();
  trees.forEach((tree, i) => {
    const [x, z] = tree.at;
    const seed = tree.seed ?? hashSeed(i, x, z);
    const rand = rng(seed ^ 0x5bd1e995);
    const form = tree.form ?? 'column';
    const v = poplarVariantOf(form, seed);
    const tint = tree.tint ?? 'green';
    const y = tree.y ?? ctx.ground(x, z);
    const H = Math.max(5, tree.height);
    const yaw = THREE.MathUtils.degToRad(tree.yaw ?? rand() * 360);
    const cb = Math.min(POPLAR_CB, 0.27 * H);
    const sy = (H - cb) / (POPLAR_H - POPLAR_CB);
    const sxz = 0.7 + 0.3 * (H / POPLAR_H);
    const q = new THREE.Quaternion().setFromAxisAngle(UP, yaw);
    // 建模的树冠底（3 m）落到 cb，按树冠高度缩放；干的根部落在地面或略低于地面（埋进去）
    // 丛生形的分叉点要跟着树高等比走（不按树冠底压），整棵按树高等比缩放
    const m = form === 'clump'
      ? new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sxz, H / POPLAR_H, sxz))
      : new THREE.Matrix4().compose(new THREE.Vector3(x, y + cb - POPLAR_CB * sy, z), q, new THREE.Vector3(sxz, sy, sxz));
    if (!woodBuckets.has(v)) woodBuckets.set(v, []);
    woodBuckets.get(v)!.push(m);
    const key = `${v}|${tint}`;
    if (!cardBuckets.has(key)) cardBuckets.set(key, { v, tint, items: [] });
    // 每棵一点明暗 / 冷暖差，林子不像复印的
    const k = 0.92 + rand() * 0.14, warm = (rand() - 0.5) * 0.06;
    cardBuckets.get(key)!.items.push({ m, shade: new THREE.Color(k * (1 + warm), k, k * (1 - warm)) });
    // 碰撞
    // 丛生形：干到分叉点、树冠盒从三根主干出冠的高度起、宽 1.7 倍；疏朗形树冠宽 OPEN_R 倍
    const clump = form === 'clump';
    const crownBase = clump ? (CLUMP_FORK + 1.9) * (H / POPLAR_H) : cb;
    const trunkW = (clump ? 0.7 : 0.5) * sxz, trunkTop = clump ? CLUMP_FORK * (H / POPLAR_H) + 0.3 : cb + 0.4;
    colliders.push(yawBox(new THREE.Vector3(x, y + (trunkTop - 0.3) / 2, z), [trunkW, trunkTop + 0.3, trunkW], yaw, 'poplar-trunk'));
    const R = POPLAR_R * sxz * (clump ? 1.7 : form === 'open' ? OPEN_R : 1), CH = H - crownBase;
    const lowBottom = y + crownBase + 0.3, lowTop = y + crownBase + 0.55 * CH, highTop = y + crownBase + 0.86 * CH;
    colliders.push(yawBox(new THREE.Vector3(x, (lowBottom + lowTop) / 2, z), [1.56 * R, lowTop - lowBottom, 1.56 * R], yaw, 'poplar-crown'));
    colliders.push(yawBox(new THREE.Vector3(x, (lowTop + highTop) / 2, z), [1.0 * R, highTop - lowTop, 1.0 * R], yaw, 'poplar-crown'));
  });
  const bark = poplarWoodMaterial(ctx.environment);
  const leaves = poplarLeafMaterial(ctx.environment);
  const meshes: THREE.InstancedMesh[] = [];
  const stats: Record<string, number> = {};
  for (const [v, list] of woodBuckets) {
    const geo = getVariant(v).wood;
    const mesh = new THREE.InstancedMesh(geo, bark, list.length);
    list.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.name = `PoplarWood_${v}`;
    meshes.push(mesh);
    stats[`wood${v}`] = triangles(geo);
  }
  for (const { v, tint, items } of cardBuckets.values()) {
    const variant = getVariant(v);
    const geo = (variant.cards[tint] ??= poplarCards(variant.tufts, tint, ctx.low, variant.seed ^ 0x2c1b3c6d));
    const mesh = new THREE.InstancedMesh(geo, leaves, items.length);
    items.forEach((it, i) => {
      mesh.setMatrixAt(i, it.m);
      mesh.setColorAt(i, it.shade);
    });
    mesh.name = `PoplarLeaves_${v}_${tint}`;
    meshes.push(mesh);
    stats[`cards${v}`] = triangles(geo);
    stats[`tree${v}`] = triangles(geo) + triangles(variant.wood);
  }
  for (const mesh of meshes) {
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  group.userData.triangles = stats;
  return {
    object: group,
    colliders,
    dispose() {
      for (const mesh of meshes) mesh.dispose();
      for (const v of variants) {
        if (!v) continue;
        v.wood.dispose();
        for (const g of Object.values(v.cards)) g?.dispose();
      }
    },
  };
}

// ───────────── 胡杨枯木 ─────────────

export interface DeadPoplarTree {
  at: V2;
  y?: number;
  /** 树高（米），整棵按比例缩放 */
  height: number;
  seed?: number;
  yaw?: number;
}

const DEAD_VARIANTS = 4;
const DW_RIDGE = srgb(0.55, 0.53, 0.49);
const DW_GROOVE = srgb(0.21, 0.18, 0.16);
const DW_BLEACH = srgb(0.71, 0.7, 0.67);
const DW_SAND = srgb(0.7, 0.58, 0.43);
const DW_CUT = srgb(0.8, 0.71, 0.58);
const DW_HOLLOW = srgb(0.2, 0.15, 0.12);

/** 深裂纹的截面：宽平的脊、窄深的沟（N 条，绕圈略带扭曲）；返回 shape 函数和「脊度」 */
function fissure(N: number, amp: number, ph: [number, number]) {
  const shape = (s: number, phi: number) => {
    const w = (phi * N) / 2 + 0.6 * Math.sin(phi * 2 + ph[0]) + 0.35 * Math.sin(phi * 3 + ph[1] + s * 5);
    return 1 - amp * (1 - Math.pow(Math.abs(Math.cos(w)), 0.45));
  };
  const ridge = (k: number) => clamp01((k - 1 + amp) / amp);
  return { shape, ridge };
}

function deadwoodColor(ridge: number, y: number): THREE.Color {
  const c = mix(DW_GROOVE, DW_RIDGE, Math.pow(ridge, 0.7));
  // 高处晒得更白，贴地沾沙
  c.lerp(DW_BLEACH, smooth(1.5, 5.5, y) * 0.4 * ridge);
  return c.lerp(DW_SAND, smooth(0.45, 0, y) * 0.55);
}

const deadCap = (rim: boolean) => (rim ? DW_CUT : DW_HOLLOW).clone();

interface DeadVariant { geo: THREE.BufferGeometry; top: number; boxes: { a: THREE.Vector3; b: THREE.Vector3; thick: number; name: string }[] }

/** 一棵胡杨枯木：扭的粗干（顶上折断）+ 三四根断头粗枝 + 细枝 + 几条半埋的板根 */
function deadPoplarVariant(v: number, low: boolean): DeadVariant {
  const rand = rng(hashSeed(7717, v));
  const parts: THREE.BufferGeometry[] = [];
  const boxes: DeadVariant['boxes'] = [];
  const fork = 1.7 + rand() * 0.6;
  const leanAz = rand() * Math.PI * 2, lean = 0.3 + rand() * 0.35;
  const L = new THREE.Vector3(Math.cos(leanAz), 0, Math.sin(leanAz));
  const S = new THREE.Vector3(-L.z, 0, L.x);
  const bend = (rand() - 0.5) * 0.5;
  const topY = fork + 0.6 + rand() * 0.7;
  const axis = (y: number) => {
    const f = clamp01(y / topY);
    return new THREE.Vector3().addScaledVector(L, lean * Math.pow(f, 1.3)).addScaledVector(S, bend * Math.sin(Math.PI * f)).setY(y);
  };
  const y0 = -0.5;
  const trunkPts = [y0, 0.35, fork * 0.45, fork * 0.85, topY].map(axis);
  const trunkCurve = new THREE.CatmullRomCurve3(trunkPts, false, 'centripetal');
  // 胡杨老干粗而矮：建模高约 5.5 m 时干径接近 1 m
  const R0 = 0.44 + rand() * 0.08;
  const trunkR = (s: number) => {
    const y = y0 + s * (topY - y0);
    return R0 * (1 - 0.3 * s) + 0.26 * Math.exp(-Math.max(0, y) / 0.45);
  };
  const tf = fissure(6, 0.17, [rand() * 6.28, rand() * 6.28]);
  const twist = (rand() < 0.5 ? 1 : -1) * (1.2 + rand() * 0.8);
  parts.push(tube({
    points: trunkPts, radius: trunkR, sides: low ? 14 : 22, segments: low ? 9 : 15,
    shape: tf.shape, twist, uRepeat: 2, vPerMeter: 1 / 2.2,
    color: (_s, _phi, k, p) => deadwoodColor(tf.ridge(k), p.y),
    end: 'broken', jag: 0.55 + rand() * 0.3, capColor: deadCap, rand,
  }));
  boxes.push({ a: axis(0), b: trunkCurve.getPointAt(0.8), thick: R0 * 2 * 0.95, name: 'deadpoplar-trunk' });

  // 主枝：三四根，一根陡（领头）、其余斜出，每段拐一下，末端折断
  const n = rand() < 0.5 ? 3 : 4;
  const az0 = rand() * Math.PI * 2;
  for (let k = 0; k < n; k++) {
    const sAt = 0.55 + rand() * 0.3;
    const base = trunkCurve.getPointAt(sAt);
    const rBase = trunkR(sAt) * (0.6 + rand() * 0.15);
    const az = az0 + (k * Math.PI * 2) / n + (rand() - 0.5) * 0.7;
    // 一根陡的领头枝，其余斜着往外伸（胡杨的冠是摊开的，不是往上收的）
    const el = k === 0 ? 0.85 + rand() * 0.3 : 0.18 + rand() * 0.45;
    const dir = new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
    const out = new THREE.Vector3(Math.cos(az), 0, Math.sin(az));
    const len = (k === 0 ? 2.1 : 1.7) + rand() * 1.0;
    const pts = [base.clone().addScaledVector(dir, -rBase * 0.8), base.clone()];
    const p = base.clone();
    const steps = 4;
    for (let st = 1; st <= steps; st++) {
      // 每段拐个肘：随机偏一下，再拉回「往外 + 往上」
      dir.add(new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(0.95))
        .addScaledVector(out, 0.2)
        .add(new THREE.Vector3(0, k === 0 ? 0.2 : 0.1 + rand() * 0.15, 0)).normalize();
      p.addScaledVector(dir, len / steps);
      pts.push(p.clone());
    }
    const bf = fissure(4, 0.12, [rand() * 6.28, rand() * 6.28]);
    const radius = (s: number) => rBase * (1 - 0.42 * s) + rBase * 0.3 * Math.pow(1 - s, 8);
    parts.push(tube({
      points: pts, radius, sides: low ? 7 : 10, segments: low ? 6 : 11,
      shape: bf.shape, twist: 0.9, uRepeat: 1, vPerMeter: 0.45,
      color: (_s, _phi, kk, q) => deadwoodColor(bf.ridge(kk), q.y),
      end: 'broken', jag: rBase * 1.3, capColor: deadCap, rand,
    }));
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const mid = curve.getPointAt(0.55);
    if (Math.min(base.y, mid.y) < 2.6) boxes.push({ a: base.clone(), b: mid, thick: rBase * 1.8, name: 'deadpoplar-branch' });
    // 细枝：一到三根，一半是尖梢一半也断了
    const twigs = 1 + Math.floor(rand() * 2.4);
    for (let t = 0; t < twigs; t++) {
      const sT = 0.3 + rand() * 0.5;
      const at = curve.getPointAt(sT), tan = curve.getTangentAt(sT);
      const d2 = new THREE.Vector3(rand() - 0.5, 0.25 + rand() * 0.5, rand() - 0.5).normalize().addScaledVector(tan, 0.7).normalize();
      const l2 = 0.5 + rand() * 0.8, r2 = radius(sT) * 0.48;
      const kink = new THREE.Vector3(rand() - 0.5, rand() * 0.3, rand() - 0.5).multiplyScalar(l2 * 0.35);
      const snapped = rand() < 0.5;
      parts.push(tube({
        points: [at.clone().addScaledVector(d2, -r2 * 0.6), at.clone().addScaledVector(d2, l2 * 0.5), at.clone().addScaledVector(d2, l2).add(kink)],
        radius: s => r2 * (1 - (snapped ? 0.45 : 0.85) * s), sides: low ? 4 : 6, segments: low ? 3 : 5,
        uRepeat: 1, vPerMeter: 0.45,
        color: (_s, phi, _k, q) => deadwoodColor(0.55 + 0.35 * Math.cos(phi * 2), q.y),
        end: snapped ? 'broken' : 'none', jag: r2 * 1.6, capColor: deadCap, rand,
      }));
    }
  }

  // 干上一两个断茬
  const stubs = 1 + Math.floor(rand() * 2);
  for (let k = 0; k < stubs; k++) {
    const y = 0.9 + rand() * (fork - 1.2);
    const az = rand() * Math.PI * 2, el = 0.1 + rand() * 0.35;
    const dir = new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
    const start = axis(y), r = 0.1 + rand() * 0.05, len = trunkR(0.3) + 0.25 + rand() * 0.25;
    parts.push(tube({
      points: [start, start.clone().addScaledVector(dir, len)],
      radius: s => r * (1 - 0.25 * s), sides: low ? 5 : 7, segments: 3,
      uRepeat: 1, vPerMeter: 0.45,
      color: (_s, phi, _k, q) => deadwoodColor(0.5 + 0.4 * Math.cos(phi * 3), q.y),
      end: 'broken', jag: r * 1.2, capColor: deadCap, rand,
    }));
  }

  // 根：三四条拱起的粗根（像指节）从干脚往外往下扎进沙里
  const roots = 3 + Math.floor(rand() * 2);
  const ra0 = rand() * Math.PI * 2;
  for (let k = 0; k < roots; k++) {
    const a = ra0 + (k * Math.PI * 2) / roots + (rand() - 0.5) * 0.6;
    const o = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const reach = 0.95 + rand() * 0.45, rr = (0.2 + rand() * 0.06) * (R0 / 0.44);
    const base = axis(0.6);
    const pts = [
      base.clone().addScaledVector(o, 0.1),
      base.clone().addScaledVector(o, reach * 0.45).setY(0.26),
      base.clone().addScaledVector(o, reach * 0.8).setY(0.02),
      base.clone().addScaledVector(o, reach).setY(-0.35),
    ];
    const rf = fissure(3, 0.1, [rand() * 6.28, rand() * 6.28]);
    parts.push(tube({
      points: pts, radius: s => rr * (1 - 0.7 * s), sides: low ? 5 : 8, segments: low ? 4 : 6,
      shape: rf.shape, uRepeat: 1, vPerMeter: 0.45,
      color: (_s, _phi, kk, q) => deadwoodColor(rf.ridge(kk), q.y),
      rand,
    }));
  }
  const geo = mergeParts(parts);
  geo.computeBoundingBox();
  return { geo, top: geo.boundingBox!.max.y, boxes };
}

/**
 * 胡杨枯木（实例化，四个变体按 seed 挑），整棵按 height / 变体高缩放。
 * 碰撞：顺着干的斜盒（地面到分叉上方）+ 低于 2.6 m 的主枝各一根斜盒（人能撞上的那几根）。
 */
export function buildDeadPoplars(trees: DeadPoplarTree[], ctx: PieceContext): BuiltPiece {
  const group = new THREE.Group();
  group.name = 'DeadPoplars';
  const colliders: PieceBox[] = [];
  const variants: DeadVariant[] = [];
  const getVariant = (v: number) => (variants[v] ??= deadPoplarVariant(v, ctx.low));
  const buckets = new Map<number, THREE.Matrix4[]>();
  trees.forEach((tree, i) => {
    const [x, z] = tree.at;
    const seed = tree.seed ?? hashSeed(i, x, z, 3);
    const rand = rng(seed ^ 0x27d4eb2f);
    const v = seed % DEAD_VARIANTS;
    const variant = getVariant(v);
    const y = tree.y ?? ctx.ground(x, z);
    const s = Math.max(2, tree.height) / variant.top;
    const yaw = THREE.MathUtils.degToRad(tree.yaw ?? rand() * 360);
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(UP, yaw), new THREE.Vector3(s, s, s));
    if (!buckets.has(v)) buckets.set(v, []);
    buckets.get(v)!.push(m);
    for (const b of variant.boxes) colliders.push(segmentBox(b.a.clone().applyMatrix4(m), b.b.clone().applyMatrix4(m), b.thick * s, b.name));
  });
  const material = deadwoodMaterial(ctx.environment);
  const meshes: THREE.InstancedMesh[] = [];
  const stats: Record<string, number> = {};
  for (const [v, list] of buckets) {
    const geo = getVariant(v).geo;
    const mesh = new THREE.InstancedMesh(geo, material, list.length);
    list.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.name = `DeadPoplar_${v}`;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    meshes.push(mesh);
    group.add(mesh);
    stats[`dead${v}`] = triangles(geo);
  }
  group.userData.triangles = stats;
  return {
    object: group,
    colliders,
    dispose() {
      for (const mesh of meshes) mesh.dispose();
      for (const v of variants) v?.geo.dispose();
    },
  };
}

// ───────────── 检视页 ─────────────

const referenceMaterials = new WeakMap<THREE.Material, THREE.Material>();

/**
 * 检视页对色用：把一件现成的沙漠资产（public/assets/props/<名>.glb）按游戏里同一套风格化光照摆进来
 * （同 props.ts 的 stylizedFor：PBR 材质反推成 StylizedLit 参数）。
 */
export async function labReference(name: string, at: V3, rotDeg: number, scale: number, ctx: PieceContext): Promise<THREE.Object3D> {
  const [{ GLTFLoader }, { DRACOLoader }] = await Promise.all([
    import('three/examples/jsm/loaders/GLTFLoader.js'),
    import('three/examples/jsm/loaders/DRACOLoader.js'),
  ]);
  const draco = new DRACOLoader();
  try {
    const gltf = await new GLTFLoader().setDRACOLoader(draco).loadAsync(`${import.meta.env.BASE_URL}assets/props/${name}.glb`);
    const root = gltf.scene;
    root.traverse(o => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = mesh.receiveShadow = true;
      const source = mesh.material as THREE.MeshStandardMaterial;
      let next = referenceMaterials.get(source);
      if (!next) {
        const proxy = source.clone();
        const s = source.color.clone().convertLinearToSRGB();
        proxy.userData = {
          unityShader: 'Spiritfire/StylizedLit',
          unityFloats: {
            ...(source.normalMap ? { _Metallic: 1, _Roughness: Math.min(1, source.roughness / 0.86) } : { _Metallic: source.metalness, _Roughness: source.roughness }),
            _Cull: [2, 1, 0][source.side] ?? 2, _OcclusionStrength: source.aoMap ? 0 : 1,
          },
          unityColors: { _BaseColor: [s.r, s.g, s.b, source.opacity] },
        };
        next = createStylizedLit(proxy, ctx.environment);
        referenceMaterials.set(source, next);
      }
      mesh.material = next;
    });
    root.position.set(...at);
    root.rotation.y = THREE.MathUtils.degToRad(rotDeg);
    root.scale.setScalar(scale);
    root.name = `ref:${name}`;
    return root;
  } finally {
    draco.dispose();
  }
}

/** 检视页条目：件 + 对色资产拼成一件 */
export async function labCombine(piece: BuiltPiece, refs: Promise<THREE.Object3D>[]): Promise<BuiltPiece> {
  const group = new THREE.Group();
  group.add(piece.object);
  const loaded = await Promise.all(refs.map(r => r.catch(e => { console.warn('[flora] 对色资产没加载上', e); return null; })));
  for (const o of loaded) if (o) group.add(o);
  console.info('[flora] 三角形', piece.object.userData.triangles ?? {});
  return {
    object: group,
    colliders: piece.colliders,
    update: piece.update,
    dispose() {
      piece.dispose();
      for (const o of loaded) o?.traverse(m => { if ((m as THREE.Mesh).isMesh) (m as THREE.Mesh).geometry.dispose(); });
    },
  };
}

/** 1-4 月泉阁旁那种双排（绿）+ 1-A 南岸那种成片（金） */
const GROVE_GREEN: PoplarTree[] = [
  [-17, -3, 12.5], [-13.6, -4.2, 11.4], [-10.4, -2.6, 12.8], [-7.2, -4, 11.8], [-4, -2.8, 12.2],
  [-15.4, 1.2, 11.6], [-12, 0.4, 12.9], [-8.6, 1.6, 11.2], [-5.4, 0.6, 12.4],
].map(([x, z, h]) => ({ at: [x, z] as V2, height: h, tint: 'green' as const }));
const GROVE_GOLD: PoplarTree[] = [
  [4, -5, 9.6], [7.2, -6.4, 10.8], [10.6, -4.6, 8.4], [13.4, -6, 10.2], [16.2, -3.6, 9.2],
  [5.8, -1.8, 8.8], [9, -0.6, 10.4], [12.4, -1.4, 9], [15.4, 0.4, 8.2], [7.4, 2.6, 9.8], [11.2, 2.8, 8.6],
].map(([x, z, h]) => ({ at: [x, z] as V2, height: h, tint: 'gold' as const }));

export const LAB: LabPiece[] = [
  {
    id: 'poplar-grove',
    title: '白杨林',
    note: '左：1-4 月泉阁两侧的绿叶白杨（11–13 m，树冠底 3 m 人能走过，树冠有碰撞挡日晒）；右：1-A 南岸金叶白杨（8–11 m）。前面摆红柳、商队残骸对色',
    build: ctx => labCombine(buildPoplars([...GROVE_GREEN, ...GROVE_GOLD], ctx), [
      labReference('SM_Env_DesertTamarisk', [-1.5, 0, 6], 30, 1.2, ctx),
      labReference('SM_Tripo_DesertCaravanWreck', [4, 0, 7], -20, 1, ctx),
    ]),
    views: [
      { name: '顺光平视', eye: [-16, 1.6, -24], look: [0, 5, -1] },
      { name: '逆光平视', eye: [10, 1.6, 26], look: [0, 6, -2] },
      { name: '林下', eye: [-11, 1.6, 5], look: [-11, 4.6, -6] },
      { name: '远看剪影', eye: [70, 3, 95], look: [0, 6, -2], fov: 40 },
    ],
  },
  {
    id: 'poplar-single',
    title: '白杨单株',
    note: '绿叶 12 m（1-4）+ 金叶 10 m（1-A）各一棵，玩家眼高近看树干皮孔、树冠底、羽状叶簇（叶片卡）和簇间透出的枝',
    build: ctx => labCombine(buildPoplars([
      { at: [-3, 0], height: 12, tint: 'green', seed: 1 },
      { at: [3, 0], height: 10, tint: 'gold', seed: 2 },
    ], ctx), []),
    views: [
      { name: '眼高近看', eye: [0, 1.6, 10], look: [0, 5.5, 0] },
      { name: '树下抬头', eye: [-3.6, 1.6, 2.4], look: [-2.8, 6, -0.8] },
      { name: '树干特写', eye: [-2.2, 1.6, 2.2], look: [-3, 1.2, 0] },
      { name: '顺光侧面', eye: [-14, 2, -16], look: [0, 5.5, 0] },
    ],
  },
  {
    id: 'poplar-forms',
    title: '白杨三种树形',
    note: '左柱状（林子里的大多数）、中丛生（1-3 集市井台旁：矮干分三根斜主干）、右疏朗（1-A 出口近景：干斜、枝平、冠顶最宽、透天）；上排绿叶、下排金叶',
    build: ctx => labCombine(buildPoplars([
      { at: [-7, 0], height: 12, tint: 'green', seed: 1, yaw: 0 },
      { at: [0, 0], height: 11, tint: 'green', seed: 4, yaw: 0, form: 'clump' },
      { at: [7.5, 0], height: 10, tint: 'green', seed: 6, yaw: 0, form: 'open' },
      { at: [-7, -14], height: 12, tint: 'gold', seed: 3, yaw: 40 },
      { at: [0, -14], height: 11, tint: 'gold', seed: 5, yaw: 40, form: 'clump' },
      { at: [7.5, -14], height: 10, tint: 'gold', seed: 7, yaw: 40, form: 'open' },
    ], ctx), []),
    views: [
      { name: '三种并排', eye: [0, 2.2, 22], look: [0, 5.5, -2], fov: 55 },
      { name: '金叶逆光', eye: [4, 1.8, -34], look: [0, 6, -12], fov: 55 },
      { name: '丛生树下', eye: [2.4, 1.6, 4.2], look: [0, 4.5, 0], fov: 70 },
      { name: '疏朗近看', eye: [11, 1.6, 7], look: [7.5, 5.5, 0], fov: 60 },
    ],
  },
  {
    id: 'dead-poplar',
    title: '胡杨枯木',
    note: '四个变体（4.5 / 5 / 5.5 / 6 m）：1-1 古道边 ×6、1-4 北岸残祠 ×4；粗扭的裂纹干、断头粗枝、无叶。红柳对色',
    build: ctx => labCombine(buildDeadPoplars([
      { at: [-10, 0], height: 4.5, seed: 0, yaw: 20 },
      { at: [-3.5, -1], height: 5, seed: 1, yaw: 140 },
      { at: [3.5, 0.5], height: 5.5, seed: 2, yaw: 260 },
      { at: [10, -0.5], height: 6, seed: 3, yaw: 70 },
    ], ctx), [labReference('SM_Env_DesertTamarisk', [0, 0, 4], 0, 1.2, ctx)]),
    views: [
      { name: '眼高', eye: [0, 1.6, 16], look: [0, 2.8, 0] },
      { name: '近看', eye: [1.5, 1.6, 5.5], look: [3.5, 2.2, 0.5] },
      { name: '逆光剪影', eye: [16, 0.9, 26], look: [0, 3.2, 0], fov: 50 },
      { name: '顺光', eye: [-12, 2.5, -16], look: [0, 2.8, 0] },
    ],
  },
];
