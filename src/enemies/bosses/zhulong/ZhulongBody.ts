/**
 * 烛龙的场地件和身子（程序化）：
 *   · 石柱：湖心一根八棱砂岩柱（12 m，带一圈壁画带），烛龙绕着它盘一圈多（1.3 圈）；四根盐柱散在场边（躲日光的影子）。都有碰撞（挡人、挡子弹、挡日光）。
 *   · 身子：一根管子（贴图是身子四视图绕圆柱展开的 public/assets/desert/zhulong_body.webp：红鳞、金白腹甲、画着卷云的金箍），
 *     从尾梢起：尾巴贴在盐地上伸出去 16 m（越往梢越细，跳得过）→ 绕石柱盘 1.3 圈、慢慢升高 → 往外一拐竖起来，顶端正好接头颈模型的金箍。
 *     背上一排鳍。黑夜里金箍自发光（emissive 走 _glow 遮罩）。
 *   · 尾扫时尾巴绕盘身的起点转（tailSwing，弧度）；命中、影子、挡人都按身子的一串胶囊算。
 * 纯表现 + 几何查询，不碰战斗数值。
 */
import * as THREE from 'three';
import type { GameContext } from '../../../core/types';
import type { StaticBox } from '../../../world/Collision';
import { rayCapsuleEnter } from '../../../combat/HitZone';
import { ZhulongPalette } from './ZhulongPlans';

const RINGS = 220;
const SIDES = 18;
/** 贴图一段（金箍正中到下一道正中）长多少个身子半径（serpent_body_texture.py 的输出） */
const TILE_R = 2.509;
/** 绕石柱盘几圈 */
const TURNS = 1.3;

const _t = new THREE.Vector3(), _n = new THREE.Vector3(), _b = new THREE.Vector3();
const _a = new THREE.Vector3(), _c = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3();
const smooth = (t: number): number => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

let maps: { map: THREE.Texture; mr: THREE.Texture; glow: THREE.Texture } | null = null;
/** 三张贴图载完（或载失败）了几张：没载完的贴图画出来是黑的，身子先藏着 */
let mapsSettled = 0;
function bodyMaps(): typeof maps {
  if (maps || typeof document === 'undefined') return maps;
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  const load = (f: string, srgb: boolean): THREE.Texture => {
    const t = new THREE.TextureLoader().load(`${base}assets/desert/${f}`, () => { mapsSettled++; }, undefined, err => { mapsSettled++; console.warn('[zhulong] 身子贴图没载上', f, err); });
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  maps = { map: load('zhulong_body.webp', true), mr: load('zhulong_body_mr.webp', false), glow: load('zhulong_body_glow.webp', true) };
  return maps;
}

/** 鳍：侧面是一片弯刀形，厚 1（局部 y = 朝外，z = 沿身子往头那边） */
function finGeometry(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.55, 0);
  s.quadraticCurveTo(-0.35, 0.65, 0.25, 1.0);
  s.quadraticCurveTo(0.05, 0.45, 0.5, 0);
  s.lineTo(-0.55, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: 1, bevelEnabled: false, curveSegments: 6 });
  // Shape 在 xy 平面：x → 沿身子（z），y → 朝外（y），挤出方向 z → 厚度（x）
  g.translate(0, 0, -0.5);
  g.applyMatrix4(new THREE.Matrix4().set(0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 1));
  g.computeVertexNormals();
  return g;
}

