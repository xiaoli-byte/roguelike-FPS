/**
 * 4-4 神山海子的冰斗壁：低多边形实建（2026-11-28 用户选定概念图 docs/art/concepts/ch4-lowpoly/4-4_lowpoly_A_dawn.jpg「晨光金顶」）。
 *
 * 概念图 A 里两侧山壁是一层层岩台阶：每一级是一道灰色岩崖（立面，两三个切面），顶上是一层积雪的台面；
 * 台阶顺着山壁的等高线绕过去，高低起伏、有的地方并成雪坡。这里就照这个建：
 *
 * - 绕湖心按方位分 NA 列（列的方位抖开），每一列沿半径是一条台阶剖面：台面 → 岩崖脚 → 岩崖中（前后错开，立面折成两个面）→ 岩崖顶 → 下一级台面……
 *   台阶高度是全图统一的一组等高线（越往上一级越高），每列按平滑噪声上下错开；
 *   岩崖在剖面上的位置 = 冰斗壁的大形（macroAt）穿过这一级高度的地方，所以台阶整体贴着原来的山形走。
 * - 逐面平涂（flatShading），面的颜色按朝向：朝上的是雪、陡的是岩。
 * - 晨光（用户：「光影不要穿帮，这个视角下是从玩家这面射向神山的，周边的山应该都需要带一些金色的光」）：
 *   太阳在出生点身后（DAWN.sunDir，东南偏南、仰角 7°），逐面算朝太阳的程度，再朝太阳方向走一遍看有没有山脊挡住（烘好的地平线遮挡），
 *   结果放进顶点属性 aSun，片元里按金色加一道直射光（sunGold）。朝南的岩崖和台面山腰往上一片金，山脚、湖盆、背光面留在冷蓝阴影里；
 *   雷暴时金光收掉。切面之间的明暗再烘一道同方向的风格化主光（facetLight）。
 * - 冰舌（glacier.ts）贴着同一套台阶建，是从台阶上淌下来的冰瀑（profileAt / shellHeight）。
 *
 * 看得见、走不到（可玩区 78 m + 软边界都在 86 m 以内），不加碰撞；壳底下的地形不画（scene.ts 的 clipRadius）。
 */
import * as THREE from 'three';
import { patchMaterial, WORLD_UNIFORMS } from '../plateau/materials';
import { fbm, smoothstep } from '../plateau/terrain';
import { DAWN, PEAK_BEARING } from './spec';
import { macroAt } from './terrain';

/** 壳的内外半径：内圈接回地形（可玩区 78 m + 软边界 4 m 再留 4 m），外圈接回远景地形 */
export const CLIFF_R0 = 86, CLIFF_R1 = 440;

