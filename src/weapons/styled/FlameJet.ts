/**
 * 第一人称喷火器的火舌（2026-11-29，朱雀步枪）：开火时从枪口（鸟喙）连续喷出的一串火团，画在第一人称这一层。
 *
 * 为什么要它：世界里的火焰弹体从「枪口在屏幕上的位置」出生，但弹速 24 m/s，一帧就飞出 0.4 米、第一次被画出来时已经飘到半路，
 * 看上去火是从屏幕中间冒出来的。火舌在第一人称空间里从鸟喙喷向准星前方，0.16 秒内走完，正好接上世界里的弹体。
 *
 * 粒子在相机空间里模拟（不跟着枪的晃动甩），每帧换算到枪模根节点下摆放；挂在枪模根节点下，换枪时跟着枪一起隐藏。
 * 每个火团一份精灵材质（颜色 / 透明度逐个变），记进调用方的 owned 列表随模型释放；贴图模块内共享。
 */
import * as THREE from 'three';

/** 火舌参数：每秒喷出的火团数、寿命（秒）、起止大小（相机空间米）、喷向准星前方多远（米） */
export const FLAME_JET = {
  rate: 220,
  life: 0.18,
  sizeStart: 0.05,
  sizeEnd: 0.3,
  reach: 1.8,
  /** 速度方向的随机扰动（弧度量级，越大火舌越往前张开）与上浮加速度（m/s²） */
  jitter: 0.26,
  lift: 1.2,
  /** 起始 / 峰值不透明度（叠加发光：太高会叠成一片白） */
  opacity: 0.42,
  /** 口焰：鸟喙口跳动的那团火的大小 */
  coreSize: 0.06,
} as const;

const POOL = 56;
const C_HOT = new THREE.Color(1.0, 0.78, 0.36);
const C_MID = new THREE.Color(1.0, 0.42, 0.08);
const C_END = new THREE.Color(0.5, 0.08, 0.02);

let puffTex: THREE.Texture | null = null;
/** 火团贴图：软边圆团，边缘叠几颗偏心小团，转起来不像正圆 */
function puffTexture(): THREE.Texture {
  if (puffTex) return puffTex;
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const blob = (x: number, y: number, r: number, a: number): void => {
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, `rgba(255,255,255,${a})`);
    grd.addColorStop(0.45, `rgba(255,255,255,${a * 0.55})`);
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
  };
  g.globalCompositeOperation = 'lighter';
  blob(32, 32, 30, 0.75);
  blob(24, 27, 16, 0.35);
  blob(40, 25, 14, 0.3);
  blob(36, 41, 15, 0.3);
  puffTex = new THREE.CanvasTexture(c);
  puffTex.colorSpace = THREE.SRGBColorSpace;
  return puffTex;
}

interface Puff { alive: boolean; p: THREE.Vector3; v: THREE.Vector3; age: number; life: number; spin: number }

const _m = new THREE.Vector3();
const _t = new THREE.Vector3();
const _w = new THREE.Vector3();
const _c = new THREE.Color();

export class FlameJet {
  readonly group = new THREE.Group();
  private readonly sprites: THREE.Sprite[] = [];
  private readonly puffs: Puff[] = [];
  private readonly core: THREE.Sprite;
  private cam: THREE.Camera | null = null;
  private acc = 0;
  private next = 0;

