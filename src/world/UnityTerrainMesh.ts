import * as THREE from 'three';
import { unityHeights, type UnityHeightfield } from './UnityLevelLibrary';

/**
 * 地形网格的「细节范围」（世界 x / z）：范围内外扩 DETAIL_MARGIN 米照高度场原样每个采样点一个顶点；
 * 再往外 MID_BAND 米内放稀到 1 米一点，更远 2 米一点；贴着高度场边缘 EDGE_KEEP 米也照原样（外圈地形环压在这一圈底下遮缝）。
 * 按行、按列挑点（张量积网格）：整张仍是规则网格，疏密交界没有 T 形接缝、不会裂。
 *
 * 2026-12-09 发布检查：1-4 的高度场 1025² 个点（0.5 m 一格、512 × 495 m，210 万三角形），可玩范围只有 181 × 179 m，
 * 八成多的顶点花在走不到、离得远的沙山上；地形是全场三分之二的三角形，核显上顶点这一项每帧好几毫秒。
 * 范围里不动：草、石子、摆件按真实高度场摆，网格一削它们会浮空或陷进去。
 */
export interface TerrainDetail {
  min: readonly [number, number];
  max: readonly [number, number];
}

const DETAIL_MARGIN = 24;
const MID_BAND = 60;
const EDGE_KEEP = 3;

/** 一条轴上留哪些采样点（序号递增，首尾必留） */
export function terrainAxisSamples(count: number, origin: number, step: number, lo: number, hi: number): number[] {
  const out: number[] = [];
  let last = -Infinity;
  for (let i = 0; i < count; i++) {
    const w = origin + i * step;
    const outside = Math.max(lo - w, w - hi, 0);
    const edge = Math.min(i, count - 1 - i) * step;
    const spacing = outside <= DETAIL_MARGIN || edge <= EDGE_KEEP ? step : outside <= DETAIL_MARGIN + MID_BAND ? 1 : 2;
    const every = Math.max(1, Math.round(spacing / step));
    if (i === 0 || i === count - 1 || i - last >= every) {
      out.push(i);
      last = i;
    }
  }
  return out;
}

export function createUnityTerrainMesh(field: UnityHeightfield, source: THREE.Object3D, detail?: TerrainDetail): THREE.Mesh {
  const resolution = field.resolution;
  const heights = unityHeights(field);
  const all = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
  const xs = detail ? terrainAxisSamples(resolution, field.origin[0], field.scale[0], detail.min[0], detail.max[0]) : all(resolution);
  const zs = detail ? terrainAxisSamples(resolution, field.origin[2], field.scale[2], detail.min[1], detail.max[1]) : all(resolution);
  const nx = xs.length, nz = zs.length;
  const positions = new Float32Array(nx * nz * 3);
  const uv = new Float32Array(nx * nz * 2);
  for (let j = 0; j < nz; j++) {
    const z = zs[j];
    for (let i = 0; i < nx; i++) {
      const x = xs[i];
      const src = z * resolution + x, index = j * nx + i;
      positions[index * 3] = field.origin[0] + x * field.scale[0];
      positions[index * 3 + 1] = field.origin[1] + heights[src] * field.scale[1];
      positions[index * 3 + 2] = field.origin[2] + z * field.scale[2];
      uv[index * 2] = x / (resolution - 1);
      uv[index * 2 + 1] = 1 - z / (resolution - 1);
    }
  }
  const indices = new Uint32Array((nx - 1) * (nz - 1) * 6);
  let cursor = 0;
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      indices[cursor++] = a;
      indices[cursor++] = c;
      indices[cursor++] = b;
      indices[cursor++] = b;
      indices[cursor++] = c;
      indices[cursor++] = d;
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  let material: THREE.Material | THREE.Material[] = new THREE.MeshStandardMaterial();
  source.traverse(object => {
    if (object instanceof THREE.Mesh) material = object.material;
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Terrain_Heightfield';
  return mesh;
}
