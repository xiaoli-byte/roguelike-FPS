/**
 * 后三章场景重做 v4 的实机样片（docs/level-design/scenes-v4/feasibility.md「先做样片」）共用的接口。
 * 一张样片 = 一个模块：先给光（检视页按它建渲染器、出图后期、雾），再按检视页给的家当（场景、镜头、主光、半球光、雾）搭出场景。
 * 检视页 src/dev/sampleLab.ts（sample-lab.html?map=<图>）管渲染、行走、机位、截图；登记在 ./index.ts。
 */
import type * as THREE from 'three';
import type { HeightGrid } from '../plateau/grid';
import type { CollisionWorld } from '../plateau/walker';

/** 一张样片的光（照第四章进游戏那一层的组装：半球光 + 一盏投影的主光 + 出图后期） */
export interface SampleLight {
  /** 指向太阳的方向 */
  sunDir: THREE.Vector3;
  sun: string;
  sunIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  /** 一盏不投影的补光（有来源才挂：4-A 是镜面水反上去的光）；方向 = 光射过去的方向 */
  bounce?: { color: string; intensity: number; dir: [number, number, number] };
  /** 地平线 / 雾色、雾的远近 */
  horizon: string;
  fog: { near: number; far: number };
  /** 出图曝光（FilmPost 的 exposure；第四章缺省 1） */
  exposure: number;
  /** 阴影盒半宽（m，缺省 170） */
  shadowReach?: number;
  /** 主光投不投影（缺省投）：整块可玩区都在大东西的影子里的图（2-1 谷底在浪的影子里）不投，省掉一整遍阴影贴图 */
  castShadow?: boolean;
}

export interface SampleView {
  id: string;
  name: string;
  pos: [number, number, number];
  look: [number, number, number];
  /** true = 站在地上（pos 的 y 不看）；false = 飞在 pos */
  walk: boolean;
  /** 竖直视角（度，缺省 72） */
  fov?: number;
}

/** 截图：view = 机位，after = 停好以后再推几秒，post = 出图后期（缺省开），at = 交给场景的时刻（4-A：倒数停在第几秒） */
export interface SampleShot {
  name: string;
  view: string;
  after: number;
  post?: boolean;
  at?: number;
}

/** 检视页面板上的一个开关 */
export interface SampleOption {
  id: string;
  label: string;
  value: boolean;
  set(on: boolean): void;
}

/** 检视页交给样片的家当 */
export interface SampleRig {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  fog: THREE.Fog;
  /** 平面反射贴图的尺寸（画布的一半） */
  reflectSize(): [number, number];
}

export interface Sample {
  id: string;
  title: string;
  /** 一句话：这张样片验证什么 */
  subtitle: string;
  /** 全部可见的东西（不含天空：天空跟着镜头走，检视页每帧挪它） */
  group: THREE.Object3D;
  sky: THREE.Mesh;
  terrain: HeightGrid;
  world: CollisionWorld;
  /** 可玩区的有符号距离（区内为负） */
  bound(x: number, z: number): number;
  views: SampleView[];
  shots: SampleShot[];
  options?: SampleOption[];
  /** 每帧，镜头摆好之后（rig.camera 已经在眼位） */
  update(dt: number, time: number): void;
  /** 截图前：把场景停在 shot.at 那一刻 */
  prepareShot?(shot: SampleShot): void;
  /** 画布尺寸变了（反射贴图跟着变） */
  resize?(): void;
  /** 左上角的一行状态 */
  hud?(): string;
  stats: { meshes: number; triangles: number };
}

export interface SampleModule {
  light: SampleLight;
  build(rig: SampleRig): Sample;
}

/** 数一棵场景树里的网格和三角形（实例化的按实例数乘） */
export function meshStats(root: THREE.Object3D): { meshes: number; triangles: number } {
  let meshes = 0, triangles = 0;
  root.traverse(o => {
    const m = o as THREE.Mesh & { isInstancedMesh?: boolean; count?: number };
    if (!m.isMesh) return;
    meshes++;
    const g = m.geometry;
    const tris = (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    triangles += tris * (m.isInstancedMesh ? m.count ?? 1 : 1);
  });
  return { meshes, triangles: Math.round(triangles) };
}
