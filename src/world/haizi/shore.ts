/**
 * 4-4 神山海子的湖岸：低多边形碎石滩（概念图 docs/art/concepts/ch4-lowpoly/4-4_lowpoly_A_dawn.jpg 的前景）。
 *
 * 概念图 A 的湖岸是一整片大切面平涂的灰色碎石滩（一块块平面朝向略有不同，明暗差一两档），不是带细噪声贴图的平滑地面。
 * 1 m 一格的高度图开平面着色只会出一地细碎的小切面，所以单独建一圈粗网格：从湖底（水下 SHORE_R0）到冰斗壁脚（CLIFF_R0 + 6），
 * 约 5 m 一格、顶点抖开，高度取地形（碰撞照旧走高度图，这里只是画面，抬 5 cm 免得和湖底 / 碰撞面打架），逐面平涂。
 * 原地形在这一圈里不画（scene.ts 的 clipRadius）。冰斗壁脚一圈碎石上有零星积雪。
 */
import * as THREE from 'three';
import { patchMaterial } from '../plateau/materials';
import { fbm, smoothstep } from '../plateau/terrain';
import { CLIFF_R0, facetLight, sunGold } from './cliffs';
import type { HaiziTerrain } from './terrain';

/** 低多边形湖岸的内圈半径（水下，湖底从这里往里还是原地形） */
export const SHORE_R0 = 38;
const SHORE_R1 = CLIFF_R0 + 6;

