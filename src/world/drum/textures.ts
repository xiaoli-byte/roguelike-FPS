/**
 * 第四章 · 雷泽夔鼓的程序化画布贴图（4-A 虎座样片用）。
 * 照 docs/art/stylized-level-art.md 2.2：只画固有色（中性白光，不画明暗），三个尺度的笔触都要有——
 * 大（色斑、深浅）、中（刷痕、描金线）、小（斑点）。漆是朱红，金线是描金，铜是青铜带绿锈。
 */
import * as THREE from 'three';

type Draw = (g: CanvasRenderingContext2D, w: number, h: number, r: () => number) => void;

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTexture(w: number, h: number, seed: number, draw: Draw, repeat: [number, number] = [1, 1]): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  draw(g, w, h, rng(seed));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  t.anisotropy = 8;
  return t;
}

/** 三个尺度的笔触：大色斑（亮暗两色）、中刷痕（顺着 dir 的长条）、小斑点。alpha 都很低，只破开平涂 */
function strokes(g: CanvasRenderingContext2D, w: number, h: number, r: () => number, light: string, dark: string, dir: 'h' | 'v', k = 1): void {
  for (let i = 0; i < 26 * k; i++) {
    g.globalAlpha = 0.07 + r() * 0.06;
    g.fillStyle = r() < 0.5 ? light : dark;
    g.beginPath();
    g.ellipse(r() * w, r() * h, w * (0.06 + r() * 0.14), h * (0.04 + r() * 0.1), r() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 0; i < 420 * k; i++) {
    g.globalAlpha = 0.035 + r() * 0.05;
    g.fillStyle = r() < 0.5 ? light : dark;
    const x = r() * w, y = r() * h, l = (dir === 'v' ? h : w) * (0.02 + r() * 0.06), t = 2 + r() * 5;
    if (dir === 'v') g.fillRect(x, y, t, l); else g.fillRect(x, y, l, t);
  }
  for (let i = 0; i < 1600 * k; i++) {
    g.globalAlpha = 0.05 + r() * 0.08;
    g.fillStyle = r() < 0.5 ? light : dark;
    g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2);
  }
  g.globalAlpha = 1;
}

/**
 * 漆虎的皮：朱漆底 + 描金的虎纹。u 绕一圈（repeat 2），v 自下而上。
 * 虎纹是一条条两头尖、带分叉的横向长斑（金），外沿一道细的赭色勾线；纹之间留大片安静的朱红（6:3:1 的金只占一成）
 */
export function lacquerTigerTexture(seed = 7): THREE.CanvasTexture {
  return canvasTexture(1024, 2048, seed, (g, w, h, r) => {
    g.fillStyle = '#985044';
    g.fillRect(0, 0, w, h);
    // 下深上浅：贴水的一截多年泡着，漆色沉
    const grad = g.createLinearGradient(0, h, 0, h * 0.82);
    grad.addColorStop(0, 'rgba(60,18,14,0.55)');
    grad.addColorStop(1, 'rgba(60,18,14,0)');
    g.fillStyle = grad;
    g.fillRect(0, h * 0.82, w, h * 0.18);
    strokes(g, w, h, r, '#ad6555', '#6b342e', 'v');
    // 虎纹
    const rows = 13;
    for (let k = 0; k < rows; k++) {
      const y0 = h * (0.06 + (k / rows) * 0.88) + (r() - 0.5) * 30;
      for (let j = 0; j < 2; j++) {
        const x0 = w * (j * 0.5 + 0.08 + r() * 0.12), len = w * (0.22 + r() * 0.16), thick = 26 + r() * 30;
        stripe(g, x0, y0 + (r() - 0.5) * 40, len, thick, r);
      }
    }
  }, [2, 1]);
}

/** 一条虎纹：两头尖的波浪长斑，后半截分一个叉 */
function stripe(g: CanvasRenderingContext2D, x0: number, y0: number, len: number, thick: number, r: () => number): void {
  const n = 18, wave = (t: number): number => Math.sin(t * Math.PI * 2 * (0.8 + r() * 0.02)) * thick * 0.35;
  const top: [number, number][] = [], bot: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = x0 + t * len, half = thick * Math.sin(t * Math.PI) ** 0.7 * 0.5, c = y0 + wave(t);
    top.push([x, c - half]);
    bot.push([x, c + half]);
  }
  const path = (): void => {
    g.beginPath();
    g.moveTo(top[0][0], top[0][1]);
    for (const p of top) g.lineTo(p[0], p[1]);
    for (let i = bot.length - 1; i >= 0; i--) g.lineTo(bot[i][0], bot[i][1]);
    g.closePath();
  };
  path();
  g.lineWidth = 7;
  g.strokeStyle = '#6a2e12';
  g.stroke();
  g.fillStyle = '#c69c58';
  g.fill();
  // 分叉
  const fx = x0 + len * (0.5 + r() * 0.2), fy = y0 + (r() < 0.5 ? -1 : 1) * thick * 0.7;
  g.beginPath();
  g.moveTo(fx - len * 0.1, y0);
  g.quadraticCurveTo(fx, fy, fx + len * 0.28, fy + (r() - 0.5) * thick);
  g.lineTo(fx + len * 0.05, y0 + (fy - y0) * 0.3);
  g.closePath();
  g.fill();
  // 金上的一点浅色笔触
  g.globalAlpha = 0.25;
  g.fillStyle = '#f0cf7a';
  for (let i = 0; i < 6; i++) g.fillRect(x0 + r() * len, y0 - thick * 0.15 + (r() - 0.5) * thick * 0.4, 10 + r() * 30, 3);
  g.globalAlpha = 1;
}