  /** anchor = 枪模根节点（火舌挂在它下面）；muzzle = 枪口空节点；owned = 随模型释放的材质列表 */
  constructor(private readonly anchor: THREE.Object3D, private readonly muzzle: THREE.Object3D, owned: THREE.Material[]) {
    this.group.name = 'fx:flameJet';
    anchor.add(this.group);
    const tex = puffTexture();
    for (let i = 0; i < POOL; i++) {
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
      owned.push(mat);
      const s = new THREE.Sprite(mat);
      s.visible = false;
      s.renderOrder = 11;
      this.group.add(s);
      this.sprites.push(s);
      this.puffs.push({ alive: false, p: new THREE.Vector3(), v: new THREE.Vector3(), age: 0, life: 1, spin: 0 });
    }
    const coreMat = new THREE.SpriteMaterial({ map: tex, color: 0xffd27a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    owned.push(coreMat);
    this.core = new THREE.Sprite(coreMat);
    this.core.visible = false;
    this.core.renderOrder = 12;
    this.group.add(this.core);
  }

  /** 每帧：firing = 这一帧在喷 */
  update(dt: number, firing: boolean, time: number): void {
    if (!this.cam) {
      let o: THREE.Object3D | null = this.anchor.parent;
      while (o && !(o as THREE.Camera).isCamera) o = o.parent;
      this.cam = (o as THREE.Camera | null) ?? null;
      if (!this.cam) return;
    }
    const cam = this.cam;
    this.muzzle.updateWorldMatrix(true, false);
    this.muzzle.getWorldPosition(_m);
    cam.worldToLocal(_m); // 枪口在相机空间里的位置
    const J = FLAME_JET;
    if (firing) {
      this.acc += dt * J.rate;
      _t.set(0, -0.02, -J.reach).sub(_m); // 枪口 → 准星前方
      const dist = _t.length();
      _t.multiplyScalar(1 / dist);
      for (; this.acc >= 1; this.acc--) {
        const q = this.puffs[this.next];
        this.next = (this.next + 1) % POOL;
        q.alive = true;
        q.life = J.life * (0.8 + Math.random() * 0.4);
        const speed = (dist / J.life) * (0.9 + Math.random() * 0.25);
        q.v.set(_t.x + (Math.random() - 0.5) * J.jitter, _t.y + (Math.random() - 0.5) * J.jitter, _t.z).normalize().multiplyScalar(speed);
        // 同一帧喷出的几团按出生时刻往前补位（帧率低时一帧要喷好几团，不补位会全挤在枪口扎成一坨）
        q.age = (this.acc - 1) / J.rate;
        q.p.copy(_m).addScaledVector(q.v, q.age);
        q.spin = Math.random() * Math.PI * 2;
      }
    } else {
      this.acc = 0;
    }
    this.anchor.updateWorldMatrix(true, false);
    for (let i = 0; i < POOL; i++) {
      const q = this.puffs[i], s = this.sprites[i];
      if (q.alive) {
        q.age += dt;
        if (q.age >= q.life) q.alive = false;
      }
      if (!q.alive) { s.visible = false; continue; }
      q.v.y += J.lift * dt;
      q.p.addScaledVector(q.v, dt);
      const k = q.age / q.life;
      _w.copy(q.p);
      cam.localToWorld(_w);
      this.anchor.worldToLocal(_w);
      s.position.copy(_w);
      s.scale.setScalar(J.sizeStart + (J.sizeEnd - J.sizeStart) * k); // 口上细、往前越喷越粗
      const mat = s.material;
      if (k < 0.35) _c.copy(C_HOT).lerp(C_MID, k / 0.35);
      else _c.copy(C_MID).lerp(C_END, (k - 0.35) / 0.65);
      mat.color.copy(_c);
      mat.opacity = Math.min(1, k * 6) * (1 - k) * (1 - k) * J.opacity * 1.6; // 头几毫秒淡入，免得口上一个硬点
      mat.rotation = q.spin + k * 1.5;
      s.visible = true;
    }
    // 口焰：鸟喙口一团跳动的火
    this.core.visible = firing;
    if (firing) {
      _w.copy(_m);
      cam.localToWorld(_w);
      this.anchor.worldToLocal(_w);
      this.core.position.copy(_w);
      this.core.scale.setScalar(J.coreSize * (0.85 + 0.3 * Math.abs(Math.sin(time * 47))));
      this.core.material.rotation = time * 9;
    }
  }
}
