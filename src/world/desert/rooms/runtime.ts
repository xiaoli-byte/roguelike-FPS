import * as THREE from 'three';
import type { GameContext, IEnemy } from '../../../core/types';
import { addIndoorVolume, createStylizedLit, indoorAt, removeIndoorVolume } from '../../UnityStylizedLit';
import type { DesertBuild, DesertPart } from '../spec';
import type { WbTerrain } from '../whitebox/terrain';
import type { V2, WhiteboxSpec } from '../whitebox/types';
import { beginRoomChallenge } from './active';
import { ChaseChallenge } from './chase';
import type { RoomsLayout } from './generate';
import { vaultPlan, type VaultPlan } from './play';
import type { RoomCrack, RoomGate } from './types';

/**
 * 房间链的运行时（2026-12-01）：场景搭好后挂上——
 *  - 结界：每间战斗房两头夹道口各一道。出口那道进关就封着（金色，不清场过不去），入口那道开打时在身后升起（转红），清场两道一起散；
 *  - 补给站：精英房前一间，商人和货摊（Loot.spawnShop）；
 *  - 金色裂缝（一关两条）：主线夹道墙上一块裂着金光的封石，打碎后按 F 进后面的挑战房。地窟考守陵 / 破瓮 / 点灯（rooms/play.ts），成了出宝箱和秘卷；
 *    天井贡场考追贡（rooms/chase.ts：限时杀掉驮着贡罐逃跑的贡鸵），成了出一箱兵器加一卷秘卷。
 * 遭遇本身（波次、清场宝箱）还是关卡导演管；这里只看各间的 phase（ctx.stage.exploration.encounters）。
 * 检视页里没有完整的游戏上下文（没有 stage / loot / interact）：缺什么就不做什么，结界和裂缝照样画出来。
 */

type Phase = 'undiscovered' | 'active' | 'cleared';
interface WorldLike {
  addBox?(minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number, tag?: string, noRaycast?: boolean): { onHit?: (damage?: number) => void };
  remove?(box: unknown): void;
}

const GOLD = new THREE.Color(1.0, 0.7, 0.26), RED = new THREE.Color(1.0, 0.3, 0.14), PALE = new THREE.Color(1.0, 0.92, 0.72);
const _v = new THREE.Vector3();

// ───────────── 共用的小贴图 ─────────────

let glowTex: THREE.Texture | null = null;
/** 一张柔边的光斑（中心亮、边缘淡出），地上的符线、光柱、火苗共用 */
function softGlow(): THREE.Texture {
  if (glowTex) return glowTex;
  const n = 64, data = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const d = Math.hypot((i + 0.5) / n - 0.5, (j + 0.5) / n - 0.5) * 2, a = Math.max(0, 1 - d);
    const k = (j * n + i) * 4, v = Math.round(255 * a * a);
    data[k] = data[k + 1] = data[k + 2] = 255;
    data[k + 3] = v;
  }
  glowTex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  glowTex.magFilter = glowTex.minFilter = THREE.LinearFilter;
  glowTex.needsUpdate = true;
  return glowTex;
}

// ───────────── 结界墙 ─────────────

const SEAL_VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
/** 沙之结界：斜织的金线网（像幡上的回纹）+ 往上飘的沙流 + 贴地最亮的一条，从地面往上长出来 */
const SEAL_FRAG = /* glsl */`
uniform float uTime, uAlpha, uPulse;
uniform vec2 uSize;
uniform vec3 uColor;
varying vec2 vUv;
// 不用 sin 哈希：Windows 上 ANGLE/D3D 的编译器会把 dot(i + c, k) 拆开重排，相邻两格算同一个角点差一丁点、乘 43758 就成了两个数——噪声在格边断开、出硬边方块（2026-12-09 发布检查）
float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  vec2 p = vUv * uSize;
  vec2 q = vec2(p.x + p.y, p.x - p.y) * 0.8;
  vec2 cell = abs(fract(q) - 0.5);
  float line = smoothstep(0.455, 0.5, max(cell.x, cell.y));
  float knot = smoothstep(0.1, 0.0, length(fract(q) - 0.5)) * 0.8;
  float sand = smoothstep(0.52, 0.95, noise(vec2(p.x * 0.7 + uTime * 0.25, p.y * 1.9 - uTime * 1.3)));
  float sweep = 0.5 + 0.5 * sin(p.y * 1.4 - uTime * 2.4);
  float base = exp(-p.y * 1.5);
  float top = 1.0 - smoothstep(uSize.y * 0.5, uSize.y, p.y);
  float edge = smoothstep(0.0, 1.2, p.x) * smoothstep(0.0, 1.2, uSize.x - p.x);
  float a = (0.07 + (line + knot) * (0.3 + 0.3 * sweep) + sand * 0.2 + base * 0.85) * top * edge;
  a += uPulse * 0.45 * top * edge;
  a *= smoothstep(vUv.y - 0.12, vUv.y, uAlpha * 1.14);
  vec3 col = mix(uColor, vec3(1.0, 0.93, 0.78), clamp(base * 0.55 + knot * 0.35, 0.0, 1.0));
  gl_FragColor = vec4(col * 1.15, a * min(1.0, uAlpha * 3.0));
}`;

class SealWall {
  readonly mesh: THREE.Mesh;
  private readonly strip: THREE.Mesh;
  private readonly mat: THREE.ShaderMaterial;
  private readonly stripMat: THREE.MeshBasicMaterial;
  private box: unknown = null;
  private alpha = 0;
  private target = 0;
  private pulse = 0;
  private readonly color = GOLD.clone();
  private readonly want = GOLD.clone();
  readonly center = new THREE.Vector3();
  /** 结界面的法线（水平，指向房间里） */
  readonly normal = new THREE.Vector3();

  constructor(private readonly ctx: GameContext, group: THREE.Group, at: V2, dir: V2, readonly width: number, groundY: number, readonly height = 7.5) {
    this.center.set(at[0], groundY, at[1]);
    this.normal.set(dir[0], 0, dir[1]).normalize();
    this.mat = new THREE.ShaderMaterial({
      vertexShader: SEAL_VERT, fragmentShader: SEAL_FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uAlpha: { value: 0 }, uPulse: { value: 0 }, uSize: { value: new THREE.Vector2(width, height) }, uColor: { value: this.color } },
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), this.mat);
    this.mesh.position.set(at[0], groundY + height / 2 - 0.1, at[1]);
    this.mesh.rotation.y = Math.atan2(dir[0], dir[1]);
    this.mesh.renderOrder = 6;
    this.mesh.visible = false;
    this.mesh.name = 'Rooms_Seal';
    // 贴地的一条符线：结界落下去以后也留一会儿余光
    this.stripMat = new THREE.MeshBasicMaterial({ map: softGlow(), color: this.color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
    this.strip = new THREE.Mesh(new THREE.PlaneGeometry(width, 1.8), this.stripMat);
    this.strip.rotation.set(-Math.PI / 2, 0, 0);
    this.strip.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), Math.atan2(dir[0], dir[1]));
    this.strip.position.set(at[0], groundY + 0.06, at[1]);
    this.strip.renderOrder = 5;
    this.strip.visible = false;
    group.add(this.mesh, this.strip);
  }

  get up(): boolean { return this.target > 0; }

  /** 升起 / 落下；hot = 开打时的红色，否则是封路的金色 */
  set(up: boolean, hot = false): void {
    this.want.copy(hot ? RED : GOLD);
    if (up === this.up) return;
    this.target = up ? 1 : 0;
    const world = this.ctx.world as unknown as WorldLike;
    if (up && !this.box && world.addBox) {
      // 碰撞是一堵薄墙（比画面高：跳不过去）；不挡子弹
      const n = this.normal, half = this.width / 2, tx = Math.abs(n.z) * half + Math.abs(n.x) * 0.35, tz = Math.abs(n.x) * half + Math.abs(n.z) * 0.35;
      this.box = world.addBox(this.center.x - tx, this.center.y - 2, this.center.z - tz, this.center.x + tx, this.center.y + 24, this.center.z + tz, 'room-seal', true);
    } else if (!up && this.box) {
      world.remove?.(this.box);
      this.box = null;
    }
    this.pulse = 1;
  }

  /** 玩家在结界哪一侧（> 0 = 房间里）、离多远 */
  side(p: THREE.Vector3): number {
    return (p.x - this.center.x) * this.normal.x + (p.z - this.center.z) * this.normal.z;
  }

  update(dt: number, t: number): void {
    this.alpha += Math.sign(this.target - this.alpha) * Math.min(Math.abs(this.target - this.alpha), dt * (this.target > this.alpha ? 1.6 : 1.1));
    this.color.lerp(this.want, Math.min(1, dt * 4));
    this.pulse = Math.max(0, this.pulse - dt * 1.4);
    // 人贴上来时结界亮一下（撞上去有回应）
    const p = this.ctx.player?.position;
    if (p && this.alpha > 0.5) {
      const d = Math.abs(this.side(p)), along = Math.abs((p.x - this.center.x) * this.normal.z - (p.z - this.center.z) * this.normal.x);
      if (d < 2.2 && along < this.width / 2) this.pulse = Math.max(this.pulse, 1 - d / 2.2);
    }
    const on = this.alpha > 0.003;
    this.mesh.visible = this.strip.visible = on;
    if (!on) return;
    this.mat.uniforms.uTime.value = t;
    this.mat.uniforms.uAlpha.value = this.alpha;
    this.mat.uniforms.uPulse.value = this.pulse;
    this.stripMat.opacity = 0.55 * this.alpha + 0.3 * this.pulse * this.alpha;
  }

  dispose(): void {
    if (this.box) (this.ctx.world as unknown as WorldLike).remove?.(this.box);
    this.box = null;
    this.mesh.removeFromParent();
    this.strip.removeFromParent();
    this.mesh.geometry.dispose();
    this.strip.geometry.dispose();
    this.mat.dispose();
    this.stripMat.dispose();
  }
}

