/* Ends United 7v7: the rules and the simulation (Damora, 2026-12-15, grey box step 1).
   No DOM. Fixed 1/120 s ticks, seeded RNG, so a game replays the same from its inputs.
   World in yards: offense goes left to right, own goal line x=0, scoring goal line x=50, end zones 20 deep,
   sidelines y=0 and y=36. Contract: ../game-spec.md. Used by game.js (browser) and bot.mjs (node). */
(function (root, factory) {
  const S = factory();
  if (typeof module === 'object' && module.exports) module.exports = S; else root.EUSim = S;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const DT = 1 / 120;
  const GOAL = 50, BACK = 70, WIDTH = 36, MID = 18;
  const START_X = 10, LINES = [25, 40, 50];
  const PASS_CLOCK = 4, PLAY_CLOCK = 10, DEAD_T = 1.6, TD_T = 1.8, RECAP_T = 3, CONVERT_WAIT = 8;
  const REACH = 1.15, DIVE_REACH = 2.2, TOUCH = 1.05, MAX_THROW = 52;
  const SPEED = { wr: 7.3, def: 7.2, run: 6.6, qb: 5 };   // a touch slower than the first build (Nishan 12-15 22:05)
  const PURSUIT = 1.1;                                       // defenders' speed boost once the ball is caught
  const ACC = { off: 30, def: 25 };
  // the ramp (Nishan 12-15): drive 1 is soft so a first-timer scores and feels it, then each drive tightens to the ceiling
  // (the live tuning, a touch easier). react = defenders' reaction lag (s), def = their speed, reach = extra catch radius,
  // open = the play card's first read gets a late defender, rival = chance the rival scores after that drive, int = INT odds.
  const RAMP = [
    { react: 0.62, def: 6.4, reach: 0.6, open: true, rival: 0.15, int: 0.3 },
    { react: 0.32, def: 7.0, reach: 0.28, open: false, rival: 0.35, int: 0.7 },
    { react: 0.2, def: 7.18, reach: 0.1, open: false, rival: 0.45, int: 1 }
  ];
  const FIRST_READ = { slants: 'X', verts: 'Z', flood: 'SR' };
  // a coverage call every snap (Nishan 12-15 22:10): soft man (a 4-6 yd cushion), press on one side, cover 2, cover 3,
  // a rotated safety, the odd blitz that speeds up the pass clock. Rookie's first drive skews soft.
  const CALL_W = { soft: { soft: 45, cover3: 30, cover2: 25 }, mixed: { soft: 22, press: 18, cover2: 20, cover3: 20, rotated: 12, blitz: 8 }, tight: { soft: 12, press: 26, cover2: 24, cover3: 20, rotated: 10, blitz: 8 } };
  const ZONES = {
    cover3: { CB24: [15, 6, 11, 1], CB2: [15, 30, 11, 1], NB9: [5, 6, 7, 0], NB21: [5, 30, 7, 0], LB44: [7, 13, 7, 0], LB52: [7, 23, 7, 0], S31: [17, 18, 13, 1] },
    cover2: { CB24: [5, 5, 7, 0], CB2: [5, 31, 7, 0], NB9: [7, 11, 7, 0], NB21: [7, 25, 7, 0], LB44: [8, 18, 7, 0], LB52: [16, 27, 12, 1], S31: [16, 9, 12, 1] }
  };
  // PRO: tight from the first snap (press and cover 2 more often, a smaller window), still one window every play
  const PRO = { react: 0.14, def: 7.3, reach: 0, open: false, rival: 0.5, int: 1, window: 0.25, calls: 'tight' };
  // s.lv / s.full: FULL GAME only (round 4, fullgame.js). The quick drill never sets them, so every line below that reads
  // them takes the drill's own path (proven: _drillhash.mjs, 500 seeded plays, same per-tick hash before and after).
  const lvl = (s) => s.lv || (s.level === 'pro' ? PRO : RAMP[Math.min(s.drives, RAMP.length - 1)]);
  const MODES = { two: { name: '2-minute drill', clock: 120 }, one: { name: '1-minute quick', clock: 60 } };

  // ---------- seeded RNG (mulberry32) ----------
  function rng(seed) {
    let a = (seed >>> 0) || 1;
    return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }

  // ---------- plays: routes as [downfield, in] steps from the receiver's spot; "in" points to the middle ----------
  const PLAYS = [
    { id: 'slants', name: 'Slants', tip: 'Quick in-breakers', routes: {
      X: [[2, 0], [8, 6], [30, 16]], Z: [[2, 0], [8, 6], [30, 16]], SL: [[5, 0], [5.5, -10]], SR: [[5, 0], [5.5, -10]],
      RB: [[1.5, -4], [3, -14]], C: [[5, 0]] }, sit: { C: 1 } },
    { id: 'verts', name: 'Verts', tip: 'Four go deep', routes: {
      X: [[1, -0.5], [45, -1]], Z: [[1, -0.5], [45, -1]], SL: [[6, 0], [45, 2]], SR: [[6, 0], [45, 2]],
      RB: [[3, 4], [6, 5]], C: [[7, 0]] }, sit: { RB: 1, C: 1 } },
    { id: 'flood', name: 'Flood', tip: 'Three levels right', routes: {
      Z: [[45, 0]], SR: [[9, 0], [17, -7], [30, -11]], RB: [[2, -5], [4, -14]], X: [[12, 0], [12.5, 14], [13, 32]],
      SL: [[10, 0], [30, 9]], C: [[2, 0], [4, 8], [5, 30]] }, sit: {} }
  ];

  // your own plays (Make your own play): { name, abs: true, routes: { X: [[dx, dy], ...] } } with field dx/dy legs from his spot.
  // Receivers left without a drawn route run a short sit and work it.
  const MINE_DEFAULT = { X: [[5, 0]], Z: [[5, 0]], SL: [[5, 0]], SR: [[5, 0]], C: [[4, 0]], RB: [[2, 0], [1, 0]] };
  function playOf(s, i) { return i >= 3 ? (s.mine && s.mine[i - 3]) || PLAYS[0] : PLAYS[i] || PLAYS[0]; }
  function setMine(s, k, play) { if (!s.mine) s.mine = [null, null, null]; s.mine[k] = play ? clean(play) : null; }
  // a drawn play from storage is checked before it runs: up to 5 legs per receiver, numbers only, inside the field
  function clean(play) {
    const out = { name: String(play.name || 'My play').slice(0, 12), abs: true, routes: {}, sit: {}, mine: true, drawn: {} };
    for (const pos of ['X', 'Z', 'SL', 'SR', 'C', 'RB']) {
      const r = play.routes && play.routes[pos];
      if (Array.isArray(r) && r.length) { out.routes[pos] = r.slice(0, 5).map((q) => [clamp(+q[0] || 0, -15, 45), clamp(+q[1] || 0, -36, 36)]); out.drawn[pos] = 1; }
      else { out.routes[pos] = MINE_DEFAULT[pos]; out.sit[pos] = 1; }
    }
    return out;
  }
  function formation(los) {
    return [
      { pos: 'QB', num: 7, x: los - 5, y: MID },
      { pos: 'C', num: 55, x: los - 0.7, y: MID },
      { pos: 'X', num: 1, x: los - 0.7, y: 3.5 },
      { pos: 'SL', num: 3, x: los - 1.2, y: 10 },
      { pos: 'SR', num: 81, x: los - 1.2, y: 26 },
      { pos: 'Z', num: 11, x: los - 0.7, y: 32.5 },
      { pos: 'RB', num: 22, x: los - 5, y: 22.5 }
    ];
  }
  // defense: man key = the receiver's pos; zone landmark relative to the line; deep players stay over the top
  const DEF = [
    { pos: 'CB', num: 24, man: 'X', zone: [15, 6, 11, 1], pre: [5, 4.5] },
    { pos: 'CB', num: 2, man: 'Z', zone: [15, 30, 11, 1], pre: [5, 31.5] },
    { pos: 'NB', num: 9, man: 'SL', zone: [5, 6, 7, 0], pre: [4, 11] },
    { pos: 'NB', num: 21, man: 'SR', zone: [5, 30, 7, 0], pre: [4, 25] },
    { pos: 'LB', num: 44, man: 'C', zone: [7, 13, 7, 0], pre: [5, 15] },
    { pos: 'LB', num: 52, man: 'RB', zone: [7, 23, 7, 0], pre: [5, 21] },
    { pos: 'S', num: 31, man: null, zone: [17, 18, 13, 1], pre: [14, 18] }
  ];

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  function mk(team, o) {
    return { team, pos: o.pos, num: o.num, x: o.x, y: o.y, vx: 0, vy: 0, hist: [], route: null, ri: 0, sit: false,
      stun: 0, dive: 0, laid: 0, down: false, track: false };
  }

  function create(opts = {}) {
    const mode = MODES[opts.mode] ? opts.mode : 'two', level = opts.level === 'pro' ? 'pro' : 'rookie';
    const s = {
      seed: opts.seed >>> 0 || 1, rnd: rng(opts.seed || 1), mode, level, spinT: 0, mine: [null, null, null], clock: MODES[mode].clock, t: 0,
      phase: 'call', phaseT: 0, score: { eu: 0, riv: 0 }, los: START_X, line: LINES[0], down: 1, play: opts.play >= 0 && opts.play < 3 ? opts.play | 0 : 0,
      coverage: 'man', dspd: 7.5, off: [], def: [], ball: null, passT: 0, playT: 0, slowT: 0, convert: null, result: null,
      recap: null, drives: 0, stick: null, jukeT: 0, jukeCd: 0, jukeV: null, gdive: 0,
      stats: { att: 0, comp: 0, yds: 0, td: 0, int: 0, sacks: 0, drops: 0, shortAtt: 0, shortComp: 0, longAtt: 0, longComp: 0, dives: 0, diveCatch: 0, jukes: 0, rivTd: 0, plays: 0 },
      ev: []
    };
    if (Array.isArray(opts.mine)) opts.mine.slice(0, 3).forEach((p, k) => setMine(s, k, p));
    if (opts.play >= 3 && s.mine[opts.play - 3]) s.play = opts.play;
    setup(s);
    return s;
  }

  // put both teams on the line for the next play
  function setup(s) {
    s.off = formation(s.los).map((o) => mk('eu', o));
    const lx = (dx) => Math.min(s.los + dx, BACK - 2);
    s.def = DEF.map((d) => { const p = mk('riv', { pos: d.pos, num: d.num, x: lx(d.pre[0]), y: d.pre[1] }); p.cfg = d; return p; });
    s.ball = { state: 'held', x: s.off[0].x, y: s.off[0].y, h: 1.6 };
    s.passT = 0; s.playT = 0; s.phase = 'call'; s.phaseT = 0; s.stick = null; s.jukeT = 0; s.jukeCd = 0; s.gdive = 0;
    s.result = null;
  }

  // ---------- controls ----------
  function pick(s, i) { if (s.phase === 'call' && (PLAYS[i] || (i >= 3 && s.mine && s.mine[i - 3]))) { s.play = i; s.ev.push({ e: 'pick', i }); } }

  function hike(s) {
    if (s.phase !== 'call') return;
    for (const r of routesFor(s.off, playOf(s, s.play))) { const p = s.off[r.i]; p.route = r.pts; p.ri = 0; p.sit = r.sit; p.work = false; p.wt = 0; }
    const L = lvl(s);
    callCoverage(s, L);
    s.dspd = L.def;
    s.phase = 'live'; s.phaseT = 0; s.playT = 0; s.passT = 0;
    s.stats.plays++;
    s.ev.push({ e: 'snap', coverage: s.coverage });
  }

  function pickW(s, w) { let t = 0; for (const k in w) t += w[k]; let r = s.rnd() * t; for (const k in w) { r -= w[k]; if (r <= 0) return k; } return Object.keys(w)[0]; }
  function callCoverage(s, L) {
    const call = (s.full && s.full.call) || pickW(s, L.open ? CALL_W.soft : (L.calls === 'tight' ? CALL_W.tight : CALL_W.mixed)), key = (d) => d.cfg.pos + d.num;
    s.coverage = call; s.passClock = PASS_CLOCK;
    const pressSide = s.rnd() < 0.5 ? 'L' : 'R', swap = s.rnd() < 0.3;   // who covers whom changes now and then
    for (const d of s.def) {
      d.react = L.react + s.rnd() * 0.25;                                // per-defender jitter
      d.rush = false; d.lateRush = null; d.press = false; d.mode = 'man'; d.manOf = d.cfg.man; d.cush0 = 4 + s.rnd() * 2; d.zone = d.cfg.zone;
      if (swap && d.cfg.pos === 'NB') d.manOf = d.cfg.man === 'SL' ? 'SR' : 'SL';
      if (call === 'cover3' || call === 'cover2' || call === 'rotated') { d.mode = 'zone'; d.zone = ZONES[call === 'cover2' ? 'cover2' : 'cover3'][key(d)]; }
      if (call === 'rotated' && d.cfg.pos === 'S') d.zone = [16, pressSide === 'L' ? 11 : 25, 12, 1];
      if (call === 'press' && d.manOf) { const r = s.off.find((o) => o.pos === d.manOf); if ((r.y < MID) === (pressSide === 'L')) { d.press = true; d.cush0 = 1; } }
      if (!d.manOf && d.mode === 'man') { d.mode = 'zone'; d.zone = [17, 18, 13, 1]; }
    }
    if (call === 'blitz') { const r = s.def.find((d) => d.num === 52); r.rush = true; r.mode = 'rush'; s.passClock = 3.3; }
    // FULL GAME, your ball (round 5, Nishan 12-16: "our play clock runs out without anyone rushing us"): no bare pass clock.
    // A rusher (s.full.rush.num) leaves his man after a short count and comes for the QB; on a blitz look he comes too, on
    // top of #52 off the snap. Only a rusher reaching the QB is a sack; cap = a safety that should never be seen.
    if (s.full && s.full.rush) {
      const R = s.full.rush; s.passClock = R.cap;
      const lr = s.def.find((d) => d.num === R.num); if (lr && !lr.rush) lr.lateRush = R.delay[0] + s.rnd() * (R.delay[1] - R.delay[0]);
      const q = s.off[0]; q.moved = false; q.home = null; s.qbStick = null;
    }
    // a window every play: Rookie's first drive leaves the first read wide open; otherwise one receiver gets a late defender
    const pl = playOf(s, s.play), drawn = pl.mine ? ['X', 'Z', 'SL', 'SR', 'C', 'RB'].find((k) => pl.drawn[k]) : null;
    const target = L.open ? (FIRST_READ[pl.id] || drawn || 'X') : ['X', 'Z', 'SL', 'SR', 'C'][Math.floor(s.rnd() * 5)];
    const r = s.off.find((o) => o.pos === target); let n = null, nd = 1e9;
    for (const d of s.def) { if (d.rush) continue; const k = d.mode === 'man' ? (d.manOf === target ? 0 : 1e9) : Math.hypot(d.x - r.x, d.y - r.y); if (k < nd) { nd = k; n = d; } }
    if (n) n.react += L.open ? 0.9 : (L.window || 0.35);
  }

  // absolute route points for play i from the players' spots (also drawn on the field and the play cards)
  function routesFor(off, i) {
    const play = typeof i === 'object' && i ? i : PLAYS[i] || PLAYS[0], out = [];
    off.forEach((p, k) => {
      const r = play.routes[p.pos]; if (!r) return;
      const inS = play.abs ? 1 : (p.y <= MID ? 1 : -1);
      // drawn routes are legs (each adds to the last point); the built-in plays are offsets from his spot
      let cx = p.x, cy = p.y;
      const pts = r.map(([dx, dy]) => { if (play.abs) { cx += dx; cy += dy; return { x: clamp(cx, -5, BACK - 1.5), y: clamp(cy, 1, WIDTH - 1) }; } return { x: clamp(p.x + dx, -5, BACK - 1.5), y: clamp(p.y + dy * inS, 1, WIDTH - 1) }; });
      const sit = !!(play.sit && play.sit[p.pos]);
      if (!sit) { // keep going the way the last step points
        const a = pts.length > 1 ? pts[pts.length - 2] : { x: p.x, y: p.y }, b = pts[pts.length - 1];
        const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        pts.push({ x: clamp(b.x + (b.x - a.x) / L * 40, -5, BACK - 1.5), y: clamp(b.y + (b.y - a.y) / L * 40, 1, WIDTH - 1) });
      }
      out.push({ i: k, pos: p.pos, sit, pts });
    });
    return out;
  }

  // where a throw at (tx, ty) actually goes, how long it hangs and how high it gets
  function aim(s, tx, ty) {
    const q = s.off[0]; let dx = tx - q.x, dy = ty - q.y, d = Math.hypot(dx, dy);
    if (d > MAX_THROW) { dx *= MAX_THROW / d; dy *= MAX_THROW / d; d = MAX_THROW; }
    return { x: q.x + dx, y: q.y + dy, d, tf: flightTime(d), peak: peakOf(d) };
  }
  const flightTime = (d) => 0.35 + d * 0.027;      // 10 yd 0.62 s, 30 yd 1.16 s, 50 yd 1.7 s
  const peakOf = (d) => 0.5 + d * 0.085;            // short = flat bullet, long = high lob (yards)
  function heightAt(d, u) { return 1.8 * (1 - u) + 1.2 * u + 4 * peakOf(d) * u * (1 - u); }

  function throwTo(s, tx, ty) {
    if (s.phase !== 'live' || s.ball.state !== 'held') return false;
    const a = aim(s, tx, ty), q = s.off[0];
    // the receiver the ball is meant for: whoever will be closest to the landing spot
    let best = null, bd = 7;
    for (let i = 1; i < s.off.length; i++) { const pr = project(s, i, a.tf), d = Math.hypot(pr.x - a.x, pr.y - a.y); if (d < bd) { bd = d; best = i; } }
    s.ball = { state: 'air', x: q.x, y: q.y, h: 1.8, x0: q.x, y0: q.y, tx: a.x, ty: a.y, d: a.d, tf: a.tf, t: 0, target: best, diver: null };
    if (best != null) s.off[best].track = true;
    s.stats.att++;
    if (a.d < 15) s.stats.shortAtt++; else s.stats.longAtt++;
    s.ev.push({ e: 'throw', d: a.d, target: best });
    return true;
  }

  function dive(s) {
    if (s.phase !== 'live' || s.ball.state !== 'air' || s.ball.diver != null) return false;
    const b = s.ball; let i = b.target;
    if (i == null) { let bd = 1e9; for (let k = 1; k < s.off.length; k++) { const d = Math.hypot(s.off[k].x - b.tx, s.off[k].y - b.ty); if (d < bd) { bd = d; i = k; } } }
    const p = s.off[i]; b.diver = i; p.dive = 0.45; p.track = true;
    const dx = b.tx - p.x, dy = b.ty - p.y, L = Math.hypot(dx, dy) || 1, v = 9.5;
    p.vx = dx / L * v; p.vy = dy / L * v; p.diveDist = L;
    s.slowT = 0.21;          // 0.6 s on screen at 0.35x
    s.stats.dives++;
    s.ev.push({ e: 'dive', i });
    return true;
  }

  // after the catch: thumb, mouse or keys as a joystick (dx, dy unit-ish, mag 0..1); null = keep running upfield
  function stick(s, dx, dy) {
    if (dx == null) { s.stick = null; return; }
    const L = Math.hypot(dx, dy); s.stick = L < 0.05 ? null : { x: dx / Math.max(1, L), y: dy / Math.max(1, L) };
  }

  // FULL GAME, your ball, before the throw: a thumb off the QB moves him (dx, dy unit-ish, mag 0..1); null = he sets his feet
  function qbStick(s, dx, dy) {
    if (!s.full || !s.full.rush || s.phase !== 'live' || s.ball.state !== 'held') { s.qbStick = null; return false; }
    if (dx == null) { s.qbStick = null; return true; }
    const L = Math.hypot(dx, dy); s.qbStick = L < 0.05 ? null : { x: dx / Math.max(1, L), y: dy / Math.max(1, L) }; return true;
  }
  function juke(s, dx, dy) {
    if (s.phase !== 'live' || s.ball.state !== 'carried' || s.jukeCd > 0 || s.gdive > 0) return false;
    const c = s.off[s.ball.carrier];
    if (dx == null) { // keyboard: sidestep away from the closest defender
      let n = null, nd = 1e9; for (const d of s.def) { const k = dist(d, c); if (k < nd) { nd = k; n = d; } }
      dx = 0.35; dy = n ? (c.y >= n.y ? 1 : -1) : 1;
    }
    const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
    // flick toward the end zone near the goal line = dive in
    if (dx > 0.6 && c.x >= GOAL - 2) { s.gdive = 0.3; c.vx = 9; c.vy = dy * 2; s.ev.push({ e: 'gdive' }); return true; }
    s.jukeT = 0.22; s.jukeCd = 1.0; s.jukeV = { x: dx * 8, y: dy * 8 };
    let beat = 0; for (const d of s.def) if (dist(d, c) < 2.4) { d.stun = 0.5; beat++; }
    s.stats.jukes++;
    s.ev.push({ e: 'juke', beat });
    return true;
  }
  // spin: a quick tap (desk: Shift) while running. Keeps his line, slips whoever is in reach; same short cooldown as the juke
  function spin(s) {
    if (s.phase !== 'live' || s.ball.state !== 'carried' || s.jukeCd > 0 || s.gdive > 0) return false;
    const c = s.off[s.ball.carrier];
    s.spinT = 0.32; s.jukeCd = 1.0;
    let beat = 0; for (const d of s.def) if (dist(d, c) < 1.9) { d.stun = 0.55; beat++; }
    s.stats.spins = (s.stats.spins || 0) + 1;
    s.ev.push({ e: 'spin', beat });
    return true;
  }

  function chooseConvert(s, pts) {
    if (s.phase !== 'convert') return;
    s.convert = { pts: pts === 2 ? 2 : 1 };
    s.los = pts === 2 ? 40 : 47; s.line = GOAL; s.down = 1;
    setup(s);
    s.ev.push({ e: 'convert', pts: s.convert.pts });
  }

  // ---------- movement ----------
  function moveVel(p, vx, vy, acc) {
    let ax = vx - p.vx, ay = vy - p.vy; const a = Math.hypot(ax, ay), m = acc * DT;
    if (a > m) { ax = ax / a * m; ay = ay / a * m; }
    p.vx += ax; p.vy += ay; p.x += p.vx * DT; p.y += p.vy * DT;
  }
  function steer(p, tx, ty, spd, acc, arrive) {
    const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy);
    if (d < 0.03) return moveVel(p, 0, 0, acc);
    const sp = arrive ? Math.min(spd, d * 3.5) : spd;
    moveVel(p, dx / d * sp, dy / d * sp, acc);
  }
  function followRoute(p) {
    if (!p.route) return moveVel(p, 0, 0, ACC.off);
    const last = p.ri >= p.route.length - 1, w = p.route[p.ri];
    if (!last && Math.hypot(w.x - p.x, w.y - p.y) < 0.8) p.ri++;
    const t = p.route[p.ri];
    if (!p.work && p.ri >= p.route.length - 1 && Math.hypot(t.x - p.x, t.y - p.y) < 1.2) { p.work = true; p.wt = 0; }
    if (p.work) { p.wt += DT; return drift(p, t.x, t.y, p.wt, p.num, 1.6, 0.8, 2.6); }
    steer(p, t.x, t.y, SPEED.wr, ACC.off, p.ri >= p.route.length - 1);
  }
  // working a spot: an easy figure around it (settle, slide, come back), always on the move, inside the field
  function drift(p, ax, ay, t, ph, ry, rx, spd) {
    const k = ph * 0.37;
    const tx = clamp(ax + Math.cos(t * 0.9 + k) * rx, -4, BACK - 2), ty = clamp(ay + Math.sin(t * 1.3 + k) * ry, 2, WIDTH - 2);
    const dx = tx - p.x, dy = ty - p.y, d = Math.hypot(dx, dy) || 1, sp = clamp(d * 2.2, 0.9, spd);
    moveVel(p, dx / d * sp, dy / d * sp, ACC.off * 0.5);
  }
  // nobody runs through anybody: players closer than SEP are pushed apart (a player on the ground holds his spot)
  const SEP = 0.9;
  function separate(s) {
    const all = s.off.concat(s.def), n = all.length;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = all[i], b = all[j]; if (a.dive > 0 || b.dive > 0) continue;
      let dx = b.x - a.x, dy = b.y - a.y; const d = Math.hypot(dx, dy); if (d >= SEP) continue;
      if (d < 1e-4) { dx = 1; dy = 0; } else { dx /= d; dy /= d; }
      const fa = a.down || a.laid > 0 ? 0 : (b.down || b.laid > 0 ? 1 : 0.5), fb = 1 - fa, push = SEP - d;
      a.x -= dx * push * fa; a.y -= dy * push * fa; b.x += dx * push * fb; b.y += dy * push * fb;
      // and they stop closing on each other
      const rv = (b.vx - a.vx) * dx + (b.vy - a.vy) * dy;
      if (rv < 0) { a.vx += dx * rv * fa; a.vy += dy * rv * fa; b.vx -= dx * rv * fb; b.vy -= dy * rv * fb; }
    }
  }
  function rec(p) { p.hist.push(p.x, p.y, p.vx, p.vy); if (p.hist.length > 4 * 72) p.hist.splice(0, 4); }
  function past(p, sec) {
    const n = p.hist.length / 4, k = Math.max(0, n - 1 - Math.round(sec / DT)) * 4;
    return n ? { x: p.hist[k], y: p.hist[k + 1], vx: p.hist[k + 2], vy: p.hist[k + 3] } : { x: p.x, y: p.y, vx: 0, vy: 0 };
  }
  // where receiver i will be in t seconds if he keeps running his route (for the throw's target and the bot)
  function project(s, i, t) {
    const o = s.off[i], p = { x: o.x, y: o.y, vx: o.vx, vy: o.vy, route: o.route, ri: o.ri, sit: o.sit, work: o.work, wt: o.wt, num: o.num };
    const n = Math.round(t / DT); for (let k = 0; k < n; k++) followRoute(p);
    return { x: p.x, y: p.y };
  }

  function cover(s, d) {
    if (d.user && s.full && s.full.defMove(s, d, 'cover')) return;   // full game: the player's defender (no input = AI below)
    if (d.lateRush != null && !d.rush && s.ball.state === 'held' && s.passT >= d.lateRush) { d.rush = true; d.mode = 'rush'; s.ev.push({ e: 'rush', num: d.num }); }
    if (d.rush) { const q = s.off[0], sp = s.full && s.full.rush ? s.full.rush.speed : 5.4; if (s.playT > 0.5) steer(d, q.x, q.y, sp, ACC.def, false); return; }
    const z = d.zone || d.cfg.zone, lx = Math.min(s.los + z[0], BACK - 2);
    if (d.mode === 'man' && d.manOf) {
      // man: a 4-6 yd cushion that closes slowly (press = right on him at the line)
      const r = s.off.find((o) => o.pos === d.manOf), h = past(r, d.react), cush = d.press ? 1.0 : Math.max(2.2, d.cush0 - s.playT * 0.8);
      return steer(d, h.x + h.vx * 0.3 + cush, h.y + h.vy * 0.3 + (MID - h.y) * 0.05, s.dspd, ACC.def, true);
    }
    // zone: sit on the landmark, shadow the closest receiver that comes into it
    const L = { x: lx, y: z[1] }, R = z[2], deep = z[3];
    let tgt = null, td = R;
    for (let i = 1; i < s.off.length; i++) { const o = s.off[i], k = Math.hypot(o.x - L.x, o.y - L.y); if (k < td) { td = k; tgt = o; } }
    if (!tgt) { const q = s.off[0]; return drift(d, L.x, L.y + (q.y - MID) * 0.3, s.playT, d.num, 1.1, 0.7, 3.2); }
    const h = past(tgt, d.react); let tx = h.x + h.vx * 0.25 + (deep ? 2.2 : 0.6), ty = h.y + h.vy * 0.25;
    const k = Math.hypot(tx - L.x, ty - L.y), lim = R * 1.2; if (k > lim) { tx = L.x + (tx - L.x) / k * lim; ty = L.y + (ty - L.y) / k * lim; }
    steer(d, tx, ty, s.dspd, ACC.def, true);
  }

  // ---------- one tick ----------
  // events from controls (throw, dive...) wait in s.ev and come out with the next tick
  function tick(s) {
    step(s);
    const ev = s.ev; s.ev = []; return ev;
  }
  function step(s) {
    s.t += DT; s.phaseT += DT;
    if (s.slowT > 0) s.slowT = Math.max(0, s.slowT - DT);
    const timed = (s.phase === 'call' || s.phase === 'live' || s.phase === 'dead') && !s.convert;
    if (timed && s.clock > 0) { s.clock = Math.max(0, s.clock - DT); if (s.clock === 0) s.ev.push({ e: 'clock0' }); }

    if (s.phase === 'call') {
      if (s.clock <= 0 && !s.convert) { over(s); return; }
      if (s.phaseT >= PLAY_CLOCK) hike(s);
    } else if (s.phase === 'live') { live(s); if (s.phase === 'live') separate(s); }
    else if (s.phase === 'dead') { settle(s); separate(s); if (s.phaseT >= DEAD_T) afterPlay(s); }
    else if (s.phase === 'td') { settle(s); separate(s); if (s.phaseT >= TD_T) { s.phase = 'convert'; s.phaseT = 0; s.ev.push({ e: 'convertAsk' }); } }
    else if (s.phase === 'convert') { if (s.phaseT >= CONVERT_WAIT) chooseConvert(s, 1); }
    else if (s.phase === 'recap') { if (s.phaseT >= RECAP_T) newDrive(s); }
  }

  // after the whistle every player slows to a stop over ~0.8 s (no instant freeze); divers and the tagged stay down
  function settle(s) {
    for (const p of s.off.concat(s.def)) {
      if (p.dive > 0 || p.laid > 0) { p.dive = 0; p.laid = 0; p.down = true; }
      const v = Math.hypot(p.vx, p.vy); if (v < 0.02) { p.vx = p.vy = 0; continue; }
      const k = Math.max(0, v - 9 * DT) / v; p.vx *= k; p.vy *= k; p.x += p.vx * DT; p.y += p.vy * DT;
    }
  }
  function live(s) {
    s.playT += DT;
    const b = s.ball, q = s.off[0];
    for (const p of s.off) rec(p);
    for (const d of s.def) { rec(d); if (d.stun > 0) d.stun -= DT; }

    if (b.state === 'held') {
      s.passT += DT;
      if (s.full && s.full.rush && (s.qbStick || q.moved)) {               // FULL GAME, your ball: the QB scrambles on your thumb
        const st = s.qbStick;
        if (st) { moveVel(q, st.x * SPEED.qb, st.y * SPEED.qb, ACC.off); q.moved = true; q.home = { x: q.x, y: q.y }; }
        else drift(q, q.home.x, q.home.y, s.passT, 7, 0.35, 0.25, 1.6);   // thumb up: he sets his feet where he is
        q.y = clamp(q.y, 0.8, WIDTH - 0.8); q.x = Math.max(q.x, s.los - 14);
        if (q.x > s.los + 0.2) {                                           // over the line: it's a run (the run-after-catch rules)
          s.ball = { state: 'carried', carrier: 0, x: q.x, y: q.y, h: 1.1 }; s.stick = st ? { x: st.x, y: st.y } : null; s.qbStick = null;
          s.stats.qbRuns = (s.stats.qbRuns || 0) + 1; s.ev.push({ e: 'scramble', eu: true }); return;
        }
      }
      else if (s.passT < 0.6) steer(q, s.los - 7, MID, SPEED.qb, ACC.off, true);   // short drop
      else drift(q, s.los - 7, MID, s.passT, 7, 0.7, 0.45, 2.2);               // then bounces in the pocket
      b.x = q.x; b.y = q.y;
      for (let i = 1; i < s.off.length; i++) followRoute(s.off[i]);
      for (const d of s.def) cover(s, d);
      if (s.passT >= (s.passClock || PASS_CLOCK)) { s.stats.sacks++; return dead(s, 'sack', s.los, s.full && s.full.rush ? 'Sacked. Held it too long.' : 'Sacked. Pass clock ran out.'); }
      for (const d of s.def) if (d.rush && dist(d, q) < 1.0) { s.stats.sacks++; return dead(s, 'sack', s.los, s.full && s.full.rush ? 'Sacked! #' + d.num + ' got there.' : 'Sacked! The blitz got there.'); }
      return;
    }

    if (b.state === 'air') {
      b.t += DT; const u = Math.min(1, b.t / b.tf);
      b.x = b.x0 + (b.tx - b.x0) * u; b.y = b.y0 + (b.ty - b.y0) * u; b.h = heightAt(b.d, u);
      drift(q, Math.min(b.x0 + 2, s.los - 4), b.y0, b.t, 7, 0.6, 0.6, 2.4);       // follows his throw up a step or two
      for (let i = 1; i < s.off.length; i++) {
        const p = s.off[i];
        if (p.dive > 0) { p.dive -= DT; p.x += p.vx * DT; p.y += p.vy * DT; if (p.dive <= 0) { p.laid = 0.35; p.vx *= 0.45; p.vy *= 0.45; } continue; }
        if (p.laid > 0) { p.laid -= DT; const f = Math.exp(-DT * 9); p.vx *= f; p.vy *= f; p.x += p.vx * DT; p.y += p.vy * DT; if (p.laid <= 0) { p.down = true; p.vx = p.vy = 0; } continue; }
        if (p.down) continue;
        if (p.track && b.t > 0.12) steer(p, b.tx, b.ty, SPEED.wr, ACC.off, true); else followRoute(p);
      }
      for (const d of s.def) {
        if (d.user && s.full && s.full.defMove(s, d, 'air')) continue;
        const hawk =b.t > d.react && (Math.hypot(d.x - b.tx, d.y - b.ty) < 12 || (d.mode === 'man' && b.target != null && d.manOf === s.off[b.target].pos));
        if (hawk) steer(d, b.tx, b.ty, s.dspd, ACC.def, true); else cover(s, d);
      }
      if (b.t >= b.tf) resolveCatch(s);
      return;
    }

    if (b.state === 'carried') {
      const c = s.off[b.carrier];
      if (s.jukeCd > 0) s.jukeCd -= DT;
      if (s.gdive > 0) { s.gdive -= DT; c.x += c.vx * DT; c.y += c.vy * DT; if (s.gdive <= 0) { b.x = c.x; b.y = c.y; return c.x >= GOAL ? td(s, c) : dead(s, 'tackle', c.x, 'Dove for it. Down at the ' + yardLine(c.x) + '.'); } }
      else if (s.jukeT > 0) { s.jukeT -= DT; const k = Math.min(1, DT * 45); c.vx += (s.jukeV.x - c.vx) * k; c.vy += (s.jukeV.y - c.vy) * k; c.x += c.vx * DT; c.y += c.vy * DT; }
      else {
        const st = s.stick || autoRun(s, c), sp = s.spinT > 0 ? SPEED.run * 0.85 : SPEED.run;   // a spin costs a little speed
        moveVel(c, st.x * sp, st.y * sp, ACC.off + 6);
      }
      if (s.spinT > 0) s.spinT -= DT;
      b.x = c.x; b.y = c.y; b.h = 1.1;
      for (let i = 0; i < s.off.length; i++) if (i !== b.carrier) escort(s, s.off[i], c, i);
      if (c.x >= GOAL) return td(s, c);
      if (c.y < 0 || c.y > WIDTH) return dead(s, 'out', c.x, 'Out of bounds at the ' + yardLine(c.x) + '.');
      const hc = past(c, 0.12);
      for (const d of s.def) {
        if (d.user && s.full) { const m = s.full.defMove(s, d, 'carry'); if (m === 2) continue; if (m === 1) { if (s.gdive <= 0 && s.spinT <= 0 && dist(d, c) < TOUCH) return dead(s, 'tackle', c.x, 'Touched down at the ' + yardLine(c.x) + '.'); continue; } }
        if (d.stun > 0) { moveVel(d, d.vx * 0.2, d.vy * 0.2, ACC.def); continue; }
        // pursuit: an angle that cuts him off, and a burst once the ball is caught
        const k = dist(d, c), ps = s.dspd * PURSUIT, lead = Math.min(0.9, k / ps);
        steer(d, hc.x + hc.vx * lead, hc.y + hc.vy * lead, ps, ACC.def + 4, false);
        if (s.gdive <= 0 && s.spinT <= 0 && dist(d, c) < TOUCH) return dead(s, 'tackle', c.x, 'Touched down at the ' + yardLine(c.x) + '.');
      }
    }
  }

  // his teammates jog after the runner (spread out, a few yards behind); nobody just stops
  function escort(s, p, c, i) {
    if (p.down || p.laid > 0) { if (p.laid > 0) { p.laid -= DT; if (p.laid <= 0) p.down = true; } return moveVel(p, 0, 0, 20); }
    const off = [[-6, 0], [-4, -5], [-5, 5], [-7, -9], [-7, 9], [-3, -11], [-3, 11]][i % 7];
    const tx = clamp(c.x + off[0], -4, BACK - 2), ty = clamp(c.y + off[1], 2, WIDTH - 2), d = Math.hypot(tx - p.x, ty - p.y);
    if (d < 1.5) return drift(p, tx, ty, s.playT, p.num, 0.8, 0.6, 2.4);
    steer(p, tx, ty, i === 0 ? 4 : 5.2, ACC.off * 0.6, true);
  }
  // no thumb on the screen: he runs for the end zone, bending around the closest defender in front of him
  function autoRun(s, c) {
    let n = null, nd = 1e9; for (const d of s.def) { const k = dist(d, c); if (k < nd && d.x > c.x - 1) { nd = k; n = d; } }
    let dx = 1, dy = 0; if (n && nd < 4.5) dy = (c.y >= n.y ? 1 : -1) * (4.5 - nd) / 4.5;
    if (c.y < 2.5) dy = Math.max(dy, 0.3); if (c.y > 33.5) dy = Math.min(dy, -0.3);
    const L = Math.hypot(dx, dy); return { x: dx / L, y: dy / L };
  }
  function resolveCatch(s) {
    const b = s.ball, T = { x: b.tx, y: b.ty }, inb = T.y >= 0 && T.y <= WIDTH && T.x <= BACK;
    if (s.full && s.full.resolve(s, T, inb)) return;   // full game: the player's dive at the ball (pick / swat), else on below
    let ri = null, rd = 1e9;
    for (let i = 1; i < s.off.length; i++) {
      const p = s.off[i], reach = p.dive > 0 ? DIVE_REACH : (p.laid > 0 ? DIVE_REACH * 0.8 : (p.down ? 0 : REACH + lvl(s).reach + (b.d < 15 ? 0.4 : 0)));
      const d = dist(p, T) - reach; if (d < rd) { rd = d; ri = i; }
    }
    let dd = 1e9, dfn = null; for (const d of s.def) { if (s.full && (d.dive > 0 || d.laid > 0)) continue; const k = dist(d, T); if (k < dd) { dd = k; dfn = d; } }
    const rcv = s.off[ri], rdist = dist(rcv, T), diving = rcv.dive > 0 || rcv.laid > 0;
    const short = b.d < 15;
    if (dd < 1.0 && dd < rdist) {
      if (inb && s.rnd() < (0.25 + (1 - dd) * 0.3) * lvl(s).int) { s.stats.int++; s.ev.push({ e: 'int' }); return dead(s, 'int', s.los, 'Intercepted.'); }
      s.ev.push({ e: 'pbu', vx: (b.tx - b.x0) / b.tf, vy: (b.ty - b.y0) / b.tf }); return dead(s, 'inc', s.los, 'Knocked away.');
    }
    if (!inb || rd > 0) { s.ev.push({ e: 'inc', near: inb && rd < 0.8, vx: (b.tx - b.x0) / b.tf, vy: (b.ty - b.y0) / b.tf }); return dead(s, 'inc', s.los, inb ? 'Incomplete.' : 'Out of bounds. Incomplete.'); }
    const contested = dd < 2.0;
    let p = 1; if (contested) p -= (2.0 - dd) * (b.d < 15 ? 0.1 : 0.5) + (b.d < 15 ? 0 : 0.08); if (diving) p -= 0.12 + Math.max(0, b.d - 25) * 0.004;
    if (s.rnd() >= p) {
      if (contested && !diving) { s.stats.pbu = (s.stats.pbu || 0) + 1; s.ev.push({ e: 'pbu', near: true, vx: (b.tx - b.x0) / b.tf, vy: (b.ty - b.y0) / b.tf }); return dead(s, 'inc', s.los, 'Broken up.'); }
      s.stats.drops++; s.ev.push({ e: 'drop', near: true, dive: diving, vx: (b.tx - b.x0) / b.tf, vy: (b.ty - b.y0) / b.tf }); return dead(s, 'inc', s.los, diving ? 'Laid out. Just off the fingertips.' : 'Dropped.');
    }
    s.stats.comp++; if (short) s.stats.shortComp++; else s.stats.longComp++;
    if (diving) s.stats.diveCatch++;
    s.ev.push({ e: 'catch', i: ri, dive: diving, dfn: dd });
    // the catcher has the ball, also when the catch itself ends the play (a catch in the end zone, a diving catch).
    // Before (corrections round 3): those two left the ball with no carrier, so it was drawn lying on the turf where it
    // arrived while the play counted as a catch. Rules and spots unchanged (the diving catch is still spotted at the ball).
    s.ball = { state: 'carried', carrier: ri, x: rcv.x, y: rcv.y, h: 1.1 };
    if (T.x >= GOAL) { rcv.x = Math.max(rcv.x, GOAL + 0.1); s.ball.x = rcv.x; return td(s, rcv); }
    if (diving) return dead(s, 'tackle', T.x, 'Diving catch! Down at the ' + yardLine(T.x) + '.');
    rcv.track = false; rcv.vx *= 0.6; rcv.vy *= 0.6;
  }

  const yardLine = (x) => { const y = Math.round(GOAL - x); return y <= 0 ? 'goal line' : y + ''; };

  function dead(s, kind, spot, text) {
    s.ball.state = 'dead';
    s.phase = 'dead'; s.phaseT = 0; s.result = { kind, spot, text };
    if (kind === 'tackle' || kind === 'out') s.stats.yds += Math.max(0, spot - s.los);
    s.ev.push({ e: 'dead', kind, text, gain: kind === 'tackle' || kind === 'out' ? spot - s.los : 0 });
  }
  function td(s, c) {
    s.ball.state = 'dead'; s.ball.x = c.x; s.ball.y = c.y;
    if (s.convert) { s.score.eu += s.convert.pts; s.result = { kind: 'conv', text: (s.convert.pts === 2 ? 'Two' : 'One') + '-point convert is good!' }; s.ev.push({ e: 'conv', ok: true, pts: s.convert.pts }); s.phase = 'dead'; s.phaseT = 0; return; }
    s.stats.yds += GOAL - s.los; s.stats.td++; s.score.eu += 6;
    s.phase = 'td'; s.phaseT = 0; s.result = { kind: 'td', text: 'TOUCHDOWN Ends United!' };
    s.ev.push({ e: 'td' });
  }

  function afterPlay(s) {
    const r = s.result;
    if (s.convert) {                       // one try, then the drive is over
      if (r.kind !== 'conv') s.ev.push({ e: 'conv', ok: false });
      s.convert = null; return driveEnd(s, 'score');
    }
    if (r.kind === 'int') return driveEnd(s, 'int');
    let nl = (r.kind === 'tackle' || r.kind === 'out') ? r.spot : s.los;
    nl = clamp(nl, 0.5, GOAL - 0.5);
    if (nl >= s.line) { s.line = LINES.find((l) => l > nl); s.down = 1; s.ev.push({ e: 'first' }); }
    else if (++s.down > 3) { s.los = nl; return driveEnd(s, 'downs'); }
    s.los = nl;
    if (s.clock <= 0) return over(s);
    setup(s);
  }

  function driveEnd(s, why) {
    if (s.full) return s.full.driveEnd(s, why);   // full game: possession changes in fullgame.js (no recap, no rival odds)
    s.drives++;
    if (s.clock <= 0) return over(s);
    // the rival's drive plays as a short recap so the score swings
    const base = (s.level === 'pro' ? PRO : RAMP[Math.min(s.drives - 1, RAMP.length - 1)]).rival, p = why === 'int' ? base + 0.18 : (why === 'downs' ? base + 0.12 : base);
    let pts = 0; if (s.rnd() < p) { pts = s.rnd() < 0.8 ? 7 : (s.rnd() < 0.5 ? 6 : 8); s.stats.rivTd++; }
    s.score.riv += pts;
    s.recap = { why, pts, text: pts ? 'Rival drive: touchdown, +' + pts : 'Rival drive: stopped. Your ball.' };
    s.phase = 'recap'; s.phaseT = 0;
    s.ev.push({ e: 'recap', pts, why });
  }
  // put the ball at a spot with a fresh set of downs (the How to play demo uses it; rules unchanged)
  function place(s, los) { s.los = clamp(los, 1, GOAL - 1); s.line = LINES.find((l) => l > s.los); s.down = 1; s.convert = null; setup(s); }
  function newDrive(s) { s.los = START_X; s.line = LINES[0]; s.down = 1; s.recap = null; setup(s); s.ev.push({ e: 'drive' }); }
  function over(s) { if (s.phase === 'over') return; s.phase = 'over'; s.phaseT = 0; s.ev.push({ e: 'over' }); }

  function downText(s) {
    const n = ['1st', '2nd', '3rd'][s.down - 1] || '3rd';
    if (s.convert) return s.convert.pts + '-pt try';
    const togo = Math.max(1, Math.round(s.line - s.los));
    return n + ' & ' + (s.line >= GOAL ? 'Goal' : togo);
  }

  return { DT, GOAL, BACK, WIDTH, MID, START_X, LINES, PASS_CLOCK, PLAY_CLOCK, REACH, DIVE_REACH, MAX_THROW, MODES, PLAYS, SPEED,
    create, tick, pick, hike, routesFor, formation, place, spin, playOf, setMine, clean, SEP, throwTo, dive, stick, qbStick, juke, chooseConvert, aim, heightAt, project, downText, yardLine, flightTime,
    // for fullgame.js (round 4): read-only constants and the movement / whistle helpers it drives the player's defender with
    ACC, TOUCH, PURSUIT, DEAD_T, TD_T, PLAY_CLOCK, CONVERT_WAIT, moveVel, dead, lvl };
});
