/**
 * 靶场（range.html，2026-11-29）：用正式游戏试一把枪——真实的第一人称、开火、弹体、爆炸、点燃、HUD，只是关卡换成靶场：
 * 开局（1-1 的出生点）后停掉刷怪，玩家无敌、备弹无限，沿视线方向按 8 / 15 / 25 / 35 米摆靶子（左右错开、互不遮挡；
 * 15、25 米各一组三只，看范围爆炸能波及几只），靶子站着不还手，打死 2 秒后原地重生；左上角是伤害统计。
 *
 *   /range.html                       朱雀吐息（缺省）
 *   /range.html?weapon=smg&hero=fox   换枪 / 换英雄（武器 id 见 WeaponDefs，英雄 bear / fox / falcon）
 *   /range.html?target=brute          换靶子种类（敌人 id）
 *
 * 选枪（2026-11-30）：左侧「选枪」列表列出全部武器，鼠标没被游戏锁住时（Esc 暂停后）点一把就换上并回到游戏；
 * 玩的时候按 [ / ] 换上一把 / 下一把。换枪会替掉手上两个武器槽、清空伤害统计，网址里的 weapon 跟着改（刷新还是这把）。
 *
 * 快捷键（避开游戏占用的键）：T 重置靶子，H 耐打靶子（血量 ×10，看燃烧伤害），N 靶子左右走动，B 免换弹，[ ] 换枪。
 * 刷怪导演照常跑，只是刷怪入口加了闸：除了靶场自己刷的靶子一律不放行。
 */
import '../ui/styles.css';
import * as THREE from 'three';
import { Game } from '../core/Game';
import type { IEnemy } from '../core/types';
import { getWeaponDef, hasWeaponDef, WEAPON_DEFS } from '../weapons/WeaponDefs';

const params = new URLSearchParams(location.search);
const HERO = params.get('hero') ?? 'bear';
const WEAPON_PARAM = params.get('weapon') ?? 'flamer';
/** 手上这把的武器 id（网址给的认不得就用朱雀吐息） */
let weaponId = hasWeaponDef(WEAPON_PARAM) ? WEAPON_PARAM : 'flamer';
const TARGET = params.get('target') ?? 'grunt';

/**
 * 靶位：沿开局视线方向的距离（米）与横向偏移（米，右为正）。各组左右错开，站在出生点看每一组都不被前面的挡住
 * （8 米在左、15 米一组在正中、25 米一组在右、35 米在更左）
 */
const SLOTS: readonly { d: number; off: number }[] = [
  { d: 8, off: -3.5 },
  { d: 15, off: -1.6 }, { d: 15, off: 0 }, { d: 15, off: 1.6 },
  { d: 25, off: 5 }, { d: 25, off: 7 }, { d: 25, off: 9 },
  { d: 35, off: -7 },
];
const RESPAWN_DELAY = 2;
const TOUGH_HP = 10;

type Dummy = IEnemy & {
  hp: number;
  maxHp: number;
  think: (dt: number) => void;
  facePlayer?: (rate: number, dt: number) => void;
  desiredX: number;
  desiredZ: number;
};
interface Slot { pos: THREE.Vector3; enemy: Dummy | null; deadAt: number; phase: number }

const game = new Game();
game.start();
const ctx = game.ctx;
const side = document.getElementById('range-side') as HTMLDivElement;
const panel = document.getElementById('range-panel') as HTMLDivElement;
const picker = document.getElementById('range-weapons') as HTMLDivElement;
const loading = document.getElementById('range-loading') as HTMLDivElement;

const until = (cond: () => boolean): Promise<void> => new Promise((res) => {
  const tick = (): void => { if (cond()) res(); else setTimeout(tick, 100); };
  tick();
});

// ───────────── 开局 ─────────────

await until(() => game.state === 'menu');
game.startRun(HERO);
await until(() => game.state === 'playing' && !!ctx.stage.arena);
await new Promise((r) => setTimeout(r, 600));

