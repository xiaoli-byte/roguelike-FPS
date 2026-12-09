import * as THREE from 'three';

/**
 * 刷怪时的渲染预热（2026-12-09 发布检查：1-4 首领刷出 / 现身那几帧现编十几个着色器、现传十几张贴图，卡 0.2–0.6 s）。
 *
 *  - 着色器：刷出来就对整只调 renderer.compileAsync——有 KHR_parallel_shader_compile（Chrome / ANGLE 都有）时在后台并行编，
 *    不卡主线程。首领登场演出里有一段「还没现身」（BossBrain.waitingForSpawn，旱魃 2.2 s、蜃 0.3 s…），现身前多半就编好了；
 *    compile 遍历全部子物体（藏着的也编），游戏里后处理已把色调映射切成 None，编出来的就是实际要用的变体（见 PostStack.prime）。
 *  - 贴图：第一次画到时才同步上传，大图一张十几毫秒——刷出来就排队，每帧按时间预算用 renderer.initTexture 先传。
 *
 * 同一种敌人第二次刷出来的程序、贴图都已在 GPU 上：只在每种敌人第一次出现、和每只首领刷出时做。
 */
const TEXTURE_KEYS = [
  'map', 'normalMap', 'emissiveMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'alphaMap', 'bumpMap', 'lightMap',
  'specularMap', 'gradientMap', 'matcap', 'displacementMap', 'clearcoatMap', 'clearcoatNormalMap', 'sheenColorMap',
  'transmissionMap', 'thicknessMap', 'iridescenceMap', 'specularColorMap', 'specularIntensityMap', 'anisotropyMap',
] as const;

export interface WarmTarget {
  readonly root: THREE.Object3D;
  readonly isBoss?: boolean;
  readonly def: { readonly id: string };
}

export class SpawnWarm {
  private readonly queue: THREE.Texture[] = [];
  private readonly queued = new WeakSet<THREE.Texture>();
  private readonly seenDefs = new Set<string>();

  constructor(
    private readonly renderer: () => THREE.WebGLRenderer | null | undefined,
    private readonly camera: () => THREE.Camera | null | undefined,
    private readonly scene: () => THREE.Scene | null | undefined,
  ) {}

  /** 还没传的贴图张数（测试 / 调试用） */
  get pendingTextures(): number {
    return this.queue.length;
  }

  /** 新刷出来的一只：首领每次都做，普通敌人每种只做第一只 */
  add(e: WarmTarget): void {
    if (!e.isBoss && this.seenDefs.has(e.def.id)) return;
    this.seenDefs.add(e.def.id);
    const r = this.renderer(), cam = this.camera(), scene = this.scene();
    e.root.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m]) this.collect(mat);
    });
    if (!r || !cam || !scene || typeof r.compileAsync !== 'function') return;
    try {
      r.compileAsync(e.root, cam, scene).catch(() => undefined);
    } catch (err) {
      console.warn('[SpawnWarm] 预编译失败（不影响运行，第一次画到时再编）', err);
    }
  }

  /** 每帧：按时间预算先传排队的贴图（传不完留到下一帧；真画到了 three 自己会传，这里只是提前） */
  update(budgetMs = 4): void {
    if (this.queue.length === 0) return;
    const r = this.renderer();
    if (!r || typeof r.initTexture !== 'function') { this.queue.length = 0; return; }
    const t0 = performance.now();
    while (this.queue.length > 0 && performance.now() - t0 < budgetMs) {
      const t = this.queue.shift()!;
      try {
        r.initTexture(t);
      } catch {
        // 图还没读到 / 已释放：第一次画到时 three 照常处理
      }
    }
  }

  /** 换关：上一关没传完的不传了 */
  clear(): void {
    this.queue.length = 0;
  }

  private collect(mat: THREE.Material): void {
    const rec = mat as unknown as Record<string, unknown>;
    for (const k of TEXTURE_KEYS) this.push(rec[k]);
    const uniforms = (mat as THREE.ShaderMaterial).uniforms;
    if (uniforms) for (const u of Object.values(uniforms)) this.push(u?.value);
  }

  private push(v: unknown): void {
    const t = v as THREE.Texture | null | undefined;
    if (!t || !t.isTexture || this.queued.has(t)) return;
    // 渲染目标的贴图、视频 / 画布这类每帧在变的不排
    if ((t as unknown as { isRenderTargetTexture?: boolean }).isRenderTargetTexture || (t as THREE.VideoTexture).isVideoTexture) return;
    this.queued.add(t);
    this.queue.push(t);
  }
}
