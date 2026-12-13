/** 声床参数（AmbienceSense 每帧填，AmbienceBed 发给处理器）；没特别说明的都是 0..1 */
export interface AmbienceParams {
  /** 总音量 */
  volume: number;
  /** 风的强度 */
  wind: number;
  /** 开阔度：山脊、空地 1；背风的沟里、墙脚、屋里低 */
  exposure: number;
  /** 风的声像（−1 左 .. 1 右，偏向上风） */
  windPan: number;
  /** 雨强 */
  rain: number;
  /** 周围 2–14 m 的表面：软（草 / 土）、硬（岩、石、木、屋顶）、水、雪；和为 1 */
  soft: number;
  hard: number;
  water: number;
  snow: number;
  /** 头顶有遮挡（雨打在屋顶 / 桥面 / 檐上） */
  roof: number;
  /** 被围起来的程度（屋里、檐下：外面的声音低通） */
  indoor: number;
  /** 檐口滴水的量（下雨时和雨停后还湿着的时候）与声像 */
  drip: number;
  dripPan: number;
  /** 大江大河的轰鸣与声像 */
  roar: number;
  roarPan: number;
  /** 溪流潺潺与声像 */
  stream: number;
  streamPan: number;
  /** 静水拍岸与声像 */
  lap: number;
  lapPan: number;
  /** 海若宫与冰下的远声。音高按 0–1 控制，其他区域的两种声源默认静音。 */
  chime: number;
  whale: number;
  whalePitch: number;
}

export const AMBIENCE_DEFAULTS: AmbienceParams = {
  volume: 1, wind: 0.3, exposure: 1, windPan: 0, rain: 0, soft: 1, hard: 0, water: 0, snow: 0, roof: 0, indoor: 0,
  drip: 0, dripPan: 0, roar: 0, roarPan: 0, stream: 0, streamPan: 0, lap: 0, lapPan: 0, chime: 0, whale: 0, whalePitch: 0,
};