// 刷怪入口加闸：只放行靶场自己刷的靶子
const enemies = ctx.enemies as unknown as { spawn: (id: string, o: { position: THREE.Vector3; level?: number }) => IEnemy | null; killAll: () => void };
const rawSpawn = enemies.spawn.bind(enemies);
let allowSpawn = false;
enemies.spawn = (id, o) => (allowSpawn ? rawSpawn(id, o) : null);
enemies.killAll();

ctx.player.invulnerableTime = 1e9;
ctx.weapons.give(ctx.weapons.roll({ defId: weaponId, rarity: 0 }));

// 靶位按开局时的视线方向摆
const start = ctx.player.position.clone();
const fwd = ctx.player.getForward(new THREE.Vector3()).setY(0).normalize();
const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
const slots: Slot[] = SLOTS.map((s, i) => {
  const at = start.clone().addScaledVector(fwd, s.d).addScaledVector(right, s.off);
  const pos = at.clone();
  if (!ctx.nav.nearestWalkable(at, pos)) pos.copy(at);
  return { pos, enemy: null, deadAt: -1, phase: i * 1.7 };
});

// 距离牌：每组靶位上方一块「N 米」
function label(text: string): THREE.Sprite {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 96;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(20,14,10,0.72)';
  g.fillRect(8, 14, 240, 68);
  g.strokeStyle = '#ffcf7a'; g.lineWidth = 4; g.strokeRect(8, 14, 240, 68);
  g.fillStyle = '#ffe6b0'; g.font = 'bold 44px "Microsoft YaHei", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 128, 50);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, toneMapped: false, fog: false }));
  s.scale.set(1.6, 0.6, 1);
  return s;
}
for (const d of [...new Set(SLOTS.map((s) => s.d))]) {
  const group = SLOTS.map((s, i) => ({ ...s, i })).filter((s) => s.d === d).sort((a, b) => a.off - b.off);
  const mid = slots[group[Math.floor(group.length / 2)].i];
  const s = label(`${d} 米`);
  s.position.copy(mid.pos).add(new THREE.Vector3(0, 3.1, 0));
  ctx.scene.add(s);
}

// ───────────── 靶子 ─────────────

let tough = false;
let moving = false;
let noReload = false;

function spawnAt(slot: Slot): void {
  allowSpawn = true;
  const e = rawSpawn(TARGET, { position: slot.pos.clone(), level: 1 }) as Dummy | null;
  allowSpawn = false;
  if (!e) return;
  if (tough) e.maxHp = e.hp = e.maxHp * TOUGH_HP;
  // 不还手：AI 换成只转身朝向玩家（moving 时沿横向来回走）
  e.think = (dt: number) => {
    e.facePlayer?.(4, dt);
    if (moving) {
      const v = 2.2 * Math.sign(Math.sin(ctx.time.now * 0.9 + slot.phase) || 1);
      const back = slot.pos.clone().sub(e.position).setY(0);
      e.desiredX = right.x * v + back.x * 0.6;
      e.desiredZ = right.z * v + back.z * 0.6;
    }
  };
  slot.enemy = e;
  slot.deadAt = -1;
}

function resetTargets(): void {
  for (const s of slots) {
    if (s.enemy && s.enemy.alive) s.enemy.hp = 0;
    s.enemy = null;
  }
  enemies.killAll();
  resetStats();
  for (const s of slots) spawnAt(s);
}

function resetStats(): void {
  stats.total = 0; stats.hits = 0; stats.kills = 0; stats.recent.length = 0; stats.maxHit = 0;
}

// ───────────── 伤害统计（按靶子血量差算，含爆炸、燃烧） ─────────────

