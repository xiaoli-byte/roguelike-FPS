/**
 * 关卡布局 → 碰撞世界：把布局里的碰撞盒（场景文档的盒碰撞体、网格碰撞体的包围盒代理）写进碰撞世界。
 * 没有高度场的图，地面是一整块大盒子，顶面 y = floorY；有高度场的图，地面由高度场负责。
 */
import * as THREE from 'three';
import type { CollisionWorld } from './Collision';
import type { LevelLayout } from './LevelTypes';

export function addCollision(world: CollisionWorld, L: LevelLayout): void {
  const pad = L.wallThickness + 12;
  if (!L.unityHeightfield) world.addBox(L.minX - pad, L.floorY - 4, L.minZ - pad, L.maxX + pad, L.floorY, L.maxZ + pad, 'floor');
  for (const b of L.boxes) {
    if (b.obb) world.addObb(new THREE.Vector3().fromArray(b.obb.center), new THREE.Vector3().fromArray(b.obb.size), new THREE.Quaternion().fromArray(b.obb.rotation), b.tag, b.noRaycast);
    else world.addBox(b.minX, b.minY, b.minZ, b.maxX, b.maxY, b.maxZ, b.tag, b.noRaycast);
  }
}