/** 每个场景一个处理器。每块平滑一次环境参数，逐样本运行连续声场，再叠加有位置的短声。 */
export const AMBIENCE_WORKLET_SRC = /* js */ `
const INITIAL = ${JSON.stringify(AMBIENCE_DEFAULTS)};
const SR = sampleRate, TAU = Math.PI*2;
const constrain = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const pole = hz => 1-Math.exp(-TAU*hz/SR);

class Air {
  constructor() {
    this.bass = this.body = this.mid = this.dust = this.inside = 0;
    this.a = pole(86);
    this.b = pole(370);
    this.c = pole(1430);
    this.d = pole(6200);
    this.e = pole(510);
  }
  tick(n, m, wind, rain, water, river, roof, inside) {
    this.bass += this.a*(n-this.bass);
    this.body += this.b*(n-this.body);
    this.mid += this.c*(n-this.mid);
    this.dust += this.d*(m-this.dust);
    const air = (this.body-this.bass)*11.2 + this.bass*6.4;
    const spray = (this.dust-.44*m)*4.3;
    const surf = this.bass*16 + (this.mid-this.body)*2.14;
    const outside = air*wind + spray*rain + (this.mid*3.19+this.dust*.8)*water + surf*river;
    this.inside += this.e*(outside-this.inside);
    return outside + (this.inside*.68-outside)*inside + (this.dust*1.13+this.mid*2.56)*roof;
  }
}

class Landscape extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.alive = true;
    this.seed = 1+(Math.random()*2147483646|0);
    this.t = 0;
    const initial = options && options.processorOptions && options.processorOptions.params;
    this.p = {...INITIAL, ...initial};
    this.target = {...this.p};
    this.keys = Object.keys(this.p);
    this.l = new Air();
    this.r = new Air();
    this.song = 0;
    this.lastChime = 0;
    this.pool = Array.from({length:112}, () => ({left:0}));
    this.cursor = 0;
    this.port.onmessage = e => {
      const m = e.data;
      if (m.type === 'p') Object.assign(this.target, m.p);
      if (m.type === 'stop') this.alive = false;
      if (m.type === 'ice') this.ice(m.phase, m.gain, m.pan);
      if (m.type === 'bronze') this.bronze(m.sound, m.gain, m.pan);
      if (m.type === 'thunder') this.storm(m.dist, m.pan);
    };
  }
  random() {
    let x = this.seed;
    x ^= x<<13; x ^= x>>>17; x ^= x<<5;
    this.seed = x;
    return (x>>>0)/4294967296;
  }
  // 一次短声由若干阻尼模态或空气脉冲拼成。所有活动项复用固定大小的池。
  grain(delay, amp, pan, frequency, decay, air=0, glide=0) {
    if (!(amp>0)) return;
    let v;
    for (let j=0; j<this.pool.length; j++) {
      this.cursor = (this.cursor+1)%this.pool.length;
      v = this.pool[this.cursor];
      if (v.left <= 0) break;
    }
    if (v.left>0) return;
    v.delay = Math.round(delay*SR);
    v.left = Math.round(decay*7.2*SR);
    v.damp = Math.exp(-1/(decay*SR));
    v.volume = amp;
    v.panL = Math.sqrt(.5-.5*constrain(pan,-1,1));
    v.panR = Math.sqrt(.5+.5*constrain(pan,-1,1));
    v.phase = 0;
    v.speed = TAU*frequency/SR;
    v.slide = TAU*glide/(decay*SR*SR);
    v.filter = air ? pole(air) : 0;
    v.sample = 0;
    v.fade = 0;
    v.attack = 1/Math.max(3,SR*Math.min(.009,decay*.077));
  }
  bell(gain, pan, f, dur) {
    this.grain(0,gain,pan,f,dur);
    this.grain(.003,gain*.47,pan,1.486*f,dur*.84);
    this.grain(.009,gain*.39,pan,2.039*f,dur*.61);
    this.grain(.015,gain*.25,pan,2.699*f,dur*.49);
    this.grain(.004,gain*.17,pan,4.15*f,dur*.2);
    this.grain(.012,gain*.23,pan,1.006*f,dur*.76);
  }
  bronze(sound,g,pan) {
    if (sound==='chime') {
      this.bell(g*.163,pan,879,.293);
      this.grain(.073,g*.061,pan,1319,.17);
    } else if (sound==='bell') {
      this.bell(g*.233,pan,244,.493);
      this.grain(.001,g*.13,pan,121,.38);
    } else if (sound==='strike') {
      this.grain(.001,g*.38,pan,82,.218,0,-12);
      this.grain(0,g*.81,pan,0,.147,159);
      this.grain(.018,g*.124,pan,145,.26);
    } else {
      for (let j=0;j<7;j++) {
        const t = j*.041;
        this.grain(t,g*.225,pan,498+this.random()*620,.028);
        this.grain(t+.008,g*.25,pan,0,.017,5400);
      }
    }
  }
  ice(phase,g,pan) {
    const freeze = phase==='freeze', thaw = phase==='thaw';
    const scale = g*(freeze ? 1 : thaw ? .63 : .51);
    this.grain(0,.25*scale,pan,freeze ? 135 : thaw ? 427 : 731,.104,0,thaw ? 63 : -15);
    this.grain(.013,.28*scale,pan,0,.069,freeze ? 3760 : 2350);
    if (freeze) this.grain(.02,.25*g,pan,88,.108);
    for (let j=0;j<11;j++) {
      this.grain(.033*j,.11*scale,pan,570+this.random()*1970,.023,0,thaw ? 460 : -70);
    }
  }
  storm(distance,pan) {
    const g = 1/(1+distance/660);
    for (let j=0;j<10;j++) {
      const t = .32*j + this.random()*.22;
      const a = g*(1-.064*j);
      this.grain(t,a*1.36,pan,0,.31,91+260*g);
      this.grain(t,a*.12,pan,38+this.random()*22,.26);
      this.grain(t+.08,a*.44*g,pan,0,.19,1700+2500*g);
    }
  }

  details(p, dt) {
    if (p.chime>.15 && this.lastChime<=.15) this.bell(.11*p.chime, .22, 734, .39);
    this.lastChime = p.chime;
    const inside = 1-.87*p.indoor;
    if (p.rain>0) {
      const rate = dt*p.rain;
      if (this.random() < rate*88) {
        const pan = this.random()*2-1;
        if (p.hard>0) this.grain(0,.127*inside*p.hard,pan,970+this.random()*1750,.009);
        if (p.soft>0) this.grain(0,.131*inside*p.soft,pan,0,.008,2670);
        if (p.water>0) this.grain(0,.098*inside*p.water,pan,774+this.random()*1160,.011,0,97);
        if (p.roof>0) this.grain(0,.118*p.roof,pan,422+this.random()*670,.013);
      }
    }
    if (p.drip>0 && this.random()<dt*5.7*p.drip) {
      this.grain(0,.146*p.drip,p.dripPan,510+this.random()*440,.037,0,122);
      this.grain(.023,.109*p.drip,p.dripPan,0,.021,2960);
    }
    if (p.stream>0 && this.random()<dt*38*p.stream)
      this.grain(0,p.stream*.052,p.streamPan,339+this.random()*1220,.02,0,94);
    if (p.lap>0 && this.random()<dt*4.2*p.lap)
      this.grain(.007,.122*p.lap,p.lapPan,0,.11,976);
  }

  process(_, outputs) {
    if (!this.alive) return false;
    const left = outputs[0][0], right = outputs[0][1];
    const frames = left.length, dt = frames/SR, p = this.p;
    const alpha = 1-Math.exp(-dt/.17);
    for (let i=0;i<this.keys.length;i++) {
      const k = this.keys[i], value = this.target[k];
      if (Number.isFinite(value)) p[k] += (value-p[k])*alpha;
    }
    const t = this.t;
    this.t += dt;
    this.details(p,dt);
    const gust = .884+.20*Math.sin(t*1.35+.65*Math.sin(t*.53))+.119*Math.sin(t*3.61);
    const wind = p.wind*(.044+.078*p.exposure)*gust;
    const rain = p.rain*(.025+.023*p.soft+.048*p.hard+.032*p.water);
    const river = p.roar*.097*(1+.15*Math.sin(t*1.56));
    const wash = p.lap*.058*(.72+.28*Math.sin(3.19*t));
    const stream = p.stream*.051;
    const roof = p.roof*p.rain*.064;
    const inside = p.indoor;
    const wL = wind*(1-.76*p.windPan), wR = wind*(1+.76*p.windPan);
    const sL = stream*(1-.92*p.streamPan)+wash*(1-.92*p.lapPan);
    const sR = stream*(1+.92*p.streamPan)+wash*(1+.92*p.lapPan);
    const rL = river*(1-.84*p.roarPan), rR = river*(1+.84*p.roarPan);
    const pitch = TAU*(88+289*p.whalePitch)*(1+.043*Math.sin(3.76*t)+.004*Math.sin(22*t))/SR;
    for (let i=0;i<frames;i++) {
      const a = this.random()*2-1, b = this.random()*2-1;
      left[i] = this.l.tick(a,this.random()*2-1,wL,rain,sL,rL,roof,inside);
      right[i] = this.r.tick(b,this.random()*2-1,wR,rain,sR,rR,roof,inside);
      if (p.whale>.00001) {
        this.song += pitch;
        const tone = p.whale*(.083*Math.sin(this.song)+.021*Math.sin(2*this.song)+.014*Math.sin(2.997*this.song));
        left[i] += tone*(1-.74*p.lapPan);
        right[i] += tone*(1+.74*p.lapPan);
      }
    }
    for (let k=0;k<this.pool.length;k++) {
      const v = this.pool[k];
      if (v.left<=0) continue;
      if (v.delay>=frames) { v.delay -= frames; continue; }
      for (let i=v.delay;i<frames && v.left>0;i++,v.left--) {
        if (v.filter) v.sample += v.filter*(this.random()*2-1-v.sample);
        else {
          v.phase += v.speed;
          v.speed += v.slide;
          v.sample = Math.sin(v.phase);
        }
        v.fade = Math.min(1, v.fade+v.attack);
        const y = v.volume*v.fade*v.sample;
        left[i] += y*v.panL;
        right[i] += y*v.panR;
        v.volume *= v.damp;
      }
      v.delay = 0;
    }
    for (let i=0;i<frames;i++) {
      const l = left[i]*p.volume, r = right[i]*p.volume;
      left[i] = l/Math.sqrt(1+l*l);
      right[i] = r/Math.sqrt(1+r*r);
    }
    return true;
  }
}
registerProcessor('ambience-bed', Landscape);
`;
