/** 自写着色器的小工具（原来这里还有 4-1 开放盆地的溪流、海子、桑烟，已随开放大图删掉） */
import * as THREE from 'three';

/** 自写着色器不做色彩空间转换，直接输出 sRGB，所以 uniform 也给 sRGB 分量 */
export const srgb = (hex: THREE.ColorRepresentation): THREE.Vector3 => {
  const o = { r: 0, g: 0, b: 0 };
  new THREE.Color(hex).getRGB(o, THREE.SRGBColorSpace);
  return new THREE.Vector3(o.r, o.g, o.b);
};
