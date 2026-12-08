/**
 * 烛龙闭眼时的夜空：场景的天是一个渐变天球 + 云层（UnityEnvironment / CloudSky），太阳驱动（HanbaSunDriver.setDim）只压得暗灯光、雾色和纯色背景，
 * 压不暗天球。这里在相机周围罩一层深蓝的半透明穹顶（半径 600 m，只盖住比它远的东西——天、云、远处的沙山），再撒一层星星。
 * night = 0（白天，整个藏起来）..1（深夜）。
 */
import * as THREE from 'three';

const R = 600;

export class ZhulongNightSky {
  readonly group = new THREE.Group();
  private readonly veilMat: THREE.MeshBasicMaterial;
  private readonly starMat: THREE.PointsMaterial;
  private readonly geos: THREE.BufferGeometry[] = [];

  constructor(private readonly camera: THREE.Camera, parent: THREE.Object3D) {
    this.veilMat = new THREE.MeshBasicMaterial({ color: 0x060a1c, transparent: true, opacity: 0, side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false });
    const veilGeo = new THREE.SphereGeometry(R, 32, 16);
    // 顶点色：天顶最深，地平线一圈留一点暗青（夜空的地平线不是死黑）
    const pos = veilGeo.getAttribute('position');
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const up = Math.max(0, pos.getY(i) / R);
      const k = 1 - Math.exp(-up * 6);
      col[i * 3] = 1 + 1.6 * (1 - k);
      col[i * 3 + 1] = 1 + 2.2 * (1 - k);
      col[i * 3 + 2] = 1 + 2.0 * (1 - k);
    }
    veilGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.veilMat.vertexColors = true;
    this.geos.push(veilGeo);
    const veil = new THREE.Mesh(veilGeo, this.veilMat);
    veil.renderOrder = -800; // 云（−900）之后、其余透明物之前
    veil.frustumCulled = false;
    this.group.add(veil);
    // 星星：上半球 600 颗，越靠地平线越稀
    const n = 600, sp = new Float32Array(n * 3);
    let seed = 7;
    const rnd = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < n; i++) {
      const y = Math.sqrt(rnd()) * 0.95 + 0.05;
      const a = rnd() * Math.PI * 2, r = Math.sqrt(1 - y * y);
      sp[i * 3] = Math.cos(a) * r * (R - 5);
      sp[i * 3 + 1] = y * (R - 5);
      sp[i * 3 + 2] = Math.sin(a) * r * (R - 5);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    this.geos.push(starGeo);
    this.starMat = new THREE.PointsMaterial({ color: 0xdfe8ff, size: 1.8, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false, toneMapped: false, blending: THREE.AdditiveBlending });
    const stars = new THREE.Points(starGeo, this.starMat);
    stars.renderOrder = -799;
    stars.frustumCulled = false;
    this.group.add(stars);
    this.group.visible = false;
    parent.add(this.group);
  }

  set(night: number): void {
    const k = Math.max(0, Math.min(1, night));
    this.group.visible = k > 0.01;
    this.veilMat.opacity = 0.88 * k;
    this.starMat.opacity = Math.max(0, (k - 0.4) / 0.6);
    this.group.position.copy(this.camera.position);
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const g of this.geos) g.dispose();
    this.veilMat.dispose();
    this.starMat.dispose();
  }
}