// ───────────── 入口 ─────────────

export interface WallSkin { texture: THREE.Texture; tile: number }

export function roomsParts(b: DesertBuild, spec: WhiteboxSpec, layout: RoomsLayout, terrain: WbTerrain, wall?: WallSkin): DesertPart[] {
  const parts: DesertPart[] = [];
  const ground = (p: V2): number => terrain.groundAt(p[0], p[1]);
  parts.push(sealsPart(b, layout, ground));
  if (layout.camp) parts.push(supplyPart(b, layout, ground));
  for (const crack of layout.cracks) parts.push(vaultPart(b, spec, layout, crack, ground, wall));
  return parts;
}

let beamTex: THREE.Texture | null = null;
/** 光柱的贴图：横向中间亮两边淡出，竖向脚下亮、往上散掉 */
function beamGlow(): THREE.Texture {
  if (beamTex) return beamTex;
  const w = 32, h = 128, data = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const u = 1 - Math.abs((i + 0.5) / w - 0.5) * 2, v = (j + 0.5) / h, k = (j * w + i) * 4;
    data[k] = data[k + 1] = data[k + 2] = 255;
    data[k + 3] = Math.round(255 * u * u * Math.pow(1 - v, 1.6) * Math.min(1, v * 12));
  }
  beamTex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  beamTex.magFilter = beamTex.minFilter = THREE.LinearFilter;
  beamTex.needsUpdate = true;
  return beamTex;
}

function encounterPhase(ctx: GameContext, title: string): Phase | null {
  const ex = (ctx.stage as unknown as { exploration?: { encounters?: { id: string; phase: Phase }[] } } | undefined)?.exploration;
  return ex?.encounters?.find(e => e.id === title)?.phase ?? null;
}

