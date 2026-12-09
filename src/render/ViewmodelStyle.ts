/**
 * 第一人称枪模的《枪火重生》式描边（2026-11-28，用户给的实机截图：枪和手都包着一圈粗黑轮廓线）。
 *
 * 做法是背面外扩描边（inverted hull）：给每个实体网格挂一个共享几何体的子网格，只画背面，顶点沿「平滑法线」往外推。
 * 推的距离按到相机的距离缩放（视空间 −z），所以屏幕上的线宽大致恒定，不随枪离镜头远近变粗变细。
 * 低多边形枪模是硬边（顶点按面拆开、法线不连续），直接沿原法线推会在棱上裂开；这里另做一份按位置焊接、
 * 重算平滑法线的外壳几何体（按源几何体缓存，实例之间共享，随源几何体一起常驻，不单独释放）。
 *
 * 跳过：半透明 / 叠加混合的件（枪口火焰、灯纱）和不受光的发光件（MeshBasicMaterial，元素能量槽、稀有度灯条）——
 * 截图里轮廓线只沿实体剪影走，发光件不描。
 * 蒙皮网格（原版枪的骨骼动画）先不描：外扩用的是未蒙皮的法线，骨骼一转就偏。
 */
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** 线色：深褐近黑（截图里的轮廓不是纯黑） */
export const OUTLINE_COLOR = 0x17110e;
/**
 * 外推距离 = 到相机的距离 × 这个系数。视角 60° 下屏幕高 ≈ 1.155 × 距离，所以 1080p 上约 0.0036 / 1.155 × 1080 ≈ 3.4 像素，
 * 和截图（1080p 下 3 像素上下）一致
 */
export const OUTLINE_WIDTH = 0.0036;
/** 外壳子网格的名字（重复调用时用来跳过已经描过的网格） */
const HULL_NAME = 'vmstyle.outline';

const hullGeometries = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();
let hullMaterial: THREE.MeshBasicMaterial | null = null;

/** 外壳几何体：只留位置，按位置焊接后重算平滑法线（同一位置的顶点共享一条法线，外推时棱上不裂） */
export function hullGeometry(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const cached = hullGeometries.get(src);
  if (cached) return cached;
  const pos = new THREE.BufferGeometry();
  pos.setAttribute('position', src.getAttribute('position'));
  if (src.index) pos.setIndex(src.index);
  const welded = mergeVertices(pos, 1e-4);
  welded.computeVertexNormals();
  welded.computeBoundingSphere();
  hullGeometries.set(src, welded);
  return welded;
}

function outlineMaterial(): THREE.MeshBasicMaterial {
  if (hullMaterial) return hullMaterial;
  const m = new THREE.MeshBasicMaterial({ color: OUTLINE_COLOR, side: THREE.BackSide, toneMapped: false, fog: false });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uOutline = { value: OUTLINE_WIDTH };
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'uniform float uOutline;\nvoid main() {')
      .replace('#include <project_vertex>', [
        '#include <project_vertex>',
        'vec3 vmOutlineN = normalize( normalMatrix * normal );',
        'mvPosition.xyz += vmOutlineN * ( -mvPosition.z ) * uOutline;',
        'gl_Position = projectionMatrix * mvPosition;',
      ].join('\n'));
  };
  m.customProgramCacheKey = () => 'vmstyle-outline';
  hullMaterial = m;
  return m;
}

/**
 * 这个网格要不要描：实体、受光、不透明、不是蒙皮、不是外壳本身；网格自己标了 userData.noOutline 的不描
 * （玉蝉的翅脉：一两毫米粗的细脉，屏幕上恒定 3 像素的轮廓线比脉本身还粗，整片翅膀会描成一张黑网）
 */
export function wantsOutline(mesh: THREE.Mesh): boolean {
  if (!mesh.isMesh || mesh.name === HULL_NAME || (mesh as THREE.SkinnedMesh).isSkinnedMesh || mesh.userData.noOutline) return false;
  const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  return mats.every((m) => !!m && !m.transparent && m.blending === THREE.NormalBlending && !(m as THREE.MeshBasicMaterial).isMeshBasicMaterial);
}

/**
 * 给 root 下所有该描的网格挂上外壳子网格（已经挂过的跳过）。外壳跟着源网格的显隐、变换和动画走（它是源网格的子节点）。
 * 返回新挂的个数。外壳几何体与材质都是共享的，移除模型时不要 dispose
 */
export function addOutlines(root: THREE.Object3D): number {
  const targets: THREE.Mesh[] = [];
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (wantsOutline(mesh) && !mesh.children.some((c) => c.name === HULL_NAME)) targets.push(mesh);
  });
  for (const mesh of targets) {
    const hull = new THREE.Mesh(hullGeometry(mesh.geometry), outlineMaterial());
    hull.name = HULL_NAME;
    hull.castShadow = false;
    hull.receiveShadow = false;
    hull.frustumCulled = mesh.frustumCulled;
    hull.renderOrder = mesh.renderOrder;
    mesh.add(hull);
  }
  return targets.length;
}

/** 网址 `?vmstyle=1`：所有武器的第一人称都描边（看效果用；正式只给按新画风做的枪开） */
export const VMSTYLE_ALL = typeof location !== 'undefined' && new URLSearchParams(location.search).get('vmstyle') === '1';

/** 按新画风（《枪火重生》式描边）做的枪（weapons/styled 里有独立模型的） */
export const VMSTYLE_WEAPONS: ReadonlySet<string> = new Set<string>(['flamer', 'arcchain', 'glaive', 'smg', 'revolver']);

export function viewmodelStyled(defId: string): boolean {
  return VMSTYLE_ALL || VMSTYLE_WEAPONS.has(defId);
}
