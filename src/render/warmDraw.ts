import type * as THREE from 'three';

/**
 * 进关预画（2026-12-09 发布检查）：换关的黑幕里把整个场景照游戏的渲染路径画一帧（Game.warmStage 调，首领由它先造一只摆进来）。
 *
 * 为什么只 renderer.compile 不够：Windows 上 Chrome 走 ANGLE/D3D11，着色器链接以后，第一次真正画某个网格时
 * 还要按顶点格式 / 渲染目标格式现编一份 D3D 着色器，大贴图也是第一次画到才传上去——
 * 实测 1-4 走到泉边第一眼卡 1.6 s（CPU 只花 2 ms，全在等 GPU），首领现身再卡 0.2–0.6 s（都是第一次玩时；之后浏览器有着色器缓存）。
 * 这些都挪到黑幕里一次做掉：视锥剔除全关（身后、远处的也画），距离剔除由调用方先放开；
 * draw() 就是游戏每帧那一下（后处理接管时画进 HDR 目标，变体和游戏里一致）。
 */
export interface WarmDrawOptions {
  scene: THREE.Scene;
  draw: () => void;
}

export interface WarmDrawResult {
  ms: number;
  /** 这次临时关掉视锥剔除的物体数 */
  unculled: number;
}

export function warmDraw(o: WarmDrawOptions): WarmDrawResult {
  const t0 = performance.now();
  const culled: THREE.Object3D[] = [];
  o.scene.traverse((obj) => {
    if (obj.frustumCulled) {
      obj.frustumCulled = false;
      culled.push(obj);
    }
  });
  try {
    o.draw();
  } finally {
    for (const obj of culled) obj.frustumCulled = true;
  }
  return { ms: performance.now() - t0, unculled: culled.length };
}
