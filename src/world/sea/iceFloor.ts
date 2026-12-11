/**
 * 第二章 · 北冥冻潮的冰面（2-1 浪谷样片用）：浅蓝白的冰板，一块块之间是深色的裂缝；冰面是湿的，
 * 掠射着看映出雷暴天的深蓝，顺着视线往云缝那边看，地上拉出一道金色的倒影（概念图正中那一道）。
 * 不吃场景的灯（主光在北面冻浪后面照不进谷底）：亮度是「天光 × 固有色」加倒影，自己算。
 */
import * as THREE from 'three';
import { WORLD_UNIFORMS } from '../plateau/materials';
import { canvasTexture } from '../samples/paint';

/** 一张能平铺的冰板贴图：抖动过的格子当冰板（每块深浅不一），板缝描深色裂缝，板里几道细裂和霜点 */
export function iceSlabTexture(seed = 61): THREE.CanvasTexture {
  return canvasTexture(1024, 1024, seed, (g, w, h, r) => {
    const N = 7, cw = w / N, ch = h / N;
    // 格点抖一抖（首尾相接，贴图能平铺）
    const jx: number[][] = [], jy: number[][] = [];
    for (let i = 0; i < N; i++) {
      jx.push([]); jy.push([]);
      for (let j = 0; j < N; j++) { jx[i].push((r() - 0.5) * cw * 0.85); jy[i].push((r() - 0.5) * ch * 0.85); }
    }
    const pt = (i: number, j: number): [number, number] => [i * cw + jx[((i % N) + N) % N][((j % N) + N) % N], j * ch + jy[((i % N) + N) % N][((j % N) + N) % N]];
    g.fillStyle = '#b3cfe0';
    g.fillRect(0, 0, w, h);
    const tones = ['#a6c4da', '#bcd7e6', '#9dbad2', '#c6dfec', '#adc9dc'];
    // 每块板画三遍（错开一张贴图的宽、高），平铺时边上的板也是完整的
    for (let pass = 0; pass < 2; pass++) {
      for (let i = -1; i <= N; i++) for (let j = -1; j <= N; j++) {
        const q = [pt(i, j), pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1)];
        const tone = tones[(((i % N) + N) % N * 7 + ((j % N) + N) % N * 3) % tones.length];
        g.beginPath();
        q.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y)));
        g.closePath();
        if (pass === 0) {
          g.globalAlpha = 1;
          g.fillStyle = tone;
          g.fill();
          // 板里一片亮一点的（冰面磨亮的地方）
          const [cx, cy] = [(q[0][0] + q[2][0]) / 2, (q[0][1] + q[2][1]) / 2];
          const rg = g.createRadialGradient(cx, cy, 0, cx, cy, cw * 0.6);
          rg.addColorStop(0, 'rgba(230,244,250,0.35)');
          rg.addColorStop(1, 'rgba(230,244,250,0)');
          g.fillStyle = rg;
          g.fill();
        } else {
          // 板缝：深蓝的裂缝，边上一道浅色的冰碴
          g.globalAlpha = 0.7;
          g.strokeStyle = '#4a6c88';
          g.lineWidth = 1.6 + r() * 1.4;
          g.stroke();
          g.globalAlpha = 0.45;
          g.strokeStyle = '#e4f2f8';
          g.lineWidth = 1;
          g.stroke();
        }
      }
    }
    // 细裂：从板缝往板里拐几折
    g.globalAlpha = 0.55;
    g.strokeStyle = '#557894';
    g.lineWidth = 1.3;
    for (let i = 0; i < 120; i++) {
      const x = r() * w, y = r() * h, a = r() * Math.PI, l = 20 + r() * 50;
      g.beginPath();
      g.moveTo(x, y);
      g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + (r() - 0.5) * 12, y + Math.sin(a) * l * 0.5 + (r() - 0.5) * 12, x + Math.cos(a) * l, y + Math.sin(a) * l);
      g.stroke();
    }
    // 霜点
    for (let i = 0; i < 6000; i++) {
      g.globalAlpha = 0.12 + r() * 0.2;
      g.fillStyle = r() < 0.6 ? '#eef8fb' : '#6f90a8';
      g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2);
    }
    g.globalAlpha = 1;
  });
}

