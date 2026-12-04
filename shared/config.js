// Gameplay configuration shared by server (authoritative) and client (prediction / UI).

export const MAX_PLAYERS = 20;
export const NPC_PER_TEAM = 10;
// Bumped whenever server and client must change together. The client compares it with the server's and says so when the
// server process is still running old code (i.e. it was not restarted after an update).
export const BUILD = 27;
// battlefields a room can be created on (the room keeps its map for as long as it lives)
export const MAPS = { village: { name: '村庄', sub: '欧洲乡村 · 昼夜循环' }, bund: { name: '外滩 1950', sub: '上海 · 中山东一路与黄浦江' } };
// Rifle or machine-gun rounds a house door takes before it falls apart (an explosion close by does it at once).
export const DOOR_HP = 8;
// … and a thin wooden window shutter.
export const WINDOW_HP = 2;
// Day / night: one full cycle in seconds (about 62 % of it daylight) and the phase a new room starts at (0 = sunrise,
// 0.62 = sunset, 1 = next sunrise). 0.652 = 19:00, just after dusk, so a new room opens at night (was 0.1 = morning).
export const DAY = { length: 780, start: 0.652 };
export const TICK_RATE = 20;            // server simulation + snapshot rate (Hz)
export const INTERP_DELAY = 0.11;       // client render delay for remote entities (s)
export const NPC_ID_BASE = 1000;

export const TEAMS = [
  { name: '苍穹联军', tag: 'AEGIS', color: '#4fc3ff' },
  { name: '赤焰军团', tag: 'CRIMSON', color: '#ff5a4a' },
];

export const FLAG = { ALIVE: 1, CROUCH: 2, SPRINT: 4, SHIELD: 8, FIRING: 16, INTANK: 32, HERO: 64, PROTECTED: 128 };
export const INFO = { TEAM: 1, PLAYER: 2, ADS: 4 };

export const NPC = {
  hp: 100, runSpeed: 5.0, walkSpeed: 2.6, damage: [17, 24], headshotChance: 0.05,
  sightRange: 150, respawn: [6, 11], vsPlayerAccuracy: 0.62,
  grenadeRange: 22, grenadeCooldown: 5, grenadeTankDamage: 150, grenadeRadius: 6, grenadeDamage: 90,
};

// quick melee (V): one cut with the combat knife. `hitAt` / `dur` are seconds into the swing; a cut from behind is a guaranteed kill on infantry.
// doorHits: what one cut takes off a house door — all of it, so a single cut breaks a door (and a window shutter) at once.
export const KNIFE = { name: '战术匕首', damage: 100, backMult: 2.5, range: 2.3, cooldown: 0.62, dur: 0.52, hitAt: 0.17, doorHits: DOOR_HP };
export const WEAPONS = {
  rifle: {
    name: 'AR-7 突击步枪', rpm: 720, damage: 30, headMult: 2.2, limbMult: 0.85, mag: 30, reload: 2.15,
    falloffStart: 45, falloffEnd: 160, falloffMin: 0.6, range: 500,
    hipSpread: 1.5, adsSpread: 0.1, moveSpread: 1.1, airSpread: 3.5, bloom: 0.22, bloomMax: 2.0,
    recoilV: 0.62, recoilH: 0.26, adsRecoilMult: 0.62,
  },
  tankMG: { name: '同轴机枪', rpm: 600, damage: 24, headMult: 1.5, limbMult: 1, range: 450, spread: 0.55 },
  tankCannon: { name: '120mm 主炮', reload: 3.6, speed: 230, gravity: 9.8, radius: 9, damage: 280, tankDamage: 340, nearTankDamage: 90 },
};

export const TANK = {
  hp: 900, maxSpeed: 11.5, reverseSpeed: 5.5, accel: 5.5, turnRate: 0.85, turretRate: 1.05,
  gunMin: -0.14, gunMax: 0.34, radius: 2.7, respawn: 40, bayWait: 20, abandonReset: 120, enterRange: 6.5,
  half: [1.75, 1.25, 3.6],
};
// A driven tank runs soldiers over (server/crush.js). What counts is how fast the hull is moving into the soldier, in m/s (top speed is
// TANK.maxSpeed, reverse TANK.reverseSpeed): under `minSpeed` it only shoves, from there the damage climbs from `minDamage` to `maxDamage`
// (exponent `curve`), dealt at most once per `interval` seconds, and from `lethalSpeed` up every touch deals `lethalDamage`.
// Own side is shoved aside but never hurt. body: soldier radius; top / below: how far above / under the tracks a soldier is still caught;
// window: seconds of the driver's position reports the speed is measured over.
export const CRUSH = {
  minSpeed: 1.2, lethalSpeed: 7, minDamage: 10, maxDamage: 160, curve: 1.6, lethalDamage: 900, interval: 0.5,
  body: 0.35, top: 2.2, below: 1.2, window: 0.2,
};

