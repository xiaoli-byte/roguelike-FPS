/**
 * 4-4 神山海子的高度场：一个圆形冰斗湖。
 * 由里往外：湖心岛 → 湖底（湖心岛和湖岸之间最深 7 m）→ 46 m 起变浅 → 约 52 m 出水的碎石湖岸（缓坡，岸线按方位起伏）→ 75 m 起慢慢变陡的冰斗壁（上半截积雪）。
 * 冰斗壁在北偏东（神山的方向）低下去成冰碛垭口，南面来路的谷口也低一些。
 * 同一个地形函数 macroAt() 也给图外的远景地形用（buildFarTerrain），图内图外接得上。
 */
import * as THREE from 'three';
import { HeightGrid } from '../plateau/grid';
import { fbm, ridged, smoothstep } from '../plateau/terrain';
import { GLACIER, ISLAND, LAKE, MAP, PEAK_BEARING } from './spec';

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
/** 两个方位角的差（−π..π） */
const angDiff = (a: number, b: number): number => Math.atan2(Math.sin(a - b), Math.cos(a - b));

export interface Macro {
  h: number;
  /** 到可玩区边界的有符号距离（区内为负） */
  bound: number;
  /** 冰碛垭口（朝神山的缺口）权重 0..1 */
  window: number;
  /** 冰斗壁抬起来的高度（上色用：越高越可能积雪） */
  wall: number;
}

/** 湖岸剖面（不含噪声）：浅水 → 52 m 出水 → 75 m 处高 2.55 m，之后坡度一直延续 */
function shoreProfile(r: number): number {
  if (r <= LAKE.shoreR) return -1.2 + 1.35 * smoothstep(LAKE.deepR, LAKE.shoreR, r);
  return 0.15 + 2.4 * (r - LAKE.shoreR) / (LAKE.shoreOuterR - LAKE.shoreR);
}

/** 湖面以内的湖底 / 湖心岛（r < deepR） */
function lakeBed(x: number, z: number, r: number): number {
  const bed = LAKE.bottom + (-1.2 - LAKE.bottom) * smoothstep(30, LAKE.deepR, r);
  // 湖心岛：顶面平，边上 2.5 m 收成陡坎扎进湖底
  const di = Math.hypot(x - ISLAND.x, z - ISLAND.z);
  const top = ISLAND.h + (fbm(x * 0.3, z * 0.3, 2, 63) - 0.5) * 0.25;
  const island = top - smoothstep(ISLAND.r - 2.5, ISLAND.r + 4, di) * (top - LAKE.bottom - 0.5);
  return Math.max(bed, island);
}

