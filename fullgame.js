/* Ends United 7v7: FULL GAME rules engine (round 4, Package G, 2026-12-16). No DOM, no screens.
   You (Ends United) vs RIVALS, 4 quarters of 1:00 or 2:00, back and forth. Drives sim.js plays: one sim state per game,
   fixed 1/120 s ticks, every random number from seeded streams, so one seed + the same inputs = the same game, byte for byte.

   What sim.js does vs what this file does:
   - sim.js plays every snap with its own rules (routes, coverage, throw, catch, dive, run, touch = down, downs and first
     downs, convert). Its FULL GAME hooks (s.full, s.lv) are never set in the quick drill.
   - This file owns the game around the snaps: the quarter clock, possession, scoring both ways, halftime, overtime,
     the RIVALS offense (botbrain.js), your coverage card and the one defender you steer.
   - The offense side of the sim always runs left to right; on RIVALS drives `s.off` is RIVALS (p.team 'riv') and
     `s.def` is Ends United (p.team 'eu'). Draw by p.team / g.poss, not by array.

   Browser: <script src="sim.js"> <script src="botbrain.js"> <script src="fullgame.js"> -> window.EUFull.
   Node: const FG = require('./fullgame.js'). API at the bottom and in README "Full game (round 4), Package G". */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./sim.js'), require('./botbrain.js'));
  else root.EUFull = factory(root.EUSim, root.EUBrain);
})(typeof self !== 'undefined' ? self : this, function (S, B) {
  'use strict';
  const DT = S.DT;

  // ---------- knobs (FULL GAME only; nothing here touches the quick drill) ----------
  const K = {
    QLEN: { one: 60, two: 120 },     // quarter length, s (the 1 MIN / 2 MIN pick is per quarter)
    PLAY_CHARGE: 3.4,                // s off the quarter clock per scrimmage play, on top of the live play time (retune 12-16: real time 6-8 / 12-15 min)
    START_X: S.START_X,              // every drive starts at the 40 (x = 10, 40 yd to go), same spot as the drill
    OT_X: 40,                        // overtime drives start at the 10 (x = 40)
    OT_PAIRS: 3,                     // overtime: up to 3 pairs of drives, then it ends a tie
    PLATE: { quarter: 1.5, poss: 1.0, ot: 1.5 },   // s; halftime waits for a tap (FG.tap)
    DEF_AUTO_SNAP: 6,                // s: no card tapped, RIVALS snap with the preselected card
    RIV_SNAP_AFTER_CARD: 0.8,        // s: card tapped, RIVALS snap this long after
    CARDS: ['deep', 'man', 'rush'],
    CARD_CALL: { deep: 'cover3', man: 'press', rush: 'blitz' },     // the sim's own calls (the AI rotation uses all three)
    CARD_LINE: { deep: 'Stay deep', man: 'Man up', rush: 'Rush' },
    CARD_W: { deep: 40, man: 40, rush: 20 },                        // how the AI preselects (and plays with no tap)
    USER_PRE: { deep: 31, man: 24, rush: 52 },                      // your ringed defender before the throw, by number
    // pursuit assist on your stick (retune 12-16): when the stick points within `angle` degrees of the assist target,
    // the heading turns `blend` of the way to it (speed = the stick's own length). Target: the landing spot with the ball
    // in the air; the runner's cut-off point after the catch (the AI's own lead); before the throw his own assignment
    // (duty(): his man, his zone, the QB for the rusher) when `held` is on. blend 0 = off. The thumb still decides: point away (> angle) and he goes where you point.
    ASSIST: { angle: 140, blend: 1, held: true },
    SWITCH_LOCK: 0.2,              // s after the switch on a throw while the stick is ignored (the AI keeps him going)
    DIVE_V: 9.5, DIVE_T: 0.45,       // your dive: speed (yd/s) and time in the air (same as the offense's dive)
    DIVE_HANDS: 0.6,                 // yd of reach past the dive's slide
    GETUP: 1.0,                      // s on the turf after a dive (the getup clip is 1.0 s)
    PICK_WIN: 0.032,                 // s: flick this close to the ideal moment and in range = pick (decent: ~1 in 7-9 targets)
    SWAT_WIN: 0.07,                  // s: this close = swat (incomplete)
    // your team's AI defense on RIVALS drives (the live defense's own fields, PRO's react/speed/window; reach = RIVALS
    // receivers' extra catch radius). Same for both levels: ROOKIE / PRO changes the RIVALS, not your team.
    YOUR_DEF: {
      rookie: { react: 0.14, def: 7.3, reach: 0, open: false, int: 1, window: 0.25 },
      pro: { react: 0.14, def: 7.3, reach: 0, open: false, int: 1, window: 0.25 }
    },
    // the RIVALS defense on your drives: null = the live defense exactly (ROOKIE's drive ramp counts only your drives, PRO tight)
    EU_DEF: { rookie: null, pro: null },
    // the RIVALS offense: the bot brain with a person's flaws (botbrain.js). think is unused (they snap on your card).
    // PRO = between the drill's casual and decent hands plus a read lag and scrambles; ROOKIE a step below (retune 12-16).
    RIVAL: {
      rookie: { noise: 1.6, release: [1.1, 2.9], think: [1, 2], juke: 0.34, dive: 0.58, read: 0.65, readDelay: 0.2, scramble: 0.3, scrOpen: 2.5, pressure: 0.35 },
      pro: { noise: 1.3, release: [1.0, 2.5], think: [1, 2], juke: 0.5, dive: 0.78, read: 0.8, readDelay: 0.15, scramble: 0.35, scrOpen: 2.8, pressure: 0.5 }
    }
  };
  // the RIVALS pass rush on YOUR ball (round 5, Nishan 12-16): no bare pass clock. #44 (the linebacker on your C) leaves
  // his man after `delay` s and comes at `speed` yd/s (your QB runs 5); on their blitz look #52 comes off the snap as well.
  // Only a rusher reaching the QB is a sack. cap = a safety (s) that should never be seen. Your QB can scramble (S.qbStick):
  // over the line it is a run. The quick drill is untouched (s.full is never set there).
  K.RUSH = {
    rookie: { num: 44, delay: [1.8, 2.4], speed: 6.0, cap: 9 },    // tuned 12-16 (fullbot 400/cell, casual): ROOKIE 75 / 74 %, PRO 41 / 38 %
    pro: { num: 44, delay: [1.7, 2.3], speed: 6.0, cap: 9 }          // (round 4 at 600/cell: 69 / 72, 40 / 41). EU sacked 0.13 -> ~0.4 a game
  };
  K.DIVE_LEN = K.DIVE_V * K.DIVE_T;

  const ZERO = () => ({ att: 0, comp: 0, yds: 0, td: 0, int: 0, sacks: 0, drops: 0, shortAtt: 0, shortComp: 0, longAtt: 0, longComp: 0, dives: 0, diveCatch: 0, jukes: 0, rivTd: 0, plays: 0 });

  // ---------- create ----------
  // opts: { seed, level: 'rookie'|'pro', mode: 'one'|'two' (1 MIN / 2 MIN per quarter), mine: [saved plays], play }
  function create(opts = {}) {
    const seed = (opts.seed >>> 0) || 1, level = opts.level === 'pro' ? 'pro' : 'rookie', mode = opts.mode === 'one' ? 'one' : 'two';
    const s = S.create({ mode: 'two', seed, level, mine: opts.mine, play: opts.play });
    s.clock = Infinity;                       // the sim's own drill clock never ends a FULL GAME; the quarter clock is g.clock
    s.stats = ZERO();
    const rk = K.RIVAL[level];
    const g = {
      seed, level, mode, qlen: K.QLEN[mode], s,
      phase: 'play', q: 1, ot: 0, clock: K.QLEN[mode], poss: 'eu', score: { eu: 0, riv: 0 },
      stats: { eu: ZERO(), riv: ZERO() }, drives: { eu: 0, riv: 0 }, plays: { eu: 0, riv: 0 },
      user: -1, input: { stick: null, dive: false }, card: 'deep', cardPicked: false, cardAt: 0, lockT: 0, dove: null,
      picks: 0, swats: 0, defDives: 0, targets: 0, scrambles: 0, dsnaps: 0,
      plates: [], plate: null, result: null, t: 0, euPlay: s.play,
      rnd: B.lcg(seed * 5 + 211),
      rb: { sk: rk, r: B.lcg(seed * 3 + 101), st: B.makeState(), o: { readDelay: rk.readDelay, scramble: rk.scramble, scrOpen: rk.scrOpen, pressure: rk.pressure } },
      log: [], pend: [], _def: null, _air: null
    };
    s.full = { call: null, defMove: (s2, d, ctx) => defMove(g, d, ctx), resolve: (s2, T, inb) => resolve(g, T, inb), driveEnd: (s2, why) => driveEnd(g, why) };
    s.lv = K.EU_DEF[level];
    logl(g, 'start ' + level + ' ' + mode + ' seed ' + seed);
    return g;
  }

  // ---------- one tick (1/120 s). inp (optional) = { stick: {x, y} | null, dive: true, cover: 'deep'|'man'|'rush' } ----------
  // Returns the events of this tick: the sim's own (each tagged .side = who had the ball) and this file's (tagged .fg).
  function tick(g, inp) {
    const out = [];
    if (g.phase === 'over') return out;
    if (inp) input(g, inp);
    g.t += DT;
    if (g.phase === 'plate') { plateTick(g); return flush(g, out); }
    const s = g.s, side = g.poss;
    if (s.def !== g._def) newSetup(g);
    if (side === 'riv') rivalPre(g);
    if (g.input.dive) { g.input.dive = false; startDive(g); }
    if (g.lockT > 0) g.lockT = Math.max(0, g.lockT - DT);
    const timed = g.q <= 4 && s.phase === 'live' && !s.convert;
    const evs = S.tick(s);
    if (timed) g.clock = Math.max(0, g.clock - DT);
    const conv = !!s.convert;
    for (const e of evs) { e.side = side; out.push(e); onSim(g, e, side, conv); }
    if (g.phase === 'play' && s.def !== g._def) newSetup(g);
    if (g.phase === 'play' && s.phase === 'call' && !s.convert && g.q <= 4 && g.clock <= 0) quarterEnd(g);
    if (g.phase === 'play' && g.plates.length) startPlate(g);
    return flush(g, out);
  }
  function flush(g, out) { if (g.pend.length) { for (const e of g.pend) out.push(e); g.pend = []; } return out; }
  function fg(g, e) { e.fg = true; g.pend.push(e); logl(g, JSON.stringify(e)); }
  function logl(g, line) { g.log.push((g.t).toFixed(4) + ' Q' + g.q + ' ' + g.clock.toFixed(4) + ' ' + g.poss + ' ' + g.score.eu + '-' + g.score.riv + ' ' + line); }

  // ---------- input (Package H plugs the thumb in here; nothing else needed) ----------
  function input(g, inp) {
    if (inp.cover) cover(g, inp.cover);
    if ('stick' in inp) defStick(g, inp.stick ? inp.stick.x : null, inp.stick ? inp.stick.y : null);
    if (inp.dive) defDive(g);
  }
  // pick the coverage card before the snap (RIVALS ball). Snaps RIVALS K.RIV_SNAP_AFTER_CARD later.
  function cover(g, card) {
    const s = g.s;
    if (g.phase !== 'play' || g.poss !== 'riv' || s.phase !== 'call' || !K.CARD_CALL[card]) return false;
    g.card = card; g.cardPicked = true; g.cardAt = s.phaseT; markUser(g);
    logl(g, 'card ' + card);
    return true;
  }
  // steer your ringed defender: a direction (any length; over 1 is cut to 1, under 1 is slower, like the runner's stick).
  // null (thumb up) = the AI plays him.
  function defStick(g, dx, dy) {
    if (dx == null) { g.input.stick = null; return; }
    const L = Math.hypot(dx, dy); g.input.stick = L < 0.05 ? null : { x: dx / Math.max(1, L), y: dy / Math.max(1, L) };
  }
  function defDive(g) { g.input.dive = true; }    // flick: dive at the ball (only while it is in the air)
  function tap(g) { if (g.phase === 'plate' && g.plate && g.plate.tap) { g.plate.tapped = true; return true; } return false; }

  // ---------- RIVALS ball: card, snap, brain, the switch on the throw ----------
  function rivalPre(g) {
    const s = g.s;
    if (s.phase === 'call') {
      g.rb.st.snapAt = g.cardPicked ? g.cardAt + K.RIV_SNAP_AFTER_CARD : K.DEF_AUTO_SNAP;
      s.full.call = K.CARD_CALL[g.card];
    }
    const before = s.ball;
    B.offense(S, s, g.rb.sk, g.rb.r, g.rb.st, g.rb.o);
    if (s.ball !== before && s.ball.state === 'carried' && s.ball.carrier === 0) { g.scrambles++; logl(g, 'scramble'); }
    if (s.ball.state === 'air' && g._air !== s.ball) {
      // the ball is up: you take the defender closest to where it lands (ring flash), the stick waits SWITCH_LOCK
      g._air = s.ball; g.targets++;
      let n = -1, nd = 1e9; s.def.forEach((d, i) => { const k = Math.hypot(d.x - s.ball.tx, d.y - s.ball.ty); if (k < nd) { nd = k; n = i; } });
      if (n !== g.user) { setUser(g, n); g.lockT = K.SWITCH_LOCK; fg(g, { e: 'switch', i: n, num: s.def[n].num }); }
    }
  }
  function newSetup(g) {
    const s = g.s; g._def = s.def; g._air = null; g.dove = null; g.lockT = 0;
    for (const p of s.off) p.team = g.poss; for (const d of s.def) d.team = g.poss === 'eu' ? 'riv' : 'eu';
    if (g.poss === 'riv') {
      g.card = pickW(g.rnd, K.CARD_W); g.cardPicked = false; g.cardAt = 0; g.rb.st.snapAt = K.DEF_AUTO_SNAP;
      markUser(g);
    } else { g.user = -1; s.full.call = null; }
    s.full.rush = g.poss === 'eu' ? K.RUSH[g.level] : null;            // round 5: the pass rush only comes at YOUR QB
  }
  function markUser(g) { const i = g.s.def.findIndex((d) => d.num === K.USER_PRE[g.card]); setUser(g, i); }
  function setUser(g, i) { for (const d of g.s.def) d.user = false; g.user = i; if (i >= 0) g.s.def[i].user = true; }
  function pickW(r, w) { let t = 0; for (const k in w) t += w[k]; let x = r() * t; for (const k in w) { x -= w[k]; if (x <= 0) return k; } return Object.keys(w)[0]; }

  // the sim asks this for the player's defender every tick: 0 = let the AI play him, 1 = moved (can still touch the
  // runner), 2 = moved and on the turf / in the air (cannot touch anyone)
  function defMove(g, d, ctx) {
    if (d.dive > 0) { d.dive -= DT; d.x += d.vx * DT; d.y += d.vy * DT; if (d.dive <= 0) { d.dive = 0; d.laid = K.GETUP; d.vx *= 0.45; d.vy *= 0.45; } return 2; }
    if (d.laid > 0) { d.laid -= DT; const f = Math.exp(-DT * 9); d.vx *= f; d.vy *= f; d.x += d.vx * DT; d.y += d.vy * DT; if (d.laid <= 0) { d.laid = 0; d.vx = d.vy = 0; } return 2; }
    const st = g.input.stick;
    if (!st || g.lockT > 0) return 0;
    if (ctx === 'carry' && d.stun > 0) return 0;          // juked or spun: same stumble as the AI
    const carry = ctx === 'carry', sp = carry ? g.s.dspd * S.PURSUIT : g.s.dspd, acc = carry ? S.ACC.def + 4 : S.ACC.def;
    const h = assist(g, d, ctx, st.x, st.y);
    S.moveVel(d, h.x * sp, h.y * sp, acc);                 // same top speed and turn as the AI defender
    return 1;
  }
  // his job before the throw, read from the call the sim gave him (the same landmarks and keys as the AI's cover(),
  // without its reaction lag): the rusher goes at the QB, man = his receiver with the cushion, zone = the receiver in
  // his zone (over the top if deep), else the landmark
  function duty(s, d) {
    if (d.rush) return { x: s.off[0].x, y: s.off[0].y };
    const z = d.zone || d.cfg.zone, lx = Math.min(s.los + z[0], S.BACK - 2);
    if (d.mode === 'man' && d.manOf) {
      const r = s.off.find((o) => o.pos === d.manOf), cush = d.press ? 1.0 : Math.max(2.2, d.cush0 - s.playT * 0.8);
      return { x: r.x + r.vx * 0.3 + cush, y: r.y + r.vy * 0.3 };
    }
    const L = { x: lx, y: z[1] }, R = z[2];
    let tgt = null, td = R;
    for (let i = 1; i < s.off.length; i++) { const o = s.off[i], k = Math.hypot(o.x - L.x, o.y - L.y); if (k < td) { td = k; tgt = o; } }
    if (!tgt) return L;
    let tx = tgt.x + tgt.vx * 0.25 + (z[3] ? 2.2 : 0.6), ty = tgt.y + tgt.vy * 0.25;
    const k = Math.hypot(tx - L.x, ty - L.y), lim = R * 1.2; if (k > lim) { tx = L.x + (tx - L.x) / k * lim; ty = L.y + (ty - L.y) / k * lim; }
    return { x: tx, y: ty };
  }
  function assist(g, d, ctx, sx, sy) {
    const A = K.ASSIST, L = Math.hypot(sx, sy), s = g.s, b = s.ball;
    if (!A || !(A.blend > 0) || L < 1e-6) return { x: sx, y: sy };
    let tx, ty;
    if (ctx === 'air' && b.state === 'air') { tx = b.tx; ty = b.ty; }
    else if (ctx === 'carry' && b.state === 'carried') {
      const c = s.off[b.carrier], ps = s.dspd * S.PURSUIT, lead = Math.min(0.9, Math.hypot(d.x - c.x, d.y - c.y) / ps);
      tx = c.x + c.vx * lead; ty = c.y + c.vy * lead;
    } else if (ctx === 'cover' && A.held && b.state === 'held') {
      const t = duty(s, d); tx = t.x; ty = t.y;
    } else return { x: sx, y: sy };
    const dx = tx - d.x, dy = ty - d.y, D = Math.hypot(dx, dy);
    if (D < 0.3) return { x: sx, y: sy };
    const ux = sx / L, uy = sy / L, wx = dx / D, wy = dy / D;
    if (ux * wx + uy * wy < Math.cos(A.angle * Math.PI / 180)) return { x: sx, y: sy };
    let hx = ux * (1 - A.blend) + wx * A.blend, hy = uy * (1 - A.blend) + wy * A.blend; const H = Math.hypot(hx, hy) || 1;
    return { x: hx / H * L, y: hy / H * L };
  }
  function startDive(g) {
    const s = g.s, b = s.ball;
    if (g.poss !== 'riv' || g.phase !== 'play' || s.phase !== 'live' || b.state !== 'air' || g.user < 0) return;
    const d = s.def[g.user];
    if (d.dive > 0 || d.laid > 0 || (g.dove && g.dove.ball === b)) return;   // one dive per ball
    const dx = b.tx - d.x, dy = b.ty - d.y, L = Math.hypot(dx, dy) || 1;
    d.dive = K.DIVE_T; d.vx = dx / L * K.DIVE_V; d.vy = dy / L * K.DIVE_V;
    g.dove = { ball: b, left: b.tf - b.t, dist: L, i: g.user };
    g.defDives++;
    fg(g, { e: 'defDive', i: g.user, left: +(b.tf - b.t).toFixed(3), dist: +L.toFixed(2) });
  }
  // at the ball's arrival: your dive's timing decides pick, swat or miss (a miss: the sim's own catch rules go on,
  // without you, you are on the turf)
  function resolve(g, T, inb) {
    const s = g.s, dv = g.dove;
    if (g.poss !== 'riv' || !dv || dv.ball !== s.ball) return false;
    const err = dv.left - dv.dist / K.DIVE_V, can = dv.dist <= K.DIVE_LEN + K.DIVE_HANDS, b = s.ball;
    const v = { vx: (b.tx - b.x0) / b.tf, vy: (b.ty - b.y0) / b.tf };
    if (can && inb && Math.abs(err) <= K.PICK_WIN) {
      s.stats.int++; g.picks++; s.ev.push({ e: 'int', user: true, i: dv.i });
      S.dead(s, 'int', s.los, 'Picked off!');
      fg(g, { e: 'pick', i: dv.i, err: +err.toFixed(3) });
      return true;
    }
    if (can && Math.abs(err) <= K.SWAT_WIN) {
      s.stats.pbu = (s.stats.pbu || 0) + 1; g.swats++; s.ev.push({ e: 'pbu', user: true, i: dv.i, vx: v.vx, vy: v.vy });
      S.dead(s, 'inc', s.los, 'Swatted away!');
      fg(g, { e: 'swat', i: dv.i, err: +err.toFixed(3) });
      return true;
    }
    fg(g, { e: 'defMiss', i: dv.i, err: +err.toFixed(3), inRange: can });
    return false;
  }

  // ---------- sim events: clock, score, log ----------
  function onSim(g, e, side, conv) {
    const s = g.s;
    if (e.e === 'snap') { if (!conv) { g.plays[side]++; g.dsnaps++; }if (side === 'eu' && !conv) g.euPlay = s.play; logl(g, 'snap ' + side + ' ' + S.downText(s) + ' @' + s.los.toFixed(2) + ' ' + e.coverage + (conv ? ' conv' : '')); }
    if (((e.e === 'dead' && !conv) || e.e === 'td') && g.q <= 4) g.clock = Math.max(0, g.clock - K.PLAY_CHARGE);
    if (e.e === 'dead') logl(g, 'dead ' + e.kind + ' ' + (s.result ? s.result.spot != null ? s.result.spot.toFixed(3) : '' : '') + ' gain ' + (e.gain || 0).toFixed(3));
    if (e.e === 'td') { g.score[side] += 6; fg(g, { e: 'score', side, pts: 6, kind: 'td', score: { ...g.score } }); }
    if (e.e === 'conv' && e.ok) { g.score[side] += e.pts; fg(g, { e: 'score', side, pts: e.pts, kind: 'conv', score: { ...g.score } }); }
  }

  // ---------- drives, possession, quarters ----------
  function flushStats(g, side) {
    const st = g.s.stats, to = g.stats[side];
    for (const k in st) to[k] = (to[k] || 0) + st[k];
    g.s.stats = ZERO();
  }
  function endDrive(g, why) {
    const side = g.poss;
    flushStats(g, side);
    if (g.dsnaps > 0) { g.drives[side]++; if (side === 'eu') g.s.drives++; }   // the live defense's ramp counts only your drives
    g.dsnaps = 0;
    fg(g, { e: 'driveEnd', side, why });
  }
  // called by the sim when a drive ends (touchdown + convert, stop on downs, interception)
  function driveEnd(g, why) {
    endDrive(g, why);
    if (g.q === 5) return otNext(g, why);
    switchPoss(g, g.poss === 'eu' ? 'riv' : 'eu', why, K.START_X);
  }
  function switchPoss(g, to, why, x) {
    const s = g.s;
    g.poss = to;
    s.lv = to === 'eu' ? K.EU_DEF[g.level] : K.YOUR_DEF[g.level];
    s.full.call = null;
    S.place(s, x);
    if (to === 'eu' && g.euPlay != null && (g.euPlay < 3 || (s.mine && s.mine[g.euPlay - 3]))) s.play = g.euPlay;   // your last call stays picked
    g.rb.st = B.makeState(); g.input.stick = null; g.input.dive = false;
    g._def = null;
    g.plates = g.plates.filter((p) => p.kind !== 'poss');
    g.plates.push({ kind: 'poss', dur: K.PLATE.poss, tap: false, t: 0, to });
    fg(g, { e: 'poss', to, why, los: x });
  }
  function quarterEnd(g) {
    const q = g.q;
    fg(g, { e: 'quarterEnd', q, score: { ...g.score } });
    if (q === 4) {
      if (g.score.eu !== g.score.riv) return final(g);
      return startOT(g);
    }
    if (q === 2) {
      g.plates.unshift({ kind: 'half', dur: 0, tap: true, t: 0 });
      g.q = 3; g.clock = g.qlen;
      endDrive(g, 'half');
      switchPoss(g, 'riv', 'half', K.START_X);    // RIVALS get it to start the 3rd quarter
      return;
    }
    g.plates.unshift({ kind: 'quarter', dur: K.PLATE.quarter, tap: false, t: 0, q: q + 1 });
    g.q = q + 1; g.clock = g.qlen;                // same spot, same down, same ball
  }
  function startOT(g) {
    g.q = 5; g.ot = 1; g.clock = 0;
    endDrive(g, 'regulation');
    g.plates.unshift({ kind: 'ot', dur: K.PLATE.ot, tap: false, t: 0, pair: 1 });
    fg(g, { e: 'ot', pair: 1 });
    switchPoss(g, 'eu', 'ot', K.OT_X);
  }
  function otNext(g, why) {
    if (g.poss === 'eu') return switchPoss(g, 'riv', why, K.OT_X);
    if (g.score.eu !== g.score.riv || g.ot >= K.OT_PAIRS) return final(g);
    g.ot++;
    fg(g, { e: 'ot', pair: g.ot });
    switchPoss(g, 'eu', why, K.OT_X);
  }
  function final(g) {
    flushStats(g, g.poss);
    g.phase = 'over'; g.plates = []; g.plate = null; g.s.phase = 'over';
    g.result = g.score.eu > g.score.riv ? 'won' : g.score.eu < g.score.riv ? 'lost' : 'tied';
    fg(g, { e: 'final', result: g.result, score: { ...g.score } });
  }

  // ---------- plates (the sim does not tick; the clock does not run) ----------
  function startPlate(g) {
    g.plate = g.plates.shift(); g.phase = 'plate';
    fg(g, { e: 'plate', kind: g.plate.kind, dur: g.plate.dur, tap: g.plate.tap, q: g.q, to: g.plate.to });
  }
  function plateTick(g) {
    const p = g.plate; p.t += DT;
    if (p.tap ? !p.tapped : p.t < p.dur) return;
    fg(g, { e: 'plateEnd', kind: p.kind });
    g.plate = null;
    if (g.plates.length) return startPlate(g);
    g.phase = 'play'; g.s.phaseT = 0;               // a fresh play clock after every plate
  }

  // ---------- read-outs for the screens ----------
  const ORD = ['1st', '2nd', '3rd'];
  function clockText(sec) { const c = Math.ceil(sec - 1e-9); return Math.floor(c / 60) + ':' + String(c % 60).padStart(2, '0'); }
  function bar(g) {
    const s = g.s, q = g.q <= 4 ? 'Q' + g.q : 'OT', clock = g.q <= 4 ? clockText(g.clock) : '';
    const down = s.convert ? s.convert.pts + '-pt try' : (ORD[s.down - 1] || '3rd') + ' down';
    return { eu: g.score.eu, riv: g.score.riv, q, clock, down, poss: g.poss, text: `EU ${g.score.eu}  RIVALS ${g.score.riv}   ${q}${clock ? ' ' + clock : ''}   ${down}` };
  }
  function statLine(g, side) {
    const t = g.stats[side], st = g.poss === side && g.phase !== 'over' ? g.s.stats : null, v = (k) => (t[k] || 0) + (st ? st[k] || 0 : 0);
    return `${v('comp')}/${v('att')} passing, ${Math.round(v('yds'))} yds, ${v('td')} TD, ${v('int')} INT`;
  }
  function cards(g) { return K.CARDS.map((k) => ({ card: k, line: K.CARD_LINE[k], picked: k === g.card })); }

  return { K, S, B, CARDS: K.CARDS, create, tick, cover, defStick, defDive, tap, bar, statLine, cards, clockText };
});