// Base stats of the first hero. Talents add onto these via computeStats().
export const HEROES = {
  vanguard: {
    id: 'vanguard', name: '先锋', code: 'VANGUARD',
    desc: '手持能量盾的异能突击兵。举盾反弹子弹，超级跳跃跨越战壕，突进撞碎敌阵。',
    base: {
      maxHp: 250, regenDelay: 5, regenRate: 14,
      walkSpeed: 4.9, sprintSpeed: 7.9, crouchSpeed: 2.5, adsSpeed: 3.1, jumpVel: 6.2,
      rifleDamageMult: 1, magBonus: 0, reloadMult: 1,
      shieldEnergy: 100, shieldDrain: 9, shieldHitCost: 3.5, shieldRegen: 16, shieldRegenDelay: 1.2,
      shieldArc: 62, reflectMult: 0.8, shieldMoveMult: 0.72,
      superJumpVel: 15.5, superJumpBoost: 7.5, superJumpCd: 7,
      slamDamage: 0, slamRadius: 6.5,
      dashSpeed: 36, dashTime: 0.36, dashCd: 6, dashDamage: 95, dashRadius: 2.1, dashTankDamage: 45,
      killHeal: 0, blockHeal: 0,
    },
    abilities: [
      { key: 'Q', id: 'shield', name: '能量盾', desc: '按住举盾，挡下正面的子弹并反弹给射手。' },
      { key: 'E', id: 'dash', name: '突进打击', desc: '向准星方向高速突进，撞击路径上的敌人。' },
      { key: 'F', id: 'jump', name: '超级跳跃', desc: '腾空跃起，可跃上屋顶、跨越战壕。' },
      { key: 'V', id: 'knife', name: '战术匕首', desc: '近身一刀，从背后命中必杀步兵，还能劈碎木门木窗。' },
    ],
  },
};

// Talent tree: 3 branches. `req` = id of a node that needs at least one rank first.
export const TALENTS = {
  vanguard: [
    // ---- 壁垒 (shield) ----
    { id: 'sh_cap', branch: 0, row: 0, name: '强化电容', max: 3, desc: '护盾能量上限 +20', fx: { shieldEnergy: 20 } },
    { id: 'sh_reflect', branch: 0, row: 1, name: '高能折射', max: 3, req: 'sh_cap', desc: '反弹子弹伤害 +25%', fx: { reflectMult: 0.25 } },
    { id: 'sh_arc', branch: 0, row: 2, name: '广域力场', max: 2, req: 'sh_reflect', desc: '格挡角度 +12°', fx: { shieldArc: 12 } },
    { id: 'sh_regen', branch: 0, row: 3, name: '快速回充', max: 2, req: 'sh_arc', desc: '护盾回充速度 +35%', fx: { shieldRegenPct: 0.35 } },
    { id: 'sh_heal', branch: 0, row: 4, name: '动能汲取', max: 1, req: 'sh_regen', desc: '每格挡一发子弹回复 3 点生命', fx: { blockHeal: 3 } },
    // ---- 疾风 (mobility) ----
    { id: 'mo_sprint', branch: 1, row: 0, name: '强化肌腱', max: 3, desc: '冲刺速度 +5%', fx: { sprintPct: 0.05 } },
    { id: 'mo_jump', branch: 1, row: 1, name: '弹射装置', max: 3, req: 'mo_sprint', desc: '超级跳跃冷却 -1 秒', fx: { superJumpCd: -1 } },
    { id: 'mo_slam', branch: 1, row: 2, name: '陨落冲击', max: 3, req: 'mo_jump', desc: '超级跳跃落地产生冲击波，造成 45 点范围伤害', fx: { slamDamage: 45 } },
    { id: 'mo_dashcd', branch: 1, row: 3, name: '相位突进', max: 2, req: 'mo_slam', desc: '突进冷却 -1 秒', fx: { dashCd: -1 } },
    { id: 'mo_dashlen', branch: 1, row: 4, name: '超载推进', max: 1, req: 'mo_dashcd', desc: '突进距离 +30%', fx: { dashTimePct: 0.3 } },
    // ---- 突击 (assault) ----
    { id: 'as_dmg', branch: 2, row: 0, name: '穿甲弹芯', max: 3, desc: '步枪伤害 +8%', fx: { rifleDamageMult: 0.08 } },
    { id: 'as_mag', branch: 2, row: 1, name: '扩容弹匣', max: 2, req: 'as_dmg', desc: '弹匣容量 +5', fx: { magBonus: 5 } },
    { id: 'as_hp', branch: 2, row: 2, name: '战斗体能', max: 3, req: 'as_mag', desc: '生命上限 +25', fx: { maxHp: 25 } },
    { id: 'as_bash', branch: 2, row: 3, name: '破阵盾击', max: 3, req: 'as_hp', desc: '突进伤害 +30', fx: { dashDamage: 30 } },
    { id: 'as_heal', branch: 2, row: 4, name: '嗜战', max: 2, req: 'as_bash', desc: '每次击杀回复 20 点生命', fx: { killHeal: 20 } },
  ],
};
export const BRANCH_NAMES = { vanguard: ['壁垒', '疾风', '突击'] };

