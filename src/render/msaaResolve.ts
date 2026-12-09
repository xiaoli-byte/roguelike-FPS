import type * as THREE from 'three';

/**
 * 多重采样场景目标的解析（MSAA resolve）。后处理（PostStack、第四章的 FilmPost）把世界和枪模先后画进同一张
 * 多重采样的 hdr 目标，再拿它的颜色贴图做后期。three 在每次往多重采样目标画完的 render() 末尾都解析一次，
 * 颜色和深度都从多重采样缓冲拷到普通贴图里。这里省掉两样白做的：
 *
 *   1. 深度不解析（{@link colorOnlyResolve}）：后期只取颜色，没有谁读解析出来的深度。D3D11（Windows 上的
 *      ANGLE）的多重采样深度解析要走着色器，很贵。2026-12-09 实测 Intel 核显、1536×1152、高档 4×：
 *      一帧两次（世界一次、枪模一次）共 2.0 ms，整帧 20 ms。
 *   2. 世界那一遍画完不解析（{@link renderWithoutResolve}）：紧接着枪模还要画进同一张目标，枪模那一遍末尾
 *      还会再解析一次，世界那一遍解析出的颜色没人看就被盖掉。同一台机器上再省 0.35 ms。
 */

/** 建场景目标时调一次：只解析颜色，不解析深度 */
export function colorOnlyResolve(target: THREE.WebGLRenderTarget): void {
  target.resolveDepthBuffer = false;
}

type Blit = WebGL2RenderingContext['blitFramebuffer'];

/**
 * 执行 draw()（往 target 里画的一次 renderer.render），跳过 three 在 render() 末尾对 target 做的那次解析。
 * 只在同一帧接着还要往 target 里画、由后一遍去解析时用。
 *
 * three 没有「这一次别解析」的开关，所以 draw() 期间暂时接管 gl.blitFramebuffer：读的是 target 的多重采样
 * 帧缓冲的那次拷贝就跳过，往别的目标的解析照常。target 第一次画之前还没有帧缓冲，或者不是多重采样的
 * （或者 three 改了内部字段名、取不到），就照常画、照常解析，结果不会错。
 */
export function renderWithoutResolve(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget, draw: () => void): void {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const fb = target.samples > 0
    ? (renderer.properties.get(target) as { __webglMultisampledFramebuffer?: WebGLFramebuffer }).__webglMultisampledFramebuffer
    : undefined;
  if (!fb || typeof gl.blitFramebuffer !== 'function') {
    draw();
    return;
  }
  const own = Object.prototype.hasOwnProperty.call(gl, 'blitFramebuffer');
  const blit = gl.blitFramebuffer;
  gl.blitFramebuffer = ((...args: Parameters<Blit>): void => {
    if (gl.getParameter(gl.READ_FRAMEBUFFER_BINDING) === fb) return;
    blit.apply(gl, args);
  }) as Blit;
  try {
    draw();
  } finally {
    if (own) gl.blitFramebuffer = blit;
    else delete (gl as { blitFramebuffer?: Blit }).blitFramebuffer;
  }
}