function inPoly(p: THREE.Vector3, poly: readonly V2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], c = poly[j];
    if ((a[1] > p.z) !== (c[1] > p.z) && p.x < (c[0] - a[0]) * (p.z - a[1]) / (c[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** 各间战斗房的结界：看这间那场仗的 phase 升降 */
function sealsPart(b: DesertBuild, layout: RoomsLayout, ground: (p: V2) => number): DesertPart {
  const ctx = b.ctx;
  const rooms = layout.rooms.filter(r => r.title).map(r => {
    const mk = (g: RoomGate | undefined): SealWall | null => g ? new SealWall(ctx, b.group, g.at, g.dir, g.width, ground(g.at)) : null;
    return {
      room: r, phase: 'undiscovered' as Phase,
      inSeal: mk(layout.gates.find(g => g.room === r.index && g.side === 'in')),
      outSeal: mk(layout.gates.find(g => g.room === r.index && g.side === 'out')),
    };
  });
  // 出口那道一开始就封着
  for (const r of rooms) r.outSeal?.set(true, false);
  let poll = 0;
  return {
    update(dt: number, t: number): void {
      if ((poll -= dt) <= 0) {
        poll = 0.12;
        for (const r of rooms) {
          const phase = encounterPhase(ctx, r.room.title!) ?? r.phase;
          if (phase === r.phase) continue;
          r.phase = phase;
          if (phase === 'active') {
            r.inSeal?.set(true, true);
            r.outSeal?.set(true, true);
            // 开打那一刻人还站在入口结界外头（贴着口子往里打）：拉进来两米，不能把仗关在门外
            const p = ctx.player?.position, s = r.inSeal;
            if (p && s && s.side(p) < 1 && s.side(p) > -8) {
              _v.copy(p).addScaledVector(s.normal, 2.2 - s.side(p));
              (ctx.player as unknown as { teleport?(pos: THREE.Vector3, yaw?: number): void }).teleport?.(_v);
            }
          } else if (phase === 'cleared') {
            r.inSeal?.set(false);
            r.outSeal?.set(false);
            // 解封：出口那头一圈金光，告诉人往哪走
            if (r.outSeal) {
              ctx.fx?.ring?.(_v.copy(r.outSeal.center).setY(r.outSeal.center.y + 0.1), 5, 0xffc860, 1.1);
              ctx.fx?.burst?.(_v.setY(r.outSeal.center.y + 2.4), 0xffd27a, 26, 3.4, 1.1, 0.09, 1.2);
            }
          }
        }
      }
      for (const r of rooms) { r.inSeal?.update(dt, t); r.outSeal?.update(dt, t); }
    },
    dispose(): void { for (const r of rooms) { r.inSeal?.dispose(); r.outSeal?.dispose(); } },
  };
}

/** 补给站：商人和货摊，第一次走进来提示一句 */
function supplyPart(b: DesertBuild, layout: RoomsLayout, ground: (p: V2) => number): DesertPart {
  const ctx = b.ctx, camp = layout.camp!, room = layout.rooms.find(r => r.kind === 'supply');
  let dispose: (() => void) | null = null;
  try {
    const d = ctx.loot?.spawnShop?.(new THREE.Vector3(camp.at[0], ground(camp.at), camp.at[1]), camp.yaw);
    if (typeof d === 'function') dispose = d;
  } catch (err) {
    console.warn('[desert/rooms] 补给站的商店没摆起来', err);
  }
  let told = false, poll = 0;
  return {
    update(dt: number): void {
      if (told || !room || (poll -= dt) > 0) return;
      poll = 0.3;
      const p = ctx.player?.position;
      if (!p || !inPoly(p, room.outline)) return;
      told = true;
      ctx.ui?.toast?.('商队歇脚处 · 下一间是这一关的硬仗——武器、秘卷、强化在这儿备齐', '#a9dec7');
    },
    dispose(): void { dispose?.(); },
  };
}

// ───────────── 金色裂缝和地窟 ─────────────

const CRACK_VERT = /* glsl */`
attribute float aOrder;
attribute float aGlow;
varying float vOrder;
varying float vGlow;
void main() { vOrder = aOrder; vGlow = aGlow; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const CRACK_FRAG = /* glsl */`
uniform float uOpen, uTime, uFlash;
varying float vOrder;
varying float vGlow;
void main() {
  float lit = smoothstep(vOrder - 0.08, vOrder, uOpen);
  float beat = 0.72 + 0.28 * sin(uTime * 2.6 - vOrder * 5.0);
  float a = vGlow * lit * beat + uFlash * vGlow;
  gl_FragColor = vec4(mix(vec3(1.0, 0.62, 0.16), vec3(1.0, 0.95, 0.75), vGlow * vGlow) * 2.2, a);
}`;

/** 封石上的裂纹：一条从脚到顶的主裂缝，沿途分叉。order = 离主裂缝根部多远（打得越多亮得越远） */
function crackGeometry(w: number, h: number, seed: number): THREE.BufferGeometry {
  let s = seed >>> 0;
  const r = (): number => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const pos: number[] = [], order: number[] = [], glow: number[] = [];
  const seg = (a: [number, number], c: [number, number], wa: number, wc: number, oa: number, oc: number): void => {
    const dx = c[0] - a[0], dy = c[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
    const v: [number, number, number, number][] = [
      [a[0] - nx * wa, a[1] - ny * wa, oa, 0], [a[0], a[1], oa, 1], [a[0] + nx * wa, a[1] + ny * wa, oa, 0],
      [c[0] - nx * wc, c[1] - ny * wc, oc, 0], [c[0], c[1], oc, 1], [c[0] + nx * wc, c[1] + ny * wc, oc, 0],
    ];
    for (const i of [0, 1, 3, 1, 4, 3, 1, 2, 4, 2, 5, 4]) { pos.push(v[i][0], v[i][1], 0); order.push(v[i][2]); glow.push(v[i][3]); }
  };
  const branch = (from: [number, number], ang: number, len: number, width: number, o0: number, depth: number): void => {
    let p = from, a = ang, wd = width;
    const steps = Math.max(2, Math.round(len / 0.55));
    for (let k = 0; k < steps; k++) {
      a += (r() - 0.5) * 0.9;
      const q: [number, number] = [p[0] + Math.cos(a) * len / steps, p[1] + Math.sin(a) * len / steps];
      if (Math.abs(q[0]) > w / 2 - 0.3 || q[1] < 0.1 || q[1] > h - 0.2) break;
      const w2 = wd * 0.82, o1 = o0 + (k + 1) / steps * (0.5 / (depth + 1));
      seg(p, q, wd, w2, o0 + k / steps * (0.5 / (depth + 1)), o1);
      if (depth < 2 && r() < 0.42) branch(q, a + (r() < 0.5 ? 1 : -1) * (0.6 + r() * 0.6), len * (0.35 + r() * 0.3), w2 * 0.7, o1, depth + 1);
      p = q; wd = w2;
    }
  };
  branch([(r() - 0.5) * 0.8, 0.12], Math.PI / 2, h * 0.86, 0.2, 0, 0);
  branch([-w * 0.24, 0.12], Math.PI / 2 - 0.3, h * 0.42, 0.11, 0.35, 1);
  branch([w * 0.27, 0.12], Math.PI / 2 + 0.28, h * 0.5, 0.12, 0.3, 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aOrder', new THREE.Float32BufferAttribute(order, 1));
  g.setAttribute('aGlow', new THREE.Float32BufferAttribute(glow, 1));
  return g;
}

/** 一块凹凸不平的岩块（封石、碎块、洞顶都用）：盒子细分后按噪声挤出棱角，顶点色带一点深浅 */
function rockBox(w: number, h: number, d: number, tint: THREE.Color, seed: number, bump = 0.22): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d, Math.max(2, Math.round(w / 0.9)), Math.max(2, Math.round(h / 0.9)), Math.max(1, Math.round(d / 0.9))).toNonIndexed();
  const p = g.getAttribute('position') as THREE.BufferAttribute, col = new Float32Array(p.count * 3);
  const hash = (x: number, y: number, z: number): number => { const v = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719 + seed) * 43758.5453; return v - Math.floor(v); };
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = hash(Math.round(x * 3), Math.round(y * 3), Math.round(z * 3)) - 0.5;
    p.setXYZ(i, x + k * bump, y + (hash(Math.round(z * 3), Math.round(x * 3), Math.round(y * 3)) - 0.5) * bump, z + k * bump * 1.4);
    const sh = 0.82 + hash(Math.round(x * 1.5), Math.round(y * 1.5), 7) * 0.3;
    col[i * 3] = tint.r * sh; col[i * 3 + 1] = tint.g * sh; col[i * 3 + 2] = tint.b * sh;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  // UV 按面的朝向平铺（单位：米，贴图的 repeat 管一张盖多少米）：盒子挤变形以前的法线还在
  const nrm = g.getAttribute('normal') as THREE.BufferAttribute, uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(nrm.getX(i)), ay = Math.abs(nrm.getY(i));
    if (ax > 0.5) uv.setXY(i, p.getZ(i), p.getY(i));
    else if (ay > 0.5) uv.setXY(i, p.getX(i), p.getZ(i));
    else uv.setXY(i, p.getX(i), p.getY(i));
  }
  g.computeVertexNormals();
  return g;
}

const ROCK_TINT: Record<string, THREE.Color> = {
  gobi: new THREE.Color(0.5, 0.33, 0.24), yardang: new THREE.Color(0.54, 0.35, 0.24), cliff: new THREE.Color(0.56, 0.4, 0.27), city: new THREE.Color(0.6, 0.48, 0.34),
};

type VaultState = 'sealed' | 'broken' | 'running' | 'done';

function vaultPart(b: DesertBuild, spec: WhiteboxSpec, layout: RoomsLayout, crack: RoomCrack, ground: (p: V2) => number, wall?: WallSkin): DesertPart {
  const ctx = b.ctx, room = layout.rooms[crack.room], plan = vaultPlan(spec.id, layout.seed, crack.kind);
  const world = ctx.world as unknown as WorldLike;
  const tint = ROCK_TINT[layout.theme] ?? ROCK_TINT.gobi;
  const root = new THREE.Group();
  root.name = `Rooms_Vault${crack.id}`;
  b.group.add(root);
  const disposers: (() => void)[] = [() => root.removeFromParent()];
  const own = <T extends { dispose(): void }>(x: T): T => { disposers.push(() => x.dispose()); return x; };
  // 石料：崖壁那一层的贴图按米平铺（风格化材质的底色读 userData 的 _BaseColor，不读顶点色）；没给贴图（检视页）就用岩色
  const skin = wall ? own(wall.texture.clone()) : null;
  if (skin && wall) { skin.wrapS = skin.wrapT = THREE.RepeatWrapping; skin.repeat.set(1 / wall.tile, 1 / wall.tile); skin.needsUpdate = true; }
  const stone = (shade = 1, both = false): THREE.MeshStandardMaterial => {
    const src = new THREE.MeshStandardMaterial({ map: skin, roughness: 1, metalness: 0, flatShading: true });
    const base = skin ? [shade, shade, shade, 1] : [tint.r * shade, tint.g * shade, tint.b * shade, 1];
    src.userData = { unityColors: { _BaseColor: base }, unityFloats: { _Cull: both ? 0 : 2 } };
    return own(createStylizedLit(src, b.document.environment));
  };

  const gy = ground(crack.at), yaw = Math.atan2(crack.dir[0], crack.dir[1]);
  const W = 7.6, H = 6.4;
  /** 封石这一组的本地系：+Z 指进地窟，面朝主线的是 −Z 面 */
  const plugRoot = new THREE.Group();
  plugRoot.position.set(crack.at[0], gy, crack.at[1]);
  plugRoot.rotation.y = yaw;
  root.add(plugRoot);

  // 洞口的过梁和洞顶：侧洞、地窟上面盖一层岩顶——从主线看是崖壁上一个洞口，进去是暗的，只有灯和金光
  // 洞顶的顶面压在周围崖顶以下：沿地窟轮廓外 3 m、侧洞两侧各取几个点，取最低的崖顶再低 0.3 m（岩台地顶有 ±3 m 的起伏，顶板高出去会在天际线上露一块方的）
  const roofY = H + 0.2;
  let rim = layout.wall;
  {
    const cx = room.center[0], cz = room.center[1];
    for (const p of room.outline) {
      const d = Math.hypot(p[0] - cx, p[1] - cz) || 1;
      rim = Math.min(rim, ground([p[0] + (p[0] - cx) / d * 3.5, p[1] + (p[1] - cz) / d * 3.5]));
    }
    for (const s of [-1, 1]) for (const t of [0, 3, 6]) rim = Math.min(rim, ground([crack.at[0] + crack.dir[0] * t - crack.dir[1] * s * 6.5, crack.at[1] + crack.dir[1] * t + crack.dir[0] * s * 6.5]));
  }
  const roofTop = Math.max(roofY + 1.2, rim - 0.3);
  {
    const lintel = new THREE.Mesh(own(rockBox(W + 3, Math.max(1.5, roofTop - roofY), 2.4, tint, 11, 0.3)), stone());
    lintel.position.set(0, roofY + Math.max(1.5, roofTop - roofY) / 2, 0.2);
    lintel.castShadow = lintel.receiveShadow = true;
    plugRoot.add(lintel);
    // 洞顶：地窟轮廓往外放 2 m + 侧洞的一条，挤成一块厚板。露天的挑战房（追贡的天井）只盖侧洞那一条，到门口为止
    const roofMat = stone(0.5, true);
    if (crack.roofed) {
      const cx = room.center[0], cz = room.center[1];
      const shape = new THREE.Shape(room.outline.map(p => new THREE.Vector2(cx + (p[0] - cx) * 1.14, -(cz + (p[1] - cz) * 1.14))));
      const roofGeo = own(new THREE.ExtrudeGeometry(shape, { depth: Math.max(1.5, roofTop - roofY), bevelEnabled: false }).rotateX(-Math.PI / 2));
      const roof = new THREE.Mesh(roofGeo, roofMat);
      roof.position.y = gy + roofY;
      roof.castShadow = true;
      roof.name = 'Rooms_VaultRoof';
      root.add(roof);
    }
    const tunnelTo = crack.roofed ? room.center : crack.door;
    const doorDist = Math.hypot(tunnelTo[0] - crack.at[0], tunnelTo[1] - crack.at[1]);
    // 露天的：暗色顶板收在崖体里（门口往里 1 m），门口那一头再架一道岩石过梁——从天井里看是一道石拱，不是一块探出来的平板
    const tunnelLen = crack.roofed ? doorDist : Math.max(2, doorDist - 1);
    if (!crack.roofed) {
      const arch = new THREE.Mesh(own(rockBox(W + 3.6, Math.max(1.5, roofTop - roofY) + 0.3, 2.6, tint, 23, 0.3)), stone());
      arch.position.set(0, roofY + Math.max(1.5, roofTop - roofY) / 2, doorDist - 0.5);
      arch.castShadow = arch.receiveShadow = true;
      plugRoot.add(arch);
    }
    const tunnel = new THREE.Mesh(own(new THREE.BoxGeometry(W + 3, Math.max(1.5, roofTop - roofY), tunnelLen)), roofMat);
    tunnel.position.set(0, roofY + Math.max(1.5, roofTop - roofY) / 2, tunnelLen / 2);
    tunnel.castShadow = true;
    plugRoot.add(tunnel);
  }

  // 封石 + 裂纹
  const plug = new THREE.Mesh(own(rockBox(W, H, 1.5, tint, 3)), stone());
  plug.position.set(0, H / 2, 0);
  plug.castShadow = plug.receiveShadow = true;
  plugRoot.add(plug);
  const crackMat = own(new THREE.ShaderMaterial({
    vertexShader: CRACK_VERT, fragmentShader: CRACK_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uOpen: { value: 0.3 }, uTime: { value: 0 }, uFlash: { value: 0 } },
  }));
  const cracks = new THREE.Mesh(own(crackGeometry(W, H, layout.seed + crack.id * 7919)), crackMat);
  cracks.position.set(0, 0, -0.98);
  cracks.rotation.y = Math.PI;
  cracks.renderOrder = 7;
  plugRoot.add(cracks);

  // 引路的光：裂缝上方一道往上散的金光柱（隔着夹道、上一间房里就看得见）、缝里漏出来的光、往上飘的金尘
  const beamMat = own(new THREE.MeshBasicMaterial({ map: beamGlow(), color: GOLD, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.3, side: THREE.DoubleSide, fog: false }));
  const beamGeo = own(new THREE.PlaneGeometry(3.4, 24));
  const beams = [0, Math.PI / 2].map(a => {
    const m = new THREE.Mesh(beamGeo, beamMat);
    m.position.set(0, 12, -1.9);
    m.rotation.y = a;
    m.renderOrder = 4;
    plugRoot.add(m);
    return m;
  });
  const light = new THREE.PointLight(0xffb84a, 0, 20, 1.6);
  light.position.set(0, 2.6, -2.4);
  plugRoot.add(light);
  const MOTES = 70, moteGeo = own(new THREE.BufferGeometry()), motePos = new Float32Array(MOTES * 3), moteSeed = new Float32Array(MOTES);
  for (let i = 0; i < MOTES; i++) { moteSeed[i] = Math.random(); motePos[i * 3] = (Math.random() - 0.5) * W; motePos[i * 3 + 1] = Math.random() * 7; motePos[i * 3 + 2] = -1.2 - Math.random() * 2.2; }
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  const motes = new THREE.Points(moteGeo, own(new THREE.PointsMaterial({ map: softGlow(), color: 0xffd98a, size: 0.34, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.9, sizeAttenuation: true })));
  motes.renderOrder = 7;
  motes.frustumCulled = false;
  plugRoot.add(motes);

  // 碰撞：封石挡路、吃子弹（onHit 记伤害）
  let hp = 1, flash = 0, state: VaultState = 'sealed';
  const HP = 320;
  const hx = Math.abs(Math.cos(yaw)) * W / 2 + Math.abs(Math.sin(yaw)) * 0.9, hz = Math.abs(Math.sin(yaw)) * W / 2 + Math.abs(Math.cos(yaw)) * 0.9;
  let plugBox: { onHit?: (damage?: number) => void } | null = world.addBox?.(crack.at[0] - hx, gy - 1, crack.at[1] - hz, crack.at[0] + hx, gy + H, crack.at[1] + hz, 'room-crack', false) ?? null;
  const facePoint = (out: THREE.Vector3): THREE.Vector3 => plugRoot.localToWorld(out.set((Math.random() - 0.5) * W * 0.8, 0.6 + Math.random() * (H - 1.6), -1.1));
  if (plugBox) plugBox.onHit = (damage?: number): void => {
    if (state !== 'sealed') return;
    hp -= (damage && damage > 0 ? damage : 24) / HP;
    flash = 1;
    ctx.fx?.burst?.(facePoint(_v), 0xffc24a, 7, 3.2, 0.5, 0.08, -4);
    if (hp <= 0) shatter();
  };

  // 封石碎了以后洞口的一层金幕（挡着不让直接走进去：按 F 才进）
  const veil = new SealWall(ctx, root, crack.at, crack.dir, W, gy, H);
  disposers.push(() => veil.dispose());

  // 碎块
  const debris: { mesh: THREE.Mesh; vel: THREE.Vector3; spin: THREE.Vector3; life: number }[] = [];
  const chunkGeo = own(rockBox(0.9, 0.8, 0.7, tint, 5, 0.3)), chunkMat = stone(0.9);
  function shatter(): void {
    state = 'broken';
    plug.visible = cracks.visible = false;
    if (plugBox) { world.remove?.(plugBox); plugBox = null; }
    veil.set(true, false);
    for (let i = 0; i < 18; i++) {
      const m = new THREE.Mesh(chunkGeo, chunkMat);
      plugRoot.localToWorld(m.position.set((Math.random() - 0.5) * W * 0.9, 0.5 + Math.random() * (H - 1), -0.4));
      m.scale.setScalar(0.5 + Math.random() * 0.9);
      root.add(m);
      const out = new THREE.Vector3(-crack.dir[0], 0, -crack.dir[1]);
      debris.push({ mesh: m, vel: out.multiplyScalar(3 + Math.random() * 6).add(new THREE.Vector3((Math.random() - 0.5) * 5, 2 + Math.random() * 5, (Math.random() - 0.5) * 5)), spin: new THREE.Vector3(Math.random() * 6, Math.random() * 6, Math.random() * 6), life: 2.2 });
    }
    plugRoot.localToWorld(_v.set(0, H * 0.45, -1));
    ctx.fx?.burst?.(_v, 0xffd27a, 60, 8, 1.1, 0.12, -5);
    ctx.fx?.ring?.(_v.setY(gy + 0.1), 7, 0xffc860, 0.9);
    ctx.fx?.shake?.(0.5, 0.35);
    ctx.audio?.play?.('explosion');
    ctx.ui?.banner?.(room.name, `按 F 进去 · 挑战「${plan.title}」——${plan.brief}`, 4);
  }

  // 按 F 进去
  const enterAt = new THREE.Vector3(crack.enter[0], ground(crack.enter), crack.enter[1]);
  const chestAt = new THREE.Vector3(crack.chest[0], ground(crack.chest), crack.chest[1]);
  const promptAt = new THREE.Vector3(crack.at[0] - crack.dir[0] * 2.4, gy + 1, crack.at[1] - crack.dir[1] * 2.4);
  const item = {
    position: promptAt, radius: 4.2, enabled: false,
    prompt: () => ({ title: room.name, subtitle: `挑战 · ${plan.title}`, lines: [plan.brief], key: 'F', color: '#ffcf6a' }),
    onInteract: (): void => {
      if (state !== 'broken') return;
      if ((ctx.enemies?.aliveCount?.() ?? 0) > 0) { ctx.ui?.toast?.('先解决眼前的敌人', '#ffb57c'); return; }
      enter();
    },
  };
  const offInteract = ctx.interact?.add?.(item as never);
  if (offInteract) disposers.push(offInteract);

  // 追贡：尽头墙上贡鸵要钻的那道金缝——一块靠墙的裂岩，缝平时暗着，最后十秒越烧越亮
  let escape: { mat: THREE.ShaderMaterial; light: THREE.PointLight } | null = null;
  if (crack.kind === 'chase' && crack.escape) {
    const e = crack.escape, dx = e[0] - room.center[0], dz = e[1] - room.center[1], l = Math.hypot(dx, dz) || 1;
    const g = new THREE.Group();
    g.position.set(e[0] + dx / l * 1.0, ground(e), e[1] + dz / l * 1.0);
    g.rotation.y = Math.atan2(dx, dz);
    root.add(g);
    const slab = new THREE.Mesh(own(rockBox(4.6, 5.8, 1.3, tint, 17, 0.28)), stone());
    slab.position.set(0, 2.9, 0);
    slab.castShadow = slab.receiveShadow = true;
    g.add(slab);
    const mat = own(new THREE.ShaderMaterial({
      vertexShader: CRACK_VERT, fragmentShader: CRACK_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uOpen: { value: 0.3 }, uTime: { value: 0 }, uFlash: { value: 0 } },
    }));
    const lines = new THREE.Mesh(own(crackGeometry(4.2, 5.4, layout.seed + 4057)), mat);
    lines.position.set(0, 0, -0.86);
    lines.rotation.y = Math.PI;
    lines.renderOrder = 7;
    g.add(lines);
    const l2 = new THREE.PointLight(0xffb84a, 0, 16, 1.6);
    l2.position.set(0, 2.4, -2.2);
    g.add(l2);
    escape = { mat, light: l2 };
  }

  let challenge: VaultChallenge | ChaseChallenge | null = null;
  // 挑战进行中关卡导演不刷游荡怪（active.ts）
  let endBusy: (() => void) | null = null;
  function enter(): void {
    state = 'running';
    endBusy = beginRoomChallenge();
    item.enabled = false;
    veil.set(true, true);
    // 面朝棺台（玩家的朝向约定：yaw 0 面朝 −Z，前方 = (−sin yaw, −cos yaw)）
    (ctx.player as unknown as { teleport?(pos: THREE.Vector3, yaw?: number): void }).teleport?.(enterAt.clone(), Math.atan2(-(chestAt.x - enterAt.x), -(chestAt.z - enterAt.z)));
    ctx.fx?.burst?.(_v.copy(enterAt).setY(enterAt.y + 1.2), 0xffd27a, 30, 4, 0.8, 0.1, 1);
    ctx.audio?.play?.('portal');
    ctx.ui?.banner?.(`${room.name} · ${plan.title}`, plan.brief, 3.4);
    const v3 = (p: V2): THREE.Vector3 => new THREE.Vector3(p[0], ground(p), p[1]);
    if (plan.kind === 'chase' && crack.track && crack.runner && crack.escape) {
      challenge = new ChaseChallenge(ctx, plan, { track: crack.track.map(v3), runner: v3(crack.runner), escape: v3(crack.escape) }, (killed, jars) => {
        state = 'done';
        endBusy?.();
        veil.set(false);
        if (killed) {
          // 整驮贡品：岩台上一箱兵器、旁边一卷秘卷，再洒一把钱
          const dx = chestAt.x - enterAt.x, dz = chestAt.z - enterAt.z, l = Math.hypot(dx, dz) || 1;
          const side: V2 = [chestAt.x - dz / l * 2.8, chestAt.z + dx / l * 2.8];
          ctx.loot?.spawnChest?.(chestAt.clone(), 'weapon:min=1');
          ctx.loot?.spawnChest?.(v3(side), 'scroll');
          (ctx.loot as unknown as { dropCoins?(pos: THREE.Vector3, amount: number): void } | undefined)?.dropCoins?.(_v.copy(chestAt).setY(chestAt.y + 1), 60);
          ctx.fx?.ring?.(_v.copy(chestAt).setY(chestAt.y + 0.1), 7, 0xffc860, 1.2);
          ctx.ui?.banner?.('贡品到手', '岩台上一箱兵器、一卷秘卷——拿了从洞口出去', 3.6);
          ctx.audio?.play?.('stage_clear' as never);
        } else ctx.ui?.banner?.('贡鸵钻缝跑了', jars > 0 ? `只抢下 ${jars} 罐的钱——下回堵在它前面，或者上岩台打` : '一罐也没留下——下回堵在它前面，或者上岩台打', 3.4);
      });
      return;
    }
    challenge = new VaultChallenge(ctx, root, plan, {
      spawns: crack.mobs.map(v3),
      center: new THREE.Vector3(room.center[0], ground(room.center), room.center[1]), chest: chestAt, enter: enterAt, outline: room.outline, ground, seed: layout.seed,
      environment: b.document.environment,
    }, win => {
      state = 'done';
      endBusy?.();
      veil.set(false);
      if (win) {
        ctx.loot?.spawnChest?.(chestAt.clone(), 'scroll');
        (ctx.loot as unknown as { dropCoins?(pos: THREE.Vector3, amount: number): void } | undefined)?.dropCoins?.(_v.copy(chestAt).setY(chestAt.y + 1), 90);
        ctx.fx?.ring?.(_v.copy(chestAt).setY(chestAt.y + 0.1), 6, 0xffc860, 1.2);
        ctx.ui?.banner?.('地窟已破', '棺台上的宝箱里有一卷秘卷——拿了从洞口出去', 3.4);
        ctx.audio?.play?.('stage_clear' as never);
      } else {
        ctx.loot?.spawnChest?.(chestAt.clone(), 'coins');
        ctx.ui?.banner?.('地窟惊醒', '超时了——只剩一箱散钱', 3);
      }
    });
  }

  // 地窟里的暖光（洞顶盖住了天光以后靠它照明）；露天的天井不用。氛围（暗区、洞口天光、火苗、浮尘）见 cryptMood
  const lampLight = crack.roofed ? new THREE.PointLight(0xff9a48, 14, 26, 1.8) : null;
  const mood = crack.roofed ? cryptMood(ctx, spec, crack, room, ground, root, H + 0.2) : null;
  if (mood) disposers.push(() => mood.dispose());
  // 挑战要用的现成件进关时就读：等进了地窟才读，头一下看见的是程序化占位、再「跳」成正式模型（2026-12-09 发布检查）
  if (crack.kind === 'urns') void vaultProp('urn', b.document.environment);
  if (crack.kind === 'lamps') void vaultProp('lamp', b.document.environment);
  if (lampLight) {
    lampLight.position.copy(mood ? mood.lightAt : _v.set(room.center[0], ground(room.center) + 3.4, room.center[1]));
    root.add(lampLight);
  }

  return {
    update(dt: number, t: number): void {
      flash = Math.max(0, flash - dt * 5);
      crackMat.uniforms.uTime.value = t;
      crackMat.uniforms.uOpen.value = 0.3 + (1 - Math.max(0, hp)) * 0.75;
      crackMat.uniforms.uFlash.value = flash;
      const sealed = state === 'sealed', glow = sealed ? 0.55 + (1 - Math.max(0, hp)) * 0.6 : state === 'broken' ? 1 : 0.25;
      light.intensity = glow * (9 + Math.sin(t * 2.6) * 1.6) + flash * 8;
      beamMat.opacity = (state === 'done' ? 0 : 0.2 + 0.1 * Math.sin(t * 1.7)) * (sealed || state === 'broken' ? 1 : 0.4);
      for (const m of beams) m.visible = beamMat.opacity > 0.01;
      motes.visible = state !== 'done';
      const p = moteGeo.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < MOTES; i++) {
        let y = p.getY(i) + dt * (0.5 + moteSeed[i] * 0.9);
        if (y > 7.5) y = 0.2;
        p.setXYZ(i, p.getX(i) + Math.sin(t * 1.3 + moteSeed[i] * 40) * dt * 0.3, y, p.getZ(i));
      }
      p.needsUpdate = true;
      for (let i = debris.length - 1; i >= 0; i--) {
        const d = debris[i];
        d.life -= dt;
        d.vel.y -= 16 * dt;
        d.mesh.position.addScaledVector(d.vel, dt);
        const floor = ground([d.mesh.position.x, d.mesh.position.z]) + 0.3;
        if (d.mesh.position.y < floor) { d.mesh.position.y = floor; d.vel.multiplyScalar(0.35); d.vel.y = Math.abs(d.vel.y) * 0.4; }
        d.mesh.rotation.x += d.spin.x * dt; d.mesh.rotation.y += d.spin.y * dt;
        d.mesh.scale.multiplyScalar(d.life < 0.6 ? Math.max(0.01, 1 - dt * 2.4) : 1);
        if (d.life <= 0) { d.mesh.removeFromParent(); debris.splice(i, 1); }
      }
      item.enabled = state === 'broken';
      veil.update(dt, t);
      challenge?.update(dt, t);
      // 点灯挑战：开场只有火盆那点光，每点亮一盏屋里亮一档（亮完 = 平常的亮度）
      const lit = challenge instanceof VaultChallenge ? challenge.litLamps : -1;
      const base = lit < 0 ? 22 : 9 + lit * 3.3;
      if (lampLight) lampLight.intensity = base + Math.sin(t * 7.3) * 1.2 + Math.sin(t * 3.1) * 1.4;
      mood?.update(dt, t);
      if (escape) {
        const u = challenge instanceof ChaseChallenge ? challenge.urgency : 0, idle = state === 'done' ? 0.12 : 0.34;
        escape.mat.uniforms.uTime.value = t;
        escape.mat.uniforms.uOpen.value = idle + (1 - idle) * u;
        escape.mat.uniforms.uFlash.value = u >= 1 ? 0.35 + 0.35 * Math.sin(t * 14) : 0;
        escape.light.intensity = (state === 'done' ? 0.6 : 2.2) + u * (7 + Math.sin(t * 9) * 1.5);
      }
    },
    dispose(): void {
      challenge?.dispose();
      endBusy?.();
      if (plugBox) world.remove?.(plugBox);
      for (const d of debris) d.mesh.removeFromParent();
      for (const f of disposers.reverse()) f();
    },
  };
}

// ───────────── 地窟的氛围 ─────────────

/**
 * 盖了岩顶的地窟（2026-12-08 用户：「让场景更具氛围感…靠氛围进行营造出优秀的美术」）。基调：沙下墓室——暗、静、暖火冷天光。
 *  - 室内暗区：风格化材质在地窟里收掉天光、主光（UnityStylizedLit 的 setIndoor…），侧洞半暗过渡；角色、怪是 PBR 材质不受影响，暗处更跳；
 *  - 暖光挪到火盆、棺台那头（深处亮、门口暗），火盆上一团火苗；
 *  - 洞口漏进来一道冷白天光，铺在门口地上；光里的浮尘亮，满屋的浮尘暗暖、慢。
 */
function cryptMood(ctx: GameContext, spec: WhiteboxSpec, crack: RoomCrack, room: { center: V2; outline: readonly V2[] }, ground: (p: V2) => number,
  root: THREE.Object3D, ceiling: number): { lightAt: THREE.Vector3; update(dt: number, t: number): void; dispose(): void } {
  const own: { dispose(): void }[] = [];
  const c = room.center, gy = ground(c), gyCrack = ground(crack.at);
  // 长轴：进门站的地方 → 宝箱（棺台）
  let ux = crack.chest[0] - crack.enter[0], uz = crack.chest[1] - crack.enter[1];
  const ul = Math.hypot(ux, uz) || 1; ux /= ul; uz /= ul;
  const vx = -uz, vz = ux;
  let hx = 0, hz = 0;
  for (const p of room.outline) {
    const dx = p[0] - c[0], dz = p[1] - c[1];
    hx = Math.max(hx, Math.abs(dx * ux + dz * uz));
    hz = Math.max(hz, Math.abs(dx * vx + dz * vz));
  }
  const top = gyCrack + ceiling + 0.3;
  // 渐变带放在岩壁外面（壁面本身要全暗），多出去的那几米埋在岩体里
  const ids = [addIndoorVolume({ center: [c[0], c[1]], axis: [ux, uz], half: [hx + 3, hz + 3], fade: 2.4, y: [gy - 4, top], strength: 0.94 })];
  // 侧洞：封石后 1.2 m 起到房间门口，半暗
  const s0: V2 = [crack.at[0] + crack.dir[0] * 1.2, crack.at[1] + crack.dir[1] * 1.2];
  const s1: V2 = [c[0] - ux * (hx - 1), c[1] - uz * (hx - 1)];
  const tl = Math.hypot(s1[0] - s0[0], s1[1] - s0[1]);
  if (tl > 0.5) {
    ids.push(addIndoorVolume({ center: [(s0[0] + s1[0]) / 2, (s0[1] + s1[1]) / 2], axis: [(s1[0] - s0[0]) / tl, (s1[1] - s0[1]) / tl],
      half: [tl / 2 + 0.6, 7.8], fade: 2.2, y: [gy - 4, top], strength: 0.55 }));
  }

  // 暖光的位置：火盆、棺台那头（长轴往里 6.5 m、2.6 m 高）
  const lightAt = new THREE.Vector3(c[0] + ux * 6.5, gy + 2.6, c[1] + uz * 6.5);

  // 火盆上的火苗（白盒里落在这间房里的香炉）
  const inside = (x: number, z: number): boolean => {
    let hit = false;
    const o = room.outline;
    for (let i = 0, j = o.length - 1; i < o.length; j = i++) {
      if ((o[i][1] > z) !== (o[j][1] > z) && x < (o[j][0] - o[i][0]) * (z - o[i][1]) / (o[j][1] - o[i][1]) + o[i][0]) hit = !hit;
    }
    return hit;
  };
  const flames: { outer: THREE.Sprite; core: THREE.Sprite; seed: number }[] = [];
  const outerMat = new THREE.SpriteMaterial({ map: softGlow(), color: 0xff8a30, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.85 });
  const coreMat = new THREE.SpriteMaterial({ map: softGlow(), color: 0xffe0a0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.9 });
  own.push(outerMat, coreMat);
  for (const blk of spec.blocks) {
    if (blk.asset !== 'SM_Prop_DesertIncenseBurner' || !inside(blk.at[0], blk.at[1])) continue;
    const y = ground(blk.at) + (blk.h ?? 2.6) + 0.15;
    const outer = new THREE.Sprite(outerMat), core = new THREE.Sprite(coreMat);
    outer.position.set(blk.at[0], y + 0.25, blk.at[1]);
    core.position.set(blk.at[0], y + 0.12, blk.at[1]);
    outer.renderOrder = core.renderOrder = 6;
    root.add(outer, core);
    flames.push({ outer, core, seed: blk.at[0] * 0.37 + blk.at[1] * 0.11 });
  }

  // 洞口漏进来的天光：门口地上一片冷白的光，往里渐淡（光柱贴图：横向中间亮、竖向脚下亮）
  const shaftMat = new THREE.MeshBasicMaterial({ map: beamGlow(), color: 0xc8d8ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.5, fog: false });
  const shaftGeo = new THREE.PlaneGeometry(7.4, 11);
  own.push(shaftMat, shaftGeo);
  const shaft = new THREE.Mesh(shaftGeo, shaftMat);
  const mouth: V2 = [c[0] - ux * (hx - 0.5), c[1] - uz * (hx - 0.5)];
  shaft.position.set(mouth[0] + ux * 5.5, ground(mouth) + 0.04, mouth[1] + uz * 5.5);
  // 平铺在地上，贴图的「脚下」（v = 0）朝门口
  shaft.rotation.order = 'YXZ';
  shaft.rotation.set(-Math.PI / 2, Math.atan2(-ux, -uz), 0);
  shaft.renderOrder = 3;
  root.add(shaft);

  // 浮尘：满屋的暗暖、慢；门口光里的一团亮
  const mk = (n: number, color: number, size: number, opacity: number, place: (i: number) => [number, number, number]) => {
    const geo = new THREE.BufferGeometry(), pos = new Float32Array(n * 3), seed = new Float32Array(n);
    for (let i = 0; i < n; i++) { const p = place(i); pos.set(p, i * 3); seed[i] = Math.random(); }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = dustMaterial(ctx, color, size, opacity);
    own.push(geo, mat);
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.renderOrder = 6;
    root.add(pts);
    return { geo, seed, base: pos.slice() };
  };
  const rnd = (a: number, b: number): number => a + (b - a) * Math.random();
  const room3 = (): [number, number, number] => {
    const a = rnd(-hx, hx), b = rnd(-hz, hz);
    return [c[0] + ux * a + vx * b, gy + rnd(0.3, ceiling - 0.6), c[1] + uz * a + vz * b];
  };
  const beam3 = (): [number, number, number] => {
    const a = rnd(0, 9), b = rnd(-3, 3);
    return [mouth[0] + ux * a + vx * b, gy + rnd(0.2, 3.2), mouth[1] + uz * a + vz * b];
  };
  const dust = [mk(150, 0xffc48a, 0.13, 0.4, room3), mk(70, 0xe8f0ff, 0.1, 0.7, beam3)];

  return {
    lightAt,
    update(dt: number, t: number): void {
      for (const f of flames) {
        const k = 1 + Math.sin(t * 9.1 + f.seed) * 0.08 + Math.sin(t * 15.7 + f.seed * 3) * 0.06;
        f.outer.scale.set(1.05 * k, 1.5 * k, 1);
        f.core.scale.set(0.5 * k, 0.7 * k, 1);
      }
      viewmodelIndoor(ctx, indoorAt(ctx.camera.position.x, ctx.camera.position.y, ctx.camera.position.z));
      for (const d of dust) {
        const p = d.geo.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < d.seed.length; i++) {
          const s = d.seed[i];
          p.setXYZ(i, d.base[i * 3] + Math.sin(t * 0.21 + s * 40) * 0.6, d.base[i * 3 + 1] + Math.sin(t * 0.17 + s * 23) * 0.35, d.base[i * 3 + 2] + Math.cos(t * 0.19 + s * 31) * 0.6);
        }
        p.needsUpdate = true;
      }
    },
    dispose(): void {
      viewmodelIndoor(ctx, 0);
      for (const id of ids) removeIndoorVolume(id);
      for (const x of own) x.dispose();
    },
  };
}

/**
 * 浮尘的点精灵：近处（2 m 内）淡出——普通点材质越近越大，贴着镜头的一颗会糊成一个大白圈；远处（25 m 外）也收掉
 */
function dustMaterial(ctx: GameContext, color: number, size: number, opacity: number): THREE.ShaderMaterial {
  const h = ctx.renderer.getDrawingBufferSize(new THREE.Vector2()).y;
  return new THREE.ShaderMaterial({
    uniforms: { uMap: { value: softGlow() }, uColor: { value: new THREE.Color(color) }, uSize: { value: size }, uOpacity: { value: opacity }, uScale: { value: h * 0.5 } },
    vertexShader: `uniform float uSize; uniform float uScale; varying float vFade;
void main() {
  vec4 mv = modelViewMatrix * vec4( position, 1.0 );
  float d = - mv.z;
  vFade = smoothstep( 1.2, 3.2, d ) * ( 1.0 - smoothstep( 20.0, 32.0, d ) );
  gl_PointSize = uSize * uScale / max( d, 0.1 );
  gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: `uniform sampler2D uMap; uniform vec3 uColor; uniform float uOpacity; varying float vFade;
void main() {
  float a = texture2D( uMap, gl_PointCoord ).a * uOpacity * vFade;
  if ( a < 0.003 ) discard;
  gl_FragColor = vec4( uColor * a, a );
}`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
}

/** 第一人称枪模在独立的武器场景里（半球光 + 平行光，core/Game.ts）：镜头进了室内暗区，这两盏跟着暗，留一点暖底 */
function viewmodelIndoor(ctx: GameContext, k: number): void {
  const scene = (ctx as unknown as { viewScene?: THREE.Scene }).viewScene;
  if (!scene) return;
  for (const o of scene.children) {
    const l = o as THREE.Light;
    if (!(l as THREE.HemisphereLight).isHemisphereLight && !(l as THREE.DirectionalLight).isDirectionalLight) continue;
    if (l.userData.baseIntensity === undefined) l.userData.baseIntensity = l.intensity;
    l.intensity = l.userData.baseIntensity * (1 - 0.68 * k);
  }
}

// ───────────── 地窟的挑战 ─────────────

interface VaultSite {
  spawns: THREE.Vector3[];
  center: THREE.Vector3;
  chest: THREE.Vector3;
  enter: THREE.Vector3;
  outline: readonly V2[];
  ground(p: V2): number;
  seed: number;
  /** 风格化材质用的场景环境（瓮、灯换成现成件时按同一套光照） */
  environment?: Parameters<typeof createStylizedLit>[1];
}

/**
 * 挑战房的现成件（2026-12-08：鎏金瓮、长明灯，Blender 程序化配方 art/pipeline/blender/bl_proc_vault.py）。整局每件只读一次、各处共用网格和材质；
 * 读到之前（或读失败）先用程序化的占位，读到再换上。glow = 自发光颜色（乘贴图）：金瓮在暗窟里要自己亮一点
 */
const VAULT_PROPS: Record<'urn' | 'lamp', { id: string; glow: readonly [number, number, number] | null }> = {
  urn: { id: 'SM_Prop_DesertGildedUrn', glow: [0.2, 0.13, 0.03] },
  lamp: { id: 'SM_Prop_DesertTombLamp', glow: null },
};
const vaultPropCache = new Map<string, Promise<THREE.Object3D | null>>();
function vaultProp(which: keyof typeof VAULT_PROPS, environment: VaultSite['environment']): Promise<THREE.Object3D | null> {
  const { id, glow } = VAULT_PROPS[which];
  const cached = vaultPropCache.get(id);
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
        // 同 compile 出来的场景件：PBR 参数反推风格化材质（底色读 _BaseColor；有法线贴图的按金属 1、粗糙度折算）
        const proxy = m.clone(), srgb = m.color.clone().convertLinearToSRGB();
        if (glow) proxy.emissiveMap = m.map;
        proxy.userData = {
          unityFloats: m.normalMap ? { _Metallic: 1, _Roughness: Math.min(1, m.roughness / 0.86) } : { _Metallic: m.metalness, _Roughness: m.roughness },
          unityColors: { _BaseColor: [srgb.r, srgb.g, srgb.b, 1], ...(glow ? { _EmissionColor: [glow[0], glow[1], glow[2], 1] } : {}) },
        };
        mesh.material = createStylizedLit(proxy, environment);
      });
      return gltf.scene;
    } catch (e) {
      console.warn(`[rooms] ${id} 载入失败，挑战房留用程序化占位`, e);
      return null;
    } finally {
      draco.dispose();
    }
  })();
  vaultPropCache.set(id, p);
  return p;
}