const stats = { total: 0, hits: 0, kills: 0, maxHit: 0, recent: [] as { t: number; v: number }[] };
const burningUntil = new Map<IEnemy, number>();
const isTarget = (e: IEnemy): boolean => slots.some((s) => s.enemy === e);
const combat = ctx.combat as unknown as { damageEnemy: (e: IEnemy, req: { source?: string; element?: string }) => unknown };
const rawDamage = combat.damageEnemy.bind(combat);
combat.damageEnemy = (e, req) => {
  if (!isTarget(e)) return rawDamage(e, req);
  const d = e as Dummy;
  const hp0 = d.hp;
  const r = rawDamage(e, req);
  const dealt = Math.max(0, hp0 - Math.max(0, d.hp));
  if (dealt > 0) {
    stats.total += dealt;
    stats.recent.push({ t: ctx.time.now, v: dealt });
    if (req.source !== 'status') { stats.hits++; stats.maxHit = Math.max(stats.maxHit, dealt); }
    if (hp0 > 0 && d.hp <= 0) stats.kills++;
  }
  if (req.source === 'status' && req.element === 'fire') burningUntil.set(e, ctx.time.now + 0.7);
  return r;
};

// ───────────── 每帧 ─────────────

const DPS_WINDOW = 3;
function frame(): void {
  const now = ctx.time.now;
  if (game.state === 'playing' || game.state === 'paused') {
    ctx.player.invulnerableTime = 1e9;
    const w = ctx.weapons.active;
    if (w) {
      if (w.reserve < 40) ctx.weapons.addAmmoFraction(1);
      if (noReload && w.mag < fullMag) w.mag = fullMag;
    }
    for (const s of slots) {
      const e = s.enemy;
      if (e && (!e.alive || e.removed)) {
        if (s.deadAt < 0) s.deadAt = now;
        if (now - s.deadAt >= RESPAWN_DELAY) spawnAt(s);
      } else if (!e) spawnAt(s);
    }
  }
  while (stats.recent.length && now - stats.recent[0].t > DPS_WINDOW) stats.recent.shift();
  const recent = stats.recent.reduce((a, r) => a + r.v, 0);
  const burning = slots.filter((s) => s.enemy && s.enemy.alive && (burningUntil.get(s.enemy) ?? 0) > now).length;
  const alive = slots.filter((s) => s.enemy && s.enemy.alive).length;
  const name = weaponName;
  const tag = (on: boolean): string => (on ? '<span class="on">开</span>' : '关');
  panel.innerHTML = `<h1>${name} · 靶场</h1>
    <div class="row"><span>近 ${DPS_WINDOW} 秒秒伤</span><b>${Math.round(recent / DPS_WINDOW)}</b></div>
    <div class="row"><span>总伤害 / 命中</span><b>${Math.round(stats.total)} / ${stats.hits}</b></div>
    <div class="row"><span>单次最高</span><b>${Math.round(stats.maxHit)}</b></div>
    <div class="row"><span>击杀 / 燃烧中</span><b>${stats.kills} / ${burning}</b></div>
    <div class="row"><span>靶子</span><b>${alive} / ${slots.length}</b></div>
    <div class="keys">点画面锁定鼠标 · 左键开火 · 右键开镜 · R 换弹 · Esc 暂停<br>
      <span>T</span> 重置靶子 · <span>H</span> 耐打靶子 ${tag(tough)}<br>
      <span>N</span> 靶子走动 ${tag(moving)} · <span>B</span> 免换弹 ${tag(noReload)}<br>
      <span>[</span> <span>]</span> 换枪 · Esc 后可以点下面的列表选枪</div>`;
  requestAnimationFrame(frame);
}

let fullMag = ctx.weapons.active?.mag ?? 0;
let weaponName = getWeaponDef(weaponId).name;
document.title = `${weaponName} · 靶场`;

// ───────────── 选枪 ─────────────

const weaponButtons = new Map<string, HTMLButtonElement>();
function markWeapon(): void {
  for (const [id, b] of weaponButtons) b.classList.toggle('cur', id === weaponId);
}