export function macroAt(x: number, z: number): Macro {
  const r = Math.hypot(x, z);
  const bearing = Math.atan2(x, -z);
  const win = 1 - smoothstep(0.35, 0.95, Math.abs(angDiff(bearing, PEAK_BEARING)));
  // 南面来路的谷口：晨光就是从这里照进冰斗的（太阳在出生点身后、南偏西 15°、仰角约 17°），谷口要够宽够低，
  // 不然南壁把整个冰斗罩在影子里，两侧的山一点金光都吃不到
  const south = 1 - smoothstep(0.5, 1.05, Math.abs(angDiff(bearing, Math.PI)));
  let h: number, wall = 0;
  if (r < LAKE.deepR) {
    h = lakeBed(x, z, r);
  } else {
    // 岸线不是正圆：按方位起伏 ±2.5 m（只动浅水到湖岸这一段，46 m 的深水线不动）
    const wobble = (fbm(Math.cos(bearing) * 1.8 + 5, Math.sin(bearing) * 1.8 - 2, 3, 66) - 0.5) * 5;
    const rr = r + wobble * smoothstep(LAKE.deepR, LAKE.deepR + 4, r) * (1 - smoothstep(LAKE.shoreOuterR - 8, LAKE.shoreOuterR + 2, r));
    h = shoreProfile(rr);
    // 湖岸上的碎石起伏和冰碛小丘（离水越远越明显）
    h += (fbm(x * 0.06, z * 0.06, 3, 64) - 0.5) * 0.9 * smoothstep(LAKE.shoreR - 1, LAKE.shoreR + 8, r);
    // 冰斗壁：75 m 起慢慢变陡，230 m（图边）约 90 m 高，远处收在 300 m 左右；朝神山那一面低成冰碛垭口
    const s = Math.max(0, r - LAKE.shoreOuterR);
    if (s > 0) {
      const raw = 0.035 * s + 0.0035 * s * s;
      wall = 300 * Math.tanh(raw / 300);
      wall *= 1 - 0.85 * win * smoothstep(0, 30, s);
      wall *= 1 - 0.82 * south * smoothstep(0, 30, s);
      // 山壁上的岩脊和冲沟
      wall += (ridged(x * 0.011, z * 0.011, 4, 65) - 0.35) * Math.min(1, s / 50) * (3 + s * 0.09) * (1 - 0.7 * win);
      // 顺坡的山嘴和冲沟（按方位起伏、沿半径只慢慢扭）：概念图乙里两侧山体是一道道往下走的棱，不是鼓包。
      // 92 m 以外才有（可玩区 78 m + 软边界里的地形不动，导航和碰撞照旧）
      wall += (ridged(Math.cos(bearing) * 6.5 + r * 0.004, Math.sin(bearing) * 6.5 - r * 0.003, 3, 67) - 0.42)
        * smoothstep(92, 140, r) * (5 + s * 0.11) * (1 - 0.75 * win);
      // 草甸外面山体更快地立起来（概念图乙：一圈草甸后面紧跟着陡的岩坡，不是一路缓上去）
      wall += 46 * smoothstep(94, 150, r) * (1 - 0.85 * win) * (1 - 0.9 * south);
      h += wall;
      // 冰碛垭口外是往神山方向下去的谷地
      h -= win * smoothstep(240, 700, r) * 30;
    }
  }
  return { h, bound: r - MAP.playRadius, window: win, wall };
}

// 配色和 4-1（plateau/terrain.ts）同一套：饱和的草绿、暖灰的岩、蓝白的雪（概念图 docs/art/concepts/ch4-game/4-4_game_B_meadow_achievable.jpg）
const PAL = {
  gravel: new THREE.Color('#d2c8b8'),
  gravelWarm: new THREE.Color('#d9cdbb'),
  gravelWet: new THREE.Color('#8d877e'),
  bedShallow: new THREE.Color('#4fb3b0'),
  bedDeep: new THREE.Color('#1f6f7e'),
  rock: new THREE.Color('#8b8e96'),
  rockDark: new THREE.Color('#62666f'),
  rockCool: new THREE.Color('#77808c'),
  rockLight: new THREE.Color('#a9abb0'),
  snow: new THREE.Color('#f4f7fb'),
  snowShade: new THREE.Color('#d4e0ee'),
  grass: new THREE.Color('#5c9a34'),
  grassDeep: new THREE.Color('#3d7531'),
  grassDry: new THREE.Color('#9db04a'),
};

/**
 * 湖岸以外一个点的地表（概念图乙「草甸湖岸」）：往外依次是 碎石滩（交战区，不长草）→ 一圈高山草甸（湖岸外沿和山脚缓坡，
 * 缺口那边一直绿到垭口）→ 灰岩山体（顺坡的深浅条纹）→ 上半截一片片、一道道的雪。
 * 高度图（图内 1 m 一格）和图外的远景地形都用它，图内图外接得上。返回 [草, 岩, 雪, 土] 权重，颜色写进 c。
 */
