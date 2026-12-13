import type { GameContext, WeaponDescription, WeaponInstance, WeaponSkillState } from '../core/types';

type Art = NonNullable<WeaponDescription['skill']> & { glyph: string };
const arts: Record<string, Art> = {
  arcchain: { name:'鸣雷', glyph:'雷', key:'V', cooldown:10, description:'召雷击中周围最近的五名可见敌人，附加感电。' },
  baihu: { name:'虎啸', glyph:'啸', key:'V', cooldown:12, description:'震退近处敌人，恢复 20 点护盾。' },
  flamer: { name:'百羽', glyph:'羽', key:'V', cooldown:13, description:'向前放出五只火鸟，落地爆裂并引燃敌人。' },
};

/** 解锁记录随本局快照走，同一种武器共用冷却，切槽和捡回旧枪均不能刷新。 */
export class PalaceSkills {
  private readonly skills = new Map<string, WeaponSkillState>();

  describe(ctx: GameContext, id: string): Art | undefined {
    if (arts[id] && ctx.run?.flags?.['palace.' + id]) return arts[id];
  }

  state(ctx: GameContext, id: string): WeaponSkillState | null {
    const art = this.describe(ctx, id);
    if (!art) return null;
    let skill = this.skills.get(id);
    if (!skill) {
      skill = { id, name:art.name, glyph:art.glyph, description:art.description, key:art.key,
        cooldownRemaining:0, cooldownTotal:art.cooldown, active:false };
      this.skills.set(id, skill);
    }
    return skill;
  }

  reset() { this.skills.clear(); }

  tick(dt: number) {
    for (const s of this.skills.values()) s.cooldownRemaining = Math.max(0, s.cooldownRemaining - dt);
  }

  cast(ctx: GameContext, inst: WeaponInstance, damage: number) {
    const id = inst.defId, skill = this.state(ctx, id);
    if (!skill || skill.cooldownRemaining > 0) return;
    const eye = ctx.camera.position.clone();
    const floor = ctx.player.position.clone();
    if (id === 'flamer') {
      const aim = ctx.player.getAimDirection(eye.clone());
      const up = eye.clone().set(0, 1, 0);
      for (let i = -2; i <= 2; i++) {
        const velocity = aim.clone().applyAxisAngle(up, .15*i).multiplyScalar(29);
        ctx.projectiles.spawn({
          owner:'player', position:eye.clone(), velocity, radius:.18, lifetime:1.6,
          color:0xff6425, visual:'firebird', explosionRadius:2.8, element:'fire',
          damage:{base:damage*1.2, source:'skill', weaponUid:inst.uid, element:'fire', elementChance:1},
        });
      }
      ctx.audio.play('skill_fire');
      ctx.fx.burst(eye.clone().add(aim),0xff9235,22,4,.42,.1);
    } else {
      const thunder = id === 'arcchain';
      const enemies = ctx.enemies.queryRadius(eye, thunder ? 19 : 9)
        .filter(e => !ctx.world.segmentBlocked(eye, e.getBodyCenter(eye.clone())))
        .sort((a,b) => a.position.distanceToSquared(eye) - b.position.distanceToSquared(eye));
      if (thunder && !enemies.length) {
        ctx.ui.toast('鸣雷范围内没有可见的敌人');
        return;
      }
      if (!thunder) {
        ctx.player.addShield(20);
        ctx.fx.ring(floor,9,0x88ffcb,.45);
        ctx.fx.burst(floor,0x58efc9,42,8,.52,.18);
        ctx.fx.shake(.24,.16);
      }
      ctx.audio.play(thunder ? 'skill_shock' : 'skill_earth');
      for (const e of thunder ? enemies.slice(0,5) : enemies) {
        const point = e.getBodyCenter(eye.clone());
        if (thunder) {
          const high = point.clone();
          high.y += 5;
          ctx.fx.lightning(high,point,0x75cfff);
          ctx.fx.burst(point,0x9ddcff,16,3,.42,.14);
        }
        ctx.combat.damageEnemy(e,{
          base:damage*(thunder ? 2.2 : .84), source:'skill', weaponUid:inst.uid,
          point, direction:point.clone().sub(eye).normalize(), knockback:thunder ? 0 : 14,
          element:thunder ? 'shock' : 'none', elementChance:thunder ? 1 : 0,
        });
      }
    }
    skill.cooldownRemaining = skill.cooldownTotal = arts[id].cooldown / Math.max(.2, 1 + ctx.player.stats.get('skillHaste'));
  }
}