/** 换上这把枪（普通品质，替掉手上两个武器槽），清空伤害统计；靶子留着 */
function equip(id: string): void {
  if (!hasWeaponDef(id) || (game.state !== 'playing' && game.state !== 'paused')) return;
  (ctx.weapons as unknown as { debugLoadout: (specs: readonly { defId: string; rarity: number }[]) => void }).debugLoadout([{ defId: id, rarity: 0 }]);
  weaponId = id;
  weaponName = getWeaponDef(id).name;
  fullMag = ctx.weapons.active?.mag ?? 0;
  resetStats();
  document.title = `${weaponName} · 靶场`;
  markWeapon();
  const url = new URL(location.href);
  url.searchParams.set('weapon', id);
  history.replaceState(null, '', url);
}

/** 换到列表里往后 / 往前数的那把（到头绕回去） */
function cycleWeapon(step: number): void {
  const ids = WEAPON_DEFS.map((d) => d.id);
  equip(ids[(ids.indexOf(weaponId) + step + ids.length) % ids.length]);
}

{
  const title = document.createElement('h2');
  title.innerHTML = '选枪 <small>Esc 后点选，或按 [ ]</small>';
  const grid = document.createElement('div');
  grid.className = 'grid';
  for (const d of WEAPON_DEFS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = d.name;
    b.title = `${d.category} · ${d.id}`;
    b.addEventListener('click', () => {
      equip(d.id);
      // 点完直接回到游戏：暂停着就继续（会重新锁鼠标），没暂停就只锁鼠标
      if (game.state === 'paused') game.resume();
      else if (game.state === 'playing') ctx.input.requestLock();
    });
    weaponButtons.set(d.id, b);
    grid.appendChild(b);
  }
  picker.append(title, grid);
  markWeapon();
}

window.addEventListener('keydown', (ev) => {
  if (game.state !== 'playing') return;
  switch (ev.code) {
    case 'KeyT': resetTargets(); break;
    case 'KeyH': tough = !tough; resetTargets(); break;
    case 'KeyN': moving = !moving; break;
    case 'KeyB': noReload = !noReload; break;
    case 'BracketLeft': cycleWeapon(-1); break;
    case 'BracketRight': cycleWeapon(1); break;
  }
});

for (const s of slots) spawnAt(s);
loading.remove();
side.hidden = false;
requestAnimationFrame(frame);
/**
 * 逐帧核对（2026-12-09）：freeze() 停掉自动渲染（requestAnimationFrame 换成空函数），之后 step(n) 每次按 1/60 秒推一帧，
 * shot(名字) 把这一帧的画布交给本机截图保存服务（127.0.0.1:8799，开发检查用）；fire(true / false) 按住 / 松开开火，reload() 按一下换弹
 */
const capture = {
  t: performance.now(),
  raf: null as null | typeof requestAnimationFrame,
  freeze(): void { if (!capture.raf) { capture.raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = () => 0; } },
  step(n = 1): void { const g = game as unknown as { frame: (t: number) => void }; for (let i = 0; i < n; i++) { capture.t += 1000 / 60; g.frame(capture.t); } },
  async shot(name: string): Promise<boolean> {
    const url = ctx.renderer.domElement.toDataURL('image/png');
    const r = await fetch(`http://127.0.0.1:8799/save?name=${encodeURIComponent(name)}`, { method: 'POST', body: url }).catch(() => null);
    return !!r?.ok;
  },
  fire(on: boolean): void {
    const inp = ctx.input as unknown as { buttons: Set<number>; buttonsPressed: Set<number> };
    if (on) { inp.buttons.add(0); inp.buttonsPressed.add(0); } else inp.buttons.delete(0);
  },
  reload(): void { (ctx.input as unknown as { keysPressed: Set<string> }).keysPressed.add('KeyR'); },
};
(window as unknown as { __range: unknown }).__range = { game, ctx, slots, stats, resetTargets, ...capture, capture };