const hash = (i: number, j: number): number => {
  const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

const GRAVEL = new THREE.Color('#ccc4b8'), GRAVEL_COOL = new THREE.Color('#bfbcb9'), WET = new THREE.Color('#8e8e94'), SNOW = new THREE.Color('#e3eaf6');

export function buildShore(terrain: HaiziTerrain): THREE.Mesh {
  const NR = 12, NA = 96;
  const ring = (i: number): number => SHORE_R0 + (SHORE_R1 - SHORE_R0) * (i / NR);
  const V: THREE.Vector3[][] = [];
  for (let i = 0; i <= NR; i++) {
    const row: THREE.Vector3[] = [];
    const dr = (SHORE_R1 - SHORE_R0) / NR;
    for (let j = 0; j < NA; j++) {
      const edge = i === 0 || i === NR;
      const a = ((j + (edge ? 0 : (hash(i, j) - 0.5) * 0.55)) / NA) * Math.PI * 2;
      const r = ring(i) + (edge ? 0 : (hash(j, i + 17) - 0.5) * 0.55 * dr);
      const x = Math.sin(a) * r, z = -Math.cos(a) * r;
      row.push(new THREE.Vector3(x, terrain.heightAt(x, z) + 0.05, z));
    }
    V.push(row);
  }
  const pos: number[] = [], col: number[] = [], sky: number[] = [], sun: number[] = [];
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), n = new THREE.Vector3(), c = new THREE.Color();
  const tri = (a: THREE.Vector3, b: THREE.Vector3, cc: THREE.Vector3, seed: number): void => {
    e1.subVectors(b, a); e2.subVectors(cc, a); n.crossVectors(e1, e2).normalize();
    if (n.y < 0) { const t = b; b = cc; cc = t; n.negate(); }
    const mx = (a.x + b.x + cc.x) / 3, my = (a.y + b.y + cc.y) / 3, mz = (a.z + b.z + cc.z) / 3;
    const r = Math.hypot(mx, mz);
    c.copy(GRAVEL).lerp(GRAVEL_COOL, smoothstep(0.35, 0.7, fbm(mx * 0.03, mz * 0.03, 2, 141)));
    // 水线上下一圈湿石头（水下的面看不见，颜色无所谓）
    c.lerp(WET, (1 - smoothstep(0.05, 0.6, my)) * 0.7);
    // 冰斗壁脚一圈零星积雪（平的面才挂得住）
    const snowy = smoothstep(CLIFF_R0 - 12, CLIFF_R0, r) * smoothstep(0.88, 0.97, n.y) * (hash(seed, 4) > 0.45 ? 1 : 0);
    c.lerp(SNOW, snowy * 0.9);
    c.multiplyScalar(facetLight(n) * (0.96 + hash(seed, 5) * 0.08));
    for (const v of [a, b, cc]) { pos.push(v.x, v.y, v.z); col.push(c.r, c.g, c.b); sky.push(1); sun.push(0); }
  };
  for (let i = 0; i < NR; i++) for (let j = 0; j < NA; j++) {
    const j1 = (j + 1) % NA;
    const a = V[i][j], b = V[i][j1], cc = V[i + 1][j1], d = V[i + 1][j];
    const seed = i * 131 + j;
    if ((i + j) % 2) { tri(a, b, cc, seed); tri(a, cc, d, seed + 1); } else { tri(a, b, d, seed); tri(b, cc, d, seed + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aSky', new THREE.Float32BufferAttribute(sky, 1));
  g.setAttribute('aSun', new THREE.Float32BufferAttribute(sun, 1));
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, sunGold(patchMaterial(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { sky: true })));
  mesh.name = 'shore-lowpoly';
  mesh.receiveShadow = true;
  return mesh;
}

const BOULDER_ROCK = new THREE.Color('#a2a7b6'), BOULDER_DARK = new THREE.Color('#8c92a3');

/**
 * 湖岸外圈和冰斗壁脚散的大石块（概念图 A 前景和山脚那些带雪帽的低多边形石块）：二十面体压扁、顶点抖开、底面压平，
 * 朝上的面是雪、其余是岩；挡得住人（圆柱碰撞，顶面能站），离出生点、柱子、已经摆了东西的地方远一点。
 */
export function buildBoulders(terrain: HaiziTerrain, occupied: (x: number, z: number) => boolean, avoid: [number, number, number][],
  /** 指定位置和大小（湖心岛一圈）：给了就只摆这些，不随机撒 */
  spots?: [number, number, number][]): { mesh: THREE.Mesh; colliders: { x: number; z: number; r: number; y0: number; y1: number }[] } {
  const pos: number[] = [], col: number[] = [], sky: number[] = [], sun: number[] = [];
  const colliders: { x: number; z: number; r: number; y0: number; y1: number }[] = [];
  const base = new THREE.IcosahedronGeometry(1, 0).toNonIndexed();
  const P = base.getAttribute('position') as THREE.BufferAttribute;
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), n = new THREE.Vector3(), c = new THREE.Color();
  // 同一个位置的顶点抖动要一致（不然面之间裂缝）：按顶点原坐标取哈希
  const key = (v: THREE.Vector3): number => Math.round(v.x * 100) * 7 + Math.round(v.y * 100) * 131 + Math.round(v.z * 100) * 911;
  let placed = 0;
  const tries = spots ? spots.length : 400, want = spots ? spots.length : 34;
  for (let k = 0; k < tries && placed < want; k++) {
    const a = hash(k, 51) * Math.PI * 2;
    const r = 64 + Math.pow(hash(k, 52), 0.7) * 28;
    const x = spots ? spots[k][0] : Math.sin(a) * r, z = spots ? spots[k][1] : -Math.cos(a) * r;
    if (!spots && (occupied(x, z) || avoid.some(([ax, az, ar]) => Math.hypot(x - ax, z - az) < ar))) continue;
    if (!spots && colliders.some(o => Math.hypot(o.x - x, o.z - z) < o.r + 3)) continue;
    const s = spots ? spots[k][2] : 0.7 + hash(k, 53) * 1.6;   // 0.7–2.3 m
    const sx = s * (1 + hash(k, 54) * 0.5), sy = s * (0.5 + hash(k, 55) * 0.35), sz = s * (0.8 + hash(k, 56) * 0.4);
    const yaw = hash(k, 57) * Math.PI * 2, cy = Math.cos(yaw), syw = Math.sin(yaw);
    const gy = terrain.heightAt(x, z);
    const tv = (i: number, out: THREE.Vector3): THREE.Vector3 => {
      out.fromBufferAttribute(P, i);
      const h = key(out);
      out.x *= 1 + (hash(h, k) - 0.5) * 0.35; out.z *= 1 + (hash(k, h) - 0.5) * 0.35; out.y *= 1 + (hash(h + 3, k) - 0.5) * 0.3;
      out.y = Math.max(out.y, -0.35);                         // 底面压平、埋进地里一点
      const lx = out.x * sx, lz = out.z * sz;
      return out.set(x + lx * cy - lz * syw, gy + (out.y + 0.2) * sy, z + lx * syw + lz * cy);
    };
    const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3();
    for (let i = 0; i < P.count; i += 3) {
      tv(i, A); tv(i + 1, B); tv(i + 2, C);
      e1.subVectors(B, A); e2.subVectors(C, A); n.crossVectors(e1, e2);
      if (n.lengthSq() < 1e-8) continue;
      n.normalize();
      if (n.y > 0.62) c.set('#e6edf8'); else c.copy(BOULDER_ROCK).lerp(BOULDER_DARK, hash(i, k));
      c.multiplyScalar(facetLight(n));
      for (const v of [A, B, C]) { pos.push(v.x, v.y, v.z); col.push(c.r, c.g, c.b); sky.push(n.y > 0.62 ? 1 : 0.85); sun.push(0); }
    }
    colliders.push({ x, z, r: Math.max(sx, sz) * 0.8, y0: gy - 0.5, y1: gy + sy * 0.95 });
    placed++;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aSky', new THREE.Float32BufferAttribute(sky, 1));
  g.setAttribute('aSun', new THREE.Float32BufferAttribute(sun, 1));
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, sunGold(patchMaterial(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), { sky: true })));
  mesh.name = 'shore-boulders';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return { mesh, colliders };
}
