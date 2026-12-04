// The five heroes that joined the Vanguard: weapons, base stats, abilities and talent trees — pure data, shared by server and
// client. shared/config.js calls registerHeroes() at its end, so everything that reads HEROES / TALENTS / WEAPONS sees all six.
// (This file must not import config.js: config.js imports it.)
//
// Numbers are the first pass of the design ("异能前线：新英雄与角色选择设计稿"); they are measured against an NPC with 100 hp,
// the AR-7 doing 30 a round and a tank with 900 armour.

// Order on the hero-select screen, and the 3-bit "kind" every soldier carries in the snapshot (shared/protocol.js, info byte
// bits 3-5). 6 and 7 are the two deployables, which travel as soldiers too. INFO_ALT (bit 6) is the hero's second look:
// beast form, cloaked, barrels spinning, scope glinting.
export const HERO_ORDER = ['vanguard', 'falcon', 'ravager', 'vulcan', 'forge', 'phantom'];
export const KIND = { vanguard: 0, falcon: 1, ravager: 2, vulcan: 3, forge: 4, phantom: 5, TURRET: 6, DRONE: 7 };
export const KIND_HERO = ['vanguard', 'falcon', 'ravager', 'vulcan', 'forge', 'phantom'];
export const INFO_KIND_SHIFT = 3, INFO_ALT = 64;
export const DEVICE_ID_BASE = 2000;            // ids of turrets and drones (players are < 1000, NPCs 1000+)
// what a weapon is called in the hero-shot event ['hs', shooter, code, x, y, z]
export const SHOT = { sniper: 1, shotgun: 2, minigun: 3, smg: 4, pistol: 5, pierce: 6, turret: 7 };
export const SHOT_NAME = ['', 'sniper', 'shotgun', 'minigun', 'smg', 'pistol', 'pierce', 'turret'];
// Rage (the Ravager's resource): points per point of damage dealt / taken, per kill; in beast form damage dealt counts for
// less; out of a fight for decayDelay seconds it drains by `decay` a second.
export const RAGE = { dealt: 0.1, taken: 0.15, kill: 8, beastGain: 0.5, decayDelay: 6, decay: 3 };
// kill-feed weapons that are explosions (the Vulcan's exoskeleton takes less from them)
export const BLASTS = new Set(['grenade', 'cannon', 'rocket', 'barrage', 'drone', '空袭', 'bslam', 'pounce', 'slam']);
// melee and other damage that an energy barrier does not stop
export const NO_BARRIER = new Set(['knife', 'blade', 'wrench', 'claw', 'reflect', 'mark', 'dash', 'slam', 'pounce', 'bslam']);

// The Vulcan's barrier is an upright rectangle: b = { x, y, z (centre of its foot), yaw, w, h }. Where the segment A->B goes
// through it, as a fraction 0..1 of the segment, or -1. Used by the server (NPC and turret fire, blasts) and by every
// client (its own rounds).
export function barrierCross(b, ax, ay, az, bx, by, bz) {
  const nx = -Math.sin(b.yaw), nz = -Math.cos(b.yaw);
  const da = (ax - b.x) * nx + (az - b.z) * nz, db = (bx - b.x) * nx + (bz - b.z) * nz;
  if (da * db >= 0 || da === db) return -1;                       // both ends on the same side
  const s = da / (da - db), px = ax + (bx - ax) * s, py = ay + (by - ay) * s, pz = az + (bz - az) * s;
  if (py < b.y - 0.05 || py > b.y + b.h) return -1;
  const u = (px - b.x) * Math.cos(b.yaw) - (pz - b.z) * Math.sin(b.yaw);
  return Math.abs(u) <= b.w / 2 ? s : -1;
}

