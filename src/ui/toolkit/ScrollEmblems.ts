/**
 * 秘卷纹样。48 × 48 的浮雕剪影，图鉴、行囊、三选一共用同一枚。
 * 只组合本文件的 SVG 常量；游戏数据仅用于查表。组合卷复用对应元素的纹样。
 */
import { icon } from '../dom';

const solid = (d: string) => `<path fill="currentColor" fill-rule="evenodd" d="${d}"/>`;
const line = (d: string, w = 3) => `<path stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" fill="none" d="${d}"/>`;
const ring = (x: number, y: number, r: number, w = 3) => `<circle cx="${x}" cy="${y}" r="${r}" fill="none" stroke="currentColor" stroke-width="${w}"/>`;
const place = (shape: string, scale: number, x = 24, y = 24, angle = 0) =>
  `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${scale}) translate(-24 -24)">${shape}</g>`;
const pair = (half: string) => half + `<g transform="translate(48 0) scale(-1 1)">${half}</g>`;
const radial = (shape: string, n: number) => Array.from({ length: n }, (_, i) => place(shape, 1, 24, 24, i * 360 / n)).join('');
const glint = solid('M24 2Q26 22 43 24Q26 26 24 46Q22 26 5 24Q22 22 24 2Z');
const star = (x: number, y: number, size = .28) => place(glint, size, x, y);
const lozenge = solid('M24 2L40 24L24 46L8 24Z');
const blaze = solid('M22 2C37 12 25 18 33 22Q37 17 35 12C48 22 44 39 27 46C34 36 24 33 24 25C21 31 13 36 20 45C6 41 1 26 10 17Q9 25 15 26C11 17 26 12 22 2Z');
const bolt = solid('M31 2L7 28H21L16 46L41 19H27Z');
const drop = solid('M24 2C20 10 8 20 8 29A16 16 0 0 0 40 29C40 20 28 10 24 2ZM15 23Q10 37 25 40Q16 36 15 23Z');
const heart = solid('M24 44C17 38 2 27 2 16C2 3 19 1 24 13C29 1 46 3 46 16C46 27 31 38 24 44Z');
const shield = solid('M24 2L43 9L41 24Q39 37 24 46Q9 37 7 24L5 9ZM24 7L10 12L12 24Q14 34 24 40Q34 34 36 24L38 12Z');
const leaf = solid('M3 46Q10 23 34 13Q18 16 8 27Q7 12 28 8Q41 5 45 2Q42 34 17 33L28 26L13 33L6 46Z');
const feather = solid('M4 46L3 43L31 16L10 31Q8 24 16 17L20 13V20L25 9Q33 3 45 3Q44 16 39 22L29 26H36L29 33H20L25 36L14 36Z');
const wing = solid('M3 6Q15 10 46 8Q43 16 21 18L39 19Q34 25 17 26L29 29L14 34L9 43Q6 22 3 6Z');
const wings = pair(solid('M2 8L17 15L21 24L7 18ZM6 21L18 26L21 33L11 29ZM11 32L21 36L23 41L17 39Z'));
const crag = solid('M2 40L12 17L16 22L25 6L32 21L36 15L46 40ZM12 32L18 28L14 24ZM19 35L29 24L25 15ZM31 36L38 30L35 24Z');
const burst = solid('M24 2L29 13L41 7L35 20L47 25L34 29L40 41L28 35L23 47L19 35L6 41L12 29L1 24L14 20L7 6L19 13ZM24 14L20 21L14 24L21 27L24 34L27 27L34 24L28 21Z');
const crescent = solid('M39 37A20 20 0 0 1 23 3A18 18 0 0 0 39 37Z');
const whirl = solid('M3 32C-1 8 27 -7 42 17Q20 -1 3 32ZM45 16C49 40 21 55 6 31Q28 49 45 16Z');
const runes = radial(solid('M24 1L28 7L24 10L20 7Z'), 4);
const aura = ring(24, 24, 17, 2) + runes;
const steps = pair(solid('M4 19L24 6V14L4 25ZM6 32L24 21V29L6 38Z'));
const wind = line('M3 18H25A6 6 0 1 0 19 12M10 25H38A6 6 0 1 0 32 19M4 32H26A6 6 0 1 1 20 38', 4);
const coin = solid('M24 3A21 21 0 1 1 23.99 3ZM15 15V33H33V15Z');
const book = solid('M6 5H42V12H39V36H42V43H6V36H9V12H6ZM14 13V35H34V13Z');
const crack = solid('M26 1L10 26L20 25L14 47L37 18L26 20Z');
const plus = solid('M18 3H30V18H45V30H30V45H18V30H3V18H18Z');