const hash = (i: number, j: number): number => {
  const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** 方位角（0 = 北，顺时针为正）↔ xz */
const dirOf = (a: number): [number, number] => [Math.sin(a), -Math.cos(a)];

// ───────────────────────────── 台阶剖面 ─────────────────────────────

/** 全图统一的台阶高度（m）：8 m 起，一级 20 m 往上每级 ×1.12（大块的岩台；概念图里一面墙看得出五六级） */
const TIERS: number[] = [];
for (let y = 8, t = 20; y < 340; y += t, t *= 1.12) TIERS.push(y);

/** 冰斗壁大形在 (a, r) 的高度 */
/**
 * 冰斗壁大形在 (a, r) 的高度。原来的大形是一只光滑的碗，台阶顺着它切出来是一圈圈横纹：沿方位加山嘴和沟
 * （大形整体往外 / 往里错开几十米，离内圈 40 m 以内不错开，接得上地形），两侧读起来是一座座凸出来的山
 */
const spur = (a: number): number => (fbm(Math.cos(a) * 2.6 + 3.1, Math.sin(a) * 2.6 - 1.7, 3, 151) - 0.5) * 80;
const envelope = (a: number, r: number): number => {
  const [dx, dz] = dirOf(a);
  const rr = r - spur(a) * smoothstep(CLIFF_R0, CLIFF_R0 + 40, r);
  return macroAt(dx * rr, dz * rr).h;
};

/** 半径方向上大形穿过高度 y 的地方（大形大体随半径单调升；穿不过就贴到内 / 外圈） */
function crossing(a: number, y: number): number {
  let lo = CLIFF_R0, hi = CLIFF_R1;
  if (envelope(a, lo) >= y) return lo;
  if (envelope(a, hi) < y) return hi;
  for (let k = 0; k < 24; k++) { const m = (lo + hi) / 2; if (envelope(a, m) < y) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

export interface ProfilePoint { r: number; y: number; kind: 'tread' | 'foot' | 'mid' | 'top' | 'end' }

/**
 * 方位 a 上的台阶剖面（从内圈到外圈，点数对所有方位都一样，方便相邻两列连成面）：
 * 起点（内圈，接地形）+ 每一级 [岩崖脚, 岩崖中, 岩崖顶] + 终点（外圈）。到不了的级（山没那么高）缩成挂在上一个点上的一个点。
 */
export function profileAt(a: number): ProfilePoint[] {
  const out: ProfilePoint[] = [{ r: CLIFF_R0, y: envelope(a, CLIFF_R0) + 0.05, kind: 'tread' }];
  const ca = Math.cos(a), sa = Math.sin(a);
  let prevR = CLIFF_R0, prevY = out[0].y;
  // 台阶高度按这个方位山壁的高矮缩放：朝神山的缺口里山壁只有别处的两三成，按统一高度切只落下一两级，剩一大片光秃的雪坡
  const [dx, dz] = dirOf(a);
  const scale = 0.3 + 0.7 * (1 - macroAt(dx * 260, dz * 260).window);
  const off = Math.abs(Math.atan2(Math.sin(a - PEAK_BEARING), Math.cos(a - PEAK_BEARING)));
  const dip = (smoothstep(0.4, 2.6, off) - 0.35) * 46;
  TIERS.forEach((yt, k) => {
    // 层理带倾角：离神山方位越远越高（概念图 A 里两侧岩台都是朝中间谷地斜下去的，不是一圈圈水平的等高线）
    const y0 = 8 + (yt - 8) * scale + dip;
    const T = (k ? yt - TIERS[k - 1] : 12) * scale;
    // 岩台分块：沿方位每 10–19° 一块（每级块的起点错开），一块里高度、岩崖高矮、往外凸多少都一样，块和块之间错开——
    // 交界处是一道竖的侧岩面（shell() 在交界两边各放一列），读起来是一块块岩台，不是一圈圈地层
    const ba = 0.17 + 0.16 * hash(k, 71);
    const bi = Math.floor((a - hash(k, 72) * ba) / ba);
    const hb = (q: number): number => hash(bi * 13 + q, k * 7 + q * 3);
    const y = y0 + (fbm(ca * 3.4 + k * 0.9, sa * 3.4 - k * 1.3, 2, 131) - 0.5) * 0.4 * T + (hb(1) - 0.5) * 0.55 * T;
    // 每一级 = 下半截一道岩崖（陡，高 hr）+ 上面一段朝湖倾斜的雪坡（从湖边仰着看，台面要朝着玩家斜才看得见雪）；
    // 将近四成的块没有岩崖，这一级在这里并成雪坡（概念图里岩只占山壁的三成左右）
    const hr = T * (hb(2) > 0.38 ? 0.24 + 0.28 * hb(3) : 0.04);
    const w = hr * (0.15 + 0.25 * hb(4));
    const push = (hb(5) - 0.5) * Math.max(6, hr * 1.2);
    const rc = crossing(a, y - hr / 2) - push;
    if (rc >= CLIFF_R1 - 1 || y <= prevY + 0.5) {
      for (const kind of ['foot', 'mid', 'top'] as const) out.push({ r: prevR, y: prevY, kind });
      return;
    }
    // 雪坡：上一级岩崖顶到这一级岩崖脚
    const footR = Math.max(prevR + 0.6, rc - w / 2);
    const footY = Math.max(prevY + 0.3, Math.min(y - 1, y - hr));
    const topR = Math.max(footR + 0.8, rc + w / 2);
    // 岩崖中间那个点前后错开：立面折成两个切面（一块里一样 = 共面的大切面）
    const midR = (footR + topR) / 2 + (hb(6) - 0.5) * w * 1.5;
    const midY = (footY + y) / 2 + (hb(7) - 0.5) * hr * 0.35;
    out.push({ r: footR, y: footY, kind: 'foot' }, { r: Math.min(Math.max(midR, footR), topR), y: midY, kind: 'mid' }, { r: topR, y, kind: 'top' });
    prevR = topR; prevY = y;
  });
  // 最后一级往外：顺着大形走到外圈（朝神山那个缺口里大形是往下的谷地，拉平就是一块悬着的平板）
  for (let q = 1; q <= 4; q++) {
    const r = prevR + (Math.max(prevR, CLIFF_R1) - prevR) * (q / 4);
    out.push({ r, y: q === 4 || r > prevR + 1 ? envelope(a, r) : prevY, kind: 'end' });
  }
  return out;
}

/** 剖面在半径 r 处的高度（折线插值） */
function profileY(p: ProfilePoint[], r: number): number {
  if (r <= p[0].r) return p[0].y;
  for (let i = 1; i < p.length; i++) {
    if (r <= p[i].r) {
      const a = p[i - 1], b = p[i];
      return b.r - a.r < 1e-6 ? Math.max(a.y, b.y) : a.y + (b.y - a.y) * (r - a.r) / (b.r - a.r);
    }
  }
  return p[p.length - 1].y;
}

// ───────────────────────────── 列 ─────────────────────────────

const NA = 96;
interface Shell { angles: number[]; profiles: ProfilePoint[][] }
let shellCache: Shell | null = null;
function shell(): Shell {
  if (shellCache) return shellCache;
  const TAU = Math.PI * 2, EPS = 2e-4;
  const angles: number[] = [];
  for (let j = 0; j < NA; j++) angles.push(((j + (hash(j, 77) - 0.5) * 0.5) / NA) * TAU);
  // 每一级的块交界两边各放一列：两列之间连出来的就是那道竖的侧岩面
  TIERS.forEach((_, k) => {
    const ba = 0.17 + 0.16 * hash(k, 71), ph = hash(k, 72) * ba;
    for (let b = ph; b < TAU + ph; b += ba) for (const d of [-EPS, EPS]) angles.push(((b + d) % TAU + TAU) % TAU);
  });
  angles.sort((x, y) => x - y);
  shellCache = { angles, profiles: angles.map(profileAt) };
  return shellCache;
}

/** 壳面在 (x, z) 的高度（两列剖面按方位插值；冰舌贴着它走） */
export function shellHeight(x: number, z: number): number {
  const S = shell();
  const r = Math.hypot(x, z);
  const N = S.angles.length;
  let a = Math.atan2(x, -z);
  if (a < S.angles[0]) a += Math.PI * 2;
  let lo = 0, hi = N - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (S.angles[m] <= a) lo = m; else hi = m - 1; }
  const j = lo;
  const a0 = S.angles[j], a1 = j + 1 < N ? S.angles[j + 1] : S.angles[0] + Math.PI * 2;
  const t = Math.min(1, Math.max(0, (a - a0) / Math.max(1e-6, a1 - a0)));
  return profileY(S.profiles[j], r) * (1 - t) + profileY(S.profiles[(j + 1) % N], r) * t;
}

/** 壳面高度（壳外 = 大形）：冰舌和别的件贴着它放 */
export function cliffHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  return r < CLIFF_R0 || r > CLIFF_R1 ? macroAt(x, z).h : shellHeight(x, z);
}

// ───────────────────────────── 配色 / 光 ─────────────────────────────

/** 概念图 A：雪是偏蓝的白（台面），岩是冷中灰（立面），只差两三档 */
export const LOWPOLY = {
  snow: new THREE.Color('#eef3fc'),
  snowShade: new THREE.Color('#d6e0f2'),
  rock: new THREE.Color('#8f95a8'),
  rockDark: new THREE.Color('#7c8296'),
  /** 冷色环境补光（概念图里阴影面也是亮的淡蓝：只靠半球光的 1/π，雪在阴影里发灰） */
  lift: new THREE.Color('#aab6cb'),
  liftIntensity: 0.32,
  /**
   * 贴地低雾：颜色取自概念图山脚的雾带；雾顶随距离升高（近处的山只有脚下一截在雾里，台阶要看得清；
   * 远处缺口里的谷地整片泡在雾里）：雾顶 [近, 远]（m）、离镜头 [起雾, 雾顶升满]（m）、最浓多少
   */
  mist: new THREE.Color('#97a9c8'),
  mistY: [28, 105] as const,
  mistD: [90, 420] as const,
  mistK: 0.85,
  /** 晨光直射（线性色 × 强度，片元里加在 directDiffuse 上） */
  gold: new THREE.Color('#ffbf47'),
  goldIntensity: 1.3,
};

/** 指向太阳（x 东、z 南） */
export const SUN = new THREE.Vector3(...DAWN.sunDir).normalize();

/**
 * 烘进颜色的风格化主光：和太阳同一侧（出生点身后），只是抬高了（低角度的太阳给不出切面之间的明暗）。
 * 朝玩家这面、朝上的面亮，背过去的面暗一档
 */
const KEY = new THREE.Vector3(SUN.x, 0.75, SUN.z).normalize();
export function facetLight(n: THREE.Vector3): number {
  const d = n.dot(KEY);
  return 0.84 + 0.22 * Math.max(0, d) - 0.14 * Math.max(0, -d);
}

/**
 * 点 p（法线 n）吃到多少晨光：朝太阳的程度 × 地平线遮挡（朝太阳走 900 m，看冰斗壁的大形有没有挡在光线上面，
 * 留 6 m 的软边：山脊的影子边缘不是一刀切）
 */
export function sunExposure(p: THREE.Vector3, n: THREE.Vector3): number {
  const facing = n.dot(SUN);
  return facing <= 0 ? 0 : facing * sunOcclusion(p);
}

/**
 * 点 p 有没有被山脊挡住晨光（0..1）：按顶点算、相邻的面共用（逐面各算各的，一片雪坡上会拼出一块块暖冷交错的补丁），
 * 面和面之间的明暗只留朝向那一项
 */
// 地平线高度图：每个格子朝太阳方向看过去要多高才不被山挡住（max_t 大形高(p + L·t) − L.y·t），12 m 一格，用的时候双线性插值。
// 逐顶点朝太阳走一遍太慢（几十万次大形求值）；从 30 m 外开始查：台阶的折点比大形高低差几米，脚边拿大形当遮挡会把自己挡掉
const NEED_R = 470, NEED_CELL = 12, NEED_N = Math.round((2 * NEED_R) / NEED_CELL) + 1;
let need: Float32Array | null = null;
function needAt(x: number, z: number): number {
  if (!need) {
    need = new Float32Array(NEED_N * NEED_N);
    for (let j = 0; j < NEED_N; j++) for (let i = 0; i < NEED_N; i++) {
      const px = -NEED_R + i * NEED_CELL, pz = -NEED_R + j * NEED_CELL;
      let m = -Infinity;
      for (let t = 30; t < 900; t += t < 150 ? 10 : 20) m = Math.max(m, macroAt(px + SUN.x * t, pz + SUN.z * t).h - SUN.y * t);
      need[j * NEED_N + i] = m;
    }
  }
  const fx = Math.min(NEED_N - 1.001, Math.max(0, (x + NEED_R) / NEED_CELL)), fz = Math.min(NEED_N - 1.001, Math.max(0, (z + NEED_R) / NEED_CELL));
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * NEED_N + i;
  return (need[k] * (1 - u) + need[k + 1] * u) * (1 - v) + (need[k + NEED_N] * (1 - u) + need[k + NEED_N + 1] * u) * v;
}
export function sunOcclusion(p: THREE.Vector3): number {
  return smoothstep(-10, 10, p.y - needAt(p.x, p.z));
}

/** 给材质加一道烘好的金色直射光（顶点属性 aSun，0..1）；雷暴时收掉 */
export function sunGold<T extends THREE.Material>(mat: T): T {
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => `${prevKey()}:sungold`;
  const gold = LOWPOLY.gold.clone().multiplyScalar(LOWPOLY.goldIntensity);
  const lift = LOWPOLY.lift.clone().multiplyScalar(LOWPOLY.liftIntensity);
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    shader.uniforms.uSunGold = { value: gold };
    shader.uniforms.uLift = { value: lift };
    shader.uniforms.uStorm = WORLD_UNIFORMS.uStorm;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSun;\nvarying float vSun;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vSun = aSun;');
    const decl = shader.fragmentShader.includes('uniform float uStorm;') ? '' : '\nuniform float uStorm;';
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vSun;\nuniform vec3 uSunGold;\nuniform vec3 uLift;${decl}`)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n  reflectedLight.directDiffuse += diffuseColor.rgb * uSunGold * pow(max(vSun, 0.0), 1.4) * (1.0 - uStorm);\n  reflectedLight.indirectDiffuse += diffuseColor.rgb * uLift * (1.0 - 0.6 * uStorm) * (1.0 - 0.65 * clamp(vSun * 2.0, 0.0, 1.0));')
      // 贴地的低雾（概念图 A：山脚、谷地泡在一层蓝雾里，越低、越远越浓）：在场景雾之后再混一层
      .replace('#include <fog_fragment>', `#include <fog_fragment>
  { float mistDist = distance(vPfWorld.xz, cameraPosition.xz);
    float mistTop = mix(${LOWPOLY.mistY[0].toFixed(1)}, ${LOWPOLY.mistY[1].toFixed(1)}, smoothstep(${LOWPOLY.mistD[0].toFixed(1)}, ${LOWPOLY.mistD[1].toFixed(1)}, mistDist));
    float lowMist = (1.0 - smoothstep(2.0, mistTop, vPfWorld.y)) * smoothstep(${LOWPOLY.mistD[0].toFixed(1)}, ${(LOWPOLY.mistD[0] + 120).toFixed(1)}, mistDist);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, uMistCol, lowMist * ${LOWPOLY.mistK.toFixed(2)}); }`);
    shader.uniforms.uMistCol = { value: LOWPOLY.mist };
    shader.fragmentShader = shader.fragmentShader.replace('uniform vec3 uLift;', 'uniform vec3 uLift;\nuniform vec3 uMistCol;');
  };
  mat.needsUpdate = true;
  return mat;
}

// ───────────────────────────── 建网格 ─────────────────────────────

export function buildCliffs(): THREE.Mesh {
  const S = shell();
  const P = S.profiles[0].length, NC = S.angles.length;
  const pos: number[] = [], col: number[] = [], sky: number[] = [], sun: number[] = [];
  const n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), mid = new THREE.Vector3();
  const c = new THREE.Color();
  const vert = (j: number, i: number): THREE.Vector3 => {
    const p = S.profiles[j % NC][i]; const [dx, dz] = dirOf(S.angles[j % NC]);
    return new THREE.Vector3(dx * p.r, p.y, dz * p.r);
  };
  // 雪 / 岩按剖面上的段定（台面 = 雪、岩崖 = 岩），只有特别缓的岩崖算雪坡、特别陡的台面算岩：逐面按坡度判会在阈值附近来回跳
  const tri = (a: THREE.Vector3, b: THREE.Vector3, cc: THREE.Vector3, seed: number, riser: boolean): void => {
    e1.subVectors(b, a); e2.subVectors(cc, a); n.crossVectors(e1, e2);
    if (n.lengthSq() < 1e-6) return;                       // 缩成点的级
    n.normalize();
    if (n.y < 0) { const t = b; b = cc; cc = t; n.negate(); }
    const snow = riser ? n.y > 0.8 : n.y > 0.35;
    if (snow) c.copy(LOWPOLY.snow).lerp(LOWPOLY.snowShade, smoothstep(0.95, 0.6, n.y));
    else c.copy(LOWPOLY.rock).lerp(LOWPOLY.rockDark, hash(seed, 3));
    c.multiplyScalar(facetLight(n) * (0.97 + hash(seed, 5) * 0.06));
    mid.copy(a).add(b).add(cc).multiplyScalar(1 / 3);
    const facing = Math.max(0, n.dot(SUN));
    for (const v of [a, b, cc]) { pos.push(v.x, v.y, v.z); col.push(c.r, c.g, c.b); sky.push(snow ? 0.95 : 0.8); sun.push(facing && sunOcclusion(v) * facing); }
  };
  for (let j = 0; j < NC; j++) for (let i = 0; i + 1 < P; i++) {
    const v00 = vert(j, i), v01 = vert(j, i + 1), v10 = vert(j + 1, i), v11 = vert(j + 1, i + 1);
    const seed = j * 131 + i;
    const kind = S.profiles[j % NC][i + 1].kind;
    const riser = kind === 'mid' || kind === 'top';
    // 对角线统一一个方向（交替切的话，扭着的四边形会切出一明一暗两个三角）
    tri(v00, v10, v11, seed, riser); tri(v00, v11, v01, seed, riser);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aSky', new THREE.Float32BufferAttribute(sky, 1));
  g.setAttribute('aSun', new THREE.Float32BufferAttribute(sun, 1));
  g.computeVertexNormals();
  const mat = sunGold(patchMaterial(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }), { sky: true }));
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'cirque-cliffs';
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  return mesh;
}
