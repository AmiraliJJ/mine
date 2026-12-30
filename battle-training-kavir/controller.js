// Kavir — an independent Armor controller for battle.training (Season 3 "Combined Arms").
//
// Written from scratch for the battle.training BOT BOUNTY on PromotedBy.ai
// (campaign battle-training-b13h). What it does:
//
//   • draft  : 2 Main Battle Tanks + 2 scouts (12 pts — the plan that measured best against
//              the house styles), with other legal 12-point plans as fallbacks.
//   • routes : BFS distance field per objective over the real passability grid from
//              h.rules.terrainSpeed (buildings, ruins, rock and water are closed), then a
//              look-ahead waypoint only when the straight line to it is clear.
//   • squad  : a capacity-limited assignment spreads the squad over objectives (crowded points
//              stop scoring) with light hysteresis so units don't ping-pong.
//   • fire   : sticky focus-fire targeting (wounded and dangerous targets first), stops the
//              hull before shooting (zero move dispersion on direct guns), refuses a shot
//              whose line crosses a friend (friendlyFire) or a building/ruin/forest, and
//              leads artillery shells by the flight time. All numbers come from h.rules.

const FP = 65536;
const FULL = 4096;
const HALF = FULL / 2;

let R, W, H, SIDE, TERR, passable;
let objectives = [];   // { x, y, radius, weight, field } per control point
let tickNo = 0;
let lastAssign = -999;

// ---------- small helpers ----------
function iabs(v) { return v < 0 ? -v : v; }
function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
function angDiff(a, b) { let d = (b - a) & (FULL - 1); return d > HALF ? d - FULL : d; }
function angleTo(ax, ay, bx, by) {
  return Math.round((Math.atan2(by - ay, bx - ax) / (2 * Math.PI)) * FULL) & (FULL - 1);
}
function tileOf(x, y) {
  const tx = Math.floor(x / FP), ty = Math.floor(y / FP);
  if (tx < 0 || ty < 0 || tx >= W || ty >= H) return -1;
  return ty * W + tx;
}

// ---------- route fields ----------
function buildField(seedIdx) {
  const dist = new Int32Array(W * H).fill(-1);
  if (seedIdx < 0 || seedIdx >= W * H || !passable[seedIdx]) return dist;
  const q = new Int32Array(W * H);
  let head = 0, tail = 0;
  q[tail++] = seedIdx;
  dist[seedIdx] = 0;
  while (head < tail) {
    const cur = q[head++];
    const cx = cur % W, cy = (cur / W) | 0;
    const nd = dist[cur] + 1;
    if (cx > 0) { const n = cur - 1; if (passable[n] && dist[n] < 0) { dist[n] = nd; q[tail++] = n; } }
    if (cx + 1 < W) { const n = cur + 1; if (passable[n] && dist[n] < 0) { dist[n] = nd; q[tail++] = n; } }
    if (cy > 0) { const n = cur - W; if (passable[n] && dist[n] < 0) { dist[n] = nd; q[tail++] = n; } }
    if (cy + 1 < H) { const n = cur + W; if (passable[n] && dist[n] < 0) { dist[n] = nd; q[tail++] = n; } }
  }
  return dist;
}

// True when the straight segment between two points only crosses open tiles.
function clearLine(ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const len = Math.hypot(dx, dy);
  const steps = Math.max(1, Math.ceil(len / (FP / 2)));
  for (let i = 1; i <= steps; i++) {
    const t = tileOf(ax + (dx * i) / steps, ay + (dy * i) / steps);
    if (t < 0 || !passable[t]) return false;
  }
  return true;
}

// Walk downhill on a field from the unit's position; return the farthest visible waypoint
// (up to `steps` tiles ahead) so the unit cuts corners only where the ground is actually open.
const CHAIN = new Int32Array(8);
function waypoint(field, ux, uy, steps) {
  const cur = tileOf(ux, uy);
  if (cur < 0 || field[cur] < 0) return null;
  let t = cur, n = 0;
  for (let s = 0; s < steps && s < 8; s++) {
    const cx = t % W, cy = (t / W) | 0;
    const curD = field[t];
    if (curD === 0) break;
    let best = -1, bestD = curD;
    if (cx > 0) { const k = t - 1; if (field[k] >= 0 && field[k] < bestD) { bestD = field[k]; best = k; } }
    if (cx + 1 < W) { const k = t + 1; if (field[k] >= 0 && field[k] < bestD) { bestD = field[k]; best = k; } }
    if (cy > 0) { const k = t - W; if (field[k] >= 0 && field[k] < bestD) { bestD = field[k]; best = k; } }
    if (cy + 1 < H) { const k = t + W; if (field[k] >= 0 && field[k] < bestD) { bestD = field[k]; best = k; } }
    if (best < 0) break;
    t = best;
    CHAIN[n++] = t;
  }
  if (!n) return null;
  let pick = CHAIN[0];
  for (let i = n - 1; i >= 0; i--) {
    const idx = CHAIN[i];
    const px = (idx % W) * FP + FP / 2, py = ((idx / W) | 0) * FP + FP / 2;
    if (clearLine(ux, uy, px, py)) { pick = idx; break; }
  }
  return [(pick % W) * FP + FP / 2, ((pick / W) | 0) * FP + FP / 2];
}

