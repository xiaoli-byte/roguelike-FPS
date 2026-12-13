/** 风珠的虎相和风环只做表现，和普通范围伤害同帧触发。 */
import * as THREE from 'three';
import { ORDER_FLASH } from '../shared';
import type { GunFx, GunFxKit } from './kit';

const LIFE = 0.52;

/** 用一组左右对称的笔画勾出额纹、耳、眼、须垫和剑齿。镂空的区域仍能看到场景。 */
function tigerPrint(): THREE.BufferGeometry {
  const pos: number[] = [];
  const stroke = (...points: [number, number][]) => {
    const path = points.map(([x, y]) => new THREE.Vector2(x, y));
    for (const tri of THREE.ShapeUtils.triangulateShape(path, [])) {
      for (const side of [-1, 1]) for (const i of tri) pos.push(side * path[i].x / 100, path[i].y / 100, 0);
    }
  };
  stroke([0, 62], [27, 59], [6, 53], [5, 49], [19, 47], [5, 42], [4, 36], [12, 34], [0, 26]);
  stroke([0, 71], [45, 63], [67, 82], [83, 72], [75, 41], [98, 32], [78, 31], [61, 54], [0, 66]);
  stroke([8, 15], [34, 41], [71, 43], [43, 36], [27, 23], [49, 30], [37, 16], [22, 11]);
  stroke([58, 19], [94, 25], [71, 6], [98, 9], [60, -20], [72, -28], [39, -47], [50, -18], [37, -2]);
  stroke([0, 6], [14, 5], [0, -7]);
  stroke([3, -10], [17, -2], [35, -6], [42, -15], [20, -11], [8, -18]);
  stroke([21, -16], [35, -20], [30, -45], [17, -65], [21, -40]);
  stroke([0, -73], [20, -72], [44, -55], [24, -82], [0, -86]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return geometry;
}

/** 半径与伤害范围共用，末端逐渐收尖的断环。 */
function gust(): THREE.BufferGeometry {
  const p: number[] = [];
  for (let i = 0; i < 3; i++) {
    const point = (t: number, inner: boolean) => {
      const a = Math.PI * 2 * (i + t * 0.94) / 3;
      const r = 1 - (inner ? 0.063 * Math.sin(t * Math.PI) : 0);
      p.push(Math.cos(a) * r, Math.sin(a) * r, 0.04 * Math.sin(t * Math.PI));
    };
    for (let j = 0; j < 20; j++) {
      const a = j / 20, b = (j + 1) / 20;
      point(a, false); point(a, true); point(b, true);
      point(a, false); point(b, true); point(b, false);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  return g;
}

function flash(g: THREE.BufferGeometry, name: string) {
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true,
    toneMapped: false, fog: false, blending: THREE.AdditiveBlending,
  }));
  m.name = name;
  m.renderOrder = ORDER_FLASH;
  m.visible = false;
  m.onBeforeRender = (_r, _s, camera) => {
    const dist = camera.position.distanceTo(m.position);
    m.material.opacity = m.userData.alpha * Math.min(1, dist / 4);
    if (name === 'fx.baihuMask') {
      m.quaternion.copy(camera.quaternion);
      m.updateMatrixWorld();
    }
  };
  return m;
}

export class BaihuFx implements GunFx {
  private readonly slots;
  private next = 0;

  constructor(kit: GunFxKit) {
    const emblem = tigerPrint(), arc = gust();
    this.slots = Array.from({ length: 4 }, () => {
      const mask = flash(emblem, 'fx.baihuMask'), wave = flash(arc, 'fx.baihuWind');
      wave.rotation.order = 'YXZ';
      kit.root.add(mask, wave);
      return { mask, wave, age: LIFE, radius: 0, y: 0 };
    });
  }

  burst(center: THREE.Vector3, radius: number, color: number): void {
    const slot = this.slots[this.next];
    this.next = (this.next + 1) % this.slots.length;
    slot.age = 0;
    slot.radius = radius;
    slot.y = center.y;
    slot.mask.material.color.setHex(0xffedb3);
    slot.wave.material.color.setHex(color);
    for (const m of [slot.mask, slot.wave]) {
      m.position.copy(center);
      m.visible = true;
      m.userData.alpha = 0;
    }
  }

  update(dt: number): void {
    for (const s of this.slots) {
      if (s.age >= LIFE) continue;
      s.age += dt;
      const t = Math.min(1, s.age / LIFE);
      const w = Math.min(1, t * 1.35);
      const { mask, wave } = s;
      wave.visible = w < 1;
      wave.rotation.set(-1.42, 5 * w, 0);
      wave.scale.setScalar(s.radius * (1 - (1 - w) ** 3));
      wave.userData.alpha = (1 - w * w) * 0.96;
      // 稍迟浮出，让开爆心最亮的一拍。
      mask.visible = t > 0.12 && t < 1;
      mask.position.y = s.y + s.radius * (0.22 + 0.4 * t);
      mask.scale.setScalar(Math.min(2.2, s.radius * 0.42) * (0.78 + 0.35 * t));
      mask.userData.alpha = Math.max(0, Math.min(1, (t - 0.12) * 6)) * (1 - t * t);
    }
  }

  clear(): void {
    for (const s of this.slots) {
      s.age = LIFE;
      s.mask.visible = s.wave.visible = false;
    }
  }
}
