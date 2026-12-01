/**
 * 第一人称枪模上的折线电弧（2026-12-02，特斯拉连弧铳用）：一道电弧 = 一串折点，每一段画成两片十字交叉的细带
 * （从哪个角度看都有宽度，不用每帧对相机）。
 *
 * 画风（docs/art/fx-style.md 2.1 雷的三阶）：里面一条蓝白亮芯（不走色调映射，亮过泛光阈值），外面套一圈靛紫暗边——
 * 细线没法靠遮盖补，亮沙地、亮天空前只有亮芯会被洗掉，垫了暗边才读得出来。
 *
 * 用法：挂在枪模节点下（坐标就是枪模自己的、缩放前），每帧 begin() → 若干次 bolt() / path() → end()。
 * 几何体按最多 max 段预先分好，重排只改顶点、调绘制范围，不建新物体。折法由调用方给的随机数决定：
 * 想让一道弧隔几十毫秒才重新折一次，就按「第几拍」给随机数下种（{@link seedRandom}），同一拍里每帧折出来的是同一条。
 */
import * as THREE from 'three';

/** 雷的暗边（靛紫，同 fx/guns/ArcChainFx 的 SHOCK_UNDER） */
const EDGE_COLOR = 0x2a2f6e;
/** 暗边比亮芯宽多少倍、再加多少米（细到一两毫米的弧尖也留得住一圈边） */
const EDGE_SCALE = 2.4;
const EDGE_PAD = 0.0016;

let _seed = 1;
/** 给电弧的折法下种（同一个种折出同一条） */
export function seedRandom(n: number): void {
  _seed = (Math.imul(n | 0, 2654435761) ^ 0x9e3779b9) | 0;
  if (_seed === 0) _seed = 1;
}
/** 0–1 的伪随机数（xorshift，跟着 {@link seedRandom} 的种走） */
export function seeded(): number {
  _seed ^= _seed << 13;
  _seed ^= _seed >>> 17;
  _seed ^= _seed << 5;
  return (_seed >>> 0) / 4294967296;
}
/** −1–1 */
const jit = (): number => seeded() * 2 - 1;

const _d = new THREE.Vector3();
const _u = new THREE.Vector3();
const _v = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);
const X = new THREE.Vector3(1, 0, 0);

export class ArcBolts {
  readonly root = new THREE.Group();
  private readonly core: THREE.Mesh;
  private readonly edge: THREE.Mesh;
  private readonly corePos: THREE.BufferAttribute;
  private readonly edgePos: THREE.BufferAttribute;
  private segs = 0;

  /** max = 最多同时画多少段；color = 亮芯的颜色；gain = 亮芯提亮倍数（> 1 吃得到泛光）；owned / cleanup 随枪模释放 */
  constructor(private readonly max: number, owned: THREE.Material[], cleanup: (() => void)[], color = 0xc8f4ff, gain = 2) {
    const index: number[] = [];
    for (let s = 0; s < max; s++) {
      const o = s * 8;
      index.push(o, o + 1, o + 2, o + 1, o + 3, o + 2, o + 4, o + 5, o + 6, o + 5, o + 7, o + 6);
    }
    const make = (mat: THREE.MeshBasicMaterial, order: number, name: string): [THREE.Mesh, THREE.BufferAttribute] => {
      const geo = new THREE.BufferGeometry();
      const pos = new THREE.BufferAttribute(new Float32Array(max * 8 * 3), 3);
      pos.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('position', pos);
      geo.setIndex(index);
      geo.setDrawRange(0, 0);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.name = name;
      mesh.frustumCulled = false; // 顶点每帧在变，包围球不跟着算
      mesh.renderOrder = order;
      this.root.add(mesh);
      owned.push(mat);
      cleanup.push(() => geo.dispose());
      return [mesh, pos];
    };
    // 两层都按半透明排（暗边先、亮芯后）：亮芯要是不透明的，会先画，再被同一位置的暗边盖一层
    const base = { transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false } as const;
    [this.edge, this.edgePos] = make(new THREE.MeshBasicMaterial({ ...base, color: EDGE_COLOR, opacity: 0.62 }), 10, 'fx:arcEdge');
    [this.core, this.corePos] = make(new THREE.MeshBasicMaterial({ ...base, color: new THREE.Color(color).multiplyScalar(gain) }), 11, 'fx:arcCore');
    this.root.name = 'fx:arcBolts';
  }

