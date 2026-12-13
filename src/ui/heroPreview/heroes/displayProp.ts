import * as THREE from 'three';
import { disposeStyled } from '../../../weapons/styled/styledKit';
import { buildGunModel } from '../../../weapons/WeaponModels';
import { getWeaponDef } from '../../../weapons/WeaponDefs';

/**
 * 展示模型的挂点在手上。移除第一人称视角独有的构图偏移，保留模型子树的美术缩放。
 * 只改新建的根节点，战斗用实例和共享模板不受影响。
 */
export function buildDisplayProp(id: string) {
  const def = getWeaponDef(id);
  const instance = buildGunModel(def.id, 0, def.element);
  const prop = instance.root;
  prop.position.set(0, 0, 0);
  prop.quaternion.identity();
  return Object.assign(prop, { releasePreview: () => disposeStyled(instance) });
}

/** 舞台光照和第一人称手持层不同。预览副本保留原来的图案、透明件和发光，改由场景灯光塑形。 */
export function cloneDisplayMaterial(m: THREE.Material): THREE.Material {
  if (!(m instanceof THREE.MeshToonMaterial) || m.transparent) return m.clone();
  const metal = /gold|bronze|copper|iron|vein/i.test(m.name);
  const jade = /jade|band/i.test(m.name);
  const color = m.color.clone();
  if (jade) color.lerp(new THREE.Color(.05, .16, .12), .19);
  return new THREE.MeshStandardMaterial({
    name: m.name, map: m.map, color, vertexColors: m.vertexColors, side: m.side,
    emissive: m.emissive, emissiveMap: m.emissiveMap, emissiveIntensity: Math.min(.65, m.emissiveIntensity),
    normalMap: m.normalMap, alphaTest: m.alphaTest, alphaMap: m.alphaMap,
    metalness: metal ? .65 : jade ? .17 : .15,
    roughness: metal ? .32 : jade ? .31 : .56, envMapIntensity: .77,
  });
}
