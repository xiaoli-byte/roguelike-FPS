/**
 * 4-4 神山海子的晨光和低雾（概念图 docs/art/concepts/ch4-game/4-4_game_B_meadow_achievable.jpg「草甸湖岸 · 降级可实现版」）。
 *
 * 用户（2026-11-28）：「光影不要穿帮，这个视角下是从玩家这面射向神山的，周边的山应该都需要带一些金色的光」。
 * 太阳在出生点身后（DAWN.sunDir，南偏西、仰角约 17°）。实时太阳只有 140 m 的阴影框，照不出「山腰往上吃到金光、
 * 山脚和湖盆还在南壁的影子里」，所以这道金光烘进顶点：
 *
 * - 地平线高度图（needAt）：每个格子朝太阳方向看过去要多高才不被山挡住，12 m 一格，建一次，用的时候双线性插值；
 * - bakeSun()：每个顶点 [朝太阳的程度（法线 · 太阳）× 有没有被山脊挡住, 有没有被山脊挡住] → 顶点属性 aSun（两个分量）；
 * - dawnLight()：实时太阳的直射光乘上山脊遮挡（影子里留一点，当反光），再加一道金色直射光（按 aSun.x），雷暴时收掉；
 *   再加一层贴地低雾（山脚、缺口谷地泡在雾里，雾顶随距离升高）。
 */
import * as THREE from 'three';
import { WORLD_UNIFORMS } from '../plateau/materials';
import { smoothstep } from '../plateau/terrain';
import { DAWN } from './spec';
import { macroAt } from './terrain';

/** 指向太阳（x 东、z 南） */
export const SUN = new THREE.Vector3(...DAWN.sunDir).normalize();

export const DAWN_LIGHT = {
  /** 晨光直射（线性色 × 强度，片元里加在 directDiffuse 上） */
  gold: new THREE.Color('#ffc063'),
  goldIntensity: 2.4,
  /** 金光只给高处（离湖面这么高才开始、到这么高给满）：概念图里金色在山脊和上半截，山脚和湖岸是白天的正常光 */
  goldY: [18, 85] as const,
  /** 山脊影子里直射光留多少（地面、雪面的反光） */
  shadowFloor: 0.5,
  /** 贴地低雾：颜色、雾顶 [近, 远]（m）、离镜头 [起雾, 雾顶升满]（m）、最浓多少 */
  mist: new THREE.Color('#c8d8ec'),
  mistY: [16, 60] as const,
  mistD: [100, 420] as const,
  mistK: 0.72,
};

// 地平线高度图：max_t 大形高(p + L·t) − L.y·t。从 30 m 外开始查（脚边的起伏不算遮挡，不然缓坡会把自己挡掉）
const NEED_R = 470, NEED_CELL = 12, NEED_N = Math.round((2 * NEED_R) / NEED_CELL) + 1;
let need: Float32Array | null = null;
function needAt(x: number, z: number): number {
  if (!need) {
    need = new Float32Array(NEED_N * NEED_N);
    for (let j = 0; j < NEED_N; j++) for (let i = 0; i < NEED_N; i++) {
      const px = -NEED_R + i * NEED_CELL, pz = -NEED_R + j * NEED_CELL;
      let m = -Infinity;
      for (let t = 30; t < 900; t += t < 150 ? 10 : 20) m = Math.max(m, macroAt(px + SUN.x * t, pz + SUN.z * t).h - SUN.y * t);
      need[j * NEED_N + i] = m;
    }
  }
  const fx = Math.min(NEED_N - 1.001, Math.max(0, (x + NEED_R) / NEED_CELL)), fz = Math.min(NEED_N - 1.001, Math.max(0, (z + NEED_R) / NEED_CELL));
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * NEED_N + i;
  return (need[k] * (1 - u) + need[k + 1] * u) * (1 - v) + (need[k + NEED_N] * (1 - u) + need[k + NEED_N + 1] * u) * v;
}

