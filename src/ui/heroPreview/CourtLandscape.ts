import * as THREE from 'three';
import { CourtGeometry, point, TAU, variation } from './CourtGeometry';

/** 四面攒尖顶。翼角沿屋檐两端上翘，金边压在瓦垄和正脊上。 */
export function tiledRoof(g: CourtGeometry, x: number, y: number, z: number, r: number, h: number,
  roof: number, lip: number, detail = false): void {
  const count = detail ? 28 : 8;
  const steps = detail ? 5 : 3;
  for (let side = 0; side < 4; side++) {
    const phi = side * TAU / 4;
    const coord = (u: number, v: number) => {
      const d = r * (1 - .92 * v);
      const rise = h * (v * (.38 + .62 * v) + .34 * Math.pow(Math.abs(u), 3.4) * (1 - v));
      return point(x + d * (Math.cos(phi) * u + Math.sin(phi)), y + rise, z + d * (Math.cos(phi) - Math.sin(phi) * u));
    };
    for (let j = 0; j < count; j++) {
      const u = j * 2 / count - 1, w = (j + 1) * 2 / count - 1;
      const a = coord(u, 0), b = coord(w, 0);
      const under = (v: THREE.Vector3, f: number) => v.clone().add(point(0, -h * f, 0));
      g.face(under(a, .14), under(b, .14), under(b, .047), under(a, .047), roof, roof, .67);
      g.face(under(a, .047), under(b, .047), b, a, lip);
      for (let k = 0; k < steps; k++) {
        const v = k / steps, t = (k + 1) / steps;
        const lo = coord(u, v), hi = coord(u, t);
        g.face(lo, coord(w, v), coord(w, t), hi, roof, roof, (.73 + .23 * side) * (j % 2 ? 1.08 : 1));
        if (j === 0 || (detail && j % 2 === 0)) {
          const thickness = h * (j === 0 ? .041 : .013);
          g.beam(lo, hi, thickness, thickness * .78, j === 0 ? lip : 0x545056, 5);
        }
      }
      if (j === 0) {
        g.beam(a, a.clone().add(point(-.05 * r, .17 * h, 0)), h * .064, .001, lip, 5);
      }
    }
  }
}

function pagoda(g: CourtGeometry, x: number, y: number, z: number, r: number, floors: number, distant: boolean): void {
  const wood = distant ? 0x9d6962 : 0x5e3b40;
  const tile = distant ? 0x815966 : 0x323342;
  const rim = distant ? 0xd18a62 : 0xbe8156;
  let d = r;
  for (let i = 0; i < floors; i++) {
    const cap = i === floors - 1;
    const h = d * (i === 0 ? .68 : .49);
    g.box(x, y + h * .5, z, d * .95, h, d * .95, wood, tile);
    g.box(x, y + d * .03, z, d * 1.39, d * .09, d * 1.39, tile, rim);
    for (let j = -2; j <= 2; j++) {
      g.box(x + j * d * .185, y + h * .4, z + d * .481, d * .131, h * .47, d * .014, rim, 0xffdd86);
    }
    y += h;
    tiledRoof(g, x, y, z, d, (cap ? .76 : .43) * d, tile, rim);
    y += (cap ? .68 : .28) * d;
    d *= .89;
  }
  g.beam(point(x, y, z), point(x, y + .86 * d, z), .083 * d, .006, tile);
  for (let i = 1; i < 4; i++) {
    g.beam(point(x, y + .13 * i * d, z), point(x, y + (.13 * i + .11) * d, z), .145 * d, .034 * d, rim);
  }
}

/** 远近四道石峰。沿每座山的断面生成纵向棱线，再按高度把山脚融进谷雾。 */
export function buildLandscape(): THREE.Mesh {
  const g = new CourtGeometry();
  const rnd = variation(73181);
  function crag(x: number, y: number, z: number, radius: number, ink: number, haze: number, plateau = false) {
    const seg = plateau ? 15 : 10;
    const h = y + Math.max(4, -z * .145);
    const bend = (rnd() - .5) * radius;
    const ridges = Array.from({ length: seg }, (_, i) => ({
      angle: TAU * (i + rnd() * .36) / seg,
      reach: .72 + rnd() * .47,
      dy: (rnd() - .5) * .14,
    }));
    const color = new THREE.Color(ink);
    const mist = new THREE.Color(haze);
    const warmth = Math.max(0, 1 - Math.abs(x) / (-z * .45)) ** 2;
    color.lerp(new THREE.Color(0xf99869), warmth * (plateau ? .12 : .33));
    const rings = [[0, 1.53], [.4, 1.03], [.66, .8], [.75, .61], [.92, .53], [.97, .32], [1, .06]];
    let previous: THREE.Vector3[] = [];
    let last = mist;
    for (const [u, w] of rings) {
      const paint = mist.clone().lerp(color, Math.min(1, Math.pow(u, 1.95) * 1.16));
      const circle = ridges.map(({ angle, reach, dy }) => {
        const r = (plateau ? .72 + w * .6 : w) * (reach + rnd() * .13) * radius;
        return point(x + Math.cos(angle) * r + bend * (1 - u),
          y + h * (u - 1 + (u === 1 || u === 0 ? 0 : dy * (rnd() * .7 + .23))), z + Math.sin(angle) * r * .71);
      });
      if (previous.length) {
        for (let j = 0; j < seg; j++) {
          const k = (j + 1) % seg;
          const lit = -Math.sign(x) * Math.cos(ridges[j].angle);
          const v = 1 + (.39 * lit + (rnd() - .5) * .36) * u;
          g.face(previous[j], previous[k], circle[k], circle[j], last, paint, v);
        }
      }
      previous = circle;
      last = paint;
    }
    for (let j = 0; j < seg; j++) {
      g.face(previous[j], previous[(j + 1) % seg], point(x, y + .015, z), point(x, y + .015, z), color, color, 1.14);
    }
  }
  // 中间留日出的云海，层间高度和色温随距离变化。
  const layers = [
    [83, 10, 17, 0xb48381, 0xffbc83], [52, 6, 9, 0x875f70, 0xfbb37d],
    [31, 3.5, 4.1, 0x504760, 0xeca97f], [13, 1.9, 1.16, 0x273545, 0x88727b],
  ];
  for (const [dist, size, high, ink, haze] of layers) {
    for (let i = -10; i <= 10; i++) {
      const x = (i + rnd() * .6) * size * .84;
      const gap = Math.abs(x / dist);
      const height = high * (.44 + rnd() * .69) * (.25 + Math.min(1.19, gap * 3.7)) - .67;
      crag(x, height, -(dist + rnd() * size), size * (rnd() * .66 + .64), ink, haze);
    }
  }
  function summit(x: number, y: number, z: number, r: number, n: number) {
    const far = z < -21;
    const rock = far ? 0x805364 : 0x423949;
    const haze = far ? 0xe79877 : 0xb68576;
    crag(x, y, z, r * 1.5, rock, haze, true);
    for (let i = 0; i < 7; i++) {
      const v = (i / 6 - .5) * 4;
      crag(x + v * r, y - r * (.17 + Math.abs(v) * .49 + rnd() * .7),
        z + (.3 + rnd()) * r, (.37 + rnd() * .42) * r, rock, haze);
    }
    pagoda(g, x, y, z, r, n, far);
  }
  summit(-4.61, 1.15, -18.1, .845, 4);
  summit(5.96, .96, -19.6, 1.02, 5);
  summit(3.3, .87, -26.4, .73, 3);
  summit(-9.4, 1.48, -28, .62, 3);
  return g.mesh('mountain-sanctuaries');
}
