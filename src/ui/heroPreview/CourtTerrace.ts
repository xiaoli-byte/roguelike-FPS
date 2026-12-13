import * as THREE from 'three';
import { CourtGeometry, point, TAU, variation } from './CourtGeometry';
import { tiledRoof } from './CourtLandscape';

const WOOD = 0x563035;
const IRON = 0x212533;
const JADE = 0x3a4953;
const BRASS = 0xc1884d;
const GOLD = 0xffd993;
const RED = 0xa33725;

/** 演武场的石阶、回廊和灯座。 */
export function buildTerrace(): THREE.Mesh {
  const g = new CourtGeometry();
  const rnd = variation(903);
  const ground = -.32;
  g.box(0, ground - .21, .27, 11, .38, 5.8, IRON);
  for (let i = 0; i < 11; i++) {
    for (let j = -6; j < 7; j++) {
      const x = (.84 * j) + (i % 2 ? .42 : 0), z = -2.4 + i * .46;
      g.box(x, ground - .02, z, .834, .04, .453, IRON, rnd() > .37 ? 0x354450 : 0x404957);
    }
  }
  // 脚下台阶两侧留铜线，沿梁柱用一圈暖色反光。
  for (const side of [-1, 1]) {
    for (const offset of [1.145, 1.19]) {
      g.box(side * offset, ground + .001, 0, .015, .004, 5, BRASS);
    }
    for (let j = 0; j < 2; j++) {
      const x = side * (2.17 + .25 * j), z = -1.64 - j * 1.36;
      const h = 2.54 + j * .15;
      g.box(x, -.21, z, .63, .36, .63, IRON, JADE);
      g.box(x, -.042, z, .53, .056, .53, BRASS);
      g.beam(point(x, -.024, z), point(x, h, z), .21, .151, WOOD, 16, RED);
      for (const y of [.016, .246, h - .53, h - .38, h - .15]) {
        const d = y < .3 ? .224 : .178;
        g.beam(point(x, y, z), point(x, y + .084, z), d, d, IRON, 16, BRASS);
        g.beam(point(x, y + .08, z), point(x, y + .1, z), d, d * .98, GOLD, 16);
      }
      for (let i = 0; i < 4; i++) {
        g.box(x, h - .28 + i * .122, z, .51 + i * .215, .12, .51 + i * .215,
          i % 2 ? WOOD : JADE, i % 2 ? BRASS : IRON);
      }
      g.beam(point(x, h - .56, z), point(x - side * .7, h - .018, z), .079, .064, RED, 8, BRASS);
    }
    tiledRoof(g, side * 2.74, 2.61, -2.28, 1.57, .99, 0x234051, BRASS, true);
    g.box(side * 2.41, 2.48, -1.66, 1.94, .23, .25, IRON, WOOD);
    g.box(side * 2.41, 2.377, -1.65, 2.13, .036, .3, BRASS);
  }
  const z = -2.06;
  for (let i = -5; i <= 5; i++) {
    const x = i * 1.18;
    if (i < 5) {
      const cx = x + .59;
      g.box(cx, -.18, z, 1.18, .2, .22, IRON, JADE);
      g.box(cx, -.075, z, 1.18, .018, .226, BRASS);
      g.box(cx, .267, z, 1.18, .058, .105, WOOD, RED);
      g.box(cx, .296, z, 1.18, .014, .116, GOLD);
      g.box(cx, .164, z, 1.18, .043, .09, IRON, WOOD);
      for (let n = 0; n < 7; n++) {
        g.box(x + .14 + .15 * n, .055, z, n % 2 ? .045 : .034, .36, .054, IRON, WOOD);
      }
    }
    g.box(x, .05, z, .121, .669, .136, IRON, WOOD);
    g.box(x, .32, z, .153, .049, .15, BRASS);
    g.box(x, .38, z, .21, .073, .21, IRON, BRASS);
    g.beam(point(x, .41, z), point(x, .53, z), .093, .014, BRASS, 8, GOLD);
  }
  // 近处石灯的镂空窗与分层顶盖，内侧发光芯随呼吸闪动。
  for (const x of [-1.31, 1.31]) {
    const z = -.96;
    g.box(x, -.234, z, .44, .19, .44, IRON, JADE);
    g.box(x, -.093, z, .337, .106, .337, JADE, IRON);
    g.box(x, -.037, z, .36, .028, .36, BRASS);
    g.beam(point(x, -.03, z), point(x, .191, z), .149, .106, IRON, 8, JADE);
    g.box(x, .187, z, .321, .061, .321, IRON, BRASS);
    g.box(x, .231, z, .396, .033, .396, WOOD, GOLD);
    for (const i of [-1, 1]) for (const j of [-1, 1]) {
      g.box(x + i * .126, .382, z + j * .126, .031, .283, .031, WOOD, BRASS);
    }
    g.box(x, .378, z, .225, .273, .225, 0xff731d, 0xffeba0);
    for (let i = 0; i < 3; i++) {
      g.box(x, .315 + .085 * i, z, .27, .007, .27, WOOD);
    }
    g.box(x, .538, z, .34, .05, .34, IRON, BRASS);
    tiledRoof(g, x, .55, z, .254, .128, 0x28404b, BRASS);
    g.beam(point(x, .66, z), point(x, .757, z), .035, .001, BRASS, 8, GOLD);
  }
  return g.mesh('lacquered-terrace');
}

/** 灯笼从绳端的枢轴整体摆动。纱罩、金箍和垂穗在同一个局部坐标系。 */
export function hangingLantern(): THREE.Mesh {
  const g = new CourtGeometry();
  const axis = (y: number) => point(0, y, 0);
  g.beam(axis(0), axis(-.28), .006, .006, WOOD);
  g.beam(axis(-.28), axis(-.333), .06, .116, GOLD, 12, IRON);
  for (let i = 0; i < 10; i++) {
    const v = i / 10, u = v + .1;
    const w = (t: number) => .093 + .081 * Math.pow(Math.sin(t * Math.PI), .71);
    const shade = (t: number) => new THREE.Color(0xac1b12).lerp(new THREE.Color(0xff7832), Math.sin(Math.PI * t));
    g.beam(axis(-.331 - v * .377), axis(-.331 - u * .377), w(v), w(u), shade(v), 20, shade(u));
    if (i === 1 || i === 8) {
      g.beam(axis(-.33 - v * .377), axis(-.356 - v * .377), w(v) + .003, w(u) + .003, GOLD, 20);
    }
  }
  for (let j = 0; j < 12; j++) {
    const a = j * TAU / 12;
    const rib = (r: number, y: number) => point(Math.cos(a) * r, y, Math.sin(a) * r);
    g.beam(rib(.119, -.343), rib(.181, -.51), .002, .003, 0x973426, 4);
    g.beam(rib(.181, -.51), rib(.113, -.693), .003, .002, 0x973426, 4);
  }
  g.beam(axis(-.704), axis(-.754), .118, .067, IRON, 12, GOLD);
  g.beam(axis(-.754), axis(-.898), .01, .012, GOLD);
  g.beam(axis(-.829), axis(-.877), .026, .018, GOLD);
  g.beam(axis(-.877), axis(-1.098), .013, .039, RED, 9, 0xd73d1b);
  return g.mesh('hanging-lantern');
}
