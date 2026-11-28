/**
 * 4-4 神山海子的冰斗壁岩壳（概念图 docs/art/concepts/ch4-631/4-4_haizi_scene_v5.jpg 左右两侧的山壁）：
 * 一片片深色岩板夹着积雪、有层理、山脊线锐利——光滑的高度场做不出这种块面，所以在可玩区外面（半径 86 m 往外）
 * 盖一层程序生成的切面壳：极坐标网格，顶点按格子抖开，高度在地形上加层理（台阶化）和岩脊，
 * 平滑法线；雪按顶点着色（朝太阳的暖一点，背阴的偏冷），岩板在片元里按世界坐标切（cliffRock：棱角分明的浅灰岩板顺等高线成层），
 * 和投影上去的概念图是同一种画法——出生点远处是画、近处和别的方向是程序着色，两边要接得上。
 *
 * 看得见、走不到的远中景件（项目规矩：程序生成，不走 Tripo）；不加碰撞，可玩区和软边界都在 86 m 以内。
 * 冰舌那一条（GLACIER）上不加起伏，冰舌贴着壳走（cliffHeight）。
 */
import * as THREE from 'three';
import { patchMaterial } from '../plateau/materials';
import { fbm, ridged, smoothstep } from '../plateau/terrain';
import { DAWN, GLACIER } from './spec';
import { macroAt } from './terrain';

/** 壳的内外半径：内圈接回地形（可玩区 78 m + 软边界 4 m 再留 4 m），外圈接回远景地形 */
export const CLIFF_R0 = 86, CLIFF_R1 = 440;