function surface(x: number, z: number, slope: number, m: Macro, c: THREE.Color, tmp: THREE.Color): [number, number, number, number] {
  const r = Math.hypot(x, z);
  const bearing = Math.atan2(x, -z);
  const n1 = fbm(x * 0.03, z * 0.03, 3, 71), n2 = fbm(x * 0.11, z * 0.11, 2, 72);
  const wall = Math.max(0, m.wall);
  c.copy(PAL.gravel).lerp(PAL.gravelWarm, smoothstep(0.4, 0.75, n1) * 0.7);
  // 草甸：可玩区（78 m）外才长，交战区是安静的碎石滩（衬得出怪）；山脚 16–30 m 往上让给岩，缺口里矮坡一直绿上去
  // 缺口里矮坡一直绿上去，但只到 30–60 m 高、而且要在缺口正中那一段：原来放到 120 m，缺口两翼的山壁上
  // 雪带之间夹着一条条窄草带，灌木和草丛撒上去就是一串串绿点
  const low = Math.max(1 - smoothstep(6, 13, wall + (n1 - 0.5) * 5), smoothstep(0.55, 0.8, m.window) * (1 - smoothstep(30, 60, wall)));
  // 草甸靠湖那条边按噪声进进出出（80–90 m 起），不是一个正圆
  const edge = 80 + 10 * smoothstep(0.3, 0.7, fbm(x * 0.045 + 11, z * 0.045 - 4, 2, 84));
  const grass = clamp01(smoothstep(edge, edge + 5, r) * low * (1 - smoothstep(0.45 + 0.35 * m.window, 0.7 + 0.3 * m.window, slope)) * (0.8 + 0.4 * smoothstep(0.35, 0.65, n2)));
  // 雪：山腰往上一片片，缓的地方和冲沟里挂得住，陡崖上没有；缺口那边矮，雪少
  // 从湖边只看得到山壁最下面一百来米：雪线放在 40–110 m，画面里山腰往上就是一片片的雪
  const hi = smoothstep(95, 200, wall + (n1 - 0.5) * 60) * (1 - 0.7 * m.window);
  // 山腰上一片片的雪：顺等高线横着走的斑块（方位上一块约 50 m 长、高度上约 14 m 一层——搭在台面上的雪），
  // 不跟着顺坡的山嘴冲沟走（那样雪线上会拉出一排梳齿）
  const ledge = fbm(Math.cos(bearing) * 4 + wall * 0.07, Math.sin(bearing) * 4 - wall * 0.05, 3, 83);
  const streak = smoothstep(0.47, 0.6, ledge) * smoothstep(18, 46, wall) * (1 - smoothstep(0.5, 0.8, m.window));
  // 雪和岩的分界要利落（一片片、一道道，不是薄薄糊一层）：边上再用细噪声咬一下
  // 冰瀑两边和脚下一圈积雪（冰是坐在雪沟里的，不是贴在光岩面上的一块板）
  const gt = (r - GLACIER.r0) / (GLACIER.r1 - GLACIER.r0);
  const gHalf = GLACIER.halfWidth0 + (GLACIER.halfWidth1 - GLACIER.halfWidth0) * smoothstep(0, 1, gt);
  const gLat = Math.abs(angDiff(bearing, GLACIER.bearing + Math.sin(gt * 2.4) * 0.05)) * r;
  const halo = (1 - smoothstep(gHalf * 0.9, gHalf * 1.6, gLat)) * smoothstep(GLACIER.r0 - 12, GLACIER.r0 - 2, r) * (1 - smoothstep(GLACIER.r1, GLACIER.r1 + 20, r));
  const snowRaw = Math.max(hi, streak, halo * 0.75) * (1 - smoothstep(1.15, 1.42, slope) * 0.7) + (n2 - 0.5) * 0.22;
  const snow = smoothstep(0.38, 0.56, snowRaw) * (1 - grass);
  // 坡一陡草就让给岩，中间不留土（原来草在坡度 0.45–0.7 退、岩在 0.55–0.85 才来，山脚和草甸之间夹着一条发白的土带）
  const rock = clamp01(Math.max(smoothstep(5, 12, wall + (n1 - 0.5) * 5), smoothstep(0.3, 0.5, slope)) * (1 - grass) * (1 - snow));
  if (rock > 0) {
    // 顺坡的深浅条纹（和山嘴冲沟同一个方位噪声）：远处细节贴图淡出以后，岩面靠这个不发平
    const rib = ridged(Math.cos(bearing) * 6.5 + r * 0.004, Math.sin(bearing) * 6.5 - r * 0.003, 3, 67);
    const fine = fbm(Math.cos(bearing) * 26 + r * 0.01, Math.sin(bearing) * 26 - r * 0.012, 2, 79);
    tmp.copy(PAL.rock).lerp(PAL.rockDark, smoothstep(0.35, 0.75, 1 - rib) * 0.7 + smoothstep(0.5, 0.8, fine) * 0.3).lerp(PAL.rockCool, smoothstep(0.5, 0.8, n1) * 0.4);
    // 层理：顺等高线一层浅一层深（层的高低按噪声起伏），大片岩坡上有了横向的节奏
    const strata = Math.sin((wall + n1 * 26) * 0.21) * 0.5 + 0.5;
    tmp.lerp(PAL.rockLight, smoothstep(0.55, 0.9, strata) * 0.55).lerp(PAL.rockDark, smoothstep(0.55, 0.9, 1 - strata) * 0.3);
    c.lerp(tmp, rock);
  }
  if (grass > 0) {
    tmp.copy(PAL.grass).lerp(PAL.grassDeep, smoothstep(0.4, 0.7, n1) * 0.6).lerp(PAL.grassDry, smoothstep(0.6, 0.85, n2) * 0.35);
    c.lerp(tmp, grass);
  }
  if (snow > 0) {
    tmp.copy(PAL.snow).lerp(PAL.snowShade, smoothstep(0.6, 1.0, slope) * 0.6);
    c.lerp(tmp, snow);
  }
  return [grass, rock, snow, clamp01(1 - grass - rock - snow)];
}

