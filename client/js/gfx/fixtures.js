// House doors and wooden window shutters that are shot to pieces. Their state lives in the shared world (world.doors /
// world.windows), is owned by the server and mirrored on every client; this module draws it.
//
// A door is not one mesh but ~26 boards and battens (a window shutter: 12). While it stands they are static instances; rounds chip it, then knock
// whole boards out, and when it finally goes every remaining piece becomes a small rigid body: thrown by the hit, tumbling,
// bouncing off the floor and the walls, coming to rest flat and lying there for a while before it is cleared away.
import * as THREE from 'three';

const GRAVITY = 15, CHIPS = 220, LINGER = 22;
const rr = (a, b) => a + Math.random() * (b - a);

export function createFixtures(world, T) {
  const group = new THREE.Group();
  const seed = (() => { let s = 12345; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();

  // ---------------------------------------------------------------- doors
  const paints = [0x8a4632, 0x4d6b56, 0x7a5f40, 0x4a6078, 0x6a3530].map((c) => new THREE.Color(c));
  const raw = new THREE.Color(0xc9a878);                                   // freshly split wood
  const pieces = [];                                                       // every board of every door, then the chip pool
  // A panel = one door leaf or one window shutter: boards side by side, battens across them.
  const panel = (d, kind, di) => {
    const door = kind === 'door', W = d.w - (door ? 0.05 : 0.02), H = d.h - (door ? 0.04 : 0.02), n = door ? 5 : 4, pw = W / n, th = door ? 0.05 : 0.028, list = [];
    const ax = Math.cos(d.yaw), az = -Math.sin(d.yaw), zx = Math.sin(d.yaw), zz = Math.cos(d.yaw);      // panel-local x and z in the world
    const outS = zx * d.nx + zz * d.nz > 0 ? 1 : -1, q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), d.yaw);
    const base = door ? paints[di % paints.length] : shutterPaints[di % shutterPaints.length];
    const add = (u, v, w, sx, sy, sz, rail) => {
      const p = { owner: d, u, v, rail, state: 0, sx, sy, sz, color: base.clone().multiplyScalar(0.86 + seed() * 0.28), base: null,
        home: new THREE.Vector3(d.x + ax * u + zx * w, d.y + v, d.z + az * u + zz * w), homeQ: q,
        pos: new THREE.Vector3(), quat: new THREE.Quaternion(), vel: new THREE.Vector3(), ang: new THREE.Vector3(), t: 0, i: pieces.length };
      p.base = p.color.clone(); p.home0 = p.home.clone();
      pieces.push(p); list.push(p);
    };
    for (let i = 0; i < n; i++) {                                          // boards, each sawn at random heights
      const cuts = door ? [-H / 2, -H * 0.25 + (seed() - 0.5) * H * 0.2, (seed() - 0.5) * H * 0.2, H * 0.25 + (seed() - 0.5) * H * 0.2, H / 2] : [-H / 2, (seed() - 0.5) * H * 0.4, H / 2];
      for (let k = 0; k + 1 < cuts.length; k++) add(-W / 2 + pw * (i + 0.5), (cuts[k] + cuts[k + 1]) / 2, 0, pw - 0.01, cuts[k + 1] - cuts[k] - 0.005, th, false);
    }
    for (const y of door ? [-H * 0.36, 0.06, H * 0.38] : [-H * 0.3, H * 0.3]) { const c = (seed() - 0.5) * W * 0.3, rh = door ? 0.11 : 0.07, rt = door ? 0.035 : 0.022, off = outS * (th / 2 + rt / 2); add((-W / 2 + c) / 2, y, off, c + W / 2 - 0.004, rh, rt, true); add((c + W / 2) / 2, y, off, W / 2 - c - 0.004, rh, rt, true); }
    return { d, list, ax, az, outS };
  };
  const shutterPaints = [0x5f7a66, 0x6d7f8c, 0x8a7a5c, 0x77564a].map((c) => new THREE.Color(c));
  const doors = world.doors.map((d, i) => panel(d, 'door', i)), wins = world.windows.map((d, i) => panel(d, 'win', i));
  const chipBase = pieces.length;
  for (let k = 0; k < CHIPS; k++) pieces.push({ owner: null, state: 3, sx: 0.06, sy: 0.06, sz: 0.02, color: raw.clone(), pos: new THREE.Vector3(), quat: new THREE.Quaternion(), vel: new THREE.Vector3(), ang: new THREE.Vector3(), t: 0, i: pieces.length });
  let chipNext = 0;

  const wood = new THREE.MeshStandardMaterial({ map: T.planksPale.map, normalMap: T.planksPale.normalMap, roughness: 0.74 });
  wood.onBeforeCompile = (sh) => {      // texture by position, not per box: the grain then runs through neighbouring boards and keeps its scale on small fragments
    sh.vertexShader = sh.vertexShader.replace('#include <uv_vertex>', '#include <uv_vertex>\n#if defined( USE_INSTANCING ) && defined( USE_MAP )\n{ vec3 sc = vec3( length( instanceMatrix[ 0 ].xyz ), length( instanceMatrix[ 1 ].xyz ), length( instanceMatrix[ 2 ].xyz ) ); vec3 lp = position * sc; vMapUv = ( abs( normal.z ) > 0.5 ? lp.xy : abs( normal.x ) > 0.5 ? lp.zy : lp.xz ) * 0.55 + instanceMatrix[ 3 ].xz * 0.37; }\n#endif');
  };
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), wood, Math.max(1, pieces.length));
  mesh.castShadow = mesh.receiveShadow = true; mesh.frustumCulled = false; group.add(mesh);
  const M = new THREE.Matrix4(), S = new THREE.Vector3(), ZERO = new THREE.Vector3(0, 0, 0), Q = new THREE.Quaternion(), E = new THREE.Euler(), probe = { x: 0, y: 0, z: 0 };
  const draw = (p, k = 1) => {
    if (p.state === 3) M.compose(p.pos, p.quat, ZERO);
    else if (p.state === 0) M.compose(p.home, p.homeQ, S.set(p.sx, p.sy, p.sz));
    else M.compose(p.pos, p.quat, S.set(p.sx * k, p.sy * k, p.sz * k));
    mesh.setMatrixAt(p.i, M);
  };
  const tint = (p) => mesh.setColorAt(p.i, p.color);
  const active = new Set();                                               // pieces in flight or lying about
  const fling = (p, vx, vy, vz, spin) => {
    if (p.state === 0) { p.pos.copy(p.home); p.quat.copy(p.homeQ); }
    p.state = 1; p.t = 0; p.vel.set(vx, vy, vz); p.ang.set(rr(-spin, spin), rr(-spin, spin), rr(-spin, spin)); active.add(p);
  };
  const chip = (x, y, z, vx, vy, vz, size) => {
    const p = pieces[chipBase + (chipNext++ % CHIPS)];
    p.sx = size * rr(0.6, 1.6); p.sy = size * rr(0.5, 1.2); p.sz = size * rr(0.2, 0.5); p.pos.set(x, y, z); p.quat.setFromEuler(E.set(rr(0, 6), rr(0, 6), rr(0, 6)));
    p.color.copy(raw).multiplyScalar(rr(0.7, 1.1)); tint(p); p.state = 1; p.life = rr(3, 6);
    fling(p, vx, vy, vz, 22);
  };
  const reset = () => {
    active.clear();
    for (const p of pieces) { if (p.owner) { p.state = p.owner.broken ? 3 : 0; p.life = 0; p.color.copy(p.base); p.home.copy(p.home0); } else p.state = 3; if (p.state === 3) p.pos.set(0, -50, 0); draw(p); tint(p); }
    mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  };
  reset();
  // the standing board nearest to a point on the leaf
  const nearest = (k, u, v) => { let best = null, bd = 1e9; for (const p of k.list) { if (p.state !== 0) continue; const dd = Math.hypot(p.u - u, (p.v - v) * 0.5) + (p.rail ? 0.25 : 0); if (dd < bd) { bd = dd; best = p; } } return best; };

  return {
    group,
    /** A round struck door / window i ('door' | 'win') at (u, v) on the panel, from the outside (side = 1) or the inside; pct = health left. */
    hit(kind, i, pct, u, v, side) {
      const k = (kind === 'door' ? doors : wins)[i]; if (!k) return;
      const d = k.d, x = d.x + k.ax * u, y = d.y + v, z = d.z + k.az * u, into = -side;            // wreckage goes with the bullet
      for (let c = 0; c < 5; c++) { const back = Math.random() < 0.3 ? -0.5 : 1; chip(x, y, z, d.nx * into * back * rr(1.5, 5) + rr(-1.5, 1.5), rr(0.3, 3), d.nz * into * back * rr(1.5, 5) + rr(-1.5, 1.5), rr(0.03, 0.07)); }
      const p = nearest(k, u, v); if (!p) return;
      p.color.lerp(raw, 0.25).multiplyScalar(0.8); tint(p);
      if (pct <= 55) {                                                      // from here on whole boards are knocked out of the frame
        fling(p, d.nx * into * rr(2, 4.5) + rr(-0.8, 0.8), rr(0.5, 2.5), d.nz * into * rr(2, 4.5) + rr(-0.8, 0.8), 9);
      } else { p.home.x += d.nx * into * 0.012; p.home.z += d.nz * into * 0.012; draw(p); }
      mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true;
    },
    /** Door / window i gives way (after world.breakDoor / breakWindow): everything still standing flies. big = an explosion did it. */
    smash(kind, i, u, v, side, big) {
      const k = (kind === 'door' ? doors : wins)[i]; if (!k) return;
      const d = k.d, into = -side, pow = big ? 2.2 : 1;
      for (const p of k.list) {
        if (p.state !== 0) continue;
        const near = 1 / (1 + Math.hypot(p.u - u, p.v - v) * 1.6), sp = (1.6 + near * 5 + rr(0, 2)) * pow;
        fling(p, d.nx * into * sp + k.ax * (p.u - u) * rr(0.5, 2.5) + rr(-0.6, 0.6), rr(0.2, 2.6) * pow + (p.v - v) * 1.2, d.nz * into * sp + k.az * (p.u - u) * rr(0.5, 2.5) + rr(-0.6, 0.6), (5 + near * 9) * pow);
      }
      const x = d.x + k.ax * u, y = d.y + v, z = d.z + k.az * u;
      for (let c = 0; c < (kind === 'door' ? 26 : 12); c++) chip(x + k.ax * rr(-0.5, 0.5), y + rr(-0.5, 0.5), z + k.az * rr(-0.5, 0.5), d.nx * into * rr(1, 7) * pow + rr(-2, 2), rr(0, 4), d.nz * into * rr(1, 7) * pow + rr(-2, 2), rr(0.03, 0.09));
      mesh.instanceMatrix.needsUpdate = true;
    },
    /** snap everything to the world's current state (joining a room, the dawn reset) */
    sync() { reset(); },
    /** rigid-body step for the wreckage */
    update(dt) {
      if (!active.size) return;
      dt = Math.min(dt, 0.033);
      for (const p of active) {
        p.t += dt;
        if (p.state === 1) {
          p.vel.y -= GRAVITY * dt; p.pos.addScaledVector(p.vel, dt);
          const w = p.ang, wl = w.length();
          if (wl > 1e-3) { Q.setFromAxisAngle(S.copy(w).multiplyScalar(1 / wl), wl * dt); p.quat.premultiply(Q); }
          // walls: bounce off anything a small ball would not fit through
          probe.x = p.pos.x; probe.y = p.pos.y - 0.1; probe.z = p.pos.z;
          if (world.collide(probe, 0.09, 0.2, 0.05)) {
            const nx = probe.x - p.pos.x, nz = probe.z - p.pos.z, l = Math.hypot(nx, nz);
            if (l > 1e-4) { const vn = (p.vel.x * nx + p.vel.z * nz) / l; if (vn < 0) { p.vel.x -= (1.4 * vn * nx) / l; p.vel.z -= (1.4 * vn * nz) / l; } p.pos.x = probe.x; p.pos.z = probe.z; w.multiplyScalar(0.7); }
          }
          // floor (or whatever is underneath: a table, a step, the cellar)
          const half = Math.min(p.sx, p.sy, p.sz) / 2, g = world.groundAt(p.pos.x, p.pos.z, p.pos.y + 0.2, 0.1) + half;
          if (p.pos.y < g) {
            p.pos.y = g;
            if (p.vel.y < -1.4) { p.vel.y *= -0.34; p.vel.x *= 0.62; p.vel.z *= 0.62; w.set(w.x * 0.5 + rr(-3, 3), w.y * 0.5, w.z * 0.5 + rr(-3, 3)); }
            else {                                                         // spent: lie down flat, thin side up
              p.state = 2; p.t = 0; p.vel.set(0, 0, 0);
              E.setFromQuaternion(p.quat, 'YXZ'); const flatX = p.sz <= p.sy && p.sz <= p.sx ? Math.PI / 2 : 0;
              p.rest = new THREE.Quaternion().setFromEuler(E.set(flatX, E.y, p.sy < p.sx && p.sy < p.sz ? 0 : 0, 'YXZ'));
            }
          }
          if (p.pos.y < -20) p.state = 3;
          draw(p);
        } else if (p.state === 2) {
          if (p.rest && p.t < 0.25) { p.quat.slerp(p.rest, Math.min(1, dt * 14)); draw(p); }
          const life = p.life || LINGER;
          if (p.t > life) { const k = 1 - (p.t - life) / 1.2; if (k <= 0) p.state = 3; draw(p, Math.max(k, 0)); }
        }
        if (p.state === 3) { p.pos.set(0, -50, 0); draw(p); active.delete(p); }
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
    debug: { pieces, active },
  };
}
