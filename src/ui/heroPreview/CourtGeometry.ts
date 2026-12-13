import * as THREE from 'three';

export type Paint = THREE.Color | number;
export const TAU = Math.PI * 2;
export const point = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** 固定布局，不影响游戏内的随机序列。 */
export function variation(seed: number): () => number {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

/** 亭台、群山与树冠的分面几何。按层合并，几千块瓦也只提交一次绘制。 */
export class CourtGeometry {
  private xyz: number[] = [];
  private rgb: number[] = [];
  private temp = new THREE.Color();

  private vertex(v: THREE.Vector3, paint: Paint, shade: number): void {
    this.xyz.push(v.x, v.y, v.z);
    const c = typeof paint === 'number' ? this.temp.setHex(paint) : paint;
    this.rgb.push(c.r * shade, c.g * shade, c.b * shade);
  }

  face(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3,
    base: Paint, top: Paint = base, shade = 1): void {
    this.vertex(a, base, shade);
    this.vertex(b, base, shade);
    this.vertex(c, top, shade);
    this.vertex(c, top, shade);
    this.vertex(d, top, shade);
    this.vertex(a, base, shade);
  }

  /** 沿任意轴收分的梁、柱、塔刹与树枝。侧面沿圆周明暗变化。 */
  beam(a: THREE.Vector3, b: THREE.Vector3, r0: number, r1: number, paint: Paint, n = 6, crown: Paint = paint): void {
    const dir = b.clone().sub(a).normalize();
    const u = (Math.abs(dir.y) > .92 ? point(1, 0, 0) : point(0, 1, 0)).cross(dir).normalize();
    const v = dir.clone().cross(u);
    const start = a.clone().addScaledVector(u, r0);
    const end = b.clone().addScaledVector(u, r1);
    const radial = new THREE.Vector3();
    const lower = new THREE.Vector3(), upper = new THREE.Vector3();
    for (let i = 1; i <= n; i++) {
      const angle = i * TAU / n;
      radial.copy(u).multiplyScalar(Math.cos(angle)).addScaledVector(v, Math.sin(angle));
      lower.copy(a).addScaledVector(radial, r0);
      upper.copy(b).addScaledVector(radial, r1);
      this.face(start, lower, upper, end, paint, crown, .85 + .22 * radial.y + .23 * radial.x);
      start.copy(lower);
      end.copy(upper);
    }
  }

  box(x: number, y: number, z: number, w: number, h: number, d: number, color: Paint, top: Paint = color): void {
    const ring = (v: number) => [
      point(x - w / 2, v, z + d / 2), point(x + w / 2, v, z + d / 2),
      point(x + w / 2, v, z - d / 2), point(x - w / 2, v, z - d / 2),
    ];
    const a = ring(y - h / 2), b = ring(y + h / 2);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.face(a[i], a[j], b[j], b[i], color, top, [.77, 1, .7, .52][i]);
    }
    this.face(b[0], b[1], b[2], b[3], top, top, 1.27);
    this.face(a[3], a[2], a[1], a[0], color, color, .42);
  }

  mesh(name: string): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.xyz, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.rgb, 3));
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      vertexColors: true, side: THREE.DoubleSide, toneMapped: false,
    }));
    mesh.name = name;
    return mesh;
  }
}
