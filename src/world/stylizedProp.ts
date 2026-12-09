import * as THREE from 'three';
import { createStylizedLit } from './UnityStylizedLit';

/**
 * 读一个程序化 / 管线发布的场景件（public/assets/props/<id>.glb，Draco），材质照编译出来的场景件那样换成风格化材质：
 * PBR 参数反推（底色读 _BaseColor；有法线贴图的按金属 1、粗糙度折算），glow 给了就把底色图当自发光图、乘这个颜色。
 * 同一个 id 只读一次（返回共享的模板，用的时候 clone）；读不到返回 null，调用方留用程序化占位。
 * 用的地方：第一章地窟的鎏金瓮 / 长明灯（rooms/runtime.ts）、盐湖首领场的盐柱和烛龙的湖心石柱（enemies/bosses）。
 */
export interface StylizedPropOptions {
  /** 关卡的环境光 / 主光（缺省沿用当前关卡已经设好的） */
  environment?: Parameters<typeof createStylizedLit>[1];
  glow?: readonly [number, number, number] | null;
}

const cache = new Map<string, Promise<THREE.Object3D | null>>();

export function loadStylizedProp(id: string, opts: StylizedPropOptions = {}): Promise<THREE.Object3D | null> {
  const cached = cache.get(id);
  if (cached) return cached;
  const p = (async (): Promise<THREE.Object3D | null> => {
    const [{ GLTFLoader }, { DRACOLoader }] = await Promise.all([
      import('three/examples/jsm/loaders/GLTFLoader.js'),
      import('three/examples/jsm/loaders/DRACOLoader.js'),
    ]);
    const draco = new DRACOLoader();
    try {
      const gltf = await new GLTFLoader().setDRACOLoader(draco).loadAsync(`${import.meta.env.BASE_URL}assets/props/${id}.glb`);
      gltf.scene.traverse(o => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = mesh.receiveShadow = true;
        const m = mesh.material as THREE.MeshStandardMaterial;
        const proxy = m.clone(), srgb = m.color.clone().convertLinearToSRGB();
        if (opts.glow) proxy.emissiveMap = m.map;
        proxy.userData = {
          unityFloats: m.normalMap ? { _Metallic: 1, _Roughness: Math.min(1, m.roughness / 0.86) } : { _Metallic: m.metalness, _Roughness: m.roughness },
          unityColors: { _BaseColor: [srgb.r, srgb.g, srgb.b, 1], ...(opts.glow ? { _EmissionColor: [opts.glow[0], opts.glow[1], opts.glow[2], 1] } : {}) },
        };
        mesh.material = createStylizedLit(proxy, opts.environment);
      });
      return gltf.scene;
    } catch (e) {
      console.warn(`[props] ${id} 载入失败，留用程序化占位`, e);
      return null;
    } finally {
      draco.dispose();
    }
  })();
  cache.set(id, p);
  return p;
}
