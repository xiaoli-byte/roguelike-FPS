/**
 * 岩块类的小件特效（原先给负岳做的，负岳 2026-12-05 删了；留给以后的硬身体怪）：有棱角的岩块、岩刺的几何，带一点自发光的岩色材质，一地弹跳滚落的碎块。
 * 都是纯装饰，不带碰撞、不带伤害。
 */
import * as THREE from 'three';
import type { GameContext } from '../../core/types';

let rockGeo: THREE.BufferGeometry | null = null;
/** 一块有棱角的岩（掷的岩、岩刺的碎块共用）：二十面体按噪声挤一挤 */
export function rockGeometry(): THREE.BufferGeometry {
  if (rockGeo) return rockGeo;
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = 0.82 + 0.3 * Math.abs(Math.sin(x * 5.1 + y * 3.7) * Math.cos(z * 4.3 + x * 2.2));
    p.setXYZ(i, x * n, y * n * 0.86, z * n);
  }
  g.computeVertexNormals();
  rockGeo = g;
  return g;
}
let spikeGeo: THREE.BufferGeometry | null = null;
/** 岩刺：歪一点的五棱锥，底埋在地里 */
export function spikeGeometry(): THREE.BufferGeometry {
  if (spikeGeo) return spikeGeo;
  const g = new THREE.ConeGeometry(0.78, 3, 5, 2);
  g.translate(0, 1.5, 0);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    p.setX(i, p.getX(i) * (1 + 0.16 * Math.sin(y * 3.1 + i)) + y * 0.08);
  }
  g.computeVertexNormals();
  spikeGeo = g;
  return g;
}
// 带一点自发光：逆光 / 背阴处普通材质的岩块会黑成一坨（场景里的岩是风格化材质，暗部有抬亮）
export const rockMat = (c = 0xa85c38): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: c, roughness: 0.95, metalness: 0, flatShading: true, emissive: c, emissiveIntensity: 0.28 });

/** 一地碎岩：几块小岩弹跳、滚落，一秒半后缩没（纯装饰） */
export function spawnRubble(ctx: GameContext, at: THREE.Vector3, count: number, size: number, height = 0.4, color = 0x7a4028): void {
  const mat = rockMat(color);
  const bits: { m: THREE.Mesh; v: THREE.Vector3; life: number }[] = [];
  for (let i = 0; i < count; i++) {
    const m = new THREE.Mesh(rockGeometry(), mat);
    m.scale.setScalar(size * (0.5 + Math.random() * 0.8));
    m.position.set(at.x + (Math.random() - 0.5) * 1.6, at.y + height * Math.random() + 0.3, at.z + (Math.random() - 0.5) * 1.6);
    m.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    ctx.stageGroup.add(m);
    bits.push({ m, v: new THREE.Vector3((Math.random() - 0.5) * 9, 3 + Math.random() * 6, (Math.random() - 0.5) * 9), life: 1.3 + Math.random() * 0.8 });
  }
  ctx.tasks.add((dt) => {
    let alive = 0;
    for (const b of bits) {
      if (b.life <= 0) continue;
      b.life -= dt;
      b.v.y -= 22 * dt;
      b.m.position.addScaledVector(b.v, dt);
      const g = ctx.world.groundHeight(b.m.position.x, b.m.position.z, b.m.position.y + 1);
      const floor = (Number.isFinite(g) ? g : at.y) + b.m.scale.x * 0.5;
      if (b.m.position.y < floor) { b.m.position.y = floor; b.v.y = Math.abs(b.v.y) * 0.32; b.v.x *= 0.6; b.v.z *= 0.6; }
      b.m.rotation.x += b.v.z * dt;
      b.m.rotation.z -= b.v.x * dt;
      if (b.life < 0.4) b.m.scale.multiplyScalar(Math.max(0.01, 1 - dt * 5));
      if (b.life <= 0) b.m.removeFromParent(); else alive++;
    }
    if (alive === 0) mat.dispose();
    return alive === 0;
  });
}