// Same fields as WEAPONS.rifle (player.js reads them for any weapon) plus what is special about each gun.
export const HERO_WEAPONS = {
  // bolt action; no damage falloff; longStart..: the "long shot" passive (+longStep per metre beyond longStart, at most +longMax)
  sniper: {
    name: '长弓 LR-50 狙击步枪', short: 'LR-50', rpm: 48, damage: 150, headMult: 2, limbMult: 0.85, mag: 5, reload: 2.8,
    falloffStart: 9000, falloffEnd: 9001, falloffMin: 1, range: 600,
    hipSpread: 4.4, adsSpread: 0, moveSpread: 1.6, airSpread: 6, bloom: 0, bloomMax: 0, recoilV: 2.4, recoilH: 0.45, adsRecoilMult: 0.75,
    zooms: [2, 4, 8], longStart: 40, longStep: 0.005, longMax: 0.4, pierceDamage: 300, pierceWall: 1.5,
  },
  // pump action, loaded one shell at a time (`reload` is the time per shell)
  shotgun: {
    name: '碎骨者 S-12 霰弹枪', short: 'S-12', rpm: 75, damage: 13, pellets: 9, cone: 3.3, headMult: 1.5, limbMult: 0.9, mag: 6, reload: 0.5, shell: true,
    falloffStart: 10, falloffEnd: 22, falloffMin: 0.3, range: 70,
    hipSpread: 0.9, adsSpread: 0.5, moveSpread: 0.5, airSpread: 2, bloom: 0, bloomMax: 0, recoilV: 3.0, recoilH: 0.7, adsRecoilMult: 0.85,
  },
  // spins up before the first round leaves; "ads" is bracing the gun (crouching does the same)
  minigun: {
    name: '火神 M-134 转管机枪', short: 'M-134', rpm: 1100, damage: 20, headMult: 1.5, limbMult: 0.9, mag: 150, reload: 4.2,
    falloffStart: 35, falloffEnd: 120, falloffMin: 0.55, range: 400,
    hipSpread: 2.5, adsSpread: 1.25, moveSpread: 0.7, airSpread: 3.5, bloom: 0.035, bloomMax: 0.7, recoilV: 0.15, recoilH: 0.2, adsRecoilMult: 0.4,
    spinUp: 0.7, spinDown: 1.5, stormAfter: 3, stormRate: 1.2,
  },
  smg: {
    name: '蜂刺 V-9 冲锋枪', short: 'V-9', rpm: 900, damage: 21, headMult: 1.8, limbMult: 0.85, mag: 36, reload: 1.8,
    falloffStart: 20, falloffEnd: 70, falloffMin: 0.5, range: 300,
    hipSpread: 0.85, adsSpread: 0.3, moveSpread: 0.45, airSpread: 2.4, bloom: 0.13, bloomMax: 1.5, recoilV: 0.4, recoilH: 0.3, adsRecoilMult: 0.7,
  },
  // two suppressed pistols fired in turn: NPCs do not hear them
  pistol: {
    name: '低语 双持消音手枪', short: '低语 ×2', rpm: 340, damage: 42, headMult: 2.4, limbMult: 0.85, mag: 24, reload: 1.4, silent: true,
    falloffStart: 25, falloffEnd: 70, falloffMin: 0.55, range: 250,
    hipSpread: 0.9, adsSpread: 0.35, moveSpread: 0.55, airSpread: 2.4, bloom: 0.28, bloomMax: 1.7, recoilV: 0.85, recoilH: 0.35, adsRecoilMult: 0.75,
  },
};

// Melee per hero (same fields as KNIFE in config.js). Heroes not listed here use the combat knife.
export const HERO_MELEE = {
  forge: { name: '重型扳手', damage: 100, backMult: 2.5, range: 2.4, cooldown: 0.7, dur: 0.56, hitAt: 0.2, id: 'wrench' },
  phantom: { name: '相位刃', damage: 90, backMult: 3, range: 2.5, cooldown: 0.46, dur: 0.4, hitAt: 0.12, id: 'blade' },
};

// Every key computeStats() can touch must exist in a hero's base (talents add onto them), including the Vanguard's own.
const COMMON = {
  maxHp: 200, regenDelay: 5, regenRate: 14, walkSpeed: 4.9, sprintSpeed: 7.9, crouchSpeed: 2.5, adsSpeed: 3.1, jumpVel: 6.2,
  rifleDamageMult: 1, magBonus: 0, reloadMult: 1,
  shieldEnergy: 0, shieldDrain: 0, shieldHitCost: 0, shieldRegen: 0, shieldRegenDelay: 1, shieldArc: 0, reflectMult: 0, shieldMoveMult: 1,
  superJumpVel: 0, superJumpBoost: 0, superJumpCd: 99, slamDamage: 0, slamRadius: 0,
  dashSpeed: 0, dashTime: 0, dashCd: 99, dashDamage: 0, dashRadius: 0, dashTankDamage: 0, killHeal: 0, blockHeal: 0,
};

const V_KNIFE = { key: 'V', id: 'knife', name: '匕首近战', desc: '正面一刀 100 伤害，背后一刀必杀步兵；一刀劈碎木门或木窗。' };