// ---------- shot safety ----------
// Direct guns in Season 3 hit friendly ground hulls in the line of fire, and shells stop on
// buildings, ruins and thick forest. Returns true when firing is unsafe or clearly wasted.
function shotBlocked(u, px, py, ownUnits) {
  const dx = px - u.x, dy = py - u.y;
  const len = Math.hypot(dx, dy);
  if (len < 1) return false;
  const ux = dx / len, uy = dy / len;
  for (const f of ownUnits) {
    if (f.id === u.id || !f.alive) continue;
    const rx = f.x - u.x, ry = f.y - u.y;
    const along = rx * ux + ry * uy;
    if (along <= 0 || along >= len) continue;
    const perp = Math.abs(rx * uy - ry * ux);
    if (perp < FP * 1.05) return true;          // a friend sits on the firing line
  }
  const steps = Math.max(1, Math.ceil(len / (FP / 2)));
  let forest = 0;
  for (let i = 1; i < steps; i++) {
    const t = tileOf(u.x + (dx * i) / steps, u.y + (dy * i) / steps);
    if (t < 0) return true;
    const c = TERR[t];
    if (c === 8 || c === 6) return true;        // building / ruin blocks the shell
    if (c === 1) forest++;
  }
  return forest >= (R.forestStopsShellsAfter ?? 4);
}

// ---------- targeting ----------
function kindPriority(kind) {
  switch (kind) {
    case "artillery": return 1.75;
    case "missile": return 1.6;
    case "mbt": return 1.25;
    case "engineer": return 1.1;
    case "apc": return 1.0;
    case "scout": return 0.95;
    case "drone": return 0.7;
    default: return 1;
  }
}
function pickTarget(unit, contacts, spec) {
  let best = null, bestScore = -1;
  for (const c of contacts) {
    if (c.kind === "drone" && spec.gun.mode === "direct" && !spec.gun.antiAir) continue;
    const d = Math.hypot(c.x - unit.x, c.y - unit.y);
    const inReach = d <= spec.gun.maxRange ? 1.5 : 0.3;
    // hpFrac is Q16.16 (0..65536), not 0..1
    const hp = (c.hpFrac || 0) / FP;
    const hurt = 1 + (1 - hp) * 1.15;
    const score = (kindPriority(c.kind) * hurt * inReach) / (1 + d / (FP * 14));
    if (score > bestScore) { bestScore = score; best = c; }
  }
  return best;
}

// ---------- squad assignment ----------
const MEM = {};      // id → memory record (rebuilt in hello)
function reassign(units, o) {
  // capacity per objective: the heavy centre takes two hulls, flanks one each
  const counts = new Array(objectives.length).fill(0);
  const caps = objectives.map((ob) => (ob.weight >= 3 ? 2 : 1));
  for (let pass = 0; pass < 3; pass++) {
    for (const u of units) {
      if (!u.alive) continue;
      const rank = u.kind === "mbt" ? 0 : u.kind === "apc" ? 1 : 2;
      if (rank !== pass) continue;
      const mem = MEM[u.id];
      let best = -1, bestScore = -1;
      for (let i = 0; i < objectives.length; i++) {
        const ob = objectives[i];
        const f = ob.field;
        const t = tileOf(u.x, u.y);
        if (t < 0 || f[t] < 0) continue;
        const state = o.objectives[i];
        let w = ob.weight;
        if (state.owner === SIDE && state.state === "held") w *= 0.35;      // already ticking for us
        else if (state.owner !== SIDE && state.owner !== null) w *= 1.3;    // take it back
        if (state.state === "contested") w *= 1.2;
        let s = w / (1 + f[t] / 14);
        if (counts[i] >= caps[i]) s *= 0.22;                               // overcrowded
        if (mem && mem.obj === i) s *= 1.15;                               // hysteresis
        if (u.kind === "apc" && ob.weight >= 3 && counts[i] === 0) s *= 1.3; // APC doubles capture
        if (s > bestScore) { bestScore = s; best = i; }
      }
      if (best < 0) best = 0;
      if (mem) mem.obj = best;
      counts[best]++;
    }
  }
}

