// Navigation grid for the NPC infantry, generated from the world's own collision boxes.
//
// The battlefield is sampled on a 0.4 m grid. Every place a soldier can stand (terrain, house floors, stairs, the inn's upper
// floor, the bell tower flights and belfry, the crypt, the cellar and the tunnel under the square) becomes a node; a column can
// hold several nodes stacked on top of each other. Nodes link to their eight neighbours when a soldier can simply walk across,
// and with one-way "vault" links over low walls, fences, sandbags and window sills (and down from ledges). Doors and window
// shutters are left out of the solid geometry while the grid is built: the links through them are tagged with the door /
// window, and the NPC breaks it when it gets there.
//
// The grid only depends on static geometry, so it is built once per map and world seed and shared by every room on it.

const CS = 0.4;              // cell size (m)
const R = 0.36;              // clearance radius checked when building (the NPC body is 0.4: collide() slides it the last bit)
const BODY_H = 1.7, STEP = 0.6;
const HEAD = 1.7;            // free height needed above a floor
const MAX_LEVELS = 10;

export const EDGE = { WALK: 0, VAULT: 1, DROP: 2 };

const cache = new Map();
export function getNav(world) {
  const key = `${world.map || 'village'}:${world.seed}`;
  let nav = cache.get(key);
  if (!nav) {
    const t0 = Date.now();
    nav = buildNav(world);
    nav.buildMs = Date.now() - t0;
    cache.set(key, nav);
  }
  return nav;
}

