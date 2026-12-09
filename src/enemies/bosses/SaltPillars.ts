/**
 * 盐湖首领场的盐柱（蜃、烛龙共用；场地是干涸的月牙泉，world/desert/saltLake.ts 铺盐壳）：
 * 不规整的六棱盐柱，底部沾沙（暖黄）往上褪成雪白，背光面自己透一点亮（盐是半透的），柱脚一圈斜插的盐晶。
 * 每根都有碰撞：挡人、挡子弹、挡珠光 / 日光——是这片空旷盐湖上仅有的掩体。
 * sink 往地里沉（首领倒下：烛龙连柱沉进盐里，蜃倒下泉水复涌、盐柱化进水里）。纯表现 + 碰撞，不碰战斗数值。
 */
import * as THREE from 'three';
import type { GameContext } from '../../core/types';
import type { StaticBox } from '../../world/Collision';
import { loadStylizedProp } from '../../world/stylizedProp';

/** 盐柱模型（art/pipeline/blender/bl_proc_saltlake.py salt_pillar）：标称柱身高 8 m、底半径 1.85 m，按每根的 h / w 缩放 */
const MODEL_ID = 'SM_Prop_SaltLakePillar';
const MODEL_H = 8, MODEL_R = 1.85;

export interface SaltPillarSpec {
  x: number;
  z: number;
  /** 高（米）、底部半宽（米）、绕竖轴转多少（弧度） */
  h: number;
  w: number;
  rot: number;
}

export class SaltPillars {
  readonly group = new THREE.Group();
  /** 往地里沉了多少（米） */
  sink = 0;
  private readonly parts: { obj: THREE.Object3D; y0: number }[] = [];
  private readonly boxes: StaticBox[] = [];
  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];
  /** 程序化占位（读到模型以后藏起来） */
  private readonly placeholders: THREE.Object3D[] = [];
  private dead = false;

  /** ground(x, z) = 那一点的地面高度；tag = 碰撞盒的标签 */
  constructor(private readonly ctx: GameContext, specs: readonly SaltPillarSpec[], ground: (x: number, z: number) => number, tag: string) {
    const salt = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.38, metalness: 0, flatShading: true, emissive: new THREE.Color(0x5e5a52) });
    const shard = new THREE.MeshStandardMaterial({ color: 0xfbfaf6, roughness: 0.25, flatShading: true, emissive: new THREE.Color(0x4a4640), transparent: true, opacity: 0.92 });
    this.mats.push(salt, shard);
    const sand = new THREE.Color(0xd8bf94), white = new THREE.Color(0xf7f5ef), cc = new THREE.Color();
    specs.forEach((s, k) => {
      const gy = ground(s.x, s.z);
      const g = new THREE.CylinderGeometry(s.w * 0.7, s.w, s.h, 6, 3);
      const pos = g.getAttribute('position');
      for (let i = 0; i < pos.count; i++) {
        // 不规整：每一圈点往外鼓一点、扭一点
        const y = pos.getY(i);
        const j = Math.sin(y * 1.7 + k) * 0.12 + Math.sin(i * 2.3) * 0.06;
        pos.setX(i, pos.getX(i) * (1 + j));
        pos.setZ(i, pos.getZ(i) * (1 - j));
      }
      g.computeVertexNormals();
      const vc = new Float32Array(pos.count * 3);
      for (let i = 0; i < pos.count; i++) {
        const t = Math.min(1, Math.max(0, (pos.getY(i) + s.h / 2) / (s.h * 0.45)));
        cc.copy(sand).lerp(white, t * t * (3 - 2 * t));
        vc[i * 3] = cc.r; vc[i * 3 + 1] = cc.g; vc[i * 3 + 2] = cc.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(vc, 3));
      this.geos.push(g);
      const mesh = new THREE.Mesh(g, salt);
      mesh.position.set(s.x, gy + s.h / 2 - 0.3, s.z);
      mesh.rotation.y = s.rot;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.add(mesh);
      this.placeholders.push(mesh);
      this.boxes.push(ctx.world.addFromBottom(s.x, gy - 0.3, s.z, s.w * 1.5, s.h, s.w * 1.5, tag));
      // 柱脚一圈盐晶（斜插在地上的长八面体）
      for (let i = 0; i < 6; i++) {
        const sa = s.rot + i * 1.05 + k, sr = s.w * (0.9 + (i % 3) * 0.25), sh = 0.7 + ((i * 7 + k * 3) % 5) * 0.28;
        const sg = new THREE.OctahedronGeometry(1, 0);
        sg.scale(0.22 + (i % 2) * 0.08, sh, 0.22);
        this.geos.push(sg);
        const sm = new THREE.Mesh(sg, shard);
        const sx = s.x + Math.sin(sa) * sr, sz = s.z + Math.cos(sa) * sr;
        sm.position.set(sx, ground(sx, sz) + sh * 0.35, sz);
        sm.rotation.set(Math.sin(sa) * 0.45, sa, Math.cos(sa) * 0.45);
        sm.castShadow = true;
        this.add(sm);
        this.placeholders.push(sm);
      }
    });
    ctx.stageGroup.add(this.group);
    // 正式模型（2026-12-09 发布检查：占位的六棱柱远看像没贴图的灰盒子）：读到就换上，读不到留用占位
    void loadStylizedProp(MODEL_ID).then((tpl) => {
      if (!tpl || this.dead) return;
      for (const s of specs) {
        const m = tpl.clone();
        m.scale.set(s.w / MODEL_R, s.h / MODEL_H, s.w / MODEL_R);
        m.rotation.y = s.rot;
        m.position.set(s.x, ground(s.x, s.z) - 0.3 - this.sink, s.z);
        this.group.add(m);
        this.parts.push({ obj: m, y0: m.position.y + this.sink });
      }
      for (const o of this.placeholders) o.visible = false;
    });
  }

  private add(o: THREE.Object3D): void {
    this.group.add(o);
    this.parts.push({ obj: o, y0: o.position.y });
  }

  /** 每帧（sink 变了才要调）：整组往下沉 */
  update(): void {
    for (const p of this.parts) p.obj.position.y = p.y0 - this.sink;
  }

  /** 撤掉碰撞（开始沉之前调） */
  removeColliders(): void {
    for (const b of this.boxes) this.ctx.world.remove(b);
    this.boxes.length = 0;
  }

  dispose(): void {
    this.dead = true;
    this.removeColliders();
    this.group.removeFromParent();
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
  }
}