// ---------- draft ----------
// 12 points: two MBTs for the gun line, one APC to capture at 2× weight, one scout (fast,
// anti-air, 30-tile sensor to spot for the tanks). Other legal fallbacks follow.
const DRAFT_PLANS = [
  ["mbt", "mbt", "scout", "scout"],   // 12 — best measured vs the house styles
  ["mbt", "mbt", "apc"],              // 11
  ["mbt", "apc", "scout", "scout"],   // 11
  ["apc", "apc", "mbt", "scout"],     // 12
  ["mbt", "mbt", "mbt"],              // 12
  ["apc", "apc", "scout", "scout"],   // 10
];

globalThis.controller = {
  draft(h) {
    const d = h.draft;
    if (!d || !d.roster || !d.costs) return undefined;
    const roster = new Set(d.roster);
    for (const plan of DRAFT_PLANS) {
      if (plan.length < d.min || plan.length > d.max) continue;
      if (!plan.every((k) => roster.has(k))) continue;
      const cost = plan.reduce((c, k) => c + (d.costs[k] ?? 999), 0);
      if (cost <= d.budget) return plan.slice();
    }
    return undefined;
  },

  hello(h) {
    R = h.rules; SIDE = h.side;
    const map = h.map;
    W = map.width; H = map.height; TERR = map.terrain;
    passable = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) passable[i] = (R.terrainSpeed[TERR[i]] ?? 0) > 0 ? 1 : 0;

    objectives = (h.objectives || []).map((o) => {
      const tx = clamp(Math.floor(o.x / FP), 0, W - 1);
      const ty = clamp(Math.floor(o.y / FP), 0, H - 1);
      let seed = ty * W + tx;
      if (!passable[seed]) {
        let found = -1;
        for (let r = 1; r <= 8 && found < 0; r++) {
          for (let dy = -r; dy <= r && found < 0; dy++) {
            for (let dx = -r; dx <= r && found < 0; dx++) {
              const nx = tx + dx, ny = ty + dy;
              if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
              if (passable[ny * W + nx]) found = ny * W + nx;
            }
          }
        }
        seed = found;
      }
      return {
        x: o.x, y: o.y, radius: o.radius, weight: o.weight,
        field: seed >= 0 ? buildField(seed) : new Int32Array(W * H).fill(-1),
      };
    });

    for (const u of h.units || []) {
      MEM[u.id] = { id: u.id, obj: -1, target: 0, targetAt: -9999, backTicks: 0, stuck: 0, lastX: u.x, lastY: u.y };
    }
    tickNo = 0; lastAssign = -999;  },

  tick(o) {
    tickNo++;
    const units = o.units;
    if (tickNo - lastAssign >= 30 || lastAssign < 0) {
      reassign(units, o);
      lastAssign = tickNo;
    }

    const out = [];
    for (const u of units) {
      if (!u.alive) continue;
      const spec = R.units[u.kind];
      let mem = MEM[u.id];
      if (!mem) { mem = { id: u.id, obj: 0, target: 0, targetAt: -9999, backTicks: 0, stuck: 0, lastX: u.x, lastY: u.y }; MEM[u.id] = mem; }
      const order = { id: u.id };
      const isArt = spec.gun.mode === "indirect";
      const isDirect = spec.gun.mode === "direct";
      const maxR = spec.gun.maxRange;
      const minR = spec.gun.minRange || 0;

      // ---- stuck detection (ignores the 2 s deployment pause) ----
      const moved = iabs(u.x - mem.lastX) + iabs(u.y - mem.lastY);
      mem.lastX = u.x; mem.lastY = u.y;
      if (o.canMove) {
        if (moved < FP * 0.03) mem.stuck++; else mem.stuck = 0;
        if (mem.stuck > 45 && mem.backTicks <= 0) { mem.backTicks = 18; mem.stuck = 0; }
      }

      // ---- target (sticky focus fire) ----
      let target = null;
      if (mem.target) {
        for (const c of o.contacts) if (c.id === mem.target && tickNo - mem.targetAt < 120) { target = c; break; }
      }
      const fresh = pickTarget(u, o.contacts, spec);
      if (fresh && (!target || fresh.id !== target.id)) {
        target = fresh; mem.target = fresh.id; mem.targetAt = tickNo;
      } else if (!target) {
        mem.target = 0;
      }
      const tDist = target ? Math.hypot(target.x - u.x, target.y - u.y) : Infinity;

      // ---- objective / goal ----
      let goal = null;
      let holding = false;
      if (objectives.length && mem.obj >= 0 && mem.obj < objectives.length) {
        const ob = objectives[mem.obj];
        const state = o.objectives[mem.obj];
        const dGoal = Math.hypot(ob.x - u.x, ob.y - u.y);
        const inPoint = dGoal <= ob.radius * 0.82;
        if (inPoint && state && ((state.state === "held" && state.owner === SIDE) || state.state === "empty")) {
          holding = true;
        } else {
          const wp = waypoint(ob.field, u.x, u.y, 6);
          goal = wp || [ob.x, ob.y];
        }
      } else if (!objectives.length) {
        goal = [Math.floor(W / 2) * FP + FP / 2, Math.floor(H / 2) * FP + FP / 2];
      }

      // ---- movement ----
      if (o.canMove) {
        let moveTo = goal;
        let steerTo = null;
        if (isArt && target) {
          if (tDist < minR * 1.15) {
            moveTo = [u.x * 2 - target.x, u.y * 2 - target.y];   // back out of the minimum range
            holding = false;
          } else if (tDist <= maxR * 0.85 && u.ammo !== 0) {
            moveTo = null;                                        // in the pocket: stand and shoot
          }
        }
        if (isDirect && target && tDist <= maxR * 0.92 && !shotBlocked(u, target.x, target.y, units)) {
          // freeze the hull before the shot: direct guns have zero dispersion when halted
          if (u.reload <= 28) moveTo = null;
          if (u.kind === "scout" && u.reload <= 28) steerTo = angleTo(u.x, u.y, target.x, target.y);
        }

        if (mem.backTicks > 0) {
          mem.backTicks--;
          order.throttle = -Math.round(FP * 0.7);
          order.steer = iabs(angDiff(u.heading, angleTo(u.x, u.y, (moveTo || goal || [u.x, u.y])[0], (moveTo || goal || [u.x, u.y])[1]))) < 512 ? FP : -FP;
        } else if (steerTo !== null) {
          const diff = angDiff(u.heading, steerTo);
          order.steer = Math.round(clamp(diff / spec.turnRate, -1, 1) * FP);
          order.throttle = 0;
        } else if (moveTo) {
          const want = angleTo(u.x, u.y, moveTo[0], moveTo[1]);
          const diff = angDiff(u.heading, want);
          const ad = iabs(diff);
          let th = ad < 220 ? FP : ad < 650 ? Math.round(FP * 0.7) : Math.round(FP * 0.22);
          if (u.blocked) th = Math.round(th * 0.2);
          order.steer = Math.round(clamp(diff / spec.turnRate, -1, 1) * FP);
          order.throttle = th;
        } else {
          order.throttle = 0;
          order.steer = 0;
        }
      } else if (holding) {
        order.throttle = 0;
      }

      // ---- weapons ----
      if (target && isDirect) {
        const blocked = shotBlocked(u, target.x, target.y, units);
        if (!blocked) {
          order.aimAt = [target.x, target.y];
          const aimed = iabs(angDiff(u.turret, angleTo(u.x, u.y, target.x, target.y))) <= spec.gun.aimTolerance;
          const loaded = u.reload === 0 && (u.ammo === undefined || u.ammo !== 0);
          if (aimed && loaded && tDist <= maxR * 0.98) order.fire = true;
        }
      } else if (target && isArt) {
        // lead the target by the shell flight time (2 s + 0.05 s/tile at 20 Hz)
        const flightTicks = 40 + (tDist / FP) * 1.0;   // 0.05 s/tile = 1 tick per tile
        const spd = typeof target.speed === "number" ? target.speed : 0;
        const rad = (target.heading / FULL) * 2 * Math.PI;
        const px = Math.round(target.x + Math.cos(rad) * spd * flightTicks);
        const py = Math.round(target.y + Math.sin(rad) * spd * flightTicks);
        const dLead = Math.hypot(px - u.x, py - u.y);
        let safe = dLead >= minR * 1.02 && dLead <= maxR * 0.92;
        if (safe) {
          const keep = (spec.gun.splash || 0) + FP * 0.6;
          for (const f of units) {
            if (f.alive && Math.hypot(f.x - px, f.y - py) < keep) { safe = false; break; }
          }
        }
        if (safe && u.reload === 0 && u.ammo !== 0) order.fire = [px, py];
        if (spec.secondary && u.reload2 === 0 && tDist <= spec.secondary.maxRange && !shotBlocked(u, target.x, target.y, units)) {
          order.aimAt = [target.x, target.y];
          if (iabs(angDiff(u.turret, angleTo(u.x, u.y, target.x, target.y))) <= spec.secondary.aimTolerance) {
            order.fire = [target.x, target.y];
          }
        }
      } else if (!isDirect && !isArt && spec.secondary) {
        if (target && u.reload2 === 0 && tDist <= spec.secondary.maxRange && !shotBlocked(u, target.x, target.y, units)) {
          order.fire = true;
        }
      }

      out.push(order);
    }
    return { units: out };
  },
};
