/**
 * 4-4 神山海子的冰瀑（概念图 docs/art/concepts/ch4-game/4-4_game_B_meadow_achievable.jpg 左壁上那道）：
 * 西北偏北的山壁上，一道从山脊挂到半山的阶梯冰体——每一级的顶面比山坡缓，冰往下越积越厚，到下一级前是一道几米高的冰崖
 * （顶面蓝白、立面浅蓝，竖着一条条深浅），舌尖停在山腰，下面是岩坡和草甸。
 *
 * 看得见、走不到的远中景件，程序生成：大切面、逐面着色（冰是有棱的，和游戏里积木感的道具一个路子）。不加碰撞。
 * 贴着地形建（图内 = 高度图的大形，图外 = 远景地形的高度）。晨光同山体：aSun（朝太阳又没被山脊挡住的冰面泛金）。
 */
import * as THREE from 'three';
import { patchMaterial } from '../plateau/materials';
import { smoothstep } from '../plateau/terrain';
import { bakeSun, dawnLight } from './dawnLight';
import { GLACIER, MAP } from './spec';
import { farHeightAt, macroAt } from './terrain';

const hash = (i: number, j: number): number => {
  const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

// 顶面蓝白、冰崖浅蓝、背阴和朝下的面深一档
const TOP = new THREE.Color('#f4f9fd'), TOP_SHADE = new THREE.Color('#dcebf6'), FRONT = new THREE.Color('#a8d2ee'), FRONT_DEEP = new THREE.Color('#6fa9d8');

/** 烘进切面颜色的主光：从湖那边的高处来（朝湖、朝上的冰面亮，侧面暗一档） */
const KEY = new THREE.Vector3(0.3, 0.7, 0.65).normalize();

/** 冰瀑底下的地面：图内是高度图的大形，图外是远景地形 */
const ground = (x: number, z: number): number => {
  const b = MAP.bounds;
  return x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ ? macroAt(x, z).h : farHeightAt(x, z);
};

export function buildGlacier(): THREE.Mesh {
  const G = GLACIER;
  const NU = 8;
  // 台阶：从舌尖往上，越往上一级越长（透视里看起来差不多）
  const bounds: number[] = [G.r0];
  // 冰崖一级 9 m 起：概念图里冰舌是七八层冰体叠上去的，一层层都看得出来（原来 22 m 一级，换个角度看是一整面平的冰墙）
  for (let len = 14; bounds[bounds.length - 1] < G.r1; len *= 1.1) bounds.push(Math.min(G.r1, bounds[bounds.length - 1] + len));
  const at = (r: number, u: number): [number, number] => {
    const t = (r - G.r0) / (G.r1 - G.r0);
    const half = G.halfWidth0 + (G.halfWidth1 - G.halfWidth0) * smoothstep(0, 1, t);
    const b = G.bearing + Math.sin(t * 2.4) * 0.05;
    const fx = Math.sin(b), fz = -Math.cos(b);
    return [fx * r + -fz * u * half, fz * r + fx * u * half];
  };
  const thick = (r: number, u: number): number => G.thick * (1 - u * u) * (0.8 + 0.5 * (r - G.r0) / (G.r1 - G.r0));
  type V = THREE.Vector3;
  const rows: V[][] = [];
  // 冰崖前沿按列前后错开（同一道冰崖的上下两排用同一组错位，立面才是竖的）：冰块大小不一，不是一级级楼梯
  const jag = (bi: number, j: number): number => (j === 0 || j === NU ? 0 : (hash(bi * 7 + 3, j) - 0.5) * 0.3 * (bounds[Math.min(bounds.length - 1, bi + 1)] - bounds[bi] || 12));
  const rowAt = (r: number, yOf: (x: number, z: number, u: number) => number, salt: number, bi = -1): V[] => {
    const row: V[] = [];
    for (let j = 0; j <= NU; j++) {
      const u = (j / NU) * 2 - 1;
      const [x, z] = at(bi >= 0 ? r + jag(bi, j) : r, u);
      // 冰崖上沿按列高低错开（同一道冰崖上下两排用同一组），侧面看也是一块块大小不一的冰体，不是一级级楼梯
      const lift = bi >= 0 ? (hash(bi * 5 + 1, j) - 0.5) * 2.2 * (1 - u * u) : 0;
      row.push(new THREE.Vector3(x, yOf(x, z, u) + lift + (hash(salt, j) - 0.5) * 0.8 * (1 - u * u), z));
    }
    return row;
  };
  // 从上往下排：每一级 = 上沿一排、中间一排、下沿一排（冰积厚了），再接下一级上沿（同一个半径、低一截 = 冰崖）
  for (let k = bounds.length - 1; k > 0; k--) {
    const rb = bounds[k], ra = bounds[k - 1];
    const slopeAt = (u: number): number => {
      const [x0, z0] = at(ra, u), [x1, z1] = at(rb, u);
      return (ground(x1, z1) - ground(x0, z0)) / Math.max(1, rb - ra);
    };
    // 顶面只有山坡坡度的 35%：从上沿往下走，冰面比山坡缓，越往下越厚
    // 两边（|u| → 1）冰收回坡面：不然两侧各立着一道七八米高的冰墙，看着是一块悬在山坡上的板
    const top = (r: number) => (x: number, z: number, u: number): number => {
      const [xb, zb] = at(rb, u);
      const g0 = ground(x, z);
      const side = Math.pow(Math.max(0, 1 - u * u), 0.6);
      return g0 + Math.max(0.3, (ground(xb, zb) + thick(rb, u) - (rb - r) * slopeAt(u) * 0.35 - g0) * side);
    };
    rows.push(rowAt(rb, top(rb), k * 3, k));
    // 中间一排前后、高低都抖开：顶面折成几个朝向不同的切面（晶体那样的棱面，不是一块平板）
    rows.push(rowAt((ra + rb) / 2 + (hash(k, 41) - 0.5) * (rb - ra) * 0.15, (x, z, u) => top((ra + rb) / 2)(x, z, u) + (hash(k * 3 + 7, Math.round(u * 50)) - 0.5) * 0.8 * (1 - u * u), k * 3 + 1));
    rows.push(rowAt(ra, top(ra), k * 3 + 2, k - 1));
  }
  // 舌尖冰墙：最下面一排往下拉到地面以下 1 m
  rows.push(rows[rows.length - 1].map(v => new THREE.Vector3(v.x, ground(v.x, v.z) - 1, v.z)));

  const pos: number[] = [], col: number[] = [];
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), n = new THREE.Vector3(), c = new THREE.Color();
  const tri = (a: V, b: V, cc: V, seed: number, column: number): void => {
    e1.subVectors(b, a); e2.subVectors(cc, a); n.crossVectors(e1, e2).normalize();
    // 冰崖（立面）的法线接近水平：不按「朝上」翻面，按朝外（离开山坡、朝湖）翻
    const horiz = Math.hypot(n.x, n.z);
    if (n.y < 0 && horiz < 0.9) { [b, cc] = [cc, b]; n.negate(); }
    const k = Math.max(0, n.y);
    // 切面明暗烘进颜色：自发光强（冰透光），只靠光照的话切面之间分不开
    const d = n.dot(KEY);
    const shade = (0.92 + hash(seed, 7) * 0.08) * (0.88 + 0.2 * Math.max(0, d) - 0.1 * Math.max(0, -d));
    if (k < 0.5) {
      // 冰崖：上沿是积雪的白边、往下渐渐变成深蓝（按顶点高度渐变），一列列深浅不同——
      // 从山下仰着看不到台面，一级级冰阶靠「白边 + 蓝墙」读出来（原来整面一个蓝，近看是一块板）
      const y0 = Math.min(a.y, b.y, cc.y), y1 = Math.max(a.y, b.y, cc.y);
      const stripe = 0.86 + 0.26 * hash(column * 13 + 5, 3);
      for (const v of [a, b, cc]) {
        const t = (v.y - y0) / Math.max(0.01, y1 - y0);
        c.copy(FRONT_DEEP).lerp(FRONT, smoothstep(0.0, 0.6, t)).multiplyScalar(stripe).lerp(TOP, smoothstep(0.55, 1.0, t)).multiplyScalar(shade);
        pos.push(v.x, v.y, v.z); col.push(c.r, c.g, c.b);
      }
      return;
    }
    c.copy(TOP).lerp(TOP_SHADE, smoothstep(0.95, 0.7, k)).multiplyScalar(shade);
    for (const v of [a, b, cc]) { pos.push(v.x, v.y, v.z); col.push(c.r, c.g, c.b); }
  };
  for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j < NU; j++) {
    const a = rows[i][j], b = rows[i][j + 1], cc = rows[i + 1][j + 1], d = rows[i + 1][j];
    if ((i + j) % 2) { tri(a, b, cc, i * 31 + j, j); tri(a, cc, d, i * 31 + j + 9, j); } else { tri(a, b, d, i * 31 + j, j); tri(b, cc, d, i * 31 + j + 9, j); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  bakeSun(g, 0.8);
  // 冰透光：冷色自发光，背光的冰崖也是浅蓝的，不是深蓝的
  const mat = dawnLight(patchMaterial(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide, emissive: '#8fb6dc', emissiveIntensity: 0.4 })));
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'glacier';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
