/**
 * 干涸的月牙泉 = 盐湖（第一章关底抽到蜃的时候，docs/ch1-elites-bosses.md「首领 · 蜃」）：泉床上铺一层龟裂的盐壳、零星几簇盐晶。
 * 按月牙泉各段水的范围撒（StageWaterBody：中心、尺寸、朝向、底面高），只铺在地面贴近泉床底的地方（坡上不铺）。
 * 两个 InstancedMesh：盐壳是一片片六边形薄片（中间白、边上发灰，像一块块龟裂的盐板），盐晶是拉长的八面体。不挡路、不挡子弹。
 */
import * as THREE from 'three';
import type { GameContext } from '../../core/types';
import type { StageWaterBody } from '../../enemies/bosses/framework/StageHooks';

const _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _m = new THREE.Matrix4(), _c = new THREE.Color();

/** 正铺着的盐壳材质（烛龙闭眼天黑时把托底的自发光压下去：黑夜里只看得见发光的东西） */
const liveMats = new Set<THREE.MeshStandardMaterial>();

/** 盐壳托底自发光的倍率（1 = 平常，0 = 天黑） */
export function setSaltLakeGlow(k: number): void {
  for (const m of liveMats) m.emissiveIntensity = Math.max(0, k);
}

function plateGeometry(): THREE.BufferGeometry {
  // 六边形：中心一个点、外圈六个点；外圈略往下压、颜色发灰（龟裂的缝）
  const pos: number[] = [0, 0.02, 0], col: number[] = [1, 1, 1];
  for (let k = 0; k < 6; k++) {
    const a = k / 6 * Math.PI * 2 + 0.2;
    const r = 0.85 + 0.15 * Math.sin(k * 2.3);
    pos.push(Math.cos(a) * r, 0, Math.sin(a) * r);
    col.push(0.78, 0.76, 0.8);
  }
  const idx: number[] = [];
  for (let k = 0; k < 6; k++) idx.push(0, 1 + ((k + 1) % 6), 1 + k);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** 在泉床上铺盐壳；返回清理函数 */
export function buildSaltLake(ctx: GameContext, bodies: readonly StageWaterBody[], seed = 7): () => void {
  const springs = bodies.filter(b => b.spring);
  if (springs.length === 0) return () => {};
  let s = seed * 9301 + 49297;
  const rnd = (): number => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  const plates: THREE.Matrix4[] = [], tints: number[] = [];
  const crystals: THREE.Matrix4[] = [];
  for (const b of springs) {
    const area = Math.abs(b.scale.x * b.scale.z);
    const n = Math.min(900, Math.floor(area / 1.6));
    for (let i = 0; i < n; i++) {
      _p.set((rnd() - 0.5) * b.scale.x, 0, (rnd() - 0.5) * b.scale.z).applyQuaternion(b.quaternion).add(b.center);
      const g = ctx.world.groundHeight(_p.x, _p.z, b.bottom + 3, 0);
      if (!Number.isFinite(g) || g > b.bottom + 1.2 || g < b.bottom - 2) continue;
      const sc = 0.7 + rnd() * 1.1;
      _q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rnd() * Math.PI * 2);
      _m.compose(_s.set(_p.x, g + 0.03 + rnd() * 0.02, _p.z), _q, new THREE.Vector3(sc, 1, sc * (0.8 + rnd() * 0.4)));
      plates.push(_m.clone());
      tints.push(0.92 + rnd() * 0.08);
      if (rnd() < 0.06) {
        for (let k = 0; k < 3 + Math.floor(rnd() * 3); k++) {
          const cs = 0.12 + rnd() * 0.18;
          _q.setFromEuler(new THREE.Euler((rnd() - 0.5) * 0.9, rnd() * 6.3, (rnd() - 0.5) * 0.9));
          _m.compose(_s.set(_p.x + (rnd() - 0.5) * 0.6, g + cs * 0.8, _p.z + (rnd() - 0.5) * 0.6), _q, new THREE.Vector3(cs, cs * (1.6 + rnd()), cs));
          crystals.push(_m.clone());
        }
      }
    }
  }
  const objs: THREE.Object3D[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  if (plates.length) {
    const geo = plateGeometry();
    // 盐是白的：背光、在阴影里也偏白（加一点自发光托底，不然天光一照发青、像一摊摊积水）
    const mat = new THREE.MeshStandardMaterial({ color: 0xfffaf0, emissive: 0x5e574c, vertexColors: true, roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    liveMats.add(mat);
    const mesh = new THREE.InstancedMesh(geo, mat, plates.length);
    for (const [i, m] of plates.entries()) {
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, _c.setScalar(tints[i]));
    }
    mesh.receiveShadow = true;
    mesh.name = 'SaltLake Plates';
    ctx.stageGroup.add(mesh);
    objs.push(mesh); geos.push(geo); mats.push(mat);
  }
  if (crystals.length) {
    const geo = new THREE.OctahedronGeometry(1, 0);
    const mat = new THREE.MeshStandardMaterial({ color: 0xf6f2fa, roughness: 0.35, metalness: 0, flatShading: true });
    const mesh = new THREE.InstancedMesh(geo, mat, crystals.length);
    for (const [i, m] of crystals.entries()) mesh.setMatrixAt(i, m);
    mesh.castShadow = true;
    mesh.name = 'SaltLake Crystals';
    ctx.stageGroup.add(mesh);
    objs.push(mesh); geos.push(geo); mats.push(mat);
  }
  return () => {
    for (const o of objs) o.removeFromParent();
    for (const g of geos) g.dispose();
    for (const m of mats) {
      liveMats.delete(m as THREE.MeshStandardMaterial);
      m.dispose();
    }
  };
}