export const NEW_HEROES = {
  // ------------------------------------------------------------------ 猎隼
  falcon: {
    id: 'falcon', name: '猎隼', code: 'FALCON', role: '远程狙杀', weapon: 'sniper', emblem: 'hero_falcon',
    desc: '多倍镜狙击手。在钟楼和屋顶一枪一个，靠钩索抢占高点，近身缠斗是他的弱点。',
    weaponDesc: '拉栓狙击步枪：身体 150、头部 300，伤害不随距离衰减。右键开镜，滚轮切换 2 / 4 / 8 倍，Shift 屏息。',
    passive: { id: 'longshot', name: '远程杀手', desc: '目标超过 40 米后，每远 10 米伤害 +5%，最多 +40%。' },
    bars: { hp: 2, move: 3, range: 5, hard: 3 },
    base: {
      ...COMMON, maxHp: 180,
      boltMult: 1, breath: 4, swayMult: 1, zoomMax: 8,
      beaconRange: 120, beaconRadius: 22, beaconTime: 8, beaconCd: 18, markDmg: 0, beaconKillCd: 0,
      grappleRange: 32, grappleCd: 11, grappleSpeed: 30,
      pierceCd: 40, pierceWindow: 10, pierceMult: 1, pierceTank: 320, pierceShots: 1,
      highDmg: 0, camo: 0,
    },
    abilities: [
      { key: 'Q', id: 'beacon', name: '鹰眼信标', desc: '向准星处射出信标（最远 120 米）。周围 22 米内的敌人被透视标记 8 秒，全队可见。冷却 18 秒。' },
      { key: 'E', id: 'grapple', name: '钩索', desc: '钩住 32 米内的任意表面，把自己高速拉过去，可上屋顶和钟楼；途中按空格松开。冷却 11 秒。' },
      { key: 'F', id: 'pierce', name: '贯穿弹', desc: '装填一发特种弹：10 秒内的下一枪穿透 1.5 米墙体和一条线上的所有敌人，身体 300、头部 600、对坦克 320。冷却 40 秒。' },
      V_KNIFE,
    ],
  },
  // ------------------------------------------------------------------ 狂兽
  ravager: {
    id: 'ravager', name: '狂兽', code: 'RAVAGER', role: '变身近战范围攻击', weapon: 'shotgun', emblem: 'hero_ravager',
    desc: '靠打架攒怒气，怒气够了就变成两米多高的巨兽冲进人堆，一爪扫倒一片。',
    weaponDesc: '泵动霰弹枪：每发 9 颗弹丸，贴脸一枪 117，超过 22 米只剩三成。弹仓 6 发，一发一发装填。',
    passive: { id: 'rage', name: '怒气', desc: '造成伤害、受到伤害和击杀都会积攒怒气（上限 100）；脱离战斗 6 秒后每秒掉 3 点。' },
    bars: { hp: 4, move: 4, range: 1, hard: 3 },
    base: {
      ...COMMON, maxHp: 280, walkSpeed: 5.1, sprintSpeed: 8.2,
      rageGain: 1, rageMax: 100, rageNeed: 40, beastDrain: 6.5, beastDrainMult: 1, beastHp: 200, beastDR: 0.2, undying: 0,
      clawDamage: 75, clawHeavy: 130, clawMult: 1, clawRange: 3.4, clawArc: 60, clawRate: 0.5, clawTank: 55, clawKnock: 4, clawHeal: 0,
      bslamDamage: 110, bslamRadius: 5.5, bslamMult: 1, bslamCd: 5, beastTankMult: 1,
      pounceCd: 9, pounceDamage: 70, pounceRadius: 4, pounceRange: 15, pounceBeastDamage: 120, pounceBeastRadius: 5, pounceBeastRange: 22,
      roarCd: 16, roarRadius: 14, roarStun: 2, roarSlow: 0.35, roarSlowTime: 2.5, roarRage: 25, roarDR: 0.25, roarDRTime: 4, roarFrenzy: 0,
      beastSpeed: 1.2, beastJump: 1.35,
    },
    abilities: [
      { key: 'Q', id: 'roar', name: '战吼', desc: '震慑 14 米内的敌人：NPC 停火 2 秒，敌方玩家减速 35%。自己获得 25 怒气并在 4 秒内减伤 25%。冷却 16 秒。' },
      { key: 'E', id: 'pounce', name: '飞扑', desc: '朝准星方向跃出最远 15 米，落地对 4 米内的敌人造成 70 伤害；兽形时 22 米、120 伤害、5 米。冷却 9 秒。' },
      { key: 'F', id: 'beast', name: '兽化变身', big: true, desc: '怒气达到 40 才能变身：生命 +200、减伤 20%、移速 +20%，不能用枪和坦克。怒气每秒消耗 6.5，耗尽或再按 F 变回人形。' },
      { key: 'LMB', id: 'claw', name: '爪击', desc: '兽形：每 0.5 秒横扫前方 120°、3.4 米内的所有敌人，75 伤害；第三下重击 130 并击退。' },
      { key: 'RMB', id: 'bslam', icon: 'slam', name: '裂地猛击', desc: '兽形：砸地，对 5.5 米内的敌人造成最高 110 伤害。冷却 5 秒。' },
      V_KNIFE,
    ],
  },
  // ------------------------------------------------------------------ 火神
  vulcan: {
    id: 'vulcan', name: '火神', code: 'VULCAN', role: '重火力 · 反坦克', weapon: 'minigun', emblem: 'hero_vulcan',
    desc: '穿着重型外骨骼，用转管机枪封锁街口，用火箭和导弹对付坦克，走得最慢也最耐打。',
    weaponDesc: '转管机枪：预热 0.7 秒后每分钟 1100 发，弹链 150 发。蹲下或右键架枪时散布减半；开火时移动变慢。',
    passive: { id: 'exo', name: '重型外骨骼', desc: '受到的爆炸伤害减少 30%，不会被击退。' },
    bars: { hp: 5, move: 1, range: 3, hard: 1 },
    base: {
      ...COMMON, maxHp: 330, walkSpeed: 4.3, sprintSpeed: 6.95, crouchSpeed: 2.2, adsSpeed: 2.7,
      spinMult: 1, braceSpread: 0, fireMove: 0.6, storm: 0, blastDR: 0.3,
      rocketCharges: 2, rocketCd: 10, rocketDamage: 150, rocketMult: 1, rocketTank: 260, rocketNearTank: 90, rocketRadius: 5.5, rocketSpeed: 55,
      barrierCd: 18, barrierHp: 800, barrierTime: 25, barrierW: 4.5, barrierH: 2.2, barrierHeal: 0,
      barrageCd: 45, barrageCount: 6, barrageRange: 80, barrageDamage: 90, barrageRadius: 3, barrageTank: 80,
    },
    abilities: [
      { key: 'Q', id: 'rocket', name: '肩射火箭', desc: '发射一枚火箭弹：直接命中坦克 260，爆炸半径 5.5 米，对步兵最高 150。储存 2 发，每发充能 10 秒。' },
      { key: 'E', id: 'barrier', name: '力场路障', desc: '立起一道宽 4.5 米、高 2.2 米的能量墙（耐久 800，25 秒）：挡住敌方子弹和爆炸，己方子弹可以穿出，人能走过去。冷却 18 秒。' },
      { key: 'F', id: 'barrage', name: '弹幕齐射', big: true, desc: '锁定准星附近 80 米内最多 6 个目标，打出 6 枚追踪导弹：对步兵 90、爆炸半径 3 米，对坦克 80。冷却 45 秒。' },
      V_KNIFE,
    ],
  },
  // ------------------------------------------------------------------ 铸匠
  forge: {
    id: 'forge', name: '铸匠', code: 'FORGE', role: '炮台 · 无人机 · 克制坦克', weapon: 'smg', emblem: 'hero_forge',
    desc: '自己火力一般，靠哨戒炮守点、电磁脉冲瘫痪坦克、亲手操纵自爆无人机取胜。',
    weaponDesc: '冲锋枪：每分钟 900 发，每发 21，弹匣 36 发，腰射很准；20 米外开始衰减。',
    passive: { id: 'repair', name: '战地维修', desc: '近战是一把扳手：敲敌人照样造成伤害，敲己方坦克或自己的炮台每下修复 60 点耐久。' },
    bars: { hp: 3, move: 3, range: 3, hard: 5 },
    base: {
      ...COMMON, maxHp: 220,
      turretCd: 22, turretHp: 350, turretDmg: 1, turretShot: 12, turretRate: 8, turretRange: 32, turretBuild: 1.5, turretMax: 1, turretPlace: 5,
      empCd: 16, empRadius: 7, empTank: 4, empSilence: 3, empStun: 1.5, empDamage: 30, empOverload: 0, empThrow: 30,
      droneCd: 50, droneTime: 20, droneSpeed: 22, droneHp: 60, droneDamage: 220, droneMult: 1, droneTank: 380, droneRadius: 6, swarm: 0,
      repair: 60,
    },
    abilities: [
      { key: 'Q', id: 'turret', name: '哨戒炮', desc: '在面前 5 米内架设自动炮台（1.5 秒建好，耐久 350）：自动攻击 32 米内看得见的敌人，每秒约 96 伤害。同时只能有 1 座。冷却 22 秒。' },
      { key: 'E', id: 'emp', name: '电磁脉冲', desc: '扔出脉冲手雷（半径 7 米）：敌方坦克瘫痪 4 秒；能量盾、力场路障失效，炮台停机；敌方玩家 3 秒内不能用技能；另有 30 伤害。冷却 16 秒。' },
      { key: 'F', id: 'drone', name: '自爆无人机', big: true, desc: '放出第一人称遥控的无人机（20 秒，每秒 22 米）。左键或撞上目标时引爆：半径 6 米，对步兵 220、对坦克 380。操纵时本体不能动。冷却 50 秒。' },
      { key: 'V', id: 'wrench', icon: 'repair', name: '扳手', desc: '近战，也能修理己方坦克和自己的炮台。' },
    ],
  },
  // ------------------------------------------------------------------ 幽影
  phantom: {
    id: 'phantom', name: '幽影', code: 'PHANTOM', role: '隐身绕后刺杀', weapon: 'pistol', emblem: 'hero_phantom',
    desc: '最脆也最快。隐身摸到敌人背后，用相位刃一刀背刺，再闪现脱身。',
    weaponDesc: '双持消音手枪：左右手轮流开火，每发 42、爆头 101，共 24 发。NPC 听不到枪声。',
    passive: { id: 'silent', name: '无声脚步', desc: '脚步没有声音，枪声消音：NPC 不会因为你的枪声而转头。' },
    bars: { hp: 1, move: 5, range: 2, hard: 5 },
    base: {
      ...COMMON, maxHp: 170, walkSpeed: 5.3, sprintSpeed: 8.55, crouchSpeed: 2.8, adsSpeed: 3.4,
      cloakCd: 15, cloakTime: 7, cloakSpeed: 0.15, ambush: 0.4, killCloak: 0, cloakSee: 4,
      blinkCharges: 2, blinkCd: 7, blinkRange: 11,
      markCd: 30, markRange: 40, markDamage: 40, markTime: 6, markBoom: 120, markBoomRadius: 2.5,
      bladeMult: 1, bladeHeal: 0, chainBlink: 0,
    },
    abilities: [
      { key: 'Q', id: 'cloak', name: '光学迷彩', desc: '隐身 7 秒，移速 +15%。NPC 在 4 米外看不见你，玩家只能看到淡淡的轮廓。开火或出刀会现形，现形后的第一击伤害 +40%。冷却 15 秒。' },
      { key: 'E', id: 'blink', name: '相位闪现', desc: '朝移动方向瞬移 11 米，不能穿墙。储存 2 次，每次充能 7 秒。' },
      { key: 'F', id: 'mark', name: '影袭印记', big: true, desc: '掷出相位匕首（40 米，40 伤害），留在目标上 6 秒；再按 F 瞬移过去——在敌人身上则出现在他背后并引爆 120 伤害。冷却 30 秒。' },
      { key: 'V', id: 'blade', name: '相位刃', desc: '正面 90 伤害，从背后命中 3 倍（270），出刀更快。' },
    ],
  },
};

