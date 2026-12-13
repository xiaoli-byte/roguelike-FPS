import * as THREE from 'three';
import { CourtGeometry, point, TAU, variation } from './CourtGeometry';

const BARK = 0x362331;

/** 两株临崖的秋枫。枝条逐节变细，树冠由有体积的叶团和散叶组成。 */
export function mapleGrove(): THREE.Mesh {
  const g = new CourtGeometry();
  const random = variation(9904);

  function crown(c: THREE.Vector3, radius: number) {
    const leaf = new THREE.Color(0x9f2220).lerp(new THREE.Color(0xee5423), random());
    const gold = leaf.clone().lerp(new THREE.Color(0xffb443), .34);
    const dark = leaf.clone().lerp(new THREE.Color(0x49112a), .78);
    const tips = Array.from({ length: 10 }, (_, j) => {
      const a = j * TAU / 10, r = radius * (.55 + .6 * random());
      return c.clone().add(point(r * Math.cos(a), radius * (random() * .26 - .13), r * Math.sin(a)));
    });
    const top = c.clone().add(point(0, radius * .39, 0));
    const under = c.clone().add(point(0, -radius * .3, 0));
    for (let i = 0; i < tips.length; i++) {
      const a = tips[i], b = tips[(i + 1) % tips.length];
      g.face(under, under, a, b, dark, leaf);
      g.face(a, b, top, top, leaf, gold, .73 + random() * .4);
    }
    for (let i = 0; i < 115; i++) {
      const a = TAU * random(), r = radius * (.45 + random() * .87);
      const v = c.clone().add(point(Math.sin(a) * r, (random() - .5) * .62 * radius, Math.cos(a) * r));
      const t = random() * TAU, len = radius * (.056 + .152 * random());
      const dx = Math.cos(t) * len, dy = Math.sin(t) * len;
      const u = v.clone().add(point(dx, dy, len * .5));
      const left = v.clone().add(point(dx * .6 - dy * .39, dy * .6 + dx * .39, .03));
      const right = v.clone().add(point(dx * .6 + dy * .39, dy * .6 - dx * .39, -.03));
      g.face(v, left, u, right, leaf, random() > .48 ? gold : dark);
    }
  }
  for (const s of [-1, 1]) {
    const p = (x: number, y: number, z: number) => point(s * x, y, z);
    const trunk = [p(2.98, -1.7, -4.72), p(3.18, .72, -4.21), p(2.85, 1.65, -4.4), p(3.3, 2.52, -4.45), p(2.49, 3.41, -4.03)];
    for (const node of trunk) node.add(p(s < 0 ? .94 : .73, s > 0 ? .46 : .34, 0));
    for (let i = 1; i < trunk.length; i++) {
      g.beam(trunk[i - 1], trunk[i], .331 - i * .054, .283 - i * .054, BARK, 8);
    }
    for (let i = 0; i < 7; i++) {
      const anchor = trunk[1 + Math.floor(i / 2)];
      const start = anchor.clone().add(p(i % 2 ? -.54 : .5, .25 + random() * .43, -.22 + random() * .42));
      g.beam(anchor, start, .101, .049, BARK);
      for (let j = 0; j < 3; j++) {
        const twig = start.clone().add(p((i % 2 ? -1 : 1) * (.27 + random() * .86), .13 + random() * .63, random() * 1.47 - .76));
        g.beam(start, twig, .047, .012, BARK, 5);
        const tip = twig.clone().add(p(i % 2 ? -.35 : .49, random() * .23, random() * .41));
        g.beam(twig, tip, .022, .002, BARK, 4);
        crown(tip, .32 + random() * .45);
        crown(twig, .29 + random() * .32);
      }
    }
  }
  return g.mesh('autumn-maples');
}

/** 带折痕的落叶，全场只使用一个实例批次。 */
export class FallingLeaves {
  readonly mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly dummy = new THREE.Object3D();
  private readonly random = variation(620);
  private readonly seeds = Array.from({ length: 60 }, () => ({
    time: this.random() * 21, speed: .56 + this.random() * .69,
    x: (this.random() - .5) * 8, z: .67 - this.random() * 4.8,
    r: .012 + this.random() * .029,
  }));

  constructor() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([
      0,-.91,0, -.53,-.13,.22, 0,1,0, 0,-.91,0, 0,1,0, .47,-.18,.2,
      -.41,-.37,.18, -.73,.28,.29, 0,.14,0, 0,.18,0, .71,.32,.39, .36,-.38,.18,
    ], 3));
    const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false });
    this.mesh = new THREE.InstancedMesh(g, mat, this.seeds.length);
    this.mesh.name = 'falling-leaves';
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    const amber = new THREE.Color(0xffb746);
    this.seeds.forEach((_, i) => {
      this.mesh.setColorAt(i, new THREE.Color(0xc02811).lerp(amber, this.random() ** 2));
    });
  }

  update(t: number): void {
    for (let i = 0; i < this.seeds.length; i++) {
      const p = this.seeds[i];
      const v = p.time + t * p.speed, k = (v % 9) / 9;
      const size = p.r * Math.min(1, 10 * k, 16 * (1 - k));
      const x = p.x + (k - .5) * 3.3 + Math.sin(v * 1.48) * .49;
      const y = 3.84 - k * 4.25 + .149 * Math.sin(v * 2.94);
      const z = p.z + Math.cos(v * 2.15) * .2;
      const d = this.dummy;
      // 避免近处大叶片穿过角色或从脸前掠过。
      const lane = THREE.MathUtils.smoothstep(Math.abs(x), .87, 1.5);
      d.position.set(x, y, z + (1 - lane) * Math.min(0, -.88 - z));
      d.rotation.set(2.07 * v, 1.42 * v + i * .6, 3.1 * v);
      d.scale.setScalar(size);
      d.updateMatrix();
      this.mesh.setMatrixAt(i, d.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