interface Target { mesh: THREE.Object3D; box: unknown; at: THREE.Vector3; alive: boolean; glow?: THREE.Mesh; lit?: boolean }

class VaultChallenge {
  private readonly group = new THREE.Group();
  private readonly own: { dispose(): void }[] = [];
  private readonly mobs: IEnemy[] = [];
  private readonly pending: { at: number; fn: () => void }[] = [];
  private readonly targets: Target[] = [];
  private wave = 0;
  private clock = 0;
  private left: number;
  private lastTold = 99;
  private over = false;
  // 点灯
  private order: number[] = [];
  private step = 0;
  private showing = -1;
  private showAt = 0;
  private waitMobs = false;
  private mistakes = 0;

  constructor(private readonly ctx: GameContext, parent: THREE.Object3D, private readonly plan: VaultPlan, private readonly site: VaultSite, private readonly finish: (win: boolean) => void) {
    parent.add(this.group);
    this.left = plan.seconds;
    let s = (site.seed ^ 0x33c1) >>> 0;
    const r = (): number => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
    if (plan.kind === 'guardian') this.at(1.2, () => this.spawnWave(0));
    else if (plan.kind === 'urns') {
      // 八只鎏金瓮：沿窟壁一圈，离墙 3 m 左右
      const c = site.center, n = 8, a0 = r() * Math.PI * 2;
      for (let i = 0; i < n; i++) {
        const a = a0 + (i + (r() - 0.5) * 0.5) / n * Math.PI * 2;
        let p = c.clone();
        for (let d = 3; d < 20; d += 0.8) {
          const q = new THREE.Vector3(c.x + Math.cos(a) * d, 0, c.z + Math.sin(a) * d * 0.8);
          if (!inPoly(q, site.outline) || this.nearWall(q, 2.6)) break;
          p = q;
        }
        if (p.distanceTo(site.chest) < 3 || p.distanceTo(site.enter) < 3) p.lerp(c, 0.3);
        p.y = site.ground([p.x, p.z]);
        this.addUrn(p);
      }
      this.at(1.5, () => this.spawnWave(0));
      this.at(plan.seconds * 0.5, () => { if (!this.over) this.spawnWave(1); });
      ctx.ui?.toast?.(`破瓮 · ${plan.seconds} 秒 · 鎏金瓮 ${n} 只`, '#ffcf6a');
    } else {
      // 四盏长明灯：棺台前一字排开的四个方位
      const c = site.center, dirs: V2[] = [[-5.4, -4.6], [5.4, -4.6], [5.4, 4.6], [-5.4, 4.6]];
      dirs.forEach(d => {
        const p = new THREE.Vector3(c.x + d[0], 0, c.z + d[1]);
        p.y = site.ground([p.x, p.z]);
        this.addLamp(p);
      });
      this.order = [0, 1, 2, 3].sort(() => r() - 0.5);
      this.showAt = 1.6;
      this.showing = 0;
    }
  }