/**
 * 鼓肚子（从下往上看的那一面）：u 绕一圈（repeat 8：一格 45°），v 从音孔到鼓沿。
 * 朱漆底，几道描金的同心环，中间一圈如意云纹带，音孔一圈放射的细金线
 */
export function bellyTexture(seed = 11): THREE.CanvasTexture {
  return canvasTexture(1024, 1024, seed, (g, w, h, r) => {
    g.fillStyle = '#944c3e';
    g.fillRect(0, 0, w, h);
    strokes(g, w, h, r, '#b05a46', '#652a22', 'h', 1.2);
    const gold = '#c49a55', line = (y: number, t: number): void => { g.fillStyle = gold; g.fillRect(0, y - t / 2, w, t); };
    // 音孔一圈放射线
    g.strokeStyle = gold;
    g.lineWidth = 3;
    for (let i = 0; i < 24; i++) {
      const x = (i + 0.5) * (w / 24);
      g.beginPath();
      g.moveTo(x, h * 0.03);
      g.lineTo(x, h * 0.13);
      g.stroke();
    }
    line(h * 0.025, 10);
    line(h * 0.145, 6);
    line(h * 0.165, 3);
    // 如意云纹带
    line(h * 0.2, 7);
    line(h * 0.52, 7);
    for (let k = 0; k < 2; k++) ruyi(g, w * (0.25 + k * 0.5), h * 0.33, w * 0.26, h * 0.14, gold, r, 2.4);
    // 外圈：两道粗金环夹一圈小圆点（鼓钉的影子）
    line(h * 0.82, 6);
    for (let i = 0; i < 6; i++) {
      g.beginPath();
      g.arc((i + 0.5) * (w / 6), h * 0.875, 12, 0, Math.PI * 2);
      g.fillStyle = gold;
      g.fill();
    }
    line(h * 0.93, 12);
  }, [6, 1]);
}

/** 一朵如意云：中间一个大卷，两侧各一个小卷，下面一条拖尾 */
function ruyi(g: CanvasRenderingContext2D, cx: number, cy: number, sx: number, sy: number, color: string, r: () => number, k = 1): void {
  g.strokeStyle = color;
  g.lineCap = 'round';
  const curl = (x: number, y: number, rad: number, dir: 1 | -1, lw: number): void => {
    g.lineWidth = lw;
    g.beginPath();
    for (let i = 0; i <= 40; i++) {
      const t = i / 40, a = dir * t * Math.PI * 3.2, rr = rad * (1 - t * 0.78);
      const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr * (sy / sx) * 1.6;
      if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
    }
    g.stroke();
  };
  curl(cx, cy, sx * 0.32, 1, 9 * k);
  curl(cx - sx * 0.55, cy + sy * 0.25, sx * 0.2, -1, 7 * k);
  curl(cx + sx * 0.55, cy + sy * 0.25, sx * 0.2, 1, 7 * k);
  g.lineWidth = 6 * k;
  g.beginPath();
  g.moveTo(cx - sx * 0.9, cy + sy * 0.6);
  g.bezierCurveTo(cx - sx * 0.4, cy + sy * (0.9 + r() * 0.2), cx + sx * 0.4, cy + sy * 0.3, cx + sx * 1.1, cy + sy * 0.75);
  g.stroke();
}

/**
 * 青铜（鼓钉帽、包铜的趾甲、鼓沿的箍）：u 绕一圈，v 从顶到边。
 * 暗金铜底 + 大块青绿锈斑 + 几道同心的凸棱（深一道、亮一道）+ 一圈回纹
 */
export function bronzeTexture(seed = 3): THREE.CanvasTexture {
  return canvasTexture(1024, 512, seed, (g, w, h, r) => {
    g.fillStyle = '#9a7738';
    g.fillRect(0, 0, w, h);
    strokes(g, w, h, r, '#c09a52', '#6a4e24', 'h');
    // 绿锈
    for (let i = 0; i < 22; i++) {
      g.globalAlpha = 0.18 + r() * 0.2;
      g.fillStyle = r() < 0.6 ? '#5f8068' : '#4c6a58';
      g.beginPath();
      g.ellipse(r() * w, h * (0.3 + r() * 0.7), 20 + r() * 70, 8 + r() * 26, 0, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
    for (const v of [0.16, 0.42, 0.7]) {
      g.fillStyle = '#5a4120';
      g.fillRect(0, h * v, w, 7);
      g.fillStyle = '#d6b264';
      g.fillRect(0, h * v + 7, w, 3);
    }
    // 回纹带
    g.strokeStyle = '#5a4120';
    g.lineWidth = 4;
    const y0 = h * 0.5, s = 22;
    for (let x = 0; x < w; x += s * 2) {
      g.beginPath();
      g.moveTo(x, y0 + s);
      g.lineTo(x, y0);
      g.lineTo(x + s * 1.4, y0);
      g.lineTo(x + s * 1.4, y0 + s * 0.65);
      g.lineTo(x + s * 0.5, y0 + s * 0.65);
      g.lineTo(x + s * 0.5, y0 + s * 0.3);
      g.stroke();
    }
  });
}

/** 一卷卷的皮（料场）：浅驼色、几道深的捆绳 */
export function hideRollTexture(seed = 5): THREE.CanvasTexture {
  return canvasTexture(512, 256, seed, (g, w, h, r) => {
    g.fillStyle = '#b48f63';
    g.fillRect(0, 0, w, h);
    strokes(g, w, h, r, '#cfab7c', '#8a6a44', 'h', 0.6);
    g.fillStyle = '#4a2c1a';
    for (const u of [0.18, 0.82]) g.fillRect(w * u, 0, 14, h);
  });
}