function buildNav(w) {
  // build with every door and shutter open; put the world back afterwards
  const saved = [...w.doors.map((d) => d.broken), ...w.windows.map((g) => g.broken)];
  for (const d of w.doors) w.breakDoor(d.i, true);
  for (const g of w.windows) w.breakWindow(g.i, true);

  const X0 = -w.HW + 5, Z0 = -w.HD + 5, NX = Math.floor((w.HW - 5 - X0) / CS) + 1, NZ = Math.floor((w.HD - 5 - Z0) / CS) + 1;
  const cx = (ix) => X0 + ix * CS, cz = (iz) => Z0 + iz * CS;

  // The tank bays of both depots are left out of the grid: a parked tank is not part of the static world, so without this
  // the infantry would walk straight through it. (Hull 3.5 x 7.2 m plus a soldier's width; an NPC that ends up in a bay anyway
  // still finds the grid, the nearest node is never more than a couple of metres away.)
  const bays = [];
  for (const b of w.bases || []) for (const p of b.tankPads || []) bays.push({ x: p.x, z: p.z, c: Math.cos(p.yaw), s: Math.sin(p.yaw) });
  const inBay = (x, z) => {
    for (const b of bays) { const dx = x - b.x, dz = z - b.z; if (Math.abs(dx * b.c - dz * b.s) < 2.2 && Math.abs(dx * b.s + dz * b.c) < 4.05) return true; }
    return false;
  };

  // ---- 1. nodes: every standable surface of every column
  const colStart = new Int32Array(NX * NZ + 1);
  const ny = [];                      // node heights, in column order
  const tmp = { x: 0, y: 0, z: 0 };
  const support = (x, z, y) => {
    // a real floor, not the top of a wall or a fence rail: the ground must carry on round the feet
    for (const [ox, oz] of [[0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]]) {
      const g = w.groundAt(x + ox, z + oz, y + 0.4, 0);
      if (g < y - 0.45) return false;
    }
    return true;
  };
  for (let iz = 0; iz < NZ; iz++) for (let ix = 0; ix < NX; ix++) {
    const c = iz * NX + ix, x = cx(ix), z = cz(iz);
    colStart[c] = ny.length;
    if (inBay(x, z)) continue;
    const terrain = w.heightAt(x, z);
    let y = 60, prev = Infinity;
    const levels = [];
    for (let k = 0; k < MAX_LEVELS; k++) {
      const g = w.groundAt(x, z, y, 0);
      if (g >= prev - 0.01) break;
      levels.push(g); prev = g;
      if (g <= terrain + 0.01) break;
      y = g - 0.05;
    }
    for (let k = levels.length - 1; k >= 0; k--) {        // bottom up
      const g = levels[k];
      if (k > 0 && levels[k - 1] - g < 1.2) continue;      // another surface just above (the next stair tread, a pad): that one is the floor
      if (w.ceilingAt(x, z, g + 0.05) - g < HEAD) continue;
      tmp.x = x; tmp.z = z; tmp.y = g;
      w.collide(tmp, R, BODY_H, STEP);
      if (Math.abs(tmp.x - x) > 0.02 || Math.abs(tmp.z - z) > 0.02) continue;
      if (!support(x, z, g)) continue;
      ny.push(g);
    }
  }
  colStart[NX * NZ] = ny.length;
  const N = ny.length;
  const nodeY = Float32Array.from(ny);
  const nodeCol = new Int32Array(N);
  for (let c = 0; c < NX * NZ; c++) for (let i = colStart[c]; i < colStart[c + 1]; i++) nodeCol[i] = c;
  const nodeX = (i) => cx(nodeCol[i] % NX), nodeZ = (i) => cz((nodeCol[i] / NX) | 0);

  // the node of column c closest in height to y, within tol
  const nodeIn = (c, y, tol) => {
    let best = -1, bd = tol;
    for (let i = colStart[c]; i < colStart[c + 1]; i++) { const d = Math.abs(nodeY[i] - y); if (d <= bd) { bd = d; best = i; } }
    return best;
  };
  const colAt = (x, z) => {
    const ix = Math.round((x - X0) / CS), iz = Math.round((z - Z0) / CS);
    return ix < 0 || iz < 0 || ix >= NX || iz >= NZ ? -1 : iz * NX + ix;
  };

  // ---- 2. walking links
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  const adj = Array.from({ length: N }, () => []);   // [to, cost, type, win]
  const walkN = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const c = nodeCol[i], ix = c % NX, iz = (c / NX) | 0, y = nodeY[i];
    const nb = [-1, -1, -1, -1];
    for (let d = 0; d < 8; d++) {
      const [dx, dz] = DIRS[d], jx = ix + dx, jz = iz + dz;
      if (jx < 0 || jz < 0 || jx >= NX || jz >= NZ) continue;
      const j = nodeIn(jz * NX + jx, y, STEP + 0.05);
      if (d < 4) nb[d] = j;
      if (j < 0) continue;
      if (d >= 4) {   // no corner cutting
        const a = nodeIn(iz * NX + jx, y, STEP + 0.05), b = nodeIn(jz * NX + ix, y, STEP + 0.05);
        if (a < 0 || b < 0) continue;
      }
      adj[i].push(j, d < 4 ? CS : CS * Math.SQRT2, EDGE.WALK, -1);
      walkN[i]++;
    }
  }

  // ---- 3. vault and drop links, from nodes at the edge of their walkable patch
  const winList = w.windows;
  const crossWindow = (ax, az, bx, bz, y) => {
    for (const g of winList) {
      if (Math.abs(g.y - y) > 2.5 || Math.abs(g.x - ax) > 4 || Math.abs(g.z - az) > 4) continue;
      const sa = (ax - g.x) * g.nx + (az - g.z) * g.nz, sb = (bx - g.x) * g.nx + (bz - g.z) * g.nz;
      if (sa * sb >= 0) continue;
      const t = sa / (sa - sb), px = ax + (bx - ax) * t - g.x, pz = az + (bz - az) * t - g.z;
      if (Math.abs(px * g.nz - pz * g.nx) < g.w / 2 + 0.1) return g.i;
    }
    return -1;
  };
  let vaults = 0, drops = 0;
  for (let i = 0; i < N; i++) {
    if (walkN[i] >= 8) continue;
    const x = nodeX(i), z = nodeZ(i), y = nodeY[i];
    for (let d = 0; d < 8; d++) {
      const l = d < 4 ? 1 : Math.SQRT1_2, fx = DIRS[d][0] * l, fz = DIRS[d][1] * l;
      let top = y, end = -1;
      for (let s = 0.3; s <= 2.6; s += 0.15) {
        const g = w.groundAt(x + fx * s, z + fz * s, y + 1.5, 0);
        if (g > y + 0.35) { if (top === y && s > 1.0) break; top = Math.max(top, g); continue; }   // on the obstacle
        const obstacle = top > y + 0.35;
        if (!obstacle && g >= y - 0.7) { if (s > 0.9) break; continue; }    // plain ground: the walking links cover it
        // past the obstacle, or over the edge of a ledge: is there somewhere to land?
        const c = colAt(x + fx * s, z + fz * s);
        if (c < 0) break;
        const j = nodeIn(c, g, 0.25);
        if (j >= 0) { end = s; break; }
        if (!obstacle || s > 2.0) break;
      }
      if (end < 0) continue;
      const rise = top - y;
      if (rise > 1.45) continue;
      const lx = x + fx * end, lz = z + fz * end, c = colAt(lx, lz), j = nodeIn(c, w.groundAt(lx, lz, top + 0.2, 0), 0.25);
      if (j < 0) continue;
      const fall = Math.max(top, y) - nodeY[j];
      if (fall > 3.3 || nodeY[j] > Math.max(top, y) + 0.25) continue;
      // the way over must be clear at chest and head height, with headroom over the obstacle
      const hy = Math.max(top, y);
      if (w.raycast(x, hy + 0.45, z, fx, 0, fz, end) || w.raycast(x, hy + 1.0, z, fx, 0, fz, end)) continue;
      if (w.ceilingAt(x + fx * end * 0.5, z + fz * end * 0.5, hy + 0.05) - hy < 1.0) continue;
      const vault = rise > 0.35;
      const win = vault ? crossWindow(x, z, lx, lz, hy + 0.5) : -1;
      adj[i].push(j, end + (vault ? 1.6 : 1.2 + fall * 0.4), vault ? EDGE.VAULT : EDGE.DROP, win);
      if (vault) vaults++; else drops++;
    }
  }

  // ---- 4. flatten to typed arrays
  const off = new Int32Array(N + 1);
  for (let i = 0; i < N; i++) off[i + 1] = off[i] + adj[i].length / 4;
  const E = off[N], eTo = new Int32Array(E), eCost = new Float32Array(E), eType = new Uint8Array(E), eWin = new Int16Array(E);
  for (let i = 0, k = 0; i < N; i++) for (let a = 0; a < adj[i].length; a += 4, k++) { eTo[k] = adj[i][a]; eCost[k] = adj[i][a + 1]; eType[k] = adj[i][a + 2]; eWin[k] = adj[i][a + 3]; }

  // ---- 5. door tags: nodes standing in a doorway
  const nodeDoor = new Int16Array(N).fill(-1);
  for (const d of w.doors) {
    const ux = Math.cos(d.yaw), uz = -Math.sin(d.yaw);        // along the leaf
    for (let a = -d.w / 2; a <= d.w / 2 + 0.01; a += CS / 2) for (let b = -0.5; b <= 0.5; b += CS / 2) {
      const c = colAt(d.x + ux * a + d.nx * b, d.z + uz * a + d.nz * b);
      if (c < 0) continue;
      const j = nodeIn(c, d.y - d.h / 2, 0.5);
      if (j >= 0) nodeDoor[j] = d.i;
    }
  }

  // ---- 6. connected components over links that work both ways (so a node you can only drop onto is its own island and a
  // request to reach it fails at once instead of searching the whole map)
  const comp = new Int32Array(N).fill(-1);
  {
    const back = (i, j) => { for (let k = off[j]; k < off[j + 1]; k++) if (eTo[k] === i) return true; return false; };
    let label = 0; const stack = [];
    for (let s = 0; s < N; s++) {
      if (comp[s] >= 0) continue;
      comp[s] = label; stack.push(s);
      while (stack.length) {
        const i = stack.pop();
        for (let k = off[i]; k < off[i + 1]; k++) { const j = eTo[k]; if (comp[j] < 0 && back(i, j)) { comp[j] = label; stack.push(j); } }
      }
      label++;
    }
  }

  // restore door / window state
  w.doors.forEach((d, i) => w.breakDoor(d.i, saved[i]));
  w.windows.forEach((g, i) => w.breakWindow(g.i, saved[w.doors.length + i]));

  // ---- queries
  // nearest node to a point (searches outward a few cells; prefers the level the point is on)
  function nearest(x, z, y, maxR = 2.4) {
    const ix0 = Math.round((x - X0) / CS), iz0 = Math.round((z - Z0) / CS), rr = Math.ceil(maxR / CS);
    let best = -1, bd = Infinity;
    for (let r = 0; r <= rr; r++) {
      for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const ix = ix0 + dx, iz = iz0 + dz;
        if (ix < 0 || iz < 0 || ix >= NX || iz >= NZ) continue;
        const c = iz * NX + ix;
        for (let i = colStart[c]; i < colStart[c + 1]; i++) {
          const dy = nodeY[i] - y;
          if (dy > 1.0 || dy < -2.0) continue;
          const h = Math.hypot(cx(ix) - x, cz(iz) - z) + Math.abs(dy) * 3;
          if (h < bd) { bd = h; best = i; }
        }
      }
      if (best >= 0 && r * CS > bd) break;
    }
    return best;
  }

  // ---- A* (shared scratch buffers; one search at a time)
  const gS = new Float32Array(N), fromS = new Int32Array(N), stamp = new Uint32Array(N), closed = new Uint32Array(N);
  let sid = 0;
  const heap = new Int32Array(1 << 20), heapF = new Float32Array(1 << 20);
  /**
   * Path from node s to node t. doorCost(i) gives the extra cost of passing through door i (Infinity = refuse).
   * Returns an array of node indices (s ... t) or null. maxExpand bounds the work.
   */
  function search(s, t, { maxExpand = 40000, doorCost = null, avoid = null } = {}) {
    if (s < 0 || t < 0 || comp[s] !== comp[t]) return null;
    sid++;
    const tx = nodeX(t), tz = nodeZ(t), ty = nodeY[t];
    const hcost = (i) => Math.hypot(nodeX(i) - tx, nodeZ(i) - tz) + Math.abs(nodeY[i] - ty) * 0.5;
    let n = 0;
    const push = (i, f) => {
      let k = n++;
      while (k > 0) { const p = (k - 1) >> 1; if (heapF[p] <= f) break; heap[k] = heap[p]; heapF[k] = heapF[p]; k = p; }
      heap[k] = i; heapF[k] = f;
    };
    const pop = () => {
      const top = heap[0], li = heap[--n], lf = heapF[n];
      let k = 0;
      for (;;) {
        let c = 2 * k + 1; if (c >= n) break;
        if (c + 1 < n && heapF[c + 1] < heapF[c]) c++;
        if (heapF[c] >= lf) break;
        heap[k] = heap[c]; heapF[k] = heapF[c]; k = c;
      }
      heap[k] = li; heapF[k] = lf;
      return top;
    };
    stamp[s] = sid; gS[s] = 0; fromS[s] = -1; push(s, hcost(s));
    let expanded = 0;
    while (n > 0) {
      const i = pop();
      if (closed[i] === sid) continue;
      closed[i] = sid;
      if (i === t) break;
      if (++expanded > maxExpand || n > heap.length - 16) return null;
      const gi = gS[i];
      for (let k = off[i]; k < off[i + 1]; k++) {
        const j = eTo[k];
        if (closed[j] === sid) continue;
        let c = eCost[k];
        if (doorCost && nodeDoor[j] >= 0 && nodeDoor[i] < 0) { const dc = doorCost(nodeDoor[j]); if (dc === Infinity) continue; c += dc; }
        if (avoid) c += avoid(j);
        const g = gi + c;
        if (stamp[j] === sid && g >= gS[j]) continue;
        stamp[j] = sid; gS[j] = g; fromS[j] = i;
        push(j, g + hcost(j));
      }
    }
    if (closed[t] !== sid) return null;
    const out = [];
    for (let i = t; i >= 0; i = fromS[i]) out.push(i);
    return out.reverse();
  }
  const edgeBetween = (i, j) => { for (let k = off[i]; k < off[i + 1]; k++) if (eTo[k] === j) return k; return -1; };

  // can a soldier walk straight from node a to node b on the grid (no vaults, no big level changes)?
  function straight(a, b) {
    const ax = nodeX(a), az = nodeZ(a), bx = nodeX(b), bz = nodeZ(b), L = Math.hypot(bx - ax, bz - az);
    const n = Math.ceil(L / (CS * 0.7));
    let y = nodeY[a];
    for (let k = 1; k <= n; k++) {
      const t = k / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      // all four cells round the sample must be walkable at about this height, so the line keeps clear of walls
      const fx = (x - X0) / CS, fz = (z - Z0) / CS, ix = Math.floor(fx), iz = Math.floor(fz);
      for (const [ox, oz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const jx = ix + ox, jz = iz + oz;
        if (jx < 0 || jz < 0 || jx >= NX || jz >= NZ) return false;
        const j = nodeIn(jz * NX + jx, y, 0.45);
        if (j < 0) return false;
        if (ox === 0 && oz === 0) y = nodeY[j];
      }
      // and the real floor under the line and either side of it must be there (open stair edges, the tower's void)
      const px = -(bz - az) / L * 0.3, pz = (bx - ax) / L * 0.3;
      for (const s of [0, 1, -1]) if (w.groundAt(x + px * s, z + pz * s, y + 0.4, 0) < y - 0.45) return false;
    }
    return Math.abs(y - nodeY[b]) < 0.5;
  }

  /** Turn a node path into waypoints { x, y, z, type, win, door } with straight runs merged. */
  function toWaypoints(path) {
    const out = [];
    let i = 0;
    while (i < path.length - 1) {
      // the link that leaves node i
      const k = edgeBetween(path[i], path[i + 1]);
      if (k >= 0 && eType[k] !== EDGE.WALK) {
        const j = path[i + 1];
        out.push({ x: nodeX(j), y: nodeY[j], z: nodeZ(j), type: eType[k], win: eWin[k], door: -1 });
        i++; continue;
      }
      // walk: go as far as a straight line allows, stopping at doors and before the next special link
      // walk: go as far as a straight line allows (galloping search), stopping before doors and special links
      let lim = i + 1;
      while (lim + 1 < path.length && lim - i < 80) {
        const km = edgeBetween(path[lim], path[lim + 1]);
        if (km < 0 || eType[km] !== EDGE.WALK) break;
        if (nodeDoor[path[lim + 1]] >= 0 && nodeDoor[path[i]] < 0) { lim++; break; }
        lim++;
      }
      let far = i + 1, step = 2;
      while (far < lim) {
        const m = Math.min(lim, far + step);
        if (straight(path[i], path[m])) { far = m; step *= 2; }
        else if (step > 1) step >>= 1;
        else break;
      }
      // a doorway gets its own waypoint, so the NPC stops at the door when it is shut
      for (let m = i + 1; m <= far; m++) if (nodeDoor[path[m]] >= 0 && nodeDoor[path[i]] < 0) { far = m; break; }
      const j = path[far];
      out.push({ x: nodeX(j), y: nodeY[j], z: nodeZ(j), type: EDGE.WALK, win: -1, door: nodeDoor[j] });
      i = far;
    }
    return out;
  }

  return {
    CS, N, NX, NZ, X0, Z0, nodeY, nodeCol, nodeDoor, comp, vaults, drops,
    nodeX, nodeZ, nearest, search, toWaypoints, straight, colAt, nodeIn,
    edges: { off, eTo, eType, eWin },
  };
}