  /** 这一帧从头排 */
  begin(): void {
    this.segs = 0;
  }

  /**
   * 一道电弧 a → b：分 n 段，中间的折点垂直于连线偏出去最多 jag 米（两端不偏）；w0 → w1 = 起点 / 终点处亮芯的宽度（米）。
   * 折法取当前的随机数种。mid 给了就写进半路的那个折点（从它岔枝用）
   */
  bolt(a: THREE.Vector3, b: THREE.Vector3, n: number, jag: number, w0: number, w1: number, mid?: THREE.Vector3): void {
    _d.subVectors(b, a);
    const len = _d.length();
    if (len < 1e-6) return;
    _d.multiplyScalar(1 / len);
    _u.crossVectors(_d, Math.abs(_d.y) > 0.9 ? X : Y).normalize();
    _v.crossVectors(_d, _u);
    _p.copy(a);
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      _q.copy(a).addScaledVector(_d, len * t);
      if (i < n) _q.addScaledVector(_u, jit() * jag).addScaledVector(_v, jit() * jag).addScaledVector(_d, jit() * jag * 0.35);
      this.segment(_p, _q, w0 + (w1 - w0) * ((i - 1) / n), w0 + (w1 - w0) * t);
      if (mid && i === Math.max(1, n >> 1)) mid.copy(_q);
      _p.copy(_q);
    }
  }

  /** 一段直的：p → q，两端芯宽 wp / wq */
  segment(p: THREE.Vector3, q: THREE.Vector3, wp: number, wq: number): void {
    if (this.segs >= this.max) return;
    _sd.subVectors(q, p);
    if (_sd.lengthSq() < 1e-12) return;
    _sd.normalize();
    _su.crossVectors(_sd, Math.abs(_sd.y) > 0.9 ? X : Y).normalize();
    _sv.crossVectors(_sd, _su);
    const o = this.segs * 8;
    this.quads(this.corePos, o, p, q, wp * 0.5, wq * 0.5);
    this.quads(this.edgePos, o, p, q, wp * 0.5 * EDGE_SCALE + EDGE_PAD, wq * 0.5 * EDGE_SCALE + EDGE_PAD);
    this.segs++;
  }

  private quads(attr: THREE.BufferAttribute, o: number, p: THREE.Vector3, q: THREE.Vector3, hp: number, hq: number): void {
    const a = attr.array as Float32Array;
    let k = o * 3;
    for (const axis of [_su, _sv]) {
      a[k++] = p.x - axis.x * hp; a[k++] = p.y - axis.y * hp; a[k++] = p.z - axis.z * hp;
      a[k++] = p.x + axis.x * hp; a[k++] = p.y + axis.y * hp; a[k++] = p.z + axis.z * hp;
      a[k++] = q.x - axis.x * hq; a[k++] = q.y - axis.y * hq; a[k++] = q.z - axis.z * hq;
      a[k++] = q.x + axis.x * hq; a[k++] = q.y + axis.y * hq; a[k++] = q.z + axis.z * hq;
    }
  }

  /** 排完：交给显卡 */
  end(): void {
    const n = this.segs * 12;
    for (const [mesh, attr] of [[this.core, this.corePos], [this.edge, this.edgePos]] as const) {
      mesh.geometry.setDrawRange(0, n);
      mesh.visible = n > 0;
      if (n > 0) {
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, this.segs * 24);
        attr.needsUpdate = true;
      }
    }
  }

  /** 这一帧画了几段（调试 / 测试读） */
  get count(): number {
    return this.segs;
  }
}

const _sd = new THREE.Vector3();
const _su = new THREE.Vector3();
const _sv = new THREE.Vector3();