export class HaiziTerrain extends HeightGrid {
  /** 水位偏移（米）：首领战涨水、湖面通电时改它；waterLevelAt 算上它 */
  lakeRise = 0;

  constructor() {
    super(MAP.bounds);
    for (let j = 0; j < this.nz; j++) for (let i = 0; i < this.nx; i++) {
      const k = this.idx(i, j);
      const m = macroAt(this.X(i), this.Z(j));
      this.h[k] = m.h;
      this.basin[k] = m.bound;
    }
    this.paint();
  }

  /** 湖面高度（含涨水）；湖盆以外返回 −∞ */
  waterLevelAt(x: number, z: number): number {
    return Math.hypot(x, z) < 95 ? LAKE.level + this.lakeRise : -Infinity;
  }

  /** 当前水位下的岸线半径（湖岸缓坡单调，二分） */
  shorelineR(rise = this.lakeRise): number {
    const level = LAKE.level + rise;
    let lo = LAKE.deepR - 4, hi = LAKE.shoreOuterR + 15;
    for (let n = 0; n < 24; n++) {
      const mid = (lo + hi) / 2;
      if (shoreProfile(mid) < level) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }

  /** 地标摆放接口（4-1 的地标搭法会问离路多远）：这张图没有路 */
  roadNearest(_x: number, _z: number): { d: number } { return { d: Infinity }; }

  private paint(): void {
    const c = new THREE.Color(), tmp = new THREE.Color();
    const { nx, nz } = this;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const k = this.idx(i, j);
      const x = this.X(i), z = this.Z(j);
      const h = this.h[k];
      const r = Math.hypot(x, z);
      const gx = (this.h[this.idx(Math.min(nx - 1, i + 1), j)] - this.h[this.idx(Math.max(0, i - 1), j)]) / 2;
      const gz = (this.h[this.idx(i, Math.min(nz - 1, j + 1))] - this.h[this.idx(i, Math.max(0, j - 1))]) / 2;
      const slope = Math.atan(Math.hypot(gx, gz));
      const [grass, rock, snow, dirt] = surface(x, z, slope, macroAt(x, z), c, tmp);
      // 湖底：近岸浅青、深处暗青；水线上下一圈湿石头
      if (h < -0.05) {
        tmp.copy(PAL.bedShallow).lerp(PAL.bedDeep, smoothstep(-0.5, -4, h));
        c.lerp(tmp, smoothstep(-0.05, -0.6, h));
      } else if (h < 0.35 && r < LAKE.shoreOuterR) {
        c.lerp(PAL.gravelWet, (1 - smoothstep(0.05, 0.35, h)) * 0.6);
      }
      this.grass[k] = grass;
      this.mat[k * 4] = grass; this.mat[k * 4 + 1] = rock;
      this.mat[k * 4 + 2] = snow; this.mat[k * 4 + 3] = dirt;
      this.colors[k * 3] = c.r; this.colors[k * 3 + 1] = c.g; this.colors[k * 3 + 2] = c.b;
    }
  }
}

