/**
 * 在章节的立体声底景之上，根据镜头位置和天气实时生成风雨、水流与机关声。
 * 浏览器不支持 AudioWorklet 时仍然保留章节底景。
 */
import * as THREE from 'three';
import { AMBIENCE_DEFAULTS, AMBIENCE_WORKLET_SRC, type AmbienceParams } from './ambienceWorklet';

export type { AmbienceParams };

/** 声床要接的音频总线：起来时回调一次（已经起来就马上调），给出 AudioContext 和要接进去的节点 */
export interface AmbiencePort {
  onReady(fn: (p: { ac: AudioContext | null; out: AudioNode | null }) => void): void | (() => void);
}

/** 处理器在一个 AudioContext 里只能注册一次（第二次 registerProcessor 会抛错）：按上下文缓存载入 */
const modules = new WeakMap<BaseAudioContext, Promise<void>>();
function loadModule(ac: BaseAudioContext): Promise<void> {
  let p = modules.get(ac);
  if (!p) {
    const url = URL.createObjectURL(new Blob([AMBIENCE_WORKLET_SRC], { type: 'text/javascript' }));
    p = ac.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
    p.catch(() => modules.delete(ac));
    modules.set(ac, p);
  }
  return p;
}

const _d = new THREE.Vector3();
const _r = new THREE.Vector3();
const _q = new THREE.Quaternion();

function spatial(at: THREE.Vector3, camera: THREE.Camera) {
  camera.getWorldPosition(_d);
  _d.subVectors(at, _d);
  const dist = _d.length();
  _r.set(1, 0, 0).applyQuaternion(camera.getWorldQuaternion(_q)).setY(0);
  const pan = dist > 1 && _r.lengthSq() > 1e-6 ? THREE.MathUtils.clamp(_d.setY(0).normalize().dot(_r.normalize()), -1, 1) : 0;
  return {dist, pan};
}

export class AmbienceBed {
  /** 声床音量（乘在 params.volume 上；SynthPlayer.volume 再管总音量） */
  volume = 1;
  /** 这一帧的环境（AmbienceSense.update 填） */
  readonly params: AmbienceParams = { ...AMBIENCE_DEFAULTS };
  private node: AudioWorkletNode | null = null;
  private gate: GainNode | null = null;
  private clock = 0;
  private sendIn = 0;
  private rumbleIn = 10;
  private readonly queue: { at: number; dist: number; pan: number }[] = [];
  private readonly cancelWait: void | (() => void);

  /** player：检视页的 SynthPlayer（out = 总音量）或正式游戏 AudioSystem.ambiencePort()（out = Ambience 总线） */
  constructor(player: AmbiencePort) {
    this.cancelWait = player.onReady(p => { void this.start(p); });
  }

  /** 处理器已经在跑 */
  get running(): boolean { return !!this.node; }

  private disposed = false;

  private async start(p: { ac: AudioContext | null; out: AudioNode | null }): Promise<void> {
    const ac = p.ac, out = p.out;
    if (!ac || !out || !ac.audioWorklet || this.disposed) return;
    try {
      await loadModule(ac);
      if (this.disposed) return;
      const node = new AudioWorkletNode(ac, 'ambience-bed', {
        numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2],
        processorOptions: { params: { ...this.params, volume: this.params.volume * this.volume } },
      });
      const gate = this.gate = ac.createGain();
      gate.gain.setValueAtTime(0, ac.currentTime);
      gate.gain.linearRampToValueAtTime(1, ac.currentTime+.24);
      node.connect(gate).connect(out);
      this.node = node;
      this.post();
    } catch (err) {
      console.warn('[AmbienceBed] 环境声床起不来，不出声', err);
    }
  }

  /** 换关 / 离开：断开处理器（之后的 update 什么都不做） */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelWait?.();
    this.queue.length = 0;
    const node = this.node, gate = this.gate;
    this.node = this.gate = null;
    if (node && gate) {
      const now = gate.context.currentTime;
      const level = gate.gain.value;
      gate.gain.cancelScheduledValues(now);
      gate.gain.setValueAtTime(level, now);
      gate.gain.linearRampToValueAtTime(0, now+.08);
      setTimeout(() => {
        node.port.postMessage({ type: 'stop' });
        node.disconnect();
        gate.disconnect();
      }, 120);
    }
  }

  /** 每帧（params 填好之后）：到点的雷发出去、雷暴里偶尔一声远雷、参数每 0.08 s 发一次 */
  update(dt: number): void {
    if (this.disposed) return;
    this.clock += dt;
    for (let i = this.queue.length - 1; i >= 0; i--) {
      const q = this.queue[i];
      if (q.at > this.clock) continue;
      this.queue.splice(i, 1);
      this.node?.port.postMessage({ type: 'thunder', dist: q.dist, pan: q.pan });
    }
    const rain = this.params.rain;
    if (rain > 0.35) {
      this.rumbleIn -= dt;
      if (this.rumbleIn <= 0) {
        this.rumbleIn = 9 + Math.random() * 22 / rain;
        this.thunderAt(1800 + Math.random() * 5000, Math.random() * 1.6 - 0.8, 0);
      }
    }
    this.sendIn -= dt;
    if (this.sendIn <= 0) { this.sendIn = 0.08; this.post(); }
  }

  /** 一声雷：dist 米外、声像 pan（−1..1）；缺省按声速晚到 */
  thunderAt(dist: number, pan: number, delay = dist / 343): void {
    if (this.queue.length > 8) this.queue.shift();
    this.queue.push({ at: this.clock + delay, dist, pan });
  }

  /** 落雷劈在 at：按此刻镜头算距离和左右 */
  strike(at: THREE.Vector3, camera: THREE.Camera): void {
    const {dist, pan} = spatial(at,camera);
    this.thunderAt(dist, pan);
  }

  /** 冻潮的短声只在事件发生时发出，音频尚未解锁时不积压过时的提示。 */
  iceAt(phase: 'warn'|'freeze'|'thaw', at: THREE.Vector3, camera: THREE.Camera): void {
    if (!this.node) return;
    const {dist, pan} = spatial(at,camera);
    const gain = 1 / (1 + (dist / 22) ** 2);
    this.node.port.postMessage({type:'ice', phase, gain, pan:pan*.86});
  }

  /** 机关的铜铃、钟腹和链轮。与环境共用声场，未解锁时由调用处播放短促提示。 */
  bronzeAt(sound:'chime'|'bell'|'strike'|'chain',at:THREE.Vector3,camera:THREE.Camera,strength=1) {
    if(!this.node)return false;
    const {dist,pan}=spatial(at,camera);
    this.node.port.postMessage({type:'bronze',sound,gain:strength/(1+(dist/19)**2),pan:pan*.82});
    return true;
  }

  private post(): void {
    if (!this.node) return;
    this.node.port.postMessage({ type: 'p', p: { ...this.params, volume: this.params.volume * this.volume } });
  }
}