  /** 点灯：已经点亮了几盏（别的挑战 −1） */
  get litLamps(): number {
    return this.plan.kind === 'lamps' ? this.targets.reduce((n, t) => n + (t.lit ? 1 : 0), 0) : -1;
  }

  private nearWall(p: THREE.Vector3, d: number): boolean {
    const o = this.site.outline;
    for (let i = 0, j = o.length - 1; i < o.length; j = i++) {
      const ax = o[j][0], az = o[j][1], bx = o[i][0], bz = o[i][1], dx = bx - ax, dz = bz - az;
      const t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / (dx * dx + dz * dz || 1)));
      if (Math.hypot(p.x - ax - dx * t, p.z - az - dz * t) < d) return true;
    }
    return false;
  }

  private at(delay: number, fn: () => void): void { this.pending.push({ at: this.clock + delay, fn }); }

  /** 出一波：先在地上亮预警圈，0.9 s 后现身。出生点取地窟的入场点，离人 6 m 以上的优先 */
  private spawnWave(k: number): void {
    const list = this.plan.waves[k];
    if (!list) return;
    const ctx = this.ctx, player = ctx.player.position;
    const pts = [...this.site.spawns].sort((a, b) => b.distanceTo(player) - a.distanceTo(player));
    let i = 0;
    for (const e of list) for (let c = 0; c < e.count; c++) {
      let p: THREE.Vector3;
      if (e.bier) {
        // 棺台上起来的那只：站在棺台正中、往入口那边挪半步（面朝进来的人）
        p = this.site.chest.clone().lerp(this.site.enter, 0.12);
      } else {
        const base = pts[i++ % Math.max(1, Math.min(pts.length, 3))] ?? this.site.center;
        p = base.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3, 0, (Math.random() - 0.5) * 3));
        if (!inPoly(p, this.site.outline) || this.nearWall(p, 1.6)) p.copy(base);
      }
      p.y = this.site.ground([p.x, p.z]);
      const big = e.elite || e.bier;
      ctx.fx?.groundWarning?.(p, big ? (e.bier ? 3.2 : 2.2) : 1.3, e.bier ? 1.6 : 0.9, big ? 0xff5a2a : 0xffb040);
      if (e.bier) {
        // 棺台裂开：金尘、一圈震波、石屑
        ctx.fx?.ring?.(_v.copy(p).setY(p.y + 0.1), 6, 0xffc860, 1.2);
        ctx.fx?.burst?.(_v.copy(p).setY(p.y + 0.6), 0xffd27a, 30, 5, 1.1, 0.25, -1);
        ctx.audio?.play?.('boss_slam', { position: p, volume: 0.6, pitch: 0.7 });
      }
      this.at((e.bier ? 1.6 : 0.9) + c * 0.12, () => {
        if (this.over) return;
        ctx.fx?.spawnEffect?.(p, big ? 0xff5a2a : 0xffb040);
        const m = ctx.enemies.spawn(e.enemy, { position: p.clone(), elite: e.elite, affix: e.affix || undefined, level: ctx.run?.difficulty });
        if (m) this.mobs.push(m);
      });
    }
    ctx.audio?.play?.('enemy_spawn');
  }

  private mobsAlive(): number { return this.mobs.reduce((n, m) => n + (m.alive ? 1 : 0), 0); }

  // ── 破瓮 ──
  private addUrn(p: THREE.Vector3): void {
    const pts = [[0, 0], [0.34, 0], [0.5, 0.3], [0.56, 0.62], [0.44, 0.96], [0.26, 1.08], [0.3, 1.2], [0.36, 1.26]].map(v => new THREE.Vector2(v[0], v[1]));
    const geo = new THREE.LatheGeometry(pts, 12), mat = new THREE.MeshStandardMaterial({ color: 0xc9983a, roughness: 0.38, metalness: 0.85, emissive: 0x7a4a08, emissiveIntensity: 0.9 });
    this.own.push(geo, mat);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(p);
    mesh.castShadow = true;
    const glowMat = new THREE.MeshBasicMaterial({ map: softGlow(), color: GOLD, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55 });
    const glowGeo = new THREE.PlaneGeometry(2.6, 2.6);
    this.own.push(glowMat, glowGeo);
    const glow = new THREE.Mesh(glowGeo, glowMat);
    glow.position.set(p.x, p.y + 0.08, p.z);
    glow.rotation.x = -Math.PI / 2;
    this.group.add(mesh, glow);
    const t: Target = { mesh, box: null, at: p.clone(), alive: true, glow };
    const yaw = Math.atan2(this.site.center.x - p.x, this.site.center.z - p.z);
    void vaultProp('urn', this.site.environment).then(src => {
      if (!src || this.over || !t.alive) return;
      const model = src.clone();
      model.position.copy(p);
      model.rotation.y = yaw;
      this.group.add(model);
      mesh.removeFromParent();
      t.mesh = model;
    });
    const world = this.ctx.world as unknown as WorldLike;
    const box = world.addBox?.(p.x - 0.55, p.y, p.z - 0.55, p.x + 0.55, p.y + 1.3, p.z + 0.55, 'room-urn', false);
    if (box) { box.onHit = () => this.breakUrn(t); t.box = box; }
    this.targets.push(t);
  }

  private breakUrn(t: Target): void {
    if (!t.alive || this.over) return;
    t.alive = false;
    t.mesh.visible = false;
    if (t.glow) t.glow.visible = false;
    (this.ctx.world as unknown as WorldLike).remove?.(t.box);
    t.box = null;
    const ctx = this.ctx;
    ctx.fx?.burst?.(_v.copy(t.at).setY(t.at.y + 0.7), 0xffd27a, 26, 5, 0.8, 0.1, -9);
    (ctx.loot as unknown as { dropCoins?(pos: THREE.Vector3, amount: number): void } | undefined)?.dropCoins?.(_v, 8);
    ctx.audio?.play?.('pickup_coin');
    const rest = this.targets.filter(x => x.alive).length;
    if (rest > 0) ctx.ui?.toast?.(`鎏金瓮 还剩 ${rest} 只 · ${Math.ceil(this.left)} 秒`, '#ffcf6a');
    else this.end(true);
  }

  // ── 点灯 ──
  private addLamp(p: THREE.Vector3): void {
    const baseGeo = new THREE.CylinderGeometry(0.34, 0.46, 1.5, 8), bowlGeo = new THREE.CylinderGeometry(0.62, 0.3, 0.36, 10);
    const mat = new THREE.MeshStandardMaterial({ color: 0x6b5a48, roughness: 0.95, metalness: 0, flatShading: true });
    const flameMat = new THREE.MeshBasicMaterial({ map: softGlow(), color: 0x7a5a3a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.5 });
    const flameGeo = new THREE.PlaneGeometry(1.5, 2.1);
    this.own.push(baseGeo, bowlGeo, mat, flameMat, flameGeo);
    const g = new THREE.Group();
    const base = new THREE.Mesh(baseGeo, mat), bowl = new THREE.Mesh(bowlGeo, mat), flame = new THREE.Mesh(flameGeo, flameMat);
    base.position.y = 0.75;
    bowl.position.y = 1.66;
    flame.position.y = 2.5;
    base.castShadow = true;
    g.add(base, bowl, flame);
    g.position.copy(p);
    this.group.add(g);
    // 只转模型、不转整组：火苗在 update 里直接抄镜头的朝向（本地 = 世界），组一转火苗就不朝镜头了
    const yaw = Math.atan2(this.site.center.x - p.x, this.site.center.z - p.z);
    void vaultProp('lamp', this.site.environment).then(src => {
      if (!src || this.over) return;
      base.removeFromParent();
      bowl.removeFromParent();
      const model = src.clone();
      model.rotation.y = yaw;
      g.add(model);
    });
    const t: Target = { mesh: g, box: null, at: p.clone(), alive: true, glow: flame, lit: false };
    const world = this.ctx.world as unknown as WorldLike, idx = this.targets.length;
    const box = world.addBox?.(p.x - 0.6, p.y, p.z - 0.6, p.x + 0.6, p.y + 2.6, p.z + 0.6, 'room-lamp', false);
    if (box) { box.onHit = () => this.hitLamp(idx); t.box = box; }
    this.targets.push(t);
  }

  private setLamp(i: number, mode: 'off' | 'show' | 'lit'): void {
    const t = this.targets[i], m = (t.glow as THREE.Mesh).material as THREE.MeshBasicMaterial;
    t.lit = mode === 'lit';
    m.color.setHex(mode === 'off' ? 0x7a5a3a : mode === 'show' ? 0xfff0c0 : 0xffb030);
    m.opacity = mode === 'off' ? 0.45 : 1;
    (t.glow as THREE.Mesh).scale.setScalar(mode === 'off' ? 1 : mode === 'show' ? 1.9 : 1.5);
  }

  private hitLamp(i: number): void {
    if (this.over || this.showing >= 0 || this.waitMobs || this.targets[i].lit) return;
    const ctx = this.ctx, t = this.targets[i];
    if (this.order[this.step] === i) {
      this.setLamp(i, 'lit');
      this.step++;
      ctx.fx?.burst?.(_v.copy(t.at).setY(t.at.y + 2.4), 0xffd27a, 18, 3, 0.7, 0.09, 2);
      ctx.audio?.play?.('pickup_coin');
      if (this.step >= this.order.length) this.end(true);
      return;
    }
    // 打错：灯全灭，涌一波伏兵，打完再亮一遍顺序
    this.mistakes++;
    this.step = 0;
    for (let k = 0; k < this.targets.length; k++) this.setLamp(k, 'off');
    ctx.fx?.burst?.(_v.copy(t.at).setY(t.at.y + 2.4), 0xff5a2a, 22, 4, 0.7, 0.1, -2);
    ctx.fx?.shake?.(0.3, 0.25);
    ctx.ui?.toast?.('顺序错了——墓里的东西醒了一批', '#ff8a6a');
    this.spawnWave((this.mistakes - 1) % this.plan.waves.length);
    this.waitMobs = true;
  }

  private end(win: boolean): void {
    if (this.over) return;
    this.over = true;
    // 剩下的小怪跟着散掉：这时候场上只有地窟自己刷的怪（有别的仗在打不让进地窟），整场清掉；还在预警圈里没现身的那几只不出了（over）
    if (this.mobs.some(m => m.alive)) {
      for (const m of this.mobs) if (m.alive) this.ctx.fx?.deathEffect?.(m.position, 0xffc24a, 1);
      this.ctx.enemies.killAll();
    }
    for (const t of this.targets) if (t.box) { (this.ctx.world as unknown as WorldLike).remove?.(t.box); t.box = null; }
    this.finish(win);
  }

  update(dt: number, t: number): void {
    this.clock += dt;
    for (let i = this.pending.length - 1; i >= 0; i--) if (this.pending[i].at <= this.clock) this.pending.splice(i, 1)[0].fn();
    // 灯的火苗朝着镜头、轻轻晃
    const cam = (this.ctx as unknown as { camera?: THREE.Camera }).camera;
    for (const x of this.targets) {
      if (!x.glow || this.plan.kind !== 'lamps') continue;
      if (cam) x.glow.quaternion.copy(cam.quaternion);
      x.glow.position.y = 2.5 + Math.sin(t * 9 + x.at.x) * 0.05;
    }
    if (this.over) return;
    if (!this.ctx.player.alive) return;
    const idle = this.pending.length === 0 && this.mobsAlive() === 0;
    if (this.plan.kind === 'guardian') {
      if (idle && this.clock > 2) {
        if (this.wave + 1 < this.plan.waves.length) {
          this.wave++;
          const last = this.wave === this.plan.waves.length - 1;
          if (last) this.ctx.ui?.toast?.('棺台上的东西起来了', '#ff8a6a');
          this.at(last ? 1.6 : 1, () => this.spawnWave(this.wave));
        } else this.end(true);
      }
    } else if (this.plan.kind === 'urns') {
      this.left -= dt;
      const sec = Math.ceil(this.left);
      if (sec !== this.lastTold && (sec === 20 || sec === 10 || (sec <= 5 && sec > 0))) {
        this.lastTold = sec;
        this.ctx.ui?.toast?.(`破瓮 · 还剩 ${sec} 秒`, sec <= 5 ? '#ff8a6a' : '#ffcf6a');
      }
      if (this.left <= 0) this.end(false);
    } else {
      // 点灯：先按顺序各亮 0.7 s 给人看
      if (this.waitMobs && idle) { this.waitMobs = false; this.showing = 0; this.showAt = this.clock + 1.2; }
      if (this.showing >= 0 && this.clock >= this.showAt) {
        for (let k = 0; k < this.targets.length; k++) this.setLamp(k, 'off');
        if (this.showing < this.order.length) {
          this.setLamp(this.order[this.showing], 'show');
          this.ctx.audio?.play?.('telegraph');
          this.showing++;
          this.showAt = this.clock + 0.75;
        } else {
          this.showing = -1;
          this.ctx.ui?.toast?.('照着刚才亮的顺序打', '#ffcf6a');
        }
      }
    }
  }

  dispose(): void {
    this.over = true;
    for (const t of this.targets) if (t.box) (this.ctx.world as unknown as WorldLike).remove?.(t.box);
    this.group.removeFromParent();
    for (const x of this.own) x.dispose();
  }
}