/** 图外地形的高度：同一个大形往外延伸，300 m 以外再叠大起伏（远处的山）和山脊线上的小峰（山脊线不是一条光滑的弧） */
export function farHeightAt(x: number, z: number, m = macroAt(x, z)): number {
  const r = Math.hypot(x, z);
  const far = smoothstep(300, 900, r);
  const crest = smoothstep(240, 420, r) * (1 - 0.8 * m.window);
  return m.h + far * (fbm(x * 0.002, z * 0.002, 3, 74) - 0.35) * 220 * (1 - 0.8 * m.window) + crest * (ridged(x * 0.007, z * 0.007, 3, 81) - 0.35) * 46;
}

/** 一圈远景地形网格（半径 R、格子 cell）；skip 返回 true 的格子不画（里面已经有更细的一圈），sink 是往下沉多少 */
function farRing(R: number, cell: number, skip: (x: number, z: number) => boolean, sink: (x: number, z: number) => number, mat: THREE.Material, name: string): THREE.Mesh {
  const n = Math.round((2 * R) / cell) + 1;
  const pos = new Float32Array(n * n * 3), col = new Float32Array(n * n * 3), wts = new Float32Array(n * n * 4), sky = new Float32Array(n * n).fill(1);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = -R + i * cell, z = -R + j * cell, k = j * n + i;
    pos[k * 3] = x; pos[k * 3 + 1] = farHeightAt(x, z) - sink(x, z); pos[k * 3 + 2] = z;
  }
  const c = new THREE.Color(), tmp = new THREE.Color();
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = j * n + i;
    const x = pos[k * 3], z = pos[k * 3 + 2];
    const gx = (pos[(j * n + Math.min(n - 1, i + 1)) * 3 + 1] - pos[(j * n + Math.max(0, i - 1)) * 3 + 1]) / (2 * cell);
    const gz = (pos[(Math.min(n - 1, j + 1) * n + i) * 3 + 1] - pos[(Math.max(0, j - 1) * n + i) * 3 + 1]) / (2 * cell);
    const w = surface(x, z, Math.atan(Math.hypot(gx, gz)), macroAt(x, z), c, tmp);
    col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
    wts.set(w, k * 4);
  }
  const idx: number[] = [];
  for (let j = 0; j < n - 1; j++) for (let i = 0; i < n - 1; i++) {
    if (skip(-R + (i + 0.5) * cell, -R + (j + 0.5) * cell)) continue;
    const a = j * n + i, b = a + 1, cc = a + n + 1, d = a + n;
    idx.push(a, cc, b, a, d, cc);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aMat', new THREE.BufferAttribute(wts, 4));
  g.setAttribute('aSky', new THREE.BufferAttribute(sky, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = name;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * 图外的地形（材质由场景给，和图内地形同一套贴图地表）：两圈——
 * 近圈到 520 m、8 m 一格（冰斗壁的上半截在图外，要细一点，山嘴冲沟和雪斑才出得来），图内部分不画（由高度图负责）；
 * 远圈到 1.4 km、20 m 一格，近圈盖住的地方不画、重叠的那一条往下沉 4 m（不和近圈打架）。
 */
export function buildFarTerrain(terrain: HaiziTerrain, mat: THREE.Material): THREE.Mesh[] {
  const inMap = (x: number, z: number, pad: number): boolean => x >= terrain.minX + pad && x <= terrain.maxX - pad && z >= terrain.minZ + pad && z <= terrain.maxZ - pad;
  const NEAR = 520;
  return [
    farRing(NEAR, 8, (x, z) => inMap(x, z, 4), (x, z) => (inMap(x, z, 8) ? 6 : 0), mat, 'far-terrain-near'),
    farRing(1400, 20, (x, z) => Math.max(Math.abs(x), Math.abs(z)) < NEAR - 20, (x, z) => (Math.max(Math.abs(x), Math.abs(z)) < NEAR ? 4 : 0), mat, 'far-terrain'),
  ];
}
