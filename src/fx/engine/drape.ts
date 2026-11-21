/**
 * 贴地网格：网页没有现成的场景深度图做 Unity 那种投影盒投射（预警 / 地面贴花），改成按投影盒铺一张网格，
 * 每个顶点落到那一点的地面上（坡面、台阶跟着起伏）；局部坐标作为顶点属性 aQ 传给片元着色器（= 投影盒空间的贴图坐标）。
 */
import * as THREE from 'three';

/** (x, z) 处 refY 附近能站上去的表面高度（没有返回 NaN） */
export type SurfaceFn = (x: number, z: number, refY: number) => number;

const _right = new THREE.Vector3();
const _fwd = new THREE.Vector3();

/**
 * 在 geo 上铺 sx × sz 米的网格（盒心 center、朝向 yaw 弧度：前 = (sin, 0, cos)、右 = (cos, 0, −sin)），
 * aQ = 盒内局部坐标（x 右、y 前）减去 origin。顶点高度 = 地面 + lift；悬空 / 掉进深坑的点贴着中心高度画（不把网格拉成墙）。
 */
export function drapeGrid(geo: THREE.BufferGeometry, center: THREE.Vector3, yaw: number, sx: number, sz: number, ox: number, oz: number,
  surface: SurfaceFn, lift: number, maxCells = 48): void {
  _fwd.set(Math.sin(yaw), 0, Math.cos(yaw));
  _right.set(Math.cos(yaw), 0, -Math.sin(yaw));
  const cell = Math.max(0.45, Math.max(sx, sz) / 40);
  const nx = Math.min(maxCells, Math.max(2, Math.ceil(sx / cell)));
  const nz = Math.min(maxCells, Math.max(2, Math.ceil(sz / cell)));
  const count = (nx + 1) * (nz + 1);
  let pos = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
  let q = geo.getAttribute('aQ') as THREE.BufferAttribute | undefined;
  if (!pos || !q || pos.count !== count || geo.userData.nx !== nx) {
    pos = new THREE.BufferAttribute(new Float32Array(count * 3), 3);
    q = new THREE.BufferAttribute(new Float32Array(count * 2), 2);
    geo.setAttribute('position', pos);
    geo.setAttribute('aQ', q);
    const idx: number[] = [];
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i, b = a + 1, c = a + nx + 1, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    geo.setIndex(idx);
    geo.userData.nx = nx;
  }
  const P = pos.array as Float32Array, Q = q.array as Float32Array;
  const c0 = surface(center.x, center.z, center.y);
  const g0 = Number.isFinite(c0) ? c0 : center.y;
  const reach = 0.7 * Math.max(sx, sz) * 0.5 + 0.6;
  for (let j = 0; j <= nz; j++) {
    const lz = (j / nz - 0.5) * sz;
    for (let i = 0; i <= nx; i++) {
      const lx = (i / nx - 0.5) * sx;
      const x = center.x + _right.x * lx + _fwd.x * lz;
      const z = center.z + _right.z * lx + _fwd.z * lz;
      let y = surface(x, z, g0);
      if (!Number.isFinite(y) || Math.abs(y - g0) > reach) y = g0;
      const k = j * (nx + 1) + i;
      P[k * 3] = x;
      P[k * 3 + 1] = y + lift;
      P[k * 3 + 2] = z;
      Q[k * 2] = lx - ox;
      Q[k * 2 + 1] = lz - oz;
    }
  }
  pos.needsUpdate = true;
  q.needsUpdate = true;
  geo.computeBoundingSphere();
}
