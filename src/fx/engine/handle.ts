/**
 * 特效句柄（Unity FxHandle / FxSlot）：一次播放占一个池化槽位，句柄记着槽位和「代」——槽位被复用、播完之后，句柄上的操作都是空操作，
 * 所以重复调用、迟到调用都安全。
 */
import type * as THREE from 'three';

export abstract class FxSlot {
  gen = 0;
  active = false;

  claim(): void {
    this.gen++;
    this.active = true;
  }

  abstract cancelFx(): void;
  retargetFx(_from: THREE.Vector3, _to: THREE.Vector3): void {}
  moveFx(_position: THREE.Vector3): void {}
}

export class FxHandle {
  static readonly NONE = new FxHandle(null, 0);

  constructor(private readonly slot: FxSlot | null, private readonly gen: number) {}

  static of(slot: FxSlot | null): FxHandle {
    return slot ? new FxHandle(slot, slot.gen) : FxHandle.NONE;
  }

  /** 还在播（没结束、没被收起、槽位没被复用） */
  get alive(): boolean {
    return !!this.slot && this.slot.gen === this.gen && this.slot.active;
  }

  /** 提前结束：粒子截短寿命、灯和环约 0.1 s 淡出 */
  cancel(): void {
    if (this.alive) this.slot!.cancelFx();
  }

  retarget(from: THREE.Vector3, to: THREE.Vector3): void {
    if (this.alive) this.slot!.retargetFx(from, to);
  }

  moveTo(position: THREE.Vector3): void {
    if (this.alive) this.slot!.moveFx(position);
  }

  /** 给只认「取消函数」的旧接口用 */
  canceller(): () => void {
    return () => this.cancel();
  }
}