const hash = (i: number, j: number): number => {
  const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const angDiff = (a: number, b: number): number => Math.atan2(Math.sin(a - b), Math.cos(a - b));

/** 0..1：离冰舌中线多近（1 = 冰舌下面，岩壳在这里不起伏，冰舌贴着走） */
export function glacierMask(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const half = (GLACIER.halfWidth0 + (GLACIER.halfWidth1 - GLACIER.halfWidth0) * smoothstep(GLACIER.r0, GLACIER.r1, r)) * 1.25;
  const lateral = Math.abs(angDiff(Math.atan2(x, -z), GLACIER.bearing)) * r;
  return (1 - smoothstep(half * 0.8, half * 1.25, lateral)) * smoothstep(GLACIER.r0 - 6, GLACIER.r0, r);
}

/** 岩壳的高度：地形 + 层理台阶 + 岩脊；内外圈收回到地形，冰舌下面不起伏 */
export function cliffHeight(x: number, z: number): number {
  const m = macroAt(x, z);
  const r = Math.hypot(x, z);
  const fade = smoothstep(CLIFF_R0, CLIFF_R0 + 14, r) * (1 - smoothstep(CLIFF_R1 - 60, CLIFF_R1, r)) * (1 - glacierMask(x, z));
  if (fade <= 0) return m.h;
  const wall = Math.max(0, m.wall);
  // 层理：按 9 m 一级往台阶上靠（一层层的岩板），越高越明显
  const step = 9;
  const terr = (Math.round(m.h / step) * step - m.h) * 0.45 * smoothstep(6, 30, wall);
  // 岩脊：顺坡的棱，块面大
  const rib = (ridged(x * 0.018, z * 0.018, 3, 91) - 0.35) * (2 + wall * 0.06);
  // 碎块：每块岩板高低错开一点
  const block = (fbm(x * 0.05, z * 0.05, 2, 92) - 0.5) * 2.2 * smoothstep(4, 20, wall);
  return m.h + Math.max(0.25, (terr + rib + block) * fade + 0.25);
}

// 岩是中灰（概念图的岩板在晨光阴影里也只比雪暗两三档，不是黑的；打完光、过完多次反弹 AO 会比这里暗得多，所以底色给得亮）
const ROCK = new THREE.Color('#bdbbb7'), ROCK_DARK = new THREE.Color('#a9aaae'), ROCK_COOL = new THREE.Color('#b3b9c2');
const SNOW = new THREE.Color('#eef3f8'), SNOW_SHADE = new THREE.Color('#c6d1df'), SNOW_WARM = new THREE.Color('#f6eee6');
const MORAINE = new THREE.Color('#6e6a64');

export function buildCliffs(): THREE.Mesh {
  const NA = 168, NR = 44;
  const ring = (i: number): number => CLIFF_R0 * Math.pow(CLIFF_R1 / CLIFF_R0, i / NR);
  const vx: number[] = [], vz: number[] = [], vy: number[] = [];
  for (let i = 0; i <= NR; i++) {
    const r0 = ring(i), dr = ring(Math.min(NR, i + 1)) - r0;
    for (let j = 0; j < NA; j++) {
      // 内外圈不抖（接缝要和地形对齐），中间按格子抖开，网格不规则块面才不呆
      const edge = i === 0 || i === NR;
      const a = ((j + (edge ? 0 : (hash(i, j) - 0.5) * 0.35)) / NA) * Math.PI * 2;
      const r = r0 + (edge ? 0 : (hash(j, i + 31) - 0.5) * 0.35 * dr);
      const x = Math.sin(a) * r, z = -Math.cos(a) * r;
      vx.push(x); vz.push(z); vy.push(edge && i === 0 ? macroAt(x, z).h - 0.05 : cliffHeight(x, z));
    }
  }
  // 天空可见度（AO，只压环境光）：在壳自己的极坐标网格上朝 8 个方向找地平线仰角，cos²θ 平均（同 HeightGrid.skyVisibility）
  const vis = new Float32Array((NR + 1) * NA);
  const dirs = [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  for (let i = 0; i <= NR; i++) for (let j = 0; j < NA; j++) {
    const k = i * NA + j;
    let sum = 0;
    for (const [di, dj] of dirs) {
      let maxT = 0;
      for (const st of [1, 2, 3, 5, 8, 13]) {
        const i2 = i + di * st;
        if (i2 < 0 || i2 > NR) break;
        const k2 = i2 * NA + (((j + dj * st) % NA) + NA) % NA;
        const d = Math.hypot(vx[k2] - vx[k], vz[k2] - vz[k]);
        if (d < 0.5) continue;
        maxT = Math.max(maxT, (vy[k2] - vy[k]) / d);
      }
      sum += 1 / (1 + maxT * maxT);
    }
    vis[k] = sum / dirs.length;
  }
  // 平滑法线（2026-11-27 用户：「现在这个地图都成两个画风了」——原来逐面二选一雪 / 岩、平涂的三角块是一片马赛克，
  // 和投影上去的概念图拼在一起是两种画法）：雪色按平滑法线算（朝阳偏暖、背阴偏蓝灰），岩板交给片元（cliffRock）
  const N = (NR + 1) * NA;
  const pos = new Float32Array(N * 3);
  for (let k = 0; k < N; k++) { pos[k * 3] = vx[k]; pos[k * 3 + 1] = vy[k]; pos[k * 3 + 2] = vz[k]; }
  const index: number[] = [];
  for (let i = 0; i < NR; i++) for (let j = 0; j < NA; j++) {
    const j1 = (j + 1) % NA;
    const a = i * NA + j, b = i * NA + j1, cc = (i + 1) * NA + j1, d = (i + 1) * NA + j;
    if ((i + j) % 2) index.push(a, b, cc, a, cc, d); else index.push(a, b, d, b, cc, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  // 法线朝下的（三角形绕序反了）翻过来
  const nrm = g.getAttribute('normal') as THREE.BufferAttribute;
  for (let k = 0; k < N; k++) if (nrm.getY(k) < 0) nrm.setXYZ(k, -nrm.getX(k), -nrm.getY(k), -nrm.getZ(k));
  const col = new Float32Array(N * 3), rockCol = new Float32Array(N * 3), rockAttr = new Float32Array(N * 2);
  const sunXZ = new THREE.Vector2(DAWN.sunDir[0], DAWN.sunDir[2]).normalize();
  const c = new THREE.Color(), rock = new THREE.Color(), snow = new THREE.Color();
  for (let k = 0; k < N; k++) {
    const x = vx[k], z = vz[k];
    const ny = nrm.getY(k), steep = 1 - ny;
    const m = macroAt(x, z);
    const band = fbm(x * 0.012, z * 0.012, 3, 93);
    // 岩 / 雪怎么分在片元里按岩板（cliffRock）定，这里只给「这里是不是山壁」：湖边平地上没有岩板
    const gate = smoothstep(2, 8, m.wall);
    const facing = Math.max(0, new THREE.Vector2(nrm.getX(k), nrm.getZ(k)).dot(sunXZ) / Math.max(0.2, Math.hypot(nrm.getX(k), nrm.getZ(k))));
    snow.copy(SNOW_SHADE).lerp(SNOW, smoothstep(0.5, 0.95, ny)).lerp(SNOW_WARM, facing * 0.5 * smoothstep(0.2, 0.6, 1 - steep));
    rock.copy(ROCK).lerp(ROCK_DARK, smoothstep(0.3, 0.8, fbm(x * 0.05, z * 0.05, 2, 97))).lerp(ROCK_COOL, smoothstep(0.55, 0.9, band) * 0.6);
    rock.multiplyScalar(0.9 + 0.2 * smoothstep(0.2, 0.6, steep));
    // 雪色进 color、岩色进 aRockCol，岩化程度和坡度进 aRock：分界在片元里按世界坐标噪声切（clifRock 补丁），顶点之间不糊成一团
    c.copy(snow);
    // 朝神山的冰碛垭口：低矮的碎石垄，雪少
    if (m.window > 0.5 && m.wall < 25) { const k2 = (m.window - 0.5) * 1.2; c.lerp(MORAINE, k2 * 0.5); rock.lerp(MORAINE, k2 * 0.8); }
    col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
    rockCol[k * 3] = rock.r; rockCol[k * 3 + 1] = rock.g; rockCol[k * 3 + 2] = rock.b;
    rockAttr[k * 2] = gate; rockAttr[k * 2 + 1] = steep;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aRockCol', new THREE.BufferAttribute(rockCol, 3));
  g.setAttribute('aRock', new THREE.BufferAttribute(rockAttr, 2));
  g.setAttribute('aSky', new THREE.BufferAttribute(vis, 1));
  const mesh = new THREE.Mesh(g, cliffRock(patchMaterial(new THREE.MeshLambertMaterial({ vertexColors: true }), { sky: true, detail: true })));
  mesh.name = 'cirque-cliffs';
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * 岩板（片元里按世界坐标切，接在 patchMaterial 后面，它的 pfNoise、vPfWorld 都能用）。
 * 概念图里冰斗壁上的岩是一块块棱角分明的浅灰岩板，顺等高线一层层排（层理），板里有亮暗不同的几个面，板缝发暗；
 * 原来逐个三角形二选一雪 / 岩是马赛克，按顶点插值又成了一团团模糊的污渍——都不是画里的样子。
 *
 * 做法：世界坐标里的 3D 泰森多边形（竖向压扁 → 格子横宽竖窄，切到陡壁上就是横着的板），每格整格算岩或雪：
 * 格心的大块噪声（成片）+ 顺高度的层理带（成层）+ 格子自己的随机数 + 坡度，过阈值就是岩——边是直的、有棱角，
 * 和邻格的分界按屏幕导数抗锯齿；岩格里按格子随机倾一个面（亮暗渐变）、顶上亮一点，板缝压暗。
 * 格子在屏幕上小到几个像素就渐变到「按覆盖率混的平均色」，远处不闪。
 */
const CLIFF_ROCK_LIB = /* glsl */ `
vec3 crHash3(vec3 p) {
  p = vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)));
  return fract(sin(p) * 43758.5453123);
}
// 最近、次近的格心（格子单位）
void crVoronoi(vec3 p, out vec3 c1, out vec3 c2) {
  vec3 i = floor(p);
  float d1 = 99.0, d2 = 99.0;
  c1 = p; c2 = p;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 g = i + vec3(float(x), float(y), float(z));
    vec3 c = g + 0.1 + crHash3(g) * 0.8;
    vec3 r = c - p;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; c2 = c1; d1 = d; c1 = c; } else if (d < d2) { d2 = d; c2 = c; }
  }
}
const float CR_CELL = 11.0, CR_SQ = 1.7, CR_THR = 0.69;
// 一格是不是岩的分数（不含格子随机数）：w = 世界坐标
float crBase(vec3 w, float steep, float gate) {
  float macro = pfNoise(w.xz * 0.017 + w.y * 0.011) * 0.65 + pfNoise(w.xz * 0.043 - w.y * 0.021 + 4.0) * 0.35;
  // 层理带一段一段断开（不然远看是一圈圈等高线）
  float strata = smoothstep(0.3, 0.85, sin(w.y * 0.29 + pfNoise(w.xz * 0.024 + 9.0) * 5.0) * 0.5 + 0.5)
    * smoothstep(0.3, 0.7, pfNoise(w.xz * 0.04 + w.y * 0.06 + 2.0));
  return macro * 0.95 + strata * 0.28 + (steep - 0.45) * 0.45 + (gate - 1.0) * 1.6;
}
vec3 crWorld(vec3 c) { return vec3(c.x, c.y / CR_SQ, c.z) * CR_CELL; }
`;

const CLIFF_ROCK_GLSL = /* glsl */ `{
  float steep = smoothstep(0.1, 0.6, vRock.y), gate = vRock.x;
  vec3 p = vec3(vPfWorld.x, vPfWorld.y * CR_SQ, vPfWorld.z) / CR_CELL;
  vec3 c1, c2;
  crVoronoi(p, c1, c2);
  float h1 = crHash3(floor(c1) + 0.37).x, h2 = crHash3(floor(c2) + 0.37).x;
  float r1 = step(CR_THR, crBase(crWorld(c1), steep, gate) + h1 * 0.32);
  float r2 = step(CR_THR, crBase(crWorld(c2), steep, gate) + h2 * 0.32);
  // 到两格分界面的距离（格子单位，本格里 ≥ 0）：分界处一半一半，按屏幕导数抗锯齿
  vec3 e = c2 - c1;
  float border = dot(0.5 * (c1 + c2) - p, e) / max(length(e), 1e-4);
  float aa = max(fwidth(border), 1e-4);
  float cellMask = mix(r2, r1, 0.5 + 0.5 * smoothstep(0.0, aa, border));
  // 格子在屏幕上小到几个像素：渐变到按覆盖率的平滑过渡
  float lod = smoothstep(0.1, 0.3, length(fwidth(p)));
  float smoothMask = smoothstep(CR_THR - 0.3, CR_THR + 0.3, crBase(vPfWorld, steep, gate) + 0.16);
  float rockMask = mix(cellMask, smoothMask, lod);
  // 岩板的面：每格随机倾一点（亮暗渐变）、上半亮一点；岩挨雪的那条边压一点，板缝（两格都是岩）只压一丝——
  // 压重了一片岩板会碎成铺路石
  vec3 hh = crHash3(floor(c1) + 5.1);
  vec3 q = p - c1;
  float facet = 0.9 + 0.15 * hh.y + dot(hh * 2.0 - 1.0, q) * 0.3 + q.y * 0.16;
  float edge = smoothstep(0.0, 0.07 + aa * 1.5, border);
  float crack = mix(1.0, mix(mix(0.84, 0.94, r2), 1.0, edge), r1);
  vec3 rc = vRockCol * mix(facet * crack, 1.0, lod);
  diffuseColor.rgb = mix(diffuseColor.rgb, rc, rockMask);
}`;

function cliffRock<T extends THREE.Material>(mat: T): T {
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => `${prevKey()}:cliffrock`;
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aRock;\nattribute vec3 aRockCol;\nvarying vec2 vRock;\nvarying vec3 vRockCol;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vRock = aRock; vRockCol = aRockCol;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vRock;\nvarying vec3 vRockCol;')
      .replace('void main() {', `${CLIFF_ROCK_LIB}
void main() {`)
      .replace('#include <color_fragment>', `#include <color_fragment>
${CLIFF_ROCK_GLSL}`);
  };
  mat.needsUpdate = true;
  return mat;
}
