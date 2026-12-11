/**
 * 实机样片的程序化画布贴图工具：照 docs/art/stylized-level-art.md 2.2，贴图只画固有色（中性白光，不画明暗），
 * 三个尺度的笔触都要有——大（色斑、深浅）、中（刷痕、描线）、小（斑点）。
 */
import * as THREE from 'three';

export type Draw = (g: CanvasRenderingContext2D, w: number, h: number, r: () => number) => void;

export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function canvasTexture(w: number, h: number, seed: number, draw: Draw, repeat: [number, number] = [1, 1]): THREE.CanvasTexture {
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
export function strokes(g: CanvasRenderingContext2D, w: number, h: number, r: () => number, light: string, dark: string, dir: 'h' | 'v', k = 1): void {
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