export class ZhulongBody {
  readonly group = new THREE.Group();
  /** 头颈模型金箍底的世界位置、朝外的方向（弧度，facing 约定：0 = +Z） */
  readonly top = new THREE.Vector3();
  outwardYaw = 0;
  /** 尾扫：尾巴绕盘身起点转了多少（弧度）、抬起多高（米） */
  tailSwing = 0;
  tailLift = 0;
  /** 金箍的自发光（0 白天、1 黑夜） */
  glow = 0;
  /** 自发光再乘多少（黑夜压低了曝光：金箍的自发光走色调映射，按曝光补回来） */
  glowBoost = 1;
  /** 倒下以后整条往盐里沉多少（米） */
  sink = 0;
  readonly rb: number;
  readonly pts = new Float32Array((RINGS + 1) * 3);
  readonly rad = new Float32Array(RINGS + 1);
  readonly arc = new Float32Array(RINGS + 1);
  /** 每一圈的「尾巴权重」：尾梢 1、盘身 0（尾扫只看这一段） */
  readonly tailW = new Float32Array(RINGS + 1);
  readonly tile: number;
  private readonly geo: THREE.BufferGeometry;
  readonly mat: THREE.MeshStandardMaterial;
  private readonly fins: THREE.InstancedMesh;
  private readonly finMat: THREE.MeshStandardMaterial;
  private readonly finCount: number;
  private readonly boxes: StaticBox[] = [];
  private readonly pillars: THREE.Object3D[] = [];
  private readonly pillarY0: number[] = [];
  private readonly ownGeos: THREE.BufferGeometry[] = [];
  private readonly ownMats: THREE.Material[] = [];
  private readonly C: THREE.Vector3;
  private readonly Rc: number;
  private readonly aS: number;
  private readonly aT0: number;
  private time = 0;

  constructor(private readonly ctx: GameContext, center: THREE.Vector3, rb: number, facingOut: number) {
    this.C = center.clone();
    this.rb = rb;
    this.tile = TILE_R * rb;
    const pillarR = 2.3;
    this.Rc = pillarR + rb + 0.2;
    // 盘身起点、尾巴伸出去的方向：尾巴朝「朝外」的反面一侧，头颈在朝外那一侧
    // 盘 1.3 圈：头颈竖起来的地方（盘身终点 + 0.2）正对着人进来的方向，尾巴从侧后方（约 −100°）伸出去
    this.aS = facingOut - 0.2 - Math.PI * 2 * TURNS;
    this.aT0 = this.aS + 0.25;
    const m = bodyMaps();
    this.mat = new THREE.MeshStandardMaterial({
      color: 0xf4e6dc, map: m?.map ?? null, roughnessMap: m?.mr ?? null, metalnessMap: m?.mr ?? null, roughness: m ? 1 : 0.6, metalness: m ? 0.4 : 0,
      emissive: new THREE.Color(ZhulongPalette.Band), emissiveMap: m?.glow ?? null, emissiveIntensity: 0,
    });
    this.ownMats.push(this.mat);
    const vtx = (RINGS + 1) * (SIDES + 1);
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vtx * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(vtx * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(vtx * 2), 2).setUsage(THREE.DynamicDrawUsage));
    const idx: number[] = [];
    for (let i = 0; i < RINGS; i++) for (let j = 0; j < SIDES; j++) {
      const a = i * (SIDES + 1) + j, b = a + SIDES + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    this.geo.setIndex(idx);
    this.ownGeos.push(this.geo);
    const mesh = new THREE.Mesh(this.geo, this.mat);
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    // 鳍：沿背脊每 2.2 m 一片
    const fg = finGeometry();
    this.ownGeos.push(fg);
    this.finMat = new THREE.MeshStandardMaterial({ color: ZhulongPalette.Fin, roughness: 0.55, metalness: 0.05, emissive: new THREE.Color(0x401010), emissiveIntensity: 0 });
    this.ownMats.push(this.finMat);
    this.finCount = 34;
    this.fins = new THREE.InstancedMesh(fg, this.finMat, this.finCount);
    this.fins.frustumCulled = false;
    this.fins.castShadow = true;
    this.group.add(this.fins);
    this.buildPillars(pillarR, facingOut);
    ctx.stageGroup.add(this.group);
    this.group.visible = !m || mapsSettled >= 3;
    this.rebuild();
  }

  // ───────────── 石柱、盐柱 ─────────────

  private ground(x: number, z: number): number {
    const g = this.ctx.world.groundHeight(x, z, this.C.y + 6, 0);
    return Number.isFinite(g) && g < this.C.y + 4 ? g : this.C.y;
  }