export const MAX_LEVEL = 40;
export const xpForLevel = (lvl) => 250 + 150 * (lvl - 1); // xp needed to go from lvl -> lvl+1
export const XP = { npcKill: 50, playerKill: 150, headshot: 20, tankKill: 250, reflectKill: 25 };

export function computeStats(heroId, talents = {}) {
  const hero = HEROES[heroId];
  const s = { ...hero.base };
  let sprintPct = 0, regenPct = 0, dashTimePct = 0;
  for (const node of TALENTS[heroId]) {
    const rank = Math.min(talents[node.id] | 0, node.max);
    if (!rank) continue;
    for (const k in node.fx) {
      const v = node.fx[k] * rank;
      if (k === 'sprintPct') sprintPct += v;
      else if (k === 'shieldRegenPct') regenPct += v;
      else if (k === 'dashTimePct') dashTimePct += v;
      else s[k] += v;
    }
  }
  s.sprintSpeed *= 1 + sprintPct;
  s.shieldRegen *= 1 + regenPct;
  s.dashTime *= 1 + dashTimePct;
  s.superJumpCd = Math.max(2, s.superJumpCd);
  s.dashCd = Math.max(2, s.dashCd);
  return s;
}

export function spentPoints(talents = {}) {
  let n = 0;
  for (const k in talents) n += talents[k] | 0;
  return n;
}

// Returns null if the node can be ranked up, otherwise a reason string.
export function talentBlocked(heroId, talents, points, nodeId) {
  const node = TALENTS[heroId].find((n) => n.id === nodeId);
  if (!node) return '未知天赋';
  if ((talents[nodeId] | 0) >= node.max) return '已满级';
  if (points <= 0) return '技能点不足';
  if (node.req && !(talents[node.req] | 0)) return '需要先学习前置天赋';
  return null;
}

export const NPC_NAMES = ['老周', '铁柱', '阿列克', '汉斯', '米勒', '伊万', '小林', '杰克', '托马斯', '卡尔', '维克多', '安德烈', '保罗', '弗兰克', '尼克', '大山', '石头', '马丁', '奥托', '里昂',
  '埃里希', '库尔特', '鲁道夫', '沃纳', '赫尔曼', '瓦西里', '德米特里', '谢尔盖', '尤里', '鲍里斯', '康拉德', '路德', '西蒙', '雨果', '莱因', '菲利克斯', '古斯塔夫', '恩斯特', '阿图尔', '布鲁诺'];

// The other five heroes — weapons, base stats, abilities, talent trees — are data in shared/heroes.js; this adds them to
// HEROES / TALENTS / BRANCH_NAMES / WEAPONS above, so everything that reads those sees all six.
import { registerHeroes } from './heroes.js';
registerHeroes(HEROES, TALENTS, BRANCH_NAMES, WEAPONS);