// Three branches of five rows; `fx` values are added to the base stat once per rank (see computeStats in config.js).
const T = (id, branch, row, name, max, desc, fx, req) => ({ id, branch, row, name, max, desc, fx, ...(req ? { req } : {}) });
export const NEW_TALENTS = {
  falcon: [
    T('fa_dmg', 0, 0, '重型弹头', 3, '狙击步枪伤害 +8%', { rifleDamageMult: 0.08 }),
    T('fa_bolt', 0, 1, '快速拉栓', 3, '两枪之间的间隔 -10%', { boltMult: -0.1 }, 'fa_dmg'),
    T('fa_mag', 0, 2, '加长弹匣', 2, '弹匣 +2 发', { magBonus: 2 }, 'fa_bolt'),
    T('fa_pierce', 0, 3, '钨芯贯穿', 3, '贯穿弹伤害 +20%，对坦克再 +60', { pierceMult: 0.2, pierceTank: 60 }, 'fa_mag'),
    T('fa_double', 0, 4, '双发装填', 1, '贯穿弹一次装填 2 发', { pierceShots: 1 }, 'fa_pierce'),
    T('fa_steady', 1, 0, '稳定握持', 3, '屏息时间 +1 秒，开镜晃动 -20%', { breath: 1, swayMult: -0.2 }),
    T('fa_zoom', 1, 1, '高倍光学', 1, '解锁 12 倍镜', { zoomMax: 4 }, 'fa_steady'),
    T('fa_radius', 1, 2, '广域信标', 3, '信标标记半径 +4 米', { beaconRadius: 4 }, 'fa_zoom'),
    T('fa_weak', 1, 3, '弱点解析', 3, '你对被标记敌人的伤害 +8%', { markDmg: 0.08 }, 'fa_radius'),
    T('fa_chain', 1, 4, '连锁猎杀', 1, '每击杀一个被标记的敌人，信标冷却 -4 秒', { beaconKillCd: 4 }, 'fa_weak'),
    T('fa_light', 2, 0, '轻装行进', 3, '开镜时移动速度 +15%', { adsSpeed: 0.465 }),
    T('fa_rope', 2, 1, '加长钩索', 3, '钩索距离 +5 米', { grappleRange: 5 }, 'fa_light'),
    T('fa_reel', 2, 2, '快速收线', 2, '钩索冷却 -2 秒', { grappleCd: -2 }, 'fa_rope'),
    T('fa_high', 2, 3, '高处优势', 2, '比目标高 3 米以上时伤害 +6%', { highDmg: 0.06 }, 'fa_reel'),
    T('fa_camo', 2, 4, '猎手伪装', 1, '蹲下不动 2 秒后进入伪装：NPC 发现你的距离减半，开火后 3 秒失效', { camo: 1 }, 'fa_high'),
  ],
  ravager: [
    T('ra_rage', 0, 0, '怒火', 3, '怒气获取 +12%', { rageGain: 0.12 }),
    T('ra_last', 0, 1, '持久变身', 3, '兽形的怒气消耗 -8%', { beastDrainMult: -0.08 }, 'ra_rage'),
    T('ra_bulk', 0, 2, '巨躯', 3, '兽形额外生命 +40', { beastHp: 40 }, 'ra_last'),
    T('ra_hide', 0, 3, '厚皮', 2, '兽形减伤 +6%', { beastDR: 0.06 }, 'ra_bulk'),
    T('ra_undying', 0, 4, '不死狂怒', 1, '兽形受到致命伤害时不死：回复 35% 生命并变回人形，每次变身只触发一次', { undying: 1 }, 'ra_hide'),
    T('ra_claw', 1, 0, '利爪', 3, '爪击伤害 +10%', { clawMult: 0.1 }),
    T('ra_sweep', 1, 1, '横扫', 2, '爪击距离 +0.4 米，角度 +15 度', { clawRange: 0.4, clawArc: 7.5 }, 'ra_claw'),
    T('ra_quake', 1, 2, '裂地', 3, '裂地猛击半径 +0.8 米，伤害 +10%', { bslamRadius: 0.8, bslamMult: 0.1 }, 'ra_sweep'),
    T('ra_rend', 1, 3, '撕裂装甲', 2, '兽形对坦克的伤害 +40%', { beastTankMult: 0.4 }, 'ra_quake'),
    T('ra_blood', 1, 4, '嗜血', 2, '爪击每命中一个敌人回复 8 点生命', { clawHeal: 8 }, 'ra_rend'),
    T('ra_slug', 2, 0, '独头弹', 3, '霰弹枪伤害 +8%', { rifleDamageMult: 0.08 }),
    T('ra_hunt', 2, 1, '捕食本能', 3, '飞扑冷却 -1 秒', { pounceCd: -1 }, 'ra_slug'),
    T('ra_awe', 2, 2, '震慑', 2, '战吼半径 +3 米，震慑时间 +0.5 秒', { roarRadius: 3, roarStun: 0.5, roarSlowTime: 0.5 }, 'ra_hunt'),
    T('ra_chase', 2, 3, '追猎', 2, '兽形移动速度再 +6%', { beastSpeed: 0.06 }, 'ra_awe'),
    T('ra_king', 2, 4, '兽王号令', 1, '战吼让范围内的友方 NPC 狂热 6 秒：移动速度 +25%，射速 +20%', { roarFrenzy: 1 }, 'ra_chase'),
  ],
  vulcan: [
    T('vu_dmg', 0, 0, '贫铀弹芯', 3, '机枪伤害 +7%', { rifleDamageMult: 0.07 }),
    T('vu_motor', 0, 1, '高速电机', 2, '预热时间 -25%', { spinMult: -0.25 }, 'vu_dmg'),
    T('vu_belt', 0, 2, '加长弹链', 3, '弹链 +30 发', { magBonus: 30 }, 'vu_motor'),
    T('vu_brace', 0, 3, '稳固架设', 2, '架枪时散布再 -20%，开火时移动速度 +15%', { braceSpread: 0.2, fireMove: 0.09 }, 'vu_belt'),
    T('vu_storm', 0, 4, '金属风暴', 1, '连续开火超过 3 秒后射速 +20%，松开扳机后消失', { storm: 1 }, 'vu_brace'),
    T('vu_he', 1, 0, '高爆战斗部', 3, '火箭伤害 +10%，对坦克再 +25', { rocketMult: 0.1, rocketTank: 25 }),
    T('vu_load', 1, 1, '快速装填', 3, '火箭充能时间 -1 秒', { rocketCd: -1 }, 'vu_he'),
    T('vu_frag', 1, 2, '破片套', 2, '火箭爆炸半径 +1 米', { rocketRadius: 1 }, 'vu_load'),
    T('vu_pods', 1, 3, '扩容发射巢', 3, '弹幕齐射 +1 枚导弹', { barrageCount: 1 }, 'vu_frag'),
    T('vu_triple', 1, 4, '三联装', 1, '火箭储存数 +1，变成 3 发', { rocketCharges: 1 }, 'vu_pods'),
    T('vu_armor', 2, 0, '复合装甲', 3, '生命上限 +30', { maxHp: 30 }),
    T('vu_field', 2, 1, '强化力场', 3, '路障耐久 +200', { barrierHp: 200 }, 'vu_armor'),
    T('vu_gen', 2, 2, '持久发生器', 2, '路障持续 +6 秒，冷却 -2 秒', { barrierTime: 6, barrierCd: -2 }, 'vu_field'),
    T('vu_liner', 2, 3, '防爆内衬', 2, '爆炸减伤再 +10%', { blastDR: 0.1 }, 'vu_gen'),
    T('vu_supply', 2, 4, '阵地补给', 1, '站在自己的路障后方 4 米内时，每秒回复 10 点生命', { barrierHeal: 10 }, 'vu_liner'),
  ],
  forge: [
    T('fo_base', 0, 0, '加固底座', 3, '炮台耐久 +80', { turretHp: 80 }),
    T('fo_feed', 0, 1, '高速供弹', 3, '炮台伤害 +12%', { turretDmg: 0.12 }, 'fo_base'),
    T('fo_sensor', 0, 2, '远程传感', 2, '炮台射程 +5 米', { turretRange: 5 }, 'fo_feed'),
    T('fo_deploy', 0, 3, '快速部署', 2, '架设时间 -0.5 秒，冷却 -4 秒', { turretBuild: -0.5, turretCd: -4 }, 'fo_sensor'),
    T('fo_twin', 0, 4, '双炮台', 1, '可以同时存在 2 座炮台', { turretMax: 1 }, 'fo_deploy'),
    T('fo_dmg', 1, 0, '电热弹匣', 3, '冲锋枪伤害 +7%', { rifleDamageMult: 0.07 }),
    T('fo_coil', 1, 1, '扩散线圈', 3, '脉冲半径 +1 米', { empRadius: 1 }, 'fo_dmg'),
    T('fo_deep', 1, 2, '深度瘫痪', 2, '坦克瘫痪时间 +1 秒', { empTank: 1 }, 'fo_coil'),
    T('fo_cap', 1, 3, '快充电容', 2, '脉冲冷却 -2 秒', { empCd: -2 }, 'fo_deep'),
    T('fo_over', 1, 4, '过载', 1, '脉冲对坦克额外造成 150 点伤害，被瘫痪的坦克 5 秒内受到的伤害 +20%', { empOverload: 1 }, 'fo_cap'),
    T('fo_batt', 2, 0, '大容量电池', 3, '无人机续航 +4 秒', { droneTime: 4 }),
    T('fo_prop', 2, 1, '竞速桨叶', 2, '无人机速度 +10%', { droneSpeed: 2.2 }, 'fo_batt'),
    T('fo_charge', 2, 2, '聚能战斗部', 3, '无人机爆炸伤害 +12%，对坦克再 +40', { droneMult: 0.12, droneTank: 40 }, 'fo_prop'),
    T('fo_wrench', 2, 3, '精密扳手', 2, '每下修理量 +30，无人机耐久 +30', { repair: 30, droneHp: 30 }, 'fo_charge'),
    T('fo_swarm', 2, 4, '蜂群', 1, '无人机引爆后 4 秒内可以再放出第二架，续航减半', { swarm: 1 }, 'fo_wrench'),
  ],
  phantom: [
    T('ph_long', 0, 0, '持久迷彩', 3, '隐身时间 +1 秒', { cloakTime: 1 }),
    T('ph_step', 0, 1, '潜行步法', 2, '隐身时移动速度再 +8%', { cloakSpeed: 0.08 }, 'ph_long'),
    T('ph_ambush', 0, 2, '伏击', 3, '现形后第一次攻击的伤害加成再 +15%', { ambush: 0.15 }, 'ph_step'),
    T('ph_fast', 0, 3, '快速充能', 2, '光学迷彩冷却 -2 秒', { cloakCd: -2 }, 'ph_ambush'),
    T('ph_vanish', 0, 4, '遁影', 1, '每次击杀后自动隐身 3 秒，不占用冷却', { killCloak: 3 }, 'ph_fast'),
    T('ph_far', 1, 0, '远距闪现', 3, '闪现距离 +1.5 米', { blinkRange: 1.5 }),
    T('ph_recharge', 1, 1, '相位充能', 3, '闪现充能时间 -0.8 秒', { blinkCd: -0.8 }, 'ph_far'),
    T('ph_boom', 1, 2, '印记爆破', 3, '影袭印记的爆炸伤害 +25', { markBoom: 25 }, 'ph_recharge'),
    T('ph_recall', 1, 3, '回收', 2, '影袭印记冷却 -4 秒', { markCd: -4 }, 'ph_boom'),
    T('ph_triple', 1, 4, '三段闪现', 1, '闪现储存数 +1，变成 3 次', { blinkCharges: 1 }, 'ph_recall'),
    T('ph_dmg', 2, 0, '亚音速弹', 3, '手枪伤害 +8%', { rifleDamageMult: 0.08 }),
    T('ph_blade', 2, 1, '高频刃', 3, '相位刃伤害 +12%', { bladeMult: 0.12 }, 'ph_dmg'),
    T('ph_mag', 2, 2, '加长弹匣', 2, '弹匣 +4 发', { magBonus: 4 }, 'ph_blade'),
    T('ph_heal', 2, 3, '夺命回复', 2, '用相位刃击杀后回复 30 点生命', { bladeHeal: 30 }, 'ph_mag'),
    T('ph_chain', 2, 4, '连杀', 1, '背刺击杀立刻返还 1 次闪现', { chainBlink: 1 }, 'ph_heal'),
  ],
};
export const NEW_BRANCHES = { falcon: ['弹道', '鹰眼', '游猎'], ravager: ['狂怒', '利爪', '掠食'], vulcan: ['弹链', '爆破', '工事'], forge: ['炮台', '电磁', '无人机'], phantom: ['暗影', '相位', '利刃'] };