const emblems: Readonly<Record<string, string>> = {
  // 攻势
  keen_blade: solid('M6 39L8 31L31 8L45 3L40 17L17 40L9 42L3 45ZM15 36L38 13L41 7L12 36Z') + star(12, 12) + star(35, 31, .45),
  giant_slayer: pair(solid('M24 4L14 13L11 22L22 17L24 26ZM8 14L3 19L2 31L7 33L6 42L13 43L15 30L20 27L17 23L10 26Z')) + place(bolt, .46, 24, 35),
  shield_breaker: solid('M23 2L5 9L8 27L16 38L20 25L14 26L21 17L11 21L10 12L21 8ZM32 5L44 9L41 28L27 44L21 44L33 21L26 22L31 14L29 10Z') + place(crack, .66, 24, 20),
  armor_piercer: pair(solid('M1 11L17 17L15 22L3 17ZM4 21L16 26L16 31L5 27ZM8 32L18 35L21 42L10 38Z')) + solid('M24 1L32 15L27 14L24 40L20 14L16 15Z'),
  first_blood: star(33, 14, .59) + solid('M2 35L28 19L24 29L39 21L45 23L19 41L23 32L3 44L13 33Z') + star(12, 13),
  executioner: crescent + place(drop, .6, 31, 25) + star(38, 8, .22),
  close_combat: solid('M2 5L15 10L40 38L42 46L32 41L7 16ZM46 5L42 16L32 25L26 19L35 10ZM16 26L21 32L10 43L4 45L6 36Z') + star(24, 8),
  sharpshooter: ring(21, 26, 17) + ring(21, 26, 9) + solid('M17 30L32 9L45 3L41 17ZM36 5L30 6L24 13L31 11Z'),
  hawk_eye: solid('M2 5L25 15L45 8L30 22L20 23L15 18L5 14ZM2 15Q11 23 27 27L22 34L6 26ZM32 25L46 15L42 26L32 29L29 42L24 36Z') + star(24, 6, .2),
  fatal_art: ring(24, 24, 16, 2) + place(glint, .82) + pair(solid('M5 3L15 7L10 12ZM10 36L15 41L5 45Z')),
  headsman: place(crescent, 1, 24, 24, -100) + solid('M6 42L17 25L14 36L34 11L26 28L15 42L12 38Z') + star(15, 15, .34),
  crit_streak: star(24, 24, .86) + star(10, 9, .35) + star(38, 39, .35) + solid('M3 36L7 28L16 33L13 42ZM45 12L41 20L32 15L35 6Z'),
  rapid_fire: solid('M2 30L19 8L11 28ZM3 43L25 7L35 4L17 35ZM22 43L42 12L45 15L33 36Z'),
  swift_hands: place(wing, .85, 25, 24, -24) + line('M3 23L7 31M4 34L6 38', 2.5) + star(36, 34, .45),
  bottomless: solid('M13 3L21 6L25 2L36 4L31 12H17ZM17 15H31L43 30Q46 45 24 45Q3 45 5 30ZM24 20L12 31L24 40L36 31Z') + place(lozenge, .28, 24, 30) + line('M29 13Q41 11 40 20', 3),
  steady: crag + solid('M2 18L6 7L10 12ZM36 8L41 4L45 15Z'),
  meteor_shot: solid('M5 27Q14 15 44 2Q25 15 19 22L41 9L22 26L38 20L22 40Q14 49 6 42Q0 37 5 27ZM7 34A7 7 0 1 0 21 34A7 7 0 1 0 7 34Z') + star(14, 34, .23),
  last_rounds: place(whirl, .94) + place(drop, .5),
  reload_rush: place(whirl, .84, 24, 24, 70) + star(24, 24, .54),
  reload_nova: aura + place(burst, .55),
  blast_master: burst + star(24, 24, .24),
  chain_blast: place(burst, .72, 17, 30) + place(burst, .45, 35, 12) + star(40, 37),
  volatile_rounds: solid('M2 22L16 15L10 3L26 10L43 5L37 18L47 26L34 28L39 44L22 35L9 46L13 30ZM11 23L21 22L21 12L26 20L36 14L30 24L35 26L26 26L28 34L20 27L16 35L18 26Z'),
  thunder_judgment: place(bolt, .98) + pair(solid('M10 5L4 13L8 13L2 24L14 10L10 10L16 5Z')),
  weak_point: ring(24, 24, 14) + radial(line('M24 2V15'), 4) + place(lozenge, .24),

  // 元素
  ignite_rounds: place(blaze, .93) + star(7, 9, .2),
  storm_rounds: place(bolt, .9) + solid('M8 5L18 8L6 14ZM40 43L30 40L42 34Z'),
  acid_rounds: place(drop, .87, 26, 24) + ring(8, 12, 3.6, 2.3) + ring(38, 10, 2.4, 2),
  ember_heart: place(heart, .63, 24, 31) + solid('M10 17L9 5L18 13L25 2L31 12L38 7L37 17Q29 13 24 20Q17 13 10 17Z'),
  thunder_heart: place(heart, .61, 17, 31) + place(bolt, .5, 36, 13),
  venom_heart: place(heart, .75, 24, 30) + place(drop, .33, 24, 11) + pair(ring(10, 11, 3, 2.4)),
  five_elements: radial(solid('M24 1L31 9L24 17L17 9ZM24 6L21 9L24 12L27 9Z'), 5) + ring(24, 24, 5, 3.5),
  wildfire: place(blaze, .78, 19, 25, 9) + place(blaze, .5, 37, 32) + star(36, 10),
  static_arc: place(whirl, .85, 24, 24, 22) + place(bolt, .5),
  acid_burst: place(drop, .63) + radial(solid('M24 1L28 9L21 8Z'), 8),

  // 灵力、防御、移动与财运
  spirit_spring: place(drop, .67, 24, 17) + line('M10 26C-14 43 62 43 38 26M11 41Q24 48 37 41', 2.6),
  arcane_surge: solid('M3 40Q1 12 29 6Q45 4 45 19Q42 31 32 28Q24 25 30 18Q36 14 38 20Q31 10 23 20Q17 36 45 36L35 42Q13 41 11 29L7 42Z'),
  extra_charge: place(lozenge, .5, 24, 13) + pair(place(lozenge, .53, 13, 31)) + line('M5 20L10 12M19 43H29M38 12L43 20', 2.5),
  skill_echo: pair(line('M7 10Q-2 24 7 38M14 15Q7 24 14 33', 3.3)) + place(lozenge, .45),
  soul_reap: place(crescent, 1, 23, 23, 200) + place(blaze, .58, 18, 28),
  iron_bones: solid('M37 4Q43 0 44 8L43 12Q50 22 38 21L32 19L19 32L21 39Q22 50 11 43Q-2 47 5 36Q0 25 11 28L16 29L29 16L26 9Q24 0 37 4Z') + star(10, 10) + star(37, 37),
  spirit_ward: shield + star(24, 22, .56),
  quick_recovery: place(leaf, .95, 24, 24, 12) + place(plus, .34, 35, 37) + star(9, 10),
  blood_drinker: place(drop, .83) + pair(solid('M2 5L17 10L12 16L8 25Z')),
  harvest: solid('M8 34Q31 32 32 14Q21 15 15 26L12 21Q16 1 40 3Q48 28 24 38Z') + line('M23 30L6 45', 4) + star(10, 11, .4),
  soul_siphon: whirl + place(glint, .52) + star(10, 8, .24) + star(38, 40, .24),
  stone_skin: solid('M7 8L23 3L18 20L3 25ZM27 3L40 9L45 28L27 22L23 18ZM4 29L19 24L15 41L8 38ZM24 24L44 32L37 41L19 45Z'),
  regen: place(leaf, .76, 17, 17) + place(leaf, .76, 31, 31, 180) + star(10, 38, .34) + star(38, 10, .34),
  last_stand: shield + place(heart, .42, 24, 21),
  shield_nova: place(shield, .69) + radial(solid('M24 1L27 8H21Z'), 6),
  thorns: ring(24, 24, 12, 4) + radial(solid('M21 13L24 1L28 13Z'), 8) + place(lozenge, .33),
  pain_to_power: place(heart, .43, 24, 36) + place(steps, .64, 24, 14),
  second_wind: place(plus, .45) + place(whirl, .84, 24, 24, -28),
  phoenix_feather: feather + solid('M4 30Q1 17 11 14L10 5L16 13Q8 18 4 30ZM20 40L34 38L43 25Q42 42 20 40Z'),
  wind_walker: wind,
  cloud_step: line('M29 31H8A5 5 0 1 1 13 25M18 38H36A8 8 0 1 0 29 26', 3.5) + place(steps, .61, 22, 13),
  streamer: star(31, 15, .63) + solid('M1 31L20 16L14 26ZM2 44L24 20L21 33ZM18 45L29 28L28 36Z'),
  phantom_step: place(wing, .74, 17, 17) + place(wing, .58, 31, 32),
  high_ground: place(crag, .85, 24, 30) + solid('M4 22L24 3L44 22L24 12Z'),
  war_drum: ring(24, 24, 17, 4) + radial(solid('M24 12L27 18H21Z'), 4) + ring(24, 24, 3) + pair(line('M3 3L9 10M3 45L9 38', 4)),
  golden_touch: place(coin, .72, 19, 27) + star(37, 10, .34) + star(39, 34),
  spirit_lure: place(whirl, .85, 24, 24, -66) + place(lozenge, .41) + star(7, 9) + star(41, 39),
  fortune_charm: place(book + place(coin, .43), .94, 23, 24, 22) + star(38, 7, .24),
  bounty: book + star(24, 24, .46),
  treasure_bowl: solid('M3 23H45V28H3ZM5 30H43Q38 40 30 40L34 45H14L18 40Q10 40 5 30Z') + place(coin, .45, 24, 11) + pair(star(8, 14, .28)),

  // 元素反应
  rx_catalyst: place(glint, .63) + radial(place(lozenge, .31, 24, 8, 0), 3),
  rx_haste: place(steps, .8, 24, 18) + star(24, 37, .39),
  rx_tf_charm: book + place(bolt, .42),
  rx_mg_charm: book + place(blaze, .44),
  rx_vs_charm: book + place(drop, .43),
  rx_lead_shock: place(bolt, .69, 24, 17) + line('M7 27L24 43L41 27', 4),
  rx_lead_fire: place(blaze, .69, 24, 17) + line('M7 27L24 43L41 27', 4),
  rx_lead_corrode: place(drop, .69, 24, 17) + line('M7 27L24 43L41 27', 4),
  rx_ward: shield + place(whirl, .53, 24, 21),
  rx_transmute: radial(solid('M21 2L27 2L35 15L29 13L26 19L21 8L13 15Z'), 3) + ring(24, 24, 4),
  rx_acupoint: line('M8 26A16 16 0 0 0 40 26M12 17Q18 11 24 12', 3.2) + solid('M22 30L32 7L45 3L39 15Z') + star(18, 28, .38),
  rx_tf_scatter: place(blaze, .65) + radial(solid('M24 2L27 8L24 10L21 8Z'), 7),
  rx_mg_shatter: solid('M7 15L18 26H4L10 35L19 40L24 34L29 40L38 35L44 26H30L41 15L27 20L24 30L21 20Z') + place(blaze, .41, 24, 11),
  rx_vs_lock: line('M14 19V14A10 10 0 0 1 34 14V19', 4) + solid('M6 19H42L38 44H10ZM24 23L18 31L22 34V39H26V34L30 31Z'),
  rx_ab_mark: radial(ring(24, 13, 9, 3.5), 3) + star(24, 24, .38),
  bear_magma: place(crag, .83, 24, 31) + place(blaze, .54, 23, 13) + pair(solid('M3 8L12 14L10 20Z')),
  fox_thunderfire: place(blaze, .75, 17, 28, -12) + place(bolt, .67, 34, 16),
  falcon_veinseal: place(feather, .88, 21, 22) + place(bolt, .59, 34, 33),
  rx_tf_capstone: pair(place(blaze, .42, 11, 34)) + place(bolt, .61, 24, 15),
  rx_mg_capstone: wings + place(coin, .33, 24, 10) + place(lozenge, .35, 24, 26),
  rx_vs_capstone: place(crag, .92, 24, 25) + pair(solid('M3 10L20 3L13 13Z')) + line('M10 44H38', 2),
  rx_ab_amp: radial(solid('M23 2Q39 4 34 16L29 9L25 14L19 10Z'), 4) + place(glint, .47),
  rx_hunyuan: ring(24, 24, 20) + solid('M24 7A17 17 0 0 0 24 41A8.5 8.5 0 0 0 24 24A8.5 8.5 0 0 1 24 7ZM24 28A4.5 4.5 0 1 0 24.1 28Z') + ring(24, 15.5, 2.4, 3.4),
  rx_kalpa: place(blaze, .68) + radial(solid('M22 2Q37 1 40 13L31 9L33 14Z'), 4),

  // 战术
  tac_crossfire: pair(solid('M3 5L16 8L12 12L42 39L38 43L9 15L5 20Z')),
  tac_cover_change: place(whirl, .93, 24, 24, 80) + place(shield, .46),
  tac_reload_guard: shield + place(steps, .46, 24, 23),
  tac_loaded_focus: place(whirl, .81, 24, 24, 42) + ring(24, 24, 7, 2.5) + star(24, 24, .19),
  tac_dash_load: place(wing, .79, 19, 18) + line('M8 41H31M22 33H40M30 25H45', 3.5),
  tac_dash_wave: place(wing, .7, 25, 15) + line('M3 29Q11 22 22 30T45 29M4 39Q12 33 23 39T44 38', 3.5),
  tac_landing_wave: star(24, 18, .72) + pair(solid('M3 18L22 36L5 30ZM4 35L22 40L24 46L12 43Z')),
  tac_battle_mage: place(book, .73, 20, 26, -12) + star(20, 26, .34) + place(whirl, .56, 34, 15),
  tac_spell_ward: place(book, .67, 24, 23) + star(24, 23, .26) + pair(line('M7 8L3 29L20 43', 3.2)),
  tac_alternating_arts: place(whirl, .81, 24, 24, -30) + star(18, 25, .38) + star(31, 20, .27),
  tac_pristine_shield: shield + place(lozenge, .5, 24, 22),
  tac_emergency_reload: shield + place(bolt, .48, 24, 21),
  tac_healing_barrier: shield + place(plus, .41, 24, 21),
  tac_crit_insight: solid('M1 24Q24 -7 47 24Q24 55 1 24ZM8 24Q24 3 40 24Q24 45 8 24Z') + star(24, 24, .46),
  tac_focused_prey: ring(24, 24, 18) + pair(solid('M7 6L18 13L14 17ZM7 42L14 31L18 35Z')) + place(drop, .4),
  tac_reaction_ward: shield + place(radial(place(lozenge, .2, 24, 17), 3), .86, 24, 21),
  tac_reaction_stride: place(wind, .74, 18, 29) + place(bolt, .55, 35, 15),
  tac_stagger_hunter: place(crescent, .93, 23, 25, 26) + solid('M13 36L26 12L27 21L45 5L35 31L32 24Z'),
  tac_dash_capstone: place(wing, .84, 19, 19, -6) + place(wing, .62, 32, 30, 180) + star(35, 17, .3) + star(15, 31, .28),
  tac_spellgun_cycle: whirl + place(book, .5, 24, 23, 32) + star(24, 23, .23),

  // 传说与英雄专属
  glass_cannon: solid('M23 3L16 21L3 22L5 12L12 5ZM15 25L13 38L5 29ZM27 4L41 11L29 14L21 24ZM46 13L40 32L25 29L30 18ZM39 35L25 46L28 33ZM17 43L18 29L25 27L22 39Z'),
  berserk_blood: place(drop, .92) + pair(solid('M1 11L13 14L8 24ZM2 26L8 31L8 37Z')),
  gambler: place(solid('M12 5H36Q43 5 43 12V36Q43 43 36 43H12Q5 43 5 36V12Q5 5 12 5ZM24 36C4 23 16 10 24 20C32 10 44 23 24 36ZM9 9H15V15H9ZM33 33H39V39H33Z'), .91, 24, 24, -15),
  thousand_blades: solid('M24 1L29 11L26 45H22L19 11Z') + pair(solid('M4 7L13 13L17 39L13 37L3 18ZM2 27L11 36L8 39Z')),
  midas_heart: place(heart, .58, 24, 33) + place(coin, .4, 24, 11) + pair(star(6, 12, .2)),
  blood_pact: place(book, .86, 21, 25, 11) + place(drop, .34, 21, 25) + star(38, 10, .4),
  overdrive: aura + place(bolt, .61, 24, 24, 20),
  fox_resonance: place(blaze, .75, 24, 18) + pair(solid('M2 23Q7 33 23 37L21 45Q6 41 2 23Z')),
  falcon_sky: wings + place(bolt, .66, 24, 18),
  bear_mountain: shield + place(crag, .48, 24, 21),
};

/** 图鉴会复用格子。请先清空文案或上一个条目的图标。未配置的新卷回退到文字。 */
export function scrollEmblem(target: HTMLElement, id: string): boolean {
  if (!Object.hasOwn(emblems, id)) return false;
  icon(`<svg viewBox="0 0 48 48" focusable="false">${emblems[id]}</svg>`, 'sf-scroll-emblem', target);
  return true;
}
