/**
 * 4-4 神山海子的冰舌：低多边形冰瀑（概念图 docs/art/concepts/ch4-lowpoly/4-4_lowpoly_A_dawn.jpg 左壁上那道）。
 *
 * 概念图 A 里冰舌是顺着岩台阶一级级淌下来的：每一级岩崖外面挂一道青蓝的冰崖（竖着的冰柱，一条条朝向不同的切面），
 * 台面上是一层蓝白的冰。所以冰舌直接贴着冰斗壁同一套台阶剖面建（cliffs.ts 的 profileAt）：
 * 在冰舌的方位范围里按 1° 一列取剖面，每个点往湖那边、往上各挪出冰的厚度；中线最厚，两边和上下两头收回壳里（埋进岩里看不见）。
 * 每列往外挪的量再抖一点，冰崖就是一条条竖的冰柱。
 *
 * 看得见、走不到（在可玩区外），不加碰撞。光和冰斗壁一样：逐面晨光（aSun，朝太阳又没被山脊挡住的冰面泛金）+ 冷色自发光（冰透光）。
 */
import * as THREE from 'three';
import { patchMaterial } from '../plateau/materials';
import { smoothstep } from '../plateau/terrain';
import { facetLight, profileAt, SUN, sunGold, sunOcclusion } from './cliffs';
import { GLACIER } from './spec';

const hash = (i: number, j: number): number => {
  const s = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

// 冰：台面蓝白、冰崖青蓝（亮暗两档按列交替），不是发灰的青白
const ICE_TOP = new THREE.Color('#e9f5fc'), ICE_FRONT = new THREE.Color('#8fd2f2'), ICE_DEEP = new THREE.Color('#5fb2e4');

export function buildGlacier(): THREE.Mesh {
  const G = GLACIER;
  const half = (r: number): number => G.halfWidth0 + (G.halfWidth1 - G.halfWidth0) * smoothstep(G.r0, G.r1, r);
  const span = Math.max(G.halfWidth0, G.halfWidth1) * 1.1 / G.r0;
  const step = Math.PI / 180;
  const cols: THREE.Vector3[][] = [];
  for (let a = G.bearing - span, j = 0; a <= G.bearing + span + 1e-9; a += step, j++) {
    const dx = Math.sin(a), dz = -Math.cos(a);
    const jitter = (hash(j, 3) - 0.5) * 1.6;
    cols.push(profileAt(a).map((p) => {
      // 厚度：中线最厚，两边按横向距离收；上下两头收回壳里（负 = 埋进岩里）
      const lat = Math.abs(a - G.bearing) * p.r;
      const w = 1 - (lat / half(p.r)) ** 2;
      const ends = smoothstep(G.r0 - 6, G.r0 + 4, p.r) * (1 - smoothstep(G.r1 - 12, G.r1, p.r));
      const t = w > 0 && ends > 0 ? G.thick * (0.55 + 0.45 * w) * Math.min(1, ends * 1.5) + (p.kind === 'mid' ? jitter : 0) : -1.5;
      const r = p.r - t * 0.7, y = p.y + t * (p.kind === 'tread' || p.kind === 'top' ? 1 : 0.35);
      return new THREE.Vector3(dx * r, y, dz * r);
    }));
  }
  const pos: number[] = [], col: number[] = [], sun: number[] = [];
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), n = new THREE.Vector3(), mid = new THREE.Vector3(), c = new THREE.Color();
  const tri = (a: THREE.Vector3, b: THREE.Vector3, cc: THREE.Vector3, seed: number): void => {
    e1.subVectors(b, a); e2.subVectors(cc, a); n.crossVectors(e1, e2);
    if (n.lengthSq() < 1e-6) return;
    n.normalize();
    if (n.y < 0) { const t = b; b = cc; cc = t; n.negate(); }
    if (n.y > 0.55) c.copy(ICE_TOP);
    else c.copy(ICE_FRONT).lerp(ICE_DEEP, hash(seed, 9) > 0.55 ? 0.8 : 0.15);
    c.multiplyScalar(facetLight(n));
    mid.copy(a).add(b).add(cc).multiplyScalar(1 / 3);
    const facing = Math.max(0, n.dot(SUN)) * 0.8;
    for (const v of [a, b, cc]) { pos.push(v.x, v.y, v.z); col.push(c.r, c.g, c.b); sun.push(facing && sunOcclusion(v) * facing); }
  };
  for (let j = 0; j + 1 < cols.length; j++) {
    const A = cols[j], B = cols[j + 1];
    for (let i = 0; i + 1 < A.length; i++) {
      const seed = j * 97 + i;
      if ((i + j) % 2) { tri(A[i], B[i], B[i + 1], seed); tri(A[i], B[i + 1], A[i + 1], seed); }
      else { tri(A[i], B[i], A[i + 1], seed); tri(B[i], B[i + 1], A[i + 1], seed + 1); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aSun', new THREE.Float32BufferAttribute(sun, 1));
  g.computeVertexNormals();
  // 冰透光：冷色自发光，背光的冰崖也是亮青色，不是深蓝的
  const mat = sunGold(patchMaterial(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide, emissive: '#6fb6e6', emissiveIntensity: 0.35 })));
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'glacier';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