const VS = /* glsl */ `
varying vec3 vW;
varying vec3 vN;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FS = /* glsl */ `
uniform sampler2D uMap;
uniform float uTile;
uniform vec3 uSeam;
uniform vec3 uGold;
uniform vec3 uSkyRef;
uniform vec3 uAmb;
uniform float uFlash;
uniform vec3 uFogCol;
uniform vec2 uFogNF;
varying vec3 vW;
varying vec3 vN;
float h(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float n(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1.0, 0.0)), u.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), u.x), u.y);
}
void main() {
  vec3 base = texture2D(uMap, vW.xz / uTile).rgb;
  // 大尺度的深浅（一大片一大片），破开平铺
  base *= 0.86 + 0.28 * n(vW.xz * 0.02);
  vec3 N = normalize(vN + vec3(n(vW.xz * 0.5) - 0.5, 0.0, n(vW.xz * 0.5 + 9.0) - 0.5) * 0.06);
  vec3 V = normalize(cameraPosition - vW);
  float fres = 0.03 + 0.97 * pow(1.0 - max(dot(N, V), 0.0), 5.0);
  // 湿的地方（一片一片）反光多
  float wet = smoothstep(0.4, 0.75, n(vW.xz * vec2(0.09, 0.05) + 3.0) * 0.7 + n(vW.xz * 0.3) * 0.3);
  vec3 col = base * uAmb;
  col = mix(col, uSkyRef, fres * (0.35 + 0.35 * wet));
  col += uAmb * wet * 0.12;
  // 金色的倒影：顺着地面往云缝那边，一道拉长的光（水平方向窄、远近方向长）
  vec3 R = reflect(-V, N);
  float az = pow(max(dot(normalize(R.xz + 1e-4), normalize(uSeam.xz)), 0.0), 45.0);
  float el = exp(-pow(R.y - 0.28, 2.0) / 0.06);
  col += uGold * az * el * (0.3 + 1.3 * wet);
  col += uGold * pow(max(dot(R, uSeam), 0.0), 5.0) * 0.1;
  col += vec3(0.8, 0.85, 1.0) * uFlash * 0.15;
  float fd = length(cameraPosition - vW);
  col = mix(col, uFogCol, clamp((fd - uFogNF.x) / (uFogNF.y - uFogNF.x), 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const lin = (hex: string): THREE.Vector3 => { const c = new THREE.Color(hex); return new THREE.Vector3(c.r, c.g, c.b); };

export interface IceFloorColors { gold: string; skyRef: string; amb: string }

export class IceFloorMaterial extends THREE.ShaderMaterial {
  constructor(seam: THREE.Vector3, c: IceFloorColors) {
    super({
      vertexShader: VS, fragmentShader: FS,
      uniforms: {
        uMap: { value: iceSlabTexture() }, uTile: { value: 26 }, uSeam: { value: seam },
        uGold: { value: lin(c.gold) }, uSkyRef: { value: lin(c.skyRef) }, uAmb: { value: lin(c.amb) },
        uFlash: WORLD_UNIFORMS.uFlash,
        uFogCol: { value: new THREE.Vector3(0.5, 0.55, 0.6) }, uFogNF: { value: new THREE.Vector2(90, 1900) },
      },
    });
  }

  update(fog: THREE.Fog): void {
    (this.uniforms.uFogCol.value as THREE.Vector3).set(fog.color.r, fog.color.g, fog.color.b);
    (this.uniforms.uFogNF.value as THREE.Vector2).set(fog.near, fog.far);
  }
}