// What the talent screen lists as "the numbers after your points": [stat key, label, unit, kind]. kind: undefined = plain number,
// 'pct' = a multiplier shown as +x%, 'pc' = a 0..1 share shown as x%, 'x' = a multiplier shown as ×1.2
export const STAT_ROWS = {
  vanguard: [['maxHp', '生命上限'], ['rifleDamageMult', '步枪伤害', '', 'pct'], ['shieldEnergy', '护盾能量'], ['reflectMult', '反弹伤害', '', 'pc'], ['shieldArc', '格挡角度', '°'], ['sprintSpeed', '冲刺速度', '米/秒'], ['superJumpCd', '超级跳跃冷却', '秒'], ['slamDamage', '落地冲击波'], ['dashCd', '突进冷却', '秒'], ['dashDamage', '突进伤害'], ['killHeal', '击杀回复']],
  falcon: [['rifleDamageMult', '狙击伤害', '', 'pct'], ['boltMult', '拉栓间隔', '', 'x'], ['magBonus', '额外弹匣', '发'], ['pierceMult', '贯穿弹伤害', '', 'x'], ['pierceTank', '贯穿弹对坦克'], ['pierceShots', '贯穿弹装填', '发'], ['breath', '屏息', '秒'], ['zoomMax', '最高倍率', '倍'], ['beaconRadius', '信标半径', '米'], ['markDmg', '对被标记目标', '', 'pct0'], ['grappleRange', '钩索距离', '米'], ['grappleCd', '钩索冷却', '秒'], ['highDmg', '高处优势', '', 'pct0']],
  ravager: [['rifleDamageMult', '霰弹伤害', '', 'pct'], ['rageGain', '怒气获取', '', 'x'], ['beastHp', '兽形额外生命'], ['beastDR', '兽形减伤', '', 'pc'], ['beastSpeed', '兽形移速', '', 'x'], ['clawMult', '爪击伤害', '', 'x'], ['clawRange', '爪击距离', '米'], ['bslamRadius', '裂地半径', '米'], ['beastTankMult', '兽形对坦克', '', 'x'], ['clawHeal', '爪击回复'], ['pounceCd', '飞扑冷却', '秒'], ['roarRadius', '战吼半径', '米']],
  vulcan: [['maxHp', '生命上限'], ['rifleDamageMult', '机枪伤害', '', 'pct'], ['spinMult', '预热时间', '', 'x'], ['magBonus', '额外弹链', '发'], ['rocketMult', '火箭伤害', '', 'x'], ['rocketTank', '火箭对坦克'], ['rocketCd', '火箭充能', '秒'], ['rocketCharges', '火箭储存', '发'], ['barrageCount', '弹幕导弹', '枚'], ['barrierHp', '路障耐久'], ['barrierTime', '路障持续', '秒'], ['barrierCd', '路障冷却', '秒'], ['blastDR', '爆炸减伤', '', 'pc']],
  forge: [['rifleDamageMult', '冲锋枪伤害', '', 'pct'], ['turretHp', '炮台耐久'], ['turretDmg', '炮台伤害', '', 'x'], ['turretRange', '炮台射程', '米'], ['turretCd', '炮台冷却', '秒'], ['turretMax', '炮台数量', '座'], ['empRadius', '脉冲半径', '米'], ['empTank', '坦克瘫痪', '秒'], ['empCd', '脉冲冷却', '秒'], ['droneTime', '无人机续航', '秒'], ['droneSpeed', '无人机速度', '米/秒'], ['droneMult', '无人机伤害', '', 'x'], ['repair', '每下修理量']],
  phantom: [['rifleDamageMult', '手枪伤害', '', 'pct'], ['magBonus', '额外弹匣', '发'], ['cloakTime', '隐身时间', '秒'], ['cloakSpeed', '隐身移速', '', 'pct0'], ['ambush', '现形首击', '', 'pct0'], ['cloakCd', '迷彩冷却', '秒'], ['blinkRange', '闪现距离', '米'], ['blinkCd', '闪现充能', '秒'], ['blinkCharges', '闪现储存', '次'], ['markBoom', '印记爆炸'], ['markCd', '印记冷却', '秒'], ['bladeMult', '相位刃伤害', '', 'x']],
};