  private buildPillars(pillarR: number, facingOut: number): void {
    const C = this.C;
    const stone = new THREE.MeshStandardMaterial({ color: ZhulongPalette.Pillar, roughness: 0.92, flatShading: true });
    const band = new THREE.MeshStandardMaterial({ color: 0x6f9c86, roughness: 0.85, flatShading: true });
    const red = new THREE.MeshStandardMaterial({ color: 0xb04432, roughness: 0.85, flatShading: true });
    // 盐柱：底部沾着沙（暖黄）往上褪成雪白（顶点色），背光面自己透一点亮（盐是半透的）
    const salt = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.38, metalness: 0, flatShading: true, emissive: new THREE.Color(0x3a3630) });
    const shard = new THREE.MeshStandardMaterial({ color: 0xfbfaf6, roughness: 0.25, flatShading: true, emissive: new THREE.Color(0x4a4640), transparent: true, opacity: 0.92 });
    this.ownMats.push(shard);
    this.ownMats.push(stone, band, red, salt);
    // 湖心石柱：八棱、下粗上细，顶上一块方帽，中段一圈青绿壁画带、上下两道朱红线
    const H = 12;
    const col = new THREE.Group();
    const add = (g: THREE.BufferGeometry, m: THREE.Material, y: number): void => {
      this.ownGeos.push(g);
      const mesh = new THREE.Mesh(g, m);
      mesh.position.y = y;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      col.add(mesh);
    };
    add(new THREE.CylinderGeometry(pillarR * 0.92, pillarR * 1.08, H, 8), stone, H / 2);
    add(new THREE.CylinderGeometry(pillarR * 1.02, pillarR * 1.02, 2.2, 8), band, 6.4);
    add(new THREE.CylinderGeometry(pillarR * 1.04, pillarR * 1.04, 0.3, 8), red, 5.2);
    add(new THREE.CylinderGeometry(pillarR * 1.04, pillarR * 1.04, 0.3, 8), red, 7.6);
    add(new THREE.BoxGeometry(pillarR * 2.4, 0.9, pillarR * 2.4), stone, H + 0.45);
    add(new THREE.CylinderGeometry(pillarR * 1.3, pillarR * 1.5, 0.8, 8), stone, 0.4);
    col.position.set(C.x, C.y, C.z);
    this.group.add(col);
    this.pillars.push(col);
    this.pillarY0.push(C.y);
    this.boxes.push(this.ctx.world.addFromBottom(C.x, C.y - 0.5, C.z, pillarR * 2, H + 1.4, pillarR * 2, 'zhulong_pillar'));
    // 四根盐柱：场边一圈（半径 19–23 m，在尾扫够不着的地方），躲日光用
    for (let k = 0; k < 4; k++) {
      const a = facingOut + (k - 1.5) * 0.85;
      const r = 19 + (k % 2) * 3;
      const x = C.x + Math.sin(a) * r, z = C.z + Math.cos(a) * r, gy = this.ground(x, z);
      const h = 7 + (k % 3) * 1.2, w = 1.6 + (k % 2) * 0.4;
      const g = new THREE.CylinderGeometry(w * 0.7, w, h, 6, 3);
      const pos = g.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        // 盐柱不规整：每一圈点往外鼓一点、扭一点
        const y = pos.getY(i);
        const j = Math.sin(y * 1.7 + k) * 0.12 + Math.sin(i * 2.3) * 0.06;
        pos.setX(i, pos.getX(i) * (1 + j));
        pos.setZ(i, pos.getZ(i) * (1 - j));
      }
      g.computeVertexNormals();
      const vc = new Float32Array(pos.count * 3);
      const sand = new THREE.Color(0xd8bf94), white = new THREE.Color(0xf7f5ef), cc = new THREE.Color();
      for (let i = 0; i < pos.count; i++) {
        const t = Math.min(1, Math.max(0, (pos.getY(i) + h / 2) / (h * 0.45)));
        cc.copy(sand).lerp(white, t * t * (3 - 2 * t));
        vc[i * 3] = cc.r; vc[i * 3 + 1] = cc.g; vc[i * 3 + 2] = cc.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(vc, 3));
      this.ownGeos.push(g);
      const mesh = new THREE.Mesh(g, salt);
      mesh.position.set(x, gy + h / 2 - 0.3, z);
      mesh.rotation.y = a;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.pillars.push(mesh);
      this.pillarY0.push(mesh.position.y);
      this.boxes.push(this.ctx.world.addFromBottom(x, gy - 0.3, z, w * 1.5, h, w * 1.5, 'zhulong_salt'));
      // 柱脚一圈盐晶（斜插在地上的长八面体）
      for (let s = 0; s < 6; s++) {
        const sa = a + s * 1.05 + k, sr = w * (0.9 + (s % 3) * 0.25), sh = 0.7 + ((s * 7 + k * 3) % 5) * 0.28;
        const sg = new THREE.OctahedronGeometry(1, 0);
        sg.scale(0.22 + (s % 2) * 0.08, sh, 0.22);
        this.ownGeos.push(sg);
        const sm = new THREE.Mesh(sg, shard);
        const sx = x + Math.sin(sa) * sr, sz = z + Math.cos(sa) * sr;
        sm.position.set(sx, this.ground(sx, sz) + sh * 0.35, sz);
        sm.rotation.set(Math.sin(sa) * 0.45, sa, Math.cos(sa) * 0.45);
        sm.castShadow = true;
        this.group.add(sm);
        this.pillars.push(sm);
        this.pillarY0.push(sm.position.y);
      }
    }
  }

  /** 撤掉石柱的碰撞（倒下以后柱子往盐里沉） */
  removeColliders(): void {
    for (const b of this.boxes) this.ctx.world.remove(b);
    this.boxes.length = 0;
  }

  // ───────────── 身子的中心线 ─────────────

  private readonly ctrl: THREE.Vector3[] = [];

  private controlPoints(): THREE.Vector3[] {
    const C = this.C, rb = this.rb, Rc = this.Rc;
    const out = this.ctrl;
    out.length = 0;
    const P = (r: number, a: number, y: number): THREE.Vector3 => new THREE.Vector3(C.x + Math.sin(a) * r, y, C.z + Math.cos(a) * r);
    // 尾巴：尾梢在 16 m 外，贴地往里伸到盘身起点（尾扫时整段绕盘身起点转，越往梢转得越多）
    const nT = 8;
    for (let k = 0; k <= nT; k++) {
      const u = k / nT;
      const a = this.aT0 + this.tailSwing * (1 - u) ** 1.2 + (this.aS - this.aT0) * u;
      const r = mix(16, Rc + 0.3, u);
      const x = C.x + Math.sin(a) * r, z = C.z + Math.cos(a) * r;
      const rr = rb * (0.25 + 0.75 * smooth(u * 1.4));
      out.push(new THREE.Vector3(x, this.ground(x, z) + rr * 0.55 + this.tailLift * (1 - u) ** 0.8 * Math.sin(Math.min(1, u * 3) * Math.PI * 0.5 + 0.6), z));
    }
    // 盘身：绕石柱 1.3 圈，从贴地升到 3 m
    const nC = 16;
    for (let k = 1; k <= nC; k++) {
      const u = k / nC;
      out.push(P(Rc, this.aS + Math.PI * 2 * TURNS * u, C.y + mix(rb * 0.95, 3.0, smooth(u))));
    }
    // 往外一拐、竖起来：最后两个点同一个水平位置（顶端切线竖直，正好接头颈的金箍）
    const aE = this.aS + Math.PI * 2 * TURNS;
    out.push(P(Rc + 0.9, aE + 0.1, C.y + 3.4));
    out.push(P(Rc + 1.6, aE + 0.16, C.y + 3.9));
    const topA = aE + 0.2, topR = Rc + 1.9;
    out.push(P(topR, topA, C.y + 4.4));
    out.push(P(topR, topA, C.y + 5.0));
    this.top.copy(out[out.length - 1]);
    this.outwardYaw = topA;
    return out;
  }

  /** 每帧：按尾扫、下沉重摆中心线，扫管子、摆鳍 */
  update(dt: number): void {
    this.time += dt;
    if (!this.group.visible && (mapsSettled >= 3 || this.time > 1.5)) this.group.visible = true;
    this.mat.emissiveIntensity = 1.8 * this.glow * this.glowBoost;
    this.finMat.emissiveIntensity = 0.6 * this.glow * this.glowBoost;
    for (const [i, p] of this.pillars.entries()) if (i > 0 || this.sink > 0) p.position.y = this.pillarY0[i] - this.sink * (i === 0 ? 1.3 : 1);
    this.rebuild();
  }

  private rebuild(): void {
    const cp = this.controlPoints();
    const curve = new THREE.CatmullRomCurve3(cp, false, 'centripetal');
    const pts = curve.getSpacedPoints(RINGS);
    const L = curve.getLength();
    const breathe = 1 + 0.02 * Math.sin(this.time * 1.3);
    for (let i = 0; i <= RINGS; i++) {
      const f = i / RINGS;
      this.pts[i * 3] = pts[i].x;
      this.pts[i * 3 + 1] = pts[i].y - this.sink;
      this.pts[i * 3 + 2] = pts[i].z;
      this.rad[i] = this.rb * (f < 0.3 ? 0.22 + 0.78 * smooth(f / 0.3) : 1) * (f > 0.3 ? breathe : 1);
      this.arc[i] = f * L;
      this.tailW[i] = Math.max(0, 1 - f / 0.24);
    }
    this.writeTube();
  }

  private writeTube(): void {
    const pos = this.geo.getAttribute('position') as THREE.BufferAttribute;
    const nor = this.geo.getAttribute('normal') as THREE.BufferAttribute;
    const uv = this.geo.getAttribute('uv') as THREE.BufferAttribute;
    const Pp = pos.array as Float32Array, Nn = nor.array as Float32Array, U = uv.array as Float32Array;
    const pts = this.pts;
    let fin = 0, nextFin = 0.12;
    for (let i = 0; i <= RINGS; i++) {
      const i0 = Math.max(0, i - 1), i1 = Math.min(RINGS, i + 1);
      _t.set(pts[i1 * 3] - pts[i0 * 3], pts[i1 * 3 + 1] - pts[i0 * 3 + 1], pts[i1 * 3 + 2] - pts[i0 * 3 + 2]);
      if (_t.lengthSq() < 1e-10) _t.set(0, 1, 0);
      _t.normalize();
      // 背脊方向：尾梢处朝天，之后平行移动
      if (i === 0) _n.set(0, 1, 0);
      _n.addScaledVector(_t, -_n.dot(_t));
      if (_n.lengthSq() < 1e-8) _n.set(1, 0, 0).addScaledVector(_t, -_t.x);
      _n.normalize();
      _b.crossVectors(_t, _n);
      const r = this.rad[i], v = this.arc[i] / this.tile;
      for (let j = 0; j <= SIDES; j++) {
        const a = (j / SIDES) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        const k = i * (SIDES + 1) + j;
        const nx = ca * _n.x + sa * _b.x, ny = ca * _n.y + sa * _b.y, nz = ca * _n.z + sa * _b.z;
        Pp[k * 3] = pts[i * 3] + nx * r; Pp[k * 3 + 1] = pts[i * 3 + 1] + ny * r; Pp[k * 3 + 2] = pts[i * 3 + 2] + nz * r;
        Nn[k * 3] = nx; Nn[k * 3 + 1] = ny; Nn[k * 3 + 2] = nz;
        U[k * 2] = j / SIDES; U[k * 2 + 1] = v;
      }
      // 鳍：沿背脊（离头颈的金箍 2 m 内不放，那儿接模型自己的鳍）
      const f = i / RINGS;
      if (fin < this.finCount && f >= nextFin && f < 0.96) {
        nextFin += 0.84 / this.finCount;
        const s = r * (0.75 + 0.15 * Math.sin(i));
        _a.set(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]).addScaledVector(_n, r * 0.86);
        _m.makeBasis(_b, _n, _t);
        _q.setFromRotationMatrix(_m);
        _m.compose(_a, _q, _s.set(r * 0.16, s, r * 1.2));
        this.fins.setMatrixAt(fin++, _m);
      }
    }
    for (; fin < this.finCount; fin++) this.fins.setMatrixAt(fin, _m.makeScale(0, 0, 0));
    this.fins.instanceMatrix.needsUpdate = true;
    pos.needsUpdate = true;
    nor.needsUpdate = true;
    uv.needsUpdate = true;
  }

  // ───────────── 查询 ─────────────

  /** 射线打身子：返回最近的距离和打中那一圈的序号；不中 null */
  raycast(o: THREE.Vector3, d: THREE.Vector3, maxDist: number): { t: number; ring: number } | null {
    let best = -1, ring = -1;
    for (let i = 0; i < RINGS; i += 3) {
      const j = Math.min(RINGS, i + 3);
      const r = Math.max(this.rad[i], this.rad[j]);
      _a.set(this.pts[i * 3], this.pts[i * 3 + 1], this.pts[i * 3 + 2]);
      _c.set(this.pts[j * 3], this.pts[j * 3 + 1], this.pts[j * 3 + 2]);
      const t = rayCapsuleEnter(o, d, _a, _c, r, maxDist);
      if (t >= 0 && (best < 0 || t < best)) { best = t; ring = i; }
    }
    return best >= 0 ? { t: best, ring } : null;
  }

  /** 打中的那一点是不是在金箍上（贴图一段里金箍占两头各一成） */
  onBand(ring: number, point: THREE.Vector3): boolean {
    // 用最近的一圈的弧长算：沿身子的位置 / 一段长度的小数部分
    let best = ring, bd = Infinity;
    for (let i = Math.max(0, ring - 3); i <= Math.min(RINGS, ring + 6); i++) {
      const d = (this.pts[i * 3] - point.x) ** 2 + (this.pts[i * 3 + 1] - point.y) ** 2 + (this.pts[i * 3 + 2] - point.z) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    const f = (this.arc[best] / this.tile) % 1;
    return f < 0.11 || f > 0.89;
  }

  /** 一条线段穿不穿过身子（影子：人到太阳的方向被身子挡住） */
  blocks(a: THREE.Vector3, dir: THREE.Vector3, maxDist: number): boolean {
    return this.raycast(a, dir, maxDist) !== null;
  }

  /** 尾巴那一段（尾扫）离 p 最近的距离、那儿的半径和顶面高 */
  tailNear(p: THREE.Vector3): { d: number; r: number; top: number } {
    let best = Infinity, r = 0, top = -Infinity;
    for (let i = 0; i <= RINGS; i += 2) {
      if (this.tailW[i] <= 0) break;
      const dx = this.pts[i * 3] - p.x, dz = this.pts[i * 3 + 2] - p.z, d = Math.hypot(dx, dz);
      if (d < best) { best = d; r = this.rad[i]; top = this.pts[i * 3 + 1] + this.rad[i]; }
    }
    return { d: best, r, top };
  }

  /** 人贴着身子：往外推的方向和压进去多深（只看人这一层高度的那几段） */
  pushOut(p: THREE.Vector3, pr: number, ph: number, out: THREE.Vector3): number {
    let depth = 0;
    out.set(0, 0, 0);
    for (let i = 0; i <= RINGS; i += 2) {
      const r = this.rad[i], y = this.pts[i * 3 + 1];
      if (y + r < p.y + 0.15 || y - r > p.y + ph) continue;
      const dx = p.x - this.pts[i * 3], dz = p.z - this.pts[i * 3 + 2], d = Math.hypot(dx, dz), min = r + pr;
      if (d >= min || d < 1e-4) continue;
      out.x += dx / d * (min - d);
      out.z += dz / d * (min - d);
      depth = Math.max(depth, min - d);
    }
    return depth;
  }

  dispose(): void {
    this.removeColliders();
    this.group.removeFromParent();
    for (const g of this.ownGeos) g.dispose();
    for (const m of this.ownMats) m.dispose();
  }
}
