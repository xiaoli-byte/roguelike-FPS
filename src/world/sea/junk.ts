/**
 * 第二章 · 北冥冻海的船（2-1 浪谷样片用）：程序化的中式帆船（福船式的高尾、三根桅、竹篾撑的硬帆）和小舢板。
 * 船身按站位放样：每个站位一个 U 形的横截面，船尾高、船头翘；朱漆船身、上沿一道金线、吃水线以下深色。
 * 本地坐标：船头朝 +X，船底在 y = 0，船中在原点。
 */
import * as THREE from 'three';
import { canvasTexture, strokes } from '../samples/paint';
import { patchMaterial } from '../plateau/materials';

/** 船身：u 沿船长（船尾 0 → 船头 1），v 绕横截面（左舷上沿 0 → 龙骨 0.5 → 右舷上沿 1） */
function hullTexture(seed = 21): THREE.CanvasTexture {
  return canvasTexture(1024, 512, seed, (g, w, h, r) => {
    g.fillStyle = '#9c4232';
    g.fillRect(0, 0, w, h);
    // 吃水线以下：深的桐油色
    g.fillStyle = '#3a2a24';
    g.fillRect(0, h * 0.3, w, h * 0.4);
    strokes(g, w, h, r, '#b9614c', '#5e2a22', 'h', 0.8);
    // 船板缝
    g.globalAlpha = 0.35;
    g.fillStyle = '#2a1812';
    for (let k = 1; k < 12; k++) g.fillRect(0, (k / 12) * h, w, 2);
    g.globalAlpha = 1;
    // 上沿一道金线、一道黑漆
    for (const y of [0.035, 0.965]) {
      g.fillStyle = '#c99a4c';
      g.fillRect(0, h * y - 7, w, 9);
      g.fillStyle = '#231a18';
      g.fillRect(0, h * y + (y < 0.5 ? 6 : -14), w, 8);
    }
    // 船尾一圈描金的卷云（远看是几块亮斑）
    g.strokeStyle = '#c99a4c';
    g.lineWidth = 6;
    for (const y of [0.13, 0.87]) {
      for (let i = 0; i < 2; i++) {
        g.beginPath();
        g.arc(w * (0.06 + i * 0.07), h * y, 18, 0, Math.PI * 1.6);
        g.stroke();
      }
    }
  });
}

/** 竹篾撑的硬帆：赭红的布，一道道深色的横撑 */
function sailTexture(seed = 22): THREE.CanvasTexture {
  return canvasTexture(256, 512, seed, (g, w, h, r) => {
    g.fillStyle = '#8c3f2c';
    g.fillRect(0, 0, w, h);
    strokes(g, w, h, r, '#a85a42', '#5e2a1e', 'v', 0.4);
    g.fillStyle = '#2b1a14';
    for (let k = 0; k <= 9; k++) g.fillRect(0, (k / 9) * (h - 8), w, 8);
    g.fillRect(0, 0, 7, h);
    g.fillRect(w - 7, 0, 7, h);
    // 破了几处
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 3; i++) {
      g.beginPath();
      g.ellipse(r() * w, h * (0.2 + r() * 0.6), 10 + r() * 18, 6 + r() * 10, r() * 3, 0, Math.PI * 2);
      g.fill();
    }
    g.globalCompositeOperation = 'source-over';
  });
}

let cache: { hull: THREE.MeshStandardMaterial; sail: THREE.MeshStandardMaterial; wood: THREE.MeshStandardMaterial; lamp: THREE.MeshBasicMaterial } | null = null;
function mats(): NonNullable<typeof cache> {
  return cache ??= {
    hull: patchMaterial(new THREE.MeshStandardMaterial({ map: hullTexture(), roughness: 0.7, side: THREE.DoubleSide }), { rim: 0.3 }),
    sail: patchMaterial(new THREE.MeshStandardMaterial({ map: sailTexture(), roughness: 0.9, side: THREE.DoubleSide, alphaTest: 0.5 }), {}),
    wood: patchMaterial(new THREE.MeshStandardMaterial({ color: '#5a3a2a', roughness: 0.85 }), {}),
    lamp: new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.7, 0.8) }),
  };
}

export interface JunkOptions {
  length: number;
  /** 几根桅（0 = 不立桅） */
  masts: number;
  /** 帆收起来（舢板）：只立桅不挂帆 */
  furled?: boolean;
  /** 船尾的楼（大船才有） */
  castle?: boolean;
}

