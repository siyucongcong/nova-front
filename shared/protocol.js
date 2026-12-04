// Compact binary messages for the two high-frequency streams:
//   server -> client world snapshots, client -> server player state.
// Everything else (events, chat-like control messages) travels as small JSON text frames.

export const MSG = { SNAPSHOT: 1, INPUT: 2 };
const Q = 50;             // position quantization: 2 cm
const QA = 10000;         // angle quantization
const SOLDIER_BYTES = 14, TANK_BYTES = 17, HEADER = 14;

const q16 = (v) => Math.max(-32768, Math.min(32767, Math.round(v)));

// body = soldiers + tanks, identical for every client in the room.
export function encodeBody(soldiers, tanks) {
  const buf = new ArrayBuffer(soldiers.length * SOLDIER_BYTES + tanks.length * TANK_BYTES);
  const dv = new DataView(buf);
  let o = 0;
  for (const s of soldiers) {
    dv.setUint16(o, s.id, true); dv.setInt16(o + 2, q16(s.x * Q), true); dv.setInt16(o + 4, q16(s.y * Q), true); dv.setInt16(o + 6, q16(s.z * Q), true);
    dv.setInt16(o + 8, q16(wrap(s.yaw) * QA), true); dv.setInt8(o + 10, Math.max(-127, Math.min(127, Math.round(s.pitch * 80))));
    dv.setUint8(o + 11, Math.max(0, Math.min(255, Math.round((s.hp / s.maxHp) * 255)))); dv.setUint8(o + 12, s.flags); dv.setUint8(o + 13, s.info);
    o += SOLDIER_BYTES;
  }
  for (const t of tanks) {
    dv.setUint8(o, t.id); dv.setInt16(o + 1, q16(t.x * Q), true); dv.setInt16(o + 3, q16(t.y * Q), true); dv.setInt16(o + 5, q16(t.z * Q), true);
    dv.setInt16(o + 7, q16(wrap(t.yaw) * QA), true); dv.setInt16(o + 9, q16(wrap(t.turretYaw) * QA), true); dv.setInt8(o + 11, Math.round(t.gunPitch * 100));
    dv.setUint8(o + 12, Math.max(0, Math.min(255, Math.round((t.hp / t.maxHp) * 255)))); dv.setUint8(o + 13, t.flags); dv.setUint16(o + 14, t.driver < 0 ? 0 : t.driver, true);
    dv.setUint8(o + 16, Math.max(0, Math.min(255, t.respawn | 0))); // seconds until a destroyed tank is redeployed
    o += TANK_BYTES;
  }
  return new Uint8Array(buf);
}

export function encodeSnapshot(timeMs, me, nSoldiers, nTanks, body) {
  const out = new Uint8Array(HEADER + body.length);
  const dv = new DataView(out.buffer);
  dv.setUint8(0, MSG.SNAPSHOT); dv.setUint32(1, timeMs >>> 0, true);
  dv.setInt16(5, Math.round(me.hp), true); dv.setUint16(7, Math.round(me.maxHp), true); dv.setUint16(9, Math.round(me.shieldEnergy * 10), true);
  dv.setUint16(11, nSoldiers, true); dv.setUint8(13, nTanks);
  out.set(body, HEADER);
  return out;
}

export function decodeSnapshot(buffer) {
  const dv = new DataView(buffer);
  const snap = { time: dv.getUint32(1, true), hp: dv.getInt16(5, true), maxHp: dv.getUint16(7, true), shield: dv.getUint16(9, true) / 10, soldiers: [], tanks: [] };
  const ns = dv.getUint16(11, true), nt = dv.getUint8(13);
  let o = HEADER;
  for (let i = 0; i < ns; i++, o += SOLDIER_BYTES) {
    snap.soldiers.push({
      id: dv.getUint16(o, true), x: dv.getInt16(o + 2, true) / Q, y: dv.getInt16(o + 4, true) / Q, z: dv.getInt16(o + 6, true) / Q,
      yaw: dv.getInt16(o + 8, true) / QA, pitch: dv.getInt8(o + 10) / 80, hp: dv.getUint8(o + 11) / 255, flags: dv.getUint8(o + 12), info: dv.getUint8(o + 13),
    });
  }
  for (let i = 0; i < nt; i++, o += TANK_BYTES) {
    snap.tanks.push({
      id: dv.getUint8(o), x: dv.getInt16(o + 1, true) / Q, y: dv.getInt16(o + 3, true) / Q, z: dv.getInt16(o + 5, true) / Q,
      yaw: dv.getInt16(o + 7, true) / QA, turretYaw: dv.getInt16(o + 9, true) / QA, gunPitch: dv.getInt8(o + 11) / 100,
      hp: dv.getUint8(o + 12) / 255, flags: dv.getUint8(o + 13), driver: dv.getUint16(o + 14, true), respawn: dv.getUint8(o + 16),
    });
  }
  return snap;
}

// client -> server: own soldier state (+ tank state while driving)
export function encodeInput(p, tank) {
  const buf = new ArrayBuffer(tank ? 46 : 22);
  const dv = new DataView(buf);
  dv.setUint8(0, MSG.INPUT); dv.setUint8(1, p.flags);
  dv.setFloat32(2, p.x, true); dv.setFloat32(6, p.y, true); dv.setFloat32(10, p.z, true); dv.setFloat32(14, p.yaw, true); dv.setFloat32(18, p.pitch, true);
  if (tank) {
    dv.setFloat32(22, tank.x, true); dv.setFloat32(26, tank.y, true); dv.setFloat32(30, tank.z, true);
    dv.setFloat32(34, tank.yaw, true); dv.setFloat32(38, tank.turretYaw, true); dv.setFloat32(42, tank.gunPitch, true);
  }
  return buf;
}

export function decodeInput(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (buf.byteLength < 22) return null;
  const m = { flags: dv.getUint8(1), x: dv.getFloat32(2, true), y: dv.getFloat32(6, true), z: dv.getFloat32(10, true), yaw: dv.getFloat32(14, true), pitch: dv.getFloat32(18, true), tank: null };
  if (buf.byteLength >= 46) m.tank = { x: dv.getFloat32(22, true), y: dv.getFloat32(26, true), z: dv.getFloat32(30, true), yaw: dv.getFloat32(34, true), turretYaw: dv.getFloat32(38, true), gunPitch: dv.getFloat32(42, true) };
  for (const k of ['x', 'y', 'z', 'yaw', 'pitch']) if (!Number.isFinite(m[k])) return null;
  if (m.tank) for (const k in m.tank) if (!Number.isFinite(m.tank[k])) return null;
  return m;
}

function wrap(a) {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}