// How kills made with the new weapons and abilities read in the kill feed.
export const KILL_LABEL = {
  sniper: '狙击', pierce: '贯穿弹', shotgun: '霰弹', claw: '利爪', pounce: '飞扑', bslam: '裂地', minigun: '转管机枪', rocket: '火箭', barrage: '导弹',
  smg: '冲锋枪', turret: '哨戒炮', emp: '电磁脉冲', drone: '无人机', wrench: '扳手', pistol: '手枪', blade: '相位刃', mark: '影袭',
};

export function registerHeroes(HEROES, TALENTS, BRANCH_NAMES, WEAPONS) {
  Object.assign(WEAPONS, HERO_WEAPONS);
  Object.assign(HEROES.vanguard, {
    role: '正面突击', weapon: 'rifle', emblem: 'hero_vanguard', bars: { hp: 3, move: 3, range: 3, hard: 1 },
    weaponDesc: '全自动突击步枪：每分钟 720 发，每发 30，弹匣 30 发，中近距离全能。',
    passive: { id: 'melee', icon: 'shield', name: '盾反', desc: '举盾时正面的子弹会被弹回射手；被盾反击杀额外获得经验。' },
  });
  for (const id in NEW_HEROES) { HEROES[id] = NEW_HEROES[id]; TALENTS[id] = NEW_TALENTS[id]; BRANCH_NAMES[id] = NEW_BRANCHES[id]; }
}