/** 一条船（Group）：船身、甲板、尾楼、桅、帆、船尾的灯 */
export function buildJunk(o: JunkOptions): THREE.Group {
  const m = mats();
  const g = new THREE.Group();
  const L = o.length, W = L * 0.17, D = L * 0.15;
  const N = 26, K = 12;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  const sheer = (t: number): number => D + L * 0.11 * Math.pow(1 - t, 3) + L * 0.05 * Math.pow(t, 4);
  const keel = (t: number): number => L * 0.035 * Math.pow(Math.abs(t - 0.45) * 2, 2);
  const half = (t: number): number => W * Math.pow(Math.sin(Math.PI * (0.07 + 0.86 * t)), 0.55) * (t < 0.08 ? 0.9 : 1);
  for (let i = 0; i <= N; i++) {
    const t = i / N, x = (t - 0.5) * L, yt = sheer(t), yk = keel(t), w = half(t);
    for (let k = 0; k <= K; k++) {
      const phi = -Math.PI / 2 + (Math.PI * k) / K;
      const y = yk + (yt - yk) * Math.pow(1 - Math.cos(phi), 0.75) / Math.pow(1, 0.75);
      pos.push(x, Math.min(yt, y), w * Math.sin(phi));
      uv.push(t, k / K);
    }
  }
  for (let i = 0; i < N; i++) for (let k = 0; k < K; k++) {
    const a = i * (K + 1) + k, b = a + K + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const hullGeo = new THREE.BufferGeometry();
  hullGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  hullGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  hullGeo.setIndex(idx);
  hullGeo.computeVertexNormals();
  const hull = new THREE.Mesh(hullGeo, m.hull);
  g.add(hull);
  // 甲板：两舷上沿之间铺平
  const dpos: number[] = [], didx: number[] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N, x = (t - 0.5) * L, y = sheer(t) - D * 0.12, w = half(t) * 0.97;
    dpos.push(x, y, -w, x, y, w);
  }
  for (let i = 0; i < N; i++) { const a = i * 2; didx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  const deckGeo = new THREE.BufferGeometry();
  deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(dpos, 3));
  deckGeo.setIndex(didx);
  deckGeo.computeVertexNormals();
  g.add(new THREE.Mesh(deckGeo, m.wood));
  // 船尾的封板
  const stern = new THREE.Mesh(new THREE.PlaneGeometry(half(0) * 2.1, sheer(0) - keel(0)), m.hull);
  stern.rotation.y = Math.PI / 2;
  stern.position.set(-L / 2, (sheer(0) + keel(0)) / 2, 0);
  g.add(stern);
  // 尾楼 + 船尾的灯
  if (o.castle) {
    const c = new THREE.Mesh(new THREE.BoxGeometry(L * 0.2, D * 0.9, W * 1.5), m.hull);
    c.position.set(-L * 0.36, sheer(0.12) + D * 0.3, 0);
    g.add(c);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(L * 0.24, D * 0.12, W * 1.8), m.wood);
    roof.position.set(-L * 0.36, sheer(0.12) + D * 0.8, 0);
    g.add(roof);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(D * 0.18, D * 0.26, D * 0.18), m.lamp);
    lamp.position.set(-L * 0.49, sheer(0) + D * 0.35, 0);
    g.add(lamp);
  }
  // 桅和帆
  const mastAt = o.masts === 1 ? [0.55] : o.masts === 2 ? [0.35, 0.62] : [0.25, 0.5, 0.76];
  mastAt.slice(0, o.masts).forEach((t, k) => {
    const hgt = L * (k === 1 || o.masts === 1 ? 0.78 : 0.6) * (o.furled ? 0.6 : 1);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(L * 0.008, L * 0.012, hgt, 8), m.wood);
    const x = (t - 0.5) * L, y0 = sheer(t) - D * 0.2;
    mast.position.set(x, y0 + hgt / 2, 0);
    g.add(mast);
    if (o.furled) return;
    // 硬帆：上窄下宽的梯形，挂在桅前，略斜
    const sw = hgt * 0.62, sh = hgt * 0.72;
    const sail = new THREE.Mesh(new THREE.PlaneGeometry(sw, sh, 1, 6), m.sail);
    const sp = sail.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < sp.count; i++) {
      const yy = sp.getY(i) / sh + 0.5;
      sp.setX(i, sp.getX(i) * (0.78 + 0.22 * (1 - yy)) + sw * 0.18);
      sp.setZ(i, Math.sin(yy * Math.PI) * sw * 0.06);
    }
    sail.geometry.computeVertexNormals();
    sail.position.set(x, y0 + hgt * 0.56, 0);
    sail.rotation.y = Math.PI / 2 - 0.35 + k * 0.12;
    g.add(sail);
  });
  g.traverse(c => { if ((c as THREE.Mesh).isMesh) { c.castShadow = true; c.receiveShadow = true; } });
  return g;
}