/** (x, y, z) 有没有被山脊挡住晨光（0 = 挡住，1 = 照得到；影子边缘留 ±12 m 的软边） */
export function sunOcclusion(x: number, y: number, z: number): number {
  return smoothstep(-12, 12, y - needAt(x, z));
}

/** 按几何体的顶点位置和法线烘 aSun（朝太阳的程度 × 山脊遮挡）；gain 给整体倍数（冰、远景可以收一点） */
export function bakeSun(g: THREE.BufferGeometry, gain = 1): THREE.BufferAttribute {
  const pos = g.getAttribute('position') as THREE.BufferAttribute, nor = g.getAttribute('normal') as THREE.BufferAttribute;
  const out = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const f = nor.getX(i) * SUN.x + nor.getY(i) * SUN.y + nor.getZ(i) * SUN.z;
    const occ = sunOcclusion(pos.getX(i), pos.getY(i), pos.getZ(i));
    out[i * 2] = f > 0 ? f * occ * gain * smoothstep(DAWN_LIGHT.goldY[0], DAWN_LIGHT.goldY[1], pos.getY(i)) : 0;
    out[i * 2 + 1] = occ;
  }
  const attr = new THREE.BufferAttribute(out, 2);
  g.setAttribute('aSun', attr);
  return attr;
}

/** 给材质（要先过 patchMaterial，有 vPfWorld）加烘好的金色晨光（aSun）和贴地低雾 */
export function dawnLight<T extends THREE.Material>(mat: T): T {
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.customProgramCacheKey = () => `${prevKey()}:dawn`;
  const L = DAWN_LIGHT;
  const gold = L.gold.clone().multiplyScalar(L.goldIntensity);
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    shader.uniforms.uSunGold = { value: gold };
    shader.uniforms.uMistCol = { value: L.mist };
    shader.uniforms.uStorm = WORLD_UNIFORMS.uStorm;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aSun;\nvarying vec2 vSun;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vSun = aSun;');
    const decl = shader.fragmentShader.includes('uniform float uStorm;') ? '' : '\nuniform float uStorm;';
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vSun;\nuniform vec3 uSunGold;\nuniform vec3 uMistCol;${decl}`)
      // 边缘插值会让 vSun 出极小的负数：先夹住（负数进后面的运算会出 NaN 色点）
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n  reflectedLight.directDiffuse *= mix(${L.shadowFloor.toFixed(2)}, 1.0, clamp(vSun.y, 0.0, 1.0));\n  reflectedLight.directDiffuse += diffuseColor.rgb * uSunGold * clamp(vSun.x, 0.0, 1.0) * (1.0 - uStorm);`)
      .replace('#include <fog_fragment>', `#include <fog_fragment>
  { float mistDist = distance(vPfWorld.xz, cameraPosition.xz);
    float mistTop = mix(${L.mistY[0].toFixed(1)}, ${L.mistY[1].toFixed(1)}, smoothstep(${L.mistD[0].toFixed(1)}, ${L.mistD[1].toFixed(1)}, mistDist));
    float lowMist = (1.0 - smoothstep(1.0, mistTop, vPfWorld.y)) * smoothstep(${L.mistD[0].toFixed(1)}, ${(L.mistD[0] + 80).toFixed(1)}, mistDist);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, uMistCol, lowMist * ${L.mistK.toFixed(2)}); }
  // 透明通道当标记用（不透明材质，画面上没影响）：湖面反射贴图里 0.5 = 布景（山体 / 远处地形），湖面着色器据此让金顶的倒影盖过缺口那片坡
  //（scene.ts 的 LAKE_FS；原来是投影绘景写的这个标记，拆掉以后山体全算成近处的东西，把神山的倒影挡掉了）。湖岸以内算近处（1）
  gl_FragColor.a = mix(1.0, 0.5, smoothstep(55.0, 65.0, length(vPfWorld.xz)));`);
  };
  mat.needsUpdate = true;
  return mat;
}
